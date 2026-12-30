import * as THREE from 'three';

/* =========================================================
   CHARACTER REACTION PHYSICS — ticket 8f63c4a9

   A lightweight per-character physics layer that complements the animation
   instead of replacing it:

   - impulse-driven hit reactions through the spine, head and arms (damped
     rotational springs kicked by a directional impulse);
   - balance loss / stumble reactions (the runtime plays the Stumble clip;
     the springs add the sway that settles into the stance again);
   - a collision-safe fall and get-up path: a ragdoll-lite tip-over rotates
     the pelvis about a horizontal axis while the limbs relax and the root
     height is solved every frame so the lowest tracked bone stays above the
     floor (no ground penetration), then get-up springs back to standing;
   - spring-damper secondary motion for torso, head, carried props / cloth
     (hair and cloth are skinned to the rig, so the sway is carried through
     the head/spine springs and the prop spring) driven by the body's real
     acceleration and turn rate;
   - masks so the offsets never fight contact: legs are left alone while the
     foot plant owns the stance, hand IK re-solves after the torso sway, and
     a big reaction only takes the animation over while it is active.

   The module only uses THREE math and the character's bones/group; the
   runtime and the Character Lab both drive the same class.
   ========================================================= */

export const HIT_PRESETS = {
  hitChest: { label: 'Hit chest', clip: null, torso: 1.0, head: 0.55, arms: 0.5, twist: 0.2, stumble: false, duration: 1.3 },
  hitHead: { label: 'Hit head', clip: null, torso: 0.35, head: 1.25, arms: 0.25, twist: 0.12, stumble: false, duration: 1.2 },
  hitShoulder: { label: 'Hit shoulder', clip: null, torso: 0.55, head: 0.35, arms: 0.85, twist: 0.75, stumble: false, duration: 1.15 },
  push: { label: 'Push', clip: null, torso: 0.7, head: 0.3, arms: 0.4, twist: 0.08, stumble: false, duration: 1.05 },
  stumble: { label: 'Stumble', clip: 'Stumble', torso: 0.55, head: 0.45, arms: 0.5, twist: 0.22, stumble: true, duration: 1.45 }
};

const BOUNDS = { torso: 0.42, head: 0.58, arm: 0.5, twist: 0.45, roll: 0.32, fall: 1.44 };
const FALL_BONES = [
  'Bip01_Head', 'Bip01_Neck', 'Bip01_Spine2', 'Bip01_Pelvis',
  'Bip01_L_Hand', 'Bip01_R_Hand', 'Bip01_L_Forearm', 'Bip01_R_Forearm',
  'Bip01_L_UpperArm', 'Bip01_R_UpperArm', 'Bip01_L_Thigh', 'Bip01_R_Thigh',
  'Bip01_L_Calf', 'Bip01_R_Calf', 'Bip01_L_Foot', 'Bip01_R_Foot', 'Bip01_L_Toe0', 'Bip01_R_Toe0'
];

const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrapAngle = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

function rotBone(bone, axis, angle) {
  if (!bone || !bone.parent || !Number.isFinite(angle) || Math.abs(angle) < 1e-5) return;
  bone.parent.getWorldQuaternion(_q1);
  _q2.setFromAxisAngle(axis, angle);
  _q3.copy(_q1).invert().multiply(_q2).multiply(_q1);
  bone.quaternion.premultiply(_q3);
}

export class ReactionPhysics {
  constructor(char) {
    this.char = char;
    this.enabled = true;
    this.secondaryEnabled = true;
    this.state = 'idle';            // idle | hit | stumble | fall | getup
    this.time = 0;
    this.hitKind = null;
    this.hitLeft = 0;
    this.hitStart = 0;
    this.strength = 0;
    this.torso = { x: 0, vx: 0, yaw: 0, vyaw: 0, roll: 0, vroll: 0 };
    this.head = { x: 0, vx: 0, y: 0, vy: 0, roll: 0, vroll: 0 };
    this.armL = { x: 0, vx: 0 };
    this.armR = { x: 0, vx: 0 };
    this.sec = {
      spine: { x: 0, vx: 0, z: 0, vz: 0, yaw: 0, vyaw: 0 },
      head: { x: 0, vx: 0, z: 0, vz: 0 },
      prop: { x: 0, vx: 0, z: 0, vz: 0 }
    };
    this.fall = { angle: 0, v: 0, target: 0, axis: 'fwd', sign: 1, startedAt: 0, fallenAt: null, getupAt: null };
    this.rootY = 0;
    this.prevVx = 0; this.prevVz = 0; this.prevYaw = (char && Number.isFinite(char.yaw)) ? char.yaw : 0;
    this.accF = 0; this.accR = 0; this.yawRate = 0;
    this.peaks = { torso: 0, head: 0, arm: 0, twist: 0, secondary: 0, fall: 0 };
    this._mask = { torso: 1, head: 1, arms: 1, legs: 0, props: 1 };
    this.lastHit = null;
    this.lastFall = null;
    this.lastRecovery = null;
    this.clearMin = Infinity;
    this.secondaryPeak = 0;
    this._worldDirty = false;
  }

