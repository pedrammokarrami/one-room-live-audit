import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { RocketboxCast } from './character/rocketbox.js';

/* =========================================================
   AIGAMERIA CHARACTER ENGINE — model, palette and skeletal clips

   This module owns the avatar GLB, the outfit recolouring and the
   keyframed clips. It no longer moves anyone: movement, navigation,
   behaviour and collision belong to src/character/*.
   ========================================================= */

const AX = new THREE.Vector3(1, 0, 0);
const AY = new THREE.Vector3(0, 1, 0);
const AZ = new THREE.Vector3(0, 0, 1);
const FPS = 30;
const CLIP_DEFS = [
  { name: 'Idle', dur: 4.0 }, { name: 'Walk', dur: 1.0 }, { name: 'Run', dur: 0.64 },
  { name: 'Type', dur: 1.8 }, { name: 'SitType', dur: 1.8 }, { name: 'Talk', dur: 3.2 },
  { name: 'Listen', dur: 2.8 }, { name: 'Present', dur: 3.0 }, { name: 'Turn', dur: 1.0 },
  { name: 'StartWalk', dur: 0.5 }, { name: 'StopWalk', dur: 0.55 },
  { name: 'Sit', dur: 0.9 }, { name: 'SitIdle', dur: 3.6 }, { name: 'StandUp', dur: 0.9 },
  { name: 'Interact', dur: 1.1 }
];
// The seated pose is authored for this seat height: the hips travel SIT_DROP
// down from the standing rest, which puts the hip joint over a 0.495 m seat
// (the office/conference chair) with the soles on the floor. The runtime
// lifts the whole body for a higher seat (see `seatLift` in runtime.js).
const SIT_DROP = 0.44;
const SIT_HIP_FLEX = 1.53;   // thigh from vertical to (almost) horizontal
const A_POSE_ARM = 0.52;     // radians from the A-pose rest to a vertical arm
/* The seated pose is authored for the desk / conference chair (a 0.495 m seat
   surface): the hips travel SIT_DROP down from the standing rest and the
   thighs come forward to the horizontal, which stands the soles on the floor.
   A higher seat needs the thighs to slope down; that fold depends on the
   chair, and a clip cannot be re-posed after the mixer has bound it (the
   mixer skips a bone whose clip value has not changed), so the fold is
   baked into a clip variant per seat height and selected by the runtime. */
const SEAT_CLIPS = ['Sit', 'SitIdle', 'StandUp', 'SitType'];
export const SEAT_POSE = {
  refY: 0.495, refTilt: 0.059,    // desk / executive / conference / meeting chair
  highY: 0.56, highTilt: 0.367,   // taller seats (legacy high variant)
  thighLen: 0.457, sitDrop: SIT_DROP, hipAboveSeat: 0.085
};
const SEAT_VARIANTS = [
  { key: '', tilt: SEAT_POSE.refTilt },
  { key: 'C', tilt: SEAT_POSE.highTilt }
];

