import * as THREE from 'three';

/* =========================================================
   SMART-OBJECT INTERACTIONS — anchors, derived one-shot clips and specs
   (ticket 740f7efd)

   Characters act on registered anchors instead of miming in empty space:
   door handles, seat approach/exit points, wall lean spots, pickup props
   and social contact points. Each interaction has one specification here:

     kind            what the character does
     clip            derived one-shot clip that drives the body
     hand            hand(s) driven by the runtime's two-bone IK to the anchor
     anchorKind      what the real target is
     contactTolerance p95 distance (m) allowed between hand bone and anchor
     bodyTolerance    how far the body may stand from the anchor stand point
     duration        one-shot length in seconds

   The clips are built from slices of the cast's existing clips (Rocketbox
   + locomotion pack) and are labelled `combined` so the Character Lab never
   presents them as captured performances. The runtime adds the matching
   hand IK, body facing/lean and prop/door state changes.
   ========================================================= */

export const INTERACTION_SPECS = {
  openDoor: {
    label: 'Open door', clip: 'OpenDoor', duration: 1.3, hand: 'right',
    anchorKind: 'doorHandle', contactTolerance: 0.03, bodyTolerance: 0.6, reach: 1.25,
    doorOpen: true, source: 'Interact'
  },
  closeDoor: {
    label: 'Close door', clip: 'CloseDoor', duration: 1.3, hand: 'right',
    anchorKind: 'doorHandle', contactTolerance: 0.03, bodyTolerance: 0.6, reach: 1.25,
    doorOpen: false, source: 'Interact'
  },
  wave: {
    label: 'Wave', clip: 'Wave', duration: 1.6, hand: 'right',
    anchorKind: 'self', contactTolerance: 0.05, bodyTolerance: 0.6, reach: 0.1,
    gesture: true, source: 'Talk'
  },
  point: {
    label: 'Point', clip: 'Point', duration: 1.4, hand: 'right',
    anchorKind: 'lookTarget', contactTolerance: 0.05, bodyTolerance: 0.6, reach: 0.1,
    aimTolerance: 0.2, source: 'Present'
  },
  handshake: {
    label: 'Handshake', clip: 'Handshake', duration: 1.3, hand: 'right',
    anchorKind: 'social', contactTolerance: 0.04, bodyTolerance: 0.4, reach: 0.12,
    pairIdeal: 0.66, pairTolerance: 0.22, pairHandTolerance: 0.1, source: 'Talk'
  },
  hug: {
    label: 'Hug', clip: 'Hug', duration: 1.8, hand: 'both',
    anchorKind: 'social', contactTolerance: 0.05, bodyTolerance: 0.4, reach: 0.12,
    pairIdeal: 0.52, pairTolerance: 0.25, source: 'Listen'
  },
  phone: {
    label: 'Use phone', clip: 'Phone', duration: 2.0, hand: 'right',
    anchorKind: 'selfHead', contactTolerance: 0.03, bodyTolerance: 0.6, reach: 0.1,
    source: 'Listen'
  },
  pickUp: {
    label: 'Pick up', clip: 'PickUp', duration: 1.4, hand: 'right',
    anchorKind: 'prop', contactTolerance: 0.03, bodyTolerance: 0.65, reach: 1.25,
    pickup: true, source: 'CrouchIdle'
  },
  putDown: {
    label: 'Put down', clip: 'PutDown', duration: 1.4, hand: 'right',
    anchorKind: 'prop', contactTolerance: 0.03, bodyTolerance: 0.65, reach: 1.25,
    place: true, source: 'CrouchIdle'
  },
  leanWall: {
    label: 'Lean on wall', clip: 'LeanWall', duration: 3.2, hand: 'right',
    anchorKind: 'wallLean', contactTolerance: 0.03, bodyTolerance: 0.5, reach: 1.05,
    lean: true, source: 'Idle'
  },
  sit: {
    label: 'Sit down', clip: 'Sit', duration: 1.4, hand: null,
    anchorKind: 'seatApproach', contactTolerance: null, bodyTolerance: 0.35, reach: 0.5,
    seat: true, source: null
  },
  stand: {
    label: 'Stand up', clip: 'StandUp', duration: 1.4, hand: null,
    anchorKind: 'seatApproach', contactTolerance: null, bodyTolerance: 0.35, reach: 0.5,
    seat: true, source: null
  },
  carry: {
    label: 'Carry item', clip: null, duration: 0, hand: 'right',
    anchorKind: 'prop', contactTolerance: null, bodyTolerance: 0.65, reach: 1.25,
    carry: true, source: null
  }
};

/* Derived clip definitions: logical clip <- slice of an existing cast clip.
   `reverse` plays the same slice backwards (close door / put down). */