  get active() { return this.state !== 'idle'; }

  /* True while the fall / get-up owns the body (runtime skips the foot plant
     and holds the character). */
  blocksFootPlant() { return this.state === 'fall' || this.state === 'getup'; }

  rootOffset() { return this.rootY; }

  reset() {
    this.state = 'idle'; this.time = 0; this.hitKind = null; this.hitLeft = 0; this.hitStart = 0; this.strength = 0;
    for (const s of [this.torso, this.head, this.armL, this.armR]) for (const k of Object.keys(s)) s[k] = 0;
    for (const s of [this.sec.spine, this.sec.head, this.sec.prop]) for (const k of Object.keys(s)) s[k] = 0;
    this.fall = { angle: 0, v: 0, target: 0, axis: 'fwd', sign: 1, startedAt: 0, fallenAt: null, getupAt: null };
    this.rootY = 0; this.accF = 0; this.accR = 0; this.yawRate = 0;
    this.prevVx = 0; this.prevVz = 0; this.prevYaw = this.char.yaw || 0;
    this.peaks = { torso: 0, head: 0, arm: 0, twist: 0, secondary: 0, fall: 0 };
    this.lastHit = null; this.lastFall = null; this.lastRecovery = null;
    this.clearMin = Infinity; this.secondaryPeak = 0;
  }

  /* Directional impulse through the spine, head and arms. opts.dir is the
     impulse direction in world space (default: hit from the front, pushing
     the body backwards); opts.side = 'left' | 'right' adds a lateral twist. */
  trigger(kind = 'hitChest', opts = {}) {
    if (!this.enabled) return false;
    const preset = HIT_PRESETS[kind] || HIT_PRESETS.hitChest;
    if (this.state === 'fall' || this.state === 'getup') return false;
    const strength = clamp(Number.isFinite(opts.strength) ? opts.strength : 1, 0.25, 1.6);
    let back = 1, side = 0;
    const yaw = this.char.yaw || 0;
    if (opts.dir && Number.isFinite(opts.dir.x) && Number.isFinite(opts.dir.z)) {
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const rx = -Math.cos(yaw), rz = Math.sin(yaw);
      const dl = Math.hypot(opts.dir.x, opts.dir.z) || 1;
      const df = (opts.dir.x * fx + opts.dir.z * fz) / dl;
      const dr = (opts.dir.x * rx + opts.dir.z * rz) / dl;
      back = -df; side = dr;
    } else if (opts.side) side = opts.side === 'left' ? -1 : 1;
    if (!side && opts.twistSign) side = opts.twistSign;
    this.state = preset.stumble ? 'stumble' : 'hit';
    this.hitKind = preset.stumble ? 'stumble' : kind;
    this.hitStart = this.time;
    this.hitLeft = preset.duration * (Number.isFinite(opts.durationScale) ? Math.max(0.5, opts.durationScale) : 1);
    this.strength = strength;
    this.peaks.torso = 0; this.peaks.head = 0; this.peaks.arm = 0; this.peaks.twist = 0;
    // Impulse velocities: torso pushed by the hit, head lags (whiplash), arms
    // flail, twist and roll follow the lateral component.
    this.torso.vx += -preset.torso * strength * 5.6 * back;
    this.head.vx += preset.head * strength * 8.2 * back;
    this.torso.vyaw += preset.twist * strength * 4.2 * (side || 0.4 * back);
    this.torso.vroll += (side || 0.25) * strength * 3.4 * preset.torso;
    this.armL.vx += -preset.arms * strength * 4.8 * back;
    this.armR.vx += -preset.arms * strength * 5.4 * back;
    this.lastHit = {
      kind: this.hitKind, preset: kind, strength, startedAt: +this.time.toFixed(2),
      torsoPeak: 0, headPeak: 0, armPeak: 0, twistPeak: 0, recoveryTime: null, settled: false
    };
    return true;
  }

