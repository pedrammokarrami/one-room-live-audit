import { test, expect } from '@playwright/test';
import { boot, layouts } from '../e2e/helpers.js';

/* NavMesh build pipeline: every layout's NavMesh is generated from the real
   layout colliders, exported, stored, and queried — the same work CI does on a
   push so the runtime only has to import the stored mesh. */
test('navmesh pipeline validates all 34 layouts', async ({ page }) => {
  test.setTimeout(1500000);
  await boot(page, 'low');
  const list = await layouts(page);
  expect(list.length).toBe(34);
  const rows = [];
  for (const l of list) {
    const r = await page.evaluate(({ identity, dept }) => {
      const R = window.ONE_ROOM;
      R.switchInstant(identity, dept);
      const nav = R.navInfo;
      if (!nav || !nav.result || !nav.result.success) return { ok: false, reason: nav && nav.result ? nav.result.error : 'no navmesh' };
      // every person's place must be reachable from the entrance spawn
      const spawn = { x: 0, z: 2.75 };
      const query = R.runtime.nav;
      let unreachable = 0, tested = 0, paths = 0;
      const snap = R.snapshot;
      for (const c of snap.chars) {
        if (c.isPlayer) continue;
        const p = query.path(spawn, { x: c.x, z: c.z });
        tested++;
        if (!p.success || !p.path || p.path.length < 1) unreachable++;
        else paths++;
      }
      const nearest = query.nearestPoint(spawn.x, spawn.z);
      return {
        ok: unreachable === 0 && nav.result.success,
        buildMs: nav.result.buildMs, cached: nav.result.cached, bytes: nav.result.bytes,
        rects: nav.navRects, triangles: nav.result.triangles, tested, paths, unreachable,
        spawnOnMesh: !!(nearest && nearest.success)
      };
    }, l);
    rows.push({ room: l.identity + '/' + l.dept, ...r });
    expect(r.ok, l.identity + '/' + l.dept + ': ' + JSON.stringify(r)).toBe(true);
    expect(r.spawnOnMesh, l.identity + '/' + l.dept + ' spawn is off the navmesh').toBe(true);
  }
  console.log('NAVMESH PIPELINE ' + rows.length + ' layouts, total ' + rows.reduce((a, r) => a + (r.bytes || 0), 0) + ' bytes');
  for (const r of rows) console.log((r.ok ? 'PASS' : 'FAIL') + ' ' + r.room + ' build=' + r.buildMs + 'ms rects=' + r.rects + ' tris=' + r.triangles + ' bytes=' + r.bytes + ' paths=' + r.paths + '/' + r.tested + ' unreachable=' + r.unreachable);
});

test('stored navmesh is imported instead of rebuilt', async ({ page }) => {
  test.setTimeout(600000);
  await boot(page, 'low');
  const res = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    const first = R.navInfo.result;
    R.switchInstant('techlab', 'ai');
    R.switchInstant('startup', 'all');
    const second = R.navInfo.result;
    const q = R.runtime.nav.nearestPoint(0, 2.75);
    return { first, second, nearestOk: !!(q && q.success) };
  });
  expect(res.first.success).toBe(true);
  expect(res.second.success, 'stored NavMesh could not be imported: ' + JSON.stringify(res.second)).toBe(true);
  expect(res.second.cached, 'second visit rebuilt instead of importing the stored NavMesh').toBe(true);
  expect(res.second.buildMs).toBe(0);
  expect(res.nearestOk).toBe(true);
});
