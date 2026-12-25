import * as THREE from 'three';
import { roomOutputs } from './startup/outputs.js';
import { drawLiveBoard } from './live-boards.js';

const W = 640, H = 360;
let NEXT_ID = 1;

function rr(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function hexA(hex, a) {
  let h = String(hex || '#ffffff').replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function makeTheme(spec) {
  const acc = spec.accent || '#f09a63';
  if (spec.style === 'light') {
    return {
      bg: '#f3ede2', panel: '#e8dfd1', panel2: '#dbd0bf', ink: '#251f1a', dim: '#7e7163',
      line: 'rgba(45,35,25,0.13)', green: '#2e8061', red: '#b85842', amber: '#b9862f',
      acc, accSoft: hexA(acc, 0.18), accentText: '#8f5a24', dark: false
    };
  }
  return {
    bg: '#080d15', panel: '#101924', panel2: '#172332', ink: '#edf2f8', dim: '#8b9db3',
    line: 'rgba(255,255,255,0.09)', green: '#52d3a3', red: '#ff7d6d', amber: '#f6bd62',
    acc, accSoft: hexA(acc, 0.18), accentText: acc, dark: true
  };
}

function txt(ctx, value, x, y, size = 10, color = '#fff', weight = 500, align = 'left', maxW) {
  ctx.font = `${weight} ${size}px Manrope, "Helvetica Neue", Arial, sans-serif`;
  ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
  ctx.fillText(String(value), x, y, maxW);
}

function serif(ctx, value, x, y, size = 20, color = '#fff', weight = 500, align = 'left', maxW) {
  ctx.font = `${weight} ${size}px "Cormorant Garamond", Georgia, serif`;
  ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
  ctx.fillText(String(value), x, y, maxW);
}

function pill(ctx, label, x, y, bg, fg, size = 8) {
  ctx.font = `700 ${size}px Manrope, Arial, sans-serif`;
  const tw = ctx.measureText(label).width + 14;
  rr(ctx, x, y, tw, size + 9, 8); ctx.fillStyle = bg; ctx.fill();
  txt(ctx, label, x + tw / 2, y + size + 1.5, size, fg, 700, 'center');
  return tw;
}

function panel(ctx, T, x, y, w, h, r = 10) {
  rr(ctx, x, y, w, h, r); ctx.fillStyle = T.panel; ctx.fill();
  rr(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r); ctx.strokeStyle = T.line; ctx.lineWidth = 1; ctx.stroke();
}

function sparkline(ctx, pts, x, y, w, h, color, fill = true) {
  const min = Math.min(...pts), max = Math.max(...pts); const range = (max - min) || 1;
  const px = i => x + (i / (pts.length - 1)) * w;
  const py = v => y + h - ((v - min) / range) * h;
  if (fill) {
    const grd = ctx.createLinearGradient(0, y, 0, y + h);
    grd.addColorStop(0, hexA(color, 0.32)); grd.addColorStop(1, hexA(color, 0.0));
    ctx.beginPath(); ctx.moveTo(px(0), y + h);
    pts.forEach((v, i) => ctx.lineTo(px(i), py(v)));
    ctx.lineTo(px(pts.length - 1), y + h); ctx.closePath(); ctx.fillStyle = grd; ctx.fill();
  }
  ctx.beginPath(); pts.forEach((v, i) => i ? ctx.lineTo(px(i), py(v)) : ctx.moveTo(px(i), py(v)));
  ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
}

function avatarGlyph(ctx, x, y, size, accent, seed = 0) {
  rr(ctx, x, y, size, size, 8); ctx.fillStyle = hexA(accent, 0.22); ctx.fill();
  ctx.fillStyle = hexA(accent, 0.85);
  ctx.beginPath(); ctx.arc(x + size / 2, y + size * 0.38, size * 0.18, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(x + size / 2, y + size * 0.98, size * 0.36, size * 0.34, 0, Math.PI, Math.PI * 2); ctx.fill();
}

/* ---------------- Base frame ---------------- */
function frame(ctx, spec, T, time) {
  ctx.clearRect(0, 0, W, H);
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, T.bg); g.addColorStop(1, T.dark ? '#0b1320' : '#efe7db');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // faint grid
  ctx.strokeStyle = T.line; ctx.lineWidth = 1;
  for (let x = 0; x < W; x += 32) { ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); ctx.stroke(); }
  for (let y = 0; y < H; y += 32) { ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); ctx.stroke(); }

  // top bar
  ctx.fillStyle = T.panel; ctx.fillRect(0, 0, W, 46);
  ctx.fillStyle = T.line; ctx.fillRect(0, 46, W, 1);
  rr(ctx, 20, 15, 16, 16, 5); ctx.fillStyle = T.acc; ctx.fill();
  ctx.fillStyle = T.bg; ctx.fillRect(24, 19, 3, 8); ctx.fillRect(29.5, 19, 3, 8);
  txt(ctx, spec.title || 'Dashboard', 45, 25, 13.5, T.ink, 700, 'left', 300);
  txt(ctx, (spec.subtitle || 'ONE ROOM INTELLIGENCE').toUpperCase(), 45, 37, 7.5, T.dim, 700, 'left', 300);
  const safe = time || 0;
  const pulse = 0.55 + 0.45 * Math.sin(safe * 2.2);
  ctx.beginPath(); ctx.arc(W - 146, 23, 3, 0, Math.PI * 2); ctx.fillStyle = hexA(T.green, 0.5 + pulse * 0.5); ctx.fill();
  txt(ctx, 'LIVE', W - 138, 26, 8, T.dim, 700);
  txt(ctx, `VIEW 0${((spec._variant || 0) + 1)}`, W - 20, 26, 8, T.dim, 700, 'right');
  // 05C: room output binding. Before real data exists the screen states
  // «هنوز ثبت نشده» — never a fabricated metric.
  const status = roomOutputs.screenStatus(spec);
  if (status.roomId) {
    const label = status.recorded ? String(status.text).slice(0, 30) : status.text;
    const pillW = Math.min(238, 14 + label.length * 7.2);
    pill(ctx, label, W - 286, 12, status.recorded ? hexA(T.green, 0.2) : hexA(T.amber, 0.18), status.recorded ? T.green : T.amber, 8);
    void pillW;
  }

  // bottom footer
  ctx.fillStyle = T.line; ctx.fillRect(20, H - 24, W - 40, 1);
  txt(ctx, 'ONE ROOM  /  ' + (spec.dept || 'ENTERPRISE OS'), 20, H - 10, 7.5, T.dim, 600);
  txt(ctx, 'LIVE WORKSPACE TELEMETRY', W - 20, H - 10, 7.5, T.dim, 600, 'right');
}

