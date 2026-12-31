import { test, expect } from '@playwright/test';
import { boot } from './helpers.js';

/* Motion roadmap acceptance scenarios (phases 06, 08, 09 and 10).
   These tests drive the real runtime in headless Chromium and record a video
   artifact for the 30-second seated path and the dialogue/interruption checks. */
test.use({ video: { mode: 'on', size: { width: 393, height: 852 } } });

test('06 armchair: two heights and two directions sit/stand five times each without pelvis jump or back crossing', async ({ page }) => {
  test.setTimeout(600000);
  await boot(page, 'low');
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'rnd');
    R.switchInstant('startup', 'all');
    const rt = R.runtime;
    const release = (c) => {
      if (!c || !c.seat) return;
      const s = c.seat;
      if (s.occupiedBy === c) s.occupiedBy = null;
      if (s.reservedBy === c) s.reservedBy = null;
      if (!s.occupiedBy && !s.reservedBy) s.phase = 'free';
      c.seat = null;
    };
    const chars = rt.list.filter(c => !c.isPlayer).slice().sort((a, b) => (a.scale || 1) - (b.scale || 1));
    const shortC = chars[0], tallC = chars[chars.length - 1];
    const freeSeats = rt.seats.filter(s => s.kind === 'armchair' && !s.reservedBy && !s.occupiedBy).sort((a, b) => a.ry - b.ry);
    const seatA = freeSeats[0], seatB = freeSeats[freeSeats.length - 1];
    const combos = [
      { label: 'short-A', ch: shortC.id, seat: seatA.id },
      { label: 'short-B', ch: shortC.id, seat: seatB.id },
      { label: 'tall-A', ch: tallC.id, seat: seatA.id },
      { label: 'tall-B', ch: tallC.id, seat: seatB.id }
    ];
    const out = [];
    for (const combo of combos) {
      const c = rt.byId.get(combo.ch);
      const res = { label: combo.label, cycles: 0, maxStep: 0, phases: [], backCross: false, fails: [] };
      const phaseSet = new Set();
      for (let cyc = 0; cyc < 5; cyc++) {
        const start = R.seatKind('armchair', { charId: combo.ch, seatId: combo.seat });
        if (!start || !start.ok) { res.fails.push(start && start.reason); break; }
        const seat = rt.seats.find(s => s.id === start.seat);
        let prevX = c.x, prevZ = c.z;
        const mon = () => {
          phaseSet.add(seat.phase);
          const d = Math.hypot(c.x - prevX, c.z - prevZ);
          if (d > res.maxStep) res.maxStep = d;
          prevX = c.x; prevZ = c.z;
          const fx = Math.sin(seat.ry || 0), fz = Math.cos(seat.ry || 0);
          const rel = (c.x - seat.x) * fx + (c.z - seat.z) * fz;
          const back = (seat.geometry && seat.geometry.backZ) || -0.26;
          if (rel < back - 0.02) res.backCross = true;
        };
        let g = 0;
        while (g++ < 480 && seat.occupiedBy !== c) { rt._fixedStep(1 / 60); mon(); }
        const sat = seat.occupiedBy === c;
        if (sat) {
          g = 0;
          while (g++ < 90) { rt._fixedStep(1 / 60); mon(); }
          c.sm.go('standUp', true);
        }
        g = 0;
        while (g++ < 300 && seat.occupiedBy === c) { rt._fixedStep(1 / 60); mon(); }
        if (sat && seat.occupiedBy !== c) res.cycles++;
        else res.fails.push({ cyc, sat, phase: seat.phase });
        g = 0;
        while (g++ < 120 && c.sm && c.sm.currentName !== 'idle') rt._fixedStep(1 / 60);
      }
      release(c);
      c.goal = null; c.hold = true; c.sm = null;
      res.phases = [...phaseSet];
      res.maxStep = +res.maxStep.toFixed(4);
      res.scale = +(c.scale || 1).toFixed(3);
      res.ry = +((rt.seats.find(s => s.id === combo.seat) || {}).ry || 0).toFixed(2);
      out.push(res);
    }
    return { out, errors: R.errors.slice(0, 5) };
  });
  expect(r.errors).toEqual([]);
  expect(r.out.length).toBe(4);
  for (const c of r.out) {
    expect(c.cycles, c.label + ' completed cycles').toBe(5);
    expect(c.fails, c.label + ' failed cycles').toEqual([]);
    expect(c.backCross, c.label + ' crossed the chair back').toBe(false);
    expect(c.maxStep, c.label + ' per-step body move').toBeLessThan(0.06);
    expect(c.phases).toEqual(expect.arrayContaining(['reserved', 'sitting', 'seated', 'standing']));
  }
});

