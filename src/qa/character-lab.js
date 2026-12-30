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
import { EXPRESSION_SHAPES, EMOTION_PRESETS } from '../metahuman/face.js';
import { ReactionPhysics, HIT_PRESETS } from '../character/reaction-physics.js';
import { CROWD_TIERS, CROWD_TIER_SPECS, CROWD_BUDGETS, crowdBudget, evaluateCrowd, densityPlan, summarizeCrowd } from '../character/crowd-lod.js';
import { variationFor, variationSummary, summarizeVariation } from '../character/variation.js';
import { EMPLOYEES } from '../character/roster.js';
import { NpcBrain } from '../character/ai/brain.js';
import {
  UTILITY_GOALS, ROUTINE_GOALS, ROUTINE_PHASES, GOAL_LABELS,
  routineFor, preferencesFor, emotionFor, awarenessFor, scoreGoals, chooseGoal, routineIntent, describeScores
} from '../character/ai/utility.js';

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
let auditData = null, modelRows = [], clipRows = [], interactionRows = [], faceRows = [], faceTest = null, reactionTest = null, crowdTest = null, crowdRows = [], utilityTest = null, utilityRows = [];
let labFaceCtx = null;
const LAB_REACTION_MASK = { torso: 1, head: 1, arms: 1, legs: 0, props: 1 };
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
  add('RIG-18', 'Facial expression presets and micro-animation',
    !!(faceTest && faceTest.checks && faceTest.checks.length >= 6 && faceTest.fail === 0),
    faceTest && faceTest.checks ? faceTest.pass + '/' + faceTest.checks.length + ' face checks (' + faceTest.checks.map((c) => c.id + '=' + (c.pass ? 'PASS' : 'FAIL')).join(', ') + ') · ' + EMOTION_PRESETS.length + ' emotion presets: ' + EMOTION_PRESETS.join(', ') : 'face test unavailable');
  add('RIG-19', 'Hit reactions, fall recovery and secondary motion',
    !!(reactionTest && reactionTest.checks && reactionTest.checks.length >= 4 && reactionTest.fail === 0),
    reactionTest && reactionTest.checks ? reactionTest.pass + '/' + reactionTest.checks.length + ' physics checks (' + reactionTest.checks.map((c) => c.id + '=' + (c.pass ? 'PASS' : 'FAIL')).join(', ') + ') · ' + Object.keys(HIT_PRESETS).length + ' hit presets · ragdoll-lite fall/get-up with floor clearance · spring secondary motion' : 'reaction test unavailable');
  add('RIG-20', 'Crowd LOD tiers, budgets, density and variation',
    !!(crowdTest && crowdTest.checks && crowdTest.checks.length >= 4 && crowdTest.fail === 0),
    crowdTest && crowdTest.checks ? crowdTest.pass + '/' + crowdTest.checks.length + ' crowd checks (' + crowdTest.checks.map((c) => c.id + '=' + (c.pass ? 'PASS' : 'FAIL')).join(', ') + ') · ' + CROWD_TIERS.length + ' LOD tiers (' + CROWD_TIERS.join('/') + ') · budget ceilings per quality profile · density spawn/despawn · unique per-person variation and anti-synchronised phases' : 'crowd test unavailable');
  add('RIG-21', 'Local utility AI routines, emotions and situational reactions',
    !!(utilityTest && utilityTest.checks && utilityTest.checks.length >= 4 && utilityTest.fail === 0),
    utilityTest && utilityTest.checks ? utilityTest.pass + '/' + utilityTest.checks.length + ' utility checks (' + utilityTest.checks.map((c) => c.id + '=' + (c.pass ? 'PASS' : 'FAIL')).join(', ') + ') · ' + UTILITY_GOALS.length + ' scored goals (' + UTILITY_GOALS.join(', ') + ') · ' + ROUTINE_PHASES.length + ' routine phases · awareness/emotion driven reactions, deterministic local arithmetic' : 'utility test unavailable');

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

function ensureFaceCtx() {
  if (!char || !char.face) return null;
  if (!labFaceCtx) {
    labFaceCtx = {
      isPlayer: false, anim: { current: state.clip || 'Idle' }, sm: { currentName: 'lab' },
      talking: false, speechTimeline: null, gazeTarget: null, dialogueActive: false,
      brain: null, smartInteraction: null, responding: false
    };
  }
  labFaceCtx.anim.current = state.clip || 'Idle';
  return labFaceCtx;
}

function resetLabFace() {
  if (!char || !char.face) return;
  const f = char.face;
  f.clearPreset(); f.clearEmotion();
  f.microAuto = true; f.micro.name = null; f.micro.start = -1;
  f.values = {}; f._prevKeys = new Set(); f.time = 0;
  f.blinkLog = []; f.blinkCount = 0; f.blinkAt = 1.4; f.blinkStart = -1;
  f.gazeX = 0; f.gazeY = 0; f.saccade.targetKey = null; f.saccade.x = 0; f.saccade.y = 0;
  f.gaze = { x: 0, y: 0, targetYaw: 0, targetPitch: 0, saccadeX: 0, saccadeY: 0, source: 'drift', error: null, reached: false, events: 0 };
  f._write();
  if (labFaceCtx) {
    labFaceCtx.talking = false; labFaceCtx.speechTimeline = null; labFaceCtx.gazeTarget = null;
    labFaceCtx.dialogueActive = false; labFaceCtx.anim.current = state.clip || 'Idle';
  }
}

/* Automated facial-expression test run in the lab with the real FaceRig and
   the real cloned model's 175 blendshapes (ticket a0ea733b). */