/* ---------------- Kinds ---------------- */
function drawStrategy(ctx, T, spec, t, v) {
  const x = 24, y = 62, w = 336, h = 242;
  panel(ctx, T, x, y, w, h);
  txt(ctx, 'OPPORTUNITY MATRIX', x + 14, y + 20, 8.5, T.dim, 700);
  const mx = x + 24, my = y + 36, mw = w - 56, mh = 154;
  ctx.strokeStyle = T.line; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(mx + mw / 2, my); ctx.lineTo(mx + mw / 2, my + mh); ctx.moveTo(mx, my + mh / 2); ctx.lineTo(mx + mw, my + mh / 2); ctx.stroke();
  ctx.strokeStyle = hexA(T.acc, 0.45); ctx.setLineDash([3, 4]); ctx.strokeRect(mx, my, mw, mh); ctx.setLineDash([]);
  const quads = [['EXPAND', 0.74, 0.26], ['BUILD', 0.3, 0.3], ['DEFEND', 0.72, 0.72], ['EXPLORE', 0.3, 0.78]];
  quads.forEach(([label, qx, qy], i) => {
    rr(ctx, x + 16 + i * 78, y + h - 40, 72, 26, 6); ctx.fillStyle = i === (v % 4) ? T.accSoft : T.panel2; ctx.fill();
    txt(ctx, label, x + 52 + i * 78, y + h - 23, 8, i === (v % 4) ? T.accentText : T.dim, 700, 'center');
  });
  txt(ctx, 'RISK', x + 12, y + 56, 6.5, T.dim, 600, 'center');
  txt(ctx, 'IMPACT', x + 24, y + 46, 6.5, T.dim, 600);
  const dots = [[0.3, 0.32, T.acc, 'A'], [0.7, 0.25, T.green, 'B'], [0.62, 0.68, T.red, 'C'], [0.27, 0.72, T.amber, 'D'], [0.5, 0.5, T.ink, 'E']];
  dots.forEach(([qx, qy, c, l], i) => {
    const px = mx + qx * mw, py = my + qy * mh;
    const rrPulse = 6 + Math.sin(t * 1.7 + i) * 1.5;
    ctx.beginPath(); ctx.arc(px, py, rrPulse + 5, 0, Math.PI * 2); ctx.fillStyle = hexA(typeof c === 'string' && c[0] === '#' ? c : T.acc, 0.16); ctx.fill();
    ctx.beginPath(); ctx.arc(px, py, 5.5, 0, Math.PI * 2); ctx.fillStyle = typeof c === 'string' && c[0] === '#' ? c : T.ink; ctx.fill();
    txt(ctx, l, px, py + 2.3, 6, T.bg, 700, 'center');
  });

  // right column
  const rx = 374, rw = 242;
  panel(ctx, T, rx, y, rw, 116);
  txt(ctx, 'STRATEGIC ROADMAP', rx + 14, y + 20, 8.5, T.dim, 700);
  const phases = [['VALIDATE', 0.95, T.green], ['DESIGN PARTNER', 0.78, T.acc], ['PRICING', 0.58, T.amber], ['GTM LAUNCH', 0.34, T.red]];
  phases.forEach(([label, prog, c], i) => {
    const yy = y + 36 + i * 19;
    txt(ctx, label, rx + 14, yy + 6, 7.2, T.dim, 700);
    rr(ctx, rx + 104, yy, 110, 4, 2); ctx.fillStyle = T.panel2; ctx.fill();
    rr(ctx, rx + 104, yy, 110 * Math.min(1, prog + 0.03 * Math.sin(t * 1.2 + i)), 4, 2); ctx.fillStyle = c; ctx.fill();
    txt(ctx, `${Math.round(prog * 100)}%`, rx + rw - 14, yy + 6, 7.5, T.ink, 700, 'right');
  });
  panel(ctx, T, rx, y + 126, rw, 116);
  txt(ctx, 'THESIS', rx + 14, y + 146, 8.5, T.dim, 700);
  serif(ctx, v % 2 ? 'Win the workflow before the market.' : 'Own the moment customers decide.', rx + 14, y + 172, 19, T.ink, 500, 'left', rw - 28);
  txt(ctx, 'Board alignment  ·  92%', rx + 14, y + 200, 8, T.dim, 600);
  rr(ctx, rx + 14, y + 210, rw - 28, 5, 2.5); ctx.fillStyle = T.panel2; ctx.fill();
  rr(ctx, rx + 14, y + 210, (rw - 28) * 0.92, 5, 2.5); ctx.fillStyle = T.acc; ctx.fill();
  txt(ctx, 'Ideas captured', rx + 14, y + 232, 7.2, T.dim, 700);
  txt(ctx, '148', rx + rw - 14, y + 234, 12, T.ink, 700, 'right');
}

function drawDesign(ctx, T, spec, t, v) {
  const x = 24, y = 62;
  panel(ctx, T, x, y, 384, 242);
  txt(ctx, 'PRODUCT ARTBOARDS', x + 14, y + 20, 8.5, T.dim, 700);
  const layouts = [
    [['#', 'A / CHECKOUT'], ['#', 'B / ONBOARD']], [['#', 'C / ATLAS'], ['#', 'D / FLOW']]
  ];
  for (let i = 0; i < 3; i++) {
    const bx = x + 14 + i * 122, bw = 110, bh = 150, by = y + 34;
    rr(ctx, bx, by, bw, bh, 8); ctx.fillStyle = T.panel2; ctx.fill();
    rr(ctx, bx + 8, by + 8, bw - 16, 10, 3); ctx.fillStyle = hexA(T.acc, 0.75); ctx.fill();
    rr(ctx, bx + 8, by + 24, bw * 0.58, 6, 3); ctx.fillStyle = hexA(T.ink, 0.5); ctx.fill();
    rr(ctx, bx + 8, by + 36, bw - 16, 50, 6); ctx.fillStyle = hexA(T.ink, 0.1); ctx.fill();
    ctx.strokeStyle = hexA(T.acc, 0.7); ctx.lineWidth = 1.2; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(bx + 20, by + 72) ; ctx.lineTo(bx + 46, by + 50); ctx.lineTo(bx + 66, by + 62); ctx.lineTo(bx + bw - 20, by + 46); ctx.stroke();
    for (let k = 0; k < 3; k++) { rr(ctx, bx + 8, by + 94 + k * 12, bw - 16 - k * 14, 6, 3); ctx.fillStyle = hexA(T.ink, 0.22); ctx.fill(); }
    rr(ctx, bx + 8, by + 132, 46, 12, 6); ctx.fillStyle = T.acc; ctx.fill();
    txt(ctx, ['01 · HERO', '02 · CANVAS', '03 · SYSTEM'][i], bx + 8, by + bh + 16, 7.5, T.dim, 700);
  }
  const sw = ['#f09a63', '#3c6e8f', '#d8c6ac', '#24313d', '#99a68d'];
  sw.forEach((c, i) => { rr(ctx, x + 14 + i * 30, y + 218, 24, 16, 4); ctx.fillStyle = c; ctx.fill(); ctx.strokeStyle = T.line; ctx.stroke(); });
  txt(ctx, 'IBM Plex Sans / Display 64', x + 180, y + 230, 8, T.dim, 600, 'left', 200);
  // right metrics
  const rx = 420, rw = 196;
  panel(ctx, T, rx, y, rw, 114);
  txt(ctx, 'USABILITY SCORE', rx + 14, y + 20, 8.5, T.dim, 700);
  serif(ctx, `${(94 + (v % 3) * 0.8).toFixed(1)}`, rx + 14, y + 62, 40, T.ink, 500);
  txt(ctx, '/ 100', rx + 95, y + 62, 10, T.dim, 600);
  sparkline(ctx, [72, 78, 75, 82, 86, 88, 93, 94], rx + 14, y + 76, rw - 28, 24, T.green);
  panel(ctx, T, rx, y + 124, rw, 118);
  txt(ctx, 'SPRINT', rx + 14, y + 144, 8.5, T.dim, 700);
  txt(ctx, 'Prototype v4', rx + 14, y + 164, 11, T.ink, 700);
  txt(ctx, '6 of 8 stories shipped', rx + 14, y + 180, 8, T.dim, 500);
  const segs = 12; for (let i = 0; i < segs; i++) { rr(ctx, rx + 14 + i * 14, y + 194, 9, 28, 3); ctx.fillStyle = i < 9 ? T.acc : T.panel2; ctx.fill(); }
  txt(ctx, 'Velocity +18%', rx + 14, y + 234, 7.5, T.green, 700);
}