test('06 green armchair: 30-second continuous two-person sit and stand film', async ({ page }, testInfo) => {
  test.setTimeout(900000);
  await boot(page, 'low');
  const setup = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'rnd');
    R.switchInstant('startup', 'all');
    const rt = R.runtime;
    const gate = document.getElementById('gate'); if (gate) gate.style.display = 'none';
    const hud = document.getElementById('hud');
    if (hud) { hud.classList.remove('is-intro'); hud.classList.add('is-hidden'); }
    R.setTimeHour(12);
    const started = R.seatKind('armchair');
    if (!started || !started.ok) return { started: false, errors: R.errors.slice(0, 3) };
    const seat = rt.seats.find(s => s.id === started.seat);
    const sitter = rt.byId.get(started.sitter);
    // Frame the chair from its front-right with the visitor standing nearby.
    const fx = Math.sin(seat.ry || 0), fz = Math.cos(seat.ry || 0);
    const rx = Math.cos(seat.ry || 0), rz = -Math.sin(seat.ry || 0);
    R.teleport(seat.x - fx * 2.0 - rx * 1.2, seat.z - fz * 2.0 - rz * 1.2);
    R.look(Math.atan2(-(fx * 2.0 + rx * 1.2), -(fz * 2.0 + rz * 1.2)) + 0.35, 0.25, 4.2);
    // A colleague walks past the front of the chair while the sitter sits.
    const other = rt.list.find(c => !c.isPlayer && c !== sitter && c.role === 'worker')
      || rt.list.find(c => !c.isPlayer && c !== sitter && c.sm && c.sm.states && c.sm.states.commute);
    let otherId = null;
    if (other) {
      otherId = other.id;
      rt.teleportChar(other, seat.x + fx * 0.2 - rx * 2.4, seat.z + fz * 0.2 - rz * 2.4, true);
      rt._placeAgent(other);
      if (other.sm && other.sm.states && other.sm.states.commute) other.sm.go('commute', true);
      rt.requestGoal(other, seat.x + fx * 0.2 + rx * 2.4, seat.z + fz * 0.2 + rz * 2.4, { tol: 0.3, speed: 1.25 });
    }
    const film = { phases: new Set(), maxStep: 0, maxSpeed: 0, backCross: false, sawSit: false, sawSeated: false, sawStand: false, done: false, startedAt: performance.now(), lastAt: performance.now(), seatedAt: 0, stood: false };
    const last = { x: sitter.x, z: sitter.z };
    const frame = () => {
      const now = performance.now();
      const dt = Math.max(0.008, (now - film.lastAt) / 1000);
      film.lastAt = now;
      const t = (now - film.startedAt) / 1000;
      const s = sitter.seat;
      if (s) {
        film.phases.add(s.phase);
        if (s.phase === 'seated') { film.sawSeated = true; if (!film.seatedAt) film.seatedAt = t; }
        const fx2 = Math.sin(s.ry || 0), fz2 = Math.cos(s.ry || 0);
        const rel = (sitter.x - s.x) * fx2 + (sitter.z - s.z) * fz2;
        const back = (s.geometry && s.geometry.backZ) || -0.26;
        if (rel < back - 0.02) film.backCross = true;
      }
      if (sitter.anim && sitter.anim.current === 'Sit') film.sawSit = true;
      if (sitter.anim && sitter.anim.current === 'StandUp') film.sawStand = true;
      const step = Math.hypot(sitter.x - last.x, sitter.z - last.z);
      if (step > film.maxStep) film.maxStep = step;
      if (step / dt > film.maxSpeed) film.maxSpeed = step / dt;
      last.x = sitter.x; last.z = sitter.z;
      if (film.sawSeated && !film.stood && film.seatedAt && t - film.seatedAt > 4 && sitter.sm) {
        film.stood = true;
        sitter.sm.go('standUp', true);
      }
      if (t < 30) requestAnimationFrame(frame);
      else film.done = true;
    };
    requestAnimationFrame(frame);
    window.__film06 = {
      read: () => ({
        done: film.done, sawSit: film.sawSit, sawSeated: film.sawSeated, sawStand: film.sawStand,
        maxStep: +film.maxStep.toFixed(4), maxSpeed: +film.maxSpeed.toFixed(3), backCross: film.backCross, phases: [...film.phases],
        errors: R.errors.slice(0, 5)
      })
    };
    return { started: true, sitter: sitter.id, seat: seat.id, scale: +(sitter.scale || 1).toFixed(3), other: otherId };
  });
  expect(setup.started, 'armchair seat trial must start').toBe(true);
  await page.waitForTimeout(30500);
  const r = await page.evaluate(() => window.__film06.read());
  console.log('06 FILM ' + JSON.stringify({ sitter: setup.sitter, seat: setup.seat, scale: setup.scale, other: setup.other, ...r }));
  expect(r.errors).toEqual([]);
  expect(r.sawSit, 'Sit clip never played in the film').toBe(true);
  expect(r.sawSeated, 'sitter never settled into the chair').toBe(true);
  expect(r.sawStand, 'StandUp clip never played in the film').toBe(true);
  expect(r.backCross, 'sitter crossed the chair back').toBe(false);
  expect(r.maxStep, 'per-frame body jump in the 30 s film').toBeLessThan(0.3);
  expect(r.maxSpeed, 'body speed spike in the 30 s film').toBeLessThan(3);
  expect(r.phases).toEqual(expect.arrayContaining(['seated']));
  await page.screenshot({ path: testInfo.outputPath('06-armchair-film-end.png') });
});

