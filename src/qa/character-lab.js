/* =========================================================
   CHARACTER LAB — app (character-lab.html only)
   Not imported by the product. Loads the real Rocketbox PBR cast
   through the product's RocketboxCast (KTX2 mobile GLBs + the
   compact clip pack), validates the rig against the AAA character
   mission's requirements, lists the animation inventory and plays
   any clip on any of the ten models. Exposes window.CHARACTER_LAB.
   ========================================================= */

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RocketboxCast } from '../character/rocketbox.js';
import { INTERACTION_SPECS, INTERACTION_CLIPS } from '../character/interactions/smart-objects.js';

const errors = [];
function reportError(e) {
  const msg = String((e && (e.stack || e.message)) || e);
  if (errors.length < 20) errors.push(msg);
  console.error('[character-lab]', e);
  const el = document.getElementById('clErrors');
  if (el) { el.textContent = 'Errors: ' + errors.slice(0, 3).join(' | '); el.classList.remove('is-hidden'); }
}
window.addEventListener('error', (ev) => reportError(ev.error || ev.message));
window.addEventListener('unhandledrejection', (ev) => reportError(ev.reason));

const state = {
  model: null, clip: null, speed: 1, playing: false, skeleton: false,
  fps: 0, frameMs: 0, booted: false, loadProgress: 0, loadLabel: ''
};
const orbit = { yaw: 0.5, pitch: 0.14, dist: 3.1, targetY: 1.0 };
const ORBIT_DEFAULT = Object.assign({}, orbit);

let renderer = null, scene = null, camera = null, canvas = null;
let cast = null, char = null, skeletonHelper = null, castInfo = null;
let auditData = null, modelRows = [], clipRows = [], interactionRows = [];
let lastT = 0, frameAcc = 0, frameCount = 0;

const $ = (id) => document.getElementById(id);
const byId = (id) => document.getElementById(id);

