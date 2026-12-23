import { test, expect } from '@playwright/test';
import { boot } from './helpers.js';

/* Mission 03 — natural locomotion, NPC intelligence and animation
   transitions. Each test drives the real room in headless Chromium
   (software WebGL) and records a video with the Debug overlay on. */
test.use({ video: { mode: 'on', size: { width: 393, height: 852 } } });
test.describe.configure({ mode: 'serial' });

async function open(page, identity = 'startup', dept = 'all') {
  await boot(page, 'low');
  await page.evaluate(({ identity, dept }) => {
    const R = window.ONE_ROOM;
    R.switchInstant(identity, dept);
    const gate = document.getElementById('gate'); if (gate) gate.style.display = 'none';
    const hud = document.getElementById('hud'); if (hud) hud.classList.remove('is-hidden', 'is-intro');
    R.setDebug(true);
  }, { identity, dept });
}

test('walking accelerates and stops smoothly, with StartWalk and StopWalk', async ({ page }, testInfo) => {
  test.setTimeout(600000);
  await open(page);
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM; const rt = R.runtime;
    // Let the commuters reach their desks first, then measure the 3 m walk on
    // the open floor north of the pods: the gait, not a collision.
    R.simulate(6);
    R.teleport(0, 7.1);
    R.simulate(0.5);
    const speeds = [], anims = [];
    for (let i = 0; i < 30; i++) {
      R.simulate(0.05, { input: { f: 1, s: 0, sprint: false, canMove: true, yaw: 0 } });
      speeds.push(+rt.player.speed.toFixed(2));
      anims.push(rt.player.anim.current);
    }
    const stop = [];
    for (let i = 0; i < 30; i++) {
      R.simulate(0.05, { input: { f: 0, s: 0, sprint: false, canMove: true, yaw: 0 } });
      stop.push(+rt.player.speed.toFixed(2));
      anims.push(rt.player.anim.current);
    }
    return { speeds, stop, anims, errors: R.errors };
  });
  expect(r.errors).toEqual([]);
  // acceleration is progressive: no single 50 ms step jumps straight to full speed
  expect(r.speeds[0]).toBeLessThan(1.2);
  expect(r.speeds[r.speeds.length - 1]).toBeGreaterThan(1.8);
  for (let i = 1; i < r.speeds.length; i++) expect(r.speeds[i] - r.speeds[i - 1]).toBeLessThan(0.75);
  // deceleration is progressive and reaches a stop
  expect(r.stop[0]).toBeGreaterThan(1.0);
  expect(r.stop[r.stop.length - 1]).toBeLessThan(0.05);
  for (let i = 1; i < r.stop.length; i++) expect(r.stop[i - 1] - r.stop[i]).toBeLessThan(0.75);
  expect(r.anims).toContain('StartWalk');
  expect(r.anims).toContain('StopWalk');
  expect(r.anims).toContain('Walk');
  expect(r.anims).toContain('Idle');
  await page.screenshot({ path: testInfo.outputPath('M03-gait.png') });
});

test('the player turns in place with the Turn clip, at a bounded rate', async ({ page }, testInfo) => {
  test.setTimeout(600000);
  await open(page);
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM; const rt = R.runtime;
    R.teleport(0, 4.0);
    R.look(Math.PI / 2, 0.4, 5.2);
    R.simulate(0.3);
    const y0 = rt.player.yaw;
    let maxStep = 0, prev = rt.player.yaw, sawTurn = false, sawIdle = false;
    for (let i = 0; i < 40; i++) {
      // The camera looks along Math.PI / 2 (see R.look above): the player turns
      // in place to face that view direction.
      R.simulate(0.05, { input: { f: 0, s: 0, sprint: false, canMove: true, yaw: Math.PI / 2 } });
      const y = rt.player.yaw;
      let d = y - prev; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
      maxStep = Math.max(maxStep, Math.abs(d)); prev = y;
      if (rt.player.anim.current === 'Turn') sawTurn = true;
      if (rt.player.anim.current === 'Idle') sawIdle = true;
    }
    const moved = Math.abs(rt.player.yaw - y0);
    return { maxStep, moved, sawTurn, sawIdle, errors: R.errors };
  });
  expect(r.errors).toEqual([]);
  expect(r.sawTurn, 'the Turn clip never played while turning in place').toBe(true);
  expect(r.sawIdle, 'the player never settled back to Idle').toBe(true);
  expect(r.maxStep, 'yaw jumped in one 50 ms step: ' + r.maxStep * 180 / Math.PI + ' deg').toBeLessThan(0.55);
  expect(r.moved).toBeGreaterThan(0.3);
  await page.screenshot({ path: testInfo.outputPath('M03-turn.png') });
});

