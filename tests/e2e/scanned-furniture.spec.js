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
    const chairModel = R.furnitureModels.productChair;
    const standModel = R.furnitureModels.productMonitorStand;
    R.switchInstant('startup', 'product');
    const THREE = await import('three');
    const scene = R.scene;
    scene.updateMatrixWorld(true);
    // The scanned meshes merge into one static batch per layout (their shared
    // material is tagged with the model name); the desk and chair groups keep
    // their furnitureModel marker and each monitor keeps its scannedStand flag.
    let merged = null, chairMerged = null, standMerged = null;
    let desks = 0, desksLoaded = 0, chairs = 0, chairsLoaded = 0, stands = 0, standsLoaded = 0;
    scene.traverse((o) => {
      if (o.isMesh && o.material && o.material.userData) {
        const tag = o.material.userData.scannedFurniture;
        if (tag === 'productDesk') merged = o;
        if (tag === 'productChair') chairMerged = o;
        if (tag === 'productMonitorStand') standMerged = o;
      }
      if (o.userData && o.userData.furnitureModel) {
        const name = o.userData.furnitureModel.name;
        if (name === 'productDesk') { desks++; if (o.userData.furnitureModel.loaded) desksLoaded++; }
        if (name === 'productChair') { chairs++; if (o.userData.furnitureModel.loaded) chairsLoaded++; }
      }
      if (o.userData && o.userData.scannedStand) {
        stands++;
        if (o.userData.scannedStand.loaded) standsLoaded++;
      }
    });
    const meshInfo = (m) => {
      if (!m) return null;
      const b = new THREE.Box3().setFromObject(m);
      const g = m.geometry;
      return {
        box: { minY: +b.min.y.toFixed(3), maxY: +b.max.y.toFixed(3) },
        tris: Math.floor((g.index ? g.index.count : g.attributes.position.count) / 3)
      };
    };
    const deskBox = meshInfo(merged);
    const chairBox = meshInfo(chairMerged);
    const standBox = meshInfo(standMerged);
    const taskSeats = rt.seats.filter((s) => s.kind === 'deskTask').map((s) => ({
      y: +s.y.toFixed(3),
      family: s.geometry && s.geometry.family,
      cushionTop: s.geometry && s.geometry.cushionTop,
      halfWidth: s.geometry && s.geometry.halfWidth,
      depth: s.geometry && s.geometry.depth
    }));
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
      model, chairModel, standModel, deskBox, chairBox, standBox,
      desks, desksLoaded, chairs, chairsLoaded, stands, standsLoaded, taskSeats,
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
  expect(r.deskBox, 'the scanned desks merged into one static batch').toBeTruthy();
  expect(r.deskBox.box.minY).toBeGreaterThan(-0.02);
  expect(r.deskBox.box.maxY).toBeGreaterThan(0.72);
  expect(r.deskBox.box.maxY).toBeLessThan(0.78);      // top surface stays on the 0.75 m desk height
  expect(r.deskBox.tris).toBeGreaterThan(3 * 6500);   // three scanned desks (6,898 triangles each)
  // Scanned chair: seat-fitted to the registered 0.495 m cushion top, merged
  // into its own static batch, seat registration unchanged.
  expect(r.chairModel.loaded).toBe(true);
  expect(r.chairModel.state).toBe('ready');
  expect(r.chairModel.error).toBe(null);
  expect(r.chairModel.license).toBe('CC0');
  expect(r.chairModel.triangles).toBeGreaterThan(6000);
  expect(r.chairModel.seatFit, 'measured seat fit of the chair scan').toBeTruthy();
  expect(r.chairModel.seatFit.worldSeatHeight).toBeCloseTo(0.495, 2);
  expect(r.chairModel.seatFit.scale).toBeGreaterThan(0.75);
  expect(r.chairModel.seatFit.scale).toBeLessThan(1.35);
  expect(r.chairs).toBe(3);
  expect(r.chairsLoaded).toBe(3);
  expect(r.chairBox, 'the scanned chairs merged into one static batch').toBeTruthy();
  expect(r.chairBox.box.minY).toBeGreaterThan(-0.02);
  expect(r.chairBox.box.maxY).toBeGreaterThan(0.82);
  expect(r.chairBox.box.maxY).toBeLessThan(1.4);
  expect(r.chairBox.tris).toBeGreaterThan(3 * 6000);
  expect(r.taskSeats.length).toBe(3);
  for (const s of r.taskSeats) {
    expect(s.family).toBe('task-chair');
    expect(s.y).toBeCloseTo(0.495, 2);
    expect(s.cushionTop).toBeCloseTo(0.495, 2);
    expect(s.halfWidth).toBeCloseTo(0.265, 3);
    expect(s.depth).toBeCloseTo(0.51, 2);
  }
  // Scanned monitor stand: one per monitor on the scanned desks (3 x 2 = 6),
  // standing on the 0.75 m desk top below the screens.
  expect(r.standModel.loaded).toBe(true);
  expect(r.standModel.state).toBe('ready');
  expect(r.standModel.error).toBe(null);
  expect(r.standModel.license).toBe('CC0');
  expect(r.standModel.triangles).toBeGreaterThan(1000);
  expect(r.stands).toBe(6);
  expect(r.standsLoaded).toBe(6);
  expect(r.standBox, 'the scanned monitor stands merged into one static batch').toBeTruthy();
  expect(r.standBox.box.minY).toBeGreaterThan(0.72);
  expect(r.standBox.box.minY).toBeLessThan(0.78);
  expect(r.standBox.box.maxY).toBeGreaterThan(0.95);
  expect(r.standBox.box.maxY).toBeLessThan(1.15);
  expect(r.standBox.tris).toBeGreaterThan(6 * 3000);
  expect(r.workstations.length).toBe(3);
  for (const w of r.workstations) {
    expect(w.deskTopY).toBeCloseTo(0.75, 2);
    expect(w.keyboardY).toBeCloseTo(0.805, 2);   // h + 0.055, unchanged by the scanned body
    expect(w.keyboard).toBe(true);
    expect(w.mouse).toBe(true);
  }
  expect(r.seated).toBeGreaterThanOrEqual(1);
});

