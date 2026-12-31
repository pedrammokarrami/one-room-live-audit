import { StateMachine, faceYawTo } from '../state-machine.js';

/* =========================================================
   SITUATION BEHAVIOUR — interrupts and reactions (ticket 2ec66f69)

   A short-lived state machine that owns the body while a situational reaction
   plays: stand up from a seat if needed, walk to the reaction point (shelter,
   a colleague to alert, a leader to follow, the visitor to greet, an obstacle
   to step around), perform the reaction, then walk back to the post and hand
   the body back to the NPC's own behaviour state machine.

   It never teleports: seating uses the same StandUp clip and seat glide as the
   employee behaviour, and every walk goes through the navmesh and the physics
   controller. The saved behaviour state machine resumes in a safe entry state
   (commute / patrol / toSeat / approach / idle) so the person walks back to
   work, their patrol or their chair.
   ========================================================= */

const ARRIVE = 0.3;

function angleTo(a, b) { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; }

export function makeSituationBehavior(rt, ch, initial = 'go') {
  const sense = () => ch.situation || {};
  const finish = (rt2, c) => { if (rt2._finishSituation) rt2._finishSituation(c); };
  const walkTo = (rt2, c, x, z, speed = 1.35) => {
    c.hold = false;
    rt2.setAnim(c, speed > 1.5 ? 'Jog' : 'Walk');
    rt2.requestGoal(c, x, z, { tol: ARRIVE, speed });
    c.situation.walking = true;
  };
  const followPoint = (rt2, c) => {
    const s = sense();
    const leader = s.leaderId !== undefined && s.leaderId !== null ? rt2.byId.get(s.leaderId) || (rt2.player && rt2.player.id === s.leaderId ? rt2.player : null) : null;
    if (!leader) return null;
    const fx = Math.sin(leader.yaw || 0), fz = Math.cos(leader.yaw || 0);
    const behind = { x: leader.x - fx * (s.followDist || 1.5), z: leader.z - fz * (s.followDist || 1.5) };
    const n = rt2.nav && rt2.nav.nearestPoint ? rt2.nav.nearestPoint(behind.x, behind.z) : null;
    return { x: n && n.success ? n.point.x : behind.x, z: n && n.success ? n.point.z : behind.z, leader };
  };

  return new StateMachine(rt, ch, {
    /* Stand up from the seat (if seated) with the authored clip and glide. */
    rise: {
      enter(rt2, c) {
        const s = sense();
        const seat = s.fromSeat || null;
        if (!seat) { c.sm.go('go', true); return; }
        rt2.hold(c);
        rt2.setAnim(c, 'StandUp', 0.12);
        const appr = seat.approach || { x: c.x, z: c.z };
        const dur = Math.min(1.35, Math.max(0.65, c.anim.oneShotDuration || 1.0));
        c.seatGlide = {
          fromX: c.x, fromZ: c.z, toX: appr.x, toZ: appr.z,
          via: rt2.seatEntryVia ? rt2.seatEntryVia(seat, appr.x, appr.z) : null,
          t: 0, dur
        };
        s.gliding = c.seatGlide;
      },
      update(rt2, c, dt) {
        rt2.hold(c);
        const g = c.seatGlide;
        if (g && rt2.glidePathPoint) {
          const u = Math.min(1, g.t / g.dur);
          const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
          const p = rt2.glidePathPoint(g, e);
          rt2.glideChar(c, p.x, p.z);
          g.t += dt;
        }
      },
      exit(rt2, c) {
        c.seatGlide = null;
        const s = sense();
        const seat = s.fromSeat || null;
        if (seat) {
          if (seat.occupiedBy === c) seat.occupiedBy = null;
          seat.phase = seat.reservedBy === c ? 'reserved' : 'free';
        }
        c.hold = false;
      },
      next(rt2, c) {
        const g = c.seatGlide;
        return (c.anim.finishedOneShot() && (!g || g.t >= g.dur)) ? 'go' : null;
      }
    },
    /* Walk to the reaction point. Following updates its target as the leader moves. */
    go: {
      enter(rt2, c) {
        const s = sense();
        c.hold = false;
        // Greeting is a pause in place: the greeter turns to the visitor where
        // it stands, waves, and hands the body straight back to its own
        // behaviour (no walk to the visitor, no walk home).
        if (s.kind === 'greet') { c.situation.walking = false; return; }
        if (s.kind === 'follow') {
          const p = followPoint(rt2, c);
          if (p) walkTo(rt2, c, p.x, p.z, 1.5);
          c.situation.followUntil = rt2.time + (s.duration || 8);
          c.situation.nextFollowAt = 0;
          return;
        }
        const t = s.target || { x: c.x, z: c.z };
        walkTo(rt2, c, t.x, t.z, s.kind === 'shelter' || s.kind === 'alert' ? 1.6 : 1.3);
      },
      update(rt2, c, dt) {
        const s = sense();
        if (s.kind === 'follow') {
          if (rt2.time >= (s.followUntil || 0) || rt2.time > s.startedAt + (s.maxDuration || 14)) { c.sm.go('back', true); return; }
          if (rt2.time >= (s.nextFollowAt || 0)) {
            c.situation.nextFollowAt = rt2.time + 0.45;
            const p = followPoint(rt2, c);
            if (p) {
              c.situation.leaderX = p.leader.x; c.situation.leaderZ = p.leader.z;
              walkTo(rt2, c, p.x, p.z, 1.5);
              if (Math.hypot(p.leader.x - c.x, p.leader.z - c.z) < 1.9) rt2.setAnim(c, 'Walk');
            }
          }
          return;
        }
        rt2.setAnim(c, s.kind === 'shelter' || s.kind === 'alert' ? 'Jog' : 'Walk');
      },
      next(rt2, c, t) {
        const s = sense();
        if (s.kind === 'greet') return 'react';
        if (s.kind === 'follow') return null;
        if (s.kind === 'shelter' && !rt2.hazard) return 'back';
        if (s.kind === 'alert' && !rt2.hazard && !s.forceAlert) return 'back';
        if (rt2.arrived(c)) return s.kind === 'shelter' ? 'wait' : 'react';
        if (c.recovered && t > 2) { c.recovered = false; c.sm.go('go', true); return null; }
        return t > 26 ? 'back' : null;
      }
    },
    /* Shelter: stand at the safe point until the hazard clears. */
    wait: {
      enter(rt2, c) {
        rt2.hold(c);
        rt2.setAnim(c, 'Idle', 0.2);
        const hz = rt2.hazard;
        if (hz) rt2.faceYaw(c, faceYawTo(c.x, c.z, hz.x, hz.z) + Math.PI);
        c.situation.waitStartedAt = rt2.time;
      },
      update(rt2, c) {
        rt2.hold(c);
        const hz = rt2.hazard;
        if (hz) rt2.faceYaw(c, faceYawTo(c.x, c.z, hz.x, hz.z) + Math.PI);
      },
      next(rt2, c, t) {
        if (rt2.time > c.situation.waitStartedAt + 26) return 'back';
        if (!rt2.hazard) return 'back';
        if (c.recovered) return 'back';
        return null;
      }
    },
    /* Perform the visible reaction: greet, point/alert, pause for an obstacle. */
    react: {
      enter(rt2, c) {
        rt2.hold(c);
        const s = sense();
        s.performStart = rt2.time;
        s.performSeconds = s.duration || (s.kind === 'greet' ? 1.3 : s.kind === 'alert' ? 1.5 : 0.9);
        let tx = null, tz = null;
        if (s.kind === 'greet' && rt2.player) { tx = rt2.player.x; tz = rt2.player.z; }
        else if (s.kind === 'alert' && s.targetCharId !== undefined && s.targetCharId !== null) {
          const other = rt2.byId.get(s.targetCharId);
          if (other) { tx = other.x; tz = other.z; }
        } else if (s.target) { tx = s.target.x; tz = s.target.z; }
        if (tx !== null && Number.isFinite(tx)) rt2.faceYaw(c, faceYawTo(c.x, c.z, tx, tz) + Math.PI);
        const anim = s.kind === 'greet' && c.anim && c.anim.available && c.anim.available('Wave') ? 'Wave'
          : s.kind === 'alert' && c.anim && c.anim.available && c.anim.available('Point') ? 'Point'
            : s.anim || 'Idle';
        rt2.setAnim(c, anim, 0.2);
        if (s.kind === 'greet' && c.face) {
          try { c.face.setEmotion && c.face.setEmotion('smiling', 0.5, { duration: 1.6, id: 'situation:greet' }); } catch (e) { /* noop */ }
        }
      },
      update(rt2, c) { rt2.hold(c); },
      next(rt2, c, t) {
        if (t < (c.situation.performSeconds || 1)) return null;
        const next = rt2._situationReactDone ? rt2._situationReactDone(c) : 'back';
        return next || 'back';
      },
      exit() { }
    },
    /* Walk back to the post; the saved behaviour state machine takes over. */
    back: {
      enter(rt2, c) {
        const s = sense();
        const p = s.returnPoint || { x: c.x, z: c.z };
        walkTo(rt2, c, p.x, p.z, s.kind === 'shelter' ? 1.35 : 1.2);
      },
      update(rt2, c) { rt2.setAnim(c, 'Walk'); },
      next(rt2, c, t) {
        if (rt2.arrived(c)) return 'finish';
        if (c.recovered && t > 2) { c.recovered = false; c.sm.go('back', true); return null; }
        return t > 22 ? 'finish' : null;
      }
    },
    finish: {
      enter(rt2, c) { finish(rt2, c); },
      update() { }
    }
  }, initial || 'go');
}