test('08 twenty head-on corridor passes keep bounded steps and zero overlap', async ({ page }) => {
  test.setTimeout(900000);
  await boot(page, 'low');
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'rnd');
    R.switchInstant('startup', 'all');
    const rt = R.runtime;
    R.simulate(1);
    // Park the visitor clear of the measured corridor: this scenario measures a
    // head-on pass between two colleagues, and a visitor standing in the lane
    // (a greeting pause, a capsule to walk around) is a third body in the test.
    R.teleport(-10.5, 7.2);
    R.simulate(0.3);
    const cols = R.snapshot.colliders.filter(c => c.tag === 'furniture' || c.tag === 'column');
    const clear = (x, z, m) => {
      for (const c of cols) {
        const dx = x - c.x, dz = z - c.z, cs = Math.cos(c.ry), sn = Math.sin(c.ry);
        const lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
        if (Math.abs(lx) < c.hw + m && Math.abs(lz) < c.hd + m) return false;
      }
      return true;
    };
    let lane = null;
    for (let z = 7.2; z >= -7.2 && lane === null; z -= 0.25) {
      let ok = true;
      for (let x = -5; x <= 5; x += 0.25) if (!clear(x, z, 0.75)) { ok = false; break; }
      if (ok) lane = +z.toFixed(2);
    }
    const pair = rt.list.filter(c => !c.isPlayer && c.role === 'worker').slice(0, 2);
    if (pair.length < 2 || lane === null) return { fail: true, lane, pair: pair.length, errors: R.errors.slice(0, 3) };
    const runs = [];
    let maxStep = 0, pens = 0, met = 0, crossed = 0;
    for (let run = 0; run < 20; run++) {
      for (const c of pair) { c.detour = null; c.navReenter = null; c.hold = true; c.goal = null; c.stuckTime = 0; c.recovered = false; }
      rt.teleportChar(pair[0], -2.6, lane + 0.19, false); rt._placeAgent(pair[0]);
      rt.teleportChar(pair[1], 2.6, lane - 0.19, false); rt._placeAgent(pair[1]);
      pair[0].sm.go('commute', true); rt.requestGoal(pair[0], 3.2, lane + 0.19, { tol: 0.3, speed: 1.1 });
      pair[1].sm.go('commute', true); rt.requestGoal(pair[1], -3.2, lane - 0.19, { tol: 0.3, speed: 1.1 });
      const prev = pair.map(c => ({ x: c.x, z: c.z }));
      let runMax = 0, runMet = false, runCross = false;
      for (let i = 0; i < 300; i++) {
        rt._fixedStep(1 / 60);
        for (let k = 0; k < 2; k++) {
          const c = pair[k], p = prev[k];
          const d = Math.hypot(c.x - p.x, c.z - p.z);
          if (d > runMax) runMax = d;
          if (d > maxStep) maxStep = d;
          p.x = c.x; p.z = c.z;
        }
        if (Math.hypot(pair[0].x - pair[1].x, pair[0].z - pair[1].z) < 0.9) runMet = true;
        if (pair[0].x > 0.8 && pair[1].x < -0.8) runCross = true;
        if (i % 5 === 0) {
          for (let a = 0; a < rt.list.length; a++) for (let b = a + 1; b < rt.list.length; b++) {
            const A = rt.list[a], B = rt.list[b];
            const pen = A.radius + B.radius - Math.hypot(A.x - B.x, A.z - B.z);
            if (pen > 0.03) pens++;
          }
        }
      }
      if (runMet) met++;
      if (runCross) crossed++;
      runs.push({ run, maxStep: +runMax.toFixed(4), met: runMet, crossed: runCross });
    }
    return { fail: false, lane, runs, met, crossed, maxStep: +maxStep.toFixed(4), pens, errors: R.errors.slice(0, 5) };
  });
  expect(r.fail, 'no corridor pair/lane').toBe(false);
  console.log('08 ENCOUNTERS ' + JSON.stringify({ met: r.met, crossed: r.crossed, pens: r.pens, maxStep: r.maxStep, runs: r.runs.length }));
  expect(r.errors).toEqual([]);
  expect(r.runs.length).toBe(20);
  expect(r.met, 'head-on approaches that actually met').toBeGreaterThanOrEqual(18);
  expect(r.crossed, 'head-on pairs that passed each other').toBeGreaterThanOrEqual(18);
  expect(r.pens, 'interpenetration during head-on passes').toBe(0);
  expect(r.maxStep, 'per-frame body jump during encounters').toBeLessThan(0.2);
});

