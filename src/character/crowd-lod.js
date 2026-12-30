/* =========================================================
   CROWD LOD, SIMULATION BUDGETS AND DENSITY (ticket ee59505c)

   Pure logic (no three.js): every character runs in one of three tiers —
   near (full model, facial, behaviour, reaction physics), medium (reduced
   animation / AI update rate, limited facial) and far (instanced silhouette,
   low-frequency behaviour, no mixer, no reaction physics). Tier choice uses
   the same distance and camera framing rules the room applied before, and a
   per-profile budget caps how many bodies may sit in each tier; surplus
   characters drop a tier by priority (forced interactions, dialogue, contact
   work and closer / on-screen bodies first).

   Density control decides which NPCs are spawned: employees first, then the
   rest, so a layout can be thinned without removing its workforce.
   ========================================================= */

export const CROWD_TIERS = ['near', 'medium', 'far'];

export const CROWD_TIER_SPECS = {
  near: {
    tier: 'near', lodDiv: 1, aiDiv: 1, facial: 'full', animation: true, physics: true,
    proxy: false, shadows: true, label: 'Near — full model, facial, behaviour and physics'
  },
  medium: {
    tier: 'medium', lodDiv: 2, aiDiv: 2, facial: 'limited', animation: true, physics: true,
    proxy: false, shadows: true, label: 'Medium — reduced animation and AI rate, limited facial'
  },
  far: {
    tier: 'far', lodDiv: 3, aiDiv: 3, facial: 'low', animation: false, physics: false,
    proxy: true, shadows: false, label: 'Far — instanced silhouette, low-frequency behaviour'
  }
};

export const CROWD_BUDGETS = {
  low: {
    profile: 'low', maxNpc: 16, nearLimit: 8, mediumLimit: 14, proxyCapacity: 16,
    maxAnimationUpdates: 16, maxAiUpdates: 16, maxFacialUpdates: 16, maxBrainsPerTick: 12,
    brainFarInterval: 0.9, density: 1
  },
  medium: {
    profile: 'medium', maxNpc: 22, nearLimit: 10, mediumLimit: 18, proxyCapacity: 22,
    maxAnimationUpdates: 22, maxAiUpdates: 22, maxFacialUpdates: 22, maxBrainsPerTick: 16,
    brainFarInterval: 0.75, density: 1
  },
  high: {
    profile: 'high', maxNpc: 30, nearLimit: 14, mediumLimit: 24, proxyCapacity: 30,
    maxAnimationUpdates: 30, maxAiUpdates: 30, maxFacialUpdates: 30, maxBrainsPerTick: 24,
    brainFarInterval: 0.6, density: 1
  }
};

