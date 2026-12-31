import { test, expect } from '@playwright/test';
import { boot } from './helpers.js';

/* AAA NPC motion pass: the pieces added on top of the existing walk cycle,
   blend space, foot-plant IK and ragdoll-lite body —
     · a three-part jump (JumpStart → JumpAir → JumpLand) for every NPC, which
       can travel to a standing point,
     · motion warping (an eased, per-step path to an exact point, never a
       teleport) used by the jump and available on its own,
     · bullet time (the simulation clock scaled for every character at once),
     · eye adaptation (a bounded auto-exposure on the identity's authored
       exposure that follows the room's measured mid-tones),
     · the forward-vector audit: a moving body faces where it moves. */
test('AAA NPC pass: three-part jump, motion warping, bullet time, eye adaptation and forward-vector alignment', async ({ page }) => {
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
    const RESTING = ['pause', 'idle', 'linger', 'avoid', 'observe', 'interact', 'turnToSeat', 'stepAside'];
    const pick = () => rt.list.find((c) => !c.isPlayer && !c.seat && !c.smartInteraction && c.reaction && c.anim && c.anim.current === 'Idle' && c.sm && RESTING.includes(c.sm.currentName))
      || rt.list.find((c) => !c.isPlayer && !c.seat && !c.smartInteraction && c.reaction && c.anim && c.anim.current === 'Idle')
      || rt.list.find((c) => !c.isPlayer && !c.seat && !c.smartInteraction && c.anim);
    const step = () => rt.update(1 / 60, 1 / 60);

    // 1. Three-part NPC jump to a standing point ~0.9 m away. The horizontal
    //    travel is motion-warped, so the body crosses the gap in small steps
    //    while the arc rises and falls.
    const jumper = pick();
    let jump = null;
    if (jumper) {
      rt.hold(jumper);
      jumper.wantYaw = jumper.yaw;
      R.simulate(0.4);
      const tx = jumper.x + 0.9, tz = jumper.z;
      const n = rt.nav && rt.nav.nearestPoint ? rt.nav.nearestPoint(tx, tz) : null;
      const goal = n && n.success ? { x: n.point.x, z: n.point.z } : { x: tx, z: tz };
      const x0 = jumper.x, z0 = jumper.z;
      const started = R.jump(jumper.id, { x: goal.x, z: goal.z });
      const seen = new Set();
      let maxJumpY = 0, maxStep = 0, prevX = jumper.x, prevZ = jumper.z, cleared = false, finished = false;
      let land = { x: jumper.x, z: jumper.z, y: 0, anim: jumper.anim ? jumper.anim.current : null };
      for (let i = 0; i < 480; i++) {
        step();
        if (jumper.anim && jumper.anim.current) seen.add(jumper.anim.current);
        maxJumpY = Math.max(maxJumpY, jumper.jumpY || 0);
        maxStep = Math.max(maxStep, Math.hypot(jumper.x - prevX, jumper.z - prevZ));
        prevX = jumper.x; prevZ = jumper.z;
        if (!jumper.jumpState) {
          cleared = true; finished = true;
          land = { x: jumper.x, z: jumper.z, y: jumper.jumpY || 0, anim: jumper.anim ? jumper.anim.current : null };
          break;
        }
      }
      const jumpLog = R.qa.jumpLog().length;
      for (let i = 30; i > 0; i--) step();
      jump = {
        started, clips: [...seen], maxJumpY: +maxJumpY.toFixed(3), maxStep: +maxStep.toFixed(3),
        cleared, finished, jumpState: !!jumper.jumpState,
        y: +land.y.toFixed(3),
        dist: +Math.hypot(land.x - goal.x, land.z - goal.z).toFixed(3),
        travelled: +Math.hypot(land.x - x0, land.z - z0).toFixed(3),
        animAfter: land.anim,
        finite: Number.isFinite(jumper.x) && Number.isFinite(jumper.z),
        log: jumpLog
      };
    }

    // 2. Motion warping on its own: a short hop to a point 0.8 m away lands on
    //    it without a single large step.
    const warper = pick();
    let warp = null;
    if (warper) {
      rt.hold(warper);
      warper.wantYaw = warper.yaw;
      R.simulate(0.4);
      const tx = warper.x - 0.8, tz = warper.z;
      const n = rt.nav && rt.nav.nearestPoint ? rt.nav.nearestPoint(tx, tz) : null;
      const goal = n && n.success ? { x: n.point.x, z: n.point.z } : { x: tx, z: tz };
      const x0 = warper.x, z0 = warper.z;
      const requested = R.warpChar(warper.id, { x: goal.x, z: goal.z, duration: 0.5 });
      let maxStep = 0, prevX = warper.x, prevZ = warper.z, cleared = false;
      for (let i = 0; i < 240; i++) {
        step();
        maxStep = Math.max(maxStep, Math.hypot(warper.x - prevX, warper.z - prevZ));
        prevX = warper.x; prevZ = warper.z;
        if (!warper.motionWarp) { cleared = true; break; }
      }
      for (let i = 20; i > 0; i--) step();
      warp = {
        requested, cleared, maxStep: +maxStep.toFixed(3),
        dist: +Math.hypot(warper.x - goal.x, warper.z - goal.z).toFixed(3),
        moved: +Math.hypot(warper.x - x0, warper.z - z0).toFixed(3),
        log: R.qa.warpLog().length,
        finite: Number.isFinite(warper.x) && Number.isFinite(warper.z)
      };
    }

    // 3. Bullet time: the simulation clock runs slower for everyone (AI, crowd,
    //    animation, physics) while real time is untouched. The API and the
    //    Scene-controls switch share the same scale.
    const t0 = rt.time;
    for (let i = 0; i < 20; i++) step();
    const realSteps = rt.time - t0;
    const slowSet = R.setTimeScale(0.25);
    const t1 = rt.time;
    for (let i = 0; i < 20; i++) step();
    const slowSteps = rt.time - t1;
    const ratio = realSteps > 0 ? slowSteps / realSteps : null;
    const bullet = {
      slowSet, ratio: ratio === null ? null : +ratio.toFixed(3),
      on: R.bulletTime(true), onScale: rt.timeScale,
      off: R.bulletTime(false), offScale: rt.timeScale,
      clampedLow: R.setTimeScale(0.001), clampedHigh: R.setTimeScale(9)
    };
    R.setTimeScale(1);

    // 4. Eye adaptation: the meter reads finite mid-tones, the factor and its
    //    target sit inside the bounded stops, switching it off restores the
    //    identity's authored exposure and switching it on resumes adaptation.
    const eyeOn = R.qa.eyeAdapt ? R.qa.eyeAdapt() : null;
    const offState = R.setEyeAdaptation(false);
    const onState = R.setEyeAdaptation(true);
    const eye = eyeOn ? {
      enabled: eyeOn.enabled, factor: eyeOn.factor, target: eyeOn.target, min: eyeOn.min, max: eyeOn.max,
      p50: eyeOn.p50, p99: eyeOn.p99, display: eyeOn.display, samples: eyeOn.samples,
      exposure: eyeOn.exposure, base: eyeOn.base,
      off: { enabled: offState.enabled, factor: offState.factor, exposure: offState.exposure, base: offState.base },
      on: { enabled: onState.enabled }
    } : null;

    // 5. Forward-vector audit: every moving body faces the way it walks.
    rt.hold(jumper || rt.player); if (warper && warper !== jumper) rt.hold(warper);
    R.simulate(2.5);
    const dir = R.qa.direction ? R.qa.direction() : null;
    const dirReport = dir ? {
      count: dir.count, moving: dir.moving, worstAlign: dir.worstAlign,
      badRows: dir.rows.filter((r) => !Number.isFinite(r.align)).length,
      player: (dir.rows.find((r) => r.isPlayer) || {}).align
    } : null;

    // 6. Ragdoll-lite fall and get-up still works on an NPC next to the new
    //    jump/warp code, with the floor clearance intact.
    const faller = pick();
    let rag = null;
    if (faller) {
      const fell = R.fall(faller.id, { dir: 'forward', speed: 1 });
      let fallen = false;
      for (let i = 0; i < 300; i++) { step(); if (faller.reaction.fall.fallenAt !== null) { fallen = true; break; } }
      for (let i = 0; i < 6; i++) step();
      const clear = faller.reaction.clearMin;
      const gotUp = R.getUp(faller.id);
      let idle = false;
      for (let i = 0; i < 300; i++) { step(); if (faller.reaction.state === 'idle') { idle = true; break; } }
      const report = R.reactionReport();
      rag = { fell, fallen, angle: +faller.reaction.debug().fall.angle.toFixed(3), clear, gotUp, idle, finite: report.finite, penetration: report.penetration, count: report.count };
    }

    rt.interactionPlanner.enabled = plannerWas;
    return { jump, warp, bullet, eye, dir: dirReport, rag, errors: R.errors.slice(0, 5) };
  });
  expect(r.errors).toEqual([]);

  // 1. Three-part jump
  expect(r.jump, 'an idle NPC was available to jump').toBeTruthy();
  expect(r.jump.started).toBe(true);
  expect(r.jump.clips, 'take-off clip played').toContain('JumpStart');
  expect(r.jump.clips, 'airborne clip played').toContain('JumpAir');
  expect(r.jump.clips, 'landing clip played').toContain('JumpLand');
  expect(r.jump.maxJumpY, 'jump apex').toBeGreaterThan(0.2);
  expect(r.jump.maxJumpY, 'jump apex').toBeLessThan(0.7);
  expect(r.jump.cleared, 'jump state cleared after landing').toBe(true);
  expect(r.jump.finished).toBe(true);
  expect(r.jump.jumpState).toBe(false);
  expect(r.jump.y, 'landed on the floor').toBe(0);
  expect(r.jump.dist, 'landed on the warped target').toBeLessThan(0.15);
  expect(r.jump.travelled, 'covered the gap').toBeGreaterThan(0.4);
  expect(r.jump.maxStep, 'no teleport during the jump').toBeLessThan(0.25);
  expect(r.jump.animAfter, 'the jump clips handed the body back').not.toMatch(/^Jump/);
  expect(r.jump.finite).toBe(true);
  expect(r.jump.log).toBeGreaterThan(0);

  // 2. Motion warping
  expect(r.warp, 'an idle NPC was available to warp').toBeTruthy();
  expect(r.warp.requested).toBe(true);
  expect(r.warp.cleared).toBe(true);
  expect(r.warp.dist, 'warp ended on the target').toBeLessThan(0.15);
  expect(r.warp.moved, 'warp moved the body').toBeGreaterThan(0.4);
  expect(r.warp.maxStep, 'warp is an eased path, not a teleport').toBeLessThan(0.25);
  expect(r.warp.log).toBeGreaterThan(0);
  expect(r.warp.finite).toBe(true);

  // 3. Bullet time
  expect(r.bullet.slowSet).toBe(0.25);
  expect(r.bullet.ratio, 'simulation clock slowed by the scale').not.toBeNull();
  expect(r.bullet.ratio).toBeGreaterThan(0.1);
  expect(r.bullet.ratio).toBeLessThan(0.4);
  expect(r.bullet.on).toBe(true);
  expect(r.bullet.onScale).toBe(0.3);
  expect(r.bullet.off).toBe(false);
  expect(r.bullet.offScale).toBe(1);
  expect(r.bullet.clampedLow).toBe(0.05);
  expect(r.bullet.clampedHigh).toBe(2);

  // 4. Eye adaptation
  expect(r.eye, 'eye adaptation state available').toBeTruthy();
  expect(r.eye.enabled).toBe(true);
  expect(r.eye.min).toBeLessThan(1);
  expect(r.eye.max).toBeGreaterThan(1);
  expect(r.eye.factor).toBeGreaterThanOrEqual(r.eye.min);
  expect(r.eye.factor).toBeLessThanOrEqual(r.eye.max);
  expect(r.eye.target).toBeGreaterThanOrEqual(r.eye.min);
  expect(r.eye.target).toBeLessThanOrEqual(r.eye.max);
  expect(r.eye.base).toBeGreaterThan(0);
  expect(r.eye.exposure).toBeGreaterThan(0);
  if (r.eye.p50 !== null) {
    expect(r.eye.p50, 'meter read a median luminance').toBeGreaterThan(0);
    expect(r.eye.p99, 'meter read a highlight luminance').toBeGreaterThanOrEqual(r.eye.p50);
    expect(r.eye.display, 'display median derived from the meter').toBeGreaterThan(0);
  }
  expect(r.eye.off.enabled).toBe(false);
  expect(r.eye.off.factor).toBe(1);
  expect(Math.abs(r.eye.off.exposure - r.eye.off.base), 'switching it off restores the authored exposure').toBeLessThan(0.002);
  expect(r.eye.on.enabled).toBe(true);

  // 5. Forward-vector audit
  expect(r.dir, 'direction report available').toBeTruthy();
  expect(r.dir.count).toBeGreaterThanOrEqual(10);
  expect(r.dir.moving, 'some bodies were moving').toBeGreaterThanOrEqual(1);
  expect(r.dir.badRows).toBe(0);
  expect(r.dir.worstAlign, 'moving bodies face where they move').toBeGreaterThan(0.5);
  expect(r.dir.worstAlign).toBeLessThanOrEqual(1.001);

  // 6. Ragdoll-lite fall/get-up
  expect(r.rag, 'an idle NPC was available to fall').toBeTruthy();
  expect(r.rag.fell).toBe(true);
  expect(r.rag.fallen).toBe(true);
  expect(Math.abs(r.rag.angle)).toBeGreaterThan(1.25);
  expect(r.rag.clear).not.toBeNull();
  expect(r.rag.clear, 'lowest bone never went below the floor').toBeGreaterThanOrEqual(-0.01);
  expect(r.rag.gotUp).toBe(true);
  expect(r.rag.idle).toBe(true);
  expect(r.rag.finite).toBe(true);
  expect(r.rag.penetration).toBe(0);
  expect(r.rag.count).toBeGreaterThanOrEqual(10);
});
