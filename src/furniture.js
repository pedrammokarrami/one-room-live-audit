import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as T from './textures.js';
import { installProps } from './props.js';
import { makeFurnitureInstance } from './app/furniture-models.js';

const UNIT = new THREE.BoxGeometry(1, 1, 1);
UNIT.userData.shared = true;
const CYL_CACHE = new Map();
const RBOX_CACHE = new Map();

function rboxGeo(w, h, d, r = 0.03, seg = 2) {
  seg = Math.max(1, Math.min(2, seg));
  r = Math.max(0.004, Math.min(r, Math.min(w, h, d) * 0.48));
  const key = `${w.toFixed(3)}_${h.toFixed(3)}_${d.toFixed(3)}_${r.toFixed(3)}_${seg}`;
  let geo = RBOX_CACHE.get(key);
  if (!geo) { geo = new RoundedBoxGeometry(w, h, d, seg, r); geo.userData.shared = true; RBOX_CACHE.set(key, geo); }
  return geo;
}
function cylGeo(rt, rb, h, seg = 16, open = false) {
  const key = `${rt.toFixed(3)}_${rb.toFixed(3)}_${h.toFixed(3)}_${seg}_${open}`;
  let geo = CYL_CACHE.get(key);
  if (!geo) { geo = new THREE.CylinderGeometry(rt, rb, h, seg, 1, open); geo.userData.shared = true; CYL_CACHE.set(key, geo); }
  return geo;
}

let LEAF_GEO = null;
function leafGeometry() {
  if (LEAF_GEO) return LEAF_GEO;
  const s = new THREE.Shape();
  s.moveTo(0, -0.22);
  s.bezierCurveTo(0.10, -0.18, 0.155, -0.02, 0.105, 0.10);
  s.bezierCurveTo(0.07, 0.18, 0.02, 0.22, 0, 0.24);
  s.bezierCurveTo(-0.02, 0.22, -0.07, 0.18, -0.105, 0.10);
  s.bezierCurveTo(-0.155, -0.02, -0.10, -0.18, 0, -0.22);
  const geo = new THREE.ShapeGeometry(s, 10);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    pos.setZ(i, -0.12 * Math.pow(x / 0.14, 2) - 0.02 * Math.sin((y + 0.22) * 7));
  }
  geo.translate(0, 0.22, 0);
  geo.computeVertexNormals();
  geo.userData.shared = true;
  LEAF_GEO = geo;
  return geo;
}

function keyboardTexture() {
  const c = T.makeCanvas(256, 96); const ctx = c.getContext('2d');
  ctx.fillStyle = '#15171b'; ctx.fillRect(0, 0, 256, 96);
  const cols = 14, rows = 5;
  for (let r = 0; r < rows; r++) for (let x = 0; x < cols; x++) {
    const kw = 256 / cols - 4, kh = (r === 4 ? 40 : 15);
    const px = 2 + x * (256 / cols); const py = r === 4 ? 50 : 4 + r * 17.5;
    ctx.fillStyle = '#262a31'; ctx.fillRect(px, py, r === 4 && x === 3 ? kw * 4 : kw, kh);
    ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(px, py, r === 4 && x === 3 ? kw * 4 : kw, 1.5);
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; return tex;
}

function makeBoardTexture({ style = 'ideas', accent = '#f09a63', title = 'WORKING BOARD', seed = 1 }) {
  const W = 768, H = 512; const c = T.makeCanvas(W, H); const ctx = c.getContext('2d'); const r = T.rng(seed * 97 + 13);
  const bg = ctx.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#f5f2ec'); bg.addColorStop(1, '#ebe6dc');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  // ghost grid
  ctx.strokeStyle = 'rgba(60,55,50,0.05)'; ctx.lineWidth = 1;
  for (let x = 0; x < W; x += 32) { ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); ctx.stroke(); }
  for (let y = 0; y < H; y += 32) { ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); ctx.stroke(); }
  // header
  ctx.fillStyle = '#262320'; ctx.font = '700 21px Manrope, Arial, sans-serif'; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  ctx.fillText(title, 34, 42);
  ctx.fillStyle = accent; ctx.fillRect(34, 52, 62, 4);
  ctx.fillStyle = 'rgba(50,45,40,0.5)'; ctx.font = '600 10px Manrope, Arial, sans-serif';
  ctx.fillText('LIVE WORKING SESSION  ·  ' + ['Q3', 'SPRINT 14', 'WORKSHOP 04'][seed % 3], 34, 72);
  ctx.textAlign = 'right'; ctx.fillText('ONE ROOM STUDIO', W - 34, 42);

  const ink = '#3b3631', dim = 'rgba(55,50,45,0.55)';
  const stickies = ['#f2d477', '#eab3a0', '#a9d4b6', '#9cc3dd', '#f0b87e', '#d0b3dc'];
  const sticky = (x, y, w, h, text, i, rot = 0) => {
    ctx.save(); ctx.translate(x + w / 2, y + h / 2); ctx.rotate(rot); ctx.translate(-w / 2, -h / 2);
    ctx.fillStyle = 'rgba(40,30,20,0.14)'; ctx.fillRect(3, 4, w, h);
    ctx.fillStyle = stickies[i % stickies.length]; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.2)'; ctx.fillRect(0, 0, w, 6);
    ctx.fillStyle = '#39332d'; ctx.font = '700 11px Manrope, Arial, sans-serif'; ctx.textAlign = 'left';
    const words = text.split(' '); let line = '', ly = 22;
    for (const word of words) { const test = line ? line + ' ' + word : word; if (ctx.measureText(test).width > w - 14) { ctx.fillText(line, 8, ly); line = word; ly += 14; } else line = test; }
    if (line) ctx.fillText(line, 8, ly);
    ctx.restore();
  };

  if (style === 'numbers') {
    ctx.fillStyle = '#f0ece4'; ctx.fillRect(34, 92, 330, 180);
    ctx.strokeStyle = 'rgba(50,45,40,0.12)'; ctx.strokeRect(34.5, 92.5, 329, 179);
    const bars = [56, 82, 70, 108, 128, 118, 156];
    bars.forEach((b, i) => { ctx.fillStyle = i === 6 ? accent : 'rgba(60,70,85,0.7)'; ctx.fillRect(62 + i * 42, 250 - b, 25, b); ctx.fillStyle = dim; ctx.fillRect(62 + i * 42, 254, 25, 1); });
    ctx.fillStyle = ink; ctx.font = '600 10px Manrope, Arial, sans-serif'; ctx.fillText('MRR GROWTH / 7 MONTHS', 52, 110);
    // right panel KPI blocks
    [['RUNWAY', '23 mo', accent], ['BURN', '$86.4k', '#4a7d6a'], ['FORECAST', '108%', '#bd7c4c']].forEach(([l, val, col], i) => {
      ctx.fillStyle = 'rgba(240,235,226,0.85)'; ctx.fillRect(392, 92 + i * 62, 330, 50);
      ctx.fillStyle = col; ctx.fillRect(392, 92 + i * 62, 4, 50);
      ctx.fillStyle = dim; ctx.font = '700 9px Manrope, Arial, sans-serif'; ctx.fillText(l, 410, 114 + i * 62);
      ctx.fillStyle = ink; ctx.font = '700 23px Manrope, Arial, sans-serif'; ctx.fillText(val, 410, 135 + i * 62);
    });
    sticky(52, 300, 128, 108, 'Hold hiring until Q4. Revisit after pilot.', 0, -0.03);
    sticky(200, 310, 128, 108, 'Shift 12% spend to partner channel.', 2, 0.03);
    sticky(350, 300, 142, 108, 'Target: 24 months runway at current burn.', 3, -0.02);
    sticky(520, 312, 130, 108, 'Weekly cash review — Mondays 09:00.', 4, 0.04);
    // arrows
    ctx.strokeStyle = accent; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(370, 200); ctx.quadraticCurveTo(392, 160, 420, 150); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(420, 150); ctx.lineTo(407, 151); ctx.lineTo(413, 162); ctx.closePath(); ctx.fillStyle = accent; ctx.fill();
  } else if (style === 'journey') {
    const steps = [['DISCOVER', 'Search, referral or event'], ['CONSIDER', 'Landing page & proof'], ['EXPERIENCE', 'First meaningful win'], ['ADVOCATE', 'Story, referral, expansion']];
    steps.forEach(([t, s], i) => {
      const x = 34 + i * 176;
      ctx.fillStyle = 'rgba(240,235,226,0.9)'; ctx.fillRect(x, 112, 160, 150);
      ctx.strokeStyle = 'rgba(50,45,40,0.12)'; ctx.strokeRect(x + 0.5, 112.5, 159, 149);
      ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(x + 28, 140, 11, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '700 10px Manrope, Arial, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(String(i + 1), x + 28, 144); ctx.textAlign = 'left';
      ctx.fillStyle = ink; ctx.font = '700 13px Manrope, Arial, sans-serif'; ctx.fillText(t, x + 46, 145);
      ctx.fillStyle = dim; ctx.font = '500 10px Manrope, Arial, sans-serif';
      // simple wrapped description
      let line = '', ly = 174; for (const word of s.split(' ')) { const test = line ? line + ' ' + word : word; if (ctx.measureText(test).width > 132) { ctx.fillText(line, x + 14, ly); line = word; ly += 14; } else line = test; } if (line) ctx.fillText(line, x + 14, ly);
      // mini wireframe
      ctx.fillStyle = 'rgba(60,70,85,0.12)'; ctx.fillRect(x + 14, 210, 132, 38);
      ctx.fillStyle = i === 3 ? accent : 'rgba(60,70,85,0.35)'; ctx.fillRect(x + 22, 218, 48, 6); ctx.fillRect(x + 22, 230, 86, 5);
      if (i < 3) { ctx.strokeStyle = accent; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x + 163, 188); ctx.lineTo(x + 174, 188); ctx.stroke(); }
    });
    for (let i = 0; i < 5; i++) sticky(38 + i * 142, 302, 116, 96, ['Ask: what almost stopped them?', 'Add social proof near CTA', 'Demo in first session', 'Template for onboarding', 'Measure time-to-value'][i], i + 1, (i % 2 ? 1 : -1) * 0.025);
  } else {
    // ideas / strategy board
    // mind map
    ctx.strokeStyle = 'rgba(60,55,50,0.35)'; ctx.lineWidth = 2;
    const cx = 228, cy = 228;
    const branches = [[110, 140], [108, 304], [340, 122], [356, 300], [310, 218]];
    branches.forEach(([bx, by], i) => {
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.bezierCurveTo(cx + (bx - cx) * 0.4, cy, cx + (bx - cx) * 0.6, by, bx, by); ctx.strokeStyle = i === 4 ? accent : 'rgba(60,55,50,0.30)'; ctx.stroke();
    });
    ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(cx, cy, 50, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '700 13px Manrope, Arial, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('THE BIG', cx, cy - 2); ctx.fillText('QUESTION', cx, cy + 14); ctx.textAlign = 'left';
    const labels = [['WHO', 50, 118], ['WHAT', 48, 332], ['WHY NOW', 354, 104], ['HOW', 376, 322], ['MOAT', 322, 200]];
    labels.forEach(([l, x, y], i) => {
      ctx.fillStyle = 'rgba(240,235,226,0.95)'; ctx.fillRect(x, y, 90, 32);
      ctx.strokeStyle = i === 4 ? accent : 'rgba(50,45,40,0.18)'; ctx.strokeRect(x + 0.5, y + 0.5, 89, 31);
      ctx.fillStyle = ink; ctx.font = '700 11px Manrope, Arial, sans-serif'; ctx.fillText(l, x + 12, y + 21);
    });
    sticky(58, 350, 118, 92, 'Who feels this pain most sharply?', 0, -0.03);
    sticky(198, 358, 122, 92, 'Smallest lovable product', 2, 0.02);
    sticky(348, 360, 118, 92, 'Partner-led distribution', 3, -0.02);
    sticky(490, 342, 126, 92, 'Proprietary workflow data', 1, 0.04);
    sticky(496, 112, 126, 92, 'Regulatory tailwind', 4, 0.03);
    sticky(640 - 126, 226, 120, 92, 'Price as a signal', 5, -0.03);
    // small annotations
    ctx.fillStyle = dim; ctx.font = '500 11px Manrope, Arial, sans-serif';
    ctx.fillText('→ validate with 5 design partners before build', 56, 292);
    ctx.strokeStyle = accent; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(520, 328); ctx.quadraticCurveTo(556, 300, 550, 260); ctx.stroke();
  }
  // canvas grain
  for (let i = 0; i < 900; i++) { ctx.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.03)'; ctx.fillRect(r() * W, r() * H, 2, 1); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.needsUpdate = true;
  return tex;
}

