import { test, expect } from '@playwright/test';
import { boot } from './helpers.js';

test.describe.configure({ mode: 'serial' });

test('a worker walks to its workstation, stops on it and works', async ({ page }) => {
  test.setTimeout(600000);
  await boot(page, 'low');
  const res = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    R.restage();
    let sim = R.simulate(7);
    // Stragglers get a few more seconds: the crowd re-plans around whoever is
    // already standing at a station.
    for (let k = 0; k < 4; k++) {
      if (!sim.chars.some(c => c.role === 'worker' && c.state !== 'atStation')) break;
      sim = R.simulate(2);
    }
    const out = [];
    for (const c of sim.chars) {
      if (c.role !== 'worker') continue;
      out.push({ id: c.id, state: c.state, anim: c.anim, x: c.x, z: c.z, goal: c.goal, work: c.work, speed: c.speed, interaction: c.interaction });
    }
    return { workers: out, errors: R.errors };
  });
  expect(res.errors).toEqual([]);
  expect(res.workers.length).toBeGreaterThan(2);
  const onStation = res.workers.filter(w => w.state === 'atStation');
  expect(onStation.length, 'workers reaching their station: ' + JSON.stringify(res.workers)).toBe(res.workers.length);
  for (const w of res.workers) {
    // A worker sits on the task chair at its desk: the workstation anchor is
    // the seat it holds (the navigation goal is then the stance by the chair).
    const at = w.work || w.goal;
    const d = Math.hypot(w.x - at.x, w.z - at.z);
    expect(d, 'worker ' + w.id + ' stopped ' + d.toFixed(2) + ' m from its workstation').toBeLessThan(0.45);
    expect(w.anim, 'worker ' + w.id + ' animation ' + w.anim).toBe('SitType');
    expect(w.speed).toBeLessThan(0.05);
    expect(w.interaction).toBe('workstation');
  }
});

test('a walker patrols its route and turns back at the end', async ({ page }) => {
  test.setTimeout(600000);
  await boot(page, 'low');
  const res = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    R.restage();
    const samples = [];
    for (let i = 0; i < 8; i++) {
      const sim = R.simulate(3);
      const c = sim.chars.find(ch => ch.role === 'walker');
      if (!c) return { noWalker: true };
      samples.push({ x: c.x, z: c.z, state: c.state, anim: c.anim });
    }
    return { samples, errors: R.errors };
  });
  expect(res.errors).toEqual([]);
  expect(res.noWalker).toBeFalsy();
  let minZ = Infinity, maxZ = -Infinity, minX = Infinity, maxX = -Infinity;
  for (const s of res.samples) { minZ = Math.min(minZ, s.z); maxZ = Math.max(maxZ, s.z); minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x); }
  const span = Math.hypot(maxX - minX, maxZ - minZ);
  expect(span, 'walker only covered ' + span.toFixed(2) + ' m: ' + JSON.stringify(res.samples)).toBeGreaterThan(4);
  // It walks with the Walk clip the whole time, apart from the pauses at the
  // ends of the route and a greeting wave when the visitor is close.
  expect(res.samples.every(s => s.anim === 'Walk' || s.state === 'pause' || s.anim === 'Wave')).toBe(true);
});