test('09 five-minute product shift and ten interruptions in walking/sitting/typing/standing-up', async ({ page }) => {
  test.setTimeout(900000);
  await boot(page, 'low');
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'product');
    const rt = R.runtime;
    const chars = rt.list.filter(c => !c.isPlayer);
    const prev = new Map(rt.list.map(c => [c.id, { x: c.x, z: c.z, state: c.sm && c.sm.currentName }]));
    let maxStep = 0, pens = 0, penMax = 0, transitions = 0, worstStall = { sec: 0 };
    const stalled = new Map();
    const recBefore = rt.recoveries.length;
    for (let i = 0; i < 18000; i++) {
      rt._fixedStep(1 / 60);
      for (const c of rt.list) {
        const p = prev.get(c.id);
        const d = Math.hypot(c.x - p.x, c.z - p.z);
        if (d > maxStep) maxStep = d;
        p.x = c.x; p.z = c.z;
        const st = c.sm && c.sm.currentName;
        if (st !== p.state) { transitions++; p.state = st; }
        if (!c.isPlayer) {
          const moving = st && /commute|wander|approach|toSeat|leave|return|stepAside|standUp|sitDown|work|visit/.test(st);
          if (moving && Math.hypot(c.pvx || 0, c.pvz || 0) < 0.01 && d < 0.0005) {
            const v = (stalled.get(c.id) || 0) + 1 / 60;
            stalled.set(c.id, v);
            if (v > worstStall.sec) worstStall = { sec: v, id: c.id, role: c.role, state: st };
          } else stalled.set(c.id, 0);
        }
      }
      if (i % 10 === 0) {
        for (let a = 0; a < rt.list.length; a++) for (let b = a + 1; b < rt.list.length; b++) {
          const A = rt.list[a], B = rt.list[b];
          const pen = A.radius + B.radius - Math.hypot(A.x - B.x, A.z - B.z);
          if (pen > 0.03) { pens++; if (pen > penMax) penMax = pen; }
        }
      }
    }
    let badRes = 0, tasksCompleted = 0, duplicateCompletions = 0;
    for (const s of rt.seats) {
      if (s.reservedBy && s.reservedBy.seat !== s) badRes++;
      if (s.occupiedBy && s.occupiedBy.seat !== s) badRes++;
      if (s.occupiedBy && s.occupiedBy.seat && s.occupiedBy.seat.occupiedBy !== s.occupiedBy) badRes++;
    }
    for (const c of chars) {
      if (!c.brain) continue;
      tasksCompleted += c.brain.tasksDone || 0;
      if (c.brain.finishedIntentSerials && c.brain.finishedIntentSerials.size > (c.brain.tasksDone || 0) + 1) duplicateCompletions++;
    }
    const shift = {
      characters: chars.length, transitions, maxStep: +maxStep.toFixed(4), pens, penMax: +penMax.toFixed(3),
      recoveries: rt.recoveries.length - recBefore, badRes, tasksCompleted, duplicateCompletions,
      worstStallSec: +worstStall.sec.toFixed(2), errors: R.errors.slice(0, 5)
    };
    // Ten interruptions in each active state.
    R.switchInstant('startup', 'rnd');
    R.switchInstant('startup', 'all');
    R.simulate(8);
    const worker = rt.list.find(c => !c.isPlayer && c.role === 'worker' && c.seat && c.seat.occupiedBy === c && c.anim && c.anim.current === 'SitType')
      || rt.list.find(c => !c.isPlayer && c.seat && c.seat.occupiedBy === c);
    const sitter = rt.list.find(c => !c.isPlayer && c.role === 'sitter' && c.seat && c.seat.occupiedBy === c);
    const walker = rt.list.find(c => !c.isPlayer && !c.seat && c.sm && c.anim && c.anim.current === 'Walk');
    const snap = (c) => ({ state: c.sm && c.sm.currentName, time: c.sm ? c.sm.time : null, goal: c.goal ? [c.goal.x, c.goal.z] : null, seat: c.seat ? c.seat.id : null, anim: c.anim && c.anim.current, yaw: +c.yaw.toFixed(4), hold: !!c.hold });
    const interrupt = (c) => {
      if (!c) return { missing: true };
      let ok = 0, fails = [];
      for (let i = 0; i < 10; i++) {
        const before = snap(c);
        rt.beginDialogue(c, c.x + 0.9, c.z + 0.9);
        if (!c.dialogueActive) { fails.push({ i, why: 'not-active' }); continue; }
        const mid = snap(c);
        rt.updateDialogue(c, c.x + 0.9, c.z + 0.9);
        rt.updateDialogue(c, c.x + 0.9, c.z + 0.9);
        if (c.seat && Math.abs(snap(c).yaw - mid.yaw) > 1e-4) fails.push({ i, why: 'seated-yaw' });
        rt.endDialogue(c);
        const after = snap(c);
        if (before.state === after.state && before.seat === after.seat && before.anim === after.anim && before.hold === after.hold) ok++;
        else fails.push({ i, why: 'restore', before, after });
        rt._fixedStep(1 / 60);
      }
      return { missing: false, ok, fails: fails.slice(0, 3) };
    };
    const interruptions = {
      typing: interrupt(worker),
      sitting: interrupt(sitter),
      walking: interrupt(walker)
    };
    // A request during the StandUp one-shot must defer, then start in the safe state.
    let standUp = { missing: true };
    if (worker) {
      worker.sm.go('standUp', true);
      let g = 0; while (worker.anim.current !== 'StandUp' && g++ < 30) rt._fixedStep(1 / 60);
      const beg = rt.beginDialogue(worker, worker.x + 0.9, worker.z + 0.9);
      g = 0; while (!worker.dialogueActive && g++ < 180) rt._fixedStep(1 / 60);
      const active = !!worker.dialogueActive;
      if (active) rt.endDialogue(worker);
      standUp = { missing: false, deferred: !!(beg && beg.deferred), active };
    }
    let badResAfter = 0;
    for (const s of rt.seats) {
      if (s.reservedBy && s.reservedBy.seat !== s) badResAfter++;
      if (s.occupiedBy && s.occupiedBy.seat !== s) badResAfter++;
    }
    return { shift, interruptions, standUp, badResAfter, errors: R.errors.slice(0, 5) };
  });
  expect(r.errors).toEqual([]);
  expect(r.shift.pens, 'penetration during the 5-minute shift').toBe(0);
  expect(r.shift.badRes, 'seat reservation invariant in the shift').toBe(0);
  expect(r.shift.duplicateCompletions, 'duplicate completed serials in the shift').toBe(0);
  expect(r.shift.transitions).toBeGreaterThan(100);
  expect(r.shift.maxStep).toBeLessThan(0.1);
  expect(r.shift.worstStallSec, 'unexplained movement stall').toBeLessThan(3);
  expect(r.shift.tasksCompleted, 'no real task completed in the shift').toBeGreaterThan(0);
  for (const key of ['typing', 'sitting', 'walking']) {
    expect(r.interruptions[key].missing, key + ' target missing').toBe(false);
    expect(r.interruptions[key].ok, key + ' interruptions restored').toBe(10);
    expect(r.interruptions[key].fails, key + ' interruption failures').toEqual([]);
  }
  expect(r.standUp.missing).toBe(false);
  expect(r.standUp.deferred, 'StandUp dialogue request must defer').toBe(true);
  expect(r.standUp.active, 'deferred StandUp dialogue never started').toBe(true);
  expect(r.badResAfter, 'temporary reservation left after interruptions').toBe(0);
});

