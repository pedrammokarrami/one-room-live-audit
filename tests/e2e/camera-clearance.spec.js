import { test, expect } from '@playwright/test';
import { boot } from './helpers.js';

/* The orbit camera must never end up above a dropped ceiling, behind a glass
   pane, inside a wall panel or collapsed onto the visitor's own body. The
   ceilings and panes are visual meshes without a physics collider, so the
   camera resolves the shot against their boxes too (main.js orbitShotFor),
   swings to a clear heading when the requested one is blocked, and exposes the
   result on ONE_ROOM.qa.cameraClear(): the resolved position, its distance
   from the look target and how many visual boxes contain it. */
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
          R.simulate(0.08);
          const c = R.qa.cameraClear();
          const g = c.goal;
          const oob = g[0] < -13.3 || g[0] > 13.3 || g[2] < -8.3 || g[2] > 8.35 || g[1] > 6.2 || g[1] < 0.5;
          if (c.inside > 0 || oob || c.dist < 1.5) out.push({ v, sp, inside: c.inside, dist: c.dist, oob, goal: g, desired: c.desired });
        }
      }
      return { count: views.length * spots.length, out, errors: R.errors.slice(0, 3) };
    }, { identity: id, dept });
    expect(r.errors, id + '/' + dept).toEqual([]);
    total += r.count;
    for (const b of r.out) bad.push({ layout: id + '/' + dept, ...b });
  }
  expect(bad, 'camera resolved inside a visual box, outside the room or collapsed onto the visitor: ' + JSON.stringify(bad.slice(0, 6))).toEqual([]);
  expect(total).toBe(layouts.length * 4 * 5);

  // A tight corner must swing the shot to a clear heading instead of pulling it
  // into the avatar: the lounge around the Finance Command screen was the worst
  // case, where a wall behind the desk used to collapse the shot to ~0.3 m.
  const lounge = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    R.simulate(0.3);
    const spots = [[1.4, 2.2], [1.4, 1.4], [2.2, 0.9], [0.5, 1.0], [0.6, 2.4], [2.6, 2.2], [3.4, 1.2], [-0.3, 2.0], [0, 2.3]];
    const out = [];
    let minDist = 99, count = 0;
    for (const [x, z] of spots) {
      R.teleport(x, z);
      R.simulate(0.08);
      for (let k = 0; k < 8; k++) {
        R.look(k * Math.PI / 4, 0.24, 5.2);
        const c = R.qa.cameraClear();
        count++;
        if (c.dist < minDist) minDist = c.dist;
        if (c.inside > 0 || c.dist < 1.5) out.push({ at: [x, z], yaw: k * Math.PI / 4, dist: c.dist, inside: c.inside, goal: c.goal, target: c.target });
      }
    }
    R.teleport(0, 2.3); R.look(0, 0.26, 5.2);
    return { count, minDist, out: out.slice(0, 8), errors: R.errors.slice(0, 3) };
  });
  expect(lounge.errors).toEqual([]);
  expect(lounge.count).toBeGreaterThanOrEqual(70);
  expect(lounge.minDist, 'camera shot collapsed onto the visitor').toBeGreaterThanOrEqual(1.5);
  expect(lounge.out, 'lounge shots inside a visual box: ' + JSON.stringify(lounge.out)).toEqual([]);
});