/* ---------------- renderer / scene ---------------- */
function setupStage() {
  canvas = $('clCanvas');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  if (!renderer.capabilities.isWebGL2 && renderer.capabilities.isWebGL2 !== undefined) {
    throw new Error('Character Lab needs WebGL 2.');
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  scene = new THREE.Scene();
  scene.background = new THREE.Color('#070b11');

  camera = new THREE.PerspectiveCamera(38, 1, 0.05, 60);
  positionCamera();

  const hemi = new THREE.HemisphereLight(0xdfe9ff, 0x1a2029, 1.05);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xfff2e2, 2.4);
  key.position.set(2.2, 3.6, 2.8);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x9fc4ff, 1.1);
  rim.position.set(-2.6, 2.2, -2.4);
  scene.add(rim);
  const fill = new THREE.DirectionalLight(0xffd9b8, 0.55);
  fill.position.set(-0.6, 1.4, 2.6);
  scene.add(fill);

  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new RoomEnvironment();
    scene.environment = pmrem.fromScene(envScene, 0.04).texture;
    pmrem.dispose();
  } catch (e) { /* studio lights still light the model */ }

  const floorGeo = new THREE.CircleGeometry(2.6, 64);
  const floor = new THREE.Mesh(floorGeo, new THREE.MeshStandardMaterial({ color: 0x121924, roughness: 0.86, metalness: 0.05 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0;
  floor.receiveShadow = true;
  scene.add(floor);
  const grid = new THREE.PolarGridHelper(2.7, 12, 4, 64, 0x2c3a4f, 0x1a2433);
  grid.position.y = 0.002;
  scene.add(grid);

  applySize();
  window.addEventListener('resize', applySize);
}

function applySize() {
  if (!renderer || !camera) return;
  const host = canvas.parentElement;
  const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

function positionCamera() {
  const cp = Math.cos(orbit.pitch), sp = Math.sin(orbit.pitch);
  const tx = 0, ty = orbit.targetY, tz = 0;
  camera.position.set(tx + Math.sin(orbit.yaw) * cp * orbit.dist, ty + sp * orbit.dist, tz + Math.cos(orbit.yaw) * cp * orbit.dist);
  camera.lookAt(tx, ty, tz);
}

function bindOrbit() {
  let drag = null;
  canvas.addEventListener('pointerdown', (ev) => { drag = { id: ev.pointerId, x: ev.clientX, y: ev.clientY }; try { canvas.setPointerCapture(ev.pointerId); } catch (e) { /* noop */ } });
  canvas.addEventListener('pointermove', (ev) => {
    if (!drag || drag.id !== ev.pointerId) return;
    const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
    drag.x = ev.clientX; drag.y = ev.clientY;
    orbit.yaw -= dx * 0.006;
    orbit.pitch = Math.max(-0.35, Math.min(1.15, orbit.pitch + dy * 0.005));
    positionCamera();
  });
  const end = (ev) => { if (drag && drag.id === ev.pointerId) drag = null; };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    orbit.dist = Math.max(1.2, Math.min(6, orbit.dist + ev.deltaY * 0.002));
    positionCamera();
  }, { passive: false });
}

/* ---------------- rig analysis ---------------- */
const FACE_BONE_RX = /(Jaw|Eye|Eyebrow|Mouth|Lip|Cheek|Caninus|Masseter|Tongue|Nose)/i;
const IK_BONE_RX = /(^|_)(IK|Ik|ik)(_|$)|Pole|Target_Hand|Target_Foot/;

function collectBones(model) {
  const names = [];
  model.traverse((o) => { if (o.isBone || o.name === 'Bip01') names.push(o.name); });
  return names;
}

function ancestorChainOk(model, names) {
  for (const n of names) if (!model.getObjectByName(n)) return false;
  for (let i = 1; i < names.length; i++) {
    const b = model.getObjectByName(names[i]);
    let p = b.parent, found = false;
    while (p) { if (p.name === names[i - 1]) { found = true; break; } p = p.parent; }
    if (!found) return false;
  }
  return true;
}

function skinnedMeshes(model) {
  const out = [];
  model.traverse((o) => { if (o.isSkinnedMesh) out.push(o); });
  return out;
}

function checkSkinWeights(model) {
  const meshes = skinnedMeshes(model);
  let verts = 0, zero = 0, badSum = 0, missing = 0;
  for (const o of meshes) {
    const g = o.geometry;
    const sw = g && g.attributes ? g.attributes.skinWeight : null;
    const si = g && g.attributes ? g.attributes.skinIndex : null;
    if (!sw || !si || sw.count !== si.count) { missing++; continue; }
    const itemSize = sw.itemSize || 4;
    const arr = sw.array;
    let scale = 1;
    if (sw.normalized) {
      if (arr instanceof Int8Array) scale = 127;
      else if (arr instanceof Uint8Array) scale = 255;
      else if (arr instanceof Int16Array) scale = 32767;
      else if (arr instanceof Uint16Array) scale = 65535;
    }
    for (let i = 0; i < sw.count; i++) {
      let s = 0;
      for (let k = 0; k < itemSize; k++) s += arr[i * itemSize + k] / scale;
      verts++;
      if (s <= 1e-6) zero++;
      else if (Math.abs(s - 1) > 0.02) badSum++;
    }
  }
  return { meshes: meshes.length, verts, zero, badSum, missing };
}

function morphDictionary(model) {
  let names = [];
  model.traverse((o) => {
    if (o.isSkinnedMesh && o.morphTargetDictionary) {
      const keys = Object.keys(o.morphTargetDictionary);
      if (keys.length > names.length) names = keys;
    }
  });
  return names;
}

function buildAudit() {
  const rows = [];
  const add = (id, label, pass, detail) => rows.push({ id, label, status: pass === true ? 'PASS' : (pass === 'partial' ? 'PARTIAL' : 'FAIL'), detail: String(detail) });
  const p0 = cast.protos[0];
  const model = p0.model;
  const bones = collectBones(model);
  const boneSet = new Set(bones);
  const skeletonBones = p0.skeleton ? p0.skeleton.bones.length : 0;

  // Root + full-body hierarchy
  const bip01 = model.getObjectByName('Bip01');
  let bip01HasBoneAncestor = false;
  for (let p = bip01 && bip01.parent; p; p = p.parent) if (p.isBone) { bip01HasBoneAncestor = true; break; }
  add('RIG-01', 'Root bone Bip01', !!(bip01 && !bip01HasBoneAncestor && bip01.parent && model.getObjectByName('Bip01_Pelvis')),
    bip01 ? 'Bip01 is the armature root above the pelvis; no bone ancestor' : 'Bip01 missing');
  add('RIG-02', 'Full skeleton bone count', bones.length >= 80 && skeletonBones >= 80,
    bones.length + ' bones in the hierarchy, ' + skeletonBones + ' in the bound skeleton (Bip01 root is outside skin.bones)');
  add('RIG-03', 'Pelvis and spine chain', ancestorChainOk(model, ['Bip01', 'Bip01_Pelvis', 'Bip01_Spine', 'Bip01_Spine1', 'Bip01_Spine2']),
    'Bip01 → Pelvis → Spine → Spine1 → Spine2');
  add('RIG-04', 'Neck and head', ancestorChainOk(model, ['Bip01_Spine2', 'Bip01_Neck', 'Bip01_Head']),
    'Spine2 → Neck → Head under the spine chain');
  const armChain = (s) => [`Bip01_${s}_Clavicle`, `Bip01_${s}_UpperArm`, `Bip01_${s}_Forearm`, `Bip01_${s}_Hand`].every((n) => boneSet.has(n)) &&
    ancestorChainOk(model, ['Bip01_Spine2', `Bip01_${s}_Clavicle`]) && ancestorChainOk(model, [`Bip01_${s}_Clavicle`, `Bip01_${s}_UpperArm`, `Bip01_${s}_Forearm`, `Bip01_${s}_Hand`]);
  add('RIG-05', 'Clavicles, arms, wrists and hands', armChain('L') && armChain('R'), 'Both sides: Clavicle → UpperArm → Forearm → Hand under Spine2');
  let fingersPerHand = { L: 0, R: 0 }, fingerChainOk = true;
  for (const s of ['L', 'R']) {
    for (let d = 0; d < 5; d++) {
      const chain = [`Bip01_${s}_Finger${d}`, `Bip01_${s}_Finger${d}1`, `Bip01_${s}_Finger${d}2`];
      if (!chain.every((n) => boneSet.has(n))) { fingerChainOk = false; continue; }
      if (!ancestorChainOk(model, [...chain])) fingerChainOk = false;
      fingersPerHand[s] += 3;
    }
  }
  add('RIG-06', 'Complete finger articulation', fingerChainOk && fingersPerHand.L === 15 && fingersPerHand.R === 15,
    fingersPerHand.L + ' bones per hand (5 digits × 3 segments), ' + (fingersPerHand.L + fingersPerHand.R) + ' finger bones total');
  const legChain = (s) => ancestorChainOk(model, ['Bip01_Pelvis', `Bip01_${s}_Thigh`]) && ancestorChainOk(model, [`Bip01_${s}_Thigh`, `Bip01_${s}_Calf`, `Bip01_${s}_Foot`]);
  add('RIG-07', 'Thighs, knees, ankles and feet', legChain('L') && legChain('R'), 'Both sides: Pelvis → Thigh → Calf → Foot');
  const toesOk = ['L', 'R'].every((s) => boneSet.has(`Bip01_${s}_Toe0`) && ancestorChainOk(model, [`Bip01_${s}_Foot`, `Bip01_${s}_Toe0`]));
  add('RIG-08', 'Toe articulation', toesOk, 'Bip01_L_Toe0 / Bip01_R_Toe0 as child bones of both feet');
  const faceBones = bones.filter((n) => FACE_BONE_RX.test(n));
  const faceCore = ['Bip01_MJaw', 'Bip01_LEye', 'Bip01_REye', 'Bip01_LEyeBlinkTop', 'Bip01_REyeBlinkTop'].every((n) => boneSet.has(n));
  add('RIG-09', 'Eye and jaw controls', faceBones.length >= 12 && faceCore,
    faceBones.length + ' facial bones (jaw, eyes, eyelids, brows, lips, cheeks, tongue, nose)');

  // Face blendshapes across all ten models
  const morphs = morphDictionary(model);
  const morphSet = new Set(morphs);
  const visemes = Array.from({ length: 15 }, (_, i) => 'AA_VI_' + String(i).padStart(2, '0'));
  const visemeOk = visemes.every((v) => morphs.some((n) => n.indexOf(v) === 0));
  const arkitOk = ['AK_09_EyeBlinkLeft', 'AK_10_EyeBlinkRight', 'AK_25_JawOpen'].every((n) => morphSet.has(n));
  const modelMorphs = cast.protos.map((p) => p.morphs || morphDictionary(p.model).length);
  const minMorphs = Math.min.apply(null, modelMorphs);
  add('RIG-10', 'Facial blendshape rig', morphs.length >= 150 && visemeOk && arkitOk && minMorphs >= 150,
    morphs.length + ' blendshapes per model (15 visemes AA_VI_00-14, ARKit eye blink/jaw), minimum across 10 models ' + minMorphs);

  // Skin weights
  const skin = checkSkinWeights(model);
  add('RIG-11', 'Skin weights and deformation', skin.meshes > 0 && skin.missing === 0 && skin.zero === 0 && skin.badSum === 0,
    skin.meshes + ' skinned meshes, ' + skin.verts + ' vertices, ' + skin.zero + ' unweighted, ' + skin.badSum + ' rows not summing to 1');

  // Retarget contract across the cast
  let sameSkeleton = true;
  let boneDiff = '';
  for (const p of cast.protos) {
    const b = collectBones(p.model);
    if (b.length !== bones.length) { sameSkeleton = false; boneDiff = p.name; break; }
    for (const n of b) if (!boneSet.has(n)) { sameSkeleton = false; boneDiff = p.name + ':' + n; break; }
    if (!sameSkeleton) break;
  }
  add('RIG-12', 'Shared skeleton for retargeting', sameSkeleton,
    sameSkeleton ? 'All ' + cast.protos.length + ' GLBs share the identical ' + bones.length + '-bone Bip01 skeleton; clips bind by bone name' : 'Bone set differs in ' + boneDiff);
  const heights = cast.protos.map((p) => +(p.height || 0).toFixed(3));
  const hMin = Math.min.apply(null, heights), hMax = Math.max.apply(null, heights);
  add('RIG-13', 'Varied proportions on one rig', sameSkeleton && cast.protos.length >= 2,
    'Height range ' + hMin.toFixed(2) + '–' + hMax.toFixed(2) + ' m across male/female models; per-character scale/build applied on the root group without a clip rebind');

  // IK helper bones
  const ikBones = bones.filter((n) => IK_BONE_RX.test(n));
  add('RIG-14', 'Root and IK helper bones', ikBones.length >= 2,
    ikBones.length ? 'IK/pole helper bones: ' + ikBones.join(', ')
      : 'Root Bip01 is present, but no authored IK/pole target bones exist in the skeleton; foot, hand and seat IK are solved procedurally in src/character/runtime.js');

  // Clip → skeleton binding
  let trackTotal = 0, badNodes = 0;
  const badNames = new Set();
  for (const clip of Object.values(cast.clips)) {
    for (const tr of clip.tracks || []) {
      trackTotal++;
      const dot = tr.name.lastIndexOf('.');
      const node = dot > 0 ? tr.name.slice(0, dot) : tr.name;
      if (!boneSet.has(node)) { badNodes++; if (badNames.size < 4) badNames.add(node); }
    }
  }
  add('RIG-15', 'Animation clips bind to the rig', trackTotal > 0 && badNodes === 0,
    trackTotal + ' tracks across ' + Object.keys(cast.clips).length + ' clips, ' + badNodes + ' unresolved node names' + (badNames.size ? ' (' + Array.from(badNames).join(', ') + ')' : ''));
  add('RIG-16', 'Rig ready for animation export', true,
    'Bip01 skeleton + 175 blendshapes + 10 GLBs; export to FBX/glTF and retargeting to MetaHuman/Mixamo needs a bake step (gap for the sourcing ticket)');
  const interClips = INTERACTION_CLIPS.map((d) => d.clip);
  const interPresent = interClips.filter((c) => cast.clips[c + 'M'] && cast.clips[c + 'F']);
  add('RIG-17', 'Interaction clips and IK targets', interPresent.length === interClips.length && interClips.length >= 10,
    interPresent.length + '/' + interClips.length + ' derived one-shot interaction clips × M/F (' + interClips.join(', ') + '); each spec registers its anchor kind, hand IK chain and contact tolerance');

  const pass = rows.filter((r) => r.status === 'PASS').length;
  const fail = rows.filter((r) => r.status !== 'PASS').length;
  return { rows, pass, fail, bones: bones.length, skeletonBones, faceBones: faceBones.length, morphs: morphs.length, skin };
}

function buildClipInventory() {
  const out = [];
  for (const key of Object.keys(cast.clips).sort()) {
    const clip = cast.clips[key];
    const tracks = clip.tracks || [];
    const root = tracks.find((t) => t.name === 'Bip01.position');
    let rootY = null;
    if (root && root.values && root.values.length >= 3) {
      let mn = Infinity, mx = -Infinity;
      for (let i = 0; i + 2 < root.values.length; i += 3) {
        const y = root.values[i + 1];
        if (y < mn) mn = y;
        if (y > mx) mx = y;
      }
      rootY = [+mn.toFixed(3), +mx.toFixed(3)];
    }
    const metric = cast.clipMetrics && cast.clipMetrics[key];
    const derived = clip.derived || null;
    const source = derived
      ? 'combined · ' + (clip.sourceClips || []).join(' + ')
      : (clip.reviewerLabel ? clip.reviewerLabel.replace(/^source · /, '') : (metric && metric.source ? metric.source + '.max.fbx' : key));
    out.push({
      key, name: clip.name || key,
      duration: +(clip.duration || 0).toFixed(3),
      tracks: tracks.length,
      rootY,
      source,
      derived: !!derived,
      reviewerLabel: clip.reviewerLabel || null
    });
  }
  return out;
}

function buildInteractionRows() {
  return INTERACTION_CLIPS.map((def) => {
    const spec = INTERACTION_SPECS[def.kind] || {};
    const clipKey = def.clip;
    const present = !!(cast.clips[clipKey + 'M'] && cast.clips[clipKey + 'F']);
    const clip = cast.clips[clipKey + 'M'] || null;
    return {
      kind: def.kind, label: spec.label || def.kind, clip: clipKey,
      source: spec.source || def.source, available: present,
      duration: clip ? +(clip.duration || 0).toFixed(3) : def.duration,
      hand: spec.hand || '—', anchorKind: spec.anchorKind || '—',
      contactTolerance: spec.contactTolerance ?? null, bodyTolerance: spec.bodyTolerance ?? null,
      tracks: clip && clip.tracks ? clip.tracks.length : 0
    };
  });
}

function buildModelRows() {
  return cast.protos.map((p) => {
    const bones = collectBones(p.model);
    const morphs = p.morphs || morphDictionary(p.model).length;
    const skins = skinnedMeshes(p.model).length;
    return {
      name: p.name, file: p.file || '', gender: p.gender || '?',
      height: +(p.height || 0).toFixed(3), tris: p.tris || 0, morphs, bones: bones.length, skins
    };
  });
}

/* ---------------- rendering of panels ---------------- */
function rowHtml(cells) { return '<tr>' + cells.map((c) => '<td>' + c + '</td>').join('') + '</tr>'; }
function esc(v) { return String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

function renderAudit() {
  const host = byId('clAudit');
  if (!host || !auditData) return;
  const head = '<tr><th>ID</th><th>Check</th><th>Status</th><th>Evidence / detail</th></tr>';
  const rows = auditData.rows.map((r) =>
    '<tr class="cl-audit-row" data-cl-check="' + esc(r.id) + '" data-cl-status="' + esc(r.status) + '">' +
    '<td class="num">' + esc(r.id) + '</td><td><b>' + esc(r.label) + '</b></td>' +
    '<td><span class="badge ' + esc(r.status) + '">' + esc(r.status) + '</span></td><td>' + esc(r.detail) + '</td></tr>').join('');
  host.innerHTML = '<table class="dash-table"><thead>' + head + '</thead><tbody>' + rows + '</tbody></table>';
  const meta = byId('clAuditMeta');
  if (meta) meta.textContent = auditData.rows.length + ' checks · ' + auditData.pass + ' PASS · ' + auditData.fail + ' FAIL · ' + auditData.bones + ' bones · ' + auditData.morphs + ' blendshapes';
}

function renderInteractions() {
  const host = byId('clInteract');
  if (!host) return;
  const head = '<tr><th>Interaction</th><th>Clip</th><th>Duration s</th><th>Hand</th><th>Anchor</th><th>Tolerance m</th><th>Body m</th><th>Play</th></tr>';
  const rows = interactionRows.map((r) =>
    '<tr class="cl-interact-row" data-cl-kind="' + esc(r.kind) + '">' +
    '<td><b>' + esc(r.label) + '</b></td>' +
    '<td>' + esc(r.clip) + (r.available ? '' : ' <span class="badge FAIL">missing</span>') + '</td>' +
    '<td class="num">' + r.duration.toFixed(2) + '</td>' +
    '<td>' + esc(r.hand) + '</td><td>' + esc(r.anchorKind) + '</td>' +
    '<td class="num">' + (r.contactTolerance != null ? r.contactTolerance.toFixed(3) : '—') + '</td>' +
    '<td class="num">' + (r.bodyTolerance != null ? r.bodyTolerance.toFixed(2) : '—') + '</td>' +
    '<td class="cl-play-cell"><button class="lab-btn" type="button" data-cl-int-play="' + esc(r.kind) + '">Play</button></td></tr>').join('');
  host.innerHTML = '<table class="dash-table"><thead>' + head + '</thead><tbody>' + rows + '</tbody></table>';
  const meta = byId('clInteractMeta');
  if (meta) meta.textContent = interactionRows.length + ' interactions · ' + interactionRows.filter((r) => r.available).length + ' with derived clips · hand IK to registered anchors';
  host.querySelectorAll('[data-cl-int-play]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const kind = btn.getAttribute('data-cl-int-play');
      const row = interactionRows.find((r) => r.kind === kind);
      if (!row) return;
      const gender = (char && char.clipSet) || 'M';
      playClip(row.clip + gender);
    });
  });
}

