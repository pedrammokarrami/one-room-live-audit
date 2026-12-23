import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/* =========================================================
   TEST ENVIRONMENT — a real, lit studio stage

   A compact 9 x 7 m digital-human lab: polished concrete floor, walnut
   slat wall, gradient cyclorama with a backlit sign, a working desk with a
   live canvas monitor and a 0.495 m seat, a lounge corner, dust motes and a
   three-point lighting rig. No external textures are needed.
   ========================================================= */

export const HERO_MARK = { x: 0.15, z: 0.45, ry: 0 };
export const SEAT = { x: -1.62, z: -0.08, y: 0.495, ry: 0 };

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function floorTexture() {
  return canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#171a1e'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      const g = 16 + Math.random() * 26;
      ctx.fillStyle = `rgba(${g},${g + 2},${g + 5},${0.06 + Math.random() * 0.1})`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2);
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.28)'; ctx.lineWidth = 2;
    for (let i = 0; i <= 2; i++) { const p = i * w / 2; ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, h); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(w, p); ctx.stroke(); }
  });
}

function backdropTexture() {
  return canvasTexture(1024, 512, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#0b1017'); g.addColorStop(0.48, '#121a24'); g.addColorStop(1, '#1b1718');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    const warm = ctx.createRadialGradient(w * 0.72, h * 0.85, 20, w * 0.72, h * 0.85, w * 0.55);
    warm.addColorStop(0, 'rgba(255,150,92,0.22)'); warm.addColorStop(0.45, 'rgba(255,120,70,0.07)'); warm.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = warm; ctx.fillRect(0, 0, w, h);
    const cool = ctx.createRadialGradient(w * 0.22, h * 0.25, 10, w * 0.22, h * 0.25, w * 0.45);
    cool.addColorStop(0, 'rgba(86,160,220,0.16)'); cool.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = cool; ctx.fillRect(0, 0, w, h);
    const v = ctx.createRadialGradient(w / 2, h / 2, h * 0.25, w / 2, h / 2, w * 0.7);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = v; ctx.fillRect(0, 0, w, h);
  });
}

function signTexture() {
  return canvasTexture(1024, 192, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(236,225,208,0.9)';
    ctx.font = '600 74px Georgia, "Times New Roman", serif';
    ctx.textBaseline = 'middle';
    ctx.fillText('NOOR', 20, 86);
    ctx.fillStyle = 'rgba(236,225,208,0.55)';
    ctx.font = '500 25px Helvetica, Arial, sans-serif';
    ctx.fillText('D I G I T A L   H U M A N   L A B', 260, 94);
    ctx.strokeStyle = 'rgba(236,225,208,0.28)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(22, 150); ctx.lineTo(w - 20, 150); ctx.stroke();
  });
}