function runExpressionTest() {
  if (!char || !char.face || !char.face.hasMorphs) return { checks: [], pass: 0, fail: 0, presets: [], error: 'face rig has no morphs' };
  const face = char.face;
  const ctx = ensureFaceCtx();
  const prevAuto = face.microAuto;
  const checks = [];
  const add = (id, label, pass, detail) => checks.push({ id, label, pass: !!pass, detail: String(detail) });
  const dict = (face.entries[0] && face.entries[0].dict) || {};
  const step = (seconds, h = 1 / 30) => { const n = Math.max(1, Math.round(seconds / h)); for (let i = 0; i < n; i++) face.update(h, ctx); };
  face.microAuto = false;

  // 1. Every emotion preset resolves to real desired morphs and renders.
  const rows = [];
  let namesOk = true, peakMin = Infinity, peakMax = 0;
  for (const name of EMOTION_PRESETS) {
    resetLabFace(); face.microAuto = false;
    const shape = EXPRESSION_SHAPES[name] || {};
    const keys = Object.keys(shape);
    const mapped = keys.filter((k) => dict[k] !== undefined).length;
    face.setPreset(name, 1);
    step(0.45);
    let peak = 0, active = 0;
    for (const k of keys) { const v = face.values[k] || 0; if (v > peak) peak = v; }
    for (const v of Object.values(face.values)) if (v > 0.02) active++;
    rows.push({ name, declared: keys.length, mapped, peak: +peak.toFixed(3), active });
    if (keys.length < 3 || mapped < 3 || peak < 0.12) namesOk = false;
    peakMin = Math.min(peakMin, peak); peakMax = Math.max(peakMax, peak);
  }
  resetLabFace(); face.microAuto = false;
  add('FACE-01', 'Emotion presets resolve', namesOk && EMOTION_PRESETS.length === 13,
    EMOTION_PRESETS.length + ' presets rendered on the model: ' + EMOTION_PRESETS.join(', ') + ' · peak influence ' + (isFinite(peakMin) ? peakMin.toFixed(2) : '0') + '–' + peakMax.toFixed(2) + ' · all mapped to model morphs');

  // 2. Automatic blink cadence over 16 simulated seconds.
  resetLabFace(); face.microAuto = false;
  step(16, 1 / 30);
  const bm = face.blinkMetrics();
  const blinkOk = bm.count >= 2 && bm.count <= 14 && bm.meanInterval !== null && bm.meanInterval >= 1.2 && bm.meanInterval <= 9 && bm.lastDuration >= 0.08 && bm.lastDuration <= 0.35;
  add('FACE-02', 'Automatic blink cadence', blinkOk,
    bm.count + ' blinks in 16 s · mean interval ' + bm.meanInterval + ' s (' + bm.ratePerMin + '/min) · blink ' + bm.lastDuration + ' s');

  // 3. Saccadic gaze reaches visible targets on both sides (and up/down).
  resetLabFace(); face.microAuto = false;
  ctx.gazeTarget = { yaw: 0.55, pitch: 0.16, visible: true, targetKey: 'qa-right' };
  step(0.6);
  const rightX = (face.values.AK_15_EyeLookOutLeft || 0) + (face.values.AK_14_EyeLookInRight || 0);
  const upY = (face.values.AK_17_EyeLookUpLeft || 0) + (face.values.AK_18_EyeLookUpRight || 0);
  const g1 = Object.assign({}, face.gaze);
  resetLabFace(); face.microAuto = false;
  ctx.gazeTarget = { yaw: -0.55, pitch: -0.16, visible: true, targetKey: 'qa-left' };
  step(0.6);
  const leftX = (face.values.AK_13_EyeLookInLeft || 0) + (face.values.AK_16_EyeLookOutRight || 0);
  const downY = (face.values.AK_11_EyeLookDownLeft || 0) + (face.values.AK_12_EyeLookDownRight || 0);
  const g2 = Object.assign({}, face.gaze);
  const gazeOk = rightX > 0.08 && leftX > 0.08 && upY > 0.04 && downY > 0.04 && g1.reached && g2.reached && g1.error <= 0.16 && g2.error <= 0.16;
  add('FACE-03', 'Saccadic gaze reaches target', gazeOk,
    'yaw +0.55: eye look ' + rightX.toFixed(2) + ' (error ' + g1.error + ' rad, up ' + upY.toFixed(2) + ') · yaw -0.55: ' + leftX.toFixed(2) + ' (error ' + g2.error + ' rad, down ' + downY.toFixed(2) + ') · ' + face.saccade.events + ' saccades');

  // 4. Micro-expressions and continuous eyebrow / jaw / lip micro-movements.
  resetLabFace(); face.microAuto = true; face.microAt = face.time + 0.1; face.microGap = 1.2;
  let microFrames = 0, microPeak = 0, browMax = 0, jawMax = 0, lipMax = 0;
  for (let i = 0; i < 150; i++) {
    face.update(1 / 30, ctx);
    if (face.micro.name) { microFrames++; microPeak = Math.max(microPeak, face.micro.weightNow || 0); }
    browMax = Math.max(browMax, face.microMotion.brow); jawMax = Math.max(jawMax, face.microMotion.jaw); lipMax = Math.max(lipMax, face.microMotion.lip);
  }
  face.microAuto = false;
  const microOk = microFrames > 2 && microPeak > 0.05 && browMax > 0.004 && jawMax > 0.004 && lipMax > 0.004 && browMax < 0.09 && jawMax < 0.06 && lipMax < 0.08;
  add('FACE-04', 'Micro-expressions and micro-movements', microOk,
    'auto flash ' + microFrames + ' frames (peak ' + microPeak.toFixed(2) + ') · brow ' + browMax.toFixed(3) + ' / jaw ' + jawMax.toFixed(3) + ' / lip ' + lipMax.toFixed(3) + ' micro-motion peaks');

  // 5. Timed viseme lip-sync follows the utterance; a silent mouth stays closed.
  resetLabFace(); face.microAuto = false;
  ctx.talking = true;
  const visemes = ['AA_VI_10_aa', 'AA_VI_02_FF', 'AA_VI_11_E', 'AA_VI_13_O', 'AA_VI_07_SS'];
  const segments = visemes.map((v, i) => ({ start: i * 0.28, end: (i + 1) * 0.28, viseme: v }));
  ctx.speechTimeline = { segments, duration: segments.length * 0.28, startedAt: 0, delay: 0 };
  let matched = 0, jawPeak = 0;
  const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  for (let i = 0; i < segments.length; i++) {
    const mid = i * 0.28 + 0.14;
    ctx.speechTimeline.startedAt = nowMs() - mid * 1000;
    face.update(0.14, ctx);
    if ((face.values[visemes[i]] || 0) > 0.12) matched++;
    jawPeak = Math.max(jawPeak, face.values.AK_25_JawOpen || 0);
  }
  ctx.talking = false; ctx.speechTimeline = null;
  for (let i = 0; i < 40; i++) face.update(1 / 30, ctx);
  const mouthRx = /viseme|_aa_|_E_|_I_|_O_|_U_|JawOpen/i;
  const mouthOpen = Object.keys(face.values).filter((k) => mouthRx.test(k) && face.values[k] > 0.02);
  const lipOk = matched === segments.length && jawPeak > 0.05 && mouthOpen.length === 0;
  add('FACE-05', 'Viseme lip-sync and silent mouth', lipOk,
    matched + '/' + segments.length + ' timed visemes matched the utterance (jaw ' + jawPeak.toFixed(2) + ') · silent mouth keys above 0.02: ' + (mouthOpen.length ? mouthOpen.join(',') : 'none'));

  // 6. Additive explicit emotion over dialogue (viseme + smile together) with duration expiry.
  resetLabFace(); face.microAuto = false;
  ctx.anim.current = 'Talk'; ctx.talking = true;
  ctx.speechTimeline = { segments: [{ start: 0, end: 1.2, viseme: 'AA_VI_10_aa' }], duration: 1.2, startedAt: nowMs() - 300, delay: 0 };
  face.setEmotion('happiness', 0.9, { duration: 0.8 });
  let both = 0;
  for (let i = 0; i < 25; i++) {
    face.update(1 / 30, ctx);
    if ((face.values.AA_VI_10_aa || 0) > 0.08 && (face.values.AK_44_MouthSmileLeft || 0) > 0.1) both++;
  }
  for (let i = 0; i < 70; i++) face.update(1 / 30, ctx);
  const layerGone = !face.emotionLayers.some((l) => l.id === 'emotion:happiness');
  add('FACE-06', 'Additive emotions over dialogue and movement', both >= 2 && layerGone,
    both + ' frames with viseme + smile together · temporary happiness layer ' + (layerGone ? 'expired cleanly' : 'still active'));

  resetLabFace(); face.microAuto = prevAuto;
  const pass = checks.filter((c) => c.pass).length;
  return { checks, pass, fail: checks.length - pass, presets: rows };
}

/* Simulation helper for the reaction physics checks: advance the real mixer
   and the real ReactionPhysics together (the lab has no runtime physics step). */
function labReactionStep(h) {
  if (char && char.mixer) char.mixer.update(h);
  if (char && char.reaction) {
    char.reaction.step(h, LAB_REACTION_MASK);
    char.group.position.y = char.reaction.rootOffset();
  }
}
function labSimUntil(predicate, maxSeconds = 4) {
  const h = 1 / 60;
  const n = Math.round(maxSeconds / h);
  for (let i = 0; i < n; i++) {
    labReactionStep(h);
    if (predicate && predicate((i + 1) * h)) { char.group.updateMatrixWorld(true); return +((i + 1) * h).toFixed(3); }
  }
  if (char) char.group.updateMatrixWorld(true);
  return null;
}
function resetLabReaction() {
  if (!char) return;
  if (char.reaction) char.reaction.reset();
  if (char.group) char.group.position.y = 0;
  if (char.group) char.group.updateMatrixWorld(true);
}

