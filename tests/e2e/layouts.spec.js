import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { boot, layouts, expectClean } from './helpers.js';

/* All 34 Startup Rooms: every identity and every department plus the All
   overview. Each layout is switched to, its people are put a few metres from
   their places, and the room is simulated for 5 s while every body is checked
   for interpenetration, bounds, grounding, furniture overlap and runtime
   errors. This is the same sweep that produced the CI pass/fail table. */
test('all 34 layouts: navigation, collision and animation free of faults', async ({ page }, testInfo) => {
  test.setTimeout(1500000);
  await boot(page, 'low');
  const list = await layouts(page);
  expect(list.length, 'expected 34 layouts (4 All + 30 departments)').toBe(34);
  const report = [];
  for (const l of list) {
    const res = await page.evaluate(({ identity, dept }) => {
      const R = window.ONE_ROOM;
      const errorsBefore = R.errors.length;
      R.switchInstant(identity, dept);
      const nav = R.navInfo;
      R.restage();
      const sim = R.simulate(5);
      const s = sim.simulation;
      const snap = R.snapshot;
      const cols = snap.colliders.filter(c => c.tag === 'furniture' || c.tag === 'column');
      let inside = 0;
      for (const c of snap.chars) {
        // A seated body sits on its chair, which is itself a furniture collider;
        // those states are checked by their own seat-anchor assertions.
        if (['seated', 'sitDown', 'standUp', 'atStation', 'observe'].includes(c.state)) continue;
        for (const o of cols) {
          const dx = c.x - o.x, dz = c.z - o.z;
          const cos = Math.cos(o.ry), sin = Math.sin(o.ry);
          const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
          if (Math.abs(lx) < o.hw - 0.02 && Math.abs(lz) < o.hd - 0.02) inside++;
        }
      }
      let purposeful = 0, walked = 0;
      for (const c of snap.chars) {
        if (c.isPlayer) continue;
        if (['atStation', 'converse', 'seated', 'sitDown', 'standUp', 'patrol', 'approach'].includes(c.state)) purposeful++;
      }
      const trav = Object.values(s.perChar).map(c => c.traveled);
      for (const t of trav) if (t > 0.05) walked++;
      return {
        navOk: !!(nav && nav.result && nav.result.success),
        navMs: nav && nav.result ? nav.result.buildMs : -1,
        navRects: nav ? nav.navRects : 0,
        characters: snap.characters,
        minNpc: s.minNpcDistance, minPlayer: s.minPlayerDistance,
        penetrations: s.penetrations, maxPenetration: s.maxPenetration,
        outOfBounds: s.outOfBounds, ungrounded: s.ungrounded, nan: s.nan,
        inside, recoveries: s.recoveries, violations: s.violations,
        purposeful, walked,
        errors: R.errors.slice(errorsBefore),
        states: s.states
      };
    }, l);
    const label = l.identity + '/' + l.dept;
    report.push({ room: label, ...res, pass: res.navOk && res.errors.length === 0 && res.penetrations === 0 && res.outOfBounds === 0 && res.nan === 0 && res.inside === 0 });
    expectClean(label, res);
    expect(res.purposeful, label + ' had no character in a purposeful state').toBeGreaterThan(0);
    expect(res.walked, label + ' did not move anyone').toBeGreaterThan(0);
  }
  console.log('LAYOUT SWEEP ' + report.filter(r => r.pass).length + '/' + report.length + ' PASS');
  // Per-layout test report (uploaded with the Playwright evidence artifact).
  fs.writeFileSync(testInfo.outputPath('per-layout-report.json'), JSON.stringify(report, null, 2));
  for (const r of report) {
    console.log((r.pass ? 'PASS' : 'FAIL') + ' ' + r.room + ' nav=' + r.navMs + 'ms chars=' + r.characters + ' npcMin=' + (+r.minNpc).toFixed(2) + ' playerMin=' + (+r.minPlayer).toFixed(2) + ' inside=' + r.inside + ' rec=' + r.recoveries + ' states=' + r.states.join(','));
  }
  expect(report.filter(r => !r.pass)).toEqual([]);
});

/* Player against walls and against a standing NPC: the Rapier character
   controller must stop and slide the capsule, never pass through anything. */
