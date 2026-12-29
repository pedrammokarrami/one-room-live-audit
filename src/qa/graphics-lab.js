/* =========================================================
   GRAPHICS BENCHMARK LAB — app (graphics-lab.html only)
   Not imported by the product. Builds the benchmark scene and
   the material gallery, wires the HUD, and exposes a measured
   benchmark API at window.GRAPHICS_LAB.
   ========================================================= */

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { BenchmarkWorld, MaterialGallery, PRESETS, LAB_QUALITY, presetById } from './graphics-lab-scene.js';

/* Display-referred cinematic finishing pass (runs after OutputPass, so it sees
   tone-mapped sRGB): split-tone grade, contrast/saturation, vignette, 24 fps
   film grain and a 4-tap unsharp mask. Mirrors the room's GradeShader and adds
   the sharpening that the product does not have yet. */
const LabGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    time: { value: 0 },
    uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 800) },
    contrast: { value: 1.06 },
    saturation: { value: 1.09 },
    lift: { value: 0.002 },
    gamma: { value: 1.0 },
    vignette: { value: 0.2 },
    grain: { value: 0.022 },
    sharpen: { value: 0.35 },
    shadowTint: { value: new THREE.Vector3(0.965, 1.0, 1.045) },
    highlightTint: { value: new THREE.Vector3(1.055, 1.012, 0.955) }
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    precision highp float;
    uniform sampler2D tDiffuse;
    uniform float time, contrast, saturation, lift, gamma, vignette, grain, sharpen;
    uniform vec2 uTexel;
    uniform vec3 shadowTint, highlightTint;
    varying vec2 vUv;
    void main() {
      vec4 src = texture2D(tDiffuse, vUv);
      vec3 c = src.rgb;
      // unsharp mask against the 4-tap neighbourhood
      vec3 blur = (
        texture2D(tDiffuse, vUv + vec2(uTexel.x, 0.0)).rgb +
        texture2D(tDiffuse, vUv - vec2(uTexel.x, 0.0)).rgb +
        texture2D(tDiffuse, vUv + vec2(0.0, uTexel.y)).rgb +
        texture2D(tDiffuse, vUv - vec2(0.0, uTexel.y)).rgb
      ) * 0.25;
      c += (c - blur) * sharpen;
      float l0 = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c *= mix(shadowTint, highlightTint, smoothstep(0.12, 0.82, l0));
      c = (c - 0.5) * contrast + 0.5;
      c += lift * (1.0 - clamp(l0, 0.0, 1.0));
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, saturation);
      c = pow(max(c, 0.0), vec3(gamma));
      vec2 q = (vUv - 0.5) * vec2(1.0, 1.15);
      float r = length(q);
      c *= mix(1.0, 1.0 - smoothstep(0.18, 0.8, r), vignette);
      float n = fract(sin(dot(vUv * vec2(1291.7, 977.3) + time * 0.7, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      c += n * grain * (0.4 + 0.6 * (1.0 - clamp(l, 0.0, 1.0)));
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), src.a);
    }`
};

const STORAGE_KEY = 'oneRoom.graphics.benchmarks.v1';
const RESOLUTIONS = [
  { id: 'viewport', label: 'Viewport', size: null },
  { id: '1920x1080', label: '1080p', size: [1920, 1080] },
  { id: '2560x1440', label: '1440p', size: [2560, 1440] },
  { id: '3840x2160', label: '4K', size: [3840, 2160] }
];
const CAMERAS = {
  benchmark: [['hero', 'Hero'], ['orbit', 'Cinematic orbit'], ['low', 'Low over water'], ['wide', 'Wide valley']],
  gallery: [['studio', 'Studio']]
};

const state = {
  mode: 'benchmark', preset: 'daylight', quality: 'medium', camera: 'hero',
  resolution: 'viewport', hud: true, running: true, post: null
};
const errors = [];
const errorsEl = () => document.getElementById('labErrors');

let renderer, canvas, world, gallery;
let composer = null, renderPass = null, bloomPass = null, gradePass = null, smaaPass = null;
let renderW = 1, renderH = 1;
let lastT = 0, frameEma = 0, fpsEma = 0;
const frameRing = new Float32Array(120); let ringIndex = 0, ringFilled = 0;
let lastFrame = { calls: 0, triangles: 0, points: 0, lines: 0 };
let hudAccum = 0, labelEls = [];
let booted = false;
let activeScene = null, activeCamera = null;

function reportError(e) {
  const msg = String((e && (e.stack || e.message)) || e);
  if (errors.length < 20) errors.push(msg);
  console.error('[graphics-lab]', e);
  const el = errorsEl();
  if (el) { el.textContent = 'Errors: ' + errors.slice(0, 3).join(' | '); el.classList.remove('is-hidden'); }
}

window.addEventListener('error', (ev) => reportError(ev.error || ev.message));
window.addEventListener('unhandledrejection', (ev) => reportError(ev.reason));

function quality() { return LAB_QUALITY[state.quality] || LAB_QUALITY.medium; }
function preset() { return presetById(state.preset); }
/* Post chain auto: off on LOW (matching the room profile), on for MEDIUM/HIGH;
   an explicit toggle overrides until changed. */
function postEnabled() { return state.post === null ? state.quality !== 'low' : !!state.post; }
function setPost(on) {
  state.post = (on === null || on === undefined) ? null : !!on;
  if (composer) applySize();
  renderControls();
  return postEnabled();
}

function currentResolution() {
  const r = RESOLUTIONS.find((x) => x.id === state.resolution);
  if (r && r.size) return { w: r.size[0], h: r.size[1], fixed: true, css: true };
  return { w: Math.max(320, window.innerWidth), h: Math.max(240, window.innerHeight), fixed: false, css: false };
}

function applySize() {
  const r = currentResolution();
  renderW = r.w; renderH = r.h;
  if (r.fixed) {
    renderer.setPixelRatio(1);
    renderer.setSize(renderW, renderH, false);
    canvas.style.width = '100%'; canvas.style.height = '100%';
  } else {
    const pr = Math.min(window.devicePixelRatio || 1, quality().pixelRatio);
    renderer.setPixelRatio(pr);
    renderer.setSize(renderW, renderH, true);
  }
  const aspect = renderW / Math.max(1, renderH);
  if (world) { world.setAspect(aspect); world.smokePointScale(renderH, world.camera.fov, world.quality); }
  if (gallery) gallery.setAspect(aspect);
  if (composer) {
    const pr = renderer.getPixelRatio();
    composer.setPixelRatio(pr);
    composer.setSize(renderW, renderH);
    if (gradePass) gradePass.uniforms.uTexel.value.set(1 / Math.max(1, renderW * pr), 1 / Math.max(1, renderH * pr));
  }
}

function setupComposer() {
  composer = new EffectComposer(renderer);
  renderPass = new RenderPass(world.scene, world.camera);
  composer.addPass(renderPass);
  bloomPass = new UnrealBloomPass(new THREE.Vector2(renderW, renderH), 0.38, 0.55, 1.05);
  // Half-resolution bloom: the blur chain is fill-rate bound; half res cuts it ~4x
  // with no visible change at this radius/threshold.
  const bloomSetSize = bloomPass.setSize.bind(bloomPass);
  bloomPass.setSize = (w, h) => bloomSetSize(Math.max(2, Math.round(w * 0.5)), Math.max(2, Math.round(h * 0.5)));
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());
  gradePass = new ShaderPass(LabGradeShader);
  composer.addPass(gradePass);
  smaaPass = new SMAAPass(renderW * renderer.getPixelRatio(), renderH * renderer.getPixelRatio());
  composer.addPass(smaaPass);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(renderW, renderH);
}

function applyMode(mode, opts = {}) {
  if (mode !== 'benchmark' && mode !== 'gallery') return false;
  state.mode = mode;
  if (mode === 'gallery') {
    activeScene = gallery.scene; activeCamera = gallery.camera;
    if (!opts.keepPreset) state.preset = 'indoor';
    gallery.setExposure(preset().exposure || 1.05, preset().envIntensity || 1.35);
  } else {
    activeScene = world.scene; activeCamera = world.camera;
    if (preset().scene !== 'benchmark') state.preset = 'daylight';
    world.applyPreset(preset());
    const cams = CAMERAS.benchmark.map((c) => c[0]);
    if (!cams.includes(state.camera)) state.camera = 'hero';
  }
  document.body.classList.toggle('is-gallery', mode === 'gallery');
  applySize();
  renderControls();
  return true;
}

function applyPreset(id, opts = {}) {
  const def = presetById(id);
  if (!def) return false;
  state.preset = def.id;
  if (def.scene === 'gallery') {
    applyMode('gallery', { keepPreset: true });
    gallery.setExposure(def.exposure, def.envIntensity);
  } else {
    if (state.mode !== 'benchmark') applyMode('benchmark', { keepPreset: true });
    world.applyPreset(def);
  }
  renderControls();
  return true;
}

function applyQuality(q) {
  if (!LAB_QUALITY[q]) return false;
  state.quality = q;
  world.setQuality(q);
  applySize();
  renderControls();
  return true;
}

function applyCamera(cam) {
  const allowed = CAMERAS[state.mode].map((c) => c[0]);
  if (!allowed.includes(cam)) return false;
  state.camera = cam;
  renderControls();
  return true;
}

function applyResolution(id) {
  if (!RESOLUTIONS.some((r) => r.id === id)) return false;
  state.resolution = id;
  applySize();
  renderControls();
  return true;
}

function setHud(on) {
  state.hud = !!on;
  const hud = document.getElementById('labHud');
  if (hud) hud.classList.toggle('is-hidden', !state.hud);
  document.body.classList.toggle('hud-off', !state.hud);
}

/* ---------------- DOM controls ---------------- */
function buttonRow(container, items, activeId, onPick) {
  if (!container) return;
  container.innerHTML = '';
  for (const it of items) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'lab-chip' + (it.id === activeId ? ' is-active' : '');
    b.textContent = it.label;
    b.dataset.id = it.id;
    if (it.title) b.title = it.title;
    b.addEventListener('click', () => onPick(it.id));
    container.appendChild(b);
  }
}

function renderControls() {
  buttonRow(document.getElementById('labModes'), [
    { id: 'benchmark', label: 'Benchmark valley' }, { id: 'gallery', label: 'Material gallery' }
  ], state.mode, (id) => applyMode(id));
  buttonRow(document.getElementById('labPresets'), PRESETS.map((p) => ({ id: p.id, label: p.label })), state.preset, (id) => applyPreset(id));
  buttonRow(document.getElementById('labQuality'), ['low', 'medium', 'high'].map((q) => ({ id: q, label: LAB_QUALITY[q].label })), state.quality, (id) => applyQuality(id));
  buttonRow(document.getElementById('labCameras'), CAMERAS[state.mode].map(([id, label]) => ({ id, label })), state.camera, (id) => applyCamera(id));
  buttonRow(document.getElementById('labResolutions'), RESOLUTIONS.map((r) => ({ id: r.id, label: r.label })), state.resolution, (id) => applyResolution(id));
  const meta = document.getElementById('labMeta');
  if (meta) {
    meta.textContent = 'three r164.1 · WebGL2 · ' + renderW + '×' + renderH + ' · ' + (quality().shadowMap) + '² shadows · fBm ' + Math.min(preset().octaves || 4, quality().octaves) + ' oct · ' + quality().waterSeg + '² water grid · post ' + (postEnabled() ? 'on' : 'off');
  }
  const pt = document.getElementById('postToggle');
  if (pt) {
    pt.textContent = 'POST ' + (postEnabled() ? 'on' : 'off');
    pt.classList.toggle('is-on', postEnabled());
    pt.setAttribute('aria-pressed', postEnabled() ? 'true' : 'false');
  }
}

/* ---------------- gallery labels ---------------- */
function buildLabels() {
  const box = document.getElementById('labLabels');
  if (!box || !gallery) return;
  box.innerHTML = '';
  labelEls = gallery.items.map((it) => {
    const d = document.createElement('div');
    d.className = 'lab-label';
    d.innerHTML = '<b>' + it.name + '</b><span>' + it.params + '</span>';
    box.appendChild(d);
    return d;
  });
}

function updateLabels() {
  const box = document.getElementById('labLabels');
  if (!box) return;
  if (state.mode !== 'gallery') { box.style.display = 'none'; return; }
  box.style.display = 'block';
  const cw = canvas.clientWidth, ch = canvas.clientHeight;
  for (let i = 0; i < gallery.items.length; i++) {
    const it = gallery.items[i];
    const v = it.position.clone().project(gallery.camera);
    const el = labelEls[i];
    if (!el) continue;
    if (v.z > 1 || v.z < -1) { el.style.display = 'none'; continue; }
    el.style.display = 'block';
    const x = (v.x * 0.5 + 0.5) * cw;
    const y = (-v.y * 0.5 + 0.5) * ch;
    el.style.transform = 'translate(-50%, -100%) translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
  }
}

/* ---------------- stats ---------------- */
function readCaps() {
  const caps = { gpu: 'unknown', webgl: 0, maxTextureSize: 0, vendor: 'unknown' };
  try {
    caps.webgl = renderer.capabilities.isWebGL2 ? 2 : 1;
    caps.maxTextureSize = renderer.capabilities.maxTextureSize;
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      caps.gpu = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || 'unknown');
      caps.vendor = String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) || 'unknown');
    }
  } catch (e) { /* optional debug extension */ }
  return caps;
}

function sortedCopy(arr) { return arr.slice().sort((a, b) => a - b); }
function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)));
  return sorted[i];
}
function round1(x) { return Math.round(x * 10) / 10; }
function round2(x) { return Math.round(x * 100) / 100; }

function currentStats() {
  return {
    fps: round1(fpsEma),
    frameMs: round1(frameEma),
    drawCalls: lastFrame.calls,
    triangles: lastFrame.triangles,
    textures: renderer.info.memory.textures,
    geometries: renderer.info.memory.geometries,
    programs: renderer.info.programs ? renderer.info.programs.length : null,
    renderW, renderH,
    pixelRatio: renderer.getPixelRatio()
  };
}

function renderHud() {
  const s = currentStats();
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  set('statFps', s.fps.toFixed(1));
  set('statFrame', s.frameMs.toFixed(1) + ' ms');
  set('statCalls', String(s.drawCalls));
  set('statTris', (s.triangles / 1000).toFixed(1) + 'k');
  set('statTextures', s.textures + ' / geo ' + s.geometries);
  set('statRes', s.renderW + '×' + s.renderH + ' @' + round2(s.pixelRatio));
  set('statGpu', (window.GRAPHICS_LAB.caps.gpu || 'unknown').slice(0, 44));
  set('statMode', state.mode + ' · ' + preset().label + ' · ' + state.quality + ' · ' + state.camera);
  const cols = s.fps >= 55 ? 'good' : s.fps >= 28 ? 'mid' : 'low';
  const dot = document.getElementById('statDot');
  if (dot) dot.className = 'lab-dot is-' + cols;
}

/* ---------------- benchmark ---------------- */
function loadRecords() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (e) { return []; }
}
function saveRecord(rec) {
  try {
    const arr = loadRecords();
    arr.push(rec);
    while (arr.length > 16) arr.shift();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(arr));
  } catch (e) { /* storage may be full or private */ }
}

function benchmark(opts = {}) {
  const durationMs = Math.max(500, +opts.durationMs || 4000);
  const warmupMs = Math.max(0, +opts.warmupMs || 800);
  return new Promise((resolve) => {
    const frames = [];
    const t0 = performance.now();
    let start = null, last = null;
    const tick = (now) => {
      if (!start) {
        if (now - t0 < warmupMs) { requestAnimationFrame(tick); return; }
        start = now; last = now;
        requestAnimationFrame(tick);
        return;
      }
      const d = now - last; last = now;
      if (d > 0 && d < 5000) frames.push(d);
      if (now - start < durationMs) { requestAnimationFrame(tick); return; }
      const sorted = sortedCopy(frames);
      const total = now - start;
      const avgFrame = frames.length ? frames.reduce((a, b) => a + b, 0) / frames.length : 0;
      const mem = (performance.memory && Number.isFinite(performance.memory.usedJSHeapSize))
        ? round1(performance.memory.usedJSHeapSize / 1048576) : null;
      const res = {
        at: new Date().toISOString(),
        mode: state.mode, preset: state.preset, quality: state.quality, camera: state.camera,
        resolution: state.resolution, renderW, renderH, pixelRatio: renderer.getPixelRatio(),
        post: postEnabled(),
        durationMs,
        frames: frames.length,
        fpsAvg: round1(frames.length / (total / 1000)),
        fpsMinFromP99: sorted.length ? round1(1000 / percentile(sorted, 0.99)) : 0,
        frameMsAvg: round1(avgFrame),
        frameMsP50: round1(percentile(sorted, 0.5)),
        frameMsP95: round1(percentile(sorted, 0.95)),
        frameMsP99: round1(percentile(sorted, 0.99)),
        frameMsMax: round1(sorted.length ? sorted[sorted.length - 1] : 0),
        drawCalls: lastFrame.calls, triangles: lastFrame.triangles,
        textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries,
        programs: renderer.info.programs ? renderer.info.programs.length : null,
        jsHeapMB: mem,
        gpu: window.GRAPHICS_LAB.caps.gpu, webgl: window.GRAPHICS_LAB.caps.webgl,
        profileTarget: (state.quality === 'low' ? 30 : 60),
        errors: errors.length
      };
      saveRecord(res);
      window.GRAPHICS_LAB.lastBenchmark = res;
      const out = document.getElementById('labResult');
      if (out) {
        out.innerHTML = '<b>' + res.mode + ' · ' + res.preset + ' · ' + res.quality + ' · ' + res.renderW + '×' + res.renderH + '</b>' +
          '<span>' + res.fpsAvg + ' FPS avg · p50 ' + res.frameMsP50 + ' ms · p95 ' + res.frameMsP95 + ' ms · ' +
          res.drawCalls + ' calls · ' + (res.triangles / 1000).toFixed(1) + 'k tris · ' + res.frames + ' frames · heap ' + (res.jsHeapMB === null ? 'n/a' : res.jsHeapMB + ' MB') + '</span>';
        out.classList.remove('is-hidden');
      }
      resolve(res);
    };
    requestAnimationFrame(tick);
  });
}

/* ---------------- loop ---------------- */
function frame(now) {
  requestAnimationFrame(frame);
  if (!booted) return;
  const t = now / 1000;
  const rawDt = lastT ? Math.max(0, t - lastT) : 0.016;
  lastT = t;
  const dt = Math.min(0.06, rawDt);

  if (state.running) {
    if (state.mode === 'benchmark') {
      world.update(dt);
      world.setCameraMode(state.camera, world.time);
      world.smokePointScale(renderH, world.camera.fov, world.quality);
      activeScene = world.scene; activeCamera = world.camera;
      renderer.toneMappingExposure = preset().exposure;
    } else {
      gallery.update(dt);
      activeScene = gallery.scene; activeCamera = gallery.camera;
      renderer.toneMappingExposure = preset().exposure || 1.05;
    }
  }

  renderer.info.reset();
  if (postEnabled() && composer) {
    renderPass.scene = activeScene;
    renderPass.camera = activeCamera;
    if (state.mode === 'gallery') { bloomPass.strength = 0.15; bloomPass.threshold = 1.35; }
    else if (state.quality === 'high') { bloomPass.strength = 0.52; bloomPass.threshold = 0.95; }
    else { bloomPass.strength = 0.38; bloomPass.threshold = 1.05; }
    gradePass.uniforms.time.value = Math.floor(t * 24) / 24;
    composer.render();
  } else {
    renderer.render(activeScene, activeCamera);
  }
  lastFrame.calls = renderer.info.render.calls;
  lastFrame.triangles = renderer.info.render.triangles;

  if (rawDt > 0) {
    frameEma = frameEma ? frameEma * 0.9 + rawDt * 1000 * 0.1 : rawDt * 1000;
    fpsEma = 1000 / Math.max(0.1, frameEma);
    frameRing[ringIndex] = rawDt * 1000;
    ringIndex = (ringIndex + 1) % frameRing.length;
    if (ringFilled < frameRing.length) ringFilled++;
  }
  updateLabels();
  hudAccum += dt;
  if (hudAccum > 0.33) { hudAccum = 0; renderHud(); }
}

/* ---------------- boot ---------------- */
async function boot() {
  canvas = document.getElementById('labCanvas');
  const errEl = document.getElementById('labErrors');
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
  } catch (e) {
    reportError(e);
    if (errEl) { errEl.textContent = 'WebGL 2 is required for the graphics lab: ' + (e && e.message ? e.message : e); errEl.classList.remove('is-hidden'); }
    window.GRAPHICS_LAB.ready = false;
    return;
  }
  window.GRAPHICS_LAB.caps = readCaps();
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.info.autoReset = false;

  const qs = new URLSearchParams(window.location.search);
  const q = qs.get('quality');
  if (q && LAB_QUALITY[q]) state.quality = q;
  const m = qs.get('mode');
  if (m === 'gallery') state.mode = 'gallery';
  const pr = qs.get('preset');
  if (pr && PRESETS.some((p) => p.id === pr)) state.preset = pr;
  const cam = qs.get('camera');
  if (cam && CAMERAS.benchmark.some((c) => c[0] === cam)) state.camera = cam;
  const res = qs.get('resolution');
  if (res && RESOLUTIONS.some((r) => r.id === res)) state.resolution = res;
  const hud = qs.get('hud');
  if (hud === '0') state.hud = false;
  const postQ = qs.get('post');
  if (postQ === '0') state.post = false;
  else if (postQ === '1') state.post = true;

  world = new BenchmarkWorld(renderer, state.quality);
  gallery = new MaterialGallery(renderer);
  buildLabels();
  const r0 = currentResolution(); renderW = r0.w; renderH = r0.h;
  setupComposer();
  applyMode(state.mode, { keepPreset: state.mode === 'gallery' || preset().scene === 'benchmark' });
  if (state.mode === 'gallery') { state.preset = 'indoor'; gallery.setExposure(1.05, 1.35); }
  else if (preset().scene !== 'benchmark') state.preset = 'daylight';
  if (state.mode === 'benchmark') world.applyPreset(preset());
  renderControls();
  setHud(state.hud);

  const hudToggle = document.getElementById('hudToggle');
  if (hudToggle) hudToggle.addEventListener('click', () => setHud(!state.hud));
  const postToggle = document.getElementById('postToggle');
  if (postToggle) postToggle.addEventListener('click', () => setPost(!postEnabled()));
  const runBtn = document.getElementById('runBench');
  if (runBtn) runBtn.addEventListener('click', () => { runBtn.disabled = true; benchmark({ durationMs: 4000, warmupMs: 800 }).finally(() => { runBtn.disabled = false; }); });
  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'h' || ev.key === 'H') setHud(!state.hud);
  });
  window.addEventListener('resize', () => { if (state.resolution === 'viewport') applySize(); });

  applySize();
  booted = true;
  lastT = performance.now() / 1000;
  requestAnimationFrame(frame);
  document.body.classList.add('lab-ready');
  const status = document.getElementById('labStatus');
  if (status) status.textContent = 'READY';
  window.GRAPHICS_LAB.ready = true;
  resolveReady();
  renderHud();
}

let resolveReadyFn = null;
const readyPromise = new Promise((res) => { resolveReadyFn = res; });
function resolveReady() { if (resolveReadyFn) { resolveReadyFn(true); resolveReadyFn = null; } }

window.GRAPHICS_LAB = {
  ready: false,
  caps: {},
  lastBenchmark: null,
  errors,
  version: '1.0',
  whenReady: () => readyPromise,
  info() {
    const p = preset();
    const c = quality();
    return {
      engine: 'three r164.1', renderer: 'WebGLRenderer', webgl: window.GRAPHICS_LAB.caps.webgl,
      gpu: window.GRAPHICS_LAB.caps.gpu,
      mode: state.mode, preset: state.preset, quality: state.quality, camera: state.camera,
      resolution: state.resolution, renderW, renderH, pixelRatio: renderer ? renderer.getPixelRatio() : 0,
      shadowMap: c.shadowMap, shadowType: 'PCFSoftShadowMap',
      toneMapping: 'ACESFilmic', colorSpace: 'srgb', antialias: true,
      features: {
        skyShader: true, clouds: p.cloudCover > 0, cloudsOctaves: Math.min(p.octaves || 4, c.octaves),
        waterShader: state.mode === 'benchmark', waterGrid: c.waterSeg, rain: state.mode === 'benchmark' && p.rain > 0,
        smokeTrail: state.mode === 'benchmark' && p.rain <= 0, smokePool: c.smoke,
        glassTransmission: state.mode === 'gallery' || c.id === 'high',
        galleryMaterials: gallery ? gallery.items.length : 0, presets: PRESETS.length,
        shadows: true, reflections: 'IBL + sky/sun analytic (no planar)',
        postChain: postEnabled(), bloom: postEnabled(), grade: postEnabled(), vignette: postEnabled(),
        sharpen: postEnabled(), smaa: postEnabled(), dof: false, motionBlur: false, lensFlare: false, taa: false, plan: 'none'
      },
      presets: PRESETS.map((x) => x.id),
      benchmarks: loadRecords().length
    };
  },
  stats: currentStats,
  snapshot: () => ({ mode: state.mode, preset: state.preset, quality: state.quality, camera: state.camera, resolution: state.resolution, renderW, renderH, hud: state.hud, post: state.post, postEnabled: postEnabled() }),
  setMode: (m) => applyMode(m),
  setPreset: (id) => applyPreset(id),
  setQuality: (q) => applyQuality(q),
  setCamera: (c) => applyCamera(c),
  setResolution: (r) => applyResolution(r),
  setPost: (on) => setPost(on),
  postEnabled: () => postEnabled(),
  setHud: (on) => { setHud(on); return state.hud; },
  benchmark,
  records: loadRecords,
  clearRecords() { try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ } return true; }
};

boot().catch((e) => { reportError(e); window.GRAPHICS_LAB.ready = false; });