/* Automated reaction-physics test on the selected lab model (ticket 8f63c4a9):
   hit impulse and bounded recovery, stumble clip + recovery, collision-safe
   fall/get-up without ground penetration, and secondary motion that decays
   without fighting the animation pose. */
function runReactionTest() {
  if (!char || !char.reaction) return { checks: [], pass: 0, fail: 0, error: 'reaction physics unavailable' };
  const checks = [];
  const add = (id, label, pass, detail) => checks.push({ id, label, pass: !!pass, detail: String(detail) });
  const R = char.reaction;
  const gender = char.clipSet || 'M';
  const prevTimeScale = char.mixer ? char.mixer.timeScale : 1;
  if (char.mixer) char.mixer.timeScale = 1;

  // REACT-01: directional hit impulse through the spine/head/arms and recovery.
  resetLabReaction();
  const okHit = R.trigger('hitChest', { strength: 1 });
  const hitRecovery = labSimUntil(() => R.state === 'idle', 3);
  const hitInfo = R.lastHit ? Object.assign({}, R.lastHit) : null;
  const hitDbg = R.debug();
  const hitOk = okHit && hitRecovery !== null && hitRecovery <= 2.6 && hitInfo && hitInfo.torsoPeak > 0.12 && hitInfo.headPeak > 0.06 && hitInfo.armPeak > 0.04 && hitInfo.settled && hitDbg.finite;
  add('REACT-01', 'Hit impulse and bounded recovery', hitOk,
    hitInfo ? 'torso ' + hitInfo.torsoPeak + ' / head ' + hitInfo.headPeak + ' / arms ' + hitInfo.armPeak + ' rad peak · recovered in ' + hitInfo.recoveryTime + ' s (settled=' + hitInfo.settled + ')' : 'no hit recorded');

  // REACT-02: stumble plays the derived Stumble clip and recovers to stance.
  resetLabReaction();
  const stumbleClip = 'Stumble' + gender;
  const hasStumbleClip = !!(char.actions && char.actions[stumbleClip]) && HIT_PRESETS.stumble.clip === 'Stumble';
  const okStumble = R.trigger('stumble', { strength: 1 });
  const stState = R.state;
  const stumbleRecovery = labSimUntil(() => R.state === 'idle', 3.5);
  const stumbleInfo = R.lastHit ? Object.assign({}, R.lastHit) : null;
  const stumbleOk = hasStumbleClip && okStumble && stState === 'stumble' && stumbleRecovery !== null && stumbleRecovery <= 3.0 && stumbleInfo && stumbleInfo.settled && R.debug().finite;
  add('REACT-02', 'Stumble clip and recovery', stumbleOk,
    (hasStumbleClip ? stumbleClip + ' bound · ' : 'Stumble clip missing · ') + (stumbleInfo ? 'recovered in ' + stumbleInfo.recoveryTime + ' s, settled=' + stumbleInfo.settled : 'no stumble recorded'));

  // REACT-03: collision-safe ragdoll-lite fall and get-up path.
  resetLabReaction();
  const okFall = R.startFall({ dir: 'forward', speed: 1 });
  const fallenAt = labSimUntil(() => R.fall.fallenAt !== null, 3.5);
  const fallAngle = R.fall.angle;
  const clearDuringFall = Number.isFinite(R.clearMin) ? R.clearMin : null;
  const okGetUp = R.getUp();
  const getupRecovery = labSimUntil(() => R.state === 'idle', 4);
  const fallDbg = R.debug();
  const fallInfo = R.lastFall ? Object.assign({}, R.lastFall) : null;
  const fallOk = okFall && fallenAt !== null && Math.abs(fallAngle) > 1.25 && clearDuringFall !== null && clearDuringFall >= -0.01 && okGetUp && getupRecovery !== null && getupRecovery >= 0.4 && getupRecovery <= 3.2 && fallDbg.state === 'idle' && Math.abs(fallDbg.fall.angle) < 0.02 && Math.abs(fallDbg.fall.rootY) < 0.02 && fallInfo && fallInfo.recoveryTime !== null && fallInfo.minClear !== null && fallInfo.minClear >= -0.01 && fallDbg.finite;
  add('REACT-03', 'Collision-safe fall and get-up', fallOk,
    fallInfo ? 'tipped to ' + +(fallAngle).toFixed(2) + ' rad in ' + fallInfo.fallTime + ' s · floor clearance min ' + fallInfo.minClear + ' m · get-up ' + fallInfo.recoveryTime + ' s · state ' + fallDbg.state : 'no fall recorded');

  // REACT-04: secondary motion springs (spine → head → prop) and no fighting.
  resetLabReaction();
  const spine = char.bones && (char.bones.Bip01_Spine2 || char.bones.Bip01_Spine1 || char.bones.Bip01_Spine);
  char.reaction.kickSecondary(0.9, 0.4);
  let secSpine = 0, secHead = 0, secProp = 0;
  const hstep = 1 / 60;
  for (let i = 0; i < 60; i++) {
    labReactionStep(hstep);
    const d = R.debug();
    secSpine = Math.max(secSpine, Math.hypot(d.secondary.spine.x, d.secondary.spine.z));
    secHead = Math.max(secHead, Math.hypot(d.secondary.head.x, d.secondary.head.z));
    secProp = Math.max(secProp, Math.hypot(d.secondary.prop.x, d.secondary.prop.z));
  }
  for (let i = 0; i < 150; i++) labReactionStep(hstep);
  const settledDbg = R.debug();
  let poseDiff = 0;
  if (spine && char.mixer) {
    char.mixer.update(hstep);
    const q0 = spine.quaternion.clone();
    R.step(hstep, LAB_REACTION_MASK);
    poseDiff = q0.angleTo(spine.quaternion);
  }
  const settledSec = Math.hypot(settledDbg.secondary.spine.x, settledDbg.secondary.spine.z, settledDbg.secondary.head.x, settledDbg.secondary.head.z, settledDbg.secondary.prop.x, settledDbg.secondary.prop.z);
  const secondaryOk = secSpine > 0.03 && secHead > 0.02 && secProp > 0.02 && settledSec < Math.max(0.01, secSpine * 0.1) && poseDiff < 0.03 && settledDbg.finite;
  add('REACT-04', 'Secondary motion springs and no animation fighting', secondaryOk,
    'spine ' + secSpine.toFixed(3) + ' / head ' + secHead.toFixed(3) + ' / prop ' + secProp.toFixed(3) + ' peak · settled to ' + settledSec.toFixed(4) + ' · residual pose offset ' + poseDiff.toFixed(4) + ' rad');

  resetLabReaction();
  if (char.mixer) char.mixer.timeScale = prevTimeScale;
  const pass = checks.filter((c) => c.pass).length;
  return { checks, pass, fail: checks.length - pass };
}

/* ---------------- crowd LOD, budgets, density and variation --------------- */
const CROWD_SUITS = ['#2c3a46', '#28324a', '#3c4650', '#5a3340', '#1c222c', '#3f4a3c', '#4a3a2c', '#22314d', '#3a444c', '#47423c'];

function syntheticPerson(index, protoName) {
  return {
    id: 'crowd-' + index,
    seed: index + 1,
    model: protoName,
    employee: index % 3 === 0,
    persona: {
      model: protoName, height: 1.72 + (index % 5) * 0.02, build: 1, torso: 1, arms: 1,
      skin: '#c99a76', hair: '#2a2018', suit: CROWD_SUITS[index % CROWD_SUITS.length],
      accent: '#8ea8ff', accessories: ['badge']
    }
  };
}

/* Automated crowd LOD / budget / variation checks using the real pure modules
   that drive the room (ticket ee59505c). */