const rackTexCache = new Map();
const oscTexCache = new Map();
function makeRackTexture(accent = '#4edccb') {
  const W = 256, H = 512; const c = T.makeCanvas(W, H); const ctx = c.getContext('2d'); const r = T.rng(404);
  ctx.fillStyle = '#0c1016'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#161c24'; ctx.fillRect(0, 0, W, 438);
  const units = 11; const uh = 438 / units;
  for (let i = 0; i < units; i++) {
    const y = i * uh + 3;
    ctx.fillStyle = i % 2 ? '#18212b' : '#141c25'; ctx.fillRect(8, y, W - 16, uh - 6);
    ctx.strokeStyle = 'rgba(200,220,240,0.12)'; ctx.strokeRect(8.5, y + 0.5, W - 17, uh - 7);
    // vents
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    for (let vx = 0; vx < 10; vx++) ctx.fillRect(20 + vx * 9, y + 9, 4, uh - 24);
    for (let l = 0; l < 5; l++) { ctx.fillStyle = l === 0 ? accent : (r() > 0.35 ? '#7de3a1' : '#3f7ea6'); ctx.globalAlpha = 0.5 + r() * 0.5; ctx.fillRect(W - 78 + l * 11, y + 12, 5, 4); }
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(W - 58, y + uh - 20, 34, 3);
  }
  // bottom patch panel & cables
  ctx.fillStyle = '#0d1218'; ctx.fillRect(0, 438, W, 74);
  for (let i = 0; i < 14; i++) { ctx.fillStyle = ['#4a7fb5', '#c58e4a', '#6d9d78', accent][i % 4]; ctx.fillRect(16 + i * 16, 452, 6, 10); ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(16 + i * 16, 462, 6, 28 + (i % 3) * 6); }
  ctx.fillStyle = accent; ctx.fillRect(W - 18, 16, 3, 420);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; return T.keepTexture(tex);
}
function rackTexture(accent = '#4edccb') {
  if (!rackTexCache.has(accent)) rackTexCache.set(accent, makeRackTexture(accent));
  return rackTexCache.get(accent);
}

function makeOscTexture(accent = '#4edccb') {
  const W = 256, H = 160; const c = T.makeCanvas(W, H); const ctx = c.getContext('2d');
  ctx.fillStyle = '#07100f'; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(80,170,150,0.18)'; ctx.lineWidth = 1;
  for (let x = 0; x <= W; x += 32) { ctx.beginPath(); ctx.moveTo(x + .5, 0); ctx.lineTo(x + .5, H); ctx.stroke(); }
  for (let y = 0; y <= H; y += 32) { ctx.beginPath(); ctx.moveTo(0, y + .5); ctx.lineTo(W, y + .5); ctx.stroke(); }
  ctx.strokeStyle = accent; ctx.lineWidth = 2.2; ctx.shadowColor = accent; ctx.shadowBlur = 8;
  ctx.beginPath(); for (let x = 0; x <= W; x += 2) { const y = H / 2 + Math.sin(x * 0.09) * 24 + Math.sin(x * 0.31) * 5; x ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.38)'; ctx.lineWidth = 1; ctx.shadowBlur = 0;
  ctx.beginPath(); for (let x = 0; x <= W; x += 2) { const y = H * 0.3 + Math.sin(x * 0.05 + 1.3) * 9; x ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.65)'; ctx.font = '600 9px Menlo, monospace'; ctx.fillText('CH1 500mV', 8, 14); ctx.fillText('f 1.284kHz', W - 74, 14);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; return T.keepTexture(tex);
}
function oscTexture(accent = '#4edccb') {
  if (!oscTexCache.has(accent)) oscTexCache.set(accent, makeOscTexture(accent));
  return oscTexCache.get(accent);
}