  /* A literal kick for the secondary springs (QA, character lab). */
  kickSecondary(x = 0.8, z = 0.3) {
    this.sec.spine.vx += x * 1.6; this.sec.spine.vz += z * 1.6;
    this.sec.head.vx += x * 2.0; this.sec.head.vz += z * 1.8;
    this.sec.prop.vx += x * 2.4; this.sec.prop.vz += z * 2.0;
    return true;
  }

  startFall(opts = {}) {
    if (!this.enabled) return false;
    if (this.state === 'fall' || this.state === 'getup') return false;
    const dir = opts.dir || 'forward';
    this.state = 'fall';
    this.hitKind = 'fall';
    this.fall.axis = (dir === 'left' || dir === 'right') ? 'side' : 'fwd';
    this.fall.sign = (dir === 'back' || dir === 'left') ? -1 : 1;
    this.fall.target = BOUNDS.fall;
    this.fall.angle = 0;
    this.fall.v = clamp(Number.isFinite(opts.speed) ? opts.speed : 1, 0.3, 1.8) * 0.55;
    this.fall.startedAt = this.time;
    this.fall.fallenAt = null;
    this.fall.getupAt = null;
    this.clearMin = Infinity;
    this.lastFall = { dir, startedAt: +this.time.toFixed(2), fallTime: null, recoveryTime: null, minClear: null };
    return true;
  }

  getUp() {
    if (this.state !== 'fall') return false;
    this.state = 'getup';
    this.fall.v = 0;
    this.fall.getupAt = this.time;
    return true;
  }

  /* Step the springs (substepped for stability), update state and apply the
     additive bone offsets for this frame. */
  step(dt, mask = null) {
    if (!this.enabled || !(dt > 0)) return;
    if (mask) this._mask = Object.assign({}, this._mask, mask);
    let left = Math.min(0.1, dt);
    while (left > 1e-6) {
      const h = Math.min(1 / 90, left);
      left -= h;
      this._substep(h);
    }
    this.apply();
  }

