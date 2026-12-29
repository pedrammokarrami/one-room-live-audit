/* =========================================================
   GRAPHICS BENCHMARK LAB — scene builders
   Opt-in QA world used by graphics-lab.html only. Nothing
   here is imported by the product's main.js.

   Contents
     · BenchmarkWorld: procedural mountain valley + lake +
       aircraft + smoke trail + procedural sky/cloud shader +
       water shader + sun shadow + 7 lighting presets
     · MaterialGallery: 10 labelled PBR material spheres
       under studio (indoor) IBL
   Every procedural asset here is a benchmark fixture, not
   game art; the registry records that honestly.
   ========================================================= */

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const DEG = Math.PI / 180;

function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
function smoothstepJS(a, b, x) { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }

/* ---------------- deterministic value noise for terrain ---------------- */
function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}
function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
function fbmJS(x, y, oct = 4) {
  let v = 0, amp = 0.5, fx = x, fy = y;
  for (let i = 0; i < oct; i++) {
    v += amp * vnoise(fx, fy);
    const nx = fx * 1.62 + fy * 1.18 + 11.3, ny = -fx * 1.18 + fy * 1.62 + 5.7;
    fx = nx; fy = ny; amp *= 0.5;
  }
  return v;
}

/* Terrain design: a glacial valley whose flat lake floor runs along z. The
   corridor widens into the distance between two side walls; a far mountain
   wall closes the end. The camera stands on the rising shore, the aircraft
   flies across the lake. */
export function terrainHeight(x, z) {
  const halfW = 95 + Math.max(0, -z) * 0.35;
  const sideT = smoothstepJS(0.6 * halfW, 1.32 * halfW, Math.abs(x));
  const ridgeRaw = fbmJS(x * 0.006 + 3.1, z * 0.006 - 1.7, 4);
  const ridge = Math.pow(1 - Math.abs(2 * ridgeRaw - 1), 1.5);
  const base = fbmJS(x * 0.004 + 5.2, z * 0.004 + 2.4, 4);
  const sideH = (ridge * 108 + base * 40) * sideT;
  const farT = smoothstepJS(-150, -330, z);
  const farH = (ridge * 138 + base * 44) * farT;
  const shore = smoothstepJS(20, 110, z);
  const floorY = -9 + shore * 16 + (fbmJS(x * 0.02, z * 0.02, 3) - 0.5) * 2.4 * shore;
  return clamp(Math.max(floorY, sideH - 6, farH - 8), -14, 128);
}

/* ---------------- canvas material textures ---------------- */
function canvasTex(size, draw, { repeat = 1, srgb = true } = {}) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d');
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 4;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return t;
}

function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function woodTexture() {
  return canvasTex(256, (g, s) => {
    const rnd = seeded(7);
    g.fillStyle = '#6d4a2b'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 90; i++) {
      const x = rnd() * s;
      g.strokeStyle = 'rgba(' + (60 + rnd() * 50 | 0) + ',' + (38 + rnd() * 30 | 0) + ',' + (18 + rnd() * 18 | 0) + ',' + (0.25 + rnd() * 0.3) + ')';
      g.lineWidth = 0.6 + rnd() * 2.2;
      g.beginPath();
      for (let y = 0; y <= s; y += 8) {
        const wob = Math.sin(y * 0.03 + i) * 6 * rnd();
        if (y === 0) g.moveTo(x + wob, y); else g.lineTo(x + wob, y);
      }
      g.stroke();
    }
  });
}

function stoneTexture() {
  return canvasTex(256, (g, s) => {
    const rnd = seeded(11);
    g.fillStyle = '#7d7d7c'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 500; i++) {
      const v = 90 + rnd() * 70 | 0;
      g.fillStyle = 'rgba(' + v + ',' + v + ',' + (v - 4) + ',' + (0.08 + rnd() * 0.2) + ')';
      const r = 2 + rnd() * 14;
      g.beginPath(); g.arc(rnd() * s, rnd() * s, r, 0, Math.PI * 2); g.fill();
    }
    g.strokeStyle = 'rgba(35,35,38,0.35)'; g.lineWidth = 1;
    for (let i = 0; i < 12; i++) {
      g.beginPath(); let x = rnd() * s, y = rnd() * s; g.moveTo(x, y);
      for (let k = 0; k < 4; k++) { x += (rnd() - 0.5) * 70; y += (rnd() - 0.5) * 70; g.lineTo(x, y); }
      g.stroke();
    }
  });
}

function concreteTexture() {
  return canvasTex(256, (g, s) => {
    const rnd = seeded(19);
    g.fillStyle = '#9a9a96'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 2600; i++) {
      const v = 120 + rnd() * 80 | 0;
      g.fillStyle = 'rgba(' + v + ',' + v + ',' + (v - 3) + ',' + (0.1 + rnd() * 0.25) + ')';
      g.fillRect(rnd() * s, rnd() * s, 1 + rnd() * 2, 1 + rnd() * 2);
    }
  });
}

function fabricTexture() {
  return canvasTex(256, (g, s) => {
    g.fillStyle = '#33475f'; g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 4) {
      g.fillStyle = y % 8 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.10)';
      g.fillRect(0, y, s, 2);
    }
    for (let x = 0; x < s; x += 4) {
      g.fillStyle = x % 8 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.07)';
      g.fillRect(x, 0, 1, s);
    }
  });
}

function rubberTexture() {
  return canvasTex(256, (g, s) => {
    const rnd = seeded(23);
    g.fillStyle = '#17181b'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 1800; i++) {
      const v = 30 + rnd() * 40 | 0;
      g.fillStyle = 'rgba(' + v + ',' + v + ',' + (v + 2) + ',0.3)';
      g.fillRect(rnd() * s, rnd() * s, 1.4, 1.4);
    }
  });
}

