/* =========================================================
   AIGAMERIA REALISM ENGINE — quality profiles
   One table decides every rendering cost in the room. Nothing in the
   renderer, lighting or material code decides a budget on its own.

   A profile is intentionally explicit: if a feature is off, it is off
   *here*, and the active profile is always reported to the HUD and to
   window.ONE_ROOM.quality. Nothing is disabled silently.
   ========================================================= */

export const PROFILE_IDS = ['low', 'medium', 'high'];

/* Shadow map type names stay strings so this module has no three.js dependency
   and can be unit-tested without a WebGL context. */
export const PROFILES = {
  low: {
    id: 'low', label: 'Low', rank: 0,
    blurb: 'Mobile first: editorial film grade, SMAA edges, matte tactile materials, no screen-space AO.',
    pixelRatio: { base: 0.95, max: 1.0 },
    shadows: { mapSize: 1024, type: 'PCFSoftShadowMap', radius: 1.4, bias: -0.0006, normalBias: 0.06, npcCasters: 4 },
    ao: { mode: 'off' },
    bloom: { enabled: false, strength: 0, radius: 0, threshold: 1 },
    grade: { enabled: true, contrast: 1.055, saturation: 1.05, lift: 0.003, gamma: 1.0, vignette: 0.16, grain: 0.022, shadowTint: [0.97, 1.0, 1.04], highlightTint: [1.05, 1.01, 0.96] },
    smaa: true,
    environment: { size: 128, sigma: 0.035, intensity: 0.92 },
    contactShadows: { enabled: true, opacity: 0.56, reach: 0.7, y: 0.006 },
    npcContactShadows: { enabled: true, opacity: 0.56, size: 0.55 },
    glass: { transmission: false, dirt: true },
    texture: { scale: 0.75, anisotropy: 8, roughnessMaps: true },
    // Three cove fixtures and one upward bounce stay on even on the phone tier:
    // without any interior artificial light the far half of the room goes
    // unreadably dark, and four unshadowed lights cost far less than an area light.
    lights: { area: false, areaIntensity: 0, cove: 3, bounce: 1, interiorFill: 1.2 },
    shafts: { enabled: true, opacityScale: 0.85, dust: false },
    cast: { maxNpc: 16, shadowCastLimit: 6 },
    decor: { detailCull: 9 }
  },
  medium: {
    id: 'medium', label: 'Medium', rank: 1,
    blurb: 'Balanced: ground-truth AO, soft shadows, reflections, mild bloom.',
    pixelRatio: { base: 1.0, max: 1.5 },
    shadows: { mapSize: 2048, type: 'PCFSoftShadowMap', radius: 2.0, bias: -0.0005, normalBias: 0.045, npcCasters: 6 },
    ao: { mode: 'gtao', blendIntensity: 0.85, radius: 0.34, distanceExponent: 1.4, thickness: 0.6, scale: 1.0, samples: 10, denoise: { lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 8, rings: 2, samples: 12 } },
    bloom: { enabled: true, strength: 0.055, radius: 0.28, threshold: 2.4 },
    grade: { enabled: true, contrast: 1.06, saturation: 1.07, lift: 0.002, gamma: 1.0, vignette: 0.19, grain: 0.024, shadowTint: [0.965, 1.0, 1.045], highlightTint: [1.055, 1.012, 0.955] },
    smaa: true,
    environment: { size: 256, sigma: 0.025, intensity: 1.0 },
    contactShadows: { enabled: true, opacity: 0.55, reach: 0.7, y: 0.006 },
    npcContactShadows: { enabled: true, opacity: 0.55, size: 0.55 },
    glass: { transmission: false, dirt: true },
    texture: { scale: 0.8, anisotropy: 8, roughnessMaps: true },
    lights: { area: true, areaIntensity: 1.0, cove: 2, bounce: 0, interiorFill: 1.0 },    shafts: { enabled: true, opacityScale: 0.9, dust: true },
    cast: { maxNpc: 22, shadowCastLimit: 10 },
    decor: { detailCull: 18 }
  },
  high: {
    id: 'high', label: 'High', rank: 2,
    blurb: 'Desktop archviz: densest AO, large soft shadows, full interior IBL.',
    pixelRatio: { base: 1.0, max: 1.9 },
    shadows: { mapSize: 4096, type: 'PCFSoftShadowMap', radius: 3.0, bias: -0.00045, normalBias: 0.04, npcCasters: 12 },
    ao: { mode: 'gtao', blendIntensity: 1.0, radius: 0.45, distanceExponent: 1.6, thickness: 0.75, scale: 1.05, samples: 16, denoise: { lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 10, rings: 2, samples: 16 } },
    bloom: { enabled: true, strength: 0.075, radius: 0.32, threshold: 2.2 },
    grade: { enabled: true, contrast: 1.07, saturation: 1.08, lift: 0.002, gamma: 1.0, vignette: 0.22, grain: 0.028, shadowTint: [0.96, 1.0, 1.05], highlightTint: [1.06, 1.014, 0.95] },
    smaa: true,
    environment: { size: 256, sigma: 0.02, intensity: 1.05 },
    contactShadows: { enabled: true, opacity: 0.58, reach: 0.72, y: 0.006 },
    npcContactShadows: { enabled: true, opacity: 0.58, size: 0.56 },
    glass: { transmission: true, dirt: true },
    texture: { scale: 1.0, anisotropy: 16, roughnessMaps: true },
    lights: { area: true, areaIntensity: 1.25, cove: 4, bounce: 2, interiorFill: 1.0 },
    shafts: { enabled: true, opacityScale: 1.0, dust: true },
    cast: { maxNpc: 30, shadowCastLimit: 18 },
    decor: { detailCull: 30 }
  }
};