  _substep(h) {
    this.time += h;
    const ch = this.char;
    // Inertial drive from the body's real velocity/turn rate (filtered).
    const yaw = ch.yaw || 0;
    const vx = Number.isFinite(ch.pvx) ? ch.pvx : 0;
    const vz = Number.isFinite(ch.pvz) ? ch.pvz : 0;
    const ax = clamp((vx - this.prevVx) / h, -14, 14);
    const az = clamp((vz - this.prevVz) / h, -14, 14);
    this.prevVx = vx; this.prevVz = vz;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const rx = -Math.cos(yaw), rz = Math.sin(yaw);
    const af = ax * fx + az * fz;
    const ar = ax * rx + az * rz;
    const kf = Math.min(1, h * 12);
    this.accF += (af - this.accF) * kf;
    this.accR += (ar - this.accR) * kf;
    const yr = clamp(wrapAngle(yaw - this.prevYaw) / h, -8, 8);
    this.prevYaw = yaw;
    this.yawRate += (yr - this.yawRate) * kf;

    // ---- secondary spring-dampers (torso -> head -> prop)
    const secGain = this.secondaryEnabled ? 1 : 0;
    if (secGain) {
      const spineDriveX = -this.accF * 0.18 - this.fall.v * 0.6;
      const spineDriveZ = -this.accR * 0.16;
      const spineDriveYaw = -this.yawRate * 0.16;
      const sp = this.sec.spine;
      sp.vx += (-(62 * sp.x) - 7.4 * sp.vx + spineDriveX) * h;
      sp.x = clamp(sp.x + sp.vx * h, -0.3, 0.3);
      sp.vz += (-(62 * sp.z) - 7.4 * sp.vz + spineDriveZ) * h;
      sp.z = clamp(sp.z + sp.vz * h, -0.3, 0.3);
      sp.vyaw += (-(52 * sp.yaw) - 7.0 * sp.vyaw + spineDriveYaw) * h;
      sp.yaw = clamp(sp.yaw + sp.vyaw * h, -0.35, 0.35);
      const hd = this.sec.head;
      hd.vx += (-(46 * hd.x) - 6.0 * hd.vx + spineDriveX * 0.55 - sp.vx * 0.9) * h;
      hd.x = clamp(hd.x + hd.vx * h, -0.35, 0.35);
      hd.vz += (-(46 * hd.z) - 6.0 * hd.vz + spineDriveZ * 0.55 - sp.vz * 0.9) * h;
      hd.z = clamp(hd.z + hd.vz * h, -0.35, 0.35);
      const pr = this.sec.prop;
      pr.vx += (-(58 * pr.x) - 6.4 * pr.vx + spineDriveX * 0.8 - this.torso.vx * 0.8) * h;
      pr.x = clamp(pr.x + pr.vx * h, -0.18, 0.18);
      pr.vz += (-(58 * pr.z) - 6.4 * pr.vz + spineDriveZ * 0.8 - this.torso.vroll * 1.2) * h;
      pr.z = clamp(pr.z + pr.vz * h, -0.18, 0.18);
    } else {
      for (const s of [this.sec.spine, this.sec.head, this.sec.prop]) {
        s.x += (0 - s.x) * Math.min(1, h * 10); s.vx = 0;
        s.z += (0 - s.z) * Math.min(1, h * 10); s.vz = 0;
        if (s.yaw !== undefined) { s.yaw *= Math.max(0, 1 - h * 10); s.vyaw = 0; }
      }
    }
    const secMag = Math.hypot(this.sec.spine.x, this.sec.spine.z, this.sec.spine.yaw, this.sec.head.x, this.sec.head.z, this.sec.prop.x, this.sec.prop.z);
    if (secMag > this.secondaryPeak) this.secondaryPeak = secMag;
    if (secMag > this.peaks.secondary) this.peaks.secondary = secMag;

    // ---- hit / stumble springs
    if (this.state === 'hit' || this.state === 'stumble') {
      const t = this.torso, hd = this.head;
      t.vx += (-(150 * t.x) - 13.0 * t.vx + this.sec.spine.vx * 0.8) * h;
      t.x = clamp(t.x + t.vx * h, -BOUNDS.torso, BOUNDS.torso);
      t.vyaw += (-(112 * t.yaw) - 10.2 * t.vyaw) * h;
      t.yaw = clamp(t.yaw + t.vyaw * h, -BOUNDS.twist, BOUNDS.twist);
      t.vroll += (-(124 * t.roll) - 10.8 * t.vroll) * h;
      t.roll = clamp(t.roll + t.vroll * h, -BOUNDS.roll, BOUNDS.roll);
      hd.vx += (-(178 * hd.x) - 13.2 * hd.vx - t.vx * 0.22) * h;
      hd.x = clamp(hd.x + hd.vx * h, -BOUNDS.head, BOUNDS.head);
      hd.vy += (-(150 * hd.y) - 12.0 * hd.vy) * h;
      hd.y = clamp(hd.y + hd.vy * h, -BOUNDS.head, BOUNDS.head);
      hd.vroll += (-(142 * hd.roll) - 11.4 * hd.vroll) * h;
      hd.roll = clamp(hd.roll + hd.vroll * h, -BOUNDS.roll, BOUNDS.roll);
      this.armL.vx += (-(130 * this.armL.x) - 11.0 * this.armL.vx) * h;
      this.armL.x = clamp(this.armL.x + this.armL.vx * h, -BOUNDS.arm, BOUNDS.arm);
      this.armR.vx += (-(136 * this.armR.x) - 11.2 * this.armR.vx) * h;
      this.armR.x = clamp(this.armR.x + this.armR.vx * h, -BOUNDS.arm, BOUNDS.arm);
      this.peaks.torso = Math.max(this.peaks.torso, Math.abs(t.x));
      this.peaks.head = Math.max(this.peaks.head, Math.abs(hd.x));
      this.peaks.arm = Math.max(this.peaks.arm, Math.abs(this.armL.x), Math.abs(this.armR.x));
      this.peaks.twist = Math.max(this.peaks.twist, Math.abs(t.yaw));
      this.hitLeft -= h;
      const settled = Math.abs(t.x) < 0.035 && Math.abs(t.yaw) < 0.04 && Math.abs(hd.x) < 0.05 && Math.abs(this.armL.x) < 0.05 && Math.abs(this.armR.x) < 0.05;
      const elapsed = this.time - this.hitStart;
      if (this.hitLeft <= 0 && (settled || elapsed > 2.4)) {
        const entry = this.lastHit || {};
        entry.torsoPeak = +this.peaks.torso.toFixed(3);
        entry.headPeak = +this.peaks.head.toFixed(3);
        entry.armPeak = +this.peaks.arm.toFixed(3);
        entry.twistPeak = +this.peaks.twist.toFixed(3);
        entry.recoveryTime = +elapsed.toFixed(2);
        entry.settled = settled;
        this.lastHit = entry;
        this.lastRecovery = { kind: this.hitKind, recoveryTime: +elapsed.toFixed(2), peaks: { torso: entry.torsoPeak, head: entry.headPeak, arm: entry.armPeak, twist: entry.twistPeak } };
        this.state = 'idle';
        this.hitKind = null;
      }
    } else if (this.state === 'idle') {
      // decay the hit springs to rest when idle
      for (const s of [this.torso, this.head]) {
        s.vx += (-(120 * s.x) - 14 * s.vx) * h; s.x += s.vx * h;
        if (s.yaw !== undefined) { s.vyaw += (-(100 * s.yaw) - 12 * s.vyaw) * h; s.yaw += s.vyaw * h; }
        if (s.roll !== undefined) { s.vroll += (-(110 * s.roll) - 12.5 * s.vroll) * h; s.roll += s.vroll * h; }
      }
      for (const s of [this.armL, this.armR]) { s.vx += (-(110 * s.x) - 12 * s.vx) * h; s.x += s.vx * h; }
    }

    // ---- fall / get-up
    if (this.state === 'fall' || this.state === 'getup') {
      const signedFall = this.fall.target * this.fall.sign;
      const target = this.state === 'fall' ? signedFall : 0;
      const k = this.state === 'fall' ? 28 : 24;
      const c = this.state === 'fall' ? 8.4 : 9.4;
      this.fall.v += ((target - this.fall.angle) * k - this.fall.v * c) * h;
      this.fall.angle += this.fall.v * h;
      const lo = Math.min(0, signedFall, target) - 0.05;
      const hi = Math.max(0, signedFall, target) + 0.05;
      this.fall.angle = clamp(this.fall.angle, lo, hi);
      this.peaks.fall = Math.max(this.peaks.fall, Math.abs(this.fall.angle));
      // the arms / legs relax through the tip-over and through get-up
      const relax = clamp(Math.abs(this.fall.angle) / 1.2, 0, 1);
      this.armL.vx += (-(90 * this.armL.x) - 9 * this.armL.vx - relax * 6.5) * h;
      this.armL.x = clamp(this.armL.x + this.armL.vx * h, -0.55, 0.55);
      this.armR.vx += (-(90 * this.armR.x) - 9 * this.armR.vx - relax * 7.0) * h;
      this.armR.x = clamp(this.armR.x + this.armR.vx * h, -0.55, 0.55);
      if (this.state === 'fall') {
        if (this.fall.fallenAt === null && Math.abs(this.fall.angle - target) < 0.025 && Math.abs(this.fall.v) < 0.2) {
          this.fall.fallenAt = this.time;
          if (this.lastFall) this.lastFall.fallTime = +(this.time - this.fall.startedAt).toFixed(2);
        }
      } else {
        // get-up finishes once the body is upright again and the limbs settle
        const settled = Math.abs(this.fall.angle) < 0.03 && Math.abs(this.fall.v) < 0.25 && Math.abs(this.armL.x) < 0.06 && Math.abs(this.armR.x) < 0.06;
        const elapsed = this.time - (this.fall.getupAt || this.time);
        if (settled || elapsed > 2.6) {          const recovery = +((this.fall.getupAt !== null ? this.time - this.fall.getupAt : 0)).toFixed(2);
          if (this.lastFall) {
            this.lastFall.recoveryTime = recovery;
            this.lastFall.minClear = Number.isFinite(this.clearMin) ? +this.clearMin.toFixed(3) : null;
          }
          this.lastRecovery = { kind: 'getup', recoveryTime: recovery, minClear: this.lastFall ? this.lastFall.minClear : null };
          this.fall.angle = 0; this.fall.v = 0; this.fall.target = 0; this.fall.fallenAt = null; this.fall.getupAt = null;
          this.state = 'idle';
          this.hitKind = null;
          this.rootY = 0;
        }
      }
    }
  }

