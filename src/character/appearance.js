import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* =========================================================
   PROFESSIONAL APPEARANCE

   The Rocketbox cast ships three material slots (body / head / hair) and no
   clothing layers or props. This module gives each employee a silhouette and a
   set of tools: bone-attached accessories built from the room's own geometry
   vocabulary (a research tablet, a test clipboard, a support headset, a tool
   pouch, a lab badge, glasses), plus small skeletal proportion changes.

   Every accessory group is merged into a single vertex-coloured mesh, so a
   person costs at most one extra draw call per anchor instead of one per part.
   ========================================================= */

const ANCHOR = {
  head: ['Bip01_Head'],
  leftHand: ['Bip01_L_Hand'],
  rightHand: ['Bip01_R_Hand'],
  chest: ['Bip01_Spine2', 'Bip01_Spine1', 'Bip01_Spine'],
  hip: ['Bip01_Pelvis'],
  forearm: ['Bip01_R_Forearm', 'Bip01_R_Forearm1']
};

/* Convert an offset authored in the character's own frame (x right, y up,
   z forward, measured from the bone origin) into the bone's local frame. The
   Biped bones are rotated at rest, so a naive local offset puts a pair of
   glasses inside the skull. */
function poseToBone(model, bone, offset, tilt) {
  model.updateMatrixWorld(true);
  const gq = new THREE.Quaternion(); model.getWorldQuaternion(gq);
  const bq = new THREE.Quaternion(); bone.getWorldQuaternion(bq);
  const invB = bq.clone().invert();
  // The Rocketbox rig is authored in centimetres (the model root is scaled by
  // 0.01), so a bone's local units are centimetres while our offsets and
  // geometry are metres.
  const pos = new THREE.Vector3(offset[0], offset[1], offset[2]).applyQuaternion(gq).applyQuaternion(invB).multiplyScalar(100);
  const quat = invB.clone().multiply(gq);
  if (tilt) quat.multiply(tilt);
  return { pos, quat };
}