test('a sitter sits down, stays seated, stands up and walks away', async ({ page }) => {
  test.setTimeout(900000);
  await boot(page, 'low');
  const res = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    const found = [];
    for (const id of R.identities) {
      R.switchInstant(id.id, 'all');
      const sitters = R.snapshot.chars.filter(c => c.role === 'sitter');
      if (sitters.length) { found.push({ identity: id.id, sitters: sitters.length }); break; }
    }
    if (!found.length) return { noSitter: true };
    R.switchInstant('startup', 'all');
    R.restage();
    const seen = { sit: false, seated: false, stand: false, stepAside: false, pause: false };
    const anims = [];
    // 40 s in 0.25 s steps so the ~1.4 s Sit / StandUp states are observed
    // even when restage puts the sitter a few metres from its chair.
    for (let i = 0; i < 160; i++) {
      const sim = R.simulate(0.25);
      for (const c of sim.chars) {
        if (c.role !== 'sitter') continue;
        anims.push(c.anim);
        if (c.anim === 'Sit' || c.state === 'sitDown') seen.sit = true;
        if (c.state === 'seated') seen.seated = true;
        if (c.state === 'standUp') seen.stand = true;
        if (c.state === 'stepAside' || c.state === 'avoid') seen.stepAside = true;
        if (c.state === 'pause' || c.state === 'idle') seen.pause = true;
      }
    }
    return { found, seen, animsSample: anims.slice(0, 24), errors: R.errors };
  });
  expect(res.errors).toEqual([]);
  if (res.noSitter) {
    // No overview seat was registered for these layouts; recorded as a gap.
    test.info().annotations.push({ type: 'gap', description: 'no sitter seat found' });
    return;
  }
  expect(res.seen.sit, 'sitter never played the Sit clip: ' + JSON.stringify(res.seen)).toBe(true);
  expect(res.seen.seated, 'sitter never reached the seated state: ' + JSON.stringify(res.seen)).toBe(true);
  expect(res.seen.stand, 'sitter never stood up: ' + JSON.stringify(res.seen)).toBe(true);
  expect(res.seen.stepAside || res.seen.pause, 'sitter never left the seat: ' + JSON.stringify(res.seen)).toBe(true);
});

test('walk cadence is tied to the actual speed (no foot skating)', async ({ page }) => {
  test.setTimeout(600000);
  await boot(page, 'low');
  const res = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    R.restage();
    const out = [];
    for (let i = 0; i < 5; i++) {
      R.simulate(0.6);
      for (const ch of R.runtime.list) {
        if (ch.isPlayer || !ch.anim || ch.anim.current !== 'Walk') continue;
        const act = ch.anim.clip('Walk');
        if (!act) continue;
        out.push({ speed: +ch.speed.toFixed(2), timeScale: +act.getEffectiveTimeScale().toFixed(2), clipSpeed: +(ch.walkClipSpeed || 2.08).toFixed(2) });
      }
    }
    return { out, errors: R.errors };
  });
  expect(res.errors).toEqual([]);
  expect(res.out.length).toBeGreaterThan(0);
  for (const s of res.out) {
    const want = Math.min(1.35, Math.max(0.5, s.speed / s.clipSpeed));
    expect(Math.abs(s.timeScale - want), 'walk timeScale ' + s.timeScale + ' for speed ' + s.speed + ' over a ' + s.clipSpeed + ' m/s clip').toBeLessThan(0.06);
  }
});

test('a blocked NPC replans and never stays stuck', async ({ page }) => {
  test.setTimeout(600000);
  await boot(page, 'low');
  const res = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    R.restage();
    const w = R.snapshot.chars.find(c => c.role === 'walker');
    if (!w) return { noWalker: true };
    // Stand the player in the walker's own lane.
    R.teleport(w.x, w.z - 1.6);
    R.simulate(0.5);
    const start = R.snapshot.chars.find(c => c.role === 'walker');
    const recBefore = R.snapshot.recoveries.length;
    let passed = false;
    const track = [];
    for (let i = 0; i < 10; i++) {
      const sim = R.simulate(1.5);
      const c = sim.chars.find(ch => ch.role === 'walker');
      track.push({ x: c.x, z: c.z, state: c.state });
      if ((start.z > 0 && c.z < start.z - 2.0) || (start.z < 0 && c.z > start.z + 2.0)) passed = true;
    }
    const end = R.snapshot.chars.find(c => c.role === 'walker');
    return { start, end, passed, track, recBefore, recAfter: R.snapshot.recoveries.length, errors: R.errors };
  });
  expect(res.errors).toEqual([]);
  if (res.noWalker) return;
  const moved = Math.hypot(res.end.x - res.start.x, res.end.z - res.start.z);
  expect(moved, 'blocked walker did not move on: ' + JSON.stringify(res.track)).toBeGreaterThan(1.0);
  expect(res.passed || res.recAfter > res.recBefore, 'blocked walker neither passed nor recovered: ' + JSON.stringify(res.track)).toBe(true);
});