  _fallProgress() { return clamp(Math.abs(this.fall.angle) / 1.2, 0, 1); }

  apply() {
    const ch = this.char;
    const B = ch && ch.bones;
    if (!B || !ch.group) return;
    const yaw = ch.yaw || 0;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const pitchAxis = _v1.set(fz, 0, -fx);   // + angle pitches forward
    const fwdAxis = _v2.set(fx, 0, fz);
    const yawAxis = _v3.set(0, 1, 0);
    const mask = this._mask;
    const pelvis = B.Bip01_Pelvis || B.Hips || B.Bip01;

    // 1. ragdoll-lite tip-over (rotates the whole body from the pelvis)
    if (pelvis && Math.abs(this.fall.angle) > 0.001) {
      const axis = this.fall.axis === 'side' ? fwdAxis : pitchAxis;
      rotBone(pelvis, axis, this.fall.angle);
      ch.group.updateMatrixWorld(true);
    }

    // 2. hit / recovery offsets on the spine chain, distributed top-down
    const tp = this.torso.x * mask.torso, ty = this.torso.yaw * mask.torso, tr = this.torso.roll * mask.torso;
    const chain = [B.Bip01_Spine, B.Bip01_Spine1, B.Bip01_Spine2].filter(Boolean);
    for (const bn of chain) {
      const w = 1 / Math.max(1, chain.length);
      rotBone(bn, pitchAxis, tp * w);
      rotBone(bn, yawAxis, ty * w);
      rotBone(bn, fwdAxis, tr * w);
    }
    // secondary spine sway (masked by torso)
    if (this.secondaryEnabled && mask.torso) {
      const s1 = B.Bip01_Spine1 || B.Bip01_Spine, s2 = B.Bip01_Spine2 || B.Bip01_Spine;
      if (s1) { rotBone(s1, pitchAxis, this.sec.spine.x * 0.34); rotBone(s1, fwdAxis, this.sec.spine.z * 0.34); rotBone(s1, yawAxis, this.sec.spine.yaw * 0.4); }
      if (s2) { rotBone(s2, pitchAxis, this.sec.spine.x * 0.42); rotBone(s2, fwdAxis, this.sec.spine.z * 0.42); rotBone(s2, yawAxis, this.sec.spine.yaw * 0.4); }
    }

    // 3. head / neck
    const hp = this.head.x * mask.head, hy = this.head.y * mask.head, hr = this.head.roll * mask.head;
    const neck = B.Bip01_Neck, head = B.Bip01_Head || B.Head;
    if (neck) { rotBone(neck, pitchAxis, hp * 0.35); rotBone(neck, yawAxis, hy * 0.35); rotBone(neck, fwdAxis, hr * 0.35); }
    if (head) {
      rotBone(head, pitchAxis, hp * 0.65); rotBone(head, yawAxis, hy * 0.65); rotBone(head, fwdAxis, hr * 0.65);
      if (this.secondaryEnabled && mask.head) {
        rotBone(head, pitchAxis, this.sec.spine.x * 0.3 + this.sec.head.x * 0.55);
        rotBone(head, fwdAxis, this.sec.spine.z * 0.3 + this.sec.head.z * 0.55);
        rotBone(head, yawAxis, this.sec.spine.yaw * 0.35);
      }
    }

    // 4. arm flail / fall relax (mask.arms; IK re-solves hands after this)
    const prog = this._fallProgress();
    if (mask.arms) {
      const ul = B.Bip01_L_UpperArm, ur = B.Bip01_R_UpperArm;
      const fl = B.Bip01_L_Forearm, fr = B.Bip01_R_Forearm;
      const al = this.armL.x * mask.arms, ar = this.armR.x * mask.arms;
      if (ul) { rotBone(ul, pitchAxis, -al * 0.7 + prog * 0.42); rotBone(ul, fwdAxis, al * 0.5 - prog * 0.3); }
      if (ur) { rotBone(ur, pitchAxis, -ar * 0.7 + prog * 0.42); rotBone(ur, fwdAxis, -ar * 0.5 + prog * 0.3); }
      if (fl) { rotBone(fl, pitchAxis, -al * 0.35 - prog * 0.3); }
      if (fr) { rotBone(fr, pitchAxis, -ar * 0.35 - prog * 0.3); }
    }
    // 5. legs relax during the fall only (mask.legs stays 0 while planted)
    if (prog > 0.001 && this.blocksFootPlant()) {
      const cl = B.Bip01_L_Calf, cr = B.Bip01_R_Calf, tl = B.Bip01_L_Thigh, tr2 = B.Bip01_R_Thigh;
      if (tl) rotBone(tl, pitchAxis, -prog * 0.22);
      if (tr2) rotBone(tr2, pitchAxis, -prog * 0.16);
      if (cl) rotBone(cl, pitchAxis, prog * 0.34);
      if (cr) rotBone(cr, pitchAxis, prog * 0.28);
      if (chain.length) rotBone(chain[chain.length - 1], pitchAxis, prog * 0.12);
    }

    // 6. root height: solve the lowest tracked bone so a fallen body rests on
    // the floor and never penetrates it; smoothly returns to 0 on get-up.
    if (this.state === 'fall' || this.state === 'getup' || Math.abs(this.fall.angle) > 1e-4) {
      ch.group.updateMatrixWorld(true);
      let minRel = Infinity;
      for (const name of FALL_BONES) {
        const b = B[name];
        if (!b) continue;
        b.getWorldPosition(_v4);
        const rel = _v4.y - ch.group.position.y;
        if (rel < minRel) minRel = rel;
      }
      if (Number.isFinite(minRel)) {
        const sc = ch.scale || (ch.group && ch.group.scale && ch.group.scale.y) || 1;
        const clearance = 0.1 * sc;
        const rootProg = clamp(Math.abs(this.fall.angle) / 0.35, 0, 1);
        this.rootY = (clearance - minRel) * rootProg;
        const minWorld = minRel + this.rootY;
        if (minWorld < this.clearMin) this.clearMin = minWorld;
      }
    } else {
      this.rootY = 0;
    }
  }