export const INTERACTION_CLIPS = [
  { kind: 'openDoor', clip: 'OpenDoor', source: 'Interact', t0: 1.8, duration: 1.3, reverse: false },
  { kind: 'closeDoor', clip: 'CloseDoor', source: 'Interact', t0: 1.8, duration: 1.3, reverse: true },
  { kind: 'wave', clip: 'Wave', source: 'Talk', t0: 2.2, duration: 1.6, reverse: false },
  { kind: 'point', clip: 'Point', source: 'Present', t0: 1.4, duration: 1.4, reverse: false },
  { kind: 'handshake', clip: 'Handshake', source: 'Talk', t0: 8.6, duration: 1.3, reverse: false },
  { kind: 'hug', clip: 'Hug', source: 'Listen', t0: 3.0, duration: 1.8, reverse: false },
  { kind: 'phone', clip: 'Phone', source: 'Listen', t0: 9.2, duration: 2.0, reverse: false },
  { kind: 'pickUp', clip: 'PickUp', source: 'CrouchIdle', altSource: 'Sit', t0: 0.4, duration: 1.4, reverse: false },
  { kind: 'putDown', clip: 'PutDown', source: 'CrouchIdle', altSource: 'Sit', t0: 0.4, duration: 1.4, reverse: true },
  { kind: 'leanWall', clip: 'LeanWall', source: 'Idle', t0: 0.8, duration: 3.2, reverse: false }
];

export function interactionClipKeys() {
  const out = [];
  for (const def of INTERACTION_CLIPS) for (const g of ['M', 'F']) out.push(def.clip + g);
  return out;
}

export function percentile95(values) {
  if (!values || !values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const v = sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * 0.95))];
  return Number.isFinite(v) ? +v.toFixed(4) : null;
}

/* Slice a time window out of a keyframe clip and resample its own key times
   (plus both boundaries) with the clip's real interpolants; `reverse` maps
   the window backwards so a one-shot can undo itself. */
function sliceClip(src, t0, duration, opts) {
  const srcDur = Number(src && src.duration) || 0;
  const dur = Math.min(duration, Math.max(0.1, srcDur || duration));
  const start = Math.max(0, Math.min(Math.max(0, srcDur - dur), t0));
  const end = start + dur;
  const tracks = [];
  for (const tr of src.tracks || []) {
    const size = tr.getValueSize ? tr.getValueSize() : (tr.name.endsWith('.quaternion') ? 4 : 3);
    if (!tr.times || tr.times.length < 2 || !tr.values || tr.values.length < size) continue;
    const times = [0, dur];
    for (let i = 0; i < tr.times.length; i++) {
      const t = tr.times[i] - start;
      if (t > 1e-4 && t < dur - 1e-4) {
        if (opts.reverse) times.push(dur - t);
        else times.push(t);
      }
    }
    const sorted = Array.from(new Set(times.map((v) => +Math.max(0, Math.min(dur, v)).toFixed(5)))).sort((a, b) => a - b);
    if (sorted.length < 2) { sorted.length = 0; sorted.push(0, dur); }
    let interp = null;
    try { interp = tr.createInterpolant ? tr.createInterpolant() : null; } catch (e) { interp = null; }
    const outT = new Float32Array(sorted.length);
    const outV = new Float32Array(sorted.length * size);
    for (let i = 0; i < sorted.length; i++) {
      const tau = sorted[i];
      const localT = opts.reverse ? dur - tau : tau;
      const sampleT = Math.max(0, Math.min(srcDur || dur, start + localT));
      outT[i] = tau;
      let v = null;
      if (interp) { try { v = interp.evaluate(sampleT); } catch (e) { v = null; } }
      for (let k = 0; k < size; k++) {
        const fallback = tr.name.endsWith('.quaternion') && k === 3 ? 1 : 0;
        outV[i * size + k] = v && Number.isFinite(v[k]) ? v[k] : fallback;
      }
    }
    const Ctor = size === 4 ? THREE.QuaternionKeyframeTrack : THREE.VectorKeyframeTrack;
    tracks.push(new Ctor(tr.name, outT, outV));
  }
  return new THREE.AnimationClip(opts.name, dur, tracks);
}

/* Build every derived interaction clip for both genders from the loaded cast
   clips. Returns a map keyed like the cast clips (WaveM, WaveF, …). */
export function buildInteractionClips(clips) {
  const out = {};
  if (!clips) return out;
  const cache = new Map();
  for (const g of ['M', 'F']) {
    for (const def of INTERACTION_CLIPS) {
      const src = clips[def.source + g] || clips[def.source] ||
        (def.altSource ? (clips[def.altSource + g] || clips[def.altSource]) : null);
      if (!src) continue;
      const key = src.name + '|' + def.t0 + '|' + def.duration + '|' + (def.reverse ? 1 : 0);
      let base = cache.get(key);
      if (!base) {
        base = sliceClip(src, def.t0, def.duration, { name: src.name + ':slice', reverse: def.reverse });
        cache.set(key, base);
      }
      const target = def.clip + g;
      const clip = new THREE.AnimationClip(target, base.duration, base.tracks);
      clip.name = target;
      clip.derived = 'combined';
      clip.sourceClips = [src.name || (def.source + g)];
      clip.reviewerLabel = 'combined · ' + (src.name || (def.source + g)) + ' slice + IK (' + def.kind + ')';
      clip.interactionKind = def.kind;
      out[target] = clip;
    }
  }
  return out;
}

/* Compute a world point from a character's local frame helper used by both
   the runtime and QA: forward/right vectors on the ground plane. */
export function facingVectors(yaw) {
  const s = Math.sin(yaw || 0), c = Math.cos(yaw || 0);
  return { fx: s, fz: c, rx: -c, rz: s };
}

/* Angular difference in [-PI, PI]. */
export function yawDelta(a, b) {
  let d = (a || 0) - (b || 0);
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