function drawCode(ctx, T, spec, t, v) {
  const x = 24, y = 62;
  panel(ctx, T, x, y, 400, 242);
  rr(ctx, x + 1, y + 1, 398, 26, 10); ctx.fillStyle = T.panel2; ctx.fill();
  ['#ff6b5e', '#f6bd62', '#52d3a3'].forEach((c, i) => { ctx.beginPath(); ctx.arc(x + 16 + i * 13, y + 14, 3.2, 0, Math.PI * 2); ctx.fillStyle = c; ctx.fill(); });
  txt(ctx, 'product/engine.ts', x + 64, y + 17, 8, T.dim, 600);
  const lines = [
    ['import', '{ Workspace }', 'from', "'@one-room/core'"],
    ['', '', '', ''],
    ['const', 'room', '=', 'new Workspace({'], ['', 'light', ':', "'adaptive'", ','], ['', 'departments', ':', '10', ','], ['', 'people', ':', 'true', '});'],
    ['', '', '', ''],
    ['room', '.transform', '(', "'R&D Lab'", ');'], ['room', '.on', '(', "'ready'", ', () => {'], ['', 'camera', '.focus', '(', "'laboratory'", ');'], ['', 'team', '.collaborate', '();'], ['});', '', '', ''],
    ['', '', '', ''], ['export', 'default', 'room', ';']
  ];
  for (let i = 0; i < 13; i++) {
    const ly = y + 48 + i * 14.5;
    txt(ctx, String(i + 1).padStart(2, '0'), x + 16, ly, 7.2, hexA(T.dim, 0.6), 600, 'left');
    const line = lines[i % lines.length];
    let lx = x + 38;
    line.forEach((part, k) => {
      if (!part) { lx += 5; return; }
      let c = T.ink;
      if (k === 0) c = T.acc; else if (part.startsWith("'") || part.startsWith('"')) c = T.green; else if (part === 'true' || /^\d/.test(part)) c = T.amber; else if (part === 'Workspace' || part === 'room') c = '#8fbcff';
      txt(ctx, part, lx, ly, 8.8, c, 500, 'left');
      ctx.font = `500 8.8px "SF Mono", "Menlo", monospace`;
      lx += ctx.measureText(part).width + 5;
    });
  }
  rr(ctx, x + 16, y + 204, 368, 24, 6); ctx.fillStyle = T.panel2; ctx.fill();
  txt(ctx, 'BUILD', x + 28, y + 220, 7.5, T.acc, 700);
  txt(ctx, 'instant · zero exit code · 42ms', x + 68, y + 220, 8, T.dim, 600);
  // right column
  const rx = 436, rw = 180;
  panel(ctx, T, rx, y, rw, 132);
  txt(ctx, 'DEPLOYMENTS', rx + 14, y + 20, 8.5, T.dim, 700);
  for (let i = 0; i < 4; i++) {
    const ly = y + 40 + i * 22;
    ctx.beginPath(); ctx.arc(rx + 19, ly - 3, 3, 0, Math.PI * 2); ctx.fillStyle = i === 0 ? T.green : hexA(T.dim, 0.5); ctx.fill();
    txt(ctx, ['production', 'design-preview', 'lab/staging', 'feature/atlas'][i], rx + 30, ly, 8, i === 0 ? T.ink : T.dim, 600);
    txt(ctx, ['99.99%', 'live', 'live', '3m ago'][i], rx + rw - 14, ly, 7.2, T.dim, 600, 'right');
  }
  panel(ctx, T, rx, y + 142, rw, 100);
  txt(ctx, 'SYSTEM HEALTH', rx + 14, y + 162, 8.5, T.dim, 700);
  [['API', 0.98, T.green], ['WEB', 0.99, T.acc], ['DATA', 0.94, T.amber]].forEach(([l, p, c], i) => {
    const yy = y + 182 + i * 17;
    txt(ctx, l, rx + 14, yy + 5, 7.5, T.dim, 700);
    rr(ctx, rx + 54, yy, 84, 5, 2.5); ctx.fillStyle = T.panel2; ctx.fill();
    rr(ctx, rx + 54, yy, 84 * p, 5, 2.5); ctx.fillStyle = c; ctx.fill();
    txt(ctx, `${Math.round(p * 100)}%`, rx + rw - 14, yy + 6, 7.5, T.ink, 700, 'right');
  });
}

function drawNeural(ctx, T, spec, t, v) {
  const x = 24, y = 62;
  panel(ctx, T, x, y, 372, 242);
  txt(ctx, 'NEURAL RESEARCH FIELD', x + 14, y + 20, 8.5, T.dim, 700);
  const layers = [4, 6, 6, 3], cw = 86, ox = x + 42, oy = y + 46, ch = 158;
  const nodes = [];
  layers.forEach((n, li) => {
    const arr = [];
    for (let i = 0; i < n; i++) {
      const nx = ox + li * cw + (li === 3 ? -18 : 0), ny = oy + (layers[li] === 1 ? ch / 2 : (i + 0.5) * (ch / n) + (li === 3 ? -6 : 0));
      arr.push([nx, ny]); nodes.push([nx, ny, li]);
    }
  });
  // draw edges by layer arrays
  const layerPts = []; let idx = 0;
  layers.forEach((n, li) => { layerPts.push(nodes.slice(idx, idx + n)); idx += n; });
  for (let li = 0; li < 3; li++) {
    layerPts[li].forEach(([x1, y1], a) => {
      layerPts[li + 1].forEach(([x2, y2], b) => {
        const active = (a + b + li + (v % 2)) % 4 === 0;
        ctx.strokeStyle = active ? hexA(T.acc, 0.28 + 0.2 * Math.sin(t * 2 + a + b)) : hexA(T.dim, 0.1);
        ctx.lineWidth = active ? 1.1 : 0.7;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      });
    });
  }
  layerPts.forEach((pts, li) => pts.forEach(([nx, ny], i) => {
    const pulse = 0.7 + 0.3 * Math.sin(t * 2.2 + li + i);
    ctx.beginPath(); ctx.arc(nx, ny, 9, 0, Math.PI * 2); ctx.fillStyle = T.panel2; ctx.fill();
    ctx.beginPath(); ctx.arc(nx, ny, 5, 0, Math.PI * 2); ctx.fillStyle = li === 3 ? T.green : hexA(T.acc, 0.55 + 0.45 * pulse); ctx.fill();
  }));
  ['INPUT', 'ENCODE', 'REASON', 'OUTPUT'].forEach((l, i) => txt(ctx, l, ox + i * cw + (i === 3 ? -18 : 0), y + 222, 7, T.dim, 700, 'center'));
  // right column
  const rx = 408, rw = 208;
  panel(ctx, T, rx, y, rw, 112);
  txt(ctx, 'MODEL CONFIDENCE', rx + 14, y + 20, 8.5, T.dim, 700);
  serif(ctx, `${(96.2 + (v % 3) * 0.6).toFixed(1)}%`, rx + 14, y + 62, 36, T.ink, 500);
  txt(ctx, '↑ 2.4 pts this cycle', rx + 14, y + 82, 8, T.green, 700);
  for (let i = 0; i < 26; i++) { rr(ctx, rx + 14 + i * 7, y + 93, 4, 4 + (i % 5) * 2, 2); ctx.fillStyle = i < 22 ? T.acc : T.panel2; ctx.fill(); }
  panel(ctx, T, rx, y + 122, rw, 120);
  txt(ctx, 'EXPERIMENT LOG', rx + 14, y + 142, 8.5, T.dim, 700);
  [['EXP-118', 'Latency', '8.2ms', T.green], ['EXP-117', 'Accuracy', '97.4%', T.acc], ['EXP-116', 'Cost / 1k', '$0.41', T.amber], ['EXP-115', 'Drift', '0.02', T.dim]].forEach(([a, b, c, col], i) => {
    const yy = y + 162 + i * 20;
    txt(ctx, a, rx + 14, yy, 8, T.ink, 700);
    txt(ctx, b, rx + 62, yy, 8, T.dim, 500);
    txt(ctx, c, rx + rw - 14, yy, 8, col, 700, 'right');
    ctx.fillStyle = T.line; ctx.fillRect(rx + 14, yy + 6, rw - 28, 1);
  });
}

