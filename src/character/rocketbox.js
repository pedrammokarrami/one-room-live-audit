import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildInteractionClips } from './interactions/smart-objects.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { applyProportions, createAccessories } from './appearance.js';
import { FaceRig } from './face-rig.js';

/* =========================================================
   MICROSOFT ROCKETBOX CAST (MIT licence, microsoft/Microsoft-Rocketbox)

   Every NPC and the player is drawn with one of ten Rocketbox "Business"
   avatars and animated with the Rocketbox animation FBX files.

   Default format: MetaHuman-style PBR GLB conversion (codepawl/
   rocketbox-avatars-glb, MIT) of the same ten official avatars. Each GLB keeps
   the Bip01 skeleton and the 175 face blendshapes (visemes + ARKit + FACS) and
   carries its own PBR colour/normal maps, hair, eyes and clothing. The KTX2
   `mobile` tier is used for the ten-person room cast (512 px compressed
   textures, ~25 % triangles, full 175 blendshapes) to stay inside the phone
   texture budget; the full WebP `objects` tier is a fallback where a WebP file
   is present (the hero female-02 slice). Characters and animations share the
   same Bip01 bone names, so one clip set drives every person with no
   retargeting step.

   Fallback format `'fbx'`: the original untextured Rocketbox FBX loader path
   with runtime recolouring (kept for setups that restore those meshes).

   GLB rig contract (verified in docs/METAHUMAN_NPC.md):
   - gltf.scene -> Bip01 (Object3D armature, scale 0.01, rest y ~0.923)
     -> Bip01_Pelvis -> ... (80 bones; Bip01 is not in skeleton.bones).
   - Clips are adapted to the GLB: Bip01.position y is cm -> m and X/Z are
     zeroed; Bip01.quaternion is kept for every clip (the armature's root
     orientation differs from the FBX cast); child bone positions stay in cm
     and scale tracks are dropped.
   ========================================================= */

const ROOT = 'assets/rocketbox/';
const GLB_ROOT = 'assets/metahuman/';
const BASIS_PATH = 'https://cdn.jsdelivr.net/npm/three@0.164.1/examples/jsm/libs/basis/';
// Compact animation clip pack (ticket ec823052): built by
// tools/build-clip-pack.mjs and preferred over the 32 Rocketbox FBX files.
// The file holds the gzip stream under a .pack name (the publish host rejects
// .gz files); fetchClipPack inflates it when it sees the gzip magic.
const CLIP_PACK_URL = 'assets/anim-pack/rocketbox-clips.v1.pack';
// Locomotion mocap clip pack (ticket ebfcba90): Quaternius Universal Animation
// Library (CC0) clips retargeted to the Bip01 rig by
// tools/build-locomotion-pack.mjs. Merged on top of the base clips on the GLB
// path only; a missing or invalid file leaves the base clips untouched.
const LOCO_PACK_URL = 'assets/anim-pack/locomotion-clips.v1.pack';
const CLIP_PACK_FORMAT = 'one-room-clip-pack';
const CLIP_PACK_VERSION = 1;
// IndexedDB cache version of the adapted tracks. The GLB cast moves to 2 so a
// v1 record (written before the clip pack, with the minified constructor name
// in `type`) is refreshed; the FBX fallback path keeps version 1.
const CLIP_CACHE_VERSION_GLB = 2;
const CLIP_CACHE_VERSION_FBX = 1;
const NATIVE = 0.01;             // FBX centimetres -> metres
const CHARS = [
  'Business_Male_01', 'Business_Male_02', 'Business_Male_03', 'Business_Male_04', 'Business_Male_05', 'Business_Male_06',
  'Business_Female_01', 'Business_Female_02', 'Business_Female_03', 'Business_Female_04'
];
// logical clip -> [male file, female file, options]
// SitIdleTable / SitType are the seated-at-a-table clips the desk seats
// select with the 'Table' seat suffix (see LocomotionController.clip).
const CLIPS = [
  ['Idle', 'm_idle_neutral_01', 'f_idle_neutral_01'],
  ['Type', 'm_work_table', 'f_work_table'],
  ['Walk', 'm_walk_neutral_01', 'f_walk_neutral_01'],
  ['Run', 'm_run_neutral_01', 'f_run_neutral_01'],
  ['StartWalk', 'm_walk_neutral_01', 'f_walk_neutral_01'],
  ['StopWalk', 'm_walk_neutral_01', 'f_walk_neutral_01'],
  ['Sit', 'm_sit_down_chair_01', 'f_sit_down_chair_01', { once: true }],
  ['StandUp', 'm_sit_stand_up_chair_01', 'f_sit_stand_up_chair_01', { once: true }],
  ['SitIdle', 'm_sit_chair_idle_neutral_01', 'f_sit_chair_idle_neutral_01'],
  ['SitIdleTable', 'm_sit_table_idle_look_around', 'f_sit_table_idle_look_around'],
  ['SitType', 'm_sit_table_breathe_01', 'f_sit_table_breathe_01'],
  ['Talk', 'm_gestic_talk_neutral_01', 'f_gestic_talk_neutral_01'],
  ['Listen', 'm_gestic_listen_neutral_01', 'f_gestic_listen_neutral_01'],
  ['Present', 'm_gestic_presentation_left_01', 'f_gestic_presentation_left_01'],
  ['Interact', 'm_gestic_presentation_left_01', 'f_gestic_presentation_left_01', { once: true }],
  ['TurnLeft', 'm_turn_left_90', 'f_turn_left_90', { once: true }],
  ['TurnRight', 'm_turn_right_90', 'f_turn_right_90', { once: true }]
];
const SKIN = ['#c99a76', '#a9764f', '#e2b48d', '#7d5238', '#d3a17c'];
const HAIR = ['#1d1712', '#3a2a1b', '#5a4632', '#8d7a62'];
const SLOT = (name) => /body|cloth/i.test(name) ? 'body' : (/head|skin/i.test(name) ? 'head' : 'hair');
// The seated clips tilt the root back by ~18° (the authored recline) and
// their legs, hands and feet are posed in that tilted frame: keep that root
// rotation. Every other clip keeps the capsule's facing instead (Walk/Run
// sway and the Turn clip's 90° yaw are dropped).
const SEATED_CLIPS = ['Sit', 'StandUp', 'SitIdle', 'SitIdleTable', 'SitType'];

function glbFile(name) { return name.toLowerCase().replace(/_/g, '-') + '.glb'; }

/* The PBR GLBs share their source materials; clone and lightly tint the
   clothing, hair and skin response per person so colleagues on the same model
   are still distinguishable while their textures, normals and detail survive. */
function personalizePbr(model, persona) {
  if (!model || !persona) return;
  const cache = new Map();
  model.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const clones = mats.map((m) => {
      if (!m) return m;
      if (cache.has(m)) return cache.get(m);
      const c = m.clone();
      const name = String(c.name || '') + ' ' + String(o.name || '');
      if (!/glasses|lens|eye|lash|brow|teeth|tooth|mouth|tongue/i.test(name)) {
        let target = null, amount = 0;
        if (/hair/i.test(name)) { target = persona.hair; amount = 0.34; }
        else if (/head|skin|face/i.test(name)) { target = persona.skin; amount = 0.12; }
        else if (/body|cloth|shirt|suit|outfit|jacket|pant|dress|uniform/i.test(name)) { target = persona.suit; amount = 0.30; }
        if (target && THREE.Color && c.color && c.color.multiply) {
          try {
            const tint = new THREE.Color('#ffffff').lerp(new THREE.Color(target), amount);
            c.color.multiply(tint);
            c.userData = Object.assign({}, c.userData, { personaTint: true });
          } catch (e) { /* malformed persona colour: keep the source material */ }
        }
      }
      cache.set(m, c);
      return c;
    });
    o.material = Array.isArray(o.material) ? clones : clones[0];
  });
}