test('10 ten seated and standing dialogues preserve seat pelvis, closed listening mouth and state', async ({ page }) => {
  test.setTimeout(900000);
  await boot(page, 'low');
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    const rt = R.runtime;
    R.simulate(8);
    const seated = rt.list.filter(c => !c.isPlayer && c.seat && c.seat.occupiedBy === c);
    const standing = rt.list.filter(c => !c.isPlayer && !c.seat);
    const targets = [];
    for (const c of seated.slice(0, 5)) targets.push({ c, kind: 'seated' });
    for (const c of standing.slice(0, 5)) targets.push({ c, kind: 'standing' });
    while (targets.length < 10 && standing.length) targets.push({ c: standing[targets.length % standing.length], kind: 'standing' });
    const out = [];
    for (const { c, kind } of targets.slice(0, 10)) {
      const before = { state: c.sm && c.sm.currentName, time: c.sm ? c.sm.time : null, goal: c.goal ? [c.goal.x, c.goal.z] : null, seat: c.seat ? c.seat.id : null, anim: c.anim && c.anim.current };
      const yaw0 = +c.yaw.toFixed(4);
      rt.beginDialogue(c, c.x + 0.9, c.z + 0.9);
      let yawDrift = 0;
      for (let i = 0; i < 8; i++) {
        rt.updateDialogue(c, c.x + 0.9, c.z + 0.9);
        rt._fixedStep(1 / 60);
        yawDrift = Math.max(yawDrift, Math.abs(c.yaw - yaw0));
      }
      c.talking = false;
      rt._updateCharacterPresentation(c, 0.1);
      const mouth = c.face && c.face.values ? Object.keys(c.face.values).filter(k => /viseme|_aa_|_E_|_I_|_O_|_U_|JawOpen/i.test(k) && c.face.values[k] > 0.02) : [];
      const gaze = c.gazeTarget ? { headYaw: Math.abs(c.gazeTarget.headYaw || 0), shoulder: Math.abs(c.gazeTarget.shoulder || 0) } : { headYaw: 0, shoulder: 0 };
      rt.endDialogue(c);
      const after = { state: c.sm && c.sm.currentName, time: c.sm ? c.sm.time : null, goal: c.goal ? [c.goal.x, c.goal.z] : null, seat: c.seat ? c.seat.id : null, anim: c.anim && c.anim.current };
      out.push({
        id: c.id, role: c.role, kind, yawDrift: +yawDrift.toFixed(4), mouth, gaze,
        restored: JSON.stringify(before) === JSON.stringify(after), beforeState: before.state, afterState: after.state
      });
    }
    return { count: out.length, out, errors: R.errors.slice(0, 5) };
  });
  expect(r.errors).toEqual([]);
  expect(r.count).toBe(10);
  for (const d of r.out) {
    expect(d.restored, 'dialogue restored state for ' + d.id + ' (' + d.beforeState + ' -> ' + d.afterState + ')').toBe(true);
    expect(d.mouth, 'listener lips moved in silence').toEqual([]);
    expect(d.gaze.headYaw, 'head yaw outside neck range').toBeLessThanOrEqual(0.721);
    expect(d.gaze.shoulder, 'shoulder yaw outside range').toBeLessThanOrEqual(0.241);
    if (d.kind === 'seated') expect(d.yawDrift, 'seated pelvis turned during dialogue').toBeLessThan(1e-4);
  }
});