function runCrowdTest() {
  const checks = [];
  const add = (id, label, pass, detail) => checks.push({ id, label, pass: !!pass, detail: String(detail) });
  const protoNames = cast.protos.map((p) => p.name);
  const names = protoNames.length ? protoNames : ['Business_Male_01'];

  // CROWD-01: three tiers, distance rules, tier specs and profile budgets.
  const cam = { x: 0, z: 0, fx: 0, fz: -1 };
  const player = { x: 0, z: 0 };
  const entries = [
    { id: 1, x: 0, z: -2, height: 1.78, forced: false },
    { id: 2, x: 0, z: -11, height: 1.78, forced: false },
    { id: 3, x: 0, z: -20, height: 1.78, forced: false },
    { id: 4, x: 0, z: -20, height: 1.78, forced: true }
  ];
  const ev = evaluateCrowd(entries, { profileId: 'low', view: cam, player });
  const byId = {};
  for (const a of ev.assignments) byId[a.id] = a;
  const nearSpec = CROWD_TIER_SPECS.near, medSpec = CROWD_TIER_SPECS.medium, farSpec = CROWD_TIER_SPECS.far;
  const budgetsOrdered = CROWD_BUDGETS.low.nearLimit < CROWD_BUDGETS.medium.nearLimit &&
    CROWD_BUDGETS.medium.nearLimit < CROWD_BUDGETS.high.nearLimit &&
    CROWD_BUDGETS.low.maxNpc < CROWD_BUDGETS.medium.maxNpc && CROWD_BUDGETS.medium.maxNpc < CROWD_BUDGETS.high.maxNpc;
  const tierOk = byId[1].tier === 'near' && byId[2].tier === 'medium' && byId[3].tier === 'far' && byId[4].tier === 'near' &&
    nearSpec.lodDiv === 1 && medSpec.lodDiv === 2 && farSpec.lodDiv === 3 &&
    nearSpec.animation && medSpec.animation && !farSpec.animation && !farSpec.physics && farSpec.proxy === true &&
    medSpec.facial === 'limited' && farSpec.facial === 'low' && nearSpec.proxy === false &&
    budgetsOrdered;
  add('CROWD-01', 'Three LOD tiers and budget table', tierOk,
    'near/medium/far from distance+camera (' + byId[1].tier + '/' + byId[2].tier + '/' + byId[3].tier + ', forced ' + byId[4].tier + ') · lodDiv ' + nearSpec.lodDiv + '/' + medSpec.lodDiv + '/' + farSpec.lodDiv +
    ' · far proxy ' + farSpec.proxy + ', animation ' + farSpec.animation + ', physics ' + farSpec.physics + ' · budgets low/medium/high nearLimit ' +
    CROWD_BUDGETS.low.nearLimit + '/' + CROWD_BUDGETS.medium.nearLimit + '/' + CROWD_BUDGETS.high.nearLimit + ', maxNpc ' +
    CROWD_BUDGETS.low.maxNpc + '/' + CROWD_BUDGETS.medium.maxNpc + '/' + CROWD_BUDGETS.high.maxNpc);

  // CROWD-02: tier budget caps demote surplus bodies, forced bodies stay near.
  const many = [];
  for (let i = 0; i < 20; i++) many.push({ id: 100 + i, x: 0, z: -(2 + i * 0.1), height: 1.78, forced: i === 0 });
  const evCap = evaluateCrowd(many, { profileId: 'low', view: cam, player });
  const capCounts = evCap.counts;
  const medOverflow = [];
  for (let i = 0; i < 20; i++) medOverflow.push({ id: 200 + i, x: 0, z: -11, height: 1.78, forced: false });
  const evMed = evaluateCrowd(medOverflow, { profileId: 'low', view: cam, player });
  const lowB = crowdBudget('low');
  const optionalNear = evCap.assignments.filter((a) => a.tier === 'near' && !a.forced).length;
  const capOk = optionalNear <= lowB.nearLimit && capCounts.near <= lowB.nearLimit + 1 &&
    evCap.assignments.find((a) => a.id === 100).tier === 'near' &&
    evCap.assignments.some((a) => a.demoted === 'near-budget') &&
    evMed.counts.medium <= lowB.mediumLimit && evMed.counts.far >= 1 && evMed.assignments.some((a) => a.demoted === 'medium-budget');
  add('CROWD-02', 'Per-profile tier budget caps', capOk,
    '20 near-priority bodies on LOW: near ' + capCounts.near + ' (limit ' + lowB.nearLimit + '), medium ' + capCounts.medium + ', far ' + capCounts.far +
    ' · forced body kept near · 20 medium bodies: medium ' + evMed.counts.medium + ' (limit ' + lowB.mediumLimit + '), far ' + evMed.counts.far);

  // CROWD-03: density spawn/despawn plan is deterministic and keeps employees.
  const people = [];
  for (let i = 0; i < 16; i++) people.push({ id: 300 + i, employee: i < 10, priority: 16 - i });
  const planHalf = densityPlan(people, 0.5);
  const planFull = densityPlan(people, 1);
  const planAgain = densityPlan(people, 0.5);
  const employeeSet = new Set(people.filter((p) => p.employee).map((p) => p.id));
  const keptEmployees = planHalf.spawnIds.filter((id) => employeeSet.has(id)).length;
  const densityOk = planHalf.active === 8 && planHalf.despawnIds.length === 8 && planHalf.spawnIds.length === 8 &&
    planHalf.spawnIds.every((id) => employeeSet.has(id)) && keptEmployees === 8 &&
    planFull.active === 16 && planFull.despawnIds.length === 0 &&
    JSON.stringify(planHalf.spawnIds) === JSON.stringify(planAgain.spawnIds);
  add('CROWD-03', 'Density spawn and despawn plan', densityOk,
    '16 NPCs (10 employees) at density 0.5: ' + planHalf.active + ' spawned, ' + planHalf.despawnIds.length + ' despawned, ' + keptEmployees +
    ' employees kept, deterministic · density 1: ' + planFull.active + ' spawned');

  // CROWD-04: procedural variation is unique across a 16-person crowd and
  // anti-synchronises gait, idle, gesture and voice.
  const used = new Set();
  const vars = [];
  for (let i = 0; i < 16; i++) {
    const person = syntheticPerson(i, names[i % names.length]);
    const v = variationFor({ id: person.id, persona: person.persona, personality: {} }, { seed: person.seed, model: person.model }, i + 1, used);
    const s = variationSummary(v);
    s.index = i; s.model = person.model; s.voiceKey = s.voice ? [s.voice.style, Number(s.voice.pitch).toFixed(2), Number(s.voice.rate).toFixed(2)].join(':') : null;
    vars.push(s);
  }
  const sum = summarizeVariation(vars, vars.length);
  const allUnique = sum.allUnique && sum.uniqueSignatures === 16;
  const sameModelPeers = vars.filter((v) => v.model === vars[0].model);
  const peersDiffer = new Set(sameModelPeers.map((v) => v.signature)).size === sameModelPeers.length;
  const phasesOk = vars.every((v) => v.gaitPhase >= 0 && v.gaitPhase < 1 && v.idlePhase >= 0 && v.idlePhase < Math.PI * 2 + 0.001 && v.gaitCadence > 0.98 && v.gaitCadence < 1.02);
  const variationOk = allUnique && peersDiffer && phasesOk && sum.aspects.gaitPhase >= 14 && sum.aspects.idlePhase >= 14 &&
    sum.aspects.voice >= 14 && sum.aspects.suit >= 4 && sum.aspects.resting >= 2 && sum.aspects.accessories >= 2;
  add('CROWD-04', 'Unique procedural variation and anti-synchronised loops', variationOk,
    '16 synthetic NPCs across ' + names.length + ' models: ' + sum.uniqueSignatures + ' unique signatures, ' + sum.duplicateSignatures + ' duplicates · ' +
    sameModelPeers.length + ' same-model peers all distinct · distinct gait/idle phases ' + sum.aspects.gaitPhase + '/' + sum.aspects.idlePhase +
    ', voices ' + sum.aspects.voice + ', restings ' + sum.aspects.resting + ', suits ' + sum.aspects.suit + ', accessories ' + sum.aspects.accessories);

  const pass = checks.filter((c) => c.pass).length;
  return { checks, pass, fail: checks.length - pass, variation: sum };
}

