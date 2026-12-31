import { test, expect } from '@playwright/test';
import { boot } from './helpers.js';
import { NpcBrain } from '../../src/character/ai/brain.js';

/* NPC motion roadmap acceptance coverage (phases 01–12). Each test drives the
   real room runtime; the evidence-gated device/video items remain reported in
   docs/NPC_MOTION_ROADMAP_FA.md, while these checks guard the code contracts. */

test.describe.configure({ mode: 'serial' });

test('01 rendered-frame capture, frame inspection and frame replay', async ({ page }) => {
  test.setTimeout(600000);
  await boot(page, 'low');
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    const rt = R.runtime;
    R.teleport(0, 7.1);
    R.simulate(0.4);
    const started = R.motion.startCapture({ label: 'frame review', seed: 7 });
    rt.setPlayerControl({ f: 1, s: 0, sprint: false, canMove: true, yaw: 0 });
    for (let i = 0; i < 12; i++) {
      const raw = i % 3 === 0 ? 0.15 : 0.016;
      const dt = i % 3 === 0 ? 0.05 : 0.016;
      rt.update(dt, raw);
    }
    const trace = R.motion.stopCapture();
    const before = rt.snapshot().chars.find(c => c.isPlayer);
    const report = R.motion.report();
    const frame = R.motion.frame(2, trace);
    const rec = R.motion.replay(trace);
    R.teleport(5, 5);
    const startedReplay = R.motion.startReplay(trace);
    let guard = 0, last = null;
    while (!R.motion.replayState().done && guard++ < 200) last = R.motion.stepReplay(1);
    const after = last && last.snapshot ? last.snapshot.chars.find(c => c.isPlayer) : null;
    const state = R.motion.replayState();
    R.motion.stopReplay();
    return {
      started, report, frame, recOk: rec.ok, startedReplay: startedReplay.ok,
      frames: trace.frames.length, capturedFrames: report.capturedFrames,
      raw150: (trace.frames.find(f => f.rawDtMs === 150) || null) !== null,
      before: { x: before.x, z: before.z }, after: after ? { x: after.x, z: after.z } : null,
      frameInfo: frame && {
        rawDtMs: frame.frame.rawDtMs, simTime: frame.frame.simTime,
        hasStep: !!frame.nearestStep, hasPose: !!frame.nearestPose,
        focusState: frame.nearestStep && frame.nearestStep.focus ? frame.nearestStep.focus[6] : null
      },
      stateDone: state.done, errors: R.errors
    };
  });
  expect(r.errors).toEqual([]);
  expect(r.started.started).toBe(true);
  expect(r.frames).toBe(12);
  expect(r.raw150).toBe(true);
  expect(r.frameInfo.hasStep).toBe(true);
  expect(r.frameInfo.hasPose).toBe(true);
  expect(r.recOk).toBe(true);
  expect(r.startedReplay).toBe(true);
  expect(r.after).toBeTruthy();
  expect(Math.hypot(r.after.x - r.before.x, r.after.z - r.before.z)).toBeLessThan(0.08);
});

test('01 pause and step advance exactly one fixed clock step', async ({ page }) => {
  await boot(page, 'low');
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    R.simulate(0.3);
    const rt = R.runtime;
    R.motion.debug({ enabled: true });
    R.motion.pause(true);
    const t0 = rt.time;
    rt.update(0.5, 0.5);
    const t1 = rt.time;
    R.motion.step(2);
    const t2 = rt.time;
    R.motion.pause(false);
    return { t0, t1, t2, paused: R.motion.debug().paused, errors: R.errors };
  });
  expect(r.errors).toEqual([]);
  expect(r.t1).toBeCloseTo(r.t0, 6);
  expect(r.t2 - r.t0).toBeGreaterThan(0.030);
  expect(r.t2 - r.t0).toBeLessThan(0.038);
});

