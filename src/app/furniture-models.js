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
  },
  productChair: {
    url: 'assets/models/furniture/product-chair.glb',
    name: 'Dining Chair 02',
    author: 'James Ray Cock (Poly Haven)',
    source: 'https://polyhaven.com/a/dining_chair_02',
    license: 'CC0',
    scanSize: [0.434, 0.576, 0.973],
    // Seat-fitted: the scan is scaled so its measured seat surface lands on
    // the 0.495 m cushion top the task-chair seat registration and the seated
    // clips are authored for, its base stays on the floor and its seat centre
    // sits on the chair anchor (local z = +0.02), front toward +Z.
    fitMode: 'seat',
    seatHeight: 0.495,
    seatZ: 0.02
  },
  productMonitorStand: {
    url: 'assets/models/furniture/product-monitor-stand.glb',
    name: 'Katana Stand 01',
    author: 'Rico Cilliers (Poly Haven)',
    source: 'https://polyhaven.com/a/katana_stand_01',
    license: 'CC0',
    scanSize: [0.296, 0.053, 0.182],
    // Height fit: the scanned display stand (base + slotted uprights) is
    // scaled uniformly to the monitor stand's neck height and width cap, with
    // its base on the desk top and centred under the screen.
    fitMode: 'height'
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
      bytes: e && e.bytes ? e.bytes : 0, scannedSize: e && e.size ? e.size : null,
      seatFit: e && e.seat ? e.seat : null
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

/* Find a chair scan's seat surface so it can be mapped onto the procedural
   seat registration (cushion top 0.495 m, seat centre on the anchor, front
   toward +Z). The front is the half along Z whose top vertices are lower
   (the backrest makes the other half taller); the seat top is the highest
   vertex in the front half near the centre line (arms sit outside that band,
   the backrest behind it). Returns the unscaled measurements. */
function analyzeSeat(root, bounds, fit) {
  const size = bounds.size, center = bounds.center;
  root.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const v = new THREE.Vector3();
  let backMax = -Infinity, frontMax = -Infinity;
  let seatTop = -Infinity;
  const verts = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    const pos = o.geometry && o.geometry.attributes && o.geometry.attributes.position;
    if (!pos) return;
    const m = new THREE.Matrix4().multiplyMatrices(rootInv, o.matrixWorld);
    const step = Math.max(1, Math.floor(pos.count / 12000));
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m);
      verts.push(v.x, v.y, v.z);
    }
  });
  const cz = center.z, cx = center.x;
  for (let i = 0; i < verts.length; i += 3) {
    const z = verts[i + 2], y = verts[i + 1];
    if (z < cz) { if (y > backMax) backMax = y; }
    else { if (y > frontMax) frontMax = y; }
  }
  const frontSign = (frontMax + 0.05 < backMax) ? 1 : ((backMax + 0.05 < frontMax) ? -1 : 1);
  const halfW = Math.max(0.05, 0.3 * size.x);
  const seatLimitH = bounds.min.y + 0.82 * size.y;
  let sx = 0, sz = 0, sn = 0;
  for (let i = 0; i < verts.length; i += 3) {
    const x = verts[i], y = verts[i + 1], z = verts[i + 2];
    if (Math.abs(x - cx) > halfW) continue;
    if ((z - cz) * frontSign < 0) continue;      // behind the middle: backrest / rear frame
    if (y > seatLimitH) continue;
    if (y > seatTop) seatTop = y;
  }
  if (!(seatTop > -Infinity)) throw new Error('seat surface not found');
  for (let i = 0; i < verts.length; i += 3) {
    const x = verts[i], y = verts[i + 1], z = verts[i + 2];
    if (Math.abs(x - cx) > halfW) continue;
    if ((z - cz) * frontSign < 0) continue;
    if (y < seatTop - 0.025 || y > seatTop + 0.004) continue;
    sx += x; sz += z; sn++;
  }
  const seatCenter = sn ? [sx / sn, sz / sn] : [cx, cz];
  const seatAboveFloor = seatTop - bounds.min.y;
  let scale = (fit.seatHeight || 0.495) / Math.max(0.05, seatAboveFloor);
  scale = Math.min(1.35, Math.max(0.75, scale));
  return {
    frontSign,
    seatTop: +seatTop.toFixed(3),
    seatAboveFloor: +seatAboveFloor.toFixed(3),
    seatCenter: [+seatCenter[0].toFixed(3), +seatCenter[1].toFixed(3)],
    scale: +scale.toFixed(4),
    worldSeatHeight: +(seatAboveFloor * scale).toFixed(3)
  };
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
    // Thin props (a monitor stand is ~5 cm deep) are valid: only reject an
    // empty or degenerate box.
    const diag = bounds.size.length();
    if (!(bounds.size.x > 0.01) || !(bounds.size.y > 0.01) || !(bounds.size.z > 0.01) || !(diag > 0.05)) throw new Error('scanned model has an empty bounding box');
    entry.proto = root;
    entry.bounds = bounds;
    if (def.fitMode === 'seat') entry.seat = analyzeSeat(root, bounds, def);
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