const LEGACY_ALIASES = { mobile: 'low', fast: 'low', desktop: 'high', ultra: 'high', normal: 'medium', medium: 'medium', low: 'low', high: 'high' };

export const STORAGE_KEY = 'aigemeria.quality';

/* ---------------------------------------------------------
   Capability probing
   --------------------------------------------------------- */
export function probeCapabilities(renderer) {
  const caps = {
    webgl: 0, gpu: 'unknown', gpuFamily: 'unknown', mobileGpu: false, softwareGpu: false,
    maxTextureSize: 2048, maxAnisotropy: 4, deviceMemory: 0, cores: 0, dpr: 1,
    coarsePointer: false, screenPx: 0, hardware: 'unknown'
  };
  try {
    if (renderer && renderer.capabilities) {
      caps.webgl = renderer.capabilities.isWebGL2 ? 2 : 1;
      caps.maxTextureSize = renderer.capabilities.maxTextureSize || 2048;
      caps.maxAnisotropy = renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 4;
    }
    const gl = renderer && renderer.getContext ? renderer.getContext() : null;
    if (gl) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const raw = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : '';
      if (raw) caps.gpu = raw;
    }
  } catch (e) { /* a missing debug extension is not an error */ }
  const g = caps.gpu.toLowerCase();
  caps.gpuFamily =
    /apple\s?gpu|apple m\d|metal/.test(g) ? 'apple' :
    /adreno/.test(g) ? 'adreno' :
    /mali/.test(g) ? 'mali' :
    /powervr|imagination/.test(g) ? 'powervr' :
    /nvidia|geforce|rtx|quadro/.test(g) ? 'nvidia' :
    /radeon|amd|rx\d/.test(g) ? 'amd' :
    /intel|iris|uhd|arc/.test(g) ? 'intel' :
    /swiftshader|llvmpipe|software/.test(g) ? 'software' : 'unknown';
  caps.softwareGpu = caps.gpuFamily === 'software';
  caps.mobileGpu = ['apple', 'adreno', 'mali', 'powervr'].includes(caps.gpuFamily);
  caps.deviceMemory = (navigator && navigator.deviceMemory) || 0;
  caps.cores = (navigator && navigator.hardwareConcurrency) || 0;
  caps.dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
  caps.coarsePointer = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  caps.screenPx = (typeof window !== 'undefined' ? Math.min(window.innerWidth, window.innerHeight) : 0) *
    (typeof window !== 'undefined' ? Math.min(window.innerWidth, window.innerHeight) : 0);
  caps.hardware = caps.coarsePointer ? 'touch' : 'pointer';
  return caps;
}