test('02 logical time is independent of render rate, near and far accumulate', async ({ page }) => {
  test.setTimeout(900000);
  await boot(page, 'low');
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    const out = [];
    for (const fps of [20, 30, 45, 60]) {
      R.switchInstant('startup', 'all');
      R.simulate(1.2);
      const rt = R.runtime;
      const t0 = rt.time;
      const dt = 1 / fps;
      const frames = Math.round(60 * fps);
      let maxDebt = 0, starved = 0, zeroUpdate = 0;
      const before = new Map(rt.list.map(c => [c.id, c.motionStats.aiUpdates]));
      for (let i = 0; i < frames; i++) {
        rt.update(dt, dt);
        if (i % Math.max(1, Math.round(fps / 5)) === 0) {
          for (const c of rt.list) {
            if (c.isPlayer) continue;
            const debt = c.aiAccum || 0;
            if (debt > maxDebt) maxDebt = debt;
            if (debt > 0.06) starved++;
          }
        }
      }
      for (const c of rt.list) {
        if (c.isPlayer) continue;
        if ((c.motionStats.aiUpdates || 0) <= (before.get(c.id) || 0)) zeroUpdate++;
      }
      out.push({
        fps, simSeconds: +(rt.time - t0).toFixed(3), maxDebt: +maxDebt.toFixed(4), starved, zeroUpdate,
        lods: [...new Set(rt.list.filter(c => !c.isPlayer).map(c => c.lodDiv))].sort(),
        debts: rt.list.filter(c => !c.isPlayer).map(c => +(c.aiAccum || 0).toFixed(4))
      });
    }
    return { out, errors: R.errors };
  });
  expect(r.errors).toEqual([]);
  for (const row of r.out) {
    expect(Math.abs(row.simSeconds - 60), 'fps ' + row.fps + ' simulated ' + row.simSeconds).toBeLessThan(0.08);
    expect(row.starved, 'fps ' + row.fps + ' had ' + row.starved + ' starved samples').toBe(0);
    expect(row.zeroUpdate, 'fps ' + row.fps + ' left ' + row.zeroUpdate + ' active people without a decision tick').toBe(0);
    for (const d of row.debts) expect(d).toBeLessThanOrEqual(0.056);
  }
});

test('03/05 stride source, derived start-stop, turn root and weighted timing', async ({ page }) => {
  await boot(page, 'low');
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    const clips = R.characters.clips;
    const rb = R.characters.rb;
    const player = R.runtime.player;
    const before = { x: player.x, z: player.z };
    R.teleport(0, 7.1);
    R.simulate(0.4, { input: { f: 1, s: 0, sprint: false, canMove: true, yaw: 0 } });
    const full = Math.hypot(R.runtime.player.x, R.runtime.player.z - 7.1);
    R.teleport(0, 7.1);
    R.simulate(0.4, { input: { f: 0.5, s: 0, sprint: false, canMove: true, yaw: 0 } });
    const half = Math.hypot(R.runtime.player.x, R.runtime.player.z - 7.1);
    const genders = {};
    for (const ch of R.runtime.list) {
      if (ch.isPlayer) continue;
      if (!genders[ch.clipSet]) genders[ch.clipSet] = { walkClipSpeed: ch.walkClipSpeed, source: ch.walkSourceSpeed, strideScale: ch.strideScale };
    }
    player.turnDirection = 'right';
    const rightClip = player.anim.clip('Turn');
    return {
      derivedM: clips.StartWalkM && clips.StartWalkM.derived,
      derivedF: clips.StopWalkF && clips.StopWalkF.derived,
      startSources: clips.StartWalkM && clips.StartWalkM.sourceClips,
      turnLeftRemoved: clips.TurnLeftM && clips.TurnLeftM.rootYawRemoved,
      turnRightRemoved: clips.TurnRightF && clips.TurnRightF.rootYawRemoved,
      turnYaw: clips.TurnRightF && clips.TurnRightF.rootYawDelta,
      metricsM: rb.clipMetrics.WalkM && rb.clipMetrics.WalkM.speed,
      metricsF: rb.clipMetrics.WalkF && rb.clipMetrics.WalkF.speed,
      walkSpeeds: rb.walkSpeeds, genders, rightClip: rightClip && rightClip.getClip ? rightClip.getClip().name : null,
      ratio: half / Math.max(1e-4, full), moved: full, errors: R.errors
    };
  });
  expect(r.errors).toEqual([]);
  expect(r.derivedM).toBe('combined');
  expect(r.derivedF).toBe('combined');
  expect(r.startSources).toContain('WalkM');
  expect(r.turnLeftRemoved).toBe(true);
  expect(r.turnRightRemoved).toBe(true);
  expect(r.turnYaw).toBeGreaterThan(0.5);
  expect(r.metricsM).toBeGreaterThan(0.5);
  expect(r.metricsF).toBeGreaterThan(0.5);
  expect(r.walkSpeeds.M).toBeGreaterThan(0.5);
  expect(r.walkSpeeds.F).toBeGreaterThan(0.5);
  for (const g of Object.values(r.genders)) {
    expect(Math.abs(g.walkClipSpeed - g.source * g.strideScale)).toBeLessThan(1e-6);
  }
  expect(String(r.rightClip)).toMatch(/TurnRight/);
  expect(r.moved).toBeGreaterThan(0.2);
  expect(r.ratio, 'half stick pressure must not be attenuated twice: ' + r.ratio).toBeGreaterThan(0.4);
  expect(r.ratio).toBeLessThan(0.6);
});