function drawGrowth(ctx, T, spec, t, v) {
  const x = 24, y = 62;
  panel(ctx, T, x, y, 376, 152);
  txt(ctx, 'QUALIFIED PIPELINE', x + 14, y + 20, 8.5, T.dim, 700);
  txt(ctx, v % 2 ? '48,920' : '52,480', x + 14, y + 52, 25, T.ink, 700);
  pill(ctx, `+${(18 + (v % 3) * 2.1).toFixed(1)}%`, x + 146, y + 34, hexA(T.green, 0.18), T.green, 7.5);
  const data = v % 2 ? [12, 18, 16, 24, 22, 30, 28, 38, 42, 40, 50, 58] : [14, 16, 21, 20, 27, 25, 34, 32, 39, 45, 43, 54];
  sparkline(ctx, data.map((n, i) => n + Math.sin(t * 1.4 + i * 0.6) * 1.2), x + 14, y + 66, 348, 68, T.acc);
  const months = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
  months.forEach((m, i) => txt(ctx, m, x + 22 + i * 30, y + 146, 6.5, T.dim, 600, 'center'));
  // channels
  const rx = 414, rw = 202;
  panel(ctx, T, rx, y, rw, 152);
  txt(ctx, 'TOP CHANNELS', rx + 14, y + 20, 8.5, T.dim, 700);
  [['Organic search', 0.84, T.acc], ['Lifecycle email', 0.68, T.green], ['Partner referrals', 0.56, T.amber], ['Paid social', 0.43, T.red], ['Events', 0.31, T.dim]].forEach(([l, p, c], i) => {
    const yy = y + 40 + i * 21;
    txt(ctx, l, rx + 14, yy, 8, T.ink, 600);
    txt(ctx, `${Math.round((p + 0.015 * Math.sin(t + i)) * 100)}%`, rx + rw - 14, yy, 8, T.dim, 700, 'right');
    rr(ctx, rx + 14, yy + 5, rw - 28, 3.5, 2); ctx.fillStyle = T.panel2; ctx.fill();
    rr(ctx, rx + 14, yy + 5, (rw - 28) * p, 3.5, 2); ctx.fillStyle = c; ctx.fill();
  });
  // funnel
  const fy = y + 164;
  panel(ctx, T, x, fy, 592, 78);
  txt(ctx, 'CONVERSION FUNNEL', x + 14, fy + 20, 8.5, T.dim, 700);
  [['VISITORS', '128k', 1.0, T.dim], ['LEADS', '34k', 0.72, T.acc], ['TRIALS', '9.8k', 0.5, T.amber], ['CUSTOMERS', '2.6k', 0.32, T.green]].forEach(([l, val, w, c], i) => {
    const bx = x + 14 + i * 144;
    rr(ctx, bx, fy + 32, 128, 28, 7); ctx.fillStyle = T.panel2; ctx.fill();
    rr(ctx, bx, fy + 32, 128 * w, 28, 7); ctx.fillStyle = hexA(typeof c === 'string' ? c : T.acc, 0.24); ctx.fill();
    txt(ctx, l, bx + 10, fy + 50, 7.5, T.ink, 700);
    txt(ctx, val, bx + 118, fy + 50, 11, T.ink, 700, 'right');
    if (i < 3) { ctx.strokeStyle = hexA(T.dim, 0.5); ctx.beginPath(); ctx.moveTo(bx + 131, fy + 46); ctx.lineTo(bx + 139, fy + 46); ctx.stroke(); }
  });
}

function drawCrm(ctx, T, spec, t, v) {
  const x = 24, y = 62;
  const cols = [
    ['LEAD', ['Northwind · $24k', 'Vela Health · $18k', 'Kestrel · $11k'], T.dim],
    ['QUALIFIED', ['Atlas Labs · $48k', 'Mono Studio · $32k'], T.acc],
    ['PROPOSAL', ['Harbor & Co · $76k', 'Lumen Retail · $54k'], T.amber],
    ['WON', ['Arbor Bank · $120k', 'Fieldwork · $38k'], T.green]
  ];
  const cw = 139, ch = 198;
  cols.forEach(([label, cards, c], i) => {
    const cx = x + i * (cw + 8);
    panel(ctx, T, cx, y, cw, ch);
    txt(ctx, label, cx + 10, y + 18, 8.2, c, 700);
    txt(ctx, cards.length, cx + cw - 10, y + 18, 8, T.dim, 700, 'right');
    cards.forEach((card, k) => {
      const cy = y + 28 + k * 55;
      rr(ctx, cx + 8, cy, cw - 16, 48, 7); ctx.fillStyle = T.panel2; ctx.fill();
      ctx.fillStyle = c; ctx.fillRect(cx + 8, cy + 8, 2, 32);
      txt(ctx, card.split(' · ')[0], cx + 17, cy + 18, 8.2, T.ink, 700, 'left', cw - 38);
      txt(ctx, card.split(' · ')[1], cx + 17, cy + 32, 9.5, c, 700);
      txt(ctx, ['Discovery', 'Demo set', 'Review', 'Signed'][i], cx + 17, cy + 43, 6.8, T.dim, 600);
    });
  });
  const by = y + 208;
  panel(ctx, T, x, by, 592, 34);
  const stats = [['PIPELINE', '$1.42M'], ['WIN RATE', '34%'], ['AVG CYCLE', '26 days'], ['FORECAST', '108% of plan']];
  stats.forEach(([l, val], i) => {
    const bx = x + 14 + i * 148;
    txt(ctx, l, bx, by + 14, 6.8, T.dim, 700);
    txt(ctx, val, bx, by + 27, 10.5, T.ink, 700);
    if (i < 3) { ctx.fillStyle = T.line; ctx.fillRect(bx + 134, by + 8, 1, 18); }
  });
}