export function crowdBudget(profileId) {
  const key = String(profileId || 'low');
  const base = CROWD_BUDGETS[key] || CROWD_BUDGETS.low;
  return Object.assign({}, base);
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* Distance / framing thresholds (metres). Kept identical to the room's
   previous near/far rules so visibility and framing do not jump, with a far
   radius that only catches bodies the camera cannot inspect closely. */
export const LOD_RANGES = {
  nearPlayer: 8, nearCamera: 6, nearOnScreen: 9,
  farPlayer: 15, farCamera: 12, onScreenDot: 0.55, onScreenAngle: 0.10
};

export function baseCrowdTier(e) {
  if (e.forced || e.isPlayer) return 'near';
  const r = LOD_RANGES;
  const dist = Number.isFinite(e.dist) ? e.dist : (Number.isFinite(e.playerDist) ? e.playerDist : Infinity);
  const cam = Number.isFinite(e.cameraDist) ? e.cameraDist : Infinity;
  if (dist <= r.nearPlayer || cam <= r.nearCamera || (e.onScreen && cam <= r.nearOnScreen)) return 'near';
  if (dist > r.farPlayer && cam > r.farCamera) return 'far';
  return 'medium';
}

/* Evaluate every live character for one perception pass.
   entries: [{ id, isPlayer, x, z, height, employee, forced }]
   opts: { profileId, budgets, view: { x, z, fx, fz } | null, player: { x, z } | null }
   Returns { assignments: [...], counts: { near, medium, far }, budgets }. */
export function evaluateCrowd(entries, opts = {}) {
  const budgets = Object.assign(crowdBudget(opts.profileId), opts.budgets || {});
  const view = opts.view || null;
  const player = opts.player || null;
  const nearLimit = Math.max(1, budgets.nearLimit || 8);
  const mediumLimit = Math.max(nearLimit, budgets.mediumLimit || 14);
  const r = LOD_RANGES;
  const rows = [];
  for (const e of entries) {
    const isPlayer = !!e.isPlayer;
    let dist = 0, cameraDist = Infinity, onScreen = false;
    if (!isPlayer) {
      if (player) dist = Math.hypot(e.x - player.x, e.z - player.z);
      if (view) {
        const vx = e.x - view.x, vz = e.z - view.z;
        cameraDist = Math.hypot(vx, vz);
        const len = cameraDist || 1;
        const dot = (vx * view.fx + vz * view.fz) / len;
        const angular = (e.height || 1.78) / Math.max(0.6, cameraDist);
        onScreen = dot > r.onScreenDot && angular > r.onScreenAngle;
      }
    }
    const forced = isPlayer || !!e.forced;
    let tier = baseCrowdTier({ forced, isPlayer, dist, cameraDist, onScreen });
    const priority = isPlayer ? 1000
      : (forced ? 800 : 0) + (e.employee ? 120 : 0) + (onScreen ? 60 : 0) +
        Math.max(0, 40 - (Number.isFinite(cameraDist) ? cameraDist : 40) * 2) +
        Math.max(0, 20 - (Number.isFinite(dist) ? dist : 40));
    rows.push({ id: e.id, isPlayer, tier, forced, priority, dist, cameraDist, onScreen });
  }
  const sorted = rows.slice().sort((a, b) => b.priority - a.priority || a.id - b.id);
  let near = 0, medium = 0;
  for (const row of sorted) {
    if (row.tier !== 'near') continue;
    // Forced bodies (dialogue, contact work, interactions, reactions) always
    // keep the full tier; the budget bounds the optional near cast around them.
    if (row.forced) continue;
    if (near < nearLimit) near++;
    else { row.tier = 'medium'; row.demoted = 'near-budget'; }
  }
  for (const row of sorted) {
    if (row.tier !== 'medium') continue;
    if (row.forced) continue;
    if (medium < mediumLimit) medium++;
    else { row.tier = 'far'; row.demoted = 'medium-budget'; }
  }
  const counts = { near: 0, medium: 0, far: 0 };
  const assignments = rows.map((row) => {
    counts[row.tier]++;
    const spec = CROWD_TIER_SPECS[row.tier];
    return {
      id: row.id, tier: row.tier, lodDiv: spec.lodDiv, aiDiv: spec.aiDiv,
      facial: spec.facial, animation: spec.animation, physics: spec.physics,
      proxy: spec.proxy, shadows: spec.shadows,
      priority: +row.priority.toFixed(1),
      dist: +row.dist.toFixed(2),
      cameraDist: Number.isFinite(row.cameraDist) ? +row.cameraDist.toFixed(2) : null,
      onScreen: row.onScreen, forced: row.forced, demoted: row.demoted || null
    };
  });
  return { assignments, counts, budgets, ranges: Object.assign({}, r) };
}

/* Spawn / despawn plan for a density fraction: employees are kept first, then
   the rest in a stable seeded order so thinning is deterministic. */
export function densityPlan(entries, density) {
  const d = clamp(Number.isFinite(density) ? density : 1, 0.15, 1);
  const ranked = entries.slice().sort((a, b) =>
    ((b.employee ? 1 : 0) - (a.employee ? 1 : 0)) ||
    ((b.priority || 0) - (a.priority || 0)) ||
    (a.id - b.id));
  const active = Math.max(1, Math.min(ranked.length, Math.round(ranked.length * d)));
  return {
    density: d, total: ranked.length, active,
    spawnIds: ranked.slice(0, active).map((e) => e.id),
    despawnIds: ranked.slice(active).map((e) => e.id)
  };
}

/* What the room reports for the crowd dashboard / Character Lab crowd view. */
export function summarizeCrowd(rows, opts = {}) {
  const counts = { near: 0, medium: 0, far: 0 };
  let spawned = 0, despawned = 0, proxies = 0, proxyGeometryTris = opts.proxyTris || 0;
  for (const r of rows) {
    if (!r.spawned) { despawned++; continue; }
    if (r.isPlayer) continue;
    spawned++;
    if (counts[r.tier] !== undefined) counts[r.tier]++;
    if (r.proxy) proxies++;
  }
  const budgets = Object.assign(crowdBudget(opts.profileId), opts.budgets || {});
  const forcedNear = rows.filter((r) => r.spawned && !r.isPlayer && r.tier === 'near' && r.forced).length;
  return {
    profile: budgets.profile, density: Number.isFinite(opts.density) ? opts.density : 1,
    counts, spawned, despawned, proxies, proxyGeometryTris,
    budget: budgets,
    withinBudget: counts.near <= budgets.nearLimit + Math.max(0, forcedNear - budgets.nearLimit) &&
      counts.medium <= budgets.mediumLimit && spawned <= budgets.maxNpc
  };
}