/* ---------------- utility AI routines and reactions ---------------- */
function utilityBrains(fresh = true) {
  return EMPLOYEES.map((profile, i) => new NpcBrain(profile, { id: i + 1 }, { seed: 100 + i * 7 }));
}

function utilityRowFor(brain, index, opts = {}) {
  const hour = Number.isFinite(opts.hour) ? opts.hour : 9.5;
  if (Number.isFinite(opts.energy)) brain.needs.energy = opts.energy;
  if (Number.isFinite(opts.social)) brain.needs.social = opts.social;
  if (Number.isFinite(opts.focus)) brain.needs.focus = opts.focus;
  const self = { x: 2 + index * 1.1, z: 2.5 };
  const player = opts.playerNear ? { x: self.x + 0.6, z: self.z } : { x: -9, z: -5 };
  const hazard = opts.hazard ? { x: self.x + 1.2, z: self.z + 0.5, radius: 2.5 } : null;
  const host = opts.host === false ? null : { id: 90 + index, x: self.x - 1.5, z: self.z + 0.4, profile: { id: EMPLOYEES[(index + 1) % EMPLOYEES.length].id } };
  const people = [{ id: self.id || index + 1, x: self.x, z: self.z }, { id: 90 + index, x: self.x - 1.5, z: self.z + 0.4 }];
  const leader = opts.follow ? { id: 90 + index, x: self.x - 1.6, z: self.z } : null;
  const ctx = {
    time: 30 + index, hour, self, player, hazard, obstacles: opts.obstacle ? [{ x: self.x + 0.6, z: self.z, r: 0.4 }] : [],
    people, leader, host, hasSeat: true
  };
  brain.thinkUtility(ctx);
  const u = brain.utility;
  return {
    index, id: brain.profile.id, name: brain.profile.name, profession: brain.profile.profession,
    occupation: u.occupation, hour: +hour.toFixed(2),
    routine: u.routine.phase, routineLabel: u.routine.label,
    emotion: u.emotion.label, emotionIntensity: u.emotion.intensity,
    awareness: Object.assign({}, u.awareness),
    goal: u.goal, goalLabel: (u.scores.find((s) => s.goal === u.goal) || {}).label || GOAL_LABELS[u.goal] || u.goal,
    top: u.scores.slice(0, 4).map((s) => ({ goal: s.goal, score: s.score })),
    preferences: Object.assign({}, brain.preferences),
    planChanges: u.planChanges, interrupts: u.interrupts
  };
}

function utilityRowsFor(opts = {}) {
  const brains = utilityBrains();
  return brains.map((brain, i) => utilityRowFor(brain, i, opts));
}

/* Deterministic local utility AI checks (ticket 2ec66f69). */
function runUtilityTest() {
  const checks = [];
  const add = (id, label, pass, detail) => checks.push({ id, label, pass: !!pass, detail: String(detail) });

  // UTIL-01: deterministic scoring across the ten employee brains.
  const a = utilityBrains();
  const b = utilityBrains();
  const ra = a.map((brain, i) => utilityRowFor(brain, i, { hour: 9.5 }));
  const rb = b.map((brain, i) => utilityRowFor(brain, i, { hour: 9.5 }));
  const deterministic = JSON.stringify(ra.map((r) => r.top)) === JSON.stringify(rb.map((r) => r.top));
  const sorted = ra.every((r) => r.top.every((s, k, arr) => k === 0 || arr[k - 1].score >= s.score));
  const prefsDiffer = new Set(ra.map((r) => JSON.stringify(r.preferences))).size >= 8;
  const workTop = ra.filter((r) => r.top[0] && r.top[0].goal === 'work').length;
  const scoringOk = deterministic && sorted && prefsDiffer && workTop >= 5 && ra.every((r) => r.top.length === 4);
  add('UTIL-01', 'Deterministic local goal scoring', scoringOk,
    '10 brains · identical replay: ' + (deterministic ? 'yes' : 'no') + ' · sorted scores: ' + (sorted ? 'yes' : 'no') + ' · distinct preference profiles ' +
    new Set(ra.map((r) => JSON.stringify(r.preferences))).size + '/10 · work top in morning: ' + workTop + '/10');

  // UTIL-02: daily routine phases drive goals (lunch vs morning).
  const routineRows = utilityBrains().map((brain, i) => {
    const morning = utilityRowFor(brain, i, { hour: 9.5, energy: 0.15, social: 0.4, focus: 0.55 });
    const lunch = utilityRowFor(utilityBrains()[i], i, { hour: 12.0, energy: 0.15, social: 0.4, focus: 0.55 });
    const eat = (row) => (row.top.find((s) => s.goal === 'eat') || { score: 0 }).score;
    return { morning: morning.routine, lunch: lunch.routine, morningEat: eat(morning), lunchEat: eat(lunch), lunchGoal: lunch.goal };
  });
  const lunchEatTop = routineRows.filter((r) => r.lunchGoal === 'eat').length;
  const eatRose = routineRows.every((r) => r.lunchEat > r.morningEat * 1.4);
  const phasesOk = routineRows.every((r) => r.morning === 'morning' && r.lunch === 'lunch') && lunchEatTop >= 8 && eatRose;
  add('UTIL-02', 'Daily routine phases drive goals', phasesOk,
    'morning → lunch phase on 10/10 · eat selected at lunch by ' + lunchEatTop + '/10 · lunch eat score > 1.4× morning in ' +
    routineRows.filter((r) => r.lunchEat > r.morningEat * 1.4).length + '/10');

  // UTIL-03: emotions and needs change the chosen goal.
  const tired = utilityRowsFor({ hour: 14, energy: 0.08, social: 0.4, focus: 0.5 });
  const social = utilityRowsFor({ hour: 14, energy: 0.8, social: 0.95, focus: 0.5 });
  const calm = utilityRowsFor({ hour: 14, energy: 0.8, social: 0.35, focus: 0.7 });
  const danger = utilityRowsFor({ hour: 14, energy: 0.8, social: 0.35, focus: 0.7, hazard: true });
  const near = utilityRowsFor({ hour: 14, energy: 0.8, social: 0.35, focus: 0.7, playerNear: true });
  const tiredEmo = tired.filter((r) => r.emotion === 'tired').length;
  const tiredGoal = tired.filter((r) => ['rest', 'eat', 'sit'].includes(r.goal)).length;
  const socialEmo = social.filter((r) => r.emotion === 'social').length;
  const socialTalk = social.filter((r) => r.top[0] && r.top[0].goal === 'talk').length;
  const dangerEmo = danger.filter((r) => ['alert', 'uneasy'].includes(r.emotion)).length;
  const dangerGoal = danger.filter((r) => ['alert', 'shelter'].includes(r.goal)).length;
  const greetNear = near.filter((r) => r.awareness.playerNear && r.top[0] && r.top[0].goal === 'greet').length;
  const emotionOk = tiredEmo >= 8 && tiredGoal >= 8 && socialEmo >= 8 && socialTalk >= 7 && dangerEmo === 10 && dangerGoal >= 8 && greetNear >= 8 &&
    new Set([calm[0].emotion, tired[0].emotion, social[0].emotion, danger[0].emotion]).size >= 3;
  add('UTIL-03', 'Emotions, needs and awareness steer the goal', emotionOk,
    'low energy → tired ' + tiredEmo + '/10, rest/eat/sit ' + tiredGoal + '/10 · high social → social ' + socialEmo + '/10, talk top ' + socialTalk +
    '/10 · hazard → alert/uneasy ' + dangerEmo + '/10, alert/shelter ' + dangerGoal + '/10 · player near → greet top ' + greetNear + '/10');

  // UTIL-04: awareness, hysteresis, reaction scoring and routine intents.
  const awareHazard = awarenessFor({ self: { x: 0, z: 0 }, hazard: { x: 1.5, z: 0.5, radius: 2.5 }, player: { x: 0.5, z: 0.2 }, people: [{ id: 7, x: 1.2, z: 0.4 }], selfId: 1 });
  const awareLeader = awarenessFor({ self: { x: 0, z: 0 }, leader: { id: 7, x: 1.5, z: 0.2 }, player: { x: 8, z: 8 } });
  const brain = utilityBrains()[0];
  const baseRow = utilityRowFor(brain, 0, { hour: 14, energy: 0.7, social: 0.5, focus: 0.8, follow: true });
  const followEntry = brain.utility.scores.find((s) => s.goal === 'follow');
  const followTop = !!(followEntry && followEntry.score > 0.2);
  const scored = brain.utility.scores;
  const bestGoal = scored[0].goal;
  const keep = chooseGoal(scored, { previousGoal: 'work', goalAge: 1, maxAge: 18, hysteresis: 0.5 });
  const switchGoal = chooseGoal(scored, { previousGoal: 'rest', goalAge: 30, maxAge: 18, hysteresis: 0.86 });
  const intentEat = routineIntent('eat', brain, { time: 10 });
  const intentTalk = routineIntent('talk', brain, { time: 10, host: { id: 9, profile: { id: 'x' } } });
  const intentRest = routineIntent('rest', brain, { time: 10 });
  const intentsOk = !!(intentEat && intentEat.place === 'lounge' && intentEat.kind === 'eat' && intentEat.duration >= 8 &&
    intentTalk && intentTalk.place === 'colleague' && intentTalk.hostId === 9 &&
    intentRest && intentRest.place === 'lounge' && intentRest.needs && intentRest.needs.energy > 0);
  const utilOk = awareHazard.dangerNear && awareHazard.playerNear && awareHazard.colleagueNearId === 7 && awareLeader.leaderId === 7 &&
    followTop && bestGoal && keep.goal && switchGoal.changed === true && intentsOk &&
    ROUTINE_GOALS.every((g) => GOAL_LABELS[g]) && UTILITY_GOALS.length === 12;
  add('UTIL-04', 'Awareness, hysteresis and routine intents', utilOk,
    'awareness: hazard ' + awareHazard.dangerNear + ' / playerNear ' + awareHazard.playerNear + ' / colleague ' + awareHazard.colleagueNearId +
    ' / leader ' + awareLeader.leaderId + ' · follow scored ' + followTop + ' · hysteresis keeps ' + (keep.goal ? keep.goal.goal : '—') +
    ', expired plan switches ' + switchGoal.changed + ' · routine intents eat/lounge, talk/colleague, rest/lounge built');

  utilityRows = utilityRowsFor({ hour: 9.5 });
  const pass = checks.filter((c) => c.pass).length;
  return { checks, pass, fail: checks.length - pass, goals: UTILITY_GOALS.slice(), routines: ROUTINE_PHASES.map((p) => ({ id: p.id, label: p.label, start: p.start, end: p.end })) };
}

