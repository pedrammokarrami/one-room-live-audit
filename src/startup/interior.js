import * as THREE from 'three';
import { CORRIDOR, STARTUP_ROOMS } from './building.js';

/* =========================================================
   STARTUP WORLD — EDITORIAL FILM-SET SHELL (Path B)

   Open-front architectural sets inside the existing 28 x 18 m shell:
     · dropped ceilings: north row 4.8 m, south row 3.7 m, corridor 3.2 m
     · full-height room dividers at the building-plan boundaries
     · a fascia band above each open room front (2.45 m clearance) carrying
       the room's name plate, so every room reads as its own lit set from the
       corridor while the default overview camera keeps a clear sightline
     · linear LED strips under each ceiling

   Only geometry and wall colliders live here. Nothing in the API, Blueprint,
   furniture kit or character logic is changed.
   ========================================================= */

export const INTERIOR_SPEC = {
  northCeiling: 4.8,
  southCeiling: 3.7,
  corridorCeiling: 3.2,
  openingHeight: 2.45,
  partitionT: 0.3,
  frontZ: CORRIDOR.zMax + 0.15
};

function scaleBoxUV(geo, w, h, d, tile) {
  const uv = geo.attributes && geo.attributes.uv;
  if (!uv) return geo;
  const uDim = [d, d, w, w, w, w];
  const vDim = [h, h, d, d, h, h];
  for (let f = 0; f < 6; f++) {
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      if (i >= uv.count) break;
      uv.setXY(i, uv.getX(i) * uDim[f] / tile, uv.getY(i) * vDim[f] / tile);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

function signTexture(label, accent) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 104;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#17120f';
  ctx.fillRect(0, 0, 512, 104);
  ctx.strokeStyle = '#c39a56';
  ctx.lineWidth = 5;
  ctx.strokeRect(5, 5, 502, 94);
  ctx.fillStyle = accent || '#c39a56';
  ctx.fillRect(20, 30, 7, 44);
  let text = String(label || '').toUpperCase();
  let size = 36;
  ctx.font = '600 ' + size + 'px Georgia, "Times New Roman", serif';
  while (ctx.measureText(text).width > 436 && size > 18) {
    size -= 2;
    ctx.font = '600 ' + size + 'px Georgia, "Times New Roman", serif';
  }
  ctx.fillStyle = '#f2e3c8';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 268, 54);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function buildStartupInterior({ root, mats, colliders, rooms }) {
  if (!root || !mats) return null;
  const { northCeiling, southCeiling, corridorCeiling, openingHeight, partitionT, frontZ } = INTERIOR_SPEC;
  const arch = (mats.arch && mats.arch.startup) || {};
  const wallMat = arch.wall || mats.plasterWarm;
  const ceilingMat = arch.ceiling || mats.plasterWarm;
  const corridorCeilMat = mats.plasterCool || ceilingMat;
  const bandMat = arch.ceilingBand || mats.plasterDark;
  const ledMat = arch.led || mats.brass;
  const group = new THREE.Group();
  group.name = 'StartupInterior';
  root.add(group);

  const addBox = (w, h, d, mat, x, y, z, opt = {}) => {
    const geo = scaleBoxUV(new THREE.BoxGeometry(w, h, d), w, h, d, opt.tile || 2.8);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = opt.cast !== undefined ? opt.cast : true;
    m.receiveShadow = opt.receive !== undefined ? opt.receive : true;
    m.userData.noContactShadow = true;
    if (opt.noMerge) m.userData.noMerge = true;
    group.add(m);
    return m;
  };

  const addWallCollider = (x, z, hw, hd) => {
    if (Array.isArray(colliders)) colliders.push({ x, z, hw, hd, ry: 0 });
  };

  /* ---------- Dropped ceilings ----------
     Only the two room rows are covered. The corridor stays open to the full
     shell height as a clerestory, so the overview camera and the doorway
     hero shots can see across the corridor into the north row. */
  const northZ0 = -9, northZ1 = -frontZ;
  const southZ0 = frontZ, southZ1 = 9;
  addBox(28, 0.12, northZ1 - northZ0, ceilingMat, 0, northCeiling + 0.06, (northZ0 + northZ1) / 2, { tile: 3.2, receive: true });
  addBox(28, 0.12, southZ1 - southZ0, ceilingMat, 0, southCeiling + 0.06, (southZ0 + southZ1) / 2, { tile: 3.2, receive: true });

  /* ---------- Room dividers (full height to the dropped ceiling) ---------- */
  const northEdges = [], southEdges = [];
  for (const r of STARTUP_ROOMS) {
    if (r.side === 'north') { northEdges.push(r.xMin, r.xMax); }
    else { southEdges.push(r.xMin, r.xMax); }
  }
  const uniqueSorted = (arr) => Array.from(new Set(arr.map((v) => +v.toFixed(3)))).sort((a, b) => a - b);
  const northX = uniqueSorted(northEdges).filter((x) => x > -14 && x < 14);
  const southX = uniqueSorted(southEdges).filter((x) => x > -14 && x < 14);
  const dividerDepthN = Math.abs(northZ1 - northZ0);
  const dividerDepthS = Math.abs(southZ1 - southZ0);
  northX.forEach((x) => {
    addBox(partitionT, northCeiling, dividerDepthN, wallMat, x, northCeiling / 2, (northZ0 + northZ1) / 2);
    addWallCollider(x, (northZ0 + northZ1) / 2, partitionT / 2, dividerDepthN / 2);
  });
  southX.forEach((x) => {
    addBox(partitionT, southCeiling, dividerDepthS, wallMat, x, southCeiling / 2, (southZ0 + southZ1) / 2);
    addWallCollider(x, (southZ0 + southZ1) / 2, partitionT / 2, dividerDepthS / 2);
  });

  /* ---------- Open-front fascia bands with room name plates ---------- */
  // North fascia: opening 2.45 m, top at the north ceiling.
  addBox(28, northCeiling - openingHeight, partitionT, bandMat, 0, (northCeiling + openingHeight) / 2, -frontZ, { cast: false });
  // South fascia: opening 2.45 m, top at the south ceiling.
  addBox(28, southCeiling - openingHeight, partitionT, bandMat, 0, (southCeiling + openingHeight) / 2, frontZ, { cast: false });
  // Thin brass shadow line under each fascia.
  addBox(27.6, 0.035, 0.04, mats.brass, 0, openingHeight - 0.02, -frontZ + partitionT / 2 + 0.02, { cast: false, receive: false });
  addBox(27.6, 0.035, 0.04, mats.brass, 0, openingHeight - 0.02, frontZ - partitionT / 2 - 0.02, { cast: false, receive: false });

  const signMeshes = [];
  const roomById = new Map(STARTUP_ROOMS.map((r) => [r.id, r]));
  const list = Array.isArray(rooms) ? rooms : [];
  list.forEach((d) => {
    const room = roomById.get(d.id);
    if (!room) return;
    const north = room.side === 'north';
    const label = ((d.num ? d.num + '  ·  ' : '') + (d.short || d.name || d.id));
    const tex = signTexture(label, d.accent);
    const mat = new THREE.MeshStandardMaterial({
      map: tex, roughness: 0.55, metalness: 0.05, emissive: 0x1c140d, emissiveIntensity: 0.12
    });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.32, 0.27), mat);
    sign.position.set((room.xMin + room.xMax) / 2, 2.78, north ? -frontZ + partitionT / 2 + 0.012 : frontZ - partitionT / 2 - 0.012);
    if (!north) sign.rotation.y = Math.PI;
    sign.userData.noContactShadow = true;
    sign.userData.interiorSign = true;
    group.add(sign);
    signMeshes.push(sign);
  });

  /* ---------- Linear LED strips under each ceiling ---------- */
  const ledY = (y) => y - 0.075;
  const addLed = (w, d, x, y, z) => addBox(w, 0.035, d, ledMat, x, y, z, { cast: false, receive: false });
  // Suspended linear pendant over the double-height corridor.
  addBox(24.6, 0.045, 0.09, mats.blackMetal, 0, 4.62, 0, { cast: false, receive: false });
  addLed(24.4, 0.05, 0, 4.58, 0);
  const shownRooms = list.length ? list.map((d) => roomById.get(d.id)).filter(Boolean) : STARTUP_ROOMS;
  shownRooms.forEach((room) => {
    const north = room.side === 'north';
    const w = Math.max(2.4, room.xMax - room.xMin - 2.4);
    const cx = (room.xMin + room.xMax) / 2;
    const z = (room.zMin + room.zMax) / 2;
    const y = north ? northCeiling : southCeiling;
    addLed(w, 0.07, cx, ledY(y), z);
  });

  return { group, signMeshes, spec: INTERIOR_SPEC };
}