function drawTickets(ctx, T, spec, t, v) {
  const x = 24, y = 62;
  panel(ctx, T, x, y, 388, 242);
  txt(ctx, 'LIVE QUEUE', x + 14, y + 20, 8.5, T.dim, 700);
  const rows = [
    ['#4821', 'Billing sync failing on export', 'Urgent', T.red, '02:14'],
    ['#4820', 'Add seat to workspace plan', 'High', T.amber, '05:40'],
    ['#4818', 'API key rotation walkthrough', 'Normal', T.acc, '11:02'],
    ['#4817', 'Invoice address change', 'Normal', T.acc, '16:28'],
    ['#4814', 'Onboarding call follow-up', 'Low', T.dim, '23:10'],
    ['#4812', 'Duplicate charge on upgrade', 'High', T.amber, '31:55']
  ];
  rows.forEach(([id, subj, pr, c, sla], i) => {
    const yy = y + 32 + i * 34;
    if (i % 2 === 0) { rr(ctx, x + 8, yy, 372, 30, 6); ctx.fillStyle = hexA(T.ink, T.dark ? 0.025 : 0.035); ctx.fill(); }
    txt(ctx, id, x + 16, yy + 19, 8.5, T.dim, 700);
    txt(ctx, subj, x + 60, yy + 19, 8.8, T.ink, 600, 'left', 178);
    pill(ctx, pr.toUpperCase(), x + 248, yy + 8, hexA(c, 0.16), c, 6.5);
    txt(ctx, sla, x + 372, yy + 19, 8, i === 0 ? T.red : T.dim, 700, 'right');
  });
  const rx = 424, rw = 192;
  panel(ctx, T, rx, y, rw, 118);
  txt(ctx, 'SLA HEALTH', rx + 14, y + 20, 8.5, T.dim, 700);
  const cx = rx + 62, cy = y + 66, rad = 34;
  ctx.lineWidth = 8; ctx.strokeStyle = T.panel2; ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = T.green; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(cx, cy, rad, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * 0.937); ctx.stroke();
  serif(ctx, '93.7%', cx, cy + 5, 19, T.ink, 600, 'center');
  txt(ctx, 'First response', rx + 118, y + 50, 7.2, T.dim, 600);
  txt(ctx, '1m 48s', rx + 118, y + 66, 14, T.ink, 700);
  txt(ctx, 'CSAT', rx + 118, y + 86, 7.2, T.dim, 600);
  txt(ctx, '4.92 / 5', rx + 118, y + 102, 14, T.green, 700);
  panel(ctx, T, rx, y + 128, rw, 114);
  txt(ctx, 'AGENTS ONLINE', rx + 14, y + 148, 8.5, T.dim, 700);
  ['Maya', 'Jonas', 'Ivy', 'Theo'].forEach((n, i) => {
    avatarGlyph(ctx, rx + 14 + i * 43, y + 160, 32, i === 1 ? T.acc : T.dim, i);
    ctx.beginPath(); ctx.arc(rx + 40 + i * 43, y + 188, 3.2, 0, Math.PI * 2); ctx.fillStyle = i === 2 ? T.amber : T.green; ctx.fill();
    txt(ctx, n, rx + 30 + i * 43, y + 208, 7, T.dim, 600, 'center');
  });
  txt(ctx, 'Avg. handle time  4m 12s', rx + 14, y + 230, 8, T.ink, 600);
}

function drawFinance(ctx, T, spec, t, v) {
  const x = 24, y = 62;
  const kpis = [['MRR', '$214.8K', '+11.2%', T.green], ['BURN', '$86.4K', '−4.8%', T.acc], ['RUNWAY', '23 mo', '+2 mo', T.amber]];
  kpis.forEach(([l, val, d, c], i) => {
    const bx = x + i * 200;
    panel(ctx, T, bx, y, 190, 78);
    txt(ctx, l, bx + 14, y + 18, 8, T.dim, 700);
    txt(ctx, val, bx + 14, y + 46, 21, T.ink, 700);
    pill(ctx, d, bx + 128, y + 31, hexA(c, 0.15), c, 7);
  });
  panel(ctx, T, x, y + 90, 384, 152);
  txt(ctx, 'CASH FLOW / 12 MONTHS', x + 14, y + 110, 8.5, T.dim, 700);
  const bars = [42, 48, 45, 55, 58, 54, 63, 68, 66, 74, 78, 86];
  bars.forEach((b, i) => {
    const bh = (b + Math.sin(t * 1.2 + i * 0.7) * 1.6) * 1.05;
    const bx = x + 18 + i * 29.5, by = y + 222 - bh;
    rr(ctx, bx, by, 17, bh, 4); ctx.fillStyle = i === 11 ? T.green : hexA(T.acc, 0.62 + (i % 3) * 0.1); ctx.fill();
    rr(ctx, bx, by, 17, Math.min(6, bh), 3); ctx.fillStyle = hexA('#ffffff', 0.22); ctx.fill();
  });
  ctx.strokeStyle = T.line; ctx.beginPath(); ctx.moveTo(x + 14, y + 223); ctx.lineTo(x + 370, y + 223); ctx.stroke();
  txt(ctx, 'JAN', x + 26, y + 236, 6.5, T.dim, 600, 'center'); txt(ctx, 'JUN', x + 180, y + 236, 6.5, T.dim, 600, 'center'); txt(ctx, 'DEC', x + 334, y + 236, 6.5, T.dim, 600, 'center');
  const rx = 420, rw = 196;
  panel(ctx, T, rx, y + 90, rw, 152);
  txt(ctx, 'ALLOCATION', rx + 14, y + 110, 8.5, T.dim, 700);
  const alloc = [['Product', 0.43, T.acc], ['Go-to-market', 0.27, T.green], ['People', 0.19, T.amber], ['Ops', 0.11, T.dim]];
  let ang = -Math.PI / 2; const cx = rx + 58, cy = y + 170, rad = 36, thick = 14;
  alloc.forEach(([l, p, c], i) => {
    ctx.beginPath(); ctx.arc(cx, cy, rad, ang, ang + p * Math.PI * 2); ctx.lineWidth = thick; ctx.strokeStyle = c; ctx.stroke(); ang += p * Math.PI * 2;
  });
  alloc.forEach(([l, p, c], i) => {
    const yy = y + 132 + i * 22;
    ctx.beginPath(); ctx.arc(rx + 116, yy - 3, 3.5, 0, Math.PI * 2); ctx.fillStyle = c; ctx.fill();
    txt(ctx, l, rx + 126, yy, 8, T.ink, 600);
    txt(ctx, `${Math.round(p * 100)}%`, rx + rw - 14, yy, 8, T.dim, 700, 'right');
  });
  txt(ctx, '12 month plan on track', rx + 14, y + 230, 8, T.green, 700);
}

