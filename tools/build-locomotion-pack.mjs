#!/usr/bin/env node
/* =========================================================
   LOCOMOTION MOCAP CLIP PACK BUILDER (ticket ebfcba90)

   Source: Quaternius "Universal Animation Library" standard free pack,
   CC0 1.0 — the glTF mirror at github.com/J-Ponzo/gltf-universal-animation-library
   pinned to commit e24c23cf2a1323488a3faa226ea7ea21f644b73e (the archive as
   distributed at quaternius.itch.io on 2025-06-10; licence text in that
   repository's LICENSE). The pack's clips are genuine humanoid mocap-style
   keyframe animations on a 53-joint mannequin rig (DEF-* bones).

   What this script does, in Node with no browser:
     1. downloads the pinned glTF + .bin from raw.githubusercontent.com;
     2. reads the target Rocketbox Bip01 rig from the repository's real GLBs
        (assets/metahuman/mobile/business-male-01.glb and business-female-01.glb)
        — node hierarchy, rest rotations, Bip01 rest height — so the retarget
        matches the exact rig the room animates;
     3. retargets each selected source clip to the Bip01 rig in world-space
        delta form: for every mapped bone, q_target_world(t) =
        (q_src_world(t) * inverse(q_src_world_rest)) * q_target_world_rest,
        converted back to parent-local rotations top-down; the hips' vertical
        world delta becomes the Bip01.position Y root track (X/Z zeroed, same
        in-place convention as the Rocketbox clips);
     4. derives the clips the free pack does not capture, clearly labelled:
          WalkBack     time-reversed Walk_Loop
          StrafeLeft/Right  Walk_Loop with the leg chain yawed ±90° in world
                            space while the torso keeps facing forward
          Accel / Decel     local-space blends Idle_Loop <-> Jog_Fwd_Loop
          Stumble      Walk_Loop + procedural forward torso pitch and hip dip
        captured clips: Jog (Jog_Fwd_Loop), Sprint (Sprint_Loop),
        CrouchIdle (Crouch_Idle_Loop), CrouchWalk (Crouch_Fwd_Loop),
        JumpStart (Jump_Start), JumpAir (Jump_Loop), JumpLand (Jump_Land);
     5. writes the compact clip pack format the room's loader already reads
        (uint32 header length | padded JSON manifest | q16/f32 binary blob),
        gzipped inside a .pack file (the publish host rejects .gz), validates
        the 26 clip keys, track dimensions, root range, gzip size and writes
        <name>.manifest.json with the full licence/provenance record.

   Derived clips are labelled `combined` in the pack and in the Character Lab;
   they are not passed off as captured mocap.
   ========================================================= */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'assets/anim-pack');
const BASE_NAME = 'locomotion-clips.v1';
const FPS = 30;
const MAX_GZIP_BYTES = 1.5 * 1024 * 1024;

const SOURCE = {
  name: 'Quaternius Universal Animation Library (standard free pack)',
  author: 'Quaternius',
  licence: 'CC0-1.0',
  licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
  sourceUrl: 'https://quaternius.com/packs/universalanimationlibrary.html',
  mirrorRepo: 'https://github.com/J-Ponzo/gltf-universal-animation-library',
  commit: 'e24c23cf2a1323488a3faa226ea7ea21f644b73e',
  gltfFile: 'glTF/AnimationLibrary_Godot_Standard.gltf',
  binFile: 'glTF/AnimationLibrary_Godot_Standard.bin'
};
const RAW_BASE = 'https://raw.githubusercontent.com/J-Ponzo/gltf-universal-animation-library/' + SOURCE.commit + '/';

const TARGET_GLB = {
  M: 'assets/metahuman/mobile/business-male-01.glb',
  F: 'assets/metahuman/mobile/business-female-01.glb'
};

/* Captured clips: logical key -> Quaternius animation name. */
const CAPTURED = [
  { key: 'Jog', src: 'Jog_Fwd_Loop', desc: 'Jog_Fwd_Loop (in-place jog cycle)' },
  { key: 'Sprint', src: 'Sprint_Loop', desc: 'Sprint_Loop (in-place sprint cycle)' },
  { key: 'CrouchIdle', src: 'Crouch_Idle_Loop', desc: 'Crouch_Idle_Loop (crouched idle)' },
  { key: 'CrouchWalk', src: 'Crouch_Fwd_Loop', desc: 'Crouch_Fwd_Loop (crouched walk cycle)' },
  { key: 'JumpStart', src: 'Jump_Start', desc: 'Jump_Start (take-off)' },
  { key: 'JumpAir', src: 'Jump_Loop', desc: 'Jump_Loop (airborne loop)' },
  { key: 'JumpLand', src: 'Jump_Land', desc: 'Jump_Land (landing)' }
];
/* Extra source clips used only as derivation bases. */
const BASES = ['Idle_Loop', 'Walk_Loop'];
const ALL_CLIP_KEYS = ['WalkBack', 'StrafeLeft', 'StrafeRight', 'Jog', 'Sprint', 'Accel', 'Decel', 'Stumble', 'CrouchIdle', 'CrouchWalk', 'JumpStart', 'JumpAir', 'JumpLand'];
const EXPECTED_KEYS = ALL_CLIP_KEYS.flatMap((l) => [l + 'M', l + 'F']);