function hexRgb(hex) {
  const h = String(hex || '#888888').replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function paint(geo, hex) {
  const [r, g, b] = hexRgb(hex);
  const n = geo.attributes.position.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { colors[i * 3] = r; colors[i * 3 + 1] = g; colors[i * 3 + 2] = b; }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function box(w, h, d, hex, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  return paint(g, hex);
}

function cyl(r1, r2, h, hex, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.CylinderGeometry(r1, r2, h, 12);
  if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  g.translate(x, y, z);
  return paint(g, hex);
}

function torus(r, tube, hex, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, arc = Math.PI) {
  const g = new THREE.TorusGeometry(r, tube, 8, 20, arc);
  if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  g.translate(x, y, z);
  return paint(g, hex);
}

function merged(parts, material) {
  if (!parts.length) return null;
  const geo = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!geo) return null;
  // Metres -> the rig's centimetres.
  geo.scale(100, 100, 100);
  geo.computeBoundingSphere();
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = false; mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  return mesh;
}

const MATERIAL = new THREE.MeshStandardMaterial({
  vertexColors: true, roughness: 0.46, metalness: 0.22, envMapIntensity: 0.9
});

function sphere(r, hex, x = 0, y = 0, z = 0) {
  const g = new THREE.SphereGeometry(r, 10, 8);
  g.translate(x, y, z);
  return paint(g, hex);
}

/* ---------------- accessory parts ----------------
   Authored in the character's own frame: x right, y up, z forward, measured
   from the anchor bone's origin. poseToBone() moves the finished mesh onto
   the bone without losing that frame. */
/* The Rocketbox head has no imported texture, so its eyes are missing while
   the sockets, lids and lips are modelled. The rig does carry real eye bones
   (Bip01_REye / Bip01_LEye) with the gaze forward along their local +X, which
   is where the eyeballs belong. `eyes` carries their model-space positions
   relative to the head bone so the brows, frames and temples follow them. */
/* Hair silhouette per persona. The Rocketbox FBX carries a hair material
   slot but no hairstyle geometry of its own, so a small vertex-coloured
   hair cap and the style's own silhouette (a bun, a ponytail, a long fall,
   a braid, a side part, a swept fringe, waves, an undercut, a crop) are
   built on the head bone. The crown sits above the modelled brows and
   behind the eye plane, never over the face. */
function hairParts(style, hair) {
  const parts = [];
  const cap = sphere(0.096, hair, 0, 0.168, -0.012);
  cap.scale(1.02, 0.7, 1.04);
  parts.push(cap);
  if (style === 'bun') {
    const b = sphere(0.046, hair, 0, 0.222, -0.082);
    b.scale(1.0, 0.94, 1.0);
    parts.push(b);
  } else if (style === 'ponytail') {
    parts.push(sphere(0.034, hair, 0, 0.165, -0.108));
    parts.push(box(0.072, 0.16, 0.042, hair, 0, 0.085, -0.135, 0.34, 0, 0));
  } else if (style === 'long-back') {
    parts.push(box(0.165, 0.25, 0.05, hair, 0, 0.01, -0.105, 0.05, 0, 0));
    parts.push(box(0.05, 0.12, 0.045, hair, -0.078, 0.095, -0.07, 0.08, 0, 0));
    parts.push(box(0.05, 0.12, 0.045, hair, 0.078, 0.095, -0.07, 0.08, 0, 0));
  } else if (style === 'braid') {
    for (let i = 0; i < 4; i++) parts.push(sphere(0.03 - i * 0.003, hair, 0.052, 0.142 - i * 0.05, -0.108));
  } else if (style === 'side-part') {
    parts.push(box(0.15, 0.034, 0.03, hair, -0.012, 0.193, 0.056, 0, 0, -0.2));
  } else if (style === 'swept') {
    parts.push(box(0.15, 0.034, 0.03, hair, 0.012, 0.197, 0.058, 0, 0, 0.24));
    parts.push(box(0.036, 0.085, 0.032, hair, 0.088, 0.13, -0.028));
  } else if (style === 'wavy') {
    for (let i = 0; i < 4; i++) {
      const s = sphere(0.056 - i * 0.004, hair, -0.085 + i * 0.056, 0.088 + (i % 2) * 0.012, -0.085, 0);
      s.scale(1.05, 0.8, 0.9);
      parts.push(s);
    }
  } else if (style === 'undercut') {
    parts.push(box(0.165, 0.062, 0.105, hair, 0, 0.205, -0.012, 0, 0, 0));
  } else if (style === 'short-crop') {
    parts.push(box(0.125, 0.03, 0.06, hair, 0, 0.202, -0.015));
  } else if (style === 'buzz') {
    const crown = sphere(0.092, hair, 0, 0.176, -0.012);
    crown.scale(1.0, 0.52, 1.0);
    parts.push(crown);
  }
  return parts;
}

function headParts(ids, accent, skin, hair, eyes, hairStyle) {
  const parts = [];
  const brow = hair || '#2a2018';
  parts.push(...hairParts(hairStyle || 'short-crop', brow));
  for (const e of eyes) {
    parts.push(box(0.048, 0.010, 0.009, brow, e.x, e.y + 0.022, e.z + 0.008, 0, 0, e.x < 0 ? -0.10 : 0.10));
  }
  const cx = eyes.length ? (eyes[0].x + eyes[1].x) / 2 : 0;
  const cy = eyes.length ? (eyes[0].y + eyes[1].y) / 2 : 0.083;
  const cz = eyes.length ? (eyes[0].z + eyes[1].z) / 2 : 0.10;
  if (ids.includes('glasses')) {
    const frame = '#20242a';
    for (const e of eyes) {
      parts.push(box(0.062, 0.040, 0.008, frame, e.x, e.y, e.z + 0.016));
      parts.push(box(0.052, 0.030, 0.004, '#243240', e.x, e.y, e.z + 0.021));
      parts.push(box(0.007, 0.008, 0.090, frame, e.x + (e.x < cx ? -0.032 : 0.032), e.y + 0.006, e.z - 0.030));
    }
    parts.push(box(0.030, 0.008, 0.008, frame, cx, cy, cz + 0.018));
  }
  if (ids.includes('headphones')) {
    parts.push(torus(0.105, 0.012, '#23262c', cx, cy + 0.015, cz - 0.012, 0, 0, 0, Math.PI));
    for (const s of [-1, 1]) {
      parts.push(cyl(0.046, 0.046, 0.030, '#23262c', cx + s * 0.088, cy - 0.005, cz - 0.022, 0, 0, Math.PI / 2));
      parts.push(cyl(0.034, 0.034, 0.008, accent, cx + s * 0.105, cy - 0.005, cz - 0.022, 0, 0, Math.PI / 2));
    }
  }
  if (ids.includes('headset')) {
    parts.push(cyl(0.042, 0.042, 0.028, '#22262c', cx + 0.088, cy - 0.005, cz - 0.022, 0, 0, Math.PI / 2));
    parts.push(box(0.009, 0.080, 0.009, '#22262c', cx + 0.078, cy - 0.050, cz + 0.022, 0.55, 0, 0));
    parts.push(box(0.014, 0.014, 0.022, accent, cx + 0.070, cy - 0.082, cz + 0.055));
  }
  return parts;
}


function leftHandParts(ids, accent) {
  const parts = [];
  if (ids.includes('tablet')) {
    // A research tablet carried in the left hand, tilted toward the reader.
    parts.push(box(0.175, 0.012, 0.235, '#22262c', 0, 0.015, 0.115, -0.95, 0, 0));
    parts.push(box(0.157, 0.004, 0.215, '#8fd8ec', 0, 0.023, 0.112, -0.95, 0, 0));
    parts.push(box(0.032, 0.006, 0.02, accent, 0, 0.030, 0.205, -0.95, 0, 0));
  }
  if (ids.includes('clipboard')) {
    parts.push(box(0.155, 0.012, 0.215, '#6b5334', 0, 0.012, 0.105, -0.8, 0, 0));
    parts.push(box(0.135, 0.004, 0.185, '#e8e2d4', 0, 0.021, 0.105, -0.8, 0, 0));
    parts.push(box(0.055, 0.014, 0.016, '#9aa3a8', 0, 0.026, 0.185, -0.8, 0, 0));
  }
  if (ids.includes('toolkit')) {
    parts.push(box(0.19, 0.075, 0.09, '#3b3f44', 0, 0.02, 0.09));
    parts.push(box(0.07, 0.012, 0.012, accent, 0, 0.065, 0.06));
  }
  return parts;
}

function chestParts(ids, accent, shirt, suit) {
  const parts = [];
  // A collar, an open shirt front and a tie so the outfit reads as clothing,
  // not a single coloured skin. Authored on the chest bone.
  if (shirt) {
    parts.push(box(0.115, 0.095, 0.010, shirt, 0, 0.075, 0.168));
    parts.push(box(0.034, 0.075, 0.012, shirt, -0.056, 0.078, 0.171, 0, 0, -0.42));
    parts.push(box(0.034, 0.075, 0.012, shirt, 0.056, 0.078, 0.171, 0, 0, 0.42));
  }
  if (suit) {
    parts.push(box(0.036, 0.030, 0.012, suit, 0, 0.052, 0.182, 0, 0, 0.0));
    parts.push(box(0.030, 0.19, 0.010, suit, -0.052, -0.015, 0.178, 0, 0, -0.16));
    parts.push(box(0.030, 0.19, 0.010, suit, 0.052, -0.015, 0.178, 0, 0, 0.16));
    parts.push(box(0.022, 0.155, 0.009, '#1e2733', 0, -0.010, 0.182));
  }
  if (ids.includes('badge')) {
    // A lanyard and a lab badge on the chest.
    parts.push(box(0.007, 0.120, 0.005, '#2a2e34', 0, 0.060, 0.172, 0.05, 0, 0.30));
    parts.push(box(0.058, 0.078, 0.008, '#e9edf0', 0, -0.030, 0.178, 0.05, 0, 0));
    parts.push(box(0.058, 0.016, 0.010, accent, 0, 0.006, 0.180, 0.05, 0, 0));
    parts.push(box(0.034, 0.007, 0.005, '#5b636b', 0, -0.048, 0.182, 0.05, 0, 0));
    parts.push(box(0.022, 0.022, 0.005, '#7d858c', 0, -0.022, 0.182, 0.05, 0, 0));
  }
  return parts;
}

function hipParts(ids, accent, suit) {
  const parts = [];
  if (ids.includes('toolPouch')) {
    parts.push(box(0.055, 0.15, 0.12, '#4a3a2c', 0.145, -0.065, 0.005));
    parts.push(box(0.058, 0.028, 0.125, '#2f2a25', 0.145, 0.012, 0.005));
    parts.push(box(0.02, 0.06, 0.02, accent, 0.145, -0.06, 0.060));
    parts.push(cyl(0.011, 0.011, 0.13, '#9aa3a8', 0.162, -0.07, 0.045, 0.2, 0, 0.3));
  }
  if (suit) parts.push(box(0.30, 0.028, 0.20, '#1b1d22', 0, 0.012, 0.005)); // belt line
  return parts;
}


/* Attach the persona's accessories to the cloned skeleton. Returns the meshes
   so the runtime can hide hand props while a person is typing at a desk. */
export function createAccessories(model, persona) {
  if (!model || !persona) return { meshes: [], byBone: {} };
  const ids = Array.isArray(persona.accessories) ? persona.accessories : [];
  if (!ids.length) return { meshes: [], byBone: {} };
  const accent = persona.accent || '#8ea8ff';
  const skin = persona.skin || '#c99a76';
  const hair = persona.hair || '#2a2018';
  const shirt = persona.shirt || '#e9edf0';
  const suit = persona.suit || '#38414d';
  const bones = {};
  model.traverse(o => { if (o.isBone) bones[o.name] = o; });
  model.updateMatrixWorld(true);
  const byBone = {};
  const meshes = [];
  const gq = new THREE.Quaternion(); model.getWorldQuaternion(gq);
  const gqi = gq.clone().invert();
  const modelOffset = (bone, ref) => {
    const p = new THREE.Vector3(), r = new THREE.Vector3();
    bone.getWorldPosition(p); ref.getWorldPosition(r);
    return p.sub(r).applyQuaternion(gqi);
  };
  const head = bones.Bip01_Head;
  const eyeL = bones.Bip01_LEye, eyeR = bones.Bip01_REye;
  const eyes = [];
  if (head && eyeL && eyeR) {
    eyes.push(modelOffset(eyeL, head), modelOffset(eyeR, head));
  }
  const attach = (boneNames, parts, offset = [0, 0, 0]) => {
    const bone = boneNames.map(n => bones[n]).find(Boolean);
    const mesh = merged(parts, MATERIAL);
    if (!bone || !mesh) return;
    const { pos, quat } = poseToBone(model, bone, offset);
    mesh.position.copy(pos);
    mesh.quaternion.copy(quat);
    mesh.name = 'Accessory';
    bone.add(mesh);
    byBone[bone.name] = mesh;
    meshes.push(mesh);
  };
  // Eyeballs on the rig's own eye bones: a shallow white eye, an iris and a
  // pupil, sitting just proud of the sculpted lids (the eye bones point
  // forward along their local +X).
  const eyeParts = () => {
    const white = sphere(0.0095, '#f1ece3', 0, 0, 0);
    white.scale(0.35, 1, 1);
    const iris = sphere(0.0048, '#4a3527', 0.0040, 0, 0);
    iris.scale(0.4, 1, 1);
    const pupil = sphere(0.0024, '#140f0b', 0.0052, 0, 0);
    const glint = sphere(0.0012, '#ffffff', 0.0054, 0.0020, 0.0022);
    return [white, iris, pupil, glint];
  };
  for (const [name, bone] of [['Bip01_LEye', eyeL], ['Bip01_REye', eyeR]]) {
    if (!bone) continue;
    const mesh = merged(eyeParts(), MATERIAL);
    if (!mesh) continue;
    mesh.position.set(0.85, 0.18, 0);   // centimetres: just proud of the lid, a touch low
    mesh.name = 'Accessory';
    bone.add(mesh);
    byBone[name] = mesh;
    meshes.push(mesh);
  }
  // The face and head props share the head anchor.
  if (head) attach(['Bip01_Head'], headParts(ids, accent, skin, hair, eyes, persona.hairStyle));
  attach(ANCHOR.leftHand, leftHandParts(ids, accent));
  attach(ANCHOR.chest, chestParts(ids, accent, shirt, suit));
  attach(ANCHOR.hip, hipParts(ids, accent, suit));
  if (ids.includes('wristband')) {
    const fw = bones.Bip01_R_Forearm, hand = bones.Bip01_R_Hand;
    const parts = [
      box(0.05, 0.022, 0.038, '#1c2026', 0, 0, 0),
      box(0.03, 0.012, 0.026, accent, 0, 0.014, 0.002)
    ];
    if (fw && hand) {
      const p0 = new THREE.Vector3(), p1 = new THREE.Vector3(), gq = new THREE.Quaternion();
      fw.getWorldPosition(p0); hand.getWorldPosition(p1); model.getWorldQuaternion(gq);
      const gqInv = gq.clone().invert();
      const offset = p1.sub(p0).applyQuaternion(gqInv).multiplyScalar(0.62);
      attach(['Bip01_R_Forearm'], parts, [offset.x, offset.y, offset.z]);
    } else attach(['Bip01_R_Forearm'], parts, [0, 0.14, 0]);
  }
  return { meshes, byBone };
}

/* Small, honest proportion changes: torso and arm length, plus the build scale
   applied on the character group by the cast. Bone scale survives the mixer,
   which animates rotation (and the root position) only. */
export function applyProportions(model, persona) {
  if (!model || !persona) return;
  const bones = {};
  model.traverse(o => { if (o.isBone) bones[o.name] = o; });
  const torso = Math.max(0.94, Math.min(1.06, persona.torso || 1));
  const arms = Math.max(0.94, Math.min(1.06, persona.arms || 1));
  if (bones.Bip01_Spine) bones.Bip01_Spine.scale.set(1, torso, 1);
  if (bones.Bip01_Spine1) bones.Bip01_Spine1.scale.set(1, 1 + (torso - 1) * 0.6, 1);
  // Facial structure: a slightly narrower or wider head, never a caricature.
  const faceW = Math.max(0.95, Math.min(1.05, persona.faceWidth || 1));
  const faceD = Math.max(0.96, Math.min(1.04, persona.faceDepth || 1));
  if (bones.Bip01_Head) bones.Bip01_Head.scale.set(faceW, 1, faceD);
  for (const n of ['Bip01_L_UpperArm', 'Bip01_R_UpperArm', 'Bip01_L_Forearm', 'Bip01_R_Forearm']) {
    if (bones[n]) bones[n].scale.setScalar(arms);
  }
}

/* Hand props are carried until the person sits down to type; the runtime
   toggles them with the seated work pose. */
export function setCarriedVisible(accessories, visible) {
  if (!accessories || !accessories.byBone) return;
  for (const name of ['Bip01_L_Hand', 'Bip01_R_Hand']) {
    const m = accessories.byBone[name];
    if (m) m.visible = !!visible;
  }
}