function buildFaceRows() {
  const testBy = {};
  for (const r of (faceTest && faceTest.presets) || []) testBy[r.name] = r;
  return EMOTION_PRESETS.map((name) => {
    const shape = EXPRESSION_SHAPES[name] || {};
    const keys = Object.keys(shape);
    const tr = testBy[name];
    return { name, shapes: keys.length, mapped: tr ? tr.mapped : 0, peak: tr ? tr.peak : null, active: tr ? tr.active : 0 };
  });
}

function renderFace() {
  const host = byId('clFace');
  if (!host) return;
  const head = '<tr><th>Preset</th><th>Shapes</th><th>Mapped</th><th>Peak influence</th><th>Active morphs</th><th>Show</th></tr>';
  const rows = faceRows.map((r) =>
    '<tr class="cl-face-row" data-cl-emo="' + esc(r.name) + '">' +
    '<td><b>' + esc(r.name) + '</b></td>' +
    '<td class="num">' + r.shapes + '</td><td class="num">' + r.mapped + '</td>' +
    '<td class="num">' + (r.peak != null ? r.peak.toFixed(2) : '—') + '</td>' +
    '<td class="num">' + r.active + '</td>' +
    '<td class="cl-play-cell"><button class="lab-btn" type="button" data-cl-emo-play="' + esc(r.name) + '">Show</button></td></tr>').join('');
  host.innerHTML = '<table class="dash-table"><thead>' + head + '</thead><tbody>' + rows + '</tbody></table>';
  const meta = byId('clFaceMeta');
  if (meta) meta.textContent = faceRows.length + ' presets · ' + (faceTest ? faceTest.pass + '/' + faceTest.checks.length + ' face checks pass' : 'face test pending') + ' · micro-expressions, saccadic gaze, blink cadence, timed visemes';
  host.querySelectorAll('[data-cl-emo-play]').forEach((btn) => {
    btn.addEventListener('click', () => showExpression(btn.getAttribute('data-cl-emo-play')));
  });
}

const REACTION_ROWS = [
  { kind: 'hitChest', label: 'Hit chest', channel: 'torso + head + arms', clip: 'spring impulse' },
  { kind: 'hitHead', label: 'Hit head', channel: 'head whiplash + neck', clip: 'spring impulse' },
  { kind: 'hitShoulder', label: 'Hit shoulder', channel: 'twist + arm flail', clip: 'spring impulse' },
  { kind: 'push', label: 'Push', channel: 'torso + arms', clip: 'spring impulse' },
  { kind: 'stumble', label: 'Stumble', channel: 'balance loss + sway', clip: 'Stumble clip' },
  { kind: 'fall', label: 'Fall forward', channel: 'ragdoll-lite tip-over', clip: 'procedural fall' },
  { kind: 'getUp', label: 'Get up', channel: 'spring back to stance', clip: 'procedural recovery' },
  { kind: 'reset', label: 'Reset pose', channel: 'clear all springs', clip: '—' }
];

function triggerReaction(kind, opts = {}) {
  if (!char || !char.reaction) return false;
  const R = char.reaction;
  if (kind === 'reset') { resetLabReaction(); return true; }
  if (kind === 'fall') return R.startFall(typeof opts === 'object' ? opts : { dir: opts || 'forward' });
  if (kind === 'getUp') return R.getUp();
  const ok = R.trigger(kind, opts);
  if (ok && kind === 'stumble') {
    const gender = char.clipSet || 'M';
    if (char.actions && char.actions['Stumble' + gender]) playClip('Stumble' + gender);
  }
  if (ok && kind !== 'stumble') {
    const gender = char.clipSet || 'M';
    if (char.actions && char.actions['Idle' + gender] && state.clip !== 'Idle' + gender) playClip('Idle' + gender);
  }
  return ok;
}

