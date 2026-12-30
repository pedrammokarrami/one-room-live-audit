import { test, expect } from '@playwright/test';
import { boot } from './helpers.js';

/* Scanned CC0 Product desk pilot (ticket da04aa75).

   The Product desks (three dev desks in the focus room and the pod desk) now
   draw one scanned Poly Haven GLB packed with gltfpack (meshopt), fitted onto
   the exact procedural desk box. The collider, approach point and workstation
   keyboard/mouse targets stay unchanged so seated hands and feet still land;
   when the model is missing the procedural desk remains as the fallback. */
test.describe.configure({ mode: 'serial' });

test('scanned Product desk loads, fits the desk box and keeps the workstation targets', async ({ page }) => {
  test.setTimeout(900000);
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e && e.message ? e.message : e)));
  await boot(page, 'low');
  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    const rt = R.runtime;
    const model = R.furnitureModels.productDesk;
    R.switchInstant('startup', 'product');
    const THREE = await import('three');
    const scene = R.scene;
    scene.updateMatrixWorld(true);
    const scanned = [];
    scene.traverse((o) => { if (o.name === 'ScannedModel:productDesk') scanned.push(o); });
    const boxes = scanned.map((g) => {
      const b = new THREE.Box3().setFromObject(g);
      return {
        minY: +b.min.y.toFixed(3), maxY: +b.max.y.toFixed(3),
        sx: +(b.max.x - b.min.x).toFixed(3), sz: +(b.max.z - b.min.z).toFixed(3),
        ownerLoaded: !!(g.parent && g.parent.userData && g.parent.userData.furnitureModel && g.parent.userData.furnitureModel.loaded)
      };
    });
    const workstations = rt.workstations.map((w) => ({
      deskTopY: w.deskTopY,
      keyboardY: w.keyboard ? +w.keyboard.center.y.toFixed(3) : null,
      keyboard: w.keyboard ? [w.keyboard.left, w.keyboard.right, w.keyboard.center].every((p) => [p.x, p.y, p.z].every(Number.isFinite)) : false,
      mouse: w.mouse ? [w.mouse.x, w.mouse.y, w.mouse.z].every(Number.isFinite) : false
    }));
    R.simulate(4);
    const seated = rt.list.filter((c) => !c.isPlayer && c.seat && c.workstation && c.sm && c.sm.currentName === 'atStation');
    return {
      model, scanned: boxes,
      instances: R.furnitureModels.instances,
      workstations,
      seated: seated.length,
      errors: R.errors
    };
  });
  expect(pageErrors.filter(Boolean)).toEqual([]);
  expect(r.errors).toEqual([]);
  expect(r.model.loaded).toBe(true);
  expect(r.model.state).toBe('ready');
  expect(r.model.error).toBe(null);
  expect(r.model.license).toBe('CC0');
  expect(r.model.triangles).toBeGreaterThan(500);
  expect(r.model.draws).toBeGreaterThan(0);
  expect(r.instances).toBeGreaterThanOrEqual(4); // one Product pod desk at boot + the three focus desks
  expect(r.scanned.length).toBe(3);
  for (const b of r.scanned) {
    expect(b.ownerLoaded).toBe(true);
    expect(b.minY).toBeGreaterThan(-0.02);
    expect(b.maxY).toBeGreaterThan(0.72);
    expect(b.maxY).toBeLessThan(0.78);      // top surface stays on the 0.75 m desk height
    expect(b.sx).toBeGreaterThan(1.4);
    expect(b.sx).toBeLessThan(1.8);
    expect(b.sz).toBeGreaterThan(0.65);
    expect(b.sz).toBeLessThan(0.95);
  }
  expect(r.workstations.length).toBe(3);
  for (const w of r.workstations) {
    expect(w.deskTopY).toBeCloseTo(0.75, 2);
    expect(w.keyboardY).toBeCloseTo(0.805, 2);   // h + 0.055, unchanged by the scanned body
    expect(w.keyboard).toBe(true);
    expect(w.mouse).toBe(true);
  }
  expect(r.seated).toBeGreaterThanOrEqual(1);
});

test('scanned Product desk falls back to the procedural desk when the GLB is missing', async ({ page }) => {
  test.setTimeout(900000);
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e && e.message ? e.message : e)));
  await page.route('**/assets/models/furniture/product-desk.glb', (route) => route.fulfill({ status: 404, contentType: 'text/plain', body: 'missing' }));
  await boot(page, 'low');
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'product');
    const model = R.furnitureModels.productDesk;
    let scanned = 0;
    R.scene.traverse((o) => { if (o.name === 'ScannedModel:productDesk') scanned++; });
    R.simulate(3);
    return {
      model,
      scanned,
      workstations: R.runtime.workstations.length,
      keyboardY: R.runtime.workstations[0] && R.runtime.workstations[0].keyboard ? +R.runtime.workstations[0].keyboard.center.y.toFixed(3) : null,
      errors: R.errors
    };
  });
  expect(pageErrors.filter(Boolean)).toEqual([]);
  expect(r.errors).toEqual([]);
  expect(r.model.loaded).toBe(false);
  expect(r.model.state).toBe('failed');
  expect(r.model.error).toMatch(/404/);
  expect(r.scanned).toBe(0);
  expect(r.workstations).toBe(3);
  expect(r.keyboardY).toBeCloseTo(0.805, 2);
});
});