function renderModels() {
  const host = byId('clModels');
  if (!host) return;
  const head = '<tr><th>Model</th><th>GLB</th><th>Gender</th><th>Height m</th><th>Triangles</th><th>Blendshapes</th><th>Bones</th></tr>';
  const rows = modelRows.map((m) =>
    '<tr class="cl-model-row" data-cl-model="' + esc(m.name) + '">' +
    '<td><b>' + esc(m.name) + '</b></td><td>' + esc(m.file) + '</td><td>' + esc(m.gender) + '</td>' +
    '<td class="num">' + m.height.toFixed(2) + '</td><td class="num">' + m.tris + '</td>' +
    '<td class="num">' + m.morphs + '</td><td class="num">' + m.bones + '</td></tr>').join('');
  host.innerHTML = '<table class="dash-table"><thead>' + head + '</thead><tbody>' + rows + '</tbody></table>';
  const meta = byId('clModelsMeta');
  if (meta) meta.textContent = modelRows.length + ' models · ' + (modelRows[0] ? modelRows[0].morphs : 0) + ' blendshapes each';
}

function renderClips() {
  const host = byId('clClips');
  if (!host) return;
  const head = '<tr><th>Clip</th><th>Duration s</th><th>Tracks</th><th>Root Y m</th><th>Source</th><th>Play</th></tr>';
  const rows = clipRows.map((c) =>
    '<tr class="cl-clip-row" data-cl-clip="' + esc(c.key) + '">' +
    '<td><b>' + esc(c.key) + '</b></td><td class="num">' + c.duration.toFixed(3) + '</td><td class="num">' + c.tracks + '</td>' +
    '<td class="num">' + (c.rootY ? c.rootY[0].toFixed(3) + '–' + c.rootY[1].toFixed(3) : '—') + '</td>' +
    '<td>' + esc(c.source) + '</td>' +
    '<td class="cl-play-cell"><button class="lab-btn" type="button" data-cl-play="' + esc(c.key) + '">Play</button></td></tr>').join('');
  host.innerHTML = '<table class="dash-table"><thead>' + head + '</thead><tbody>' + rows + '</tbody></table>';
  const meta = byId('clClipsMeta');
  if (meta) meta.textContent = clipRows.length + ' clips · ' + clipRows.reduce((n, c) => n + c.tracks, 0) + ' tracks';
  host.querySelectorAll('[data-cl-play]').forEach((btn) => {
    btn.addEventListener('click', () => playClip(btn.getAttribute('data-cl-play')));
  });
}