/* ---------- clip processing helpers ---------- */
const _qA = new THREE.Quaternion(), _qB = new THREE.Quaternion(), _qC = new THREE.Quaternion();
const _qId = new THREE.Quaternion(), _qTwist = new THREE.Quaternion(), _qAxis = new THREE.Vector3();
const _qTmp = new THREE.Quaternion();

function smooth01(u) {
  const t = Math.max(0, Math.min(1, u));
  return t * t * (3 - 2 * t);
}

function trackMap(clip) {
  const map = new Map();
  for (const tr of clip ? clip.tracks : []) map.set(tr.name, tr);
  return map;
}

function sampleTrack(track, time, outSize) {
  if (!track) return null;
  const interp = track.createInterpolant();
  const t = Math.max(track.times[0] || 0, Math.min(track.times[track.times.length - 1] || 0, time));
  return Array.from(interp.evaluate(t)).slice(0, outSize);
}

function quatFromArray(v) {
  return new THREE.Quaternion(v[0], v[1], v[2], v[3]).normalize();
}

function blendQuat(a, b, w, out) {
  _qA.copy(a); _qB.copy(b);
  // The two clips can be authored on slightly different frames; take the short
  // arc so the transition never flips the skeleton.
  if (_qA.dot(_qB) < 0) _qB.set(-_qB.x, -_qB.y, -_qB.z, -_qB.w);
  return out.copy(_qA).slerp(_qB, w).normalize();
}

function rotateQuatLocalX(q, angle) {
  _qTmp.setFromAxisAngle(_qAxis.set(1, 0, 0), angle);
  return q.multiply(_qTmp).normalize();
}

/* Build a distinct start / stop clip from the real Idle and Walk sources.
   The Walk file is not simply renamed: the output keyframes blend Idle to Walk
   (or Walk to Idle), carry a weight shift through the pelvis and add a
   collecting step on the free leg. It is labelled `combined` so a reviewer can
   tell it apart from a captured one-shot asset. */
function deriveTransitionClip(idleClip, walkClip, name, kind, gender, glb) {
  if (!idleClip || !walkClip) return null;
  const idle = trackMap(idleClip), walk = trackMap(walkClip);
  const names = new Set([...idle.keys(), ...walk.keys()]);
  const duration = kind === 'StartWalk' ? 0.48 : 0.55;
  const frames = 18;
  const times = new Float32Array(frames + 1);
  for (let i = 0; i <= frames; i++) times[i] = (i / frames) * duration;
  const tracks = [];
  const unit = glb ? 0.012 : 1.2;
  const lead = kind === 'StartWalk' ? 1 : -1;
  for (const trackName of names) {
    const a = idle.get(trackName), b = walk.get(trackName);
    const src = a || b;
    const dot = trackName.lastIndexOf('.');
    const prop = dot > 0 ? trackName.slice(dot + 1) : '';
    const node = dot > 0 ? trackName.slice(0, dot) : trackName;
    const outSize = prop === 'quaternion' ? 4 : (prop === 'position' || prop === 'scale' ? 3 : 1);
    const values = new Float32Array((frames + 1) * outSize);
    for (let i = 0; i <= frames; i++) {
      const u = i / frames;
      const w = smooth01(u);
      const sourceWeight = kind === 'StartWalk' ? w : 1 - w;
      const idleTime = 0;
      const walkTime = kind === 'StartWalk'
        ? (u * duration * 0.72) % Math.max(0.05, walkClip.duration || 1)
        : ((1 - u) * duration * 0.72 + (walkClip.duration || 1) * 0.35) % Math.max(0.05, walkClip.duration || 1);
      const va = sampleTrack(a || b, a ? idleTime : walkTime, outSize);
      const vb = sampleTrack(b || a, b ? walkTime : idleTime, outSize);
      if (!va || !vb) continue;
      let out;
      if (prop === 'quaternion') {
        const qa = quatFromArray(va), qb = quatFromArray(vb);
        const q = blendQuat(qa, qb, sourceWeight, new THREE.Quaternion());
        // Weight shift and free-leg collecting step: real changes to the pose
        // on top of the blend, not a renamed Walk cycle.
        if (/Calf|Foot|Thigh/.test(node)) {
          const side = /_L_/.test(node) ? 1 : -1;
          const amp = 0.11 * Math.sin(Math.PI * u) * (node.includes('Calf') ? 1 : 0.45);
          rotateQuatLocalX(q, amp * lead * side);
        }
        if (/Bip01_Spine|Bip01_Pelvis/.test(node)) {
          rotateQuatLocalX(q, Math.sin(Math.PI * u) * 0.035 * lead);
        }
        out = [q.x, q.y, q.z, q.w];
      } else {
        out = va.map((v, k) => v + (vb[k] - v) * sourceWeight);
        if (prop === 'position' && node === 'Bip01') {
          // Slight crouch into the first step / rise out of the stop.
          out[1] += -0.012 * unit * Math.sin(Math.PI * u) * Math.abs(lead);
        }
      }
      for (let k = 0; k < outSize; k++) values[i * outSize + k] = out[k];
    }
    const ctor = prop === 'quaternion' ? THREE.QuaternionKeyframeTrack
      : (prop === 'position' || prop === 'scale') ? THREE.VectorKeyframeTrack
        : THREE.NumberKeyframeTrack;
    const processed = new ctor(trackName, times, values);
    // Keep the posture on the same interpolation path as the source tracks.
    processed.setInterpolation(src && src.getInterpolation ? src.getInterpolation() : THREE.InterpolateLinear);
    tracks.push(processed);
  }
  const clip = new THREE.AnimationClip(name + gender, duration, tracks);
  clip.derived = 'combined';
  clip.sourceClips = [(idleClip.name || 'Idle'), (walkClip.name || 'Walk')];
  clip.transitionKind = kind;
  clip.rootMotion = 'in-place';
  return clip;
}

/* The clip table reuses a few animation files (StartWalk/StopWalk reuse Walk,
   Interact reuses Present). Download every distinct file once and adapt it to
   each logical clip, so nothing is fetched twice. */
function clipFiles() {
  const entries = [];
  for (const [logical, mFile, fFile] of CLIPS) {
    for (const [g, file] of [['M', mFile], ['F', fFile]]) {
      entries.push({ logical, g, file, url: ROOT + 'anim/' + file + '.max.fbx' });
    }
  }
  const urls = [];
  const seen = new Set();
  for (const e of entries) if (!seen.has(e.url)) { seen.add(e.url); urls.push(e.url); }
  return { entries, urls };
}

/* Asset loading is network bound, so fetch several files at once instead of
   one after another (the full cast is ~60 MB of animation data). */
const LOAD_CONCURRENCY = 4;
const CLIP_CONCURRENCY = 8;
async function runPool(items, limit, worker) {
  let next = 0;
  const runners = [];
  for (let i = 0; i < Math.min(limit, items.length); i++) {
    runners.push((async () => {
      for (;;) {
        const idx = next++;
        if (idx >= items.length) return;
        await worker(items[idx], idx);
      }
    })());
  }
  await Promise.all(runners);
}

/* Phase 1: the 28 distinct animation FBX files are ~12 MB gzipped and take
   ~15 s to download and parse on a phone, every visit. The adapted clips are
   plain keyframe tracks, so keep them in IndexedDB after the first successful
   load; later visits restore them without the network or the FBX parser.
   Any failure (private mode, quota, old record) silently falls back to FBX. */
