import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { getProfile, PROFILE_IDS, applyPixelRatioBudget } from './quality.js';

/* =========================================================
   AIGAMERIA REALISM ENGINE

   Shared rendering foundation for every room:
     · physically based exposure / tone mapping / colour management
     · a room-matched indirect light probe (interior IBL) built from the
       identity's own light palette, used for every reflection in the scene
     · screen-space ground-truth AO (GTAO) with a denoise pass
     · controlled bloom (high threshold, low strength)
     · baked-style contact occlusion decals that ground furniture and people
     · display-referred grade, SMAA, and a measured statistics sampler

   Everything here is profile driven; see src/quality.js.
   ========================================================= */

/* Neutral-grey ACES filmic (three's ACESFilmicToneMapping) and its inverse,
   with the sRGB transfer: the exposure meter reads raw linear scene colour from
   a render target, where the renderer applies neither tone map nor transfer. */
function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
function linearToSrgb(c) {
  const v = Math.max(0, Math.min(1, c));
  return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}
function acesFit(v) {
  return (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
}
function acesFitInverse(y) {
  const A = y * 0.983729 - 1;
  const B = y * 0.432951 - 0.0245786;
  const C = y * 0.238081 + 0.000090537;
  const disc = Math.max(0, B * B - 4 * A * C);
  return Math.max((-B + Math.sqrt(disc)) / (2 * A), (-B - Math.sqrt(disc)) / (2 * A));
}

/* Display-referred editorial grade. Runs AFTER OutputPass, so it receives the
   tone-mapped sRGB frame instead of raw HDR: no clamp before ACES, no crushed
   highlights. Shadows are cooled and highlights warmed slightly (split toning),
   contrast/saturation/vignette/grain are driven by the quality profile. */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    time: { value: 0 },
    contrast: { value: 1.04 },
    saturation: { value: 1.03 },
    lift: { value: 0.004 },
    gamma: { value: 1.0 },
    vignette: { value: 0.0 },
    grain: { value: 0.0 },
    shadowTint: { value: new THREE.Vector3(1, 1, 1) },
    highlightTint: { value: new THREE.Vector3(1, 1, 1) }
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float time;
    uniform float contrast;
    uniform float saturation;
    uniform float lift;
    uniform float gamma;
    uniform float vignette;
    uniform float grain;
    uniform vec3 shadowTint;
    uniform vec3 highlightTint;
    varying vec2 vUv;
    void main() {
      vec4 src = texture2D(tDiffuse, vUv);
      vec3 c = src.rgb;
      float l0 = dot(c, vec3(0.2126, 0.7152, 0.0722));
      // Split tone: cool shade, warm light, a deliberate diorama palette.
      c *= mix(shadowTint, highlightTint, smoothstep(0.12, 0.82, l0));
      c = (c - 0.5) * contrast + 0.5;
      c += lift * (1.0 - clamp(l0, 0.0, 1.0));
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, saturation);
      c = pow(max(c, 0.0), vec3(gamma));
      vec2 q = (vUv - 0.5) * vec2(1.0, 1.15);
      float r = length(q);
      c *= mix(1.0, 1.0 - smoothstep(0.18, 0.78, r), vignette);
      float n = fract(sin(dot(vUv * vec2(1291.7, 977.3) + time * 0.7, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      c += n * grain * (0.4 + 0.6 * (1.0 - clamp(l, 0.0, 1.0)));
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), src.a);
    }`
};

function linColor(hex, mul = 1) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(mul);
  return c;
}

/* Soft ellipse used for contact occlusion: white outside, dark in the middle.
   Normal blending with black tint means overlaps accumulate like real occlusion. */
function makeContactTexture(size = 128) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.92)');
  g.addColorStop(0.42, 'rgba(0,0,0,0.55)');
  g.addColorStop(0.72, 'rgba(0,0,0,0.17)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

export class RealismEngine {
  constructor({ renderer, scene, camera, profileId, caps }) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.caps = caps || {};
    this.profile = getProfile(profileId);
    this.composer = null;
    this.passes = {};
    this.pixelRatio = 1;
    this.envCache = new Map();
    this.envTexture = null;
    this.envKey = null;
    this.contact = { static: null, npc: null, texture: null, count: 0 };
    this.exposureBase = 1;
    // Eye adaptation (auto-exposure) state: a factor on the identity's authored
    // exposure that eases toward the factor the frame's mid-tones ask for,
    // bounded to about ±0.3 stops around the authored grade. The meter renders
    // raw linear scene colour, so the controller converts through the renderer's
    // own tone map + sRGB curve (see displayLuminance) before comparing with the
    // display-referred median target.
    this.eye = {
      enabled: true, factor: 1, target: 1, p99: null, p50: null, display: null, samples: 0,
      min: 0.82, max: 1.22, medianTarget: 0.18, upRate: 0.5, downRate: 1.4, meterAt: 0
    };
    this.toneMapping = THREE.ACESFilmicToneMapping;
    this.frameTimes = new Float32Array(180);
    this.frameIndex = 0;
    this.frameFilled = 0;
    this.fps = 0;
    this.degraded = false;
    this.degradeReason = null;
    this.notes = [];
    this._size = { w: 1, h: 1 };
    this.lastFrame = { passes: 0, passNames: [], drawCalls: 0, triangles: 0, at: 0 };
    this.roomProbes = new Map();
    /* Phase 1 instrumentation: where the frame's draw calls actually go.
       `_framePasses` is filled by the per-pass wrappers installed in
       setupComposer(); `_shadowCalls` by the wrapped shadow-map render. */
    this._framePasses = [];
    this._shadowCalls = 0;
    this._shadowWrapped = false;
  }

  /* ---------------- renderer state ---------------- */
  configureRenderer() {
    const r = this.renderer;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = this.toneMapping;
    r.toneMappingExposure = 1;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE[this.profile.shadows.type] || THREE.PCFSoftShadowMap;
    r.shadowMap.autoUpdate = true;
    // Pass counting (QA 01C): keep renderer.info across every pass of one frame
    // and reset it explicitly at the start of each frame, so draw calls and
    // triangles are the real sum of all passes, not only the last one.
    r.info.autoReset = false;
    this.pixelRatio = applyPixelRatioBudget(this.profile, window.devicePixelRatio || 1, this.caps.mobileGpu);
    r.setPixelRatio(this.pixelRatio);
    r.setSize(window.innerWidth, window.innerHeight);
    this._size = { w: window.innerWidth, h: window.innerHeight };
    /* Count shadow-map draw calls separately so a frame report can say how
       much of the budget is scene, shadow or post-processing. */
    if (!this._shadowWrapped && r.shadowMap && typeof r.shadowMap.render === 'function') {
      const origShadow = r.shadowMap.render.bind(r.shadowMap);
      r.shadowMap.render = (...args) => {
        const info = r.info;
        const c0 = info.render.calls, t0 = info.render.triangles;
        const out = origShadow(...args);
        this._shadowCalls += info.render.calls - c0;
        this._shadowTriangles = (this._shadowTriangles || 0) + (info.render.triangles - t0);
        return out;
      };
      this._shadowWrapped = true;
    }
  }

  get features() {
    const p = this.profile;
    return {
      shadows: p.shadows.mapSize + '² ' + p.shadows.type.replace('ShadowMap', ''),
      ao: p.ao.mode,
      bloom: p.bloom.enabled,
      grade: p.grade.enabled,
      smaa: p.smaa,
      environmentIBL: 'interior probe ' + p.environment.size + '²',
      contactShadows: p.contactShadows.enabled,
      glassTransmission: p.glass.transmission,
      textureScale: p.texture.scale,
      anisotropy: p.texture.anisotropy,
      areaLights: p.lights.area,
      coveLights: p.lights.cove,
      pixelRatio: +this.pixelRatio.toFixed(2)
    };
  }

  /* ---------------- interior IBL ----------------
     A six-faced room probe painted from the identity's own palette.
     Because it is the room's own bright window wall + cove light, every
     metal, glass and polished floor reflects something plausible instead of
     a stock outdoor HDRI that belongs to no building. */
  buildInteriorProbe(cfg, key, opts = {}) {
    if (this.envCache.has(key)) {
      this._useEnv(key);
      return this.envTexture;
    }
    const cfgSafe = cfg || {};
    const skyMix = new THREE.Color(cfgSafe.skyHorizon || '#ffc79a').lerp(new THREE.Color(cfgSafe.skyTop || '#1d3b66'), 0.35);
    const roomWarm = cfgSafe.coveColor || '#ffd9b0';
    const floorTone = new THREE.Color(roomWarm).multiplyScalar(0.05);
    const ceilingTone = new THREE.Color(roomWarm).multiplyScalar(opts.ceilingLift ?? 0.16);
    const wallTone = new THREE.Color(roomWarm).multiplyScalar(opts.wallLift ?? 0.06);
    const darkTone = new THREE.Color(0x1a1a1a).multiplyScalar(0.35);
    /* A probe face is a radiance, and the two glazing faces dominate everything a
       grazing surface reflects. Whole bright faces made every horizontal surface —
       floor, baffles, desk tops — wash to white at the incidence angles a walking
       camera actually uses. The glazing is now a bright *band* inset in a darker
       wall, which is both what a room looks like and what keeps the reflection
       from dominating the surface's own albedo. */
    const windowBright = linColor('#' + skyMix.getHexString(), 1.05 * (opts.windowGain ?? 1));

    const envScene = new THREE.Scene();
    const mat = (color, mul = 1) => new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(mul), side: THREE.BackSide, fog: false });
    // BoxGeometry face order: +x, -x, +y, -y, +z, -z
    const faces = [
      mat(wallTone, 1.6),     // +x east wall around the glazing band
      mat(wallTone),          // -x west slat wall
      mat(ceilingTone, 0.75), // +y ceiling: seen by every upward-facing surface
      mat(floorTone),         // -y floor
      mat(darkTone),          // +z entrance wall
      mat(wallTone, 1.6)      // -z north wall around the glazing band
    ];
    const shell = new THREE.Mesh(new THREE.BoxGeometry(28, 6.4, 18), faces);
    envScene.add(shell);

    // The glazing itself: an inset bright band on the north and east walls.
    const glassBandMat = new THREE.MeshBasicMaterial({ color: windowBright, side: THREE.DoubleSide });
    const northBand = new THREE.Mesh(new THREE.PlaneGeometry(26, 4.6), glassBandMat);
    northBand.position.set(0, 2.9, -8.9); envScene.add(northBand);
    const eastBand = new THREE.Mesh(new THREE.PlaneGeometry(16, 4.6), glassBandMat);
    eastBand.position.set(13.9, 2.9, 0); eastBand.rotation.y = -Math.PI / 2; envScene.add(eastBand);

    // Window mullions: thin dark bars in front of the bright walls, so glass and
    // polished floor pick up architectural structure rather than a flat gradient.
    const barMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x05070a), side: THREE.DoubleSide });
    for (let i = 0; i <= 7; i++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.1, 5.9, 0.12), barMat);
      b.position.set(-14 + i * 4, 3.0, -8.85); envScene.add(b);
    }
    for (let i = 0; i <= 5; i++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.12, 5.9, 0.1), barMat);
      b.position.set(13.85, 3.0, -9 + i * 3.6); envScene.add(b);
    }
    // Cove strips and ceiling track: the warm bounce that lights the upper walls.
    const coveMat = new THREE.MeshBasicMaterial({ color: linColor(roomWarm, 1.5), side: THREE.DoubleSide });
    const coveSpecs = [[0, 5.82, -7.7, 25, 0.08, 0.1], [0, 5.82, 7.7, 25, 0.08, 0.1], [-12.7, 5.82, 0, 0.1, 0.08, 15], [12.7, 5.82, 0, 0.1, 0.08, 15]];
    coveSpecs.forEach(([x, y, z, sx, sy, sz]) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), coveMat);
      m.position.set(x, y, z); envScene.add(m);
    });
    // A soft bright patch where daylight lands on the floor: gives the polished
    // floor something to reflect at grazing angles.
    const patchMat = new THREE.MeshBasicMaterial({ color: linColor(cfgSafe.sunColor || '#ffdcb8', 0.7), side: THREE.DoubleSide });
    const patch = new THREE.Mesh(new THREE.PlaneGeometry(12, 7), patchMat);
    patch.rotation.x = -Math.PI / 2; patch.position.set(-2.5, 0.05, -3.2); envScene.add(patch);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileCubemapShader();
    const rt = pmrem.fromScene(envScene, this.profile.environment.sigma, 0.2, 120);
    pmrem.dispose();
    envScene.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (Array.isArray(o.material)) o.material.forEach(m => m && m.dispose && m.dispose());
      else if (o.material && o.material.dispose) o.material.dispose();
    });

    this.envCache.set(key, { texture: rt.texture, rt });
    this._useEnv(key);
    return this.envTexture;
  }

  /* ---------------- per-room real-space probes (QA 06B) ----------------
     Captures the actual room from a point inside it into a cube render target
     and prefilters it to a PMREM environment. Mirrors / vitrine glass and
     moving people are hidden for the capture so the probe holds only static
     architecture and furniture. The palette probe above remains the fallback
     when a capture is not requested or the GPU refuses the cube render. */
  captureRoomProbe(id, position = { x: 0, y: 1.6, z: 0 }, opts = {}) {
    const key = 'room:' + id;
    if (this.roomProbes.has(key)) {
      const entry = this.roomProbes.get(key);
      this.envTexture = entry.texture;
      this.envKey = key;
      this.scene.environment = entry.texture;
      return entry.texture;
    }
    if (!this.renderer || !this.scene) return null;
    const size = Math.min(256, Math.max(64, (this.profile.environment && this.profile.environment.size) || 128));
    const hidden = [];
    const hide = (o) => { if (o && o.visible) { o.visible = false; hidden.push(o); } };
    this.scene.traverse((o) => {
      if (!o.isMesh && !o.isPoints) return;
      if (o.isSkinnedMesh) { hide(o); return; }             // moving people
      if (o.userData && o.userData.probeExclude) { hide(o); return; }
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const transparent = mats.some((m) => m && (m.transparent || (m.transmission !== undefined && m.transmission > 0)));
      if (transparent) hide(o);                             // glass / mirrors
    });
    let rt = null;
    try {
      rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
      const cam = new THREE.CubeCamera(0.1, 80, rt);
      cam.position.set(position.x || 0, position.y || 1.6, position.z || 0);
      this.scene.add(cam);
      cam.update(this.renderer, this.scene);
      this.scene.remove(cam);
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      pmrem.compileCubemapShader();
      const out = pmrem.fromCubemap(rt.texture);
      pmrem.dispose();
      rt.dispose();
      hidden.forEach((o) => { o.visible = true; });
      this.roomProbes.set(key, { texture: out.texture, rt: out });
      this.envTexture = out.texture;
      this.envKey = key;
      this.scene.environment = out.texture;
      this.notes.push('room probe ' + id + ' ' + size + 'px');
      return out.texture;
    } catch (e) {
      hidden.forEach((o) => { o.visible = true; });
      if (rt && rt.dispose) { try { rt.dispose(); } catch (err) { /* noop */ } }
      return null;
    }
  }

  _useEnv(key) {
    const entry = this.envCache.get(key);
    if (!entry) return;
    this.envTexture = entry.texture;
    this.envKey = key;
    this.scene.environment = entry.texture;
  }

  /* Swap the HDRI that the room also uses for the sky itself (kept for
     reflections on the glass at grazing angles). */
  useEnvironmentTexture(texture, intensityScale = 1) {
    if (!texture) return;
    this.externalEnv = { texture, intensityScale };
    if (!this.envKey) { this.scene.environment = texture; this.envTexture = texture; }
  }

  setEnvironmentIntensity(v) {
    this.scene.environmentIntensity = Math.max(0, v);
  }

  setExposure(v) {
    this.exposureBase = v;
    // A new identity sets a fresh baseline: eye adaptation restarts from it
    // instead of inheriting the previous room's factor.
    if (this.eye) { this.eye.factor = 1; this.eye.target = 1; this.eye.p99 = null; this.eye.meterAt = 0; }
    this.renderer.toneMappingExposure = v;
  }

  /* Low-resolution meter of the current frame: the 50th and 99th percentile
     luminance (0..1) of a 64 px render, or null when the read fails. */
  measureFrame() {
    const w = 64, h = Math.max(32, Math.round(64 * (this._size.h / Math.max(1, this._size.w))));
    if (!this.meterTarget) {
      this.meterTarget = new THREE.WebGLRenderTarget(w, h, { type: THREE.UnsignedByteType });
      this.meterBuffer = new Uint8Array(w * h * 4);
    }
    const prevTarget = this.renderer.getRenderTarget();
    const prevRatio = this.renderer.getPixelRatio();
    try {
      this.renderer.setRenderTarget(this.meterTarget);
      this.renderer.clear();
      this.renderer.render(this.scene, this.camera);
      this.renderer.readRenderTargetPixels(this.meterTarget, 0, 0, w, h, this.meterBuffer);
      this.renderer.setRenderTarget(prevTarget);
    } catch (e) {
      this.renderer.setRenderTarget(prevTarget);
      return null;
    } finally {
      this.renderer.setPixelRatio(prevRatio);
    }
    // Build a luminance histogram and read its middle and high percentiles.
    const lum = new Float32Array(w * h);
    let n = 0;
    for (let i = 0; i < w * h; i++) {
      const r = this.meterBuffer[i * 4] / 255, g = this.meterBuffer[i * 4 + 1] / 255, b = this.meterBuffer[i * 4 + 2] / 255;
      lum[n++] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
    const sorted = lum.subarray(0, n).slice().sort();
    return { p99: sorted[Math.min(n - 1, Math.floor(n * 0.99))], p50: sorted[Math.floor(n * 0.5)] };
  }

  /* ---------------- eye adaptation (auto-exposure) ----------------

     The eye does not snap to a new brightness, it adapts. The meter above is
     sampled about once a second, a target factor on the identity's authored
     exposure is chosen inside bounded stops, and the exposure eases toward it:
     quickly when the scene gets brighter (stopping down), slowly when it gets
     darker (dark adaptation) — the asymmetry of a real pupil. calibrateExposure
     still runs at boot / on profile change; eye adaptation then keeps the frame
     settled while the room is lived in. */
  setEyeAdaptation(on) {
    if (!this.eye) return null;
    this.eye.enabled = !!on;
    if (!this.eye.enabled) {
      this.eye.factor = 1; this.eye.target = 1;
      this.renderer.toneMappingExposure = this.exposureBase || 1;
    }
    return this.eyeAdaptationState();
  }

  eyeAdaptationState() {
    const e = this.eye || {};
    return {
      enabled: !!e.enabled, factor: +(e.factor || 1).toFixed(3), target: +(e.target || 1).toFixed(3),
      p99: e.p99 === null || e.p99 === undefined ? null : +e.p99.toFixed(3),
      p50: e.p50 === null || e.p50 === undefined ? null : +e.p50.toFixed(3),
      display: e.display === null || e.display === undefined ? null : +e.display.toFixed(3),
      min: e.min, max: e.max, medianTarget: e.medianTarget, samples: e.samples || 0,
      exposure: +(this.renderer ? this.renderer.toneMappingExposure : 1).toFixed(3),
      base: +(this.exposureBase || 1).toFixed(3)
    };
  }

  /* Neutral-grey ACES filmic (the renderer's tone map) and its inverse, plus the
     sRGB transfer, so the raw linear meter can be compared with what the screen
     actually shows. The ACES matrices leave neutral grey unchanged, so the
     scalar fit is exact for a luminance median. */
  displayLuminance(v, exposure) {
    return linearToSrgb(acesFit(v * exposure / 0.6));
  }

  /* One meter sample, choosing the absolute exposure factor that puts the frame's
     median where the eye expects it (the live loop eases toward the same target
     in stepEyeAdaptation). */
  sampleEyeAdaptation() {
    const e = this.eye;
    if (!e || !e.enabled) return this.eyeAdaptationState();
    const m = this.measureFrame();
    if (m && m.p50 > 0.004) {
      e.p99 = +m.p99.toFixed(3); e.p50 = +m.p50.toFixed(3);
      const base = this.exposureBase || 1;
      const want = acesFitInverse(srgbToLinear(e.medianTarget));   // scene level the target needs
      const desiredExposure = want * 0.6 / m.p50;
      e.target = Math.max(e.min, Math.min(e.max, desiredExposure / base));
      e.display = +this.displayLuminance(m.p50, base * e.factor).toFixed(3);
      e.samples = (e.samples || 0) + 1;
    }
    return this.eyeAdaptationState();
  }

  stepEyeAdaptation(dt, now) {
    const e = this.eye;
    if (!e || !e.enabled) return e;
    if (now >= (e.meterAt || 0)) {
      e.meterAt = now + 1.1;
      this.sampleEyeAdaptation();
    }
    if (Math.abs(e.target - e.factor) > 0.0005) {
      const rate = e.target < e.factor ? e.downRate : e.upRate;
      const k = 1 - Math.exp(-rate * Math.max(0, Math.min(0.1, dt)));
      e.factor += (e.target - e.factor) * k;
      this.renderer.toneMappingExposure = (this.exposureBase || 1) * e.factor;
    }
    return e;
  }

  /* ---------------- measured exposure ----------------

     Hand-tuning four identities against one exposure is what caused the early
     clipped floors: a value that is right for a dusk HQ blows a sunlit office.
     Instead of guessing per room, the engine measures a low-resolution render of
     the frame and stops the exposure down until the *bright end of the image*
     sits where filmic tone mapping expects it (a small, deliberate amount of
     highlight headroom rather than a hard clip).

     Sampling happens on demand (identity change / quality change / ?still);
     eye adaptation reuses the same meter while the room is lived in, and the
     correction is clamped so it can only make a bounded adjustment to the
     identity's authored exposure. */
  calibrateExposure(opts = {}) {
    const targetHigh = opts.targetHigh ?? 0.86;   // 99th-percentile luminance goal
    const maxStops = opts.maxStops ?? 1.1;        // never more than ~1.1 stops of correction
    const maxGain = opts.maxGain ?? 1.12;         // 1 = highlight guard: stop down only
    const base = this.exposureBase || 1;
    const m = this.measureFrame();
    if (!m) return null;
    const p99 = m.p99, p50 = m.p50;
    if (!(p99 > 0.001)) return null;
    // Stop down freely, open up only a little: opening up is what a lighting
    // mistake looks like, while stopping down is what a clipped frame needs.
    const gain = Math.min(maxGain, Math.max(0.4, targetHigh / Math.max(0.02, p99)));
    const applied = base * gain;
    this.renderer.toneMappingExposure = applied;
    this.calibrated = { base: +base.toFixed(3), p99: +p99.toFixed(3), p50: +p50.toFixed(3), gain: +gain.toFixed(3), applied: +applied.toFixed(3) };
    this.notes.push('exposure ' + applied.toFixed(2) + ' (p99 ' + p99.toFixed(2) + ')');
    if (this.eye) {
      this.eye.factor = Math.max(this.eye.min, Math.min(this.eye.max, applied / base));
      this.eye.target = this.eye.factor;
      this.eye.p99 = +p99.toFixed(3);
      this.eye.p50 = +p50.toFixed(3);
      this.eye.display = +this.displayLuminance(p50, applied).toFixed(3);
    }
    return this.calibrated;
  }

  /* ---------------- post-processing ---------------- */
  setupComposer() {
    this.disposeComposer();
    const p = this.profile;
    const needsComposer = p.ao.mode !== 'off' || p.bloom.enabled || p.grade.enabled || p.smaa;
    if (!needsComposer) return null;
    const w = this._size.w, h = this._size.h;
    const composer = new EffectComposer(this.renderer);
    composer.setPixelRatio(this.pixelRatio);
    composer.setSize(w, h);
    composer.addPass(new RenderPass(this.scene, this.camera));

    if (p.ao.mode === 'gtao') {
      const gtao = new GTAOPass(this.scene, this.camera, w, h);
      gtao.output = GTAOPass.OUTPUT.Default;
      gtao.blendIntensity = p.ao.blendIntensity;
      gtao.updateGtaoMaterial({
        radius: p.ao.radius,
        distanceExponent: p.ao.distanceExponent,
        thickness: p.ao.thickness,
        scale: p.ao.scale,
        samples: p.ao.samples,
        screenSpaceRadius: false
      });
      gtao.updatePdMaterial(p.ao.denoise);
      // Restrict the AO volume to the interior so the city 30 m below cannot
      // bleed occlusion into the room through the glazing.
      const box = new THREE.Box3(new THREE.Vector3(-14.6, -0.4, -9.6), new THREE.Vector3(14.6, 6.6, 9.6));
      gtao.setSceneClipBox(box);
      composer.addPass(gtao);
      this.passes.gtao = gtao;
    }
    if (p.bloom.enabled) {
      const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), p.bloom.strength, p.bloom.radius, p.bloom.threshold);
      composer.addPass(bloom);
      this.passes.bloom = bloom;
    }
    // OutputPass performs ACES tone mapping and the linear→sRGB conversion.
    // Grade and SMAA run after it in display space, matching the reference
    // chain RenderPass → AO → Bloom → OutputPass → Grade → SMAA.
    composer.addPass(new OutputPass());
    if (p.grade.enabled) {
      const grade = new ShaderPass(GradeShader);
      const g = p.grade;
      grade.uniforms.contrast.value = g.contrast ?? 1.04;
      grade.uniforms.saturation.value = g.saturation ?? 1.03;
      grade.uniforms.lift.value = g.lift ?? 0.004;
      grade.uniforms.gamma.value = g.gamma ?? 1.0;
      grade.uniforms.vignette.value = g.vignette ?? 0.0;
      grade.uniforms.grain.value = g.grain ?? 0.0;
      if (Array.isArray(g.shadowTint)) grade.uniforms.shadowTint.value.fromArray(g.shadowTint);
      if (Array.isArray(g.highlightTint)) grade.uniforms.highlightTint.value.fromArray(g.highlightTint);
      composer.addPass(grade);
      this.passes.grade = grade;
    }
    if (p.smaa) {
      const smaa = new SMAAPass(w * this.pixelRatio, h * this.pixelRatio);
      composer.addPass(smaa);
      this.passes.smaa = smaa;
    }
    /* Measure each pass on its own: calls and triangles are read as a delta
       of the accumulated renderer.info counters (autoReset is off). */
    for (const pass of composer.passes) {
      if (!pass || typeof pass.render !== 'function' || pass.__oneRoomWrapped) continue;
      const orig = pass.render.bind(pass);
      const name = (pass.constructor && pass.constructor.name) || 'Pass';
      pass.render = (...args) => {
        const info = this.renderer.info;
        const c0 = info.render.calls, t0 = info.render.triangles;
        const w0 = (typeof performance !== 'undefined' ? performance.now() : 0);
        const out = orig(...args);
        const w1 = (typeof performance !== 'undefined' ? performance.now() : 0);
        this._framePasses.push({
          name,
          calls: info.render.calls - c0,
          triangles: info.render.triangles - t0,
          ms: +(w1 - w0).toFixed(2)
        });
        return out;
      };
      pass.__oneRoomWrapped = true;
    }
    this.composer = composer;
    return composer;
  }

  disposeComposer() {
    if (!this.composer) return;
    this.composer.passes.forEach(pass => {
      if (pass.dispose) { try { pass.dispose(); } catch (e) { /* noop */ } }
    });
    if (this.composer.dispose) { try { this.composer.dispose(); } catch (e) { /* noop */ } }
    this.composer = null;
    this.passes = {};
  }

  resize(w, h) {
    this._size = { w, h };
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(w, h);
    if (this.composer) { this.composer.setPixelRatio(this.pixelRatio); this.composer.setSize(w, h); }
  }

  setProfile(profileId) {
    this.profile = getProfile(profileId);
    this.configureRenderer();
    this.setupComposer();
    this.scene.environmentIntensity = this.profile.environment.intensity * (this.envIntensityScale || 1);
    this.notes.push('profile → ' + this.profile.id);
  }

  render() {
    const info = this.renderer.info;
    info.reset();
    this._framePasses = [];
    this._shadowCalls = 0;
    this._shadowTriangles = 0;
    let passes = 0;
    const names = [];
    if (this.passes.grade) {
      // Grain steps at 24 fps so it reads as film grain rather than flicker.
      const t = (typeof performance !== 'undefined' ? performance.now() : 0) * 0.001;
      this.passes.grade.uniforms.time.value = Math.floor(t * 24) / 24;
    }
    if (this.composer) {
      for (const pass of this.composer.passes) {
        if (!pass || pass.enabled === false) continue;
        passes++;
        names.push(pass.constructor && pass.constructor.name ? pass.constructor.name : 'Pass');
      }
      this.composer.render();
    } else {
      passes = 1;
      names.push('RenderPass');
      this.renderer.render(this.scene, this.camera);
    }
    this.renderer.setRenderTarget(null);
    // Overlay pass (sun shafts + dust) is drawn by main.js after this call and
    // adds its own draw calls; stats() reports this measured base plus overlay.
    this.lastFrame = {
      passes,
      passNames: names,
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      shadowCalls: this._shadowCalls,
      shadowTriangles: this._shadowTriangles,
      passDrawCalls: this._framePasses.map((p) => ({ name: p.name, calls: p.calls, triangles: p.triangles, ms: p.ms })),
      at: (typeof performance !== 'undefined' ? performance.now() : 0)
    };
  }

  /* Number of render passes (including the post chain) for the current profile. */
  framePassInfo() {
    return {
      passes: this.composer
        ? this.composer.passes.filter((p) => p && p.enabled !== false).length
        : 1,
      names: this.composer
        ? this.composer.passes.filter((p) => p && p.enabled !== false)
          .map((p) => (p.constructor && p.constructor.name) || 'Pass')
        : ['RenderPass'],
      measured: Object.assign({}, this.lastFrame)
    };
  }

  /* ---------------- contact occlusion decals ---------------- */
  _contactTexture() {
    if (!this.contact.texture) this.contact.texture = makeContactTexture(128);
    return this.contact.texture;
  }

  _contactMaterial(opacity) {
    return new THREE.MeshBasicMaterial({
      color: 0x000000, map: this._contactTexture(), transparent: true, opacity,
      depthWrite: false, toneMapped: false, side: THREE.DoubleSide
    });
  }

  /* One instanced draw call for the whole layout. Placed from the real world
     bounds of every piece that touches the floor, de-duplicated on a metre grid
     so overlapping decals cannot turn the floor black. */
  buildLayoutContactShadows(root, opts = {}) {
    this.clearLayoutContactShadows();
    if (!this.profile.contactShadows.enabled || !root) return 0;
    root.updateMatrixWorld(true);
    const cells = new Map();
    const reach = this.profile.contactShadows.reach;
    const box = new THREE.Box3();
    const centre = new THREE.Vector3();
    const size = new THREE.Vector3();
    root.traverse(o => {
      if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh) return;
      if (o.userData.noContactShadow) return;
      const g = o.geometry; if (!g || !g.attributes || !g.attributes.position) return;
      if (!g.boundingBox) g.computeBoundingBox();
      if (!g.boundingBox) return;
      box.copy(g.boundingBox).applyMatrix4(o.matrixWorld);
      box.getSize(size); box.getCenter(centre);
      if (box.min.y > 0.30) return;                       // not near the floor
      if (size.x > 5.5 || size.z > 5.5) return;            // floor, walls, ceilings
      if (size.y < 0.09 || size.x * size.z < 0.045) return; // hairline trims
      const key = Math.round(centre.x / 1.1) + ':' + Math.round(centre.z / 1.1);
      const area = size.x * size.z;
      const prev = cells.get(key);
      if (!prev || prev.area < area) cells.set(key, { x: centre.x, z: centre.z, sx: size.x * reach, sz: size.z * reach, area });
    });
    const items = Array.from(cells.values()).sort((a, b) => b.area - a.area).slice(0, 150);
    if (!items.length) return 0;
    const geo = new THREE.PlaneGeometry(1, 1);
    const mesh = new THREE.InstancedMesh(geo, this._contactMaterial(this.profile.contactShadows.opacity), items.length);
    mesh.name = 'ContactOcclusion';
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    mesh.userData.noContactShadow = true;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    items.forEach((it, i) => {
      pos.set(it.x, this.profile.contactShadows.y, it.z);
      scl.set(Math.max(0.35, it.sx), Math.max(0.35, it.sz), 1);
      m.compose(pos, q, scl);
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    root.add(mesh);
    this.contact.static = mesh;
    this.contact.count = items.length;
    return items.length;
  }

  clearLayoutContactShadows() {
    if (this.contact.static) {
      if (this.contact.static.parent) this.contact.static.parent.remove(this.contact.static);
      this.contact.static.geometry.dispose();
      this.contact.static.material.dispose();
      this.contact.static = null;
    }
    this.contact.count = 0;
  }

  /* One blob per person, one instanced draw call, updated only when a person
     actually moves. Gives every NPC a grounded, soft foot contact. */
  initNpcContactShadows(parent, capacity) {
    this.disposeNpcContactShadows();
    if (!this.profile.npcContactShadows.enabled || !parent || !capacity) return;
    const geo = new THREE.PlaneGeometry(1, 1);
    const mesh = new THREE.InstancedMesh(geo, this._contactMaterial(this.profile.npcContactShadows.opacity), capacity);
    mesh.name = 'NpcContactOcclusion';
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    mesh.userData.noContactShadow = true;
    mesh.count = 0;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    parent.add(mesh);
    this.contact.npc = mesh;
  }

  updateNpcContactShadows(npcs) {
    const mesh = this.contact.npc;
    if (!mesh || !npcs) return;
    const n = Math.min(npcs.length, mesh.instanceMatrix.count || mesh.count || npcs.length);
    const size = this.profile.npcContactShadows.size;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3(size, size * 0.82, 1);
    let used = 0;
    for (const c of npcs) {
      if (!c || !c.group || !c.group.visible) continue;
      if (used >= mesh.instanceMatrix.count) break;
      pos.set(c.group.position.x, 0.007, c.group.position.z);
      m.compose(pos, q, scl);
      mesh.setMatrixAt(used++, m);
    }
    mesh.count = used;
    mesh.instanceMatrix.needsUpdate = true;
  }

  disposeNpcContactShadows() {
    if (this.contact.npc) {
      if (this.contact.npc.parent) this.contact.npc.parent.remove(this.contact.npc);
      this.contact.npc.geometry.dispose();
      this.contact.npc.material.dispose();
      this.contact.npc = null;
    }
  }

  /* ---------------- shadow quality application ---------------- */
  applyShadowQuality(sun) {
    if (!sun || !sun.shadow) return;
    const p = this.profile.shadows;
    const cap = Math.min(p.mapSize, this.capableShadowSize());
    if (sun.shadow.mapSize.x !== cap) {
      sun.shadow.mapSize.set(cap, cap);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    }
    sun.shadow.radius = p.radius;
    sun.shadow.bias = p.bias;
    sun.shadow.normalBias = p.normalBias;
    sun.shadow.blurSamples = 12;
  }

  capableShadowSize() {
    const max = this.caps.maxTextureSize || 4096;
    if (max >= 8192) return 4096;
    if (max >= 4096) return 2048;
    return 1024;
  }

  /* ---------------- frame statistics ---------------- */
  sampleFrame(dt) {
    const ms = dt * 1000;
    this.frameTimes[this.frameIndex] = ms;
    this.frameIndex = (this.frameIndex + 1) % this.frameTimes.length;
    this.frameFilled = Math.min(this.frameFilled + 1, this.frameTimes.length);
    const smooth = 1 - Math.exp(-dt * 2.2);
    const inst = ms > 0 ? 1000 / ms : 0;
    this.fps = this.fps ? this.fps + (inst - this.fps) * smooth : inst;
  }

  frameStats() {
    const n = this.frameFilled;
    if (!n) return { avg: 0, p50: 0, p95: 0, max: 0 };
    const arr = Array.prototype.slice.call(this.frameTimes, 0, n).sort((a, b) => a - b);
    const sum = arr.reduce((a, b) => a + b, 0);
    return {
      avg: +(sum / n).toFixed(1),
      p50: +arr[Math.floor(n * 0.5)].toFixed(1),
      p95: +arr[Math.min(n - 1, Math.floor(n * 0.95))].toFixed(1),
      max: +arr[n - 1].toFixed(1)
    };
  }

  textureMemoryMB() {
    const seen = new Set();
    let bytes = 0, count = 0;
    const add = (tex) => {
      if (!tex || !tex.isTexture || seen.has(tex.uuid)) return;
      seen.add(tex.uuid); count++;
      const img = tex.image;
      const w = img && (img.width || img.videoWidth) || 0;
      const h = img && (img.height || img.videoHeight) || 0;
      if (!w || !h) return;
      const channels = 4;
      const mip = 1.34;
      bytes += w * h * channels * mip;
    };
    this.scene.traverse(o => {
      const m = o.material;
      if (!m) return;
      const list = Array.isArray(m) ? m : [m];
      for (const mm of list) {
        add(mm.map); add(mm.normalMap); add(mm.roughnessMap); add(mm.metalnessMap);
        add(mm.emissiveMap); add(mm.aoMap); add(mm.clearcoatRoughnessMap); add(mm.alphaMap);
      }
    });
    return { count, mb: +(bytes / (1024 * 1024)).toFixed(1) };
  }

  /* Phase 1: the largest textures in the scene, so memory work targets real
     maps instead of guessing. Same estimate as textureMemoryMB(). */
  textureReport(limit = 12) {
    const seen = new Set();
    const rows = [];
    const add = (tex, label) => {
      if (!tex || !tex.isTexture || seen.has(tex.uuid)) return;
      seen.add(tex.uuid);
      const img = tex.image;
      const w = img && (img.width || img.videoWidth) || 0;
      const h = img && (img.height || img.videoHeight) || 0;
      if (!w || !h) return;
      rows.push({
        label,
        name: tex.name || '',
        w, h,
        mb: +(w * h * 4 * 1.34 / (1024 * 1024)).toFixed(2),
        canvas: !!(img && img.getContext)
      });
    };
    this.scene.traverse((o) => {
      const m = o.material;
      if (!m) return;
      const list = Array.isArray(m) ? m : [m];
      for (const mm of list) {
        const label = (o.name || o.type || 'mesh') + ' · ' + (mm.name || mm.type || 'mat');
        for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'clearcoatRoughnessMap', 'alphaMap']) {
          add(mm[key], label + ' · ' + key);
        }
      }
    });
    return rows.sort((a, b) => b.mb - a.mb).slice(0, limit);
  }

  stats(extra = {}) {
    const info = this.renderer.info;
    const ft = this.frameStats();
    const tex = extra.skipTextureScan ? null : this.textureMemoryMB();
    const heap = (typeof performance !== 'undefined' && performance.memory) ? +(performance.memory.usedJSHeapSize / (1024 * 1024)).toFixed(1) : null;
    const passInfo = this.framePassInfo();
    return {
      profile: this.profile.id,
      profileLabel: this.profile.label,
      features: this.features,
      fps: Math.round(this.fps),
      frameTimeMs: ft,
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      renderPasses: passInfo.passes,
      passNames: passInfo.names,
      lastFramePasses: this.lastFrame.passes,
      shadowDrawCalls: this.lastFrame.shadowCalls,
      shadowTriangles: this.lastFrame.shadowTriangles,
      passDrawCalls: this.lastFrame.passDrawCalls,
      programs: info.programs ? info.programs.length : null,
      textures: tex ? tex.count : null,
      textureMB: tex ? tex.mb : null,
      heapMB: heap,
      degraded: this.degraded,
      degradeReason: this.degradeReason,
      notes: this.notes.slice(-6)
    };
  }

  /* Adaptive fallback step 1: low-impact far effects are reduced before the
     whole profile drops. Dust, far shaft opacity, distant decor detail and
     extra shadow casters go first; character contact, facial/eye detail and
     near shadows stay. */
  reduceFarEffects() {
    if (this.farReduced) return false;
    this.farReduced = true;
    const p = this.profile;
    this.profile = Object.assign({}, p, {
      shafts: Object.assign({}, p.shafts, { opacityScale: (p.shafts.opacityScale || 1) * 0.5, dust: false }),
      decor: Object.assign({}, p.decor, { detailCull: Math.min(p.decor.detailCull || 8, 7) }),
      cast: Object.assign({}, p.cast, { shadowCastLimit: Math.max(4, (p.cast.shadowCastLimit || 8) - 2) }),
      farReduced: true
    });
    this.notes.push('far effects reduced before profile step-down');
    return true;
  }

  /* Adaptive fallback: step one profile down and say so. It never silently
     strips a feature from the profile the user chose. */
  degrade() {
    const idx = PROFILE_IDS.indexOf(this.profile.id);
    if (idx <= 0) return false;
    const next = PROFILE_IDS[idx - 1];
    this.degraded = true;
    this.degradeReason = 'sustained low frame rate';
    this.setProfile(next);
    return true;
  }

  dispose() {
    this.disposeComposer();
    this.clearLayoutContactShadows();
    this.disposeNpcContactShadows();
    for (const entry of this.envCache.values()) {
      if (entry.texture) entry.texture.dispose();
      if (entry.rt) entry.rt.dispose();
    }
    this.envCache.clear();
  }
}