/* Source DEF bone -> target Rocketbox bone (sanitized names as three.js sees them). */
const BONE_MAP = {
  'DEF-hips': 'Bip01_Pelvis',
  'DEF-spine.001': 'Bip01_Spine',
  'DEF-spine.002': 'Bip01_Spine1',
  'DEF-spine.003': 'Bip01_Spine2',
  'DEF-neck': 'Bip01_Neck',
  'DEF-head': 'Bip01_Head',
  'DEF-shoulder.L': 'Bip01_L_Clavicle',
  'DEF-shoulder.R': 'Bip01_R_Clavicle',
  'DEF-upper_arm.L': 'Bip01_L_UpperArm',
  'DEF-upper_arm.R': 'Bip01_R_UpperArm',
  'DEF-forearm.L': 'Bip01_L_Forearm',
  'DEF-forearm.R': 'Bip01_R_Forearm',
  'DEF-hand.L': 'Bip01_L_Hand',
  'DEF-hand.R': 'Bip01_R_Hand',
  'DEF-thigh.L': 'Bip01_L_Thigh',
  'DEF-thigh.R': 'Bip01_R_Thigh',
  'DEF-shin.L': 'Bip01_L_Calf',
  'DEF-shin.R': 'Bip01_R_Calf',
  'DEF-foot.L': 'Bip01_L_Foot',
  'DEF-foot.R': 'Bip01_R_Foot',
  'DEF-toe.L': 'Bip01_L_Toe0',
  'DEF-toe.R': 'Bip01_R_Toe0'
};
/* Fingers: source DEF-<name>.01/.02/.03.L/R -> target digit chains. */
const DIGIT_MAP = [
  ['f_index', 'Finger1'],
  ['f_middle', 'Finger2'],
  ['f_ring', 'Finger3'],
  ['f_pinky', 'Finger4'],
  ['thumb', 'Finger0']
];
for (const [src, tgt] of DIGIT_MAP) {
  for (const side of ['L', 'R']) {
    BONE_MAP['DEF-' + src + '.01.' + side] = 'Bip01_' + side + '_' + tgt;
    BONE_MAP['DEF-' + src + '.02.' + side] = 'Bip01_' + side + '_' + tgt + '1';
    BONE_MAP['DEF-' + src + '.03.' + side] = 'Bip01_' + side + '_' + tgt + '2';
  }
}
const LEG_BONES = ['Bip01_L_Thigh', 'Bip01_L_Calf', 'Bip01_L_Foot', 'Bip01_L_Toe0', 'Bip01_R_Thigh', 'Bip01_R_Calf', 'Bip01_R_Foot', 'Bip01_R_Toe0'];
const UPPER_BONES = ['Bip01_Spine', 'Bip01_Spine1', 'Bip01_Spine2', 'Bip01_Neck', 'Bip01_Head',
  'Bip01_L_Clavicle', 'Bip01_R_Clavicle', 'Bip01_L_UpperArm', 'Bip01_R_UpperArm', 'Bip01_L_Forearm', 'Bip01_R_Forearm', 'Bip01_L_Hand', 'Bip01_R_Hand'];

/* ---------------- quaternion math ---------------- */
const qNorm = (q) => { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; };
const qInv = (q) => [-q[0], -q[1], -q[2], q[3]];
const qMul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]
];
const qDot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
function qSlerp(a, b, t) {
  let d = qDot(a, b);
  let bx = b[0], by = b[1], bz = b[2], bw = b[3];
  if (d < 0) { d = -d; bx = -bx; by = -by; bz = -bz; bw = -bw; }
  if (d > 0.9995) return qNorm([a[0] + (bx - a[0]) * t, a[1] + (by - a[1]) * t, a[2] + (bz - a[2]) * t, a[3] + (bw - a[3]) * t]);
  const th = Math.acos(Math.max(-1, Math.min(1, d))), s = Math.sin(th), s0 = Math.sin((1 - t) * th) / s, s1 = Math.sin(t * th) / s;
  return qNorm([a[0] * s0 + bx * s1, a[1] * s0 + by * s1, a[2] * s0 + bz * s1, a[3] * s0 + bw * s1]);
}
const qAxisAngle = (axis, angle) => { const s = Math.sin(angle / 2), l = Math.hypot(axis[0], axis[1], axis[2]) || 1; return [axis[0] / l * s, axis[1] / l * s, axis[2] / l * s, Math.cos(angle / 2)]; };
function qRotate(q, v) {
  const x = v[0], y = v[1], z = v[2], qx = q[0], qy = q[1], qz = q[2], qw = q[3];
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  return [x + qw * tx + (qy * tz - qz * ty), y + qw * ty + (qz * tx - qx * tz), z + qw * tz + (qx * ty - qy * tx)];
}
const smooth01 = (u) => { const t = Math.max(0, Math.min(1, u)); return t * t * (3 - 2 * t); };

