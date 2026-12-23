import * as THREE from 'three';

export function installProps(K, mats, textures) {
  const { rackTexture, oscTexture } = textures;

  const placeGroup = (parent, x, y, z, ry = 0) => {
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; parent.add(g); return g;
  };
  const colIf = (o, hw, hd, ry = 0, px = 0, pz = 0) => {
    if (o.ctx && o.ctx.col && o.col !== false) o.ctx.col(px, pz, hw, hd, ry);
  };
  const backdropCache = new Map();

  /* ---------------- Robot arm ---------------- */
  K.robotArm = function (parent, o = {}) {
    const x = o.x || 0, z = o.z || 0, baseY = o.baseY || 0, ry = o.ry || 0, s = o.scale || 1;
    const g = placeGroup(parent, x, baseY, z, ry); g.scale.setScalar(s);
    const orange = K.safetyOrange, dark = mats.graphite, light = K.safetyLight;
    const accent = o.accent || '#4edccb';
    // base
    K.add(g, K.cyl(0.36, 0.4, 0.045, 32, dark), 0, 0.0225, 0);
    K.add(g, K.cyl(0.25, 0.31, 0.17, 32, orange), 0, 0.13, 0);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.295, 0.013, 8, 48), K.glowMat(accent)); ring.rotation.x = Math.PI / 2; ring.position.y = 0.22; g.add(ring);
    // bolts on base
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; K.add(g, K.cyl(0.022, 0.022, 0.02, 8, mats.chrome, false, false), Math.cos(a) * 0.33, 0.05, Math.sin(a) * 0.33); }
    // turret
    const turret = placeGroup(g, 0, 0.215, 0); turret.rotation.y = o.turretAngle ?? 0;
    K.add(turret, K.cyl(0.23, 0.26, 0.22, 28, orange), 0, 0.11, 0);
    K.add(turret, K.cyl(0.18, 0.2, 0.03, 24, dark), 0, 0.235, 0);
    // shoulder
    const shoulder = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.32, 24), dark); shoulder.rotation.z = Math.PI / 2; shoulder.position.set(0, 0.36, 0); shoulder.castShadow = true; turret.add(shoulder);
    for (const sx of [-1, 1]) K.add(turret, K.cyl(0.155, 0.155, 0.02, 24, mats.chrome, true, true), sx * 0.17, 0.36, 0, 0, 0, Math.PI / 2);
    // lower arm
    const lower = placeGroup(turret, 0, 0.36, 0); lower.rotation.z = o.shoulderAngle ?? 0.3;
    K.add(lower, K.rbox(0.2, 0.94, 0.22, 0.055, orange, true, true, 3), 0, 0.45, 0);
    K.add(lower, K.rbox(0.21, 0.38, 0.12, 0.03, light, true, true, 2), 0, 0.46, 0.09);
    K.add(lower, K.box(0.07, 0.62, 0.02, dark), 0, 0.46, -0.112);
    const elbowLed = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.009, 6, 28), K.glowMat(accent)); elbowLed.rotation.y = Math.PI / 2; elbowLed.position.set(0.115, 0.94, 0); lower.add(elbowLed);
    // elbow
    const elbow = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.3, 24), dark); elbow.rotation.z = Math.PI / 2; elbow.position.y = 0.94; elbow.castShadow = true; lower.add(elbow);
    for (const sx of [-1, 1]) K.add(lower, K.cyl(0.14, 0.14, 0.018, 24, orange), sx * 0.16, 0.94, 0, 0, 0, Math.PI / 2);
    // upper arm
    const upper = placeGroup(lower, 0, 0.94, 0); upper.rotation.z = o.elbowAngle ?? -1.15;
    K.add(upper, K.rbox(0.16, 0.76, 0.18, 0.05, orange, true, true, 3), 0, 0.38, 0);
    K.add(upper, K.rbox(0.11, 0.34, 0.19, 0.03, light, true, true, 2), 0, 0.38, 0.01);
    K.add(upper, K.box(0.055, 0.56, 0.3, dark), 0, 0.36, 0.01); // rear face plate
    const wrist = placeGroup(upper, 0, 0.76, 0); wrist.rotation.x = o.wristAngle ?? 0.45;
    const wJoint = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.24, 20), dark); wJoint.rotation.z = Math.PI / 2; wJoint.position.y = 0.02; wJoint.castShadow = true; wrist.add(wJoint);
    K.add(wrist, K.cyl(0.07, 0.075, 0.16, 20, mats.chrome), 0, 0.12, 0);
    K.add(wrist, K.rbox(0.22, 0.08, 0.15, 0.035, dark, true, true, 3), 0, 0.235, 0);
    K.add(wrist, K.box(0.11, 0.025, 0.1, K.glowMat(accent)), 0, 0.28, 0.02).castShadow = false;
    for (const sx of [-1, 1]) {
      const finger = K.add(wrist, K.rbox(0.034, 0.27, 0.06, 0.012, orange, true, true, 2), sx * 0.07, 0.42, 0, 0, 0, sx * 0.09);
      K.add(wrist, K.rbox(0.03, 0.06, 0.065, 0.01, dark), sx * 0.095, 0.555, 0);
    }
    K.add(wrist, K.sphere(0.035, mats.rubber, 12), 0, 0.2, 0.0);
    if (o.ctx && o.ctx.col && o.col) { /* arm on bench, no floor collider by default */ }
    if (o.interaction) g.userData.interaction = o.interaction;
    return g;
  };

  /* ---------------- Server rack ---------------- */
  K.serverRack = function (parent, o = {}) {
    const x = o.x || 0, z = o.z || 0, ry = o.ry || 0, accent = o.accent || '#4edccb';
    const g = placeGroup(parent, x, 0, z, ry);
    K.add(g, K.rbox(0.72, 2.15, 0.74, 0.025, mats.blackMetal, true, true, 3), 0, 1.075, 0);
    K.add(g, K.rbox(0.76, 0.05, 0.78, 0.02, mats.graphite, true, true), 0, 2.17, 0);
    const tex = rackTexture(accent);
    const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.85, roughness: 0.35, metalness: 0.3, envMapIntensity: 0.6 });
    const front = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 1.98), mat); front.position.set(0, 1.12, 0.376); g.add(front);
    // side vents & handles
    for (const s of [-1, 1]) {
      for (let i = 0; i < 8; i++) K.add(g, K.box(0.015, 0.02, 0.52, mats.graphite, false, false), s * 0.366, 0.35 + i * 0.24, 0);
      K.add(g, K.cyl(0.012, 0.012, 0.5, 8, mats.steel), s * 0.39, 1.35, 0.24);
    }
    // top cable tray
    for (let i = 0; i < 4; i++) {
      const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(-0.22 + i * 0.13, 2.18, -0.3), new THREE.Vector3(-0.15 + i * 0.1, 2.3 + i * 0.02, -0.1), new THREE.Vector3(-0.3 + i * 0.17, 2.26, 0.14), new THREE.Vector3(-0.3 + i * 0.17, 2.14, 0.18)]);
      const cable = new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.012, 6, false), mats.cable); cable.castShadow = false; g.add(cable);
    }
    const strip = K.add(g, K.box(0.018, 1.7, 0.02, K.glowMat(accent)), 0.335, 1.15, 0.378, 0, 0, 0, false); strip.castShadow = false;
    if (o.interaction) g.userData.interaction = o.interaction;
    colIf(o, 0.42, 0.43, ry, x, z);
    return g;
  };

  /* ---------------- Glass vitrine ---------------- */
  K.glassVitrine = function (parent, o = {}) {
    const x = o.x || 0, z = o.z || 0, ry = o.ry || 0, accent = o.accent || '#46d9d0';
    const g = placeGroup(parent, x, 0, z, ry);
    K.add(g, K.rbox(0.76, 0.84, 0.76, 0.035, mats.stoneDark, true, true, 3), 0, 0.42, 0);
    K.add(g, K.box(0.62, 0.5, 0.012, mats.brass, false, false), 0, 0.44, 0.387);
    K.add(g, K.rbox(0.84, 0.05, 0.84, 0.025, mats.marbleLight, true, true, 3), 0, 0.865, 0);
    K.add(g, K.rbox(0.68, 0.035, 0.68, 0.02, mats.marbleDark, true, true), 0, 0.907, 0);
    // vitrine glass — uses true refraction on profiles that can pay for it
    const glass = mats.glassFine;
    const gw = 0.62, gh = 0.72, gy = 0.925 + gh / 2;
    const pane = (w, h, px, py, pz, rx = 0, ry2 = 0) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), glass); m.position.set(px, py, pz); m.rotation.x = rx; m.rotation.y = ry2; m.renderOrder = 6; g.add(m); return m; };
    pane(gw, gh, 0, gy, gw / 2, 0, 0);
    pane(gw, gh, 0, gy, -gw / 2, 0, Math.PI);
    pane(gw, gh, gw / 2, gy, 0, 0, Math.PI / 2);
    pane(gw, gh, -gw / 2, gy, 0, 0, -Math.PI / 2);
    pane(gw, gw, 0, 0.925 + gh, 0, -Math.PI / 2, 0);
    // frame edges
    const edgeMat = mats.brass;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) K.add(g, K.box(0.018, gh, 0.018, edgeMat), sx * gw / 2, gy, sz * gw / 2);
    for (const sy of [0.925, 0.925 + gh]) for (const s of [-1, 1]) {
      K.add(g, K.box(gw + 0.018, 0.018, 0.018, edgeMat), 0, sy, s * gw / 2);
      K.add(g, K.box(0.018, 0.018, gw + 0.018, edgeMat), s * gw / 2, sy, 0);
    }
    K.add(g, K.rbox(0.68, 0.03, 0.68, 0.015, mats.blackMetal, true, true), 0, 0.94, 0);
    // inner artefact : photonic array
    const core = placeGroup(g, 0, 0.955, 0);
    K.add(core, K.cyl(0.16, 0.18, 0.035, 32, mats.brass), 0, 0.0175, 0);
    K.add(core, K.cyl(0.045, 0.06, 0.07, 20, mats.blackMetal), 0, 0.07, 0);
    const glowMat = K.glowMat(accent);
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.085 + i * 0.034, 0.0055, 8, 48), glowMat);
      ring.rotation.x = Math.PI / 2 + (i - 1) * 0.35; ring.rotation.z = i * 0.7; ring.position.y = 0.14 + i * 0.06; core.add(ring);
    }
    const crystalMat = new THREE.MeshPhysicalMaterial({ color: 0xa9dce8, roughness: 0.06, metalness: 0.1, emissive: accent, emissiveIntensity: 0.7, transparent: true, opacity: 0.82, envMapIntensity: 1.6, clearcoat: 1 });
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.07, 0), crystalMat); crystal.position.y = 0.25; core.add(crystal);
    const halo = new THREE.Mesh(new THREE.SphereGeometry(0.035, 16, 12), K.glowMat('#e8ffff')); halo.position.y = 0.25; core.add(halo);
    K.add(core, K.cyl(0.012, 0.012, 0.17, 8, mats.chrome), 0, 0.13, 0);
    // side circuit boards
    for (const s of [-1, 1]) {
      K.add(core, K.rbox(0.11, 0.012, 0.16, 0.005, mats.graphite, false, true), s * 0.14, 0.05, 0.02);
      K.add(core, K.box(0.06, 0.018, 0.05, mats.blackMetal, false, false), s * 0.14, 0.065, 0.02);
      K.add(core, K.box(0.02, 0.022, 0.02, K.glowMat(s > 0 ? accent : '#ffc36e'), false, false), s * 0.115, 0.065, 0.075);
    }
    if (o.lights) {
      const pl = new THREE.PointLight(accent, 5, 2.6, 2); pl.position.set(0, 1.35, 0); g.add(pl); o.lights.push(pl);
    }
    if (o.interaction) g.userData.interaction = o.interaction;
    colIf(o, 0.44, 0.44, ry, x, z);
    return g;
  };

  /* ---------------- Oscilloscope ---------------- */
  K.oscilloscope = function (parent, o = {}) {
    const g = placeGroup(parent, o.x || 0, o.baseY || 0, o.z || 0, o.ry || 0);
    K.add(g, K.rbox(0.48, 0.3, 0.28, 0.025, mats.graphite, true, true, 3), 0, 0.15, 0);
    K.add(g, K.rbox(0.5, 0.035, 0.3, 0.015, mats.blackMetal, true, true), 0, 0.0175, 0);
    // side handle
    K.add(g, K.box(0.045, 0.22, 0.05, mats.blackMetal), -0.265, 0.15, 0);
    const mat = mats.screenPanel(oscTexture(o.accent || '#4edccb'), { intensity: 1.1 });
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.19), mat); scr.position.set(-0.055, 0.165, 0.142); g.add(scr);
    K.add(g, K.box(0.33, 0.22, 0.012, mats.blackMetal), -0.055, 0.165, 0.135);
    // knobs / buttons
    for (let i = 0; i < 4; i++) { const k = K.add(g, K.cyl(0.019, 0.022, 0.018, 14, mats.steel), 0.135, 0.235 - (i % 2) * 0.065, 0.148); k.rotation.x = Math.PI / 2; }
    for (let i = 0; i < 4; i++) K.add(g, K.rbox(0.032, 0.014, 0.012, 0.004, [mats.brass, mats.ceramicWhite, mats.blackMetal, mats.ceramicWhite][i], false, false), 0.185 + (i % 2) * 0.045, 0.23 - Math.floor(i / 2) * 0.055, 0.145);
    // probe cables
    const c1 = new THREE.CatmullRomCurve3([new THREE.Vector3(-0.18, 0.08, 0.14), new THREE.Vector3(-0.22, 0.02, 0.22), new THREE.Vector3(0.0, 0.015, 0.3), new THREE.Vector3(0.2, 0.02, 0.24)]);
    const cable = new THREE.Mesh(new THREE.TubeGeometry(c1, 14, 0.008, 6, false), mats.cable); cable.castShadow = false; g.add(cable);
    return g;
  };

  /* ---------------- Ring light & camera ---------------- */
  K.ringLight = function (parent, o = {}) {
    const x = o.x || 0, z = o.z || 0, ry = o.ry || 0, h = o.h || 1.55;
    const g = placeGroup(parent, x, 0, z, ry); const mat = mats.blackMetal;
    for (let i = 0; i < 3; i++) { const a = i * Math.PI * 2 / 3 + 0.5; K.strut(g, [0, 0.72, 0], [Math.cos(a) * 0.38, 0.03, Math.sin(a) * 0.38], 0.013, mat, 7); }
    K.add(g, K.cyl(0.052, 0.065, 0.09, 16, mat), 0, 0.74, 0);
    K.add(g, K.cyl(0.013, 0.016, h - 0.7, 8, mat), 0, 0.74 + (h - 0.7) / 2, 0);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.285, 0.038, 14, 56), K.glowMat('#fff4e4'));
    ring.position.set(0, h + 0.04, 0.03); ring.rotation.x = 0.04; g.add(ring);
    const backRing = new THREE.Mesh(new THREE.TorusGeometry(0.285, 0.05, 10, 48), mat); backRing.position.set(0, h + 0.04, -0.015); g.add(backRing);
    K.add(g, K.rbox(0.11, 0.18, 0.02, 0.02, mat, true, true, 2), 0, h + 0.04, 0.065);
    K.add(g, K.rbox(0.075, 0.14, 0.012, 0.015, mats.graphite, false, true, 2), 0, h + 0.04, 0.08);
    K.add(g, K.box(0.05, 0.03, 0.05, mat), 0, h - 0.255, 0.03);
    if (o.lights) {
      const pl = new THREE.PointLight(0xfff0dc, 8, 4.5, 2); pl.position.set(0, h + 0.05, 0.25); g.add(pl); o.lights.push(pl);
    }
    return g;
  };

  K.cameraRig = function (parent, o = {}) {
    const x = o.x || 0, z = o.z || 0, ry = o.ry || 0, h = o.h || 1.42;
    const g = placeGroup(parent, x, 0, z, ry); const mat = mats.blackMetal;
    for (let i = 0; i < 3; i++) { const a = i * Math.PI * 2 / 3 + 0.5; K.strut(g, [0, 0.95, 0], [Math.cos(a) * 0.4, 0.03, Math.sin(a) * 0.4], 0.016, mat, 7); K.strut(g, [Math.cos(a) * 0.4, 0.03, Math.sin(a) * 0.4], [Math.cos(a) * 0.18, 0.45, Math.sin(a) * 0.18], 0.008, mat, 5, false); }
    K.add(g, K.cyl(0.02, 0.024, h - 0.9, 8, mat), 0, 0.95 + (h - 0.9) / 2, 0);
    const head = placeGroup(g, 0, h + 0.06, 0); head.rotation.x = o.tilt ?? 0.06;
    K.add(head, K.rbox(0.25, 0.2, 0.36, 0.03, mat, true, true, 3), 0, 0, 0);
    K.add(head, K.rbox(0.2, 0.03, 0.3, 0.01, mats.graphite, true, true), 0, 0.115, 0.01);
    K.add(head, K.rbox(0.08, 0.06, 0.19, 0.015, mat), 0, 0.16, 0.03);
    const lens = K.add(head, K.cyl(0.072, 0.078, 0.22, 24, mat), 0, 0, 0.27); lens.rotation.x = Math.PI / 2;
    const front = K.add(head, K.cyl(0.058, 0.058, 0.012, 24, mats.glassDark, false, false), 0, 0, 0.385); front.rotation.x = Math.PI / 2;
    const hood = K.add(head, K.cyl(0.092, 0.1, 0.12, 24, mat, true, true, true), 0, 0, 0.3); hood.rotation.x = Math.PI / 2;
    const tally = K.add(head, K.sphere(0.014, K.glowMat('#ff5a4a'), 10, false), 0.09, 0.09, 0.185);
    K.add(head, K.box(0.035, 0.03, 0.08, mat), 0, -0.11, 0.02);
    // top monitor
    K.add(head, K.rbox(0.18, 0.115, 0.025, 0.012, mat, true, true, 2), 0, 0.22, -0.02, 0, 0.25);
    K.add(head, K.rbox(0.15, 0.09, 0.008, 0.008, mats.screenOff, false, false), 0, 0.223, -0.004, 0, 0.25);
    if (o.light && o.lights) { const pl = new THREE.PointLight(0xffe9d4, 5, 3.5, 2); pl.position.set(0, h + 0.1, 0.5); g.add(pl); o.lights.push(pl); }
    return g;
  };

  /* ---------------- Photo backdrop ---------------- */
  K.backdropRoll = function (parent, o = {}) {
    const x = o.x || 0, z = o.z || 0, ry = o.ry || 0, w = o.w || 2.3, h = o.h || 2.55;
    const g = placeGroup(parent, x, 0, z, ry); const mat = mats.steel;
    for (const s of [-1, 1]) {
      K.add(g, K.cyl(0.022, 0.022, h + 0.08, 10, mat), s * (w / 2 + 0.04), (h + 0.08) / 2, 0);
      K.add(g, K.box(0.07, 0.035, 0.7, mat), s * (w / 2 + 0.04), 0.02, 0.02);
      K.add(g, K.cyl(0.034, 0.045, 0.06, 12, mats.blackMetal), s * (w / 2 + 0.04), 0.055, 0);
    }
    const bar = K.add(g, K.cyl(0.018, 0.018, w + 0.1, 10, mat), 0, h + 0.02, 0); bar.rotation.z = Math.PI / 2;
    const roll = K.add(g, K.cyl(0.085, 0.085, w - 0.08, 20, K.matOf(o.paper || 'paper')), 0, h - 0.05, 0.02); roll.rotation.z = Math.PI / 2;
    // gradient paper sheet + floor sweep
    const cols = o.colors || ['#e9e0d2', '#d9c9b6'];
    const key = cols.join('|');
    let tex = backdropCache.get(key);
    if (!tex) {
      const c = document.createElement('canvas'); c.width = 256; c.height = 256; const ctx = c.getContext('2d');
      const grd = ctx.createLinearGradient(0, 0, 0, 256);
      grd.addColorStop(0, cols[0]); grd.addColorStop(0.5, cols[0]); grd.addColorStop(1, cols[1]);
      ctx.fillStyle = grd; ctx.fillRect(0, 0, 256, 256);
      tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      backdropCache.set(key, tex);
      try { if (K.uploadTexture) K.uploadTexture(tex); } catch (e) { /* noop */ }
    }
    const paperMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, metalness: 0.0, side: THREE.DoubleSide, envMapIntensity: 0.45 });
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.12, h - 0.12), paperMat); sheet.position.set(0, (h - 0.12) / 2 + 0.0, 0.04); sheet.receiveShadow = true; g.add(sheet);
    // floor sweep (curved with 2 planes)
    const sweep1 = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.12, 0.5), paperMat); sweep1.rotation.x = -1.1; sweep1.position.set(0, 0.22, 0.26); sweep1.receiveShadow = true; g.add(sweep1);
    const sweep2 = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.12, 1.15), paperMat); sweep2.rotation.x = -Math.PI / 2; sweep2.position.set(0, 0.012, 0.9); sweep2.receiveShadow = true; g.add(sweep2);
    return g;
  };

  /* ---------------- Products / plinths ---------------- */
  K.productObject = function (parent, o = {}) {
    const type = o.type || 'bottle', s = o.scale || 1;
    const g = placeGroup(parent, o.x || 0, o.y || 0, o.z || 0, o.ry || 0); g.scale.setScalar(s);
    if (type === 'bottle') {
      const pts = [new THREE.Vector2(0.001, 0), new THREE.Vector2(0.062, 0), new THREE.Vector2(0.078, 0.02), new THREE.Vector2(0.082, 0.13), new THREE.Vector2(0.06, 0.19), new THREE.Vector2(0.03, 0.215), new THREE.Vector2(0.028, 0.245)];
      const glassMat = new THREE.MeshPhysicalMaterial({ color: o.color || 0xe7c6a5, roughness: 0.08, metalness: 0.05, transparent: true, opacity: 0.85, envMapIntensity: 1.5, clearcoat: 1 });
      const body = new THREE.Mesh(new THREE.LatheGeometry(pts, 28), glassMat); body.castShadow = true; g.add(body);
      K.add(g, K.cyl(0.034, 0.034, 0.055, 20, mats.brass, true, true), 0, 0.27, 0);
      K.add(g, K.rbox(0.129, 0.085, 0.02, 0.006, K.matOf(o.label || 'paper'), false, true), 0, 0.1, 0.072);
      K.add(g, K.box(0.09, 0.008, 0.004, mats.brass, false, false), 0, 0.12, 0.084);
      K.add(g, K.box(0.06, 0.005, 0.004, mats.graphite, false, false), 0, 0.1, 0.084);
    } else if (type === 'speaker') {
      K.add(g, K.rbox(0.24, 0.36, 0.2, 0.045, K.matOf(o.body || 'fabricCharcoal'), true, true, 3), 0, 0.18, 0);
      K.add(g, K.rbox(0.245, 0.05, 0.205, 0.02, mats.walnut, true, true, 2), 0, 0.365, 0);
      K.add(g, K.cyl(0.055, 0.06, 0.03, 24, mats.brass, true, true), 0, 0.405, 0);
      K.add(g, K.cyl(0.03, 0.03, 0.012, 18, mats.blackMetal, false, false), 0, 0.425, 0);
      K.add(g, K.cyl(0.075, 0.075, 0.025, 24, mats.blackMetal, true, true), -0.062, 0.12, 0.101, 0, Math.PI / 2);
      K.add(g, K.cyl(0.075, 0.075, 0.025, 24, mats.blackMetal, true, true), 0.062, 0.12, 0.101, 0, Math.PI / 2);
    } else if (type === 'device') {
      K.add(g, K.rbox(0.3, 0.24, 0.028, 0.03, K.matOf(o.body || 'whiteLacquer'), true, true, 3), 0, 0.22, 0, 0, -0.18, 0);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.25, 0.19), K.glowMat(o.accent || '#6ed0ff', 0.85)); scr.position.set(0, 0.223, 0.018); scr.rotation.x = -0.18; g.add(scr);
      K.add(g, K.rbox(0.32, 0.035, 0.19, 0.03, K.matOf(o.body || 'whiteLacquer'), true, true, 3), 0, 0.018, 0);
      K.add(g, K.cyl(0.02, 0.022, 0.27, 12, mats.steel), 0, 0.12, -0.08, 0, 0.2);
    } else if (type === 'headphones') {
      const arc = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.018, 10, 32, Math.PI), mats.blackMetal); arc.position.y = 0.18; g.add(arc);
      for (const sx of [-1, 1]) { K.add(g, K.rbox(0.075, 0.12, 0.09, 0.03, mats.leatherCharcoal, true, true, 3), sx * 0.11, 0.1, 0, 0, 0, sx * 0.08); K.add(g, K.cyl(0.04, 0.04, 0.012, 20, mats.brass, true, true), sx * 0.15, 0.1, 0, 0, 0, Math.PI / 2); }
    } else if (type === 'plant') {
      K.vase(g, { x: 0, y: 0, z: 0, h: 0.26, mat: o.body || 'ceramicSand', stems: true });
    }
    return g;
  };

  K.productPlinth = function (parent, o = {}) {
    const x = o.x || 0, z = o.z || 0, h = o.h || 0.92, ry = o.ry || 0, shape = o.shape || 'round';
    const g = placeGroup(parent, x, 0, z, ry);
    const mat = K.matOf(o.mat || 'creamLacquer');
    if (shape === 'round') {
      K.add(g, K.cyl(0.28, 0.3, h - 0.04, 36, mat, true, true), 0, (h - 0.04) / 2, 0);
      K.add(g, K.cyl(0.305, 0.305, 0.035, 36, K.matOf(o.top || 'marbleLight'), true, true), 0, h - 0.0175, 0);
      K.add(g, K.cyl(0.33, 0.33, 0.03, 36, mats.brass, true, true), 0, 0.015, 0);
    } else {
      K.add(g, K.rbox(0.56, h - 0.045, 0.56, 0.025, mat, true, true, 3), 0, (h - 0.045) / 2, 0);
      K.add(g, K.rbox(0.6, 0.04, 0.6, 0.02, K.matOf(o.top || 'marbleLight'), true, true, 3), 0, h - 0.02, 0);
      K.add(g, K.rbox(0.62, 0.035, 0.62, 0.02, mats.brass, true, true), 0, 0.0175, 0);
    }
    K.productObject(g, { x: 0, y: h, z: 0, type: o.type || 'bottle', ry: 0.3, scale: o.productScale || (o.type === 'bottle' ? 1.1 : 0.95), accent: o.accent, color: o.color, body: o.body });
    if (o.interaction) g.userData.interaction = o.interaction;
    colIf(o, 0.33, 0.33, ry, x, z);
    return g;
  };

  /* ---------------- Decor objects ---------------- */
  K.globe = function (parent, o = {}) {
    const g = placeGroup(parent, o.x || 0, o.y || 0, o.z || 0, o.ry || 0);
    K.add(g, K.cyl(0.09, 0.11, 0.03, 24, mats.walnut, true, true), 0, 0.015, 0);
    K.add(g, K.cyl(0.02, 0.025, 0.1, 12, mats.brass, true, true), 0, 0.08, 0);
    const globeMat = new THREE.MeshStandardMaterial({ color: 0x2e5875, roughness: 0.55, metalness: 0.1, envMapIntensity: 0.7 });
    K.add(g, K.sphere(0.14, globeMat, 28), 0, 0.25, 0);
    const meridian = new THREE.Mesh(new THREE.TorusGeometry(0.152, 0.008, 8, 48), mats.brass); meridian.rotation.y = 0.35; meridian.position.y = 0.25; g.add(meridian);
    // latitude lines
    for (let i = 0; i < 3; i++) { const lat = new THREE.Mesh(new THREE.TorusGeometry(0.14 * Math.cos((i - 1) * 0.5), 0.0025, 6, 40), mats.brass); lat.rotation.x = Math.PI / 2; lat.position.y = 0.25 + Math.sin((i - 1) * 0.5) * 0.14; g.add(lat); }
    return g;
  };

  K.award = function (parent, o = {}) {
    const g = placeGroup(parent, o.x || 0, o.y || 0, o.z || 0, o.ry || 0);
    K.add(g, K.rbox(0.16, 0.06, 0.16, 0.015, mats.marbleDark, true, true), 0, 0.03, 0);
    K.add(g, K.cyl(0.028, 0.05, 0.26, 20, mats.brass, true, true), 0, 0.19, 0);
    K.add(g, K.sphere(0.06, mats.gold, 24), 0, 0.35, 0);
    K.add(g, K.box(0.11, 0.022, 0.012, mats.brass, false, false), 0, 0.07, 0.085);
    return g;
  };

  K.sculpture = function (parent, o = {}) {
    const g = placeGroup(parent, o.x || 0, o.y || 0, o.z || 0, o.ry || 0);
    K.add(g, K.rbox(0.24, 0.22, 0.24, 0.02, mats.marbleDark, true, true, 3), 0, 0.11, 0);
    const knot = new THREE.Mesh(new THREE.TorusKnotGeometry(0.095, 0.026, 90, 12, 2, 3), K.matOf(o.mat || 'brass')); knot.position.y = 0.34; knot.rotation.x = 0.35; knot.castShadow = true; g.add(knot);
    return g;
  };

  K.decanterSet = function (parent, o = {}) {
    const g = placeGroup(parent, o.x || 0, o.y || 0, o.z || 0, o.ry || 0);
    const crystal = new THREE.MeshPhysicalMaterial({ color: 0xe9f2f5, roughness: 0.04, metalness: 0.0, transparent: true, opacity: 0.42, envMapIntensity: 1.9, clearcoat: 1, clearcoatRoughness: 0.03, depthWrite: false });
    // decanter
    const pts = [new THREE.Vector2(0.001, 0), new THREE.Vector2(0.08, 0), new THREE.Vector2(0.105, 0.03), new THREE.Vector2(0.11, 0.16), new THREE.Vector2(0.055, 0.24), new THREE.Vector2(0.032, 0.28), new THREE.Vector2(0.035, 0.37), new THREE.Vector2(0.052, 0.39)];
    const dec = new THREE.Mesh(new THREE.LatheGeometry(pts, 32), crystal); dec.position.set(-0.06, 0, 0); dec.castShadow = false; g.add(dec);
    const amber = new THREE.MeshPhysicalMaterial({ color: 0xb56c24, roughness: 0.08, metalness: 0.0, transparent: true, opacity: 0.75, envMapIntensity: 1.2 });
    const whisky = K.add(g, K.cyl(0.083, 0.086, 0.12, 28, amber, false, false), -0.06, 0.07, 0);
    K.add(g, K.sphere(0.042, crystal, 20, false), -0.06, 0.42, 0);
    for (let i = 0; i < 2; i++) {
      K.add(g, K.cyl(0.05, 0.04, 0.115, 24, crystal, false, false), 0.2 + i * 0.15, 0.062, 0.05 - i * 0.08);
      K.add(g, K.cyl(0.043, 0.035, 0.035, 24, amber, false, false), 0.2 + i * 0.15, 0.022, 0.05 - i * 0.08);
    }
    K.add(g, K.rbox(0.46, 0.02, 0.3, 0.015, mats.walnut, true, true, 2), 0.07, 0.01, 0);
    return g;
  };

  K.coffeeStation = function (parent, o = {}) {
    const g = placeGroup(parent, o.x || 0, o.y || 0, o.z || 0, o.ry || 0);
    K.add(g, K.rbox(0.36, 0.42, 0.36, 0.04, mats.blackMetal, true, true, 3), 0, 0.21, 0);
    K.add(g, K.rbox(0.38, 0.045, 0.38, 0.02, mats.steel, true, true, 2), 0, 0.435, 0);
    K.add(g, K.rbox(0.3, 0.05, 0.16, 0.025, mats.chrome, true, true, 2), 0, 0.1, 0.19);
    K.add(g, K.cyl(0.035, 0.03, 0.1, 16, mats.chrome, true, true), 0, 0.29, 0.2);
    K.add(g, K.cyl(0.022, 0.022, 0.04, 12, mats.blackMetal), 0, 0.25, 0.2);
    const hopper = K.add(g, K.cyl(0.085, 0.11, 0.16, 24, mats.glassDark, false, false), 0.06, 0.54, -0.05);
    K.add(g, K.cyl(0.11, 0.11, 0.02, 24, mats.blackMetal, true, true), 0.06, 0.63, -0.05);
    K.add(g, K.box(0.06, 0.028, 0.012, K.glowMat('#7dffb2'), false, false), -0.09, 0.36, 0.184);
    for (let i = 0; i < 2; i++) { const mug = K.mug(mats.ceramicWhite, i ? 'ceramicDark' : null); mug.scale.setScalar(0.85); mug.position.set(-0.26 + i * 0.17, 0, 0.3); g.add(mug); }
    return g;
  };

  K.acousticPanel = function (parent, o = {}) {
    const x = o.x || 0, y = o.y || 5.15, z = o.z || 0, w = o.w || 2.6, d = o.d || 1.2, ry = o.ry || 0;
    const g = placeGroup(parent, x, 0, z, ry);
    const fab = K.matOf(o.fabric || 'fabricGray');
    K.add(g, K.rbox(w, 0.075, d, 0.035, fab, true, true, 3), 0, y, 0);
    K.add(g, K.box(w - 0.06, 0.045, d - 0.06, K.darken(fab), false, true), 0, y + 0.04, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) K.add(g, K.cyl(0.008, 0.008, 6.35 - y, 5, mats.blackMetal, false, false), sx * (w / 2 - 0.25), (6.35 + y) / 2, sz * (d / 2 - 0.2));
    return g;
  };

  K.tripodPlinth = function (parent, o = {}) { // small easel-like stand for art / board
    const g = placeGroup(parent, o.x || 0, 0, o.z || 0, o.ry || 0);
    const mat = K.matOf(o.meta || 'walnut'); const h = o.h || 1.6;
    for (const s of [-1, 1]) K.strut(g, [0, h * 0.8, 0], [s * 0.42, 0.02, 0.12], 0.022, mat, 8);
    K.strut(g, [0, h * 0.8, 0], [0, 0.02, -0.5], 0.022, mat, 8);
    K.add(g, K.box(0.86, 0.035, 0.09, mat), 0, h * 0.42, 0.18);
    if (o.art) {
      const art = new THREE.Mesh(new THREE.PlaneGeometry(o.artW || 0.95, o.artH || 1.2), mats.art[o.art === 2 ? 1 : 0]); art.position.set(0, h * 0.74, 0.2); art.rotation.x = -0.12; g.add(art);
      K.add(g, K.box((o.artW || 0.95) + 0.08, 0.055, 0.06, mat), 0, h * 0.74 - (o.artH || 1.2) / 2 - 0.03, 0.225, 0, -0.12);
      K.add(g, K.box((o.artW || 0.95) + 0.08, 0.055, 0.06, mat), 0, h * 0.74 + (o.artH || 1.2) / 2 + 0.03, 0.135, 0, -0.12);
    }
    return g;
  };
}