test('sitting down is a move to the chair, not a teleport', async ({ page }, testInfo) => {
  test.setTimeout(600000);
  await open(page);
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM; const rt = R.runtime;
    R.restage();
    const sitter = rt.list.find(c => !c.isPlayer && c.seat);
    if (!sitter) return { skip: true, errors: R.errors };
    const seat = sitter.seat;
    let maxJump = 0, prev = { x: sitter.x, z: sitter.z }, sawSit = false, sawSitIdle = false, maxGap = 0;
    // restage can put the sitter up to ~5 m from its approach and the
    // Rocketbox sit-down takes ~1.4 s, so allow 10 s (200 × 50 ms) to reach
    // Sitting Idle (the test is about the move, not the timing).
    for (let i = 0; i < 200; i++) {
      R.simulate(0.05);
      const p = { x: sitter.x, z: sitter.z };
      maxJump = Math.max(maxJump, Math.hypot(p.x - prev.x, p.z - prev.z));
      if (sitter.anim.current === 'Sit') sawSit = true;
      if (sitter.anim.current === 'SitIdle') sawSitIdle = true;
      prev = p;
      if (sawSitIdle) break;
    }
    const d = Math.hypot(sitter.x - seat.x, sitter.z - seat.z);
    const diff = Math.abs(Math.atan2(Math.sin(sitter.yaw - seat.ry), Math.cos(sitter.yaw - seat.ry)));
    return { skip: false, maxJump, sawSit, sawSitIdle, d, facingDiff: diff, state: sitter.sm.currentName, occupiedBy: seat.occupiedBy ? seat.occupiedBy.id : null, id: sitter.id, errors: R.errors };
  });
  expect(r.errors).toEqual([]);
  if (r.skip) return;
  expect(r.sawSit, 'the Sit clip never played').toBe(true);
  expect(r.sawSitIdle, 'the sitter never reached Sitting Idle').toBe(true);
  // the largest single 50 ms step while sitting is a move, not a teleport
  expect(r.maxJump, 'a teleport-sized jump of ' + r.maxJump.toFixed(2) + ' m while sitting').toBeLessThan(0.35);
  expect(r.d, 'sitter is not on the seat anchor').toBeLessThan(0.12);
  expect(r.facingDiff, 'sitter does not face along the chair').toBeLessThan(0.2);
  expect(r.occupiedBy).toBe(r.id);
  await page.screenshot({ path: testInfo.outputPath('M03-sit.png') });
});

test('NPC behaviour covers commuting, working, observing and talking', async ({ page }, testInfo) => {
  test.setTimeout(900000);
  await open(page, 'startup', 'all');
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM; const rt = R.runtime;
    R.restage();
    const seen = new Set(); const anims = new Set();
    // 140 s (560 × 0.25) covers the slowest desk worker's commute →
    // atStation → (interact for a standing worker) → observe cycle.
    for (let i = 0; i < 560; i++) {
      R.simulate(0.25);
      for (const c of rt.list) {
        if (c.isPlayer) continue;
        if (c.sm) seen.add(c.sm.currentName);
        if (c.anim) anims.add(c.anim.current);
      }
    }
    return { states: [...seen].sort(), anims: [...anims].sort(), errors: R.errors };
  });
  expect(r.errors).toEqual([]);
  expect(r.states, 'missing states: ' + JSON.stringify(r.states)).toEqual(expect.arrayContaining(['commute', 'atStation', 'observe']));
  expect(r.anims, 'missing animations: ' + JSON.stringify(r.anims)).toEqual(expect.arrayContaining(['Idle', 'Walk', 'SitType', 'SitIdle', 'Talk']));
  await page.screenshot({ path: testInfo.outputPath('M03-behaviour.png') });
});

test('a changed destination mid-walk is taken without getting stuck', async ({ page }, testInfo) => {
  test.setTimeout(600000);
  await open(page);
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM; const rt = R.runtime;
    R.restage();
    R.simulate(1);
    const w = rt.list.find(c => !c.isPlayer && c.role === 'walker');
    if (!w) return { skip: true, errors: R.errors };
    const g0 = { x: w.x, z: w.z };
    R.simulate(1);
    const mid = { x: w.x, z: w.z };
    // retarget the walker across the room
    const n = rt.nav.nearestPoint(-mid.x * 0.5, -mid.z * 0.5);
    const target = { x: n.point.x, z: n.point.z };
    rt.requestGoal(w, target.x, target.z, { tol: 0.4, speed: 1.3 });
    let pens = 0;
    for (let i = 0; i < 40; i++) pens += R.simulate(0.2).simulation.penetrations;
    const d = Math.hypot(w.x - target.x, w.z - target.z);
    return { skip: false, moved: Math.hypot(w.x - mid.x, w.z - mid.z), d, pens, state: w.sm.currentName, errors: R.errors };
  });
  expect(r.errors).toEqual([]);
  if (r.skip) return;
  expect(r.moved, 'the walker did not walk to the new destination').toBeGreaterThan(2.0);
  expect(r.pens, 'interpenetration after the destination change').toBe(0);
  await page.screenshot({ path: testInfo.outputPath('M03-retarget.png') });
});
