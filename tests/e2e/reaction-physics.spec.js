import { test, expect } from '@playwright/test';
import { boot } from './helpers.js';

/* Character reaction physics in the room (ticket 8f63c4a9):
   impulse-driven hit reactions through spine/head/arms, stumble recovery with
   the Stumble clip, a collision-safe ragdoll-lite fall and get-up path, and
   spring secondary motion that settles back into the animated pose without
   fighting it. */
test('reaction physics in the room: hit impulses, stumble recovery, collision-safe fall/get-up and secondary motion', async ({ page }) => {
  test.setTimeout(900000);
  const errors = await boot(page, 'low');
  expect(errors).toEqual([]);
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    R.simulate(5);
    const rt = R.runtime;
    const plannerWas = rt.interactionPlanner.enabled;
    rt.interactionPlanner.enabled = false;
    const reportBefore = R.reactionReport();
    const RESTING = ['pause', 'idle', 'linger', 'avoid', 'observe', 'interact', 'turnToSeat', 'stepAside'];
    const npc = rt.list.find((c) => !c.isPlayer && !c.seat && !c.smartInteraction && c.reaction && c.anim && c.anim.current === 'Idle' && c.anim.available('Stumble') && c.sm && RESTING.includes(c.sm.currentName))
      || rt.list.find((c) => !c.isPlayer && !c.seat && !c.smartInteraction && c.reaction && c.anim && c.anim.current === 'Idle' && c.anim.available('Stumble'))
      || rt.list.find((c) => !c.isPlayer && !c.seat && c.reaction && c.anim);
    if (!npc) { rt.interactionPlanner.enabled = plannerWas; return { missing: true, report: reportBefore }; }
    rt.hold(npc);
    npc.wantYaw = npc.yaw;
    R.simulate(0.4);
    const frame = (n) => { for (let i = 0; i < n; i++) rt.update(1 / 60, 1 / 60); };
    const waitIdle = (maxFrames) => {
      for (let i = 0; i < maxFrames; i++) {
        rt.update(1 / 60, 1 / 60);
        if (npc.reaction.state === 'idle') return +((i + 1) / 60).toFixed(2);
      }
      return null;
    };
    const animBefore = npc.anim.current;

    // 1. Hit chest: directional impulse through spine, head and arms, then a
    //    bounded recovery back to the idle pose.
    const hitOk = R.hit(npc.id, 'hitChest', { strength: 1 });
    frame(10);
    const during = npc.reaction.debug();
    const hitRecovery = waitIdle(240);
    const hitInfo = npc.reaction.lastHit ? Object.assign({}, npc.reaction.lastHit) : null;
    frame(40);
    const afterHit = npc.reaction.debug();
    const animAfterHit = npc.anim.current;

    // 2. Stumble: plays the Stumble clip as a one-shot and recovers to stance.
    const stumbleOk = R.hit(npc.id, 'stumble', { strength: 1 });
    const stumbleClip = npc.anim.current;
    const stumbleClipName = npc.anim.clipName ? npc.anim.clipName() : null;
    const stumbleRecovery = waitIdle(300);
    const stumbleInfo = npc.reaction.lastHit ? Object.assign({}, npc.reaction.lastHit) : null;
    R.simulate(1.4);
    const animAfterStumble = npc.anim.current;

    // 3. Collision-safe fall + get-up path: the body tips over, the lowest
    //    bone never goes below the floor, the foot plant stays off while down.
    const fallOk = R.fall(npc.id, { dir: 'forward', speed: 1 });
    let fallen = false;
    for (let i = 0; i < 300; i++) {
      rt.update(1 / 60, 1 / 60);
      if (npc.reaction.fall.fallenAt !== null) { fallen = true; break; }
    }
    const fallDbg = npc.reaction.debug();
    const footContactsDuringFall = npc.footContacts && (npc.footContacts.L || npc.footContacts.R) ? 1 : 0;
    frame(6);
    const fallClear = npc.reaction.clearMin;
    const getUpOk = R.getUp(npc.id);
    const getupRecovery = waitIdle(300);
    frame(30);
    const afterFall = npc.reaction.debug();
    const fallInfo = npc.reaction.lastFall ? Object.assign({}, npc.reaction.lastFall) : null;
    const animAfterFall = npc.anim.current;
    const reportAfter = R.reactionReport();

    // Player fall/get-up too: the capsule holds still while the reaction owns
    // the body and movement logic resumes after.
    const player = rt.player;
    const pFall = R.fall('player', { dir: 'back', speed: 1 });
    let pFallen = false;
    for (let i = 0; i < 300; i++) {
      rt.update(1 / 60, 1 / 60);
      if (player.reaction.fall.fallenAt !== null) { pFallen = true; break; }
    }
    const pGetUp = R.getUp('player');
    let pIdle = false;
    for (let i = 0; i < 300; i++) {
      rt.update(1 / 60, 1 / 60);
      if (player.reaction.state === 'idle') { pIdle = true; break; }
    }
    const pDbg = player.reaction.debug();

    // 4. Secondary motion: spring-damper sway on spine, head and carried prop
    //    peaks and decays; after settling the reaction adds no pose offset.
    npc.reaction.reset();
    npc.reaction.kickSecondary(0.9, 0.4);
    let secSpine = 0, secHead = 0, secProp = 0;
    for (let i = 0; i < 60; i++) {
      rt.update(1 / 60, 1 / 60);
      const d = npc.reaction.debug();
      secSpine = Math.max(secSpine, Math.hypot(d.secondary.spine.x, d.secondary.spine.z));
      secHead = Math.max(secHead, Math.hypot(d.secondary.head.x, d.secondary.head.z));
      secProp = Math.max(secProp, Math.hypot(d.secondary.prop.x, d.secondary.prop.z));
    }
    for (let i = 0; i < 150; i++) rt.update(1 / 60, 1 / 60);
    const restDbg = npc.reaction.debug();
    const restMag = Math.hypot(restDbg.secondary.spine.x, restDbg.secondary.spine.z, restDbg.secondary.head.x, restDbg.secondary.head.z, restDbg.secondary.prop.x, restDbg.secondary.prop.z);
    rt.interactionPlanner.enabled = plannerWas;
    const finalReport = R.reactionReport();
    return {
      missing: false,
      reportBefore: { count: reportBefore.count, finite: reportBefore.finite, active: reportBefore.active },
      hitOk, duringTorso: during.torso.x, duringHead: during.head.x, duringArms: during.arms,
      hitRecovery, hitInfo, afterHit: { state: afterHit.state, torso: afterHit.torso.x, head: afterHit.head.x, finite: afterHit.finite }, animBefore, animAfterHit,
      stumbleOk, stumbleClip, stumbleClipName, stumbleRecovery, stumbleInfo, animAfterStumble,
      fallOk, fallen, fallAngle: fallDbg.fall.angle, fallClear, footContactsDuringFall, getUpOk, getupRecovery, fallInfo,
      afterFall: { state: afterFall.state, angle: afterFall.fall.angle, rootY: afterFall.fall.rootY, finite: afterFall.finite }, animAfterFall,
      reportAfter: { count: reportAfter.count, finite: reportAfter.finite, penetration: reportAfter.penetration, recovered: reportAfter.recovered, falls: reportAfter.falls.length, log: reportAfter.log.length, maxRecovery: reportAfter.maxRecovery },
      pFall, pFallen, pGetUp, pIdle, pFinite: pDbg.finite,
      secSpine: +secSpine.toFixed(4), secHead: +secHead.toFixed(4), secProp: +secProp.toFixed(4), restMag: +restMag.toFixed(4),
      finalReport: { count: finalReport.count, finite: finalReport.finite, penetration: finalReport.penetration },
      errors: R.errors.slice(0, 5)
    };
  });
  expect(r.errors).toEqual([]);
  if (r.missing) return;

  expect(r.reportBefore.count).toBeGreaterThanOrEqual(10);
  expect(r.reportBefore.finite).toBe(true);
  expect(r.reportBefore.active).toBe(0);

  // Hit reaction
  expect(r.hitOk).toBe(true);
  expect(Math.abs(r.duringTorso) + Math.abs(r.duringHead)).toBeGreaterThan(0.03);
  expect(r.hitRecovery, 'hit reaction returned to idle').not.toBeNull();
  expect(r.hitRecovery).toBeLessThanOrEqual(3.2);
  expect(r.hitInfo).toBeTruthy();
  expect(r.hitInfo.torsoPeak, 'torso recoil peak').toBeGreaterThan(0.1);
  expect(r.hitInfo.headPeak, 'head whiplash peak').toBeGreaterThan(0.04);
  expect(r.hitInfo.armPeak, 'arm flail peak').toBeGreaterThan(0.02);
  expect(r.hitInfo.recoveryTime).toBeLessThanOrEqual(2.6);
  expect(r.hitInfo.settled, 'hit springs settled').toBe(true);
  expect(r.afterHit.state).toBe('idle');
  expect(Math.abs(r.afterHit.torso)).toBeLessThan(0.05);
  expect(Math.abs(r.afterHit.head)).toBeLessThan(0.05);
  expect(r.afterHit.finite).toBe(true);
  expect(r.animAfterHit, 'animation state restored after the hit').toBe(r.animBefore);

  // Stumble
  expect(r.stumbleOk).toBe(true);
  expect(r.stumbleClip, 'Stumble clip played').toBe('Stumble');
  expect(r.stumbleClipName).toMatch(/^Stumble[MF]$/);
  expect(r.stumbleRecovery, 'stumble returned to idle').not.toBeNull();
  expect(r.stumbleRecovery).toBeLessThanOrEqual(3.2);
  expect(r.stumbleInfo).toBeTruthy();
  expect(r.stumbleInfo.settled).toBe(true);
  expect(r.animAfterStumble, 'gait controller restored after the stumble clip').not.toBe('Stumble');

  // Fall and get-up
  expect(r.fallOk).toBe(true);
  expect(r.fallen, 'ragdoll-lite fall tipped the body over').toBe(true);
  expect(Math.abs(r.fallAngle)).toBeGreaterThan(1.25);
  expect(r.footContactsDuringFall, 'foot plant released while down').toBe(0);
  expect(r.fallClear, 'lowest bone never went below the floor').not.toBeNull();
  expect(r.fallClear).toBeGreaterThanOrEqual(-0.01);
  expect(r.getUpOk).toBe(true);
  expect(r.getupRecovery, 'get-up completed').not.toBeNull();
  expect(r.getupRecovery, 'get-up rose smoothly, not snapped').toBeGreaterThanOrEqual(0.4);
  expect(r.getupRecovery).toBeLessThanOrEqual(3.4);
  expect(r.fallInfo).toBeTruthy();
  expect(r.fallInfo.fallTime).not.toBeNull();
  expect(r.fallInfo.recoveryTime).not.toBeNull();
  expect(r.fallInfo.minClear).toBeGreaterThanOrEqual(-0.01);
  expect(r.afterFall.state).toBe('idle');
  expect(Math.abs(r.afterFall.angle)).toBeLessThan(0.02);
  expect(Math.abs(r.afterFall.rootY)).toBeLessThan(0.02);
  expect(r.afterFall.finite).toBe(true);
  expect(['Idle', 'Walk', 'Jog', 'Run', 'Sprint', 'StartWalk', 'StopWalk', 'Accel', 'Decel', 'Turn', 'CrouchIdle']).toContain(r.animAfterFall);

  // Report and player path
  expect(r.reportAfter.count).toBe(r.reportBefore.count);
  expect(r.reportAfter.finite).toBe(true);
  expect(r.reportAfter.penetration).toBe(0);
  expect(r.reportAfter.recovered).toBeGreaterThanOrEqual(1);
  expect(r.reportAfter.falls).toBeGreaterThanOrEqual(1);
  expect(r.reportAfter.log).toBeGreaterThanOrEqual(3);
  expect(r.pFall).toBe(true);
  expect(r.pFallen).toBe(true);
  expect(r.pGetUp).toBe(true);
  expect(r.pIdle).toBe(true);
  expect(r.pFinite).toBe(true);

  // Secondary motion
  expect(r.secSpine, 'spine sway peak').toBeGreaterThan(0.03);
  expect(r.secHead, 'head sway peak').toBeGreaterThan(0.02);
  expect(r.secProp, 'carried-prop sway peak').toBeGreaterThan(0.02);
  expect(r.restMag, 'secondary motion decayed').toBeLessThan(Math.max(0.01, r.secSpine * 0.1));
  expect(r.finalReport.finite).toBe(true);
  expect(r.finalReport.penetration).toBe(0);
});
