import * as THREE from 'three';
import { PhysicsWorld, PHYS } from './physics.js';
import { NavEngine } from './navigation.js';
import { LocomotionController } from './locomotion.js';
import { GROUND_GAITS, FORWARD_GAITS } from './locomotion.js';
import { SEAT_POSE } from '../characters.js';
import { StateMachine, faceYawTo, angleTo } from './state-machine.js';
import { NpcBrain, plannerInfo } from './ai/brain.js';
import { InteractionBus } from './interactions/events.js';
import { assignWorkforce, planWorkplace, describeAssignment } from './assignments.js';
import { makeEmployeeBehavior, makeStageEmployeeBehavior } from './behaviors/employee.js';
import { makeSituationBehavior } from './behaviors/situation.js';
import { chooseConsultHost } from './assignments.js';
import { routineFor, ROUTINE_GOALS } from './ai/utility.js';
import { profileForSpec } from './roster.js';
import { setCarriedVisible } from './appearance.js';
import { WorkSystem } from './work/intelligence.js';
import { permissionsFor } from './work/tools.js';
import { MotionDiagnostics } from './motion-diagnostics.js';
import { INTERACTION_SPECS, percentile95, facingVectors, yawDelta } from './interactions/smart-objects.js';
import { ReactionPhysics, HIT_PRESETS } from './reaction-physics.js';
import { evaluateCrowd, crowdBudget, densityPlan, summarizeCrowd, CROWD_TIER_SPECS, CROWD_BUDGETS, CROWD_TIERS } from './crowd-lod.js';
import { variationFor, applyFaceVariation, voiceFor, variationSummary, summarizeVariation } from './variation.js';
import { CrowdProxy } from './crowd-proxy.js';
import { STARTUP_ROOMS } from '../startup/building.js';

/* =========================================================
   AIGAMERIA CHARACTER ENGINE — runtime

   Player and every NPC share one movement core: a Rapier kinematic capsule
   moved through a KinematicCharacterController (physics is authoritative for
   physical collisions). Detour's Crowd/NavMesh is authoritative for paths and
   desired velocity, and every desired step is constrained by the controller.
   Behaviours are role state machines; recoveries and re-plans are recorded.

   Every NPC additionally carries an NpcBrain (src/character/ai/brain.js) with
   an employee profile from the Petros roster. The brain chooses work; the role
   behaviour performs it. The interaction bus records consultations between
   colleagues.
   ========================================================= */

const NPC_RADIUS = 0.29;
const ARRIVE_TOL = 0.26;
const SEAT_SPACING = 0.78;
const perfNow = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
function perfStat(arr) {
  if (!arr || !arr.length) return null;
  const s = arr.slice().sort((a, b) => a - b);
  const q = (u) => s[Math.min(s.length - 1, Math.floor((s.length - 1) * u))];
  return { n: s.length, p50: +q(0.5).toFixed(3), p95: +q(0.95).toFixed(3), max: +s[s.length - 1].toFixed(3), mean: +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(3) };
}
// Unified locomotion state set (ticket 7f4a5d66): states driven by the
// LocomotionController, the one-shot transitions between them and the
// states whose feet are solved by the contact plant.
const LOCO_TRANSITIONS = ['StartWalk', 'StopWalk', 'Accel', 'Decel', 'Turn', 'Stumble'];
const LOCO_IDLE_STATES = ['Idle', 'CrouchIdle'];
const FOOT_PLANT_STATES = GROUND_GAITS.concat(['StartWalk', 'StopWalk', 'Accel', 'Decel', 'Turn']);
const STANCE_TIME = { Run: 0.34, Sprint: 0.3, Jog: 0.38, CrouchWalk: 0.62, WalkBack: 0.52, StrafeLeft: 0.52, StrafeRight: 0.52 };
// Player jump timeline (animation-layer arc; the capsule keeps its horizontal
// physics and lands back on the same floor height).
const JUMP_TAKEOFF = 0.16, JUMP_AIR = 0.62, JUMP_LAND = 0.5, JUMP_G = 9.8;
// Scratch vectors/quaternions for the seated foot plant (no allocation per frame).
const _ikH = new THREE.Vector3(), _ikK = new THREE.Vector3(), _ikA = new THREE.Vector3();
const _ikT = new THREE.Vector3(), _ikK2 = new THREE.Vector3(), _ikDir = new THREE.Vector3();
const _ikPole = new THREE.Vector3(), _ikV1 = new THREE.Vector3(), _ikV2 = new THREE.Vector3();
const _ikM = new THREE.Matrix4(), _ikQ = new THREE.Quaternion(), _ikQ1 = new THREE.Quaternion();
const _ikQ2 = new THREE.Quaternion(), _ikQP = new THREE.Quaternion(), _ikQF = new THREE.Quaternion();
const _armRootP = new THREE.Vector3(), _armMidP = new THREE.Vector3(), _armEndP = new THREE.Vector3();
const _armTarget = new THREE.Vector3(), _armDir = new THREE.Vector3(), _armPole = new THREE.Vector3(), _armJoint = new THREE.Vector3();
const _armV1 = new THREE.Vector3(), _armV2 = new THREE.Vector3();
const _armRootOrig = new THREE.Quaternion(), _armMidOrig = new THREE.Quaternion();
const _armRootWorld = new THREE.Quaternion(), _armMidWorld = new THREE.Quaternion();
const _armParentWorld = new THREE.Quaternion(), _armDesired = new THREE.Quaternion();
const _headQ = new THREE.Quaternion(), _headAxis = new THREE.Vector3(), _headYaw = new THREE.Quaternion();
const _typeAxis = new THREE.Vector3(1, 0, 0), _typeQuat = new THREE.Quaternion();
const _hipV = new THREE.Vector3();
const _bqP = new THREE.Quaternion(), _bqR = new THREE.Quaternion(), _bqM = new THREE.Quaternion();
const _handAxis = new THREE.Vector3(), _handAxis2 = new THREE.Vector3();
// Foot-plant scratch (walking / turning contacts).
const _ftAnkle = new THREE.Vector3(), _ftToe = new THREE.Vector3(), _ftHeel = new THREE.Vector3();
const _ftTarget = new THREE.Vector3(), _ftHip = new THREE.Vector3(), _ftKnee = new THREE.Vector3();
const _ftDir = new THREE.Vector3(), _ftPole = new THREE.Vector3(), _ftNewKnee = new THREE.Vector3();
const _ftV1 = new THREE.Vector3(), _ftV2 = new THREE.Vector3();
const _ftQOrig = new THREE.Quaternion(), _ftQOrig2 = new THREE.Quaternion(), _ftQOrig3 = new THREE.Quaternion();
const _ftQDes = new THREE.Quaternion(), _ftQParent = new THREE.Quaternion(), _ftQFoot = new THREE.Quaternion();
const _ftQTemp = new THREE.Quaternion();
const _ftMatrix = new THREE.Matrix4();
const _camSeg = { x: 0, y: 0, z: 0 };
const _footAxis = new THREE.Vector3();
const _carryV = new THREE.Vector3(), _carryQ = new THREE.Quaternion();
const _tipA = new THREE.Vector3(), _tipB = new THREE.Vector3(), _tipC = new THREE.Vector3(), _tipAxis = new THREE.Vector3();
// Smart-object interaction scratch vectors (ticket 740f7efd).
const _ixV = new THREE.Vector3(), _ixV2 = new THREE.Vector3(), _ixV3 = new THREE.Vector3(), _ixV4 = new THREE.Vector3();

/* Rotate a bone by an angle around a world-space axis. Converting the axis
   through the parent's world orientation keeps the motion correct whatever
   the rig's local bone axes are (the Bip01 skeleton uses non-standard axes). */
function rotateBoneWorld(bone, axis, angle) {
  if (!bone || !bone.parent || Math.abs(angle) < 1e-5) return;
  bone.parent.getWorldQuaternion(_bqP);
  _bqR.setFromAxisAngle(axis, angle);
  _bqM.copy(_bqP).invert().multiply(_bqR).multiply(_bqP);
  bone.quaternion.premultiply(_bqM);
}

function solveTwoBoneTarget(root, middle, end, target, weight = 1) {
  if (!root || !middle || !end || !root.parent || !(weight > 0)) return Infinity;
  root.updateWorldMatrix(true, true);
  root.getWorldPosition(_armRootP);
  middle.getWorldPosition(_armMidP);
  end.getWorldPosition(_armEndP);
  _armTarget.set(target.x, target.y, target.z);
  const l1 = _armRootP.distanceTo(_armMidP), l2 = _armMidP.distanceTo(_armEndP);
  if (l1 < 1e-4 || l2 < 1e-4) return _armEndP.distanceTo(_armTarget);
  _armDir.subVectors(_armTarget, _armRootP);
  let d = _armDir.length();
  if (d < 1e-4) return _armEndP.distanceTo(_armTarget);
  d = Math.min(l1 + l2 - 0.004, Math.max(Math.abs(l1 - l2) + 0.004, d));
  _armDir.divideScalar(_armRootP.distanceTo(_armTarget) || 1);
  _armTarget.copy(_armRootP).addScaledVector(_armDir, d);
  _armDir.subVectors(_armTarget, _armRootP).normalize();
  _armPole.subVectors(_armMidP, _armRootP);
  _armPole.addScaledVector(_armDir, -_armPole.dot(_armDir));
  if (_armPole.lengthSq() < 1e-8) {
    _armPole.set(0, 0, 1).addScaledVector(_armDir, -_armDir.z);
    if (_armPole.lengthSq() < 1e-8) _armPole.set(1, 0, 0).addScaledVector(_armDir, -_armDir.x);
  }
  _armPole.normalize();
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const side = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  _armJoint.copy(_armRootP).addScaledVector(_armDir, along).addScaledVector(_armPole, side);

  root.getWorldQuaternion(_armRootWorld);
  _armRootOrig.copy(root.quaternion);
  _armV1.subVectors(_armMidP, _armRootP).normalize();
  _armV2.subVectors(_armJoint, _armRootP).normalize();
  _armDesired.setFromUnitVectors(_armV1, _armV2).multiply(_armRootWorld);
  root.parent.getWorldQuaternion(_armParentWorld);
  _armDesired.premultiply(_armParentWorld.invert());
  root.quaternion.copy(_armRootOrig).slerp(_armDesired, Math.min(1, weight));
  root.updateWorldMatrix(false, true);

  middle.getWorldPosition(_armMidP);
  end.getWorldPosition(_armEndP);
  middle.getWorldQuaternion(_armMidWorld);
  _armMidOrig.copy(middle.quaternion);
  _armV1.subVectors(_armEndP, _armMidP).normalize();
  _armV2.subVectors(_armTarget, _armMidP).normalize();
  _armDesired.setFromUnitVectors(_armV1, _armV2).multiply(_armMidWorld);
  middle.parent.getWorldQuaternion(_armParentWorld);
  _armDesired.premultiply(_armParentWorld.invert());
  middle.quaternion.copy(_armMidOrig).slerp(_armDesired, Math.min(1, weight));
  middle.updateWorldMatrix(false, true);
  end.getWorldPosition(_armEndP);
  return _armEndP.distanceTo(target);
}

function hashSeedFor(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}

function segmentHitsCollider(x0, z0, y0, x1, z1, y1, collider) {
  if (!collider || collider.tag === 'floor' || !Number.isFinite(collider.y)) return false;
  const c = Math.cos(collider.ry || 0), s = Math.sin(collider.ry || 0);
  const dx0 = x0 - collider.x, dz0 = z0 - collider.z;
  const dx1 = x1 - collider.x, dz1 = z1 - collider.z;
  const ax = dx0 * c - dz0 * s, az = dx0 * s + dz0 * c;
  const bx = dx1 * c - dz1 * s, bz = dx1 * s + dz1 * c;
  const vx = bx - ax, vz = bz - az;
  let lo = 0, hi = 1;
  for (const [p, v, extent] of [[ax, vx, collider.hw], [az, vz, collider.hd]]) {
    if (Math.abs(v) < 1e-8) { if (Math.abs(p) > extent) return false; continue; }
    let a = (-extent - p) / v, b = (extent - p) / v;
    if (a > b) { const t = a; a = b; b = t; }
    lo = Math.max(lo, a); hi = Math.min(hi, b);
    if (lo > hi) return false;
  }
  const mid = (lo + hi) * 0.5;
  const y = y0 + (y1 - y0) * mid;
  return y >= collider.y - collider.hh && y <= collider.y + collider.hh;
}

export { StateMachine, faceYawTo, angleTo };


function makeWorkerBehavior(rt, ch, animName) {
  const home = ch.home;
  return new StateMachine(rt, ch, {
    commute: {
      enter(rt2, c) { rt2.setAnim(c, 'Walk'); rt2.requestGoal(c, home.x, home.z, { tol: ARRIVE_TOL, speed: 1.32 }); },
      update(rt2, c) { rt2.setAnim(c, 'Walk'); },
      next(rt2, c, t) {
        if (rt2.arrived(c)) return 'atStation';
        if (c.recovered) return 'commute';
        return t > 40 ? 'replan' : null;
      }
    },
    atStation: {
      enter(rt2, c) { rt2.hold(c); rt2.faceYaw(c, home.ry); rt2.setAnim(c, animName); c.interaction = { kind: animName === 'Type' ? 'workstation' : 'stage', x: home.x, z: home.z }; },
      update(rt2, c) { rt2.hold(c); },
      exit(rt2, c) { c.interaction = null; },
      next(rt2, c, t) {
        if (c.recovered) return 'replan';
        // A worker glances around now and then, and reaches for the desk.
        if (t > 36 + (c.seed % 7) * 4) return 'observe';
        if (t > 17 + (c.seed % 5) * 3) return 'interact';
        return null;
      }
    },
    observe: {
      enter(rt2, c) { rt2.hold(c); rt2.setAnim(c, 'Idle', 0.3); },
      update(rt2, c, dt, t) {
        rt2.hold(c);
        // Scan the room either side of the desk, then face it again.
        const sweep = Math.sin(t * 1.5) * 0.7;
        rt2.faceYaw(c, home.ry + sweep);
      },
      exit(rt2, c) { rt2.faceYaw(c, home.ry, false); },
      next(rt2, c, t) { return t > 3.2 ? 'atStation' : null; }
    },
    interact: {
      enter(rt2, c) { rt2.hold(c); rt2.faceYaw(c, home.ry); rt2.setAnim(c, 'Interact', 0.12); },
      update(rt2, c) { rt2.hold(c); },
      next(rt2, c) { return c.anim.finishedOneShot() ? 'atStation' : null; }
    },
    replan: {
      enter(rt2, c) { rt2.hold(c); rt2.setAnim(c, 'Idle'); c.replanned = false; },
      update(rt2, c, dt, t) {
        rt2.hold(c);
        if (t > 0.4 && !c.replanned) { c.replanned = true; rt2.requestGoal(c, home.x, home.z, { tol: ARRIVE_TOL, speed: 1.25 }); }
      },
      next(rt2, c, t) { return t > 0.7 ? 'commute' : null; },
      exit(rt2, c) { c.replanned = false; }
    }
  }, 'commute');
}

/* A desk worker: walks to the task chair at its own desk, turns to the desk,
   sits back onto the seat over the Sit clip, works at the keyboard (SitType),
   stops typing to look at the screen (SitIdle), and every few turns stands
   up, steps away from the desk, walks off and comes back. The visible state
   is always what the body is doing: seated work is `atStation` while seated
   and the clip is SitType, the pause is `observe` with SitIdle, standing up
   is `standUp` with the StandUp clip. */
function makeDeskWorkerBehavior(rt, ch) {
  const seat = ch.seat;
  const appr = seat.approach;
  const SIT_TIME = 0.9, STAND_TIME = 0.7;
  const glide = (rt2, c, dt) => {
    const g = c.seatGlide; if (!g) return;
    const u = Math.min(1, g.t / g.dur);
    const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
    const p = rt2.glidePathPoint(g, e);
    rt2.glideChar(c, p.x, p.z);
    g.t += dt;
  };
  return new StateMachine(rt, ch, {
    commute: {
      enter(rt2, c) { rt2.setAnim(c, 'Walk'); rt2.requestGoal(c, appr.x, appr.z, { tol: 0.18, speed: 1.3 }); },
      update(rt2, c) { rt2.setAnim(c, 'Walk'); },
      next(rt2, c, t) { if (rt2.arrived(c)) return 'turnToSeat'; return c.recovered ? 'replan' : (t > 30 ? 'replan' : null); }
    },
    replan: {
      enter(rt2, c) { rt2.hold(c); rt2.setAnim(c, 'Idle'); c.replanned = false; },
      update(rt2, c, dt, t) { rt2.hold(c); if (t > 0.4 && !c.replanned) { c.replanned = true; rt2.requestGoal(c, appr.x, appr.z, { tol: 0.18, speed: 1.25 }); } },
      next(rt2, c, t) { return t > 0.7 ? 'commute' : null; },
      exit(rt2, c) { c.replanned = false; }
    },
    turnToSeat: {
      enter(rt2, c) { rt2.hold(c); rt2.setAnim(c, 'Idle', 0.25); c.seatGlide = null; },
      update(rt2, c) { rt2.hold(c); rt2.faceYaw(c, seat.ry); },
      next(rt2, c) {
        if ((seat.reservedBy && seat.reservedBy !== c) || (seat.occupiedBy && seat.occupiedBy !== c)) return 'stepAside';
        return Math.abs(angleTo(c.yaw, seat.ry)) < 0.1 ? 'sitDown' : null;
      }
    },
    sitDown: {
      enter(rt2, c) {
        rt2.hold(c);
        c.seatTaken = !!((seat.reservedBy && seat.reservedBy !== c) || (seat.occupiedBy && seat.occupiedBy !== c));
        if (c.seatTaken) return;
        seat.phase = 'sitting';
        rt2.faceYaw(c, seat.ry, true);
        rt2.setAnim(c, 'Sit', 0.12);
        // Travel over the same span as the authored Sit clip, so the body
        // reaches the cushion when the clip has finished lowering.
        const dur = Math.min(1.35, Math.max(0.7, c.anim.oneShotDuration || 1.0));
        c.seatGlide = { fromX: c.x, fromZ: c.z, toX: seat.x, toZ: seat.z, via: rt2.seatEntryVia(seat, c.x, c.z), t: 0, dur };
      },
      update(rt2, c, dt) { rt2.hold(c); glide(rt2, c, dt); },
      exit(rt2, c) { c.seatGlide = null; },
      next(rt2, c) {
        if (c.seatTaken) return 'stepAside';
        return (c.anim.finishedOneShot() && (!c.seatGlide || c.seatGlide.t >= c.seatGlide.dur)) ? 'atStation' : null;
      }
    },
    atStation: {
      enter(rt2, c) {
        rt2.hold(c);
        seat.occupiedBy = c; seat.phase = 'seated';
        rt2.setAnim(c, 'SitType', 0.25); c.interaction = { kind: 'workstation', x: seat.x, z: seat.z, seat: seat.id };
      },
      update(rt2, c) { rt2.hold(c); },
      exit(rt2, c) { c.interaction = null; },
      next(rt2, c, t) { return t > 14 + (c.seed % 5) * 3 ? 'observe' : null; }
    },
    observe: {
      enter(rt2, c) {
        rt2.hold(c); rt2.setAnim(c, 'SitIdle', 0.3);
        c.interaction = { kind: 'workstation', x: seat.x, z: seat.z, seat: seat.id };
        c.workCycles = (c.workCycles || 0) + 1;
        c.leaveNext = c.workCycles % 3 === 0;
      },
      update(rt2, c) { rt2.hold(c); },
      exit(rt2, c) { c.interaction = null; },
      next(rt2, c, t) { return t > (c.leaveNext ? 2.4 : 2.8) ? (c.leaveNext ? 'standUp' : 'atStation') : null; }
    },
    standUp: {
      enter(rt2, c) {
        rt2.hold(c);
        rt2.setAnim(c, 'StandUp', 0.12);
        const dur = Math.min(1.35, Math.max(0.65, c.anim.oneShotDuration || 1.0));
        c.seatGlide = { fromX: c.x, fromZ: c.z, toX: appr.x, toZ: appr.z, via: rt2.seatEntryVia(seat, appr.x, appr.z), t: 0, dur };
      },
      update(rt2, c, dt) { rt2.hold(c); glide(rt2, c, dt); },
      exit(rt2, c) { c.seatGlide = null; if (seat.occupiedBy === c) seat.occupiedBy = null; seat.phase = seat.reservedBy === c ? 'reserved' : 'free'; },
      next(rt2, c) { return (c.anim.finishedOneShot() && (!c.seatGlide || c.seatGlide.t >= c.seatGlide.dur)) ? 'stepAside' : null; }
    },
    stepAside: {
      enter(rt2, c) { rt2.hold(c); rt2.setAnim(c, 'Idle', 0.25); rt2.faceYaw(c, seat.ry, true); },
      update(rt2, c) { rt2.hold(c); },
      next(rt2, c, t) { return t > 1.6 ? 'wander' : null; }
    },
    wander: {
      enter(rt2, c) {
        rt2.setAnim(c, 'Walk');
        let gx = appr.x, gz = appr.z;
        for (let i = 0; i < 8; i++) {
          const phase = (((c.seed || 1) * 0.61803398875 + (c.workCycles || 0) * 0.38196601125 + i / 8) % 1) * Math.PI * 2;
          const radius = 0.9 + (i % 3) * 0.42;
          const cand = rt2.nav.nearestPoint(appr.x + Math.cos(phase) * radius, appr.z + Math.sin(phase) * radius);
          if (!cand.success) continue;
          const d = Math.hypot(cand.point.x - appr.x, cand.point.z - appr.z);
          if (d > 0.9 && d < 2.5) { gx = cand.point.x; gz = cand.point.z; break; }
        }
        rt2.requestGoal(c, gx, gz, { tol: 0.3, speed: 1.22 });
      },
      update(rt2, c) { rt2.setAnim(c, 'Walk'); },
      next(rt2, c, t) { if (rt2.arrived(c)) return 'linger'; return c.recovered ? 'commute' : (t > 12 ? 'commute' : null); }
    },
    linger: {
      enter(rt2, c) { rt2.hold(c); rt2.setAnim(c, 'Idle'); },
      update(rt2, c) { rt2.hold(c); },
      next(rt2, c, t) { return t > 1.6 + (c.seed % 3) * 0.7 ? 'commute' : null; }
    }
  }, 'commute');
}

function makeTalkBehavior(rt, ch, partner, animName) {
  const home = ch.home;
  const facePartner = (rt2, c) => {
    // Group yaw is the avatar's +Z rotation; the game yaw faces (-Z) so +PI.
    if (!partner) return rt2.faceYaw(c, home.ry);
    rt2.faceYaw(c, faceYawTo(c.x, c.z, partner.x, partner.z) + Math.PI);
  };
  return new StateMachine(rt, ch, {
    approach: {
      enter(rt2, c) { rt2.setAnim(c, 'Walk'); rt2.requestGoal(c, home.x, home.z, { tol: ARRIVE_TOL, speed: 1.22 }); },
      update(rt2, c) {
        // Arrived, but the partner is still walking over: wait at the spot
        // facing them, so nobody talks to somebody across the room.
        if (rt2.arrived(c) && partner && Math.hypot(partner.x - c.x, partner.z - c.z) > 2.1) {
          rt2.hold(c); rt2.faceYaw(c, faceYawTo(c.x, c.z, partner.x, partner.z) + Math.PI); rt2.setAnim(c, 'Idle');
          return;
        }
        rt2.setAnim(c, 'Walk');
      },
      next(rt2, c) {
        if (rt2.arrived(c)) {
          if (partner && Math.hypot(partner.x - c.x, partner.z - c.z) > 2.1) return null;
          return 'converse';
        }
        return c.recovered ? 'replan' : null;
      }
    },
    converse: {
      enter(rt2, c) { rt2.hold(c); facePartner(rt2, c); rt2.setAnim(c, animName); c.interaction = { kind: 'conversation', partner: partner && partner.id }; },
      update(rt2, c) { rt2.hold(c); facePartner(rt2, c); },
      exit(rt2, c) { c.interaction = null; },
      next(rt2, c) { return c.recovered ? 'replan' : null; }
    },
    replan: {
      enter(rt2, c) { rt2.hold(c); rt2.setAnim(c, 'Idle'); c.replanned = false; },
      update(rt2, c, dt, t) {
        rt2.hold(c);
        if (t > 0.4 && !c.replanned) { c.replanned = true; rt2.requestGoal(c, home.x, home.z, { tol: ARRIVE_TOL, speed: 1.2 }); }
      },
      next(rt2, c, t) { return t > 0.7 ? 'approach' : null; },
      exit(rt2, c) { c.replanned = false; }
    }
  }, 'approach');
}

function makePatrolBehavior(rt, ch) {
  const rawPath = (ch.spec.path && ch.spec.path.length > 1) ? ch.spec.path : [{ x: ch.x, z: ch.z }, { x: 0, z: 4.0 }];
  const wps = rawPath.map(p => { const n = rt.nav.nearestPoint(p.x, p.z); return n.success ? { x: n.point.x, z: n.point.z } : { x: p.x, z: p.z }; });
  ch.patrolDir = ch.patrolDir || 1;
  ch.patrolIndex = ch.patrolIndex || 1;
  ch.wps = wps;
  const requestLeg = (rt2, c) => {
    const wp = wps[c.patrolIndex];
    c.patrolTarget = wp;
    rt2.requestGoal(c, wp.x, wp.z, { tol: 0.36, speed: 1.14 });
  };
  const goNext = (rt2, c) => {
    let next = c.patrolIndex + c.patrolDir;
    if (next >= wps.length) { c.patrolDir = -1; next = c.patrolIndex - 1; }
    else if (next < 0) { c.patrolDir = 1; next = 1; }
    c.patrolIndex = Math.max(0, Math.min(wps.length - 1, next));
    requestLeg(rt2, c);
  };
  return new StateMachine(rt, ch, {
    patrol: {
      enter(rt2, c) {
        rt2.setAnim(c, 'Walk');
        // Continue the current leg after an interruption (a greeting, a pause, a
        // situation) instead of advancing the route: re-entering the state used
        // to step to the next waypoint and so reverse a two-point patrol.
        const wp = wps[c.patrolIndex];
        const leg = c.patrolTarget;
        const atWp = !wp || Math.hypot(c.x - wp.x, c.z - wp.z) <= 0.5;
        const sameLeg = !!(leg && wp && Math.hypot(leg.x - wp.x, leg.z - wp.z) < 0.05);
        if (sameLeg && !atWp) requestLeg(rt2, c); else goNext(rt2, c);
      },
      update(rt2, c) { rt2.setAnim(c, 'Walk'); },
      next(rt2, c, t) {
        if (c.recovered) return 'patrol';
        if (rt2.arrived(c)) {
          const atEnd = c.patrolIndex === 0 || c.patrolIndex === wps.length - 1;
          return atEnd ? 'pause' : 'patrol';
        }
        return null;
      }
    },
    pause: {
      enter(rt2, c) { rt2.hold(c); rt2.setAnim(c, 'Idle'); rt2.faceYaw(c, c.yaw + 0.7); },
      update(rt2, c) { rt2.hold(c); },
      next(rt2, c, t) { return t > 1.4 + (c.seed % 5) * 0.45 ? 'patrol' : null; }
    }
  }, 'patrol');
}

/* A seat is resolved once by the runtime: anchor (where the sitter sits), the
   facing the sitter takes (the seat's own facing), an approach point on the
   NavMesh nearest the seat and an exit point used when standing up. The sitter
   walks to the approach, turns to the chair, lowers into the anchor over the
   Sit clip and rises over StandUp — no teleport, no coordinate jump. The seat
   is reserved by exactly one sitter and occupied while seated. */
function makeSitterBehavior(rt, ch) {
  const seat = ch.seat;
  const appr = seat.approach;
  const SIT_TIME = 0.9, STAND_TIME = 0.7;
  const glide = (rt2, c, dt) => {
    const g = c.seatGlide; if (!g) return;
    const u = Math.min(1, g.t / g.dur);
    const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
    const p = rt2.glidePathPoint(g, e);
    rt2.glideChar(c, p.x, p.z);
    g.t += dt;
  };
  return new StateMachine(rt, ch, {
    toSeat: {
      enter(rt2, c) { rt2.setAnim(c, 'Walk'); rt2.requestGoal(c, appr.x, appr.z, { tol: 0.18, speed: 1.05 }); },
      update(rt2, c) { rt2.setAnim(c, 'Walk'); },
      next(rt2, c, t) { if (rt2.arrived(c)) return 'turnToSeat'; return c.recovered ? 'toSeat' : (t > 30 ? 'replan' : null); }
    },
    turnToSeat: {
      enter(rt2, c) { rt2.hold(c); rt2.setAnim(c, 'Idle', 0.25); c.seatGlide = null; },
      update(rt2, c) { rt2.hold(c); rt2.faceYaw(c, seat.ry); },
      next(rt2, c) {
        if ((seat.reservedBy && seat.reservedBy !== c) || (seat.occupiedBy && seat.occupiedBy !== c)) return 'avoid';
        return Math.abs(angleTo(c.yaw, seat.ry)) < 0.1 ? 'sitDown' : null;
      }
    },
    sitDown: {
      enter(rt2, c) {
        rt2.hold(c);
        c.seatTaken = !!((seat.reservedBy && seat.reservedBy !== c) || (seat.occupiedBy && seat.occupiedBy !== c));
        if (c.seatTaken) return;
        seat.phase = 'sitting';
        rt2.faceYaw(c, seat.ry, true);
        rt2.setAnim(c, 'Sit', 0.12);
        // Travel over the same span as the authored Sit clip, so the body
        // reaches the cushion when the clip has finished lowering.
        const dur = Math.min(1.35, Math.max(0.7, c.anim.oneShotDuration || 1.0));
        c.seatGlide = { fromX: c.x, fromZ: c.z, toX: seat.x, toZ: seat.z, via: rt2.seatEntryVia(seat, c.x, c.z), t: 0, dur };
      },
      update(rt2, c, dt) { rt2.hold(c); glide(rt2, c, dt); },
      exit(rt2, c) { c.seatGlide = null; },
      next(rt2, c) {
        if (c.seatTaken) return 'stepAside';
        return (c.anim.finishedOneShot() && (!c.seatGlide || c.seatGlide.t >= c.seatGlide.dur)) ? 'seated' : null;
      }
    },
    seated: {
      enter(rt2, c) { rt2.hold(c); seat.occupiedBy = c; seat.phase = 'seated'; rt2.setAnim(c, 'SitIdle', 0.3); c.interaction = { kind: 'seat', x: seat.x, z: seat.z, seat: seat.id }; },
      update(rt2, c) { rt2.hold(c); },
      exit(rt2, c) { c.interaction = null; },
      next(rt2, c, t) { return t > 9 + (c.seed % 4) * 3.0 ? 'standUp' : null; }
    },
    standUp: {
      enter(rt2, c) {
        rt2.hold(c);
        seat.phase = 'standing';
        rt2.setAnim(c, 'StandUp', 0.12);
        const dur = Math.min(1.35, Math.max(0.65, c.anim.oneShotDuration || 1.0));
        c.seatGlide = { fromX: c.x, fromZ: c.z, toX: appr.x, toZ: appr.z, via: rt2.seatEntryVia(seat, appr.x, appr.z), reverse: true, t: 0, dur };
      },
      update(rt2, c, dt) { rt2.hold(c); glide(rt2, c, dt); },
      exit(rt2, c) { c.seatGlide = null; if (seat.occupiedBy === c) seat.occupiedBy = null; seat.phase = seat.reservedBy === c ? 'reserved' : 'free'; },
      next(rt2, c) { return (c.anim.finishedOneShot() && (!c.seatGlide || c.seatGlide.t >= c.seatGlide.dur)) ? 'avoid' : null; }
    },
    avoid: {
      enter(rt2, c) { rt2.setAnim(c, 'Walk'); const n = rt2.nav.nearestPoint(appr.x + (appr.x - seat.x) * 0.6, appr.z + (appr.z - seat.z) * 0.6); rt2.requestGoal(c, n.success ? n.point.x : appr.x, n.success ? n.point.z : appr.z, { tol: 0.3, speed: 1.0 }); },
      update(rt2, c) { rt2.setAnim(c, 'Walk'); },
      next(rt2, c, t) { if (rt2.arrived(c) || c.recovered) return 'idle'; return t > 8 ? 'idle' : null; }
    },
    idle: {
      enter(rt2, c) { rt2.hold(c); rt2.setAnim(c, 'Idle'); },
      update(rt2, c) { rt2.hold(c); },
      next(rt2, c, t) { return t > 2.2 ? 'toSeat' : null; }
    },
    replan: {
      enter(rt2, c) { rt2.hold(c); rt2.setAnim(c, 'Idle'); c.replanned = false; },
      update(rt2, c, dt, t) { rt2.hold(c); if (t > 0.4 && !c.replanned) { c.replanned = true; rt2.requestGoal(c, appr.x, appr.z, { tol: 0.18, speed: 1.05 }); } },
      next(rt2, c, t) { return t > 0.7 ? 'toSeat' : null; },
      exit(rt2, c) { c.replanned = false; }
    }
  }, 'toSeat');
}

export class CharacterRuntime {
  constructor({ scene, characters, profile }) {
    this.scene = scene;
    this.characters = characters;
    this.physics = new PhysicsWorld();
    this.nav = new NavEngine();
    this.profile = profile || null;
    this.list = [];
    this.byId = new Map();
    this.seats = [];
    this.seatById = new Map();
    this.workstations = [];
    this.obstacles = [];
    this.player = null;
    this.parent = null;
    this.ready = false;
    this.layoutReady = false;
    this.nextId = 1;
    this.time = 0;
    this.stepIndex = 0;
    this.accum = 0;
    this.fixedSteps = 0;
    this.lastFrameSteps = 0;
    this.motionDiagnostics = new MotionDiagnostics();
    this.motionCaptureReplay = false;
    this.motionDebug = { enabled: false, characterId: null, step: false, paused: false };
    this.motionReplay = null;
    this.viewContext = null;
    this.footSlipSamples = [];
    // Smart-object interactions (ticket 740f7efd): registered anchors, doors,
    // pickup props, the interaction log and the idle-NPC planner.
    this.interactionAnchors = [];
    this.interactionDoors = new Map();
    this.interactionProps = new Map();
    this.interactionRoot = null;
    this.interactionLog = [];
    this.interactionSeq = 0;
    this.reactionLog = [];
    this.reactionSeq = 0;
    this.interactionPlanner = { enabled: true, accum: 0, nextAt: 4, ticks: 0, started: 0, skipped: 0, cursor: 0 };
    this.interpolationEpoch = 0;
    this.recoveries = [];
    this.violations = [];
    this.replans = 0;
    this.navUpdates = 0;
    this.input = { f: 0, s: 0, sprint: false, canMove: false, yaw: 0 };
    this.navResult = null;
    this.maxNpc = 0;
    this.castLimit = 0;
    // Crowd LOD, simulation budgets, density and per-person variation
    // (ticket ee59505c).
    this.crowdDensity = 1;
    this.crowdBudget = crowdBudget(this.profile ? this.profile.id : 'low');
    this.crowdProxy = null;
    this.crowdStats = {
      near: 0, medium: 0, far: 0, spawned: 0, despawned: 0, proxyCount: 0,
      animationUpdates: 0, animationSkipped: 0, aiUpdates: 0, aiSkipped: 0,
      facialUpdates: 0, brainTicks: 0, brainSkipped: 0
    };
    this.variationUsed = new Set();
    this.densityChanges = 0;
    // Utility AI situations, routines, hazard and group activities (ticket 2ec66f69).
    this.hazard = null;
    this.groupActivity = null;
    this.situationLog = [];
    this.situationSeq = 0;
    this.roomClock = { startHour: 9, secondsPerSecond: 20, offsetHours: 0 };
    // Bullet time: simulation clock multiplier for the whole character system
    // (1 = real time). The camera, HUD and input stay on real time.
    this.timeScale = 1;
    this.warpLog = []; this.warpSeq = 0;
    this.jumpLog = []; this.jumpSeq = 0;
    // Character subsystem performance samples (ticket 8575b17e).
    this.perfSamples = { step: [], anim: [], physics: [], crowd: [], ai: [], facial: [] };
    this.perfCap = 240;
    this.settleRuns = 0;
    this._navDirty = false;
    // Workforce: every NPC has a brain and an employee/support profile, and the
    // room keeps a local interaction log of who asked whom for what.
    this.events = new InteractionBus();
    this.brainAccum = 0;
    this.aiDecisions = 0;
    this.identityId = null;
    this.deptId = null;
    this.planCalls = 0;
    this._planSeq = 0;
    // Mission 06: the shared task & knowledge system, real execution tools and
    // the isolated worker that runs the controlled repository. It keeps its
    // history across layout switches; only an explicit reset clears it.
    this.work = new WorkSystem({
      snapshot: () => (this.layoutReady ? this.snapshot() : null),
      permissionsOf: (p) => permissionsFor(p),
      // The live roster lets the work system report each worker's real role,
      // skills, tools, state and verification.
      employees: () => this.list.filter(c => !c.isPlayer && c.profile && !c.profile.support).map(c => ({
        id: c.profile.id, name: c.profile.name, profession: c.profile.profession,
        expertise: Array.isArray(c.profile.expertise) ? c.profile.expertise.slice() : []
      })),
      // A work question opens a real consultation between the two employees in
      // the existing interaction bus: the host answers from its own seat.
      consult: ({ from, to, topic }) => {
        const a = this.list.find(c => c.profile && c.profile.id === from);
        const b = this.list.find(c => c.profile && c.profile.id === to);
        if (!a || !b || !this.events) return null;
        return this.events.request({ from: a, host: b, topic, kind: 'consult', time: this.time, duration: 12 });
      }
    });
  }

  async init() {
    if (this.ready) return;
    await this.physics.init();
    await this.nav.init();
    this.ready = true;
  }

  /* ---------------- layout lifecycle ---------------- */
  setLayout(cfg) {
    this.clearLayout();
    if (!this.ready) return { ok: false, reason: 'not-ready' };
    this.parent = cfg.parent || this.scene;
    this.identityId = cfg.identityId || 'x';
    this.deptId = cfg.deptId || 'all';
    this.maxNpc = cfg.maxNpc ?? (this.profile ? this.profile.cast.maxNpc : 22);
    this.castLimit = cfg.castLimit ?? (this.profile ? this.profile.cast.shadowCastLimit : 8);
    this.crowdBudget = crowdBudget(this.profile ? this.profile.id : 'low');
    this.crowdDensity = Number.isFinite(cfg.crowdDensity) ? Math.max(0.15, Math.min(1, cfg.crowdDensity)) : 1;
    this.variationUsed = new Set();
    this.crowdStats = Object.assign({}, this.crowdStats, {
      near: 0, medium: 0, far: 0, proxyCount: 0, animationUpdates: 0, animationSkipped: 0,
      aiUpdates: 0, aiSkipped: 0, facialUpdates: 0, brainTicks: 0, brainSkipped: 0
    });
    const colliders = cfg.colliders || [];
    const statics = this.physics.buildEnvironment(colliders);
    this.navResult = this.nav.build(colliders, (cfg.identityId || 'x') + '.' + (cfg.deptId || 'all'));
    if (!this.navResult.success) {
      this.layoutReady = false;
      return { ok: false, reason: 'navmesh', nav: this.navResult };
    }
    // Every character gets a profile: employees own their department's primary
    // workstation; the supporting cast fills the rest of the room.
    const specs = assignWorkforce((cfg.characters || []), this.identityId).slice(0, this.maxNpc);
    this.workstations = (cfg.workstations || []).map((w, i) => Object.assign({ id: 'workstation-' + (i + 1) }, w));
    this.crowd = this.nav.createCrowd(Math.max(6, specs.length + 2));

    // Seat registry: every registered chair with its anchor, the seat surface
    // height, the facing the sitter takes, and an approach point in front of
    // the chair on the NavMesh where the sitter stands before sitting down
    // and after standing up.
    this.seats = (cfg.seats || []).map((s, i) => {
      const ry = s.ry || 0;
      const y = Number.isFinite(s.y) ? s.y : SEAT_POSE.refY;
      const geometry = s.geometry || null;
      const ap = this._approachPoint(s.x, s.z, Math.sin(ry), Math.cos(ry), geometry);
      return {
        id: i + 1, kind: s.kind || 'chair', x: s.x, z: s.z, y, ry, geometry,
        anchor: { x: s.x, z: s.z }, approach: ap, exit: ap,
        occupiedBy: null, reservedBy: null, phase: 'free'
      };
    });
    for (const s of this.seats) this.seatById.set(s.id, s);

    const spawn = cfg.spawn || { x: 0, z: 2.75 };
    const pSpec = { role: 'main', activity: 'idle', suit: 0, height: 1.78, seed: 3, ry: 0 };
    this.player = this._createChar(pSpec, cfg.identity, { isPlayer: true, shadow: true, x: spawn.x, z: spawn.z });
    if (this.player) this.teleportPlayer(spawn.x, Math.min(spawn.z, 4.2), 0);

    this.npcRoot = new THREE.Group(); this.npcRoot.name = 'LayoutPeople';
    if (this.parent) this.parent.add(this.npcRoot);
    // One instanced silhouette mesh for the whole far crowd (capacity covers
    // the largest profile cast; extra instances are ignored safely).
    this.crowdProxy = new CrowdProxy(this.npcRoot, Math.max(32, this.maxNpc + 4));

    const occ = [{ x: this.player ? this.player.x : 0, z: this.player ? this.player.z : 0, r: PHYS.player.radius }];
    specs.forEach((spec, i) => {
      this._createChar(spec, cfg.identity, { shadow: i < this.castLimit, occ, cfg });
    });
    // Conversation pairs: partner the talker with the next listener spec.
    for (let i = 0; i < this.list.length; i++) {
      const a = this.list[i];
      if (a.spec.role !== 'talker') continue;
      for (let j = 0; j < this.list.length; j++) {
        const b = this.list[j];
        if (b === a || b.spec.role !== 'listener' || b.partner) continue;
        if (a.partner) continue;
        if (Math.hypot(a.home.x - b.home.x, a.home.z - b.home.z) > 2.4) continue;
        a.partner = b; b.partner = a; break;
      }
    }
    // Reserve seats: a desk worker keeps the task chair at its own desk first,
    // then a sitter role takes the nearest free seat (avoiding a desk task
    // chair while any real seating is left), and only then a desk worker
    // without its own chair takes what is left within arm's reach.
    let seatless = 0;
    for (const ch of this.list) {
      if (ch.isPlayer || ch.spec.role === 'sitter') continue;
      if (ch.spec.activity === 'type' && ch.spec.role === 'worker') {
        if (!this.reserveSeat(ch, ch.spec.x, ch.spec.z, 0.6)) seatless++;
      }
    }
    for (const ch of this.list) {
      if (ch.isPlayer || ch.spec.role !== 'sitter') continue;
      if (!this.reserveSeat(ch, ch.spec.x, ch.spec.z, Infinity, true)) seatless++;
    }
    for (const ch of this.list) {
      if (ch.isPlayer || ch.seat || ch.spec.role === 'sitter') continue;
      if (ch.spec.activity === 'type' && ch.spec.role === 'worker') {
        if (!this.reserveSeat(ch, ch.spec.x, ch.spec.z, 1.0)) seatless++;
      }
    }
    // Each person's live workplace points come from the layout itself (the
    // seat they hold, its approach, a review stance, a break seat, a landmark).
    for (const ch of this.list) {
      if (ch.isPlayer || !ch.seat) continue;
      planWorkplace(this, ch);
      if (ch.seat.kind === 'deskTask' && this.workstations.length) {
        let best = null, bestD = Infinity;
        for (const w of this.workstations) {
          const d = Math.hypot(w.x - ch.seat.x, w.z - ch.seat.z);
          if (d < bestD) { best = w; bestD = d; }
        }
        if (best && bestD <= 2.5) ch.workstation = best;
      }
    }
    for (const ch of this.list) {
      if (ch.isPlayer) { ch.sm = null; continue; }
      const spec = ch.spec;
      const employee = !!(ch.profile && !ch.profile.support);
      if (spec.role === 'sitter' && ch.seat) ch.sm = makeSitterBehavior(this, ch);
      else if (employee && ch.seat && (spec.role === 'worker' || spec.activity === 'type')) ch.sm = makeEmployeeBehavior(this, ch);
      else if (employee && !ch.seat && (spec.role === 'presenter' || spec.activity === 'present')) ch.sm = makeStageEmployeeBehavior(this, ch);
      else if (spec.activity === 'type' && spec.role === 'worker' && ch.seat) ch.sm = makeDeskWorkerBehavior(this, ch);
      else if (spec.role === 'walker' || spec.activity === 'walk' || spec.role === 'sitter') ch.sm = makePatrolBehavior(this, ch);
      else if (ch.partner) ch.sm = makeTalkBehavior(this, ch, ch.partner, spec.role === 'talker' ? 'Talk' : 'Listen');
      else if (spec.role === 'presenter' || spec.activity === 'present') ch.sm = makeWorkerBehavior(this, ch, 'Present');
      else if (spec.activity === 'talk') ch.sm = makeTalkBehavior(this, ch, null, 'Talk');
      else if (spec.activity === 'listen') ch.sm = makeTalkBehavior(this, ch, null, 'Listen');
      else ch.sm = makeWorkerBehavior(this, ch, 'Type');
      // first placement on the navmesh, synced to the crowd
      this._placeAgent(ch);
    }
    this._buildInteractionLayer(cfg);
    this.layoutReady = true;
    return {
      ok: true, statics, nav: this.navResult, characters: this.list.length, npcs: this.list.length - 1,
      crowdAgents: this.list.length - 1, seats: this.seats.length, seatless,
      employees: this.list.filter(c => c.profile && !c.profile.support).length,
      tileCache: this.navResult.tileCache
    };
  }

  /* The point in front of a chair where a sitter stands before sitting down
     and after standing up: the nearest NavMesh point to the floor in front of
     the cushion, never an invented coordinate. When the chair sits against a
     desk the NavMesh edge is closer than the ideal stance, so the nearest
     walkable point to the first candidate that is itself walkable wins, and
     the closest NavMesh point found is the fallback. */
  _approachPoint(x, z, fx, fz, geometry = null) {
    // Front first (a natural backward sit onto the cushion), then the front
    // quarters and the two sides, and only last directly behind the chair.
    // A desk or table that blocks the front therefore puts the sitter at the
    // side instead of behind the backrest, where the glide would pass through
    // the chair back. The registered cushion/arm geometry moves the first
    // stance just beyond the real front edge.
    const front = Math.max(0.32, Number(geometry && geometry.frontZ) || 0.25);
    const sideHalf = Math.max(0.30, Number(geometry && geometry.halfWidth) || 0.28);
    const frontR = Math.max(0.5, front + 0.28);
    const sideR = Math.max(0.62, sideHalf + 0.34);
    const tries = [
      [frontR, 0], [frontR + 0.14, 0],
      [sideR, 0.7], [sideR, -0.7], [sideR, 1.57], [sideR, -1.57],
      [frontR + 0.25, 0.45], [frontR + 0.25, -0.45], [frontR + 0.25, 1.2], [frontR + 0.25, -1.2],
      [0.95, 0]
    ];
    const behind = [[0.55, Math.PI], [0.68, Math.PI], [0.82, Math.PI]];
    const find = (list) => {
      let best = null, bestD = Infinity;
      for (const [r, a] of list) {
        const ca = Math.cos(a), sa = Math.sin(a);
        const cx = x + (fx * ca + fz * sa) * r, cz = z + (fz * ca - fx * sa) * r;
        const n = this.nav.nearestPoint(cx, cz);
        if (!n.success) continue;
        const d = Math.hypot(n.point.x - cx, n.point.z - cz);
        // An edge of the NavMesh this close to the stance is that stance: the
        // NavMesh is eroded away from the furniture, so the boundary in front
        // of a chair at a desk is the closest walkable spot to it.
        if (d < 0.32) return { point: { x: n.point.x, z: n.point.z }, exact: true };
        if (d < bestD) { bestD = d; best = { x: n.point.x, z: n.point.z }; }
      }
      return best ? { point: best, exact: false } : null;
    };
    // Never choose behind the backrest while a front or side stance exists.
    const primary = find(tries);
    if (primary) return primary.point;
    const rear = find(behind);
    if (rear) return rear.point;
    const at = this.nav.nearestPoint(x, z);
    return at.success ? { x: at.point.x, z: at.point.z } : { x, z };
  }

  /* A side/back approach first steps around to the front of the cushion before
     lowering onto the anchor, so the thigh and shoulder never sweep through an
     armrest or the backrest. Returns null when the approach is already frontal. */
  seatEntryVia(seat, fromX, fromZ) {
    if (!seat || !seat.geometry) return null;
    const g = seat.geometry;
    const fwdX = Math.sin(seat.ry || 0), fwdZ = Math.cos(seat.ry || 0);
    const rightX = Math.cos(seat.ry || 0), rightZ = -Math.sin(seat.ry || 0);
    const dx = fromX - seat.x, dz = fromZ - seat.z;
    const relF = dx * fwdX + dz * fwdZ;
    const relR = dx * rightX + dz * rightZ;
    const front = (g.frontZ || 0.3);
    const half = Math.max(0.22, (g.cushionHalfWidth || 0.25) * 0.82);
    if (relF > front * 0.55 && Math.abs(relR) < half * 0.7) return null;
    const side = relR >= 0 ? 1 : -1;
    const sideR = Math.max(g.halfWidth || 0.3, g.armHalf || 0) + 0.24;
    const frontPoint = {
      x: seat.x + fwdX * (front + 0.065) + rightX * side * 0.04,
      z: seat.z + fwdZ * (front + 0.065) + rightZ * side * 0.04
    };
    if (relF < -0.05) {
      // Approach is behind the backrest: walk around the chair's side first,
      // then through the front-of-cushion point before lowering onto the seat.
      const sideSign = relR >= 0 ? 1 : -1;
      const sidePoint = {
        x: seat.x + rightX * sideSign * sideR - fwdX * 0.12,
        z: seat.z + rightZ * sideSign * sideR - fwdZ * 0.12
      };
      return [sidePoint, frontPoint];
    }
    return [frontPoint];
  }

  /* Point at eased progress `u` along a seat glide's optional via points. */
  glidePathPoint(g, u) {
    const pts = [{ x: g.fromX, z: g.fromZ }];
    if (Array.isArray(g.via)) for (const p of g.via) if (p) pts.push(p);
    else if (g.via) pts.push(g.via);
    pts.push({ x: g.toX, z: g.toZ });
    if (pts.length <= 2) {
      return { x: pts[0].x + (pts[pts.length - 1].x - pts[0].x) * u, z: pts[0].z + (pts[pts.length - 1].z - pts[0].z) * u };
    }
    const lens = [];
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
      const l = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
      lens.push(l); total += l;
    }
    if (total < 1e-5) return { x: pts[0].x, z: pts[0].z };
    let left = Math.max(0, Math.min(1, u)) * total;
    for (let i = 0; i < lens.length; i++) {
      if (left <= lens[i] || i === lens.length - 1) {
        const k = lens[i] > 1e-5 ? Math.min(1, left / lens[i]) : 1;
        return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * k, z: pts[i].z + (pts[i + 1].z - pts[i].z) * k };
      }
      left -= lens[i];
    }
    const last = pts[pts.length - 1];
    return { x: last.x, z: last.z };
  }

  /* Pick a free seat near (x, z), keep this sitter's seat at least
     SEAT_SPACING from every other reserved anchor, and reserve it. A seat
     farther than maxDist from (x, z) is not this character's seat, and with
     avoidTask the desk task chairs are only used once no other seat is free. */
  reserveSeat(ch, x, z, maxDist = Infinity, avoidTask = false) {
    for (let pass = 0; pass < 2; pass++) {
      let best = null, bestD = Infinity;
      for (const s of this.seats) {
        if (pass === 0 && avoidTask && s.kind === 'deskTask') continue;
        if (pass === 1 && !avoidTask) break;
        if (s.reservedBy && s.reservedBy !== ch) continue;
        if (s.occupiedBy && s.occupiedBy !== ch) continue;
        let ok = true;
        for (const o of this.seats) {
          if (o === s || !o.reservedBy || o.reservedBy === ch) continue;
          if (Math.hypot(o.anchor.x - s.anchor.x, o.anchor.z - s.anchor.z) < SEAT_SPACING) { ok = false; break; }
        }
        const d = Math.hypot(s.x - x, s.z - z);
        if (ok && d <= maxDist && d < bestD) { bestD = d; best = s; }
      }
      if (best) {
        best.reservedBy = ch;
        ch.seat = best;
        ch.home = { x: best.approach.x, z: best.approach.z, ry: best.ry };
        this._seatSetup(ch, best);
        return best;
      }
      if (!avoidTask) break;
    }
    return null;
  }

  /* Put a body on its real seat. The Rocketbox clips lower Bip01 to their
     own seated pelvis height (`sitRoot`, measured from the clips), so the
     body is only lifted by the difference to this chair's surface; the
     desk seats play the seated-at-a-table clips. The authored rig keeps its
     thigh fold for a taller chair (see SEAT_VARIANTS). */
  _seatSetup(ch, seat) {
    const scale = ch.scale || 1;
    const rb = this.characters && this.characters.rb && this.characters.rb.ready ? this.characters.rb : null;
    if (rb) {
      const g = ch.clipSet || 'M';
      const root = (rb.sitRoot && (rb.sitRoot[g] || rb.sitRoot.M)) || 0.6;
      ch.sitSuffix = seat.kind === 'deskTask' ? 'Table' : '';
      // The pelvis target is the real cushion top from the registered chair
      // geometry, not an assumed seat height.
      const cushionTop = Number.isFinite(seat.y) ? seat.y : SEAT_POSE.refY;
      ch.seatLift = Math.max(-0.35, Math.min(0.35, cushionTop + SEAT_POSE.hipAboveSeat * scale - root * scale));
      ch.seatGeometry = seat.geometry || null;
      ch.seatReach = {
        hipTargetY: cushionTop + SEAT_POSE.hipAboveSeat * scale,
        frontEdge: (seat.geometry && seat.geometry.frontZ) || 0.28,
        backZ: (seat.geometry && seat.geometry.backZ) || -0.26
      };
      return;
    }
    const high = seat.y > SEAT_POSE.highY;
    ch.sitSuffix = high ? 'C' : '';
    const tilt = high ? SEAT_POSE.highTilt : SEAT_POSE.refTilt;
    ch.seatLift = SEAT_POSE.thighLen * scale * Math.sin(tilt);
  }

  _createChar(spec, identity, opts) {
    if (!this.characters) return null;
    const isPlayer = !!opts.isPlayer;
    const id = this.nextId++;
    const radius = isPlayer ? PHYS.player.radius : NPC_RADIUS;
    // Deterministic per-person variation (ticket ee59505c): clone the profile
    // first so height/build/proportions/hair/outfit/accessories vary per
    // character without touching the shared roster entry.
    let variation = null;
    if (isPlayer) {
      variation = variationFor(null, spec, id, this.variationUsed);
    } else {
      const baseProfile = spec.profile || profileForSpec(spec);
      if (baseProfile) {
        variation = variationFor(baseProfile, spec, id, this.variationUsed);
        const charProfile = Object.assign({}, baseProfile, { persona: variation.persona });
        spec = Object.assign({}, spec, {
          profile: charProfile, persona: charProfile.persona,
          height: charProfile.persona.height || spec.height || 1.78
        });
      }
    }
    const height = spec.height || 1.78;
    // Pick a starting navmesh point near the requested place for NPCs; the
    // player starts exactly where the room requests.
    let sx = opts.x ?? spec.x ?? 0, sz = opts.z ?? spec.z ?? 2.75;
    const home = this.nav.nearestPoint(spec.x ?? sx, spec.z ?? sz);
    const homeP = home.success ? home.point : { x: sx, z: sz };
    if (!isPlayer) {
      for (let attempt = 0; attempt < 6; attempt++) {
        const cand = this.nav.randomNear(homeP.x, homeP.z, 3.1);
        if (!cand.success) continue;
        const p = cand.randomPoint;
        const dHome = Math.hypot(p.x - homeP.x, p.z - homeP.z);
        if (dHome < 1.1 || dHome > 4.4) continue;
        if (!this._freeSpot(p.x, p.z, radius, opts.occ)) continue;
        sx = p.x; sz = p.z; break;
      }
      if (!this._freeSpot(sx, sz, radius, opts.occ)) { sx = homeP.x; sz = homeP.z; }
      if (opts.occ) opts.occ.push({ x: sx, z: sz, r: radius + 0.12 });
    }
    const char = this.characters.createCharacter(spec, identity, { shadow: opts.shadow, isPlayer });
    char.id = id; char.isPlayer = isPlayer; char.identity = identity;
    char.radius = radius; char.height = height;
    // The MetaHuman GLB cast scales each person from their own model height;
    // read the real group scale so seat lift / foot planting stay exact.
    char.scale = (char.group && char.group.scale && char.group.scale.y) || (height / ((this.characters && this.characters.baseHeight) || 1.873));
    char.x = sx; char.z = sz;
    char.yaw = (spec.ry || 0) + Math.PI;
    char.wantYaw = char.yaw;
    char.seat = null;
    char.partner = null;
    char.profile = isPlayer ? null : (spec.profile || profileForSpec(spec));
    char.employee = !isPlayer && !!char.profile && !char.profile.support;
    char.brain = !isPlayer && char.profile ? new NpcBrain(char.profile, char, { seed: hashSeedFor(char.profile.id + ':' + id + ':' + (spec.seed || 0)) }) : null;
    // Variation applied to what the cast produced from the cloned persona:
    // resting face / micro-expression and blink phase, voice profile, gait and
    // idle phases (read by LocomotionController and _applyIdlePosture).
    char.variation = variation;
    char.voice = voiceFor(char.profile, variation);
    if (char.face && variation) applyFaceVariation(char.face, variation);
    char.workplace = null;
    char.workstation = null;
    char.handTargets = { left: null, right: null };
    char.handReachError = { left: null, right: null };
    char.previousPosition = { x: sx, z: sz };
    char.previousYaw = char.yaw;
    char.previousBodyY = PHYS.groundOffset;
    char.consultRequest = null;
    char.serving = false;
    char.consultingWith = null;
    char.intent = null;
    char.place = null;
    char.home = { x: homeP.x, z: homeP.z, ry: (spec.ry || 0) + Math.PI };
    char.hold = false;
    char.speed = 0; char.vy = 0;
    char.goal = null; char.goalSince = 0;
    char.recovered = false; char.recoverCount = 0; char.stuckTime = 0;
    char.replanCount = 0;
    char.lastX = sx; char.lastZ = sz;
    char.lodDiv = 1; char.lodTick = id;
    char.aiDiv = 1;
    char.crowdTier = isPlayer ? 'near' : 'medium';
    char.crowdFace = 'full'; char.facialOn = true;
    char.crowdAnimation = true; char.crowdPhysics = true; char.crowdProxy = false;
    char.crowdPriority = isPlayer ? 1000 : 0; char.crowdForced = isPlayer;
    char.spawned = true; char.proxyActive = false;
    char._faceAccum = 0; char.lastBrainAt = 0;
    char.aiAccum = 0; char.animationAccum = 0;
    char.motionStats = { aiUpdates: 0, animationUpdates: 0 };
    char.footContacts = { L: null, R: null };
    char.previousFootSamples = { L: null, R: null };
    char.footMetrics = {
      contacts: 0, contactsBySide: { L: 0, R: 0 },
      slips: [], slipsBySide: { L: [], R: [] }, maxSlip: 0, releases: 0
    };
    char.pendingDialogue = null;
    char.dialogueLook = null;
    char.gazeTarget = { yaw: 0, pitch: 0, visible: false, target: null };
    char.gazeEye = { yaw: 0, pitch: 0 };
    char.gazeHead = { yaw: 0, pitch: 0 };
    char.gazeShoulder = 0;
    char.attention = { targetKey: null, kind: 'idle', lastSeen: -1, confidence: 0 };
    // Same-model colleagues standing next to each other should not share the
    // same idle stance: keep the deterministic hash when free, otherwise take
    // the first variant not already used by an earlier colleague on this GLB.
    const peers = this.list.filter(c => c.rbModel && c.rbModel === char.rbModel);
    let postureVariant = (id * 37 + (spec.seed || 1) * 13) % 3;
    if (peers.some(c => c.idlePostureVariant === postureVariant)) {
      const used = new Set(peers.map(c => c.idlePostureVariant));
      for (let k = 1; k <= 3; k++) {
        const cand = (postureVariant + k) % 3;
        if (!used.has(cand)) { postureVariant = cand; break; }
      }
    }
    char.idlePostureVariant = postureVariant;
    char.idlePostureWeight = 0.004 + postureVariant * 0.003;
    char.carryRadius = /tablet|clipboard|toolPouch|notebook|calculator/.test(String((char.persona && char.persona.accessories) || '').replace(/,/g, ' ')) ? 0.18 : 0;
    char.yieldInfo = { blocking: null, side: 0, action: 'clear', since: 0 };
    char.gaitIntent = 'Idle'; char.gaitTarget = null;
    char.taskElapsed = 0;
    char.lastTaskOutcome = null;
    char.grounded = true; char.collisions = 0;
    char.interaction = null;
    char.seesPlayer = false;
    char.anim = new LocomotionController(char);
    char.anim.play('Idle', 0);
    char.reaction = new ReactionPhysics(char);
    char.situation = null; char.situationBase = null; char._obstacleNoted = false;
    char.actor = this.physics.addCharacter(id, { x: sx, z: sz, radius, height });
    char.group.position.set(sx, 0, sz);
    char.group.rotation.y = char.yaw;
    if (this.npcRoot) this.npcRoot.add(char.group);
    else if (this.scene) this.scene.add(char.group);
    if (!isPlayer) {
      char.agent = this.crowd ? this.crowd.addAgent({ x: sx, y: 0, z: sz }, {
        radius: Math.max(0.3, radius), height: height, maxAcceleration: 5.0, maxSpeed: spec.speed || 1.3,
        collisionQueryRange: 1.3, pathOptimizationRange: 2.0, separationWeight: 1.0
      }) : null;
    }
    this.list.push(char);
    this.byId.set(id, char);
    return char;
  }

  _freeSpot(x, z, radius, occ) {
    if (!occ) return true;
    for (const o of occ) if (Math.hypot(o.x - x, o.z - z) < o.r + radius + 0.08) return false;
    return true;
  }

  _placeAgent(ch) {
    if (!ch.agent) return;
    ch.agent.teleport({ x: ch.x, y: 0, z: ch.z });
    // Re-request the current goal after placement: teleport clears the crowd
    // agent's target, and a character whose behaviour already chose a
    // destination must start walking at once instead of waiting for the stuck
    // detector to notice it never moved.
    if (ch.goal && !ch.hold) {
      ch.agent.maxSpeed = ch.goal.speed || 1.25;
      ch.agent.requestMoveTarget({ x: ch.goal.x, y: 0, z: ch.goal.z });
    }
  }

  clearLayout() {
    for (const ch of this.list) {
      if (ch.seat) { if (ch.seat.occupiedBy === ch) ch.seat.occupiedBy = null; if (ch.seat.reservedBy === ch) ch.seat.reservedBy = null; }
      if (ch.mixer) { try { ch.mixer.stopAllAction(); } catch (e) { /* noop */ } }
      if (ch.anim) ch.anim.dispose();
      if (this.characters && this.characters.disposeCharacter) this.characters.disposeCharacter(ch);
      if (ch.group && ch.group.parent) ch.group.parent.remove(ch.group);
      if (ch.actor) this.physics.removeCharacter(ch.actor);
      if (ch.agent && this.crowd) { try { this.crowd.removeAgent(ch.agent); } catch (e) { /* noop */ } }
      ch.brain = null; ch.profile = null; ch.workplace = null; ch.intent = null; ch.consultRequest = null;
    }
    if (this.crowdProxy) { try { this.crowdProxy.dispose(); } catch (e) { /* noop */ } this.crowdProxy = null; }
    this.variationUsed = new Set();
    this.list = []; this.byId.clear(); this.player = null;
    this.seats = []; this.seatById.clear(); this.workstations = [];
    this._clearInteractionLayer();
    if (this.events) this.events = new InteractionBus();
    this.brainAccum = 0;
    for (const o of this.obstacles) {
      if (o.mesh && o.mesh.parent) o.mesh.parent.remove(o.mesh);
      if (o.mesh) { try { o.mesh.geometry.dispose(); } catch (e) { /* noop */ } }
    }
    this.obstacles = [];
    this.crowd = null;
    this.nav.dispose();
    this.physics.clearEnvironment();
    if (this.npcRoot && this.npcRoot.parent) this.npcRoot.parent.remove(this.npcRoot);
    this.npcRoot = null;
    this.layoutReady = false;
    this.accum = 0;
    this._navDirty = false;
  }

  /* ---------------- player control ---------------- */
  setPlayerControl(ctrl) {
    this.input = ctrl;
  }

  teleportPlayer(x, z, yaw = 0) {
    const p = this.player; if (!p) return;
    if (p.pelvisOffset) { p.pelvisOffset.x = 0; p.pelvisOffset.y = 0; p.pelvisOffset.z = 0; }
    const n = this.nav.nearestPoint(x, z);
    let tx = n.success ? n.point.x : x, tz = n.success ? n.point.z : z;
    const free = this._resolveOverlap(p, tx, tz);
    p.x = free.x; p.z = free.z;
    p.yaw = yaw + Math.PI; p.wantYaw = p.yaw;
    p.vy = 0; p.speed = 0; p.goal = null; p.vx = 0; p.vz = 0;
    p.jumpState = null; p.jumpY = 0; p.crouched = false; p.prevSpeed = 0;
    if (p.actor) this.physics.teleportCharacter(p.actor, p.x, PHYS.groundOffset + 0.002, p.z);
    p.previousPosition = { x: p.x, z: p.z }; p.previousYaw = p.yaw;
    p.renderX = p.x; p.renderZ = p.z; p.renderYaw = p.yaw; p.renderY = 0;
    this._releaseFootContacts(p, 'teleport');
    if (p.group) { p.group.position.set(p.x, 0, p.z); p.group.rotation.y = p.yaw; }
    if (p.anim) { p.anim.play('Idle', 0); p.gait = 'Idle'; }
    p.seatGlide = null;
    p.warpStep = true;
    this.interpolationEpoch++;
  }

  playerState() {
    const p = this.player;
    if (!p) return { x: 0, y: 0, z: 2.75, yaw: 0, speed: 0, grounded: true, renderX: 0, renderZ: 2.75, renderYaw: 0 };
    return {
      x: p.x, y: 0, z: p.z, yaw: p.yaw - Math.PI, speed: p.speed, grounded: p.grounded,
      renderX: Number.isFinite(p.renderX) ? p.renderX : p.x,
      renderZ: Number.isFinite(p.renderZ) ? p.renderZ : p.z,
      renderYaw: (Number.isFinite(p.renderYaw) ? p.renderYaw : p.yaw) - Math.PI
    };
  }

  /* ---------------- behaviour helpers ---------------- */
  setAnim(ch, name, fade = 0.22) {
    if (!ch || !ch.anim) return;
    // A jump owns the three-part clip timeline (JumpStart → JumpAir → JumpLand);
    // behaviour requests wait until the body is back on the ground.
    if (ch.jumpState) return;
    // A fall / get-up owns the body: behaviours keep their intent, the clip
    // change waits until the body is back on its feet.
    if (ch.reaction && ch.reaction.blocksFootPlant()) return;
    // A smart-object interaction owns the one-shot clip while it plays; a
    // behaviour asking for a walk cancels it, any idle/work request waits.
    if (ch.smartInteraction) {
      if ((name === 'Walk' || name === 'Run') && (ch.speed || 0) > 0.25) this.cancelInteraction(ch, 'move');
      else return;
    }
    // Locomotion base states for NPCs are resolved once, after the physics
    // step, by the central gait controller (see _updateLocomotionClip). The
    // behaviour states intent here instead of racing the controller with a
    // second Walk/Idle writer. Held / stationary poses still play directly.
    if (!ch.isPlayer && (name === 'Walk' || name === 'Run' || name === 'Idle')) {
      if (ch.hold) { ch.gaitIntent = name; ch.anim.play(name, fade); return; }
      ch.gaitIntent = name;
      return;
    }
    if (!ch.isPlayer && LOCO_TRANSITIONS.includes(ch.anim.current) &&
        !ch.anim.finishedOneShot() && ['Walk', 'Run', 'Idle'].includes(name)) {
      ch.gaitTarget = name;
      return;
    }
    ch.anim.play(name, fade);
  }
  hold(ch) { if (!ch.hold) { ch.hold = true; ch.navReenter = null; if (ch.agent) ch.agent.resetMoveTarget(); } }
  /* In-room game dialogue: freeze the employee's autonomous state machine,
     hold the body, turn to face the visitor and play the listening/speaking
     pose. endDialogue re-enters the employee's own behaviour state. A body
     still inside Sit / StandUp finishes that safe movement first; beginDialogue
     then reports deferred:true and the runtime starts the conversation when the
     one-shot completes. */
  beginDialogue(ch, faceX, faceZ) {
    if (!ch) return null;
    if (ch.dialogueActive) return ch;
    if (ch.situation) {
      ch.pendingDialogue = { faceX, faceZ, requestedAt: this.time };
      return { deferred: true, reason: 'situation', state: ch.sm ? ch.sm.currentName : null, remaining: 1.2 };
    }
    if (ch.anim && ['Sit', 'StandUp'].includes(ch.anim.current) && ch.anim.busy()) {
      ch.pendingDialogue = { faceX, faceZ, requestedAt: this.time };
      return { deferred: true, state: ch.sm ? ch.sm.currentName : null, remaining: Math.max(0, (ch.anim.oneShotDuration || 0) - (ch.anim.oneShotTime || 0)) };
    }
    return this._enterDialogueNow(ch, faceX, faceZ);
  }
  _enterDialogueNow(ch, faceX, faceZ) {
    ch.pendingDialogue = null;
    ch.dialogueResume = {
      wasHeld: !!ch.hold, desiredYaw: ch.wantYaw,
      interaction: ch.interaction ? Object.assign({}, ch.interaction) : null,
      goal: ch.goal ? Object.assign({}, ch.goal) : null,
      state: ch.sm ? ch.sm.currentName : null,
      stateTime: ch.sm ? ch.sm.time : 0
    };
    ch.dialogueActive = true; ch.dialogueTalking = false; ch.talking = false;
    ch.dialogueLook = { x: faceX, z: faceZ };
    this.hold(ch);
    // A seated person keeps the pelvis locked to the chair: the dialogue camera
    // frames them from the front of the chair and the head/eyes follow the
    // visitor, instead of swivelling the body and feet on the cushion.
    const seated = !!(ch.seat && ch.anim && /^Sit/.test(ch.anim.current));
    ch.dialogueSeated = seated;
    if (!seated) this.faceYaw(ch, faceYawTo(ch.x, ch.z, faceX, faceZ) + Math.PI, true);
    // Keep the seated clip the person was already in: SitType and SitIdle have
    // different authored root orientations on the GLB rig, so switching a desk
    // worker to SitIdle would turn them ~90° away from the visitor.
    const prev = ch.anim ? ch.anim.current : null;
    ch.dialoguePrevAnim = prev;
    if (ch.smartInteraction) this.cancelInteraction(ch, 'dialogue', { keepAnim: true });
    if (ch.seat) {
      if (!prev || !/^Sit/.test(prev)) this.setAnim(ch, 'SitType', 0.25);
    } else if (!prev || !['Idle', 'Talk', 'Listen', 'Present', 'Interact'].includes(prev)) {
      this.setAnim(ch, 'Idle', 0.25);
    }
    ch.interaction = { kind: 'dialogue', x: ch.x, z: ch.z };
    return ch;
  }
  updateDialogue(ch, faceX, faceZ) {
    if (!ch || !ch.dialogueActive) return;
    ch.dialogueLook = { x: faceX, z: faceZ };
    if (!ch.dialogueSeated) this.faceYaw(ch, faceYawTo(ch.x, ch.z, faceX, faceZ) + Math.PI, false);
    const talking = !!ch.talking;
    if (talking !== !!ch.dialogueTalking) {
      ch.dialogueTalking = talking;
      if (!ch.seat) this.setAnim(ch, talking ? 'Talk' : 'Listen', 0.22);
      // Seated: keep the authored seated clip (orientation preserved); the
      // face rig animates the mouth from ch.talking.
    }
  }
  endDialogue(ch) {
    if (!ch) return;
    if (ch.pendingDialogue && !ch.dialogueActive) { ch.pendingDialogue = null; return; }
    ch.dialogueActive = false; ch.dialogueTalking = false; ch.talking = false;
    ch.dialogueLook = null;
    ch.dialogueSeated = false;
    const resume = ch.dialogueResume || {};
    ch.interaction = resume.interaction || null;
    if (resume.desiredYaw !== undefined) this.faceYaw(ch, resume.desiredYaw, false);
    if (ch.anim && ch.dialoguePrevAnim && ch.anim.current !== ch.dialoguePrevAnim) this.setAnim(ch, ch.dialoguePrevAnim, 0.18);
    ch.hold = !!resume.wasHeld;
    if (!ch.hold && ch.goal && ch.agent) {
      ch.agent.maxSpeed = ch.goal.speed || 1.25;
      ch.agent.requestMoveTarget({ x: ch.goal.x, y: 0, z: ch.goal.z });
    }
    // The FSM clock and its intent never left their suspended state; invoking
    // go(current, true) here would run exit/enter handlers and restart the task.
    ch.dialogueResume = null;
    ch.dialoguePrevAnim = null;
  }
  faceYaw(ch, yaw, instant = false) {
    if (instant) { ch.wantYaw = yaw; ch.yaw = yaw; if (ch.group) ch.group.rotation.y = yaw; }
    else ch.wantYaw = yaw;
  }
  /* A teleport never leaves two capsules overlapping: the moved character is
     nudged out of every other capsule, then kept inside the room bounds. */
  _resolveOverlap(ch, x, z) {
    let px = x, pz = z;
    for (let it = 0; it < 8; it++) {
      let moved = false;
      for (const o of this.list) {
        if (o === ch) continue;
        if (o.x === undefined) continue;
        const dx = px - o.x, dz = pz - o.z;
        const d = Math.hypot(dx, dz);
        const min = ch.radius + o.radius + 0.02;
        if (d < min) {
          const nx = d > 1e-4 ? dx / d : (it % 2 ? 1 : -1);
          const nz = d > 1e-4 ? dz / d : 0;
          px = o.x + nx * min; pz = o.z + nz * min;
          moved = true;
        }
      }
      if (!moved) break;
    }
    px = Math.max(PHYS.bounds.minX + ch.radius, Math.min(PHYS.bounds.maxX - ch.radius, px));
    pz = Math.max(PHYS.bounds.minZ + ch.radius, Math.min(PHYS.bounds.maxZ - ch.radius, pz));
    return { x: px, z: pz };
  }
  teleportChar(ch, x, z, snap = true) {
    if (ch.pelvisOffset) { ch.pelvisOffset.x = 0; ch.pelvisOffset.y = 0; ch.pelvisOffset.z = 0; }
    ch.detour = null;
    ch.navReenter = null;
    let tx = x, tz = z;
    if (snap) { const n = this.nav.nearestPoint(x, z); tx = n.success ? n.point.x : x; tz = n.success ? n.point.z : z; }
    const free = this._resolveOverlap(ch, tx, tz);
    ch.x = free.x; ch.z = free.z;
    ch.previousPosition = { x: ch.x, z: ch.z }; ch.previousYaw = ch.yaw;
    ch.renderX = ch.x; ch.renderZ = ch.z; ch.renderYaw = ch.yaw;
    this._releaseFootContacts(ch, 'teleport');
    if (ch.actor) this.physics.teleportCharacter(ch.actor, ch.x, PHYS.groundOffset + 0.002, ch.z);
    if (ch.group) { ch.group.position.set(ch.x, 0, ch.z); ch.group.rotation.y = ch.yaw; }
    if (ch.agent) { const ap = ch.agent.position(); if (Math.hypot(ap.x - ch.x, ap.z - ch.z) > 0.05) ch.agent.teleport({ x: ch.x, y: 0, z: ch.z }); }
    // The step that follows a teleport keeps the body where it was put: the
    // controller has not yet measured the floor under the new position.
    ch.warpStep = true;
  }
  /* A per-step glide: part of a move (sitting down / standing up), never a
     jump — the body is set to a point a few centimetres along an eased path,
     resting at the same height above the floor as every other step. */
  glideChar(ch, x, z) {
    ch.x = x; ch.z = z;
    ch.renderX = x; ch.renderZ = z;
    if (ch.actor) this.physics.teleportCharacter(ch.actor, x, PHYS.groundOffset + 0.002, z);
    if (ch.group) ch.group.position.set(x, 0, z);
    ch.warpStep = true;
  }

  /* ---------------- motion warping, NPC jumps, bullet time ----------------
     Motion warping (AAA "motion warp"): a short action re-aims the body along
     an eased path to an exact standing point instead of asking the navmesh and
     letting the residual error show. Used by the three-part NPC jump (which
     warps through the air onto its landing point) and available directly for
     hops aside and landing corrections. The capsule is placed on the path each
     fixed step (no teleport), the nav agent is re-seated at the end, and every
     warp is logged for QA. */
  warpChar(chOrId, opts = {}) {
    const ch = this._resolveInteractionChar(chOrId);
    if (!ch || !ch.anim || ch.spawned === false) return false;
    if (ch.seat && ch.seat.occupiedBy === ch) return false;
    if (ch.reaction && ch.reaction.active) return false;
    if (ch.jumpState) return false;
    const tx = +opts.x, tz = +opts.z;
    if (!Number.isFinite(tx) || !Number.isFinite(tz)) return false;
    const dx = tx - ch.x, dz = tz - ch.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.01) return false;
    const maxDist = Number.isFinite(opts.maxDist) ? Math.max(0, opts.maxDist) : 1.8;
    const k = dist > maxDist ? maxDist / dist : 1;
    const wantX = ch.x + dx * k, wantZ = ch.z + dz * k;
    const n = this.nav && this.nav.nearestPoint ? this.nav.nearestPoint(wantX, wantZ) : null;
    const ex = n && n.success ? n.point.x : wantX;
    const ez = n && n.success ? n.point.z : wantZ;
    const dur = Math.max(0.12, Number.isFinite(opts.duration) ? opts.duration : 0.45);
    if (ch.smartInteraction) this.cancelInteraction(ch, 'warp');
    ch.motionWarp = {
      x0: ch.x, z0: ch.z, x1: ex, z1: ez, t: 0, dur,
      yaw0: ch.yaw, yaw1: Number.isFinite(opts.yaw) ? opts.yaw : ch.yaw, reason: opts.reason || 'warp'
    };
    return true;
  }

  _advanceWarp(ch, h) {
    const w = ch.motionWarp;
    if (!w) return;
    w.t += h;
    const u = Math.max(0, Math.min(1, w.t / w.dur));
    const e = u * u * (3 - 2 * u);
    const x = w.x0 + (w.x1 - w.x0) * e;
    const z = w.z0 + (w.z1 - w.z0) * e;
    this.glideChar(ch, x, z);
    if (Math.abs(angleTo(w.yaw0, w.yaw1)) > 0.001) {
      const yaw = w.yaw0 + angleTo(w.yaw0, w.yaw1) * e;
      ch.yaw = yaw; ch.wantYaw = yaw;
      if (ch.group) ch.group.rotation.y = yaw;
    }
    ch.speed = 0; ch.pvx = 0; ch.pvz = 0;
    if (u >= 1) {
      ch.motionWarp = null;
      ch.lastWarp = { x: +ch.x.toFixed(3), z: +ch.z.toFixed(3), at: +this.time.toFixed(2), reason: w.reason };
      if (ch.agent) this._placeAgent(ch);
      this.warpLog.push({
        id: ++this.warpSeq, charId: ch.id, reason: w.reason, at: +this.time.toFixed(2),
        from: [+w.x0.toFixed(2), +w.z0.toFixed(2)], to: [+w.x1.toFixed(2), +w.z1.toFixed(2)], dur: w.dur
      });
      if (this.warpLog.length > 40) this.warpLog.shift();
    }
  }

  /* Three-part jump for any character: JumpStart (take-off) → JumpAir (bounded
     arc, with an optional motion warp onto a landing point) → JumpLand, then
     the body's own behaviour resumes on the ground. The player keeps its own
     input-driven jump in _movePlayer; this is the NPC/API path. */
  requestJump(chOrId, opts = {}) {
    const ch = this._resolveInteractionChar(chOrId);
    if (!ch || !ch.anim || ch.spawned === false) return false;
    if (ch.jumpState) return false;
    if (ch.reaction && ch.reaction.active) return false;
    if (ch.seat && ch.seat.occupiedBy === ch) return false;
    if (ch.smartInteraction) this.cancelInteraction(ch, 'jump');
    ch.jumpState = { t: 0 };
    ch.jumpY = 0;
    ch.crouched = false;
    ch.hold = false;
    ch.anim.play('JumpStart', 0.08);
    ch.gait = 'JumpStart'; ch.gaitTarget = null;
    if (opts.x !== undefined && opts.z !== undefined) {
      const tx = +opts.x, tz = +opts.z;
      if (Number.isFinite(tx) && Number.isFinite(tz)) {
        const dx = tx - ch.x, dz = tz - ch.z;
        const dist = Math.hypot(dx, dz);
        const maxDist = Number.isFinite(opts.maxDist) ? opts.maxDist : 1.6;
        if (dist > 0.05) {
          const k = dist > maxDist ? maxDist / dist : 1;
          const wx = ch.x + dx * k, wz = ch.z + dz * k;
          const n = this.nav && this.nav.nearestPoint ? this.nav.nearestPoint(wx, wz) : null;
          const ex = n && n.success ? n.point.x : wx;
          const ez = n && n.success ? n.point.z : wz;
          ch.motionWarp = {
            x0: ch.x, z0: ch.z, x1: ex, z1: ez,
            t: -JUMP_TAKEOFF, dur: JUMP_AIR,      // the horizontal travel starts at take-off
            yaw0: ch.yaw,
            yaw1: Math.abs(ex - ch.x) + Math.abs(ez - ch.z) > 0.05 ? Math.atan2(ex - ch.x, ez - ch.z) : ch.yaw,
            reason: 'jump'
          };
        }
      }
    }
    this.jumpLog.push({
      id: ++this.jumpSeq, charId: ch.id, at: +this.time.toFixed(2),
      to: ch.motionWarp ? [+ch.motionWarp.x1.toFixed(2), +ch.motionWarp.z1.toFixed(2)] : null
    });
    if (this.jumpLog.length > 40) this.jumpLog.shift();
    return true;
  }

  _stepJump(ch, h) {
    const js = ch.jumpState;
    if (!js) return;
    js.t += h;
    const t = js.t;
    const v0 = JUMP_G * JUMP_AIR / 2;
    if (t < JUMP_TAKEOFF) {
      ch.jumpY = 0;
    } else if (t < JUMP_TAKEOFF + JUMP_AIR) {
      const ta = t - JUMP_TAKEOFF;
      ch.jumpY = Math.max(0, v0 * ta - 0.5 * JUMP_G * ta * ta);
      if (ch.anim.current !== 'JumpAir') { ch.anim.play('JumpAir', 0.12); ch.gait = 'JumpAir'; }
    } else if (t < JUMP_TAKEOFF + JUMP_AIR + JUMP_LAND) {
      ch.jumpY = 0;
      if (ch.anim.current !== 'JumpLand') { ch.anim.play('JumpLand', 0.1); ch.gait = 'JumpLand'; }
    } else {
      ch.jumpY = 0; ch.jumpState = null;
      ch.lastJump = { at: +this.time.toFixed(2), x: +ch.x.toFixed(2), z: +ch.z.toFixed(2) };
      if (ch.anim && ch.anim.current !== 'Idle') { ch.anim.play('Idle', 0.18); ch.gait = 'Idle'; ch.gaitTarget = null; }
    }
  }

  /* Bullet time: scales the simulation clock (fixed steps, animation, physics,
     AI, crowds) for every character at once. 1 = real time. */
  setTimeScale(v) {
    const n = Number.isFinite(+v) ? +v : 1;
    this.timeScale = Math.max(0.05, Math.min(2, n));
    return this.timeScale;
  }

  /* Forward-vector audit for every body: a walking character must face where
     it moves (cosine between the velocity and its own forward axis (sin,cos)
     of yaw). Returns the worst alignment among moving bodies. */
  directionReport() {
    const rows = this.list.map((ch) => {
      const vx = ch.pvx || 0, vz = ch.pvz || 0;
      const sp = Math.hypot(vx, vz);
      const fx = Math.sin(ch.yaw || 0), fz = Math.cos(ch.yaw || 0);
      const dot = sp > 0.05 ? (vx * fx + vz * fz) / sp : 1;
      return { id: ch.id, isPlayer: !!ch.isPlayer, speed: +sp.toFixed(2), align: +dot.toFixed(3) };
    });
    const moving = rows.filter((r) => r.speed > 0.3);
    return {
      count: rows.length, moving: moving.length,
      worstAlign: moving.length ? +Math.min(...moving.map((r) => r.align)).toFixed(3) : 1,
      rows
    };
  }
  arrived(ch) {
    if (!ch.goal) return true;
    if (ch.detour) {
      const d = ch.detour;
      const dd = Math.hypot(d.x - ch.x, d.z - ch.z);
      if (dd <= Math.max(0.22, d.tol || ARRIVE_TOL)) {
        // Reached the recovery waypoint: resume the behaviour's real goal.
        ch.detour = null;
        ch.goal = { x: d.resume.x, z: d.resume.z, tol: d.resume.tol, speed: d.resume.speed };
        ch.stuckTime = 0; ch.lastX = ch.x; ch.lastZ = ch.z; ch.recovered = false;
        if (ch.agent) {
          ch.agent.maxSpeed = ch.goal.speed || 1.25;
          ch.agent.requestMoveTarget({ x: ch.goal.x, y: 0, z: ch.goal.z });
        }
      }
      return false;
    }
    return Math.hypot(ch.goal.x - ch.x, ch.goal.z - ch.z) <= (ch.goal.tol || ARRIVE_TOL);
  }
  requestGoal(ch, x, z, opts = {}) {
    if (!ch.agent) return { ok: false };
    const n = this.nav.nearestPoint(x, z);
    if (!n.success) return { ok: false };
    const gx = n.point.x, gz = n.point.z;
    const ap = ch.agent.position();
    if (Math.hypot(ap.x - ch.x, ap.z - ch.z) > 0.06) ch.agent.teleport({ x: ch.x, y: 0, z: ch.z });
    ch.hold = false;
    const tol = opts.tol ?? ARRIVE_TOL;
    const speed = opts.speed ?? 1.25;
    ch.goal = { x: gx, z: gz, tol, speed };
    ch.goalSince = this.time;
    ch.detour = null;
    ch.navReenter = null;
    // A fresh goal is a fresh attempt: the previous recovery flag and the
    // no-progress clock must not carry over, or the state machine loops.
    ch.recovered = false; ch.stuckTime = 0; ch.lastX = ch.x; ch.lastZ = ch.z;
    if (ch.agent) { ch.agent.maxSpeed = speed; ch.agent.requestMoveTarget({ x: gx, y: 0, z: gz }); }
    return { ok: true };
  }

  /* ---------------- dynamic obstacles ---------------- */
  /* A moving obstacle exists in both worlds: a Rapier dynamic body (physics
     collides with it and characters push it) and a TileCache box obstacle
     (paths are planned around it; only touched tiles are rebuilt). */
  addDynamicObstacle(x, z, hw, hd, h = 0.8, opts = {}) {
    if (!this.ready || !this.layoutReady) return null;
    const body = this.physics.addDynamicBox(x, z, hw, h / 2, hd, 0, opts);
    const nav = this.nav.addObstacle(x, z, hw, hd, 0);
    const mat = opts.material || new THREE.MeshStandardMaterial({ color: 0x8a6a45, roughness: 0.72, metalness: 0.05 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(hw * 2, h, hd * 2), mat);
    mesh.position.set(x, h / 2, z); mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.name = 'DynamicObstacle';
    if (this.npcRoot) this.npcRoot.add(mesh); else if (this.scene) this.scene.add(mesh);
    const entry = { body, bodyInfo: body, nav, navInfo: nav, mesh, x, z, ry: 0, hw, hd, h, dvx: 0, dvz: 0 };
    this.obstacles.push(entry);
    this._navDirty = !!nav;
    return entry;
  }

  setObstacleVelocity(entry, vx, vz) {
    if (!entry) return;
    // A driven obstacle keeps its commanded speed (a powered cart): physics
    // still stops it at walls, furniture and characters.
    entry.dvx = vx; entry.dvz = vz;
    entry.body.body.setLinvel({ x: vx, y: 0, z: vz }, true);
  }

  placeObstacle(entry, x, z, ry = 0) {
    if (!entry) return;
    const nx = Math.max(PHYS.bounds.minX + entry.hw + 0.02, Math.min(PHYS.bounds.maxX - entry.hw - 0.02, x));
    const nz = Math.max(PHYS.bounds.minZ + entry.hd + 0.02, Math.min(PHYS.bounds.maxZ - entry.hd - 0.02, z));
    this.physics.moveDynamicBox(entry.body, nx, nz, ry);
    entry.x = nx; entry.z = nz; entry.ry = ry;
    entry.dvx = 0; entry.dvz = 0;
    if (entry.nav) this.nav.moveObstacle(entry.nav, nx, nz, ry);
    if (entry.mesh) { entry.mesh.position.set(nx, entry.h / 2, nz); entry.mesh.rotation.y = ry; }
    this._navDirty = true;
    this._replanNear(nx, nz, 3.1);
  }

  removeDynamicObstacle(entry) {
    const i = this.obstacles.indexOf(entry);
    if (i < 0) return;
    this.obstacles.splice(i, 1);
    if (entry.nav) this.nav.removeObstacle(entry.nav);
    if (entry.body && entry.body.body) { try { this.physics.world.removeRigidBody(entry.body.body); } catch (e) { /* noop */ } }
    if (entry.mesh) { if (entry.mesh.parent) entry.mesh.parent.remove(entry.mesh); try { entry.mesh.geometry.dispose(); } catch (e) { /* noop */ } }
    this._navDirty = true;
  }

  /* After a tile change, any agent whose path may cross it asks for a path
     again (the crowd keeps its steering; only the target is re-requested). */
  _replanNear(x, z, radius) {
    let n = 0;
    for (const ch of this.list) {
      if (ch.isPlayer || !ch.agent || ch.hold || !ch.goal) continue;
      if (Math.hypot(ch.x - x, ch.z - z) > radius) continue;
      ch.agent.maxSpeed = ch.goal.speed;
      ch.agent.requestMoveTarget({ x: ch.goal.x, y: 0, z: ch.goal.z });
      ch.replanCount = (ch.replanCount || 0) + 1;
      n++;
    }
    this.replans += n;
    return n;
  }

  /* Per fixed step: a moved dynamic obstacle updates its tile obstacle and
     rebuilds only the tiles it touches (bounded passes), and nearby agents
     re-plan around it. Nothing rebuilds the full NavMesh per frame. */
  _updateDynamicObstacles(h) {
    if (!this.obstacles.length) return;
    for (const o of this.obstacles) {
      const t = o.body.body.translation();
      const r = o.body.body.rotation();
      const ry = 2 * Math.atan2(r.y, r.w);
      // A driven obstacle is re-commanded each step; friction and obstacles
      // (walls, furniture, characters) are resolved by Rapier.
      if (o.dvx || o.dvz) o.body.body.setLinvel({ x: o.dvx, y: 0, z: o.dvz }, true);
      const nx = Math.max(PHYS.bounds.minX + o.hw + 0.02, Math.min(PHYS.bounds.maxX - o.hw - 0.02, t.x));
      const nz = Math.max(PHYS.bounds.minZ + o.hd + 0.02, Math.min(PHYS.bounds.maxZ - o.hd - 0.02, t.z));
      if (Math.hypot(nx - o.x, nz - o.z) > 0.04 || Math.abs(angleTo(o.ry, ry)) > 0.06) {
        o.x = nx; o.z = nz; o.ry = ry;
        if (o.nav) this.nav.moveObstacle(o.nav, nx, nz, ry);
        if (o.mesh) { o.mesh.position.set(nx, o.h / 2, nz); o.mesh.rotation.y = ry; }
        this._navDirty = true;
        this._replanNear(nx, nz, 3.1);
      }
    }
    if (this._navDirty) {
      const u = this.nav.updateMesh(3);
      this.navUpdates += (u.updates || 0);
      if (u.upToDate) this._navDirty = false;
    }
  }

  /* ---------------- fixed step ---------------- */
  setViewContext(ctx) {
    if (!ctx) { this.viewContext = null; return; }
    const dx = (ctx.tx ?? ctx.x) - ctx.x, dz = (ctx.tz ?? ctx.z) - ctx.z;
    const len = Math.hypot(dx, dz) || 1;
    this.viewContext = {
      x: ctx.x, y: ctx.y || 1.4, z: ctx.z,
      fx: dx / len, fz: dz / len,
      fov: ctx.fov || 45, aspect: ctx.aspect || 1.6,
      width: ctx.width || 0, height: ctx.height || 0
    };
  }

  /* Pull an orbit/dialogue camera in front of any static box or wall between
     its look target and desired position. Slab test in the box's own frame, in
     3D, so an overhead camera can still clear furniture that stops the floor. */
  cameraClearance(target, desired) {
    if (!target || !desired || !this.physics || !this.physics.statics) return desired;
    const ox = target.x, oy = target.y, oz = target.z;
    const dx = desired.x - ox, dy = desired.y - oy, dz = desired.z - oz;
    const full = Math.hypot(dx, dy, dz);
    if (full < 0.05) return desired;
    let nearest = 1;
    const pad = 0.22;
    for (const c of this.physics.statics) {
      if (!c || c.tag === 'floor') continue;
      const tag = c.tag || '';
      // The character's own seat/desk collider is not a camera occluder at
      // shoulder distance; only boxes that truly lie on the ray count.
      const s = Math.sin(c.ry || 0), co = Math.cos(c.ry || 0);
      const toLocal = (x, y, z) => {
        const rx = x - c.x, rz = z - c.z;
        return { x: rx * co - rz * s, y: y - c.y, z: rx * s + rz * co };
      };
      const a = toLocal(ox, oy, oz), b = toLocal(desired.x, desired.y, desired.z);
      const vx = b.x - a.x, vy = b.y - a.y, vz = b.z - a.z;
      const hw = c.hw + pad, hh = c.hh + pad, hd = c.hd + pad;
      let lo = 0, hi = 1;
      let hit = true;
      for (const [p, v, extent] of [[a.x, vx, hw], [a.y, vy, hh], [a.z, vz, hd]]) {
        if (Math.abs(v) < 1e-7) { if (Math.abs(p) > extent) { hit = false; break; } continue; }
        let t0 = (-extent - p) / v, t1 = (extent - p) / v;
        if (t0 > t1) { const q = t0; t0 = t1; t1 = q; }
        lo = Math.max(lo, t0); hi = Math.min(hi, t1);
        if (lo > hi) { hit = false; break; }
      }
      if (hit && lo > 0.02 && lo < nearest) {
        // Ignore the box the look target is already inside (the sitter on a
        // chair inside its broad collider): it does not block the view.
        if (lo > 0.12) nearest = lo;
      }
    }
    if (nearest >= 1) return desired;
    const t = Math.max(0.16, Math.min(1, nearest - 0.06 / full));
    return {
      x: ox + dx * t, y: oy + dy * t, z: oz + dz * t,
      clipped: true, fraction: t
    };
  }

  update(dt, rawFrameDt = dt) {
    if (!this.ready || !this.layoutReady) return;
    if (this.motionDebug.paused && !this._motionStepping) {
      this._syncVisuals();
      return;
    }
    // Bullet time scales the simulation clock only: fixed steps, animation,
    // physics, AI and crowds slow down, the render loop stays at real time.
    const scaled = dt * (this.timeScale || 1);
    this._advanceFrame(scaled, rawFrameDt, true);
  }

  _advanceFrame(dt, rawFrameDt, record) {
    const frameDt = Math.max(0, Number.isFinite(dt) ? dt : 0);
    this.accum += frameDt;
    const h = PHYS.fixedDt;
    let steps = 0;
    while (this.accum + 1e-9 >= h && steps < PHYS.maxSubSteps) {
      this.accum -= h;
      steps++;
      this._fixedStep(h);
    }
    this.lastFrameSteps = steps;
    if (record && !this.motionCaptureReplay) this.motionDiagnostics.recordFrame(rawFrameDt || frameDt, this.time, steps, this.accum, this.input, frameDt);
    this._flushPresentation(false);
    this._syncVisuals();
    if (this.motionDiagnostics.capture) for (const ch of this.list) {
      if (ch.group) ch.group.updateMatrixWorld(true);
      this.motionDiagnostics.recordPose(this.time, ch);
    }
    return steps;
  }

  _flushPresentation(force = false) {
    const perfAnim0 = perfNow();
    const h = PHYS.fixedDt;
    const budget = this.crowdBudget || crowdBudget(this.profile ? this.profile.id : 'low');
    const cap = Math.max(1, budget.maxAnimationUpdates || 16);
    const due = [];
    for (const ch of this.list) {
      if (ch.spawned === false) continue;
      if (!ch.anim || !(ch.animationAccum > 0)) continue;
      const interval = h * Math.max(1, ch.lodDiv || 1);
      if (!force && (ch.lodDiv || 1) > 1 && ch.animationAccum + 1e-9 < interval) continue;
      due.push(ch);
    }
    if (due.length > cap) due.sort((a, b) => (b.crowdPriority || 0) - (a.crowdPriority || 0) || a.id - b.id);
    let used = 0;
    for (const ch of due) {
      if (!force && used >= cap) break;   // animation budget: nearer / on-screen bodies first
      used++;
      const elapsed = ch.animationAccum;
      ch.animationAccum = 0;
      let left = elapsed;
      // Bound one presentation call so a pause or very long frame cannot inject
      // a huge dt into blinks, gaze easing or typing; logical time is preserved.
      while (left > 1e-6) {
        const step = Math.min(0.25, left);
        this._updateCharacterPresentation(ch, step);
        left -= step;
      }
      this.crowdStats.animationUpdates++;
    }
    if (due.length > used) this.crowdStats.animationSkipped += due.length - used;
    this._perfPush('anim', perfNow() - perfAnim0);
  }

  _updateCharacterPresentation(ch, dt) {
    if (!ch || !ch.anim || !(dt > 0)) return;
    const farTier = ch.crowdAnimation === false;
    if (!farTier) {
      ch.anim.update(dt);
      if (ch.motionStats) ch.motionStats.animationUpdates++;
    }
    // Reaction physics (ticket 8f63c4a9): additive hit / stumble / fall
    // offsets over the animated pose. Runs before gaze, hand IK and typing so
    // those layers re-solve on top of the displaced torso and arms instead of
    // fighting the springs; the legs stay with the foot plant (mask.legs = 0)
    // except while a fall owns the body. Far tier skips it (reactions force near).
    if (!farTier && ch.crowdPhysics !== false && ch.reaction) {
      const driven = ch.seat
        ? { torso: 0.8, head: 1, arms: 0.5, legs: 0, props: 1 }
        : { torso: 1, head: 1, arms: 1, legs: 0, props: 1 };
      ch.reaction.step(dt, driven);
    }
    if (!ch.isPlayer) {
      // Far tier keeps the attention state (gaze target) current without
      // rotating the frozen pose; the bones belong to the proxy silhouette.
      this._applyGaze(ch, dt, !farTier);
      if (!farTier) this._applyDeskTyping(ch, dt);
    }
    if (!farTier) this._updateSmartInteraction(ch, dt);
    if (ch.face) {
      if (ch.crowdFace === 'low') {
        // Far tier facial at ~15 Hz: blinks, gaze morphs and emotions stay alive
        // without paying the per-frame morph write.
        ch._faceAccum = (ch._faceAccum || 0) + dt;
        if (ch._faceAccum >= 0.066) {
          const tf = perfNow();
          ch.face.update(ch._faceAccum, ch);
          this._perfPush('facial', perfNow() - tf);
          ch._faceAccum = 0; this.crowdStats.facialUpdates++;
        }
      } else {
        const tf = perfNow();
        ch.face.update(dt, ch);
        this._perfPush('facial', perfNow() - tf);
        this.crowdStats.facialUpdates++;
      }
    }
    if (!farTier) this._applyIdlePosture(ch, dt);
    if (ch.group) ch.group.updateMatrixWorld(true);
  }

  _motionLayoutSignature() {
    return JSON.stringify({
      chars: this.list.map(ch => [ch.id, ch.role, ch.spec && ch.spec.activity, ch.profile && ch.profile.id, +ch.home.x.toFixed(2), +ch.home.z.toFixed(2)]),
      seats: this.seats.map(s => [s.id, s.kind, +s.x.toFixed(2), +s.z.toFixed(2), +s.y.toFixed(2), +s.ry.toFixed(2)]),
      workstations: this.workstations.map(w => [w.id, +w.x.toFixed(2), +w.z.toFixed(2), w.keyboard ? [w.keyboard.left, w.keyboard.right, w.keyboard.center] : null, w.mouse])
    });
  }

  startMotionCapture(opts = {}) {
    const focus = opts.characterId !== undefined ? this.byId.get(+opts.characterId) : null;
    const focusCharId = focus ? focus.id : (this.motionDebug.characterId || (this.list.find(ch => !ch.isPlayer) || this.player || {}).id);
    const initial = this.list.map(ch => {
      const body = ch.actor ? this.physics.position(ch.actor) : { y: 0 };
      const action = ch.anim && ch.anim.current ? ch.anim.clip(ch.anim.current) : null;
      const brain = ch.brain;
      const ap = ch.agent ? ch.agent.position() : null;
      return {
        id: ch.id, x: ch.x, z: ch.z, y: body.y, yaw: ch.yaw, wantYaw: ch.wantYaw,
        agentPos: ap ? { x: ap.x, z: ap.z } : null,
        speed: ch.speed || 0, vx: ch.vx || 0, vz: ch.vz || 0,
        recovered: !!ch.recovered, recoverCount: ch.recoverCount || 0, stuckTime: ch.stuckTime || 0, warpStep: !!ch.warpStep,
        aiAccum: ch.aiAccum || 0, animationAccum: ch.animationAccum || 0, slowTime: ch.slowTime || 0,
        patrolIndex: ch.patrolIndex || 0, patrolDir: ch.patrolDir || 0,
        state: ch.sm ? ch.sm.currentName : 'player', stateTime: ch.sm ? ch.sm.time : 0,
        anim: ch.anim ? ch.anim.current : null, animTime: action ? action.time : 0,
        animTimeScale: action && action.getEffectiveTimeScale ? action.getEffectiveTimeScale() : 1,
        oneShotTime: ch.anim ? ch.anim.oneShotTime || 0 : 0, gait: ch.gait || null, gaitTarget: ch.gaitTarget || null,
        locoBlend: ch.anim && ch.anim.blendInfo ? ch.anim.blendInfo() : null,
        crouched: !!ch.crouched, jumpY: +(ch.jumpY || 0).toFixed(3),
        goal: ch.goal ? Object.assign({}, ch.goal) : null, held: !!ch.hold,
        detour: ch.detour ? Object.assign({}, ch.detour, ch.detour.resume ? { resume: Object.assign({}, ch.detour.resume) } : {}) : null,
        yieldInfo: ch.yieldInfo ? Object.assign({}, ch.yieldInfo) : null,
        seat: ch.seat ? ch.seat.id : null, responding: !!ch.responding, consultingWith: ch.consultingWith || null,
        dialogueActive: !!ch.dialogueActive, seatGlide: ch.seatGlide ? Object.assign({}, ch.seatGlide) : null,
        pendingIntent: ch.pendingIntent ? Object.assign({}, ch.pendingIntent) : null,
        workAnim: ch.workAnim || null, workLabel: ch.workLabel || null, sessionSeconds: ch.sessionSeconds || 0,
        workCycles: ch.workCycles || 0, leaveNext: !!ch.leaveNext, replanned: !!ch.replanned, seatTaken: !!ch.seatTaken,
        walkStart: ch.walkStart || 0, returnStart: ch.returnStart || 0,
        pauseSeconds: ch.pauseSeconds || 0, performStart: ch.performStart || 0, performSeconds: ch.performSeconds || 0,
        place: ch.place ? {
          kind: ch.place.kind, point: ch.place.point ? Object.assign({}, ch.place.point) : null,
          face: ch.place.face, department: ch.place.department,
          hostId: ch.place.host ? ch.place.host.id : null
        } : null,
        interaction: ch.interaction ? Object.assign({}, ch.interaction) : null,
        intent: ch.intent ? Object.assign({}, ch.intent) : null,
        brain: brain ? {
          rngState: brain.rng && brain.rng.getState ? brain.rng.getState() : null,
          needs: Object.assign({}, brain.needs), currentTask: brain.currentTask ? Object.assign({}, brain.currentTask) : null,
          intent: brain.intent ? Object.assign({}, brain.intent) : null,
          interruptedIntent: brain.interruptedIntent ? Object.assign({}, brain.interruptedIntent) : null,
          workingAt: !!brain.workingAt, tasksDone: brain.tasksDone, taskIndex: brain.taskIndex,
          intentSerial: brain.intentSerial, decisions: brain.decisions,
          lastConsultAt: brain.lastConsultAt, lastVisitAt: brain.lastVisitAt,
          finishedIntentSerials: Array.from(brain.finishedIntentSerials || []),
          memory: brain.memory.map(item => Object.assign({}, item)), cooldowns: Object.assign({}, brain.cooldowns),
          performance: Object.assign({}, brain.performance)
        } : null
      };
    });
    const seats = this.seats.map(s => ({ id: s.id, occupiedBy: s.occupiedBy ? s.occupiedBy.id : null, reservedBy: s.reservedBy ? s.reservedBy.id : null }));
    const bus = this.events;
    const interactions = bus ? {
      serial: bus.serial, completed: bus.completed,
      log: JSON.parse(JSON.stringify(bus.log)), timeline: JSON.parse(JSON.stringify(bus.timeline || [])),
      dedupe: Array.from(bus.dedupe || []),
      open: Array.from(bus.open.entries()).map(([hostId, req]) => [hostId, JSON.parse(JSON.stringify(req))])
    } : null;
    return this.motionDiagnostics.start({
      label: opts.label, seed: opts.seed,
      scenario: opts.scenario || null, camera: opts.camera || (this.viewContext ? {
        x: +this.viewContext.x.toFixed(2), y: +this.viewContext.y.toFixed(2), z: +this.viewContext.z.toFixed(2),
        tx: +(this.viewContext.x + this.viewContext.fx * 4).toFixed(2),
        tz: +(this.viewContext.z + this.viewContext.fz * 4).toFixed(2),
        fov: this.viewContext.fov, aspect: this.viewContext.aspect
      } : null),
      identityId: this.identityId, deptId: this.deptId, layoutSignature: this._motionLayoutSignature(), simulationTime: this.time,
      stepIndex: this.stepIndex, fixedSteps: this.fixedSteps, brainAccum: this.brainAccum, accum: this.accum,
      initialInput: Object.assign({}, this.input), focusCharId, initial, seats, interactions
    });
  }

  stopMotionCapture() { return this.motionDiagnostics.stop(); }

  setMotionDebug(opts = {}) {
    this.motionDebug.enabled = opts.enabled === undefined ? this.motionDebug.enabled : !!opts.enabled;
    if (opts.paused !== undefined) this.motionDebug.paused = !!opts.paused;
    if (opts.step !== undefined) this.motionDebug.step = !!opts.step;
    if (opts.characterId !== undefined) {
      const ch = this.byId.get(+opts.characterId);
      this.motionDebug.characterId = ch ? ch.id : null;
    }
    if (this.motionDebug.enabled && !this.motionDebug.characterId) {
      const ch = this.list.find(c => !c.isPlayer) || this.player;
      this.motionDebug.characterId = ch ? ch.id : null;
    }
    return Object.assign({}, this.motionDebug);
  }

  /* Pause/resume the live fixed clock and advance exactly one fixed step while
     paused. Used by frame-by-frame motion review and by QA. */
  setMotionPaused(paused) {
    this.motionDebug.paused = !!paused;
    if (paused) this.resetInterpolationHistory();
    return this.motionDebug.paused;
  }

  stepMotionDebug(count = 1) {
    if (!this.ready || !this.layoutReady) return null;
    const n = Math.max(1, Math.min(600, Math.round(Number(count) || 1)));
    this._motionStepping = true;
    try {
      for (let i = 0; i < n; i++) this._fixedStep(PHYS.fixedDt);
      this._flushPresentation(true);
      this._syncVisuals(false);
      if (this.motionDiagnostics.capture) for (const ch of this.list) this.motionDiagnostics.recordPose(this.time, ch);
    } finally {
      this._motionStepping = false;
    }
    return { steps: n, time: +this.time.toFixed(4), snapshot: this.snapshot() };
  }

  resetInterpolationHistory() {
    this.accum = 0;
    this.interpolationEpoch++;
    for (const ch of this.list) {
      ch.previousPosition = { x: ch.x, z: ch.z };
      ch.previousYaw = ch.yaw;
      if (ch.actor) ch.previousBodyY = this.physics.position(ch.actor).y;
      ch.previousFootSamples = { L: null, R: null };
      if (ch.pelvisOffset) { ch.pelvisOffset.x = 0; ch.pelvisOffset.y = 0; ch.pelvisOffset.z = 0; }
      this._releaseFootContacts(ch);
    }
    this._syncVisuals(false);
    return this.interpolationEpoch;
  }

  /* -------- rendered-frame replay (frame-accurate review) -------- */
  startMotionReplay(trace, opts = {}) {
    const source = trace || this.motionDiagnostics.snapshot();
    if (!source || !Array.isArray(source.frames) || !source.frames.length) return { ok: false, reason: 'capture-has-no-frames' };
    if (source.scene && (source.scene.identityId !== this.identityId || source.scene.deptId !== this.deptId)) return { ok: false, reason: 'capture-scene-mismatch' };
    if (source.layoutSignature && source.layoutSignature !== this._motionLayoutSignature()) return { ok: false, reason: 'capture-layout-mismatch' };
    if (this.list.some(ch => ch.dialogueActive)) return { ok: false, reason: 'dialogue-active' };
    if (!this._restoreMotionInitial(source.initial, source.simulationTime, source.seats, source.interactions, source)) return { ok: false, reason: 'capture-layout-mismatch' };
    this.motionReplay = { source, index: 0, paused: opts.paused !== false, startedAt: this.time, liveInput: Object.assign({}, this.input) };
    this.input = Object.assign({}, source.initialInput || { f: 0, s: 0, sprint: false, canMove: false, yaw: 0 }, source.frames[0].input || {});
    this.motionCaptureReplay = true;
    this._syncVisuals(false);
    return {
      ok: true, frames: source.frames.length, index: 0,
      state: this.motionReplayInfo()
    };
  }

  stepMotionReplay(count = 1) {
    const rep = this.motionReplay;
    if (!rep) return { ok: false, reason: 'no-replay' };
    const n = Math.max(1, Math.min(600, Math.round(Number(count) || 1)));
    let lastFrame = null;
    for (let i = 0; i < n && rep.index < rep.source.frames.length; i++) {
      const frame = rep.source.frames[rep.index];
      if (frame.input) this.input = Object.assign({}, frame.input);
      // Replay the frame dt that actually advanced the simulation; rawDtMs is
      // the uncapped clock kept for diagnostics (a 150 ms stall may have been
      // clamped to 50 ms when it was captured).
      const dt = Math.max(0, Number(frame.dtMs ?? frame.rawDtMs) || 0) / 1000;
      this._advanceFrame(Math.min(1, dt), Math.max(0, Number(frame.rawDtMs) || 0) / 1000, false);
      lastFrame = frame;
      rep.index++;
    }
    const info = this.motionReplayInfo();
    info.frame = lastFrame && this.motionDiagnostics.inspectFrame(rep.index - 1, rep.source);
    info.snapshot = this.snapshot();
    return info;
  }

  stopMotionReplay() {
    if (!this.motionReplay) return false;
    this.input = Object.assign({}, this.motionReplay.liveInput || this.input);
    this.motionReplay = null;
    this.motionCaptureReplay = false;
    this._syncVisuals(false);
    return true;
  }

  motionReplayInfo() {
    const rep = this.motionReplay;
    if (!rep) return { active: false };
    const total = rep.source.frames.length;
    return {
      active: true, paused: rep.paused, index: rep.index, total,
      done: rep.index >= total,
      time: +this.time.toFixed(4),
      frame: rep.index > 0 ? this.motionDiagnostics.inspectFrame(Math.min(total - 1, rep.index - 1), rep.source) : null
    };
  }

  inspectMotionFrame(index, trace) {
    return this.motionDiagnostics.inspectFrame(index, trace);
  }

  footMetric() {
    const percentile = (arr) => {
      if (!arr.length) return null;
      const sorted = arr.slice().sort((a, b) => a - b);
      return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * 0.95))];
    };
    const samples = this.footSlipSamples.slice().sort((a, b) => a - b);
    const p95 = samples.length ? samples[Math.min(samples.length - 1, Math.floor((samples.length - 1) * 0.95))] : null;
    let contacts = 0, releases = 0, maxSlip = 0;
    const sides = {
      L: { contacts: 0, samples: [], p95Slip: null, maxSlip: 0 },
      R: { contacts: 0, samples: [], p95Slip: null, maxSlip: 0 }
    };
    const sets = {};
    for (const ch of this.list) {
      if (!ch.footMetrics) continue;
      contacts += ch.footMetrics.contacts || 0;
      releases += ch.footMetrics.releases || 0;
      maxSlip = Math.max(maxSlip, ch.footMetrics.maxSlip || 0);
      for (const s of ['L', 'R']) {
        const side = ch.footMetrics.slipsBySide && ch.footMetrics.slipsBySide[s] ? ch.footMetrics.slipsBySide[s] : [];
        sides[s].contacts += (ch.footMetrics.contactsBySide && ch.footMetrics.contactsBySide[s]) || 0;
        for (const v of side) sides[s].samples.push(v);
        if (side.length) sides[s].maxSlip = Math.max(sides[s].maxSlip, ...side);
      }
      const setKey = ch.clipSet || 'unknown';
      if (!sets[setKey]) sets[setKey] = { contacts: 0, L: 0, R: 0, samples: [], p95Slip: null, maxSlip: 0 };
      const set = sets[setKey];
      set.contacts += ch.footMetrics.contacts || 0;
      set.L += (ch.footMetrics.contactsBySide && ch.footMetrics.contactsBySide.L) || 0;
      set.R += (ch.footMetrics.contactsBySide && ch.footMetrics.contactsBySide.R) || 0;
      for (const v of ch.footMetrics.slips || []) set.samples.push(v);
      set.maxSlip = Math.max(set.maxSlip, ch.footMetrics.maxSlip || 0);
    }
    for (const s of ['L', 'R']) {
      const p = percentile(sides[s].samples);
      sides[s].p95Slip = p === null ? null : +p.toFixed(4);
      sides[s].maxSlip = +sides[s].maxSlip.toFixed(4);
      sides[s].samples = sides[s].samples.length;
    }
    for (const key of Object.keys(sets)) {
      const set = sets[key];
      const p = percentile(set.samples);
      set.p95Slip = p === null ? null : +p.toFixed(4);
      set.maxSlip = +set.maxSlip.toFixed(4);
      set.samples = set.samples.length;
    }
    return {
      contacts, releases, samples: samples.length,
      p95Slip: p95 === null ? null : +p95.toFixed(4),
      maxSlip: +maxSlip.toFixed(4),
      sides, sets
    };
  }

  _restoreMotionInitial(initial, simulationTime = 0, seatState = [], interactionState = null, clock = {}) {
    if (!Array.isArray(initial) || initial.length !== this.list.length || !Array.isArray(seatState) || seatState.length !== this.seats.length) return false;
    for (const saved of initial) {
      const ch = this.byId.get(saved.id);
      if (!ch || (saved.seat !== (ch.seat ? ch.seat.id : null))) return false;
    }
    for (const saved of seatState) {
      const seat = this.seatById.get(saved.id);
      if (!seat) return false;
      seat.occupiedBy = saved.occupiedBy ? this.byId.get(saved.occupiedBy) || null : null;
      seat.reservedBy = saved.reservedBy ? this.byId.get(saved.reservedBy) || null : null;
    }
    for (const saved of initial) {
      const ch = this.byId.get(saved.id);
      ch.x = saved.x; ch.z = saved.z;
      ch.previousPosition = { x: saved.x, z: saved.z };
      ch.previousYaw = saved.yaw;
      ch.renderX = saved.x; ch.renderZ = saved.z; ch.renderYaw = saved.yaw; ch.renderY = 0;
      ch.pelvisOffset = { x: 0, y: 0, z: 0 };
      ch.rootCorrection = null;
      if (ch.group) ch.group.position.set(ch.x, 0, ch.z);
      ch.yaw = saved.yaw; ch.wantYaw = Number.isFinite(saved.wantYaw) ? saved.wantYaw : saved.yaw; ch.hold = saved.held;
      ch.vx = saved.vx || 0; ch.vz = saved.vz || 0; ch.speed = saved.speed || 0;
      ch.gait = saved.gait; ch.gaitTarget = saved.gaitTarget;
      ch.recovered = !!saved.recovered; ch.recoverCount = saved.recoverCount || 0; ch.stuckTime = saved.stuckTime || 0; ch.warpStep = !!saved.warpStep;
      ch.aiAccum = saved.aiAccum || 0; ch.animationAccum = saved.animationAccum || 0; ch.slowTime = saved.slowTime || 0;
      ch.patrolIndex = saved.patrolIndex || 0; ch.patrolDir = saved.patrolDir || 0;
      ch.lastX = saved.x; ch.lastZ = saved.z;
      if (ch.group) ch.group.rotation.y = ch.yaw;
      ch.goal = saved.goal ? Object.assign({}, saved.goal) : null;
      ch.detour = saved.detour ? Object.assign({}, saved.detour, saved.detour.resume ? { resume: Object.assign({}, saved.detour.resume) } : {}) : null;
      ch.yieldInfo = saved.yieldInfo ? Object.assign({}, saved.yieldInfo) : null;
      ch.navReenter = null;
      ch.intent = saved.intent ? Object.assign({}, saved.intent) : null;
      ch.pendingIntent = saved.pendingIntent ? Object.assign({}, saved.pendingIntent) : null;
      ch.workAnim = saved.workAnim; ch.workLabel = saved.workLabel;
      ch.sessionSeconds = saved.sessionSeconds; ch.workCycles = saved.workCycles || 0; ch.leaveNext = !!saved.leaveNext;
      ch.replanned = !!saved.replanned; ch.seatTaken = !!saved.seatTaken;
      ch.walkStart = saved.walkStart || 0; ch.returnStart = saved.returnStart || 0;
      ch.pauseSeconds = saved.pauseSeconds; ch.performStart = saved.performStart; ch.performSeconds = saved.performSeconds;
      ch.seatGlide = saved.seatGlide ? Object.assign({}, saved.seatGlide) : null;
      ch.responding = !!saved.responding; ch.consultingWith = saved.consultingWith || null;
      ch.dialogueActive = !!saved.dialogueActive;
      ch.pendingDialogue = null; ch.dialogueLook = null; ch.dialogueResume = null;
      ch.gazeTarget = { yaw: 0, pitch: 0, visible: false, target: null };
      ch.gazeEye = { yaw: 0, pitch: 0 }; ch.gazeHead = { yaw: 0, pitch: 0 }; ch.gazeShoulder = 0;
      ch.attention = { targetKey: null, kind: 'idle', lastSeen: -1, confidence: 0 };
      ch.footContacts = { L: null, R: null };
      ch.rootCorrection = null;
      ch.interaction = saved.interaction ? Object.assign({}, saved.interaction) : null;
      ch.place = saved.place ? Object.assign({}, saved.place, {
        point: saved.place.point ? Object.assign({}, saved.place.point) : null,
        host: saved.place.hostId ? this.byId.get(saved.place.hostId) || null : null
      }) : null;
      if (ch.actor) this.physics.teleportCharacter(ch.actor, ch.x, saved.y, ch.z);
      if (ch.agent) {
        const ap = saved.agentPos;
        const ax = ap && Number.isFinite(ap.x) ? ap.x : ch.x;
        const az = ap && Number.isFinite(ap.z) ? ap.z : ch.z;
        ch.agent.teleport({ x: ax, y: 0, z: az });
        if (ch.goal) { ch.agent.maxSpeed = ch.goal.speed || 1.25; ch.agent.requestMoveTarget({ x: ch.goal.x, y: 0, z: ch.goal.z }); }
        else ch.agent.resetMoveTarget();
      }
      if (ch.sm && ch.sm.states[saved.state]) {
        ch.sm.currentName = saved.state; ch.sm.current = ch.sm.states[saved.state]; ch.sm.time = saved.stateTime || 0;
      }
      if (ch.anim && saved.anim) {
        if (ch.anim.current !== saved.anim) ch.anim.play(saved.anim, 0);
        const action = ch.anim.clip(saved.anim);
        if (action) { action.time = saved.animTime || 0; action.setEffectiveTimeScale(saved.animTimeScale || 1); }
        ch.anim.oneShotTime = saved.oneShotTime || 0; ch.anim.speed = saved.speed || 0;
      }
      if (ch.brain && saved.brain) {
        const b = saved.brain;
        if (b.rngState !== null && ch.brain.rng && ch.brain.rng.setState) ch.brain.rng.setState(b.rngState);
        ch.brain.needs = Object.assign({}, b.needs);
        ch.brain.currentTask = b.currentTask ? Object.assign({}, b.currentTask) : null;
        ch.brain.intent = b.intent ? Object.assign({}, b.intent) : null;
        ch.brain.interruptedIntent = b.interruptedIntent ? Object.assign({}, b.interruptedIntent) : null;
        ch.brain.workingAt = b.workingAt; ch.brain.tasksDone = b.tasksDone; ch.brain.taskIndex = b.taskIndex;
        ch.brain.intentSerial = b.intentSerial; ch.brain.decisions = b.decisions;
        ch.brain.lastConsultAt = b.lastConsultAt; ch.brain.lastVisitAt = b.lastVisitAt;
        ch.brain.finishedIntentSerials = new Set(b.finishedIntentSerials || []);
        ch.brain.memory = b.memory.map(item => Object.assign({}, item));
        ch.brain.cooldowns = Object.assign({}, b.cooldowns);
        ch.brain.performance = Object.assign({}, b.performance);
      }
    }
    this.events = new InteractionBus();
    for (const ch of this.list) { ch.consultRequest = null; if (ch.brain) ch.brain.serving = null; }
    if (interactionState) {
      this.events.serial = interactionState.serial || 1;
      this.events.completed = interactionState.completed || 0;
      this.events.log = JSON.parse(JSON.stringify(interactionState.log || []));
      this.events.timeline = JSON.parse(JSON.stringify(interactionState.timeline || []));
      this.events.dedupe = new Set(interactionState.dedupe || []);
      for (const [hostId, savedReq] of interactionState.open || []) {
        const req = JSON.parse(JSON.stringify(savedReq));
        this.events.open.set(hostId, req);
        const host = this.byId.get(hostId);
        if (host) { host.consultRequest = req; if (host.responding && host.brain) host.brain.serving = req; }
      }
    }
    this.time = Number.isFinite(simulationTime) ? simulationTime : 0;
    this.stepIndex = Number.isFinite(clock.stepIndex) ? clock.stepIndex : 0;
    this.fixedSteps = Number.isFinite(clock.fixedSteps) ? clock.fixedSteps : 0;
    this.brainAccum = Number.isFinite(clock.brainAccum) ? clock.brainAccum : 0;
    this.accum = Number.isFinite(clock.accum) ? clock.accum : 0; this._syncVisuals(false);
    return true;
  }

  replayMotionCapture(trace) {
    const source = trace || this.motionDiagnostics.snapshot();
    if (!source) return { ok: false, reason: 'capture-has-no-replay-commands' };
    if (source.scene && (source.scene.identityId !== this.identityId || source.scene.deptId !== this.deptId)) return { ok: false, reason: 'capture-scene-mismatch' };
    if (source.layoutSignature && source.layoutSignature !== this._motionLayoutSignature()) return { ok: false, reason: 'capture-layout-mismatch' };
    if (this.obstacles.length) return { ok: false, reason: 'dynamic-obstacles-not-captured' };
    if (this.list.some(ch => ch.dialogueActive) || (source.initial || []).some(ch => ch.dialogueActive)) return { ok: false, reason: 'dialogue-active' };
    if ((!Array.isArray(source.commands) || !source.commands.length) && Array.isArray(source.frames) && source.frames.length) {
      // A capture taken from rendered frames (no explicit simulate call) is
      // replayed synchronously using the saved raw deltas and inputs.
      if (!this._restoreMotionInitial(source.initial, source.simulationTime, source.seats, source.interactions, source)) return { ok: false, reason: 'capture-layout-mismatch' };
      const liveFrameInput = Object.assign({}, this.input);
      this.motionCaptureReplay = true;
      try {
        for (const frame of source.frames) {
          if (frame.input) this.input = Object.assign({}, frame.input);
          const dt = Math.max(0, Number(frame.dtMs ?? frame.rawDtMs) || 0) / 1000;
          this._advanceFrame(Math.min(1, dt), Math.max(0, Number(frame.rawDtMs) || 0) / 1000, false);
        }
      } finally {
        this.motionCaptureReplay = false;
        this.input = liveFrameInput;
      }
      this._syncVisuals(false);
      return { ok: true, frames: source.frames.length, snapshot: this.snapshot() };
    }
    if (!Array.isArray(source.commands) || !source.commands.length) return { ok: false, reason: 'capture-has-no-replay-commands' };
    if (!this._restoreMotionInitial(source.initial, source.simulationTime, source.seats, source.interactions, source)) {
      return { ok: false, reason: 'capture-layout-mismatch' };
    }
    const liveInput = Object.assign({}, this.input);
    this.input = Object.assign({}, source.initialInput || { f: 0, s: 0, sprint: false, canMove: false, yaw: 0 });
    this.motionCaptureReplay = true;
    try {
      for (const command of source.commands) {
        if (command.input) this.setPlayerControl(command.input);
        this.simulate(command.seconds, { input: command.input || undefined });
      }
    } finally {
      this.motionCaptureReplay = false;
      this.input = liveInput;
    }
    return { ok: true, commands: source.commands.length, snapshot: this.snapshot() };
  }

  /* Seated typing uses the workstation's authored world targets. The additive
     finger motion remains procedural, but only after the real keyboard exists;
     a desk with no input device does not pretend to be typing in the air. */
  _applyDeskTyping(ch, dt) {
    const B = ch.bones;
    const workstation = ch.workstation;
    const keyboard = workstation && workstation.keyboard;
    const seatedWork = !!(ch.seat && keyboard && ch.anim && ch.anim.current === 'SitType' && !ch.dialogueActive && !ch.talking);
    ch.typing = seatedWork;
    ch.handTargets = ch.handTargets || { left: null, right: null };
    if (!seatedWork || !B) {
      ch.handTargets.left = null; ch.handTargets.right = null;
      if (ch.handReachError) { ch.handReachError.left = null; ch.handReachError.right = null; }
      ch.fingertipError = null;
      return;
    }
    const handR = B.Bip01_R_Hand, handL = B.Bip01_L_Hand;
    const foreR = B.Bip01_R_Forearm || B.Bip01_R_ForeArm, foreL = B.Bip01_L_Forearm || B.Bip01_L_ForeArm;
    const upperR = B.Bip01_R_UpperArm, upperL = B.Bip01_L_UpperArm;
    if (!handR && !handL) return;
    if (!ch._typeFingers) {
      const list = [];
      const act = ch.anim && ch.anim.clip ? ch.anim.clip('SitType') : null;
      const clip = act && act.getClip ? act.getClip() : null;
      const animated = new Set();
      if (clip) for (const tr of clip.tracks) { const dot = tr.name.lastIndexOf('.'); if (dot > 0) animated.add(tr.name.slice(0, dot)); }
      for (const name of Object.keys(B)) if (/^Bip01_[LR]_Finger/.test(name) && animated.has(name)) list.push(B[name]);
      ch._typeFingers = list.slice(0, 24);
    }
    if (!ch._fingerTips) {
      ch._fingerTips = { L: [], R: [] };
      for (const side of ['L', 'R']) {
        const distal = [], all = [];
        for (const name of Object.keys(B)) {
          if (!new RegExp('^Bip01_' + side + '_Finger').test(name)) continue;
          all.push(B[name]);
          if (/Finger\d2$/.test(name)) distal.push(B[name]);
        }
        ch._fingerTips[side] = distal.length ? distal : all.slice(-5);
      }
    }
    ch._typePhase = (ch._typePhase || 0) + dt;
    const t = ch._typePhase;
    const seed = (ch.seed || 1) * 0.73;
    const burst = 0.35 + 0.65 * Math.pow(Math.max(0, Math.sin(t * 0.85 + seed)), 0.6);
    const amp = 0.085 * burst;
    const right = _handAxis.set(Math.cos(ch.yaw), 0, -Math.sin(ch.yaw));
    const fwd = _handAxis2.set(Math.sin(ch.yaw), 0, Math.cos(ch.yaw));
    const useMouse = !!workstation.mouse && (((t + (ch.seed || 1) * 0.7) % 11) > 8.7);
    const center = keyboard.center || keyboard.left || keyboard.right;
    const rightX = Math.cos(ch.yaw), rightZ = -Math.sin(ch.yaw);
    const lateral = (p) => (p.x - center.x) * rightX + (p.z - center.z) * rightZ;
    const leftIsDeskLeft = lateral(keyboard.left || center) < lateral(keyboard.right || center);
    const leftKey = leftIsDeskLeft ? (keyboard.left || center) : (keyboard.right || center);
    const rightKey = leftIsDeskLeft ? (keyboard.right || center) : (keyboard.left || center);
    const mouseIsRight = workstation.mouse ? lateral(workstation.mouse) >= 0 : true;
    const moveTarget = (name, src, dx, dz) => {
      if (!src) { ch.handTargets[name] = null; return null; }
      let out = ch.handTargets[name];
      if (!out) out = ch.handTargets[name] = { x: 0, y: 0, z: 0 };
      // The target is the wrist, not the fingertip: hold it a few centimetres
      // above and behind the real key / mouse centre along the body's forward
      // axis and lateral-right vector, so the fingers land on the surface
      // instead of driving the hand through the desk.
      const fwdX = Math.sin(ch.yaw || 0), fwdZ = Math.cos(ch.yaw || 0);
      out.x = src.x - fwdX * 0.045 + rightX * dx;
      out.y = src.y + 0.034;
      out.z = src.z - fwdZ * 0.045 + rightZ * dz;
      return out;
    };
    const leftSource = useMouse && !mouseIsRight ? workstation.mouse : leftKey;
    const rightSource = useMouse && mouseIsRight ? workstation.mouse : rightKey;
    const leftTarget = moveTarget('left', leftSource, Math.sin(t * 2.1 + seed) * 0.018, Math.cos(t * 1.7 + seed) * 0.012);
    const rightTarget = moveTarget('right', rightSource, Math.sin(t * 2.3 + seed + 0.8) * 0.018, Math.cos(t * 1.9 + seed + 0.5) * 0.012);
    let leftReach = leftTarget ? this._applyArmTarget(ch, 'L', leftTarget) : null;
    let rightReach = rightTarget ? this._applyArmTarget(ch, 'R', rightTarget) : null;
    // If either wrist is beyond arm's length, lean the upper spine a little
    // toward it (never move the pelvis or stretch the arm) and re-solve.
    const leanChain = [B.Bip01_Spine, B.Bip01_Spine1, B.Bip01_Spine2].filter(Boolean);
    if (leanChain.length && ((leftReach && !leftReach.reached) || (rightReach && !rightReach.reached))) {
      const rightWorld = _footAxis.set(Math.cos(ch.yaw || 0), 0, -Math.sin(ch.yaw || 0));
      for (let pass = 0; pass < 3; pass++) {
        if (!((leftReach && !leftReach.reached) || (rightReach && !rightReach.reached))) break;
        const deficit = Math.max(
          leftReach && !leftReach.reached && Number.isFinite(leftReach.error) ? leftReach.error : 0,
          rightReach && !rightReach.reached && Number.isFinite(rightReach.error) ? rightReach.error : 0
        );
        // Distribute a bounded forward lean across the spine chain: the upper
        // torso (and shoulders) move toward the desk while the pelvis stays on
        // the cushion. Each pass re-checks real reach before leaning further.
        const inc = Math.max(0.08, Math.min(0.34, (deficit + 0.025) / 0.45));
        for (const bone of leanChain) rotateBoneWorld(bone, rightWorld, inc / leanChain.length);
        ch.group.updateMatrixWorld(true);
        if (leftTarget) leftReach = this._applyArmTarget(ch, 'L', leftTarget);
        if (rightTarget) rightReach = this._applyArmTarget(ch, 'R', rightTarget);
      }
    }
    // Close the loop on the actual fingertip, not just the wrist: shift the
    // wrist target by the residual fingertip-to-key vector and re-solve, so the
    // measured contact error is the real fingertip distance (bounded above the
    // desk so the wrist never passes through the worktop).
    const nearestTip = (side, source) => {
      const tips = ch._fingerTips[side];
      if (!tips || !tips.length || !source) return { bone: null, dist: Infinity };
      let best = null, bestD = Infinity;
      for (const bone of tips) {
        bone.getWorldPosition(_carryV);
        const d = Math.hypot(source.x - _carryV.x, source.y - _carryV.y, source.z - _carryV.z);
        if (d < bestD) { bestD = d; best = bone; }
      }
      if (best) best.getWorldPosition(_carryV);
      return { bone: best, dist: bestD, pos: { x: _carryV.x, y: _carryV.y, z: _carryV.z } };
    };
    const refineTip = (side, target, source, reach0) => {
      if (!ch._fingerTips[side] || !ch._fingerTips[side].length || !target || !source) return;
      // Only refine a hand that is already near its desk input; an unreachable
      // target (e.g. a body still walking to the desk) must not run away.
      if (!reach0 || !Number.isFinite(reach0.error) || reach0.error > 0.25) return;
      const deskY = Number.isFinite(workstation.deskTopY) ? workstation.deskTopY : 0;
      let cur = nearestTip(side, source);
      if (cur.dist <= 0.003) return;
      let best = { x: target.x, y: target.y, z: target.z, err: cur.dist };
      for (let k = 0; k < 10; k++) {
        const ex = source.x - cur.pos.x, ey = source.y - cur.pos.y, ez = source.z - cur.pos.z;
        const k2 = Math.min(0.5, 0.04 / Math.max(0.0001, cur.dist));
        target.x += ex * k2; target.z += ez * k2;
        target.y = Math.max(deskY + 0.022, Math.min(deskY + 0.15, target.y + ey * k2));
        this._applyArmTarget(ch, side, target);
        cur = nearestTip(side, source);
        if (cur.dist < best.err - 0.0004) {
          best = { x: target.x, y: target.y, z: target.z, err: cur.dist };
          if (cur.dist <= 0.003) break;
        } else {
          target.x = best.x; target.y = best.y; target.z = best.z;
          this._applyArmTarget(ch, side, target);
          break;
        }
      }
    };
    // Aim the hand at the real key/mouse: the authored SitType wrist can keep
    // the fingers horizontal or sideways on some rigs, where moving the wrist
    // alone can never bring a fingertip onto the keys. Rotate the hand bone
    // toward the target (bounded), then re-solve the arm; the wrist itself is
    // still kept above the worktop.
    const aimHand = (side, source) => {
      const hand = B['Bip01_' + side + '_Hand'];
      const tips = ch._fingerTips && ch._fingerTips[side];
      if (!hand || !source || !tips || !tips.length) return;
      let bestTip = null, bestD = Infinity;
      for (const t of tips) {
        t.getWorldPosition(_tipA);
        const d = Math.hypot(source.x - _tipA.x, source.y - _tipA.y, source.z - _tipA.z);
        if (d < bestD) { bestD = d; bestTip = t; }
      }
      if (!bestTip) return;
      bestTip.getWorldPosition(_tipA);
      hand.getWorldPosition(_tipB);
      _tipC.set(source.x - _tipB.x, source.y - _tipB.y, source.z - _tipB.z);
      _tipA.sub(_tipB);
      if (_tipA.lengthSq() < 1e-8 || _tipC.lengthSq() < 1e-8) return;
      _tipA.normalize(); _tipC.normalize();
      const ang = Math.acos(Math.max(-1, Math.min(1, _tipA.dot(_tipC))));
      if (ang < 0.05) return;
      _tipAxis.crossVectors(_tipA, _tipC);
      if (_tipAxis.lengthSq() < 1e-8) return;
      _tipAxis.normalize();
      rotateBoneWorld(hand, _tipAxis, Math.min(ang * 0.9, 1.05));
      ch.group.updateMatrixWorld(true);
    };
    const leanToward = (deficit) => {
      if (!leanChain.length || !(deficit > 0.004)) return false;
      const inc = Math.max(0.035, Math.min(0.22, (deficit + 0.006) / 0.22));
      const rightWorld = _footAxis.set(Math.cos(ch.yaw || 0), 0, -Math.sin(ch.yaw || 0));
      for (const bone of leanChain) rotateBoneWorld(bone, rightWorld, inc / leanChain.length);
      ch.group.updateMatrixWorld(true);
      return true;
    };
    refineTip('L', leftTarget, leftSource, leftReach);
    refineTip('R', rightTarget, rightSource, rightReach);
    if (leftTarget) leftReach = this._applyArmTarget(ch, 'L', leftTarget);
    if (rightTarget) rightReach = this._applyArmTarget(ch, 'R', rightTarget);
    // Close the last few millimetres: aim the hand, lean the torso only if the
    // wrist still cannot reach, and re-run the fingertip refinement.
    for (let pass = 0; pass < 6; pass++) {
      aimHand('L', leftSource);
      aimHand('R', rightSource);
      if (leftTarget) leftReach = this._applyArmTarget(ch, 'L', leftTarget);
      if (rightTarget) rightReach = this._applyArmTarget(ch, 'R', rightTarget);
      const defL = leftReach && !leftReach.reached && Number.isFinite(leftReach.error) ? leftReach.error : 0;
      const defR = rightReach && !rightReach.reached && Number.isFinite(rightReach.error) ? rightReach.error : 0;
      if (leanToward(Math.max(defL, defR))) {
        if (leftTarget) leftReach = this._applyArmTarget(ch, 'L', leftTarget);
        if (rightTarget) rightReach = this._applyArmTarget(ch, 'R', rightTarget);
      }
      refineTip('L', leftTarget, leftSource, leftReach);
      refineTip('R', rightTarget, rightSource, rightReach);
      if (leftTarget) leftReach = this._applyArmTarget(ch, 'L', leftTarget);
      if (rightTarget) rightReach = this._applyArmTarget(ch, 'R', rightTarget);
      const errL = leftReach && Number.isFinite(leftReach.error) ? leftReach.error : 0;
      const errR = rightReach && Number.isFinite(rightReach.error) ? rightReach.error : 0;
      const tipL = leftSource ? nearestTip('L', leftSource).dist : 0;
      const tipR = rightSource ? nearestTip('R', rightSource).dist : 0;
      if (errL <= 0.02 && errR <= 0.02 && tipL <= 0.012 && tipR <= 0.012) break;
    }
    ch.handReachError.left = leftReach && Number.isFinite(leftReach.error) ? leftReach.error : null;
    ch.handReachError.right = rightReach && Number.isFinite(rightReach.error) ? rightReach.error : null;
    // Fingertip contact diagnostics: the nearest distal finger tip on each hand
    // against the key/mouse surface point (one finger pressing the key).
    const pR = rightSource || rightTarget, pL = leftSource || leftTarget;
    if (pR) {
      const d = nearestTip('R', pR).dist;
      ch.fingertipError = ch.fingertipError || { left: null, right: null };
      ch.fingertipError.right = Number.isFinite(d) ? +d.toFixed(4) : null;
    }
    if (pL) {
      const d = nearestTip('L', pL).dist;
      ch.fingertipError = ch.fingertipError || { left: null, right: null };
      ch.fingertipError.left = Number.isFinite(d) ? +d.toFixed(4) : null;
    }
    const tapR = (Math.sin(t * 21 + seed) * 0.7 + Math.sin(t * 33.0 + seed * 1.9) * 0.3) * amp;
    const tapL = (Math.sin(t * 21 + seed + Math.PI * 0.86) * 0.7 + Math.sin(t * 31.0 + seed + 0.6) * 0.3) * amp;
    if (handR) { rotateBoneWorld(handR, right, tapR * 0.8); rotateBoneWorld(handR, fwd, Math.sin(t * 17 + seed) * amp * 0.35); }
    if (handL) { rotateBoneWorld(handL, right, tapL * 0.8); rotateBoneWorld(handL, fwd, Math.sin(t * 17 + seed + 1.7) * amp * 0.35); }
    if (foreR) rotateBoneWorld(foreR, right, tapR * 0.28);
    if (foreL) rotateBoneWorld(foreL, right, tapL * 0.28);
    if (upperR) rotateBoneWorld(upperR, right, tapR * 0.07);
    if (upperL) rotateBoneWorld(upperL, right, tapL * 0.07);
    for (let i = 0; i < ch._typeFingers.length; i++) {
      const f = ch._typeFingers[i];
      const tap = Math.sin(t * 24 + seed + i * 0.9) * (0.55 + 0.45 * Math.sin(t * 6 + i)) * amp * 0.55;
      rotateBoneWorld(f, right, tap);
    }
  }

  _applyArmTarget(ch, side, target, weight = 1) {
    const B = ch.bones || {};
    const root = B['Bip01_' + side + '_UpperArm'];
    const forearm = B['Bip01_' + side + '_Forearm'] || B['Bip01_' + side + '_ForeArm'];
    const hand = B['Bip01_' + side + '_Hand'];
    if (!root || !forearm || !hand) return null;
    root.updateWorldMatrix(true, true);
    root.getWorldPosition(_armRootP); forearm.getWorldPosition(_armMidP); hand.getWorldPosition(_armEndP);
    const reach = _armRootP.distanceTo(_armMidP) + _armMidP.distanceTo(_armEndP);
    const distance = _armRootP.distanceTo(_armTarget.set(target.x, target.y, target.z));
    const error = solveTwoBoneTarget(root, forearm, hand, target, weight);
    return { error, reached: Number.isFinite(error) && error <= 0.025 && distance <= reach + 0.12, reach, distance };
  }

  /* =========================================================
     SMART-OBJECT INTERACTION LAYER (ticket 740f7efd)
     Anchors (door handles, seat approach/exit, wall leans, pickup props),
     derived one-shot clips, two-bone hand IK to the real anchors, body
     alignment, measured contact error and the idle-NPC planner.
     ========================================================= */

  _clearInteractionLayer() {
    for (const pr of this.interactionProps ? this.interactionProps.values() : []) {
      if (pr.mesh) {
        if (pr.mesh.parent) pr.mesh.parent.remove(pr.mesh);
        try { if (pr.mesh.geometry) pr.mesh.geometry.dispose(); } catch (e) { /* noop */ }
      }
    }
    if (this.interactionRoot) {
      if (this.interactionRoot.parent) this.interactionRoot.parent.remove(this.interactionRoot);
      this.interactionRoot.traverse((o) => { try { if (o.geometry) o.geometry.dispose(); } catch (e) { /* noop */ } });
    }
    for (const m of this._interactionMats || []) { try { if (m && m.dispose) m.dispose(); } catch (e) { /* noop */ } }
    this._interactionMats = null;
    this.interactionRoot = null;
    this.interactionDoors = new Map();
    this.interactionProps = new Map();
    this.interactionAnchors = [];
    this.interactionLog = [];
    if (this.interactionPlanner) {
      this.interactionPlanner.accum = 0;
      this.interactionPlanner.nextAt = this.time + 4;
      this.interactionPlanner.cursor = 0;
    }
  }

  _anchorCounts() {
    const counts = {};
    for (const a of this.interactionAnchors || []) counts[a.kind] = (counts[a.kind] || 0) + 1;
    return counts;
  }

  _refreshDoorHandle(door) {
    const a = door.handleAnchor;
    if (!a) return;
    const c = Math.cos(door.angle), s = Math.sin(door.angle);
    a.x = door.hingeX + door.handleLocalX * c + door.handleLocalZ * s;
    a.z = door.hingeZ - door.handleLocalX * s + door.handleLocalZ * c;
    a.y = door.handleLocalY;
  }

  _buildInteractionLayer(cfg) {
    this._clearInteractionLayer();
    if (!this.parent) return;
    const root = new THREE.Group();
    root.name = 'InteractionObjects';
    this.parent.add(root);
    this.interactionRoot = root;
    const wood = new THREE.MeshStandardMaterial({ color: 0x5b4530, roughness: 0.55, metalness: 0.08 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x9db4c6, roughness: 0.18, metalness: 0.55, transparent: true, opacity: 0.5 });
    const brass = new THREE.MeshStandardMaterial({ color: 0xb08d57, roughness: 0.35, metalness: 0.8 });
    const leather = new THREE.MeshStandardMaterial({ color: 0x3a4a5a, roughness: 0.5, metalness: 0.1 });
    this._interactionMats = [wood, glassMat, brass, leather];

    // ---- doors: Startup World overview room doorways, or the vestibule
    // entrance doors (focus layouts build a single pod around the origin, so
    // the building doorways only exist in the startupworld 'all' layout)
    const doorSpecs = [];
    if (this.identityId === 'startupworld' && this.deptId === 'all') {
      const rooms = STARTUP_ROOMS.filter((r) => this.deptId === 'all' || r.id === this.deptId);
      for (const r of rooms) {
        const corridorSide = r.side === 'north' ? 1 : -1;
        const width = r.door.width;
        const hingeX = r.door.x - width / 2, hingeZ = r.door.z;
        const handleLocalX = width - 0.12;
        const standX = r.door.x + width / 2 - 0.12;
        const standZ = r.door.z + corridorSide * 0.44;
        doorSpecs.push({
          id: 'room:' + r.id, label: r.id, kind: 'room', hingeX, hingeZ, dir: 1, width, height: 2.25,
          openAngle: r.side === 'north' ? 1.35 : -1.35, handleLocalX, handleLocalZ: 0.05 * corridorSide,
          standX, standZ, standYaw: Math.atan2(0, 0.05 * corridorSide - corridorSide * 0.44)
        });
      }
    } else {
      doorSpecs.push({
        id: 'entrance:L', label: 'entrance left', kind: 'entrance', hingeX: -1.31, hingeZ: 8.38, dir: 1, width: 1.28, height: 2.95,
        openAngle: 1.35, handleLocalX: 1.16, handleLocalZ: -0.05,
        standX: -0.35, standZ: 7.94, standYaw: 0
      });
      doorSpecs.push({
        id: 'entrance:R', label: 'entrance right', kind: 'entrance', hingeX: 1.31, hingeZ: 8.38, dir: -1, width: 1.28, height: 2.95,
        openAngle: -1.35, handleLocalX: -1.16, handleLocalZ: -0.05,
        standX: 0.35, standZ: 7.94, standYaw: 0
      });
    }
    for (const sp of doorSpecs) {
      const pivot = new THREE.Group();
      pivot.position.set(sp.hingeX, 0, sp.hingeZ);
      pivot.rotation.y = sp.openAngle;
      root.add(pivot);
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(sp.width, sp.height, 0.045), sp.kind === 'entrance' ? glassMat : wood);
      leaf.position.set(sp.dir * sp.width / 2, sp.height / 2, 0);
      leaf.castShadow = true; leaf.receiveShadow = true;
      pivot.add(leaf);
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.19, 0.06), brass);
      handle.position.set(sp.handleLocalX, 1.03, sp.handleLocalZ);
      handle.castShadow = true;
      pivot.add(handle);
      const handleAnchor = {
        id: 'door:' + sp.id + ':handle', kind: 'doorHandle', doorId: sp.id,
        x: 0, y: 1.03, z: 0, standX: sp.standX, standZ: sp.standZ, standYaw: sp.standYaw
      };
      // Put the stance on the real navmesh where possible and face the closed
      // handle, so the hand IK target is reachable from a walkable spot.
      const navStand = this.nav.nearestPoint(sp.standX, sp.standZ);
      if (navStand.success && Math.hypot(navStand.point.x - sp.standX, navStand.point.z - sp.standZ) < 0.6) {
        handleAnchor.standX = navStand.point.x;
        handleAnchor.standZ = navStand.point.z;
      }
      handleAnchor.standYaw = Math.atan2(sp.hingeX + sp.handleLocalX - handleAnchor.standX, sp.hingeZ + sp.handleLocalZ - handleAnchor.standZ);
      const door = {
        id: sp.id, kind: sp.kind, label: sp.label, hingeX: sp.hingeX, hingeZ: sp.hingeZ, dir: sp.dir,
        width: sp.width, height: sp.height, openAngle: sp.openAngle, angle: sp.openAngle, targetAngle: sp.openAngle,
        open: true, handleLocalX: sp.handleLocalX, handleLocalZ: sp.handleLocalZ, handleLocalY: 1.03,
        pivot, leaf, handle, handleAnchor
      };
      this._refreshDoorHandle(door);
      this.interactionDoors.set(door.id, door);
      this.interactionAnchors.push(handleAnchor);
    }

    // ---- seat approach / exit anchors (registered next to the real seat data)
    for (const s of this.seats) {
      for (const which of ['approach', 'exit']) {
        const pt = s[which];
        if (!pt) continue;
        this.interactionAnchors.push({
          id: 'seat:' + s.id + ':' + which, kind: which === 'approach' ? 'seatApproach' : 'seatExit',
          seatId: s.id, x: pt.x, y: (s.y || 0) + 0.45, z: pt.z,
          standX: pt.x, standZ: pt.z,
          standYaw: Math.atan2(s.x - pt.x, s.z - pt.z)
        });
      }
    }

    // ---- wall lean anchors derived from the real navmesh near the room walls
    const wallCands = [];
    if (this.identityId === 'startupworld' && this.deptId !== 'all') {
      const r = STARTUP_ROOMS.find((x) => x.id === this.deptId);
      if (r) {
        const mx = (r.xMin + r.xMax) / 2, mz = (r.zMin + r.zMax) / 2;
        wallCands.push(
          { wx: r.xMin + 0.4, wz: mz, nx: 1, nz: 0 }, { wx: r.xMax - 0.4, wz: mz, nx: -1, nz: 0 },
          { wx: mx, wz: r.zMin + 0.4, nx: 0, nz: 1 }, { wx: mx, wz: r.zMax - 0.4, nx: 0, nz: -1 }
        );
      }
    }
    wallCands.push(
      { wx: -13.55, wz: -4.4, nx: 1, nz: 0 }, { wx: -13.55, wz: 4.4, nx: 1, nz: 0 },
      { wx: 13.55, wz: -4.4, nx: -1, nz: 0 }, { wx: 13.55, wz: 4.4, nx: -1, nz: 0 },
      { wx: -6.2, wz: -8.55, nx: 0, nz: 1 }, { wx: 6.2, wz: -8.55, nx: 0, nz: 1 },
      { wx: -6.2, wz: 8.35, nx: 0, nz: -1 }, { wx: 6.2, wz: 8.35, nx: 0, nz: -1 }
    );
    let wallCount = 0;
    for (const c of wallCands) {
      if (wallCount >= 4) break;
      const sx = c.wx + c.nx * 0.36, sz = c.wz + c.nz * 0.36;
      const n = this.nav.nearestPoint(sx, sz);
      if (!n.success) continue;
      if (Math.hypot(n.point.x - sx, n.point.z - sz) > 0.5) continue;
      const wx = n.point.x - c.nx * 0.36, wz = n.point.z - c.nz * 0.36;
      wallCount++;
      this.interactionAnchors.push({
        id: 'wall:' + wallCount, kind: 'wallLean', x: wx, y: 1.16, z: wz,
        normalX: c.nx, normalZ: c.nz,
        standX: n.point.x, standZ: n.point.z, standYaw: Math.atan2(-c.nx, -c.nz)
      });
    }

    // ---- pickup props on real workstations (surface anchor + nav-valid stance)
    let propIdx = 0;
    for (const ws of this.workstations || []) {
      if (propIdx >= 2) break;
      if (!ws || !Number.isFinite(ws.deskTopY) || !ws.keyboard) continue;
      const ry = ws.ry || 0, cc = Math.cos(ry), ss = Math.sin(ry);
      const local = (lx, lz) => ({ x: ws.x + lx * cc + lz * ss, z: ws.z - lx * ss + lz * cc });
      // The prop sits on the desk near the front edge; the stance stands just
      // in front of the desk so the crouched hand IK can reach it.
      const p = local(-0.34, 0.22);
      const st = local(-0.34, 0.66);
      const n = this.nav.nearestPoint(st.x, st.z);
      if (!n.success || Math.hypot(n.point.x - st.x, n.point.z - st.z) > 0.85) continue;
      const reachD = Math.hypot(n.point.x - p.x, n.point.z - p.z);
      if (reachD > 0.95) continue;
      const mug = propIdx === 1;
      const geo = mug ? new THREE.CylinderGeometry(0.04, 0.036, 0.095, 14) : new THREE.BoxGeometry(0.23, 0.035, 0.31);
      const homeY = ws.deskTopY + (mug ? 0.0475 : 0.0175) + 0.008;
      const mesh = new THREE.Mesh(geo, leather);
      if (mug) mesh.material = wood;
      mesh.position.set(p.x, homeY, p.z);
      mesh.rotation.y = ry + 0.25;
      mesh.castShadow = true; mesh.receiveShadow = true;
      root.add(mesh);
      const id = 'prop:' + (propIdx + 1);
      const anchor = {
        id, kind: 'prop', propId: id, x: p.x, y: homeY, z: p.z, surfaceY: ws.deskTopY,
        standX: n.point.x, standZ: n.point.z, standYaw: Math.atan2(p.x - n.point.x, p.z - n.point.z)
      };
      const prop = { id, kind: mug ? 'mug' : 'folder', mesh, anchor, home: { x: p.x, y: homeY, z: p.z, ry: mesh.rotation.y }, carriedBy: null };
      this.interactionProps.set(id, prop);
      this.interactionAnchors.push(anchor);
      propIdx++;
    }
  }

  _updateDoors(h) {
    for (const d of this.interactionDoors.values()) {
      const diff = d.targetAngle - d.angle;
      if (Math.abs(diff) < 1e-4) {
        if (d.angle !== d.targetAngle) { d.angle = d.targetAngle; d.pivot.rotation.y = d.angle; this._refreshDoorHandle(d); }
        continue;
      }
      const step = Math.sign(diff) * Math.min(Math.abs(diff), 6.0 * h);
      d.angle += step;
      d.pivot.rotation.y = d.angle;
      this._refreshDoorHandle(d);
    }
  }

  updateDoor(doorId, open) {
    let d = this.interactionDoors.get(doorId);
    if (!d && typeof doorId === 'string') {
      const alt = doorId.replace(/^door:/, '').replace(/:handle$/, '');
      d = this.interactionDoors.get(alt);
    }
    if (!d) return false;
    d.open = !!open;
    d.targetAngle = d.open ? d.openAngle : 0;
    return true;
  }

  doorSnapshot() {
    const list = [...this.interactionDoors.values()].map((d) => ({
      id: d.id, kind: d.kind, open: !!d.open, angle: +d.angle.toFixed(3), targetAngle: +d.targetAngle.toFixed(3),
      handle: { x: +d.handleAnchor.x.toFixed(3), y: +d.handleAnchor.y.toFixed(3), z: +d.handleAnchor.z.toFixed(3) },
      stand: { x: +d.handleAnchor.standX.toFixed(3), z: +d.handleAnchor.standZ.toFixed(3), yaw: +d.handleAnchor.standYaw.toFixed(3) }
    }));
    return { total: list.length, open: list.filter((d) => d.open).length, doors: list };
  }

  /* Standing spot for the door's CURRENT leaf angle: 0.42 m in front of the
     live handle on the navmesh, so closing an open door (or opening a closed
     one) is reached from the side the handle is actually on. */
  doorStand(doorId) {
    const d = this.interactionDoors.get(doorId);
    if (!d) return null;
    const h = d.handleAnchor;
    const side = Math.sign(d.handleLocalZ) || 1;
    const c = Math.cos(d.angle), s = Math.sin(d.angle);
    const nx = s * side, nz = c * side;
    let best = null, bestD = 9;
    for (const off of [0.42, -0.42]) {
      const cx = h.x + nx * off, cz = h.z + nz * off;
      const n = this.nav.nearestPoint(cx, cz);
      if (!n.success) continue;
      const dnav = Math.hypot(n.point.x - cx, n.point.z - cz);
      if (dnav < bestD) { bestD = dnav; best = { x: n.point.x, z: n.point.z }; }
    }
    if (!best || bestD > 0.6) return { x: h.standX, z: h.standZ, yaw: h.standYaw };
    return { x: best.x, z: best.z, yaw: Math.atan2(h.x - best.x, h.z - best.z) };
  }

  _carriedPropIdOf(ch) {
    if (!ch || !ch.id) return null;
    for (const pr of this.interactionProps.values()) if (pr.carriedBy === ch.id) return pr.id;
    return null;
  }

  interactionSnapshot(si) {
    if (!si) return null;
    return {
      kind: si.kind, clip: si.spec.clip, t: +si.t.toFixed(3), duration: si.duration,
      anchorId: si.anchorId, propId: si.propId, partnerId: si.partnerId, planned: !!si.planned,
      last: si.last ? Object.assign({}, si.last) : null
    };
  }

  _syncInteractionProps() {
    if (!this.interactionProps || !this.interactionProps.size) return;
    for (const pr of this.interactionProps.values()) {
      if (!pr.carriedBy) continue;
      const ch = this.byId.get(pr.carriedBy);
      if (!ch || !ch.bones || !ch.group || !pr.mesh) continue;
      ch.group.updateMatrixWorld(true);
      const hand = ch.bones.Bip01_R_Hand;
      if (!hand) continue;
      hand.getWorldPosition(_ixV);
      const finger = ch.bones.Bip01_R_Finger2;
      if (finger) { finger.getWorldPosition(_ixV2); _ixV.lerp(_ixV2, 0.6); }
      pr.mesh.position.set(_ixV.x, _ixV.y + 0.008, _ixV.z);
      // Secondary-motion spring sway on the carried prop (ticket 8f63c4a9):
      // the prop lags the hand's acceleration and settles with the body.
      const sway = ch.reaction ? ch.reaction.propSway() : null;
      if (sway) { pr.mesh.rotation.x = sway.x * 0.8; pr.mesh.rotation.z = -sway.z * 0.8; }
    }
  }

  _resolveInteractionChar(chOrId) {
    if (!chOrId) return null;
    if (typeof chOrId === 'object') return chOrId;
    if (chOrId === 'player') return this.player;
    const byId = this.byId.get(+chOrId);
    if (byId) return byId;
    return this.list.find((c) => String(c.id) === String(chOrId) || (c.profile && c.profile.id === chOrId)) || null;
  }

  _nearestAnchor(kind, ch, maxDist) {
    let best = null, bestD = maxDist;
    for (const a of this.interactionAnchors) {
      if (a.kind !== kind || a.standX === undefined) continue;
      const d = Math.hypot(ch.x - a.standX, ch.z - a.standZ);
      if (d < bestD) { bestD = d; best = a; }
    }
    return best;
  }

  _nearestLookTarget(ch) {
    let best = null, bestD = 6;
    for (const ws of this.workstations || []) {
      if (!ws.screen) continue;
      const d = Math.hypot(ws.screen.x - ch.x, ws.screen.z - ch.z);
      if (d < bestD) { bestD = d; best = ws.screen; }
    }
    if (best) return { x: best.x, y: best.y, z: best.z };
    const fv = facingVectors(ch.yaw);
    return { x: ch.x + fv.fx * 2.4, y: 1.35, z: ch.z + fv.fz * 2.4 };
  }

  _nearestOtherChar(ch, maxDist = 4.5) {
    let best = null, bestD = maxDist;
    for (const o of this.list) {
      if (o === ch || !o.group) continue;
      const d = Math.hypot(o.x - ch.x, o.z - ch.z);
      if (d < bestD) { bestD = d; best = o; }
    }
    return best ? { x: best.x, y: 1.4, z: best.z, id: best.id } : null;
  }

  /* Start a smart-object interaction on a character (player or NPC).
     opts: { doorId | anchorId | propId | partnerId | target | faceTarget,
             planned, force }. Returns true when the one-shot began. */
  startInteraction(chOrId, kind, opts = {}) {
    const ch = this._resolveInteractionChar(chOrId);
    const spec = INTERACTION_SPECS[kind];
    if (!ch || !spec || !ch.anim) return false;
    if (ch.smartInteraction) return false;
    if (ch.situation) return false;
    if (ch.reaction && ch.reaction.active) return false;
    if (ch.dialogueActive || ch.talking) return false;
    if (kind === 'carry') {
      const pr = opts.propId ? this.interactionProps.get(opts.propId) : null;
      if (!pr || pr.carriedBy) return false;
      if (Math.hypot(ch.x - pr.anchor.standX, ch.z - pr.anchor.standZ) > spec.bodyTolerance + 0.6) return false;
      pr.carriedBy = ch.id;
      this.interactionLog.push({ id: ++this.interactionSeq, kind, clip: null, charId: ch.id, charName: (ch.profile && ch.profile.name) || (ch.isPlayer ? 'player' : null), anchorId: pr.anchor.id, propId: pr.id, startedAt: +this.time.toFixed(2), duration: 0, reason: 'carry', completed: true, pass: true, planned: !!opts.planned, contact: { p95: null, max: null }, body: { max: 0, tolerance: spec.bodyTolerance }, facing: { max: 0 }, feet: { min: null, max: null } });
      ch.lastInteractionAt = this.time;
      return true;
    }
    if (!spec.clip || !ch.anim.available(spec.clip)) return false;
    let anchor = null, prop = null, partner = null, target = null, stand = null;
    if (spec.anchorKind === 'doorHandle') {
      const d = this.interactionDoors.get(opts.doorId) || this.interactionDoors.get(String(opts.anchorId || '').replace(/^door:/, '').replace(/:handle$/, ''));
      if (!d) return false;
      anchor = d.handleAnchor;
      stand = this.doorStand(d.id);
      if (stand) anchor = Object.assign({}, anchor, { standX: stand.x, standZ: stand.z, standYaw: stand.yaw });
    } else if (spec.anchorKind === 'prop') {
      let pr = opts.propId ? this.interactionProps.get(opts.propId) : null;
      if (!pr && opts.anchorId) pr = this.interactionProps.get(opts.anchorId);
      if (!pr) { for (const p of this.interactionProps.values()) if (p.carriedBy === ch.id) { pr = p; break; } }
      if (!pr) return false;
      if (spec.pickup && pr.carriedBy) return false;
      if (spec.place && pr.carriedBy !== ch.id) return false;
      prop = pr; anchor = pr.anchor;
    } else if (spec.anchorKind === 'wallLean') {
      anchor = opts.anchorId ? this.interactionAnchors.find((a) => a.id === opts.anchorId && a.kind === 'wallLean') : null;
      if (!anchor) anchor = this._nearestAnchor('wallLean', ch, 1.2);
      if (!anchor) return false;
    } else if (spec.anchorKind === 'social') {
      partner = this._resolveInteractionChar(opts.partnerId);
      if (!partner || partner === ch || !partner.anim) return false;
      if (partner.smartInteraction || partner.dialogueActive || partner.talking) return false;
    } else if (spec.anchorKind === 'lookTarget') {
      target = opts.target || this._nearestLookTarget(ch);
      if (!target) return false;
    } else if (spec.anchorKind === 'seatApproach') {
      anchor = opts.anchorId ? this.interactionAnchors.find((a) => a.id === opts.anchorId) : null;
      if (!anchor) anchor = this._nearestAnchor('seatApproach', ch, 2.5);
      if (!anchor) return false;
    }
    let desiredYaw = null;
    if (anchor && anchor.standX !== undefined) {
      const d = Math.hypot(ch.x - anchor.standX, ch.z - anchor.standZ);
      if (d > spec.bodyTolerance + 0.001 && !opts.force) return false;
      desiredYaw = anchor.standYaw;
    }
    if (partner) {
      const d = Math.hypot(ch.x - partner.x, ch.z - partner.z);
      if (spec.pairIdeal && Math.abs(d - spec.pairIdeal) > (spec.pairTolerance || 0.3) && !opts.force) return false;
      desiredYaw = Math.atan2(partner.x - ch.x, partner.z - ch.z);
    }
    if (kind === 'wave' || kind === 'point') {
      const tgt = kind === 'point' ? target : (opts.faceTarget || this._nearestOtherChar(ch));
      desiredYaw = tgt ? Math.atan2(tgt.x - ch.x, tgt.z - ch.z) : ch.yaw;
    }
    if (desiredYaw !== null) {
      ch.yaw = desiredYaw; ch.wantYaw = desiredYaw;
      if (ch.group) { ch.group.rotation.y = desiredYaw; }
    }
    const rec = this._armInteraction(ch, kind, spec, { anchor, prop, partner, target, desiredYaw, opts });
    if (!rec) return false;
    if (stand) rec.stand = { x: stand.x, z: stand.z, yaw: stand.yaw };
    if (anchor && anchor.kind === 'doorHandle' && !anchor.doorId) rec.anchor = anchor;
    if (partner) {
      const pYaw = Math.atan2(ch.x - partner.x, ch.z - partner.z);
      partner.yaw = pYaw; partner.wantYaw = pYaw;
      if (partner.group) partner.group.rotation.y = pYaw;
      const recB = this._armInteraction(partner, kind, spec, { anchor: null, prop: null, partner: ch, target: null, desiredYaw: pYaw, opts: Object.assign({}, opts, { mirrored: true }) });
      if (!recB) { this.cancelInteraction(ch, 'partner-failed'); return false; }
    }
    return true;
  }

  _armInteraction(ch, kind, spec, ctx) {
    const dur = Math.max(0.3, spec.duration);
    const pickupLike = !!(spec.pickup || spec.place);
    const releaseKind = pickupLike || spec.anchorKind === 'doorHandle';
    const triggerAt = pickupLike ? dur * 0.58 : (spec.anchorKind === 'doorHandle' ? dur * 0.44 : Infinity);
    const contactFrom = 0.26;
    const contactTo = releaseKind ? triggerAt + 0.02 : dur - 0.12;
    const prevAnim = ch.anim.current || 'Idle';
    ch.smartInteraction = {
      kind, spec, t: 0, duration: dur,
      anchor: ctx.anchor || null, anchorId: ctx.anchor ? ctx.anchor.id : null,
      prop: ctx.prop || null, propId: ctx.prop ? ctx.prop.id : null,
      partner: ctx.partner || null, partnerId: ctx.partner ? ctx.partner.id : null,
      target: ctx.target || null, prevAnim,
      triggered: false, triggerAt, contactFrom, contactTo,
      yaw: ctx.desiredYaw !== null && ctx.desiredYaw !== undefined ? ctx.desiredYaw : ch.yaw,
      samples: { contact: [], left: [], right: [], body: [], facing: [], footMin: [], footMax: [], aim: [], pair: [] },
      startedAt: this.time, planned: !!(ctx.opts && ctx.opts.planned), last: null, lastRight: null, lastLeft: null
    };
    ch.anim.play(spec.clip, 0.16, { oneShot: true, duration: dur, restart: true });
    ch.lastInteractionAt = this.time;
    return ch.smartInteraction;
  }

  /* Live IK targets for the active interaction, derived from the real anchor
     / bone positions every presentation step. */
  _interactionTargets(ch, si) {
    const spec = si.spec;
    const B = ch.bones || {};
    const sc = ch.scale || 1;
    const fv = facingVectors(ch.yaw);
    const out = {};
    if (spec.anchorKind === 'doorHandle') {
      if (!si.anchor) return null;
      const dx = ch.x - si.anchor.x, dz = ch.z - si.anchor.z;
      const dl = Math.hypot(dx, dz) || 1;
      out.right = { point: { x: si.anchor.x + (dx / dl) * 0.02, y: si.anchor.y, z: si.anchor.z + (dz / dl) * 0.02 }, anchorId: si.anchor.id };
      return out;
    }
    if (spec.anchorKind === 'prop') {
      if (!si.prop) return null;
      const a = si.prop.anchor;
      out.right = { point: { x: a.x, y: a.y, z: a.z }, anchorId: a.id };
      return out;
    }
    if (spec.anchorKind === 'wallLean') {
      if (!si.anchor) return null;
      out.right = { point: { x: si.anchor.x + fv.rx * 0.17, y: si.anchor.y, z: si.anchor.z + fv.rz * 0.17 }, anchorId: si.anchor.id };
      return out;
    }
    if (spec.anchorKind === 'selfHead') {
      const head = B.Bip01_Head;
      if (!head) return null;
      head.getWorldPosition(_ixV);
      out.right = { point: { x: _ixV.x + fv.rx * 0.086 * sc + fv.fx * 0.012 * sc, y: _ixV.y + 0.045 * sc, z: _ixV.z + fv.rz * 0.086 * sc + fv.fz * 0.012 * sc } };
      return out;
    }
    if (spec.anchorKind === 'self') {
      const sh = B.Bip01_R_UpperArm;
      if (!sh) return null;
      sh.getWorldPosition(_ixV);
      const wob = Math.sin(si.t * 7.4) * 0.075 * sc;
      out.right = { point: { x: _ixV.x + fv.rx * (0.27 * sc + wob) + fv.fx * 0.14 * sc, y: _ixV.y + 0.34 * sc, z: _ixV.z + fv.rz * (0.27 * sc + wob) + fv.fz * 0.14 * sc } };
      return out;
    }
    if (spec.anchorKind === 'lookTarget') {
      const sh = B.Bip01_R_UpperArm;
      if (!sh || !si.target) return null;
      sh.getWorldPosition(_ixV);
      const dx = si.target.x - _ixV.x, dy = si.target.y - _ixV.y, dz = si.target.z - _ixV.z;
      const dl = Math.hypot(dx, dy, dz) || 1;
      const fore = B.Bip01_R_Forearm, handB = B.Bip01_R_Hand;
      let reach = 0.5 * sc;
      if (fore && handB) {
        fore.getWorldPosition(_ixV2); handB.getWorldPosition(_ixV3);
        reach = _ixV.distanceTo(_ixV2) + _ixV2.distanceTo(_ixV3);
      }
      const r = Math.max(0.15, reach * 0.9);
      out.right = { point: { x: _ixV.x + (dx / dl) * r, y: _ixV.y + (dy / dl) * r, z: _ixV.z + (dz / dl) * r } };
      out.aim = { x: si.target.x, y: si.target.y, z: si.target.z };
      return out;
    }
    if (spec.anchorKind === 'social') {
      const p = si.partner;
      if (!p) return null;
      if (si.kind === 'handshake') {
        const mx = (ch.x + p.x) / 2, mz = (ch.z + p.z) / 2;
        out.right = { point: { x: mx + fv.rx * 0.02, y: 1.04, z: mz + fv.rz * 0.02 } };
        return out;
      }
      const pv = facingVectors(p.yaw);
      const y = 1.24;
      out.right = { point: { x: p.x - pv.rx * 0.17 + pv.fx * 0.04, y, z: p.z - pv.rz * 0.17 + pv.fz * 0.04 } };
      out.left = { point: { x: p.x + pv.rx * 0.17 + pv.fx * 0.04, y, z: p.z + pv.rz * 0.17 + pv.fz * 0.04 } };
      return out;
    }
    return null;
  }

  _updateSmartInteraction(ch, dt) {
    const si = ch.smartInteraction;
    if (!si) return;
    const spec = si.spec;
    if (!ch.anim || ch.anim.current !== spec.clip) { this.cancelInteraction(ch, 'anim-changed'); return; }
    if (ch.reaction && ch.reaction.blocksFootPlant()) { this.cancelInteraction(ch, 'reaction', { keepAnim: true }); return; }
    si.t += dt;
    const t = si.t;
    if (!si.triggered && t >= si.triggerAt) {
      si.triggered = true;
      if (spec.anchorKind === 'doorHandle' && si.anchor && si.anchor.doorId) this.updateDoor(si.anchor.doorId, !!spec.doorOpen);
      if (spec.pickup && si.prop) si.prop.carriedBy = ch.id;
      if (spec.place && si.prop) {
        const home = si.prop.home;
        si.prop.carriedBy = null;
        if (si.prop.mesh) { si.prop.mesh.position.set(home.x, home.y, home.z); si.prop.mesh.rotation.set(0, home.ry || 0, 0); }
        si.prop.placedAt = this.time;
      }
    }
    const B = ch.bones || {};
    const sc = ch.scale || 1;
    const targets = spec.hand ? this._interactionTargets(ch, si) : null;
    const w01 = Math.max(0, Math.min(1, (t - 0.03) / 0.2));
    const baseW = w01 * w01 * (3 - 2 * w01);
    const releaseEnd = (spec.pickup || spec.place || spec.anchorKind === 'doorHandle') ? si.triggerAt + 0.16 : Infinity;
    const releaseW = t >= releaseEnd ? 0 : (t > releaseEnd - 0.16 ? (releaseEnd - t) / 0.16 : 1);
    const ikWeight = baseW * Math.max(0, Math.min(1, releaseW));
    if (!ch.handTargets) ch.handTargets = { left: null, right: null };
    let resR = null, resL = null;
    const aimTarget = targets && targets.aim ? targets.aim : null;
    if (ikWeight <= 0.001) {
      if (spec.hand === 'right' || spec.hand === 'both') ch.handTargets.right = null;
      if (spec.hand === 'left' || spec.hand === 'both') ch.handTargets.left = null;
    }
    if (spec.hand && targets && ikWeight > 0.001) {
      const leanChain = [B.Bip01_Spine, B.Bip01_Spine1, B.Bip01_Spine2].filter(Boolean);
      if (spec.lean && si.anchor && leanChain.length) {
        const axis = _ixV.set(-si.anchor.normalZ, 0, si.anchor.normalX);
        for (const b of leanChain) rotateBoneWorld(b, axis, (0.16 * ikWeight) / leanChain.length);
        ch.group.updateMatrixWorld(true);
      }
      const tr = targets.right || null, tl = targets.left || null;
      if (tr) resR = this._applyArmTarget(ch, 'R', tr.point, ikWeight);
      if (tl) resL = this._applyArmTarget(ch, 'L', tl.point, ikWeight);
      for (let pass = 0; pass < 4; pass++) {
        const defR = tr && resR && !resR.reached ? (resR.error || 0) : 0;
        const defL = tl && resL && !resL.reached ? (resL.error || 0) : 0;
        const def = Math.max(defR, defL);
        if (!(def > 0.01) || !leanChain.length) break;
        const tgt = defR >= defL ? tr.point : tl.point;
        const top = leanChain[leanChain.length - 1];
        top.getWorldPosition(_ixV2);
        const dx = tgt.x - _ixV2.x, dz = tgt.z - _ixV2.z;
        const dl = Math.hypot(dx, dz) || 1;
        const axis = _ixV.set(dz / dl, 0, -dx / dl);
        const inc = Math.max(0.03, Math.min(0.16, (def + 0.01) / 0.35));
        for (const b of leanChain) rotateBoneWorld(b, axis, inc / leanChain.length);
        ch.group.updateMatrixWorld(true);
        if (tr) resR = this._applyArmTarget(ch, 'R', tr.point, ikWeight);
        if (tl) resL = this._applyArmTarget(ch, 'L', tl.point, ikWeight);
      }
      if (tr) ch.handTargets.right = { x: +tr.point.x.toFixed(4), y: +tr.point.y.toFixed(4), z: +tr.point.z.toFixed(4) };
      if (tl) ch.handTargets.left = { x: +tl.point.x.toFixed(4), y: +tl.point.y.toFixed(4), z: +tl.point.z.toFixed(4) };
      ch.group.updateMatrixWorld(true);
      const handPos = (side) => {
        const b = B['Bip01_' + side + '_Hand'];
        if (!b) return null;
        b.getWorldPosition(_ixV3);
        return { x: _ixV3.x, y: _ixV3.y, z: _ixV3.z };
      };
      const inWindow = t >= si.contactFrom && t <= si.contactTo && baseW >= 0.97 && releaseW > 0.9;
      if (tr) {
        const p = handPos('R');
        if (p) {
          const e = Math.hypot(p.x - tr.point.x, p.y - tr.point.y, p.z - tr.point.z);
          si.lastRight = +e.toFixed(4);
          if (inWindow) { si.samples.right.push(e); si.samples.contact.push(e); }
        }
      }
      if (tl) {
        const p = handPos('L');
        if (p) {
          const e = Math.hypot(p.x - tl.point.x, p.y - tl.point.y, p.z - tl.point.z);
          si.lastLeft = +e.toFixed(4);
          if (inWindow) { si.samples.left.push(e); si.samples.contact.push(e); }
        }
      }
      if (aimTarget && inWindow) {
        const p = handPos('R'), sh = B.Bip01_R_UpperArm;
        if (p && sh) {
          sh.getWorldPosition(_ixV4);
          const ax = p.x - _ixV4.x, ay = p.y - _ixV4.y, az = p.z - _ixV4.z;
          const al = Math.hypot(ax, ay, az) || 1;
          const bx = aimTarget.x - _ixV4.x, by = aimTarget.y - _ixV4.y, bz = aimTarget.z - _ixV4.z;
          const bl = Math.hypot(bx, by, bz) || 1;
          const cos = Math.max(-1, Math.min(1, (ax * bx + ay * by + az * bz) / (al * bl)));
          si.samples.aim.push(Math.acos(cos));
        }
      }
      if (si.kind === 'handshake' && si.partner && si.partner.smartInteraction && inWindow) {
        const my = handPos('R');
        const otherB = si.partner.bones && si.partner.bones.Bip01_R_Hand;
        if (my && otherB) {
          otherB.getWorldPosition(_ixV4);
          const d = Math.hypot(my.x - _ixV4.x, my.y - _ixV4.y, my.z - _ixV4.z);
          si.samples.pair.push(d);
          si.lastPair = +d.toFixed(4);
        }
      }
    }
    // body / facing / foot alignment are sampled for every interaction
    let bodyErr = 0;
    if (si.stand) bodyErr = Math.hypot(ch.x - si.stand.x, ch.z - si.stand.z);
    else if (si.anchor && si.anchor.standX !== undefined) bodyErr = Math.hypot(ch.x - si.anchor.standX, ch.z - si.anchor.standZ);
    else if (si.partner && spec.pairIdeal) bodyErr = Math.abs(Math.hypot(ch.x - si.partner.x, ch.z - si.partner.z) - spec.pairIdeal);
    const facingErr = Math.abs(yawDelta(ch.yaw, si.yaw));
    const feetY = [];
    for (const s of ['L', 'R']) {
      const fb = B['Bip01_' + s + '_Foot'];
      if (!fb) continue;
      fb.getWorldPosition(_ixV3);
      feetY.push(_ixV3.y / sc);
    }
    if (t >= si.contactFrom) {
      si.samples.body.push(bodyErr);
      si.samples.facing.push(facingErr);
      if (feetY.length) {
        si.samples.footMin.push(Math.min(...feetY));
        si.samples.footMax.push(Math.max(...feetY));
      }
      si.last = {
        t: +t.toFixed(2), right: si.lastRight, left: si.lastLeft,
        pair: si.lastPair !== undefined ? si.lastPair : null,
        aim: si.samples.aim.length ? +si.samples.aim[si.samples.aim.length - 1].toFixed(3) : null,
        body: +bodyErr.toFixed(3), facing: +facingErr.toFixed(3),
        footMin: feetY.length ? +Math.min(...feetY).toFixed(3) : null,
        footMax: feetY.length ? +Math.max(...feetY).toFixed(3) : null
      };
    }
    if (t >= si.duration || (ch.anim.finishedOneShot && ch.anim.finishedOneShot())) this._finishInteraction(ch, 'completed');
  }

  _finishInteraction(ch, reason, opts = {}) {
    const si = ch.smartInteraction;
    if (!si) return null;
    const spec = si.spec;
    const contactP95 = percentile95(si.samples.contact);
    const contactMax = si.samples.contact.length ? +Math.max(...si.samples.contact).toFixed(4) : null;
    const p95R = percentile95(si.samples.right), p95L = percentile95(si.samples.left);
    const bodyMax = si.samples.body.length ? +Math.max(...si.samples.body).toFixed(4) : 0;
    const facingMax = si.samples.facing.length ? +Math.max(...si.samples.facing).toFixed(4) : 0;
    const footMin = si.samples.footMin.length ? +Math.min(...si.samples.footMin).toFixed(4) : null;
    const footMax = si.samples.footMax.length ? +Math.max(...si.samples.footMax).toFixed(4) : null;
    const aimMax = si.samples.aim.length ? +Math.max(...si.samples.aim).toFixed(4) : null;
    const pairMax = si.samples.pair.length ? +Math.max(...si.samples.pair).toFixed(4) : null;
    const contactOk = spec.contactTolerance == null ? true : (contactP95 !== null && contactP95 <= spec.contactTolerance);
    const bodyOk = bodyMax <= spec.bodyTolerance;
    const faceOk = facingMax <= 0.45;
    const feetOk = footMin === null ? true : (footMin >= 0.018 && footMax <= 0.26);
    const aimOk = spec.aimTolerance == null ? true : (aimMax !== null && aimMax <= spec.aimTolerance);
    const pairOk = spec.pairHandTolerance == null || pairMax === null ? true : (pairMax <= spec.pairHandTolerance);
    const completed = reason === 'completed';
    const entry = {
      id: ++this.interactionSeq, kind: si.kind, clip: spec.clip,
      charId: ch.id, charName: (ch.profile && ch.profile.name) || (ch.isPlayer ? 'player' : null),
      anchorId: si.anchorId, doorId: si.anchor && si.anchor.doorId ? si.anchor.doorId : null,
      propId: si.propId, partnerId: si.partnerId,
      startedAt: +si.startedAt.toFixed(2), duration: +Math.min(si.t, si.duration).toFixed(2), reason, planned: !!si.planned,
      samples: si.samples.contact.length,
      contact: { p95: contactP95, max: contactMax, right: p95R, left: p95L, tolerance: spec.contactTolerance },
      body: { max: bodyMax, tolerance: spec.bodyTolerance }, facing: { max: facingMax },
      feet: { min: footMin, max: footMax }, aim: { max: aimMax, tolerance: spec.aimTolerance ?? null },
      pair: { max: pairMax, tolerance: spec.pairHandTolerance ?? null },
      pass: completed && contactOk && bodyOk && faceOk && feetOk && aimOk && pairOk, completed
    };
    this.interactionLog.push(entry);
    if (this.interactionLog.length > 80) this.interactionLog.shift();
    if (ch.handTargets) {
      if (spec.hand === 'right' || spec.hand === 'both') ch.handTargets.right = null;
      if (spec.hand === 'left' || spec.hand === 'both') ch.handTargets.left = null;
    }
    ch.smartInteraction = null;
    if (!opts.keepAnim && ch.anim) {
      let back = 'Idle';
      if (!ch.isPlayer && si.prevAnim && si.prevAnim !== spec.clip && ch.anim.available(si.prevAnim)) back = si.prevAnim;
      ch.anim.play(back, 0.18);
      if (ch.gait !== undefined) ch.gait = back;
    }
    return entry;
  }

  cancelInteraction(chOrId, reason = 'cancelled', opts = {}) {
    const ch = this._resolveInteractionChar(chOrId);
    if (!ch || !ch.smartInteraction) return false;
    this._finishInteraction(ch, reason, opts);
    return true;
  }

  _tickInteractionPlanner(h) {
    const pl = this.interactionPlanner;
    if (!pl || !pl.enabled || this.motionCaptureReplay) return;
    if (this.time < pl.nextAt) return;
    pl.nextAt = this.time + 3.4 + ((this.stepIndex % 6) * 0.35);
    pl.ticks++;
    if (!this.list || !this.list.length) return;
    const cands = this.list.filter((c) => !c.isPlayer && c.spawned !== false && c.anim && c.anim.current === 'Idle' && !c.smartInteraction && !c.seat && c.role !== 'walker' && !c.dialogueActive && !c.talking && !c.responding && (c.speed || 0) < 0.08 && !c.jumpState && !c.situation && !(c.reaction && c.reaction.active) && (this.time - (c.lastInteractionAt || -999)) > 11);
    if (!cands.length) { pl.skipped++; return; }
    cands.sort((a, b) => a.id - b.id);
    let ch = null, kind = null, opts = {};
    for (const d of this.interactionDoors.values()) {
      if (d.open) continue;
      const a = d.handleAnchor;
      const cand = cands.find((c) => Math.hypot(c.x - a.standX, c.z - a.standZ) < 0.7);
      if (cand) { ch = cand; kind = 'openDoor'; opts = { doorId: d.id }; break; }
    }
    if (!ch) {
      for (const pr of this.interactionProps.values()) {
        const a = pr.anchor;
        const cand = cands.find((c) => Math.hypot(c.x - a.standX, c.z - a.standZ) < 0.7);
        if (!cand) continue;
        if (pr.carriedBy === cand.id) { ch = cand; kind = 'putDown'; opts = { propId: pr.id }; break; }
        if (!pr.carriedBy) { ch = cand; kind = 'pickUp'; opts = { propId: pr.id }; break; }
      }
    }
    if (!ch) {
      for (const a of this.interactionAnchors) {
        if (a.kind !== 'wallLean') continue;
        const cand = cands.find((c) => Math.hypot(c.x - a.standX, c.z - a.standZ) < 0.42);
        if (cand) { ch = cand; kind = 'leanWall'; opts = { anchorId: a.id }; break; }
      }
    }
    if (!ch) {
      ch = cands[pl.cursor++ % cands.length];
      const slots = ['phone', 'point', 'wave'];
      kind = slots[pl.cursor % slots.length];
      if (kind === 'point') opts = { target: this._nearestLookTarget(ch) };
      else if (kind === 'wave') opts = { faceTarget: this._nearestOtherChar(ch) };
    }
    if (!ch || !kind) { pl.skipped++; return; }
    const ok = this.startInteraction(ch, kind, Object.assign({ planned: true }, opts));
    if (ok) pl.started++; else pl.skipped++;
  }

  interactionReport() {
    const doors = this.doorSnapshot();
    const props = [...this.interactionProps.values()].map((p) => ({
      id: p.id, kind: p.kind, carriedBy: p.carriedBy,
      x: +p.anchor.x.toFixed(3), y: +p.anchor.y.toFixed(3), z: +p.anchor.z.toFixed(3),
      placedAt: p.placedAt ?? null
    }));
    const log = this.interactionLog.slice(-24).map((e) => Object.assign({}, e));
    const passed = this.interactionLog.filter((e) => e.completed && e.pass).length;
    const failed = this.interactionLog.filter((e) => e.completed && !e.pass).length;
    const cancelled = this.interactionLog.filter((e) => !e.completed).length;
    const contacts = this.interactionLog.filter((e) => e.contact && e.contact.p95 !== null).map((e) => e.contact.p95);
    return {
      specs: Object.keys(INTERACTION_SPECS),
      anchors: { total: this.interactionAnchors.length, kinds: this._anchorCounts() },
      doors, props, planner: Object.assign({}, this.interactionPlanner), log,
      summary: { entries: this.interactionLog.length, passed, failed, cancelled, worstContactP95: contacts.length ? Math.max(...contacts) : null }
    };
  }

  /* Attention selection: a valid visible target from dialogue partner, the
     visitor, the desk screen/keyboard or a nearby colleague. Sight-line and
     neck range are checked here; the face rig then drives both eyes from the
     smoothed gaze while the head and shoulders follow with longer delays. */
  _selectAttention(ch) {
    const head = ch.bones && (ch.bones.Head || ch.bones.Bip01_Head);
    const headY = (ch.renderY || 0) + (ch.height || 1.7) * 0.9;
    const make = (kind, x, z, y, key, visible = true) => {
      const desiredYaw = faceYawTo(ch.x, ch.z, x, z) + Math.PI;
      const rel = angleTo(ch.yaw, desiredYaw);
      const dx = x - ch.x, dz = z - ch.z;
      const dist = Math.max(0.05, Math.hypot(dx, dz));
      const pitch = Math.max(-0.5, Math.min(0.5, Math.atan2((y || headY) - headY, dist)));
      return {
        kind, targetKey: key, visible, x, z, y: y || headY,
        yaw: Math.max(-0.85, Math.min(0.85, rel)), rawYaw: rel, pitch, distance: dist
      };
    };
    if (ch.dialogueActive && ch.dialogueLook) {
      const d = ch.dialogueLook;
      const los = this._hasLineOfSightPoint(ch, d.x, headY - 0.12, d.z);
      return make('dialogue', d.x, d.z, headY - 0.12, 'visitor:' + ch.dialogueLook.x.toFixed(1), los || Math.hypot(d.x - ch.x, d.z - ch.z) < 2.4);
    }
    const p = this.player;
    if (p && ch.playerVisible && ch.playerDistance !== undefined && ch.playerDistance < 4.4) {
      const rel = angleTo(ch.yaw, faceYawTo(ch.x, ch.z, p.x, p.z) + Math.PI);
      if (Math.abs(rel) < 1.15) {
        return make('visitor', p.x, p.z, (p.renderY || 0) + 1.55, 'player', true);
      }
    }
    // A conversation partner / colleague being consulted takes precedence over
    // the desk screen when in sight.
    let partner = null;
    if (ch.consultingWith) partner = this.byId.get(ch.consultingWith);
    if (!partner && ch.partner) partner = ch.partner;
    if (partner && partner !== ch) {
      const dx = partner.x - ch.x, dz = partner.z - ch.z;
      const d = Math.hypot(dx, dz);
      if (d < 3.8 && this._hasLineOfSight(ch, partner)) {
        return make('partner', partner.x, partner.z, (partner.renderY || 0) + (partner.height || 1.7) * 0.92, 'char:' + partner.id, true);
      }
    }
    const seated = !!ch.seat;
    if (seated) {
      // Working at a real desk: attention alternates between the monitor and the
      // keyboard, and breaks to a colleague in view. Pelvis stays locked; all
      // of this is head/neck and eyes.
      const ws = ch.workstation;
      const screen = ws && ws.screen;
      if (screen) {
        const cycle = ((this.time * 0.19 + (ch.seed || 1) * 0.37) % 1 + 1) % 1;
        if (cycle > 0.58 && cycle < 0.72) {
          const kb = ws.keyboard ? (ws.keyboard.center || ws.keyboard.left) : null;
          if (kb) return make('keyboard', kb.x, kb.z, kb.y, 'keyboard:' + ws.id, true);
        }
        const vis = this._hasLineOfSightPoint(ch, screen.x, screen.y, screen.z) || Math.abs(angleTo(ch.yaw, faceYawTo(ch.x, ch.z, screen.x, screen.z) + Math.PI)) < 0.9;
        return make('screen', screen.x, screen.z, screen.y, 'screen:' + ws.id, vis);
      }
      // A sitter with no desk looks toward their own facing / room life.
      const cyc = ((this.time * 0.17 + (ch.seed || 1) * 0.37) % 1 + 1) % 1;
      if (cyc > 0.48 && cyc < 0.62) {
        const lookYaw = ch.yaw + 0.26 * Math.sin(this.time * 0.31 + ch.id);
        const x = ch.x + Math.sin(lookYaw - Math.PI) * 2, z = ch.z + Math.cos(lookYaw - Math.PI) * 2;
        if (this._hasLineOfSightPoint(ch, x, headY - 0.05, z)) return make('room', x, z, headY - 0.05, 'room', true);
      }
      return make('front', ch.x + Math.sin(ch.yaw) * 1.5, ch.z + Math.cos(ch.yaw) * 1.5, headY - 0.05, 'front', true);
    }
    // Standing/walking: glance at a visible colleague in front, otherwise a
    // small deterministic micro-glance (never a full head turn at a wall).
    let peer = null, bestD = 4.2;
    for (const o of this.list) {
      if (o === ch || o.isPlayer) continue;
      const dx = o.x - ch.x, dz = o.z - ch.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.8 || d >= bestD) continue;
      if (!this._hasLineOfSight(ch, o)) continue;
      const rel = angleTo(ch.yaw, faceYawTo(ch.x, ch.z, o.x, o.z) + Math.PI);
      if (Math.abs(rel) > 0.7) continue;
      bestD = d; peer = o;
    }
    if (peer) return make('peer', peer.x, peer.z, (peer.renderY || 0) + (peer.height || 1.7) * 0.9, 'char:' + peer.id, true);
    const t = this.time + (ch.id % 7) * 0.9;
    const driftYaw = Math.sin(t * 0.37) * 0.055 + Math.sin(t * 1.13 + 1.7) * 0.02;
    const driftPitch = Math.sin(t * 0.27 + 1.3) * 0.03;
    return { kind: 'idle', targetKey: 'idle', visible: false, x: ch.x, z: ch.z, y: headY, yaw: driftYaw, pitch: driftPitch, distance: 0 };
  }

  _applyGaze(ch, dt, applyPose = true) {
    const head = ch.bones && (ch.bones.Head || ch.bones.Bip01_Head);
    if (!head) return;
    const desired = this._selectAttention(ch);
    const step = Math.max(0.001, Math.min(0.25, dt || 0.016));
    const prev = ch.attention || { targetKey: null, kind: 'idle', lastSeen: -1, confidence: 0 };
    const visible = !!desired.visible && desired.kind !== 'idle';
    ch.attention = {
      targetKey: desired.targetKey,
      kind: desired.kind,
      visible,
      lastSeen: visible ? this.time : prev.lastSeen,
      lostFor: visible ? 0 : Math.max(0, this.time - (prev.lastSeen ?? this.time)),
      confidence: desired.kind === 'idle' ? 0 : (visible ? 1 : 0),
      distance: desired.distance || 0
    };
    // Eyes lead (fast), head follows (slower), shoulders only for a real turn.
    const kEye = 1 - Math.exp(-16 * step);
    const kHead = 1 - Math.exp(-5.2 * step);
    const kShoulder = 1 - Math.exp(-2.4 * step);
    const targetYaw = desired.kind === 'idle' ? desired.yaw : desired.yaw;
    ch.gazeEye.yaw += (targetYaw - ch.gazeEye.yaw) * kEye;
    ch.gazeEye.pitch += (desired.pitch - ch.gazeEye.pitch) * kEye;
    ch.gazeHead.yaw += (targetYaw - ch.gazeHead.yaw) * kHead;
    ch.gazeHead.pitch += (desired.pitch - ch.gazeHead.pitch) * kHead;
    const shoulderTarget = Math.max(-0.24, Math.min(0.24, ch.gazeHead.yaw * 0.3));
    ch.gazeShoulder += (shoulderTarget - ch.gazeShoulder) * kShoulder;
    ch.gazeTarget = {
      yaw: ch.gazeEye.yaw, pitch: ch.gazeEye.pitch,
      headYaw: ch.gazeHead.yaw, headPitch: ch.gazeHead.pitch, shoulder: ch.gazeShoulder,
      visible: visible, target: desired.kind, targetKey: desired.targetKey,
      confidence: ch.attention.confidence, lostFor: ch.attention.lostFor,
      world: visible ? { x: desired.x, y: desired.y, z: desired.z } : null
    };
    // Head: local world axes, clamped to neck range; the seated pelvis is never
    // touched here, so a seated person cannot swivel on the cushion.
    if (!applyPose) return;
    const yaw = Math.max(-0.72, Math.min(0.72, ch.gazeHead.yaw));
    const pitch = Math.max(-0.42, Math.min(0.42, ch.gazeHead.pitch));
    head.getWorldQuaternion(_headQ);
    _headAxis.set(0, 1, 0).applyQuaternion(_headQ).normalize();
    rotateBoneWorld(head, _headAxis, yaw);
    head.getWorldQuaternion(_headQ);
    _headAxis.set(1, 0, 0).applyQuaternion(_headQ).normalize();
    rotateBoneWorld(head, _headAxis, pitch);
    const spine = ch.bones && (ch.bones.Bip01_Spine2 || ch.bones.Bip01_Spine1 || ch.bones.Spine);
    if (spine && Math.abs(ch.gazeShoulder) > 0.015) {
      spine.getWorldQuaternion(_headQ);
      _headAxis.set(0, 1, 0).applyQuaternion(_headQ).normalize();
      rotateBoneWorld(spine, _headAxis, ch.gazeShoulder);
    }
  }

  /* Standing idle life: three deterministic weightings, each a slow weight
     shift and breath through the spine/head, never a constant jitter. The idle
     clip keeps playing underneath so a running-but-still mixer is visible. */
  _applyIdlePosture(ch, dt) {
    const cur = ch.anim ? ch.anim.current : '';
    if (!['Idle', 'Listen', 'Talk', 'Present'].includes(cur) || ch.seat) {
      ch.idlePosture = { weight: 0, phase: 0 };
      return;
    }
    const variant = Number.isFinite(ch.idlePostureVariant) ? ch.idlePostureVariant : ((ch.id * 37 + (ch.seed || 1) * 13) % 3);
    const weight = 0.012 + variant * 0.007;
    // Per-person idle style (ticket ee59505c): rate, phase and sway differ so
    // same-model colleagues never breathe or shift weight in lockstep.
    const idleV = ch.variation && ch.variation.idle ? ch.variation.idle : null;
    const rate = idleV ? idleV.rate : 1;
    const phaseOff = idleV ? idleV.phase : 0;
    const swayK = idleV ? idleV.sway : 1;
    const breathK = idleV ? idleV.breath : 1;
    const t = this.time * rate + (ch.id || 1) * 1.37 + phaseOff;
    const roll = (Math.sin(t * 0.23) * weight + Math.sin(t * 0.61 + 1.1) * weight * 0.32) * swayK;
    const breath = Math.sin(t * 0.41 + 0.7) * weight * 0.45 * breathK;
    const spine = ch.bones && (ch.bones.Bip01_Spine1 || ch.bones.Bip01_Spine);
    const head = ch.bones && (ch.bones.Head || ch.bones.Bip01_Head);
    if (spine) {
      const fx = Math.sin(ch.yaw || 0), fz = Math.cos(ch.yaw || 0);
      rotateBoneWorld(spine, _footAxis.set(fx, 0, fz), roll * 0.5);
      rotateBoneWorld(spine, _footAxis.set(fz, 0, -fx), breath * 0.45);
    }
    if (head) {
      head.getWorldQuaternion(_headQ);
      _headAxis.set(0, 1, 0).applyQuaternion(_headQ).normalize();
      rotateBoneWorld(head, _headAxis, Math.sin(t * 0.17 + 2.1) * weight * 0.55);
    }
    ch.idlePosture = { weight: +weight.toFixed(4), phase: +((t * 0.23) % (Math.PI * 2)).toFixed(2), variant, roll: +roll.toFixed(4) };
  }

  /* How far the clip has folded into the seated pose right now: the
     controller's own one-shot progress (the same clock the state machine
     finishes on), so the lift of the body and the fold of the legs always
     match the frame that is on screen. */
  _seatFactor(ch) {
    if (!ch.seat || !ch.anim) return 0;
    const cur = ch.anim.current;
    if (cur === 'SitIdle' || cur === 'SitType') return 1;
    if (cur !== 'Sit' && cur !== 'StandUp') return 0;
    const act = ch.anim.clip(cur);
    const clip = act && act.getClip ? act.getClip() : null;
    const dur = ch.anim.oneShot ? (ch.anim.oneShotDuration || 1) : (clip && clip.duration ? clip.duration : 1);
    const time = ch.anim.oneShot ? (ch.anim.oneShotTime || 0) : ((act && act.time) || 0);
    const u = Math.min(1, Math.max(0, time / dur));
    const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
    return cur === 'Sit' ? e : 1 - e;
  }

  /* Solve one leg (thigh -> calf -> foot) onto an ankle target. The knee keeps
     the bend plane the clip already uses; the result is blended by `weight`
     so entering or releasing a contact never snaps the pose. Returns the
     remaining distance from the resolved ankle to the target. */
  _solveLegTo(ch, side, target, footWorldQuat = null, weight = 1) {
    const B = ch.bones;
    if (!B) return Infinity;
    const thigh = B['Bip01_' + side + '_Thigh'], calf = B['Bip01_' + side + '_Calf'], foot = B['Bip01_' + side + '_Foot'];
    if (!thigh || !calf || !foot) return Infinity;
    const w = Math.max(0, Math.min(1, weight));
    if (w <= 0) return Infinity;
    _ftHip.setFromMatrixPosition(thigh.matrixWorld);
    _ftKnee.setFromMatrixPosition(calf.matrixWorld);
    _ftAnkle.setFromMatrixPosition(foot.matrixWorld);
    _ftQOrig.copy(thigh.quaternion); _ftQOrig2.copy(calf.quaternion); _ftQOrig3.copy(foot.quaternion);
    _ftV1.copy(_ftAnkle); // hold the original ankle for reach/pole diagnostics
    _ftTarget.set(target.x, target.y, target.z);
    const l1 = _ftHip.distanceTo(_ftKnee), l2 = _ftKnee.distanceTo(_ftAnkle);
    if (l1 < 1e-4 || l2 < 1e-4) return Infinity;
    _ftDir.subVectors(_ftTarget, _ftHip);
    let d = _ftDir.length();
    if (d < 1e-4) return _ftAnkle.distanceTo(_ftTarget);
    _ftDir.divideScalar(d);
    const maxReach = l1 + l2 - 0.004;
    const clamped = Math.min(maxReach, Math.max(Math.abs(l1 - l2) + 0.004, d));
    _ftTarget.copy(_ftHip).addScaledVector(_ftDir, clamped);
    _ftPole.subVectors(_ftKnee, _ftHip);
    _ftPole.addScaledVector(_ftDir, -_ftPole.dot(_ftDir));
    if (_ftPole.lengthSq() < 1e-8) {
      _ftPole.set(Math.sin(ch.yaw || 0), 0, Math.cos(ch.yaw || 0));
      _ftPole.addScaledVector(_ftDir, -_ftPole.dot(_ftDir));
      if (_ftPole.lengthSq() < 1e-8) _ftPole.set(0, 0, 1).addScaledVector(_ftDir, -_ftDir.z);
    }
    _ftPole.normalize();
    const along = (l1 * l1 - l2 * l2 + clamped * clamped) / (2 * clamped);
    const sideLen = Math.sqrt(Math.max(0, l1 * l1 - along * along));
    _ftNewKnee.copy(_ftHip).addScaledVector(_ftDir, along).addScaledVector(_ftPole, sideLen);
    // Thigh: swing the knee onto the solved point, then blend from the clip.
    _ftQOrig.copy(thigh.quaternion);
    _ftV1.subVectors(_ftKnee, _ftHip).normalize();
    _ftV2.subVectors(_ftNewKnee, _ftHip).normalize();
    _ftQDes.setFromUnitVectors(_ftV1, _ftV2);
    thigh.getWorldQuaternion(_ftQTemp);
    _ftQDes.multiply(_ftQTemp);
    thigh.parent.getWorldQuaternion(_ftQParent);
    _ftQDes.premultiply(_ftQParent.invert());
    thigh.quaternion.copy(_ftQOrig).slerp(_ftQDes, w);
    thigh.updateWorldMatrix(false, true);
    // Calf: swing the ankle to the target.
    _ftQOrig2.copy(calf.quaternion);
    _ftKnee.setFromMatrixPosition(calf.matrixWorld);
    _ftAnkle.setFromMatrixPosition(foot.matrixWorld);
    _ftV1.subVectors(_ftAnkle, _ftKnee).normalize();
    _ftV2.subVectors(_ftTarget, _ftKnee).normalize();
    _ftQDes.setFromUnitVectors(_ftV1, _ftV2);
    calf.getWorldQuaternion(_ftQTemp);
    _ftQDes.multiply(_ftQTemp);
    thigh.getWorldQuaternion(_ftQParent);
    _ftQDes.premultiply(_ftQParent.invert());
    calf.quaternion.copy(_ftQOrig2).slerp(_ftQDes, w);
    calf.updateWorldMatrix(false, true);
    // Foot orientation: flat / locked world orientation while bearing weight.
    if (footWorldQuat) {
      _ftQOrig3.copy(foot.quaternion);
      calf.getWorldQuaternion(_ftQParent);
      _ftQDes.copy(_ftQParent.invert()).multiply(footWorldQuat);
      foot.quaternion.copy(_ftQOrig3).slerp(_ftQDes, w);
    } else if (w < 1) {
      _ftQOrig3.copy(foot.quaternion);
      foot.quaternion.copy(_ftQOrig3);
    }
    foot.updateWorldMatrix(false, true);
    _ftAnkle.setFromMatrixPosition(foot.matrixWorld);
    return _ftAnkle.distanceTo(_ftTarget);
  }

  /* Keep a seated Rocketbox character's soles on the floor. A deep lounge
     armchair has a solid base under the whole cushion, so feet tucked from the
     neutral clip would pass through the seat front: blend the ankle target
     forward onto the floor in front of the cushion edge before solving the leg
     (blended by the seat factor, so sit-down and stand-up stay continuous). */
  _plantFeet(ch, ankleY, factor = 1) {
    const B = ch.bones, group = ch.group;
    if (!B || !B.Bip01_L_Thigh || !group) return;
    group.updateMatrixWorld(true);
    const seat = ch.seat, sg = seat && seat.geometry;
    const solidFront = sg && sg.family === 'lounge-armchair'
      ? (Number.isFinite(sg.baseFront) ? sg.baseFront + 0.105 : (sg.frontZ || 0.375) + 0.12) : null;
    const k = Math.max(0, Math.min(1, factor));
    for (const s of ['L', 'R']) {
      const thigh = B['Bip01_' + s + '_Thigh'], calf = B['Bip01_' + s + '_Calf'], foot = B['Bip01_' + s + '_Foot'];
      if (!thigh || !calf || !foot) continue;
      _ftAnkle.setFromMatrixPosition(foot.matrixWorld);
      let tx = _ftAnkle.x, tz = _ftAnkle.z;
      if (solidFront !== null) {
        const ry = seat.ry || 0;
        const fx = Math.sin(ry), fz = Math.cos(ry);
        const rx = Math.cos(ry), rz = -Math.sin(ry);
        const dx = _ftAnkle.x - seat.x, dz = _ftAnkle.z - seat.z;
        const fwd = dx * fx + dz * fz;
        const right = dx * rx + dz * rz;
        if (fwd < solidFront) {
          const f = fwd + (solidFront - fwd) * k;
          tx = seat.x + fx * f + rx * right;
          tz = seat.z + fz * f + rz * right;
        }
      }
      if (Math.abs(_ftAnkle.y - ankleY) < 0.003 && tx === _ftAnkle.x && tz === _ftAnkle.z) continue;
      _ftQFoot.setFromRotationMatrix(_ftMatrix.extractRotation(foot.matrixWorld));
      this._solveLegTo(ch, s, { x: tx, y: ankleY, z: tz }, _ftQFoot, 1);
    }
  }

  _completeFootContact(ch, c) {
    if (!c || !c.locked || !ch.footMetrics) return;
    const maxSlip = Math.max(c.maxSlip || 0, c.lastSlip || 0);
    const side = c.side === 'R' ? 'R' : 'L';
    ch.footMetrics.contacts = (ch.footMetrics.contacts || 0) + 1;
    ch.footMetrics.contactsBySide[side] = (ch.footMetrics.contactsBySide[side] || 0) + 1;
    ch.footMetrics.maxSlip = Math.max(ch.footMetrics.maxSlip || 0, maxSlip);
    if (ch.footMetrics.slips.length < 180) ch.footMetrics.slips.push(+maxSlip.toFixed(4));
    if (ch.footMetrics.slipsBySide[side].length < 120) ch.footMetrics.slipsBySide[side].push(maxSlip);
    ch.footMetrics.releases = (ch.footMetrics.releases || 0) + 1;
    if (this.footSlipSamples.length < 2400) this.footSlipSamples.push(maxSlip);
    c.locked = false;
  }

  /* -------- walking / turning foot contacts -------- */
  _releaseFootContacts(ch, reason = 'released') {
    if (!ch || !ch.footContacts) return;
    for (const side of ['L', 'R']) {
      const c = ch.footContacts[side];
      if (!c) continue;
      this._completeFootContact(ch, c);
      ch.footContacts[side] = null;
    }
    ch.footReleaseReason = reason;
    ch.footPlantContact = null;
  }

  /* Foot contact solve for locomotion. Heel and toe points come from the real
     foot/toe bones. The weight-bearing foot is locked in world space while the
     capsule moves under it; after mid-stance the foot rolls about the locked
     toe point. The solver is applied to every locomotion frame near the camera,
     releases cleanly on turns/stops, and reports measured slip instead of
     assuming zero. */
  _plantWalkFeet(ch, baseY) {
    const B = ch.bones, group = ch.group;
    if (!B || !group || !B.Bip01_L_Thigh || !B.Bip01_R_Thigh) return;
    const cur = ch.anim ? ch.anim.current : '';
    const active = FOOT_PLANT_STATES.includes(cur);
    if (!active || (ch.lodDiv || 1) > 2) {
      this._releaseFootContacts(ch, 'inactive');
      return;
    }
    ch.footReleaseReason = null;
    group.updateMatrixWorld(true);
    const baseGroupY = ch.group.position.y - (ch.pelvisOffset && Number.isFinite(ch.pelvisOffset.y) ? ch.pelvisOffset.y : 0);
    const sc = ch.scale || 1;
    const groundY = Number.isFinite(baseY) ? baseY : (ch.renderY || 0);
    const sidePts = {};
    let lowestSide = null, lowestY = Infinity;
    for (const s of ['L', 'R']) {
      const foot = B['Bip01_' + s + '_Foot'];
      const toeBone = B['Bip01_' + s + '_Toe0'] || B['Bip01_' + s + '_Toe1'] || B['LeftToe_End'] || B['RightToe_End'];
      if (!foot) continue;
      _ftAnkle.setFromMatrixPosition(foot.matrixWorld);
      if (toeBone) _ftToe.setFromMatrixPosition(toeBone.matrixWorld);
      else {
        // Fallback: the foot's local forward is +Z; keep the point modest so it
        // can never invent an absurd foot length.
        _ftToe.copy(_ftAnkle).add(new THREE.Vector3(Math.sin(ch.yaw || 0), 0, Math.cos(ch.yaw || 0)).multiplyScalar(0.12 * sc));
      }
      const fwd = new THREE.Vector3(_ftToe.x - _ftAnkle.x, 0, _ftToe.z - _ftAnkle.z);
      if (fwd.lengthSq() < 1e-6) fwd.set(Math.sin(ch.yaw || 0), 0, Math.cos(ch.yaw || 0));
      fwd.normalize();
      const heel = new THREE.Vector3(_ftAnkle.x - fwd.x * 0.075 * sc, _ftAnkle.y, _ftAnkle.z - fwd.z * 0.075 * sc);
      const rollY = ch.anim && ch.anim.footRollWeight ? ch.anim.footRollWeight() : 1;
      const cornerY = Math.min(_ftAnkle.y, _ftToe.y) + (ch.renderY || 0) - rollY * 0.04 * sc;
      sidePts[s] = { ankle: _ftAnkle.clone(), toe: _ftToe.clone(), heel, fwd: fwd.clone(), y: cornerY };
      if (cornerY < lowestY) { lowestY = cornerY; lowestSide = s; }
    }
    if (!lowestSide) return;
    // Decide whether the lowest foot is bearing weight. The clip's lower sole
    // is the candidate; the other foot releases once it lifts clearly above it.
    const contactThreshold = 0.055 * sc;
    for (const s of ['L', 'R']) {
      const c = ch.footContacts[s];
      if (!c) continue;
      // The foot that is not the current lowest/weight-bearing one is released
      // (after a short fade window). It is never left pinned while swinging.
      if (s !== lowestSide) {
        if (!c.releasing) { c.releasing = true; c.releaseAt = this.time; }
        if (this.time - c.releaseAt > 0.075) {
          this._completeFootContact(ch, c);
          ch.footContacts[s] = null;
        }
      }
    }
    const activeSide = lowestSide;
    const p = sidePts[activeSide];
    if (!p) return;
    let c = ch.footContacts[activeSide];
    // A still-releasing contact or one whose anchor is no longer near the
    // actual ankle is stale: land a fresh contact at the current foot rather
    // than snapping the leg back to an old world point.
    if (c) {
      const stale = c.releasing || Math.hypot(p.ankle.x - c.anchor.x, p.ankle.z - c.anchor.z) > 0.11;
      if (stale) { this._completeFootContact(ch, c); ch.footContacts[activeSide] = null; c = null; }
    }
    if (!c) {
      // Land: lock the heel-to-ankle offset and toe world point. The foot's
      // current world orientation is kept so no authored foot roll is lost.
      const foot = B['Bip01_' + activeSide + '_Foot'];
      const q = new THREE.Quaternion();
      if (foot) q.setFromRotationMatrix(_ftMatrix.extractRotation(foot.matrixWorld));
      const ankleY = Math.max(groundY + 0.06 * sc, Math.min(groundY + 0.15 * sc, p.ankle.y));
      c = ch.footContacts[activeSide] = {
        side: activeSide, locked: true, since: this.time, landing: { x: p.ankle.x, y: p.ankle.y, z: p.ankle.z },
        ankleTarget: { x: p.ankle.x, y: ankleY, z: p.ankle.z },
        heelPos: { x: p.heel.x, y: p.heel.y, z: p.heel.z },
        toePos: { x: p.toe.x, y: p.toe.y, z: p.toe.z },
        heelOffset: { x: p.heel.x - p.ankle.x, y: p.heel.y - p.ankle.y, z: p.heel.z - p.ankle.z },
        toeOffset: { x: p.toe.x - p.ankle.x, y: p.toe.y - p.ankle.y, z: p.toe.z - p.ankle.z },
        footQuat: q.clone(), mode: 'heel', maxSlip: 0, lastSlip: 0, cornerYAtLanding: p.y,
        target: { x: p.ankle.x, y: groundY + 0.105 * sc, z: p.ankle.z }
      };
      c.footQuatInv = q.clone().invert();
      c.anchor = { x: p.ankle.x, z: p.ankle.z };
    }
    // Turn / obstacle: only the bearing foot is locked; others release and the
    // clip may swing freely. The foot target moves from heel to toe pivot as
    // stance time passes, keeping the pivot itself fixed.
    const age = Math.max(0, this.time - c.since);
    const stance = STANCE_TIME[cur] || 0.52;
    const u = Math.max(0, Math.min(1, age / stance));
    const ankleWorld = p.ankle;
    c.ankleTarget = { x: c.anchor.x, y: c.ankleTarget.y, z: c.anchor.z };
    let target = { x: c.ankleTarget.x, y: c.ankleTarget.y, z: c.ankleTarget.z };
    _ftQFoot.copy(c.footQuat);
    if (u > 0.55) {
      // Roll over the toe: rotate the foot about its right axis while pinning
      // the toe anchor in world space.
      const r = Math.min(1, (u - 0.55) / 0.35);
      const roll = r * r * (3 - 2 * r) * 0.52;
      // Roll about the foot's own right axis (perpendicular to the foot's
      // forward), so forward, backward and strafed steps all pivot the sole
      // over the toe rather than about the body's axis.
      const fwdX = p.fwd ? p.fwd.x : Math.sin(ch.yaw || 0), fwdZ = p.fwd ? p.fwd.z : Math.cos(ch.yaw || 0);
      const right = new THREE.Vector3(fwdZ, 0, -fwdX);
      const qRoll = new THREE.Quaternion().setFromAxisAngle(right, roll);
      _ftQFoot.premultiply(qRoll);
      const off = new THREE.Vector3(c.toeOffset.x, c.toeOffset.y, c.toeOffset.z).applyQuaternion(qRoll);
      target = {
        x: c.toePos.x - off.x,
        y: Math.max(groundY + 0.045 * sc, Math.min(groundY + 0.19 * sc, c.toePos.y - off.y)),
        z: c.toePos.z - off.z
      };
      c.mode = 'toe';
    } else if (u < 0.25) c.mode = 'heel'; else c.mode = 'flat';
    c.target = target;
    // Unreachable target: apply a bounded visual pelvis correction before IK
    // instead of stretching the calf or flipping the knee.
    const thigh = B['Bip01_' + activeSide + '_Thigh'];
    if (thigh) {
      _ftHip.setFromMatrixPosition(thigh.matrixWorld);
      _ftKnee.setFromMatrixPosition(B['Bip01_' + activeSide + '_Calf'].matrixWorld);
      _ftAnkle.setFromMatrixPosition(B['Bip01_' + activeSide + '_Foot'].matrixWorld);
      const reach = _ftHip.distanceTo(_ftKnee) + _ftKnee.distanceTo(_ftAnkle);
      ch._legReach = reach;
      const dist = Math.hypot(target.x - _ftHip.x, target.y - _ftHip.y, target.z - _ftHip.z);
      if (reach && dist > reach - 0.008) {
        // Shift the visual pelvis along the hip-to-target line (including a
        // small crouch) so the locked foot stays reachable without stretching
        // the calf or sliding the contact across the floor.
        const need = Math.min(0.07, dist - (reach - 0.008));
        const dx = (target.x - _ftHip.x) / (dist || 1);
        const dy = (target.y - _ftHip.y) / (dist || 1);
        const dz = (target.z - _ftHip.z) / (dist || 1);
        if (!ch.pelvisOffset) ch.pelvisOffset = { x: 0, y: 0, z: 0 };
        if (!Number.isFinite(ch.pelvisOffset.y)) ch.pelvisOffset.y = 0;
        ch.pelvisOffset.x = Math.max(-0.09, Math.min(0.09, ch.pelvisOffset.x + dx * need));
        ch.pelvisOffset.y = Math.max(-0.075, Math.min(0.015, ch.pelvisOffset.y + dy * need));
        ch.pelvisOffset.z = Math.max(-0.09, Math.min(0.09, ch.pelvisOffset.z + dz * need));
        ch.group.position.x = (ch.renderX ?? ch.x) + ch.pelvisOffset.x;
        ch.group.position.y = baseGroupY + ch.pelvisOffset.y;
        ch.group.position.z = (ch.renderZ ?? ch.z) + ch.pelvisOffset.z;
        ch.group.updateMatrixWorld(true);
        ch.rootCorrection = { x: +ch.pelvisOffset.x.toFixed(4), y: +ch.pelvisOffset.y.toFixed(4), z: +ch.pelvisOffset.z.toFixed(4) };
      }
    }
    const weight = c.releasing ? Math.max(0, 1 - (this.time - c.releaseAt) / 0.075) : 1;
    let err = this._solveLegTo(ch, activeSide, target, _ftQFoot, weight);
    // Close any remaining horizontal reach miss with a bounded visual pelvis
    // shift and re-solve the leg, so the locked contact stays on its world
    // point instead of letting the ankle slip toward the body.
    if (weight >= 0.999) {
      _ftAnkle.setFromMatrixPosition(B['Bip01_' + activeSide + '_Foot'].matrixWorld);
      const missX = target.x - _ftAnkle.x, missZ = target.z - _ftAnkle.z;
      if (Math.hypot(missX, missZ) > 0.003) {
        if (!ch.pelvisOffset) ch.pelvisOffset = { x: 0, y: 0, z: 0 };
        const px = Math.max(-0.09, Math.min(0.09, ch.pelvisOffset.x + missX));
        const pz = Math.max(-0.09, Math.min(0.09, ch.pelvisOffset.z + missZ));
        if (px !== ch.pelvisOffset.x || pz !== ch.pelvisOffset.z) {
          ch.pelvisOffset.x = px; ch.pelvisOffset.z = pz;
          ch.group.position.x = (ch.renderX ?? ch.x) + px;
          ch.group.position.z = (ch.renderZ ?? ch.z) + pz;
          ch.group.updateMatrixWorld(true);
          err = this._solveLegTo(ch, activeSide, target, _ftQFoot, weight);
          ch.rootCorrection = { x: +px.toFixed(4), y: +(ch.pelvisOffset.y || 0).toFixed(4), z: +pz.toFixed(4) };
        }
      }
    }
    // Slip is measured from the resolved ankle against the locked target only
    // while the foot bears weight; release frames are free swing, not slip.
    _ftAnkle.setFromMatrixPosition(B['Bip01_' + activeSide + '_Foot'].matrixWorld);
    const slip = c.releasing ? (c.lastSlip || 0) : Math.hypot(_ftAnkle.x - target.x, _ftAnkle.z - target.z);
    c.lastSlip = Math.max(c.lastSlip || 0, slip);
    c.maxSlip = Math.max(c.maxSlip || 0, slip);
    c.reachError = Number.isFinite(err) ? +err.toFixed(4) : null;
    c.weight = +weight.toFixed(3);
    c.age = +age.toFixed(3);
    ch.footContacts[activeSide] = c;
    ch.footPlantContact = { side: activeSide, mode: c.mode, target, slip: +slip.toFixed(4), reachError: c.reachError };
    // The other foot stays free (no lock) during swing, so a turn or sidestep
    // never pins it to the floor.
  }

  _fixedStep(h) {
    const perfStep0 = perfNow();
    for (const ch of this.list) {
      if (!ch.previousPosition) ch.previousPosition = { x: ch.x, z: ch.z };
      ch.previousPosition.x = ch.x; ch.previousPosition.z = ch.z;
      ch.previousYaw = ch.yaw;
      if (ch.actor) ch.previousBodyY = this.physics.position(ch.actor).y;
    }
    this.time += h; this.stepIndex++;
    if (this.work) this.work.setTime(this.time);
    const p = this.player;
    // One clock for every person: animation phase and one-shot completion
    // advance by the same fixed simulation step regardless of render cadence,
    // LOD divisor or whether fast-forward simulation is running.
    for (const ch of this.list) {
      if (ch.spawned === false) continue;
      ch.animationAccum = (ch.animationAccum || 0) + h;
      if (ch.anim) ch.anim.tickOneShot(h);
      if (ch.pendingDialogue && !ch.dialogueActive && !ch.situation && ch.anim && !ch.anim.busy()) {
        const d = ch.pendingDialogue;
        this._enterDialogueNow(ch, d.faceX, d.faceZ);
      }
    }
    const perfAi0 = perfNow();
    const aiBudget = Math.max(1, (this.crowdBudget || crowdBudget(this.profile ? this.profile.id : 'low')).maxAiUpdates || 16);
    const due = [];
    for (const ch of this.list) {
      if (ch.spawned === false) continue;
      if (ch.isPlayer || !ch.sm || ch.dialogueActive) continue;
      ch.aiAccum = (ch.aiAccum || 0) + h;
      const interval = h * Math.max(1, ch.lodDiv || 1, ch.aiDiv || 1);
      if (ch.aiAccum + 1e-9 < interval) continue;
      due.push(ch);
    }
    if (due.length > aiBudget) {
      due.sort((a, b) => (b.crowdPriority || 0) - (a.crowdPriority || 0) || a.id - b.id);
      this.crowdStats.aiSkipped += due.length - aiBudget;
    }
    const updateCount = Math.min(due.length, aiBudget);
    for (let i = 0; i < updateCount; i++) {
      const ch = due[i];
      const elapsed = ch.aiAccum;
      ch.aiAccum = 0;
      ch.sm.update(elapsed);
      if (ch.motionStats) ch.motionStats.aiUpdates++;
      this.crowdStats.aiUpdates++;
    }
    this._perfPush('ai', perfNow() - perfAi0);
    const perfCrowd0 = perfNow();
    if (p) this._movePlayer(h);
    if (this.crowd) this.crowd.update(h);
    // Motion warps (jump arcs, hops, landing corrections) and NPC three-part
    // jumps advance before the crowd steering, which stands down while either
    // owns the body.
    for (const ch of this.list) {
      if (ch.motionWarp) this._advanceWarp(ch, h);
      if (ch.jumpState && !ch.isPlayer) this._stepJump(ch, h);
    }
    for (const ch of this.list) if (!ch.isPlayer && ch.spawned !== false) this._applyCrowdMovement(ch, h);
    const perfPhys0 = perfNow();
    this.physics.step();
    this._perfPush('physics', perfNow() - perfPhys0);
    this.fixedSteps++;
    this._updateDynamicObstacles(h);
    for (const ch of this.list) if (!ch.isPlayer && ch.spawned !== false) this._postStep(ch, h);
    const perfAi1 = perfNow();
    this._tickBrains(h);
    this._perfPush('ai', perfNow() - perfAi1);
    this._updatePerception();
    this._updateInteractions();
    this._updateDoors(h);
    this._tickInteractionPlanner(h);
    this._perfPush('crowd', perfNow() - perfCrowd0);
    this.motionDiagnostics.recordStep(this.time, this.list);
    this._perfPush('step', perfNow() - perfStep0);
  }

  _perfPush(key, ms) {
    const arr = this.perfSamples && this.perfSamples[key];
    if (!arr || !Number.isFinite(ms)) return;
    arr.push(ms);
    if (arr.length > (this.perfCap || 240)) arr.shift();
  }

  perfSummary() {
    const out = {};
    for (const k of Object.keys(this.perfSamples || {})) out[k] = perfStat(this.perfSamples[k]);
    return out;
  }

  /* Measured character-subsystem performance counters. `info` may carry the
     renderer counters (draw calls, triangles, GPU memory, FPS, heap) from the
     page; without them the renderer rows stay unmeasured instead of guessed. */
  perfReport(info = {}) {
    const times = this.perfSummary();
    const r = info || {};
    let skinnedMeshes = 0, meshes = 0, skinnedTriangles = 0, bones = 0;
    for (const ch of this.list) {
      const root = ch.model || ch.group;
      if (!root) continue;
      root.traverse((o) => {
        if (!o.isMesh) return;
        if (o.isSkinnedMesh) {
          skinnedMeshes++;
          const g = o.geometry;
          const n = g ? (g.index ? g.index.count : (g.attributes && g.attributes.position ? g.attributes.position.count : 0)) : 0;
          skinnedTriangles += (n || 0) / 3;
        } else meshes++;
      });
      bones += Object.keys(ch.bones || {}).length;
    }
    const heap = r.heapMB !== undefined ? r.heapMB
      : (typeof performance !== 'undefined' && performance.memory && performance.memory.usedJSHeapSize
        ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null);
    const measured = {
      simMsP95: times.step ? times.step.p95 : null,
      animMsP95: times.anim ? times.anim.p95 : null,
      physicsMsP95: times.physics ? times.physics.p95 : null,
      crowdMsP95: times.crowd ? times.crowd.p95 : null,
      aiMsP95: times.ai ? times.ai.p95 : null,
      facialMsP95: times.facial ? times.facial.p95 : null,
      drawCalls: Number.isFinite(r.drawCalls) ? r.drawCalls : null,
      triangles: Number.isFinite(r.triangles) ? r.triangles : null,
      textures: Number.isFinite(r.textures) ? r.textures : null,
      geometries: Number.isFinite(r.geometries) ? r.geometries : null,
      skinnedMeshes, bones,
      heapMB: heap,
      characters: this.list.length
    };
    const crowd = this.crowdReport();
    return {
      profile: this.profile ? this.profile.id : 'low',
      measured, times,
      samples: Object.fromEntries(Object.entries(this.perfSamples || {}).map(([k, v]) => [k, v.length])),
      meshes, skinnedTriangles: Math.round(skinnedTriangles),
      crowd: { counts: crowd.counts, spawned: crowd.spawned, proxies: crowd.proxies, withinBudget: crowd.withinBudget, budget: crowd.budget },
      renderer: r,
      fps: Number.isFinite(r.fps) ? r.fps : null
    };
  }

  /* Brains drift their needs and, when a planner is configured, may revise high
     level goals at a very slow cadence. The decisions themselves happen at the
     behaviour's decision points (see behaviors/employee.js), never per frame. */
  _tickBrains(h) {
    this.brainAccum += h;
    if (this.brainAccum < 0.25) return;
    const step = this.brainAccum;
    this.brainAccum = 0;
    const planner = plannerInfo().configured;
    // Utility AI think ticks and situational reactions run on their own
    // staggered cadence (ticket 2ec66f69) before the needs drift.
    this._updateUtilitySituations();
    const budget = this.crowdBudget || crowdBudget(this.profile ? this.profile.id : 'low');
    const farInterval = budget.brainFarInterval || 0.9;
    for (const ch of this.list) {
      if (!ch.brain || ch.spawned === false) continue;
      // Far-tier brains think less often (low-frequency behaviour update).
      if ((ch.aiDiv || 1) >= 3 && this.time - (ch.lastBrainAt || -999) < farInterval) {
        this.crowdStats.brainSkipped++;
        continue;
      }
      ch.lastBrainAt = this.time;
      ch.brain.tick(step, { time: this.time });
      this.crowdStats.brainTicks++;
      if (planner && this.time - (ch.lastPlanTry || 0) > 90) {
        ch.lastPlanTry = this.time;
        this.planCalls++;
        const p = ch.brain.requestPlan({ time: this.time, room: { identity: this.identityId, dept: this.deptId, people: this.list.length } });
        if (p && typeof p.catch === 'function') p.catch(() => { /* local behaviour is unaffected */ });
      }
    }
    if (this.events) this.events.update(this.list, this.time);
  }

  _movePlayer(h) {
    const p = this.player;
    if (p.warpStep) { p.warpStep = false; return; }
    const inp = this.input;
    const fIn = inp.f || 0, sIn = inp.s || 0;
    // A fall / get-up owns the body: the capsule stays put while the reaction
    // physics tips it over and lifts it back up; movement input resumes after.
    if (p.reaction && p.reaction.blocksFootPlant()) {
      p.vx = 0; p.vz = 0; p.speed = 0; p.pvx = 0; p.pvz = 0; p.prevSpeed = 0;
      p.grounded = true;
      if (p.anim) p.anim.setSpeed(0);
      return;
    }
    // A smart-object interaction owns the body while it plays: no walking or
    // jumping; movement input cancels it gracefully.
    if (p.smartInteraction) {
      if (Math.hypot(fIn, sIn) > 0.15 || inp.jump) {
        this.cancelInteraction(p, 'move');
      } else {
        p.vx = 0; p.vz = 0; p.speed = 0; p.pvx = 0; p.pvz = 0; p.prevSpeed = 0;
        if (p.anim) p.anim.setSpeed(0);
        return;
      }
    }
    const crouching = !!inp.crouch && !p.jumpState;
    p.crouched = crouching && p.grounded;
    let tvx = 0, tvz = 0;
    if (inp.canMove && !p.hold) {
      const fwdX = -Math.sin(inp.yaw), fwdZ = -Math.cos(inp.yaw);
      const rightX = Math.cos(inp.yaw), rightZ = -Math.sin(inp.yaw);
      let mx = fwdX * fIn + rightX * sIn; let mz = fwdZ * fIn + rightZ * sIn;
      const rawMag = Math.min(1, Math.hypot(fIn, sIn));
      const ml = Math.hypot(mx, mz);
      // Apply the analog magnitude exactly once: direction is normalised and
      // the (curved) pressure scales speed. Previously a sub-unit stick vector
      // was normalised by the vector length and then multiplied by mag again.
      if (ml > 1e-5) { mx /= ml; mz /= ml; }
      const speed = (inp.sprint ? PHYS.player.runSpeed : PHYS.player.walkSpeed) * (p.crouched ? 0.55 : 1);
      tvx = mx * speed * rawMag; tvz = mz * speed * rawMag;
    }
    const accel = 1 - Math.exp(-(inp.canMove ? PHYS.player.accel : PHYS.player.decel) * h);
    p.vx = (p.vx || 0) + (tvx - (p.vx || 0)) * accel;
    p.vz = (p.vz || 0) + (tvz - (p.vz || 0)) * accel;
    if (Math.abs(p.vx) < 0.01) p.vx = 0;
    if (Math.abs(p.vz) < 0.01) p.vz = 0;
    const prevX = p.x, prevZ = p.z;
    const res = this.physics.moveCharacter(p.actor, p.vx * h, -0.06, p.vz * h);
    // A standing player stays planted: no movement input (even when controls are
    // enabled, e.g. turning in place) must not let a passing NPC's capsule drag
    // the idle body across the floor.
    const noMove = !inp.canMove || (Math.abs(inp.f || 0) < 1e-4 && Math.abs(inp.s || 0) < 1e-4);
    const idle = noMove && p.vx === 0 && p.vz === 0;
    if (idle) {
      p.x = prevX; p.z = prevZ; p.grounded = res.grounded; p.collisions = res.collisions;
      if (p.actor) this.physics.teleportCharacter(p.actor, prevX, res.y, prevZ);
      p.speed = 0; p.pvx = 0; p.pvz = 0;
    } else {
      p.x = res.x; p.z = res.z; p.grounded = res.grounded; p.collisions = res.collisions;
    }
    if (p.x === prevX && p.vx !== 0) p.vx *= 0.4;
    if (p.z === prevZ && p.vz !== 0) p.vz *= 0.4;
    const mx = p.x - prevX, mz = p.z - prevZ;
    p.speed = Math.hypot(mx, mz) / h;
    p.pvx = mx / h; p.pvz = mz / h;
    const prevSpeed = p.prevSpeed || 0;
    p.prevSpeed = p.speed;
    // Facing: strafing or backpedalling keeps the body on the camera axis so
    // the directional clips (StrafeLeft/Right, WalkBack) line up with the
    // input; pure forward movement turns the body toward the movement itself.
    const strafeIntent = Math.abs(sIn) > 0.15 && Math.abs(sIn) >= Math.abs(fIn) - 0.05;
    const backIntent = fIn < -0.15 && !strafeIntent;
    if (p.speed > 0.12) {
      if (strafeIntent || backIntent) p.wantYaw = inp.yaw + Math.PI;
      else p.wantYaw = Math.atan2(-mx, -mz) + Math.PI;
    } else if (inp.canMove && !p.hold) p.wantYaw = inp.yaw + Math.PI;
    // A turn in place is bounded (6.5/s exponential approach, under the
    // 0.55 rad per 50 ms the Mission 03 turn test allows, instead of the
    // 0.63 rad a 9.5/s approach gave from a quarter turn away). The angular
    // speed is also capped so a reversal from any angle stays bounded per frame.
    const diff = angleTo(p.yaw, p.wantYaw);
    const maxTurn = 6 * h;
    p.yaw += Math.max(-maxTurn, Math.min(maxTurn, diff * Math.min(1, h * 6.5)));
    const jumpPressed = !!inp.jump;
    if (p.anim) {
      // Jump state machine: JumpStart → airborne JumpAir with a visual arc →
      // JumpLand, then back to the grounded locomotion state.
      if (jumpPressed && !p.jumpHeld && p.grounded && !p.jumpState && !p.seat) {
        p.jumpState = { t: 0 };
        p.jumpY = 0;
        p.crouched = false;
        p.anim.play('JumpStart', 0.08);
        p.gait = 'JumpStart'; p.gaitTarget = null;
      }
      p.jumpHeld = jumpPressed;
      if (p.jumpState) {
        p.jumpState.t += h;
        const t = p.jumpState.t;
        const v0 = JUMP_G * JUMP_AIR / 2;
        if (t < JUMP_TAKEOFF) {
          p.jumpY = 0;
        } else if (t < JUMP_TAKEOFF + JUMP_AIR) {
          const ta = t - JUMP_TAKEOFF;
          p.jumpY = Math.max(0, v0 * ta - 0.5 * JUMP_G * ta * ta);
          if (p.anim.current !== 'JumpAir') { p.anim.play('JumpAir', 0.12); p.gait = 'JumpAir'; }
        } else if (t < JUMP_TAKEOFF + JUMP_AIR + JUMP_LAND) {
          p.jumpY = 0;
          if (p.anim.current !== 'JumpLand') { p.anim.play('JumpLand', 0.1); p.gait = 'JumpLand'; }
        } else {
          p.jumpY = 0; p.jumpState = null;
          const rest = p.crouched ? 'CrouchIdle' : 'Idle';
          p.anim.play(rest, 0.18); p.gait = rest; p.gaitTarget = null;
        }
        if (p.jumpState) { p.anim.setSpeed(p.speed); return; }
      }
      const sp = p.speed;
      // A collision impact at speed is a stumble (weighted decel when the
      // speed dropped without a contact flag); it plays once and hands back
      // to the gait controller.
      const impact = prevSpeed > 0.8 && sp < prevSpeed * 0.45;
      if (impact && sp > 0.14 && !LOCO_TRANSITIONS.includes(p.anim.current)) {
        if (res.collisions > 0 && this.time - (p.lastStumbleAt || -9) > 2.2 && p.anim.available('Stumble')) {
          p.lastStumbleAt = this.time;
          p.anim.play('Stumble', 0.07);
          p.gait = 'Stumble'; p.gaitTarget = null;
        } else if (prevSpeed > 1.3 && p.anim.available('Decel')) {
          p.anim.play('Decel', 0.08);
          p.gait = 'Decel'; p.gaitTarget = null;
        }
      }
      let locF = 1, locR = 0;
      if (!p.crouched && (strafeIntent || backIntent)) {
        const m = Math.hypot(fIn, sIn);
        locF = m > 1e-4 ? fIn / m : 1; locR = m > 1e-4 ? sIn / m : 0;
      }
      const want = sp > 0.14
        ? p.anim.resolve(sp, locF, locR, { crouch: p.crouched, current: p.anim.current })
        : (p.crouched ? 'CrouchIdle' : 'Idle');
      const remainingTurn = angleTo(p.yaw, p.wantYaw);
      const turnNeeded = !p.crouched && sp < 0.12 && Math.abs(remainingTurn) > 0.22;
      const cur = p.anim.current;
      if (turnNeeded && (cur !== 'Turn' || p.anim.finishedOneShot())) {
        p.turnDirection = remainingTurn < 0 ? 'left' : 'right';
        p.anim.play('Turn', 0.16);
        p.gait = 'Turn';
      } else if (cur === 'Turn' && !p.anim.finishedOneShot()) {
        // Let the authored turn finish; yaw remains owned by the bounded body turn.
      } else if (LOCO_TRANSITIONS.includes(cur)) {
        if (p.anim.finishedOneShot()) {
          const nextGait = p.gaitTarget || want;
          p.anim.play(nextGait, nextGait === 'Idle' || nextGait === 'CrouchIdle' ? 0.2 : 0.14);
          p.gait = nextGait; p.gaitTarget = null;
        } else if (want !== 'Idle' && want !== 'CrouchIdle' && !p.gaitTarget) {
          p.gaitTarget = want;
        }
      } else if (want !== p.gait || cur !== want) {
        const isMove = want !== 'Idle' && want !== 'CrouchIdle';
        const wasIdle = p.gait === 'Idle' || p.gait === 'CrouchIdle' || cur === 'Idle' || cur === 'CrouchIdle';
        if (isMove && wasIdle) {
          // Sprint input leaves the ground with the Accel blend (Idle → Jog)
          // and goes straight to the high-speed gaits; a normal start uses the
          // weighted StartWalk (and degrades through Walk → Jog as speed rises).
          let startTarget = null;
          if (inp.sprint && !p.crouched && FORWARD_GAITS.includes(want)) {
            startTarget = p.anim.resolve((inp.sprint ? PHYS.player.runSpeed : PHYS.player.walkSpeed), locF, locR, { crouch: false, current: 'Walk' });
          }
          if (startTarget && startTarget !== 'Walk' && p.anim.available('Accel')) {
            p.anim.play('Accel', 0.1);
            p.gait = 'Accel'; p.gaitTarget = startTarget;
          } else if (want === 'Walk') {
            p.anim.play('StartWalk', 0.12);
            p.gait = 'StartWalk'; p.gaitTarget = want;
          } else if (FORWARD_GAITS.includes(want) && p.anim.available('Accel')) {
            p.anim.play('Accel', 0.1);
            p.gait = 'Accel'; p.gaitTarget = want;
          } else {
            p.anim.play(want, 0.16);
            p.gait = want;
          }
        } else if (!isMove && sp < 0.22 && !wasIdle && p.gait !== 'CrouchWalk') {
          const high = ['Jog', 'Run', 'Sprint'].includes(p.gait) || ['Jog', 'Run', 'Sprint'].includes(cur);
          const stopClip = high && p.anim.available('Decel') ? 'Decel' : 'StopWalk';
          if (p.anim.available(stopClip)) {
            p.anim.play(stopClip, 0.12);
            p.gait = stopClip; p.gaitTarget = want;
          } else {
            p.anim.play(want, 0.2);
            p.gait = want;
          }
        } else {
          p.anim.play(want, want === 'Idle' || want === 'CrouchIdle' ? 0.24 : 0.18);
          p.gait = want;
        }
      }
      p.anim.setSpeed(sp);
    } else {
      p.jumpHeld = jumpPressed;
    }
  }

  /* Central forward-gait choice (kept for callers of the old helper): the
     unified controller resolves Walk → Jog → Run → Sprint from velocity and
     heading, with stride matching and hysteresis on every boundary. */
  _selectGait(ch, speed, fwd = 1, right = 0) {
    if (ch.anim && ch.anim.resolve) return ch.anim.resolve(speed, fwd, right, { crouch: !!ch.crouched, current: ch.anim.current });
    const walkSpeed = ch.walkClipSpeed || ch.walkSourceSpeed || 1.2;
    const up = walkSpeed * 1.35;
    const down = up * 0.9;
    if (speed > up) return 'Run';
    if (ch.anim && ch.anim.current === 'Run' && speed > down) return 'Run';
    return 'Walk';
  }

  /* Central gait selector after physics: behaviours only state intent, this
     controller owns the visible locomotion state, the weighted transitions
     (StartWalk / Accel / StopWalk / Decel / Turn / Stumble) and the
     actual-speed time scale. Actual speed beats desired speed when the body
     is slowed by an obstacle or a yield. */
  _updateLocomotionClip(ch, want, h) {
    if (!ch.anim) return;
    if (ch.situation) return;
    if (ch.reaction && ch.reaction.blocksFootPlant()) return;
    const cur = ch.anim.current;
    if (LOCO_TRANSITIONS.includes(cur)) {
      if (want && want !== 'Idle') ch.gaitTarget = want;
      if (!ch.anim.finishedOneShot()) { ch.anim.setSpeed(ch.speed); return; }
      const next = ch.gaitTarget || want || 'Idle';
      ch.gaitTarget = null;
      ch.anim.play(next, next === 'Idle' || next === 'CrouchIdle' ? 0.2 : 0.14);
      ch.gait = next; ch.anim.setSpeed(ch.speed);
      return;
    }
    const wantState = ch.anim.resolveState(want);
    if (wantState === cur) { ch.gait = wantState; ch.anim.setSpeed(ch.speed); return; }
    // Start/Stop weight shifts are for the player, employees and seated cast;
    // background patrol walkers keep their loop (their route has no stops to
    // gather from) and existing patrol checks still read Walk throughout.
    const useWeightedStartStop = ch.isPlayer || ch.employee || (ch.role !== 'walker' && ch.spec && ch.spec.activity !== 'walk');
    const movingFromIdle = LOCO_IDLE_STATES.includes(cur) && GROUND_GAITS.includes(wantState);
    if (useWeightedStartStop && movingFromIdle) {
      if (wantState === 'Walk') {
        ch.gaitTarget = wantState;
        ch.anim.play('StartWalk', 0.1);
        ch.gait = 'StartWalk';
        return;
      }
      if (FORWARD_GAITS.includes(wantState) && ch.anim.available('Accel')) {
        ch.gaitTarget = wantState;
        ch.anim.play('Accel', 0.1);
        ch.gait = 'Accel';
        return;
      }
      ch.anim.play(wantState, 0.14);
      ch.gait = wantState;
      ch.anim.setSpeed(ch.speed);
      return;
    }
    if (useWeightedStartStop && LOCO_IDLE_STATES.includes(wantState) && GROUND_GAITS.includes(cur)) {
      const high = ['Jog', 'Run', 'Sprint'].includes(cur);
      const stopClip = high && ch.anim.available('Decel') ? 'Decel' : 'StopWalk';
      if (ch.anim.available(stopClip)) {
        ch.gaitTarget = wantState;
        ch.anim.play(stopClip, 0.1);
        ch.gait = stopClip;
        return;
      }
    }
    ch.anim.play(wantState, wantState === 'Idle' || wantState === 'CrouchIdle' ? 0.22 : 0.16);
    ch.gait = wantState;
    ch.anim.setSpeed(ch.speed);
  }

  /* Held bodies (turning to a seat, waiting) still use the authored Turn clip
     when the facing error is real, while the capsule owns the yaw itself. */
  _updateHeldTurnClip(ch, h, diff) {
    if (!ch.anim) return;
    if (ch.smartInteraction) return;
    if (ch.situation) return;
    if (ch.reaction && ch.reaction.blocksFootPlant()) return;
    const cur = ch.anim.current;
    if (cur === 'Turn') {
      if (ch.anim.finishedOneShot()) { ch.anim.play('Idle', 0.16); ch.gait = 'Idle'; }
      ch.anim.setSpeed(0);
      return;
    }
    // Any other one-shot transition on a held body (Stumble, Accel, ...) plays
    // out at full speed and hands back to Idle when the controller finishes it.
    if (LOCO_TRANSITIONS.includes(cur)) {
      if (ch.anim.finishedOneShot()) { ch.anim.play('Idle', 0.18); ch.gait = 'Idle'; ch.gaitTarget = null; }
      return;
    }
    const state = ch.sm ? ch.sm.currentName : '';
    const freeForTurn = ['Idle'].includes(cur) && state !== 'observe' && state !== 'atStation';
    if (freeForTurn && Math.abs(diff) > 0.28) {
      ch.turnDirection = diff < 0 ? 'left' : 'right';
      ch.anim.play('Turn', 0.14);
      ch.gait = 'Turn';
    } else if (cur === 'Idle' && ch.anim.setSpeed) {
      ch.anim.setSpeed(0);
      // Slow breathing / gaze lives in the presentation layer; the base clip
      // remains Idle rather than being replaced by a looped Walk.
    } else if (!['Sit', 'StandUp', 'SitIdle', 'SitType', 'SitIdleTable', 'Type', 'Talk', 'Listen', 'Present', 'Interact'].includes(cur)) {
      ch.anim.setSpeed(0);
    }
  }

  /* Personal-space and right-of-way steering in front of the physics step.
     Everyone keeps to their own right for an oncoming body, the chosen side
     is committed while that body is still ahead (hysteresis, so a narrow
     doorway never flips left-right-left), carried items and shoulder width add
     to the clearance, and a blocked body slows or waits visibly. */
  _yieldSteer(ch, h, dx, dz) {
    const len = Math.hypot(dx, dz);
    const fx = len > 1e-6 ? dx / len : Math.sin(ch.yaw || 0);
    const fz = len > 1e-6 ? dz / len : Math.cos(ch.yaw || 0);
    const rx = -fz, rz = fx; // right vector when facing (fx, fz)
    let best = null, bestUrgency = 0, bestSide = 1, bestAhead = 0, bestClearance = 0;
    const others = this.list;
    for (const other of others) {
      if (other === ch) continue;
      const ox = other.x - ch.x, oz = other.z - ch.z;
      const d = Math.hypot(ox, oz);
      if (d < 1e-4 || d > 1.55) continue;
      const ahead = ox * fx + oz * fz;
      if (ahead < -0.05) continue;
      const lateral = ox * rx + oz * rz;
      const clearance = (ch.radius || 0.29) + (other.radius || 0.3) + 0.24 + (ch.carryRadius || 0) + (other.carryRadius || 0) * 0.4;
      if (Math.abs(lateral) > clearance + 0.35) continue;
      const blockedBySeat = other.seat && other.speed < 0.05;
      // A person already seated or standing still gets a wider berth.
      const seatPad = blockedBySeat ? 0.14 : 0;
      const near = 1 - Math.max(0, d - (clearance - 0.05 + seatPad)) / 0.8;
      const cone = 1 - Math.max(0, Math.abs(lateral) - 0.1) / (clearance + 0.4);
      let urgency = Math.max(0, Math.min(1, near)) * Math.max(0, Math.min(1, cone));
      if (other.isPlayer) urgency *= 1.12;
      if (urgency > bestUrgency) {
        const commit = ch.yieldInfo && ch.yieldInfo.blocking === other.id ? ch.yieldInfo.side : null;
        // Head-on / centred: keep right. If the other body is already to our
        // right, pass on their left; this single decision is then held.
        const side = commit !== null ? commit : (Math.abs(lateral) > 0.08 ? (lateral > 0 ? -1 : 1) : 1);
        best = other; bestUrgency = urgency; bestSide = side; bestAhead = ahead;
        bestClearance = clearance + seatPad;
      }
    }
    if (!best) {
      if (ch.yieldInfo && ch.yieldInfo.action !== 'clear') {
        ch.yieldInfo = { blocking: null, side: 0, action: 'clear', since: this.time };
      }
      return { dx, dz, factor: 1 };
    }
    const dBest = Math.hypot(best.x - ch.x, best.z - ch.z);
    const close = Math.max(0, Math.min(1, (bestClearance - dBest) / 0.45));
    const factor = close > 0.75 && bestAhead < bestClearance * 0.6 ? 0.18 : (close > 0.3 ? 0.55 : 1);
    const maxStep = ch.goal ? ch.goal.speed * h * 1.8 + 0.02 : len;
    // Sidestep relative to the actual crowd step, not the catch-up clamp: a
    // stationary obstacle ahead must curve the body around without launching
    // it sideways at several metres per second.
    const baseStep = Math.min(maxStep, len > 0.004 ? len : maxStep * 0.35);
    const steerStep = baseStep * 0.55 * bestUrgency;
    const blockId = best.id || (best.isPlayer ? 'player' : null);
    const sameBlock = ch.yieldInfo && ch.yieldInfo.blocking === blockId;
    // Hold the chosen lateral direction while this blocker stays ahead. Using
    // the current right vector each frame would orbit the obstacle forever as
    // the heading turns toward the goal.
    let sx = rx * bestSide, sz = rz * bestSide;
    if (sameBlock && Number.isFinite(ch.yieldInfo.vx) && Number.isFinite(ch.yieldInfo.vz) &&
        (Math.abs(ch.yieldInfo.vx) + Math.abs(ch.yieldInfo.vz)) > 0.1) {
      sx = ch.yieldInfo.vx; sz = ch.yieldInfo.vz;
    }
    let nx = dx * factor + sx * steerStep;
    let nz = dz * factor + sz * steerStep;
    const nl = Math.hypot(nx, nz);
    if (nl > maxStep) { nx = nx / nl * maxStep; nz = nz / nl * maxStep; }
    ch.yieldInfo = {
      blocking: blockId, side: bestSide, vx: sx, vz: sz,
      action: factor < 0.35 ? 'wait' : 'side-step',
      since: sameBlock ? (ch.yieldInfo.since || this.time) : this.time
    };
    return { dx: nx, dz: nz, factor };
  }

  _applyCrowdMovement(ch, h) {
    if (ch.motionWarp || ch.jumpState) { ch.speed = 0; ch.pvx = 0; ch.pvz = 0; return; }
    if (ch.warpStep) { ch.warpStep = false; return; }
    if (ch.spawned === false) return;
    if (ch.reaction && ch.reaction.blocksFootPlant()) {
      ch.speed = 0; ch.pvx = 0; ch.pvz = 0;
      return;
    }
    if (!ch.agent || ch.hold || !ch.goal) {
      if (ch.hold) {
        // A held body stays exactly where its behaviour put it. This includes a
        // sitter whose seat anchor lies inside the chair's collision box: running
        // the character controller here would treat that box as an obstacle and
        // shove the person out through the armrest every step. The actor body is
        // already placed by glideChar/teleportChar, so only facing and animation
        // run while held.
        ch.grounded = true;
        ch.speed = 0; ch.pvx = 0; ch.pvz = 0;
        // A held character still turns toward its wanted facing, at a limited
        // rate (turning in place: glancing around, turning to a chair).
        const diff = angleTo(ch.yaw, ch.wantYaw);
        if (Math.abs(diff) > 0.006) ch.yaw += diff * Math.min(1, h * 4.2);
        this._updateHeldTurnClip(ch, h, diff);
      }
      return;
    }
    let dx = 0, dz = 0;
    let squeeze = null;
    if (ch.navReenter) {
      // Physically open floor just outside the eroded NavMesh has no path from
      // an off-mesh start, so the crowd agent stops and the body can never
      // arrive. Walk the body back onto the mesh at walking speed, then hand
      // control to the agent again. This is a bounded step, not a teleport.
      const nr = ch.navReenter;
      const stepLen = Math.max(0.008, (ch.goal.speed || 1.25) * h);
      if (nr.mode === 'squeeze' && nr.remaining > 0) {
        const step = Math.min(nr.remaining, stepLen);
        dx = nr.dx * step; dz = nr.dz * step;
        squeeze = nr; nr.remaining -= step;
      } else {
        if (nr.mode === 'squeeze') nr.mode = 'target';
        dx = nr.x - ch.x; dz = nr.z - ch.z;
        const rd = Math.hypot(dx, dz);
        if (rd < 0.08) {
          this._resumeAgentOnMesh(ch);
        } else {
          const step = Math.min(rd, stepLen);
          dx = dx / rd * step; dz = dz / rd * step;
        }
      }
    }
    if (!ch.navReenter) {
      const ap = ch.agent.position();
      dx = ap.x - ch.x; dz = ap.z - ch.z;
      const d = Math.hypot(dx, dz);
      // The crowd can jump on a tile rebuild; the body never follows in one frame.
      // Distance is clamped to a bounded step and the agent is re-seated on the
      // physics body, so there is no in-frame teleport in ordinary play.
      const maxStep = ch.goal.speed * h * 1.8 + 0.02;
      if (d > maxStep) {
        dx = d > 1e-6 ? dx / d * maxStep : 0;
        dz = d > 1e-6 ? dz / d * maxStep : 0;
      }
      const steered = this._yieldSteer(ch, h, dx, dz);
      dx = steered.dx; dz = steered.dz;
    }
    const prevX = ch.x, prevZ = ch.z;
    let res;
    if (squeeze) {
      // The capsule is wedged in a gap narrower than itself, where the
      // controller resolves to zero movement. Slide visibly out along the
      // clear axis at walking speed, then re-seat the controller on the mesh.
      const nx = ch.x + dx, nz = ch.z + dz;
      ch.x = nx; ch.z = nz; ch.grounded = true;
      if (ch.actor) {
        const py = this.physics.position(ch.actor).y;
        this.physics.teleportCharacter(ch.actor, nx, Number.isFinite(py) ? py : PHYS.groundOffset + 0.002, nz);
      }
      res = { x: nx, z: nz, grounded: true, collisions: ch.collisions || 0 };
    } else {
      res = this.physics.moveCharacter(ch.actor, dx, -0.06, dz);
      ch.x = res.x; ch.z = res.z; ch.grounded = res.grounded; ch.collisions = res.collisions;
    }
    const mx = res.x - prevX, mz = res.z - prevZ;
    ch.speed = Math.hypot(mx, mz) / h;
    ch.pvx = mx / h; ch.pvz = mz / h;
    if (ch.speed > 0.05) ch.wantYaw = Math.atan2(-mx, -mz) + Math.PI;
    const diff = angleTo(ch.yaw, ch.wantYaw);
    ch.yaw += diff * Math.min(1, h * 6.5);
    // Keep the crowd agent on the body that was actually resolved by physics.
    if (ch.navReenter) {
      const nrNow = ch.navReenter;
      if (squeeze) {
        if (!nrNow.nextCheck || this.time >= nrNow.nextCheck) {
          nrNow.nextCheck = this.time + 0.1;
          const n = this.nav.nearestPoint(ch.x, ch.z);
          const dnav = n && n.success ? Math.hypot(n.point.x - ch.x, n.point.z - ch.z) : 9;
          if (dnav < 0.16) this._resumeAgentOnMesh(ch);
          else if (nrNow.remaining <= 0) {
            nrNow.mode = 'target';
            if (n && n.success) { nrNow.x = n.point.x; nrNow.z = n.point.z; }
            nrNow.blocked = 0; nrNow.nextCheck = this.time + 0.2;
          }
        }
      } else {
        if (ch.speed < 0.05) {
          nrNow.blocked = (nrNow.blocked || 0) + h;
          // The straight line to the nearest navmesh point can be behind a
          // collider (a body wedged in a gap narrower than its capsule). Find
          // the clear corridor axis and slide the body out along it.
          if (nrNow.blocked > 0.2) {
            nrNow.blocked = 0;
            const dir = this._escapeDirection(ch);
            if (dir) {
              nrNow.mode = 'squeeze'; nrNow.dx = dir.dx; nrNow.dz = dir.dz;
              nrNow.remaining = dir.distance; nrNow.nextCheck = 0;
            }
          }
        } else {
          nrNow.blocked = 0;
        }
        if (!nrNow.nextCheck || this.time >= nrNow.nextCheck) {
          nrNow.nextCheck = this.time + 0.2;
          const n = this.nav.nearestPoint(ch.x, ch.z);
          if (n && n.success && Math.hypot(n.point.x - ch.x, n.point.z - ch.z) < 0.16) {
            this._resumeAgentOnMesh(ch);
          }
        }
      }
    } else {
      const apNow = ch.agent.position();
      if (Math.hypot(res.x - apNow.x, res.z - apNow.z) > 0.18) {
        ch.agent.teleport({ x: ch.x, y: 0, z: ch.z });
        // Detour teleport drops the agent's corridor; without a fresh request
        // the crowd reports zero desired velocity while still far from the goal.
        if (ch.goal && !ch.hold) {
          ch.agent.maxSpeed = ch.goal.speed || 1.25;
          ch.agent.requestMoveTarget({ x: ch.goal.x, y: 0, z: ch.goal.z });
        }
      }
    }
    if (ch.anim) {
      if (ch.smartInteraction) {
        if ((ch.speed || 0) > 0.25) this.cancelInteraction(ch, 'move');
        else { ch.anim.setSpeed(0); return; }
      }
      // A walking state keeps its gait through a short stop-start (the crowd
      // agent braking at a waypoint or accelerating out of a pause) for a
      // short grace; only a body that stays stopped is Idle. Selection uses
      // the real velocity in the body's own frame: forward / backward /
      // strafing and the forward speed blend space.
      if (ch.speed < 0.05) ch.slowTime = (ch.slowTime || 0) + h; else ch.slowTime = 0;
      const cur = ch.anim.current;
      let want;
      if (ch.speed > 0.05) {
        const yaw = ch.yaw || 0;
        const fx = Math.sin(yaw), fz = Math.cos(yaw);
        const vx = ch.pvx || 0, vz = ch.pvz || 0;
        const localF = vx * fx + vz * fz;
        const localR = vx * (-Math.cos(yaw)) + vz * Math.sin(yaw);
        want = ch.anim.resolve(ch.speed, localF, localR, { crouch: !!ch.crouched, current: cur });
      } else if (GROUND_GAITS.includes(cur) && (ch.slowTime || 0) < 0.35) want = cur;
      else want = ch.crouched ? 'CrouchIdle' : 'Idle';
      this._updateLocomotionClip(ch, want, h);
    }
  }

  _resumeAgentOnMesh(ch) {
    ch.navReenter = null;
    ch.stuckTime = 0; ch.lastX = ch.x; ch.lastZ = ch.z;
    if (!ch.agent) return;
    ch.agent.teleport({ x: ch.x, y: 0, z: ch.z });
    if (ch.goal && !ch.hold) {
      ch.agent.maxSpeed = ch.goal.speed || 1.25;
      ch.agent.requestMoveTarget({ x: ch.goal.x, y: 0, z: ch.goal.z });
    }
  }

  _pointBlocked(x, z, overlaps) {
    const statics = this.physics && this.physics.statics ? this.physics.statics : [];
    for (const o of statics) {
      if (!o || o.tag === 'floor' || !Number.isFinite(o.y)) continue;
      if (1.0 < o.y - o.hh || 1.0 > o.y + o.hh) continue;
      const c = Math.cos(o.ry || 0), s = Math.sin(o.ry || 0);
      const dx = x - o.x, dz = z - o.z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      const ex = o.hw + 0.3, ez = o.hd + 0.3;
      if (Math.abs(lx) > ex || Math.abs(lz) > ez) continue;
      const depth = Math.min(ex - Math.abs(lx), ez - Math.abs(lz));
      const start = overlaps && overlaps.get(o);
      if (start === undefined) return true;
      if (depth > start.depth + 0.05) return true;
    }
    return false;
  }

  _escapeDirection(ch) {
    const statics = this.physics && this.physics.statics ? this.physics.statics : [];
    const overlaps = new Map();
    for (const o of statics) {
      if (!o || o.tag === 'floor' || !Number.isFinite(o.y)) continue;
      if (1.0 < o.y - o.hh || 1.0 > o.y + o.hh) continue;
      const c = Math.cos(o.ry || 0), s = Math.sin(o.ry || 0);
      const dx = ch.x - o.x, dz = ch.z - o.z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      const ex = o.hw + 0.3, ez = o.hd + 0.3;
      if (Math.abs(lx) <= ex && Math.abs(lz) <= ez) {
        overlaps.set(o, { depth: Math.min(ex - Math.abs(lx), ez - Math.abs(lz)) });
      }
    }
    let best = null, bestScore = Infinity;
    const maxDist = 4;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const ux = Math.cos(a), uz = Math.sin(a);
      let clear = 0, hitNav = 0, nextNav = 0.3;
      for (let d = 0.15; d <= maxDist + 1e-6; d += 0.15) {
        const x = ch.x + ux * d, z = ch.z + uz * d;
        if (this._pointBlocked(x, z, overlaps)) break;
        clear = d;
        if (d >= nextNav) {
          nextNav = d + 0.3;
          const n = this.nav.nearestPoint(x, z);
          if (n && n.success && Math.hypot(n.point.x - x, n.point.z - z) < 0.2) { hitNav = d; break; }
        }
      }
      if (clear < 0.35 && !hitNav) continue;
      let score = hitNav || (clear + 0.4);
      if (!hitNav) {
        const ex = ch.x + ux * clear, ez = ch.z + uz * clear;
        const n = this.nav.nearestPoint(ex, ez);
        if (n && n.success) score += Math.hypot(n.point.x - ex, n.point.z - ez);
      }
      if (score < bestScore) {
        bestScore = score;
        best = { dx: ux, dz: uz, distance: Math.min(3.2, hitNav ? hitNav + 0.18 : clear) };
      }
    }
    return best;
  }

  _postStep(ch, h) {
    // Stuck detection tries a deterministic nearby reachable waypoint and keeps
    // the character visible in place when no safe replan is available. The
    // recovery is a bounded step, never a teleport; the reason names the blocker.
    if (ch.spawned === false) return;
    if (ch.reaction && ch.reaction.active) {
      ch.stuckTime = 0; ch.lastX = ch.x; ch.lastZ = ch.z;
      return;
    }
    if (!ch.goal || ch.hold) {
      ch.stuckTime = 0; ch.lastX = ch.x; ch.lastZ = ch.z;
      return;
    }
    const d = Math.hypot(ch.x - ch.lastX, ch.z - ch.lastZ);
    if (d > 0.012) { ch.lastX = ch.x; ch.lastZ = ch.z; ch.stuckTime = 0; ch.recovered = false; return; }
    ch.stuckTime += h;
    if (ch.navReenter) { ch.stuckTime = 0; return; }
    // Detect a body that has been pushed or steered into a strip outside the
    // eroded NavMesh before blaming a static obstacle: from off-mesh there is
    // no path, so retrying waypoints alone would repeat forever.
    if (ch.stuckTime - h < 0.45 && ch.stuckTime >= 0.45) {
      const near = this.nav.nearestPoint(ch.x, ch.z);
      if (near && near.success) {
        const off = Math.hypot(near.point.x - ch.x, near.point.z - ch.z);
        if (off > 0.42) {
          ch.navReenter = {
            x: near.point.x, z: near.point.z, mode: 'target',
            blocked: 0, nextCheck: 0, since: this.time
          };
          ch.navReenterSince = this.time;
          if (ch.agent && ch.agent.resetMoveTarget) ch.agent.resetMoveTarget();
          if (ch.anim) this.setAnim(ch, 'Walk', 0.15);
          this.recoveries.push({
            id: ch.id, role: ch.role, time: +this.time.toFixed(2), count: ch.recoverCount || 0,
            teleported: false, action: 're-enter-navmesh', reason: 'off-navmesh', blocking: null,
            offMesh: +off.toFixed(2)
          });
          if (this.recoveries.length > 60) this.recoveries.shift();
          ch.stuckTime = 0; ch.lastX = ch.x; ch.lastZ = ch.z;
          return;
        }
      }
    }
    if (ch.stuckTime < 1.2) return;
    const yieldBlock = ch.yieldInfo && ch.yieldInfo.blocking ? ch.yieldInfo.blocking : null;
    if (yieldBlock && ch.stuckTime < 2.0) {
      ch.yieldInfo.action = 'wait-for-clearance';
      return;
    }
    ch.recoverCount = (ch.recoverCount || 0) + 1;
    const count = ch.recoverCount;
    let waypoint = null;
    let action = null;
    const blocker = yieldBlock ? this.byId.get(Number(yieldBlock)) || (this.player && this.player.id === yieldBlock ? this.player : null) : null;
    if (blocker) {
      // Blocked by a person: first take a visible step back away from them on
      // the NavMesh (never through a wall), then fall back to the ring search.
      const ax = ch.x - blocker.x, az = ch.z - blocker.z;
      const al = Math.hypot(ax, az) || 1;
      const bx = ch.x + (ax / al) * 0.52, bz = ch.z + (az / al) * 0.52;
      const n = this.nav.nearestPoint(bx, bz);
      if (n.success) {
        const d = Math.hypot(n.point.x - ch.x, n.point.z - ch.z);
        if (d > 0.28 && d < 0.85) {
          waypoint = { x: n.point.x, z: n.point.z };
          action = 'step-back';
        }
      }
    }
    for (let i = 0; i < 12 && !waypoint; i++) {
      const angle = (ch.id * 2.399963229728653) + i * Math.PI / 6;
      const radius = 0.42 + (i % 3) * 0.27;
      const n = this.nav.nearestPoint(ch.x + Math.cos(angle) * radius, ch.z + Math.sin(angle) * radius);
      if (!n.success || Math.hypot(n.point.x - ch.x, n.point.z - ch.z) < 0.30) continue;
      waypoint = { x: n.point.x, z: n.point.z };
      action = action || 'deterministic-replan';
    }
    if (!action) action = 'wait-for-clearance';
    this.recoveries.push({
      id: ch.id, role: ch.role, time: +this.time.toFixed(2), count,
      teleported: false, action, reason: yieldBlock ? 'blocked-by-person' : 'blocked-by-static',
      blocking: yieldBlock || null
    });
    if (this.recoveries.length > 60) this.recoveries.shift();
    if (waypoint && ch.agent) {
      // Walk to the nearby recovery waypoint first while keeping the
      // behaviour's real destination in ch.detour.resume. The walking state
      // then reaches the waypoint, arrived() restores the real goal, and the
      // recovery is never thrown away by an immediate replan to the same
      // blocked target.
      const resume = ch.detour && ch.detour.resume ? ch.detour.resume
        : { x: ch.goal.x, z: ch.goal.z, tol: ch.goal.tol, speed: ch.goal.speed };
      ch.detour = { resume, x: waypoint.x, z: waypoint.z, tol: ch.goal.tol, since: this.time };
      ch.goal.x = waypoint.x; ch.goal.z = waypoint.z;
      ch.agent.maxSpeed = ch.goal.speed || 1.25;
      ch.agent.requestMoveTarget({ x: waypoint.x, y: 0, z: waypoint.z });
      ch.recovered = false;
    }
    ch.recovered = action === 'wait-for-clearance' ? true : ch.recovered;
    ch.stuckTime = 0; ch.lastX = ch.x; ch.lastZ = ch.z;
  }

  _hasLineOfSight(a, b) {
    const fromY = (a.renderY || 0) + (a.height || 1.65) * 0.88;
    const toY = (b.renderY || 0) + (b.height || 1.65) * 0.88;
    for (const collider of this.physics.statics || []) {
      if (segmentHitsCollider(a.x, a.z, fromY, b.x, b.z, toY, collider)) return false;
    }
    return true;
  }

  _hasLineOfSightPoint(a, x, y, z, opts = {}) {
    const fromY = opts.fromY !== undefined ? opts.fromY : (a.renderY || 0) + (a.height || 1.65) * 0.88;
    const skipNear = opts.skipNear ?? 0.7;
    for (const raw of this.physics.statics || []) {
      const collider = raw;
      if (!collider || collider.tag === 'floor') continue;
      // Furniture is a full-height character blocker in Rapier; for sight lines
      // only its real furniture height (roughly waist height) may block a torso
      // ray. A chair or desk the eye is standing at is ignored.
      if (collider.tag === 'furniture') {
        const near = Math.hypot(collider.x - a.x, collider.z - a.z);
        if (near < skipNear) continue;
        if (segmentHitsCollider(a.x, a.z, fromY, x, z, y, { ...collider, y: 0.72, hh: 0.72 })) return false;
        continue;
      }
      if (segmentHitsCollider(a.x, a.z, fromY, x, z, y, collider)) return false;
    }
    return true;
  }

  _hasLineOfSight(a, b) {
    const fromY = (a.renderY || 0) + (a.height || 1.65) * 0.88;
    const toY = (b.renderY || 0) + (b.height || 1.65) * 0.88;
    for (const collider of this.physics.statics || []) {
      if (segmentHitsCollider(a.x, a.z, fromY, b.x, b.z, toY, collider)) return false;
    }
    return true;
  }

  _updatePerception() {
    const p = this.player; if (!p) return;
    const view = this.viewContext;
    const entries = [];
    for (const ch of this.list) {
      if (ch.isPlayer) {
        entries.push({ id: ch.id, isPlayer: true, x: ch.x, z: ch.z, height: ch.height, employee: false, forced: true });
        continue;
      }
      const dx = p.x - ch.x, dz = p.z - ch.z;
      const d = Math.hypot(dx, dz);
      const fx = Math.sin(ch.yaw), fz = Math.cos(ch.yaw);
      const dot = d > 0.001 ? (dx * fx + dz * fz) / d : 0;
      ch.playerDistance = d;
      ch.playerVisible = d < 8 && this._hasLineOfSight(ch, p);
      ch.seesPlayer = ch.playerVisible && d < 2.6 && dot > 0.25;
    }
    for (const ch of this.list) {
      if (ch.spawned === false) {
        ch.crowdTier = 'far'; ch.lodDiv = 3; ch.aiDiv = 3;
        ch.crowdFace = 'off'; ch.facialOn = false;
        ch.crowdAnimation = false; ch.crowdPhysics = false; ch.crowdProxy = false;
        ch.crowdPriority = 0; ch.cameraDistance = null;
        continue;
      }
      if (ch.isPlayer) continue;
      const d = Number.isFinite(ch.playerDistance) ? ch.playerDistance : Math.hypot(p.x - ch.x, p.z - ch.z);
      const state = ch.sm ? ch.sm.currentName : '';
      const contactTransition = ['sitDown', 'standUp', 'Turn', 'turnToSeat'].includes(state);
      const planted = !!(ch.footContacts && ((ch.footContacts.L && ch.footContacts.L.locked) || (ch.footContacts.R && ch.footContacts.R.locked)));
      // Foot-plant contact is only visible close up; a far walker becomes a
      // proxy silhouette instead of forcing the full model.
      let camDist = Infinity;
      if (view) { const vx = ch.x - view.x, vz = ch.z - view.z; camDist = Math.hypot(vx, vz); }
      const plantedForced = planted && (d <= 10 || camDist <= 10);
      // Keep conversational, seated-transition, contact work, interactions and
      // reactions at full rate; far-field scheduling accumulates elapsed time
      // rather than using a frame or step-index remainder (ticket 8faf7b14).
      const forced = !!(ch.dialogueActive || contactTransition || plantedForced || ch.pendingDialogue ||
        ch.smartInteraction || ch.situation || (ch.reaction && (ch.reaction.active || ch.reaction.blocksFootPlant())));
      entries.push({ id: ch.id, isPlayer: false, x: ch.x, z: ch.z, height: ch.height, employee: !!ch.employee, forced });
    }
    const result = evaluateCrowd(entries, {
      profileId: this.profile ? this.profile.id : 'low',
      budgets: this.crowdBudget,
      view: view ? { x: view.x, z: view.z, fx: view.fx, fz: view.fz } : null,
      player: { x: p.x, z: p.z }
    });
    const byId = new Map(result.assignments.map((a) => [a.id, a]));
    const counts = { near: 0, medium: 0, far: 0 };
    for (const ch of this.list) {
      if (ch.spawned === false) continue;
      const a = byId.get(ch.id);
      if (!a) continue;
      ch.cameraDistance = a.cameraDist === null ? Infinity : a.cameraDist;
      ch.crowdTier = a.tier;
      ch.lodDiv = a.lodDiv; ch.aiDiv = a.aiDiv;
      ch.crowdFace = a.facial; ch.facialOn = a.facial !== 'off';
      ch.crowdAnimation = a.animation; ch.crowdPhysics = a.physics;
      ch.crowdProxy = a.proxy; ch.crowdForced = a.forced;
      ch.crowdPriority = a.priority;
      if (!ch.isPlayer) counts[a.tier]++;
    }
    this.crowdStats.near = counts.near;
    this.crowdStats.medium = counts.medium;
    this.crowdStats.far = counts.far;
    this.crowdStats.spawned = this.list.filter((c) => !c.isPlayer && c.spawned !== false).length;
    this.crowdStats.despawned = this.list.filter((c) => c.spawned === false).length;
  }

  _updateInteractions() {
    let active = 0;
    for (const ch of this.list) {
      if (ch.spawned === false) continue;
      const it = ch.interaction; if (!it) continue;
      active++;
      if (it.kind === 'workstation' || it.kind === 'stage') {
        const d = Math.hypot(ch.x - it.x, ch.z - it.z);
        if (d > 0.6) this._violation('anchor', ch, d);
      } else if (it.kind === 'conversation' && it.partner) {
        const b = this.byId.get(it.partner); if (!b) continue;
        const d = Math.hypot(ch.x - b.x, ch.z - b.z);
        if (d > 2.2 || d < 0.5) this._violation('conversation', ch, d);
      } else if (it.kind === 'seat') {
        const d = Math.hypot(ch.x - it.x, ch.z - it.z);
        if (d > 0.3) this._violation('seat', ch, d);
      }
    }
    this.activeInteractions = active;
  }

  _violation(kind, ch, d) {
    this.violations.push({ kind, id: ch.id, role: ch.role, d: +d.toFixed(2), t: +this.time.toFixed(2) });
    if (this.violations.length > 60) this.violations.shift();
  }

  /* The avatar is drawn at the point physics actually resolved: the capsule
     base is the body's own height, and the controller holds it groundOffset
     above the floor (see PHYS.groundOffset), so the model is lowered by that
     gap to stand its soles on the floor. A seated character is lifted onto
     the real seat surface (see reserveSeat). */
  _syncVisuals(interpolate = true) {
    const alpha = interpolate ? Math.max(0, Math.min(1, this.accum / PHYS.fixedDt)) : 1;
    for (const ch of this.list) {
      if (!ch.group) continue;
      if (ch.spawned === false) { ch.group.visible = false; ch.proxyActive = false; continue; }
      ch.rootCorrection = null;
      const prev = ch.previousPosition || ch;
      const renderX = prev.x + (ch.x - prev.x) * alpha;
      const renderZ = prev.z + (ch.z - prev.z) * alpha;
      let baseY = 0;
      if (ch.actor) {
        const bodyY = this.physics.position(ch.actor).y;
        baseY = Math.max(0, (ch.previousBodyY || bodyY) + (bodyY - (ch.previousBodyY || bodyY)) * alpha - PHYS.groundOffset);
      }
      const factor = ch.seat ? this._seatFactor(ch) : 0;
      const lift = (ch.seat && ch.seatLift) ? ch.seatLift * factor : 0;
      let y = baseY + lift + (ch.jumpY || 0) + (ch.reaction ? ch.reaction.rootOffset() : 0);
      ch.renderX = renderX; ch.renderZ = renderZ;
      const prevYaw = Number.isFinite(ch.previousYaw) ? ch.previousYaw : ch.yaw;
      const renderYaw = prevYaw + angleTo(prevYaw, ch.yaw) * alpha;
      ch.renderYaw = renderYaw;
      // Bounded, slowly decaying visual pelvis offset from the contact solver.
      const curAnim = ch.anim ? ch.anim.current : '';
      if (!ch.pelvisOffset) ch.pelvisOffset = { x: 0, y: 0, z: 0 };
      if (!Number.isFinite(ch.pelvisOffset.y)) ch.pelvisOffset.y = 0;
      if (ch.seat) { ch.pelvisOffset.x = 0; ch.pelvisOffset.y = 0; ch.pelvisOffset.z = 0; }
      else if (FOOT_PLANT_STATES.includes(curAnim)) {
        ch.pelvisOffset.x *= 0.62; ch.pelvisOffset.y *= 0.62; ch.pelvisOffset.z *= 0.62;
      } else {
        ch.pelvisOffset.x *= 0.45; ch.pelvisOffset.y *= 0.45; ch.pelvisOffset.z *= 0.45;
        if (Math.abs(ch.pelvisOffset.x) < 0.0004) ch.pelvisOffset.x = 0;
        if (Math.abs(ch.pelvisOffset.y) < 0.0004) ch.pelvisOffset.y = 0;
        if (Math.abs(ch.pelvisOffset.z) < 0.0004) ch.pelvisOffset.z = 0;
      }
      ch.group.position.set(renderX + ch.pelvisOffset.x, y + ch.pelvisOffset.y, renderZ + ch.pelvisOffset.z);
      ch.group.rotation.y = renderYaw;
      // Fully seated: snap the pelvis joint itself onto the seat anchor and
      // cushion top. Different seated clips (chair idle, table breathe, seated
      // work) and model scales carry slightly different root heights; measuring
      // the actual pelvis guarantees the body rests on the real chair surface
      // instead of sinking into or hovering above it.
      if (ch.seat && factor > 0.001 && ch.bones) {
        const hip = ch.bones.Hips || ch.bones.Bip01_Pelvis;
        if (hip) {
          const s = ch.scale || 1;
          ch.group.updateMatrixWorld(true);
          hip.getWorldPosition(_hipV);
          const dx = Math.max(-0.18, Math.min(0.18, ch.seat.x - _hipV.x)) * factor;
          const dz = Math.max(-0.18, Math.min(0.18, ch.seat.z - _hipV.z)) * factor;
          const dy = Math.max(-0.16, Math.min(0.16, (ch.seat.y + SEAT_POSE.hipAboveSeat * s) - _hipV.y)) * factor;
          ch.group.position.x += dx; ch.group.position.z += dz; ch.group.position.y += dy;
          y = ch.group.position.y;
        }
      }
      ch.renderY = y;
      // Carried tablet/notebook: put it down on the real desk surface only once
      // the left hand has actually reached the keyboard, and take it back into
      // the hand before the body rises. It is never a visibility pop.
      const state = ch.sm ? ch.sm.currentName : '';
      const seated = !!ch.seat && ['sitDown', 'atStation', 'observe', 'standUp', 'seated'].includes(state);
      this._updateCarriedProp(ch, seated, state);
      // Seated feet stay on the floor (a taller chair extends the legs).
      if (ch.seat && factor > 0.001) {
        this._releaseFootContacts(ch, 'seated');
        this._plantFeet(ch, baseY + 0.105 * (ch.scale || 1), factor);
      } else if (ch.anim) {
        if (ch.reaction && ch.reaction.blocksFootPlant()) this._releaseFootContacts(ch, 'fall');
        else this._plantWalkFeet(ch, baseY);
      }
      if (ch.seat) {
        const occ = ch.seat.occupiedBy === ch, res = ch.seat.reservedBy === ch;
        ch.seat.phase = occ ? 'seated' : (res ? (state === 'sitDown' ? 'sitting' : state === 'standUp' ? 'standing' : 'reserved') : 'free');
      }
    }
    this._syncCrowdProxy();
    this._syncInteractionProps();
  }

  /* Far-tier bodies are drawn as one instanced silhouette mesh instead of
     their skinned models (ticket ee59505c). A character returning to near or
     medium gets its full model back on the same frame. */
  _syncCrowdProxy() {
    const proxy = this.crowdProxy;
    if (!proxy) return;
    proxy.begin();
    let count = 0;
    for (const ch of this.list) {
      if (!ch.group) continue;
      if (ch.spawned === false) { ch.proxyActive = false; ch.group.visible = false; continue; }
      const far = !ch.isPlayer && ch.crowdTier === 'far' && ch.crowdProxy;
      if (far) {
        if (ch.group.visible) ch.group.visible = false;
        const sc = (ch.height || 1.78) / 1.78;
        const y = Number.isFinite(ch.renderY) ? ch.renderY : 0;
        if (proxy.add(ch.renderX ?? ch.x, y, ch.renderZ ?? ch.z, ch.renderYaw ?? ch.yaw ?? 0, sc)) {
          count++;
          ch.proxyActive = true;
        } else ch.proxyActive = false;
      } else {
        if (!ch.group.visible) ch.group.visible = true;
        ch.proxyActive = false;
      }
    }
    proxy.end();
    this.crowdStats.proxyCount = count;
  }

  /* Carried prop lifecycle tied to the hand and the real desk surface. */
  _updateCarriedProp(ch, seated, state) {
    if (!ch || !ch.accessories || !ch.accessories.byBone) return;
    const ids = Array.isArray(ch.persona && ch.persona.accessories) ? ch.persona.accessories : [];
    const placeable = ids.includes('tablet') || ids.includes('clipboard') || ids.includes('notebook');
    const mesh = ch.accessories.byBone.Bip01_L_Hand;
    const handBone = ch.bones && ch.bones.Bip01_L_Hand;
    const ws = ch.workstation;
    if (!placeable || !mesh || !handBone || !ws || !ws.keyboard || !Number.isFinite(ws.deskTopY)) {
      const handReached = !!(ch.handReachError && ch.handReachError.left !== null && ch.handReachError.left <= 0.05);
      if (!seated) ch.carriedHidden = false;
      else if (state === 'standUp' || state === 'sitDown') ch.carriedHidden = false;
      else if (state === 'atStation' || state === 'observe') ch.carriedHidden = handReached || !!ch.carriedHidden;
      setCarriedVisible(ch.accessories, !ch.carriedHidden);
      return;
    }
    // Restore to the hand before sitting down finishes or standing starts.
    if ((!seated || state === 'sitDown' || state === 'standUp') && ch.propPlaced) {
      const home = ch.propHome;
      if (home && home.parent) {
        if (mesh.parent) mesh.parent.remove(mesh);
        home.parent.add(mesh);
        mesh.position.copy(home.pos);
        mesh.quaternion.copy(home.quat);
        mesh.scale.copy(home.scale);
        mesh.visible = true;
      }
      ch.propPlaced = false;
      ch.carriedHidden = false;
      mesh.visible = true;
    }
    const tipReached = !!(ch.fingertipError && ch.fingertipError.left !== null && ch.fingertipError.left <= 0.02);
    const handReached = !!(ch.handReachError && ch.handReachError.left !== null && ch.handReachError.left <= 0.05) || tipReached;
    if (seated && (state === 'atStation' || state === 'observe') && !ch.propPlaced && handReached && !ch.talking && !ch.responding) {
      if (mesh.parent !== handBone || !ch.propHome) {
        ch.propHome = {
          parent: handBone, pos: mesh.position.clone(), quat: mesh.quaternion.clone(), scale: mesh.scale.clone()
        };
      }
      // Choose the free desk corner opposite the mouse and convert that real
      // workstation point into the character's local frame.
      const deskRightX = Math.cos(ws.ry || 0), deskRightZ = -Math.sin(ws.ry || 0);
      const deskFwdX = Math.sin(ws.ry || 0), deskFwdZ = Math.cos(ws.ry || 0);
      const side = -1;
      const px = ws.x + deskRightX * side * 0.36 + deskFwdX * 0.10;
      const pz = ws.z + deskRightZ * side * 0.36 + deskFwdZ * 0.10;
      const py = ws.deskTopY + 0.008;
      ch.group.updateMatrixWorld(true);
      _carryV.set(px, py, pz);
      ch.group.worldToLocal(_carryV);
      const angle = ids.includes('tablet') ? 0.95 : ids.includes('clipboard') ? 0.8 : 0.7;
      _carryQ.setFromEuler(new THREE.Euler(angle, 0, 0));
      if (mesh.parent) mesh.parent.remove(mesh);
      ch.group.add(mesh);
      // Geometry is authored in centimetres (100×) for bone attachment; in the
      // metre-scaled group it needs the same 0.01 conversion.
      mesh.position.set(_carryV.x, _carryV.y, _carryV.z - 0.105);
      mesh.quaternion.copy(_carryQ);
      mesh.scale.setScalar(0.01);
      mesh.visible = true;
      mesh.updateMatrixWorld(true);
      ch.propPlaced = true;
      ch.carriedHidden = false;
    } else if (ch.propPlaced) {
      mesh.visible = true;
    } else if (seated && (state === 'atStation' || state === 'observe')) {
      // Keep the tablet in the hand until contact with the desk input exists.
      ch.carriedHidden = ch.carriedHidden && handReached;
      mesh.visible = !ch.carriedHidden;
    } else {
      mesh.visible = true;
    }
  }

  /* ---------------- simulation for tests & still mode ---------------- */
  settle(seconds = 4) {
    if (!this.ready || !this.layoutReady) return null;
    const steps = Math.min(2400, Math.round(seconds / PHYS.fixedDt));
    for (let i = 0; i < steps; i++) this._fixedStep(PHYS.fixedDt);
    this.settleRuns++;
    this._flushPresentation(true);
    // finish the animation in the pose the behaviour chose
    for (const ch of this.list) {
      if (!ch.anim) continue;
      if (['Walk', 'Idle', 'Type', 'Talk', 'Listen', 'Present'].includes(ch.anim.current)) ch.anim.play(ch.anim.current, 0);
    }
    this._syncVisuals(false);
    return this.snapshot();
  }

  simulate(seconds = 5, opts = {}) {
    if (!this.ready || !this.layoutReady) return null;
    const h = PHYS.fixedDt;
    const steps = Math.round(seconds / h);
    const saveInput = Object.assign({}, this.input);
    if (opts.input) this.input = Object.assign({}, this.input, opts.input);
    if (!this.motionCaptureReplay) this.motionDiagnostics.recordCommand(seconds, opts.input || this.input);
    const stats = {
      steps: 0, minNpcDistance: Infinity, minPlayerDistance: Infinity,
      penetrations: 0, obstacleOverlaps: 0, maxPenetration: 0, recoveries: 0,
      outOfBounds: 0, ungrounded: 0, nan: 0, violations: 0,
      perChar: {}
    };
    const prevPos = new Map();
    for (const ch of this.list) {
      stats.perChar[ch.id] = { role: ch.role, state: ch.sm ? ch.sm.currentName : 'player', traveled: 0, recoveries: 0, penetrations: 0 };
      prevPos.set(ch.id, { x: ch.x, z: ch.z });
    }
    const recBefore = this.recoveries.length;
    const violBefore = this.violations.length;
    let nextPresentationFlush = this.time + 0.1;
    for (let i = 0; i < steps; i++) {
      this._fixedStep(h);
      // Presentation is advanced in bounded batches on the same simulation
      // clock. Removing the old animationAccum reset keeps gait/face phase
      // identical to real-time playback instead of dropping elapsed time.
      if (this.time + 1e-6 >= nextPresentationFlush) {
        this._flushPresentation(false);
        nextPresentationFlush = this.time + 0.1;
      }
      stats.steps++;
      for (const ch of this.list) {
        if (!isFinite(ch.x) || !isFinite(ch.z)) stats.nan++;
        if (ch.x < PHYS.bounds.minX - 0.05 || ch.x > PHYS.bounds.maxX + 0.05 || ch.z < PHYS.bounds.minZ - 0.05 || ch.z > PHYS.bounds.maxZ + 0.05) stats.outOfBounds++;
        if (!ch.grounded && !ch.isPlayer) stats.ungrounded++;
        const pp = prevPos.get(ch.id);
        stats.perChar[ch.id].traveled += Math.hypot(ch.x - pp.x, ch.z - pp.z);
      }
      for (let a = 0; a < this.list.length; a++) {
        const A = this.list[a];
        for (let b = a + 1; b < this.list.length; b++) {
          const B = this.list[b];
          const d = Math.hypot(A.x - B.x, A.z - B.z);
          const min = A.radius + B.radius;
          const pen = min - d;
          if (A.isPlayer || B.isPlayer) { if (d < stats.minPlayerDistance) stats.minPlayerDistance = d; }
          else if (d < stats.minNpcDistance) stats.minNpcDistance = d;
          if (pen > 0.03) {
            stats.penetrations++;
            if (pen > stats.maxPenetration) stats.maxPenetration = pen;
            stats.perChar[A.id].penetrations++;
            stats.perChar[B.id].penetrations++;
            if (A.isPlayer || B.isPlayer) stats.playerPenetrations = (stats.playerPenetrations || 0) + 1;
          }
        }
      }
      // A character centre must never sit inside a dynamic obstacle footprint.
      for (const o of this.obstacles) {
        for (const ch of this.list) {
          if (ch.isPlayer) continue;
          const dx = ch.x - o.x, dz = ch.z - o.z;
          const cos = Math.cos(o.ry), sin = Math.sin(o.ry);
          const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
          if (Math.abs(lx) < o.hw - 0.01 && Math.abs(lz) < o.hd - 0.01) stats.obstacleOverlaps++;
        }
      }
      for (const ch of this.list) prevPos.set(ch.id, { x: ch.x, z: ch.z });
    }
    this._flushPresentation(true);
    this._syncVisuals(false);
    this.input = saveInput;
    const snapshot = this.snapshot();
    stats.recoveries = this.recoveries.length - recBefore;
    stats.violations = this.violations.length - violBefore;
    stats.states = snapshot.chars.map(c => c.state);
    stats.characters = snapshot.chars;
    stats.nav = snapshot.nav;
    return Object.assign(snapshot, { simulation: stats });
  }

  /* Test hook: put every NPC a few metres from its place and restart its
     behaviour, so the walk back can be measured instead of assumed. */
  restage() {
    if (!this.ready || !this.layoutReady) return null;
    for (const ch of this.list) {
      if (ch.isPlayer || !ch.agent) continue;
      if (ch.seat && ch.seat.occupiedBy === ch) ch.seat.occupiedBy = null;
      const home = ch.seat ? ch.seat.approach : ch.home;
      // A seat holder starts within a couple of metres of its chair so the
      // walk back, the sit-down and the stand-up all happen inside the
      // simulated window; retry samples that land too far or on the player.
      let cand = null;
      for (let k = 0; k < (ch.seat ? 12 : 1); k++) {
        const c = this.nav.randomNear(home.x, home.z, ch.seat ? 1.5 : 4.2);
        if (!c.success) continue;
        if (ch.seat) {
          const dHome = Math.hypot(c.randomPoint.x - home.x, c.randomPoint.z - home.z);
          const p = this.player;
          const dPlayer = p ? Math.hypot(c.randomPoint.x - p.x, c.randomPoint.z - p.z) : 99;
          if (dHome > 1.75 || dHome < 0.6 || dPlayer < 1.0) continue;
        }
        cand = c; break;
      }
      if (!cand) cand = this.nav.randomNear(home.x, home.z, ch.seat ? 1.2 : 4.2);
      if (!cand.success) continue;
      this.teleportChar(ch, cand.randomPoint.x, cand.randomPoint.z, false);
      this._placeAgent(ch);
      ch.recoverCount = 0; ch.recovered = false; ch.stuckTime = 0;
      if (ch.sm) {
        const cur = ch.sm.currentName || 'patrol';
        const resting = ['atStation', 'seated', 'sitDown', 'standUp', 'turnToSeat', 'avoid', 'stepAside', 'pause', 'idle', 'observe', 'interact', 'wander', 'linger'];
        const stageStates = ['atStage', 'perform', 'walkTo', 'returnHome'];
        // A sitter starts at its seat, a desk worker at its desk, a walker on
        // its patrol: whatever the behaviour's own entry state is called.
        const seatBack = ch.sm.states.toSeat ? 'toSeat' : 'commute';
        const back = (cur === 'converse' || cur === 'replan') ? (ch.seat ? seatBack : (ch.partner ? 'approach' : 'commute'))
          : (resting.includes(cur) || stageStates.includes(cur)) ? (ch.seat ? seatBack : (ch.sm.states.atStage ? 'commute' : (ch.spec.activity === 'walk' ? 'patrol' : 'commute'))) : cur;
        ch.sm.go(back, true);
      }
    }
    this.recoveries = [];
    return this.snapshot();
  }

  /* Test hook: seat a sitter on a free seat of the given kind, so every
     supported seating type and model height can be exercised on the real
     anchor. */
  seatKind(kind, opts = {}) {
    if (!this.ready || !this.layoutReady) return { ok: false };
    const requested = opts && opts.charId !== undefined ? this.byId.get(+opts.charId) : null;
    // Prefer a real sitter so the sitter seat kind is exercised by the role
    // the tests (and the UI) call a sitter.
    const sitter = requested && !requested.isPlayer ? requested
      : (this.list.find(c => !c.isPlayer && c.role === 'sitter') || this.list.find(c => !c.isPlayer && c.seat));
    if (!sitter) return { ok: false, reason: 'no-sitter' };
    const candidates = this.seats.filter(s => s.kind === kind && (!s.reservedBy || s.reservedBy === sitter) && (!s.occupiedBy || s.occupiedBy === sitter));
    const seat = (opts && opts.seatId !== undefined ? candidates.find(s => s.id === +opts.seatId) : null) || candidates[0];
    if (!seat) return { ok: false, reason: 'no-seat-of-kind' };
    const oldSeat = sitter.seat;
    if (oldSeat && oldSeat !== seat) {
      if (oldSeat.occupiedBy === sitter) oldSeat.occupiedBy = null;
      if (oldSeat.reservedBy === sitter) oldSeat.reservedBy = null;
      if (!oldSeat.occupiedBy && !oldSeat.reservedBy) oldSeat.phase = 'free';
    }
    seat.reservedBy = sitter;
    sitter.seat = seat;
    sitter.home = { x: seat.approach.x, z: seat.approach.z, ry: seat.ry };
    this._seatSetup(sitter, seat);
    sitter.sm = makeSitterBehavior(this, sitter);
    // Test hook: stage one clean seat trial. Anyone standing on the approach
    // point is moved on (to their own goal when they have one) so the sitter is
    // not stuck behind a bystander before the trial even starts.
    for (const other of this.list) {
      if (other === sitter || other.isPlayer) continue;
      if (Math.hypot(other.x - seat.approach.x, other.z - seat.approach.z) > 0.95) continue;
      let tx = null, tz = null;
      if (other.goal) {
        const g = this.nav.nearestPoint(other.goal.x, other.goal.z);
        if (g.success) { tx = g.point.x; tz = g.point.z; }
      }
      if (tx === null) {
        const dx = other.x - seat.approach.x, dz = other.z - seat.approach.z;
        const len = Math.hypot(dx, dz) || 1;
        const n = this.nav.nearestPoint(seat.approach.x + (dx / len) * 1.35, seat.approach.z + (dz / len) * 1.35);
        if (n.success) { tx = n.point.x; tz = n.point.z; }
      }
      if (tx === null) continue;
      this.teleportChar(other, tx, tz, true);
      if (other.goal && !other.hold && other.agent) {
        other.agent.maxSpeed = other.goal.speed || 1.25;
        other.agent.requestMoveTarget({ x: other.goal.x, y: 0, z: other.goal.z });
      }
    }
    this.teleportChar(sitter, seat.approach.x, seat.approach.z, false);
    this._placeAgent(sitter);
    return { ok: true, seat: seat.id, kind: seat.kind, x: seat.x, z: seat.z, sitter: sitter.id };
  }

  /* True when a wall, column or tall furniture stands between the listener
     and a sound source (used by the HRTF audio occlusion low-pass). */
  audioOccluded(ax, ay, az, bx, by, bz) {
    for (const collider of (this.physics && this.physics.statics) || []) {
      if (!collider || collider.tag === 'floor') continue;
      if (segmentHitsCollider(ax, az, ay, bx, bz, by, collider)) return true;
    }
    return false;
  }

  /* ---------------- state for the debug overlay & tests ---------------- */
  snapshot() {
    const chars = [];
    for (const ch of this.list) {
      const corners = ch.agent ? ch.agent.corners() : null;
      const ap = ch.agent ? ch.agent.position() : null;
      const phys = ch.actor ? this.physics.position(ch.actor) : null;
      chars.push({
        id: ch.id, role: ch.role, isPlayer: !!ch.isPlayer, state: ch.sm ? ch.sm.currentName : 'player',
        anim: ch.anim ? ch.anim.current : null,
        realClip: ch.anim && ch.anim.clipName ? ch.anim.clipName() : null,
        clipPhase: ch.anim && ch.anim.phase ? +ch.anim.phase().toFixed(3) : null,
        gait: ch.gait || null, gaitIntent: ch.gaitIntent || null,
        locoBlend: ch.anim && ch.anim.blendInfo ? ch.anim.blendInfo() : null,
        crouched: !!ch.crouched, jumpY: +(ch.jumpY || 0).toFixed(3),
        smartInteraction: ch.smartInteraction ? this.interactionSnapshot(ch.smartInteraction) : null,
        crowdTier: ch.crowdTier || null,
        spawned: ch.spawned !== false,
        proxy: !!ch.proxyActive,
        variation: ch.variation ? ch.variation.signatureHash : null,
        utility: ch.brain ? {
          goal: ch.brain.utility.goal, emotion: ch.brain.utility.emotion.label,
          routine: ch.brain.utility.routine.phase,
          planChanges: ch.brain.utility.planChanges, interrupts: ch.brain.utility.interrupts
        } : null,
        situation: ch.situation ? ch.situation.kind : null,
        reaction: ch.reaction ? {
          state: ch.reaction.state, active: ch.reaction.active,
          torso: +ch.reaction.torso.x.toFixed(3), head: +ch.reaction.head.x.toFixed(3),
          secondaryPeak: +ch.reaction.secondaryPeak.toFixed(4),
          fallAngle: +ch.reaction.fall.angle.toFixed(3), rootY: +ch.reaction.rootY.toFixed(3)
        } : null,
        interactionProp: this._carriedPropIdOf(ch),
        x: +ch.x.toFixed(2), z: +ch.z.toFixed(2),
        renderX: Number.isFinite(ch.renderX) ? +ch.renderX.toFixed(3) : null,
        renderZ: Number.isFinite(ch.renderZ) ? +ch.renderZ.toFixed(3) : null,
        yaw: +((ch.yaw - Math.PI)).toFixed(2),
        renderYaw: Number.isFinite(ch.renderYaw) ? +(ch.renderYaw - Math.PI).toFixed(3) : null,
        speed: +ch.speed.toFixed(2),
        pvx: +((ch.pvx || 0)).toFixed(2), pvz: +((ch.pvz || 0)).toFixed(2),
        grounded: !!ch.grounded, collisions: ch.collisions,
        // where each layer actually is: the physics capsule, the rendered root,
        // the NavMesh agent, and the seat the character is on
        capY: phys ? +phys.y.toFixed(3) : null,
        renderY: ch.group ? +ch.group.position.y.toFixed(3) : null,
        nav: ap ? { x: +ap.x.toFixed(2), z: +ap.z.toFixed(2) } : null,
        seatY: ch.seat ? +ch.seat.y.toFixed(3) : null,
        goal: ch.goal ? { x: +ch.goal.x.toFixed(2), z: +ch.goal.z.toFixed(2) } : null,
        corners: corners ? corners.map(p => ({ x: +p.x.toFixed(2), z: +p.z.toFixed(2) })) : null,
        interaction: ch.interaction ? ch.interaction.kind : null,
        work: ch.interaction && ch.interaction.x !== undefined ? { x: +ch.interaction.x.toFixed(2), z: +ch.interaction.z.toFixed(2) } : null,
        seat: ch.seat ? ch.seat.id : null,
        workstation: ch.workstation ? {
          id: ch.workstation.id, x: +ch.workstation.x.toFixed(2), z: +ch.workstation.z.toFixed(2),
          keyboard: ch.workstation.keyboard ? {
            left: ch.workstation.keyboard.left, right: ch.workstation.keyboard.right, center: ch.workstation.keyboard.center
          } : null,
          mouse: ch.workstation.mouse || null, screen: ch.workstation.screen || null,
          deskTopY: ch.workstation.deskTopY ?? null,
          handTargets: ch.handTargets,
          handReachError: ch.handReachError,
          fingertipError: ch.fingertipError || null
        } : null,
        stateTime: ch.sm ? +ch.sm.time.toFixed(3) : 0,
        clipTime: ch.anim && ch.anim.current && ch.anim.clip(ch.anim.current) ? +ch.anim.clip(ch.anim.current).time.toFixed(3) : 0,
        recoveries: ch.recoverCount || 0, replans: ch.replanCount || 0, seesPlayer: !!ch.seesPlayer,
        playerVisible: !!ch.playerVisible, lodDiv: ch.lodDiv || 1,
        cameraDistance: Number.isFinite(ch.cameraDistance) ? +ch.cameraDistance.toFixed(2) : null,
        positionSource: ch.warpStep ? 'teleport' : (ch.rootCorrection ? 'contact-corrected' : 'physics'),
        rootCorrection: ch.rootCorrection || null,
        yield: ch.yieldInfo ? Object.assign({}, ch.yieldInfo) : null,
        attention: ch.attention ? Object.assign({}, ch.attention) : null,
        gaze: ch.gazeTarget ? {
          yaw: +((ch.gazeTarget.yaw || 0).toFixed(3)), pitch: +((ch.gazeTarget.pitch || 0).toFixed(3)),
          headYaw: +((ch.gazeTarget.headYaw || 0).toFixed(3)), headPitch: +((ch.gazeTarget.headPitch || 0).toFixed(3)),
          shoulder: +((ch.gazeTarget.shoulder || 0).toFixed(3)),
          visible: !!ch.gazeTarget.visible, target: ch.gazeTarget.target || null,
          targetKey: ch.gazeTarget.targetKey || null, lostFor: +(ch.gazeTarget.lostFor || 0).toFixed(2)
        } : null,
        idlePosture: ch.idlePosture ? Object.assign({}, ch.idlePosture) : null,
        carriedHidden: !!ch.carriedHidden,
        carriedProp: {
          placeable: !!(ch.persona && Array.isArray(ch.persona.accessories) && ch.persona.accessories.some(a => ['tablet', 'clipboard', 'notebook'].includes(a))),
          placedOnDesk: !!ch.propPlaced,
          handReached: !!(ch.handReachError && ch.handReachError.left !== null && ch.handReachError.left <= 0.05) ||
            !!(ch.fingertipError && ch.fingertipError.left !== null && ch.fingertipError.left <= 0.02)
        },
        detailLevel: ch.detailLevel || 'base', detailTris: ch.detailTris || null,
        dialogue: ch.dialogueActive ? { active: true, look: ch.dialogueLook ? Object.assign({}, ch.dialogueLook) : null, prevAnim: ch.dialoguePrevAnim || null, pending: !!ch.pendingDialogue } : { active: false, pending: !!ch.pendingDialogue },
        taskProgress: ch.intent ? { elapsed: +(ch.taskElapsed || 0).toFixed(2), remaining: ch.intent.remaining ?? null, outcome: ch.lastTaskOutcome || null } : null,
        motion: ch.motionStats ? {
          aiUpdates: ch.motionStats.aiUpdates, animationUpdates: ch.motionStats.animationUpdates,
          aiDebt: +((ch.aiAccum || 0).toFixed(3)), animationDebt: +((ch.animationAccum || 0).toFixed(3)),
          feet: {
            L: ch.footContacts.L ? {
              locked: !!ch.footContacts.L.locked, mode: ch.footContacts.L.mode,
              target: ch.footContacts.L.target, slip: +(ch.footContacts.L.lastSlip || 0).toFixed(4),
              maxSlip: +(ch.footContacts.L.maxSlip || 0).toFixed(4), weight: ch.footContacts.L.weight,
              age: ch.footContacts.L.age, reachError: ch.footContacts.L.reachError ?? null
            } : null,
            R: ch.footContacts.R ? {
              locked: !!ch.footContacts.R.locked, mode: ch.footContacts.R.mode,
              target: ch.footContacts.R.target, slip: +(ch.footContacts.R.lastSlip || 0).toFixed(4),
              maxSlip: +(ch.footContacts.R.maxSlip || 0).toFixed(4), weight: ch.footContacts.R.weight,
              age: ch.footContacts.R.age, reachError: ch.footContacts.R.reachError ?? null
            } : null
          },
          footPlant: ch.footPlantContact || null,
          releaseReason: ch.footReleaseReason || null,
          contacts: ch.footMetrics ? {
            count: ch.footMetrics.contacts || 0, releases: ch.footMetrics.releases || 0,
            maxSlip: +(ch.footMetrics.maxSlip || 0).toFixed(4)
          } : null
        } : null,
        // workforce: who this person is, what their brain decided, and what
        // they are visibly doing right now
        employee: !!(ch.profile && !ch.profile.support),
        profile: ch.profile ? {
          id: ch.profile.id, name: ch.profile.name, profession: ch.profile.profession,
          title: ch.profile.title || ch.profile.profession, support: !!ch.profile.support
        } : null,
        persona: ch.persona ? {
          model: ch.persona.model, height: ch.persona.height, suit: ch.persona.suit,
          accent: ch.persona.accent, accessories: ch.persona.accessories || [], build: ch.persona.build
        } : null,
        task: ch.intent ? {
          id: ch.intent.taskId, label: ch.intent.label, kind: ch.intent.kind, place: ch.intent.place,
          host: ch.intent.hostProfileId || null, phase: ch.intent.phase
        } : null,
        consulting: ch.consultingWith || null,
        responding: !!ch.responding,
        typing: !!ch.typing,
        speechTimeline: ch.speechTimeline ? { segments: ch.speechTimeline.segments.length, duration: ch.speechTimeline.duration, startedAt: +ch.speechTimeline.startedAt.toFixed(1), visemes: ch.speechTimeline.segments.slice(0, 6) } : null,
        castModel: ch.rbModel || null,
        castFormat: ch.pbr ? 'metahuman-glb' : 'rocketbox-fbx',
        face: ch.face ? ch.face.summary() : null,
        behaviour: ch.profile && ch.profile.behaviour ? {
          workAnim: ch.profile.behaviour.workAnim, idleAnim: ch.profile.behaviour.idleAnim,
          gesture: ch.profile.behaviour.gesture, walkSpeed: ch.profile.behaviour.walkSpeed
        } : null
      });
    }
    return {
      time: +this.time.toFixed(2), fixedSteps: this.fixedSteps, ready: this.ready,
      frame: { lastFixedSteps: this.lastFrameSteps, fixedDebt: +this.accum.toFixed(4), rawTiming: this.motionDiagnostics.report() },
      nav: {
        cached: this.nav.cached, buildMs: this.nav.cached ? 0 : +(this.nav.buildMs || 0).toFixed(1),
        rects: this.nav.rects ? this.nav.rects.length : 0,
        navRects: this.nav.navRects ? this.nav.navRects.length : 0,
        bytes: this.nav.navMeshBytes, stats: this.nav.stats,
        tileUpdates: this.navUpdates, replans: this.replans,
        walkableRects: this.nav.rects || [], meshRects: this.nav.navRects || [], result: this.navResult
      },
      characters: this.list.length, npcs: this.list.length - 1,
      recoveries: this.recoveries.slice(), violations: this.violations.slice(),
      seats: this.seats.map(s => ({
        id: s.id, kind: s.kind, x: +s.x.toFixed(2), z: +s.z.toFixed(2), y: +s.y.toFixed(3), ry: +s.ry.toFixed(2),
        approach: { x: +s.approach.x.toFixed(2), z: +s.approach.z.toFixed(2) },
        exit: { x: +s.exit.x.toFixed(2), z: +s.exit.z.toFixed(2) },
        occupiedBy: s.occupiedBy ? s.occupiedBy.id : null, reservedBy: s.reservedBy ? s.reservedBy.id : null,
        phase: s.phase || 'free', geometry: s.geometry || null
      })),
      motion: {
        capture: this.motionDiagnostics.report(),
        foot: this.footMetric(),
        replay: this.motionReplayInfo(),
        debug: Object.assign({}, this.motionDebug),
        view: this.viewContext ? {
          x: +this.viewContext.x.toFixed(2), z: +this.viewContext.z.toFixed(2),
          fov: this.viewContext.fov, aspect: +this.viewContext.aspect.toFixed(3)
        } : null
      },
      obstacles: this.obstacles.map(o => ({
        x: +o.x.toFixed(2), z: +o.z.toFixed(2), ry: +o.ry.toFixed(2), hw: o.hw, hd: o.hd, h: o.h,
        hasNavObstacle: !!o.nav
      })),
      colliders: (this.physics.statics || []).map(s => ({ x: +s.x.toFixed(2), z: +s.z.toFixed(2), hw: +s.hw.toFixed(2), hd: +s.hd.toFixed(2), ry: s.ry, tag: s.tag })),
      smartObjects: {
        anchors: this.interactionAnchors.length, kinds: this._anchorCounts(),
        doors: this.doorSnapshot().total, openDoors: this.doorSnapshot().open,
        props: this.interactionProps.size, log: this.interactionLog.length,
        planner: Object.assign({}, this.interactionPlanner)
      },
      workforce: this.workforceReport(),
      chars
    };
  }

  /* Everything the workforce report and the acceptance tests need, in one
     place: who is employed here, what their brain decided, where their
     workstation is and which conversations have happened. */
  workforceReport() {
    const employees = [];
    let brains = 0, decisions = 0, tasks = 0;
    for (const ch of this.list) {
      if (ch.isPlayer || !ch.profile) continue;
      if (ch.brain) { brains++; decisions += ch.brain.decisions; tasks += ch.brain.performance.tasks; }
      if (ch.profile.support) continue;
      const a = describeAssignment(ch);
      employees.push(Object.assign(a, {
        charId: ch.id,
        state: ch.sm ? ch.sm.currentName : null,
        anim: ch.anim ? ch.anim.current : null,
        brain: ch.brain ? ch.brain.summary() : null
      }));
    }
    return {
      identity: this.identityId, dept: this.deptId,
      employees: employees.sort((a, b) => a.name.localeCompare(b.name)),
      employeeCount: employees.length,
      brains, decisions, tasks,
      interactions: this.events ? this.events.snapshot() : { open: 0, completed: 0, events: [] },
      work: this.work ? this.work.snapshot() : null,
      offline: !plannerInfo().configured && this.planCalls === 0,
      planner: plannerInfo(),
      profiles: this.list.filter(c => !c.isPlayer && c.profile).length
    };
  }

  /* Facial expression automation (ticket a0ea733b): add an additive emotion
     layer on a character and report every live face rig (expression, layers,
     micro-expression, gaze, blink cadence, visemes). */
  setEmotion(chOrId, name, weight = 0.85, opts = {}) {
    const ch = this._resolveInteractionChar(chOrId);
    if (!ch || !ch.face) return false;
    return ch.face.setEmotion(name, weight, opts);
  }

  faceReport() {
    const rows = this.list.map((ch) => Object.assign(
      { id: ch.id, role: ch.role, isPlayer: !!ch.isPlayer },
      ch.face ? ch.face.summary() : { morphs: false, active: 0 }
    ));
    return {
      count: rows.length,
      withMorphs: rows.filter((r) => r.morphs).length,
      speaking: rows.filter((r) => r.speaking).length,
      rows
    };
  }

  /* Character reaction physics (ticket 8f63c4a9): impulse-driven hit
     reactions, stumble recovery, collision-safe ragdoll-lite fall and get-up,
     and secondary motion springs. `hit` / `fall` / `getUp` drive one character;
     `reactionReport` exposes every live body for QA. */
  hit(chOrId, kind = 'hitChest', opts = {}) {
    const ch = this._resolveInteractionChar(chOrId);
    const preset = HIT_PRESETS[kind];
    if (!ch || !ch.reaction || !preset) return false;
    if (ch.reaction.blocksFootPlant()) return false;
    if (ch.smartInteraction) this.cancelInteraction(ch, 'hit');
    const ok = ch.reaction.trigger(kind, opts);
    if (!ok) return false;
    if (preset.stumble && !ch.seat && ch.anim && ch.anim.available('Stumble')) {
      ch.anim.play('Stumble', 0.08);
      ch.gait = 'Stumble'; ch.gaitTarget = null;
    }
    this.reactionLog.push({ id: ++this.reactionSeq, kind, charId: ch.id, at: +this.time.toFixed(2), strength: +(opts.strength || 1).toFixed(2), stumble: !!preset.stumble });
    if (this.reactionLog.length > 60) this.reactionLog.shift();
    return true;
  }

  fall(chOrId, opts = {}) {
    const ch = this._resolveInteractionChar(chOrId);
    if (!ch || !ch.reaction || ch.seat) return false;
    if (ch.smartInteraction) this.cancelInteraction(ch, 'fall');
    if (ch.isPlayer) { ch.vx = 0; ch.vz = 0; }
    ch.jumpState = null; ch.jumpY = 0;
    const ok = ch.reaction.startFall(opts);
    if (!ok) return false;
    // Hold the standing idle pose underneath the tip-over so a walk cycle is
    // not fighting the procedural fall; the normal clip returns after get-up.
    if (ch.anim && ch.anim.available('Idle')) { ch.anim.play('Idle', 0.12); ch.gait = 'Idle'; ch.gaitTarget = null; }
    this.reactionLog.push({ id: ++this.reactionSeq, kind: 'fall', charId: ch.id, at: +this.time.toFixed(2), dir: opts.dir || 'forward' });
    if (this.reactionLog.length > 60) this.reactionLog.shift();
    return true;
  }

  getUp(chOrId) {
    const ch = this._resolveInteractionChar(chOrId);
    if (!ch || !ch.reaction) return false;
    return ch.reaction.getUp();
  }

  reactionReport() {
    const rows = this.list.map((ch) => {
      const d = ch.reaction ? ch.reaction.debug() : null;
      return {
        id: ch.id, role: ch.role, isPlayer: !!ch.isPlayer,
        state: d ? d.state : 'none',
        active: d ? d.active : false,
        torso: d ? d.torso.x : 0,
        head: d ? d.head.x : 0,
        secondary: d ? d.secondary : null,
        fallAngle: d ? d.fall.angle : 0,
        rootY: d ? d.fall.rootY : 0,
        clearMin: d ? d.clearMin : null,
        finite: d ? d.finite : true,
        lastHit: d ? d.lastHit : null,
        lastFall: d ? d.lastFall : null,
        lastRecovery: d ? d.lastRecovery : null
      };
    });
    const recoveries = rows.map((r) => r.lastRecovery).filter(Boolean);
    const falls = rows.filter((r) => r.lastFall).map((r) => ({ id: r.id, lastFall: r.lastFall }));
    return {
      count: rows.length,
      active: rows.filter((r) => r.active).length,
      hits: this.reactionLog.filter((e) => e.kind !== 'fall').length,
      log: this.reactionLog.slice(-12),
      recovered: recoveries.length,
      maxRecovery: recoveries.length ? Math.max.apply(null, recoveries.map((r) => r.recoveryTime || 0)) : null,
      penetration: rows.filter((r) => r.clearMin !== null && r.clearMin < -0.01).length,
      finite: rows.every((r) => r.finite),
      falls,
      rows
    };
  }

  /* =========================================================
     UTILITY AI, ROUTINES AND SITUATIONAL REACTIONS (ticket 2ec66f69)
     Deterministic local utility scoring runs on each NPC's think tick.
     Reactions (danger → alert/shelter, group follow, player greeting,
     obstacle) take over the body through a short situation state machine and
     hand it back to the NPC's own behaviour state machine afterwards.
     ========================================================= */
  roomClockHour() {
    const clock = this.roomClock || { startHour: 9, secondsPerSecond: 20, offsetHours: 0 };
    const h = clock.startHour + (this.time * clock.secondsPerSecond) / 3600 + (clock.offsetHours || 0);
    return ((h % 24) + 24) % 24;
  }

  setRoomClockHour(hour) {
    const clock = this.roomClock || (this.roomClock = { startHour: 9, secondsPerSecond: 20, offsetHours: 0 });
    const target = Number.isFinite(hour) ? hour : 9;
    clock.offsetHours = target - (clock.startHour + (this.time * clock.secondsPerSecond) / 3600);
    return +this.roomClockHour().toFixed(3);
  }

  _updateUtilitySituations() {
    const time = this.time;
    const hour = this.roomClockHour();
    if (this.hazard && Number.isFinite(this.hazard.until) && time > this.hazard.until) this.hazard = null;
    const obstacles = (this.obstacles || []).map((o) => ({ x: o.x, z: o.z, r: o.hx || o.hw || 0.4 }));
    const people = [];
    for (const c of this.list) if (!c.isPlayer && c.spawned !== false) people.push({ id: c.id, x: c.x, z: c.z });
    const player = this.player ? { x: this.player.x, z: this.player.z } : null;
    const ga = this.groupActivity;
    let leader = null;
    if (ga) {
      if (ga.until <= time) this.groupActivity = null;
      else if (ga.kind === 'follow') {
        const l = ga.leaderId === 'player' ? this.player : this.byId.get(ga.leaderId);
        if (l) leader = { id: ga.leaderId, x: l.x, z: l.z };
      }
    }
    for (const ch of this.list) {
      if (ch.isPlayer || ch.spawned === false || !ch.brain) continue;
      if (ch.recovered && !ch._obstacleNoted) {
        ch._obstacleNoted = true;
        ch.brain.noteSituation('obstacle', { time, x: ch.x, z: ch.z, reason: 'blocked-path' });
      } else if (!ch.recovered) ch._obstacleNoted = false;
      const brain = ch.brain;
      if (time - brain.utility.lastThinkAt < brain.utility.thinkEvery) continue;
      let host = null;
      try { host = chooseConsultHost(this, ch); } catch (e) { host = null; }
      brain.thinkUtility({
        time, hour, self: { x: ch.x, z: ch.z }, player, hazard: this.hazard, obstacles, people,
        leader: leader && leader.id !== ch.id ? leader : null, host, hasSeat: !!ch.seat
      });
      this._maybeSituation(ch, brain);
    }
  }

  _maybeSituation(ch, brain) {
    if (ch.situation) return;
    if (ch.dialogueActive || ch.pendingDialogue || ch.talking || ch.responding) return;
    if (ch.smartInteraction || (ch.reaction && ch.reaction.active)) return;
    if (ch.anim && ['Sit', 'StandUp'].includes(ch.anim.current) && ch.anim.busy()) return;
    const u = brain.utility;
    const A = u.awareness;
    const time = this.time;
    if (A.dangerNear && this.hazard) {
      if (u.goal === 'alert' && A.colleagueNearId && !A.alerted && A.colleagueDist <= 6 && time >= (u.cooldowns.alert || 0)) {
        u.cooldowns.alert = time + 8;
        if (this.triggerSituation(ch, 'alert', { colleagueId: A.colleagueNearId })) return;
      }
      if (time >= (u.cooldowns.shelter || 0)) {
        u.cooldowns.shelter = time + 4;
        if (this.triggerSituation(ch, 'shelter', {})) return;
      }
      return;
    }
    if (this.groupActivity && this.groupActivity.kind === 'follow' && this.groupActivity.until > time) {
      const act = this.groupActivity;
      if (ch.id !== act.leaderId && time >= (u.cooldowns.follow || 0)) {
        const l = act.leaderId === 'player' ? this.player : this.byId.get(act.leaderId);
        if (l && Math.hypot(l.x - ch.x, l.z - ch.z) <= (act.radius || 5)) {
          u.cooldowns.follow = time + 6;
          if (this.triggerSituation(ch, 'follow', { leaderId: act.leaderId, duration: Math.max(1, act.until - time) })) return;
        }
      }
      return;
    }
    if (u.goal === 'greet' && A.playerNear && this.player && time >= (u.cooldowns.greet || 0)) {
      const state = ch.sm ? ch.sm.currentName : '';
      const standing = !(ch.seat && ch.seat.occupiedBy === ch) && !['sitDown', 'standUp', 'turnToSeat'].includes(state);
      const restPose = ch.anim && !/^(Sit|StandUp)/.test(ch.anim.current);
      // Greeting is a brief pause in place (see _planSituation), so a passer-by
      // can acknowledge the visitor and carry on without leaving its route.
      if (standing && restPose) {
        u.cooldowns.greet = time + 16;
        this.triggerSituation(ch, 'greet', {});
      }
    }
  }

  _shelterPoint(ch) {
    const hz = this.hazard || { x: ch.x, z: ch.z, radius: 2.5 };
    let best = null, bestScore = -Infinity;
    const candidates = [];
    for (const s of this.seats) if (s.approach) candidates.push(s.approach);
    for (const c of this.list) {
      if (c.isPlayer || c.spawned === false) continue;
      if (c.home) candidates.push(c.home);
      if (c.workplace && c.workplace.plaza) candidates.push(c.workplace.plaza);
      if (c.workplace && c.workplace.station) candidates.push(c.workplace.station);
    }
    for (const c of candidates) {
      const n = this.nav && this.nav.nearestPoint ? this.nav.nearestPoint(c.x, c.z) : null;
      const p = n && n.success ? n.point : c;
      const dH = Math.hypot(p.x - hz.x, p.z - hz.z);
      const dS = Math.hypot(p.x - ch.x, p.z - ch.z);
      if (dH < (hz.radius || 2.5) + 2.2) continue;
      const score = Math.min(dH, 14) * 0.55 - dS * 0.22 - (dS > 16 ? 2 : 0);
      if (score > bestScore) { bestScore = score; best = { x: +p.x.toFixed(3), z: +p.z.toFixed(3) }; }
    }
    return best;
  }

  _planSituation(ch, kind, opts = {}) {
    if (!ch || ch.isPlayer) return null;
    const base = {
      target: null, targetCharId: null, leaderId: null, anim: 'Idle', duration: 1.2,
      followDist: 1.5, fromSeat: (ch.seat && ch.seat.occupiedBy === ch) ? ch.seat : null,
      returnPoint: null, startedAt: this.time, since: this.time, forceAlert: !!opts.forceAlert
    };
    if (ch.seat) base.returnPoint = { x: ch.seat.approach.x, z: ch.seat.approach.z };
    else if (ch.home) base.returnPoint = { x: ch.home.x, z: ch.home.z };
    else base.returnPoint = { x: ch.x, z: ch.z };
    if (kind === 'shelter') {
      const point = this._shelterPoint(ch);
      if (!point) return null;
      base.target = point; base.anim = 'Idle'; base.duration = 0; base.waitForClear = true;
      return base;
    }
    if (kind === 'alert') {
      let other = opts.colleagueId !== undefined ? this.byId.get(opts.colleagueId) : null;
      const maxD = Number.isFinite(opts.radius) ? opts.radius : 9;
      if (!other) {
        let bestD = maxD;
        for (const c of this.list) {
          if (c === ch || c.isPlayer || c.spawned === false) continue;
          const d = Math.hypot(c.x - ch.x, c.z - ch.z);
          if (d < bestD && d > 0.4) { bestD = d; other = c; }
        }
      }
      if (!other || other === ch) return null;
      // Walk to a clear spot next to the colleague, not into their capsule: the
      // alerter has to be able to arrive (0.3 m tolerance) at a standing person.
      const adx = ch.x - other.x, adz = ch.z - other.z;
      const adl = Math.hypot(adx, adz) || 1;
      const pt = { x: other.x + (adx / adl) * 0.95, z: other.z + (adz / adl) * 0.95 };
      const an = this.nav && this.nav.nearestPoint ? this.nav.nearestPoint(pt.x, pt.z) : null;
      base.targetCharId = other.id;
      base.target = an && an.success ? { x: an.point.x, z: an.point.z } : pt;
      base.anim = 'Point'; base.duration = 1.4;
      // An alert started by hand (no hazard in the room) still has to reach the
      // colleague; one started by a live hazard is abandoned when it clears.
      base.forceAlert = base.forceAlert || !this.hazard;
      return base;
    }
    if (kind === 'follow') {
      const leaderId = opts.leaderId !== undefined ? opts.leaderId : (this.groupActivity ? this.groupActivity.leaderId : null);
      const leader = leaderId === 'player' ? this.player : this.byId.get(leaderId);
      if (!leader || leader === ch) return null;
      base.leaderId = leader.id; base.followDist = Number.isFinite(opts.followDist) ? opts.followDist : 1.5;
      base.duration = Number.isFinite(opts.duration) ? opts.duration : (this.groupActivity ? Math.max(1, this.groupActivity.until - this.time) : 8);
      base.maxDuration = Math.max(base.duration + 4, 10);
      return base;
    }
    if (kind === 'greet') {
      // Greeting is a pause in place (docs/UTILITY_AI.md): the greeter stops,
      // faces the visitor, waves and resumes its own behaviour from where it
      // stands — it never walks to the visitor or back to a home point.
      base.target = { x: ch.x, z: ch.z }; base.anim = 'Wave'; base.duration = 1.3;
      return base;
    }
    if (kind === 'obstacle') {
      const px = opts.x ?? ch.x + Math.sin(ch.yaw) * 0.5, pz = opts.z ?? ch.z + Math.cos(ch.yaw) * 0.5;
      base.target = { x: px, z: pz }; base.returnPoint = { x: ch.x, z: ch.z }; base.anim = 'Idle'; base.duration = 0.9;
      if (ch.brain) ch.brain.noteSituation('obstacle', { time: this.time, x: px, z: pz, reason: opts.reason || 'blocked-path' });
      return base;
    }
    return null;
  }

  _startSituation(ch, kind, plan, opts = {}) {
    const s = Object.assign({ kind, seq: ++this.situationSeq }, plan);
    ch.situation = s;
    if (ch.smartInteraction) this.cancelInteraction(ch, 'situation', { keepAnim: true });
    ch.situationBase = { sm: ch.sm, state: ch.sm ? ch.sm.currentName : null };
    const initial = s.fromSeat ? 'rise' : 'go';
    s.initial = initial;
    ch.sm = makeSituationBehavior(this, ch, initial);
    if (ch.brain) ch.brain.noteSituation(kind, { time: this.time, x: ch.x, z: ch.z, reason: opts.reason || kind });
    this.situationLog.push({
      id: s.seq, kind, charId: ch.id, at: +this.time.toFixed(2),
      target: s.target ? { x: +s.target.x.toFixed(2), z: +s.target.z.toFixed(2) } : null,
      targetCharId: s.targetCharId ?? null, leaderId: s.leaderId ?? null, fromSeat: !!s.fromSeat
    });
    if (this.situationLog.length > 60) this.situationLog.shift();
    return true;
  }

  triggerSituation(chOrId, kind, opts = {}) {
    const ch = this._resolveInteractionChar(chOrId);
    if (!ch || ch.isPlayer || !ch.sm || ch.situation) return false;
    if (ch.dialogueActive || ch.pendingDialogue || ch.talking) return false;
    if (ch.reaction && ch.reaction.active) return false;
    const plan = this._planSituation(ch, kind, opts);
    if (!plan) return false;
    return this._startSituation(ch, kind, plan, opts);
  }

  _situationReactDone(ch) {
    const s = ch.situation;
    if (!s) return 'back';
    if (s.kind === 'greet') return 'finish';
    if (s.kind === 'alert') {
      const other = s.targetCharId !== undefined && s.targetCharId !== null ? this.byId.get(s.targetCharId) : null;
      if (other && other.brain && other.spawned !== false) {
        other.brain.utility.awareness.alerted = true;
        other.brain.noteSituation('alerted', { time: this.time, x: ch.x, z: ch.z, reason: 'colleague-alert' });
        if (!other.situation && this.hazard && !other.dialogueActive && !other.smartInteraction) {
          const plan = this._planSituation(other, 'shelter', {});
          if (plan) this._startSituation(other, 'shelter', plan, { reason: 'alert' });
        }
      }
      if (this.hazard) {
        const plan = this._planSituation(ch, 'shelter', {});
        if (plan) {
          const keepReturn = s.returnPoint;
          Object.assign(s, plan, { kind: 'shelter', returnPoint: keepReturn, fromSeat: null, seq: ++this.situationSeq });
          return 'go';
        }
      }
      // The colleague has been alerted; hand the body straight back so the
      // alerter resumes its own behaviour from here (no walk home first).
      return 'finish';
    }
    if (s.kind === 'follow') return null;
    return 'back';
  }

  _finishSituation(ch) {
    const s = ch.situation;
    if (!s) return false;
    const base = ch.situationBase;
    ch.situation = null; ch.situationBase = null; ch.seatGlide = null; ch.hold = false;
    if (base && base.sm) {
      ch.sm = base.sm;
      const states = ch.sm.states || {};
      let resume = null;
      if (states.commute) resume = 'commute';
      else if (states.toSeat) resume = 'toSeat';
      else if (states.patrol) resume = 'patrol';
      else if (states.approach) resume = 'approach';
      else if (states.idle) resume = 'idle';
      else resume = base.state && states[base.state] ? base.state : Object.keys(states)[0];
      if (resume && ch.sm.go) ch.sm.go(resume, true);
    }
    this.situationLog.push({ id: ++this.situationSeq, kind: 'finish', of: s.kind, charId: ch.id, at: +this.time.toFixed(2) });
    if (this.situationLog.length > 60) this.situationLog.shift();
    return true;
  }

  setHazard(hazard) {
    if (!hazard || !Number.isFinite(hazard.x) || !Number.isFinite(hazard.z)) return this.clearHazard();
    this.hazard = {
      x: hazard.x, z: hazard.z,
      radius: Number.isFinite(hazard.radius) ? hazard.radius : 2.5,
      label: hazard.label || 'hazard',
      since: this.time,
      until: Number.isFinite(hazard.duration) ? this.time + hazard.duration : Infinity
    };
    for (const ch of this.list) {
      if (!ch.brain) continue;
      ch.brain.utility.awareness.alerted = false;
      ch.brain.utility.cooldowns.alert = 0;
      ch.brain.utility.cooldowns.shelter = 0;
    }
    this.situationLog.push({ id: ++this.situationSeq, kind: 'hazard', at: +this.time.toFixed(2), target: { x: +hazard.x.toFixed(2), z: +hazard.z.toFixed(2) }, radius: this.hazard.radius });
    if (this.situationLog.length > 60) this.situationLog.shift();
    return Object.assign({}, this.hazard);
  }

  clearHazard() {
    const had = !!this.hazard;
    this.hazard = null;
    for (const ch of this.list) {
      if (ch.brain) ch.brain.utility.awareness.alerted = false;
      if (ch.situation && ch.situation.kind === 'alert') ch.situation.forceAlert = false;
    }
    if (had) this.situationLog.push({ id: ++this.situationSeq, kind: 'clear-hazard', at: +this.time.toFixed(2) });
    return had;
  }

  startGroupActivity(kind = 'follow', opts = {}) {
    const leaderId = opts.leaderId !== undefined ? opts.leaderId : (this.player ? this.player.id : null);
    const duration = Number.isFinite(opts.duration) ? Math.max(1, opts.duration) : 8;
    const radius = Number.isFinite(opts.radius) ? opts.radius : 5;
    this.groupActivity = { kind, leaderId, radius, until: this.time + duration, startedAt: this.time };
    let started = 0;
    if (kind === 'follow') {
      const leader = leaderId === 'player' ? this.player : this.byId.get(leaderId);
      if (leader) {
        const maxFollowers = Number.isFinite(opts.maxFollowers) ? opts.maxFollowers : 4;
        const candidates = this.list
          .filter((ch) => !ch.isPlayer && ch.spawned !== false && ch.id !== leaderId && ch.sm && !ch.situation)
          .map((ch) => ({ ch, d: Math.hypot(leader.x - ch.x, leader.z - ch.z) }))
          .filter((e) => e.d <= radius)
          .sort((a, b) => a.d - b.d);
        for (const { ch } of candidates) {
          if (started >= maxFollowers) break;
          if (this.triggerSituation(ch, 'follow', { leaderId, duration })) started++;
        }
      }
    }
    return { kind, leaderId, radius, until: +this.groupActivity.until.toFixed(2), started };
  }

  utilityReport() {
    const hour = this.roomClockHour();
    const rows = [];
    for (const ch of this.list) {
      if (!ch.brain) continue;
      const u = ch.brain.utility;
      rows.push({
        id: ch.id, name: ch.profile ? ch.profile.name : null, role: ch.role,
        occupation: u.occupation, goal: u.goal, goalLabel: (u.scores.find((s) => s.goal === u.goal) || {}).label || u.goal,
        emotion: Object.assign({}, u.emotion),
        awareness: Object.assign({}, u.awareness),
        routine: { phase: u.routine.phase, label: u.routine.label, hour: u.routine.hour },
        scores: u.scores.slice(0, 6).map((s) => ({ goal: s.goal, score: s.score })),
        preferences: Object.assign({}, ch.brain.preferences),
        planChanges: u.planChanges, interrupts: u.interrupts,
        lastSituation: u.lastSituation ? Object.assign({}, u.lastSituation) : null,
        situation: ch.situation ? {
          kind: ch.situation.kind, seq: ch.situation.seq,
          target: ch.situation.target ? Object.assign({}, ch.situation.target) : null,
          targetCharId: ch.situation.targetCharId ?? null, leaderId: ch.situation.leaderId ?? null
        } : null,
        state: ch.sm ? ch.sm.currentName : null,
        decisions: ch.brain.decisions,
        tasksDone: ch.brain.tasksDone
      });
    }
    const goals = {}, emotions = {};
    for (const r of rows) {
      goals[r.goal] = (goals[r.goal] || 0) + 1;
      const e = r.emotion && r.emotion.label ? r.emotion.label : 'calm';
      emotions[e] = (emotions[e] || 0) + 1;
    }
    return {
      clockHour: +hour.toFixed(2),
      routinePhase: routineFor(hour).phase,
      hazard: this.hazard ? Object.assign({}, this.hazard) : null,
      groupActivity: this.groupActivity ? Object.assign({}, this.groupActivity) : null,
      count: rows.length,
      activeSituations: rows.filter((r) => r.situation).length,
      planChanges: rows.reduce((n, r) => n + r.planChanges, 0),
      interrupts: rows.reduce((n, r) => n + r.interrupts, 0),
      goals, emotions,
      log: this.situationLog.slice(-16),
      rows
    };
  }

  /* Crowd LOD, simulation budgets, spawn/despawn density and variation
     (ticket ee59505c). `setCrowdDensity` thins or restores the cast
     deterministically (employees first), never touching the workforce data. */
  setCrowdDensity(density) {
    const d = Math.max(0.15, Math.min(1, Number.isFinite(density) ? density : 1));
    this.crowdDensity = d;
    const npcs = this.list.filter((c) => !c.isPlayer);
    const plan = densityPlan(npcs.map((c) => ({
      id: c.id, employee: !!c.employee, priority: c.crowdPriority || 0
    })), d);
    const keep = new Set(plan.spawnIds);
    let changed = 0;
    for (const ch of npcs) {
      const shouldSpawn = keep.has(ch.id);
      if (shouldSpawn && ch.spawned === false) { if (this._spawnChar(ch)) changed++; }
      else if (!shouldSpawn && ch.spawned !== false) { if (this._despawnChar(ch)) changed++; }
    }
    if (changed) this.densityChanges++;
    return {
      density: d, total: npcs.length,
      active: npcs.filter((c) => c.spawned !== false).length,
      despawned: npcs.filter((c) => c.spawned === false).length,
      changed
    };
  }

  _despawnChar(ch) {
    if (!ch || ch.isPlayer || ch.spawned === false) return false;
    if (ch.smartInteraction) this.cancelInteraction(ch, 'despawn', { keepAnim: true });
    if (ch.seat) {
      if (ch.seat.occupiedBy === ch) ch.seat.occupiedBy = null;
      if (ch.seat.reservedBy === ch) ch.seat.reservedBy = null;
      if (!ch.seat.occupiedBy && !ch.seat.reservedBy) ch.seat.phase = 'free';
      ch.despawnSeat = ch.seat;
      ch.seat = null;
    }
    if (ch.agent && this.crowd) { try { this.crowd.removeAgent(ch.agent); } catch (e) { /* noop */ } }
    ch.agent = null;
    if (ch.situation) {
      ch.situation = null;
      if (ch.situationBase && ch.situationBase.sm) ch.sm = ch.situationBase.sm;
      ch.situationBase = null;
    }
    if (ch.actor) { try { this.physics.removeCharacter(ch.actor); } catch (e) { /* noop */ } }
    ch.actor = null;
    ch.spawned = false;
    ch.spawnedX = ch.x; ch.spawnedZ = ch.z; ch.spawnedYaw = ch.yaw;
    ch.speed = 0; ch.pvx = 0; ch.pvz = 0; ch.goal = null; ch.hold = false; ch.navReenter = null;
    ch.crowdTier = 'far'; ch.crowdProxy = false; ch.proxyActive = false;
    ch.crowdAnimation = false; ch.crowdPhysics = false; ch.crowdFace = 'off'; ch.facialOn = false;
    ch.lodDiv = 3; ch.aiDiv = 3; ch.animationAccum = 0;
    if (ch.group) ch.group.visible = false;
    if (ch.reaction) ch.reaction.reset();
    return true;
  }

  _spawnChar(ch) {
    if (!ch || ch.spawned !== false) return false;
    const hx = Number.isFinite(ch.spawnedX) ? ch.spawnedX : (ch.home ? ch.home.x : ch.x);
    const hz = Number.isFinite(ch.spawnedZ) ? ch.spawnedZ : (ch.home ? ch.home.z : ch.z);
    const n = this.nav.nearestPoint(hx, hz);
    const px = n.success ? n.point.x : hx, pz = n.success ? n.point.z : hz;
    ch.actor = this.physics.addCharacter(ch.id, { x: px, z: pz, radius: ch.radius, height: ch.height });
    ch.x = px; ch.z = pz;
    ch.previousPosition = { x: px, z: pz }; ch.previousBodyY = PHYS.groundOffset;
    ch.previousYaw = ch.yaw;
    if (this.crowd) {
      ch.agent = this.crowd.addAgent({ x: px, y: 0, z: pz }, {
        radius: Math.max(0.3, ch.radius), height: ch.height, maxAcceleration: 5.0,
        maxSpeed: (ch.spec && ch.spec.speed) || 1.3, collisionQueryRange: 1.3,
        pathOptimizationRange: 2.0, separationWeight: 1.0
      });
    }
    ch.spawned = true; ch.hold = false; ch.goal = null; ch.detour = null;
    // Reclaim the seat the body held before it was despawned when nobody else
    // took it meanwhile, so restored desk workers walk back and sit down again.
    if (ch.despawnSeat && !ch.seat && !ch.despawnSeat.occupiedBy && !ch.despawnSeat.reservedBy) {
      ch.seat = ch.despawnSeat;
      ch.home = { x: ch.seat.approach.x, z: ch.seat.approach.z, ry: ch.seat.ry };
    }
    ch.despawnSeat = null;
    ch.stuckTime = 0; ch.lastX = px; ch.lastZ = pz; ch.yieldInfo = { blocking: null, side: 0, action: 'clear', since: this.time };
    ch.animationAccum = 0; ch.aiAccum = 0;
    ch.crowdTier = 'medium'; ch.crowdAnimation = true; ch.crowdPhysics = true; ch.crowdFace = 'full'; ch.facialOn = true;
    if (ch.group) { ch.group.visible = true; ch.group.position.set(px, 0, pz); ch.group.rotation.y = ch.yaw; }
    if (ch.anim) { if (ch.anim.play) ch.anim.play('Idle', 0.15); }
    if (ch.sm) {
      const cur = ch.sm.currentName || 'commute';
      const seatless = ch.sm.states.toSeat ? 'commute' : (ch.sm.states.atStage ? 'commute' : (ch.spec && ch.spec.activity === 'walk' ? 'patrol' : 'commute'));
      if (['sitDown', 'seated', 'standUp', 'turnToSeat', 'toSeat', 'atStation', 'converse', 'replan'].includes(cur) && ch.sm.states[seatless]) {
        ch.sm.go(seatless, true);
      }
    }
    this._placeAgent(ch);
    ch.warpStep = true;
    return true;
  }

  crowdReport() {
    const profileId = this.profile ? this.profile.id : 'low';
    const rows = this.list.map((ch) => ({
      id: ch.id, role: ch.role, isPlayer: !!ch.isPlayer, employee: !!ch.employee,
      spawned: ch.spawned !== false,
      tier: ch.isPlayer ? 'near' : (ch.crowdTier || 'medium'),
      forced: !!ch.crowdForced,
      lodDiv: ch.lodDiv || 1, aiDiv: ch.aiDiv || 1,
      facial: ch.crowdFace || 'full', animation: ch.crowdAnimation !== false,
      physics: ch.crowdPhysics !== false, proxy: !!ch.proxyActive,
      hidden: !!(ch.group && ch.group.visible === false && ch.spawned !== false),
      variation: ch.variation ? variationSummary(ch.variation) : null
    }));
    const summary = summarizeCrowd(rows, {
      profileId, budgets: this.crowdBudget, density: this.crowdDensity,
      proxyTris: this.crowdProxy ? this.crowdProxy.triangles : 0
    });
    return Object.assign(summary, {
      stats: Object.assign({}, this.crowdStats),
      tiers: CROWD_TIER_SPECS,
      tierOrder: CROWD_TIERS.slice(),
      budgets: CROWD_BUDGETS,
      variation: this.variationReport(),
      rows
    });
  }

  variationReport() {
    const rows = this.list.filter((ch) => !ch.isPlayer && ch.variation).map((ch) => {
      const s = variationSummary(ch.variation);
      s.id = ch.id;
      s.profile = ch.profile ? ch.profile.id : null;
      s.model = ch.rbModel || null;
      s.voiceKey = s.voice ? [s.voice.style, Number(s.voice.pitch).toFixed(2), Number(s.voice.rate).toFixed(2)].join(':') : null;
      return s;
    });
    const rep = summarizeVariation(rows, rows.length);
    rep.models = new Set(rows.map((r) => r.model)).size;
    rep.rows = rows.map((r) => ({
      id: r.id, profile: r.profile, model: r.model, signature: r.signature, hash: r.hash,
      height: r.height, build: r.build, torso: r.torso, arms: r.arms,
      hair: r.hair, suit: r.suit, skin: r.skin, accent: r.accent,
      accessories: r.accessories.slice(), resting: r.resting,
      gaitPhase: r.gaitPhase, gaitCadence: r.gaitCadence,
      idlePhase: r.idlePhase, idleRate: r.idleRate, idleVariant: r.idleVariant,
      gestureStyle: r.gestureStyle, gestureRate: r.gestureRate,
      voice: r.voice, voiceKey: r.voiceKey
    }));
    return rep;
  }

  applyProfile(profile) {
    this.profile = profile;
    if (!profile) return;
    this.crowdBudget = crowdBudget(profile.id);
    // Shadow casting follows the profile for the characters that are alive.
    let cast = 0;
    for (const ch of this.list) {
      if (ch.isPlayer) continue;
      const on = cast < profile.cast.shadowCastLimit; cast++;
      if (ch.group) ch.group.traverse(o => { if (o.isMesh) o.castShadow = on; });
    }
  }

  dispose() {
    this.clearLayout();
    this.nav.dispose();
    this.physics.dispose();
    if (this.work) this.work.dispose();
    this.ready = false;
  }

  /* Debug/API helper: the full roster in this layout, with each employee's
     identity, workstation, current task and conversation history. */
  employees() {
    return this.workforceReport();
  }
}
