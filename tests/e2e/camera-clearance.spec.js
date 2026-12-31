import { test, expect } from '@playwright/test';
import { boot } from './helpers.js';

/* The orbit camera must never end up above a dropped ceiling, behind a glass
   pane or inside a wall panel. Those are visual meshes without a physics
   collider, so the camera resolves the shot against their boxes too (main.js
   orbitShotFor) and exposes the result on ONE_ROOM.qa.cameraClear(): the
   resolved position and how many visual boxes contain it. */
test('orbit camera stays out of ceilings, walls and glass across layouts and views', async ({ page }) => {
  test.setTimeout(900000);
  const errors = await boot(page, 'low');
  expect(errors).toEqual([]);
  const layouts = [
    ['startup', 'all'], ['startup', 'strategy'], ['startup', 'finance'], ['startup', 'product'],
    ['techlab', 'ai'], ['psychology', 'all'], ['psychology', 'group'], ['hq', 'ceo']
  ];
  const bad = [];
  let total = 0;
  for (const [id, dept] of layouts) {
    const r = await page.evaluate(({ identity, dept }) => {
      const R = window.ONE_ROOM;
      R.switchInstant(identity, dept);
      R.simulate(0.3);
      const views = [[0.55, 0.24, 5.6], [0.55, 0.95, 8.2], [2.8, 0.6, 8.2], [4.6, 0.3, 8.2]];
      const spots = [[0, 2.8], [0, 7.2], [-12.2, 0], [12.2, 0], [0, -7.0]];
      const out = [];
      for (const v of views) {
        R.look(v[0], v[1], v[2]);
        for (const sp of spots) {
          R.teleport(sp[0], sp[1]);
          const c = R.qa.cameraClear();
          const g = c.goal;
          const oob = g[0] < -13.3 || g[0] > 13.3 || g[2] < -8.3 || g[2] > 8.35 || g[1] > 6.2 || g[1] < 0.5;
          if (c.inside > 0 || oob) out.push({ v, sp, inside: c.inside, goal: g, desired: c.desired });
        }
      }
      return { count: views.length * spots.length, out, errors: R.errors.slice(0, 3) };
    }, { identity: id, dept });
    expect(r.errors, id + '/' + dept).toEqual([]);
    total += r.count;
    for (const b of r.out) bad.push({ layout: id + '/' + dept, ...b });
  }
  expect(bad, 'camera resolved inside a visual box or outside the room: ' + JSON.stringify(bad.slice(0, 6))).toEqual([]);
  expect(total).toBe(layouts.length * 4 * 5);
});