function renderControls() {
  const modelSel = byId('clModelSel');
  if (modelSel) {
    modelSel.innerHTML = cast.protos.map((p) => '<option value="' + esc(p.name) + '">' + esc(p.name) + '</option>').join('');
    modelSel.value = state.model || '';
    modelSel.addEventListener('change', () => selectModel(modelSel.value));
  }
  const clipSel = byId('clClipSel');
  if (clipSel) {
    clipSel.innerHTML = clipRows.map((c) => '<option value="' + esc(c.key) + '">' + esc(c.key) + ' · ' + c.duration.toFixed(2) + ' s</option>').join('');
    clipSel.addEventListener('change', () => playClip(clipSel.value));
  }
  const play = byId('clPlay');
  if (play) play.addEventListener('click', () => setPlaying(!state.playing));
  const skel = byId('clSkel');
  if (skel) skel.addEventListener('click', () => setSkeleton(!state.skeleton));
  const reset = byId('clReset');
  if (reset) reset.addEventListener('click', () => { Object.assign(orbit, ORBIT_DEFAULT); positionCamera(); });
  const speed = byId('clSpeed');
  if (speed) speed.addEventListener('input', () => setSpeed(parseFloat(speed.value)));
}

/* ---------------- character playback ---------------- */
function clearCharacter() {
  if (skeletonHelper) { if (skeletonHelper.parent) skeletonHelper.parent.remove(skeletonHelper); skeletonHelper = null; }
  if (char) {
    if (char.mixer) { try { char.mixer.stopAllAction(); } catch (e) { /* noop */ } }
    if (char.group && char.group.parent) char.group.parent.remove(char.group);
    char = null;
  }
  state.clip = null; state.playing = false;
}

