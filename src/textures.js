import * as THREE from 'three';

let ANISOTROPY = 8;
let TEXTURE_RENDERER = null;
export function setTextureAnisotropy(v) { ANISOTROPY = Math.min(16, Math.max(1, v || 8)); }
export function setTextureRenderer(renderer) { TEXTURE_RENDERER = renderer || null; }
// Upload a freshly-authored CanvasTexture immediately. Mobile Safari may discard the
// backing store of a long-lived canvas under memory pressure before its first render.
function uploadNow(tex) {
  if (!tex || !TEXTURE_RENDERER) return tex;
  try { TEXTURE_RENDERER.initTexture(tex); } catch (e) { /* noop */ }
  return tex;
}
export function keepTexture(tex) { return uploadNow(tex); }

export function rng(seed = 1) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export function addNoise(ctx, w, h, amount = 10, seed = 3, alpha = 0.06) {
  const r = rng(seed);
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * amount;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
  }
  ctx.putImageData(img, 0, 0);
  if (alpha > 0) {
    ctx.save(); ctx.globalAlpha = alpha; ctx.fillStyle = '#000';
    for (let i = 0; i < 200; i++) ctx.fillRect(r() * w, r() * h, 1, 1);
    ctx.restore();
  }
}

export function finishTexture(canvas, { repeat = [1, 1], srgb = true, rotation = 0 } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = ANISOTROPY;
  if (rotation) { tex.center.set(0.5, 0.5); tex.rotation = rotation; }
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return uploadNow(tex);
}

export function makeNormalFromCanvas(canvas, strength = 1.5, repeat = [1, 1], rotation = 0) {
  const w = Math.min(canvas.width, 1024), h = Math.min(canvas.height, 1024);
  const src = makeCanvas(w, h); src.getContext('2d').drawImage(canvas, 0, 0, w, h);
  const sctx = src.getContext('2d');
  const sd = sctx.getImageData(0, 0, w, h).data;
  const out = makeCanvas(w, h); const octx = out.getContext('2d');
  const od = octx.createImageData(w, h);
  const lum = (x, y) => {
    x = (x + w) % w; y = (y + h) % h;
    const i = (y * w + x) * 4;
    return (sd[i] * 0.3 + sd[i + 1] * 0.59 + sd[i + 2] * 0.11) / 255;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (lum(x + 1, y) - lum(x - 1, y)) * strength;
      const dy = (lum(x, y + 1) - lum(x, y - 1)) * strength;
      let nx = -dx, ny = -dy, nz = 1;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      const i = (y * w + x) * 4;
      od.data[i] = (nx * 0.5 + 0.5) * 255;
      od.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      od.data[i + 2] = (nz * 0.5 + 0.5) * 255;
      od.data[i + 3] = 255;
    }
  }
  octx.putImageData(od, 0, 0);
  return finishTexture(out, { repeat, srgb: false, rotation });
}

function rotateCanvas(src) {
  const c = makeCanvas(src.height, src.width);
  const ctx = c.getContext('2d');
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}

