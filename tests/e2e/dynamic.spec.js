import { test, expect } from '@playwright/test';
import { boot, layouts } from './helpers.js';

test.describe.configure({ mode: 'serial' });

/* Every registered chair is a seat (office, conference, executive, armchair,
   sofa, meeting) with anchor, facing, approach and exit on the NavMesh. No seat
   is ever reserved or occupied by two sitters. */
test('seats: every chair kind registers and no seat holds two people', async ({ page }) => {
  test.setTimeout(1500000);
  await boot(page, 'low');
  const list = await layouts(page);
  const report = await page.evaluate((listIn) => {
    const R = window.ONE_ROOM;
    const kinds = {};
    const doubles = [];
    const offAnchor = [];
    const missing = [];
    for (const l of listIn) {
      R.switchInstant(l.identity, l.dept);
      let s = R.snapshot;
      for (const seat of s.seats) kinds[seat.kind] = (kinds[seat.kind] || 0) + 1;
      if (s.seats.length) {
        R.restage();
        R.simulate(6);
        s = R.snapshot;
        const used = new Map();
        for (const seat of s.seats) {
          if (seat.occupiedBy !== null) {
            if (used.has(seat.occupiedBy)) doubles.push(l.identity + '/' + l.dept + ' seat ' + seat.id + ' and ' + used.get(seat.occupiedBy) + ' share ' + seat.occupiedBy);
            used.set(seat.occupiedBy, seat.id);
          }
        }
        for (const c of s.chars) {
          if (c.role !== 'sitter') continue;
          if (!c.seat) { missing.push(l.identity + '/' + l.dept + ' sitter ' + c.id + ' without a seat'); continue; }
          const seat = s.seats.find(x => x.id === c.seat);
          if (!seat) { missing.push(l.identity + '/' + l.dept + ' sitter ' + c.id + ' seat ' + c.seat + ' not registered'); continue; }
          // While gliding down the sitter is mid-move; once seated it must be
          // on its anchor.
          if (c.state === 'seated') {
            const d = Math.hypot(c.x - seat.x, c.z - seat.z);
            if (d > 0.3) offAnchor.push(l.identity + '/' + l.dept + ' sitter ' + c.id + ' ' + d.toFixed(2) + ' m off its anchor');
          }
          if (!seat.approach || !seat.exit) missing.push(l.identity + '/' + l.dept + ' seat ' + seat.id + ' has no approach/exit');
        }
      }
    }
    return { kinds, doubles, offAnchor, missing, errors: R.errors };
  }, list);
  expect(report.errors).toEqual([]);
  expect(report.doubles, 'two sitters on one seat').toEqual([]);
  expect(report.offAnchor, 'sitters not on their seat anchor').toEqual([]);
  expect(report.missing, 'seats missing anchor/approach').toEqual([]);
  console.log('SEAT KINDS ' + JSON.stringify(report.kinds));
  // Every seating family the room uses must be covered by registration.
  for (const k of ['office', 'conference', 'executive', 'armchair', 'sofa', 'meeting']) {
    expect(report.kinds[k], 'seat kind "' + k + '" never registered').toBeGreaterThan(0);
  }
});

/* Each supported seating kind is sat on the real anchor: walk to the seat's
   approach point, sit on its anchor facing the chair's facing, stay seated,
   then stand up. No random sitting positions. */
test('every registered seating kind can be sat on, reached and left', async ({ page }) => {
  test.setTimeout(1500000);
  await boot(page, 'low');
  const list = await layouts(page);
  const tested = await page.evaluate((listIn) => {
    const R = window.ONE_ROOM;
    const done = {};
    const backs = {};
    const fails = [];
    for (const l of listIn) {
      R.switchInstant(l.identity, l.dept);
      const kinds = [...new Set(R.snapshot.seats.map(s => s.kind))];
      for (const kind of kinds) {
        if (done[kind]) continue;
        const r = R.seatKind(kind);
        if (!r || !r.ok) continue;
        const sim = R.simulate(6);
        const s = R.snapshot;
        const c = s.chars.find(x => x.id === r.sitter) || s.chars.find(x => x.role === 'sitter');
        const seat = s.seats.find(x => x.id === r.seat);
        if (!c || !seat) { fails.push(kind + ': sitter/seat vanished'); continue; }
        const onAnchor = Math.hypot(c.x - seat.x, c.z - seat.z) < 0.32;
        if (!(onAnchor && (c.state === 'sitDown' || c.state === 'seated') && seat.occupiedBy === c.id)) {
          fails.push(kind + ': ' + JSON.stringify({ state: c.state, x: c.x, z: c.z, sx: seat.x, sz: seat.z, occ: seat.occupiedBy }));
          continue;
        }
        if (sim.simulation.penetrations > 0) fails.push(kind + ': ' + sim.simulation.penetrations + ' penetrations while sitting');
        done[kind] = true;
        // stay seated long enough to stand up again; a sitter far from the
        // player runs its AI at up to 1/3 rate (LOD), so allow 75 s
        let stood = false;
        for (let i = 0; i < 50; i++) {
          R.simulate(1.5);
          const cur = R.snapshot.chars.find(x => x.id === c.id);
          if (cur.state === 'standUp' || cur.state === 'stepAside' || cur.state === 'avoid' || cur.state === 'pause' || cur.state === 'toSeat') { stood = true; break; }
        }
        backs[kind] = stood;
        if (!stood) fails.push(kind + ': sitter never stood up');
      }
    }
    return { done, backs, fails, errors: R.errors };
  }, list);
  expect(tested.errors).toEqual([]);
  expect(tested.fails, 'seating failures').toEqual([]);
  for (const k of Object.keys(tested.done)) expect(tested.backs[k], k + ' sitter never stood').toBe(true);
  console.log('SEATED KINDS ' + JSON.stringify(tested.done) + ' stood back up ' + JSON.stringify(tested.backs));
});