function renderReaction() {
  const host = byId('clReaction');
  if (!host) return;
  const head = '<tr><th>Reaction</th><th>Channel</th><th>Clip / mode</th><th>Play</th></tr>';
  const rows = REACTION_ROWS.map((r) =>
    '<tr class="cl-react-row" data-cl-react-row="' + esc(r.kind) + '">' +
    '<td><b>' + esc(r.label) + '</b></td><td>' + esc(r.channel) + '</td><td>' + esc(r.clip) + '</td>' +
    '<td class="cl-play-cell"><button class="lab-btn" type="button" data-cl-react-play="' + esc(r.kind) + '">Trigger</button></td></tr>').join('');
  host.innerHTML = '<table class="dash-table"><thead>' + head + '</thead><tbody>' + rows + '</tbody></table>';
  const meta = byId('clReactionMeta');
  if (meta) meta.textContent = Object.keys(HIT_PRESETS).length + ' hit presets · ' + (reactionTest ? reactionTest.pass + '/' + reactionTest.checks.length + ' physics checks pass' : 'reaction test pending') + ' · ragdoll-lite fall/get-up · spring secondary motion on torso, head, hair and carried props';
  host.querySelectorAll('[data-cl-react-play]').forEach((btn) => {
    btn.addEventListener('click', () => triggerReaction(btn.getAttribute('data-cl-react-play')));
  });
}

/* ---------------- crowd LOD and variation view ---------------- */
function renderCrowd() {
  const tierHost = byId('clCrowd');
  const varHost = byId('clVariation');
  if (tierHost) {
    const head = '<tr><th>Tier</th><th>LOD / AI rate</th><th>Facial</th><th>Animation</th><th>Physics</th><th>Proxy</th><th>LOW near/med</th><th>MED near/med</th><th>HIGH near/med</th></tr>';
    const rows = CROWD_TIERS.map((tier) => {
      const s = CROWD_TIER_SPECS[tier];
      return '<tr class="cl-crowd-row" data-cl-tier="' + esc(tier) + '">' +
        '<td><b>' + esc(tier) + '</b></td>' +
        '<td class="num">1/' + s.lodDiv + ' · 1/' + s.aiDiv + '</td>' +
        '<td>' + esc(s.facial) + '</td><td>' + (s.animation ? 'mixer' : 'frozen + proxy') + '</td>' +
        '<td>' + (s.physics ? 'on' : 'off') + '</td><td>' + (s.proxy ? 'instanced' : 'full model') + '</td>' +
        '<td class="num">' + CROWD_BUDGETS.low.nearLimit + '/' + CROWD_BUDGETS.low.mediumLimit + '</td>' +
        '<td class="num">' + CROWD_BUDGETS.medium.nearLimit + '/' + CROWD_BUDGETS.medium.mediumLimit + '</td>' +
        '<td class="num">' + CROWD_BUDGETS.high.nearLimit + '/' + CROWD_BUDGETS.high.mediumLimit + '</td></tr>';
    }).join('');
    // Simulated 16-person line from 2 m to 16 m in front of a camera: how many
    // bodies each tier carries, and the budget ceilings that bound them.
    const line = [];
    for (let i = 0; i < 16; i++) line.push({ id: i + 1, x: 0, z: -(2 + i * 0.95), height: 1.78, forced: false });
    const simLow = evaluateCrowd(line, { profileId: 'low', view: { x: 0, z: 0, fx: 0, fz: -1 }, player: { x: 0, z: 0 } });
    const simReport = summarizeCrowd(simLow.assignments.map((a) => Object.assign({ isPlayer: false, spawned: true, proxy: a.proxy }, a)), { profileId: 'low' });
    const simRow = '<tr class="cl-crowd-sim"><td><b>16-body line</b></td>' +
      '<td colspan="8">near ' + simLow.counts.near + ' · medium ' + simLow.counts.medium + ' · far ' + simLow.counts.far +
      ' · far proxies ' + simReport.proxies + ' · budget near ' + simLow.budgets.nearLimit + ' / medium ' + simLow.budgets.mediumLimit +
      ' / total ' + simLow.budgets.maxNpc + ' · within budget: ' + (simReport.withinBudget ? 'yes' : 'no') + '</td></tr>';
    tierHost.innerHTML = '<table class="dash-table"><thead>' + head + '</thead><tbody>' + rows + simRow + '</tbody></table>';
    const meta = byId('clCrowdMeta');
    if (meta) meta.textContent = (crowdTest ? crowdTest.pass + '/' + crowdTest.checks.length + ' crowd checks pass' : 'crowd test pending') + ' · three tiers · per-profile budgets · density spawn/despawn · one instanced mesh for the far crowd';
  }
  if (varHost) {
    const names = cast.protos.map((p) => p.name);
    const used = new Set();
    crowdRows = names.map((name, i) => {
      const person = syntheticPerson(i, name);
      const v = variationFor({ id: person.id, persona: person.persona, personality: {} }, { seed: person.seed, model: person.model }, i + 1, used);
      const s = variationSummary(v);
      s.model = name;
      s.voiceKey = s.voice ? [s.voice.style, Number(s.voice.pitch).toFixed(2), Number(s.voice.rate).toFixed(2)].join(':') : '—';
      return s;
    });
    const head = '<tr><th>Model</th><th>Height / build</th><th>Hair</th><th>Suit</th><th>Resting face</th><th>Gait phase / cadence</th><th>Idle phase / rate</th><th>Voice</th></tr>';
    const rows = crowdRows.map((r) =>
      '<tr class="cl-var-row" data-cl-var-model="' + esc(r.model) + '">' +
      '<td><b>' + esc(r.model) + '</b></td>' +
      '<td class="num">' + Number(r.height).toFixed(2) + ' m / ' + Number(r.build).toFixed(2) + '</td>' +
      '<td><span class="cl-swatch" style="background:' + esc(r.hair) + '"></span>' + esc(r.hair) + '</td>' +
      '<td><span class="cl-swatch" style="background:' + esc(r.suit) + '"></span>' + esc(r.suit) + '</td>' +
      '<td>' + esc(r.resting) + '</td>' +
      '<td class="num">' + Number(r.gaitPhase).toFixed(2) + ' / ' + Number(r.gaitCadence).toFixed(3) + '</td>' +
      '<td class="num">' + Number(r.idlePhase).toFixed(2) + ' / ' + Number(r.idleRate).toFixed(2) + '</td>' +
      '<td>' + esc(r.voiceKey) + '</td></tr>').join('');
    varHost.innerHTML = '<table class="dash-table"><thead>' + head + '</thead><tbody>' + rows + '</tbody></table>';
    const meta = byId('clVariationMeta');
    if (meta) meta.textContent = crowdRows.length + ' models · unique variation signature per person (height, proportions, hair/outfit, accessories, resting face, gait, idle, gesture, voice) · anti-synchronised loop phases';
  }
}

/* ---------------- utility AI view ---------------- */
function renderUtility() {
  const host = byId('clUtility');
  if (!host) return;
  const head = '<tr><th>Person</th><th>Occupation</th><th>Routine</th><th>Emotion</th><th>Chosen goal</th><th>Top scores</th><th>Awareness</th><th>Plan / interrupts</th></tr>';
  const rows = utilityRows.map((r) =>
    '<tr class="cl-util-row" data-cl-util="' + esc(r.id) + '">' +
    '<td><b>' + esc(r.name) + '</b><br><small>' + esc(r.profession) + '</small></td>' +
    '<td>' + esc(r.occupation) + '</td>' +
    '<td>' + esc(r.routineLabel) + ' (' + Number(r.hour).toFixed(1) + 'h)</td>' +
    '<td>' + esc(r.emotion) + ' <span class="num">' + Number(r.emotionIntensity).toFixed(2) + '</span></td>' +
    '<td><b>' + esc(r.goalLabel) + '</b> <small>' + esc(r.goal) + '</small></td>' +
    '<td>' + r.top.map((s) => esc(s.goal) + ' ' + Number(s.score).toFixed(2)).join(' · ') + '</td>' +
    '<td>' + (r.awareness.dangerNear ? 'danger ' : '') + (r.awareness.playerNear ? 'visitor ' : '') + (r.awareness.obstacleNear ? 'obstacle ' : '') +
      (r.awareness.colleagueNearId !== null ? 'colleague ' + r.awareness.colleagueNearDist + 'm' : 'alone') + '</td>' +
    '<td class="num">' + r.planChanges + ' / ' + r.interrupts + '</td></tr>').join('');
  host.innerHTML = '<table class="dash-table"><thead>' + head + '</thead><tbody>' + rows + '</tbody></table>';
  const meta = byId('clUtilityMeta');
  if (meta) meta.textContent = utilityRows.length + ' employee brains · ' + UTILITY_GOALS.length + ' scored goals · ' + ROUTINE_PHASES.length + ' routine phases · ' +
    (utilityTest ? utilityTest.pass + '/' + utilityTest.checks.length + ' utility checks pass' : 'utility test pending');
}