/* ---------------- Wood ---------------- */
export function woodTexture({
  light = '#c79a68', mid = '#a97646', dark = '#6e492b', planks = 12,
  repeat = [1, 1], rotation = 0, seed = 1, vertical = false, size = 1024, jointed = true
} = {}) {
  const W = size, H = size;
  const c = makeCanvas(W, H); const ctx = c.getContext('2d'); const r = rng(seed);
  ctx.fillStyle = mid; ctx.fillRect(0, 0, W, H);
  const ph = H / planks;
  for (let p = 0; p < planks; p++) {
    const y = p * ph;
    const shade = (r() - 0.5) * 0.3;
    const base = new THREE.Color(mid).lerp(new THREE.Color(r() > 0.5 ? light : dark), Math.abs(shade) + 0.08);
    ctx.fillStyle = '#' + base.getHexString();
    ctx.fillRect(0, y, W, ph + 0.5);
    ctx.save();
    ctx.beginPath(); ctx.rect(0, y, W, ph); ctx.clip();
    // broad tonal bands
    for (let b = 0; b < 5; b++) {
      const by = y + r() * ph;
      const grd = ctx.createLinearGradient(0, by - ph * 0.3, 0, by + ph * 0.3);
      grd.addColorStop(0, 'rgba(0,0,0,0)');
      grd.addColorStop(0.5, r() > 0.5 ? 'rgba(255,235,210,0.10)' : 'rgba(35,18,8,0.12)');
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grd; ctx.fillRect(0, by - ph * 0.35, W, ph * 0.7);
    }
    // fine grain
    const lines = Math.floor(ph * 0.55);
    for (let g = 0; g < lines; g++) {
      const gy = y + 2 + r() * (ph - 4);
      ctx.strokeStyle = r() > 0.55 ? 'rgba(45,25,12,0.16)' : 'rgba(255,232,205,0.10)';
      ctx.lineWidth = 0.6 + r() * 1.2;
      ctx.beginPath();
      const amp = 1 + r() * 3.5;
      const freq = 0.004 + r() * 0.008;
      const phase = r() * 10;
      ctx.moveTo(0, gy);
      for (let x = 0; x <= W; x += 24) ctx.lineTo(x, gy + Math.sin(x * freq + phase) * amp + (r() - 0.5) * 1.4);
      ctx.stroke();
    }
    // knots
    if (r() < 0.22) {
      const kx = r() * W, ky = y + ph * (0.25 + r() * 0.5);
      for (let k = 5; k > 0; k--) {
        ctx.strokeStyle = `rgba(50,28,12,${0.05 + k * 0.022})`; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.ellipse(kx, ky, k * ph * 0.045, k * ph * 0.022, 0, 0, Math.PI * 2); ctx.stroke();
      }
    }
    // butt joint
    if (jointed) {
      const jx = (0.2 + r() * 0.6) * W;
      ctx.fillStyle = 'rgba(30,16,8,0.45)'; ctx.fillRect(jx, y, 1.4, ph);
      ctx.fillStyle = 'rgba(255,240,220,0.12)'; ctx.fillRect(jx + 1.4, y, 1, ph);
    }
    // shadowed tongue-and-groove edges
    const eg = ctx.createLinearGradient(0, y, 0, y + 7);
    eg.addColorStop(0, 'rgba(18,10,6,0.55)'); eg.addColorStop(1, 'rgba(18,10,6,0)');
    ctx.fillStyle = eg; ctx.fillRect(0, y, W, 7);
    const eg2 = ctx.createLinearGradient(0, y + ph - 5, 0, y + ph);
    eg2.addColorStop(0, 'rgba(255,235,210,0)'); eg2.addColorStop(1, 'rgba(20,12,8,0.3)');
    ctx.fillStyle = eg2; ctx.fillRect(0, y + ph - 5, W, 5);
    ctx.restore();
    ctx.fillStyle = 'rgba(18,10,6,0.66)'; ctx.fillRect(0, y, W, 1.3);
  }
  addNoise(ctx, W, H, 9, seed + 7, 0.03);
  let finalCanvas = c;
  if (vertical) finalCanvas = rotateCanvas(c);
  return {
    canvas: finalCanvas,
    map: finishTexture(finalCanvas, { repeat, rotation }),
    normal: makeNormalFromCanvas(finalCanvas, 1.2, repeat, rotation)
  };
}

