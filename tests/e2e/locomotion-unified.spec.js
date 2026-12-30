import { test, expect } from '@playwright/test';
import { boot } from './helpers.js';

/* Unified locomotion state set (ticket 7f4a5d66), built on the CC0 locomotion
   mocap clip pack (ebfcba90). The runtime selects clips from real velocity and
   heading against the body's facing, blends the forward gait space at its
   boundaries with stride warping, drives the weighted transitions, and keeps
   the contact solver, turn root and existing motion metrics intact. */
test.describe.configure({ mode: 'serial' });

test('unified locomotion: velocity and heading select gaits, blend space, crouch and jump', async ({ page }) => {
  test.setTimeout(900000);
  const errors = await boot(page, 'low');
  expect(errors).toEqual([]);
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    const rt = R.runtime;
    const p = rt.player;
    const base = { s: 0, sprint: false, canMove: true, yaw: 0, crouch: false, jump: false };
    R.simulate(6, { input: base });   // commuters reach their desks; open floor
    const drive = (input, seconds, step = 0.05) => {
      const seen = new Set();
      const n = Math.max(1, Math.round(seconds / step));
      let maxSpeed = 0, maxJumpY = 0, last = null;
      for (let i = 0; i < n; i++) {
        R.simulate(step, { input: Object.assign({}, base, input) });
        seen.add(p.anim.current);
        if (p.speed > maxSpeed) maxSpeed = p.speed;
        if ((p.jumpY || 0) > maxJumpY) maxJumpY = p.jumpY;
        last = p.anim.current;
      }
      return { seen: [...seen], maxSpeed: +maxSpeed.toFixed(3), maxJumpY: +maxJumpY.toFixed(3), end: last, state: p.anim.current, x: +p.x.toFixed(3), z: +p.z.toFixed(3), yaw: +p.yaw.toFixed(3) };
    };
    const rows = {};
    R.teleport(0, 7.1); R.simulate(0.4, { input: base });
    rows.walk = drive({ f: 0.55 }, 1.2);
    R.teleport(0, 7.1); R.simulate(0.3, { input: base });
    rows.jog = drive({ f: 1 }, 1.2);
    R.teleport(0, 7.1); R.simulate(0.3, { input: base });
    rows.sprint = drive({ f: 1, sprint: true }, 0.9);
    R.teleport(0, 4.6); R.simulate(0.3, { input: base });
    rows.back = drive({ f: -1 }, 0.9);
    R.teleport(0, 6.4); R.simulate(0.3, { input: base });
    rows.strafeLeft = drive({ s: -1 }, 0.8);
    R.teleport(0, 6.4); R.simulate(0.3, { input: base });
    rows.strafeRight = drive({ s: 1 }, 0.8);
    R.teleport(0, 6.4); R.simulate(0.3, { input: base });
    rows.crouchIdle = drive({ crouch: true }, 0.5);
    rows.crouchWalk = drive({ f: 1, crouch: true }, 1.0);
    // Jump: one press, then the full take-off → air → land arc back to Idle.
    R.teleport(0, 6.4); R.simulate(0.3, { input: base });
    const jumpSeen = new Set();
    let maxJumpY = 0, maxJumpStep = 0, prevY = 0;
    R.simulate(0.05, { input: Object.assign({}, base, { jump: true }) });
    jumpSeen.add(p.anim.current);
    maxJumpY = Math.max(maxJumpY, p.jumpY || 0);
    for (let i = 0; i < 40; i++) {
      R.simulate(0.05, { input: Object.assign({}, base, { jump: false }) });
      jumpSeen.add(p.anim.current);
      const y = p.jumpY || 0;
      if (y > maxJumpY) maxJumpY = y;
      maxJumpStep = Math.max(maxJumpStep, Math.abs(y - prevY));
      prevY = y;
    }
    rows.jump = { seen: [...jumpSeen], maxJumpY: +maxJumpY.toFixed(3), maxJumpStep: +maxJumpStep.toFixed(3), end: p.anim.current, jumpY: +(p.jumpY || 0).toFixed(3) };

    // Blend space and stride warping directly on the controller.
    p.anim.play('Walk', 0);
    const b = p.anim.forwardBoundaries();
    const warpWalk = p.anim.cadenceFor('Walk');
    p.anim.setSpeed(b[0]);
    const mix = p.anim.blendInfo();
    const sec = p.anim.blend && p.anim.blend.action ? p.anim.blend.action : null;
    const mixSec = sec ? {
      scale: +sec.getEffectiveTimeScale().toFixed(3),
      weight: +sec.getEffectiveWeight().toFixed(3),
      dur: sec.getClip ? +sec.getClip().duration.toFixed(3) : null,
      time: +sec.time.toFixed(3)
    } : null;
    p.anim.setSpeed(b[0] * 0.7);
    const onlyWalk = p.anim.blendInfo();
    const walkScale = +p.anim.clip('Walk').getEffectiveTimeScale().toFixed(3);
    const expectedWalkScale = +Math.max(0.5, Math.min(1.6, (b[0] * 0.7) / warpWalk)).toFixed(3);
    const bounds = b.map((v) => +v.toFixed(3));
    const cadences = {
      walk: +p.anim.cadenceFor('Walk').toFixed(3), jog: +p.anim.cadenceFor('Jog').toFixed(3),
      run: +p.anim.cadenceFor('Run').toFixed(3), sprint: +p.anim.cadenceFor('Sprint').toFixed(3),
      back: +p.anim.cadenceFor('WalkBack').toFixed(3), strafe: +p.anim.cadenceFor('StrafeLeft').toFixed(3),
      crouch: +p.anim.cadenceFor('CrouchWalk').toFixed(3)
    };
    R.teleport(0, 7.1); R.simulate(0.3, { input: base });
    return { rows, bounds, mix, mixSec, onlyWalk, walkScale, expectedWalkScale, cadences, errors: R.errors.slice(0, 5) };
  });
  expect(r.errors).toEqual([]);
  expect(r.bounds[0]).toBeLessThan(r.bounds[1]);
  expect(r.bounds[1]).toBeLessThan(r.bounds[2]);
  expect(r.cadences.walk).toBeLessThan(r.cadences.jog);
  expect(r.cadences.jog).toBeLessThan(r.cadences.run);
  expect(r.cadences.run).toBeLessThan(r.cadences.sprint);
  expect(r.cadences.back).toBeLessThan(r.cadences.walk);
  expect(r.cadences.strafe).toBeLessThan(r.cadences.walk);
  expect(r.cadences.crouch).toBeLessThan(r.cadences.walk);

  // Forward blend space: Walk (slow pressure), Jog (normal speed), Sprint.
  expect(r.rows.walk.end).toBe('Walk');
  expect(r.rows.walk.seen).toContain('StartWalk');
  expect(r.rows.walk.maxSpeed).toBeLessThan(r.bounds[0]);
  expect(r.rows.jog.end).toBe('Jog');
  expect(r.rows.jog.maxSpeed).toBeGreaterThan(r.bounds[0]);
  expect(r.rows.jog.maxSpeed).toBeLessThan(r.bounds[1]);
  expect(r.rows.sprint.end).toBe('Sprint');
  expect(r.rows.sprint.maxSpeed).toBeGreaterThan(r.bounds[2]);
  expect(r.rows.sprint.seen).toContain('Accel');
  // Heading: backward and strafe gaits, with the body kept on the camera axis.
  expect(r.rows.back.end).toBe('WalkBack');
  expect(r.rows.back.seen).toContain('WalkBack');
  expect(r.rows.back.z).toBeGreaterThan(4.9);
  expect(Math.abs(Math.atan2(Math.sin(r.rows.back.yaw - Math.PI), Math.cos(r.rows.back.yaw - Math.PI)))).toBeLessThan(0.5);
  expect(r.rows.strafeLeft.end).toBe('StrafeLeft');
  expect(r.rows.strafeLeft.x).toBeLessThan(-0.5);
  expect(r.rows.strafeRight.end).toBe('StrafeRight');
  expect(r.rows.strafeRight.x).toBeGreaterThan(0.5);
  // Crouch.
  expect(r.rows.crouchIdle.end).toBe('CrouchIdle');
  expect(r.rows.crouchWalk.end).toBe('CrouchWalk');
  expect(r.rows.crouchWalk.seen).toContain('CrouchWalk');
  expect(r.rows.crouchWalk.maxSpeed).toBeLessThan(r.rows.jog.maxSpeed * 0.7);
  // Jump.
  expect(r.rows.jump.seen).toContain('JumpStart');
  expect(r.rows.jump.seen).toContain('JumpAir');
  expect(r.rows.jump.seen).toContain('JumpLand');
  expect(r.rows.jump.end).toBe('Idle');
  expect(r.rows.jump.maxJumpY).toBeGreaterThan(0.25);
  expect(r.rows.jump.maxJumpY).toBeLessThan(0.7);
  expect(r.rows.jump.jumpY).toBe(0);
  expect(r.rows.jump.maxJumpStep).toBeLessThan(0.25);
  // Blend space + stride warping on the Walk|Jog boundary.
  expect(r.mix.primary).toBe('Walk');
  expect(r.mix.secondary).toBe('Jog');
  expect(r.mix.weight).toBeGreaterThan(0.9);
  expect(r.mix.weight).toBeLessThan(1.1);
  expect(Math.abs(r.mix.secondaryFraction - 0.5)).toBeLessThan(0.08);
  expect(r.mixSec).toBeTruthy();
  expect(r.mixSec.dur).toBeGreaterThan(0.2);
  expect(r.mixSec.scale).toBeGreaterThan(0.2);
  expect(Number.isFinite(r.mixSec.time)).toBe(true);
  expect(r.mixSec.weight).toBeGreaterThan(0.9);
  expect(r.onlyWalk.secondary).toBeNull();
  expect(Math.abs(r.walkScale - r.expectedWalkScale)).toBeLessThan(0.02);
});