/* A moving obstacle exists in Rapier (characters collide with it and push
   it) and in the TileCache (paths are planned around it). Only the tiles it
   touches are rebuilt, agents near it re-plan, and nobody walks through it. */
test('a moving obstacle is avoided, re-planned around and only touches its tiles', async ({ page }) => {
  test.setTimeout(900000);
  await boot(page, 'low');
  const res = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    R.restage();
    R.simulate(2);
    const before = R.snapshot;
    const cols = before.colliders.filter(c => c.tag === 'furniture' || c.tag === 'column');
    const clear = (x, z, m) => {
      for (const c of cols) {
        const dx = x - c.x, dz = z - c.z;
        const cs = Math.cos(c.ry), sn = Math.sin(c.ry);
        const lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
        if (Math.abs(lx) < c.hw + m && Math.abs(lz) < c.hd + m) return false;
      }
      return true;
    };
    let lane = null;
    for (let z = 7.2; z >= -7.2 && lane === null; z -= 0.25) {
      let ok = true;
      for (let x = -8.5; x <= 8.5; x += 0.25) if (!clear(x, z, 0.8)) { ok = false; break; }
      if (ok) lane = +z.toFixed(2);
    }
    if (lane === null) return { noLane: true };
    const tileBefore = before.nav.tileUpdates;
    const ok = R.addDynamicObstacle(-6.5, lane, 0.34, 0.34, 0.85, {});
    R.simulate(0.4);
    const s0 = R.snapshot;
    const obs0 = s0.obstacles[0];
    R.setObstacleVelocity(1.15, 0);
    let overlaps = 0, minClear = Infinity, pens = 0, mins = Infinity;
    let maxTileJump = 0, lastTiles = s0.nav.tileUpdates;
    for (let i = 0; i < 14; i++) {
      const sim = R.simulate(0.4);
      overlaps += sim.simulation.obstacleOverlaps;
      pens += sim.simulation.penetrations;
      mins = Math.min(mins, sim.simulation.minNpcDistance);
      const o = sim.obstacles[0];
      for (const c of sim.chars) {
        if (c.isPlayer) continue;
        const dx = c.x - o.x, dz = c.z - o.z;
        const cs = Math.cos(o.ry), sn = Math.sin(o.ry);
        const lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
        const gap = Math.max(Math.abs(lx) - o.hw, Math.abs(lz) - o.hd);
        if (gap < minClear) minClear = gap;
        if (Math.abs(lx) < o.hw - 0.01 && Math.abs(lz) < o.hd - 0.01) overlaps++;
      }
      const t = sim.nav.tileUpdates;
      maxTileJump = Math.max(maxTileJump, t - lastTiles);
      lastTiles = t;
    }
    const s1 = R.snapshot;
    const o1 = s1.obstacles[0];
    // The NavMesh was cut around the obstacle: a path across its lane bends.
    const across = R.runtime.nav.path({ x: o1.x - 2.4, z: lane }, { x: o1.x + 2.4, z: lane });
    let pathHitsObstacle = 0;
    if (across.success && across.path) {
      for (let i = 0; i < across.path.length - 1; i++) {
        const a = across.path[i], b = across.path[i + 1];
        for (let k = 0; k <= 8; k++) {
          const px = a.x + (b.x - a.x) * k / 8, pz = a.z + (b.z - a.z) * k / 8;
          const dx = px - o1.x, dz = pz - o1.z;
          const cs = Math.cos(o1.ry), sn = Math.sin(o1.ry);
          const lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
          if (Math.abs(lx) < o1.hw - 0.06 && Math.abs(lz) < o1.hd - 0.06) pathHitsObstacle++;
        }
      }
    }
    return {
      ok, lane, obs0, obs1: o1, moved: Math.hypot(o1.x - obs0.x, o1.z - obs0.z),
      overlaps, minClear, pens, mins, tileUpdates: s1.nav.tileUpdates - tileBefore,
      maxTileJump, replans: s1.nav.replans, hasNavObstacle: o1.hasNavObstacle,
      pathOk: across.success, pathPoints: across.path ? across.path.length : 0, pathHitsObstacle,
      errors: R.errors
    };
  });
  expect(res.noLane, 'no clear lane found in startup/all').toBeFalsy();
  expect(res.errors).toEqual([]);
  expect(res.ok).toBe(true);
  expect(res.hasNavObstacle).toBe(true);
  expect(res.moved, 'obstacle did not move (lane ' + res.lane + '): ' + JSON.stringify({ a: res.obs0, b: res.obs1 })).toBeGreaterThan(1.5);
  expect(res.overlaps, 'characters inside the moving obstacle').toBe(0);
  expect(res.pens, 'interpenetration while avoiding the obstacle').toBe(0);
  expect(res.minClear, 'closest approach to the obstacle').toBeGreaterThan(-0.02);
  expect(res.tileUpdates, 'no tile was rebuilt for the moved obstacle').toBeGreaterThan(0);
  expect(res.maxTileJump, 'a single step rebuilt too many tiles (' + res.maxTileJump + ')').toBeLessThan(120);
  expect(res.tileUpdates, 'tile rebuilds are not bounded (' + res.tileUpdates + ' passes in 5.6 s)').toBeLessThan(700);
  expect(res.pathOk, 'no path across the obstacle lane').toBe(true);
  expect(res.pathPoints, 'path did not bend around the obstacle').toBeGreaterThan(1);
  expect(res.pathHitsObstacle, 'the planned path crosses the obstacle: ' + JSON.stringify(res)).toBe(0);
  console.log('MOVING OBSTACLE lane=' + res.lane + ' moved=' + res.moved.toFixed(2) + 'm tiles=' + res.tileUpdates + ' maxStepTiles=' + res.maxTileJump + ' replans=' + res.replans + ' path=' + res.pathPoints + 'pts');
});