/* ---------------- Stone / plaster / concrete ---------------- */
export function stoneTexture({
  base = '#8d8d88', light = '#aaa9a2', dark = '#5b5b58', vein = '#6a6a66',
  style = 'concrete', repeat = [1, 1], rotation = 0, seed = 2, size = 1024
} = {}) {
  const W = size, H = size;
  const c = makeCanvas(W, H); const ctx = c.getContext('2d'); const r = rng(seed);
  ctx.fillStyle = base; ctx.fillRect(0, 0, W, H);

  if (style === 'travertine') {
    // horizontal sedimentary bands
    for (let i = 0; i < 90; i++) {
      const y = r() * H; const bh = 2 + r() * 22;
      const col = new THREE.Color(r() > 0.5 ? light : dark);
      ctx.fillStyle = `rgba(${Math.round(col.r * 255)},${Math.round(col.g * 255)},${Math.round(col.b * 255)},${0.05 + r() * 0.14})`;
      ctx.fillRect(0, y, W, bh);
    }
    for (let i = 0; i < 260; i++) {
      const x = r() * W, y = r() * H, len = 12 + r() * 120;
      ctx.strokeStyle = `rgba(60,55,50,${0.05 + r() * 0.16})`;
      ctx.lineWidth = 0.7 + r() * 2.6;
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let s = 0; s < 6; s++) ctx.lineTo(x + len * ((s + 1) / 6) + (r() - 0.5) * 12, y + (r() - 0.5) * 9);
      ctx.stroke();
    }
    // pits
    for (let i = 0; i < 900; i++) {
      const x = r() * W, y = r() * H, rw = 0.8 + r() * 3.2, rh = 0.5 + r() * 1.5;
      ctx.fillStyle = `rgba(52,45,38,${0.08 + r() * 0.22})`;
      ctx.beginPath(); ctx.ellipse(x, y, rw, rh, 0, 0, Math.PI * 2); ctx.fill();
    }
  } else if (style === 'marble') {
    // dramatic marble veins
    for (let v = 0; v < 14; v++) {
      let x = r() * W, y = -20;
      let len = 0;
      while (y < H + 20 && len < 600) {
        const ang = (r() - 0.5) * 1.2 + (v % 2 ? 0.6 : -0.4);
        ctx.strokeStyle = r() > 0.45 ? vein : light;
        ctx.globalAlpha = 0.08 + r() * 0.32;
        ctx.lineWidth = 0.6 + r() * 4.2;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(ang) * 60, y + 24 + r() * 34); ctx.stroke();
        x += Math.cos(ang) * 56 + (r() - 0.5) * 40; y += 24 + r() * 34; len += 60;
      }
    }
    ctx.globalAlpha = 1;
    for (let i = 0; i < 24; i++) {
      const x = r() * W, y = r() * H;
      const grd = ctx.createRadialGradient(x, y, 0, x, y, 100 + r() * 240);
      grd.addColorStop(0, r() > 0.5 ? 'rgba(255,255,255,0.10)' : 'rgba(30,32,36,0.12)');
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grd; ctx.fillRect(0, 0, W, H);
    }
  } else if (style === 'plaster') {
    for (let i = 0; i < 80; i++) {
      const x = r() * W, y = r() * H, rad = 60 + r() * 200;
      const grd = ctx.createRadialGradient(x, y, 0, x, y, rad);
      grd.addColorStop(0, r() > 0.5 ? 'rgba(255,250,240,0.10)' : 'rgba(70,65,58,0.07)');
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grd; ctx.fillRect(0, 0, W, H);
    }
    ctx.strokeStyle = 'rgba(100,94,86,0.09)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(W * 0.7, 0); ctx.lineTo(W * 0.71, H); ctx.stroke();
  } else {
    // concrete / limestone clouds
    for (let i = 0; i < 130; i++) {
      const x = r() * W, y = r() * H, rad = 30 + r() * 190;
      const grd = ctx.createRadialGradient(x, y, 0, x, y, rad);
      const col = r() > 0.5 ? light : dark;
      grd.addColorStop(0, col + ''); grd.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 0.045 + r() * 0.08;
      ctx.fillStyle = grd; ctx.fillRect(0, 0, W, H);
    }
    ctx.globalAlpha = 1;
    for (let i = 0; i < 1400; i++) {
      const x = r() * W, y = r() * H, s = 0.5 + r() * 2.6;
      ctx.fillStyle = r() > 0.5 ? `rgba(255,255,255,${0.03 + r() * 0.09})` : `rgba(20,20,20,${0.03 + r() * 0.11})`;
      ctx.beginPath(); ctx.arc(x, y, s, 0, Math.PI * 2); ctx.fill();
    }
    // hairline cracks
    for (let v = 0; v < 4; v++) {
      let x = r() * W, y = r() * H * 0.4;
      ctx.strokeStyle = 'rgba(40,40,38,0.16)'; ctx.lineWidth = 0.7;
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let s = 0; s < 18; s++) { x += (r() - 0.35) * 22; y += 8 + r() * 16; ctx.lineTo(x, y); }
      ctx.stroke();
    }
  }
  addNoise(ctx, W, H, style === 'plaster' ? 7 : 12, seed + 11, 0.025);
  return {
    canvas: c,
    map: finishTexture(c, { repeat, rotation }),
    normal: makeNormalFromCanvas(c, style === 'plaster' ? 0.85 : 1.15, repeat, rotation)
  };
}