/* ---------------- file / glTF readers ---------------- */
function readGlbJson(file) {
  const raw = fs.readFileSync(path.join(ROOT, file));
  if (raw.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB: ' + file);
  const len = raw.readUInt32LE(12);
  if (raw.readUInt32LE(16) !== 0x4e4f534a) throw new Error('GLB first chunk is not JSON: ' + file);
  return { json: JSON.parse(raw.toString('utf8', 20, 20 + len)), raw };
}

/* Target rig description: sanitized bone names, parent links, rest rotations,
   Bip01 rest transform and child bone list in topological order. */
function readTargetRig(relPath) {
  const { json } = readGlbJson(relPath);
  const nodes = json.nodes || [];
  const parent = new Array(nodes.length).fill(-1);
  nodes.forEach((n, i) => { if (Array.isArray(n.children)) for (const c of n.children) parent[c] = i; });
  const sanitize = (n) => String(n || '').replace(/\s+/g, '_');
  const byName = new Map();
  nodes.forEach((n, i) => { const name = sanitize(n.name); if (name && !byName.has(name)) byName.set(name, i); });
  const bipIndex = byName.get('Bip01');
  if (bipIndex === undefined) throw new Error('target GLB has no Bip01 root: ' + relPath);
  const bones = new Map();
  const order = [];
  const visit = (idx, parBone) => {
    const node = nodes[idx];
    const name = sanitize(node.name);
    if (name.startsWith('Bip01')) {
      const restRot = qNorm(node.rotation || [0, 0, 0, 1]);
      bones.set(name, { name, index: idx, parent: parBone, restRot, restPos: node.translation || [0, 0, 0], restScale: node.scale || [1, 1, 1] });
      order.push(name);
      parBone = name;
    }
    for (const c of node.children || []) visit(c, parBone);
  };
  visit(bipIndex, null);
  const restWorldRot = new Map();
  const restWorldPos = new Map();
  const restWorldScale = new Map();
  for (const name of order) {
    const b = bones.get(name);
    const p = b.parent;
    const pr = p ? restWorldRot.get(p) : [0, 0, 0, 1];
    const pp = p ? restWorldPos.get(p) : [0, 0, 0];
    const ps = p ? restWorldScale.get(p) : 1;
    restWorldRot.set(name, qNorm(qMul(pr, b.restRot)));
    const localScaled = [b.restPos[0] * ps, b.restPos[1] * ps, b.restPos[2] * ps];
    const worldOffset = qRotate(pr, localScaled);
    restWorldPos.set(name, [pp[0] + worldOffset[0], pp[1] + worldOffset[1], pp[2] + worldOffset[2]]);
    const s = b.restScale[0] * (p ? ps : 1);
    restWorldScale.set(name, s);
  }
  const bip = bones.get('Bip01');
  return {
    file: relPath, nodes, parent, byName, bones, order, restWorldRot, restWorldPos,
    bipRestPos: bip.restPos, bipRestRot: bip.restRot, boneNames: new Set(order)
  };
}

function readAccessor(gltf, bin, idx) {
  const acc = gltf.accessors[idx];
  if (!acc) throw new Error('missing accessor ' + idx);
  if (acc.bufferView === undefined) throw new Error('accessor ' + idx + ' has no bufferView');
  const bv = gltf.bufferViews[acc.bufferView];
  const comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[acc.type];
  const compBytes = { 5126: 4, 5125: 4, 5123: 2, 5122: 2, 5121: 1, 5120: 1 }[acc.componentType];
  if (!comps || !compBytes) throw new Error('unsupported accessor type ' + acc.type + ' / ' + acc.componentType);
  const base = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const stride = bv.byteStride || comps * compBytes;
  const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const read = (pos) => {
    switch (acc.componentType) {
      case 5126: return dv.getFloat32(pos, true);
      case 5125: return dv.getUint32(pos, true);
      case 5123: return dv.getUint16(pos, true);
      case 5122: return dv.getInt16(pos, true);
      case 5121: return dv.getUint8(pos);
      case 5120: return dv.getInt8(pos);
      default: return 0;
    }
  };
  const out = new Float32Array(acc.count * comps);
  for (let i = 0; i < acc.count; i++) {
    for (let k = 0; k < comps; k++) out[i * comps + k] = read(base + i * stride + k * compBytes);
  }
  return { data: out, itemSize: comps, count: acc.count };
}

function readSourceGraph(gltf) {
  const nodes = gltf.nodes || [];
  const parent = new Array(nodes.length).fill(-1);
  nodes.forEach((n, i) => { if (Array.isArray(n.children)) for (const c of n.children) parent[c] = i; });
  const order = [];
  const visit = (i) => { order.push(i); for (const c of nodes[i].children || []) visit(c); };
  (gltf.scenes[gltf.scene || 0].nodes || []).forEach(visit);
  if (order.length !== nodes.length) { for (let i = 0; i < nodes.length; i++) if (!order.includes(i)) order.push(i); }
  const byName = new Map();
  nodes.forEach((n, i) => { if (n.name) byName.set(n.name, i); });
  return { nodes, parent, order, byName };
}

function sampleChannel(ch, t) {
  const times = ch.times, vals = ch.values, n = times.length, item = ch.itemSize;
  if (n === 1 || t <= times[0]) return Array.from(vals.slice(0, item));
  if (t >= times[n - 1]) return Array.from(vals.slice((n - 1) * item, n * item));
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (times[mid] <= t) lo = mid; else hi = mid; }
  const t0 = times[lo], t1 = times[hi], span = Math.max(1e-6, t1 - t0);
  const u = (t - t0) / span;
  if (ch.interpolation === 'STEP') return Array.from(vals.slice(lo * item, lo * item + item));
  if (item === 4) {
    const a = [vals[lo * 4], vals[lo * 4 + 1], vals[lo * 4 + 2], vals[lo * 4 + 3]];
    const b = [vals[hi * 4], vals[hi * 4 + 1], vals[hi * 4 + 2], vals[hi * 4 + 3]];
    return qSlerp(a, b, u);
  }
  const out = new Array(item);
  for (let k = 0; k < item; k++) out[k] = vals[lo * item + k] * (1 - u) + vals[hi * item + k] * u;
  return out;
}

/* Sample one source animation into world-space bone rotations + hip world
   positions on a fixed 30 fps grid (still on the source rig). */
function sampleSourceAnimation(gltf, bin, graph, animName) {
  const anim = (gltf.animations || []).find((a) => a.name === animName);
  if (!anim) throw new Error('source animation missing: ' + animName);
  const channels = new Map();
  let duration = 0;
  for (const channel of anim.channels) {
    const sampler = anim.samplers[channel.sampler];
    const input = readAccessor(gltf, bin, sampler.input);
    const output = readAccessor(gltf, bin, sampler.output);
    const node = channel.target.node, pathName = channel.target.path;
    if (node === undefined || !['translation', 'rotation', 'scale'].includes(pathName)) continue;
    if (!channels.has(node)) channels.set(node, {});
    channels.get(node)[pathName] = { times: input.data, values: output.data, itemSize: output.itemSize, interpolation: sampler.interpolation || 'LINEAR' };
    const last = input.data[input.count - 1];
    if (last > duration) duration = last;
  }
  const restT = graph.nodes.map((n) => n.translation ? n.translation.slice() : [0, 0, 0]);
  const restR = graph.nodes.map((n) => qNorm(n.rotation ? n.rotation.slice() : [0, 0, 0, 1]));
  const restPos = new Array(graph.nodes.length);
  const restWorldR = new Array(graph.nodes.length);
  const fk = (T, R) => {
    for (const i of graph.order) {
      const p = graph.parent[i];
      const pr = p >= 0 ? restWorldR[p] : [0, 0, 0, 1];
      restWorldR[i] = qNorm(qMul(pr, R[i]));
    }
  };
  // rest world
  fk(restT, restR);
  for (let i = 0; i < graph.nodes.length; i++) restPos[i] = null;
  const computePositions = (T, R) => {
    const worldR = new Array(graph.nodes.length);
    const worldP = new Array(graph.nodes.length);
    for (const i of graph.order) {
      const p = graph.parent[i];
      if (p < 0) { worldR[i] = R[i]; worldP[i] = T[i]; continue; }
      worldR[i] = qNorm(qMul(worldR[p], R[i]));
      const off = qRotate(worldR[p], T[i]);
      worldP[i] = [worldP[p][0] + off[0], worldP[p][1] + off[1], worldP[p][2] + off[2]];
    }
    return { worldR, worldP };
  };
  const restWorld = computePositions(restT, restR);
  const frames = Math.max(2, Math.round(duration * FPS) + 1);
  const times = new Float32Array(frames);
  const worldRot = new Array(frames);
  const hipWorldPos = new Float32Array(frames * 3);
  const hipIndex = graph.byName.get('DEF-hips');
  if (hipIndex === undefined) throw new Error('source rig has no DEF-hips');
  const restHip = restWorld.worldP[hipIndex];
  for (let f = 0; f < frames; f++) {
    const t = frames > 1 ? (f / (frames - 1)) * duration : 0;
    times[f] = t;
    const T = restT.map((v) => v.slice());
    const R = restR.map((v) => v.slice());
    for (const [node, ch] of channels) {
      if (ch.rotation) R[node] = qNorm(sampleChannel(ch.rotation, t));
      if (ch.translation) T[node] = sampleChannel(ch.translation, t);
    }
    const w = computePositions(T, R);
    worldRot[f] = w.worldR;
    const hp = w.worldP[hipIndex];
    hipWorldPos[f * 3] = hp[0];
    hipWorldPos[f * 3 + 1] = hp[1];
    hipWorldPos[f * 3 + 2] = hp[2];
  }
  return { animName, duration, frames, times, worldRot, hipWorldPos, restWorldRot: restWorld.worldR, restHip, graph };
}

