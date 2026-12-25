import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import * as T from './textures.js';
import { worldTileMaterial } from './materials.js';

export const ROOM = { W: 28, D: 18, H: 6.4, MIN_X: -14, MAX_X: 14, MIN_Z: -9, MAX_Z: 9 };

/* Surfaces whose texture must be tiled to a physical size. A BoxGeometry face
   always carries 0..1 UVs, so tiling has to be derived from the real extent of
   the surface or a 1024² map is stretched across the whole room. */
const TILE_SURFACES = {
  floor: [ROOM.W, ROOM.D],
  wall: [ROOM.W, ROOM.H],
  ceiling: [ROOM.W, ROOM.D],
  wallAccent: [ROOM.H, ROOM.H],
  column: [ROOM.H, ROOM.H],
  beam: [ROOM.W, 0.4]
};

function pleatedPlane(w, h, pleats = 10, amp = 0.045) {
  const geo = new THREE.PlaneGeometry(w, h, pleats * 6, 1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const u = x / w + 0.5;
    const wave = Math.sin(u * pleats * Math.PI * 2) * amp + Math.sin(u * pleats * Math.PI * 5.0) * amp * 0.28;
    pos.setZ(i, wave);
  }
  geo.computeVertexNormals();
  return geo;
}

function makeShaftTexture() {
  const c = T.makeCanvas(128, 512); const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, 'rgba(255,255,255,0.0)');
  g.addColorStop(0.12, 'rgba(255,255,255,0.62)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.34)');
  g.addColorStop(0.82, 'rgba(255,255,255,0.10)');
  g.addColorStop(1, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 512);
  ctx.globalCompositeOperation = 'destination-in';
  const h = ctx.createLinearGradient(0, 0, 128, 0);
  h.addColorStop(0, 'rgba(0,0,0,0)'); h.addColorStop(0.28, 'rgba(0,0,0,0.85)'); h.addColorStop(0.5, 'rgba(0,0,0,1)'); h.addColorStop(0.72, 'rgba(0,0,0,0.85)'); h.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = h; ctx.fillRect(0, 0, 128, 512);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; return tex;
}

function makeDustTexture() {
  const c = T.makeCanvas(64, 64); const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.3, 'rgba(255,255,255,0.5)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c); return tex;
}

/* =========================================================
   PERSISTENT ARCHITECTURE
   ========================================================= */