test('04 contact solver records locked feet and measured slip', async ({ page }) => {
  await boot(page, 'low');
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    const rt = R.runtime;
    R.teleport(0, 7.1);
    let sawLock = false, modes = new Set(), maxSlip = 0;
    rt.setPlayerControl({ f: 1, s: 0, sprint: false, canMove: true, yaw: 0 });
    for (let i = 0; i < 120; i++) {
      rt.update(1 / 60, 1 / 60);
      for (const s of ['L', 'R']) {
        const c = rt.player.footContacts && rt.player.footContacts[s];
        if (c && c.locked) {
          sawLock = true; modes.add(c.mode);
          maxSlip = Math.max(maxSlip, c.maxSlip || 0, c.lastSlip || 0);
        }
      }
    }
    return { sawLock, modes: [...modes], maxSlip, metric: R.motion.foot(), errors: R.errors };
  });
  expect(r.errors).toEqual([]);
  expect(r.sawLock).toBe(true);
  expect(r.modes.length).toBeGreaterThan(0);
  expect(r.metric.contacts + r.metric.releases).toBeGreaterThan(0);
  expect(r.metric.p95Slip).not.toBeNull();
  expect(r.metric.p95Slip).toBeLessThanOrEqual(0.02);
  expect(r.metric.sides.L.contacts + r.metric.sides.R.contacts).toBe(r.metric.contacts);
  if (r.metric.sides.L.samples) expect(r.metric.sides.L.p95Slip).toBeLessThanOrEqual(0.02);
  if (r.metric.sides.R.samples) expect(r.metric.sides.R.p95Slip).toBeLessThanOrEqual(0.02);
  for (const set of Object.values(r.metric.sets || {})) {
    if (!set.samples) continue;
    expect(set.p95Slip).toBeLessThanOrEqual(0.02);
    expect(set.L + set.R).toBe(set.contacts);
  }
});

test('06 seat geometry and reserve/occupied separation are exposed', async ({ page }) => {
  await boot(page, 'low');
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    const s0 = R.snapshot;
    const missingGeometry = s0.seats.filter(s => !s.geometry || !(s.geometry.cushionTop > 0.3) || !(s.geometry.frontZ > 0.05) || !(s.geometry.backZ < 0)).map(s => s.kind);
    const backApproach = s0.seats.filter(s => {
      const g = s.geometry;
      if (!g || s.kind === 'deskTask') return false;
      const fx = Math.sin(s.ry || 0), fz = Math.cos(s.ry || 0);
      const rel = (s.approach.x - s.x) * fx + (s.approach.z - s.z) * fz;
      return rel < -0.1;
    }).length;
    // Sample across the walk-in window instead of only at its end: every seat
    // must pass through reserved before it settles into seated.
    const phases = new Set();
    for (const s of s0.seats) phases.add(s.phase);
    for (let i = 0; i < 16; i++) {
      const out = R.simulate(0.5);
      for (const s of out.seats) phases.add(s.phase);
    }
    return { seats: s0.seats.length, missingGeometry, backApproach, phases: [...phases], errors: R.errors };
  });
  expect(r.errors).toEqual([]);
  expect(r.seats).toBeGreaterThan(0);
  expect(r.missingGeometry).toEqual([]);
  expect(r.backApproach).toBe(0);
  expect(r.phases).toContain('reserved');
  expect(r.phases).toContain('seated');
});