function skinBumpTexture() {
  return canvasTex(256, (g, s) => {
    const rnd = seeded(29);
    g.fillStyle = '#808080'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 1400; i++) {
      const v = 100 + rnd() * 60 | 0;
      g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',0.35)';
      g.beginPath(); g.arc(rnd() * s, rnd() * s, 0.5 + rnd() * 1.5, 0, Math.PI * 2); g.fill();
    }
  }, { srgb: false });
}

function skinColorTexture() {
  return canvasTex(256, (g, s) => {
    const rnd = seeded(31);
    g.fillStyle = '#d7a17f'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 400; i++) {
      g.fillStyle = rnd() > 0.5 ? 'rgba(200,120,100,0.10)' : 'rgba(255,215,190,0.10)';
      g.beginPath(); g.arc(rnd() * s, rnd() * s, 4 + rnd() * 16, 0, Math.PI * 2); g.fill();
    }
  });
}

/* Terrain detail map: bright grain + strata so large slopes do not read as flat
   vertex-colour slabs (multiplies the vertex colour, so it stays near white). */
function terrainDetailTexture() {
  return canvasTex(256, (g, s) => {
    const rnd = seeded(53);
    g.fillStyle = '#e2e2e2'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 60; i++) {
      const y = rnd() * s;
      g.strokeStyle = rnd() > 0.5 ? 'rgba(0,0,0,0.10)' : 'rgba(255,255,255,0.12)';
      g.lineWidth = 0.5 + rnd() * 2.2;
      g.beginPath(); g.moveTo(0, y);
      for (let x = 0; x <= s; x += 16) g.lineTo(x, y + (rnd() - 0.5) * 14);
      g.stroke();
    }
    for (let i = 0; i < 5200; i++) {
      const v = rnd() > 0.5 ? 255 : 25;
      g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',' + (0.04 + rnd() * 0.14) + ')';
      g.fillRect(rnd() * s, rnd() * s, 1 + rnd() * 2, 1 + rnd() * 2);
    }
  });
}