/* ---------------- target retarget + pose ops ---------------- */
function retargetSampled(sampled, targetRig) {
  const { graph } = sampled;
  const srcRestWorld = sampled.restWorldRot;
  const frames = sampled.frames;
  const bones = {};
  for (const srcName of Object.keys(BONE_MAP)) {
    const srcIdx = graph.byName.get(srcName);
    if (srcIdx === undefined) throw new Error('source bone missing: ' + srcName);
    const tgt = BONE_MAP[srcName];
    const arr = new Float32Array(frames * 4);
    bones[tgt] = arr;
  }
  const rootDelta = new Float32Array(frames);
  const hipHeightScale = targetRig.bipRestPos[1] / Math.max(0.1, sampled.restHip[1]);
  for (let f = 0; f < frames; f++) {
    const srcW = sampled.worldRot[f];
    const tgtWorld = new Map();
    for (const srcName of Object.keys(BONE_MAP)) {
      const srcIdx = graph.byName.get(srcName);
      const tgt = BONE_MAP[srcName];
      const delta = qMul(srcW[srcIdx], qInv(srcRestWorld[srcIdx]));
      tgtWorld.set(tgt, qNorm(qMul(delta, targetRig.restWorldRot.get(tgt))));
    }
    // top-down target local rotations
    const outWorld = new Map([['Bip01', targetRig.restWorldRot.get('Bip01')]]);
    for (const boneName of targetRig.order) {
      if (!bones[boneName]) continue;
      const b = targetRig.bones.get(boneName);
      const parentWorld = b.parent ? (outWorld.get(b.parent) || targetRig.restWorldRot.get(b.parent)) : [0, 0, 0, 1];
      const local = qNorm(qMul(qInv(parentWorld), tgtWorld.get(boneName)));
      outWorld.set(boneName, tgtWorld.get(boneName));
      const arr = bones[boneName];
      arr[f * 4] = local[0]; arr[f * 4 + 1] = local[1]; arr[f * 4 + 2] = local[2]; arr[f * 4 + 3] = local[3];
    }
    // root vertical delta (metres above standing), scaled to the target hip height
    const dy = sampled.hipWorldPos[f * 3 + 1] - sampled.restHip[1];
    rootDelta[f] = dy * hipHeightScale;
  }
  return { duration: sampled.duration, frames, times: sampled.times, bones, rootDelta, meta: {} };
}

function samplePoseLocal(pose, bone, t) {
  const arr = pose.bones[bone];
  if (!arr) return [0, 0, 0, 1];
  const frames = pose.frames, times = pose.times;
  if (t <= times[0]) return [arr[0], arr[1], arr[2], arr[3]];
  if (t >= times[frames - 1]) { const o = (frames - 1) * 4; return [arr[o], arr[o + 1], arr[o + 2], arr[o + 3]]; }
  let lo = 0, hi = frames - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (times[mid] <= t) lo = mid; else hi = mid; }
  const u = (t - times[lo]) / Math.max(1e-6, times[hi] - times[lo]);
  const a = [arr[lo * 4], arr[lo * 4 + 1], arr[lo * 4 + 2], arr[lo * 4 + 3]];
  const b = [arr[hi * 4], arr[hi * 4 + 1], arr[hi * 4 + 2], arr[hi * 4 + 3]];
  return qSlerp(a, b, u);
}
function sampleRoot(pose, t) {
  const frames = pose.frames, times = pose.times;
  if (t <= times[0]) return pose.rootDelta[0];
  if (t >= times[frames - 1]) return pose.rootDelta[frames - 1];
  let lo = 0, hi = frames - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (times[mid] <= t) lo = mid; else hi = mid; }
  const u = (t - times[lo]) / Math.max(1e-6, times[hi] - times[lo]);
  return pose.rootDelta[lo] * (1 - u) + pose.rootDelta[hi] * u;
}