test('06 seated legs clear armchair and sofa cushions and bases at both scales', async ({ page }) => {
  await boot(page, 'low');
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    const rows = [];
    const measure = (label) => {
      const rt = R.runtime;
      for (const ch of rt.list) {
        if (ch.isPlayer || !ch.seat || !ch.bones) continue;
        const seat = ch.seat, g = seat.geometry;
        if (!g || seat.occupiedBy !== ch || !['lounge-armchair', 'sofa'].includes(g.family)) continue;
        ch.group.updateMatrixWorld(true);
        const ry = seat.ry || 0, fx = Math.sin(ry), fz = Math.cos(ry);
        const rel = (b) => {
          const m = b.matrixWorld.elements;
          return { fwd: (m[12] - seat.x) * fx + (m[14] - seat.z) * fz, y: m[13] };
        };
        for (const side of ['L', 'R']) {
          const kneeBone = ch.bones['Bip01_' + side + '_Calf'], footBone = ch.bones['Bip01_' + side + '_Foot'];
          if (!kneeBone || !footBone) continue;
          const knee = rel(kneeBone), foot = rel(footBone);
          // A knee inside the cushion footprint must rest on or above the cushion top.
          const sunk = knee.fwd < g.frontZ - 0.02 ? seat.y - 0.03 - knee.y : 0;
          // Where the shin crosses the base's top plane it must hang in front of the base.
          let shin = null;
          if (Number.isFinite(g.baseFront) && Number.isFinite(g.baseTop) && knee.y > g.baseTop && foot.y < g.baseTop) {
            const t = (knee.y - g.baseTop) / Math.max(0.0001, knee.y - foot.y);
            shin = knee.fwd + (foot.fwd - knee.fwd) * t - g.baseFront;
          }
          rows.push({
            room: label, side, kind: seat.kind, scale: +(ch.scale || 1).toFixed(3), seatY: seat.y,
            kneeFwd: +knee.fwd.toFixed(3), kneeY: +knee.y.toFixed(3),
            footFwd: +foot.fwd.toFixed(3), footY: +foot.y.toFixed(3),
            sunk: +sunk.toFixed(3), shin: shin === null ? null : +shin.toFixed(3)
          });
        }
      }
    };
    const release = (c, seat) => {
      if (!c || c.seat !== seat) return;
      if (seat.occupiedBy === c) seat.occupiedBy = null;
      if (seat.reservedBy === c) seat.reservedBy = null;
      if (!seat.occupiedBy && !seat.reservedBy) seat.phase = 'free';
      c.seat = null;
      c.goal = null; c.hold = true; c.sm = null;
    };
    const trial = (label, kind) => {
      const rt = R.runtime;
      const free = rt.seats.filter(s => s.kind === kind && !s.reservedBy && !s.occupiedBy);
      const chars = rt.list.filter(c => !c.isPlayer).slice().sort((a, b) => (a.scale || 1) - (b.scale || 1));
      if (!free.length || chars.length < 2) return;
      const seat = free[0];
      for (const c of [chars[0], chars[chars.length - 1]]) {
        const start = R.seatKind(kind, { charId: c.id, seatId: seat.id });
        if (!start || !start.ok) continue;
        const st = rt.seats.find(s => s.id === start.seat);
        let g = 0;
        while (g++ < 600 && st.occupiedBy !== c) rt._fixedStep(1 / 60);
        if (st.occupiedBy !== c) continue;
        R.simulate(1.5);
        measure(label);
        c.sm.go('standUp', true);
        g = 0;
        while (g++ < 300 && st.occupiedBy === c) rt._fixedStep(1 / 60);
        g = 0;
        while (g++ < 120 && c.sm && c.sm.currentName !== 'idle') rt._fixedStep(1 / 60);
        release(c, st);
      }
    };
    R.switchInstant('startup', 'rnd');
    R.switchInstant('startup', 'all');
    trial('startup/all', 'armchair');
    R.switchInstant('startup', 'rnd');
    R.switchInstant('startup', 'strategy');
    trial('startup/strategy', 'sofa');
    return { rows, errors: R.errors.slice(0, 5) };
  });
  expect(r.errors).toEqual([]);
  for (const label of ['startup/all', 'startup/strategy']) {
    expect(r.rows.some(x => x.room === label), label + ' has a seated measurement').toBe(true);
  }
  const sunk = r.rows.filter(x => x.sunk > 0.005);
  expect(sunk, 'knees sunk into the cushion: ' + JSON.stringify(sunk)).toEqual([]);
  const through = r.rows.filter(x => (x.shin !== null && x.shin < -0.005) || x.footY < 0.05 || x.footY > 0.16);
  expect(through, 'shins inside the seat base or feet off the floor: ' + JSON.stringify(through)).toEqual([]);
});