const CLIP_CACHE_DB = 'oneRoomAssets';
const CLIP_CACHE_STORE = 'clips';
function clipCacheOpen() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('no indexedDB')); return; }
    const req = indexedDB.open(CLIP_CACHE_DB, 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(CLIP_CACHE_STORE)) req.result.createObjectStore(CLIP_CACHE_STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('indexedDB open failed'));
  });
}
function clipCacheTx(mode, fn) {
  return clipCacheOpen().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(CLIP_CACHE_STORE, mode);
    const store = tx.objectStore(CLIP_CACHE_STORE);
    const req = fn(store);
    tx.oncomplete = () => { db.close(); resolve(req ? req.result : undefined); };
    tx.onerror = () => { db.close(); reject(tx.error || new Error('indexedDB tx failed')); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error('indexedDB tx aborted')); };
  }));
}
function serializeClip(clip) {
  return {
    name: clip.name,
    duration: clip.duration,
    tracks: clip.tracks.map((tr) => ({
      name: tr.name,
      // The production three build minifies constructor names, so decide the
      // track type from the data as well as the name: four values per key is
      // a quaternion, three a vector.
      type: (/\.quaternion$/.test(tr.name) || tr.values.length === tr.times.length * 4) ? 'QuaternionKeyframeTrack' : 'VectorKeyframeTrack',
      times: tr.times.buffer.slice(tr.times.byteOffset, tr.times.byteOffset + tr.times.byteLength),
      values: tr.values.buffer.slice(tr.values.byteOffset, tr.values.byteOffset + tr.values.byteLength)
    }))
  };
}
function deserializeClip(obj) {
  const tracks = obj.tracks.map((t) => {
    const times = new Float32Array(t.times), values = new Float32Array(t.values);
    const isQuat = t.type === 'QuaternionKeyframeTrack' || /\.quaternion$/.test(t.name) || values.length === times.length * 4;
    const Ctor = isQuat ? THREE.QuaternionKeyframeTrack : THREE.VectorKeyframeTrack;
    return new Ctor(t.name, times, values);
  });
  return new THREE.AnimationClip(obj.name, obj.duration, tracks);
}

/* Fetch an FBX asset and parse it. The Rocketbox animation clips are stored
   gzip-compressed inside their *.max.fbx files (15 MB instead of 80 MB) to
   keep the published site under its size limit — the publish host rejects .gz
   files, so the gzip stream keeps the original name. A plain uncompressed FBX
   is accepted too: the buffer is inflated only when it carries the gzip
   magic, and a host that sets Content-Encoding: gzip (serve.mjs no longer does
   for .fbx) also works because the browser has then already inflated it. */
async function loadFbxAsset(loader, url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('FBX ' + url + ': HTTP ' + res.status);
  let buffer = await res.arrayBuffer();
  const head = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
  if (head.length === 2 && head[0] === 0x1f && head[1] === 0x8b) {
    if (typeof DecompressionStream === 'undefined') throw new Error('gzip DecompressionStream unavailable');
    const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
    buffer = await new Response(stream).arrayBuffer();
  }
  const base = url.slice(0, url.lastIndexOf('/') + 1);
  // FBXLoader.parse is synchronous and returns the group; wrap its errors so
  // the caller gets a rejected promise instead of an unhandled throw.
  try {
    return loader.parse(buffer, base);
  } catch (err) {
    throw new Error('FBX ' + url + ': ' + (err && err.message ? err.message : err));
  }
}

/* ---------- compact clip pack (assets/anim-pack) ---------- */
async function fetchClipPack(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('clip pack HTTP ' + res.status);
  const buffer = await res.arrayBuffer();
  const head = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
  // The pack filename carries the gzip stream (the publish host rejects .gz);
  // decode only when the gzip magic is present (raw pack / pre-inflated host).
  if (head.length === 2 && head[0] === 0x1f && head[1] === 0x8b) {
    if (typeof DecompressionStream === 'undefined') throw new Error('gzip DecompressionStream unavailable');
    const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).arrayBuffer();
  }
  return buffer;
}

/* Decode a pack into AnimationClips. Layout: uint32 LE header length | JSON
   manifest padded to 4 bytes | typed binary blob. Quaternion tracks are int16
   scaled by 32767 (q16), positions and times are Float32, constant tracks hold
   two equal keys, and the moving tracks of a clip may share one times array.
   Any inconsistency throws so the caller falls back to the FBX path. */
function decodeClipPack(buffer) {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 8) throw new Error('clip pack too small');
  const headerBytes = new DataView(buffer).getUint32(0, true);
  if (!headerBytes || headerBytes % 4 !== 0 || 4 + headerBytes > buffer.byteLength) throw new Error('clip pack header out of range');
  const manifest = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, headerBytes)));
  if (!manifest || manifest.format !== CLIP_PACK_FORMAT || manifest.version !== CLIP_PACK_VERSION) throw new Error('clip pack format ' + (manifest && manifest.format));
  if (!Array.isArray(manifest.clips) || !manifest.clips.length) throw new Error('clip pack has no clips');
  const dataStart = 4 + headerBytes;
  if (dataStart + (manifest.binaryBytes || 0) > buffer.byteLength) throw new Error('clip pack truncated');
  const float32 = (meta, what) => {
    if (!meta || !(meta.count > 0)) throw new Error('clip pack missing ' + what);
    const at = dataStart + meta.offset;
    if (at % 4 !== 0 || at + meta.count * 4 > buffer.byteLength) throw new Error('clip pack ' + what + ' out of range');
    return new Float32Array(buffer, at, meta.count);
  };
  const int16 = (meta, what) => {
    if (!meta || !(meta.count > 0)) throw new Error('clip pack missing ' + what);
    const at = dataStart + meta.offset;
    if (at % 2 !== 0 || at + meta.count * 2 > buffer.byteLength) throw new Error('clip pack ' + what + ' out of range');
    return new Int16Array(buffer, at, meta.count);
  };
  const clips = {};
  for (const c of manifest.clips) {
    if (!c || !c.key || !(c.duration > 0) || !Array.isArray(c.tracks) || !c.tracks.length) throw new Error('clip pack bad clip ' + (c && c.key));
    const shared = c.sharedTimes ? new Float32Array(float32(c.sharedTimes, c.key + ' shared times')) : null;
    const tracks = [];
    for (const t of c.tracks) {
      if (!t || !t.name) throw new Error('clip pack bad track in ' + c.key);
      const quat = /\.quaternion$/.test(t.name);
      if (!quat && !/\.position$/.test(t.name)) throw new Error('clip pack unexpected track ' + t.name + ' in ' + c.key);
      const dim = quat ? 4 : 3;
      const times = t.times ? new Float32Array(float32(t.times, c.key + ' ' + t.name + ' times')) : shared;
      if (!times || times.length < 2) throw new Error('clip pack missing times for ' + c.key + ' ' + t.name);
      if (t.values.count !== times.length * dim) throw new Error('clip pack key count mismatch on ' + c.key + ' ' + t.name);
      if (quat) {
        if (t.encoding !== 'q16') throw new Error('clip pack quaternion encoding ' + t.encoding + ' on ' + c.key + ' ' + t.name);
        const raw = int16(t.values, c.key + ' ' + t.name + ' values');
        const values = new Float32Array(raw.length);
        for (let i = 0; i < raw.length; i++) values[i] = raw[i] / 32767;
        tracks.push(new THREE.QuaternionKeyframeTrack(t.name, times, values));
      } else {
        if (t.encoding !== 'f32') throw new Error('clip pack position encoding ' + t.encoding + ' on ' + c.key + ' ' + t.name);
        const values = new Float32Array(float32(t.values, c.key + ' ' + t.name + ' values'));
        tracks.push(new THREE.VectorKeyframeTrack(t.name, times, values));
      }
    }
    clips[c.key] = new THREE.AnimationClip(c.key, c.duration, tracks);
    // Provenance carried by supplemented packs (the base Rocketbox pack has
    // neither field): captured clips keep their source label, derived clips
    // are marked `combined` so the Character Lab never presents them as
    // captured mocap.
    if (c.source) clips[c.key].source = c.source;
    if (c.derived) {
      clips[c.key].derived = c.derived;
      clips[c.key].sourceClips = [c.source || c.derived];
      clips[c.key].reviewerLabel = 'combined · ' + (c.source || c.derived);
    } else if (c.source) {
      clips[c.key].reviewerLabel = 'source · ' + c.source;
    }
  }
  return {
    clips,
    clipMetrics: manifest.clipMetrics || {},
    walkSpeeds: manifest.walkSpeeds || null,
    runSpeeds: manifest.runSpeeds || null
  };
}