function drawPeople(ctx, T, spec, t, v) {
  const x = 24, y = 62;
  panel(ctx, T, x, y, 388, 242);
  txt(ctx, 'TALENT PIPELINE', x + 14, y + 20, 8.5, T.dim, 700);
  const people = [
    ['Amara Okafor', 'Head of Product', 'Offer', T.green], ['Elias Brandt', 'Staff Engineer', 'Final', T.acc],
    ['Sofia Marchetti', 'Design Lead', 'Panel', T.amber], ['Noah Lindqvist', 'Growth Lead', 'Screen', T.dim],
    ['Priya Raman', 'Finance Manager', 'Reference', T.acc], ['Julien Mercier', 'Account Executive', 'Offer', T.green]
  ];
  people.forEach(([n, role, stage, c], i) => {
    const yy = y + 34 + i * 33;
    avatarGlyph(ctx, x + 14, yy, 25, c, i);
    txt(ctx, n, x + 48, yy + 11, 9, T.ink, 700);
    txt(ctx, role, x + 48, yy + 23, 7.5, T.dim, 600);
    pill(ctx, stage.toUpperCase(), x + 244, yy + 4, hexA(c, 0.15), c, 6.5);
    txt(ctx, `${92 - i * 5}%`, x + 374, yy + 16, 9, T.ink, 700, 'right');
  });
  const rx = 424, rw = 192;
  panel(ctx, T, rx, y, rw, 114);
  txt(ctx, 'HEADCOUNT', rx + 14, y + 20, 8.5, T.dim, 700);
  serif(ctx, '48', rx + 14, y + 60, 37, T.ink, 500);
  txt(ctx, 'people · 7 teams', rx + 60, y + 58, 8.5, T.dim, 600);
  txt(ctx, '+6 this quarter', rx + 14, y + 84, 8, T.green, 700);
  sparkline(ctx, [30, 32, 33, 36, 38, 40, 43, 45, 48], rx + 14, y + 90, rw - 28, 16, T.green);
  panel(ctx, T, rx, y + 124, rw, 118);
  txt(ctx, 'ENGAGEMENT', rx + 14, y + 144, 8.5, T.dim, 700);
  [['Belonging', 0.88, T.green], ['Growth', 0.81, T.acc], ['Clarity', 0.74, T.amber], ['Recognition', 0.69, T.dim]].forEach(([l, p, c], i) => {
    const yy = y + 164 + i * 18;
    txt(ctx, l, rx + 14, yy + 5, 7.5, T.ink, 600);
    rr(ctx, rx + 92, yy, 68, 5, 2.5); ctx.fillStyle = T.panel2; ctx.fill();
    rr(ctx, rx + 92, yy, 68 * p, 5, 2.5); ctx.fillStyle = c; ctx.fill();
    txt(ctx, `${Math.round(p * 100)}`, rx + rw - 14, yy + 6, 7.5, T.dim, 700, 'right');
  });
}

function drawMeeting(ctx, T, spec, t, v) {
  const x = 24, y = 62;
  panel(ctx, T, x, y, 372, 242);
  txt(ctx, 'VIDEO CONFERENCE', x + 14, y + 20, 8.5, T.dim, 700);
  pill(ctx, '● LIVE · 00:24:18', x + 250, y + 10, hexA(T.red, 0.14), T.red, 7);
  const names = ['Maya Chen', 'Jonas Weber', 'Ivy Osei', 'Theo Laurent'];
  names.forEach((n, i) => {
    const bx = x + 14 + (i % 2) * 171, by = y + 34 + Math.floor(i / 2) * 86, bw = 164, bh = 78;
    rr(ctx, bx, by, bw, bh, 8); ctx.fillStyle = T.panel2; ctx.fill();
    const grd = ctx.createLinearGradient(bx, by, bx + bw, by + bh); grd.addColorStop(0, hexA(i === 0 ? T.acc : T.dim, 0.25)); grd.addColorStop(1, hexA(T.bg, 0.5));
    rr(ctx, bx, by, bw, bh, 8); ctx.fillStyle = grd; ctx.fill();
    avatarGlyph(ctx, bx + bw / 2 - 17, by + 12, 34, i === 0 ? T.acc : T.dim, i);
    rr(ctx, bx + 8, by + bh - 21, 72, 14, 7); ctx.fillStyle = hexA(T.bg, 0.68); ctx.fill();
    txt(ctx, n, bx + 15, by + bh - 11, 7.2, T.ink, 600);
    if (i === 0) { rr(ctx, bx + 0.8, by + 0.8, bw - 1.6, bh - 1.6, 8); ctx.strokeStyle = T.acc; ctx.lineWidth = 1.6; ctx.stroke(); }
    // audio bars
    for (let k = 0; k < 4; k++) { const hh = 3 + Math.abs(Math.sin(t * 4 + i + k)) * 7; rr(ctx, bx + bw - 24 + k * 4, by + bh - 12 - hh / 2, 2, hh, 1); ctx.fillStyle = i === 0 ? T.acc : hexA(T.ink, 0.5); ctx.fill(); }
  });
  txt(ctx, 'Speaking: Maya Chen', x + 14, y + 230, 8, T.acc, 700);
  const rx = 408, rw = 208;
  panel(ctx, T, rx, y, rw, 242);
  txt(ctx, 'AGENDA', rx + 14, y + 20, 8.5, T.dim, 700);
  ['Quarterly review', 'Pipeline & forecast', 'Product milestones', 'Open decisions', 'Next steps'].forEach((item, i) => {
    const yy = y + 44 + i * 30;
    ctx.beginPath(); ctx.arc(rx + 20, yy - 3, 5, 0, Math.PI * 2); ctx.fillStyle = i === 1 ? T.acc : T.panel2; ctx.fill();
    if (i < 4) { ctx.strokeStyle = T.line; ctx.beginPath(); ctx.moveTo(rx + 20, yy + 2); ctx.lineTo(rx + 20, yy + 23); ctx.stroke(); }
    txt(ctx, item, rx + 34, yy, 8.8, i === 1 ? T.ink : T.dim, 700);
    txt(ctx, ['09:30', '09:45', '10:15', '10:35', '10:55'][i], rx + rw - 14, yy, 7.2, T.dim, 600, 'right');
  });
  rr(ctx, rx + 14, y + 198, rw - 28, 30, 7); ctx.fillStyle = T.accSoft; ctx.fill();
  serif(ctx, 'Decide: Series A timing', rx + 24, y + 217, 14, T.accentText, 600, 'left', rw - 48);
}

function drawCeo(ctx, T, spec, t, v) {
  const x = 24, y = 62;
  const kpis = [['REVENUE', '$1.86M', 'ARR', T.ink], ['GROWTH', '23%', 'QoQ', T.green], ['RUNWAY', '24 mo', 'cash', T.acc]];
  kpis.forEach(([l, val, sub, c], i) => {
    const bx = x + i * 134;
    panel(ctx, T, bx, y, 126, 86);
    txt(ctx, l, bx + 12, y + 18, 7.8, T.dim, 700);
    txt(ctx, val, bx + 12, y + 48, 23, c === T.ink ? T.ink : c, 700);
    txt(ctx, sub, bx + 12, y + 68, 7.5, T.dim, 600);
    txt(ctx, i === 1 ? '↑' : '→', bx + 104, y + 70, 11, c === T.ink ? T.acc : c, 700, 'right');
  });
  // left chart
  panel(ctx, T, x, y + 98, 396, 144);
  txt(ctx, 'ENTERPRISE MOMENTUM', x + 14, y + 118, 8.5, T.dim, 700);
  const series = [32, 36, 35, 42, 45, 44, 52, 58, 60, 68, 74, 82];
  sparkline(ctx, series.map((n, i) => n + Math.sin(t * 1.1 + i) * 1.1), x + 14, y + 134, 368, 76, T.acc);
  ctx.strokeStyle = hexA(T.ink, 0.15); ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(x + 14, y + 172); ctx.lineTo(x + 382, y + 172); ctx.stroke(); ctx.setLineDash([]);
  txt(ctx, 'Plan', x + 380, y + 168, 7, T.dim, 600, 'right');
  txt(ctx, 'Q1', x + 22, y + 232, 7, T.dim, 600); txt(ctx, 'Q2', x + 140, y + 232, 7, T.dim, 600); txt(ctx, 'Q3', x + 260, y + 232, 7, T.dim, 600); txt(ctx, 'Q4', x + 366, y + 232, 7, T.dim, 600, 'right');
  const rx = 432, rw = 184;
  panel(ctx, T, rx, y + 98, rw, 144);
  txt(ctx, 'BOARD CONFIDENCE', rx + 14, y + 118, 8.5, T.dim, 700);
  const cx = rx + 58, cy = y + 186, rad = 32;
  ctx.lineWidth = 8; ctx.strokeStyle = T.panel2; ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = T.green; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(cx, cy, rad, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * 0.91); ctx.stroke();
  serif(ctx, '91', cx, cy + 7, 24, T.ink, 600, 'center');
  txt(ctx, 'North star', rx + 106, y + 150, 7, T.dim, 600);
  txt(ctx, '+14%', rx + 106, y + 170, 16, T.green, 700);
  txt(ctx, 'Retention', rx + 106, y + 192, 7, T.dim, 600);
  txt(ctx, '118%', rx + 106, y + 210, 14, T.ink, 700);
  txt(ctx, 'NDR', rx + 106, y + 228, 7, T.dim, 600);
}