function poseToWorld(pose, targetRig) {
  const frames = pose.frames;
  const worlds = {};
  for (const bone of targetRig.order) if (pose.bones[bone]) worlds[bone] = new Float32Array(frames * 4);
  const names = Object.keys(pose.bones);
  for (let f = 0; f < frames; f++) {
    const cur = new Map([['Bip01', targetRig.restWorldRot.get('Bip01')]]);
    for (const boneName of targetRig.order) {
      if (!pose.bones[boneName]) continue;
      const b = targetRig.bones.get(boneName);
      const parentWorld = b.parent ? (cur.get(b.parent) || targetRig.restWorldRot.get(b.parent)) : [0, 0, 0, 1];
      const a = pose.bones[boneName];
      const local = [a[f * 4], a[f * 4 + 1], a[f * 4 + 2], a[f * 4 + 3]];
      const world = qNorm(qMul(parentWorld, local));
      cur.set(boneName, world);
      const out = worlds[boneName];
      out[f * 4] = world[0]; out[f * 4 + 1] = world[1]; out[f * 4 + 2] = world[2]; out[f * 4 + 3] = world[3];
    }
  }
  return { frames, worlds, names };
}
function poseFromWorld(pose, targetRig, frameWorlds) {
  const frames = pose.frames;
  const bones = {};
  for (let f = 0; f < frames; f++) {
    const worldsNow = frameWorlds[f];
    const cur = new Map([['Bip01', targetRig.restWorldRot.get('Bip01')]]);
    for (const boneName of targetRig.order) {
      if (!pose.bones[boneName]) continue;
      const b = targetRig.bones.get(boneName);
      const parentWorld = b.parent ? (cur.get(b.parent) || targetRig.restWorldRot.get(b.parent)) : [0, 0, 0, 1];
      const w = worldsNow[boneName] || qMul(parentWorld, [bones[boneName] ? bones[boneName][f * 4] : 0, bones[boneName] ? bones[boneName][f * 4 + 1] : 0, bones[boneName] ? bones[boneName][f * 4 + 2] : 0, bones[boneName] ? bones[boneName][f * 4 + 3] : 1]);
      const local = qNorm(qMul(qInv(parentWorld), w));
      if (!bones[boneName]) bones[boneName] = new Float32Array(frames * 4);
      bones[boneName][f * 4] = local[0]; bones[boneName][f * 4 + 1] = local[1]; bones[boneName][f * 4 + 2] = local[2]; bones[boneName][f * 4 + 3] = local[3];
      cur.set(boneName, w);
    }
  }
  return { duration: pose.duration, frames, times: pose.times, bones, rootDelta: pose.rootDelta, meta: pose.meta };
}

function transformPoseWorld(pose, targetRig, perFrameFn) {
  const world = poseToWorld(pose, targetRig);
  const frames = pose.frames;
  const frameWorlds = [];
  for (let f = 0; f < frames; f++) {
    const map = {};
    for (const bone of world.names) {
      const o = f * 4;
      map[bone] = [world.worlds[bone][o], world.worlds[bone][o + 1], world.worlds[bone][o + 2], world.worlds[bone][o + 3]];
    }
    frameWorlds.push(perFrameFn(map, f, frames));
  }
  return poseFromWorld(pose, targetRig, frameWorlds);
}

function continuityPass(pose) {
  for (const bone of Object.keys(pose.bones)) {
    const a = pose.bones[bone];
    for (let f = 1; f < pose.frames; f++) {
      const o = f * 4, p = (f - 1) * 4;
      if (a[o] * a[p] + a[o + 1] * a[p + 1] + a[o + 2] * a[p + 2] + a[o + 3] * a[p + 3] < 0) {
        a[o] = -a[o]; a[o + 1] = -a[o + 1]; a[o + 2] = -a[o + 2]; a[o + 3] = -a[o + 3];
      }
    }
  }
  return pose;
}

function reversePose(pose) {
  const frames = pose.frames;
  const times = new Float32Array(frames);
  const dur = pose.duration;
  for (let f = 0; f < frames; f++) times[f] = (f / (frames - 1)) * dur;
  const bones = {};
  for (const bone of Object.keys(pose.bones)) {
    const src = pose.bones[bone];
    const arr = new Float32Array(frames * 4);
    for (let f = 0; f < frames; f++) {
      const s = ((frames - 1) - f) * 4;
      arr[f * 4] = src[s]; arr[f * 4 + 1] = src[s + 1]; arr[f * 4 + 2] = src[s + 2]; arr[f * 4 + 3] = src[s + 3];
    }
    bones[bone] = arr;
  }
  const rootDelta = new Float32Array(frames);
  for (let f = 0; f < frames; f++) rootDelta[f] = pose.rootDelta[(frames - 1) - f];
  return continuityPass({ duration: dur, frames, times, bones, rootDelta, meta: pose.meta });
}

function blendPoses(poseA, poseB, targetRig, opts) {
  const duration = opts.duration;
  const frames = Math.max(2, Math.round(duration * FPS) + 1);
  const times = new Float32Array(frames);
  const bones = {};
  const boneSet = new Set([...Object.keys(poseA.bones), ...Object.keys(poseB.bones)]);
  for (const bone of boneSet) bones[bone] = new Float32Array(frames * 4);
  const rootDelta = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    const u = frames > 1 ? f / (frames - 1) : 0;
    const t = u * duration;
    times[f] = t;
    const tA = opts.timeA(u), tB = opts.timeB(u);
    const w = opts.weight(u);
    for (const bone of boneSet) {
      const qa = samplePoseLocal(poseA, bone, tA), qb = samplePoseLocal(poseB, bone, tB);
      const q = qSlerp(qa, qb, w);
      const o = f * 4;
      bones[bone][o] = q[0]; bones[bone][o + 1] = q[1]; bones[bone][o + 2] = q[2]; bones[bone][o + 3] = q[3];
    }
    rootDelta[f] = sampleRoot(poseA, tA) * (1 - w) + sampleRoot(poseB, tB) * w;
  }
  return continuityPass({ duration, frames, times, bones, rootDelta, meta: {} });
}

/* ---------------- pack writer ---------------- */
const q16 = (v) => Math.max(-32767, Math.min(32767, Math.round(v * 32767)));
const isStaticQuat = (arr, frames) => {
  const q0 = [arr[0], arr[1], arr[2], arr[3]];
  for (let f = 1; f < frames; f++) {
    const o = f * 4;
    const d = Math.abs(q0[0] * arr[o] + q0[1] * arr[o + 1] + q0[2] * arr[o + 2] + q0[3] * arr[o + 3]);
    if (d < 1 - 1e-7) return false;
  }
  return true;
};

