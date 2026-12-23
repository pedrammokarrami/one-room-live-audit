import * as THREE from 'three';
import { PhysicsWorld, PHYS } from './physics.js';
import { NavEngine } from './navigation.js';
import { LocomotionController } from './locomotion.js';
import { SEAT_POSE } from '../characters.js';
import { StateMachine, faceYawTo, angleTo } from './state-machine.js';
import { NpcBrain, plannerInfo } from './ai/brain.js';
import { InteractionBus } from './interactions/events.js';
import { assignWorkforce, planWorkplace, describeAssignment } from './assignments.js';
import { makeEmployeeBehavior, makeStageEmployeeBehavior } from './behaviors/employee.js';
import { profileForSpec, appearanceSignature } from './roster.js';
import { setCarriedVisible } from './appearance.js';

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
// Scratch vectors/quaternions for the seated foot plant (no allocation per frame).
const _ikH = new THREE.Vector3(), _ikK = new THREE.Vector3(), _ikA = new THREE.Vector3();
const _ikT = new THREE.Vector3(), _ikK2 = new THREE.Vector3(), _ikDir = new THREE.Vector3();
const _ikPole = new THREE.Vector3(), _ikV1 = new THREE.Vector3(), _ikV2 = new THREE.Vector3();
const _ikM = new THREE.Matrix4(), _ikQ = new THREE.Quaternion(), _ikQ1 = new THREE.Quaternion();
const _ikQ2 = new THREE.Quaternion(), _ikQP = new THREE.Quaternion(), _ikQF = new THREE.Quaternion();
const _headQ = new THREE.Quaternion(), _headAxis = new THREE.Vector3(), _headYaw = new THREE.Quaternion();
const _typeQ = new THREE.Quaternion(), _typeAxis = new THREE.Vector3();