function blobTexture() {
  return canvasTexture(256, 256, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(0.55, 'rgba(0,0,0,0.22)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  });
}

export function createStage(scene, renderer, opts = {}) {
  const root = new THREE.Group(); root.name = 'MetaHumanStage';
  scene.add(root);
  scene.background = new THREE.Color('#07090d');
  scene.fog = new THREE.FogExp2('#080b10', 0.028);

  /* Interior light probe: neutral studio reflections for PBR materials. */
  let envTex = null;
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();
  } catch (e) { console.warn('[METAHUMAN] RoomEnvironment unavailable', e); }

  const std = (o) => new THREE.MeshStandardMaterial(o);
  const addBox = (w, h, d, mat, x, y, z, ry = 0, cast = false, recv = true) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = cast; m.receiveShadow = recv; root.add(m); return m;
  };
  const addCyl = (rt, rb, h, mat, x, y, z, seg = 24, cast = true) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
    m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = true; root.add(m); return m;
  };

  /* ---------- floor & hero mark ---------- */
  const floorTex = floorTexture(); floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping; floorTex.repeat.set(4, 3);
  const floorMat = std({ map: floorTex, color: 0x9aa0a6, roughness: 0.3, metalness: 0.18, envMapIntensity: 0.7 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(18, 14), floorMat);
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, 0.9); floor.receiveShadow = true; root.add(floor);

  const riser = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.22, 0.025, 72), std({ color: 0x1b1e22, roughness: 0.62, metalness: 0.2 }));
  riser.position.set(HERO_MARK.x, 0.0005, HERO_MARK.z); riser.receiveShadow = true; riser.castShadow = true; root.add(riser);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x7fe3d2, transparent: true, opacity: 0.42, side: THREE.DoubleSide });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 0.92, 96), ringMat);
  ring.rotation.x = -Math.PI / 2; ring.position.set(HERO_MARK.x, 0.014, HERO_MARK.z); root.add(ring);
  const ring2 = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.056, 96), new THREE.MeshBasicMaterial({ color: 0xf7c38f, transparent: true, opacity: 0.28, side: THREE.DoubleSide }));
  ring2.rotation.x = -Math.PI / 2; ring2.position.set(HERO_MARK.x, 0.014, HERO_MARK.z); root.add(ring2);

  /* Soft contact shadow that follows the hero (shadow maps add the real one). */
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 1.25), new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, opacity: 0.75 }));
  blob.rotation.x = -Math.PI / 2; blob.position.set(HERO_MARK.x, 0.016, HERO_MARK.z); blob.renderOrder = 2; root.add(blob);

  /* ---------- back wall, cyclorama, slats, sign ---------- */
  const back = new THREE.Mesh(new THREE.PlaneGeometry(14, 6), new THREE.MeshBasicMaterial({ map: backdropTexture(), fog: false }));
  back.position.set(0, 2.8, -3.35); root.add(back);
  const wallDepth = addBox(15, 0.12, 0.5, std({ color: 0x0c0f13, roughness: 0.9 }), 0, 0.06, -3.3, 0, false, true);

  const slatMat = std({ color: 0x4d3525, roughness: 0.52, metalness: 0.05 });
  const slatGeo = new THREE.BoxGeometry(0.085, 3.6, 0.13);
  const slatCount = 15;
  const slats = new THREE.InstancedMesh(slatGeo, slatMat, slatCount);
  slats.castShadow = true; slats.receiveShadow = true;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < slatCount; i++) {
    dummy.position.set(-4.25 + i * 0.13, 1.92, -3.22);
    dummy.updateMatrix(); slats.setMatrixAt(i, dummy.matrix);
  }
  slats.instanceMatrix.needsUpdate = true; root.add(slats);
  addBox(2.05, 0.07, 0.2, std({ color: 0x121417, roughness: 0.5, metalness: 0.5 }), -3.35, 3.78, -3.2, 0, false, false);
  const cove = addBox(1.92, 0.035, 0.05, new THREE.MeshBasicMaterial({ color: 0xffc592, fog: false }), -3.35, 3.72, -3.12, 0, false, false);
  cove.material.toneMapped = false;

  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.394), new THREE.MeshBasicMaterial({ map: signTexture(), transparent: true, opacity: 0.9, fog: false }));
  sign.position.set(1.65, 2.58, -3.29); root.add(sign);
  addBox(1.95, 0.02, 0.06, new THREE.MeshBasicMaterial({ color: 0x7fe3d2, transparent: true, opacity: 0.35, fog: false }), 1.65, 2.34, -3.27, 0, false, false);

  /* Vertical LED bars framing the stage (cool back rim). */
  const ledMat = new THREE.MeshBasicMaterial({ color: 0x9ccfff, fog: false });
  ledMat.toneMapped = false;
  addBox(0.035, 2.9, 0.035, ledMat, -4.35, 1.6, -3.05, 0, false, false);
  addBox(0.035, 2.9, 0.035, ledMat, 4.25, 1.6, -3.05, 0, false, false);

  /* ---------- desk, chair and live monitor (left) ---------- */
  const deskMat = std({ color: 0x3b2a1f, roughness: 0.48, metalness: 0.08 });
  const metalMat = std({ color: 0x14161a, roughness: 0.36, metalness: 0.78 });
  const deskX = SEAT.x, deskZ = SEAT.z + 0.85;
  addBox(1.55, 0.045, 0.72, deskMat, deskX, 0.765, deskZ, 0, true, true);
  addBox(0.055, 0.74, 0.62, metalMat, deskX - 0.7, 0.37, deskZ, 0, true, true);
  addBox(0.055, 0.74, 0.62, metalMat, deskX + 0.7, 0.37, deskZ, 0, true, true);
  addBox(1.3, 0.03, 0.04, metalMat, deskX, 0.24, deskZ - 0.27, 0, false, true);

  const monW = 0.66, monH = 0.39;
  const monitor = new THREE.Group(); monitor.position.set(deskX - 0.4, 1.06, deskZ + 0.21); monitor.rotation.y = Math.PI - 0.24; root.add(monitor);
  const bezel = new THREE.Mesh(new THREE.BoxGeometry(monW + 0.035, monH + 0.035, 0.025), metalMat); bezel.castShadow = true; monitor.add(bezel);
  const monitorCanvas = document.createElement('canvas'); monitorCanvas.width = 640; monitorCanvas.height = 380;
  const monitorTex = new THREE.CanvasTexture(monitorCanvas); monitorTex.colorSpace = THREE.SRGBColorSpace;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(monW, monH), new THREE.MeshBasicMaterial({ map: monitorTex, fog: false }));
  screen.material.toneMapped = false; screen.position.z = 0.0135; monitor.add(screen);
  const neck = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.25, 0.04), metalMat); neck.position.set(0, -0.29, -0.02); monitor.add(neck);
  const foot = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.02, 0.2), metalMat); foot.position.set(0, -0.405, -0.03); monitor.add(foot);

  addBox(0.42, 0.018, 0.14, std({ color: 0x1c1f24, roughness: 0.5, metalness: 0.3 }), deskX + 0.12, 0.798, deskZ - 0.12, -0.06, false, true);
  addCyl(0.04, 0.035, 0.095, std({ color: 0xddd6ca, roughness: 0.35 }), deskX + 0.55, 0.835, deskZ + 0.1, 18);
  addCyl(0.034, 0.034, 0.012, std({ color: 0x2a2a2a, roughness: 0.7 }), deskX + 0.55, 0.888, deskZ + 0.1, 18);
  addBox(0.22, 0.03, 0.16, std({ color: 0x2a211b, roughness: 0.7 }), deskX - 0.52, 0.803, deskZ - 0.14, 0.18, true, true);

  /* Chair: seat top exactly 0.495 m, matching the Rocketbox seat clips. */
  const fabricMat = std({ color: 0x242a31, roughness: 0.86 });
  addBox(0.48, 0.08, 0.46, fabricMat, SEAT.x, SEAT.y - 0.04, SEAT.z, 0, true, true);
  addBox(0.45, 0.5, 0.065, fabricMat, SEAT.x, 0.79, SEAT.z - 0.225, -0.05, true, true);
  addCyl(0.028, 0.028, 0.36, metalMat, SEAT.x, 0.26, SEAT.z, 14);
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * Math.PI * 2 + 0.3;
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.03, 0.36), metalMat);
    leg.position.set(SEAT.x + Math.sin(a) * 0.17, 0.075, SEAT.z + Math.cos(a) * 0.17);
    leg.rotation.y = a; leg.castShadow = true; root.add(leg);
  }
  addBox(0.055, 0.03, 0.3, metalMat, SEAT.x - 0.27, 0.7, SEAT.z + 0.02, 0.12, true, true);
  addBox(0.055, 0.03, 0.3, metalMat, SEAT.x + 0.27, 0.7, SEAT.z + 0.02, -0.12, true, true);

  /* ---------- lounge corner (right) ---------- */
  const plantMat = std({ color: 0x25402c, roughness: 0.8 });
  const potMat = std({ color: 0x2c2d31, roughness: 0.75 });
  addCyl(0.22, 0.17, 0.42, potMat, 2.75, 0.21, -1.7, 28);
  const leafGeo = new THREE.SphereGeometry(0.13, 10, 8); leafGeo.scale(0.48, 1.7, 0.16);
  for (let i = 0; i < 11; i++) {
    const a = i * 2.399 + 0.4; const h = 0.72 + (i % 4) * 0.22;
    const leaf = new THREE.Mesh(leafGeo, plantMat);
    leaf.position.set(2.75 + Math.cos(a) * 0.18, h, -1.7 + Math.sin(a) * 0.18);
    leaf.rotation.set(Math.sin(a) * 0.65, a, Math.cos(a) * 0.45); leaf.castShadow = true; root.add(leaf);
    const stem = addCyl(0.008, 0.01, h - 0.35, plantMat, 2.75 + Math.cos(a) * 0.07, 0.42 + (h - 0.42) / 2, -1.7 + Math.sin(a) * 0.07, 6, false);
    stem.rotation.z = Math.cos(a) * 0.15; stem.rotation.x = -Math.sin(a) * 0.15;
  }
  /* Floor lamp with a warm practical. */
  addCyl(0.2, 0.22, 0.03, metalMat, 3.35, 0.015, 0.15, 32, false);
  addCyl(0.016, 0.016, 1.72, metalMat, 3.35, 0.87, 0.15, 12, true);
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.24, 0.28, 32, 1, true), new THREE.MeshStandardMaterial({ color: 0xd8c5ae, roughness: 0.8, side: THREE.DoubleSide, emissive: 0xffb070, emissiveIntensity: 0.5 }));
  shade.position.set(3.35, 1.78, 0.15); root.add(shade);
  const lampBulb = new THREE.PointLight(0xffb070, 4.2, 5.5, 2); lampBulb.position.set(3.35, 1.72, 0.15); root.add(lampBulb);

  /* Low credenza + books on the right rear. */
  addBox(1.55, 0.52, 0.42, std({ color: 0x1a1c20, roughness: 0.55, metalness: 0.25 }), 2.55, 0.26, -2.62, -0.08, true, true);
  const bookCols = [0x7a5a48, 0x38505c, 0x5c4a62, 0x746b4b, 0x3d4e41];
  for (let i = 0; i < 6; i++) {
    const b = addBox(0.035 + (i % 2) * 0.018, 0.2 + (i % 3) * 0.025, 0.17, std({ color: bookCols[i % bookCols.length], roughness: 0.85 }), 2.12 + i * 0.068, 0.63 + (i % 3) * 0.012, -2.57, 0.08, true, true);
    b.rotation.z = i === 3 ? -0.12 : 0;
  }

  /* ---------- dust motes ---------- */
  const dustCount = 220;
  const dustGeo = new THREE.BufferGeometry();
  const dustPos = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustPos[i * 3] = (Math.random() - 0.5) * 7.5;
    dustPos[i * 3 + 1] = 0.25 + Math.random() * 3.3;
    dustPos[i * 3 + 2] = -2.8 + Math.random() * 5.2;
  }
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({ color: 0xffdcc0, size: 0.016, transparent: true, opacity: 0.32, depthWrite: false, blending: THREE.AdditiveBlending });
  const dust = new THREE.Points(dustGeo, dustMat); root.add(dust);

  /* ---------- lighting rig ---------- */
  const hemi = new THREE.HemisphereLight(0xcfe0ff, 0x2a1b12, 0.46); root.add(hemi);
  const key = new THREE.DirectionalLight(0xffe2c4, 1.95);
  key.position.set(2.6, 4.2, 4.4); key.target.position.set(0.1, 1.15, 0.3); root.add(key); root.add(key.target);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -4.5; key.shadow.camera.right = 4.5; key.shadow.camera.top = 4.5; key.shadow.camera.bottom = -2.5;
  key.shadow.camera.near = 0.5; key.shadow.camera.far = 14;
  key.shadow.bias = -0.00035; key.shadow.normalBias = 0.022; key.shadow.radius = 3;

  const fill = new THREE.DirectionalLight(0xa9c8ff, 0.62); fill.position.set(-3.8, 2.4, 2.8); fill.target.position.set(0, 1.2, 0.3); root.add(fill); root.add(fill.target);

  const rim = new THREE.SpotLight(0x86b9ff, 46, 12, 0.62, 0.85, 1.2);
  rim.position.set(-2.6, 3.2, -2.7); rim.target.position.set(0.1, 1.35, 0.3); root.add(rim); root.add(rim.target);

  const rimWarm = new THREE.SpotLight(0xffb277, 24, 9, 0.55, 0.9, 1.3);
  rimWarm.position.set(2.9, 2.8, -2.4); rimWarm.target.position.set(0.2, 1.2, 0.4); root.add(rimWarm); root.add(rimWarm.target);

  /* ---------- live monitor ---------- */
  let monT = 0;
  const monWaves = [0.55, 0.72, 0.61, 0.83, 0.77, 0.91];
  function drawMonitor(time) {
    const ctx = monitorCanvas.getContext('2d'); const w = 640, h = 380;
    ctx.fillStyle = '#0a1118'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(82,223,209,0.9)'; ctx.font = '600 18px ui-monospace, Menlo, monospace';
    ctx.fillText('NOOR / EVAL-OPS', 28, 38);
    ctx.fillStyle = 'rgba(232,238,244,0.92)'; ctx.font = '700 44px Helvetica, Arial, sans-serif';
    ctx.fillText('184', 28, 98); ctx.fillText('0.94', 230, 98);
    ctx.fillStyle = 'rgba(170,186,200,0.75)'; ctx.font = '500 15px Helvetica, Arial, sans-serif';
    ctx.fillText('EVAL TASKS', 28, 124); ctx.fillText('ALIGNMENT', 230, 124);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = 1;
    for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(28, 160 + i * 45); ctx.lineTo(w - 28, 160 + i * 45); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(125,227,210,0.95)'; ctx.lineWidth = 3; ctx.beginPath();
    for (let i = 0; i <= 44; i++) {
      const x = 28 + (w - 56) * i / 44;
      const y = 280 - (Math.sin(i * 0.42 + time * 0.9) * 16 + Math.sin(i * 0.17 - time * 0.4) * 12 + (monWaves[i % monWaves.length] - 0.6) * 90 + 44);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,188,132,0.95)';
    const barH = 14 + Math.abs(Math.sin(time * 0.7)) * 22;
    ctx.fillRect(w - 110, 44, 8, barH); ctx.fillRect(w - 96, 44, 8, barH * 0.6); ctx.fillRect(w - 82, 44, 8, barH * 1.3);
    monitorTex.needsUpdate = true;
  }
  drawMonitor(0);

  let dustOn = opts.dust !== false;
  let elapsed = 0;
  const dustBase = new Float32Array(dustPos);
  return {
    root, floor, ring, ring2, blob, key, fill, rim, rimWarm, hemi, lampBulb, dust, sign, monitor,
    floorMat, envTex,
    drawMonitor,
    update(dt, heroRoot) {
      elapsed += dt; monT += dt;
      if (monT > 0.4) { drawMonitor(elapsed); monT = 0; }
      if (dustOn) {
        const arr = dustGeo.attributes.position.array;
        for (let i = 0; i < dustCount; i++) {
          arr[i * 3] = dustBase[i * 3] + Math.sin(elapsed * 0.12 + i) * 0.12;
          arr[i * 3 + 1] = dustBase[i * 3 + 1] + Math.sin(elapsed * 0.18 + i * 1.7) * 0.08;
        }
        dustGeo.attributes.position.needsUpdate = true;
        dust.rotation.y = Math.sin(elapsed * 0.03) * 0.03;
      }
      if (heroRoot) {
        blob.position.x = heroRoot.position.x; blob.position.z = heroRoot.position.z;
        const seated = heroRoot.userData.seated || false;
        blob.scale.setScalar(seated ? 0.92 : 1);
      }
      ring.material.opacity = 0.32 + Math.sin(elapsed * 1.3) * 0.08;
      ring2.material.opacity = 0.2 + Math.sin(elapsed * 1.3 + 1.6) * 0.06;
    },
    setShadowQuality(size) {
      const s = size === 2048 ? 2048 : 1024;
      if (key.shadow.mapSize.x === s) return;
      key.shadow.mapSize.set(s, s);
      if (key.shadow.map) { key.shadow.map.dispose(); key.shadow.map = null; }
    },
    setDust(on) { dustOn = !!on; dust.visible = dustOn; },
    dispose() {
      scene.environment = null;
      if (envTex) envTex.dispose();
      root.traverse((o) => {
        if (o.isMesh) {
          if (o.geometry) o.geometry.dispose();
          const ms = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of ms) {
            if (!m) continue;
            for (const k of Object.keys(m)) if (m[k] && m[k].isTexture) m[k].dispose();
            m.dispose();
          }
        }
      });
      if (dummy) { /* keep closure reference */ }
      void wallDepth;
    }
  };
}