function hexToRgb(hex) {
  let h = String(hex || '#ffffff').replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mixHex(hex, factor) {
  const [r, g, b] = hexToRgb(hex);
  const f = (v) => Math.max(0, Math.min(255, Math.round(v * factor)));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}
const easeInOut = (u) => u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;

export class CharacterSystem {
  constructor(scene, renderer, opts = {}) {
    this.scene = scene; this.renderer = renderer;
    this.profile = opts.profile || null;
    this.available = false;
    this.rb = null;
    this.castInfo = null;
    this.avatarProto = null;
    this.baseMats = new Map();
    this.clips = {};
    this.paletteCache = new Map();
    this.mapCache = new Map();
    this.triangles = 0;
    this.animationMode = 'procedural-skeletal-clips';
  }

  async load(onProgress) {
    // Mission 07 follow-up: the MetaHuman-style PBR GLB cast first (KTX2
    // mobile tier; full WebP PBR where present), then the FBX loader path if
    // its meshes exist, then the procedural rig.
    const tiers = ['mobile', 'web'];
    for (const tier of tiers) {
      try {
        const rb = new RocketboxCast(this.scene, { format: 'glb', tier, renderer: this.renderer });
        const info = await rb.load(onProgress);
        this.rb = rb; this.clips = rb.clips; this.baseHeight = rb.baseHeight;
        this.castInfo = info; this.animationMode = rb.animationMode; this.available = true;
        return info;
      } catch (err) {
        console.warn('[ONE ROOM] MetaHuman GLB cast (' + tier + ') unavailable, trying next cast:', err);
      }
    }
    try {
      const rb = new RocketboxCast(this.scene, { format: 'fbx' });
      const info = await rb.load(onProgress);
      this.rb = rb; this.clips = rb.clips; this.baseHeight = rb.baseHeight;
      this.castInfo = info; this.animationMode = rb.animationMode; this.available = true;
      return info;
    } catch (err) {
      this.rb = null;
      console.warn('[ONE ROOM] Rocketbox cast unavailable, procedural rig in use:', err);
    }
    const loader = new GLTFLoader();
    const avatar = await new Promise((res, rej) => {
      loader.load('assets/models/avatar.glb', res, (ev) => {
        if (ev && ev.total && onProgress) onProgress(Math.min(1, ev.loaded / ev.total), 'Realistic human cast');
      }, (err) => rej(new Error('Could not load assets/models/avatar.glb: ' + (err && err.message ? err.message : err))));
    });
    this.avatarProto = avatar;
    const proto = avatar.scene; proto.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(proto);
    this.baseHeight = Math.max(1.5, box.max.y - box.min.y);

    let driverProto = null;
    proto.traverse(o => {
      if (o.isSkinnedMesh) {
        this.triangles += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
        if (!driverProto || o.name === 'Wolf3D_Outfit_Top') driverProto = o;
      }
      if (o.isMesh && o.material && o.material.name && !this.baseMats.has(o.material.name)) {
        this.baseMats.set(o.material.name, o.material);
      }
    });
    if (!driverProto) throw new Error('Rigged character mesh missing from avatar asset.');

    // Bind pose from the skeleton's inverse bind matrices. The clips are
    // authored on this rig, so no cross-model retargeting can distort them.
    driverProto.skeleton.pose();
    proto.updateMatrixWorld(true);
    const rest = { quat: new Map(), pos: new Map(), scale: new Map() };
    for (const b of driverProto.skeleton.bones) {
      rest.quat.set(b.name, b.quaternion.clone());
      rest.pos.set(b.name, b.position.clone());
      rest.scale.set(b.name, b.scale.clone());
    }
    this.rest = rest; this.protoScene = proto; this.protoSkeleton = driverProto.skeleton; this.protoDriver = driverProto;
    this.clips = this._buildClips(driverProto.skeleton, proto, rest);
    this._restoreBones(driverProto.skeleton.bones, rest);
    proto.updateMatrixWorld(true);

    this.available = true;
    return { height: this.baseHeight, clips: Object.keys(this.clips), bones: driverProto.skeleton.bones.length };
  }

  /* =========================================================
     PROCEDURAL SKELETAL CLIPS (authored on the avatar's own rig)
     ========================================================= */
  _restoreBones(bones, rest) {
    for (const b of bones) {
      const q = rest.quat.get(b.name), p = rest.pos.get(b.name), s = rest.scale.get(b.name);
      if (p) b.position.copy(p); if (q) b.quaternion.copy(q); if (s) b.scale.copy(s);
    }
  }

  /* Every angle below is a rotation about the avatar's own axes: it faces +Z,
     its left is +X and up is +Y. A bone's local quaternion lives in its
     parent's frame, so the axis is carried into that frame by the parent's own
     world orientation before it is applied. (Handing a world axis straight to
     rotateOnWorldAxis only holds while the parents are unturned: the leg
     bones rest half a turn over under the hips, so a "world X" turn on a shin
     was really an X turn the other way and folded the legs upward.) */
  _applyPose(B, kind, P, rest, tilt = 0) {
    const scene = this.protoScene;
    const upd = () => scene.updateMatrixWorld(true);
    const qp = new THREE.Quaternion(), qr = new THREE.Quaternion(), qm = new THREE.Quaternion();
    const rot = (name, axis, angle) => {
      if (!angle) return;
      const b = B[name]; if (!b) return;
      if (b.parent) b.parent.getWorldQuaternion(qp); else qp.identity();
      qr.setFromAxisAngle(axis, angle);
      qm.copy(qp).invert().multiply(qr).multiply(qp);
      b.quaternion.premultiply(qm);
    };
    const hipsRest = rest.pos.get('Hips') || new THREE.Vector3(0, 1, 0);
    const pos = { x: hipsRest.x, y: hipsRest.y, z: hipsRest.z };
    // Arms out of the A-pose and down along the body: `frac` 1 is a vertical
    // upper arm, below 1 leaves it a little out, above 1 crosses it in.
    const armsDown = (frac = 1, elbow = 0) => {
      rot('RightArm', AZ, A_POSE_ARM * frac); rot('LeftArm', AZ, -A_POSE_ARM * frac); upd();
      if (elbow) { rot('RightForeArm', AX, -elbow); rot('LeftForeArm', AX, -elbow); upd(); }
    };
    // One leg: hip flexion (thigh forward), knee flexion (shin folds back) and
    // the sole's own tilt (0 keeps it flat, as it was authored on the floor).
    const leg = (side, flex, knee, tilt = 0) => {
      rot(side + 'UpLeg', AX, -flex); upd();
      rot(side + 'Leg', AX, knee); upd();
      rot(side + 'Foot', AX, tilt + flex - knee); upd();
    };
    // Fingers curl toward the palm (typing, a resting hand).
    const fingers = (side, curl) => {
      for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) {
        rot(side + 'Hand' + f + '1', AX, curl); rot(side + 'Hand' + f + '2', AX, curl * 1.3);
      }
      upd();
    };
    // k: 0 standing, 1 sitting. The hips drop over the seat, the thighs come
    // forward, the shins drop and the soles stay flat. `tilt` is the seat
    // variant's thigh slope (a higher seat = the thighs angle down to the
    // floor); the shins stay vertical and the soles flat at every height.
    const seated = (k) => {
      if (!k) return;
      pos.y -= SIT_DROP * k;
      const f = (SIT_HIP_FLEX - tilt) * k;
      leg('Left', f, f, 0);
      leg('Right', f, f, 0);
      rot('Spine', AX, 0.05 * k); rot('Spine2', AX, 0.04 * k); upd();
    };

    if (kind === 'Idle') {
      const s = Math.sin(P), b = Math.sin(2 * P);
      armsDown(0.94, 0.16);
      leg('Left', 0.01, 0.03, 0); leg('Right', 0.01, 0.03, 0);
      rot('Spine', AX, 0.018 + 0.008 * b); upd();
      rot('Spine2', AX, -0.014 * b); rot('Spine2', AZ, 0.007 * s); upd();
      rot('RightArm', AX, 0.024 * Math.sin(P + 0.5)); rot('LeftArm', AX, -0.024 * Math.sin(P + 0.5)); upd();
      rot('RightArm', AZ, -0.016 * b); rot('LeftArm', AZ, 0.016 * b); upd();
      rot('Head', AY, 0.1 * s + 0.035 * Math.sin(2 * P + 0.6)); rot('Head', AX, 0.012 - 0.018 * b); upd();
      pos.x += 0.007 * s;
    } else if (kind === 'Walk') {
      // One stride: the swing leg's knee folds while it travels forward, the
      // stance leg stays straight, the hips drop at the double support and
      // the arms swing against the legs.
      const s = Math.sin(P), c = Math.cos(P);
      const A = 0.5;
      const kneeL = 0.07 + 0.9 * Math.pow(Math.max(0, c), 1.25);
      const kneeR = 0.07 + 0.9 * Math.pow(Math.max(0, -c), 1.25);
      rot('Hips', AY, 0.07 * s); rot('Hips', AZ, 0.022 * s); upd();
      rot('Spine', AX, 0.05 + 0.012 * Math.sin(2 * P)); rot('Spine', AY, -0.07 * s); upd();
      rot('Spine2', AX, 0.02); rot('Spine2', AY, -0.06 * s); upd();
      rot('Head', AY, 0.1 * s); rot('Head', AX, -0.02); upd();
      leg('Left', A * s, kneeL, 0.14 * Math.max(0, c) - 0.05 * Math.max(0, s));
      leg('Right', -A * s, kneeR, 0.14 * Math.max(0, -c) - 0.05 * Math.max(0, -s));
      armsDown(0.92, 0);
      rot('RightArm', AX, -0.32 * s); rot('LeftArm', AX, 0.32 * s); upd();
      rot('RightForeArm', AX, -(0.2 + 0.3 * Math.max(0, s))); rot('LeftForeArm', AX, -(0.2 + 0.3 * Math.max(0, -s))); upd();
      pos.x += -0.018 * c; pos.y += -0.02 + 0.02 * Math.cos(2 * P);
    } else if (kind === 'Run') {
      const s = Math.sin(P), c = Math.cos(P);
      const kneeL = 0.24 + 1.4 * Math.pow(Math.max(0, c), 1.15);
      const kneeR = 0.24 + 1.4 * Math.pow(Math.max(0, -c), 1.15);
      rot('Hips', AY, 0.1 * s); rot('Hips', AX, 0.04); upd();
      rot('Spine', AX, 0.1 + 0.02 * Math.sin(2 * P)); rot('Spine', AY, -0.1 * s); upd();
      rot('Spine2', AX, 0.06); rot('Spine2', AY, -0.08 * s); upd();
      rot('Head', AY, 0.1 * s); rot('Head', AX, -0.14); upd();
      leg('Left', 0.78 * s + 0.12, kneeL, 0.18 * Math.max(0, c) + 0.06);
      leg('Right', -0.78 * s + 0.12, kneeR, 0.18 * Math.max(0, -c) + 0.06);
      armsDown(0.86, 0);
      rot('RightArm', AX, -(0.55 * s + 0.1)); rot('LeftArm', AX, 0.55 * s - 0.1); upd();
      rot('RightForeArm', AX, -(1.25 + 0.2 * Math.max(0, s))); rot('LeftForeArm', AX, -(1.25 + 0.2 * Math.max(0, -s))); upd();
      pos.y += -0.045 + 0.04 * Math.cos(2 * P);
    } else if (kind === 'Type' || kind === 'SitType') {
      // Working at a keyboard: both forearms forward at the desk, the hands
      // together over the keys, the fingers running out of step with each
      // other and a small glance up at the monitor.
      const sit = kind === 'SitType';
      const w = Math.sin(P * 9), wl = Math.sin(P * 9 + 1.7);
      if (sit) {
        seated(1);
        // Leaning in over the desk puts the hands on the keyboard, not on the lap.
        rot('Spine', AX, 0.07); rot('Spine2', AX, 0.06); upd();
      } else {
        rot('Spine', AX, 0.04); upd(); leg('Left', 0.02, 0.05, 0); leg('Right', 0.02, 0.05, 0);
      }
      armsDown(sit ? 0.84 : 0.86, 0);
      rot('RightArm', AX, sit ? -0.6 : -0.42); rot('LeftArm', AX, sit ? -0.6 : -0.42); upd();
      rot('RightArm', AZ, 0.1); rot('LeftArm', AZ, -0.1); upd();
      rot('RightForeArm', AX, (sit ? -0.9 : -0.88) + w * 0.03); rot('LeftForeArm', AX, (sit ? -0.9 : -0.88) + wl * 0.03); upd();
      rot('RightForeArm', AY, 0.3); rot('LeftForeArm', AY, -0.3); upd();
      rot('RightHand', AX, 0.08 + w * 0.05); rot('LeftHand', AX, 0.08 + wl * 0.05); upd();
      fingers('Right', 0.16 + 0.14 * w); fingers('Left', 0.16 + 0.14 * wl);
      rot('Head', AX, (sit ? 0.16 : 0.1) + 0.02 * Math.sin(P * 2)); rot('Head', AY, 0.05 * Math.sin(P * 2)); upd();
    } else if (kind === 'Talk') {
      const s = Math.sin(P), g = Math.sin(P * 2), g2 = Math.sin(P * 3 + 0.8);
      leg('Left', 0.02, 0.05, 0); leg('Right', 0.02, 0.05, 0);
      rot('Spine', AX, 0.02); upd();
      rot('Spine2', AY, 0.06 * s); rot('Spine2', AX, 0.015 * g); upd();
      armsDown(0.9, 0.2);
      rot('RightArm', AX, -0.22 - 0.16 * g); rot('RightArm', AZ, -0.1 - 0.06 * g2); upd();
      rot('RightForeArm', AX, -(0.7 + 0.35 * g)); rot('RightForeArm', AY, 0.2); upd();
      rot('RightHand', AX, 0.18 * g); upd();
      rot('LeftArm', AX, -0.06 - 0.05 * g2); rot('LeftArm', AZ, 0.05); upd();
      rot('LeftForeArm', AX, -(0.42 + 0.1 * g2)); upd();
      rot('Head', AY, 0.14 * s); rot('Head', AX, 0.03 * Math.sin(P * 2)); upd();
      pos.x += 0.008 * s;
    } else if (kind === 'Listen') {
      const s = Math.sin(P), nod = Math.max(0, Math.sin(P * 2));
      leg('Left', 0.02, 0.05, 0); leg('Right', 0.02, 0.05, 0);
      rot('Spine', AX, 0.02); upd();
      rot('Spine2', AX, 0.03); rot('Spine2', AY, 0.04 * s); upd();
      armsDown(0.86, 0.2);
      rot('RightArm', AX, -0.14); rot('LeftArm', AX, -0.14); upd();
      rot('RightArm', AZ, 0.08); rot('LeftArm', AZ, -0.08); upd();
      rot('RightForeArm', AX, -1.0); rot('LeftForeArm', AX, -1.0); upd();
      rot('RightForeArm', AY, 0.34); rot('LeftForeArm', AY, -0.34); upd();
      rot('RightHand', AX, 0.1); rot('LeftHand', AX, 0.1); upd();
      rot('Head', AX, 0.03 + 0.09 * nod); rot('Head', AY, 0.1 * s); upd();
    } else if (kind === 'Present') {
      // The right arm points at the wall, the torso opens toward it and the
      // left hand keeps the room with a small gesture.
      const s = Math.sin(P * 2), s3 = Math.sin(P * 3 + 0.5);
      leg('Left', 0.02, 0.05, 0); leg('Right', 0.02, 0.05, 0);
      rot('Spine', AX, 0.02); upd();
      rot('Spine2', AX, 0.04); rot('Spine2', AY, -0.1 + 0.04 * Math.sin(P)); upd();
      armsDown(0.9, 0.12);
      rot('RightArm', AX, -1.42 - 0.08 * s); rot('RightArm', AZ, -0.2 - 0.06 * s); upd();
      rot('RightForeArm', AX, -(0.3 + 0.16 * s3)); upd();
      rot('RightHand', AX, -0.2 + 0.12 * s3); upd();
      rot('LeftArm', AX, -0.2 - 0.05 * s); rot('LeftArm', AZ, -0.12); upd();
      rot('LeftForeArm', AX, -(0.75 + 0.12 * s3)); upd();
      rot('Head', AY, -0.12 + 0.12 * Math.sin(P)); rot('Head', AX, -0.06); upd();
    } else if (kind === 'Turn') {
      // Turning on the spot: the weight rolls onto one foot while the other
      // lifts, and the hips lead the shoulders into the turn.
      const s = Math.sin(P);
      rot('Hips', AY, 0.12 * s); upd();
      rot('Spine', AY, -0.08 * s); rot('Spine', AX, 0.02); upd();
      rot('Spine2', AY, -0.06 * s); upd();
      rot('Head', AY, 0.1 * s); upd();
      leg('Left', 0.16 * Math.max(0, s), 0.34 * Math.max(0, s), 0.12 * Math.max(0, s));
      leg('Right', 0.16 * Math.max(0, -s), 0.34 * Math.max(0, -s), 0.12 * Math.max(0, -s));
      armsDown(0.9, 0.18);
      rot('RightArm', AX, -0.14 * s); rot('LeftArm', AX, 0.14 * s); upd();
      pos.x += 0.012 * s; pos.y -= 0.008 * Math.abs(s);
    } else if (kind === 'StartWalk' || kind === 'StopWalk') {
      // The first step out of idle, or the last step into a stop: one foot
      // steps, the weight follows it and the arms give the counter swing.
      const u = Math.min(1, Math.max(0, P / (Math.PI * 2)));
      const s = Math.sin(Math.PI * u);
      rot('Hips', AY, 0.05 * s); upd();
      rot('Spine', AX, 0.03 * s); rot('Spine', AY, -0.05 * s); upd();
      rot('Spine2', AY, -0.04 * s); upd();
      rot('Head', AY, 0.06 * s); upd();
      leg('Right', 0.4 * s, 0.72 * s, 0.14 * s);
      leg('Left', -0.1 * s, 0.12 * s, -0.06 * s);
      armsDown(0.92, 0.18);
      rot('RightArm', AX, 0.24 * s); rot('LeftArm', AX, -0.24 * s); upd();
      pos.x -= 0.012 * s; pos.y -= 0.016 * s;
    } else if (kind === 'Interact') {
      // Reach out, touch the surface, come back: the right arm leads and the
      // torso and head follow the hand.
      const u = Math.min(1, Math.max(0, P / (Math.PI * 2)));
      const reach = Math.sin(Math.PI * u);
      leg('Left', 0.02, 0.05, 0); leg('Right', 0.02, 0.05, 0);
      rot('Spine', AX, 0.04 * reach); upd();
      rot('Spine2', AX, 0.08 * reach); rot('Spine2', AY, -0.1 * reach); upd();
      armsDown(0.9, 0.14);
      rot('RightArm', AX, -0.1 - 1.15 * reach); rot('RightArm', AZ, -0.08 * reach); upd();
      rot('RightForeArm', AX, -(0.45 - 0.3 * reach)); upd();
      rot('RightHand', AX, 0.15 * reach); upd();
      rot('LeftArm', AX, -0.08 * reach); upd();
      rot('Head', AX, 0.1 * reach); rot('Head', AY, -0.06 * reach); upd();
    } else if (kind === 'Sit' || kind === 'SitIdle' || kind === 'StandUp') {
      // The seated pose: hips on the seat, thighs forward on the cushion,
      // shins down, soles flat, the hands resting on the thighs and the head
      // following the room. Sit eases in, StandUp eases out, SitIdle holds.
      const u = Math.min(1, Math.max(0, P / (Math.PI * 2)));
      const k = kind === 'StandUp' ? easeInOut(u) : kind === 'Sit' ? 1 - easeInOut(u) : 0;
      const seat = 1 - k;
      seated(seat);
      armsDown(0.86 - 0.02 * seat, 0.18 + 0.4 * seat);
      rot('RightArm', AX, -0.1 - 0.28 * seat); rot('LeftArm', AX, -0.1 - 0.28 * seat); upd();
      rot('RightForeArm', AY, 0.3 * seat); rot('LeftForeArm', AY, -0.3 * seat); upd();
      rot('RightHand', AX, 0.14 * seat); rot('LeftHand', AX, 0.14 * seat); upd();
      fingers('Right', 0.1 * seat); fingers('Left', 0.1 * seat);
      rot('Head', AY, 0.12 * Math.sin(P) * seat); rot('Head', AX, 0.04 + 0.02 * Math.sin(P * 2) * seat); upd();
    } else {
      armsDown(1.1, 0.2);
    }
    if (B.Hips) { B.Hips.position.set(pos.x, pos.y, pos.z); scene.updateMatrixWorld(true); }
  }

  _buildClips(skeleton, scene, rest) {
    const bones = skeleton.bones;
    const B = Object.fromEntries(bones.map(b => [b.name, b]));
    const names = bones.map(b => b.name);
    const hasHips = !!B.Hips;
    const clips = {};
    // Every seated clip is built once per seat height (see SEAT_VARIANTS):
    // the variant is picked when a character is put on a seat.
    const defs = CLIP_DEFS.map(d => ({ name: d.name, dur: d.dur, kind: d.name, tilt: 0 }));
    for (const v of SEAT_VARIANTS) {
      for (const d of defs.slice()) {
        if (!SEAT_CLIPS.includes(d.kind)) continue;
        if (!v.key) { d.tilt = v.tilt; continue; }
        defs.push({ name: d.kind + v.key, dur: d.dur, kind: d.kind, tilt: v.tilt });
      }
    }
    for (const def of defs) {
      const frames = Math.max(2, Math.round(def.dur * FPS) + 1);
      const times = new Float32Array(frames);
      const qVals = {}; for (const n of names) qVals[n] = new Float32Array(frames * 4);
      const hipVals = hasHips ? new Float32Array(frames * 3) : null;
      for (let i = 0; i < frames; i++) {
        const t = i / (frames - 1);
        times[i] = t * def.dur;
        this._restoreBones(bones, rest);
        scene.updateMatrixWorld(true);
        this._applyPose(B, def.kind, t * Math.PI * 2, rest, def.tilt);
        scene.updateMatrixWorld(true);
        for (const n of names) B[n].quaternion.toArray(qVals[n], i * 4);
        if (hipVals) B.Hips.position.toArray(hipVals, i * 3);
      }
      const tracks = [];
      for (const n of names) tracks.push(new THREE.QuaternionKeyframeTrack('.bones[' + n + '].quaternion', times, qVals[n]));
      if (hipVals) tracks.push(new THREE.VectorKeyframeTrack('.bones[Hips].position', times, hipVals));
      clips[def.name] = new THREE.AnimationClip(def.name, def.dur, tracks);
    }
    this._restoreBones(bones, rest);
    scene.updateMatrixWorld(true);
    return clips;
  }

  /* =========================================================
     OUTFITS
     ========================================================= */
  _recolorMap(origMap, hex, key) {
    if (!origMap || !origMap.image) return null;
    const cacheKey = key + '|' + hex + '|' + origMap.uuid;
    if (this.mapCache.has(cacheKey)) return this.mapCache.get(cacheKey);
    const img = origMap.image;
    const w = Math.min(512, img.width || 512), h = Math.min(512, img.height || 512);
    const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h); const d = data.data;
    const T = typeof hex === 'string' && hex[0] === '#' ? hexToRgb(hex) : ((hex || '').match(/\d+/g) || [255, 255, 255]).map(Number);
    const R = T[0], G = T[1], B = T[2];
    for (let i = 0; i < d.length; i += 4) {
      const lum = (0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]) / 255;
      const k = Math.min(1.22, 0.38 + 1.16 * lum);
      d[i] = Math.min(255, R * k); d[i + 1] = Math.min(255, G * k); d[i + 2] = Math.min(255, B * k);
    }
    ctx.putImageData(data, 0, 0);
    const tex = new THREE.CanvasTexture(canvas);
    tex.flipY = origMap.flipY; tex.wrapS = origMap.wrapS; tex.wrapT = origMap.wrapT;
    tex.minFilter = origMap.minFilter; tex.magFilter = origMap.magFilter;
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.needsUpdate = true;
    try { if (this.renderer) this.renderer.initTexture(tex); } catch (e) { /* noop */ }
    this.mapCache.set(cacheKey, tex);
    return tex;
  }

  _clothMat(baseName, baseMat, hex, rough = 0.74) {
    const m = baseMat.clone();
    const recolored = this._recolorMap(baseMat.map, hex, baseName);
    if (recolored) m.map = recolored;
    m.color.set(0xffffff); m.roughness = rough; m.metalness = 0.0; m.envMapIntensity = 0.95;
    m.emissive = new THREE.Color(0x000000); m.emissiveMap = null; m.emissiveIntensity = 0;
    m.transparent = false; m.opacity = 1; m.depthWrite = true;
    return m;
  }

  /* An employee's palette is authored on the profile: outfit, hair and skin
     belong to the professional, not to the identity. */
  _personaPalette(persona) {
    const key = 'persona:' + [persona.suit, persona.skin, persona.hair].join('|');
    if (this.paletteCache.has(key)) return this.paletteCache.get(key);
    const palette = {};
    for (const [name, base] of this.baseMats.entries()) {
      if (/Outfit_Top/i.test(name)) palette[name] = this._clothMat(name, base, persona.suit, 0.72);
      else if (/Outfit_Bottom/i.test(name)) palette[name] = this._clothMat(name, base, mixHex(persona.suit, 0.78), 0.78);
      else if (/Outfit_Footwear/i.test(name)) palette[name] = this._clothMat(name, base, '#1c1714', 0.5);
      else if (/Headwear/i.test(name)) palette[name] = this._clothMat(name, base, mixHex(persona.hair, 0.8), 0.68);
      else {
        const m = base.clone();
        m.envMapIntensity = /Skin|Body/i.test(name) ? 1.0 : 1.05;
        if (/Skin/i.test(name)) m.color = new THREE.Color(persona.skin);
        palette[name] = m;
      }
    }
    this.paletteCache.set(key, palette);
    return palette;
  }

  getPalette(identity, suitIndex = 0) {
    const suit = ((suitIndex % identity.suitColors.length) + identity.suitColors.length) % identity.suitColors.length;
    const key = identity.id + ':' + suit;
    if (this.paletteCache.has(key)) return this.paletteCache.get(key);
    const palette = {};
    const suitHex = identity.suitColors[suit];
    const bottomHex = mixHex(suitHex, 0.76);
    for (const [name, base] of this.baseMats.entries()) {
      if (/Outfit_Top/i.test(name)) palette[name] = this._clothMat(name, base, suitHex, 0.72);
      else if (/Outfit_Bottom/i.test(name)) palette[name] = this._clothMat(name, base, bottomHex, 0.78);
      else if (/Outfit_Footwear/i.test(name)) palette[name] = this._clothMat(name, base, '#1c1714', 0.5);
      else if (/Headwear/i.test(name)) palette[name] = this._clothMat(name, base, mixHex(suitHex, 0.6), 0.68);
      else {
        const m = base.clone();
        m.envMapIntensity = /Skin|Body/i.test(name) ? 1.0 : 1.05;
        if (/Skin|Head/i.test(name)) m.roughness = Math.min(0.85, base.roughness ?? 0.7);
        palette[name] = m;
      }
    }
    this.paletteCache.set(key, palette);
    return palette;
  }

  _applyPalette(model, palette, hat = true, castShadow = true, receiveShadow = true) {
    model.traverse(o => {
      if (!o.isMesh) return;
      const baseName = o.userData.baseMatName || (o.material && o.material.name) || '';
      if (!o.userData.baseMatName) o.userData.baseMatName = baseName;
      const m = palette[baseName]; if (m) o.material = m;
      o.castShadow = castShadow; o.receiveShadow = receiveShadow; o.frustumCulled = false;
      if (/Headwear/i.test(baseName)) o.visible = !!hat;
      else if (/Teeth/i.test(baseName)) o.visible = false;
      else o.visible = true;
    });
  }

  /* =========================================================
     INSTANCES (animation only; movement belongs to CharacterRuntime)
     ========================================================= */
  createCharacter(spec, identity, opts = {}) {
    if (this.rb && this.rb.ready) return this.rb.createCharacter(spec, identity, opts);
    const proto = this.avatarProto.scene;
    const group = new THREE.Group(); group.name = 'Human_' + (spec.role || 'npc');
    const model = cloneSkeleton(proto);
    const persona = spec.persona || null;
    const height = spec.height || (persona && persona.height) || 1.78;
    const scale = height / this.baseHeight;
    const seed = spec.seed || 1;
    const widthScale = 0.95 + (((seed * 9301 + 49297) % 100) / 100) * 0.11;
    const build = (persona && persona.build) || widthScale;
    group.scale.set(scale * build, scale, scale * build);
    group.add(model);

    const palette = persona ? this._personaPalette(persona) : this.getPalette(identity, spec.suit || 0);
    const showHat = spec.hat === undefined ? true : !!spec.hat;
    this._applyPalette(model, palette, showHat, opts.shadow !== false, opts.receiveShadow !== false);

    let driver = null;
    model.traverse(o => {
      if (o.isSkinnedMesh && (!driver || o.name === 'Wolf3D_Outfit_Top')) {
        if (!driver || o.name === 'Wolf3D_Outfit_Top') driver = o;
      }
    });
    const mixer = new THREE.AnimationMixer(driver);
    const actions = {};
    for (const [name, clip] of Object.entries(this.clips)) {
      const a = mixer.clipAction(clip); a.enabled = true; a.setEffectiveWeight(0); actions[name] = a;
    }
    const bones = {};
    if (driver && driver.skeleton) for (const b of driver.skeleton.bones) bones[b.name.replace(/^mixamorig/, '')] = b;
    return {
      spec, role: spec.role || 'npc', activity: spec.activity || 'idle',
      group, model, mixer, actions, bones, driver, height, seed, persona
    };
  }

  /* Load the full-resolution prototype of the hero identity and swap it onto
     one character without changing identity, phase, face state or tools. */
  async upgradeCharacterDetail(char, level = 'high') {
    if (!this.rb || !this.rb.ready || !char) return false;
    if (char.rbModel !== this.rb.heroDetail.name) return false;
    if (char.detailLevel === level) return true;
    if (char.detailWanted === level && char.detailLoading) return false;
    char.detailWanted = level;
    char.detailLoading = true;
    try {
      const proto = await this.rb.loadDetailProto(level);
      if (!proto || char.detailWanted !== level) return false;
      return this.rb.swapCharacterDetail(char, level);
    } finally {
      char.detailLoading = false;
    }
  }

  setIdentityPalette(char, identity) {
    if (this.rb && this.rb.ready) return this.rb.setIdentityPalette(char, identity);
    if (!char || !char.model) return;
    const palette = this.getPalette(identity, char.spec.suit || 0);
    this._applyPalette(char.model, palette, char.spec.hat === undefined ? true : !!char.spec.hat, true, true);
  }

  disposeCharacter(char) {
    if (this.rb && this.rb.ready) return this.rb.disposeCharacter(char);
    if (!char) return;
    if (char.mixer) { try { char.mixer.stopAllAction(); } catch (e) { /* noop */ } }
    if (char.accessories && char.accessories.meshes) {
      for (const m of char.accessories.meshes) { try { m.geometry.dispose(); } catch (e) { /* noop */ } }
    }
    const skels = new Set();
    if (char.group) char.group.traverse(o => { if (o.isSkinnedMesh && o.skeleton) skels.add(o.skeleton); });
    for (const s of skels) {
      if (s.boneTexture) { try { s.boneTexture.dispose(); } catch (e) { /* noop */ } s.boneTexture = null; }
    }
  }
}
