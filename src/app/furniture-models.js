import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/* =========================================================
   SCANNED CC0 FURNITURE MODELS (ticket da04aa75)

   The Product desk is a real scanned CC0 model (Poly Haven Metal Office
   Desk, Ulan Cabanilla) packed into one meshopt-compressed GLB by
   tools/build-furniture-model.mjs. It is loaded once before the first layout
   is built and cloned per desk; each clone is mapped onto the exact footprint
   and top height of the procedural desk it replaces, so the desk collider,
   the worker approach point and the workstation keyboard/mouse targets keep
   their world positions and seated hands and feet still land.

   Any loading failure (missing file, decoder error, timeout) leaves the
   procedural desk in place and is reported by furnitureModelReport().
   ========================================================= */

export const FURNITURE_MODELS = {
  productDesk: {
    url: 'assets/models/furniture/product-desk.glb',
    name: 'Metal Office Desk',
    author: 'Ulan Cabanilla (Poly Haven)',
    source: 'https://polyhaven.com/a/metal_office_desk',
    license: 'CC0',
    scanSize: [2.0, 0.947, 0.788]   // official scan dimensions in metres, for the record
  }
};

const entries = new Map();   // name -> { state, error, proto, bounds, tris, draws, bytes, size }
const stats = { instances: 0, lastFit: null };

export function furnitureModelReport() {
  const out = {};
  for (const [name, def] of Object.entries(FURNITURE_MODELS)) {
    const e = entries.get(name);
    out[name] = {
      url: def.url, source: def.source, author: def.author, license: def.license,
      state: e ? e.state : 'idle', loaded: !!(e && e.state === 'ready'),
      error: e && e.error ? e.error : null,
      triangles: e && e.tris ? e.tris : 0, draws: e && e.draws ? e.draws : 0,
      bytes: e && e.bytes ? e.bytes : 0, scannedSize: e && e.size ? e.size : null
    };
  }
  out.instances = stats.instances;
  out.lastFit = stats.lastFit;
  return out;
}

function measure(root) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3(); box.getSize(size);
  const center = new THREE.Vector3(); box.getCenter(center);
  return { min: box.min.clone(), max: box.max.clone(), size, center };
}

function loadOne(name, def) {
  const entry = { state: 'loading', error: null, proto: null, bounds: null, tris: 0, draws: 0, bytes: 0, size: null };
  entries.set(name, entry);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  return loader.loadAsync(def.url).then((gltf) => {
    const root = gltf.scene;
    root.updateMatrixWorld(true);
    let tris = 0, draws = 0;
    root.traverse((o) => {
      if (!o.isMesh) return;
      draws++;
      o.castShadow = true; o.receiveShadow = true;
      const g = o.geometry;
      if (g) {
        const pos = g.attributes.position, idx = g.index;
        tris += Math.floor((idx ? idx.count : (pos ? pos.count : 0)) / 3);
      }
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m) continue;
        // The scan's own albedo/normal/ARM maps stay as authored; only the
        // environment reflection is toned to the room's interior level. The
        // material carries the model name so the merged static batch it ends
        // up in stays identifiable to QA (tests/e2e/scanned-furniture.spec.js).
        m.envMapIntensity = 0.55;
        m.name = m.name || ('ScannedFurniture:' + name);
        m.userData = Object.assign({}, m.userData, { scannedFurniture: name });
        m.needsUpdate = true;
      }
    });
    const bounds = measure(root);
    if (!(bounds.size.x > 0.1) || !(bounds.size.y > 0.1) || !(bounds.size.z > 0.1)) throw new Error('scanned model has an empty bounding box');
    entry.proto = root;
    entry.bounds = bounds;
    entry.tris = tris; entry.draws = draws;
    entry.bytes = 0;
    entry.size = { x: +bounds.size.x.toFixed(3), y: +bounds.size.y.toFixed(3), z: +bounds.size.z.toFixed(3) };
    entry.state = 'ready';
    return entry;
  }).catch((err) => {
    entry.state = 'failed';
    entry.error = String(err && err.message ? err.message : err);
    return entry;
  });
}

/* Load every registered model once (bounded wait so a slow or missing file
   never blocks the room). Resolves with the report; never throws. */
export async function preloadFurnitureModels(opts = {}) {
  const timeoutMs = opts.timeoutMs || 6000;
  const jobs = Object.entries(FURNITURE_MODELS).map(([name, def]) => {
    if (entries.get(name)) return Promise.resolve(entries.get(name));
    return Promise.race([
      loadOne(name, def),
      new Promise((resolve) => setTimeout(() => {
        const e = entries.get(name);
        if (e && e.state === 'loading') { e.state = 'failed'; e.error = 'timeout after ' + timeoutMs + ' ms'; }
        resolve(e || null);
      }, timeoutMs))
    ]);
  });
  await Promise.all(jobs);
  return furnitureModelReport();
}

/* Clone the loaded scan and map it onto the exact box of the desk it
   replaces: x in [-w/2, w/2], y in [0, h], z in [-d/2, d/2]. Returns null
   while the model is not ready so the caller keeps its primitive desk. */
export function makeFurnitureInstance(name, fit = {}) {
  const entry = entries.get(name);
  if (!entry || entry.state !== 'ready' || !entry.proto) return null;
  const b = entry.bounds;
  const w = fit.w || 1, h = fit.h || 1, d = fit.d || 1;
  const sx = w / Math.max(1e-4, b.size.x);
  const sy = h / Math.max(1e-4, b.size.y);
  const sz = d / Math.max(1e-4, b.size.z);
  const g = new THREE.Group();
  g.name = 'ScannedModel:' + name;
  const inst = entry.proto.clone(true);
  inst.name = name + ':mesh';
  inst.scale.set(sx, sy, sz);
  inst.position.set(-b.center.x * sx, -b.min.y * sy, -b.center.z * sz);
  g.add(inst);
  g.userData.furnitureModel = { name, triangles: entry.tris, draws: entry.draws, fit: { w, h, d } };
  stats.instances++;
  stats.lastFit = { name, w, h, d };
  return g;
}