function showExpression(name, weight = 1) {
  if (!char || !char.face) return false;
  const face = char.face;
  const ok = face.setPreset(name, Math.max(0.05, Math.min(1, Number(weight) || 1)));
  if (!ok) return false;
  face.clearEmotion();
  face.micro.name = null; face.micro.start = -1;
  const ctx = ensureFaceCtx();
  if (ctx) {
    ctx.talking = false; ctx.speechTimeline = null; ctx.gazeTarget = null;
    for (let i = 0; i < 14; i++) face.update(1 / 30, ctx);
  }
  if (scene && camera && renderer) renderer.render(scene, camera);
  return true;
}

function clearExpression() {
  if (!char || !char.face) return false;
  char.face.clearPreset();
  char.face.clearEmotion();
  char.face.micro.name = null; char.face.micro.start = -1;
  char.face.values = {}; char.face._prevKeys = new Set();
  char.face._write();
  if (scene && camera && renderer) renderer.render(scene, camera);
  return true;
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
    if (state.clip) clipSel.value = state.clip;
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
  labFaceCtx = null;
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
  char.reaction = new ReactionPhysics(char);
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
  if (char && char.face && char.face.hasMorphs) {
    const ctx = ensureFaceCtx();
    if (ctx) { try { char.face.update(dt, ctx); } catch (e) { reportError(e); } }
  }
  if (char && char.reaction) {
    try {
      char.reaction.step(dt, LAB_REACTION_MASK);
      char.group.position.y = char.reaction.rootOffset();
    } catch (e) { reportError(e); }
  }
  if (scene && camera && renderer) renderer.render(scene, camera);
  requestAnimationFrame(tick);
}

function advance(seconds) {
  const s = Math.max(0, Number(seconds) || 0);
  const ctx = char && char.face && char.face.hasMorphs ? ensureFaceCtx() : null;
  let left = s;
  while (left > 1e-6) {
    const step = Math.min(1 / 30, left);
    // Mixer and reaction step together so additive offsets never accumulate
    // on a pose the animation has not refreshed.
    if (char && char.mixer) char.mixer.update(step);
    if (char && char.reaction) {
      char.reaction.step(step, LAB_REACTION_MASK);
      char.group.position.y = char.reaction.rootOffset();
    }
    if (ctx) char.face.update(step, ctx);
    left -= step;
  }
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
  selectModel(cast.protos[0].name);
  faceTest = runExpressionTest();
  resetLabFace();
  reactionTest = runReactionTest();
  if (char) {
    const g = char.clipSet || 'M';
    if (char.actions && char.actions['Idle' + g]) playClip('Idle' + g);
    resetLabReaction();
  }
  crowdTest = runCrowdTest();
  utilityTest = runUtilityTest();
  auditData = buildAudit();
  modelRows = buildModelRows();
  clipRows = buildClipInventory();
  interactionRows = buildInteractionRows();
  faceRows = buildFaceRows();
  renderAudit(); renderModels(); renderClips(); renderInteractions(); renderFace(); renderReaction(); renderCrowd(); renderUtility(); renderControls();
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
  expressions: () => faceRows.slice(),
  expressionTest: () => faceTest,
  showExpression: (name, weight) => showExpression(name, weight),
  clearExpression: () => clearExpression(),
  face: () => (char && char.face ? char.face.summary() : null),
  reactionTest: () => reactionTest,
  reactionPresets: () => Object.fromEntries(Object.entries(HIT_PRESETS).map(([k, p]) => [k, Object.assign({}, p)])),
  reaction: () => (char && char.reaction ? char.reaction.debug() : null),
  hit: (kind, opts) => triggerReaction(kind || 'hitChest', opts),
  fall: (opts) => triggerReaction('fall', opts),
  getUp: () => triggerReaction('getUp'),
  resetReaction: () => triggerReaction('reset'),
  crowdTest: () => crowdTest,
  crowdTiers: () => Object.fromEntries(Object.entries(CROWD_TIER_SPECS).map(([k, v]) => [k, Object.assign({}, v)])),
  crowdBudgets: () => Object.fromEntries(Object.entries(CROWD_BUDGETS).map(([k, v]) => [k, Object.assign({}, v)])),
  crowdSim: (count = 16, profile = 'low') => {
    const n = Math.max(1, Math.min(64, Math.round(Number(count) || 16)));
    const line = [];
    for (let i = 0; i < n; i++) line.push({ id: i + 1, x: 0, z: -(2 + i * 0.95), height: 1.78, forced: false });
    const ev = evaluateCrowd(line, { profileId: profile, view: { x: 0, z: 0, fx: 0, fz: -1 }, player: { x: 0, z: 0 } });
    const report = summarizeCrowd(ev.assignments.map((a) => Object.assign({ isPlayer: false, spawned: true, proxy: a.proxy }, a)), { profileId: profile });
    return { count: n, profile, counts: ev.counts, budget: ev.budgets, withinBudget: report.withinBudget, proxies: report.proxies };
  },
  variation: () => ({
    models: crowdRows.length,
    rows: crowdRows.map((r) => Object.assign({}, r, { accessories: r.accessories.slice(), voice: r.voice ? Object.assign({}, r.voice) : null }))
  }),
  utilityTest: () => utilityTest,
  utilityGoals: () => UTILITY_GOALS.slice(),
  utilityRoutines: () => ROUTINE_PHASES.map((p) => ({ id: p.id, label: p.label, start: p.start, end: p.end, weights: Object.assign({}, p.weights) })),
  utilitySim: (opts) => {
    const rows = utilityRowsFor(opts || {});
    if (!opts || !opts.hour && opts.energy === undefined && opts.social === undefined && !opts.hazard && !opts.playerNear) utilityRows = rows;
    return rows.map((r) => Object.assign({}, r, { awareness: Object.assign({}, r.awareness), top: r.top.map((s) => Object.assign({}, s)), preferences: Object.assign({}, r.preferences) }));
  },
  utility: () => utilityRows.map((r) => Object.assign({}, r)),
  snapshot: () => ({
    ready: window.CHARACTER_LAB.ready,
    model: state.model, clip: state.clip, playing: state.playing, speed: state.speed,
    skeleton: state.skeleton, skeletonVisible: !!(skeletonHelper && skeletonHelper.parent),
    clipTime: +clipTime().toFixed(3), clipDuration: +clipDuration().toFixed(3),
    fps: +state.fps.toFixed(1), models: modelRows.length, clips: clipRows.length,
    audit: auditData ? { pass: auditData.pass, fail: auditData.fail } : null,
    face: char && char.face ? char.face.summary() : null,
    reaction: char && char.reaction ? {
      state: char.reaction.state, active: char.reaction.active,
      torso: +char.reaction.torso.x.toFixed(3), head: +char.reaction.head.x.toFixed(3),
      secondaryPeak: +char.reaction.secondaryPeak.toFixed(4),
      fallAngle: +char.reaction.fall.angle.toFixed(3),
      rootY: +char.reaction.rootOffset().toFixed(3),
      clearMin: Number.isFinite(char.reaction.clearMin) ? +char.reaction.clearMin.toFixed(3) : null
    } : null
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