function hashSeedFor(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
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
      enter(rt2, c) { rt2.hold(c); rt2.setAnim(c, 'Turn', 0.3); },
      update(rt2, c, dt, t) {
        rt2.hold(c);
        // Scan the room either side of the desk, then face it again.
        const sweep = Math.sin(t * 1.5) * 0.7;
        rt2.faceYaw(c, home.ry + sweep);
        if (t > 2.4) rt2.setAnim(c, 'Idle', 0.22);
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
    rt2.glideChar(c, g.fromX + (g.toX - g.fromX) * e, g.fromZ + (g.toZ - g.fromZ) * e);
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
      enter(rt2, c) { rt2.hold(c); rt2.setAnim(c, 'Turn', 0.25); c.seatGlide = null; },
      update(rt2, c) { rt2.hold(c); rt2.faceYaw(c, seat.ry); },
      next(rt2, c) {
        if (seat.occupiedBy && seat.occupiedBy !== c) return 'stepAside';
        return Math.abs(angleTo(c.yaw, seat.ry)) < 0.1 ? 'sitDown' : null;
      }
    },
    sitDown: {
      enter(rt2, c) {
        rt2.hold(c);
        c.seatTaken = !!(seat.occupiedBy && seat.occupiedBy !== c);
        if (c.seatTaken) return;
        seat.occupiedBy = c;
        c.seatGlide = { fromX: c.x, fromZ: c.z, toX: seat.x, toZ: seat.z, t: 0, dur: SIT_TIME };
        rt2.faceYaw(c, seat.ry, true);
        rt2.setAnim(c, 'Sit', 0.12);
      },
      update(rt2, c, dt) { rt2.hold(c); glide(rt2, c, dt); },
      exit(rt2, c) { c.seatGlide = null; },
      next(rt2, c) {
        if (c.seatTaken) return 'stepAside';
        return (c.anim.finishedOneShot() && (!c.seatGlide || c.seatGlide.t >= c.seatGlide.dur)) ? 'atStation' : null;
      }
    },
    atStation: {
      enter(rt2, c) { rt2.hold(c); rt2.setAnim(c, 'SitType', 0.25); c.interaction = { kind: 'workstation', x: seat.x, z: seat.z, seat: seat.id }; },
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
        c.seatGlide = { fromX: c.x, fromZ: c.z, toX: appr.x, toZ: appr.z, t: 0, dur: STAND_TIME };
        rt2.setAnim(c, 'StandUp', 0.12);
      },
      update(rt2, c, dt) { rt2.hold(c); glide(rt2, c, dt); },
      exit(rt2, c) { c.seatGlide = null; if (seat.occupiedBy === c) seat.occupiedBy = null; },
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
        for (let i = 0; i < 5; i++) {
          const cand = rt2.nav.randomNear(appr.x, appr.z, 2.4);
          if (!cand.success) continue;
          const d = Math.hypot(cand.randomPoint.x - appr.x, cand.randomPoint.z - appr.z);
          if (d > 0.9 && d < 2.5) { gx = cand.randomPoint.x; gz = cand.randomPoint.z; break; }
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
  let dir = 1;
  let idx = 1;
  ch.wps = wps;
  const goNext = (rt2, c) => {
    let next = idx + dir;
    if (next >= wps.length) { dir = -1; next = idx - 1; }
    else if (next < 0) { dir = 1; next = 1; }
    idx = Math.max(0, Math.min(wps.length - 1, next));
    rt2.requestGoal(c, wps[idx].x, wps[idx].z, { tol: 0.36, speed: 1.14 });
  };
  return new StateMachine(rt, ch, {
    patrol: {
      enter(rt2, c) { rt2.setAnim(c, 'Walk'); goNext(rt2, c); },
      update(rt2, c) { rt2.setAnim(c, 'Walk'); },
      next(rt2, c, t) {
        if (c.recovered) return 'patrol';
        if (rt2.arrived(c)) {
          const atEnd = idx === 0 || idx === wps.length - 1;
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
    rt2.glideChar(c, g.fromX + (g.toX - g.fromX) * e, g.fromZ + (g.toZ - g.fromZ) * e);
    g.t += dt;
  };
  return new StateMachine(rt, ch, {
    toSeat: {
      enter(rt2, c) { rt2.setAnim(c, 'Walk'); rt2.requestGoal(c, appr.x, appr.z, { tol: 0.18, speed: 1.05 }); },
      update(rt2, c) { rt2.setAnim(c, 'Walk'); },
      next(rt2, c, t) { if (rt2.arrived(c)) return 'turnToSeat'; return c.recovered ? 'toSeat' : (t > 30 ? 'replan' : null); }
    },
    turnToSeat: {
      enter(rt2, c) { rt2.hold(c); rt2.setAnim(c, 'Turn', 0.25); c.seatGlide = null; },
      update(rt2, c) { rt2.hold(c); rt2.faceYaw(c, seat.ry); },
      next(rt2, c) {
        if (seat.occupiedBy && seat.occupiedBy !== c) return 'avoid';
        return Math.abs(angleTo(c.yaw, seat.ry)) < 0.1 ? 'sitDown' : null;
      }
    },
    sitDown: {
      enter(rt2, c) {
        rt2.hold(c);
        c.seatTaken = !!(seat.occupiedBy && seat.occupiedBy !== c);
        if (c.seatTaken) return;
        seat.occupiedBy = c;
        c.seatGlide = { fromX: c.x, fromZ: c.z, toX: seat.x, toZ: seat.z, t: 0, dur: SIT_TIME };
        rt2.faceYaw(c, seat.ry, true);
        rt2.setAnim(c, 'Sit', 0.12);
      },
      update(rt2, c, dt) { rt2.hold(c); glide(rt2, c, dt); },
      exit(rt2, c) { c.seatGlide = null; },
      next(rt2, c) {
        if (c.seatTaken) return 'avoid';
        return (c.anim.finishedOneShot() && (!c.seatGlide || c.seatGlide.t >= c.seatGlide.dur)) ? 'seated' : null;
      }
    },
    seated: {
      enter(rt2, c) { rt2.hold(c); rt2.setAnim(c, 'SitIdle', 0.3); c.interaction = { kind: 'seat', x: seat.x, z: seat.z, seat: seat.id }; },
      update(rt2, c) { rt2.hold(c); },
      exit(rt2, c) { c.interaction = null; },
      next(rt2, c, t) { return t > 9 + (c.seed % 4) * 3.0 ? 'standUp' : null; }
    },
    standUp: {
      enter(rt2, c) {
        rt2.hold(c);
        c.seatGlide = { fromX: c.x, fromZ: c.z, toX: appr.x, toZ: appr.z, t: 0, dur: STAND_TIME };
        rt2.setAnim(c, 'StandUp', 0.12);
      },
      update(rt2, c, dt) { rt2.hold(c); glide(rt2, c, dt); },
      exit(rt2, c) { c.seatGlide = null; if (seat.occupiedBy === c) seat.occupiedBy = null; },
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
    this.recoveries = [];
    this.violations = [];
    this.replans = 0;
    this.navUpdates = 0;
    this.input = { f: 0, s: 0, sprint: false, canMove: false, yaw: 0 };
    this.navResult = null;
    this.maxNpc = 0;
    this.castLimit = 0;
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
    this.crowd = this.nav.createCrowd(Math.max(6, specs.length + 2));

    // Seat registry: every registered chair with its anchor, the seat surface
    // height, the facing the sitter takes, and an approach point in front of
    // the chair on the NavMesh where the sitter stands before sitting down
    // and after standing up.
    this.seats = (cfg.seats || []).map((s, i) => {
      const ry = s.ry || 0;
      const y = Number.isFinite(s.y) ? s.y : SEAT_POSE.refY;
      const ap = this._approachPoint(s.x, s.z, Math.sin(ry), Math.cos(ry));
      return { id: i + 1, kind: s.kind || 'chair', x: s.x, z: s.z, y, ry, anchor: { x: s.x, z: s.z }, approach: ap, exit: ap, occupiedBy: null, reservedBy: null };
    });
    for (const s of this.seats) this.seatById.set(s.id, s);

    const spawn = cfg.spawn || { x: 0, z: 2.75 };
    const pSpec = { role: 'main', activity: 'idle', suit: 0, height: 1.78, seed: 3, ry: 0 };
    this.player = this._createChar(pSpec, cfg.identity, { isPlayer: true, shadow: true, x: spawn.x, z: spawn.z });
    if (this.player) this.teleportPlayer(spawn.x, Math.min(spawn.z, 4.2), 0);

    this.npcRoot = new THREE.Group(); this.npcRoot.name = 'LayoutPeople';
    if (this.parent) this.parent.add(this.npcRoot);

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
  _approachPoint(x, z, fx, fz) {
    // In front of the chair first; then directly behind it (a desk chair has
    // no walkable floor between it and the desk, so its stance is behind the
    // backrest); then the sides.
    const tries = [[0.5, 0], [0.62, 0], [0.5, Math.PI], [0.7, Math.PI], [0.75, 0.5], [0.75, -0.5], [0.9, 0], [0.9, 1.0], [0.9, -1.0]];
    let best = null, bestD = Infinity;
    for (const [r, a] of tries) {
      const ca = Math.cos(a), sa = Math.sin(a);
      const cx = x + (fx * ca + fz * sa) * r, cz = z + (fz * ca - fx * sa) * r;
      const n = this.nav.nearestPoint(cx, cz);
      if (!n.success) continue;
      const d = Math.hypot(n.point.x - cx, n.point.z - cz);
      // An edge of the NavMesh this close to the stance is that stance: the
      // NavMesh is eroded away from the furniture, so the boundary in front
      // of a chair at a desk is the closest walkable spot to it.
      if (d < 0.32) return { x: n.point.x, z: n.point.z };
      if (d < bestD) { bestD = d; best = { x: n.point.x, z: n.point.z }; }
    }
    const at = this.nav.nearestPoint(x, z);
    if (best) return best;
    return at.success ? { x: at.point.x, z: at.point.z } : { x, z };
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
      ch.seatLift = Math.max(-0.35, Math.min(0.35, seat.y + SEAT_POSE.hipAboveSeat * scale - root * scale));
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
    const radius = isPlayer ? PHYS.player.radius : NPC_RADIUS;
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
    const id = this.nextId++;
    char.id = id; char.isPlayer = isPlayer; char.identity = identity;
    char.radius = radius; char.height = height;
    char.scale = height / ((this.characters && this.characters.baseHeight) || 1.873);
    char.x = sx; char.z = sz;
    char.yaw = (spec.ry || 0) + Math.PI;
    char.wantYaw = char.yaw;
    char.seat = null;
    char.partner = null;
    char.profile = isPlayer ? null : (spec.profile || profileForSpec(spec));
    char.employee = !isPlayer && !!char.profile && !char.profile.support;
    char.brain = !isPlayer && char.profile ? new NpcBrain(char.profile, char, { seed: hashSeedFor(char.profile.id + ':' + id + ':' + (spec.seed || 0)) }) : null;
    char.workplace = null;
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
    char.grounded = true; char.collisions = 0;
    char.interaction = null;
    char.seesPlayer = false;
    char.anim = new LocomotionController(char);
    char.anim.play('Idle', 0);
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
      ch.blockHandler = null; ch.typing = false; ch.typingAmp = 0;
    }
    this.list = []; this.byId.clear(); this.player = null;
    this.seats = []; this.seatById.clear();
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
    const n = this.nav.nearestPoint(x, z);
    let tx = n.success ? n.point.x : x, tz = n.success ? n.point.z : z;
    const free = this._resolveOverlap(p, tx, tz);
    p.x = free.x; p.z = free.z;
    p.yaw = yaw + Math.PI; p.wantYaw = p.yaw;
    p.vy = 0; p.speed = 0; p.goal = null; p.vx = 0; p.vz = 0;
    if (p.actor) this.physics.teleportCharacter(p.actor, p.x, PHYS.groundOffset + 0.002, p.z);
    if (p.group) { p.group.position.set(p.x, 0, p.z); p.group.rotation.y = p.yaw; }
    if (p.anim) { p.anim.play('Idle', 0); p.gait = 'Idle'; }
    p.seatGlide = null;
    p.warpStep = true;
  }

  playerState() {
    const p = this.player;
    if (!p) return { x: 0, y: 0, z: 2.75, yaw: 0, speed: 0, grounded: true };
    return { x: p.x, y: 0, z: p.z, yaw: p.yaw - Math.PI, speed: p.speed, grounded: p.grounded };
  }

  /* ---------------- behaviour helpers ---------------- */
  setAnim(ch, name, fade = 0.22) { if (ch.anim) ch.anim.play(name, fade); }
  hold(ch) { if (!ch.hold) { ch.hold = true; if (ch.agent) ch.agent.resetMoveTarget(); } }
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
    let tx = x, tz = z;
    if (snap) { const n = this.nav.nearestPoint(x, z); tx = n.success ? n.point.x : x; tz = n.success ? n.point.z : z; }
    const free = this._resolveOverlap(ch, tx, tz);
    ch.x = free.x; ch.z = free.z;
    if (ch.actor) this.physics.teleportCharacter(ch.actor, ch.x, PHYS.groundOffset + 0.002, ch.z);
    if (ch.group) ch.group.position.set(ch.x, 0, ch.z);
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
    if (ch.actor) this.physics.teleportCharacter(ch.actor, x, PHYS.groundOffset + 0.002, z);
    if (ch.group) ch.group.position.set(x, 0, z);
    ch.warpStep = true;
  }
  arrived(ch) {
    if (!ch.goal) return true;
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
  update(dt) {
    if (!this.ready || !this.layoutReady) return;
    this.accum = Math.min(this.accum + dt, 0.2);
    const h = PHYS.fixedDt;
    let steps = 0;
    while (this.accum >= h && steps < PHYS.maxSubSteps) { this.accum -= h; steps++; this._fixedStep(h); }
    // Animation follows the real frame delta, from the speed the fixed steps produced.
    for (const ch of this.list) {
      if (!ch.anim) continue;
      if (ch.lodDiv > 1 && (this.stepIndex % ch.lodDiv) !== (ch.lodTick % ch.lodDiv)) continue;
      ch.anim.update(dt);
      // Gaze: the clips carry head motion of their own; a small procedural
      // head offset on top makes an employee glance between the screen, the
      // room and the colleague they are helping without a face rig.
      if (!ch.isPlayer) {
        this._applyGaze(ch, dt);
        // Typing: the seated Rocketbox clip (SitType) breathes at the desk
        // but has no finger animation. A small post-mixer wrist/forearm
        // motion stands in for keystrokes; it is applied after the mixer
        // wrote this frame's pose, so it never accumulates.
        this._applyTyping(ch, dt);
      }
    }
    this._syncVisuals();
  }

  /* A small procedural typing overlay for an employee seated at their own
     workstation. It is only a wrist/forearm motion (no invented prop or
     clip); the honest limitation is that the Rocketbox clips have no
     finger bones. The amplitude follows precision and the stroke rate
     follows diligence, so two people do not type in unison. */
  _applyTyping(ch, dt) {
    ch.typing = false;
    ch.typingAmp = 0;
    if (ch.isPlayer || !ch.seat || !ch.sm) return;
    if (ch.sm.currentName !== 'atStation' || ch.responding) return;
    if (!ch.anim || ch.anim.current !== 'SitType') return;
    const B = ch.bones;
    if (!B) return;
    const rh = B.Bip01_R_Hand, lh = B.Bip01_L_Hand;
    const rf = B.Bip01_R_Forearm, lf = B.Bip01_L_Forearm;
    if (!rh && !lh) return;
    const p = (ch.profile && ch.profile.personality) || {};
    const speed = 2.6 + (p.diligence ?? 0.7) * 2.8;
    const amp = 0.012 + (p.precision ?? 0.7) * 0.014;
    const t = this.time * speed + (ch.id % 5) * 0.63;
    const key = (phase) => 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 3.1 + phase));
    const apply = (bone, a, b) => {
      if (!bone) return;
      _typeAxis.set(0, 0, 1); _typeQ.setFromAxisAngle(_typeAxis, (a - 0.5) * amp * 1.4);
      bone.quaternion.multiply(_typeQ);
      _typeAxis.set(1, 0, 0); _typeQ.setFromAxisAngle(_typeAxis, (b - 0.5) * amp);
      bone.quaternion.multiply(_typeQ);
    };
    apply(rh, key(0), key(1));
    apply(rf, key(1), key(0));
    apply(lh, key(2), key(3));
    apply(lf, key(3), key(2));
    ch.typing = true;
    ch.typingAmp = +amp.toFixed(3);
  }

  _applyGaze(ch, dt) {
    const head = ch.bones && ch.bones.Head;
    if (!head) return;
    const t = this.time + (ch.id % 7) * 0.9;
    const seated = ch.seat && ['atStation', 'observe'].includes(ch.sm ? ch.sm.currentName : '');
    const amount = ch.responding ? 0.02 : seated ? 0.035 : 0.05;
    const yaw = Math.sin(t * 0.31) * amount + (ch.responding ? angleTo(ch.yaw, ch.wantYaw) * 0.25 : 0);
    // Natural posture from the persona: a focused worker looks down at the
    // screen, an upright one keeps the head level, a relaxed one leans back.
    const posture = ch.profile && ch.profile.persona && ch.profile.persona.posture;
    const bias = posture === 'focused' ? -0.055 : posture === 'forward' ? -0.03
      : posture === 'relaxed' ? 0.025 : posture === 'guarded' ? 0.04 : 0;
    const pitch = bias + Math.sin(t * 0.23 + 1.3) * amount * 0.5;
    _headAxis.set(0, 1, 0); _headYaw.setFromAxisAngle(_headAxis, yaw);
    head.quaternion.multiply(_headYaw);
    _headAxis.set(1, 0, 0); _headYaw.setFromAxisAngle(_headAxis, pitch);
    head.quaternion.multiply(_headYaw);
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

  /* Keep a seated Rocketbox character's soles on the floor. The leg is a
     two-bone chain (thigh -> calf -> foot: each child sits along its parent's
     +X); the thigh and calf are re-solved by two-bone IK so the ankle reaches
     the floor at its own horizontal position, bending in the plane the clip
     already bends it in, and the foot keeps the flat world orientation the
     clip gave it. A chair higher than the clip's ~0.5 m seat therefore
     extends the legs to the floor instead of leaving the feet in the air. */
  _plantFeet(ch, ankleY) {
    const B = ch.bones, group = ch.group;
    if (!B || !B.Bip01_L_Thigh || !group) return;
    group.updateMatrixWorld(true);
    for (const s of ['L', 'R']) {
      const thigh = B['Bip01_' + s + '_Thigh'], calf = B['Bip01_' + s + '_Calf'], foot = B['Bip01_' + s + '_Foot'];
      if (!thigh || !calf || !foot) continue;
      _ikH.setFromMatrixPosition(thigh.matrixWorld);
      _ikK.setFromMatrixPosition(calf.matrixWorld);
      _ikA.setFromMatrixPosition(foot.matrixWorld);
      if (Math.abs(_ikA.y - ankleY) < 0.003) continue;
      _ikT.set(_ikA.x, ankleY, _ikA.z);
      const l1 = _ikH.distanceTo(_ikK), l2 = _ikK.distanceTo(_ikA);
      if (l1 < 1e-4 || l2 < 1e-4) continue;
      _ikDir.subVectors(_ikT, _ikH);
      let d = _ikDir.length();
      if (d < 1e-4) continue;
      _ikDir.divideScalar(d);
      d = Math.min(l1 + l2 - 0.002, Math.max(Math.abs(l1 - l2) + 0.002, d));
      _ikT.copy(_ikH).addScaledVector(_ikDir, d);
      _ikPole.subVectors(_ikK, _ikH);
      _ikPole.addScaledVector(_ikDir, -_ikPole.dot(_ikDir));
      if (_ikPole.lengthSq() < 1e-8) {
        _ikPole.set(Math.sin(group.rotation.y), 0, Math.cos(group.rotation.y));
        _ikPole.addScaledVector(_ikDir, -_ikPole.dot(_ikDir));
        if (_ikPole.lengthSq() < 1e-8) continue;
      }
      _ikPole.normalize();
      const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
      const lift = Math.sqrt(Math.max(0, l1 * l1 - a * a));
      _ikK2.copy(_ikH).addScaledVector(_ikDir, a).addScaledVector(_ikPole, lift);
      // remember the clip's flat foot orientation before the leg moves
      _ikQF.setFromRotationMatrix(_ikM.extractRotation(foot.matrixWorld));
      // thigh: swing the knee onto the solved point
      _ikQ1.setFromUnitVectors(_ikV1.subVectors(_ikK, _ikH).normalize(), _ikV2.subVectors(_ikK2, _ikH).normalize());
      _ikQP.setFromRotationMatrix(_ikM.extractRotation(thigh.parent.matrixWorld));
      _ikQ.setFromRotationMatrix(_ikM.extractRotation(thigh.matrixWorld)).premultiply(_ikQ1);
      thigh.quaternion.copy(_ikQP.invert()).multiply(_ikQ);
      thigh.updateWorldMatrix(false, true);
      // calf: swing the ankle onto the floor target
      _ikK.setFromMatrixPosition(calf.matrixWorld);
      _ikA.setFromMatrixPosition(foot.matrixWorld);
      _ikQ2.setFromUnitVectors(_ikV1.subVectors(_ikA, _ikK).normalize(), _ikV2.subVectors(_ikT, _ikK).normalize());
      _ikQP.setFromRotationMatrix(_ikM.extractRotation(thigh.matrixWorld));
      _ikQ.setFromRotationMatrix(_ikM.extractRotation(calf.matrixWorld)).premultiply(_ikQ2);
      calf.quaternion.copy(_ikQP.invert()).multiply(_ikQ);
      calf.updateWorldMatrix(false, true);
      // foot: keep its flat world orientation
      _ikQP.setFromRotationMatrix(_ikM.extractRotation(calf.matrixWorld));
      foot.quaternion.copy(_ikQP.invert()).multiply(_ikQF);
      foot.updateWorldMatrix(false, true);
    }
  }

  _fixedStep(h) {
    this.time += h; this.stepIndex++;
    const p = this.player;
    for (const ch of this.list) {
      if (ch.isPlayer || !ch.sm) continue;
      // LOD for distant NPCs: their AI runs less often when far from the player.
      if (ch.lodDiv > 1 && (this.stepIndex % ch.lodDiv) !== (ch.lodTick % ch.lodDiv)) continue;
      ch.sm.update(h);
    }
    if (p) this._movePlayer(h);
    if (this.crowd) this.crowd.update(h);
    for (const ch of this.list) if (!ch.isPlayer) this._applyCrowdMovement(ch, h);
    this.physics.step();
    this.fixedSteps++;
    this._updateDynamicObstacles(h);
    for (const ch of this.list) if (!ch.isPlayer) this._postStep(ch, h);
    this._tickBrains(h);
    this._updatePerception();
    this._updateInteractions();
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
    for (const ch of this.list) {
      if (!ch.brain) continue;
      ch.brain.tick(step, { time: this.time });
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
    let tvx = 0, tvz = 0;
    if (inp.canMove && !p.hold) {
      const fwdX = -Math.sin(inp.yaw), fwdZ = -Math.cos(inp.yaw);
      const rightX = Math.cos(inp.yaw), rightZ = -Math.sin(inp.yaw);
      let mx = fwdX * inp.f + rightX * inp.s; let mz = fwdZ * inp.f + rightZ * inp.s;
      const ml = Math.hypot(mx, mz);
      if (ml > 1) { mx /= ml; mz /= ml; }
      const speed = inp.sprint ? PHYS.player.runSpeed : PHYS.player.walkSpeed;
      const mag = Math.min(1, Math.hypot(inp.f, inp.s));
      tvx = mx * speed * mag; tvz = mz * speed * mag;
    }
    const accel = 1 - Math.exp(-(inp.canMove ? PHYS.player.accel : PHYS.player.decel) * h);
    p.vx = (p.vx || 0) + (tvx - (p.vx || 0)) * accel;
    p.vz = (p.vz || 0) + (tvz - (p.vz || 0)) * accel;
    if (Math.abs(p.vx) < 0.01) p.vx = 0;
    if (Math.abs(p.vz) < 0.01) p.vz = 0;
    const prevX = p.x, prevZ = p.z;
    const res = this.physics.moveCharacter(p.actor, p.vx * h, -0.06, p.vz * h);
    p.x = res.x; p.z = res.z; p.grounded = res.grounded; p.collisions = res.collisions;
    if (p.x === prevX && p.vx !== 0) p.vx *= 0.4;
    if (p.z === prevZ && p.vz !== 0) p.vz *= 0.4;
    const mx = res.x - prevX, mz = res.z - prevZ;
    p.speed = Math.hypot(mx, mz) / h;
    p.pvx = mx / h; p.pvz = mz / h;
    // Standing still, the player turns in place toward the direction the
    // camera looks (the input yaw); walking, toward the movement itself.
    if (p.speed > 0.12) p.wantYaw = Math.atan2(-mx, -mz) + Math.PI;
    else if (inp.canMove && !p.hold) p.wantYaw = inp.yaw + Math.PI;
    // A turn in place is bounded (6.5/s exponential approach, under the
    // 0.55 rad per 50 ms the Mission 03 turn test allows, instead of the
    // 0.63 rad a 9.5/s approach gave from a quarter turn away).
    const diff = angleTo(p.yaw, p.wantYaw);
    p.yaw += diff * Math.min(1, h * 6.5);
    if (p.anim) {
      const sp = p.speed;
      const want = sp > 2.2 ? 'Run' : sp > 0.14 ? 'Walk' : 'Idle';
      // Natural gait transitions: a first step out of idle, a last step into a
      // stop, and turning in place when the body rotates with no speed.
      const turning = sp < 0.35 && Math.abs(angleTo(p.yaw, p.wantYaw)) > 0.2;
      if (want !== p.gait) {
        if (want === 'Walk' && (p.gait === 'Idle' || !p.gait)) p.anim.play('StartWalk', 0.08);
        else if (want === 'Idle' && (p.gait === 'Walk' || p.gait === 'Run')) p.anim.play('StopWalk', 0.08);
        else p.anim.play(want, 0.2);
        p.gait = want;
      }
      const cur = p.anim.current;
      if (cur === 'StartWalk' && p.anim.finishedOneShot()) p.anim.play(want, 0.14);
      else if (cur === 'StopWalk' && p.anim.finishedOneShot()) p.anim.play(turning ? 'Turn' : 'Idle', 0.14);
      else if (cur === 'Turn' && !turning) p.anim.play(want, 0.2);
      else if (turning && (cur === 'Idle' || cur === 'StopWalk')) p.anim.play('Turn', 0.2);
      else if (cur !== 'StartWalk' && cur !== 'StopWalk' && cur !== 'Turn') p.anim.play(want, 0.2);
      p.anim.setSpeed(sp);
    }
  }

  _applyCrowdMovement(ch, h) {
    if (ch.warpStep) { ch.warpStep = false; return; }
    if (!ch.agent || ch.hold || !ch.goal) {
      if (ch.hold) {
        const res = this.physics.moveCharacter(ch.actor, 0, -0.06, 0);
        ch.x = res.x; ch.z = res.z; ch.grounded = res.grounded; ch.collisions = res.collisions;
        ch.speed = 0; ch.pvx = 0; ch.pvz = 0;
        // A held character still turns toward its wanted facing, at a limited
        // rate (turning in place: glancing around, turning to a chair).
        const diff = angleTo(ch.yaw, ch.wantYaw);
        if (Math.abs(diff) > 0.006) ch.yaw += diff * Math.min(1, h * 4.2);
        if (ch.anim && ch.anim.current && !['Sit', 'StandUp', 'SitIdle', 'Turn', 'Interact', 'StartWalk', 'StopWalk'].includes(ch.anim.current)) ch.anim.setSpeed(0);
      }
      return;
    }
    const ap = ch.agent.position();
    let dx = ap.x - ch.x, dz = ap.z - ch.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.6) {
      // The crowd jumped (teleport): follow the body, keeping clear of others.
      const free = this._resolveOverlap(ch, ap.x, ap.z);
      ch.x = free.x; ch.z = free.z;
      this.physics.teleportCharacter(ch.actor, ch.x, PHYS.groundOffset + 0.002, ch.z);
      if (ch.group) ch.group.position.set(ch.x, 0, ch.z);
      return;
    }
    if (d > ch.goal.speed * h * 1.6 + 0.02) { dx = (dx / d) * (ch.goal.speed * h * 1.6 + 0.02); dz = (dz / d) * (ch.goal.speed * h * 1.6 + 0.02); }
    const prevX = ch.x, prevZ = ch.z;
    const res = this.physics.moveCharacter(ch.actor, dx, -0.06, dz);
    ch.x = res.x; ch.z = res.z; ch.grounded = res.grounded; ch.collisions = res.collisions;
    const mx = res.x - prevX, mz = res.z - prevZ;
    ch.speed = Math.hypot(mx, mz) / h;
    ch.pvx = mx / h; ch.pvz = mz / h;
    if (ch.speed > 0.05) ch.wantYaw = Math.atan2(-mx, -mz) + Math.PI;
    const diff = angleTo(ch.yaw, ch.wantYaw);
    ch.yaw += diff * Math.min(1, h * 6.5);
    // Keep the crowd agent on the body that was actually resolved by physics.
    if (Math.hypot(res.x - ap.x, res.z - ap.z) > 0.18) ch.agent.teleport({ x: ch.x, y: 0, z: ch.z });
    if (ch.anim) {
      // A walking state keeps its Walk clip through a stop-start (the crowd
      // agent braking at a waypoint or accelerating out of a pause) for a
      // short grace; only a body that stays stopped is Idle, and Run is for
      // goals that really ask for a run speed.
      if (ch.speed < 0.05) ch.slowTime = (ch.slowTime || 0) + h; else ch.slowTime = 0;
      const cur = ch.anim.current;
      let want;
      if (ch.goal && ch.goal.speed > 2.2) want = 'Run';
      else if (ch.speed > 0.05) want = 'Walk';
      else if ((cur === 'Walk' || cur === 'Run') && (ch.slowTime || 0) < 0.35) want = cur;
      else want = 'Idle';
      ch.anim.play(want, 0.2);
      ch.anim.setSpeed(ch.speed);
    }
  }

  _postStep(ch, h) {
    // Stuck detection: a character with a goal that makes no progress stops,
    // verifies, and is re-planned onto a reachable point; a third failure
    // recovers it to the nearest NavMesh point.
    if (!ch.goal || ch.hold) {
      ch.stuckTime = 0; ch.lastX = ch.x; ch.lastZ = ch.z;
      return;
    }
    const d = Math.hypot(ch.x - ch.lastX, ch.z - ch.lastZ);
    if (d > 0.012) { ch.lastX = ch.x; ch.lastZ = ch.z; ch.stuckTime = 0; ch.recovered = false; return; }
    ch.stuckTime += h;
    if (ch.stuckTime < 1.6) return;
    ch.recoverCount = (ch.recoverCount || 0) + 1;
    const teleported = ch.recoverCount > 2;
    this.recoveries.push({ id: ch.id, role: ch.role, time: +this.time.toFixed(2), count: ch.recoverCount, teleported });
    if (this.recoveries.length > 60) this.recoveries.shift();
    if (teleported) {
      const n = this.nav.nearestPoint(ch.x, ch.z);
      const tx = n.success ? n.point.x : ch.home.x;
      const tz = n.success ? n.point.z : ch.home.z;
      this.teleportChar(ch, tx, tz);
      ch.recoverCount = 0;
    } else {
      const alt = this.nav.randomNear(ch.goal.x, ch.goal.z, 1.2);
      if (alt.success && Math.hypot(alt.randomPoint.x - ch.x, alt.randomPoint.z - ch.z) > 0.35 && ch.agent) {
        ch.goal.x = alt.randomPoint.x; ch.goal.z = alt.randomPoint.z;
        ch.agent.requestMoveTarget({ x: ch.goal.x, y: 0, z: ch.goal.z });
      }
    }
    ch.recovered = true;
    ch.stuckTime = 0; ch.lastX = ch.x; ch.lastZ = ch.z;
  }

  _updatePerception() {
    const p = this.player; if (!p) return;
    for (const ch of this.list) {
      if (ch.isPlayer) continue;
      const dx = p.x - ch.x, dz = p.z - ch.z;
      const d = Math.hypot(dx, dz);
      const fx = Math.sin(ch.yaw), fz = Math.cos(ch.yaw);
      const dot = d > 0.001 ? (dx * fx + dz * fz) / d : 0;
      ch.seesPlayer = d < 2.6 && dot > 0.25;
      ch.playerDistance = d;
      // LOD: AI runs at 1/3 rate for characters far from the player.
      ch.lodDiv = d > 15 ? 3 : d > 8 ? 2 : 1;
    }
  }

  _updateInteractions() {
    let active = 0;
    for (const ch of this.list) {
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
  _syncVisuals() {
    for (const ch of this.list) {
      if (!ch.group) continue;
      let y = 0;
      if (ch.actor) y = Math.max(0, this.physics.position(ch.actor).y - PHYS.groundOffset);
      const factor = ch.seat ? this._seatFactor(ch) : 0;
      const lift = (ch.seat && ch.seatLift) ? ch.seatLift * factor : 0;
      y += lift;
      ch.renderY = y;
      ch.group.position.set(ch.x, y, ch.z);
      ch.group.rotation.y = ch.yaw;
      // A carried tablet / clipboard is put away while its owner works at a
      // keyboard, so it does not intersect the desk or the hands.
      const state = ch.sm ? ch.sm.currentName : '';
      const seated = !!ch.seat && ['sitDown', 'atStation', 'observe', 'standUp', 'seated'].includes(state);
      if (ch.accessories) setCarriedVisible(ch.accessories, !seated);
      // Seated feet stay on the floor (a taller chair extends the legs).
      if (ch.seat && factor > 0.001) this._plantFeet(ch, y - lift + 0.105 * (ch.scale || 1));
    }
  }

  /* ---------------- simulation for tests & still mode ---------------- */
  settle(seconds = 4) {
    if (!this.ready || !this.layoutReady) return null;
    const steps = Math.min(2400, Math.round(seconds / PHYS.fixedDt));
    for (let i = 0; i < steps; i++) {
      this._fixedStep(PHYS.fixedDt);
      for (const ch of this.list) if (ch.anim) ch.anim.tickOneShot(PHYS.fixedDt);
    }
    this.settleRuns++;
    // finish the animation in the pose the behaviour chose
    for (const ch of this.list) {
      if (!ch.anim) continue;
      if (['Walk', 'Idle', 'Type', 'Talk', 'Listen', 'Present'].includes(ch.anim.current)) ch.anim.play(ch.anim.current, 0);
    }
    this._syncVisuals();
    return this.snapshot();
  }

  simulate(seconds = 5, opts = {}) {
    if (!this.ready || !this.layoutReady) return null;
    const h = PHYS.fixedDt;
    const steps = Math.round(seconds / h);
    const saveInput = Object.assign({}, this.input);
    if (opts.input) this.input = Object.assign({}, this.input, opts.input);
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
    for (let i = 0; i < steps; i++) {
      this._fixedStep(h);
      for (const ch of this.list) if (ch.anim) ch.anim.tickOneShot(h);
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
      // simulated window.
      const cand = this.nav.randomNear(home.x, home.z, ch.seat ? 1.8 : 4.2);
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

  /* Test hook: seat the first sitter on a free seat of the given kind, so
     every supported seating type can be exercised on the real anchor. */
  seatKind(kind) {
    if (!this.ready || !this.layoutReady) return { ok: false };
    // Prefer a real sitter so the sitter seat kind is exercised by the role
    // the tests (and the UI) call a sitter.
    const sitter = this.list.find(c => !c.isPlayer && c.role === 'sitter') || this.list.find(c => !c.isPlayer && c.seat);
    if (!sitter) return { ok: false, reason: 'no-sitter' };
    const seat = this.seats.find(s => s.kind === kind && (!s.reservedBy || s.reservedBy === sitter) && (!s.occupiedBy || s.occupiedBy === sitter));
    if (!seat) return { ok: false, reason: 'no-seat-of-kind' };
    if (sitter.seat && sitter.seat !== seat) {
      if (sitter.seat.occupiedBy === sitter) sitter.seat.occupiedBy = null;
      if (sitter.seat.reservedBy === sitter) sitter.seat.reservedBy = null;
    }
    seat.reservedBy = sitter;
    sitter.seat = seat;
    sitter.home = { x: seat.approach.x, z: seat.approach.z, ry: seat.ry };
    this._seatSetup(sitter, seat);
    sitter.sm = makeSitterBehavior(this, sitter);
    this.teleportChar(sitter, seat.approach.x, seat.approach.z, false);
    this._placeAgent(sitter);
    return { ok: true, seat: seat.id, kind: seat.kind, x: seat.x, z: seat.z, sitter: sitter.id };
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
        anim: ch.anim ? ch.anim.current : null, x: +ch.x.toFixed(2), z: +ch.z.toFixed(2),
        yaw: +((ch.yaw - Math.PI)).toFixed(2), speed: +ch.speed.toFixed(2),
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
        recoveries: ch.recoverCount || 0, replans: ch.replanCount || 0, seesPlayer: !!ch.seesPlayer,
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
        typingAmp: ch.typingAmp || 0
      });
    }
    return {
      time: +this.time.toFixed(2), fixedSteps: this.fixedSteps, ready: this.ready,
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
        occupiedBy: s.occupiedBy ? s.occupiedBy.id : null, reservedBy: s.reservedBy ? s.reservedBy.id : null
      })),
      obstacles: this.obstacles.map(o => ({
        x: +o.x.toFixed(2), z: +o.z.toFixed(2), ry: +o.ry.toFixed(2), hw: o.hw, hd: o.hd, h: o.h,
        hasNavObstacle: !!o.nav
      })),
      colliders: (this.physics.statics || []).map(s => ({ x: +s.x.toFixed(2), z: +s.z.toFixed(2), hw: +s.hw.toFixed(2), hd: +s.hd.toFixed(2), ry: s.ry, tag: s.tag })),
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
    const progress = {
      planned: 0, started: 0, completed: 0, failed: 0,
      blocked: 0, resolved: 0, interruptions: 0, handoffs: 0
    };
    const reports = [];
    for (const ch of this.list) {
      if (ch.isPlayer || !ch.profile) continue;
      if (ch.brain) {
        brains++; decisions += ch.brain.decisions; tasks += ch.brain.performance.tasks;
        for (const k of Object.keys(progress)) {
          if (Number.isFinite(ch.brain.progress[k])) progress[k] += ch.brain.progress[k];
        }
        for (const e of ch.brain.progressLog) reports.push(Object.assign({ charId: ch.id }, e));
      }
      if (ch.profile.support) continue;
      const a = describeAssignment(ch);
      employees.push(Object.assign(a, {
        charId: ch.id,
        state: ch.sm ? ch.sm.currentName : null,
        anim: ch.anim ? ch.anim.current : null,
        typing: !!ch.typing,
        brain: ch.brain ? ch.brain.summary() : null
      }));
    }
    reports.sort((a, b) => a.t - b.t);
    return {
      identity: this.identityId, dept: this.deptId,
      employees: employees.sort((a, b) => a.name.localeCompare(b.name)),
      employeeCount: employees.length,
      brains, decisions, tasks,
      progress,
      reports: reports.slice(-24),
      identities: this.list.filter(c => c.profile).length,
      typing: this.list.filter(c => !c.isPlayer && c.typing).length,
      interactions: this.events ? this.events.snapshot() : { open: 0, completed: 0, kinds: {}, scenarios: 0, events: [] },
      offline: !plannerInfo().configured && this.planCalls === 0,
      planner: plannerInfo(),
      profiles: this.list.filter(c => !c.isPlayer && c.profile).length
    };
  }

  /* The Mission 05 identity registry export: one record per NPC in the
     current layout with the profile the roster authored, their appearance
     signature, their live work state and whether continuity was restored
     from the local store. Nothing is invented here. */
  registryExport() {
    const out = [];
    for (const ch of this.list) {
      if (ch.isPlayer || !ch.profile) continue;
      const p = ch.profile;
      const persona = ch.persona || p.persona || {};
      out.push({
        charId: ch.id,
        profileId: p.id,
        name: p.name,
        profession: p.profession,
        title: p.title || p.profession,
        support: !!p.support,
        employee: !p.support,
        department: ch.spec && ch.spec.employeeDept ? ch.spec.employeeDept : null,
        archetype: p.archetype || null,
        seniority: p.seniority || null,
        experience: p.experience ?? null,
        communication: p.communication || null,
        workPreferences: p.workPreferences || null,
        skills: p.skills || [],
        responsibilities: p.responsibilities || [],
        behavioralPreferences: p.behavioralPreferences || null,
        persona: {
          model: persona.model || null, hairStyle: persona.hairStyle || null,
          faceWidth: persona.faceWidth ?? null, faceDepth: persona.faceDepth ?? null,
          posture: persona.posture || null, skin: persona.skin || null,
          hair: persona.hair || null, suit: persona.suit || null, accent: persona.accent || null,
          build: persona.build ?? null, accessories: persona.accessories || []
        },
        signature: appearanceSignature(persona),
        persisted: !!(ch.brain && ch.brain.restored),
        tasksDone: ch.brain ? ch.brain.tasksDone : 0,
        decisions: ch.brain ? ch.brain.decisions : 0
      });
    }
    return out.sort((a, b) => a.profileId.localeCompare(b.profileId));
  }

  /* Test hook: inject a real blocked-task condition on one employee. The
     employee's own behaviour handler records the blocker, walks to a real
     colleague for help and continues — the same code path a blocked walk
     or a busy host uses. Returns false when the person cannot be blocked
     right now (no intent or not in a work state). */
  blockTask(nameOrId, reason = 'blocked') {
    if (!this.ready || !this.layoutReady) return false;
    const ch = this.list.find(c => !c.isPlayer && c.profile &&
      (c.profile.id === nameOrId || c.profile.name === nameOrId || String(c.id) === String(nameOrId)));
    if (!ch || !ch.blockHandler) return false;
    return !!ch.blockHandler(reason);
  }

  /* Real performance measurement in the running browser: the utility engine
     is benchmarked on every employee's own task library (no mock scoring),
     then a short real simulation window is timed for step cost and the AI
     share of that window. Live FPS/heap are read by the caller from the
     renderer stats after this returns. */
  benchmark(opts = {}) {
    if (!this.ready || !this.layoutReady) return null;
    const clock = (typeof performance !== 'undefined' && performance.now) ? () => performance.now() : () => Date.now();
    const iterations = opts.iterations || 200;
    const perBrain = [];
    let scoreMs = 0, scoreDecisions = 0, scoreCalls = 0;
    for (const ch of this.list) {
      if (!ch.brain || !ch.brain.benchmarkScoring) continue;
      const r = ch.brain.benchmarkScoring(iterations);
      if (!r) continue;
      scoreMs += r.totalMs; scoreDecisions += r.iterations; scoreCalls += r.calls;
      perBrain.push({ id: ch.profile.id, name: ch.profile.name, msPerDecision: r.msPerDecision });
    }
    perBrain.sort((a, b) => b.msPerDecision - a.msPerDecision);
    const simSeconds = opts.seconds || 4;
    const brains = this.list.filter(c => c.brain).length;
    const stepsBefore = this.fixedSteps;
    let aiBefore = 0, decisionsBefore = 0;
    for (const ch of this.list) {
      if (!ch.brain) continue;
      aiBefore += ch.brain.decisionMs;
      decisionsBefore += ch.brain.decisions;
    }
    const t0 = clock();
    this.simulate(simSeconds);
    const wallMs = Math.max(0, clock() - t0);
    const fixed = this.fixedSteps - stepsBefore;
    let aiAfter = 0, decisionsAfter = 0;
    for (const ch of this.list) {
      if (!ch.brain) continue;
      aiAfter += ch.brain.decisionMs;
      decisionsAfter += ch.brain.decisions;
    }
    const aiMs = Math.max(0, aiAfter - aiBefore);
    return {
      profile: this.profile ? this.profile.id : null,
      npcs: this.list.filter(c => !c.isPlayer).length,
      brains,
      scoring: {
        iterations, decisionSamples: scoreDecisions, scoreCalls,
        totalMs: +scoreMs.toFixed(3),
        avgMsPerDecision: +(scoreMs / Math.max(1, scoreDecisions)).toFixed(4),
        slowest: perBrain.slice(0, 3)
      },
      simulation: {
        simulatedSeconds: simSeconds, fixedSteps: fixed,
        wallMs: +wallMs.toFixed(1),
        msPerFixedStep: +(wallMs / Math.max(1, fixed)).toFixed(3),
        simulatedSecondsPerWallSecond: +(simSeconds / Math.max(0.001, wallMs / 1000)).toFixed(2),
        decisionsInWindow: decisionsAfter - decisionsBefore,
        aiDecisionMsInWindow: +aiMs.toFixed(3),
        aiSharePercent: +((aiMs / Math.max(0.001, wallMs)) * 100).toFixed(3)
      },
      typing: this.list.filter(c => !c.isPlayer && c.typing).length
    };
  }

  applyProfile(profile) {
    this.profile = profile;
    if (!profile) return;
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
    this.ready = false;
  }

  /* Debug/API helper: the full roster in this layout, with each employee's
     identity, workstation, current task and conversation history. */
  employees() {
    return this.workforceReport();
  }
}