/* ---------------- Fabric / leather bump ---------------- */
export function weaveTexture({ base = '#8a8a8a', seed = 5, repeat = [6, 6], size = 512, type = 'fabric' } = {}) {
  const W = size, H = size; const c = makeCanvas(W, H); const ctx = c.getContext('2d'); const r = rng(seed);
  ctx.fillStyle = base; ctx.fillRect(0, 0, W, H);
  if (type === 'fabric') {
    const step = 4;
    for (let y = 0; y < H; y += step) {
      for (let x = 0; x < W; x += step) {
        const on = ((x / step) + (y / step)) % 2 === 0;
        ctx.fillStyle = on ? 'rgba(255,255,255,0.13)' : 'rgba(0,0,0,0.17)';
        ctx.fillRect(x, y, step, step);
        ctx.fillStyle = on ? 'rgba(0,0,0,0.10)' : 'rgba(255,255,255,0.07)';
        ctx.fillRect(x, y, step, 1.2);
      }
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = 1;
    for (let x = 0; x < W; x += 16) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  } else {
    // leather grain: cells of varying size
    for (let i = 0; i < 5200; i++) {
      const x = r() * W, y = r() * H, rad = 2 + r() * 7;
      ctx.strokeStyle = r() > 0.5 ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.16)';
      ctx.lineWidth = 0.6 + r() * 1.1;
      ctx.beginPath();
      ctx.ellipse(x, y, rad, rad * (0.5 + r() * 0.6), r() * 3.14, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let i = 0; i < 80; i++) {
      const x = r() * W, y = r() * H, rad = 20 + r() * 80;
      const grd = ctx.createRadialGradient(x, y, 0, x, y, rad);
      grd.addColorStop(0, r() > 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.09)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grd; ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
  }
  addNoise(ctx, W, H, 8, seed + 2, 0);
  return { canvas: c, normal: makeNormalFromCanvas(c, type === 'fabric' ? 0.65 : 1.0, repeat) };
}

/* ---------------- Rug ---------------- */
export function rugTexture(colors = ['#cdbba3', '#3b3a36', '#b78a5e'], seed = 1, style = 'bands') {
  const W = 1024, H = 768; const c = makeCanvas(W, H); const ctx = c.getContext('2d'); const r = rng(seed);
  ctx.fillStyle = colors[0]; ctx.fillRect(0, 0, W, H);
  // subtle wool mottling
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.045)';
    ctx.fillRect(r() * W, r() * H, 2 + r() * 9, 1 + r() * 3);
  }
  if (style === 'organic') {
    ctx.strokeStyle = colors[1]; ctx.lineCap = 'round';
    for (let k = 0; k < 5; k++) {
      ctx.globalAlpha = 0.68; ctx.lineWidth = 26 + r() * 36;
      ctx.beginPath();
      ctx.moveTo(W * (0.08 + r() * 0.2), H * (0.2 + r() * 0.6));
      ctx.bezierCurveTo(W * 0.3, H * (r() - 0.1), W * 0.6, H * (0.2 + r() * 0.8), W * (0.82 + r() * 0.1), H * (0.2 + r() * 0.6));
      ctx.stroke();
    }
    ctx.globalAlpha = 0.8; ctx.strokeStyle = colors[2]; ctx.lineWidth = 10;
    for (let k = 0; k < 3; k++) {
      ctx.beginPath(); ctx.arc(W * (0.2 + r() * 0.6), H * (0.2 + r() * 0.6), 50 + r() * 110, 0, Math.PI * 2); ctx.stroke();
    }
  } else if (style === 'check') {
    const cols = 12, rows = 9; const cw = W / cols, ch = H / rows;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      ctx.globalAlpha = ((x + y) % 2 === 0) ? 0.3 : 0.06;
      ctx.fillStyle = colors[1]; ctx.fillRect(x * cw, y * ch, cw, ch);
    }
    ctx.globalAlpha = 0.4; ctx.strokeStyle = colors[2]; ctx.lineWidth = 2;
    for (let x = 0; x <= W; x += cw) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 0; y <= H; y += ch) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  } else {
    // concentric border + bands
    const bands = 8;
    for (let i = 0; i < bands; i++) {
      const pad = 18 + i * 22;
      ctx.globalAlpha = 0.46 + (i % 2) * 0.32;
      ctx.strokeStyle = i % 2 ? colors[1] : colors[2];
      ctx.lineWidth = 7 + (i % 3) * 4;
      ctx.strokeRect(pad, pad, W - pad * 2, H - pad * 2);
    }
    ctx.globalAlpha = 0.38; ctx.fillStyle = colors[1];
    ctx.fillRect(W * 0.36, 0, W * 0.08, H); ctx.fillRect(W * 0.56, 0, W * 0.03, H);
    ctx.globalAlpha = 0.68; ctx.fillStyle = colors[2];
    ctx.fillRect(W * 0.47, H * 0.2, W * 0.06, H * 0.6);
  }
  ctx.globalAlpha = 1;
  // woven texture overlay
  for (let y = 0; y < H; y += 3) {
    ctx.fillStyle = y % 6 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.035)';
    ctx.fillRect(0, y, W, 1);
  }
  addNoise(ctx, W, H, 10, seed + 5, 0);
  const tex = finishTexture(c, { repeat: [1, 1] });
  return { canvas: c, map: tex, normal: makeNormalFromCanvas(c, 1.0, [1, 1]) };
}