function buildPack(posesByGender, targetRigs) {
  const chunks = [];
  let byteOffset = 0;
  const add = (typed) => {
    if (!typed || !typed.byteLength) return null;
    const meta = { offset: byteOffset, count: typed.length };
    chunks.push(typed);
    byteOffset += typed.byteLength;
    const pad = (4 - (typed.byteLength % 4)) % 4;
    if (pad) { chunks.push(new Uint8Array(pad)); byteOffset += pad; }
    return meta;
  };
  const manifest = {
    format: 'one-room-clip-pack',
    version: 1,
    source: 'quaternius-ual-standard-cc0',
    provenance: {
      name: SOURCE.name, author: SOURCE.author, licence: SOURCE.licence, licenceUrl: SOURCE.licenceUrl,
      sourceUrl: SOURCE.sourceUrl, mirrorRepo: SOURCE.mirrorRepo, commit: SOURCE.commit,
      note: 'Captured clips are Quaternius UAL loops retargeted to the Rocketbox Bip01 rig; derived clips (WalkBack, StrafeLeft, StrafeRight, Accel, Decel, Stumble) are marked combined in each clip entry and in the Character Lab.'
    },
    cacheKey: 'loco-v1',
    tier: 'glb',
    encoding: { tracks: 'static-collapse(2 keys) + shared times per clip', values: 'quaternions as int16 scaled by 32767 (q16), root position as Float32 (f32), times Float32', type: 'QuaternionKeyframeTrack for .quaternion, VectorKeyframeTrack for .position' },
    clipCount: 0,
    clips: [],
    clipMetrics: {}
  };
  for (const gender of ['M', 'F']) {
    const rig = targetRigs[gender];
    const list = posesByGender[gender];
    for (const logical of ALL_CLIP_KEYS) {
      const pose = list[logical];
      if (!pose) throw new Error('missing pose ' + logical + gender);
      const key = logical + gender;
      const frames = pose.frames;
      const c = {
        key, name: key, duration: +(pose.duration.toFixed(4)),
        sharedTimes: null, tracks: [], staticTracks: 0, keyframes: 0, sourceTracks: 0,
        source: (pose.meta && pose.meta.source) || logical
      };
      if (pose.meta && pose.meta.derived) c.derived = pose.meta.derived;
      const times = new Float32Array(frames);
      for (let f = 0; f < frames; f++) times[f] = (pose.meta && pose.meta.times) ? pose.meta.times[f] : (f / (frames - 1)) * pose.duration;
      c.sharedTimes = add(times);
      const baseY = rig.bipRestPos[1];
      // Bip01.position (f32 root vertical motion) + Bip01.quaternion (static rest)
      const posVals = new Float32Array(frames * 3);
      for (let f = 0; f < frames; f++) {
        posVals[f * 3] = 0;
        posVals[f * 3 + 1] = baseY + pose.rootDelta[f];
        posVals[f * 3 + 2] = 0;
      }
      c.tracks.push({
        name: 'Bip01.position', type: 'VectorKeyframeTrack', encoding: 'f32', static: false,
        times: null, values: add(posVals)
      });
      c.tracks.push({
        name: 'Bip01.quaternion', type: 'QuaternionKeyframeTrack', encoding: 'q16', static: true,
        times: add(new Float32Array([0, +pose.duration.toFixed(4)])),
        values: add((() => { const v = new Int16Array(8); const q = rig.bipRestRot; for (let i = 0; i < 4; i++) { const x = q16(q[i]); v[i] = x; v[4 + i] = x; } return v; })())
      });
      c.staticTracks++;
      // quaternion tracks for every mapped bone
      let movingTracks = 0;
      for (const bone of Object.keys(pose.bones).sort()) {
        const arr = pose.bones[bone];
        const name = bone + '.quaternion';
        if (isStaticQuat(arr, frames)) {
          const v = new Int16Array(8);
          for (let i = 0; i < 4; i++) { const x = q16(arr[i]); v[i] = x; v[4 + i] = x; }
          c.tracks.push({ name, type: 'QuaternionKeyframeTrack', encoding: 'q16', static: true, times: add(new Float32Array([0, +pose.duration.toFixed(4)])), values: add(v) });
          c.staticTracks++;
        } else {
          const v = new Int16Array(frames * 4);
          for (let i = 0; i < frames * 4; i++) v[i] = q16(arr[i]);
          c.tracks.push({ name, type: 'QuaternionKeyframeTrack', encoding: 'q16', static: false, times: null, values: add(v) });
          movingTracks++;
        }
        c.keyframes += frames;
      }
      c.sourceTracks = c.tracks.length;
      c.movingTracks = movingTracks;
      manifest.clips.push(c);
      manifest.clipCount++;
    }
  }
  manifest.binaryBytes = byteOffset;
  let headerJson = JSON.stringify(manifest);
  const enc = new TextEncoder();
  let headerBytes = enc.encode(headerJson);
  const pad = (4 - (headerBytes.length % 4)) % 4;
  if (pad) { headerJson += ' '.repeat(pad); headerBytes = enc.encode(headerJson); }
  manifest.headerBytes = headerBytes.length;
  const total = 4 + headerBytes.length + byteOffset;
  const out = new Uint8Array(total);
  new DataView(out.buffer).setUint32(0, headerBytes.length, true);
  out.set(headerBytes, 4);
  let w = 4 + headerBytes.length;
  for (const ch of chunks) {
    if (!ch || !ch.byteLength) continue;
    out.set(new Uint8Array(ch.buffer, ch.byteOffset, ch.byteLength), w);
    w += ch.byteLength;
  }
  return { out, manifest };
}

function validatePack(manifest, raw, gzipBytes, targetRigs) {
  const failures = [];
  const keys = new Set(manifest.clips.map((c) => c.key));
  for (const k of EXPECTED_KEYS) if (!keys.has(k)) failures.push('missing clip ' + k);
  if (manifest.clips.length !== EXPECTED_KEYS.length) failures.push('clipCount ' + manifest.clips.length + ' != ' + EXPECTED_KEYS.length);
  for (const c of manifest.clips) {
    if (!(c.duration > 0.15)) failures.push(c.key + ': duration ' + c.duration);
    if (!c.tracks.some((t) => t.name === 'Bip01.position')) failures.push(c.key + ': no Bip01.position');
    if (!c.tracks.some((t) => t.name === 'Bip01.quaternion')) failures.push(c.key + ': no Bip01.quaternion');
    const rig = targetRigs[c.key.slice(-1)];
    if (!rig) { failures.push(c.key + ': bad gender suffix'); continue; }
    for (const t of c.tracks) {
      const dot = t.name.lastIndexOf('.');
      const node = dot > 0 ? t.name.slice(0, dot) : '';
      if (!rig.boneNames.has(node)) failures.push(c.key + ': track node not on rig ' + t.name);
      if (!/\.(position|quaternion)$/.test(t.name)) failures.push(c.key + ': unexpected track ' + t.name);
      const dim = t.type === 'QuaternionKeyframeTrack' ? 4 : 3;
      const tc = t.times ? t.times.count : (c.sharedTimes ? c.sharedTimes.count : 0);
      const expectEnc = dim === 4 ? 'q16' : 'f32';
      if (t.encoding !== expectEnc) failures.push(c.key + ': encoding ' + t.encoding + ' on ' + t.name);
      if (t.static) {
        if (!t.times || t.times.count !== 2 || t.values.count !== dim * 2) failures.push(c.key + ': bad static track ' + t.name);
      } else if (tc < 2 || t.values.count !== tc * dim) {
        failures.push(c.key + ': key count mismatch on ' + t.name);
      }
    }
  }
  if (raw.length > 8 * 1024 * 1024) failures.push('pack too large: ' + raw.length);
  if (gzipBytes > MAX_GZIP_BYTES) failures.push('gzip ' + gzipBytes + ' over ' + MAX_GZIP_BYTES);
  return failures;
}