test('07 desk hands reach real keyboard/mouse targets and seated work keeps the pelvis', async ({ page }) => {
  await boot(page, 'low');
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'product');
    const rt = R.runtime;
    let ch = null;
    for (let attempt = 0; attempt < 4 && !ch; attempt++) {
      R.simulate(4);
      ch = rt.list.find(c => !c.isPlayer && c.seat && c.workstation && c.sm && c.sm.currentName === 'atStation');
    }
    if (!ch) {
      R.switchInstant('startup', 'all');
      for (let attempt = 0; attempt < 4 && !ch; attempt++) {
        R.simulate(4);
        ch = rt.list.find(c => !c.isPlayer && c.seat && c.workstation && c.sm && c.sm.currentName === 'atStation');
      }
    }
    if (!ch) return { missing: true };
    // Force the seated work clip so this measures the hand solver, not whether
    // a task happened to be active at this second.
    ch.anim.play('SitType', 0);
    for (let i = 0; i < 16; i++) rt._updateCharacterPresentation(ch, 0.05);
    const pelvisBefore = ch.bones.Bip01_Pelvis ? ch.bones.Bip01_Pelvis.quaternion.toArray() : null;
    const leftTips = [], rightTips = [];
    for (let i = 0; i < 20; i++) {
      rt._updateCharacterPresentation(ch, 0.05);
      if (ch.fingertipError) {
        if (ch.fingertipError.left !== null) leftTips.push(ch.fingertipError.left);
        if (ch.fingertipError.right !== null) rightTips.push(ch.fingertipError.right);
      }
    }
    const p95 = (a) => { if (!a.length) return null; a = a.slice().sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor((a.length - 1) * 0.95))]; };
    const pelvisAfter = ch.bones.Bip01_Pelvis ? ch.bones.Bip01_Pelvis.quaternion.toArray() : null;
    const targetFinite = (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);
    return {
      missing: false,
      left: targetFinite(ch.handTargets.left), right: targetFinite(ch.handTargets.right),
      leftErr: ch.handReachError.left, rightErr: ch.handReachError.right,
      tip: ch.fingertipError, p95L: p95(leftTips), p95R: p95(rightTips),
      deskY: ch.workstation.deskTopY,
      wristAboveDesk: ch.handTargets.left && ch.workstation.deskTopY !== undefined ? ch.handTargets.left.y > ch.workstation.deskTopY : false,
      pelvisDelta: pelvisBefore && pelvisAfter ? Math.max(...pelvisBefore.map((v, i) => Math.abs(v - pelvisAfter[i]))) : null,
      carriedProp: R.snapshot.chars.find(c => c.id === ch.id).carriedProp,
      errors: R.errors
    };
  });
  expect(r.errors).toEqual([]);
  if (r.missing) return;
  expect(r.left).toBe(true);
  expect(r.right).toBe(true);
  expect(r.leftErr).not.toBeNull();
  expect(r.rightErr).not.toBeNull();
  expect(r.wristAboveDesk).toBe(true);
  expect(r.p95L, 'left fingertip p95 contact error').not.toBeNull();
  expect(r.p95R, 'right fingertip p95 contact error').not.toBeNull();
  expect(r.p95L).toBeLessThanOrEqual(0.015);
  expect(r.p95R).toBeLessThanOrEqual(0.015);
  expect(r.pelvisDelta).toBeLessThan(0.08);
  if (r.carriedProp && r.carriedProp.placeable) {
    expect(r.carriedProp.placedOnDesk || !r.carriedProp.handReached).toBe(true);
  }
});

test('09 interrupted task is not completed, resumes same serial, and cancellation keeps remaining time', () => {
  const brain = new NpcBrain({ id: 'resume-test', personality: {} }, { id: 12 }, { seed: 5 });
  const intent = { serial: 9, taskId: 'review', kind: 'review', place: 'desk', label: 'Review', duration: 30, remaining: 17 };
  brain.currentTask = intent; brain.intent = intent;
  const paused = brain.interruptTask(intent, { time: 3, reason: 'conversation', remaining: 17 });
  expect(paused.endReason).toBe('cancelled');
  expect(brain.tasksDone).toBe(0);
  const resumed = brain.takeInterruptedTask({ time: 8, resolve: () => true });
  expect(resumed.serial).toBe(intent.serial);
  expect(resumed.remaining).toBe(17);
  expect(brain.completeTask(resumed, { time: 20 })).toBe(true);
  expect(brain.completeTask(resumed, { time: 21 })).toBe(false);
  expect(brain.tasksDone).toBe(1);
  const failed = brain.failTask({ serial: 11, taskId: 'x', kind: 'focus', place: 'desk', label: 'X' }, { time: 30, reason: 'no-place' });
  expect(failed.endReason).toBe('failed');
  expect(brain.currentTask).toBeNull();
});