/* ---------------- shared GLSL chunks ---------------- */
const SKY_VERT = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = (modelMatrix * vec4(position, 1.0)).xyz - cameraPosition;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const SKY_FRAG = /* glsl */`
  precision highp float;
  uniform vec3 uSunDir, uSunColor, uZenith, uHorizon, uCloudLit, uCloudShadow;
  uniform float uCloudCover, uHaze, uTime;
  uniform int uOctaves;
  varying vec3 vDir;

  float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vnoise2(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i), b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  float fbm2(vec2 p) {
    float v = 0.0, a = 0.5;
    mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 5; i++) {
      if (i >= uOctaves) break;
      v += a * vnoise2(p);
      p = r * p * 2.03 + vec2(17.1, 3.7);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = clamp(d.y, -0.12, 1.0);
    vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.55));
    vec3 sd3 = normalize(uSunDir);
    float sd = max(dot(d, sd3), 0.0);
    col += uSunColor * (smoothstep(0.9994, 0.99985, sd) * 9.0 + pow(sd, 64.0) * 0.20 + pow(sd, 400.0) * 1.1);
    if (uCloudCover > 0.001 && d.y > 0.0) {
      vec2 p = d.xz / (d.y + 0.16) * 1.35 + vec2(uTime * 0.008, uTime * 0.003);
      float c = fbm2(p);
      float thr = 1.0 - uCloudCover * 0.9;
      float m = smoothstep(thr, thr + 0.26, c) * smoothstep(0.0, 0.16, d.y);
      float shade = clamp((c - thr) * 2.2 + pow(sd, 8.0) * 0.5, 0.0, 1.0);
      col = mix(col, mix(uCloudShadow, uCloudLit, shade), m * 0.94);
    }
    col = mix(col, uHorizon, pow(1.0 - clamp(abs(d.y), 0.0, 1.0), 5.0) * uHaze);
    gl_FragColor = vec4(max(col, 0.0), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const WATER_VERT = /* glsl */`
  uniform float uTime;
  varying vec3 vWorld;
  varying vec3 vNormalW;
  varying float vHeight;
  void main() {
    vec3 p = position;
    vec2 w = p.xz;
    float h = 0.0;
    vec2 g = vec2(0.0);
    // wave 1
    vec2 d1 = normalize(vec2(1.0, 0.35)); float k1 = 0.055; float a1 = 0.52;
    float ph1 = dot(d1, w) * k1 + uTime * 0.85;
    h += a1 * sin(ph1); g += a1 * k1 * d1 * cos(ph1);
    // wave 2
    vec2 d2 = normalize(vec2(-0.55, 1.0)); float k2 = 0.095; float a2 = 0.30;
    float ph2 = dot(d2, w) * k2 + uTime * 1.25;
    h += a2 * sin(ph2); g += a2 * k2 * d2 * cos(ph2);
    // wave 3
    vec2 d3 = normalize(vec2(0.8, -0.7)); float k3 = 0.145; float a3 = 0.16;
    float ph3 = dot(d3, w) * k3 + uTime * 1.85;
    h += a3 * sin(ph3); g += a3 * k3 * d3 * cos(ph3);
    // wave 4
    vec2 d4 = normalize(vec2(-0.35, -0.9)); float k4 = 0.23; float a4 = 0.075;
    float ph4 = dot(d4, w) * k4 + uTime * 2.55;
    h += a4 * sin(ph4); g += a4 * k4 * d4 * cos(ph4);

    p.y += h;
    vHeight = h;
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vWorld = wp.xyz;
    vNormalW = normalize(mat3(modelMatrix) * vec3(-g.x, 1.0, -g.y));
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;

const WATER_FRAG = /* glsl */`
  precision highp float;
  uniform vec3 uSunDir, uSunColor, uZenith, uHorizon, uDeep, uShallow, uFogColor;
  uniform float uFogDensity, uTime;
  varying vec3 vWorld;
  varying vec3 vNormalW;
  varying float vHeight;
  void main() {
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(cameraPosition - vWorld);
    float ndv = clamp(dot(N, V), 0.0, 1.0);
    float F = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
    vec3 R = reflect(-V, N);
    vec3 refl = mix(uHorizon, uZenith, clamp(R.y * 1.35, 0.0, 1.0));
    vec3 sd = normalize(uSunDir);
    float rds = max(dot(R, sd), 0.0);
    float spec = pow(rds, 220.0) * 5.0 + pow(rds, 24.0) * 0.22;
    vec3 col = mix(uDeep, uShallow, pow(1.0 - clamp(N.y, 0.0, 1.0), 1.6) * 0.6 + clamp(vHeight * 0.25, 0.0, 0.2));
    col = mix(col, refl, F);
    col += uSunColor * spec;
    float dist = length(cameraPosition - vWorld);
    float f = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
    col = mix(col, uFogColor, clamp(f, 0.0, 1.0));
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/* ---------------- lighting presets ---------------- */
/* sunDir points TO the sun (sky direction), normalised at use. */
export const PRESETS = [
  {
    id: 'daylight', label: 'Daylight', scene: 'benchmark',
    sunDir: [0.42, 0.58, -0.52], sunColor: 0xfff1dc, sunIntensity: 2.6,
    hemiSky: 0xbcd7ff, hemiGround: 0x54493c, hemiIntensity: 0.36,
    zenith: 0x0d3a86, horizon: 0x92b8dc, cloudCover: 0.55, cloudLit: 0xf6f8fc, cloudShadow: 0x7f8da2,
    fogColor: 0x93b0c8, fogDensity: 0.00028, haze: 0.5, exposure: 0.95, envIntensity: 0.5,
    deep: 0x03101d, shallow: 0x0e4157, rain: 0, octaves: 4
  },
  {
    id: 'sunset', label: 'Sunset', scene: 'benchmark',
    sunDir: [-0.34, 0.115, -0.88], sunColor: 0xffa35c, sunIntensity: 3.0,
    hemiSky: 0xffb489, hemiGround: 0x2c2432, hemiIntensity: 0.55,
    zenith: 0x1d2a55, horizon: 0xff9a62, cloudCover: 0.65, cloudLit: 0xffc29a, cloudShadow: 0x4b3a55,
    fogColor: 0xd7906c, fogDensity: 0.0005, haze: 0.68, exposure: 1.0, envIntensity: 0.75,
    deep: 0x0a1c30, shallow: 0x4a3a52, rain: 0, octaves: 4
  },
  {
    id: 'night', label: 'Night', scene: 'benchmark',
    sunDir: [0.25, -0.28, -0.7], sunColor: 0x8fa8ff, sunIntensity: 0.22,
    hemiSky: 0x26345e, hemiGround: 0x0a0c12, hemiIntensity: 0.35,
    zenith: 0x050916, horizon: 0x16223f, cloudCover: 0.35, cloudLit: 0x2a3558, cloudShadow: 0x080b14,
    fogColor: 0x121a2c, fogDensity: 0.0008, haze: 0.4, exposure: 1.12, envIntensity: 0.5,
    deep: 0x03080f, shallow: 0x0b2233, rain: 0, octaves: 3
  },
  {
    id: 'rain', label: 'Rain', scene: 'benchmark',
    sunDir: [0.18, 0.42, -0.55], sunColor: 0xc8d4e2, sunIntensity: 1.1,
    hemiSky: 0x9daabe, hemiGround: 0x333944, hemiIntensity: 0.75,
    zenith: 0x34404f, horizon: 0x76818e, cloudCover: 1.0, cloudLit: 0x8f9aa8, cloudShadow: 0x3a424e,
    fogColor: 0x7b8794, fogDensity: 0.0016, haze: 0.8, exposure: 0.94, envIntensity: 0.7,
    deep: 0x0a1820, shallow: 0x223a44, rain: 1, octaves: 4
  },
  {
    id: 'fog', label: 'Fog', scene: 'benchmark',
    sunDir: [0.3, 0.28, -0.6], sunColor: 0xf2eadc, sunIntensity: 1.8,
    hemiSky: 0xd5dde8, hemiGround: 0x585a5e, hemiIntensity: 0.85,
    zenith: 0x6f8aa6, horizon: 0xd0d6dc, cloudCover: 0.35, cloudLit: 0xe6ebf0, cloudShadow: 0x9aa3ad,
    fogColor: 0xc7ccd2, fogDensity: 0.0032, haze: 1.0, exposure: 1.0, envIntensity: 0.75,
    deep: 0x14232b, shallow: 0x3a4c55, rain: 0, octaves: 3
  },
  {
    id: 'overcast', label: 'Overcast', scene: 'benchmark',
    sunDir: [0.3, 0.52, -0.4], sunColor: 0xdfe4ea, sunIntensity: 1.35,
    hemiSky: 0xb9c0c9, hemiGround: 0x4a4e54, hemiIntensity: 0.95,
    zenith: 0x6d7885, horizon: 0xb4bcc4, cloudCover: 0.96, cloudLit: 0xd5dae0, cloudShadow: 0x7a828c,
    fogColor: 0xa7aeb6, fogDensity: 0.0010, haze: 0.7, exposure: 0.98, envIntensity: 0.7,
    deep: 0x0f1d25, shallow: 0x2c444e, rain: 0, octaves: 4
  },
  {
    id: 'indoor', label: 'Indoor', scene: 'gallery',
    sunColor: 0xffffff, sunIntensity: 1.6, hemiSky: 0xffffff, hemiGround: 0x444444, hemiIntensity: 0.6,
    exposure: 1.05, envIntensity: 1.35
  }
];

export function presetById(id) { return PRESETS.find((p) => p.id === id) || PRESETS[0]; }

export const LAB_QUALITY = {
  low: { id: 'low', pixelRatio: 1.0, shadowMap: 1024, octaves: 3, waterSeg: 96, rainCount: 500, smoke: 90, env: 128, label: 'Low' },
  medium: { id: 'medium', pixelRatio: 1.25, shadowMap: 2048, octaves: 4, waterSeg: 128, rainCount: 900, smoke: 130, env: 256, label: 'Medium' },
  high: { id: 'high', pixelRatio: 1.5, shadowMap: 4096, octaves: 4, waterSeg: 160, rainCount: 1400, smoke: 170, env: 256, label: 'High' }
};

/* ---------------- benchmark world ---------------- */
export class BenchmarkWorld {
  constructor(renderer, qualityId = 'medium') {
    this.renderer = renderer;
    this.quality = LAB_QUALITY[qualityId] || LAB_QUALITY.medium;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.3, 3000);
    this.time = 0;
    this.smokeClock = 0;
    this.trailIndex = 0;
    this.rainOn = false;
    this.preset = PRESETS[0];
    this._buildEnvironment();
    this._buildLights();
    this._buildSky();
    this._buildTerrain();
    this._buildWater();
    this._buildAircraft();
    this._buildSmoke();
    this._buildRain();
    this._buildBlobShadow();
    this.setCameraMode('hero', 0);
    this.applyPreset(this.preset);
  }

  _buildEnvironment() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new RoomEnvironment();
    this.envRT = pmrem.fromScene(envScene, 0.04);
    pmrem.dispose();
    this.scene.environment = this.envRT.texture;
    this.scene.background = null;
  }

  _buildLights() {
    const sun = new THREE.DirectionalLight(0xfff1dc, 3);
    sun.castShadow = true;
    sun.shadow.mapSize.set(this.quality.shadowMap, this.quality.shadowMap);
    sun.shadow.camera.left = -130; sun.shadow.camera.right = 130;
    sun.shadow.camera.top = 130; sun.shadow.camera.bottom = -130;
    sun.shadow.camera.near = 10; sun.shadow.camera.far = 520;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.5;
    sun.shadow.radius = 2.2;
    sun.target.position.set(0, 8, -20);
    this.scene.add(sun); this.scene.add(sun.target);
    this.sun = sun;
    const hemi = new THREE.HemisphereLight(0xbcd7ff, 0x54493c, 0.8);
    this.scene.add(hemi);
    this.hemi = hemi;
  }

  _buildSky() {
    const geo = new THREE.SphereGeometry(1400, 32, 18);
    const mat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
      uniforms: {
        uSunDir: { value: new THREE.Vector3(0.4, 0.5, -0.5) },
        uSunColor: { value: new THREE.Color(1, 0.95, 0.9) },
        uZenith: { value: new THREE.Color(0x1b5ab6) },
        uHorizon: { value: new THREE.Color(0xaecbe6) },
        uCloudLit: { value: new THREE.Color(0xffffff) },
        uCloudShadow: { value: new THREE.Color(0x8895a8) },
        uCloudCover: { value: 0.55 }, uHaze: { value: 0.55 }, uTime: { value: 0 },
        uOctaves: { value: this.quality.octaves }
      },
      side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false
    });
    const sky = new THREE.Mesh(geo, mat);
    sky.renderOrder = -1000;
    sky.frustumCulled = false;
    this.scene.add(sky);
    this.sky = sky;
  }

  _buildTerrain() {
    const size = 1500, seg = 150;
    const geo = new THREE.PlaneGeometry(size, size, seg, seg);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const h = terrainHeight(x, z);
      pos.setY(i, h);
      const n = vnoise(x * 0.02 + 9, z * 0.02 + 3);
      if (h > 98 && n > 0.33) c.setRGB(0.92, 0.95, 1.0); // snow caps with rock breaks
      else if (h > 44) c.setRGB(0.05 + n * 0.05, 0.052 + n * 0.05, 0.062 + n * 0.06); // rock (linear)
      else if (h > 2.5) c.setRGB(0.022 + n * 0.035, 0.055 + n * 0.06, 0.018 + n * 0.02); // alpine green
      else c.setRGB(0.045, 0.04, 0.032); // wet shore
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const detail = terrainDetailTexture();
    detail.repeat.set(52, 52);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0.0, map: detail, bumpMap: detail, bumpScale: 0.35 });
    mat.map.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    this.scene.add(mesh);
    this.terrain = mesh;
    this.terrainPosition = pos;
    this.terrainSegment = seg;
  }

  _heightAt(x, z) {
    // Bilinear terrain sample from the actual rendered mesh (same vertex grid as the camera/plane).
    const size = 1500, seg = this.terrainSegment, pos = this.terrainPosition;
    const gx = clamp((x + size * 0.5) / size * seg, 0, seg - 1e-4);
    const gz = clamp((z + size * 0.5) / size * seg, 0, seg - 1e-4);
    const x0 = Math.floor(gx), z0 = Math.floor(gz), fx = gx - x0, fz = gz - z0;
    const idx = (ix, iz) => iz * (seg + 1) + ix;
    const a = pos.getY(idx(x0, z0)), b = pos.getY(idx(x0 + 1, z0));
    const c = pos.getY(idx(x0, z0 + 1)), d = pos.getY(idx(x0 + 1, z0 + 1));
    const top = a + (b - a) * fx, bot = c + (d - c) * fx;
    return top + (bot - top) * fz;
  }

  _buildWater() {
    const size = 1700, seg = this.quality.waterSeg;
    const geo = new THREE.PlaneGeometry(size, size, seg, seg);
    geo.rotateX(-Math.PI / 2);
    this.waterUniforms = {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.4, 0.5, -0.5) },
      uSunColor: { value: new THREE.Color(1, 0.95, 0.9) },
      uZenith: { value: new THREE.Color(0x1b5ab6) },
      uHorizon: { value: new THREE.Color(0xaecbe6) },
      uDeep: { value: new THREE.Color(0x042134) },
      uShallow: { value: new THREE.Color(0x1c6a84) },
      uFogColor: { value: new THREE.Color(0xb6cbdd) },
      uFogDensity: { value: 0.00058 }
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: WATER_VERT, fragmentShader: WATER_FRAG,
      uniforms: this.waterUniforms, fog: false
    });
    const water = new THREE.Mesh(geo, mat);
    water.position.y = 0;
    water.receiveShadow = false;
    this.scene.add(water);
    this.water = water;
  }

  _wingGeometry({ span, root, tip, sweep, thickness }) {
    const s = new THREE.Shape();
    const tipZ = -sweep;
    s.moveTo(-span, tipZ - tip * 0.5);
    s.lineTo(-span, tipZ + tip * 0.5);
    s.lineTo(0, root * 0.75);
    s.lineTo(span, tipZ + tip * 0.5);
    s.lineTo(span, tipZ - tip * 0.5);
    s.lineTo(span * 0.42, tipZ - tip * 0.5 - 0.12);
    s.lineTo(0, -root * 0.25);
    s.lineTo(-span * 0.42, tipZ - tip * 0.5 - 0.12);
    s.closePath();
    const geo = new THREE.ExtrudeGeometry(s, { depth: thickness, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.035, bevelSegments: 2, curveSegments: 6 });
    geo.rotateX(Math.PI / 2);
    geo.translate(0, thickness * 0.5, 0);
    geo.computeVertexNormals();
    return geo;
  }

  _buildAircraft() {
    const g = new THREE.Group();
    this.aircraftShell = g;
    const hull = new THREE.MeshPhysicalMaterial({ color: 0xf4f6f9, metalness: 0.12, roughness: 0.3, clearcoat: 1.0, clearcoatRoughness: 0.08, envMapIntensity: 1.15 });
    const accent = new THREE.MeshStandardMaterial({ color: 0x2f6fed, metalness: 0.35, roughness: 0.38 });
    const accentWarm = new THREE.MeshStandardMaterial({ color: 0xf2a33c, metalness: 0.3, roughness: 0.4 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x262a31, metalness: 0.85, roughness: 0.34 });

    const fuselage = new THREE.Mesh(new THREE.CapsuleGeometry(0.95, 8.4, 8, 24), hull);
    fuselage.geometry.rotateX(Math.PI / 2);
    fuselage.position.set(0, 0, 0.2);
    g.add(fuselage);

    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.95, 24, 16), hull);
    nose.scale.set(0.95, 0.82, 1.45); nose.position.set(0, -0.02, 4.7);
    g.add(nose);

    const tailCone = new THREE.Mesh(new THREE.ConeGeometry(0.93, 1.5, 24), hull);
    tailCone.geometry.rotateX(-Math.PI / 2);
    tailCone.position.set(0, 0, -5.35);
    g.add(tailCone);

    const wing = new THREE.Mesh(this._wingGeometry({ span: 7.2, root: 2.3, tip: 1.0, sweep: 0.85, thickness: 0.2 }), hull);
    wing.position.set(0, -0.15, 0.1);
    g.add(wing);

    const stabilizer = new THREE.Mesh(this._wingGeometry({ span: 2.7, root: 1.1, tip: 0.55, sweep: 0.55, thickness: 0.12 }), hull);
    stabilizer.position.set(0, 0.2, -4.35);
    g.add(stabilizer);

    const finShape = new THREE.Shape();
    finShape.moveTo(-1.5, 0); finShape.lineTo(-1.1, 1.85); finShape.lineTo(-0.35, 1.85); finShape.lineTo(0.9, 0); finShape.closePath();
    const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.16, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2 });
    finGeo.rotateY(-Math.PI / 2); finGeo.translate(0.08, 0, 0);
    const fin = new THREE.Mesh(finGeo, accent);
    fin.position.set(0, 0.55, -3.7);
    g.add(fin);

    // livery rings
    for (let i = 0; i < 2; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.975, 0.055, 8, 32), i ? accentWarm : accent);
      ring.position.set(0, 0, i ? 3.25 : 0.9);
      g.add(ring);
    }

    // engine nacelles + pylons
    this.nozzles = [];
    for (const sx of [-1, 1]) {
      const nacelle = new THREE.Mesh(new THREE.CylinderGeometry(0.40, 0.5, 2.6, 20), dark);
      nacelle.geometry.rotateX(Math.PI / 2);
      nacelle.position.set(sx * 2.25, -0.12, -1.55);
      g.add(nacelle);
      const lip = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.06, 8, 24), hull);
      lip.position.set(sx * 2.25, -0.12, -0.25);
      g.add(lip);
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.38, 1.5), hull);
      pylon.position.set(sx * 1.78, -0.06, -1.35);
      g.add(pylon);
      const nozzle = new THREE.Object3D();
      nozzle.position.set(sx * 2.25, -0.12, -2.95);
      g.add(nozzle);
      this.nozzles.push(nozzle);
    }

    for (const sx of [-1, 1]) {
      const winglet = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.05, 0.8), accent);
      winglet.position.set(sx * 7.24, 0.32, -1.55);
      winglet.rotation.z = sx * -0.28;
      g.add(winglet);
    }

    // canopy glass
    const canopyMat = this.quality.id === 'high'
      ? new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: 0.03, transmission: 0.92, thickness: 0.3, ior: 1.5, transparent: false, envMapIntensity: 2.0 })
      : new THREE.MeshPhysicalMaterial({ color: 0x9fc8e8, metalness: 0.1, roughness: 0.05, transparent: true, opacity: 0.46, envMapIntensity: 2.0 });
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(1.0, 24, 16), canopyMat);
    canopy.scale.set(0.68, 0.52, 1.75);
    canopy.position.set(0, 0.74, 2.0);
    g.add(canopy);

    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });
    g.scale.setScalar(1.25);
    this.aircraft = g;
    this.scene.add(g);
    this._fly = { x: -72, z: 14, y: 24 };
    this.aircraft.position.set(-72, this._heightAt(-72, -40) + 21, -40);
  }

  _buildSmoke() {
    const N = this.quality.smoke;
    this.smokeN = N;
    const positions = new Float32Array(N * 3);
    const sizes = new Float32Array(N);
    const alphas = new Float32Array(N);
    for (let i = 0; i < N * 3; i++) positions[i] = 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 20, 0), 600);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(0.82, 0.84, 0.88) }, uScale: { value: 600 } },
      vertexShader: /* glsl */`
        attribute float aSize; attribute float aAlpha;
        varying float vAlpha;
        uniform float uScale;
        void main() {
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * (uScale / max(1.0, -mv.z));
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        precision highp float;
        uniform vec3 uColor; varying float vAlpha;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          float a = smoothstep(1.0, 0.1, r) * vAlpha;
          if (a < 0.004) discard;
          gl_FragColor = vec4(uColor, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, blending: THREE.NormalBlending, fog: false
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    points.renderOrder = 5;
    this.scene.add(points);
    this.smoke = points;
    this.smokeData = [];
    for (let i = 0; i < N; i++) this.smokeData.push({ age: 1e9, life: 2.2, x: 0, y: 0, z: 0, s0: 0.7, seed: Math.random() });
  }

  _buildRain() {
    const N = this.quality.rainCount;
    const pos = new Float32Array(N * 3);
    const speed = new Float32Array(N);
    const rnd = seeded(41);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (rnd() - 0.5) * 260;
      pos[i * 3 + 1] = rnd() * 85;
      pos[i * 3 + 2] = (rnd() - 0.5) * 260;
      speed[i] = 32 + rnd() * 22;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 40, 0), 400);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(0xbdd6ee) } },
      vertexShader: /* glsl */`
        attribute float aSpeed; uniform float uTime;
        void main() {
          vec3 p = position;
          p.y = mod(position.y - uTime * aSpeed, 85.0);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = clamp(220.0 / max(1.0, -mv.z), 1.0, 3.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        precision highp float; uniform vec3 uColor;
        void main() { gl_FragColor = vec4(uColor, 0.34); }`,
      transparent: true, depthWrite: false, fog: false
    });
    const rain = new THREE.Points(geo, mat);
    rain.visible = false;
    rain.frustumCulled = false;
    this.scene.add(rain);
    this.rain = rain;
  }

  _buildBlobShadow() {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0, 'rgba(0,0,0,0.85)');
    grad.addColorStop(0.55, 'rgba(0,0,0,0.42)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.NoColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.5, color: 0x02060a, fog: false });
    const blob = new THREE.Mesh(new THREE.CircleGeometry(9, 36), mat);
    blob.rotation.x = -Math.PI / 2;
    blob.position.set(0, 0.09, 0);
    blob.renderOrder = 3;
    blob.frustumCulled = false;
    this.scene.add(blob);
    this.blobShadow = blob;
  }

  _updateBlobShadow() {
    const b = this.blobShadow; if (!b) return;
    const sd = this.sunDir, ac = this.aircraft.position;
    if (sd.y < 0.05) { b.visible = false; return; }
    const t = ac.y / sd.y;
    b.visible = true;
    b.position.set(ac.x - sd.x * t, 0.09, ac.z - sd.z * t);
    const stretch = 1 + (1 - Math.min(1, sd.y)) * 1.2;
    b.scale.set(stretch, stretch * 0.9, 1);
    b.material.opacity = 0.55 * Math.min(1, sd.y * 4) * (this.rainOn ? 0.5 : 1) * (this.preset.id === 'night' ? 0.35 : 1);
  }

  /* ---------------- presets, quality, camera ---------------- */
  applyPreset(def) {
    this.preset = def || PRESETS[0];
    const p = this.preset;
    const sd = new THREE.Vector3(p.sunDir[0], p.sunDir[1], p.sunDir[2]).normalize();
    this.sunDir = sd;
    this.sun.color.set(p.sunColor);
    this.sun.intensity = p.sunIntensity;
    this.sun.position.copy(sd).multiplyScalar(260);
    this.hemi.color.set(p.hemiSky);
    this.hemi.groundColor.set(p.hemiGround);
    this.hemi.intensity = p.hemiIntensity;
    const su = this.sky.material.uniforms;
    su.uSunDir.value.copy(sd);
    su.uSunColor.value.set(p.sunColor);
    su.uZenith.value.set(p.zenith);
    su.uHorizon.value.set(p.horizon);
    su.uCloudLit.value.set(p.cloudLit);
    su.uCloudShadow.value.set(p.cloudShadow);
    su.uCloudCover.value = p.cloudCover;
    su.uHaze.value = p.haze;
    su.uOctaves.value = Math.min(p.octaves || 4, this.quality.octaves);
    const wu = this.waterUniforms;
    wu.uSunDir.value.copy(sd);
    wu.uSunColor.value.set(p.sunColor);
    wu.uZenith.value.set(p.zenith);
    wu.uHorizon.value.set(p.horizon);
    wu.uDeep.value.set(p.deep);
    wu.uShallow.value.set(p.shallow);
    wu.uFogColor.value.set(p.fogColor);
    wu.uFogDensity.value = p.fogDensity;
    this.scene.fog = new THREE.FogExp2(p.fogColor, p.fogDensity);
    this.renderer.toneMappingExposure = p.exposure;
    this.scene.environmentIntensity = p.envIntensity;
    this.rainOn = p.rain > 0;
    this.rain.visible = this.rainOn;
    this.trailIndex = 0;
    for (const s of this.smokeData) s.age = 1e9;
    this._clearSmoke();
  }

  setQuality(qualityId) {
    this.quality = LAB_QUALITY[qualityId] || LAB_QUALITY.medium;
    this.sky.material.uniforms.uOctaves.value = Math.min(this.preset.octaves || 4, this.quality.octaves);
    this.sun.shadow.mapSize.set(this.quality.shadowMap, this.quality.shadowMap);
    if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
  }

  _clearSmoke() {
    const pos = this.smoke.geometry.attributes.position;
    const sz = this.smoke.geometry.attributes.aSize;
    const al = this.smoke.geometry.attributes.aAlpha;
    for (let i = 0; i < this.smokeN; i++) { pos.setXYZ(i, 0, -999, 0); sz.setX(i, 0); al.setX(i, 0); }
    pos.needsUpdate = true; sz.needsUpdate = true; al.needsUpdate = true;
  }

  _emitSmoke(nozzlePos, dt) {
    this.smokeClock += dt;
    const interval = 0.06;
    let emitted = 0;
    while (this.smokeClock >= interval && emitted < 8) {
      this.smokeClock -= interval;
      emitted++;
      const i = this.trailIndex;
      this.trailIndex = (this.trailIndex + 1) % this.smokeN;
      const d = this.smokeData[i];
      d.age = 0; d.life = 4.2 + Math.random() * 0.6;
      d.x = nozzlePos.x + (Math.random() - 0.5) * 0.25;
      d.y = nozzlePos.y + (Math.random() - 0.5) * 0.25;
      d.z = nozzlePos.z + (Math.random() - 0.5) * 0.25;
      d.s0 = 0.55 + Math.random() * 0.25;
    }
  }

  _updateSmoke(dt) {
    const pos = this.smoke.geometry.attributes.position;
    const sz = this.smoke.geometry.attributes.aSize;
    const al = this.smoke.geometry.attributes.aAlpha;
    for (let i = 0; i < this.smokeN; i++) {
      const d = this.smokeData[i];
      if (d.age > d.life) { if (al.getX(i) !== 0) { al.setX(i, 0); pos.setY(i, -999); } continue; }
      d.age += dt;
      const k = clamp(d.age / d.life, 0, 1);
      // drift backward and upward as it ages
      d.z -= dt * 1.2;
      d.y += dt * 0.35;
      pos.setXYZ(i, d.x, d.y, d.z);
      sz.setX(i, d.s0 + k * 3.0);
      al.setX(i, Math.sin(Math.min(1, k * 5.0) * Math.PI * 0.5) * (1 - k) * 0.50);
    }
    pos.needsUpdate = true; sz.needsUpdate = true; al.needsUpdate = true;
  }

  update(dt) {
    this.time += dt;
    this.sky.material.uniforms.uTime.value = this.time;
    this.waterUniforms.uTime.value = this.time;
    if (this.rainOn) this.rain.material.uniforms.uTime.value = this.time;

    // aircraft flight loop across the valley
    const period = 38;
    const k = ((this.time % period) / period);
    const x = -72 + 144 * k;
    const bob = Math.sin(this.time * 0.9) * 0.5;
      const surfaceY = this._heightAt(x, -40);
      const y = surfaceY + 21 + bob;
      const dx = this._heightAt(x + 2, -40) - this._heightAt(x - 2, -40);
      const roll = -Math.atan2(dx, 4);
      this.aircraft.position.set(x, y, -40 + Math.sin(this.time * 0.35) * 2.5);
      // The fuselage local +Z points along world +X after this yaw.
      this.aircraft.rotation.set(Math.sin(this.time * 0.8) * 0.035, Math.PI / 2, roll + Math.sin(this.time * 0.55) * 0.025);

    if (this.preset.rain <= 0) {
      this.aircraft.updateMatrixWorld(true);
      const out = new THREE.Vector3();
      this.nozzles[1].getWorldPosition(out);
      this._emitSmoke(out, dt);
    }
    this._updateSmoke(dt);
    this._updateBlobShadow();
  }

  setCameraMode(mode, t) {
    const cam = this.camera;
    const ac = this.aircraft.position;
    if (mode === 'orbit') {
      const a = t * 0.16;
      cam.fov = 38; cam.updateProjectionMatrix();
      cam.position.set(ac.x * 0.4 + Math.sin(a) * 36, ac.y + 8 + Math.sin(a * 0.7) * 3, ac.z + Math.cos(a) * 36);
      cam.lookAt(ac.x * 0.5, ac.y - 1.5, ac.z - 2);
    } else if (mode === 'low') {
      cam.fov = 44; cam.updateProjectionMatrix();
      cam.position.set(-40, 5.5, 42);
      cam.lookAt(0, 22, -110);
    } else if (mode === 'wide') {
      cam.fov = 38; cam.updateProjectionMatrix();
      cam.position.set(72, 36, 150);
      cam.lookAt(0, 18, -80);
    } else {
      cam.fov = 42; cam.updateProjectionMatrix();
      cam.position.set(22, 13, 72);
      cam.lookAt(-6, 16, -90);
    }
  }

  setAspect(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  smokePointScale(renderHeight, fovDeg, quality) {
    if (!this.smoke) return;
    const fov = this.camera.fov * DEG;
    this.smoke.material.uniforms.uScale.value = (renderHeight * 0.5) / Math.tan(fov * 0.5);
    this.smoke.visible = (quality || this.quality).smoke > 0;
  }

  dispose() {
    this.envRT && this.envRT.dispose && this.envRT.dispose();
  }
}