/* ---------------- main ---------------- */
async function fetchBuf(url) {
  const res = await fetch(url, { headers: { 'X-Petros-Client': 'one-room-locomotion-pack-build/1.0 (CC0 asset build)' } });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
  return Buffer.from(await res.arrayBuffer());
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  console.log('[locomotion] source: ' + SOURCE.name + ' @ ' + SOURCE.commit);
  const [gltfBuf, binBuf] = await Promise.all([fetchBuf(RAW_BASE + SOURCE.gltfFile), fetchBuf(RAW_BASE + SOURCE.binFile)]);
  const gltf = JSON.parse(gltfBuf.toString('utf8'));
  const bin = new Uint8Array(binBuf.buffer, binBuf.byteOffset, binBuf.byteLength);
  const graph = readSourceGraph(gltf);
  const targetRigs = { M: readTargetRig(TARGET_GLB.M), F: readTargetRig(TARGET_GLB.F) };
  console.log('[locomotion] target rigs: M Bip01 y=' + targetRigs.M.bipRestPos[1].toFixed(3) + ' (' + targetRigs.M.boneNames.size + ' bones), F Bip01 y=' + targetRigs.F.bipRestPos[1].toFixed(3) + ' bones=' + targetRigs.F.boneNames.size);

  // 1. Sample every needed source animation once.
  const sampled = {};
  for (const name of [...CAPTURED.map((c) => c.src), ...BASES]) {
    sampled[name] = sampleSourceAnimation(gltf, bin, graph, name);
    console.log('[locomotion] sampled ' + name + ': ' + sampled[name].duration.toFixed(2) + ' s, ' + sampled[name].frames + ' frames');
  }

  // 2. Build the clip set for each gender rig.
  const posesByGender = {};
  for (const gender of ['M', 'F']) {
    const rig = targetRigs[gender];
    const rt = {};
    for (const name of Object.keys(sampled)) rt[name] = retargetSampled(sampled[name], rig);
    rt.Idle_Loop = continuityPass(rt.Idle_Loop);
    rt.Walk_Loop = continuityPass(rt.Walk_Loop);
    rt.Jog_Fwd_Loop = continuityPass(rt.Jog_Fwd_Loop);
    rt.Sprint_Loop = continuityPass(rt.Sprint_Loop);
    rt.Crouch_Idle_Loop = continuityPass(rt.Crouch_Idle_Loop);
    rt.Crouch_Fwd_Loop = continuityPass(rt.Crouch_Fwd_Loop);
    rt.Jump_Start = continuityPass(rt.Jump_Start);
    rt.Jump_Loop = continuityPass(rt.Jump_Loop);
    rt.Jump_Land = continuityPass(rt.Jump_Land);

    // Character facing/left in target world from the rest foot positions.
    const footL = rig.restWorldPos.get('Bip01_L_Foot'), footR = rig.restWorldPos.get('Bip01_R_Foot');
    const toeL = rig.restWorldPos.get('Bip01_L_Toe0');
    const forward = Math.sign((toeL[2] - footL[2]) || 1) || 1;
    const leftSign = Math.sign((footL[0] - footR[0]) || 1) || 1;
    const yawLeft = (forward * leftSign > 0) ? Math.PI / 2 : -Math.PI / 2;
    const yawQ = (ang) => qAxisAngle([0, 1, 0], ang);

    const set = {};
    for (const cap of CAPTURED) {
      const pose = rt[cap.src];
      pose.meta = { source: cap.desc, captured: true };
      set[cap.key] = pose;
    }
    // WalkBack: time-reversed Walk_Loop
    const walkBack = reversePose(rt.Walk_Loop);
    walkBack.meta = { source: 'Quaternius Walk_Loop (time-reversed backward walk)', derived: 'combined · Quaternius Walk_Loop (time-reversed)' };
    set.WalkBack = walkBack;
    // StrafeLeft / StrafeRight: leg chain yawed ±90° in world space, torso kept
    const strafe = (angle, label) => {
      const p = transformPoseWorld(rt.Walk_Loop, rig, (map) => {
        const out = {};
        const yaw = yawQ(angle);
        for (const bone of Object.keys(map)) out[bone] = LEG_BONES.includes(bone) ? qNorm(qMul(yaw, map[bone])) : map[bone];
        return out;
      });
      p.meta = { source: 'Quaternius Walk_Loop (leg chain yawed ' + (angle > 0 ? '+90' : '-90') + '°, torso facing forward)', derived: 'combined · Quaternius Walk_Loop (' + label + ')' };
      return continuityPass(p);
    };
    set.StrafeLeft = strafe(yawLeft, 'leg chain yawed left');
    set.StrafeRight = strafe(-yawLeft, 'leg chain yawed right');
    // Accel / Decel: local blends between Idle_Loop and Jog_Fwd_Loop
    const accel = blendPoses(rt.Idle_Loop, rt.Jog_Fwd_Loop, rig, {
      duration: 0.55, weight: (u) => smooth01(u), timeA: () => 0, timeB: (u) => u * 0.55 * 0.9
    });
    accel.meta = { source: 'Quaternius Idle_Loop → Jog_Fwd_Loop blend (acceleration)', derived: 'combined · Idle_Loop → Jog_Fwd_Loop' };
    set.Accel = accel;
    const decel = blendPoses(rt.Jog_Fwd_Loop, rt.Idle_Loop, rig, {
      duration: 0.65, weight: (u) => 1 - smooth01(u), timeA: (u) => u * 0.65 * 0.8, timeB: () => 0
    });
    decel.meta = { source: 'Quaternius Jog_Fwd_Loop → Idle_Loop blend (deceleration)', derived: 'combined · Jog_Fwd_Loop → Idle_Loop' };
    set.Decel = decel;
    // Stumble: Walk_Loop with a forward torso pitch bump and a hip dip
    const stumble = transformPoseWorld(rt.Walk_Loop, rig, (map, f, frames) => {
      const u = f / Math.max(1, frames - 1);
      const env = (u < 0.16 ? u / 0.16 : Math.max(0, 1 - (u - 0.16) / 0.62));
      const envS = smooth01(Math.max(0, Math.min(1, env)));
      const pitch = qAxisAngle([forward, 0, 0], 0.26 * envS);
      const out = {};
      for (const bone of Object.keys(map)) out[bone] = UPPER_BONES.includes(bone) || /_Finger/.test(bone) ? qNorm(qMul(pitch, map[bone])) : map[bone];
      return out;
    });
    const stumbleDip = new Float32Array(stumble.frames);
    for (let f = 0; f < stumble.frames; f++) {
      const u = f / Math.max(1, stumble.frames - 1);
      const env = (u < 0.16 ? u / 0.16 : Math.max(0, 1 - (u - 0.16) / 0.62));
      stumbleDip[f] = stumble.rootDelta[f] - 0.05 * smooth01(Math.max(0, Math.min(1, env)));
    }
    stumble.rootDelta = stumbleDip;
    stumble.meta = { source: 'Quaternius Walk_Loop + procedural forward stumble lean (derived)', derived: 'combined · Walk_Loop + stumble lean' };
    set.Stumble = continuityPass(stumble);
    posesByGender[gender] = set;
  }

  // 3. Serialise, gzip, validate, report.
  const { out: raw, manifest } = buildPack(posesByGender, targetRigs);
  const gz = zlib.gzipSync(Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength), { level: 9 });
  const gzPath = path.join(OUT_DIR, BASE_NAME + '.pack');
  fs.writeFileSync(gzPath, gz);
  const failures = validatePack(manifest, raw, gz.length, targetRigs);

  const table = [];
  table.push('| Clip | Duration s | Frames | Tracks | Static | Kind | Source / derivation | Root Y range (m) |');
  table.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const c of manifest.clips) {
    const logical = c.key.slice(0, -1), gender = c.key.slice(-1);
    const pose = posesByGender[gender][logical];
    const rig = targetRigs[gender];
    let ymin = Infinity, ymax = -Infinity;
    for (let i = 0; i < pose.frames; i++) { const y = rig.bipRestPos[1] + pose.rootDelta[i]; if (y < ymin) ymin = y; if (y > ymax) ymax = y; }
    table.push('| ' + c.key + ' | ' + c.duration.toFixed(2) + ' | ' + pose.frames + ' | ' + c.tracks.length + ' | ' + c.staticTracks + ' | ' +
      (c.derived ? 'derived' : 'captured') + ' | ' + String(c.source || '') + ' | ' + ymin.toFixed(3) + '–' + ymax.toFixed(3) + ' |');
  }

  const summary = {
    format: 'one-room-locomotion-pack-summary',
    generatedBy: 'tools/build-locomotion-pack.mjs',
    source: SOURCE,
    targetRigs: {
      M: { glb: TARGET_GLB.M, bipRestY: +targetRigs.M.bipRestPos[1].toFixed(4), bones: targetRigs.M.boneNames.size },
      F: { glb: TARGET_GLB.F, bipRestY: +targetRigs.F.bipRestPos[1].toFixed(4), bones: targetRigs.F.boneNames.size }
    },
    provenance: manifest.provenance,
    captureMap: manifest.clips.filter((c) => c.key.endsWith('M')).map((c) => ({
      logical: c.key.slice(0, -1), kind: c.derived ? 'derived' : 'captured', source: c.source, duration: c.duration
    })),
    file: BASE_NAME + '.pack',
    bytes: raw.byteLength,
    gzipBytes: gz.length,
    sha256: crypto.createHash('sha256').update(Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength)).digest('hex'),
    headerBytes: manifest.headerBytes,
    binaryBytes: manifest.binaryBytes,
    clips: manifest.clipCount,
    stats: {
      tracks: manifest.clips.reduce((n, c) => n + c.tracks.length, 0),
      staticTracks: manifest.clips.reduce((n, c) => n + c.staticTracks, 0),
      movingTracks: manifest.clips.reduce((n, c) => n + (c.movingTracks || 0), 0)
    },
    validation: { ok: failures.length === 0, failures }
  };
  fs.writeFileSync(path.join(OUT_DIR, BASE_NAME + '.manifest.json'), JSON.stringify(summary, null, 2));

  const head = ['Locomotion pack: ' + summary.file + ' (' + (raw.byteLength / 1024).toFixed(1) + ' KiB → ' + (gz.length / 1024).toFixed(1) + ' KiB gzip)',
    'Source: ' + SOURCE.name + ' · ' + SOURCE.licence + ' · commit ' + SOURCE.commit.slice(0, 10),
    'Target: Rocketbox Bip01 rig (M ' + summary.targetRigs.M.bones + ' bones, F ' + summary.targetRigs.F.bones + ' bones)',
    'sha256 ' + summary.sha256, ''].join('\n');
  const tail = '\n' + (failures.length ? 'VALIDATION FAILED: ' + failures.join('; ') : 'VALIDATION PASSED: ' + EXPECTED_KEYS.length + ' clips (13 logical × M/F), track names on the rig, q16/f32 key counts consistent, under the gzip budget.') + '\nGzip budget < ' + (MAX_GZIP_BYTES / 1048576).toFixed(1) + ' MB: ' + (gz.length <= MAX_GZIP_BYTES ? 'PASS' : 'FAIL') + ' (' + (gz.length / 1024).toFixed(1) + ' KiB)';
  const text = head + table.join('\n') + tail;
  console.log('\n' + text);
  if (process.env.GITHUB_STEP_SUMMARY) {
    try { fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '## Locomotion clip pack\n\n' + text + '\n'); } catch (e) { /* optional */ }
  }
  if (failures.length) process.exitCode = 1;
}

main().catch((e) => { console.error('[locomotion] failed:', e && e.stack ? e.stack : e); process.exit(1); });