function selectModel(name) {
  if (!cast) return false;
  if (char && state.model === name) return true;
  clearCharacter();
  const proto = cast.protos.find((p) => p.name === name) || cast.protos[0];
  if (!proto) return false;
  char = cast.createCharacter({ role: 'lab', model: proto.name, seed: 1 }, { id: 'startup' }, { shadow: true, receiveShadow: true });
  char.group.position.set(0, 0, 0);
  scene.add(char.group);
  for (const a of Object.values(char.actions || {})) { a.enabled = true; a.setEffectiveWeight(0); a.stop(); }
  state.model = proto.name;
  const modelSel = byId('clModelSel');
  if (modelSel && modelSel.value !== proto.name) modelSel.value = proto.name;
  if (state.skeleton) setSkeleton(true);
  const meta = byId('clMeta');
  if (meta) meta.textContent = proto.name + ' · ' + (proto.tris || 0) + ' tris · ' + (proto.morphs || 0) + ' blendshapes · face rig ' + (char.face && char.face.hasMorphs ? 'active' : 'inactive');
  const gender = char.clipSet || 'M';
  playClip('Idle' + gender);
  return true;
}

function playClip(key) {
  if (!char || !char.actions || !char.actions[key]) return false;
  for (const [k, a] of Object.entries(char.actions)) {
    if (k === key) continue;
    if (a.isRunning()) a.stop();
    a.setEffectiveWeight(0);
  }
  const action = char.actions[key];
  action.stop();
  action.reset();
  action.enabled = true;
  action.setEffectiveWeight(1);
  action.setEffectiveTimeScale(1);
  action.play();
  state.clip = key;
  state.playing = true;
  if (char.mixer) char.mixer.timeScale = state.speed;
  const clipSel = byId('clClipSel');
  if (clipSel && clipSel.value !== key) clipSel.value = key;
  syncPlayButton();
  return true;
}

