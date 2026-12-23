import { StateMachine, faceYawTo } from '../state-machine.js';
import { chooseConsultHost, consultPoint, chooseVisitPoint, chooseHelpHost } from '../assignments.js';
import { interactionKind } from '../ai/intelligence.js';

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
    rt2.glideChar(c, g.fromX + (g.toX - g.fromX) * e, g.fromZ + (g.toZ - g.fromZ) * e);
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
    const intent = brain.chooseActivity(ctx);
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
      c.sessionSeconds = intent.duration || 45;
      c.workLabel = intent.label;
      rt2.setAnim(c, c.workAnim, 0.25);
      c.interaction = { kind: 'workstation', x: seat.x, z: seat.z, seat: seat.id };
      brain && brain.beginTask(intent);
      return;
    }
    c.place = placeFor(rt2, c, intent);
    if (!c.place) { c.intent = null; c.place = null; c.sm.go('returnHome', true); return; }
    c.sm.go('walkTo', true);
  };

  /* Ask a colleague for help when the task is blocked. The blocker is
     recorded by the brain, the colleague is chosen from the employee's own
     relationships and help-seeking preference, and the visible trip is the
     same walk/perform/ask loop a consultation uses. The task is not
     dropped: after the colleague answers it continues and completes. */
  const requestHelp = (rt2, c, reason, exclude = null, alreadyBlocked = false) => {
    const intent = c.intent || (brain && brain.currentTask);
    if (!intent || !brain) return null;
    const helper = chooseHelpHost(rt2, c, exclude);
    if (!helper) return null;
    const point = consultPoint(rt2, helper, c);
    if (!alreadyBlocked) brain.blockTask(intent, reason, { time: rt2.time });
    const rel = helper.profile && brain.relationships ? brain.relationships.get(helper.profile.id) : null;
    const ruleTopic = brain.rules && brain.rules.helpTopic;
    intent.helpRequest = true;
    intent.place = 'colleague';
    intent.hostId = helper.id;
    intent.hostProfileId = helper.profile ? helper.profile.id : null;
    intent.anim = 'Talk';
    intent.topic = ruleTopic || (rel && rel.topic) || ('asks ' + (helper.profile ? helper.profile.profession : 'a colleague') + ' for help with ' + (intent.label || 'the blocked task'));
    intent.duration = 9 + ((c.seed || 1) % 4) * 1.25;
    c.place = { kind: 'colleague', host: helper, point };
    c.helpTried = true;
    return helper;
  };

  const finishIntent = (rt2, c, ok = true) => {
    const intent = c.intent;
    const host = c.place && c.place.host;
    if (brain && intent) {
      if (ok && intent.helpRequest && host) brain.resolveBlocker(host.profile ? host.profile.id : null, { time: rt2.time });
      brain.completeTask(intent, { time: rt2.time, ok });
      if (ok && host && !intent.helpRequest) brain.handoffTask(intent, host, { time: rt2.time });
    }
    if (host && rt2.events) rt2.events.finish(host, rt2.time, ok ? (intent && intent.helpRequest ? 'helped' : 'resolved') : 'interrupted');
    c.intent = null; c.place = null; c.workLabel = null; c.helpTried = false;
  };

  /* A blocked work block: record the blocker, ask a real colleague and
     leave the desk to do it. With no free colleague the blocker is still
     recorded and the behaviour recovers through its own return home. */
  const triggerBlock = (reason = 'blocked') => {
    if (!brain) return false;
    const c = ch;
    const intent = c.intent || brain.currentTask || brain.intent;
    if (!intent) return false;
    const phase = c.sm ? c.sm.currentName : null;
    if (!c.sm || !['atStation', 'observe', 'walkTo', 'perform'].includes(phase)) return false;
    const helper = requestHelp(rt, c, reason, null, false);
    if (!helper) {
      brain.completeTask(intent, { time: rt.time, ok: false, reason });
      c.intent = null; c.place = null; c.helpTried = false;
      if (phase === 'atStation' || phase === 'observe') c.sm.go('standUp', true);
      return true;
    }
    if (phase === 'atStation' || phase === 'observe') c.sm.go('standUp', true);
    else if (phase === 'walkTo') c.sm.go('walkTo', true);
    return true;
  };
  ch.blockHandler = triggerBlock;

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
    /* Seated work. The clip and the label come from the intent; the host of a
       colleague's question answers here, without standing up. */
    atStation: {
      enter(rt2, c) {
        rt2.hold(c);
        if (c.intent && c.intent.place === 'desk') {
          // A work block the brain already chose while seated.
          c.workAnim = c.intent.anim || behavior.workAnim || 'SitType';
          c.sessionSeconds = c.intent.duration || 45;
          c.workLabel = c.intent.label;
          brain && brain.beginTask(c.intent);
        } else {
          const first = decide(rt2, c);
          if (first && first.place === 'desk') {
            c.workAnim = first.anim || behavior.workAnim || 'SitType';
            c.sessionSeconds = first.duration || 45;
            c.workLabel = first.label;
            brain && brain.beginTask(first);
          } else if (first) {
            // Decided to leave (a social-first personality): do the work block
            // first anyway, then act on the intent.
            c.pendingIntent = first;
            c.workAnim = behavior.workAnim || 'SitType';
            c.sessionSeconds = Math.max(16, Math.min(24, first.duration || 24));
            c.workLabel = 'Settling in at the workstation';
          } else {
            c.workAnim = behavior.workAnim || 'SitType';
            c.sessionSeconds = 45;
          }
        }
        rt2.setAnim(c, c.workAnim || behavior.workAnim || 'SitType', 0.25);
        c.interaction = { kind: 'workstation', x: seat.x, z: seat.z, seat: seat.id };
        c.responding = false;
        c.serveUntil = 0;
        c.helpTried = false;
      },
      update(rt2, c, dt) {
        rt2.hold(c);
        // A colleague's consultation: turn from the screen, listen, answer.
        const req = c.consultRequest;
        if (req) {
          const visitor = rt2.byId.get(req.from);
          if (visitor && Math.hypot(visitor.x - c.x, visitor.z - c.z) < 2.6) {
            if (!c.responding) {
              c.responding = true;
              c.serveUntil = rt2.time + (brain ? brain.responseDuration(7.5) : 7.5);
              rt2.setAnim(c, behavior.idleAnim || 'SitIdle', 0.35);
              if (rt2.events) rt2.events.answer(c, rt2.time);
              if (brain) { brain.serving = req; brain.interruptTask('answered a colleague\u2019s request', { time: rt2.time }); }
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
        if (c.intent && c.intent.place === 'desk' && brain) { brain.completeTask(c.intent, { time: rt2.time }); c.intent = null; }
        rt2.setAnim(c, behavior.idleAnim || 'SitIdle', 0.3);
        c.interaction = { kind: 'workstation', x: seat.x, z: seat.z, seat: seat.id };
        c.workCycles = (c.workCycles || 0) + 1;
        c.pauseSeconds = 1.8 + ((c.seed || 1) % 4) * 0.5;
        c.helpTried = false;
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
        c.seatGlide = { fromX: c.x, fromZ: c.z, toX: appr.x, toZ: appr.z, t: 0, dur: STAND_TIME };
        rt2.setAnim(c, 'StandUp', 0.12);
      },
      update(rt2, c, dt) { rt2.hold(c); glide(rt2, c, dt); },
      exit(rt2, c) {
        c.seatGlide = null;
        if (seat.occupiedBy === c) seat.occupiedBy = null;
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
        const speed = (c.intent && c.intent.walkSpeed) || (behavior.walkSpeed || 1.2);
        rt2.requestGoal(c, p.x, p.z, { tol: ARRIVE, speed });
        c.walkStart = rt2.time;
      },
      update(rt2, c) { rt2.setAnim(c, 'Walk'); },
      next(rt2, c, t) {
        if (rt2.arrived(c)) return 'perform';
        if (c.recovered || t > 26) {
          // The way there was blocked or took too long: record the blocker
          // and ask another colleague for help once; if that is not
          // possible (or that walk also fails) finish the block and return.
          if (!c.helpTried && requestHelp(rt2, c, c.recovered ? 'way to the task was blocked' : 'walk timed out')) {
            rt2.hold(c); rt2.setAnim(c, 'Idle');
            c.sm.go('walkTo', true);
            return null;
          }
          return 'returnHome';
        }
        return null;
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
          let req = null;
          if (rt2.events && intent) {
            req = rt2.events.request({
              from: c, host, topic: intent.topic || (prof.profession + ' asks for input'),
              kind: interactionKind(prof, intent), time: rt2.time, duration: Math.max(6, intent.duration)
            });
          }
          if (!req && intent && !intent.helpRequest) {
            // The host took another request between the decision and the
            // arrival: a real blocker; ask a different colleague for help.
            if (brain) brain.blockTask(intent, 'host-busy', { time: rt2.time });
            if (!c.helpTried && requestHelp(rt2, c, 'host-busy', host, true)) {
              c.sm.go('walkTo', true);
              return;
            }
            if (brain) brain.completeTask(intent, { time: rt2.time, ok: false, reason: 'host-busy' });
            c.intent = null; c.place = null; c.consultingWith = null; c.helpTried = false;
            rt2.sm.go('returnHome', true);
            return;
          }
          if (!req && intent && intent.helpRequest) {
            // The helper is busy too: the blocker could not be resolved here.
            if (brain) brain.completeTask(intent, { time: rt2.time, ok: false, reason: 'helper-busy' });
            c.intent = null; c.place = null; c.consultingWith = null; c.helpTried = false;
            rt2.sm.go('returnHome', true);
            return;
          }
          if (brain) brain.beginTask(intent);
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
          finishIntent(rt2, c, true);
          return 'returnHome';
        }
        return null;
      }
    },
    returnHome: {
      enter(rt2, c) {
        if (c.intent && !c.performStart) finishIntent(rt2, c, false);
        c.place = null;
        rt2.setAnim(c, 'Walk');
        rt2.requestGoal(c, appr.x, appr.z, { tol: 0.2, speed: (behavior.walkSpeed || 1.2) * 0.95 });
        c.returnStart = rt2.time;
      },
      update(rt2, c) { rt2.setAnim(c, 'Walk'); },
      next(rt2, c, t) {
        if (rt2.arrived(c)) return 'turnToSeat';
        if (c.recovered && t > 2) { rt2.teleportChar(c, appr.x, appr.z); return 'turnToSeat'; }
        return t > 34 ? 'turnToSeat' : null;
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
    const intent = brain.chooseActivity({
      time: rt2.time, host, hasSeat: false,
      resolve: (task) => task.place !== 'colleague' || !!host
    });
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

  const requestHelp = (rt2, c, reason, exclude = null, alreadyBlocked = false) => {
    const intent = c.intent || (brain && brain.currentTask);
    if (!intent || !brain) return null;
    const helper = chooseHelpHost(rt2, c, exclude);
    if (!helper) return null;
    const point = consultPoint(rt2, helper, c);
    if (!alreadyBlocked) brain.blockTask(intent, reason, { time: rt2.time });
    const rel = helper.profile && brain.relationships ? brain.relationships.get(helper.profile.id) : null;
    const ruleTopic = brain.rules && brain.rules.helpTopic;
    intent.helpRequest = true;
    intent.place = 'colleague';
    intent.hostId = helper.id;
    intent.hostProfileId = helper.profile ? helper.profile.id : null;
    intent.anim = 'Talk';
    intent.topic = ruleTopic || (rel && rel.topic) || ('asks ' + (helper.profile ? helper.profile.profession : 'a colleague') + ' for help with ' + (intent.label || 'the blocked task'));
    intent.duration = 9 + ((c.seed || 1) % 4) * 1.25;
    c.place = { kind: 'colleague', host: helper, point };
    c.helpTried = true;
    return helper;
  };

  const triggerBlock = (reason = 'blocked') => {
    if (!brain) return false;
    const c = ch;
    const intent = c.intent || brain.currentTask || brain.intent;
    if (!intent) return false;
    const phase = c.sm ? c.sm.currentName : null;
    if (!c.sm || !['atStage', 'observe', 'walkTo', 'perform'].includes(phase)) return false;
    const helper = requestHelp(rt, c, reason, null, false);
    if (!helper) {
      brain.completeTask(intent, { time: rt.time, ok: false, reason });
      c.intent = null; c.place = null; c.helpTried = false;
      if (phase === 'atStage' || phase === 'observe') c.sm.go('observe', true);
      return true;
    }
    c.sm.go('walkTo', true);
    return true;
  };
  ch.blockHandler = triggerBlock;

  const finishIntent = (rt2, c, ok) => {
    const intent = c.intent;
    const host = c.place && c.place.host;
    if (brain && intent) {
      if (ok && intent.helpRequest && host) brain.resolveBlocker(host.profile ? host.profile.id : null, { time: rt2.time });
      brain.completeTask(intent, { time: rt2.time, ok });
      if (ok && host && !intent.helpRequest) brain.handoffTask(intent, host, { time: rt2.time });
    }
    if (host && rt2.events) rt2.events.finish(host, rt2.time, ok ? (intent && intent.helpRequest ? 'helped' : 'resolved') : 'interrupted');
    c.intent = null; c.place = null; c.helpTried = false;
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
        c.helpTried = false;
      },
      update(rt2, c) {
        rt2.hold(c);
        const req = c.consultRequest;
        if (req) {
          const visitor = rt2.byId.get(req.from);
          if (visitor && Math.hypot(visitor.x - c.x, visitor.z - c.z) < 2.6) {
            if (!c.responding) {
              c.responding = true;
              c.serveUntil = rt2.time + (brain ? brain.responseDuration(7.5) : 7.5);
              rt2.setAnim(c, behavior.idleAnim || 'Idle', 0.3);
              if (rt2.events) rt2.events.answer(c, rt2.time);
              if (brain) { brain.serving = req; brain.interruptTask('answered a colleague\u2019s request', { time: rt2.time }); }
            }
            rt2.faceYaw(c, faceYawTo(c.x, c.z, visitor.x, visitor.z) + Math.PI);
          } else if (!c.responding && rt2.time > req.time + 3.5) {
            if (rt2.events) rt2.events.finish(c, rt2.time, 'expired');
          }
        } else if (c.responding) { c.responding = false; if (brain) brain.serving = null; rt2.faceYaw(c, home.ry); rt2.setAnim(c, behavior.gesture || 'Present', 0.3); }
      },
      exit(rt2, c) { c.interaction = null; c.responding = false; },
      next(rt2, c, t) {
        if (c.responding || (rt2.events && c.consultRequest)) return null;
        return t > (c.sessionSeconds || 40) ? 'observe' : null;
      }
    },
    observe: {
      enter(rt2, c) {
        rt2.hold(c); rt2.setAnim(c, 'Idle', 0.3);
        c.interaction = { kind: 'stage', x: home.x, z: home.z };
        c.pauseSeconds = 1.6 + ((c.seed || 1) % 4) * 0.4;
        c.helpTried = false;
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
        const speed = (c.intent && c.intent.walkSpeed) || (behavior.walkSpeed || 1.2);
        rt2.requestGoal(c, c.place.point.x, c.place.point.z, { tol: ARRIVE, speed });
      },
      update(rt2, c) { rt2.setAnim(c, 'Walk'); },
      next(rt2, c, t) {
        if (rt2.arrived(c)) return 'perform';
        if (c.recovered || t > 26) {
          if (!c.helpTried && requestHelp(rt2, c, c.recovered ? 'way to the task was blocked' : 'walk timed out')) {
            rt2.hold(c); rt2.setAnim(c, 'Idle');
            c.sm.go('walkTo', true);
            return null;
          }
          return 'returnHome';
        }
        return null;
      }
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
          let req = null;
          if (rt2.events && intent) {
            req = rt2.events.request({
              from: c, host, topic: intent.topic || ((prof.profession || 'A colleague') + ' asks for input'),
              kind: interactionKind(prof, intent), time: rt2.time, duration: Math.max(6, intent.duration)
            });
          }
          if (!req && intent && !intent.helpRequest) {
            if (brain) brain.blockTask(intent, 'host-busy', { time: rt2.time });
            if (!c.helpTried && requestHelp(rt2, c, 'host-busy', host, true)) {
              c.sm.go('walkTo', true);
              return;
            }
            if (brain) brain.completeTask(intent, { time: rt2.time, ok: false, reason: 'host-busy' });
            c.intent = null; c.place = null; c.consultingWith = null; c.helpTried = false;
            rt2.sm.go('returnHome', true);
            return;
          }
          if (!req && intent && intent.helpRequest) {
            if (brain) brain.completeTask(intent, { time: rt2.time, ok: false, reason: 'helper-busy' });
            c.intent = null; c.place = null; c.consultingWith = null; c.helpTried = false;
            rt2.sm.go('returnHome', true);
            return;
          }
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
      next(rt2, c, t) { if (t > (c.performSeconds || 8)) { finishIntent(rt2, c, true); return 'returnHome'; } return null; }
    },
    returnHome: {
      enter(rt2, c) {
        if (c.intent && !c.performStart) finishIntent(rt2, c, false);
        c.place = null;
        rt2.setAnim(c, 'Walk');
        rt2.requestGoal(c, home.x, home.z, { tol: 0.24, speed: behavior.walkSpeed || 1.2 });
      },
      update(rt2, c) { rt2.setAnim(c, 'Walk'); },
      next(rt2, c, t) {
        if (rt2.arrived(c)) return 'atStage';
        if (c.recovered && t > 2) { rt2.teleportChar(c, home.x, home.z); return 'atStage'; }
        return t > 34 ? 'atStage' : null;
      }
    }
  }, 'commute');
}
