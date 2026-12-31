/* =========================================================
   CHARACTER PERFORMANCE BUDGETS & SCALABILITY PROFILES
   (ticket 8575b17e)

   Pure budget tables for the character subsystem. The room measures its own
   character costs (simulation step, animation/mixer + face, physics, crowd
   and AI update passes, skeletal meshes, triangles, crowd tiers, renderer
   draw calls / textures, heap) and compares them to the active quality
   profile here. LOW/MEDIUM/HIGH scale population, LOD limits, update budgets
   and faces together with the rendering profile so a cheaper profile still
   keeps a convincing crowd.
   ========================================================= */
import { CROWD_BUDGETS, CROWD_TIER_SPECS } from './crowd-lod.js';
import { PROFILES } from '../quality.js';

/* Milliseconds are p95 per fixed step or presentation flush; counts and sizes
   are ceilings for the whole layout. Generous enough for a software-rendered
   CI browser while still bounding a regression (measured values are shown on
   the dashboard next to every budget). The animation / face presentation
   ceiling allows for the slow runners: the same low-profile room measures
   4-13 ms p95 on an idle desktop tab, up to 22 ms p95 when the machine is
   loaded, and crossed 14 ms p95 on the 2-core software-rendered CI job, so the
   ceiling sits at 28 ms; a failing row prints its measured value. The draw
   call ceiling holds the layout as it faces the room (~280 calls) and as the
   validation camera sees the glazing and skyline (~550 calls), so LOW sits at
   760 rather than 560. */
export const PERF_BUDGETS = {
  low: {
    profile: 'low',
    simMsP95: 22, animMsP95: 28, physicsMsP95: 10, crowdMsP95: 14, aiMsP95: 12, facialMsP95: 6,
    drawCalls: 760, triangles: 700000, textures: 380, geometries: 1100,
    skinnedMeshes: 64, bones: 1800, heapMB: 950, characters: 16
  },
  medium: {
    profile: 'medium',
    simMsP95: 30, animMsP95: 36, physicsMsP95: 14, crowdMsP95: 20, aiMsP95: 16, facialMsP95: 9,
    drawCalls: 1000, triangles: 1050000, textures: 440, geometries: 1400,
    skinnedMeshes: 92, bones: 2400, heapMB: 1250, characters: 22
  },
  high: {
    profile: 'high',
    simMsP95: 38, animMsP95: 46, physicsMsP95: 18, crowdMsP95: 26, aiMsP95: 20, facialMsP95: 12,
    drawCalls: 1300, triangles: 1700000, textures: 520, geometries: 1900,
    skinnedMeshes: 130, bones: 3200, heapMB: 1700, characters: 30
  }
};

export function perfBudget(profileId) {
  const key = String(profileId || 'low');
  return Object.assign({}, PERF_BUDGETS[key] || PERF_BUDGETS.low);
}

/* The three scalability profiles side by side: rendering profile data plus
   the character population / LOD / update budgets that go with it. */
export function scalabilityProfiles() {
  return ['low', 'medium', 'high'].map((id) => {
    const p = PROFILES[id];
    const crowd = CROWD_BUDGETS[id];
    return {
      id, label: p ? p.label : id,
      pixelRatio: p ? p.pixelRatio.max : null,
      shadowMap: p ? p.shadows.mapSize : null, shadowCasters: p ? p.shadows.npcCasters : null,
      ao: p ? p.ao.mode : null, bloom: p ? (p.bloom.enabled ? p.bloom.strength : 0) : null,
      maxNpc: crowd.maxNpc, nearLimit: crowd.nearLimit, mediumLimit: crowd.mediumLimit,
      proxyCapacity: crowd.proxyCapacity,
      maxAnimationUpdates: crowd.maxAnimationUpdates, maxAiUpdates: crowd.maxAiUpdates,
      brainFarInterval: crowd.brainFarInterval,
      facial: { near: CROWD_TIER_SPECS.near.facial, medium: CROWD_TIER_SPECS.medium.facial, far: CROWD_TIER_SPECS.far.facial },
      farProxy: CROWD_TIER_SPECS.far.proxy,
      physics: { near: CROWD_TIER_SPECS.near.physics, medium: CROWD_TIER_SPECS.medium.physics, far: CROWD_TIER_SPECS.far.physics },
      budget: perfBudget(id)
    };
  });
}

const METRIC_ROWS = [
  ['simMsP95', 'Simulation step p95', 'ms'],
  ['animMsP95', 'Animation + face presentation p95', 'ms'],
  ['physicsMsP95', 'Physics step p95', 'ms'],
  ['crowdMsP95', 'Crowd / perception pass p95', 'ms'],
  ['aiMsP95', 'Behaviour + utility AI pass p95', 'ms'],
  ['facialMsP95', 'Facial rig update p95', 'ms'],
  ['drawCalls', 'Renderer draw calls', ''],
  ['triangles', 'Triangles (renderer)', ''],
  ['textures', 'GPU textures', ''],
  ['geometries', 'GPU geometries', ''],
  ['skinnedMeshes', 'Skinned meshes', ''],
  ['bones', 'Skeleton bones', ''],
  ['heapMB', 'JS heap', 'MB'],
  ['characters', 'Characters in layout', '']
];

/* Compare one measured report to the profile budgets. Missing measurements
   (for example heap on Safari) are reported as not measured and do not fail
   the budget. */
export function evaluatePerfBudget(profileId, measured = {}) {
  const budget = perfBudget(profileId);
  const rows = [];
  for (const [key, label, unit] of METRIC_ROWS) {
    const limit = budget[key];
    const value = measured[key];
    const finite = Number.isFinite(value);
    const pass = !finite ? null : value <= limit;
    rows.push({
      key, label, unit, budget: limit,
      value: finite ? +value.toFixed(key.endsWith('MsP95') ? 3 : key === 'heapMB' ? 1 : 0) : null,
      pass,
      measured: finite
    });
  }
  const measuredRows = rows.filter((r) => r.pass !== null);
  const failed = measuredRows.filter((r) => r.pass === false);
  return {
    profile: budget.profile,
    budget,
    rows,
    measured: measuredRows.length,
    passed: measuredRows.filter((r) => r.pass).length,
    failed: failed.map((r) => r.key),
    withinBudget: failed.length === 0,
    unmeasured: rows.filter((r) => !r.measured).map((r) => r.key)
  };
}