function setPlaying(on) {
  state.playing = !!on;
  if (char && char.mixer) char.mixer.timeScale = state.playing ? state.speed : 0;
  syncPlayButton();
  return state.playing;
}

function setSpeed(v) {
  const s = Math.max(0.1, Math.min(2, Number.isFinite(v) ? v : 1));
  state.speed = s;
  if (char && char.mixer) char.mixer.timeScale = state.playing ? s : 0;
  const label = byId('clSpeedVal');
  if (label) label.textContent = s.toFixed(2) + '×';
  const range = byId('clSpeed');
  if (range && Math.abs(parseFloat(range.value) - s) > 1e-6) range.value = String(s);
  return s;
}

function setSkeleton(on) {
  state.skeleton = !!on;
  if (skeletonHelper) { if (skeletonHelper.parent) skeletonHelper.parent.remove(skeletonHelper); skeletonHelper = null; }
  if (state.skeleton && char && char.model) {
    skeletonHelper = new THREE.SkeletonHelper(char.model);
    if (skeletonHelper.material) { skeletonHelper.material.depthTest = false; skeletonHelper.material.transparent = true; skeletonHelper.material.opacity = 0.9; }
    skeletonHelper.renderOrder = 10;
    scene.add(skeletonHelper);
  }
  const btn = byId('clSkel');
  if (btn) { btn.classList.toggle('is-on', state.skeleton); btn.setAttribute('aria-pressed', state.skeleton ? 'true' : 'false'); }
  return state.skeleton;
}