/* Pure decision function so the choice can be tested without a GPU. */
export function decideProfile(caps, override) {
  const want = override ? LEGACY_ALIASES[String(override).toLowerCase()] : null;
  if (want) return { id: want, source: 'manual', reason: 'manual override "' + override + '"' };
  if (caps.softwareGpu) return { id: 'low', source: 'auto', reason: 'software rasteriser detected' };
  if (caps.webgl && caps.webgl < 2) return { id: 'low', source: 'auto', reason: 'WebGL 2 unavailable (three r164 needs WebGL 2)' };
  if (caps.mobileGpu || caps.coarsePointer) {
    // Phones and tablets stay on LOW by default: the room has to remain usable
    // in Safari on an iPhone, and MEDIUM/HIGH are one tap away in the HUD.
    return { id: 'low', source: 'auto', reason: (caps.mobileGpu ? caps.gpuFamily + ' mobile GPU' : 'coarse pointer') + ' → mobile budget' };
  }
  const strong = (caps.deviceMemory >= 8 || caps.deviceMemory === 0) && caps.cores >= 8 &&
    ['nvidia', 'amd', 'apple'].includes(caps.gpuFamily) && caps.maxTextureSize >= 8192;
  if (strong) return { id: 'high', source: 'auto', reason: 'desktop GPU (' + caps.gpuFamily + '), ' + caps.cores + ' cores' };
  return { id: 'medium', source: 'auto', reason: 'desktop budget (' + (caps.gpuFamily === 'unknown' ? 'unreported GPU' : caps.gpuFamily) + ')' };
}

export function getProfile(id) { return PROFILES[LEGACY_ALIASES[String(id || '').toLowerCase()]] || PROFILES.medium; }

/* Pixel-ratio budget. A phone can select HIGH by hand, but 1.9× of a 3× retina
   panel is never a sane render target on a mobile GPU, so the budget is clamped
   again on mobile hardware — the profile still reports its own maximum. */
export function applyPixelRatioBudget(profile, dpr, mobileGpu) {
  const p = profile.pixelRatio;
  const ceiling = mobileGpu ? Math.min(p.max, 1.35) : p.max;
  return Math.min(Math.max(dpr, 0.75), ceiling) * (p.base / Math.min(p.base, 1));
}

export function readStoredOverride() {
  try { return window.localStorage.getItem(STORAGE_KEY); } catch (e) { return null; }
}

export function storeOverride(id) {
  try {
    if (id) window.localStorage.setItem(STORAGE_KEY, id);
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch (e) { /* private mode: the choice simply is not remembered */ }
}

export function readQueryOverride() {
  try { return new URLSearchParams(window.location.search).get('quality'); } catch (e) { return null; }
}

export function describeProfile(profile) {
  const f = [];
  f.push(profile.shadows.mapSize + '² shadows');
  if (profile.ao.mode !== 'off') f.push(profile.ao.mode.toUpperCase());
  if (profile.bloom.enabled) f.push('bloom');
  if (profile.grade.enabled) f.push('film grade');
  if (profile.smaa) f.push('SMAA');
  f.push('IBL ' + profile.environment.size + '²');
  if (profile.contactShadows.enabled) f.push('contact AO');
  if (profile.cast.shadowCastLimit) f.push(profile.cast.shadowCastLimit + ' shadow casters');
  return f.join(' · ');
}