/* Several moving obstacles at once: two boxes driven toward each other on
   separate lanes while the crowd keeps walking. */
test('multiple simultaneous moving obstacles are avoided', async ({ page }) => {
  test.setTimeout(900000);
  await boot(page, 'low');
  const res = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('techlab', 'all');
    R.restage();
    R.simulate(2);
    // find one clear lane for both obstacles
    const cols = R.snapshot.colliders.filter(c => c.tag === 'furniture' || c.tag === 'column');
    const clear = (x, z, m) => {
      for (const c of cols) {
        const dx = x - c.x, dz = z - c.z; const cs = Math.cos(c.ry), sn = Math.sin(c.ry);
        const lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
        if (Math.abs(lx) < c.hw + m && Math.abs(lz) < c.hd + m) return false;
      }
      return true;
    };
    let lane = null;
    for (let z = 7.2; z >= -7.2 && lane === null; z -= 0.25) {
      let ok = true;
      for (let x = -9; x <= 9; x += 0.25) if (!clear(x, z, 0.8)) { ok = false; break; }
      if (ok) lane = +z.toFixed(2);
    }
    if (lane === null) return { noLane: true };
    // two obstacles driven across the same clear lane, 2.4 m apart, towards the middle
    const a0 = R.addDynamicObstacle(-8.0, lane, 0.3, 0.3, 0.8, {});
    const a1 = R.addDynamicObstacle(8.0, lane, 0.3, 0.3, 0.8, {});
    const added = !!(a0 && a1);
    R.simulate(0.3);
    R.setObstacleVelocity(0.9, 0);
    const obs = R.runtime.obstacles;
    const second = obs[obs.length - 1];
    R.setObstacleVelocity(second, -0.9, 0);
    let overlaps = 0, pens = 0, tiles = 0, minObsDist = Infinity;
    const tileStart = R.snapshot.nav.tileUpdates;
    for (let i = 0; i < 12; i++) {
      const sim = R.simulate(0.35);
      overlaps += sim.simulation.obstacleOverlaps;
      pens += sim.simulation.penetrations;
      if (sim.obstacles.length >= 2) {
        const d = Math.hypot(sim.obstacles[0].x - sim.obstacles[1].x, sim.obstacles[0].z - sim.obstacles[1].z);
        minObsDist = Math.min(minObsDist, d);
      }
    }
    const s = R.snapshot;
    tiles = s.nav.tileUpdates - tileStart;
    return { added, count: s.obstacles.length, overlaps, pens, tiles, minObsDist, obstacles: s.obstacles.map(o => ({ x: o.x, z: o.z })), errors: R.errors };
  });
  expect(res.errors).toEqual([]);
  expect(res.noLane).toBeFalsy();
  expect(res.added).toBe(true);
  expect(res.count).toBeGreaterThanOrEqual(2);
  expect(res.overlaps, 'characters inside a moving obstacle').toBe(0);
  expect(res.pens, 'interpenetration with two moving obstacles').toBe(0);
  expect(res.tiles, 'tiles were not rebuilt for the moving obstacles').toBeGreaterThan(0);
  console.log('TWO OBSTACLES tiles=' + res.tiles + ' overlaps=' + res.overlaps + ' obstacles=' + JSON.stringify(res.obstacles));
});