/* Clone the loaded scan and place it.
   Box fit (desks and other furniture): map the scan onto x in [-w/2, w/2],
   y in [0, h], z in [-d/2, d/2].
   Seat fit (chairs): scale uniformly so the measured seat surface sits at the
   registered cushion height (0.495 m), keep the base on the floor, put the seat
   centre on the anchor (local z = +0.02) with the front facing +Z.
   Returns null while the model is not ready so the caller keeps its primitive
   piece. */
export function makeFurnitureInstance(name, fit = {}) {
  const entry = entries.get(name);
  if (!entry || entry.state !== 'ready' || !entry.proto) return null;
  const def = FURNITURE_MODELS[name] || {};
  const b = entry.bounds;
  if (def.fitMode === 'height') {
    const targetH = fit.h || 0.2, maxW = fit.w || 0.3;
    let s = targetH / Math.max(1e-4, b.size.y);
    if (b.size.x * s > maxW) s = maxW / Math.max(1e-4, b.size.x);
    const g = new THREE.Group();
    g.name = 'ScannedModel:' + name;
    const inst = entry.proto.clone(true);
    inst.name = name + ':mesh';
    inst.scale.setScalar(s);
    inst.position.set(-b.center.x * s, -b.min.y * s, -b.center.z * s);
    g.add(inst);
    const fitOut = { mode: 'height', h: +(b.size.y * s).toFixed(3), w: +(b.size.x * s).toFixed(3) };
    g.userData.furnitureModel = { model: name, triangles: entry.tris, draws: entry.draws, fit: fitOut };
    stats.instances++;
    stats.lastFit = { name, mode: 'height', h: fitOut.h, w: fitOut.w, scale: +s.toFixed(3) };
    return g;
  }
  if (def.fitMode === 'seat') {
    if (!entry.seat) return null;
    const s = entry.seat.scale;
    const flip = entry.seat.frontSign < 0;
    const inst = entry.proto.clone(true);
    inst.name = name + ':mesh';
    if (flip) inst.rotation.y = Math.PI;
    inst.scale.setScalar(s);
    const cx = entry.seat.seatCenter[0], cz = entry.seat.seatCenter[1];
    const rx = flip ? -cx : cx, rz = flip ? -cz : cz;
    const seatZ = fit.seatZ !== undefined ? fit.seatZ : (def.seatZ !== undefined ? def.seatZ : 0.02);
    inst.position.set(-s * rx, -s * b.min.y, seatZ - s * rz);
    const g = new THREE.Group();
    g.name = 'ScannedModel:' + name;
    g.add(inst);
    g.userData.furnitureModel = { model: name, triangles: entry.tris, draws: entry.draws, fit: { mode: 'seat', seatHeight: +(s * entry.seat.seatAboveFloor).toFixed(3) } };
    stats.instances++;
    stats.lastFit = { name, mode: 'seat', seatHeight: +(s * entry.seat.seatAboveFloor).toFixed(3), scale: s };
    return g;
  }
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
  g.userData.furnitureModel = { model: name, triangles: entry.tris, draws: entry.draws, fit: { w, h, d } };
  stats.instances++;
  stats.lastFit = { name, w, h, d };
  return g;
}
