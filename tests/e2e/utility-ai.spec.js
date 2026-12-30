import { test, expect } from '@playwright/test';
import { boot } from './helpers.js';

/* Local utility AI routines and situational reactions in the room
   (ticket 2ec66f69): deterministic goal scoring from personality, needs,
   daily routine, occupation preferences, relationships, emotion and awareness;
   hazard → alert/shelter with seat stand-up and return; obstacle step-aside;
   group follow; visitor greeting; all wired to the existing behaviour machines
   without teleporting or breaking work/dialogue. */
test('utility AI routines, emotions and situational reactions in the room', async ({ page }) => {
  test.setTimeout(900000);
  const errors = await boot(page, 'low');
  expect(errors).toEqual([]);
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    R.simulate(6);
    const rt = R.runtime;
    rt.interactionPlanner.enabled = false;
    const out = {};
    const rep = R.utilityReport();
    out.report = {
      count: rep.count, clock: rep.clockHour, routine: rep.routinePhase,
      goals: rep.goals, emotions: rep.emotions,
      planChanges: rep.planChanges, interrupts: rep.interrupts,
      rowsOk: rep.rows.every((row) => typeof row.goal === 'string' && row.scores.length >= 3 &&
        row.scores.every((s, i, a) => i === 0 || a[i - 1].score >= s.score) &&
        row.routine && typeof row.routine.phase === 'string' &&
        row.emotion && typeof row.emotion.label === 'string' &&
        row.awareness && typeof row.awareness.playerNear === 'boolean' &&
        row.preferences && typeof row.preferences.work === 'number' &&
        typeof row.occupation === 'string' && typeof row.planChanges === 'number' && typeof row.interrupts === 'number'),
      occupations: [...new Set(rep.rows.map((row) => row.occupation))].length,
      prefProfiles: new Set(rep.rows.map((row) => JSON.stringify(row.preferences))).size,
      topGoal: rep.rows[0] ? rep.rows[0].goal : null
    };

    // Routine phases: same NPC, morning vs lunch eat score.
    R.setRoomClockHour(9.5);
    for (let i = 0; i < 10; i++) R.simulate(0.25);
    const morningRep = R.utilityReport();
    const probe = morningRep.rows.find((row) => row.name);
    const probeChar = rt.byId.get(probe.id);
    const eatScore = () => {
      const e = probeChar.brain.utility.scores.find((s) => s.goal === 'eat');
      return e ? e.score : 0;
    };
    const morningEat = eatScore();
    const morningPhase = morningRep.routinePhase;
    R.setRoomClockHour(12.0);
    for (let i = 0; i < 12; i++) R.simulate(0.25);
    const lunchRep = R.utilityReport();
    const lunchEat = eatScore();
    out.routine = {
      morningPhase, lunchPhase: lunchRep.routinePhase,
      morningEat: +morningEat.toFixed(3), lunchEat: +lunchEat.toFixed(3),
      ratio: morningEat > 0 ? +(lunchEat / morningEat).toFixed(2) : null
    };

    // Needs/emotion steer: tired, social and hazard awareness on one brain.
    R.setRoomClockHour(14);
    probeChar.brain.needs.energy = 0.08; probeChar.brain.needs.focus = 0.4; probeChar.brain.needs.social = 0.3;
    for (let i = 0; i < 14; i++) R.simulate(0.25);
    const tiredTop = probeChar.brain.utility.scores.slice(0, 3).map((s) => s.goal);
    const tiredGoal = probeChar.brain.utility.goal;
    out.tired = { emotion: probeChar.brain.utility.emotion.label, top: tiredTop, goal: tiredGoal };
    probeChar.brain.needs.energy = 0.85; probeChar.brain.needs.social = 0.95; probeChar.brain.needs.focus = 0.5;
    for (let i = 0; i < 14; i++) R.simulate(0.25);
    out.social = {
      emotion: probeChar.brain.utility.emotion.label,
      talk: +(probeChar.brain.utility.scores.find((s) => s.goal === 'talk') || { score: 0 }).score.toFixed(3),
      work: +(probeChar.brain.utility.scores.find((s) => s.goal === 'work') || { score: 0 }).score.toFixed(3),
      top: probeChar.brain.utility.scores.slice(0, 3).map((s) => s.goal)
    };
    const hzAware = R.setHazard({ x: probeChar.x + 1.0, z: probeChar.z + 0.4, radius: 2.5, label: 'qa-smoke' });
    for (let i = 0; i < 14; i++) R.simulate(0.25);
    out.danger = {
      emotion: probeChar.brain.utility.emotion.label,
      dangerNear: probeChar.brain.utility.awareness.dangerNear,
      top: probeChar.brain.utility.scores.slice(0, 3).map((s) => s.goal),
      goal: probeChar.brain.utility.goal
    };
    out.hazardState = { set: !!hzAware, reportHazard: !!R.utilityReport().hazard };
    R.clearHazard();
    for (let i = 0; i < 120; i++) {
      R.simulate(0.25);
      if (!rt.list.some((c) => c.situation)) break;
    }

    // Seated employee: hazard interrupt (stand up, react), clear, sit back.
    R.switchInstant('startup', 'all');
    R.simulate(8);
    const seated = rt.list.find((c) => !c.isPlayer && c.seat && c.seat.occupiedBy === c && c.brain && c.sm && ['seated', 'atStation', 'observe'].includes(c.sm.currentName));
    out.seated = { picked: !!seated, id: seated ? seated.id : null, name: seated ? (seated.profile && seated.profile.name) : null, state: seated ? seated.sm.currentName : null };
    if (seated) {
      const seatId = seated.seat.id;
      const interruptsBefore = seated.brain.utility.interrupts;
      const planBefore = seated.brain.utility.planChanges;
      R.setHazard({ x: seated.x + 0.7, z: seated.z + 0.3, radius: 2.5, label: 'smoke' });
      let sawKind = null;
      for (let i = 0; i < 80; i++) {
        R.simulate(0.25);
        if (seated.situation) { sawKind = seated.situation.kind; break; }
      }
      const sitAnims = [];
      for (let i = 0; i < 12; i++) { R.simulate(0.2); if (seated.anim && !sitAnims.includes(seated.anim.current)) sitAnims.push(seated.anim.current); }
      out.seatInterrupt = {
        kind: sawKind, state: seated.sm ? seated.sm.currentName : null,
        anims: sitAnims,
        interruptsDelta: seated.brain.utility.interrupts - interruptsBefore,
        planDelta: seated.brain.utility.planChanges - planBefore,
        seatReleased: !!(seated.seat && seated.seat.occupiedBy !== seated)
      };
      R.clearHazard();
      const t0 = rt.time;
      let returned = false;
      for (let i = 0; i < 200; i++) {
        R.simulate(0.25);
        if (!seated.situation && seated.seat && seated.seat.occupiedBy === seated && seated.sm && ['atStation', 'seated', 'observe'].includes(seated.sm.currentName)) { returned = true; break; }
      }
      out.seatReturn = {
        returned, dt: +(rt.time - t0).toFixed(2),
        state: seated.sm ? seated.sm.currentName : null,
        seat: seated.seat ? seated.seat.id : null, sameSeat: !!(seated.seat && seated.seat.id === seatId),
        occupied: !!(seated.seat && seated.seat.occupiedBy === seated),
        onSeat: seated.seat ? +Math.hypot(seated.x - seated.seat.x, seated.z - seated.seat.z).toFixed(2) : null
      };
      for (let i = 0; i < 100; i++) {
        R.simulate(0.25);
        if (!rt.list.some((c) => c.situation)) break;
      }
      out.afterHazard = { active: rt.list.filter((c) => c.situation).length, logKinds: R.utilityReport().log.map((e) => e.kind).slice(-10) };
    }

    // Explicit reactions: obstacle step-aside, alert propagation, follow group.
    const free = (exclude) => rt.list.find((c) => !c.isPlayer && c.spawned !== false && c.brain && c.sm && !c.situation && !c.dialogueActive && !c.smartInteraction && c !== exclude && c.sm.currentName !== 'sitDown' && c.sm.currentName !== 'standUp');
    const actor = free(null);
    out.obstacle = { ok: actor ? R.situation('obstacle', { char: actor.id, x: actor.x + 0.4, z: actor.z, reason: 'qa-blocked' }) : false };
    if (out.obstacle.ok) {
      out.obstacle.kind = actor.situation ? actor.situation.kind : null;
      out.obstacle.goState = actor.sm ? actor.sm.currentName : null;
      for (let i = 0; i < 40; i++) { R.simulate(0.25); if (!actor.situation) break; }
      out.obstacle.done = !actor.situation;
      out.obstacle.lastSituation = actor.brain.utility.lastSituation ? actor.brain.utility.lastSituation.kind : null;
      out.obstacle.stateAfter = actor.sm ? actor.sm.currentName : null;
    }
    let pair = null;
    for (const a of rt.list) {
      if (a.isPlayer || !a.brain || !a.sm || a.situation || a.dialogueActive || a.smartInteraction) continue;
      const b = rt.list.find((c) => c !== a && !c.isPlayer && c.brain && !c.situation && Math.hypot(c.x - a.x, c.z - a.z) <= 6 && Math.hypot(c.x - a.x, c.z - a.z) > 0.5);
      if (b) { pair = { a, b }; break; }
    }
    out.alert = { pair: !!pair };
    if (pair) {
      out.alert.ok = R.situation('alert', { char: pair.a.id, colleagueId: pair.b.id });
      for (let i = 0; i < 60; i++) { R.simulate(0.25); if (!pair.a.situation) break; }
      out.alert.done = !pair.a.situation;
      out.alert.targetAlerted = !!pair.b.brain.utility.awareness.alerted;
      out.alert.stateAfter = pair.a.sm ? pair.a.sm.currentName : null;
    }
    const leader = free(null);
    const ga = leader ? R.groupActivity('follow', { leaderId: leader.id, radius: 12, duration: 2.5, maxFollowers: 2 }) : null;
    R.simulate(0.4);
    const followers = rt.list.filter((c) => c.situation && c.situation.kind === 'follow').map((c) => ({ id: c.id, leaderId: c.situation.leaderId, state: c.sm ? c.sm.currentName : null }));
    for (let i = 0; i < 80; i++) {
      R.simulate(0.25);
      if (!rt.list.some((c) => c.situation && c.situation.kind === 'follow')) break;
    }
    out.follow = { started: ga ? ga.started : 0, followers, done: !rt.list.some((c) => c.situation && c.situation.kind === 'follow') };

    // Greeting: visitor next to a standing, free NPC triggers awareness and greet.
    const greetTarget = rt.list.find((c) => !c.isPlayer && !c.seat && c.sm && c.brain && !c.situation && c.anim && !/^(Sit|StandUp)/.test(c.anim.current) && !['sitDown', 'standUp', 'turnToSeat'].includes(c.sm.currentName) && !c.dialogueActive && !c.smartInteraction);
    out.greet = { target: greetTarget ? greetTarget.id : null };
    if (greetTarget) {
      greetTarget.brain.utility.cooldowns.greet = 0;
      R.teleport(greetTarget.x + 0.5, greetTarget.z);
      let sawPlayerNear = false, sawGreet = false;
      for (let i = 0; i < 30; i++) {
        R.simulate(0.25);
        const dd = Math.hypot(greetTarget.x - rt.player.x, greetTarget.z - rt.player.z);
        if (dd < 2.5) R.teleport(greetTarget.x + 0.5, greetTarget.z);
        if (greetTarget.brain.utility.awareness.playerNear) sawPlayerNear = true;
        if (greetTarget.situation && greetTarget.situation.kind === 'greet') { sawGreet = true; break; }
      }
      out.greet.playerNear = sawPlayerNear;
      out.greet.triggered = sawGreet || !!(greetTarget.brain.utility.cooldowns.greet > rt.time);
      for (let i = 0; i < 60; i++) { R.simulate(0.25); if (!greetTarget.situation) break; }
      out.greet.done = !greetTarget.situation;
      out.greet.stateAfter = greetTarget.sm ? greetTarget.sm.currentName : null;
    }
    out.final = {
      errors: R.errors.slice(0, 5),
      active: rt.list.filter((c) => c.situation).length,
      count: R.utilityReport().count
    };
    return out;
  });
  expect(r.final.errors).toEqual([]);

  // Utility report: every brain exposes goal, scores, routine, emotion, awareness, preferences.
  expect(r.report.count).toBeGreaterThanOrEqual(10);
  expect(r.report.rowsOk).toBe(true);
  expect(r.report.occupations).toBeGreaterThanOrEqual(5);
  expect(r.report.prefProfiles).toBeGreaterThanOrEqual(8);
  expect(r.report.routine).toBe('morning');
  expect(Object.values(r.report.goals).reduce((a, b) => a + b, 0)).toBe(r.report.count);
  expect(Object.values(r.report.emotions).reduce((a, b) => a + b, 0)).toBe(r.report.count);

  // Routine phases drive the eat goal.
  expect(r.routine.morningPhase).toBe('morning');
  expect(r.routine.lunchPhase).toBe('lunch');
  expect(r.routine.lunchEat).toBeGreaterThan(r.routine.morningEat * 1.4);

  // Emotions and needs steer the chosen goal.
  expect(r.tired.emotion).toBe('tired');
  expect(r.tired.top.some((g) => ['rest', 'eat', 'sit'].includes(g))).toBe(true);
  expect(r.social.emotion).toBe('social');
  expect(r.social.talk).toBeGreaterThan(r.social.work * 0.9);
  expect(r.danger.emotion).toMatch(/alert|uneasy/);
  expect(r.danger.dangerNear).toBe(true);
  expect(r.danger.top[0]).toMatch(/alert|shelter/);
  expect(r.hazardState.set).toBe(true);
  expect(r.hazardState.reportHazard).toBe(true);

  // Seated employee: hazard interrupt, seat freed, return to the same seat.
  expect(r.seated.picked, 'a seated employee exists for the hazard test').toBe(true);
  expect(r.seatInterrupt.kind).toMatch(/alert|shelter/);
  expect(r.seatInterrupt.interruptsDelta).toBeGreaterThanOrEqual(1);
  expect(r.seatInterrupt.planDelta).toBeGreaterThanOrEqual(1);
  expect(r.seatInterrupt.seatReleased).toBe(true);
  expect(r.seatReturn.returned, 'seated employee returned to its workstation').toBe(true);
  expect(r.seatReturn.occupied).toBe(true);
  expect(r.seatReturn.sameSeat).toBe(true);
  expect(r.seatReturn.onSeat).toBeLessThan(0.35);
  expect(['atStation', 'seated', 'observe']).toContain(r.seatReturn.state);
  expect(r.afterHazard.active).toBe(0);
  expect(r.afterHazard.logKinds).toContain('hazard');
  expect(r.afterHazard.logKinds).toContain('clear-hazard');

  // Obstacle reaction
  expect(r.obstacle.ok).toBe(true);
  expect(r.obstacle.kind).toBe('obstacle');
  expect(r.obstacle.done).toBe(true);
  expect(r.obstacle.lastSituation).toBe('obstacle');
  expect(['commute', 'patrol', 'toSeat', 'approach', 'idle', 'replan', 'observe', 'atStation', 'seated']).toContain(r.obstacle.stateAfter);

  // Alert propagation
  if (r.alert.pair) {
    expect(r.alert.ok).toBe(true);
    expect(r.alert.done).toBe(true);
    expect(r.alert.targetAlerted).toBe(true);
  }

  // Group follow activity
  expect(r.follow.started).toBeGreaterThanOrEqual(1);
  expect(r.follow.followers.length).toBeGreaterThanOrEqual(1);
  for (const f of r.follow.followers) expect(f.leaderId).toBeTruthy();
  expect(r.follow.done).toBe(true);

  // Visitor greeting
  if (r.greet.target) {
    expect(r.greet.playerNear, 'awareness sees the visitor close by').toBe(true);
    expect(r.greet.triggered, 'a greeting reaction started').toBe(true);
    expect(r.greet.done).toBe(true);
  }
  expect(r.final.count).toBe(r.report.count);
});