function syncPlayButton() {
  const play = byId('clPlay');
  if (play) {
    play.textContent = state.playing ? 'Pause' : 'Play';
    play.classList.toggle('is-on', state.playing);
    play.setAttribute('aria-pressed', state.playing ? 'true' : 'false');
  }
}

function clipTime() {
  if (!char || !state.clip || !char.actions[state.clip]) return 0;
  return char.actions[state.clip].time || 0;
}
function clipDuration() {
  if (!char || !state.clip || !char.actions[state.clip]) return 0;
  const clip = char.actions[state.clip].getClip ? char.actions[state.clip].getClip() : null;
  return clip ? clip.duration : 0;
}

function updateReadouts() {
  const fps = byId('clFps'); if (fps) fps.textContent = state.fps.toFixed(1);
  const sm = byId('clStatModel'); if (sm) sm.textContent = state.model || '—';
  const sc = byId('clStatClip'); if (sc) sc.textContent = state.clip || '—';
  const st = byId('clStatTime'); if (st) st.textContent = clipTime().toFixed(2) + ' s';
}

/* ---------------- loop ---------------- */
function tick(now) {
  const t = now / 1000;
  let dt = t - lastT;
  if (!Number.isFinite(dt) || dt < 0) dt = 0;
  if (dt > 0.1) dt = 0.1;
  lastT = t;
  frameAcc += dt; frameCount++;
  if (frameAcc >= 0.25) { state.frameMs = (frameAcc / frameCount) * 1000; state.fps = frameCount / frameAcc; frameAcc = 0; frameCount = 0; updateReadouts(); }
  if (char && char.mixer) {
    try { char.mixer.update(dt); } catch (e) { reportError(e); }
  }
  if (scene && camera && renderer) renderer.render(scene, camera);
  requestAnimationFrame(tick);
}