test('08 a body wedged off the navmesh walks back out without a frame jump', async ({ page }) => {
  test.setTimeout(300000);
  await boot(page, 'low');
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    R.simulate(0.5);
    const rt = R.runtime;
    const c = rt.list.find(ch => !ch.isPlayer && ch.role === 'presenter' && ch.agent);
    if (!c) return { missing: true, errors: R.errors };
    rt.teleportChar(c, -6.15, 5.06, false);
    c.sm.go('returnHome', true);
    if (c.agent) c.agent.teleport({ x: -6.15, y: 0, z: 5.06 });
    const r0 = rt.recoveries.length;
    let maxStep = 0, prev = { x: c.x, z: c.z }, sawSqueeze = false;
    for (let i = 0; i < 480; i++) {
      rt.update(1 / 60, 1 / 60);
      if (c.navReenter && c.navReenter.mode === 'squeeze') sawSqueeze = true;
      const d = Math.hypot(c.x - prev.x, c.z - prev.z);
      if (d > maxStep) maxStep = d;
      prev = { x: c.x, z: c.z };
    }
    const n = rt.nav.nearestPoint(c.x, c.z);
    return {
      missing: false, sawSqueeze, maxStep: +maxStep.toFixed(4),
      off: n.success ? +Math.hypot(n.point.x - c.x, n.point.z - c.z).toFixed(3) : null,
      reenter: !!c.navReenter, state: c.sm.currentName,
      recoveries: rt.recoveries.slice(r0).filter(e => e.id === c.id).map(e => e.action),
      movedFromWedge: +Math.hypot(c.x + 6.15, c.z - 5.06).toFixed(2), errors: R.errors
    };
  });
  expect(r.errors).toEqual([]);
  if (r.missing) return;
  expect(r.recoveries).toContain('re-enter-navmesh');
  expect(r.sawSqueeze).toBe(true);
  expect(r.off).not.toBeNull();
  expect(r.off).toBeLessThan(0.3);
  expect(r.movedFromWedge).toBeGreaterThan(0.5);
  expect(r.maxStep).toBeLessThan(0.1);
});