export class RocketboxCast {
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.format = opts.format || 'glb';
    this.tier = opts.tier || 'mobile';
    this.renderer = opts.renderer || null;
    if (this.format === 'glb' && this.tier === 'mobile' && !this.renderer) this.tier = 'web';
    this.maxAnisotropy = opts.maxAnisotropy || (this.renderer && this.renderer.capabilities && this.renderer.capabilities.getMaxAnisotropy ? this.renderer.capabilities.getMaxAnisotropy() : 4);
    this.protos = [];
    this.clips = {};
    this.paletteCache = new Map();
    this.baseHeight = 1.8;
    this.animationMode = this.format === 'glb' ? 'metahuman-glb-pbr' : 'rocketbox-fbx';
    this.ready = false;
    this.walkSpeeds = { M: 1.2, F: 1.2 };
    this.runSpeeds = { M: 2.4, F: 2.4 };
    this.clipMetrics = {};
    this.clipSource = 'pending';
    this.clipPackError = null;
    this.locoSource = 'pending';
    this.locoPackError = null;
    this.locoClipCount = 0;
    this.interactionClipCount = 0;
    this.detailProtos = new Map();
    this.heroDetail = { name: 'Business_Female_02', levels: { high: 'business-female-02.glb', mid: 'business-female-02_lod1.glb', low: 'business-female-02_lod2.glb' } };
    this.walkSpeed = 1.2;
    this.runSpeed = 2.4;
    // Bip01 (pelvis) height in the seated clips (m at model scale): read from
    // the clips themselves in load(), per gender.
    this.sitRoot = { M: 0.59, F: 0.61 };
    this.stats = { format: this.format, tier: this.format === 'glb' ? this.tier : 'fbx', chars: 0, triangles: 0, morphs: 0 };
  }

  async load(onProgress) {
    if (this.format === 'glb') return this._loadGLB(onProgress);
    return this._loadFBX(onProgress);
  }

  /* ---------------- MetaHuman-style PBR GLB cast ---------------- */
  async _loadGLB(onProgress) {
    const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    let ktx2 = null;
    if (this.tier === 'mobile') {
      ktx2 = new KTX2Loader().setTranscoderPath(BASIS_PATH).detectSupport(this.renderer);
      gltfLoader.setKTX2Loader(ktx2);
    }
    const base = GLB_ROOT + (this.tier === 'mobile' ? 'mobile/' : '');
    const { urls: animUrls } = clipFiles();
    const total = CHARS.length + animUrls.length;
    let done = 0;
    const tick = (label) => { done++; if (onProgress) onProgress(Math.min(1, done / total), label); };
    let heightSum = 0, trisSum = 0, morphMax = 0;
    const protos = new Array(CHARS.length);
    let castDone = 0;
    await runPool(CHARS.map((name, i) => ({ name, i })), LOAD_CONCURRENCY, async ({ name, i }) => {
      const file = glbFile(name);
      const gltf = await gltfLoader.loadAsync(base + file);
      const root = gltf.scene;
      root.updateMatrixWorld(true);
      let driver = null, tris = 0, morphs = 0;
      root.traverse((o) => {
        if (o.isSkinnedMesh) {
          o.frustumCulled = false; o.castShadow = true; o.receiveShadow = true;
          if (o.skeleton && !driver) driver = o;
          tris += (o.geometry.index ? o.geometry.index.count : (o.geometry.attributes.position ? o.geometry.attributes.position.count : 0)) / 3;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) if (m) this._tuneMaterial(m);
          if (o.morphTargetDictionary) morphs = Math.max(morphs, Object.keys(o.morphTargetDictionary).length);
        } else if (o.isMesh) {
          o.castShadow = true; o.receiveShadow = true;
        }
      });
      if (!driver || !driver.skeleton) throw new Error('MetaHuman GLB without a skeleton: ' + file);
      const box = new THREE.Box3().setFromObject(root);
      const h = isFinite(box.max.y) ? Math.max(1.4, box.max.y - Math.min(0, box.min.y)) : 1.78;
      heightSum += h; trisSum += tris; morphMax = Math.max(morphMax, morphs);
      protos[i] = {
        name, model: root, driver, skeleton: driver.skeleton, gender: /Female/i.test(name) ? 'F' : 'M',
        height: h, tris: Math.round(tris), morphs, file
      };
      castDone++;
      tick('Loading cast ' + castDone + '/' + CHARS.length);
    });
    this.protos = protos;
    const boneNames = new Set();
    this.protos[0].model.traverse(o => { if (o.isBone || o.name === 'Bip01') boneNames.add(o.name); });
    const loader = new FBXLoader();
    const load = (url) => loadFbxAsset(loader, url);
    await this._loadClips(load, boneNames, tick, true);
    this._loadInteractionClips();
    this._finalizeLoadedClips(true);
    // The adapted Bip01.position values are already in metres.
    for (const g of ['M', 'F']) {
      const cl = this.clips['SitIdle' + g] || this.clips['SitIdleTable' + g] || this.clips['SitType' + g];
      const t = cl && cl.tracks.find(tr => tr.name === 'Bip01.position');
      if (t && t.values.length >= 3) {
        const n = Math.floor(t.values.length / 6);
        this.sitRoot[g] = Math.abs(t.values[n * 3 + 1]);
      }
    }
    if (ktx2 && ktx2.dispose) { try { ktx2.dispose(); } catch (e) { /* noop */ } }
    this.baseHeight = heightSum / this.protos.length;
    this.stats = { format: 'glb', tier: this.tier, chars: this.protos.length, triangles: Math.round(trisSum), morphs: morphMax };
    this.ready = true;
    return {
      height: +this.baseHeight.toFixed(3), clips: Object.keys(this.clips), bones: boneNames.size, chars: this.protos.length,
      format: 'metahuman-glb', tier: this.tier, triangles: this.stats.triangles, morphTargets: morphMax, animationMode: this.animationMode,
      clipSource: this.clipSource, clipPackError: this.clipPackError,
      locoSource: this.locoSource, locoPackError: this.locoPackError, locoClips: this.locoClipCount,
      interactionClips: this.interactionClipCount
    };
  }

  _tuneMaterial(m) {
    m.envMapIntensity = 0.78;
    // Restore alpha blending for the glasses (the conversion leaves them
    // opaque though their map is the RGBA glasses_opacity_color texture).
    if (/glasses/i.test(m.name || '')) {
      m.transparent = true; m.depthWrite = false; m.alphaTest = 0.02; m.roughness = 0.32; m.envMapIntensity = 1.05;
    } else if (/opacity/i.test(m.name || '')) {
      m.transparent = false; m.alphaTest = 0.44; m.depthWrite = true;
    } else if (/head/i.test(m.name || '')) {
      m.roughness = 0.58; m.envMapIntensity = 0.72;
    } else if (/body/i.test(m.name || '')) {
      m.roughness = 0.78;
    }
    for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap']) {
      const tex = m[key];
      if (tex && tex.isTexture) {
        if (tex.anisotropy) tex.anisotropy = Math.min(this.maxAnisotropy, 8);
        tex.needsUpdate = true;
      }
    }
    m.needsUpdate = true;
  }

  /* ---------------- original untextured FBX cast (fallback) ---------------- */
  async _loadFBX(onProgress) {
    const loader = new FBXLoader();
    const load = (url) => loadFbxAsset(loader, url);
    const { urls: animUrls } = clipFiles();
    const total = CHARS.length + animUrls.length;
    let done = 0;
    const tick = (label) => { done++; if (onProgress) onProgress(Math.min(1, done / total), label); };
    for (let ci = 0; ci < CHARS.length; ci++) {
      const name = CHARS[ci];
      const model = await load(ROOT + 'chars/' + name + '.fbx');
      model.updateMatrixWorld(true);
      // Keep the character's own height: the clips are authored on the same
      // Biped proportions, so a normalised (taller) model would not fit them.
      model.scale.setScalar(NATIVE);
      model.updateMatrixWorld(true);
      let driver = null;
      model.traverse(o => {
        if (o.isSkinnedMesh) {
          o.frustumCulled = false; o.castShadow = true; o.receiveShadow = true;
          o.material = (Array.isArray(o.material) ? o.material : [o.material]).map(m => {
            const slot = SLOT(m.name || '');
            return new THREE.MeshStandardMaterial({ color: slot === 'body' ? 0x39424f : (slot === 'head' ? 0xc99a76 : 0x2a2018), roughness: slot === 'head' ? 0.68 : 0.84, metalness: 0 });
          });
          o.userData.rbSlots = true;
          if (!driver) driver = o;
        } else if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
      });
      if (!driver || !driver.skeleton) throw new Error('Rocketbox character without a skeleton: ' + name);
      driver.skeleton.pose();
      const box = new THREE.Box3().setFromObject(model);
      const h = isFinite(box.max.y) ? Math.max(1.4, box.max.y - Math.min(0, box.min.y)) : 1.8;
      this.protos.push({ name, model, driver, skeleton: driver.skeleton, gender: /Female/i.test(name) ? 'F' : 'M', height: h, tris: 0, morphs: 0 });
      tick('Loading cast ' + (ci + 1) + '/' + CHARS.length);
    }
    // Every bone of the character hierarchy, the root Bip01 included: the
    // skin's skeleton list omits Bip01, but the clips animate it (the sit
    // drop) and the mixer rooted at the model binds it by name.
    const boneNames = new Set();
    this.protos[0].model.traverse(o => { if (o.isBone) boneNames.add(o.name); });
    await this._loadClips(load, boneNames, tick, false);
    this._loadInteractionClips();
    this._finalizeLoadedClips(false);
    // The seated pelvis height (m) the chair/table idle clips are authored at:
    // the runtime lifts the body onto a seat from this height.
    for (const g of ['M', 'F']) {
      const cl = this.clips['SitIdle' + g] || this.clips['SitIdleTable' + g] || this.clips['SitType' + g];
      const t = cl && cl.tracks.find(tr => tr.name === 'Bip01.position');
      if (t && t.values.length >= 3) {
        const n = Math.floor(t.values.length / 6);
        this.sitRoot[g] = Math.abs(t.values[n * 3 + 1]) * NATIVE;
      }
    }
    this.stats = { format: 'fbx', tier: 'fbx', chars: this.protos.length, triangles: 0, morphs: 0 };
    this.ready = true;
    return { height: this.baseHeight, clips: Object.keys(this.clips), bones: boneNames.size, chars: this.protos.length, format: 'rocketbox-fbx', clipSource: this.clipSource, interactionClips: this.interactionClipCount };
  }

  /* Shared Rocketbox animation import for both character formats. */
  async _loadClips(load, boneNames, tick, glb) {
    const { entries, urls } = clipFiles();
    const cacheVersion = glb ? CLIP_CACHE_VERSION_GLB : CLIP_CACHE_VERSION_FBX;
    const cacheKey = glb
      ? ('clips-v' + cacheVersion + ':glb:' + this.tier)
      : ('clips-v' + cacheVersion + ':fbx:fbx');
    let restored = false;
    try {
      const record = await clipCacheTx('readonly', (store) => store.get(cacheKey));
      if (record && record.version === cacheVersion && record.clips) {
        for (const [k, v] of Object.entries(record.clips)) this.clips[k] = deserializeClip(v);
        if (record.clipMetrics) this.clipMetrics = record.clipMetrics;
        if (record.walkSpeeds) this.walkSpeeds = record.walkSpeeds;
        if (record.runSpeeds) this.runSpeeds = record.runSpeeds;
        restored = true;
      }
    } catch (e) { restored = false; }
    if (restored) {
      this.clipSource = 'cache';
      let n = 0;
      for (const _u of urls) { n++; tick('Loading motion clips ' + n + '/' + urls.length + ' (cached)'); }
      this.walkSpeed = (this.walkSpeeds.M + this.walkSpeeds.F) / 2;
      this.runSpeed = (this.runSpeeds.M + this.runSpeeds.F) / 2;
      if (glb) await this._loadLocoPack();
      return;
    }
    if (glb) {
      // The compact clip pack replaces the 32 FBX files (about 80 MB of
      // download and parsing) with one ~7.5 MB gzip file. Any failure keeps
      // the FBX path below exactly as it was.
      try {
        const pack = decodeClipPack(await fetchClipPack(CLIP_PACK_URL));
        this.clips = pack.clips;
        this.clipMetrics = pack.clipMetrics;
        if (pack.walkSpeeds) this.walkSpeeds = pack.walkSpeeds;
        if (pack.runSpeeds) this.runSpeeds = pack.runSpeeds;
        this.walkSpeed = (this.walkSpeeds.M + this.walkSpeeds.F) / 2;
        this.runSpeed = (this.runSpeeds.M + this.runSpeeds.F) / 2;
        this.clipSource = 'pack';
        let n = 0;
        for (const _u of urls) { n++; tick('Loading motion clips ' + n + '/' + urls.length + ' (pack)'); }
        await this._writeClipCache(cacheKey, cacheVersion);
        await this._loadLocoPack();
        return;
      } catch (e) {
        this.clipPackError = e && e.message ? e.message : String(e);
        this.clips = {};
        this.clipMetrics = {};
        this.walkSpeeds = { M: 1.2, F: 1.2 };
        this.runSpeeds = { M: 2.4, F: 2.4 };
      }
    }
    const byUrl = new Map();
    for (const e of entries) {
      if (!byUrl.has(e.url)) byUrl.set(e.url, []);
      byUrl.get(e.url).push(e);
    }
    let clipDone = 0;
    await runPool(urls, CLIP_CONCURRENCY, async (url) => {
      const fbx = await load(url);
      for (const { logical, g, file } of byUrl.get(url)) {
        const src = fbx.animations && fbx.animations[0];
        if (!src) throw new Error('Rocketbox animation without a clip: ' + file);
        const rootTrack = src.tracks.find(t => t.name === 'Bip01.position');
        if (rootTrack) {
          const n = rootTrack.values.length;
          const dist = Math.hypot(rootTrack.values[n - 3] - rootTrack.values[0], rootTrack.values[n - 1] - rootTrack.values[2]) * NATIVE;
          const dx = (rootTrack.values[n - 3] - rootTrack.values[0]) * NATIVE;
          const dz = (rootTrack.values[n - 1] - rootTrack.values[2]) * NATIVE;
          this.clipMetrics[logical + g] = {
            logical, gender: g, source: file, duration: src.duration,
            cycleLength: dist, speed: dist / Math.max(1e-4, src.duration),
            heading: Math.atan2(dx, dz), dirX: dist > 1e-5 ? dx / dist : 0, dirZ: dist > 1e-5 ? dz / dist : 1
          };
          if (logical === 'Walk' || logical === 'Run') {
            const sp = dist / src.duration;
            if (logical === 'Walk') this.walkSpeeds[g] = Math.max(0.6, sp);
            else this.runSpeeds[g] = Math.max(1.4, sp);
          }
        }
        const tracks = [];
        for (const tr of src.tracks) {
          const dot = tr.name.lastIndexOf('.');
          const node = tr.name.slice(0, dot), prop = tr.name.slice(dot + 1);
          if (!boneNames.has(node)) continue;                  // nubs, eyes, footsteps helper
          if (node === 'Bip01') {
            if (prop === 'position') {
              // Keep the vertical root motion (the sit drop); X/Z belong to
              // the capsule, the seat anchor and the NavMesh. The GLB armature
              // node sits at the scene root, so its y is in metres; the FBX
              // model root scales centimetres itself.
              const vals = new Float32Array(tr.values);
              for (let i = 0; i < vals.length; i += 3) {
                vals[i] = 0; vals[i + 2] = 0;
                if (glb) vals[i + 1] *= 0.01;
              }
              tracks.push(new THREE.VectorKeyframeTrack(tr.name, tr.times, vals));
            } else if (prop === 'quaternion') {
              // FBX cast: only the seated clips keep the authored recline.
              // GLB cast: the armature's root orientation differs from FBX and
              // is required by every clip (verified in docs/METAHUMAN_NPC.md).
              if (glb || SEATED_CLIPS.includes(logical)) tracks.push(new THREE.QuaternionKeyframeTrack(tr.name, tr.times, new Float32Array(tr.values)));
            }
            continue;
          }
          if (glb) {
            // The GLB armature's 0.01 scale converts child centimetres; its
            // own position/quaternion tracks are the complete animated set.
            if (prop === 'position' || prop === 'quaternion') tracks.push(tr.clone());
          } else {
            tracks.push(tr);
          }
        }
        this.clips[logical + g] = new THREE.AnimationClip(logical + g, src.duration, tracks);
      }
      clipDone++;
      tick('Loading motion clips ' + clipDone + '/' + urls.length);
    });
    this.clipSource = 'fbx';
    this.locoSource = 'none';
    this.walkSpeed = (this.walkSpeeds.M + this.walkSpeeds.F) / 2;
    this.runSpeed = (this.runSpeeds.M + this.runSpeeds.F) / 2;
    await this._writeClipCache(cacheKey, cacheVersion);
  }

  /* Merge the locomotion mocap clip pack (Jog, Sprint, Crouch*, Jump*,
     WalkBack, StrafeLeft/Right, Accel, Decel, Stumble × M/F) on top of the
     base clips. Best-effort: a missing or invalid pack is recorded in
     locoPackError and the base clips keep working. The loco clips are not
     written to the IndexedDB cache, so the base cache record stays at the
     34 Rocketbox clips and tools/build-clip-pack.mjs rebuilds unchanged. */
  async _loadLocoPack() {
    try {
      const pack = decodeClipPack(await fetchClipPack(LOCO_PACK_URL));
      const keys = Object.keys(pack.clips);
      for (const k of keys) this.clips[k] = pack.clips[k];
      this.locoClipCount = keys.length;
      this.locoSource = 'pack';
      this.locoPackError = null;
    } catch (e) {
      this.locoSource = 'none';
      this.locoClipCount = 0;
      this.locoPackError = e && e.message ? e.message : String(e);
    }
  }

  /* Derived one-shot interaction clips (ticket 740f7efd): built from slices
     of the loaded cast clips and kept out of the IndexedDB base cache so the
     compact pack rebuild still sees the 34 Rocketbox clips. */
  _loadInteractionClips() {
    try {
      const built = buildInteractionClips(this.clips);
      let n = 0;
      for (const [k, clip] of Object.entries(built)) { this.clips[k] = clip; n++; }
      this.interactionClipCount = n;
    } catch (e) {
      this.interactionClipCount = 0;
    }
  }

  async _writeClipCache(cacheKey, version) {    try {
      const pack = { version, clips: {}, clipMetrics: this.clipMetrics, walkSpeeds: this.walkSpeeds, runSpeeds: this.runSpeeds };
      for (const [k, clip] of Object.entries(this.clips)) pack.clips[k] = serializeClip(clip);
      await clipCacheTx('readwrite', (store) => store.put(pack, cacheKey));
    } catch (e) { /* cache is an optimisation only */ }
  }

  /* Post-load work that needs every clip in memory: derived Start/Stop
     transitions, turn-root yaw neutralisation, and per-clip reviewer facts. */
  _finalizeLoadedClips(glb) {
    for (const g of ['M', 'F']) {
      const idle = this.clips['Idle' + g], walk = this.clips['Walk' + g];
      if (idle && walk) {
        const start = deriveTransitionClip(idle, walk, 'StartWalk', 'StartWalk', g, glb);
        const stop = deriveTransitionClip(idle, walk, 'StopWalk', 'StopWalk', g, glb);
        if (start) this.clips['StartWalk' + g] = start;
        if (stop) this.clips['StopWalk' + g] = stop;
      }
      this._neutraliseTurnRoot(g, 'TurnLeft');
      this._neutraliseTurnRoot(g, 'TurnRight');
      for (const logical of ['Walk', 'Run', 'StartWalk', 'StopWalk', 'Sit', 'StandUp', 'TurnLeft', 'TurnRight']) {
        const key = logical + g;
        const clip = this.clips[key];
        if (!clip) continue;
        clip.reviewerLabel = clip.derived ? ('combined · ' + clip.sourceClips.join('+')) : ('source · ' + ((this.clipMetrics[key] && this.clipMetrics[key].source) || logical));
        if (logical === 'Walk' || logical === 'Run') {
          const sp = (logical === 'Walk' ? this.walkSpeeds[g] : this.runSpeeds[g]);
          clip.cadenceSpeed = sp;
        }
      }
    }
  }

  /* The authored 90° turn clips rotate Bip01 itself. The runtime capsule owns
     the turn yaw, so keeping that root twist would double the rotation. Keep
     the idle base orientation and the weight shift, drop only the yaw delta. */
  _neutraliseTurnRoot(g, logical) {
    const clip = this.clips[logical + g];
    const idle = this.clips['Idle' + g];
    if (!clip || !idle) return;
    const idleTrack = idle.tracks.find(t => t.name === 'Bip01.quaternion');
    const turnTrack = clip.tracks.find(t => t.name === 'Bip01.quaternion');
    if (!idleTrack || !turnTrack || turnTrack.values.length < 4) return;
    const q0 = new THREE.Quaternion(idleTrack.values[0], idleTrack.values[1], idleTrack.values[2], idleTrack.values[3]).normalize();
    // World up expressed in the root bone's parent frame. The armature parent
    // orientation in the GLB differs from FBX, which is why the base quaternion
    // stays and only a twist around this axis is removed.
    const proto = this.protos && this.protos.find(p => p.gender === g);
    let axis = new THREE.Vector3(0, 1, 0);
    if (proto && proto.model) {
      const root = proto.model.getObjectByName('Bip01');
      if (root && root.parent) {
        proto.model.updateMatrixWorld(true);
        const pq = new THREE.Quaternion();
        root.parent.getWorldQuaternion(pq);
        axis.applyQuaternion(pq.invert()).normalize();
      }
    }
    const out = new Float32Array(turnTrack.values.length);
    let maxYaw = 0;
    for (let i = 0; i < turnTrack.values.length; i += 4) {
      const q = new THREE.Quaternion(turnTrack.values[i], turnTrack.values[i + 1], turnTrack.values[i + 2], turnTrack.values[i + 3]).normalize();
      const delta = q.clone().multiply(q0.clone().invert()).normalize();
      const d = delta.x * axis.x + delta.y * axis.y + delta.z * axis.z;
      _qTwist.set(axis.x * d, axis.y * d, axis.z * d, delta.w);
      if (_qTwist.lengthSq() < 1e-8) _qTwist.identity(); else _qTwist.normalize();
      const yaw = Math.abs(2 * Math.atan2(d * Math.sign(delta.w || 1), Math.abs(delta.w)));
      if (yaw > maxYaw) maxYaw = yaw;
      const swing = _qTwist.clone().invert().multiply(delta).normalize();
      const restored = swing.multiply(q0).normalize();
      out[i] = restored.x; out[i + 1] = restored.y; out[i + 2] = restored.z; out[i + 3] = restored.w;
    }
    turnTrack.values = out;
    clip.rootYawDelta = Math.round(maxYaw * 1000) / 1000;
    clip.rootYawRemoved = true;
    clip.reviewerLabel = (clip.reviewerLabel || ('source · ' + logical)) + ' · root yaw neutralised';
  }

  /* Identity-preserving detail swap for the one model that ships full/mid/low
     files. Returns null until the requested GLB is loaded. */
  async loadDetailProto(level = 'high') {
    const name = this.heroDetail.name;
    const file = this.heroDetail.levels[level] || this.heroDetail.levels.high;
    const key = level + ':' + name;
    if (this.detailProtos.has(key)) return this.detailProtos.get(key);
    if (this.format !== 'glb') return null;
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    let ktx2 = null;
    if (this.tier === 'mobile') {
      ktx2 = new KTX2Loader().setTranscoderPath(BASIS_PATH).detectSupport(this.renderer);
      loader.setKTX2Loader(ktx2);
    }
    try {
      const gltf = await loader.loadAsync(GLB_ROOT + file);
      const root = gltf.scene; root.updateMatrixWorld(true);
      let driver = null, tris = 0, morphs = 0;
      root.traverse((o) => {
        if (o.isSkinnedMesh) {
          o.frustumCulled = false; o.castShadow = true; o.receiveShadow = true;
          if (o.skeleton && !driver) driver = o;
          tris += (o.geometry.index ? o.geometry.index.count : (o.geometry.attributes.position ? o.geometry.attributes.position.count : 0)) / 3;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) if (m) this._tuneMaterial(m);
          if (o.morphTargetDictionary) morphs = Math.max(morphs, Object.keys(o.morphTargetDictionary).length);
        }
      });
      if (!driver || !driver.skeleton) return null;
      const box = new THREE.Box3().setFromObject(root);
      const h = isFinite(box.max.y) ? Math.max(1.4, box.max.y - Math.min(0, box.min.y)) : 1.78;
      const proto = { name, model: root, driver, skeleton: driver.skeleton, gender: 'F', height: h, tris: Math.round(tris), morphs, file, detailLevel: level };
      this.detailProtos.set(key, proto);
      return proto;
    } catch (e) {
      return null;
    } finally {
      if (ktx2 && ktx2.dispose) { try { ktx2.dispose(); } catch (e) { /* noop */ } }
    }
  }

  getPalette(identity, suitIndex = 0) {
    const suits = (identity && identity.suitColors && identity.suitColors.length) ? identity.suitColors : ['#38414d'];
    const suit = ((suitIndex % suits.length) + suits.length) % suits.length;
    const key = ((identity && identity.id) || 'x') + ':' + suit;
    if (this.paletteCache.has(key)) return this.paletteCache.get(key);
    const mk = (hex, rough) => new THREE.MeshStandardMaterial({ color: new THREE.Color(hex), roughness: rough, metalness: 0 });
    const pal = { body: mk(suits[suit], 0.84), head: mk(SKIN[(suit + key.length) % SKIN.length], 0.66), hair: mk(HAIR[(suit + 1) % HAIR.length], 0.7) };
    this.paletteCache.set(key, pal);
    return pal;
  }

  /* An employee's palette is authored, not derived from the identity: the
     outfit, hair and skin belong to the professional. */
  getPersonaPalette(persona) {
    if (!persona) return null;
    const key = 'persona:' + [persona.suit, persona.skin, persona.hair].join('|');
    if (this.paletteCache.has(key)) return this.paletteCache.get(key);
    const mk = (hex, rough, metal = 0) => new THREE.MeshStandardMaterial({ color: new THREE.Color(hex || '#38414d'), roughness: rough, metalness: metal });
    const pal = {
      body: mk(persona.suit, 0.78),
      head: mk(persona.skin, 0.64),
      hair: mk(persona.hair, 0.72),
      accent: persona.accent || '#8ea8ff'
    };
    this.paletteCache.set(key, pal);
    return pal;
  }

  _applyPalette(model, palette, shadow, receive) {
    model.traverse(o => {
      if (!o.isSkinnedMesh) return;
      o.castShadow = shadow !== false; o.receiveShadow = receive !== false;
      if (o.userData.rbSlots) {
        o.material = (Array.isArray(o.material) ? o.material : [o.material]).map((m, i) => palette[['body', 'head', 'hair'][i] || 'body'] || m);
      }
    });
  }

  createCharacter(spec, identity, opts = {}) {
    const pbr = this.format === 'glb';
    const persona = spec.profile ? spec.profile.persona : (spec.persona || null);
    let proto = null;
    const wanted = (persona && persona.model) || spec.model;
    if (wanted) proto = this.protos.find(p => p.name === wanted) || null;
    if (!proto) {
      const key = String((identity && identity.id) || '') + ':' + (spec.role || '') + ':' + (spec.seed || 0) + ':' + (opts.isPlayer ? 'p' : 'n');
      let h = 7;
      for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
      proto = this.protos[h % this.protos.length];
    }
    const model = cloneSkeleton(proto.model);
    const group = new THREE.Group(); group.name = 'Human_' + (spec.role || 'npc');
    const height = spec.height || (persona && persona.height) || 1.78;
    const nativeHeight = pbr ? (proto.height || this.baseHeight) : this.baseHeight;
    const scale = height / nativeHeight;
    // Build: a person is not just a colour. Width varies with the persona and
    // the torso / arm bones carry a small length change of their own.
    const build = persona && persona.build ? persona.build : 1;
    group.scale.set(scale * build, scale, scale * build);
    group.add(model);
    let palette = null;
    if (pbr) {
      // Each GLB carries its own PBR materials, textures, hair, eyes and
      // clothing; clone only the per-character morph influences so two people
      // with the same model never share a face expression, and clone/tint the
      // materials for that person's authored palette.
      model.traverse(o => {
        if (!o.isSkinnedMesh) return;
        o.frustumCulled = false;
        o.castShadow = opts.shadow !== false; o.receiveShadow = opts.receiveShadow !== false;
        if (o.morphTargetInfluences) o.morphTargetInfluences = new Float32Array(o.morphTargetInfluences.length);
      });
      personalizePbr(model, persona);
      palette = persona ? this.getPersonaPalette(persona) : null;
    } else {
      palette = persona ? this.getPersonaPalette(persona) : this.getPalette(identity, spec.suit || 0);
      this._applyPalette(model, palette, opts.shadow, opts.receiveShadow);
    }
    applyProportions(model, persona);
    const accessories = createAccessories(model, persona, pbr ? { propsOnly: true, bodyProps: true } : undefined);
    let driver = null;
    model.traverse(o => { if (o.isSkinnedMesh && (!driver || o.name === proto.driver.name)) driver = o; });
    if (!driver) driver = model.getObjectByProperty && model.getObjectByProperty('isSkinnedMesh', true);
    // Rooted at the model: its subtree holds Bip01 and every bone the clips
    // animate (a mixer on the SkinnedMesh would only see the skin's bones).
    const mixer = new THREE.AnimationMixer(model);
    const actions = {};
    for (const [name, clip] of Object.entries(this.clips)) { const a = mixer.clipAction(clip); a.enabled = true; a.setEffectiveWeight(0); actions[name] = a; }
    const bones = {};
    const alias = {
      Hips: 'Bip01_Pelvis', Spine: 'Bip01_Spine', Head: 'Bip01_Head',
      LeftThigh: 'Bip01_L_Thigh', RightThigh: 'Bip01_R_Thigh',
      LeftFoot: 'Bip01_L_Foot', RightFoot: 'Bip01_R_Foot', LeftLeg: 'Bip01_L_Calf', RightLeg: 'Bip01_R_Calf',
      LeftHand: 'Bip01_L_Hand', RightHand: 'Bip01_R_Hand', LeftToe_End: 'Bip01_L_Toe0', RightToe_End: 'Bip01_R_Toe0'
    };
    model.traverse(o => { if (o.isBone) bones[o.name] = o; });
    for (const [k, v] of Object.entries(alias)) if (bones[v]) bones[k] = bones[v];
    const face = pbr ? new FaceRig(model, { profile: spec.profile || null, seed: spec.seed || 1, isPlayer: !!opts.isPlayer }) : null;
    const horizontalScale = Math.max(0.75, Math.min(1.35, group.scale.x || 1));
    return {
      spec, role: spec.role || 'npc', activity: spec.activity || 'idle',
      group, model, mixer, actions, bones, driver, height, seed: spec.seed || 1,
      clipSet: proto.gender, sitSuffix: '',
      // Source cadence is measured on the base rig; the model's real horizontal
      // scale stretches the authored stride with the body, so the matching
      // ground speed scales by the same factor (never applied twice).
      walkClipSpeed: (this.walkSpeeds[proto.gender] || this.walkSpeed) * horizontalScale,
      runClipSpeed: (this.runSpeeds[proto.gender] || this.runSpeed) * horizontalScale,
      walkSourceSpeed: this.walkSpeeds[proto.gender] || this.walkSpeed,
      runSourceSpeed: this.runSpeeds[proto.gender] || this.runSpeed,
      strideScale: horizontalScale,
      rbModel: proto.name, detailLevel: proto.detailLevel || 'base',
      persona, accessories, face, pbr, palette
    };
  }

  /* Swap the live model for a loaded detail prototype of the SAME identity.
     The old mixer's current clip, time and weights are copied to the new
     model's mixer, so phase/face/tools do not jump. Returns false when the
     requested detail is not for this character or has not been loaded. */
  swapCharacterDetail(char, level = 'high') {
    if (!char || char.rbModel !== this.heroDetail.name) return false;
    const proto = this.detailProtos.get(level + ':' + this.heroDetail.name);
    if (!proto || char.detailLevel === level || !char.model || !char.group) return false;
    const oldModel = char.model;
    const oldMixer = char.mixer;
    const oldCurrent = char.anim ? char.anim.current : null;
    const oldAction = oldCurrent && char.anim ? char.anim.clip(oldCurrent) : null;
    const oldTime = oldAction ? oldAction.time : 0;
    const oldWeight = oldAction && oldAction.getEffectiveWeight ? oldAction.getEffectiveWeight() : 1;
    const oldScale = oldAction && oldAction.getEffectiveTimeScale ? oldAction.getEffectiveTimeScale() : 1;
    const nextModel = cloneSkeleton(proto.model);
    nextModel.traverse(o => {
      if (!o.isSkinnedMesh) return;
      o.frustumCulled = false;
      o.castShadow = true; o.receiveShadow = true;
      if (o.morphTargetInfluences) o.morphTargetInfluences = new Float32Array(o.morphTargetInfluences.length);
    });
    personalizePbr(nextModel, char.persona);
    applyProportions(nextModel, char.persona);
    const nextAccessories = createAccessories(nextModel, char.persona, { propsOnly: true, bodyProps: true });
    const nextMixer = new THREE.AnimationMixer(nextModel);
    const actions = {};
    for (const [name, clip] of Object.entries(this.clips)) {
      const a = nextMixer.clipAction(clip);
      a.enabled = true; a.setEffectiveWeight(0);
      actions[name] = a;
    }
    const prevModelIndex = oldModel && oldModel.parent ? oldModel.parent.children.indexOf(oldModel) : -1;
    if (oldModel && oldModel.parent) oldModel.parent.remove(oldModel);
    char.group.add(nextModel);
    if (char.accessories && char.accessories.meshes) {
      for (const m of char.accessories.meshes) {
        if (m.parent) m.parent.remove(m);
        try { m.geometry.dispose(); } catch (e) { /* noop */ }
      }
    }
    const bones = {};
    const alias = {
      Hips: 'Bip01_Pelvis', Spine: 'Bip01_Spine', Head: 'Bip01_Head',
      LeftThigh: 'Bip01_L_Thigh', RightThigh: 'Bip01_R_Thigh',
      LeftFoot: 'Bip01_L_Foot', RightFoot: 'Bip01_R_Foot', LeftLeg: 'Bip01_L_Calf', RightLeg: 'Bip01_R_Calf',
      LeftHand: 'Bip01_L_Hand', RightHand: 'Bip01_R_Hand', LeftToe_End: 'Bip01_L_Toe0', RightToe_End: 'Bip01_R_Toe0'
    };
    nextModel.traverse(o => { if (o.isBone) bones[o.name] = o; });
    for (const [k, v] of Object.entries(alias)) if (bones[v]) bones[k] = bones[v];
    let driver = null;
    nextModel.traverse(o => { if (o.isSkinnedMesh && (!driver || o.name === proto.driver.name)) driver = o; });
    if (oldMixer) { try { oldMixer.stopAllAction(); } catch (e) { /* noop */ } }
    char.model = nextModel;
    char.mixer = nextMixer;
    char.actions = actions;
    char.bones = bones;
    char.driver = driver;
    char.accessories = nextAccessories;
    char.propHome = null;
    char.propPlaced = false;
    char._fingerTips = null;
    char._typeFingers = null;
    char._legReach = 0;
    char.detailLevel = level;
    char.detailTris = proto.tris;
    if (char.anim) {
      char.anim.char = char;
      char.anim.current = null;
      char.anim.oneShot = false;
      if (oldCurrent) {
        char.anim.play(oldCurrent, 0);
        const a = char.anim.clip(oldCurrent);
        if (a) {
          a.time = oldTime;
          a.setEffectiveTimeScale(oldTime !== 0 ? oldScale : 1);
          a.setEffectiveWeight(oldWeight || 1);
        }
      }
    }
    if (char.face) {
      char.face.entries = [];
      nextModel.traverse((o) => {
        if (!o.isSkinnedMesh) return;
        const dict = o.morphTargetDictionary, infl = o.morphTargetInfluences;
        if (dict && infl && infl.length) char.face.entries.push({ mesh: o, dict, infl });
      });
      char.face.hasMorphs = char.face.entries.length > 0;
      char.face._prevKeys = null;
      char.face._write();
    }
    // Keep the old model's GPU resources alive only if the same geometry is
    // still shared; the clone owns its skeleton, so dispose skeleton textures.
    if (oldModel) {
      const skels = new Set();
      oldModel.traverse(o => { if (o.isSkinnedMesh && o.skeleton) skels.add(o.skeleton); });
      for (const s of skels) if (s.boneTexture) { try { s.boneTexture.dispose(); } catch (e) { /* noop */ } s.boneTexture = null; }
    }
    return true;
  }

  setIdentityPalette(char, identity) {
    if (!char || !char.model || this.format === 'glb') return;
    this._applyPalette(char.model, this.getPalette(identity, (char.spec && char.spec.suit) || 0), true, true);
  }

  disposeCharacter(char) {
    if (!char) return;
    if (char.mixer) { try { char.mixer.stopAllAction(); } catch (e) { /* noop */ } }
    if (char.accessories && char.accessories.meshes) {
      for (const m of char.accessories.meshes) { try { m.geometry.dispose(); } catch (e) { /* noop */ } }
    }
    const skels = new Set();
    if (char.group) char.group.traverse(o => { if (o.isSkinnedMesh && o.skeleton) skels.add(o.skeleton); });
    for (const s of skels) if (s.boneTexture) { try { s.boneTexture.dispose(); } catch (e) { /* noop */ } s.boneTexture = null; }
  }
}