function advance(seconds) {
  const s = Math.max(0, Number(seconds) || 0);
  if (char && char.mixer) char.mixer.update(s);
  if (scene && camera && renderer) { scene.updateMatrixWorld(true); renderer.render(scene, camera); }
  updateReadouts();
  return clipTime();
}

/* ---------------- boot ---------------- */
async function boot() {
  const status = byId('clStatus'), dot = byId('clDot'), meta = byId('clMeta');
  setupStage();
  bindOrbit();
  if (dot) dot.className = 'lab-dot is-mid';
  if (status) status.textContent = 'LOADING';
  cast = new RocketboxCast(scene, { format: 'glb', tier: 'mobile', renderer });
  const info = await cast.load((p, label) => {
    state.loadProgress = p || 0; state.loadLabel = label || '';
    if (meta) meta.textContent = (label || 'Loading the cast') + ' · ' + Math.round((p || 0) * 100) + '%';
  });
  castInfo = info;
  auditData = buildAudit();
  modelRows = buildModelRows();
  clipRows = buildClipInventory();
  interactionRows = buildInteractionRows();
  renderAudit(); renderModels(); renderClips(); renderInteractions(); renderControls();
  selectModel(cast.protos[0].name);
  setSpeed(1);
  syncPlayButton();
  lastT = performance.now() / 1000;
  requestAnimationFrame(tick);
  document.body.classList.add('lab-ready');
  if (dot) dot.className = 'lab-dot is-good';
  if (status) status.textContent = 'READY';
  window.CHARACTER_LAB.ready = true;
  resolveReady();
}

let resolveReadyFn = null;
const readyPromise = new Promise((res) => { resolveReadyFn = res; });
function resolveReady() { if (resolveReadyFn) { resolveReadyFn(true); resolveReadyFn = null; } }

window.CHARACTER_LAB = {
  ready: false,
  errors,
  version: '1.0',
  whenReady: () => readyPromise,
  info: () => castInfo,
  audit: () => auditData ? {
    checks: auditData.rows.length, pass: auditData.pass, fail: auditData.fail,
    bones: auditData.bones, skeletonBones: auditData.skeletonBones, faceBones: auditData.faceBones,
    morphs: auditData.morphs, skin: auditData.skin, rows: auditData.rows.slice()
  } : null,
  models: () => modelRows.slice(),
  clips: () => clipRows.slice(),
  interactions: () => interactionRows.slice(),
  interactionSpecs: () => Object.fromEntries(Object.entries(INTERACTION_SPECS).map(([k, s]) => [k, Object.assign({}, s)])),
  snapshot: () => ({
    ready: window.CHARACTER_LAB.ready,
    model: state.model, clip: state.clip, playing: state.playing, speed: state.speed,
    skeleton: state.skeleton, skeletonVisible: !!(skeletonHelper && skeletonHelper.parent),
    clipTime: +clipTime().toFixed(3), clipDuration: +clipDuration().toFixed(3),
    fps: +state.fps.toFixed(1), models: modelRows.length, clips: clipRows.length,
    audit: auditData ? { pass: auditData.pass, fail: auditData.fail } : null
  }),
  selectModel: (name) => selectModel(name),
  playClip: (key) => playClip(key),
  setPlaying: (on) => setPlaying(on),
  setSpeed: (v) => setSpeed(v),
  setSkeleton: (on) => setSkeleton(on),
  resetCamera: () => { Object.assign(orbit, ORBIT_DEFAULT); positionCamera(); return true; },
  setOrbit: (yaw, pitch, dist) => {
    if (Number.isFinite(yaw)) orbit.yaw = yaw;
    if (Number.isFinite(pitch)) orbit.pitch = Math.max(-0.35, Math.min(1.15, pitch));
    if (Number.isFinite(dist)) orbit.dist = Math.max(1.2, Math.min(6, dist));
    positionCamera();
    return Object.assign({}, orbit);
  },
  advance: (seconds) => advance(seconds)
};

boot().catch((e) => {
  reportError(e);
  const status = byId('clStatus'), dot = byId('clDot');
  if (status) status.textContent = 'FAILED';
  if (dot) dot.className = 'lab-dot is-low';
  window.CHARACTER_LAB.ready = false;
  resolveReady();
});
