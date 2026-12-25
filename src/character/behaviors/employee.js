import { StateMachine, faceYawTo } from '../state-machine.js';
import { chooseConsultHost, consultPoint, chooseVisitPoint } from '../assignments.js';

/* =========================================================
   EMPLOYEE BEHAVIOUR

   The executable half of the workforce: a hierarchical state machine that
   takes the intent its brain chose and performs it in the room.

   States the rest of the engine and the tests know are preserved verbatim —
   `commute`, `atStation` (seated, SitType, `interaction: workstation`),
   `observe` (SitIdle), `sitDown`, `standUp`, `replan` — because the seating,
   anchoring and animation contracts depend on them. The new states sit around
   that spine:

     atStation ─▶ observe ─┬─▶ atStation   (another work block)
                           └─▶ standUp ─▶ walkTo ─▶ perform ─▶ returnHome
                                                        │            │
                                     review / consult /  │            ▼
                                     inspect / visit /   └──────▶ commute
                                     break

   A consultation is cooperative: the visitor opens a request in the interaction
   bus, the host's own machine answers it while seated, and both brains record
   the exchange.
   ========================================================= */

const ARRIVE = 0.22;

function angleTo(a, b) { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; }

export function makeEmployeeBehavior(rt, ch) {
  const seat = ch.seat;
  const appr = seat.approach;
  const brain = ch.brain;
  const prof = ch.profile || {};
  const behavior = prof.behaviour || {};
  const SIT_TIME = 0.9, STAND_TIME = 0.7;

  const glide = (rt2, c, dt) => {
    const g = c.seatGlide; if (!g) return;
    const u = Math.min(1, g.t / g.dur);
    const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
    const p = rt2.glidePathPoint(g, e);
    rt2.glideChar(c, p.x, p.z);
    g.t += dt;
  };

  /* Ask the brain what to do now. The brain sees the live room: which
     colleague is free, whether the seat exists, and the clock. */
  const decide = (rt2, c) => {
    if (!brain) return null;
    const host = chooseConsultHost(rt2, c);
    const ctx = {
      time: rt2.time,
      host,
      hasSeat: !!c.seat,
      resolve: (task) => {
        if (task.place === 'colleague') return !!host;
        return true;
      }
    };
    const resumed = brain.takeInterruptedTask(ctx);
    const intent = resumed || brain.chooseActivity(ctx);
    if (intent) c.intent = intent;
    return intent;
  };

  /* Where an intent happens. Resolved against the live layout, never invented. */
  const placeFor = (rt2, c, intent) => {
    const wp = c.workplace || {};
    if (intent.place === 'colleague') {
      const host = intent.hostId ? rt2.byId.get(intent.hostId) : null;
      if (!host) return null;
      return { kind: 'colleague', host, point: consultPoint(rt2, host, c), face: faceYawTo(0, 0, 1, 0) };
    }
    if (intent.place === 'lounge') return { kind: 'stand', point: wp.lounge || wp.plaza || { x: appr.x, z: appr.z }, face: null };
    if (intent.place === 'plaza') {
      // Visiting the floor means walking to another team's workstation, not a
      // lap of the aisle.
      const visit = chooseVisitPoint(rt2, c);
      if (visit) return { kind: 'stand', point: visit.point, face: null, department: visit.department };
      return { kind: 'stand', point: wp.plaza || { x: appr.x, z: appr.z }, face: null };
    }
    if (intent.place === 'station') return { kind: 'stand', point: wp.station || { x: appr.x, z: appr.z }, face: seat.ry };
    return { kind: 'stand', point: wp.desk || { x: appr.x, z: appr.z }, face: seat.ry };
  };

  const startIntent = (rt2, c, intent) => {
    if (!intent) { c.sm.go('atStation', true); return; }
    if (intent.place === 'desk') {
      c.workAnim = intent.anim || behavior.workAnim || 'SitType';
      c.sessionSeconds = intent.remaining ?? intent.duration ?? 45;
      c.taskElapsed = Math.max(0, (intent.duration || c.sessionSeconds) - c.sessionSeconds);
      c.workLabel = intent.label;
      rt2.setAnim(c, c.workAnim, 0.25);
      c.interaction = { kind: 'workstation', x: seat.x, z: seat.z, seat: seat.id };
      brain && brain.beginTask(intent);
      return;
    }
    c.place = placeFor(rt2, c, intent);
    if (!c.place) {
      if (brain) brain.failTask(intent, { time: rt2.time, reason: 'no-valid-place' });
      c.lastTaskOutcome = 'failed'; c.intent = null; c.place = null; c.sm.go('returnHome', true); return;
    }
    c.sm.go('walkTo', true);
  };

  const finishIntent = (rt2, c, outcome = 'completed') => {
    const ok = outcome === true || outcome === 'completed';
    const task = c.intent;
    if (brain && task) {
      if (ok) brain.completeTask(task, { time: rt2.time });
      else if (outcome === 'failed') brain.failTask(task, { time: rt2.time, reason: 'behavior-failed' });
      else brain.interruptTask(task, { time: rt2.time, reason: 'behavior-cancelled' });
    }
    c.lastTaskOutcome = ok ? 'completed' : (outcome === 'failed' ? 'failed' : 'cancelled');
    if (c.place && c.place.host && rt2.events) rt2.events.finish(c.place.host, rt2.time, ok ? 'resolved' : (outcome === 'failed' ? 'failed' : 'cancelled'));
    c.intent = null; c.place = null; c.workLabel = null; c.taskElapsed = 0;
  };

  return new StateMachine(rt, ch, {
    /* Walk to the workstation approach; the seat is this employee's own. */
    commute: {
      enter(rt2, c) { rt2.setAnim(c, 'Walk'); rt2.requestGoal(c, appr.x, appr.z, { tol: 0.18, speed: 1.3 }); },
      update(rt2, c) { rt2.setAnim(c, 'Walk'); },
      next(rt2, c, t) {
        if (rt2.arrived(c)) return 'turnToSeat';
        if (c.recovered) return 'replan';
        return t > 40 ? 'replan' : null;
      }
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
    /* Seated work. The clip and the label come from the intent; the host of a
       colleague's question answers here, without standing up. */
    atStation: {
      enter(rt2, c) {
        rt2.hold(c);
        seat.occupiedBy = c; seat.phase = 'seated';
        c.responding = false;
        c.serveUntil = 0;
        if (c.intent && c.intent.place === 'desk') {
          // A work block the brain already chose while seated (including a
          // resumed interrupted task: remaining time comes from the intent).
          c.workAnim = c.intent.anim || behavior.workAnim || 'SitType';
          c.sessionSeconds = c.intent.remaining ?? c.intent.duration ?? 45;
          c.taskElapsed = Math.max(0, (c.intent.duration || c.sessionSeconds) - c.sessionSeconds);
          c.workLabel = c.intent.label;
          brain && brain.beginTask(c.intent);
        } else {
          const first = decide(rt2, c);
          if (first && first.place === 'desk') {
            c.workAnim = first.anim || behavior.workAnim || 'SitType';
            c.sessionSeconds = first.remaining ?? first.duration ?? 45;
            c.taskElapsed = 0;
            c.workLabel = first.label;
            brain && brain.beginTask(first);
          } else if (first) {
            // Decided to leave (a social-first personality): do the work block
            // first anyway, then act on the intent.
            c.pendingIntent = first;
            c.workAnim = behavior.workAnim || 'SitType';
            c.sessionSeconds = Math.min(24, first.remaining ?? first.duration ?? 24);
            c.workLabel = 'Settling in at the workstation';
          } else {
            c.workAnim = behavior.workAnim || 'SitType';
            c.sessionSeconds = 45;
          }
        }
        rt2.setAnim(c, c.workAnim || behavior.workAnim || 'SitType', 0.25);
        c.interaction = { kind: 'workstation', x: seat.x, z: seat.z, seat: seat.id };
      },
      update(rt2, c, dt) {
        rt2.hold(c);
        if (c.intent && c.intent.place === 'desk' && !c.responding) c.taskElapsed = (c.taskElapsed || 0) + (dt || 0);
        // Real work drives the pose: while this employee is executing a task
        // step, the seated clip follows the step's actual activity (coding,
        // research, review, ...) instead of a generic typing loop. Review and
        // reporting stay in the seated upper-body clip; Present is only played
        // after the body has actually stood up.
        const work = rt2.work && c.profile ? rt2.work.visualFor(c.profile.id) : null;
        if (work && !c.responding) {
          const seatedAnim = work.anim === 'Present' ? (behavior.workAnim || 'SitType')
            : (work.anim === 'Talk' || work.anim === 'Listen' || work.anim === 'Type') ? 'SitIdle' : work.anim;
          if (c.workAnim !== seatedAnim) { c.workAnim = seatedAnim; rt2.setAnim(c, seatedAnim, 0.3); }
          c.workLabel = work.label;
        }
        // A colleague's consultation: accept, turn, listen, answer.
        const req = c.consultRequest;
        if (req) {
          const visitor = rt2.byId.get(req.from);
          if (visitor && Math.hypot(visitor.x - c.x, visitor.z - c.z) < 2.6) {
            if (!c.responding) {
              c.responding = true;
              c.serveUntil = rt2.time + 7.5;
              if (rt2.events && req.status === 'requested' && rt2.events.accept) rt2.events.accept(req, rt2.time);
              c.workAnim = behavior.idleAnim || 'SitIdle';
              rt2.setAnim(c, c.workAnim, 0.35);
              if (rt2.events) rt2.events.answer(c, rt2.time);
              if (brain) brain.serving = req;
            }
            rt2.faceYaw(c, faceYawTo(c.x, c.z, visitor.x, visitor.z) + Math.PI);
          } else if (!c.responding && rt2.time > req.time + 3.5) {
            // The visitor never arrived: release the request, keep working.
            if (rt2.events) rt2.events.finish(c, rt2.time, 'expired');
          }
        } else if (c.responding) {
          c.responding = false;
          if (brain) brain.serving = null;
          rt2.setAnim(c, c.workAnim || 'SitType', 0.35);
          rt2.faceYaw(c, seat.ry);
        }
        if (c.responding && c.serveUntil && rt2.time > c.serveUntil + 4) {
          if (rt2.events) rt2.events.finish(c, rt2.time, 'answered');
          c.responding = false;
          if (brain) brain.serving = null;
        }
      },
      exit(rt2, c) {
        c.interaction = null;
        c.responding = false;
        if (brain) brain.serving = null;
        if (rt2.events && c.consultRequest) rt2.events.finish(c, rt2.time, 'interrupted');
      },
      next(rt2, c, t) {
        if (c.responding) return null;
        if (rt2.events && c.consultRequest) return null;
        const limit = c.sessionSeconds || 45;
        return t > limit ? 'observe' : null;
      }
    },
    /* The seated pause between work blocks, where the next activity is chosen. */
    observe: {
      enter(rt2, c) {
        rt2.hold(c);
        if (c.intent && c.intent.place === 'desk' && brain) {
          brain.completeTask(c.intent, { time: rt2.time });
          c.lastTaskOutcome = 'completed';
          c.intent = null;
        }
        rt2.setAnim(c, behavior.idleAnim || 'SitIdle', 0.3);
        c.interaction = { kind: 'workstation', x: seat.x, z: seat.z, seat: seat.id };
        c.workCycles = (c.workCycles || 0) + 1;
        c.pauseSeconds = 1.8 + ((c.seed || 1) % 4) * 0.5;
        if (!c.pendingIntent) decide(rt2, c);
        else { c.intent = c.pendingIntent; c.pendingIntent = null; }
      },
      update(rt2, c) { rt2.hold(c); },
      exit(rt2, c) { c.interaction = null; },
      next(rt2, c, t) {
        if (t < (c.pauseSeconds || 2.2)) return null;
        const intent = c.intent;
        if (!intent || intent.place === 'desk') return 'atStation';
        return 'standUp';
      }
    },
    standUp: {
      enter(rt2, c) {
        rt2.hold(c);
        rt2.setAnim(c, 'StandUp', 0.12);
        const dur = Math.min(1.35, Math.max(0.65, c.anim.oneShotDuration || 1.0));
        c.seatGlide = { fromX: c.x, fromZ: c.z, toX: appr.x, toZ: appr.z, via: rt2.seatEntryVia(seat, appr.x, appr.z), t: 0, dur };
      },
      update(rt2, c, dt) { rt2.hold(c); glide(rt2, c, dt); },
      exit(rt2, c) {
        c.seatGlide = null;
        if (seat.occupiedBy === c) seat.occupiedBy = null;
        seat.phase = seat.reservedBy === c ? 'reserved' : 'free';
      },
      next(rt2, c) {
        return (c.anim.finishedOneShot() && (!c.seatGlide || c.seatGlide.t >= c.seatGlide.dur)) ? 'walkTo' : null;
      }
    },
    /* Leave the desk for the chosen place. */
    walkTo: {
      enter(rt2, c) {
        if (!c.place) c.place = c.intent ? placeFor(rt2, c, c.intent) : null;
        if (!c.place) { c.sm.go('returnHome', true); return; }
        c.performStart = 0;
        rt2.setAnim(c, 'Walk');
        const p = c.place.point;
        rt2.requestGoal(c, p.x, p.z, { tol: ARRIVE, speed: (behavior.walkSpeed || 1.2) });
        c.walkStart = rt2.time;
      },
      update(rt2, c) { rt2.setAnim(c, 'Walk'); },
      next(rt2, c, t) {
        if (c.recovered) return 'returnHome';
        if (rt2.arrived(c)) return 'perform';
        return t > 26 ? 'returnHome' : null;
      }
    },
    /* Perform the task where it belongs. This is the visible difference
       between professions: a QA engineer inspects a result, a PM talks to a
       person, a robotics engineer works the bay, a designer studies the wall. */
    perform: {
      enter(rt2, c) {
        rt2.hold(c);
        const intent = c.intent;
        const anim = intent && intent.anim ? intent.anim : 'Idle';
        if (c.place && c.place.host) {
          const host = c.place.host;
          rt2.faceYaw(c, faceYawTo(c.x, c.z, host.x, host.z) + Math.PI);
          rt2.setAnim(c, 'Talk', 0.25);
          c.consultingWith = host.id;
          if (rt2.events && intent) {
            rt2.events.request({
              from: c, host, topic: intent.topic || (prof.profession + ' asks for input'),
              kind: 'consult', time: rt2.time, duration: Math.max(6, intent.duration)
            });
            if (brain) brain.beginTask(intent);
          }
          c.interaction = { kind: 'conversation', partner: host.id };
        } else {
          if (c.place && c.place.face !== null && c.place.face !== undefined) rt2.faceYaw(c, c.place.face);
          rt2.setAnim(c, anim, 0.28);
          if (brain) brain.beginTask(intent);
        }
        c.performStart = rt2.time;
        c.performSeconds = intent ? (intent.duration || 8) : 8;
      },
      update(rt2, c) { rt2.hold(c); },
      exit(rt2, c) {
        c.interaction = null;
        c.consultingWith = null;
      },
      next(rt2, c, t) {
        if (t > (c.performSeconds || 8)) {
          finishIntent(rt2, c, 'completed');
          return 'returnHome';
        }
        return null;
      }
    },
    returnHome: {
      enter(rt2, c) {
        if (c.intent && !c.performStart) {
          // A canceled walk is not successful work: keep the remaining span for
          // a later safe resume and do not add it to memory/tasksDone.
          const elapsed = Math.min(c.performSeconds || 0, c.taskElapsed || 0);
          if (c.intent) c.intent.remaining = Math.max(0, (c.intent.duration || 0) - elapsed);
          finishIntent(rt2, c, 'cancelled');
        }
        c.place = null;
        rt2.setAnim(c, 'Walk');
        rt2.requestGoal(c, appr.x, appr.z, { tol: 0.2, speed: (behavior.walkSpeed || 1.2) * 0.95 });
        c.returnStart = rt2.time;
      },
      update(rt2, c) { rt2.setAnim(c, 'Walk'); },
      next(rt2, c, t) {
        if (rt2.arrived(c)) return 'turnToSeat';
        if (c.recovered && t > 2) return 'replan';
        return t > 34 ? 'replan' : null;
      }
    },
    stepAside: {
      enter(rt2, c) { rt2.hold(c); rt2.setAnim(c, 'Idle', 0.25); rt2.faceYaw(c, seat.ry, true); },
      update(rt2, c) { rt2.hold(c); },
      next(rt2, c, t) { return t > 1.6 ? 'commute' : null; }
    }
  }, 'commute');
}

/* A seatless employee (the team's presenter on a stage, or a lead whose
   workstation is a standing console) works the same brain with a standing
   loop: walk to the stage, hold it and present, break out to the same tasks,
   and return. No seat is invented for them. */
export function makeStageEmployeeBehavior(rt, ch) {
  const brain = ch.brain;
  const prof = ch.profile || {};
  const behavior = prof.behaviour || {};
  const home = ch.home || { x: ch.x, z: ch.z, ry: ch.yaw };
  const fallback = { x: home.x, z: home.z };

  const decide = (rt2, c) => {
    if (!brain) return null;
    const host = chooseConsultHost(rt2, c);
    const ctx = {
      time: rt2.time, host, hasSeat: false,
      resolve: (task) => task.place !== 'colleague' || !!host
    };
    const intent = brain.takeInterruptedTask(ctx) || brain.chooseActivity(ctx);
    if (intent) c.intent = intent;
    return intent;
  };

  const placeFor = (rt2, c, intent) => {
    const wp = c.workplace || {};
    if (intent.place === 'colleague') {
      const host = intent.hostId ? rt2.byId.get(intent.hostId) : null;
      return host ? { kind: 'colleague', host, point: consultPoint(rt2, host, c) } : { kind: 'stand', point: fallback };
    }
    if (intent.place === 'lounge') return { kind: 'stand', point: wp.lounge || fallback };
    if (intent.place === 'plaza') {
      const visit = chooseVisitPoint(rt2, c);
      if (visit) return { kind: 'stand', point: visit.point, face: null, department: visit.department };
      return { kind: 'stand', point: wp.plaza || fallback };
    }
    if (intent.place === 'station') return { kind: 'stand', point: wp.station || fallback, face: home.ry };
    return { kind: 'stand', point: wp.desk || fallback, face: home.ry };
  };

  const finishIntent = (rt2, c, outcome = 'completed') => {
    const ok = outcome === true || outcome === 'completed';
    const task = c.intent;
    if (brain && task) {
      if (ok) brain.completeTask(task, { time: rt2.time });
      else if (outcome === 'failed') brain.failTask(task, { time: rt2.time, reason: 'behavior-failed' });
      else brain.interruptTask(task, { time: rt2.time, reason: 'behavior-cancelled' });
    }
    c.lastTaskOutcome = ok ? 'completed' : (outcome === 'failed' ? 'failed' : 'cancelled');
    if (c.place && c.place.host && rt2.events) rt2.events.finish(c.place.host, rt2.time, ok ? 'resolved' : (outcome === 'failed' ? 'failed' : 'cancelled'));
    c.intent = null; c.place = null; c.taskElapsed = 0;
  };

  return new StateMachine(rt, ch, {
    commute: {
      enter(rt2, c) { rt2.setAnim(c, 'Walk'); rt2.requestGoal(c, home.x, home.z, { tol: 0.24, speed: behavior.walkSpeed || 1.2 }); },
      update(rt2, c) { rt2.setAnim(c, 'Walk'); },
      next(rt2, c, t) {
        if (rt2.arrived(c)) return 'atStage';
        if (c.recovered) return 'replan';
        return t > 40 ? 'replan' : null;
      }
    },
    replan: {
      enter(rt2, c) { rt2.hold(c); rt2.setAnim(c, 'Idle'); c.replanned = false; },
      update(rt2, c, dt, t) { rt2.hold(c); if (t > 0.4 && !c.replanned) { c.replanned = true; rt2.requestGoal(c, home.x, home.z, { tol: 0.24, speed: 1.2 }); } },
      next(rt2, c, t) { return t > 0.7 ? 'commute' : null; },
      exit(rt2, c) { c.replanned = false; }
    },
    atStage: {
      enter(rt2, c) {
        rt2.hold(c);
        if (!c.intent || c.intent.place !== 'desk') {
          const first = decide(rt2, c);
          if (first && first.place === 'desk') { c.sessionSeconds = first.duration || 40; brain && brain.beginTask(first); }
          else if (first) { c.pendingIntent = first; c.sessionSeconds = Math.min(22, first.duration || 22); }
          else c.sessionSeconds = 40;
        }
        rt2.faceYaw(c, home.ry);
        rt2.setAnim(c, behavior.gesture || 'Present', 0.25);
        c.interaction = { kind: 'stage', x: home.x, z: home.z };
        c.responding = false;
      },
      update(rt2, c) {
        rt2.hold(c);
        // Real work drives the pose on the stage too.
        const work = rt2.work && c.profile ? rt2.work.visualFor(c.profile.id) : null;
        if (work && !c.responding) {
          if (c.workAnim !== work.anim) { c.workAnim = work.anim; rt2.setAnim(c, work.anim, 0.3); }
          c.workLabel = work.label;
        }
        const req = c.consultRequest;
        if (req) {
          const visitor = rt2.byId.get(req.from);
          if (visitor && Math.hypot(visitor.x - c.x, visitor.z - c.z) < 2.6) {
            if (!c.responding) { c.responding = true; if (rt2.events && req.status === 'requested' && rt2.events.accept) rt2.events.accept(req, rt2.time); rt2.setAnim(c, behavior.idleAnim || 'Idle', 0.3); if (rt2.events) rt2.events.answer(c, rt2.time); if (brain) brain.serving = req; }
            rt2.faceYaw(c, faceYawTo(c.x, c.z, visitor.x, visitor.z) + Math.PI);
          } else if (!c.responding && rt2.time > req.time + 3.5) {
            if (rt2.events) rt2.events.finish(c, rt2.time, 'expired');
          }
        } else if (c.responding) { c.responding = false; rt2.faceYaw(c, home.ry); rt2.setAnim(c, behavior.gesture || 'Present', 0.3); }
      },
      exit(rt2, c) { c.interaction = null; c.responding = false; if (brain && brain.serving) brain.serving = null; },
      next(rt2, c, t) {
        if (c.responding || (rt2.events && c.consultRequest)) return null;
        return t > (c.sessionSeconds || 40) ? 'observe' : null;
      }
    },
    observe: {
      enter(rt2, c) {
        rt2.hold(c); rt2.setAnim(c, 'Idle', 0.3);
        if (c.intent && c.intent.place === 'desk' && brain) {
          brain.completeTask(c.intent, { time: rt2.time });
          c.lastTaskOutcome = 'completed';
          c.intent = null;
        }
        if (c.intent && c.intent.place === 'desk' && brain) {
          brain.completeTask(c.intent, { time: rt2.time });
          c.lastTaskOutcome = 'completed';
          c.intent = null;
        }
        c.interaction = { kind: 'stage', x: home.x, z: home.z };
        c.pauseSeconds = 1.6 + ((c.seed || 1) % 4) * 0.4;
        if (!c.pendingIntent) decide(rt2, c);
        else { c.intent = c.pendingIntent; c.pendingIntent = null; }
      },
      update(rt2, c) { rt2.hold(c); },
      exit(rt2, c) { c.interaction = null; },
      next(rt2, c, t) {
        if (t < (c.pauseSeconds || 2)) return null;
        if (!c.intent || c.intent.place === 'desk') return 'atStage';
        c.place = placeFor(rt2, c, c.intent);
        return c.place ? 'walkTo' : 'atStage';
      }
    },
    walkTo: {
      enter(rt2, c) {
        if (!c.place) c.place = c.intent ? placeFor(rt2, c, c.intent) : null;
        if (!c.place) { c.sm.go('returnHome', true); return; }
        c.performStart = 0;
        rt2.setAnim(c, 'Walk');
        rt2.requestGoal(c, c.place.point.x, c.place.point.z, { tol: ARRIVE, speed: behavior.walkSpeed || 1.2 });
      },
      update(rt2, c) { rt2.setAnim(c, 'Walk'); },
      next(rt2, c, t) { if (c.recovered) return 'returnHome'; if (rt2.arrived(c)) return 'perform'; return t > 26 ? 'returnHome' : null; }
    },
    perform: {
      enter(rt2, c) {
        rt2.hold(c);
        const intent = c.intent;
        if (c.place && c.place.host) {
          const host = c.place.host;
          rt2.faceYaw(c, faceYawTo(c.x, c.z, host.x, host.z) + Math.PI);
          rt2.setAnim(c, 'Talk', 0.25);
          c.consultingWith = host.id;
          if (rt2.events && intent) rt2.events.request({ from: c, host, topic: intent.topic || ((prof.profession || 'A colleague') + ' asks for input'), kind: 'consult', time: rt2.time, duration: Math.max(6, intent.duration) });
          if (brain) brain.beginTask(intent);
          c.interaction = { kind: 'conversation', partner: host.id };
        } else {
          if (c.place && c.place.face !== undefined) rt2.faceYaw(c, c.place.face);
          rt2.setAnim(c, intent && intent.anim ? intent.anim : 'Idle', 0.28);
          if (brain) brain.beginTask(intent);
        }
        c.performStart = rt2.time;
        c.performSeconds = intent ? (intent.duration || 8) : 8;
      },
      update(rt2, c) { rt2.hold(c); },
      exit(rt2, c) { c.interaction = null; c.consultingWith = null; },
      next(rt2, c, t) { if (t > (c.performSeconds || 8)) { finishIntent(rt2, c, 'completed'); return 'returnHome'; } return null; }
    },
    returnHome: {
      enter(rt2, c) {
        if (c.intent && !c.performStart) {
          if (c.intent) c.intent.remaining = Math.max(0, (c.intent.duration || 0) - Math.min(c.performSeconds || 0, c.taskElapsed || 0));
          finishIntent(rt2, c, 'cancelled');
        }
        c.place = null;
        rt2.setAnim(c, 'Walk');
        rt2.requestGoal(c, home.x, home.z, { tol: 0.24, speed: behavior.walkSpeed || 1.2 });
      },
      update(rt2, c) { rt2.setAnim(c, 'Walk'); },
      next(rt2, c, t) {
        if (rt2.arrived(c)) return 'atStage';
        if (c.recovered && t > 2) return 'replan';
        return t > 34 ? 'replan' : null;
      }
    }
  }, 'commute');
}