test('unified locomotion: contacts, transitions, turn root and impact recovery stay intact', async ({ page }) => {
  test.setTimeout(900000);
  const errors = await boot(page, 'low');
  expect(errors).toEqual([]);
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    const rt = R.runtime;
    const p = rt.player;
    const base = { s: 0, sprint: false, canMove: true, yaw: 0, crouch: false, jump: false };
    R.simulate(6, { input: base });   // commuters reach their desks; open floor
    const resetFoot = () => {
      rt.footSlipSamples.length = 0;
      for (const ch of rt.list) {
        ch.footMetrics = { contacts: 0, contactsBySide: { L: 0, R: 0 }, slips: [], slipsBySide: { L: [], R: [] }, maxSlip: 0, releases: 0 };
        rt._releaseFootContacts(ch, 'test-reset');
      }
    };
    const p95 = (a) => {
      if (!a || !a.length) return null;
      const s = a.slice().sort((x, y) => x - y);
      return +s[Math.min(s.length - 1, Math.floor((s.length - 1) * 0.95))].toFixed(4);
    };
    const phase = (label, input, seconds) => {
      resetFoot();
      const n = Math.max(1, Math.round(seconds / 0.05));
      for (let i = 0; i < n; i++) R.simulate(0.05, { input: Object.assign({}, base, input) });
      return {
        label, anim: p.anim.current,
        contacts: p.footMetrics.contacts, releases: p.footMetrics.releases,
        samples: p.footMetrics.slips.length,
        p95: p95(p.footMetrics.slips), maxSlip: +p.footMetrics.maxSlip.toFixed(4)
      };
    };
    const gaitRows = [];
    R.teleport(0, 7.1); R.simulate(0.4, { input: base });
    gaitRows.push(phase('walk', { f: 1 }, 1.2));
    R.teleport(0, 4.4); R.simulate(0.4, { input: base });
    gaitRows.push(phase('walkBack', { f: -1 }, 0.9));
    R.teleport(-1.2, 6.6); R.simulate(0.4, { input: base });
    gaitRows.push(phase('strafeRight', { s: 1 }, 0.9));
    R.teleport(1.2, 6.6); R.simulate(0.4, { input: base });
    gaitRows.push(phase('strafeLeft', { s: -1 }, 0.9));
    R.teleport(0, 7.1); R.simulate(0.4, { input: base });
    gaitRows.push(phase('sprint', { f: 1, sprint: true }, 1.1));

    // Transition continuity sampled every rendered frame: pelvis world
    // position never jumps, every running action keeps a finite weight.
    R.teleport(0, 7.1); R.simulate(0.4, { input: base });
    let maxStep = 0, badWeights = 0, badPos = 0, prev = null;
    const states = new Set();
    const stepSample = () => {
      rt.update(1 / 60, 1 / 60);
      p.group.updateMatrixWorld(true);
      const hip = p.bones && p.bones.Bip01_Pelvis;
      const cur = hip ? [hip.matrixWorld.elements[12], hip.matrixWorld.elements[13], hip.matrixWorld.elements[14]] : null;
      if (cur) {
        if (!cur.every(Number.isFinite)) badPos++;
        if (prev) {
          const d = Math.hypot(cur[0] - prev[0], cur[1] - prev[1], cur[2] - prev[2]);
          if (d > maxStep) maxStep = d;
        }
        prev = cur;
      }
      states.add(p.anim.current);
      for (const a of Object.values(p.actions)) {
        if (a && a.isRunning && a.isRunning()) {
          const w = a.getEffectiveWeight();
          if (!Number.isFinite(w) || w < -1e-4 || w > 2.01) badWeights++;
        }
      }
    };
    rt.input = Object.assign({}, base, { canMove: true });
    for (let i = 0; i < 30; i++) stepSample();
    rt.input = Object.assign({}, base, { canMove: true, f: 1 });
    for (let i = 0; i < 65; i++) stepSample();
    rt.input = Object.assign({}, base, { canMove: true, f: 1, sprint: true });
    for (let i = 0; i < 30; i++) stepSample();
    rt.input = Object.assign({}, base, { canMove: true });
    for (let i = 0; i < 90; i++) stepSample();

    // Turn in place: Turn clip with a neutralised root (yaw never doubled).
    R.teleport(0, 4.0); R.look(Math.PI / 2, 0.4, 5.2);
    R.simulate(0.3, { input: Object.assign({}, base, { yaw: Math.PI / 2 }) });
    let maxYawStep = 0, sawTurn = false, sawIdleAgain = false, pyaw = p.yaw;
    for (let i = 0; i < 40; i++) {
      R.simulate(0.05, { input: Object.assign({}, base, { yaw: Math.PI / 2 }) });
      let d = p.yaw - pyaw; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
      maxYawStep = Math.max(maxYawStep, Math.abs(d)); pyaw = p.yaw;
      if (p.anim.current === 'Turn') sawTurn = true;
      if (sawTurn && p.anim.current === 'Idle') sawIdleAgain = true;
    }
    const turnAct = p.anim.clip('Turn');
    const turnClipInfo = turnAct && turnAct.getClip ? { name: turnAct.getClip().name, rootYawRemoved: !!turnAct.getClip().rootYawRemoved, rootYawDelta: turnAct.getClip().rootYawDelta || 0 } : null;

    // Impact recovery: sprinting into the west wall plays Stumble and/or Decel
    // once and recovers, with bounded steps and the body staying grounded.
    R.teleport(0, 2.75); R.simulate(0.3, { input: Object.assign({}, base, { s: -1, sprint: true }) });
    const impactSeen = new Set();
    let impactMaxStep = 0, prevPos = { x: p.x, z: p.z };
    for (let i = 0; i < 140; i++) {
      R.simulate(0.05, { input: Object.assign({}, base, { s: -1, sprint: true }) });
      impactSeen.add(p.anim.current);
      const d = Math.hypot(p.x - prevPos.x, p.z - prevPos.z);
      if (d > impactMaxStep) impactMaxStep = d;
      prevPos = { x: p.x, z: p.z };
    }
    return {
      gaitRows, maxStep: +maxStep.toFixed(4), badWeights, badPos, states: [...states],
      sawTurn, sawIdleAgain, maxYawStep: +maxYawStep.toFixed(4), turnClipInfo,
      impactSeen: [...impactSeen], impactMaxStep: +impactMaxStep.toFixed(4),
      endX: +p.x.toFixed(2), grounded: p.grounded, errors: R.errors.slice(0, 5)
    };
  });
  expect(r.errors).toEqual([]);
  for (const row of r.gaitRows) {
    expect(row.contacts, row.label + ' contacts: ' + JSON.stringify(row)).toBeGreaterThan(0);
    expect(row.p95, row.label + ' p95 slip: ' + JSON.stringify(row)).not.toBeNull();
    expect(row.p95, row.label + ' p95 slip: ' + JSON.stringify(row)).toBeLessThanOrEqual(0.02);
  }
  expect(r.badPos).toBe(0);
  expect(r.badWeights).toBe(0);
  expect(r.maxStep, 'pelvis world step across gait transitions').toBeLessThan(0.16);
  expect(r.maxStep).toBeGreaterThan(0.001);
  for (const k of ['Idle', 'StartWalk', 'Walk', 'Jog', 'Sprint', 'StopWalk']) {
    expect(r.states, 'states seen: ' + r.states.join(',')).toContain(k);
  }
  expect(r.sawTurn).toBe(true);
  expect(r.sawIdleAgain).toBe(true);
  expect(r.turnClipInfo.rootYawRemoved).toBe(true);
  expect(r.turnClipInfo.rootYawDelta).toBeGreaterThan(0.5);
  expect(r.maxYawStep).toBeLessThan(0.55);
  expect(r.impactSeen.includes('Stumble') || r.impactSeen.includes('Decel'), 'impact states: ' + r.impactSeen.join(',')).toBe(true);
  expect(r.impactMaxStep).toBeLessThan(0.3);
  expect(r.grounded).toBe(true);
  expect(r.endX).toBeLessThan(-12);
});