export function buildArchitecture(scene, mats, renderer, opts = {}) {
  RectAreaLightUniformsLib.init();
  const profile = opts.profile || null;
  const realism = opts.realism || null;
  const group = new THREE.Group(); group.name = 'PersistentArchitecture';
  scene.add(group);
  const roles = [];
  const dummy = new THREE.Object3D();
  const initial = mats.arch.startup;

  const reg = (obj, role) => { if (role) { obj.userData.archRole = role; roles.push(obj); } return obj; };

  const addBox = (w, h, d, role, x, y, z, opt = {}) => {
    const geo = opt.geo || new THREE.BoxGeometry(w, h, d);
    const m = new THREE.Mesh(geo, role && initial[role] ? initial[role] : (opt.material || mats.concrete));
    m.position.set(x, y, z);
    if (opt.rx) m.rotation.x = opt.rx; if (opt.ry) m.rotation.y = opt.ry; if (opt.rz) m.rotation.z = opt.rz;
    m.castShadow = opt.cast !== undefined ? opt.cast : true;
    m.receiveShadow = opt.receive !== undefined ? opt.receive : true;
    if (opt.renderOrder) m.renderOrder = opt.renderOrder;
    group.add(m); reg(m, role);
    return m;
  };

  const addInstances = (geo, role, transforms, opt = {}) => {
    const im = new THREE.InstancedMesh(geo, initial[role] || mats.concrete, transforms.length);
    transforms.forEach((t, i) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(t.rx || 0, t.ry || 0, t.rz || 0);
      dummy.scale.set(t.sx || 1, t.sy || 1, t.sz || 1);
      dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix);
    });
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = opt.cast !== undefined ? opt.cast : true;
    im.receiveShadow = opt.receive !== undefined ? opt.receive : true;
    im.frustumCulled = false;
    group.add(im); reg(im, role);
    return im;
  };

  /* ---------- Floor & inlays ---------- */
  addBox(ROOM.W, 0.12, ROOM.D, 'floor', 0, -0.06, 0, { cast: false, receive: true });
  // brass perimeter inlay
  const inlayMat = mats.brass;
  addBox(ROOM.W - 1.6, 0.006, 0.035, null, 0, 0.005, ROOM.MIN_Z + 0.8, { material: inlayMat, cast: false });
  addBox(ROOM.W - 1.6, 0.006, 0.035, null, 0, 0.005, ROOM.MAX_Z - 0.8, { material: inlayMat, cast: false });
  addBox(0.035, 0.006, ROOM.D - 1.6, null, ROOM.MIN_X + 0.8, 0.005, 0, { material: inlayMat, cast: false });
  addBox(0.035, 0.006, ROOM.D - 1.6, null, ROOM.MAX_X - 0.8, 0.005, 0, { material: inlayMat, cast: false });
  // slim brass inlay lines crossing the floor
  addBox(0.055, 0.004, 7.2, 'brass', 0, 0.004, 3.4, { material: inlayMat, cast: false });
  addBox(3.8, 0.004, 0.055, 'brass', 0, 0.004, 7.0, { material: inlayMat, cast: false });

  /* ---------- Ceiling & bulkheads ---------- */
  addBox(ROOM.W, 0.2, ROOM.D, 'ceiling', 0, ROOM.H + 0.1, 0, { cast: false, receive: false });
  const bands = [
    [ROOM.W, 0.55, 1.25, 0, 6.125, -8.375],
    [ROOM.W, 0.55, 1.25, 0, 6.125, 8.375],
    [1.25, 0.55, 15.5, -13.375, 6.125, 0],
    [1.25, 0.55, 15.5, 13.375, 6.125, 0]
  ];
  bands.forEach(b => addBox(b[0], b[1], b[2], 'ceilingBand', b[3], b[4], b[5], { cast: false }));
  // recessed cove LED lines beneath the bulkheads
  const ledY = 5.835;
  addBox(25.4, 0.028, 0.045, 'led', 0, ledY, -7.72, { cast: false, receive: false });
  addBox(25.4, 0.028, 0.045, 'led', 0, ledY, 7.72, { cast: false, receive: false });
  addBox(0.045, 0.028, 15.2, 'led', -12.72, ledY, 0, { cast: false, receive: false });
  addBox(0.045, 0.028, 15.2, 'led', 12.72, ledY, 0, { cast: false, receive: false });

  // Central slat ceiling with acoustic backing
  addBox(16, 0.03, 9.3, 'ceilingBand', 0, 6.365, 0, { cast: false, receive: false });
  const slatGeo = new THREE.BoxGeometry(0.085, 0.28, 9.0);
  const slatTransforms = [];
  for (let x = -7.5; x <= 7.5001; x += 0.24) slatTransforms.push({ x: +x.toFixed(3), y: 6.20, z: 0 });
  addInstances(slatGeo, 'slat', slatTransforms, { cast: false, receive: false });

  // Black lighting tracks & tiny spot heads under slats
  addBox(14.6, 0.045, 0.045, null, 0, 6.04, -1.8, { material: mats.blackMetal, cast: false, receive: false });
  addBox(14.6, 0.045, 0.045, null, 0, 6.04, 1.8, { material: mats.blackMetal, cast: false, receive: false });
  const headGeo = new THREE.CylinderGeometry(0.045, 0.06, 0.14, 12);
  for (const z of [-1.8, 1.8]) {
    for (const x of [-5.6, -2.8, 0, 2.8, 5.6]) {
      const head = addBox(0, 0, 0, null, x, 5.96, z, { geo: headGeo, material: mats.blackMetal, cast: false, receive: false });
      const lens = addBox(0, 0, 0, 'led', x, 5.885, z, { geo: new THREE.CylinderGeometry(0.032, 0.032, 0.01, 12), cast: false, receive: false });
    }
  }

  // Cross beams
  addBox(ROOM.W, 0.42, 0.32, 'beam', 0, 6.19, -4.72, { cast: false });
  addBox(ROOM.W, 0.42, 0.32, 'beam', 0, 6.19, 4.72, { cast: false });

  // Perimeter downlight discs under bulkheads
  const downGeo = new THREE.CylinderGeometry(0.065, 0.065, 0.015, 16);
  const downPos = [];
  for (const x of [-10, -6, -2, 2, 6, 10]) { downPos.push([x, 5.838, -8.3]); downPos.push([x, 5.838, 8.3]); }
  for (const z of [-5.2, -1.8, 1.8, 5.2]) { downPos.push([-13.3, 5.838, z]); downPos.push([13.3, 5.838, z]); }
  downPos.forEach(([x, y, z]) => addBox(0, 0, 0, 'led', x, y, z, { geo: downGeo, cast: false, receive: false }));

  // Structural columns near perimeter
  const columns = [[-13.6, -3.8], [-13.6, 3.8], [13.6, -3.8], [13.6, 3.8], [13.6, -8.4]];
  columns.forEach(([x, z]) => {
    addBox(0.5, ROOM.H, 0.5, 'column', x, ROOM.H / 2, z, { cast: true });
    addBox(0.56, 0.09, 0.56, null, x, 0.045, z, { material: mats.bronze, cast: false });
    addBox(0.56, 0.07, 0.56, 'brass', x, 5.9, z, { material: mats.brass, cast: false });
  });

  /* ---------- West wall & slats ---------- */
  addBox(0.3, ROOM.H, ROOM.D, 'wall', -14.05, ROOM.H / 2, 0, { cast: false });
  const westSlatGeo = new THREE.BoxGeometry(0.07, 5.35, 0.11);
  const westSlat = [];
  for (let z = -7.25; z <= 7.2501; z += 0.18) westSlat.push({ x: -13.83, y: 3.36, z: +z.toFixed(3) });
  addInstances(westSlatGeo, 'slat', westSlat, { cast: false });
  addBox(0.035, 0.035, 14.6, 'led', -13.78, 6.08, 0, { cast: false, receive: false });
  addBox(0.035, 0.035, 14.6, 'led', -13.78, 0.64, 0, { cast: false, receive: false });
  addBox(0.06, 0.16, ROOM.D, 'baseboard', -13.82, 0.08, 0, { cast: false });
  // dark backing panel behind slats to give depth
  addBox(0.04, 5.35, 14.6, null, -13.94, 3.36, 0, { material: mats.graphite, cast: false });

  /* ---------- South wall, fluted panels, entrance & brand ---------- */
  addBox(ROOM.W, ROOM.H, 0.3, 'wall', 0, ROOM.H / 2, 9.05, { cast: false });
  const southSlatGeo = new THREE.BoxGeometry(0.085, 5.32, 0.06);
  const southSlat = [];
  for (let x = -12.7; x <= -4.3; x += 0.17) southSlat.push({ x: +x.toFixed(3), y: 3.34, z: 8.79 });
  for (let x = 4.3; x <= 12.7; x += 0.17) southSlat.push({ x: +x.toFixed(3), y: 3.34, z: 8.79 });
  addInstances(southSlatGeo, 'slat', southSlat, { cast: false });
  addBox(ROOM.W, 0.14, 0.06, 'baseboard', 0, 0.07, 8.75, { cast: false });

  // Entrance portal
  addBox(0.42, 3.95, 0.2, 'wallAccent', -1.63, 1.975, 8.72, { cast: true });
  addBox(0.42, 3.95, 0.2, 'wallAccent', 1.63, 1.975, 8.72, { cast: true });
  addBox(3.68, 0.5, 0.2, 'wallAccent', 0, 3.95, 8.72, { cast: true });
  addBox(0.14, 3.55, 0.26, null, -1.38, 1.775, 8.66, { material: mats.bronze, cast: true });
  addBox(0.14, 3.55, 0.26, null, 1.38, 1.775, 8.66, { material: mats.bronze, cast: true });
  addBox(2.9, 0.16, 0.26, null, 0, 3.52, 8.66, { material: mats.bronze, cast: true });
  // door leaves
  const doorL = addBox(1.29, 3.35, 0.085, 'door', -0.655, 1.675, 8.62, { cast: false });
  const doorR = addBox(1.29, 3.35, 0.085, 'door', 0.655, 1.675, 8.62, { cast: false });
  for (const side of [-1, 1]) {
    for (let k = 0; k < 5; k++) addBox(0.011, 2.65, 0.012, null, side * (0.28 + k * 0.17), 2.05, 8.57, { material: mats.brass, cast: false });
    // brass kick plate
    addBox(1.02, 0.24, 0.015, null, side * 0.655, 0.2, 8.566, { material: mats.brass, cast: false });
    // handles
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.25, 12), mats.brass);
    handle.position.set(side * 0.17, 1.72, 8.515); handle.castShadow = true; group.add(handle);
    addBox(0.04, 0.04, 0.11, null, side * 0.17, 2.22, 8.565, { material: mats.brass, cast: false });
    addBox(0.04, 0.04, 0.11, null, side * 0.17, 1.22, 8.565, { material: mats.brass, cast: false });
  }
  // brand sign above portal
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 1.62), mats.sign);
  sign.position.set(0, 4.94, 8.63); sign.rotation.y = Math.PI; group.add(sign);

  // Wall sconces
  for (const side of [-1, 1]) {
    addBox(0.14, 1.1, 0.05, null, side * 3.95, 3.15, 8.74, { material: mats.bronze, cast: false });
    addBox(0.035, 0.86, 0.035, 'led', side * 3.95, 3.15, 8.69, { cast: false, receive: false });
  }

  // Framed artworks on the south wall
  for (const side of [-1, 1]) {
    const artMat = side < 0 ? mats.art[0] : mats.art[1];
    const art = new THREE.Mesh(new THREE.PlaneGeometry(2.35, 2.95), artMat);
    art.position.set(side * 8.5, 3.3, 8.63); art.rotation.y = Math.PI; group.add(art);
    const fz = 8.60;
    addBox(2.55, 0.075, 0.085, null, side * 8.5, 4.84, fz, { material: mats.brass, cast: false });
    addBox(2.55, 0.075, 0.085, null, side * 8.5, 1.76, fz, { material: mats.brass, cast: false });
    addBox(0.075, 3.16, 0.085, null, side * 8.5 - 1.24, 3.3, fz, { material: mats.brass, cast: false });
    addBox(0.075, 3.16, 0.085, null, side * 8.5 + 1.24, 3.3, fz, { material: mats.brass, cast: false });
    // picture light
    addBox(0.9, 0.035, 0.07, null, side * 8.5, 4.96, 8.5, { material: mats.bronze, cast: false });
    addBox(0.82, 0.018, 0.025, 'led', side * 8.5, 4.925, 8.48, { cast: false, receive: false });
  }

  /* ---------- Floor-to-ceiling glazing ---------- */
  const addGlass = (w, h, x, y, z, ry = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mats.glass);
    m.position.set(x, y, z); m.rotation.y = ry; m.renderOrder = 4;
    m.castShadow = false; m.receiveShadow = false; group.add(m); reg(m, 'glass');
    return m;
  };
  // north glazing (z = -9)
  addGlass(27.9, 5.82, 0, 3.0, -8.92);
  for (let i = 0; i <= 7; i++) {
    const x = -14 + i * 4;
    addBox(0.075, 5.95, 0.14, 'frame', x, 2.98, -8.93, { cast: true, receive: false });
  }
  addBox(28, 0.055, 0.11, 'frame', 0, 2.72, -8.93, { cast: true, receive: false });
  addBox(28, 0.1, 0.16, 'frame', 0, 0.05, -8.93, { cast: true, receive: false });
  addBox(28, 0.14, 0.18, 'frame', 0, 5.95, -8.93, { cast: true, receive: false });
  // east glazing (x = 14)
  addGlass(17.9, 5.82, 13.93, 3.0, 0, -Math.PI / 2);
  for (let i = 0; i <= 5; i++) {
    const z = -9 + i * 3.6;
    addBox(0.14, 5.95, 0.075, 'frame', 13.93, 2.98, z, { cast: true, receive: false });
  }
  addBox(0.11, 0.055, 18, 'frame', 13.93, 2.72, 0, { cast: true, receive: false });
  addBox(0.16, 0.1, 18, 'frame', 13.93, 0.05, 0, { cast: true, receive: false });
  addBox(0.18, 0.14, 18, 'frame', 13.93, 5.95, 0, { cast: true, receive: false });
  // exterior ledge
  addBox(0.6, 0.18, 19.5, 'beam', 14.2, -0.2, 0, { cast: false });
  addBox(29.5, 0.18, 0.6, 'beam', 0, -0.2, -9.2, { cast: false });

  // Pleated curtains at the glazing edges
  const curtainSpecs = [
    { w: 1.5, h: 5.7, pos: [-12.96, 2.98, -8.58], ry: 0 },
    { w: 1.2, h: 5.7, pos: [11.55, 2.98, -8.62], ry: 0 },
    { w: 1.5, h: 5.7, pos: [13.55, 2.98, -7.6], ry: -Math.PI / 2 },
    { w: 1.2, h: 5.7, pos: [13.52, 2.98, 7.4], ry: -Math.PI / 2 }
  ];
  curtainSpecs.forEach((c, i) => {
    const m = new THREE.Mesh(pleatedPlane(c.w, c.h, 8 + i, 0.045), initial.curtain);
    m.position.set(...c.pos); m.rotation.y = c.ry; m.castShadow = false; m.receiveShadow = false; group.add(m); reg(m, 'curtain');
  });

  /* ---------- Reflective ceiling strips / fine detail ---------- */
  // bronze shadow gap at wall-ceiling junctions
  addBox(ROOM.W, 0.05, 0.05, null, 0, 6.37, -7.76, { material: mats.bronze, cast: false });
  addBox(ROOM.W, 0.05, 0.05, null, 0, 6.37, 7.76, { material: mats.bronze, cast: false });
  addBox(0.05, 0.05, 15.5, null, -12.76, 6.37, 0, { material: mats.bronze, cast: false });
  addBox(0.05, 0.05, 15.5, null, 12.76, 6.37, 0, { material: mats.bronze, cast: false });

  /* =========================================================
     LIGHTING RIG

     Physical units, not magic numbers: a single directional sun for direct
     daylight, a hemisphere term for sky/ground bounce, two area sources that
     represent the glazing itself, cove strips for artificial light and — on the
     profiles that can afford it — a pair of low bounce fills that stand in for
     the light the floor throws back at the ceiling.
     ========================================================= */
  const sun = new THREE.DirectionalLight(0xffdcb8, 3.2);
  // Keep the light far away along its own direction so the shadow frustum is
  // stable and every caster in the room fits inside it.
  sun.position.set(22, 30, -42);
  sun.target.position.set(0, 0.8, 2);
  sun.castShadow = true;
  const maxTex = renderer.capabilities.maxTextureSize >= 4096 ? 2048 : 1024;
  sun.shadow.mapSize.set(maxTex, maxTex);
  sun.shadow.camera.left = -16.5; sun.shadow.camera.right = 16.5;
  sun.shadow.camera.top = 12.5; sun.shadow.camera.bottom = -12.5;
  sun.shadow.camera.near = 4; sun.shadow.camera.far = 92;
  sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.045; sun.shadow.radius = 2.0;
  sun.shadow.camera.updateProjectionMatrix();
  scene.add(sun); scene.add(sun.target);

  const hemi = new THREE.HemisphereLight(0xbcd4ff, 0x5a4030, 0.35);
  scene.add(hemi);
  // Kept deliberately tiny: with a room-matched environment probe, a large flat
  // ambient term is what flattens an interior and kills contact depth.
  const ambient = new THREE.AmbientLight(0xffe8d2, 0.03);
  scene.add(ambient);

  const rectN = new THREE.RectAreaLight(0xffd4a8, 11.0, 24.5, 5.2);
  rectN.position.set(0, 3.2, -8.45); rectN.lookAt(0, 2.4, 0);
  scene.add(rectN);
  const rectE = new THREE.RectAreaLight(0xffd4a8, 7.5, 16, 5.2);
  rectE.position.set(13.45, 3.2, 0); rectE.lookAt(0, 2.4, 0);
  scene.add(rectE);

  const cove = [];
  // The cove wash sits at 4.2 m rather than tucked under the soffit: at 1 m below
  // the baffles an inverse-square point light clips them to white, while at human
  // height it fills the room and lifts the people standing in it.
  const covePos = [[-8, 4.2, -3.3], [8, 4.2, -3.3], [-8, 4.2, 3.3], [8, 4.2, 3.3]];
  covePos.forEach(([x, y, z]) => {
    const pl = new THREE.PointLight(0xffc78f, 55, 18, 2);
    pl.position.set(x, y, z); scene.add(pl); cove.push(pl);
  });
  // soft fill near the entrance
  const entryFill = new THREE.PointLight(0xffe2c4, 30, 14, 2);
  entryFill.position.set(0, 4.2, 6.5); scene.add(entryFill);

  // Indirect bounce: warm light coming back off the floor into the ceiling.
  // These face straight up so they light the ceiling and upper walls without
  // burning a hard white hotspot into the floor 0.5 m below the light source.
  const bounce = [];
  const bouncePos = [[-6.5, 0.5, 0.4], [6.5, 0.5, 0.4]];
  bouncePos.forEach(([x, y, z]) => {
    const pl = new THREE.SpotLight(0xffd9b0, 18, 15, 1.15, 0.9, 2);
    pl.position.set(x, y, z);
    pl.target.position.set(x, 6.4, z);
    pl.castShadow = false;
    scene.add(pl); scene.add(pl.target); bounce.push(pl);
  });

  /* Profile-driven light budget. Nothing is decided per frame. */
  function applyLightBudget() {
    const p = profile;
    const useArea = !p || p.lights.area;
    rectN.visible = useArea; rectE.visible = useArea;
    const coveCount = p ? p.lights.cove : cove.length;
    cove.forEach((l, i) => { l.visible = i < coveCount; });
    entryFill.visible = !p || p.lights.cove > 0;
    const bounceCount = p ? p.lights.bounce : bounce.length;
    bounce.forEach((l, i) => { l.visible = i < bounceCount; });
  }
  applyLightBudget();

  /* =========================================================
     SKY & CITY (part of the persistent shell)
     ========================================================= */
  const skyUniforms = {
    uTop: { value: new THREE.Color('#18345e') },
    uHorizon: { value: new THREE.Color('#ffb17a') },
    uBottom: { value: new THREE.Color('#4a3a35') },
    uSunColor: { value: new THREE.Color('#ffd7a8') },
    uSunDir: { value: new THREE.Vector3(0.34, 0.3, -0.89).normalize() },
    uCloud: { value: new THREE.Color('#f4d3bd') },
    uCloudAmt: { value: 0.5 }
  };
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms, side: THREE.BackSide, depthTest: false, depthWrite: false, fog: false,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uBottom; uniform vec3 uSunColor; uniform vec3 uSunDir; uniform vec3 uCloud; uniform float uCloudAmt;
      varying vec3 vDir;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
      float noise(vec2 p){
        vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(hash(i), hash(i+vec2(1.0,0.0)), f.x), mix(hash(i+vec2(0.0,1.0)), hash(i+vec2(1.0,1.0)), f.x), f.y);
      }
      float fbm(vec2 p){ float v=0.0; float a=0.5; for(int i=0;i<5;i++){ v += a*noise(p); p = p*2.03 + vec2(17.1,9.3); a*=0.5; } return v; }
      void main(){
        vec3 d = normalize(vDir);
        float y = d.y;
        float t = pow(clamp(y, 0.0, 1.0), 0.52);
        vec3 col = mix(uHorizon, uTop, t);
        col = mix(uBottom, col, smoothstep(-0.18, 0.02, y));
        // warmth hugging the horizon
        float hz = pow(1.0 - clamp(abs(y), 0.0, 1.0), 7.0);
        col += uHorizon * hz * 0.22;
        // sun disc & bloom
        float sd = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSunColor * pow(sd, 900.0) * 5.0;
        col += uSunColor * pow(sd, 28.0) * 0.38;
        // clouds - projected, thinning near horizon
        vec2 cuv = d.xz / (max(y, 0.0) + 0.22);
        float c = fbm(cuv * 0.9 + vec2(2.7, 1.3));
        c = smoothstep(0.48, 0.80, c) * smoothstep(0.015, 0.22, y) * (1.0 - smoothstep(0.55, 0.95, y));
        vec3 cloudCol = mix(uCloud, uSunColor, pow(sd, 4.0) * 0.65);
        col = mix(col, cloudCol, c * uCloudAmt);
        gl_FragColor = vec4(col, 1.0);
      }`
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(320, 48, 24), skyMat);
  sky.frustumCulled = false; sky.renderOrder = -100; scene.add(sky);

  // Distant city skyline outside the glass — simplified to matte graphic
  // silhouettes so the cluttered window-grid texture never competes with the
  // editorial palette.
  const cityGroup = new THREE.Group(); cityGroup.name = 'CitySkyline'; scene.add(cityGroup);
  const cityTextures = [];
  const cityMats = [new THREE.MeshStandardMaterial({
    color: 0x8e8a84, emissive: 0xe8d2b8, emissiveIntensity: 0.12,
    roughness: 0.95, metalness: 0.02, envMapIntensity: 0.15
  })];
  const cityDefs = [
    [-30, -44, 15, 14, 54], [-10, -57, 12, 12, 35], [11, -59, 12, 13, 32], [30, -47, 17, 15, 66], [-52, -52, 18, 16, 62],
    [54, -58, 19, 16, 76], [-43, -84, 20, 18, 82], [-7, -92, 16, 15, 70], [40, -94, 22, 18, 90], [78, -76, 20, 17, 68],
    [-74, -70, 18, 18, 58], [72, -34, 19, 20, 48], [42, -28, 16, 16, 42], [94, -8, 20, 20, 80], [51, -4, 16, 18, 55],
    [60, 24, 18, 18, 64], [92, 34, 22, 20, 74], [44, 52, 18, 18, 46], [74, 68, 20, 18, 60], [26, 96, 22, 20, 55],
    [-86, -12, 20, 20, 72], [-58, -22, 18, 18, 54], [-76, 42, 22, 20, 66], [-32, -14, 13, 14, 28]
  ];
  const cityGeo = new THREE.BoxGeometry(1, 1, 1);
  cityDefs.forEach(([x, z, w, d, h], i) => {
    if (Math.abs(x) < 16 && z > -24) return;
    const m = new THREE.Mesh(cityGeo, cityMats[0]);
    m.scale.set(w, h, d); m.position.set(x, -30 + h / 2, z);
    m.rotation.y = (i % 4 === 0) ? 0.12 : 0; m.castShadow = false; m.receiveShadow = false;
    cityGroup.add(m);
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshStandardMaterial({ color: 0x4c4a48, roughness: 0.98, metalness: 0.0 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -30.2; cityGroup.add(ground);

  // thin exterior visibility rail (glass balustrade line)
  addBox(28, 0.06, 0.1, null, 0, -0.9, -9.45, { material: mats.bronze, cast: false });
  addBox(0.1, 0.06, 18, null, 14.45, -0.9, 0, { material: mats.bronze, cast: false });

  /* =========================================================
     ATMOSPHERE OVERLAY (rendered after post-processing)
     ========================================================= */
  const overlayScene = new THREE.Scene();
  const shaftTex = makeShaftTexture();
  const shaftMats = [];
  const beamSpecs = [
    [[-9.5, 5.1, -8.6], [-12.2, 0.85, -1.0], 2.6, 0.085],
    [[-3.4, 5.2, -8.6], [-6.1, 0.85, -1.2], 3.2, 0.10],
    [[2.6, 5.2, -8.6], [-0.2, 0.85, -1.2], 3.2, 0.085],
    [[8.8, 5.0, -8.6], [5.9, 0.85, -1.3], 2.8, 0.08],
    [[13.3, 4.9, -4.6], [5.8, 0.85, -5.3], 2.6, 0.065],
    [[13.3, 4.9, 1.8], [6.0, 0.85, 0.8], 2.4, 0.055]
  ];
  beamSpecs.forEach(([start, end, width, segs]) => {
    const s = new THREE.Vector3(...start), e = new THREE.Vector3(...end);
    const dir = e.clone().sub(s); const len = dir.length(); dir.normalize();
    const side = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0));
    if (side.lengthSq() < 0.01) side.set(1, 0, 0);
    side.normalize().multiplyScalar(width / 2);
    const p = new Float32Array([
      s.x - side.x, s.y - side.y, s.z - side.z, s.x + side.x, s.y + side.y, s.z + side.z,
      e.x - side.x, e.y - side.y, e.z - side.z, e.x + side.x, e.y + side.y, e.z + side.z
    ]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(p, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]), 2));
    geo.setIndex([0, 1, 2, 2, 1, 3]);
    // Normal blending instead of additive: the shafts wash the room in warm
    // light without ever pushing an already bright floor past white.
    const mat = new THREE.MeshBasicMaterial({ map: shaftTex, color: 0xffd4a4, transparent: true, opacity: 0.075, blending: THREE.NormalBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: true, fog: false });
    shaftMats.push(mat);
    const mesh = new THREE.Mesh(geo, mat); mesh.renderOrder = 20; overlayScene.add(mesh);
  });
  // dust motes
  const dustCount = 420; const dustPos = new Float32Array(dustCount * 3); const dustSeed = T.rng(555);
  for (let i = 0; i < dustCount; i++) {
    dustPos[i * 3] = (dustSeed() - 0.5) * 25;
    dustPos[i * 3 + 1] = 0.35 + dustSeed() * 5.1;
    dustPos[i * 3 + 2] = -8.2 + dustSeed() * 15.4;
  }
  const dustGeo = new THREE.BufferGeometry(); dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({ map: makeDustTexture(), color: 0xffe1bd, size: 0.055, transparent: true, opacity: 0.46, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, toneMapped: false, fog: false });
  const dust = new THREE.Points(dustGeo, dustMat); dust.renderOrder = 21; overlayScene.add(dust);

  /* =========================================================
     PUBLIC METHODS
     ========================================================= */
  function applyArchPreset(key) {
    const preset = mats.arch[key] || mats.arch.startup;
    for (const obj of roles) {
      const role = obj.userData.archRole;
      if (!preset[role]) continue;
      const dims = TILE_SURFACES[role];
      // Re-tile to a real size in metres, once per material+size, then share it.
      obj.material = dims ? worldTileMaterial(preset[role], dims[0], dims[1], mats.tileMetres[role]) : preset[role];
    }
  }

  /* 06C / roadmap: continuous time of day. applyTimeOfDay accepts an hour
     (0..24) or the legacy 'day' / 'night' strings. At hour 12 every term is
     exactly the authored daylight configuration; morning, golden hour and
     night interpolate sun elevation/colour, sky, fog, city lights, interior
     fill, shafts, dust and exposure without touching layout or characters. */
  let lastLightingCfg = null;
  let timeOfDay = 'day';
  let timeHour = 12;
  const _cA = new THREE.Color(), _cB = new THREE.Color();
  const smooth01 = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  function timeProfile(hour) {
    const h = ((Number(hour) % 24) + 24) % 24;
    const day = smooth01(5.2, 7.1, h) * (1 - smooth01(17.0, 19.2, h));
    const night = 1 - day;
    const golden = Math.min(1,
      Math.max(0, 1 - Math.abs(h - 7.2) / 2.2) +
      Math.max(0, 1 - Math.abs(h - 17.2) / 2.4));
    const sunH = Math.max(0, Math.sin(Math.max(0, Math.min(1, (h - 6) / 12)) * Math.PI));
    return { h, day, night, golden, sunH };
  }
  function applyTimeOfDay(mode = 12) {
    const cfg = lastLightingCfg;
    if (typeof mode === 'string') {
      const m = mode.toLowerCase();
      timeHour = m === 'night' ? 0 : m === 'golden' ? 17.3 : m === 'morning' ? 8 : 12;
    } else {
      timeHour = ((Number(mode) % 24) + 24) % 24;
      if (!Number.isFinite(timeHour)) timeHour = 12;
    }
    const tp = timeProfile(timeHour);
    timeOfDay = tp.day >= 0.5 ? 'day' : 'night';
    if (!cfg) return timeOfDay;
    const fill = profile && profile.lights.interiorFill ? profile.lights.interiorFill : 1;
    const areaScale = profile ? profile.lights.areaIntensity : 1;
    const shaftScale = profile ? profile.shafts.opacityScale : 1;

    // Sun: elevation follows the day arc, intensity dies at night, colour warms at golden hour.
    const sunI = cfg.sunIntensity * (0.07 + 0.93 * tp.day) * (0.82 + 0.18 * tp.sunH);
    sun.intensity = sunI;
    _cA.set(cfg.sunColor);
    if (tp.golden > 0) _cA.lerp(_cB.set('#ffc58c'), tp.golden * 0.55);
    _cA.lerp(_cB.set('#9fb4d8'), tp.night * 0.85);
    sun.color.copy(_cA);
    if (cfg.sunPos) {
      const base = new THREE.Vector3(cfg.sunPos[0], cfg.sunPos[1], cfg.sunPos[2]).normalize();
      base.y = Math.max(0.12, base.y * (0.35 + 0.65 * tp.sunH));
      base.normalize().multiplyScalar(58);
      sun.position.set(base.x, base.y, base.z);
      skyUniforms.uSunDir.value.copy(base).normalize();
    }
    sun.target.position.set(0, 0.8, 2); sun.target.updateMatrixWorld();
    sun.shadow.needsUpdate = true;

    hemi.intensity = cfg.hemiIntensity * fill * (tp.day + tp.night * 0.38);
    hemi.color.set(cfg.hemiSky).lerp(_cB.set('#26344c'), tp.night * 0.75);
    hemi.groundColor.set(cfg.hemiGround).lerp(_cB.set('#15161a'), tp.night * 0.6);
    ambient.intensity = (cfg.ambient ?? 0.03) * fill * (1 + tp.night * 1.3);

    rectN.intensity = (cfg.rectN ?? 11) * areaScale * (0.12 + 0.88 * tp.day);
    rectE.intensity = (cfg.rectE ?? 7.5) * areaScale * (0.12 + 0.88 * tp.day);
    const practical = 1 + tp.night * 0.42;
    cove.forEach(l => { l.color.set(cfg.coveColor); l.intensity = cfg.coveIntensity * practical; });
    entryFill.color.set(cfg.coveColor); entryFill.intensity = (cfg.coveIntensity || 55) * 0.5 * practical;
    bounce.forEach(l => { l.color.set(cfg.bounceColor || cfg.coveColor || '#ffd9b0'); l.intensity = (cfg.bounceIntensity ?? 18) * practical; });

    if (cfg.skyTop) {
      skyUniforms.uTop.value.set(cfg.skyTop).lerp(_cB.set('#081426'), tp.night * 0.92);
      skyUniforms.uHorizon.value.set(cfg.skyHorizon).lerp(_cB.set('#22344e'), tp.night * 0.92)
        .lerp(_cB.set('#ffb07a'), tp.golden * 0.4 * (1 - tp.night));
      skyUniforms.uBottom.value.set(cfg.skyBottom).lerp(_cB.set('#0a0f16'), tp.night * 0.92);
      skyUniforms.uSunColor.value.set(cfg.skySun || cfg.sunColor)
        .lerp(_cB.set('#ffcf9e'), tp.golden * 0.5)
        .lerp(_cB.set('#9fb4d8'), tp.night * 0.85);
    }
    skyUniforms.uCloud.value.set(cfg.skyCloud || '#f4d3bd').lerp(_cB.set('#243348'), tp.night * 0.85);
    skyUniforms.uCloudAmt.value = (cfg.cloudAmt ?? 0.5) * (1 - tp.night * 0.45);

    cityMats.forEach((m) => {
      m.emissiveIntensity = (cfg.cityLight ?? 1.0) * (1 + tp.night * 1.6 + tp.golden * 0.25);
      m.color.set(cfg.cityTint || 0xbfb7ae).lerp(_cB.set('#1f2630'), tp.night * 0.8);
      m.emissive.set(cfg.cityGlow || 0xffe0b8);
    });
    if (scene.fog) {
      scene.fog.color.set(cfg.fogColor).lerp(_cB.set('#101923'), tp.night * 0.88);
      scene.fog.density = cfg.fogDensity;
    }
    shaftMats.forEach(m => {
      const base = (cfg.shaftOpacity ?? 0.11) * shaftScale * (0.06 + 0.94 * tp.day);
      m.color.set(cfg.shaftColor || '#ffd4a4').lerp(_cB.set('#ffc58c'), tp.golden * 0.5);
      m.opacity = base; m.userData.baseOpacity = base;
    });
    dustMat.color.set(cfg.dustColor || '#ffe1bd').lerp(_cB.set('#9fb0cc'), tp.night * 0.7);
    dustMat.opacity = (cfg.dustOpacity ?? 0.46) * (0.4 + 0.6 * tp.day);
    dust.visible = !profile || profile.shafts.dust;

    scene.environmentIntensity = (cfg.envIntensity ?? 1.0) * (profile ? profile.environment.intensity : 1) * (0.55 + 0.45 * tp.day);
    const exp = (cfg.exposure ?? 1.0) * (0.88 + 0.12 * tp.day);
    if (realism) realism.setExposure(exp);
    else renderer.toneMappingExposure = exp;
    return timeOfDay;
  }

  function applyLighting(cfg) {
    if (!cfg) return;
    lastLightingCfg = cfg;
    timeOfDay = 'day';
    const areaScale = profile ? profile.lights.areaIntensity : 1;
    // LOW runs no area lights, so the cheap hemisphere/ambient terms carry the
    // interior. That lift is a published part of the profile, not a hidden hack.
    const fill = profile && profile.lights.interiorFill ? profile.lights.interiorFill : 1;
    sun.color.set(cfg.sunColor); sun.intensity = cfg.sunIntensity;
    if (cfg.sunPos) {
      // sunPos is authored as a direction hint (relative to the room centre);
      // push it far out so shadow projection stays stable.
      const d = new THREE.Vector3(cfg.sunPos[0], cfg.sunPos[1], cfg.sunPos[2]).normalize().multiplyScalar(58);
      sun.position.set(d.x, d.y, d.z);
    }
    sun.target.position.set(0, 0.8, 2); sun.target.updateMatrixWorld();
    sun.shadow.needsUpdate = true;
    hemi.color.set(cfg.hemiSky); hemi.groundColor.set(cfg.hemiGround); hemi.intensity = cfg.hemiIntensity * fill;
    ambient.color.set(cfg.ambientColor || '#ffe8d2'); ambient.intensity = (cfg.ambient ?? 0.03) * fill;
    rectN.color.set(cfg.rectColor); rectN.intensity = (cfg.rectN ?? 11) * areaScale;
    rectE.color.set(cfg.rectColor); rectE.intensity = (cfg.rectE ?? 7.5) * areaScale;
    cove.forEach(l => { l.color.set(cfg.coveColor); l.intensity = cfg.coveIntensity; });
    entryFill.color.set(cfg.coveColor); entryFill.intensity = (cfg.coveIntensity || 55) * 0.5;
    bounce.forEach(l => { l.color.set(cfg.bounceColor || cfg.coveColor || '#ffd9b0'); l.intensity = cfg.bounceIntensity ?? 18; });
    skyUniforms.uTop.value.set(cfg.skyTop); skyUniforms.uHorizon.value.set(cfg.skyHorizon); skyUniforms.uBottom.value.set(cfg.skyBottom);
    skyUniforms.uSunColor.value.set(cfg.skySun || cfg.sunColor);
    skyUniforms.uCloud.value.set(cfg.skyCloud || '#f4d3bd'); skyUniforms.uCloudAmt.value = cfg.cloudAmt ?? 0.5;
    if (cfg.sunDir) skyUniforms.uSunDir.value.set(...cfg.sunDir).normalize();
    cityMats.forEach(m => { m.emissiveIntensity = cfg.cityLight ?? 1.0; m.color.set(cfg.cityTint || 0xbfb7ae); m.emissive.set(cfg.cityGlow || 0xffe0b8); });
    const shaftScale = profile ? profile.shafts.opacityScale : 1;
    shaftMats.forEach(m => { const base = (cfg.shaftOpacity ?? 0.11) * shaftScale; m.color.set(cfg.shaftColor || '#ffd4a4'); m.opacity = base; m.userData.baseOpacity = base; });
    dustMat.color.set(cfg.dustColor || '#ffe1bd'); dustMat.opacity = cfg.dustOpacity ?? 0.46;
    dust.visible = !profile || profile.shafts.dust;
    if (scene.fog) { scene.fog.color.set(cfg.fogColor); scene.fog.density = cfg.fogDensity; }
    scene.environmentIntensity = (cfg.envIntensity ?? 1.0) * (profile ? profile.environment.intensity : 1);
    if (realism) realism.setExposure(cfg.exposure ?? 1.0);
    else renderer.toneMappingExposure = cfg.exposure ?? 1.0;
    // Re-apply the current time so an identity/profile change keeps the slider
    // setting instead of snapping back to noon.
    if (timeHour !== 12) applyTimeOfDay(timeHour);
  }

  function update(time, dt) {
    dust.rotation.y = Math.sin(time * 0.03) * 0.012;
    dust.position.y = Math.sin(time * 0.11) * 0.07;
    // gentle shimmer of the sun shafts
    shaftMats.forEach((m, i) => { if (m.userData.baseOpacity === undefined) m.userData.baseOpacity = m.opacity; m.opacity = (m.userData.baseOpacity * (0.92 + 0.08 * Math.sin(time * 0.4 + i * 1.7))); });
  }

  function renderOverlay(rd, camera) {
    const prev = rd.autoClear; rd.autoClear = false; rd.clearDepth();
    rd.render(overlayScene, camera);
    rd.autoClear = prev;
  }

  applyArchPreset('startup');
  if (realism) realism.applyShadowQuality(sun);

  return {
    group, roles, overlayScene, cityGroup, sky, cityMats, cityTextures, shaftMats, dust, dustMat,
    lights: { sun, hemi, ambient, rectN, rectE, cove, entryFill, bounce },
    skyUniforms, skyMat, applyArchPreset, applyLighting, applyLightBudget, applyTimeOfDay,
    get timeOfDay() { return timeOfDay; }, get timeHour() { return timeHour; }, timeProfile,
    update, renderOverlay
  };
}