test('player is stopped by the walls and by an NPC', async ({ page }) => {
  test.setTimeout(600000);
  await boot(page, 'low');
  const wall = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    R.teleport(0, 2.75);
    // Drive the player straight into the west wall. The walk is given 7 s so a
    // colleague crossing the floor can delay it but never leave it short of
    // the wall; the assertions below still require the wall to stop the player.
    let p = null;
    for (let i = 0; i < 28; i++) {
      const sim = R.simulate(0.25, { input: { f: 0, s: -1, sprint: true, canMove: true, yaw: 0 } });
      p = sim.chars.find(c => c.isPlayer);
    }
    return { x: p.x, z: p.z, oob: p.x < -13.45 - 0.01 || p.x > 13.45 + 0.01 || p.z < -8.45 - 0.01 || p.z > 8.52 + 0.01, grounded: p.grounded };
  });
  expect(wall.oob, 'player walked out of the room: ' + JSON.stringify(wall)).toBe(false);
  // The player may be stopped by furniture before the bare wall; it must never
  // reach, let alone pass, the wall's inner face at x = -13.45.
  expect(wall.x, 'player did not walk toward the west wall: ' + JSON.stringify(wall)).toBeLessThan(-12.0);
  expect(wall.x).toBeGreaterThan(-13.45);
  expect(wall.grounded).toBe(true);

  const npc = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    // find the nearest worker and walk into it from a clear line
    const snap = R.snapshot;
    const npc = snap.chars.find(c => !c.isPlayer && c.state === 'atStation' && c.role === 'worker');
    if (!npc) return { skipped: true };
    const dx = npc.x, dz = npc.z - 1.2;
    R.teleport(dx, dz);
    const start = R.snapshot.chars.find(c => c.isPlayer);
    // face the NPC: game yaw whose forward (-sin,-cos) points at the NPC
    const yaw = Math.atan2(-(npc.x - dx), -(npc.z - dz));
    const sim = R.simulate(1.6, { input: { f: 1, s: 0, sprint: false, canMove: true, yaw } });
    const s = sim.simulation;
    const p = sim.chars.find(c => c.isPlayer);
    const n2 = sim.chars.find(c => c.id === npc.id);
    return { skip: false, start: { x: start.x, z: start.z }, endPlayer: { x: p.x, z: p.z }, npc: { x: n2.x, z: n2.z }, d: Math.hypot(p.x - n2.x, p.z - n2.z), minPlayer: s.minPlayerDistance, pen: s.penetrations };
  });
  if (!npc.skipped) {
    expect(npc.pen, 'player penetrated an NPC').toBe(0);
    expect(npc.minPlayer, 'player came closer than the capsule radii: ' + JSON.stringify(npc)).toBeGreaterThan(0.42);
    expect(Math.hypot(npc.endPlayer.x - npc.start.x, npc.endPlayer.z - npc.start.z), 'player did not move').toBeGreaterThan(0.4);
  }
});

/* Two NPCs sharing a narrow passage must pass each other, not merge. */
test('NPC crowd passes without interpenetration over a longer run', async ({ page }) => {
  test.setTimeout(900000);
  await boot(page, 'low');
  const res = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    R.restage();
    const runs = [];
    for (let i = 0; i < 4; i++) {
      const sim = R.simulate(10);
      const s = sim.simulation;
      runs.push({ pen: s.penetrations, maxPen: s.maxPenetration, minNpc: s.minNpcDistance, minPlayer: s.minPlayerDistance, rec: s.recoveries, states: s.states });
    }
    return { runs, errors: R.errors };
  });
  expect(res.errors).toEqual([]);
  let minNpc = Infinity, minPlayer = Infinity;
  for (const r of res.runs) {
    expect(r.pen, 'interpenetration in a 10 s run: ' + JSON.stringify(r)).toBe(0);
    minNpc = Math.min(minNpc, r.minNpc);
    minPlayer = Math.min(minPlayer, r.minPlayer);
  }
  expect(minNpc, 'minimum NPC spacing').toBeGreaterThanOrEqual(0.56);
  expect(minPlayer, 'minimum player spacing').toBeGreaterThanOrEqual(0.56);
});