/* ---------------- material gallery ---------------- */
export class MaterialGallery {
  constructor(renderer) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0c0f14);
    this.camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.2, 200);
    this.camera.position.set(0, 1.75, 8.4);
    this.camera.lookAt(0, 1.72, 0);
    this.time = 0;

    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = new RoomEnvironment();
    this.envRT = pmrem.fromScene(env, 0.04);
    pmrem.dispose();
    this.scene.environment = this.envRT.texture;

    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(4, 7, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(512, 512);
    key.shadow.camera.left = -8; key.shadow.camera.right = 8;
    key.shadow.camera.top = 8; key.shadow.camera.bottom = -8;
    key.shadow.bias = -0.0005;
    this.scene.add(key);
    this.galleryKey = key;
    const rim = new THREE.DirectionalLight(0x9fc4ff, 1.1);
    rim.position.set(-6, 4, -5);
    this.scene.add(rim);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x2a2f38, 0.55));

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ color: 0x161a20, roughness: 0.82, metalness: 0.0 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    floor.receiveShadow = false;
    this.scene.add(floor);

    this.items = [];
    this._buildMaterials();
    this.setExposure(1.05, 1.35);
  }

  setShadowEnabled(on) {
    if (this.galleryKey) this.galleryKey.castShadow = !!on;
  }

  _buildMaterials() {
    const geo = new THREE.SphereGeometry(0.52, 32, 20);
    const woodMap = woodTexture();
    const stoneMap = stoneTexture();
    const concreteMap = concreteTexture();
    const fabricMap = fabricTexture();
    const rubberMap = rubberTexture();
    const skinBump = skinBumpTexture();
    const skinMap = skinColorTexture();

    const defs = [
      ['Metal', 'metalness 1.0 · rough 0.18', () => new THREE.MeshStandardMaterial({ color: 0xc9cdd4, metalness: 1.0, roughness: 0.18, envMapIntensity: 1.35 })],
      ['Glass', 'transmission 1.0 · ior 1.5', () => new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: 0.03, transmission: 1.0, thickness: 0.65, ior: 1.5, transparent: false, envMapIntensity: 1.4 })],
      ['Rubber', 'rough 0.92 · metalness 0', () => new THREE.MeshStandardMaterial({ map: rubberMap, color: 0x9a9a9a, metalness: 0, roughness: 0.92 })],
      ['Plastic', 'rough 0.34 · clearcoat 0.5', () => new THREE.MeshPhysicalMaterial({ color: 0x2f6fed, metalness: 0, roughness: 0.34, clearcoat: 0.5, clearcoatRoughness: 0.2 })],
      ['Wood', 'rough 0.55 · grain map', () => new THREE.MeshStandardMaterial({ map: woodMap, metalness: 0, roughness: 0.55 })],
      ['Stone', 'rough 0.86 · blotch map', () => new THREE.MeshStandardMaterial({ map: stoneMap, color: 0xb8bcc0, metalness: 0, roughness: 0.86 })],
      ['Concrete', 'rough 0.9 · speckle map', () => new THREE.MeshStandardMaterial({ map: concreteMap, color: 0xb5b7b8, metalness: 0, roughness: 0.9 })],
      ['Water', 'rough 0.04 · clearcoat 1.0', () => new THREE.MeshPhysicalMaterial({ color: 0x0b3a55, metalness: 0.15, roughness: 0.04, clearcoat: 1.0, clearcoatRoughness: 0.03, envMapIntensity: 1.8 })],
      ['Fabric', 'sheen 1.0 · weave map', () => new THREE.MeshPhysicalMaterial({ map: fabricMap, metalness: 0, roughness: 0.95, sheen: 1.0, sheenColor: new THREE.Color(0xb9c9de), sheenRoughness: 0.7 })],
      ['Skin', 'rough 0.55 · sheen 0.35 (no SSS)', () => new THREE.MeshPhysicalMaterial({ map: skinMap, bumpMap: skinBump, bumpScale: 0.012, metalness: 0, roughness: 0.55, sheen: 0.35, sheenColor: new THREE.Color(0xff9d86), sheenRoughness: 0.5 })]
    ];

    const cols = 5;
    const spacingX = 1.62, rowY = [0.92, 2.36];
    defs.forEach((d, i) => {
      const row = Math.floor(i / cols), col = i % cols;
      const x = (col - (cols - 1) / 2) * spacingX;
      const y = rowY[row];
      const mat = d[2]();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, 0);
      mesh.castShadow = true;
      this.scene.add(mesh);
      const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, 0.12, 24), new THREE.MeshStandardMaterial({ color: 0x232830, roughness: 0.6, metalness: 0.2 }));
      pedestal.position.set(x, y - 0.6, 0);
      pedestal.receiveShadow = false; pedestal.castShadow = true;
      this.scene.add(pedestal);
      this.items.push({ name: d[0], params: d[1], position: new THREE.Vector3(x, y + 0.86, 0) });
    });
  }

  setExposure(exposure, envIntensity) {
    this.renderer.toneMappingExposure = exposure;
    this.scene.environmentIntensity = envIntensity;
  }

  update(dt) {
    this.time += dt;
    for (const m of this.scene.children) {
      if (m.isMesh && m.geometry && m.geometry.type === 'SphereGeometry' && m.position.z === 0) m.rotation.y += dt * 0.18;
    }
  }

  setAspect(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  dispose() { this.envRT && this.envRT.dispose && this.envRT.dispose(); }
}