test('11 same-model colleagues differ by authored palette and body props and LOD swap keeps identity, phase, face and tools', async ({ page }) => {
  await boot(page, 'low');
  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    const byModel = new Map();
    for (const ch of R.runtime.list) {
      if (ch.isPlayer || !ch.rbModel || !ch.model) continue;
      if (!byModel.has(ch.rbModel)) byModel.set(ch.rbModel, []);
      byModel.get(ch.rbModel).push(ch);
    }
    let sample = null;
    const dupGroups = [];
    for (const [model, list] of byModel) {
      if (list.length < 2) continue;
      dupGroups.push({ model, variants: list.map(c => c.idlePostureVariant), colors: list.map(c => (c.persona && c.persona.suit) || '') });
    }
    for (const [model, list] of byModel) {
      const pair = list.find((a, i) => list.slice(i + 1).some(b => b.persona && a.persona && b.persona.suit !== a.persona.suit));
      if (!pair) continue;
      const other = list.find(b => b !== pair && b.persona && b.persona.suit !== pair.persona.suit);
      if (!other) continue;
      const colorOf = (ch) => {
        const out = [];
        const seen = new Set();
        ch.model.traverse(o => {
          if (!o.isSkinnedMesh || !o.material) return;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            if (!m || !m.color) continue;
            const hex = '#' + m.color.getHexString();
            if (!seen.has(hex)) { seen.add(hex); out.push(hex); }
          }
        });
        return out.sort().join('|');
      };
      const propCount = (ch) => ch.accessories && ch.accessories.meshes ? ch.accessories.meshes.length : 0;
      sample = {
        model,
        a: { id: pair.id, profile: pair.profile && pair.profile.id, suit: pair.persona.suit, color: colorOf(pair), props: propCount(pair), posture: pair.idlePostureWeight, variant: pair.idlePostureVariant },
        b: { id: other.id, profile: other.profile && other.profile.id, suit: other.persona.suit, color: colorOf(other), props: propCount(other), posture: other.idlePostureWeight, variant: other.idlePostureVariant }
      };
      break;
    }
    // Identity-preserving detail swap on the hero model.
    const rt = R.runtime;
    const heroName = R.characters.rb.heroDetail.name;
    const hero = rt.list.find(c => !c.isPlayer && c.rbModel === heroName);
    let lod = null;
    if (hero) {
      R.motion.pause(true);
      rt._updateCharacterPresentation(hero, 0.05);
      const snap = () => ({
        id: hero.id, profile: hero.profile && hero.profile.id, rbModel: hero.rbModel,
        detail: hero.detailLevel, tris: hero.detailTris, modelUuid: hero.model && hero.model.uuid,
        anim: hero.anim && hero.anim.current,
        clipTime: hero.anim && hero.anim.current && hero.anim.clip(hero.anim.current) ? +hero.anim.clip(hero.anim.current).time.toFixed(3) : null,
        phase: hero.anim && hero.anim.current && hero.anim.phase ? +hero.anim.phase().toFixed(3) : null,
        faceBase: hero.face && hero.face.baseExpression, faceExpr: hero.face && hero.face.expression,
        faceVals: hero.face && hero.face.values ? Object.fromEntries(Object.entries(hero.face.values).map(([k, v]) => [k, +v.toFixed(3)])) : {},
        accessories: hero.accessories && hero.accessories.meshes ? hero.accessories.meshes.length : 0,
        x: +hero.x.toFixed(2), z: +hero.z.toFixed(2), yaw: +hero.yaw.toFixed(3), state: hero.sm && hero.sm.currentName
      });
      const before = snap();
      const okHigh = await R.characters.upgradeCharacterDetail(hero, 'high');
      const high = snap();
      const okMid = await R.characters.upgradeCharacterDetail(hero, 'mid');
      const mid = snap();
      R.motion.pause(false);
      lod = { hero: heroName, okHigh, okMid, before, high, mid };
    }
    R.openPeople();
    const people = { open: R.people.length, panelOpen: document.getElementById('peoplePanel') && !document.getElementById('peoplePanel').classList.contains('is-hidden') };
    R.closePeople();
    return { sample, dupGroups, carryFields: R.snapshot.chars.filter(c => !c.isPlayer).map(c => c.carriedProp), lod, people, errors: R.errors };
  });
  expect(r.errors).toEqual([]);
  expect(r.carryFields.every(c => c && typeof c.placeable === 'boolean')).toBe(true);
  for (const g of r.dupGroups) {
    expect(new Set(g.variants).size, g.model + ' same-model idle-posture variants').toBe(g.variants.length);
    expect(new Set(g.colors.filter(Boolean)).size, g.model + ' same-model outfits').toBeGreaterThan(1);
  }
  if (r.sample) {
    expect(r.sample.a.color).not.toBe(r.sample.b.color);
    expect(r.sample.a.variant).not.toBe(r.sample.b.variant);
    expect(r.sample.a.posture).not.toBe(r.sample.b.posture);
    expect(r.sample.a.props + r.sample.b.props).toBeGreaterThan(0);
  }
  if (r.lod) {
    expect(r.lod.okHigh, 'high detail swap').toBe(true);
    expect(r.lod.okMid, 'mid detail swap').toBe(true);
    expect(r.lod.high.detail).toBe('high');
    expect(r.lod.mid.detail).toBe('mid');
    expect(r.lod.high.tris).toBeGreaterThan(r.lod.mid.tris);
    expect(r.lod.mid.tris).toBeGreaterThan(0);
    expect(r.lod.high.modelUuid).not.toBe(r.lod.before.modelUuid);
    expect(r.lod.mid.modelUuid).not.toBe(r.lod.high.modelUuid);
    for (const row of [r.lod.high, r.lod.mid]) {
      for (const key of ['id', 'profile', 'rbModel', 'anim', 'faceBase', 'faceExpr', 'x', 'z', 'yaw', 'state']) {
        expect(row[key], key + ' after detail swap').toBe(r.lod.before[key]);
      }
      expect(row.clipTime, 'clip time after detail swap').toBeCloseTo(r.lod.before.clipTime, 3);
      expect(row.phase, 'clip phase after detail swap').toBeCloseTo(r.lod.before.phase, 3);
      expect(row.faceVals, 'face values after detail swap').toEqual(r.lod.before.faceVals);
      expect(row.accessories, 'tool/accessory count after detail swap').toBe(r.lod.before.accessories);
    }
  }
  expect(r.people.open, 'people cast list').toBeGreaterThan(0);
});