function drawBrand(ctx, T, spec, t, v) {
  const x = 24, y = 62;
  panel(ctx, T, x, y, 362, 242);
  txt(ctx, 'BRAND SYSTEM', x + 14, y + 20, 8.5, T.dim, 700);
  serif(ctx, v % 2 ? 'Quiet confidence.' : 'Made to be remembered.', x + 14, y + 68, 34, T.ink, 500, 'left', 330);
  txt(ctx, 'Campaign 04 · “The space between”', x + 14, y + 90, 8.5, T.dim, 600);
  const sw = [['#12161c', 'INK'], ['#f09a63', 'EMBER'], ['#d9c8ad', 'BONE'], ['#5e7a6e', 'SAGE'], ['#2f4660', 'TIDE']];
  sw.forEach(([c, n], i) => {
    rr(ctx, x + 14 + i * 65, y + 110, 56, 70, 8); ctx.fillStyle = c; ctx.fill();
    ctx.strokeStyle = T.line; ctx.stroke();
    txt(ctx, n, x + 14 + i * 65, y + 194, 7, T.dim, 700);
    txt(ctx, c.toUpperCase(), x + 14 + i * 65, y + 205, 6.5, T.dim, 500);
  });
  txt(ctx, 'Aa', x + 14, y + 236, 25, T.ink, 500);
  ctx.font = '500 25px "Cormorant Garamond", Georgia, serif';
  txt(ctx, 'Cormorant / Manrope', x + 56, y + 232, 9, T.dim, 600);
  const rx = 398, rw = 218;
  panel(ctx, T, rx, y, rw, 112);
  txt(ctx, 'ENGAGEMENT', rx + 14, y + 20, 8.5, T.dim, 700);
  txt(ctx, '6.8%', rx + 14, y + 52, 26, T.ink, 700);
  pill(ctx, '+1.4 pts', rx + 112, y + 34, hexA(T.green, 0.16), T.green, 7.5);
  sparkline(ctx, [2.1, 2.8, 3.4, 3.1, 4.2, 4.9, 5.4, 6.1, 6.8], rx + 14, y + 64, rw - 28, 34, T.acc);
  panel(ctx, T, rx, y + 122, rw, 120);
  txt(ctx, 'CONTENT PILLARS', rx + 14, y + 142, 8.5, T.dim, 700);
  [['Founder voice', 0.82, T.acc], ['Customer stories', 0.67, T.green], ['Product craft', 0.56, T.amber], ['Culture', 0.44, T.dim]].forEach(([l, p, c], i) => {
    const yy = y + 162 + i * 19;
    txt(ctx, l, rx + 14, yy, 8, T.ink, 600);
    rr(ctx, rx + 126, yy - 6, 58, 4, 2); ctx.fillStyle = T.panel2; ctx.fill();
    rr(ctx, rx + 126, yy - 6, 58 * p, 4, 2); ctx.fillStyle = c; ctx.fill();
    txt(ctx, `${Math.round(p * 100)}%`, rx + rw - 14, yy, 7.2, T.dim, 700, 'right');
  });
}

function drawWellbeing(ctx, T, spec, t, v) {
  const x = 24, y = 62;
  panel(ctx, T, x, y, 372, 242);
  txt(ctx, 'TEAM WELLBEING · TODAY', x + 14, y + 20, 8.5, T.dim, 700);
  for (let k = 0; k < 3; k++) {
    ctx.beginPath();
    for (let i = 0; i <= 68; i++) {
      const px = x + 16 + i * 5; const py = y + 68 + k * 20 + Math.sin(i * 0.16 + t * (0.6 + k * 0.15) + k * 1.7) * (9 - k * 2);
      i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
    }
    ctx.strokeStyle = hexA([T.acc, T.green, T.amber][k], 0.75); ctx.lineWidth = 1.8; ctx.stroke();
  }
  txt(ctx, 'Calm index', x + 14, y + 142, 8, T.dim, 700);
  serif(ctx, '8.4', x + 14, y + 180, 40, T.ink, 500);
  txt(ctx, '/ 10 · steady', x + 72, y + 178, 9, T.dim, 600);
  pill(ctx, 'CHECK-IN 09:00', x + 230, y + 154, T.accSoft, T.accentText, 7);
  // schedule cards
  const rx = 408, rw = 208, items = [['09:00', 'Mindful start', T.acc], ['11:30', 'Focus block', T.green], ['14:00', '1:1 listening', T.amber], ['16:30', 'Reflection circle', T.dim]];
  items.forEach(([time, label, c], i) => {
    const yy = y + i * 61;
    panel(ctx, T, rx, yy, rw, 54);
    ctx.fillStyle = c; ctx.fillRect(rx + 1, yy + 10, 2.5, 34);
    txt(ctx, time, rx + 16, yy + 20, 8.5, c, 700);
    txt(ctx, label, rx + 16, yy + 38, 10.5, T.ink, 600);
    txt(ctx, ['Guide', 'Team', 'Private', 'Group'][i], rx + rw - 14, yy + 34, 7, T.dim, 600, 'right');
  });
}