export function createFurnitureKit(mats, screenManager) {
  const K = {};
  const glowCache = new Map();
  const rugCache = new Map();
  const boardCache = new Map();
  const keyboardTex = keyboardTexture();
  const safetyOrange = new THREE.MeshStandardMaterial({ color: 0xd8672e, roughness: 0.42, metalness: 0.25, envMapIntensity: 0.9 });
  const safetyLight = new THREE.MeshStandardMaterial({ color: 0xd9d4c8, roughness: 0.45, metalness: 0.15, envMapIntensity: 0.8 });
  const leafInstMat = mats.leafMid.clone(); leafInstMat.color.set(0xffffff); leafInstMat.side = THREE.DoubleSide;
  const bookInstMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.0, envMapIntensity: 0.45 });

  K.mats = mats; K.screens = screenManager; K.safetyOrange = safetyOrange; K.safetyLight = safetyLight;
  K.uploadTexture = T.keepTexture;

  K.matOf = (v) => (v && v.isMaterial) ? v : (mats[v] || mats.walnut);
  /* Accent light lines used to be unlit, unexposed colour — which is what made
     strips and halos read as neon. They are now tone-mapped emitters so the
     room's exposure and grade govern how bright they can be. */
  K.glowMat = (color = '#ffd6a4', opacity = 1) => {
    const key = color + '_' + opacity;
    if (!glowCache.has(key)) {
      const m = new THREE.MeshStandardMaterial({
        color: 0x050505, emissive: new THREE.Color(color), emissiveIntensity: 1.35 * (0.55 + 0.45 * opacity),
        roughness: 0.45, metalness: 0.0, envMapIntensity: 0.4,
        transparent: opacity < 1, opacity, depthWrite: opacity >= 1
      });
      glowCache.set(key, m);
    }
    return glowCache.get(key);
  };
  K.add = (parent, mesh, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0) => {
    mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz); parent.add(mesh); return mesh;
  };
  K.rbox = (w, h, d, r, mat, cast = true, receive = true, seg = 2) => {
    const m = new THREE.Mesh(rboxGeo(w, h, d, r, seg), mat); m.castShadow = cast; m.receiveShadow = receive; return m;
  };
  K.box = (w, h, d, mat, cast = true, receive = true) => {
    const m = new THREE.Mesh(UNIT, mat); m.scale.set(w, h, d); m.castShadow = cast; m.receiveShadow = receive; return m;
  };
  K.cyl = (rt, rb, h, seg, mat, cast = true, receive = true, open = false) => {
    const m = new THREE.Mesh(cylGeo(rt, rb, h, seg, open), mat); m.castShadow = cast; m.receiveShadow = receive; return m;
  };
  K.sphere = (r, mat, seg = 18, cast = true) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.max(8, Math.round(seg * 0.7))), mat); m.castShadow = cast; m.receiveShadow = true; return m;
  };
  K.strut = (parent, a, b, r, mat, seg = 8, cast = true) => {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b); const dir = vb.clone().sub(va); const len = dir.length();
    const m = new THREE.Mesh(cylGeo(r, r, len, seg), mat); m.position.copy(va).add(vb).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()); m.castShadow = cast; m.receiveShadow = true; parent.add(m); return m;
  };
  K.taperedLeg = (h, rTop, rBot, mat) => K.cyl(rTop, rBot, h, 10, mat);

  /* =====================================================
     DESK & WORKSTATIONS
     ===================================================== */
  K.desk = function (parent, o = {}) {
    const x = o.x || 0, z = o.z || 0, ry = o.ry || 0, w = o.w || 1.75, d = o.d || 0.8, h = o.h || 0.75;
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; parent.add(g);
    if (Array.isArray(o.workstations)) {
      const hasKeyboard = o.accessories !== false;
      const laptop = o.monitors === 'laptop';
      const keyboardZ = laptop ? 0.12 : 0.2;
      const worldPoint = (lx, ly, lz) => ({
        x: x + lx * Math.cos(ry) + lz * Math.sin(ry),
        y: ly,
        z: z - lx * Math.sin(ry) + lz * Math.cos(ry)
      });
      o.workstations.push({
        x, z, ry, deskTopY: h,
        keyboard: hasKeyboard ? {
          left: worldPoint(-0.075, h + 0.055, keyboardZ),
          right: worldPoint(0.075, h + 0.055, keyboardZ),
          center: worldPoint(0, h + 0.055, keyboardZ)
        } : null,
        mouse: hasKeyboard && !laptop ? worldPoint(0.30, h + 0.055, 0.22) : null,
        screen: worldPoint(0, h + 0.45, -d * 0.18)
      });
    }
    // Scanned CC0 furniture (ticket da04aa75): when the named model is loaded
    // the desk body is the scanned mesh fitted to this desk's own box (w × h × d),
    // and the primitive top/legs/drawers/modesty below are skipped. The
    // collider, workstation targets and every accessory keep their positions.
    const scan = o.scanned ? makeFurnitureInstance(o.scanned, { w, h, d }) : null;
    if (o.scanned) g.userData.furnitureModel = { name: o.scanned, loaded: !!scan };
    if (scan) g.add(scan);
    if (!scan) {
      const topMat = K.matOf(o.top || 'walnut');
      const legMat = K.matOf(o.base || 'blackMetal');
      const bodyMat = K.matOf(o.body || o.top || 'walnut');
      const drawers = o.drawers !== false;
      const top = K.add(g, K.rbox(w, 0.06, d, 0.028, topMat, true, true, 3), 0, h - 0.03, 0);
      // leather inlay writing pad
      if (o.pad !== false) {
        K.add(g, K.rbox(Math.min(0.72, w * 0.42), 0.012, d * 0.5, 0.012, mats.leatherCharcoal, false, true), 0, h + 0.004, d * 0.12);
      }
      // slim apron
      K.add(g, K.box(w - 0.22, 0.05, d - 0.26, mats.graphite), 0, h - 0.072, 0);
      if (o.legs === 'wood') {
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) K.add(g, K.taperedLeg(h - 0.07, 0.026, 0.018, legMat), sx * (w / 2 - 0.12), (h - 0.07) / 2, sz * (d / 2 - 0.1));
        K.add(g, K.box(w - 0.26, 0.035, 0.035, legMat), 0, 0.16, -d / 2 + 0.1);
      } else {
        for (const sx of [-1, 1]) {
          K.add(g, K.box(0.045, h - 0.09, 0.045, legMat), sx * (w / 2 - 0.11), (h - 0.09) / 2 + 0.02, -(d / 2 - 0.1));
          K.add(g, K.box(0.045, h - 0.09, 0.045, legMat), sx * (w / 2 - 0.11), (h - 0.09) / 2 + 0.02, (d / 2 - 0.1));
          K.add(g, K.box(0.055, 0.035, d - 0.06, legMat), sx * (w / 2 - 0.11), 0.018, 0);
          K.add(g, K.box(0.055, 0.035, d - 0.06, legMat), sx * (w / 2 - 0.11), h - 0.105, 0);
        }
        K.add(g, K.box(w - 0.3, 0.035, 0.035, legMat), 0, h - 0.11, -(d / 2 - 0.1));
      }
      if (drawers) {
        const side = o.drawerSide === undefined ? 1 : o.drawerSide;
        const pw = 0.44, ph = 0.5, pd = 0.54;
        const px = side * (w / 2 - 0.34), py = h - 0.065 - ph / 2, pz = 0.0;
        K.add(g, K.rbox(pw, ph, pd, 0.02, bodyMat), px, py, pz);
        for (let i = 0; i < 3; i++) {
          const fy = py - ph / 2 + 0.09 + i * (ph - 0.12) / 2;
          K.add(g, K.rbox(pw - 0.035, (ph - 0.15) / 3, 0.022, 0.008, bodyMat, true, true), px, fy, pz + pd / 2 + 0.006);
          K.add(g, K.rbox(0.16, 0.016, 0.026, 0.006, mats.brass, true, true), px, fy + 0.026, pz + pd / 2 + 0.026);
        }
      }
      // modesty panel
      if (o.modesty !== false) {
        if (o.modesty === 'wood') K.add(g, K.rbox(w - 0.3, 0.42, 0.035, 0.015, bodyMat, true, true), 0, 0.42, -d / 2 + 0.13);
        else K.add(g, K.box(w - 0.28, 0.3, 0.02, mats.graphite), 0, 0.44, -d / 2 + 0.14);
      }
    }
    // monitor setup
    const screensList = o.screens;
    const screenSpecs = o.monitorSpecs || [];
    const mkSpec = (i, fallbackKind) => screenSpecs[i] || Object.assign({}, o.monitorSpec || {
      kind: fallbackKind || 'design', title: o.screenTitle || 'Workspace', subtitle: o.screenSub || 'LIVE DESK',
      accent: o.accent || '#79aaff', style: o.style || 'dark', dept: o.deptName || 'ONE ROOM'
    });
    const mkInter = (item, spec) => o.monitorInteraction || K.screenInteraction(item, spec, o.deptName || spec.subtitle || 'WORKSPACE');
    if (o.monitors === 'laptop') {
      K.laptop(g, { x: 0, z: 0.12, y: h + 0.006, ry: 0.0, w: 0.36, spec: mkSpec(0, 'design'), screens: screensList, interaction: null });
    } else if (o.monitors === 1) {
      const mw = 0.84, mh = 0.48; const spec = mkSpec(0, 'design'); const item = screenManager.create(spec); if (screensList) screensList.push(item);
      const mesh = K.screenPlane(g, { x: 0, y: h + mh / 2 + 0.26, z: -d * 0.18, w: mw, h: mh, item, interaction: mkInter(item, spec), stand: true, standBaseY: h, scannedStand: o.scanned ? 'productMonitorStand' : null });
      if (mesh) mesh.userData.screenItem = item;
    } else if (o.monitors === 2) {
      const mw = 0.64, mh = 0.38;
      [-1, 1].forEach((s, idx) => {
        const spec = mkSpec(idx, idx === 0 ? 'design' : 'code'); const item = screenManager.create(spec); if (screensList) screensList.push(item);
        const mesh = K.screenPlane(g, { x: s * 0.335, y: h + mh / 2 + 0.25, z: -d * 0.18, ry: -s * 0.12, w: mw, h: mh, item, interaction: mkInter(item, spec), stand: true, standBaseY: h, scannedStand: o.scanned ? 'productMonitorStand' : null });
        if (mesh) mesh.userData.screenItem = item;
      });
    }
    // keyboard & accessories
    if (o.accessories !== false && o.monitors !== 'laptop') {
      K.add(g, K.rbox(0.38, 0.013, 0.13, 0.008, mats.graphite, false, true), 0, h + 0.012, 0.2);
      const kbTop = new THREE.Mesh(new THREE.PlaneGeometry(0.355, 0.112), new THREE.MeshStandardMaterial({ map: keyboardTex, roughness: 0.6, metalness: 0.1 }));
      kbTop.rotation.x = -Math.PI / 2; kbTop.position.set(0, h + 0.02, 0.2); g.add(kbTop);
      K.add(g, K.rbox(0.06, 0.026, 0.105, 0.02, mats.blackLacquer, true, true), 0.3, h + 0.018, 0.22);
      if (o.monitors !== 0) K.add(g, K.rbox(0.1, 0.02, 0.06, 0.008, mats.blackMetal, false, true), -0.31, h + 0.014, 0.2);
    }
    if (o.mug !== false) {
      const mug = K.mug(mats.ceramicWhite, o.mugColor || null);
      K.add(g, mug, -w / 2 + 0.2, h + 0.006, 0.14, 0.4);
    }
    if (o.notebook !== false) {
      K.add(g, K.rbox(0.23, 0.018, 0.3, 0.008, mats.paper, false, true), w / 2 - 0.19, h + 0.014, 0.0, 0.14);
      K.add(g, K.rbox(0.22, 0.007, 0.29, 0.006, mats.paperWarm, false, true), w / 2 - 0.19, h + 0.027, 0.0, 0.14);
      K.add(g, K.box(0.012, 0.012, 0.16, mats.brass, false, false), w / 2 - 0.05, h + 0.034, 0.02, 0, 0, 0.5);
    }
    if (o.lamp) {
      const lamp = K.deskLamp(o.lampMaterial || 'brass');
      K.add(g, lamp, -w / 2 + 0.17, h + 0.006, -d / 2 + 0.15, 0.7);
    }
    if (o.ctx && o.ctx.col && o.col !== false) o.ctx.col(x, z, w / 2 + 0.03, d / 2 + 0.06, ry);
    return g;
  };

  K.mug = function (mat = mats.ceramicWhite, colorMat = null) {
    const g = new THREE.Group(); const m = colorMat ? K.matOf(colorMat) : mat;
    K.add(g, K.cyl(0.042, 0.036, 0.095, 20, m), 0, 0.0475, 0);
    K.add(g, K.cyl(0.038, 0.038, 0.004, 20, mats.soil, false, false), 0, 0.094, 0);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.008, 8, 18, Math.PI * 1.25), m);
    handle.rotation.z = -0.6; handle.position.set(0.044, 0.05, 0); handle.castShadow = true; g.add(handle);
    return g;
  };

  K.screenPlane = function (parent, o) {
    const w = o.w || 0.64, h = o.h || 0.38, x = o.x || 0, y = o.y || 1.1, z = o.z || 0, ry = o.ry || 0;
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; parent.add(g);
    // housing
    K.add(g, K.rbox(w + 0.04, h + 0.04, 0.045, 0.014, mats.screenBezel, true, true), 0, 0, -0.014);
    K.add(g, K.box(w + 0.015, h + 0.015, 0.012, mats.screenBezel), 0, 0, 0.011);
    let mat;
    if (o.item) mat = mats.screenPanel(o.item.texture, { intensity: o.glow ?? 1.25 });
    else mat = mats.screenOff;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    screen.position.set(0, 0, 0.019); g.add(screen);
    if (o.interaction) screen.userData.interaction = o.interaction;
    if (o.item) { o.item.mesh = screen; screen.userData.screenItem = o.item; }
    if (o.stand) {
      const baseY = (o.standBaseY !== undefined) ? o.standBaseY : y - h / 2 - 0.24;
      // Coordinates below are in this group's local space (origin = screen centre).
      const baseLocal = baseY - y + 0.008;
      const neckTop = -h / 2 + 0.035;
      // Scanned CC0 monitor stand (ticket 5662894e): when the named model is
      // loaded it replaces the primitive neck and base plate, height-fitted to
      // the same stand span with its base on the desk top under the screen.
      const scanBase = baseLocal - 0.008;
      // Width cap 0.44 m: wide enough that the stand reaches the screen bottom
      // while neighbouring dual-monitor stands (0.67 m apart) stay separate.
      const standScan = o.scannedStand ? makeFurnitureInstance(o.scannedStand, { w: 0.44, h: Math.max(0.1, neckTop - scanBase) }) : null;
      if (o.scannedStand) g.userData.scannedStand = { name: o.scannedStand, loaded: !!standScan };
      if (standScan) {
        standScan.position.set(0, scanBase, -0.02);
        g.add(standScan);
      } else {
        const neckBottom = baseLocal + 0.018;
        const neckH = Math.max(0.06, neckTop - neckBottom);
        const neckCY = neckBottom + neckH / 2;
        K.add(g, K.rbox(0.065, neckH, 0.04, 0.012, mats.screenBezel, true, true), 0, neckCY, -0.045);
        K.add(g, K.rbox(0.26, 0.016, 0.18, 0.008, mats.screenBezel, true, true), 0, baseLocal, 0.0);
      }
    }
    if (o.led) { const led = K.add(g, K.box(0.014, 0.014, 0.008, K.glowMat('#7dffb2')), w / 2 - 0.03, -h / 2 - 0.006, 0.02, 0, 0, 0, false); led.castShadow = false; }
    g.userData.screen = screen; g.userData.screenItem = o.item || null;
    return screen;
  };

  K.laptop = function (parent, o = {}) {
    const w = o.w || 0.36, x = o.x || 0, y = o.y || 0.756, z = o.z || 0, ry = o.ry || 0;
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; parent.add(g);
    const baseMat = K.matOf(o.base || 'steel');
    K.add(g, K.rbox(w, 0.014, w * 0.68, 0.008, baseMat, true, true, 3), 0, 0.007, 0);
    K.add(g, K.rbox(w * 0.82, 0.002, w * 0.34, 0.002, mats.graphite, false, true), 0, 0.015, 0.035);
    K.add(g, K.rbox(w * 0.34, 0.002, w * 0.2, 0.002, mats.blackMetal, false, true), 0, 0.015, -w * 0.12);
    const lid = new THREE.Group(); lid.position.set(0, 0.012, -w * 0.34); lid.rotation.x = -0.28; g.add(lid);
    const sh = w * 0.64;
    K.add(lid, K.rbox(w, sh, 0.012, 0.008, baseMat, true, true, 3), 0, sh / 2, 0);
    let mat;
    if (o.spec) {
      const item = screenManager.create(o.spec); if (o.screens) o.screens.push(item);
      mat = mats.screenPanel(item.texture, { intensity: o.glow ?? 1.2 });
      g.userData.screenItem = item;
      if (!o.interaction) {
        o.interaction = K.screenInteraction(item, Object.assign({}, o.spec, { title: o.spec.title || 'Live Laptop' }), o.deptName || o.spec.subtitle || 'LAPTOP');
      }
    } else mat = mats.screenOff;
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.9, sh * 0.88), mat); scr.position.set(0, sh / 2 + 0.005, 0.0075); lid.add(scr);
    if (o.interaction) {
      scr.userData.interaction = o.interaction;
      const it = g.userData.screenItem;
      if (it) {
        o.interaction.screenId = it.id; o.interaction.screenItem = it; o.interaction.liveBoard = true;
        scr.userData.screenItem = it;
      }
      if (g.userData.screenItem) g.userData.screenItem.mesh = scr;
    }
    g.userData.screen = scr;
    return g;
  };

  K.deskLamp = function (matName = 'brass') {
    const g = new THREE.Group(); const m = K.matOf(matName);
    K.add(g, K.cyl(0.085, 0.095, 0.022, 24, m), 0, 0.011, 0);
    K.add(g, K.cyl(0.011, 0.013, 0.34, 10, m), 0, 0.19, 0);
    const tilt = new THREE.Group(); tilt.position.set(0, 0.36, 0); tilt.rotation.z = -0.55; g.add(tilt);
    K.add(tilt, K.cyl(0.01, 0.01, 0.27, 10, m), 0, 0.135, 0);
    const head = new THREE.Group(); head.position.set(0, 0.27, 0); head.rotation.z = 1.0; tilt.add(head);
    const shade = new THREE.Mesh(cylGeo(0.05, 0.09, 0.15, 20, true), m); shade.castShadow = true; head.add(shade);
    const inner = new THREE.Mesh(cylGeo(0.045, 0.082, 0.14, 16, true), new THREE.MeshBasicMaterial({ color: 0xffdca8, side: THREE.BackSide, toneMapped: false }));
    inner.position.y = -0.002; head.add(inner);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 10), K.glowMat('#ffe1b0')); bulb.position.y = -0.045; head.add(bulb);
    head.position.y = 0.15; const neck = K.add(head, K.sphere(0.022, m), 0, 0, 0);
    return g;
  };

  /* =====================================================
     SEATING
     ===================================================== */
  K.officeChair = function (parent, o = {}) {
    const x = o.x || 0, z = o.z || 0, ry = o.ry || 0; const h = o.high ? 0.86 : 0.6; const mat = K.matOf(o.material || 'leatherBlack'); const baseMat = K.matOf(o.base || 'steel');
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; parent.add(g);
    // Every chair is a seat: anchor at the shell, facing the chair's +Z, and
    // the height of the surface a sitter's hips rest on (the shell's top).
    // Seat slightly forward/back from the shell centre so a seated back clears
    // the backrest without perching on the front edge.
    if (typeof o.seat === 'function') {
      const sx = x + 0.02 * Math.sin(ry), sz = z + 0.02 * Math.cos(ry);
      o.seat(sx, sz, ry, o.seatKind || (o.high ? 'executive' : 'office'), 0.495, {
        family: 'task-chair', halfWidth: 0.265, cushionHalfWidth: 0.25, depth: 0.51,
        cushionTop: 0.495, frontZ: 0.275, backZ: -0.22, backHeight: h + 0.06,
        armHalf: o.arms !== false ? 0.30 : null, armY: 0.705, armWidth: 0.07,
        footDepth: 0.30, high: !!o.high, backAngle: -0.13
      });
    }
    // A chair is a solid object in the room: characters and the visitor cannot
    // walk through its shell. The sitter is held on the anchor, so the collision
    // box only blocks paths and approaching people.
    if (o.ctx && o.ctx.col && o.col !== false) {
      const cx = x - 0.02 * Math.sin(ry), cz = z - 0.02 * Math.cos(ry);
      o.ctx.col(cx, cz, 0.32, 0.32, ry);
    }
    // Scanned CC0 chair (ticket f0e35a42): when the named model is loaded its
    // seat-fitted clone (seat surface at the registered 0.495 m cushion top,
    // base on the floor, seat centre on the anchor, front toward +Z) replaces
    // the primitive base/shell/back/arm meshes. The seat registration and the
    // collider above stay exactly the same; a missing model keeps them.
    const scannedName = o.scanned || null;
    const scan = scannedName ? makeFurnitureInstance(scannedName, { seatZ: 0.02 }) : null;
    if (scannedName) g.userData.furnitureModel = { name: scannedName, loaded: !!scan };
    if (scan) { g.add(scan); return g; }
    if (o.star !== false) {
      for (let i = 0; i < 5; i++) {
        const a = i * Math.PI * 2 / 5 + 0.3; const leg = new THREE.Group(); leg.rotation.y = a; g.add(leg);
        K.add(leg, K.box(0.34, 0.032, 0.05, baseMat), 0.17, 0.065, 0);
        const caster = K.add(leg, K.cyl(0.034, 0.034, 0.045, 12, mats.rubber), 0.34, 0.034, 0); caster.rotation.z = Math.PI / 2;
      }
      K.add(g, K.cyl(0.032, 0.038, 0.27, 14, mats.chrome), 0, 0.2, 0);
      K.add(g, K.box(0.2, 0.05, 0.25, mats.blackMetal), 0, 0.355, 0.02);
    } else {
      const legMat = K.matOf(o.legs || 'walnut');
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) K.add(g, K.taperedLeg(0.42, 0.026, 0.017, legMat), sx * 0.225, 0.21, sz * 0.21);
      K.add(g, K.box(0.44, 0.035, 0.035, legMat), 0, 0.15, 0.2);
      K.add(g, K.box(0.44, 0.035, 0.035, legMat), 0, 0.15, -0.2);
    }
    // seat shell
    K.add(g, K.rbox(0.53, 0.08, 0.51, 0.035, mat, true, true, 3), 0, 0.455, 0.02);
    K.add(g, K.rbox(0.5, 0.03, 0.47, 0.015, K.darken(mat), true, true), 0, 0.408, 0.02);
    // back rest
    const back = new THREE.Group(); back.position.set(0, 0.5, -0.24); back.rotation.x = -0.13; g.add(back);
    K.add(back, K.rbox(0.5, h + 0.06, 0.075, 0.035, K.darken(mat), true, true, 3), 0, (h + 0.06) / 2, -0.035);
    K.add(back, K.rbox(0.48, h, 0.09, 0.04, mat, true, true, 3), 0, (h + 0.06) / 2, 0.005);
    K.add(back, K.box(0.06, h * 0.7, 0.035, mats.blackMetal), 0, 0.1, -0.11);
    if (o.headrest) K.add(g, K.rbox(0.32, 0.14, 0.09, 0.04, mat, true, true, 3), 0, 0.5 + h + 0.12, -0.31, 0, -0.1);
    if (o.arms !== false) {
      for (const s of [-1, 1]) {
        K.add(g, K.box(0.035, 0.22, 0.05, mats.blackMetal), s * 0.3, 0.59, -0.03);
        K.add(g, K.rbox(0.07, 0.035, 0.3, 0.015, mats.blackMetal, true, true), s * 0.3, 0.705, 0.02);
      }
    }
    return g;
  };

  K.darken = (mat) => {
    // returns a slightly darker cached variant of a material for subtle panel contrast
    if (!mat || !mat.isMeshStandardMaterial) return mat;
    if (!K._darkCache) K._darkCache = new Map();
    if (!K._darkCache.has(mat)) {
      const m = mat.clone(); m.color.multiplyScalar(0.72); m.roughness = Math.min(1, (mat.roughness || 0.5) + 0.06); K._darkCache.set(mat, m);
    }
    return K._darkCache.get(mat);
  };

  K.conferenceChair = function (parent, o = {}) {
    return K.officeChair(parent, Object.assign({ star: false, arms: false, legs: o.legs || 'walnut', material: o.material || 'leatherCognac', base: 'steel', seatKind: 'conference' }, o));
  };

  K.armchair = function (parent, o = {}) {
    const x = o.x || 0, z = o.z || 0, ry = o.ry || 0, w = o.w || 0.86;
    // A chair is a seat: register where a sitter's hips rest (the cushion
    // centre, the same point the seated pelvis is aligned to), the facing and
    // the cushion top height. The seat surface is 0.42 m (a real lounge chair
    // height) so a seated rider's knees clear the cushion front even at the
    // shortest body scales, and the feet reach the floor in front of the base.
    if (typeof o.seat === 'function') o.seat(x + 0.04 * Math.sin(ry), z + 0.04 * Math.cos(ry), ry, 'armchair', 0.42, {
      family: 'lounge-armchair', halfWidth: w / 2, cushionHalfWidth: (w - 0.2) / 2, depth: 0.67,
      cushionTop: 0.42, frontZ: 0.375, baseFront: 0.39, baseTop: 0.31, backZ: -0.30, backHeight: 0.62,
      armHalf: w / 2, armY: 0.60, armWidth: 0.07, footDepth: 0.38, high: true,
      backAngle: -0.15, pillow: o.pillow ? { side: o.pillowSide || 1, half: 0.18 } : null
    });
    const fab = K.matOf(o.fabric || 'fabricCream'); const wood = K.matOf(o.wood || 'walnut'); const legMat = K.matOf(o.legs || 'brass');
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; parent.add(g);
    // frame sides
    for (const s of [-1, 1]) {
      K.add(g, K.rbox(0.07, 0.5, 0.84, 0.03, wood, true, true, 3), s * (w / 2 - 0.005), 0.34, -0.02);
      K.add(g, K.rbox(0.055, 0.055, 0.86, 0.025, wood, true, true), s * (w / 2 - 0.005), 0.6, -0.04, 0, -0.13);
      K.add(g, K.taperedLeg(0.24, 0.03, 0.022, legMat), s * (w / 2 - 0.06), 0.12, 0.32);
      K.add(g, K.taperedLeg(0.24, 0.03, 0.022, legMat), s * (w / 2 - 0.06), 0.12, -0.35);
      // rear legs angled
      const rl = K.add(g, K.taperedLeg(0.42, 0.028, 0.018, legMat), s * (w / 2 - 0.06), 0.205, -0.5, 0, -0.22);
    }
    // base & seat
    K.add(g, K.rbox(w - 0.12, 0.14, 0.72, 0.06, K.darken(fab), true, true, 3), 0, 0.24, 0.03);
    K.add(g, K.rbox(w - 0.2, 0.15, 0.67, 0.07, fab, true, true, 3), 0, 0.345, 0.04);
    // back
    const back = new THREE.Group(); back.position.set(0, 0.37, -0.36); back.rotation.x = -0.15; g.add(back);
    K.add(back, K.rbox(w - 0.06, 0.62, 0.1, 0.045, wood, true, true, 3), 0, 0.36, -0.05);
    K.add(back, K.rbox(w - 0.2, 0.59, 0.16, 0.06, fab, true, true, 3), 0, 0.35, 0.045);
    K.add(back, K.rbox(w - 0.2, 0.22, 0.14, 0.06, fab, true, true, 3), 0, 0.54, 0.07);
    if (o.pillow) {
      const pMat = K.matOf(o.pillow);
      K.add(g, K.rbox(0.36, 0.36, 0.14, 0.06, pMat, true, true, 3), (o.pillowSide || 1) * (w / 2 - 0.26), 0.55, -0.18, 0, -0.2, (o.pillowSide || 1) * 0.22);
    }
    if (o.ctx && o.ctx.col && o.col !== false) o.ctx.col(x, z, w / 2 + 0.02, 0.46, ry);
    return g;
  };

  K.sofa = function (parent, o = {}) {
    const x = o.x || 0, z = o.z || 0, ry = o.ry || 0, seats = o.seats || 3, width = o.width || 2.45, depth = o.depth || 0.94;
    const fab = K.matOf(o.fabric || 'fabricGray'); const wood = K.matOf(o.wood || 'walnut');
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; parent.add(g);
    const armW = 0.17;
    // plinth / legs: short back legs under the recessed plinth, taller front
    // legs that reach the seat cushion underside (its front edge overhangs).
    for (const sx of [-1, 0, 1]) for (const sz of [-1, 1]) {
      const legH = sz > 0 ? 0.28 : 0.15;
      K.add(g, K.taperedLeg(legH, 0.026, 0.018, wood), sx * (width / 2 - 0.18), legH / 2, sz * (depth / 2 - 0.14));
    }
    // The plinth is recessed behind the cushion front so seated shins hang in
    // front of a real sofa base instead of passing through it.
    K.add(g, K.rbox(width, 0.15, depth - 0.24, 0.04, K.darken(fab), true, true), 0, 0.22, -0.09);
    // seat cushions
    const cw = (width - armW * 2) / seats;
    for (let i = 0; i < seats; i++) {
      K.add(g, K.rbox(cw - 0.025, 0.16, depth - 0.28, 0.06, fab, true, true, 3), -width / 2 + armW + cw * (i + 0.5), 0.36, 0.09);
    }
    // back cushions
    const back = new THREE.Group(); back.position.set(0, 0.42, -depth / 2 + 0.16); back.rotation.x = -0.12; g.add(back);
    K.add(back, K.rbox(width - 0.03, 0.64, 0.09, 0.04, wood, true, true, 3), 0, 0.36, -0.06);
    for (let i = 0; i < seats; i++) {
      K.add(back, K.rbox(cw - 0.03, 0.52, 0.2, 0.07, fab, true, true, 3), -width / 2 + armW + cw * (i + 0.5), 0.31, 0.03);
    }
    // arms
    for (const s of [-1, 1]) {
      K.add(g, K.rbox(armW, 0.52, depth, 0.055, fab, true, true, 3), s * (width / 2 - armW / 2), 0.42, 0);
      K.add(g, K.rbox(armW + 0.02, 0.06, depth - 0.06, 0.03, wood, true, true), s * (width / 2 - armW / 2), 0.695, 0);
    }
    // throw pillows
    const pil = (o.pillows || ['fabricRust', 'fabricCream']);
    for (let i = 0; i < 2; i++) {
      const pMat = K.matOf(pil[i % pil.length]);
      const s = i === 0 ? -1 : 1;
      K.add(g, K.rbox(0.4, 0.4, 0.15, 0.07, pMat, true, true, 3), s * (width / 2 - 0.44), 0.64, -0.14, s * 0.15, -0.25, s * 0.32);
    }
    if (o.chaise) {
      K.add(g, K.rbox(0.86, 0.16, 0.9, 0.06, fab, true, true, 3), width / 2 - armW - 0.42, 0.36, depth / 2 + 0.45);
      K.add(g, K.taperedLeg(0.28, 0.026, 0.018, wood), width / 2 - 0.26, 0.14, depth / 2 + 0.78);
    }
    if (o.ctx && o.ctx.col && o.col !== false) o.ctx.col(x, z, width / 2 + 0.02, depth / 2 + (o.chaise ? 0.45 : 0.02) + 0.04, ry);
    // Every cushion of the sofa is a seat, in world coordinates.
    if (typeof o.seat === 'function') {
      const cs = Math.cos(ry), sn = Math.sin(ry);
      for (let i = 0; i < seats; i++) {
        const lx = -width / 2 + armW + cw * (i + 0.5), lz = 0.09;
        o.seat(x + lx * cs + lz * sn, z - lx * sn + lz * cs, ry, 'sofa', 0.44, {
          family: 'sofa', halfWidth: width / 2, cushionHalfWidth: (cw - 0.025) / 2, depth: depth - 0.28,
          cushionTop: 0.44, frontZ: 0.09 + (depth - 0.28) / 2, baseFront: depth / 2 - 0.21, baseTop: 0.295, backZ: -0.21, backHeight: 0.52,
          armHalf: width / 2, armY: 0.695, armWidth: armW, footDepth: 0.42, high: false,
          backAngle: -0.12, cushionIndex: i, cushionCount: seats,
          pillow: { side: i === 0 ? -1 : (i === seats - 1 ? 1 : 0), half: 0.2 },
          chaise: !!o.chaise
        });
      }
    }
    return g;
  };

  K.coffeeTable = function (parent, o = {}) {
    const x = o.x || 0, z = o.z || 0, ry = o.ry || 0, w = o.w || 1.15, d = o.d || 0.65, h = o.h || 0.4;
    const topMat = K.matOf(o.top || 'marbleLight'); const frameMat = K.matOf(o.frame || 'brass');
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; parent.add(g);
    if (o.round) {
      K.add(g, K.cyl(w / 2, w / 2, 0.042, 48, topMat, true, true), 0, h - 0.021, 0);
      K.add(g, K.cyl(w / 2 - 0.07, w / 2 - 0.07, 0.02, 40, topMat, true, true), 0, 0.14, 0);
      for (let i = 0; i < 3; i++) { const a = i * Math.PI * 2 / 3 + 0.4; K.add(g, K.cyl(0.022, 0.022, h - 0.04, 10, frameMat), Math.cos(a) * (w / 2 - 0.14), (h - 0.04) / 2, Math.sin(a) * (w / 2 - 0.14)); }
    } else {
      K.add(g, K.rbox(w, 0.045, d, 0.022, topMat, true, true, 3), 0, h - 0.0225, 0);
      K.add(g, K.rbox(w - 0.16, 0.022, d - 0.14, 0.012, K.matOf(o.shelf || 'walnut'), true, true), 0, 0.15, 0);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) K.add(g, K.box(0.028, h - 0.04, 0.028, frameMat), sx * (w / 2 - 0.07), (h - 0.04) / 2, sz * (d / 2 - 0.06));
      K.add(g, K.box(w - 0.14, 0.026, 0.026, frameMat), 0, h - 0.075, -d / 2 + 0.06);
      K.add(g, K.box(w - 0.14, 0.026, 0.026, frameMat), 0, h - 0.075, d / 2 - 0.06);
    }
    // styling
    const topY = h;
    if (o.decor !== false) {
      // stacked books
      K.add(g, K.rbox(0.3, 0.035, 0.23, 0.008, mats.books[1], true, true), -w * 0.18, topY + 0.0175, 0.02, 0.18);
      K.add(g, K.rbox(0.27, 0.03, 0.21, 0.008, mats.books[2], true, true), -w * 0.18, topY + 0.05, 0.025, 0.05);
      K.add(g, K.cyl(0.085, 0.06, 0.07, 24, mats.brass, true, true), w * 0.2, topY + 0.035, -0.02);
      K.add(g, K.sphere(0.055, K.matOf(o.bowl || 'ceramicWhite'), 18), w * 0.2, topY + 0.075, -0.02);
    }
    if (o.ctx && o.ctx.col && o.col !== false) o.ctx.col(x, z, w / 2 + 0.02, d / 2 + 0.02, ry);
    return g;
  };

  K.sideTable = function (parent, o = {}) {
    const x = o.x || 0, z = o.z || 0, ry = o.ry || 0, r = o.r || 0.32, h = o.h || 0.52;
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; parent.add(g);
    K.add(g, K.cyl(r, r, 0.035, 36, K.matOf(o.top || 'marbleDark')), 0, h - 0.0175, 0);
    K.add(g, K.cyl(0.035, 0.045, h - 0.035, 14, K.matOf(o.frame || 'brass')), 0, (h - 0.035) / 2, 0);
    K.add(g, K.cyl(r * 0.62, r * 0.7, 0.025, 28, K.matOf(o.frame || 'brass')), 0, 0.012, 0);
    if (o.decor) { K.add(g, K.cyl(0.05, 0.065, 0.2, 20, mats.ceramicSand), 0.02, h + 0.1, 0); K.add(g, K.sphere(0.04, mats.brass), -0.08, h + 0.04, 0.05); }
    return g;
  };

  /* =====================================================
     MEETING TABLE
     ===================================================== */
  K.meetingTable = function (parent, o = {}) {
    const x = o.x || 0, z = o.z || 0, ry = o.ry || 0, w = o.w || 4.6, d = o.d || 1.6, h = o.h || 0.76;
    const topMat = K.matOf(o.top || 'walnut'); const baseMat = K.matOf(o.base || 'blackMetal');
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; parent.add(g);
    if (o.round) {
      const r = w / 2;
      K.add(g, K.cyl(r, r, 0.068, 64, topMat, true, true), 0, h - 0.034, 0);
      K.add(g, K.cyl(r - 0.35, r - 0.35, 0.02, 48, mats.leatherCharcoal, false, true), 0, h + 0.004, 0);
      K.add(g, K.cyl(0.28, 0.4, h - 0.08, 32, topMat, true, true), 0, (h - 0.08) / 2, 0);
      K.add(g, K.cyl(0.62, 0.68, 0.05, 40, baseMat, true, true), 0, 0.025, 0);
      K.add(g, K.cyl(0.3, 0.3, 0.02, 32, K.matOf(o.frame || 'brass')), 0, h - 0.078, 0);
    } else {
      // top with chamfer
      K.add(g, K.rbox(w, 0.07, d, 0.035, topMat, true, true, 3), 0, h - 0.035, 0);
      // leather centre inlay & brass borders
      K.add(g, K.rbox(w - 0.7, 0.012, d - 0.52, 0.012, mats.leatherCharcoal, false, true), 0, h + 0.004, 0);
      for (const sz of [-1, 1]) K.add(g, K.box(w - 0.62, 0.014, 0.018, mats.brass, false, false), 0, h + 0.007, sz * (d / 2 - 0.235));
      for (const sx of [-1, 1]) K.add(g, K.box(0.018, 0.014, d - 0.44, mats.brass, false, false), sx * (w / 2 - 0.34), h + 0.007, 0);
      // pedestals
      for (const sx of [-1, 1]) {
        const px = sx * w * 0.29;
        K.add(g, K.rbox(0.3, h - 0.13, 0.9, 0.04, baseMat, true, true, 3), px, (h - 0.07) / 2 + 0.02, 0);
        K.add(g, K.rbox(0.48, 0.05, 1.06, 0.025, baseMat, true, true, 3), px, 0.025, 0);
        K.add(g, K.box(0.05, h - 0.13, 0.96, mats.brass, false, false), px, (h - 0.07) / 2 + 0.02, 0);
      }
      K.add(g, K.box(w - 0.95, 0.07, 0.08, baseMat), 0, h - 0.1, 0);
      // power / data grommets
      for (const sx of [-0.8, 0, 0.8]) { K.add(g, K.rbox(0.26, 0.018, 0.12, 0.02, mats.blackMetal, false, true), sx * w * 0.33, h + 0.01, -0.05); }
    }
    // chairs & place settings
    const chairs = o.chairs === undefined ? (o.round ? 6 : 8) : o.chairs;
    const chairMat = K.matOf(o.chairMaterial || 'leatherCharcoal'); const chairLegs = K.matOf(o.chairLegs || 'walnut');
    const place = (px, pz, rot, idx) => {
      K.conferenceChair(g, { x: px, z: pz, ry: rot, material: chairMat, legs: chairLegs, col: false });
      // The chair is inside the table's own rotated group, so its seat is
      // registered with the transform applied (anchor, facing, approach).
      if (typeof o.seat === 'function') {
        const cs = Math.cos(ry), sn = Math.sin(ry);
        const sx = px + 0.02 * Math.sin(rot), sz = pz + 0.02 * Math.cos(rot);
        o.seat(x + sx * cs + sz * sn, z - sx * sn + sz * cs, ry + rot, 'meeting', 0.495, {
          family: 'conference-chair', halfWidth: 0.265, cushionHalfWidth: 0.25, depth: 0.51,
          cushionTop: 0.495, frontZ: 0.275, backZ: -0.22, backHeight: 0.66,
          armHalf: null, armY: null, footDepth: 0.30, high: false, backAngle: -0.13
        });
      }
      if (o.ctx && o.ctx.col && o.col !== false) {
        const cs = Math.cos(ry), sn = Math.sin(ry);
        const lx = px - 0.02 * Math.sin(rot), lz = pz - 0.02 * Math.cos(rot);
        o.ctx.col(x + lx * cs + lz * sn, z - lx * sn + lz * cs, 0.32, 0.32, ry + rot);
      }
      if (o.settings !== false) {
        // notebook (in front of the sitter, toward the table) and water glass (to their right)
        K.add(g, K.rbox(0.23, 0.012, 0.3, 0.008, mats.paper, false, true), px + Math.sin(rot) * 0.25, h + 0.012, pz + Math.cos(rot) * 0.25, rot, 0, 0);
        const gx = px + Math.sin(rot) * 0.12 - Math.cos(rot) * 0.2, gz = pz + Math.cos(rot) * 0.12 + Math.sin(rot) * 0.2;
        K.add(g, K.cyl(0.034, 0.028, 0.105, 14, mats.glassClear, false, false), gx, h + 0.058, gz);
        K.add(g, K.cyl(0.029, 0.025, 0.07, 14, mats.glassClear, false, false), gx, h + 0.042, gz);
      }
    };
    if (o.round) {
      const r = w / 2;
      for (let i = 0; i < chairs; i++) {
        const a = i * Math.PI * 2 / chairs; const rr = r + 0.55;
        place(Math.sin(a) * rr, Math.cos(a) * rr, a + Math.PI, i);
      }
    } else {
      const sideCount = Math.floor(chairs / 2) - 1;
      for (let i = 0; i < sideCount; i++) {
        const px = -w / 2 + 0.55 + i * ((w - 1.1) / Math.max(1, sideCount - 1));
        place(px, d / 2 + 0.58, Math.PI, i);            // facing the table (-Z)
        if (!o.oneSide) place(px, -d / 2 - 0.58, 0, i + 10); // facing the table (+Z)
      }
      place(-w / 2 - 0.58, 0, Math.PI / 2, 20);   // left end, facing +X
      place(w / 2 + 0.58, 0, -Math.PI / 2, 21);   // right end, facing -X
    }
    // centrepiece
    if (o.centerpiece !== false) {
      K.add(g, K.rbox(0.38, 0.025, 0.24, 0.02, mats.graphite, true, true), 0, h + 0.014, 0.05);
      K.add(g, K.box(0.34, 0.008, 0.1, mats.blackMetal), 0, h + 0.034, 0.05);
      const cp = K.plant(g, { x: 0, z: -0.02, scale: 0.2, height: 0.5, pot: 'ceramicWhite', seed: 4 });
      cp.position.y = h;
    }
    if (o.ctx && o.ctx.col && o.col !== false) {
      if (o.round) o.ctx.col(x, z, w * 0.42, w * 0.42, ry);
      else o.ctx.col(x, z, w / 2 + 0.05, d / 2 + 0.06, ry);
    }
    return g;
  };

  /* =====================================================
     SCREENS, BOARDS & WALLS
     ===================================================== */
  K.screenInteraction = function (item, spec, kicker = 'DISPLAY') {
    const inter = {
      title: spec.title || 'Live Display', kicker: kicker || 'DISPLAY',
      description: spec.description || 'A live board connected to the room’s real state: tasks, workflow, team and recorded outputs. Select it to zoom in and check the process.',
      metrics: spec.metrics || [['Display', 'Live'], ['Feed', 'Live room state'], ['View', '01']],
      screenId: item.id, screenItem: item, liveBoard: true,
      onUse: (api) => {
        if (api && api.screenManager) api.screenManager.cycle(item.id);
        return 'Board view advanced to 0' + (item.variant + 1) + '.';
      }
    };
    return inter;
  };

  K.displayWall = function (parent, o = {}) {
    const x = o.x || 0, z = o.z || 0, y = o.y || 2.7, w = o.w || 4.4, h = o.h || 2.35, ry = o.ry || 0;
    const backMat = K.matOf(o.back || 'walnut'); const accent = o.accent || '#f09a63';
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; parent.add(g);
    const cy = (o.freestanding ? y : y);
    // backing frame
    K.add(g, K.rbox(w + 0.2, h + 0.2, o.thickness || 0.09, 0.035, backMat, true, true, 3), 0, cy, -0.055);
    // inner shadow reveal
    K.add(g, K.box(w + 0.06, h + 0.06, 0.015, mats.blackMetal), 0, cy, 0.0);
    // screen
    if (o.blank !== true) {
      const item = screenManager.create(o.spec || { kind: 'strategy', title: 'Live Wall', subtitle: 'ONE ROOM', accent, style: o.style || 'dark' });
      if (o.screens) o.screens.push(item);
      const mat = mats.screenPanel(item.texture, { intensity: o.glow ?? 1.15 });
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); scr.position.set(0, cy, 0.016); g.add(scr);
      const inter = o.interaction || K.screenInteraction(item, o.spec || { title: 'Live Wall' }, o.kicker || (o.spec && o.spec.subtitle) || 'DISPLAY');
      inter.screenId = item.id; inter.screenItem = item; inter.liveBoard = true;
      item.mesh = scr;
      scr.userData.screenItem = item;
      scr.userData.interaction = inter;
      g.userData.screenItem = item; g.userData.screen = scr;
      // subtle screen backing glow line
      const halo = K.add(g, K.box(w + 0.36, 0.03, 0.035, K.glowMat(accent, 0.95), false, false), 0, cy - h / 2 - 0.105, 0.01);
      halo.castShadow = false;
      if (o.glowTop) K.add(g, K.box(w * 0.42, 0.018, 0.02, K.glowMat(accent, 0.6), false, false), 0, cy + h / 2 + 0.1, 0.0).castShadow = false;
    }
    if (o.freestanding) {
      // Full-height support legs from the floor plate up into the backing frame
      const panelBottom = cy - (h + 0.2) / 2;
      const legTop = panelBottom + 0.08;
      const legH = Math.max(0.2, legTop - 0.08);
      const legY = 0.08 + legH / 2;
      K.add(g, K.rbox(0.14, legH, 0.14, 0.03, mats.blackMetal), -(w / 2 - 0.35), legY, -0.09);
      K.add(g, K.rbox(0.14, legH, 0.14, 0.03, mats.blackMetal), (w / 2 - 0.35), legY, -0.09);
      K.add(g, K.rbox(w * 0.84, 0.08, 0.55, 0.03, mats.blackMetal), 0, 0.04, -0.06);
      // slim stabiliser bar between the legs
      K.add(g, K.box(w - 1.0, 0.045, 0.045, mats.blackMetal), 0, 0.3, -0.09);
      if (o.ctx && o.ctx.col && o.col !== false) o.ctx.col(x, z - 0.06, (w * 0.84) / 2, 0.3, ry);
    }
    return g;
  };

  K.boardTexture = function (opts) {
    const key = [opts.style || 'ideas', opts.accent || '#f09a63', opts.title || 'WORKING BOARD', opts.seed || 1].join('|');
    if (!boardCache.has(key)) boardCache.set(key, makeBoardTexture(opts));
    return boardCache.get(key);
  };

  K.whiteboard = function (parent, o = {}) {
    const x = o.x || 0, z = o.z || 0, y = o.y || 1.55, w = o.w || 1.9, h = o.h || 1.2, ry = o.ry || 0;
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; parent.add(g);
    const frameMat = K.matOf(o.frame || 'blackMetal');
    // Live whiteboard: drawn by ScreenManager from real room state, with the
    // same board material so it reads as an authored whiteboard in the room.
    const spec = {
      kind: 'board', boardStyle: o.style || 'ideas', title: o.title || 'WORKING BOARD',
      subtitle: o.subtitle || o.deptName || 'LIVE BOARD', accent: o.accent || '#f09a63', style: 'light',
      dept: o.deptName || null, world: !!o.world, roomId: o.roomId || null,
      identityId: o.identityId || null, deptId: o.deptId || null
    };
    const item = screenManager.create(spec);
    if (o.screens) o.screens.push(item);
    const tex = item.texture;
    const boardMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.42, metalness: 0.02, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.14, envMapIntensity: 0.65 });
    // backing / magnetic surface
    K.add(g, K.rbox(w + 0.08, h + 0.08, 0.035, 0.015, mats.whiteLacquer, true, true, 2), 0, y, -0.022);
    const surf = new THREE.Mesh(new THREE.PlaneGeometry(w, h), boardMat); surf.position.set(0, y, 0.002); g.add(surf);
    surf.userData.screenItem = item;
    surf.userData.interaction = o.interaction || K.screenInteraction(item, Object.assign({}, spec, { title: o.title || 'Live Board' }), o.deptName || 'LIVE BOARD');
    surf.userData.interaction.screenId = item.id; surf.userData.interaction.screenItem = item; surf.userData.interaction.liveBoard = true;
    item.mesh = surf;
    g.userData.screenItem = item; g.userData.screen = surf;
    // slim frame
    K.add(g, K.box(w + 0.1, 0.028, 0.05, frameMat), 0, y + h / 2 + 0.036, 0.0);
    K.add(g, K.box(w + 0.1, 0.028, 0.05, frameMat), 0, y - h / 2 - 0.036, 0.0);
    K.add(g, K.box(0.028, h + 0.08, 0.05, frameMat), -w / 2 - 0.036, y, 0.0);
    K.add(g, K.box(0.028, h + 0.08, 0.05, frameMat), w / 2 + 0.036, y, 0.0);
    // pin / markers tray
    K.add(g, K.box(w * 0.5, 0.03, 0.09, frameMat), 0, y - h / 2 - 0.095, 0.035);
    const markerMats = ['#e0654a', '#3f7ec4', '#3f946a', '#e0b45a'];
    markerMats.forEach((c, i) => {
      const mm = new THREE.MeshStandardMaterial({ color: c, roughness: 0.55 });
      const m = K.add(g, K.cyl(0.011, 0.011, 0.13, 8, mm, false, false), -0.16 + i * 0.1, y - h / 2 - 0.074, 0.06, 0, 0, Math.PI / 2);
    });
    // physical sticky notes are gone: the live board draws real sticky notes
    // from the room state so nothing covers live content.
    if (o.stand !== false) {
      const legMat = K.matOf(o.legMat || 'steel');
      for (const s of [-1, 1]) K.add(g, K.cyl(0.018, 0.018, y + h / 2 + 0.04, 10, legMat), s * (w / 2 - 0.22), (y + h / 2 + 0.04) / 2, -0.05);
      for (const s of [-1, 1]) K.add(g, K.box(0.06, 0.035, 0.55, legMat), s * (w / 2 - 0.22), 0.018, -0.06);
      K.add(g, K.box(w * 0.64, 0.035, 0.04, legMat), 0, 0.25, -0.06);
    }
    if (o.ctx && o.ctx.col && o.col !== false) o.ctx.col(x, z, w / 2 + 0.04, 0.32, ry);
    return g;
  };

  /* =====================================================
     STORAGE & DECOR
     ===================================================== */
  K.credenza = function (parent, o = {}) {
    const x = o.x || 0, z = o.z || 0, ry = o.ry || 0, w = o.w || 2.2, d = o.d || 0.46, h = o.h || 0.72;
    const body = K.matOf(o.body || 'walnut'); const topMat = K.matOf(o.top || o.body || 'walnut'); const legMat = K.matOf(o.legs || 'brass');
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; parent.add(g);
    const doors = o.doors || Math.max(2, Math.round(w / 0.62));
    // legs
    for (const sx of [-1, 0, 1]) K.add(g, K.box(0.035, 0.16, 0.035, legMat), sx * (w / 2 - 0.08), 0.08, -d / 2 + 0.06);
    for (const sx of [-1, 0, 1]) K.add(g, K.box(0.035, 0.16, 0.035, legMat), sx * (w / 2 - 0.08), 0.08, d / 2 - 0.06);
    // body
    K.add(g, K.rbox(w, h - 0.2, d, 0.022, body, true, true, 3), 0, 0.16 + (h - 0.2) / 2, 0);
    K.add(g, K.rbox(w + 0.03, 0.04, d + 0.03, 0.018, topMat, true, true, 3), 0, h - 0.02, 0);
    // doors & handles
    const dw = (w - 0.04) / doors;
    for (let i = 0; i < doors; i++) {
      const dx = -w / 2 + 0.02 + dw * (i + 0.5);
      K.add(g, K.rbox(dw - 0.02, h - 0.26, 0.02, 0.01, body, true, true, 2), dx, 0.16 + (h - 0.2) / 2, d / 2 + 0.004);
      if (o.handles !== false) K.add(g, K.box(0.022, 0.15, 0.022, mats.brass), dx + (i % 2 ? -1 : 1) * (dw / 2 - 0.055), 0.16 + (h - 0.2) / 2, d / 2 + 0.028);
    }
    // styling on top
    if (o.decor !== false) {
      const seed = o.seed || 1; const r = T.rng(seed * 31 + 5);
      const topY = h + 0.0;
      // book stack
      K.add(g, K.rbox(0.3, 0.035, 0.22, 0.008, mats.books[(seed + 1) % mats.books.length], true, true), -w / 2 + 0.35, topY + 0.0175, 0.0, 0.12);
      K.add(g, K.rbox(0.27, 0.03, 0.2, 0.008, mats.books[(seed + 3) % mats.books.length], true, true), -w / 2 + 0.36, topY + 0.051, 0.0, 0.04);
      if (o.largeDecor !== false) {
        // ceramic vase
        K.vase(g, { x: w * 0.18, y: topY, z: 0.0, h: 0.34, mat: o.vase || 'ceramicSand', stems: true });
      }
      // small sculpture or bowl
      K.add(g, K.rbox(0.18, 0.035, 0.18, 0.02, mats.marbleDark, false, true), w / 2 - 0.3, topY + 0.0175, 0.0, 0.2);
      K.add(g, K.sphere(0.052, mats.brass, 20), w / 2 - 0.3, topY + 0.08, 0.0);
    }
    if (o.ctx && o.ctx.col && o.col !== false) o.ctx.col(x, z, w / 2 + 0.02, d / 2 + 0.03, ry);
    return g;
  };

  K.vase = function (parent, o = {}) {
    const g = new THREE.Group(); g.position.set(o.x || 0, o.y || 0, o.z || 0); parent.add(g);
    const h = o.h || 0.32; const mat = K.matOf(o.mat || 'ceramicWhite');
    const pts = [new THREE.Vector2(0.001, 0), new THREE.Vector2(0.07, 0), new THREE.Vector2(0.095, h * 0.2), new THREE.Vector2(0.1, h * 0.5), new THREE.Vector2(0.06, h * 0.78), new THREE.Vector2(0.045, h * 0.92), new THREE.Vector2(0.055, h)];
    const m = new THREE.Mesh(new THREE.LatheGeometry(pts, 24), mat); m.castShadow = true; m.receiveShadow = true; g.add(m);
    if (o.stems) {
      const stemMat = mats.leafDark;
      for (let i = 0; i < 4; i++) {
        const a = i * 1.7; const top = [Math.cos(a) * 0.16, h + 0.34 + i * 0.045, Math.sin(a) * 0.16];
        K.strut(g, [0, h, 0], top, 0.005, mats.stem, 5, false);
        const leaf = new THREE.Mesh(leafGeometry(), leafInstMat.clone()); leaf.material.color.set([0x3f6a3c, 0x55794b, 0x2c5233, 0x6a8752][i]);
        leaf.scale.setScalar(0.42 + (i % 2) * 0.1); leaf.position.set(...top); leaf.rotation.set(0.6 + i * 0.2, a, 0.5); g.add(leaf);
      }
    }
    return g;
  };

  K.shelf = function (parent, o = {}) {
    const x = o.x || 0, z = o.z || 0, ry = o.ry || 0, w = o.w || 2.0, h = o.h || 2.3, d = o.d || 0.36, shelves = o.shelves || 5;
    const mat = K.matOf(o.material || 'walnut'); const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; parent.add(g);
    K.add(g, K.box(0.045, h, d, mat), -w / 2 + 0.0225, h / 2, 0);
    K.add(g, K.box(0.045, h, d, mat), w / 2 - 0.0225, h / 2, 0);
    K.add(g, K.box(w, 0.05, d, mat), 0, h - 0.025, 0);
    K.add(g, K.box(w, 0.05, d, mat), 0, 0.05, 0);
    if (o.back !== false) K.add(g, K.box(w - 0.08, h - 0.1, 0.02, K.matOf(o.backMat || 'graphite')), 0, h / 2, -d / 2 + 0.012);
    const gap = (h - 0.1) / shelves;
    for (let i = 0; i < shelves; i++) {
      const sy = 0.075 + i * gap;
      K.add(g, K.box(w - 0.085, 0.035, d - 0.02, mat), 0, sy, 0);
    }
    // decorative books & objects, instanced books for performance
    const r = T.rng((o.seed || 1) * 73 + 11);
    const palette = [0x27384d, 0x8a3f2f, 0xd2c3a5, 0x3c5145, 0x1c1f24, 0xb08552, 0x6f7d8c, 0x7c2f40, 0xdcd2bf, 0x3b4b58];
    const maxBooks = shelves * 14; const inst = new THREE.InstancedMesh(UNIT, bookInstMat, maxBooks);
    inst.castShadow = false; inst.receiveShadow = true; g.add(inst);
    const dummy = new THREE.Object3D(); const color = new THREE.Color(); let bi = 0;
    for (let i = 0; i < shelves; i++) {
      const sy = 0.0925 + i * gap; let bx = -w / 2 + 0.09;
      // leave certain slots for decor
      while (bx < w / 2 - 0.16 && bi < maxBooks) {
        if (r() < 0.17) { bx += 0.12 + r() * 0.18; continue; }
        const bw = 0.025 + r() * 0.035, bh = 0.19 + r() * 0.11, bd = d * (0.55 + r() * 0.22);
        if (bx + bw > w / 2 - 0.06) break;
        dummy.position.set(bx + bw / 2, sy + bh / 2, 0.02 + (r() - 0.5) * 0.03);
        dummy.rotation.set(0, 0, r() < 0.12 ? (r() - 0.5) * 0.35 : 0);
        dummy.scale.set(bw, bh, bd); dummy.updateMatrix();
        inst.setMatrixAt(bi, dummy.matrix); color.setHex(palette[(r() * palette.length) | 0]); inst.setColorAt(bi, color); bi++;
        bx += bw + 0.005 + (r() < 0.15 ? 0.04 : 0);
      }
      // object in some shelves
      if (i % 2 === 0 && i < shelves) {
        const ox = (r() - 0.5) * (w - 0.75);
        if (i === 0) K.vase(g, { x: ox, y: sy, z: 0.02, h: 0.22 + r() * 0.1, mat: ['ceramicSand', 'ceramicDark', 'ceramicWhite'][(i + (o.seed || 1)) % 3] });
        else if (i === 2) { K.add(g, K.rbox(0.17, 0.04, 0.17, 0.015, mats.marbleDark), ox, sy + 0.02, 0.02, 0.3); K.add(g, K.sphere(0.055, mats.brass, 18), ox, sy + 0.085, 0.02); }
        else if (i === 4) K.add(g, K.rbox(0.26, 0.16, 0.09, 0.02, mats.leatherCognac, true, true), ox, sy + 0.08, 0.02, -0.1);
      }
    }
    inst.count = bi; inst.instanceMatrix.needsUpdate = true; if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    if (o.ctx && o.ctx.col && o.col !== false) o.ctx.col(x, z, w / 2 + 0.03, d / 2 + 0.03, ry);
    return g;
  };

  /* =====================================================
     PLANTS
     ===================================================== */
  K.plant = function (parent, o = {}) {
    const x = o.x || 0, z = o.z || 0, s = o.scale || 1;
    const potMat = K.matOf(o.pot || 'ceramicSand');
    const g = new THREE.Group(); g.position.set(x, 0, z); parent.add(g);
    // planter with lathed profile
    const pts = [new THREE.Vector2(0.001, 0), new THREE.Vector2(0.145, 0), new THREE.Vector2(0.165, 0.025), new THREE.Vector2(0.215, 0.36), new THREE.Vector2(0.225, 0.43), new THREE.Vector2(0.205, 0.45), new THREE.Vector2(0.19, 0.44)];
    const pot = new THREE.Mesh(new THREE.LatheGeometry(pts, 28), potMat); pot.castShadow = true; pot.receiveShadow = true; g.add(pot);
    K.add(g, K.cyl(0.205, 0.19, 0.02, 24, mats.soil, false, true), 0, 0.432, 0);
    // saucer
    K.add(g, K.cyl(0.23, 0.21, 0.025, 28, mats.ceramicDark, true, true), 0, 0.0125, 0);
    const r = T.rng((o.seed || 1) * 113 + 7);
    const plantH = (o.height || 1.7) / s; // local height of foliage top
    const trunkTop = plantH - 0.05;
    // stems: main trunk + branches
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.42, 0), new THREE.Vector3(0.035, 0.42 + (trunkTop - 0.42) * 0.35, 0.025),
      new THREE.Vector3(-0.04, 0.42 + (trunkTop - 0.42) * 0.7, 0.01), new THREE.Vector3(0.02, trunkTop, 0)
    ]);
    const trunk = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, o.trunkR || 0.028, 7, false), mats.stem); trunk.castShadow = true; g.add(trunk);
    const tips = [];
    const branchCount = o.branches || 5;
    for (let b = 0; b < branchCount; b++) {
      const t = 0.42 + (b / Math.max(1, branchCount - 1)) * 0.45;
      const base = curve.getPoint(t);
      const ang = b * 2.4 + r() * 0.9;
      const len = (0.28 + r() * 0.28) * (0.8 + (plantH - 1.0) * 0.22);
      const tip = new THREE.Vector3(base.x + Math.cos(ang) * len, Math.min(trunkTop + 0.12, base.y + 0.22 + r() * 0.18), base.z + Math.sin(ang) * len);
      const bc = new THREE.CatmullRomCurve3([base, base.clone().add(new THREE.Vector3(Math.cos(ang) * len * 0.45, 0.1, Math.sin(ang) * len * 0.45)), tip]);
      const br = new THREE.Mesh(new THREE.TubeGeometry(bc, 6, 0.013, 5, false), mats.stem); br.castShadow = true; g.add(br);
      tips.push({ p: tip, ang, len });
    }
    tips.push({ p: new THREE.Vector3(0.02, trunkTop, 0), ang: 0.5, len: 0.15 });
    // leaves instanced
    const leafCount = o.leaves || 20;
    const leaves = new THREE.InstancedMesh(leafGeometry(), leafInstMat, leafCount);
    leaves.castShadow = true; leaves.receiveShadow = false; g.add(leaves);
    const dummy = new THREE.Object3D(); const col = new THREE.Color(); const greens = [0x2f5d35, 0x3f6a3c, 0x4e7a43, 0x5f8a4d, 0x365f3b, 0x6f9158];
    for (let i = 0; i < leafCount; i++) {
      const tip = tips[i % tips.length];
      const a = tip.ang + (r() - 0.5) * 1.5 + (i > tips.length ? r() * 6.28 : 0);
      const rad = (i < tips.length ? tip.len * 0.55 : 0.1 + r() * 0.38);
      dummy.position.set(tip.p.x + Math.cos(a) * rad + (r() - 0.5) * 0.12, tip.p.y + (r() - 0.5) * 0.24, tip.p.z + Math.sin(a) * rad + (r() - 0.5) * 0.12);
      dummy.rotation.set(0.45 + r() * 1.05, r() * Math.PI * 2, (r() - 0.5) * 0.9);
      const sc = (0.8 + r() * 0.65) * Math.max(0.7, plantH / 1.7);
      dummy.scale.set(sc, sc, sc); dummy.updateMatrix(); leaves.setMatrixAt(i, dummy.matrix);
      col.setHex(greens[(r() * greens.length) | 0]); leaves.setColorAt(i, col);
    }
    leaves.instanceMatrix.needsUpdate = true; if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
    g.scale.setScalar(s);
    return g;
  };

  K.plantRow = function (parent, o = {}) {
    const arr = o.items || [];
    arr.forEach((it, i) => K.plant(parent, Object.assign({ seed: (o.seed || 1) + i, scale: o.scale || 1 }, it)));
  };

  /* =====================================================
     LIGHTING FIXTURES
     ===================================================== */
  K.floorLamp = function (parent, o = {}) {
    const x = o.x || 0, z = o.z || 0, h = o.h || 1.72; const mat = K.matOf(o.meta || 'brass');
    const g = new THREE.Group(); g.position.set(x, 0, z); parent.add(g);
    // weighted base
    K.add(g, K.cyl(0.16, 0.18, 0.035, 28, K.matOf(o.base || 'marbleDark'), true, true), 0, 0.0175, 0);
    K.add(g, K.cyl(0.018, 0.022, h, 10, mat, true, true), 0, h / 2, 0);
    // shade
    const shadeMat = new THREE.MeshStandardMaterial({ color: o.shade || 0xf1e4ce, roughness: 0.85, side: THREE.DoubleSide, emissive: 0xffc78f, emissiveIntensity: 0.55, envMapIntensity: 0.4 });
    const shadeGeo = cylGeo(0.16, 0.26, 0.3, 28, true);
    const shade = new THREE.Mesh(shadeGeo, shadeMat); shade.position.y = h + 0.02; shade.castShadow = false; g.add(shade);
    K.add(g, K.cyl(0.155, 0.155, 0.008, 24, K.glowMat('#ffe3bc'), false, false), 0, h + 0.17, 0);
    const bulb = K.add(g, K.sphere(0.055, K.glowMat('#ffe8c7'), 14, false), 0, h - 0.02, 0); bulb.castShadow = false;
    if (o.light && o.lights) {
      const pl = new THREE.PointLight(o.lightColor || 0xffc78f, o.intensity || 14, o.distance || 6.5, 2);
      pl.position.set(0, h - 0.05, 0); g.add(pl); o.lights.push(pl);
    }
    return g;
  };

  K.pendantLights = function (parent, o = {}) {
    const x = o.x || 0, z = o.z || 0, y = o.y || 3.5, count = o.count || 3, style = o.style || 'globes';
    const spread = o.spread || [1.4, 0]; const color = o.color || 0xffd09a; const mat = K.matOf(o.meta || 'brass');
    const g = new THREE.Group(); g.position.set(x, 0, z); parent.add(g);
    if (style === 'linear') {
      const len = o.length || 3.0; const barMat = K.matOf(o.body || 'blackMetal');
      K.add(g, K.rbox(len, 0.07, 0.14, 0.03, barMat, true, true, 3), 0, y, 0);
      K.add(g, K.box(len - 0.12, 0.022, 0.08, K.glowMat('#' + new THREE.Color(color).getHexString(), 1), false, false), 0, y - 0.045, 0).castShadow = false;
      for (const sx of [-1, 1]) K.add(g, K.cyl(0.008, 0.008, 6.35 - y, 6, barMat, false, false), sx * (len / 2 - 0.25), (6.35 + y) / 2, 0);
      for (const sx of [-1, 0, 1]) K.add(g, K.box(0.09, 0.055, 0.09, K.glowMat('#fff0d6'), false, false), sx * (len * 0.3), y - 0.055, 0).castShadow = false;
    } else if (style === 'ring') {
      const r = o.radius || 0.62;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.035, 12, 64), K.glowMat('#ffe0b2')); ring.rotation.x = Math.PI / 2; ring.position.y = y; g.add(ring);
      const outer = new THREE.Mesh(new THREE.TorusGeometry(r, 0.055, 10, 64), mat); outer.rotation.x = Math.PI / 2; outer.position.y = y + 0.015; outer.castShadow = false; g.add(outer);
      for (let i = 0; i < 3; i++) { const a = i * Math.PI * 2 / 3; K.add(g, K.cyl(0.006, 0.006, 6.35 - y, 5, mat, false, false), Math.cos(a) * r, (6.35 + y) / 2, Math.sin(a) * r); }
    } else {
      for (let i = 0; i < count; i++) {
        const t = count === 1 ? 0 : (i / (count - 1) - 0.5) * 2;
        const px = t * spread[0], pz = t * spread[1];
        const drop = (i % 2 ? 0.28 : 0) + (o.drop || 0);
        const py = y - drop;
        K.add(g, K.cyl(0.006, 0.006, 6.35 - py, 5, mats.blackMetal, false, false), px, (6.35 + py) / 2, pz);
        const cap = K.add(g, K.cyl(0.06, 0.075, 0.07, 18, mat, true, true), px, py + 0.13, pz);
        const globe = new THREE.Mesh(new THREE.SphereGeometry(0.145, 28, 20), mats.pendantGlass); globe.position.set(px, py, pz); globe.castShadow = false; g.add(globe);
        const core = K.add(g, K.sphere(0.052, K.glowMat('#ffe8c5'), 14, false), px, py + 0.005, pz); core.castShadow = false;
      }
    }
    if (o.light && o.lights) {
      const pl = new THREE.PointLight(color, o.intensity || 22, o.distance || 9, 2);
      pl.position.set(0, y - 0.15, 0); g.add(pl); o.lights.push(pl);
    }
    return g;
  };

  K.rug = function (parent, o = {}) {
    const x = o.x || 0, z = o.z || 0, w = o.w || 3.6, d = o.d || 2.6, ry = o.ry || 0;
    const key = [JSON.stringify(o.colors || []), o.style || 'bands', o.seed || 1].join('|');
    if (!rugCache.has(key)) {
      const tex = T.rugTexture(o.colors || ['#c9b79f', '#3c3a36', '#b38358'], o.seed || 1, o.style || 'bands');
      rugCache.set(key, new THREE.MeshStandardMaterial({
        map: tex.map, normalMap: tex.normal, normalScale: new THREE.Vector2(0.5, 0.5),
        roughnessMap: tex.roughness || null, roughness: 0.97, metalness: 0.0, envMapIntensity: 0.28
      }));
    }
    const m = new THREE.Mesh(rboxGeo(w, 0.018, d, 0.008, 2), rugCache.get(key)); m.position.set(x, 0.011, z); m.rotation.y = ry; m.receiveShadow = true; m.castShadow = false; parent.add(m); return m;
  };

  /* =====================================================
     TECH / STUDIO PROPS (from props.js)
     ===================================================== */
  installProps(K, mats, { rackTexture, oscTexture });

  return K;
}