test('scanned Product desk and chair fall back to the procedural models when the GLBs are missing', async ({ page }) => {
  test.setTimeout(900000);
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e && e.message ? e.message : e)));
  await page.route('**/assets/models/furniture/*', (route) => route.fulfill({ status: 404, contentType: 'text/plain', body: 'missing' }));
  await boot(page, 'low');
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'product');
    const model = R.furnitureModels.productDesk;
    const chairModel = R.furnitureModels.productChair;
    const standModel = R.furnitureModels.productMonitorStand;
    let scanned = 0, desks = 0, desksLoaded = 0, chairs = 0, chairsLoaded = 0, stands = 0, standsLoaded = 0;
    R.scene.traverse((o) => {
      if (o.name && o.name.indexOf('ScannedModel:') === 0) scanned++;
      if (o.isMesh && o.material && o.material.userData) {
        const tag = o.material.userData.scannedFurniture;
        if (tag === 'productDesk' || tag === 'productChair' || tag === 'productMonitorStand') scanned++;
      }
      if (o.userData && o.userData.furnitureModel) {
        const name = o.userData.furnitureModel.name;
        if (name === 'productDesk') { desks++; if (o.userData.furnitureModel.loaded) desksLoaded++; }
        if (name === 'productChair') { chairs++; if (o.userData.furnitureModel.loaded) chairsLoaded++; }
      }
      if (o.userData && o.userData.scannedStand) {
        stands++;
        if (o.userData.scannedStand.loaded) standsLoaded++;
      }
    });
    R.simulate(3);
    return {
      model, chairModel, standModel,
      scanned, desks, desksLoaded, chairs, chairsLoaded, stands, standsLoaded,
      workstations: R.runtime.workstations.length,
      seats: R.runtime.seats.filter((s) => s.kind === 'deskTask').length,
      keyboardY: R.runtime.workstations[0] && R.runtime.workstations[0].keyboard ? +R.runtime.workstations[0].keyboard.center.y.toFixed(3) : null,
      errors: R.errors
    };
  });
  expect(pageErrors.filter(Boolean)).toEqual([]);
  expect(r.errors).toEqual([]);
  expect(r.model.loaded).toBe(false);
  expect(r.model.state).toBe('failed');
  expect(r.model.error).toMatch(/404/);
  expect(r.chairModel.loaded).toBe(false);
  expect(r.chairModel.state).toBe('failed');
  expect(r.chairModel.error).toMatch(/404/);
  expect(r.standModel.loaded).toBe(false);
  expect(r.standModel.state).toBe('failed');
  expect(r.standModel.error).toMatch(/404/);
  expect(r.scanned).toBe(0);
  expect(r.desks).toBe(3);
  expect(r.desksLoaded).toBe(0);
  expect(r.chairs).toBe(3);
  expect(r.chairsLoaded).toBe(0);
  expect(r.stands).toBe(6);
  expect(r.standsLoaded).toBe(0);
  expect(r.workstations).toBe(3);
  expect(r.seats).toBe(3);
  expect(r.keyboardY).toBeCloseTo(0.805, 2);
});