test('12 mobile and split-view UI rect report keeps toast clear of controls', async ({ page }) => {
  await boot(page, 'low');
  const results = [];
  for (const [w, h] of [[390, 844], [320, 640], [393, 400]]) {
    await page.setViewportSize({ width: w, height: h });
    const r = await page.evaluate(async () => {
      const R = window.ONE_ROOM;
      const hud = document.getElementById('hud');
      if (hud) hud.classList.remove('is-hidden', 'is-intro');
      const toast = document.getElementById('toast');
      if (toast) { toast.textContent = 'Motion check'; toast.classList.add('is-show'); }
      const joystick = document.querySelector('.joystick');
      if (joystick) joystick.style.display = 'block';
      await new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res)));
      const report = R.qa.uiOverlaps();
      if (toast) toast.classList.remove('is-show');
      return { report, errors: R.errors };
    });
    results.push({ w, h, ...r });
  }
  for (const r of results) {
    expect(r.errors).toEqual([]);
    expect(r.report.viewport.w).toBe(r.w);
    expect(r.report.safe.topbarClearOfToast, r.w + 'x' + r.h + ' overlaps ' + JSON.stringify(r.report.overlaps)).toBe(true);
    expect(r.report.safe.toastClearOfControls, r.w + 'x' + r.h + ' overlaps ' + JSON.stringify(r.report.overlaps)).toBe(true);
    expect(r.report.safe.brandClearOfActions, r.w + 'x' + r.h + ' wordmark runs under the top-bar controls').toBe(true);
    expect(r.report.safe.pillClearOfNav, r.w + 'x' + r.h + ' Command Center pill covers the identity rail').toBe(true);
    expect(r.report.safe.navTabsFit, r.w + 'x' + r.h + ' identity tab is cut off').toBe(true);
  }
});

test('09/10 dialogue restores interrupted walking/seated state and face/gaze stay coherent', async ({ page }) => {
  await boot(page, 'low');
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    const rt = R.runtime;
    R.simulate(2.5);
    const worker = rt.list.find(c => !c.isPlayer && c.seat && c.workstation && c.sm) || rt.list.find(c => !c.isPlayer && c.sm);
    if (!worker) return { missing: true };
    const before = { state: worker.sm.currentName, time: worker.sm.time, intent: worker.intent && worker.intent.serial, goal: worker.goal && [worker.goal.x, worker.goal.z], hold: worker.hold };
    rt.beginDialogue(worker, worker.x + 0.9, worker.z + 0.9);
    const dialogueSeated = !!worker.dialogueSeated;
    const yaw0 = +worker.yaw.toFixed(4);
    rt.updateDialogue(worker, worker.x + 0.9, worker.z + 0.9);
    rt.updateDialogue(worker, worker.x + 0.9, worker.z + 0.9);
    const mid = { yaw: +worker.yaw.toFixed(4), x: +worker.x.toFixed(3), z: +worker.z.toFixed(3) };
    rt.endDialogue(worker);
    const after = { state: worker.sm.currentName, time: worker.sm.time, intent: worker.intent && worker.intent.serial, goal: worker.goal && [worker.goal.x, worker.goal.z], hold: worker.hold };
    // Gaze selection and silence: lips only move on an explicit speech turn.
    worker.talking = false;
    rt._updateCharacterPresentation(worker, 0.1);
    const mouth = worker.face && worker.face.values ? Object.keys(worker.face.values).filter(k => /viseme|_aa_|_E_|_I_|_O_|_U_|JawOpen/i.test(k) && worker.face.values[k] > 0.02) : [];
    const gaze = worker.gazeTarget ? { target: worker.gazeTarget.target || null, headYaw: worker.gazeTarget.headYaw || 0, shoulder: worker.gazeTarget.shoulder || 0 } : null;
    // Standing idle posture is present and weighted differently by seed/id.
    const idle = rt.list.filter(c => !c.isPlayer && c.anim && c.anim.current === 'Idle' && !c.seat).slice(0, 2).map(c => {
      rt._updateCharacterPresentation(c, 0.1);
      return c.idlePosture ? c.idlePosture.weight : 0;
    });
    return { missing: false, before, after, dialogueSeated, yaw0, mid, mouth, gaze, idle, errors: R.errors };
  });
  expect(r.errors).toEqual([]);
  if (r.missing) return;
  expect(r.after).toEqual(r.before);
  if (r.dialogueSeated) {
    expect(r.mid.yaw, 'a seated pelvis must not turn on the cushion during dialogue').toBe(r.yaw0);
  }
  expect(r.mouth).toEqual([]);
  if (r.gaze) {
    expect(Math.abs(r.gaze.headYaw)).toBeLessThanOrEqual(0.721);
    expect(Math.abs(r.gaze.shoulder)).toBeLessThanOrEqual(0.241);
  }
  expect(r.errors).toEqual([]);
});
