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
    // The scanned meshes merge into one static batch per layout (their shared
    // material is tagged with the model name); the desk groups keep their
    // furnitureModel marker.
    let merged = null;
    let desks = 0, desksLoaded = 0;
    scene.traverse((o) => {
      if (o.isMesh && o.material && o.material.userData && o.material.userData.scannedFurniture === 'productDesk') merged = o;
      if (o.userData && o.userData.furnitureModel && o.userData.furnitureModel.name === 'productDesk') {
        desks++;
        if (o.userData.furnitureModel.loaded) desksLoaded++;
      }
    });
    let box = null, tris = 0;
    if (merged) {
      const b = new THREE.Box3().setFromObject(merged);
      box = { minY: +b.min.y.toFixed(3), maxY: +b.max.y.toFixed(3) };
      const g = merged.geometry;
      tris = Math.floor((g.index ? g.index.count : g.attributes.position.count) / 3);
    }
    const workstations = rt.workstations.map((w) => ({
      deskTopY: w.deskTopY,
      keyboardY: w.keyboard ? +w.keyboard.center.y.toFixed(3) : null,
      keyboard: w.keyboard ? [w.keyboard.left, w.keyboard.right, w.keyboard.center].every((p) => [p.x, p.y, p.z].every(Number.isFinite)) : false,
      mouse: w.mouse ? [w.mouse.x, w.mouse.y, w.mouse.z].every(Number.isFinite) : false
    }));
    let seated = 0;
    for (let attempt = 0; attempt < 4 && !seated; attempt++) {
      R.simulate(4);
      seated = rt.list.filter((c) => !c.isPlayer && c.seat && c.workstation && c.sm && c.sm.currentName === 'atStation').length;
    }
    return {
      model, box, tris, desks, desksLoaded,
      instances: R.furnitureModels.instances,
      workstations,
      seated,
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
  expect(r.desks).toBe(3);
  expect(r.desksLoaded).toBe(3);
  expect(r.box, 'the scanned desks merged into one static batch').toBeTruthy();
  expect(r.box.minY).toBeGreaterThan(-0.02);
  expect(r.box.maxY).toBeGreaterThan(0.72);
  expect(r.box.maxY).toBeLessThan(0.78);      // top surface stays on the 0.75 m desk height
  expect(r.tris).toBeGreaterThan(3 * 6500);   // three scanned desks (6,898 triangles each)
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
    let scanned = 0, desks = 0, desksLoaded = 0;
    R.scene.traverse((o) => {
      if (o.name === 'ScannedModel:productDesk') scanned++;
      if (o.isMesh && o.material && o.material.userData && o.material.userData.scannedFurniture === 'productDesk') scanned++;
      if (o.userData && o.userData.furnitureModel && o.userData.furnitureModel.name === 'productDesk') {
        desks++;
        if (o.userData.furnitureModel.loaded) desksLoaded++;
      }
    });
    R.simulate(3);
    return {
      model,
      scanned, desks, desksLoaded,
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
  expect(r.desks).toBe(3);
  expect(r.desksLoaded).toBe(0);
  expect(r.workstations).toBe(3);
  expect(r.keyboardY).toBeCloseTo(0.805, 2);
});