  /* Secondary sway for a carried prop (runtime applies it to the carried mesh;
     the lab shows it in the readout). */
  propSway() {
    if (!this.secondaryEnabled) return { x: 0, z: 0 };
    return { x: +this.sec.prop.x.toFixed(4), z: +this.sec.prop.z.toFixed(4) };
  }

  debug() {
    const r = (v) => +v.toFixed(4);
    return {
      state: this.state, active: this.active, time: r(this.time),
      torso: { x: r(this.torso.x), yaw: r(this.torso.yaw), roll: r(this.torso.roll) },
      head: { x: r(this.head.x), y: r(this.head.y), roll: r(this.head.roll) },
      arms: { left: r(this.armL.x), right: r(this.armR.x) },
      secondary: {
        enabled: this.secondaryEnabled,
        spine: { x: r(this.sec.spine.x), z: r(this.sec.spine.z), yaw: r(this.sec.spine.yaw) },
        head: { x: r(this.sec.head.x), z: r(this.sec.head.z) },
        prop: this.propSway(), peak: r(this.secondaryPeak)
      },
      fall: {
        angle: r(this.fall.angle), target: r(this.fall.target * this.fall.sign || 0), axis: this.fall.axis,
        rootY: r(this.rootY), fallen: this.fall.fallenAt !== null
      },
      peaks: Object.assign({}, this.peaks),
      lastHit: this.lastHit ? Object.assign({}, this.lastHit) : null,
      lastFall: this.lastFall ? Object.assign({}, this.lastFall) : null,
      lastRecovery: this.lastRecovery ? Object.assign({}, this.lastRecovery) : null,
      clearMin: Number.isFinite(this.clearMin) ? r(this.clearMin) : null,
      mask: Object.assign({}, this._mask),
      finite: [this.torso.x, this.head.x, this.armL.x, this.sec.spine.x, this.fall.angle, this.rootY].every(Number.isFinite)
    };
  }
}
