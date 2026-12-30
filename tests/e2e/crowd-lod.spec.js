import { test, expect } from '@playwright/test';
import { boot } from './helpers.js';

/* Crowd LOD, simulation budgets, spawn/despawn density and procedural
   variation in the real room (ticket ee59505c): three LOD tiers driven by
   distance and camera framing, a per-profile budget ceiling, far-tier bodies
   drawn as one instanced silhouette mesh instead of skinned models, density
   thinning that keeps employees first, and a cast where no two NPCs share a
   variation or loop phase. */
test('crowd LOD, simulation budgets, density control and unique variation in the room', async ({ page }) => {
  test.setTimeout(900000);
  const errors = await boot(page, 'low');
  expect(errors).toEqual([]);
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    R.simulate(1.5);
    const rt = R.runtime;
    const out = {};
    const report0 = R.crowdReport();
    out.base = {
      count: report0.count, spawned: report0.spawned, despawned: report0.despawned,
      counts: report0.counts, withinBudget: report0.withinBudget,
      budget: { profile: report0.budget.profile, maxNpc: report0.budget.maxNpc, nearLimit: report0.budget.nearLimit, mediumLimit: report0.budget.mediumLimit, maxAnimationUpdates: report0.budget.maxAnimationUpdates, maxAiUpdates: report0.budget.maxAiUpdates },
      profiles: Object.keys(report0.budgets || {}).sort(),
      tierOrder: report0.tierOrder,
      proxyTris: rt.crowdProxy ? Math.round(rt.crowdProxy.triangles) : 0
    };
    out.rowsHaveFields = report0.rows.every((row) => typeof row.tier === 'string' && typeof row.spawned === 'boolean' && typeof row.proxy === 'boolean' && row.variation !== null);

    // Variation: every live NPC has its own signature, phases and voice.
    const vrep = R.variationReport();
    const npcIds = vrep.rows.map((v) => v.id);
    const signatures = new Set(vrep.rows.map((v) => v.signature));
    const sameModel = {};
    for (const v of vrep.rows) { if (!sameModel[v.model]) sameModel[v.model] = []; sameModel[v.model].push(v); }
    let sameModelDup = 0;
    for (const list of Object.values(sameModel)) {
      if (list.length < 2) continue;
      if (new Set(list.map((v) => v.signature)).size !== list.length) sameModelDup++;
      if (new Set(list.map((v) => v.gaitPhase)).size !== list.length) sameModelDup++;
      if (new Set(list.map((v) => v.idlePhase)).size !== list.length) sameModelDup++;
    }
    const charsByVariation = rt.list.filter((c) => !c.isPlayer).map((c) => ({
      id: c.id, hasVariation: !!c.variation, signatureHash: c.variation ? c.variation.signatureHash : null,
      facePhase: c.face ? +c.face.phase.toFixed(3) : null,
      faceResting: c.face ? c.face.baseExpression : null,
      voice: c.voice ? [c.voice.style, Number(c.voice.pitch).toFixed(2), Number(c.voice.rate).toFixed(2)].join(':') : null,
      gaitPhase: c.variation ? c.variation.gait.phase : null,
      idlePhase: c.variation ? c.variation.idle.phase : null,
      gaitCadence: c.variation ? c.variation.gait.cadence : null
    }));
    out.variation = {
      count: vrep.count, total: vrep.total, npcCount: npcIds.length,
      uniqueSignatures: signatures.size, duplicateSignatures: vrep.duplicateSignatures, allUnique: vrep.allUnique,
      sameModelDup, aspects: vrep.aspects, voices: vrep.voices, rests: vrep.rests,
      rows: vrep.rows.length, facesWithMorphs: rt.list.filter((c) => c.face && c.face.hasMorphs).length,
      charsMissingVariation: charsByVariation.filter((c) => !c.hasVariation).length,
      uniqueFacePhase: new Set(charsByVariation.map((c) => c.facePhase)).size,
      uniqueVoice: new Set(charsByVariation.map((c) => c.voice)).size,
      uniqueGaitPhase: new Set(charsByVariation.map((c) => +Number(c.gaitPhase).toFixed(3))).size,
      uniqueIdlePhase: new Set(charsByVariation.map((c) => +Number(c.idlePhase).toFixed(2))).size,
      resting: [...new Set(charsByVariation.map((c) => c.faceResting))]
    };

    // Far tier: move the player to the far corner and put the camera far away
    // so a distant NPC must become a far-tier instanced proxy.
    const savedView = rt.viewContext ? Object.assign({}, rt.viewContext) : null;
    const plannerWas = rt.interactionPlanner.enabled;
    rt.interactionPlanner.enabled = false;
    const calmStates = ['pause', 'idle', 'linger', 'observe', 'interact', 'avoid', 'stepAside'];
    const standers = rt.list.filter((c) => !c.isPlayer && !c.seat && !c.smartInteraction);
    const calm = standers.filter((c) => c.sm && calmStates.includes(c.sm.currentName));
    const pool = calm.length ? calm : standers;
    const target = pool.slice().sort((a, b) => (a.x + a.z) - (b.x + b.z))[0] || rt.list.find((c) => !c.isPlayer);
    rt.hold(target);
    target.wantYaw = target.yaw;
    rt.viewContext = { x: 500, z: 500, fx: 1, fz: 0, fov: 50, aspect: 0.5 };
    const bounds = rt.physics.bounds;
    R.teleport(bounds.maxX - 1.2, bounds.maxZ - 1.0);
    rt.input.canMove = false;
    R.simulate(0.5);
    const farReport = R.crowdReport();
    const farRow = farReport.rows.find((row) => row.id === target.id);
    const targetChar = rt.byId.get(target.id);
    const farStatsBefore = Object.assign({}, rt.crowdStats);
    const animBefore = targetChar.motionStats.animationUpdates;
    const aiBefore = targetChar.motionStats.aiUpdates;
    for (let i = 0; i < 30; i++) rt.update(1 / 60, 1 / 60);
    const animAfter = targetChar.motionStats.animationUpdates;
    const aiAfter = targetChar.motionStats.aiUpdates;
    out.far = {
      id: target.id,
      tier: farRow ? farRow.tier : null,
      proxy: farRow ? farRow.proxy : null,
      animation: farRow ? farRow.animation : null,
      physics: farRow ? farRow.physics : null,
      lodDiv: farRow ? farRow.lodDiv : null,
      aiDiv: farRow ? farRow.aiDiv : null,
      facial: farRow ? farRow.facial : null,
      hidden: farRow ? farRow.hidden : null,
      groupVisible: targetChar.group ? targetChar.group.visible : null,
      proxyActive: !!targetChar.proxyActive,
      proxyCount: farReport.proxyCount,
      meshCount: rt.crowdProxy ? rt.crowdProxy.mesh.count : -1,
      meshVisible: rt.crowdProxy ? rt.crowdProxy.mesh.visible : false,
      counts: farReport.counts,
      optionalNear: farReport.rows.filter((row) => !row.isPlayer && row.spawned && row.tier === 'near' && !row.forced).length,
      animDelta: animAfter - animBefore,
      aiDelta: aiAfter - aiBefore,
      nearCharsAnimating: rt.crowdStats.animationSkipped >= 0
    };

    // Back next to the target: full model returns, proxy count drops.
    R.teleport(targetChar.x + 1.1, targetChar.z);
    R.simulate(0.4);
    const nearReport = R.crowdReport();    const nearRow = nearReport.rows.find((row) => row.id === target.id);
    out.near = {
      tier: nearRow ? nearRow.tier : null,
      proxy: nearRow ? nearRow.proxy : null,
      groupVisible: targetChar.group ? targetChar.group.visible : null,
      proxyActive: !!targetChar.proxyActive,
      proxyCount: nearReport.proxyCount,
      lodDiv: nearRow ? nearRow.lodDiv : null,
      counts: nearReport.counts,
      optionalNear: nearReport.rows.filter((row) => !row.isPlayer && row.spawned && row.tier === 'near' && !row.forced).length,
      nearLimitOk: nearReport.rows.filter((row) => !row.isPlayer && row.spawned && row.tier === 'near' && !row.forced).length <= nearReport.budget.nearLimit,
      mediumLimitOk: nearReport.counts.medium <= nearReport.budget.mediumLimit,
      withinBudget: nearReport.withinBudget
    };
    if (savedView) rt.viewContext = savedView;
    rt.interactionPlanner.enabled = plannerWas;
    if (target) target.hold = false;

    // Density control: thin to 50%, verify employees are kept first and hidden
    // bodies lose actor/agent, then restore everyone without errors.
    const before = R.crowdReport();
    const employeesBefore = before.rows.filter((row) => !row.isPlayer && row.employee).length;
    const half = R.setCrowdDensity(0.5);
    R.simulate(0.6);
    const halfRep = R.crowdReport();
    const hiddenHalf = halfRep.rows.filter((row) => !row.isPlayer && !row.spawned);
    const hiddenVisible = hiddenHalf.filter((row) => {
      const ch = rt.byId.get(row.id);
      return ch && ch.group && ch.group.visible;
    }).length;
    const despawnedWithActor = hiddenHalf.filter((row) => {
      const ch = rt.byId.get(row.id);
      return ch && (ch.actor || ch.agent);
    }).length;
    const spawnedEmployees = halfRep.rows.filter((row) => !row.isPlayer && row.employee && row.spawned).length;
    const spawnedNonEmployees = halfRep.rows.filter((row) => !row.isPlayer && !row.employee && row.spawned).length;
    const full = R.setCrowdDensity(1);
    R.simulate(0.8);
    const fullRep = R.crowdReport();
    const actorsBack = fullRep.rows.filter((row) => !row.isPlayer && row.spawned).every((row) => {
      const ch = rt.byId.get(row.id);
      if (!(ch && ch.actor && ch.agent && ch.group)) return false;
      return row.proxy ? ch.group.visible === false : ch.group.visible === true;
    });
    const snap = R.runtime.snapshot();
    const finitePos = rt.list.every((c) => Number.isFinite(c.x) && Number.isFinite(c.z));
    out.density = {
      half, halfSpawned: halfRep.spawned, halfDespawned: halfRep.despawned,
      halfVisibleHidden: hiddenVisible, despawnedWithActor,
      spawnedEmployees, spawnedNonEmployees, employeesBefore,
      full, fullSpawned: fullRep.spawned, fullDespawned: fullRep.despawned,
      actorsBack, finitePos, snapChars: snap.chars.length,
      snapSpawned: snap.chars.filter((c) => c.spawned !== false).length,
      rows: halfRep.rows.slice(0, 4).map((row) => ({ id: row.id, tier: row.tier, spawned: row.spawned }))
    };

    // Performance counters: far-tier bodies cost fewer animation updates.
    out.stats = {
      animationUpdates: rt.crowdStats.animationUpdates,
      animationSkipped: rt.crowdStats.animationSkipped,
      aiUpdates: rt.crowdStats.aiUpdates,
      aiSkipped: rt.crowdStats.aiSkipped,
      facialUpdates: rt.crowdStats.facialUpdates,
      brainTicks: rt.crowdStats.brainTicks,
      brainSkipped: rt.crowdStats.brainSkipped,
      proxyCount: rt.crowdStats.proxyCount,
      near: rt.crowdStats.near, medium: rt.crowdStats.medium, far: rt.crowdStats.far
    };
    out.final = {
      count: R.crowdReport().count, withinBudget: R.crowdReport().withinBudget,
      variationUnique: R.variationReport().allUnique,
      errors: R.errors.slice(0, 5)
    };
    return out;
  });
  expect(r.final.errors).toEqual([]);

  // Base report and budgets
  expect(r.base.count).toBeGreaterThanOrEqual(10);
  expect(r.base.spawned).toBe(r.base.count - 1);
  expect(r.base.despawned).toBe(0);
  expect(r.base.withinBudget).toBe(true);
  expect(r.base.budget.profile).toBe('low');
  expect(r.base.budget.maxNpc).toBe(16);
  expect(r.base.budget.nearLimit).toBeLessThanOrEqual(r.base.budget.maxNpc);
  expect(r.base.budget.mediumLimit).toBeLessThanOrEqual(r.base.budget.maxNpc);
  expect(r.base.budget.maxAnimationUpdates).toBeGreaterThanOrEqual(1);
  expect(r.base.budget.maxAiUpdates).toBeGreaterThanOrEqual(1);
  expect(r.base.profiles).toEqual(['high', 'low', 'medium']);
  expect(r.base.tierOrder).toEqual(['near', 'medium', 'far']);
  expect(r.base.proxyTris).toBeGreaterThan(50);
  expect(r.base.proxyTris).toBeLessThan(8000);
  expect(r.rowsHaveFields).toBe(true);
  expect(r.base.counts.near + r.base.counts.medium + r.base.counts.far).toBe(r.base.spawned);

  // Variation
  expect(r.variation.count).toBe(r.variation.npcCount);
  expect(r.variation.allUnique).toBe(true);
  expect(r.variation.uniqueSignatures).toBe(r.variation.count);
  expect(r.variation.duplicateSignatures).toBe(0);
  expect(r.variation.sameModelDup).toBe(0);
  expect(r.variation.charsMissingVariation).toBe(0);
  expect(r.variation.uniqueGaitPhase).toBe(r.variation.count);
  expect(r.variation.uniqueIdlePhase).toBe(r.variation.count);
  expect(r.variation.uniqueVoice).toBe(r.variation.count);
  expect(r.variation.aspects.suit).toBeGreaterThanOrEqual(4);
  expect(r.variation.aspects.accessories).toBeGreaterThanOrEqual(2);
  expect(r.variation.uniqueFacePhase).toBe(r.variation.count);
  expect(r.variation.facesWithMorphs).toBe(r.variation.npcCount + 1);

  // Far tier proxy
  expect(r.far.tier, 'distant NPC became a far-tier body').toBe('far');
  expect(r.far.proxy).toBe(true);
  expect(r.far.animation).toBe(false);
  expect(r.far.physics).toBe(false);
  expect(r.far.facial).toBe('low');
  expect(r.far.lodDiv).toBe(3);
  expect(r.far.aiDiv).toBe(3);
  expect(r.far.hidden).toBe(true);
  expect(r.far.groupVisible).toBe(false);
  expect(r.far.proxyActive).toBe(true);
  expect(r.far.meshVisible).toBe(true);
  expect(r.far.meshCount).toBeGreaterThanOrEqual(1);
  expect(r.far.proxyCount).toBeGreaterThanOrEqual(1);
  expect(r.far.proxyCount).toBe(r.far.meshCount);
  expect(r.far.counts.far).toBeGreaterThanOrEqual(1);
  expect(r.far.animDelta, 'far tier runs no animation mixer').toBe(0);
  expect(r.far.aiDelta).toBeGreaterThanOrEqual(1);
  expect(r.far.aiDelta).toBeLessThanOrEqual(16);
  expect(r.far.optionalNear).toBeLessThanOrEqual(r.base.budget.nearLimit);
  expect(r.far.counts.medium).toBeLessThanOrEqual(r.base.budget.mediumLimit);

  // Near tier again
  expect(r.near.tier).toBe('near');
  expect(r.near.proxy).toBe(false);
  expect(r.near.groupVisible).toBe(true);
  expect(r.near.proxyActive).toBe(false);
  expect(r.near.lodDiv).toBe(1);
  expect(r.near.proxyCount).toBeLessThanOrEqual(r.far.proxyCount);
  expect(r.near.nearLimitOk).toBe(true);
  expect(r.near.optionalNear).toBeLessThanOrEqual(r.base.budget.nearLimit);
  expect(r.near.mediumLimitOk).toBe(true);
  expect(r.near.withinBudget).toBe(true);

  // Density
  expect(r.density.half.active).toBe(Math.round((r.base.spawned) * 0.5));
  expect(r.density.half.despawned).toBe(r.base.spawned - r.density.half.active);
  expect(r.density.halfVisibleHidden).toBe(0);
  expect(r.density.despawnedWithActor).toBe(0);
  expect(r.density.spawnedNonEmployees === 0 || r.density.spawnedEmployees >= Math.min(r.density.half.active, r.density.employeesBefore)).toBe(true);
  expect(r.density.full.changed).toBeGreaterThan(0);
  expect(r.density.fullSpawned).toBe(r.base.spawned);
  expect(r.density.fullDespawned).toBe(0);
  expect(r.density.actorsBack).toBe(true);
  expect(r.density.finitePos).toBe(true);
  expect(r.density.snapChars).toBe(r.base.count);
  expect(r.density.snapSpawned).toBe(r.base.count);

  // Counters
  expect(r.stats.animationUpdates).toBeGreaterThan(0);
  expect(r.stats.aiUpdates).toBeGreaterThan(0);
  expect(r.stats.facialUpdates).toBeGreaterThan(0);
  expect(r.stats.brainTicks).toBeGreaterThan(0);
  expect(r.final.withinBudget).toBe(true);
  expect(r.final.variationUnique).toBe(true);
});