/* ---------------- Moss wall ---------------- */
export function mossTexture(seed = 4) {
  const W = 768, H = 768; const c = makeCanvas(W, H); const ctx = c.getContext('2d'); const r = rng(seed);
  ctx.fillStyle = '#263a25'; ctx.fillRect(0, 0, W, H);
  const greens = ['#3f5c2f', '#4f6f38', '#6c8b4a', '#324a2b', '#7f9a57', '#2c4027', '#889b5d', '#576f3b'];
  for (let i = 0; i < 9000; i++) {
    const x = r() * W, y = r() * H, s = 2 + r() * 12;
    ctx.globalAlpha = 0.24 + r() * 0.5;
    ctx.fillStyle = greens[(r() * greens.length) | 0];
    ctx.beginPath();
    ctx.ellipse(x, y, s, s * (0.4 + r() * 0.6), r() * 6.28, 0, 6.28);
    ctx.fill();
  }
  for (let i = 0; i < 220; i++) {
    const x = r() * W, y = r() * H, rad = 30 + r() * 80;
    const grd = ctx.createRadialGradient(x, y, 0, x, y, rad);
    grd.addColorStop(0, r() > 0.4 ? 'rgba(145,170,95,0.16)' : 'rgba(10,20,10,0.24)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 1; ctx.fillStyle = grd; ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  ctx.globalAlpha = 1;
  return { map: finishTexture(c, { repeat: [1, 1] }), normal: makeNormalFromCanvas(c, 2.6, [1, 1]) };
}

/* ---------------- Abstract art ---------------- */
export function artTexture(seed = 1, palette = ['#1a2534', '#c98a54', '#e9d7bc', '#8d6b4f'], style = 0) {
  const W = 768, H = 1024; const c = makeCanvas(W, H); const ctx = c.getContext('2d'); const r = rng(seed);
  const grd = ctx.createLinearGradient(0, 0, W, H);
  grd.addColorStop(0, palette[0]); grd.addColorStop(1, palette[3]);
  ctx.fillStyle = grd; ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'source-over';
  if (style === 0) {
    // sweeping colour fields
    for (let i = 0; i < 6; i++) {
      const x = W * (0.15 + r() * 0.7), y = H * (0.15 + r() * 0.7), rad = 120 + r() * 300;
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
      const col = palette[1 + (i % 3)];
      g.addColorStop(0, hexA(col, 0.72)); g.addColorStop(1, hexA(col, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x, y, rad, rad * (0.5 + r() * 0.7), r() * 3.14, 0, 6.28); ctx.fill();
    }
    ctx.strokeStyle = hexA(palette[2], 0.6); ctx.lineWidth = 18;
    ctx.beginPath(); ctx.moveTo(W * 0.18, H * 0.68); ctx.bezierCurveTo(W * 0.34, H * 0.36, W * 0.68, H * 0.8, W * 0.84, H * 0.34); ctx.stroke();
    ctx.strokeStyle = hexA(palette[1], 0.5); ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(W * 0.1, H * 0.34); ctx.bezierCurveTo(W * 0.4, H * 0.58, W * 0.6, H * 0.2, W * 0.9, H * 0.6); ctx.stroke();
  } else {
    // architectural colour blocking
    ctx.fillStyle = hexA(palette[1], 0.9); ctx.fillRect(W * 0.12, H * 0.12, W * 0.46, H * 0.56);
    ctx.fillStyle = hexA(palette[2], 0.86); ctx.beginPath(); ctx.arc(W * 0.66, H * 0.33, W * 0.23, 0, 6.28); ctx.fill();
    ctx.fillStyle = hexA(palette[3], 0.82); ctx.fillRect(W * 0.38, H * 0.58, W * 0.5, H * 0.3);
    ctx.strokeStyle = hexA(palette[2], 0.7); ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(W * 0.5, H * 0.5, W * 0.36, 0.2, 2.5); ctx.stroke();
    ctx.fillStyle = hexA(palette[0], 0.8); ctx.fillRect(W * 0.58, H * 0.1, W * 0.06, H * 0.8);
  }
  // canvas grain + gold flecks
  for (let i = 0; i < 1600; i++) {
    ctx.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.045)';
    ctx.fillRect(r() * W, r() * H, 1 + r() * 10, 1 + r() * 3);
  }
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = `rgba(237,199,130,${0.15 + r() * 0.5})`;
    ctx.fillRect(r() * W, r() * H, 1 + r() * 3, 1 + r() * 1.5);
  }
  return finishTexture(c, { repeat: [1, 1] });
}

function hexA(hex, a) {
  const col = new THREE.Color(hex);
  return `rgba(${Math.round(col.r * 255)},${Math.round(col.g * 255)},${Math.round(col.b * 255)},${a})`;
}

/* ---------------- Brand sign ---------------- */
export function brandSignTexture() {
  const W = 1024, H = 256; const c = makeCanvas(W, H); const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f3e9d7';
  ctx.font = '500 112px "Cormorant Garamond", Georgia, "Times New Roman", serif';
  ctx.fillText('ONE ROOM', W / 2, 104);
  ctx.fillStyle = 'rgba(232, 199, 144, 0.92)';
  ctx.font = '600 21px Manrope, Arial, sans-serif';
  let label = 'INFINITE BUSINESS WORLDS';
  const spaced = label.split('').join('\u2009');
  ctx.fillText(spaced, W / 2, 198);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = ANISOTROPY; tex.needsUpdate = true;
  return uploadNow(tex);
}

/* ---------------- City window facade ---------------- */
export function cityWindowTexture(seed = 1, mood = 'warm') {
  const W = 256, H = 512; const c = makeCanvas(W, H); const ctx = c.getContext('2d'); const r = rng(seed);
  const base = mood === 'cool' ? '#101b2a' : '#141a23';
  ctx.fillStyle = base; ctx.fillRect(0, 0, W, H);
  const cols = 8, rows = 20;
  const cw = W / cols, ch = H / rows;
  const lit = mood === 'cool' ? ['#bfe4ff', '#8fc7f2', '#e7f5ff'] : ['#ffd18c', '#ffbe73', '#ffe3b3'];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const px = x * cw + 3.5, py = y * ch + 4;
      const w = cw - 7, h = ch - 8;
      const isLit = r() < 0.3;
      ctx.fillStyle = isLit ? lit[(r() * lit.length) | 0] : (mood === 'cool' ? '#1b3049' : '#252d38');
      ctx.globalAlpha = isLit ? 0.55 + r() * 0.45 : 0.75;
      ctx.fillRect(px, py, w, h);
      ctx.globalAlpha = 0.25; ctx.fillStyle = '#0a0d12';
      ctx.fillRect(px + w * 0.48, py, 1.2, h);
      ctx.globalAlpha = 1;
    }
  }
  // vertical mullions / bands
  ctx.fillStyle = 'rgba(6,10,15,0.55)';
  for (let x = 0; x < W; x += cw) ctx.fillRect(x - 1, 0, 2, H);
  ctx.fillStyle = 'rgba(200,215,230,0.045)';
  for (let y = 0; y < H; y += ch) ctx.fillRect(0, y, W, 1);
  const tex = finishTexture(c, { repeat: [1, 1] });
  return { map: tex, emissive: tex };
}

/* ---------------- Paper / sticky note ---------------- */
export function labelTexture(text, { bg = '#f3ead9', fg = '#25211c', w = 512, h = 256, font = '600 46px Manrope, Arial, sans-serif', sub = '' } = {}) {
  const c = makeCanvas(w, h); const ctx = c.getContext('2d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = font; ctx.fillText(text, w / 2, sub ? h * 0.42 : h * 0.5, w * 0.86);
  if (sub) { ctx.globalAlpha = 0.6; ctx.font = '600 20px Manrope, Arial, sans-serif'; ctx.fillText(sub, w / 2, h * 0.68); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = ANISOTROPY;
  return uploadNow(tex);
}