function drawLibrary(ctx, T, spec, t, v) {
  const x = 24, y = 62;
  panel(ctx, T, x, y, 372, 242);
  txt(ctx, 'RESEARCH LIBRARY', x + 14, y + 20, 8.5, T.dim, 700);
  const rows = 4, cols = 26; const rx = x + 16, ry = y + 34, rw = 340, rh = 160;
  for (let r = 0; r < rows; r++) {
    const shelfY = ry + r * 42;
    let bx = rx;
    for (let i = 0; i < cols; i++) {
      const bw = 6 + (i * 7 + r * 3) % 7, bh = 24 + ((i * 11 + r * 5) % 12);
      if (bx + bw > rx + rw) break;
      const c = [T.acc, T.green, T.amber, T.dim, '#8f9bb8', '#b77f6a'][(i + r * 2) % 6];
      rr(ctx, bx, shelfY + 36 - bh, bw, bh, 1.5); ctx.fillStyle = i % 5 === 0 ? c : hexA(c, 0.55); ctx.fill();
      bx += bw + 2.5;
      if (i % 9 === 8) bx += 10;
    }
    ctx.fillStyle = hexA(T.ink, 0.16); ctx.fillRect(rx, shelfY + 36, rw, 3);
  }
  txt(ctx, '412 volumes · 38 papers this quarter', x + 14, y + 232, 8, T.dim, 600);
  const rx2 = 408, rw2 = 208;
  panel(ctx, T, rx2, y, rw2, 242);
  txt(ctx, 'RECENTLY READ', rx2 + 14, y + 20, 8.5, T.dim, 700);
  [['The Attention Economy', '67%'], ['Designing for Trust', '42%'], ['Thinking in Systems', '88%'], ['The Long Now', '21%']].forEach(([title, prog], i) => {
    const yy = y + 46 + i * 46;
    rr(ctx, rx2 + 30, yy - 12, 16, 22, 2); ctx.fillStyle = [T.acc, T.green, T.amber, T.dim][i]; ctx.fill();
    txt(ctx, title, rx2 + 56, yy, 8.8, T.ink, 700, 'left', rw2 - 70);
    rr(ctx, rx2 + 56, yy + 10, rw2 - 70, 3, 1.5); ctx.fillStyle = T.panel2; ctx.fill();
    rr(ctx, rx2 + 56, yy + 10, (rw2 - 70) * parseInt(prog) / 100, 3, 1.5); ctx.fillStyle = [T.acc, T.green, T.amber, T.dim][i]; ctx.fill();
    txt(ctx, prog, rx2 + rw2 - 14, yy + 22, 7.5, T.dim, 700, 'right');
  });
  rr(ctx, rx2 + 14, y + 200, rw2 - 28, 28, 7); ctx.fillStyle = T.accSoft; ctx.fill();
  txt(ctx, '＋ Add a paper to the shelf', rx2 + 26, y + 218, 8, T.accentText, 700);
}

function drawOps(ctx, T, spec, t, v) {
  const x = 24, y = 62;
  panel(ctx, T, x, y, 592, 148);
  txt(ctx, 'OPERATIONS FLOW', x + 14, y + 20, 8.5, T.dim, 700);
  const nodes = [['SUPPLY', 0.94, T.green], ['PRODUCTION', 0.88, T.acc], ['FULFILMENT', 0.91, T.green], ['SUCCESS', 0.86, T.amber]];
  nodes.forEach(([l, p, c], i) => {
    const bx = x + 24 + i * 140, by = y + 46, bw = 112, bh = 72;
    rr(ctx, bx, by, bw, bh, 10); ctx.fillStyle = T.panel2; ctx.fill();
    rr(ctx, bx, by, bw, 4, 2); ctx.fillStyle = c; ctx.fill();
    txt(ctx, l, bx + 12, by + 26, 8, T.ink, 700);
    txt(ctx, `${Math.round(p * 100)}%`, bx + 12, by + 50, 19, c, 700);
    txt(ctx, ['uptime', 'yield', 'on-time', 'csat'][i], bx + 12, by + 63, 7, T.dim, 600);
    if (i < 3) {
      const ax = bx + bw + 4;
      ctx.strokeStyle = hexA(T.acc, 0.8); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(ax, by + 36); ctx.lineTo(ax + 19, by + 36); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ax + 19, by + 36); ctx.lineTo(ax + 13, by + 32); ctx.lineTo(ax + 13, by + 40); ctx.closePath(); ctx.fillStyle = hexA(T.acc, 0.8); ctx.fill();
    }
  });
  const yy = y + 158;
  panel(ctx, T, x, yy, 592, 84);
  txt(ctx, 'RESOURCE UTILISATION', x + 14, yy + 20, 8.5, T.dim, 700);
  [['CAPACITY', 0.76, T.acc], ['INVENTORY', 0.58, T.green], ['COST / UNIT', 0.36, T.amber], ['ON-TIME', 0.93, T.green]].forEach(([l, p, c], i) => {
    const bx = x + 14 + i * 146;
    txt(ctx, l, bx, yy + 42, 7.5, T.dim, 700);
    txt(ctx, `${Math.round(p * 100)}%`, bx + 118, yy + 43, 10, T.ink, 700, 'right');
    rr(ctx, bx, yy + 50, 118, 4, 2); ctx.fillStyle = T.panel2; ctx.fill();
    rr(ctx, bx, yy + 50, 118 * p, 4, 2); ctx.fillStyle = c; ctx.fill();
  });
}

/* ---------------- Router ---------------- */
/* Every screen is now drawn from the room's live state by src/live-boards.js.
   The older static templates above stay as reference for the panel geometry
   but no longer feed the boards. */
function drawItem(item, time = 0, live = null) {
  const data = live || item.liveData || null;
  if (data) {
    if (data.sig && item._lastSig && data.sig !== item._lastSig) item.flash = 1;
    if (data.sig) item._lastSig = data.sig;
    item.liveData = data;
  }
  drawLiveBoard(item.ctx, item, data, time);
  item.lastDrawnAt = Date.now();
}

export class ScreenManager {
  constructor() {
    this.items = []; this.byId = new Map(); this.acc = 0; this.cursor = 0;
    this.liveProvider = null;
  }

  setLiveProvider(fn) { this.liveProvider = typeof fn === 'function' ? fn : null; }
  liveFor(item) {
    if (!this.liveProvider || !item) return null;
    try { return this.liveProvider(item.spec || {}, item) || null; } catch (e) { return null; }
  }
  redraw(id, time = 0) {
    const it = this.byId.get(id); if (!it) return false;
    drawItem(it, time + it.phase, this.liveFor(it));
    return true;
  }
  itemForId(id) { return this.byId.get(id) || null; }
  snapshot() {
    return this.items.map((it) => ({
      id: it.id, kind: it.spec && it.spec.kind, title: it.spec && it.spec.title,
      roomId: it.spec && it.spec.roomId || null, world: !!(it.spec && it.spec.world),
      identityId: it.spec && it.spec.identityId || null, active: it.active, variant: it.variant,
      live: !!(it.liveData && it.liveData.ready), drawnAt: it.lastDrawnAt || null
    }));
  }

  create(spec) {
    const id = 'screen-' + (NEXT_ID++);
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8; texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    const cleanSpec = Object.assign({ accent: '#f09a63', style: 'dark', title: 'Dashboard' }, spec, { screenId: id });
    const item = { id, canvas, ctx, texture, spec: cleanSpec, variant: 0, flash: 0, active: false, phase: Math.random() * 5, liveData: null, lastDrawnAt: null };
    this.items.push(item); this.byId.set(id, item);
    drawItem(item, 0, this.liveFor(item));
    return item;
  }

  setActive(list) {
    const keep = new Set(list || []);
    for (const it of this.items) it.active = keep.has(it);
    // prune inactive screens from earlier layouts
    const removed = this.items.filter(it => !it.active);
    for (const it of removed) { try { it.texture.dispose(); } catch (e) { /* noop */ } }
    this.items = this.items.filter(it => it.active);
    this.byId.clear(); for (const it of this.items) this.byId.set(it.id, it);
    this.cursor = 0;
  }

  update(time, dt) {
    this.acc += dt;
    if (this.acc < 0.2) return;
    this.acc = 0;
    for (const it of this.items) if (it.flash > 0) it.flash = Math.max(0, it.flash - 0.3);
    const n = this.items.length; if (!n) return;
    const count = Math.min(3, n);
    for (let k = 0; k < count; k++) {
      const it = this.items[this.cursor % n]; this.cursor++;
      if (it.active) drawItem(it, time + it.phase, this.liveFor(it));
    }
  }

  cycle(id) {
    const it = this.byId.get(id); if (!it) return false;
    it.variant = (it.variant + 1) % 4; it.flash = 1;
    drawItem(it, 0, this.liveFor(it));
    return true;
  }
}
