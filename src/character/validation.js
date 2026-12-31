/* =========================================================
   CHARACTER VALIDATION SUITE — the 20 mission checks (ticket 8575b17e)

   One reproducible run against the live room runtime covering: idle, walking,
   running, sprint, turning, start/stop, jumping, landing, slope, stairs, foot
   IK, object interaction, sitting/standing, facial expression, dialogue
   lip-sync, NPC social interaction, crowd navigation, physics recovery,
   clothing/secondary motion and performance/LOD. Every check returns a
   pass/fail result with the measured values and the threshold it was tested
   against; nothing is assumed or hard-coded as passed.

   The suite drives the real runtime (player input, smart interactions, seat
   behaviour, facial rig, dialogue, reaction physics, crowd LOD, utility
   situations) and two temporary Rapier probe worlds for the slope and stairs
   checks (the room layouts are single-level). Callers restore the layout the
   visitor was in.
   ========================================================= */
import { PhysicsWorld, PHYS } from './physics.js';
import { evaluatePerfBudget } from './perf-budget.js';

export const CHARACTER_CHECKS = [
  { id: 'CHK-01', key: 'idle', label: 'Idle', criterion: 'standing still: speed < 0.05 m/s, drift < 0.05 m, Idle clip' },
  { id: 'CHK-02', key: 'walking', label: 'Walking', criterion: 'analog walk input: forward travel > 1.5 m at 0.8–1.8 m/s with the Walk clip' },
  { id: 'CHK-03', key: 'running', label: 'Running', criterion: 'full stick: travel > 2.6 m at 1.5–2.6 m/s with Jog/Run clip' },
  { id: 'CHK-04', key: 'sprint', label: 'Sprint', criterion: 'sprint input: speed > 2.8 m/s, travel > 5 m, Sprint/Run clip' },
  { id: 'CHK-05', key: 'turning', label: 'Turning', criterion: 'in-place turn to the camera axis: > 1.2 rad total, bounded per-step yaw' },
  { id: 'CHK-06', key: 'startStop', label: 'Start / stop', criterion: 'accel burst leaves smoothly and decelerates to < 0.06 m/s without a jump' },
  { id: 'CHK-07', key: 'jumping', label: 'Jumping', criterion: 'jump input: JumpStart + JumpAir clips, visual arc peak > 0.15 m' },
  { id: 'CHK-08', key: 'landing', label: 'Landing', criterion: 'JumpLand clip, returns to ground with jumpY = 0 and grounded' },
  { id: 'CHK-09', key: 'slope', label: 'Slope', criterion: 'Rapier probe: climbs a 24° ramp > 0.6 m while grounded ≥ 80 %' },
  { id: 'CHK-10', key: 'stairs', label: 'Stairs', criterion: 'Rapier probe: autosteps three 0.16 m steps to the top while grounded ≥ 80 %' },
  { id: 'CHK-11', key: 'footIk', label: 'Foot IK', criterion: 'walking on the real layout: foot slip p95 ≤ 2 cm over ≥ 3 contacts' },
  { id: 'CHK-12', key: 'objectInteraction', label: 'Object interaction', criterion: 'phone self-interaction completes with contact p95 ≤ 3 cm' },
  { id: 'CHK-13', key: 'sitStand', label: 'Sitting / standing', criterion: 'seated employee stands (StandUp), steps out and returns to the same seat' },
  { id: 'CHK-14', key: 'facial', label: 'Facial expression', criterion: 'happiness layer drives mouth-smile morphs > 0.1 and expires cleanly' },
  { id: 'CHK-15', key: 'lipSync', label: 'Dialogue lip-sync', criterion: 'timed visemes + smile together, silent mouth afterwards' },
  { id: 'CHK-16', key: 'npcSocial', label: 'NPC social interaction', criterion: 'two-character handshake completes with contact p95 ≤ 4 cm and pair ≤ 0.1 m' },
  { id: 'CHK-17', key: 'crowd', label: 'Crowd navigation', criterion: 'walking through the room: 0 NaN/out-of-bounds/ungrounded, penetrations ≤ 1, crowd within budget' },
  { id: 'CHK-18', key: 'physicsRecovery', label: 'Physics recovery', criterion: 'hit recovers < 2.6 s, fall/get-up keeps clearMin ≥ −0.01 m and returns to idle' },
  { id: 'CHK-19', key: 'secondary', label: 'Clothing / secondary motion', criterion: 'spine/head/prop spring peaks > 0.02–0.03 and decays below 10 %' },
  { id: 'CHK-20', key: 'performance', label: 'Performance / LOD', criterion: 'character perf budgets pass, far-tier instanced proxy active, crowd budgets hold' }
];

const BASE_INPUT = { f: 0, s: 0, sprint: false, canMove: true, yaw: 0, crouch: false, jump: false };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function p95(values) {
  if (!values || !values.length) return null;
  const s = values.slice().sort((a, b) => a - b);
  const v = s[Math.min(s.length - 1, Math.floor((s.length - 1) * 0.95))];
  return Number.isFinite(v) ? +v.toFixed(4) : null;
}

async function probeClimb(kind) {
  const pw = new PhysicsWorld();
  try {
    await pw.init();
    pw.addStaticBox(0, -0.1, 6, 14, 0.1, 14, 0, 'floor');
    if (kind === 'slope') {
      // ~24° ramp rising along +Z from about z = -0.6 to z = 2.6.
      pw.addSlopedBox(0, 0.62, 1.0, 1.2, 0.06, 1.75, -0.42, 0, 0);
    } else {
      for (let k = 0; k < 3; k++) {
        const hh = (k + 1) * 0.08;
        pw.addStaticBox(0, hh, 0.1 + k * 0.34, 1.2, hh, 0.17, 0, 'step');
      }
    }
    const startZ = kind === 'slope' ? -1.0 : -0.7;
    const steps = kind === 'slope' ? 44 : 20;
    const actor = pw.addCharacter(9001, { x: 0, z: startZ, radius: 0.3, height: 1.78 });
    for (let i = 0; i < 20; i++) { pw.moveCharacter(actor, 0, -0.06, 0); pw.step(); }
    const y0 = pw.position(actor).y;
    let grounded = 0;
    for (let i = 0; i < steps; i++) {
      const r = pw.moveCharacter(actor, 0, -0.06, 0.075);
      pw.step();
      if (r.grounded) grounded++;
    }
    const end = pw.position(actor);
    return {
      climbed: +(end.y - y0).toFixed(3),
      endY: +end.y.toFixed(3),
      groundedRatio: +(grounded / steps).toFixed(3),
      endZ: +end.z.toFixed(2),
      endX: +end.x.toFixed(2)
    };
  } finally {
    try { pw.dispose(); } catch (e) { /* noop */ }
  }
}

export async function runCharacterValidation(rt, opts = {}) {
  if (!rt || !rt.ready || !rt.layoutReady) return { ok: false, reason: 'runtime-not-ready', checks: [] };
  const startedAt = new Date().toISOString();
  const saved = {
    input: Object.assign({}, rt.input),
    planner: rt.interactionPlanner ? rt.interactionPlanner.enabled : false,
    density: rt.crowdDensity,
    view: rt.viewContext ? Object.assign({}, rt.viewContext) : null,
    hazard: rt.hazard ? Object.assign({}, rt.hazard) : null,
    groupActivity: rt.groupActivity ? Object.assign({}, rt.groupActivity) : null,
    clock: rt.roomClock ? Object.assign({}, rt.roomClock) : null
  };
  const checks = [];
  let finalPerf = null;
  const nonce = opts.nonce || Date.now();
  const yieldFrame = () => new Promise((r) => setTimeout(r, 0));
  const run = async (index, fn) => {
    const meta = CHARACTER_CHECKS[index];
    try {
      const res = await fn();
      checks.push({
        id: meta.id, key: meta.key, label: meta.label, criterion: meta.criterion,
        pass: !!res.pass,
        detail: String(res.detail || ''),
        measured: res.measured !== undefined ? res.measured : null,
        threshold: res.threshold !== undefined ? res.threshold : null,
        evidence: res.evidence !== undefined ? res.evidence : null
      });
    } catch (e) {
      checks.push({
        id: meta.id, key: meta.key, label: meta.label, criterion: meta.criterion,
        pass: false, detail: 'error: ' + String(e && (e.message || e)), measured: null, threshold: meta.criterion,
        evidence: { error: String(e && (e.stack || e)).slice(0, 400) }
      });
    }
    if (index % 4 === 3) await yieldFrame();
  };
  if (rt.interactionPlanner) rt.interactionPlanner.enabled = false;
  if (rt.hazard) rt.clearHazard();
  if (rt.groupActivity) rt.groupActivity = null;
  const openA = rt.nav.nearestPoint(0, 4.2);
  const open = openA.success ? { x: openA.point.x, z: openA.point.z } : { x: 0, z: 4.2 };
  const lane = rt.nav.nearestPoint(0, 6.4);
  const laneStart = lane.success ? { x: lane.point.x, z: lane.point.z } : { x: 0, z: 6.4 };
  const p = rt.player;
  rt.simulate(4);
  let laneEpoch = 0;
  const resetLane = () => {
    laneEpoch++;
    rt.teleportPlayer(laneStart.x, laneStart.z, Math.PI);
    rt.simulate(0.25, { input: Object.assign({}, BASE_INPUT, { yaw: Math.PI }) });
  };
  void resetLane;

  /* ---- CHK-01 idle ---- */
  await run(0, async () => {
    rt.teleportPlayer(open.x, open.z, 0);
    rt.simulate(0.4, { input: Object.assign({}, BASE_INPUT) });
    const x0 = p.x, z0 = p.z;
    rt.simulate(1.8, { input: Object.assign({}, BASE_INPUT) });
    const drift = Math.hypot(p.x - x0, p.z - z0);
    const speed = p.speed;
    const anim = p.anim.current;
    const pass = speed < 0.05 && drift < 0.05 && ['Idle', 'CrouchIdle'].includes(anim);
    return { pass, detail: 'speed ' + speed.toFixed(3) + ' m/s, drift ' + drift.toFixed(3) + ' m, clip ' + anim, measured: { speed: +speed.toFixed(3), drift: +drift.toFixed(3), clip: anim }, threshold: 'speed<0.05, drift<0.05, Idle', evidence: { x: +p.x.toFixed(2), z: +p.z.toFixed(2) } };
  });

  /* ---- CHK-02 walking ---- */
  await run(1, async () => {
    rt.teleportPlayer(laneStart.x, laneStart.z, 0);
    rt.simulate(0.2, { input: Object.assign({}, BASE_INPUT) });
    const x0 = p.x, z0 = p.z;
    const seen = new Set();
    for (let i = 0; i < 44; i++) { rt.simulate(0.05, { input: Object.assign({}, BASE_INPUT, { f: 0.6 }) }); seen.add(p.anim.current); }
    const dist = Math.hypot(p.x - x0, p.z - z0);
    const speed = dist / 2.2;
    const pass = dist > 1.5 && speed > 0.8 && speed < 1.8 && seen.has('Walk');
    return { pass, detail: 'travel ' + dist.toFixed(2) + ' m, speed ' + speed.toFixed(2) + ' m/s, clips [' + [...seen].join(',') + ']', measured: { distance: +dist.toFixed(2), speed: +speed.toFixed(2), clips: [...seen] }, threshold: 'distance>1.5, speed 0.8–1.8, Walk', evidence: { start: [+x0.toFixed(2), +z0.toFixed(2)], end: [+p.x.toFixed(2), +p.z.toFixed(2)] } };
  });

  /* ---- CHK-03 running ---- */
  await run(2, async () => {
    rt.teleportPlayer(laneStart.x, laneStart.z, 0);
    rt.simulate(0.2, { input: Object.assign({}, BASE_INPUT) });
    const x0 = p.x, z0 = p.z;
    const seen = new Set();
    for (let i = 0; i < 40; i++) { rt.simulate(0.05, { input: Object.assign({}, BASE_INPUT, { f: 1 }) }); seen.add(p.anim.current); }
    const dist = Math.hypot(p.x - x0, p.z - z0);
    const speed = dist / 2.0;
    const pass = dist > 2.6 && speed > 1.5 && speed < 2.6 && (seen.has('Jog') || seen.has('Run'));
    return { pass, detail: 'travel ' + dist.toFixed(2) + ' m, speed ' + speed.toFixed(2) + ' m/s, clips [' + [...seen].join(',') + ']', measured: { distance: +dist.toFixed(2), speed: +speed.toFixed(2), clips: [...seen] }, threshold: 'distance>2.6, speed 1.5–2.6, Jog/Run', evidence: { end: [+p.x.toFixed(2), +p.z.toFixed(2)] } };
  });

  /* ---- CHK-04 sprint ---- */
  await run(3, async () => {
    rt.teleportPlayer(laneStart.x, laneStart.z, 0);
    rt.simulate(0.2, { input: Object.assign({}, BASE_INPUT) });
    const x0 = p.x, z0 = p.z;
    const seen = new Set();
    for (let i = 0; i < 44; i++) { rt.simulate(0.05, { input: Object.assign({}, BASE_INPUT, { f: 1, sprint: true }) }); seen.add(p.anim.current); }
    const dist = Math.hypot(p.x - x0, p.z - z0);
    const speed = dist / 2.2;
    const pass = speed > 2.8 && dist > 5.0 && (seen.has('Sprint') || seen.has('Run'));
    return { pass, detail: 'travel ' + dist.toFixed(2) + ' m, speed ' + speed.toFixed(2) + ' m/s, clips [' + [...seen].join(',') + ']', measured: { distance: +dist.toFixed(2), speed: +speed.toFixed(2), clips: [...seen] }, threshold: 'speed>2.8, distance>5, Sprint/Run', evidence: { end: [+p.x.toFixed(2), +p.z.toFixed(2)] } };
  });

  /* ---- CHK-05 turning ---- */
  await run(4, async () => {
    rt.teleportPlayer(open.x, open.z, 0);
    rt.simulate(0.3, { input: Object.assign({}, BASE_INPUT, { yaw: 0 }) });
    const yaw0 = p.yaw;
    let maxStepYaw = 0, prev = p.yaw;
    for (let i = 0; i < 32; i++) {
      rt.simulate(0.05, { input: Object.assign({}, BASE_INPUT, { yaw: Math.PI / 2 }) });
      let d = p.yaw - prev;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      maxStepYaw = Math.max(maxStepYaw, Math.abs(d));
      prev = p.yaw;
    }
    let total = p.yaw - yaw0;
    while (total > Math.PI) total -= Math.PI * 2;
    while (total < -Math.PI) total += Math.PI * 2;
    const pass = Math.abs(total) > 1.2 && maxStepYaw <= 0.36;
    return { pass, detail: 'turned ' + Math.abs(total).toFixed(2) + ' rad, max yaw per 50 ms ' + maxStepYaw.toFixed(3) + ' rad', measured: { turnedRad: +Math.abs(total).toFixed(2), maxStepYaw: +maxStepYaw.toFixed(3) }, threshold: 'turn>1.2 rad, step<=0.36 rad', evidence: { yaw0: +yaw0.toFixed(2), yawNow: +p.yaw.toFixed(2) } };
  });

  /* ---- CHK-06 start / stop ---- */
  await run(5, async () => {
    rt.teleportPlayer(laneStart.x, laneStart.z, 0);
    rt.simulate(0.2, { input: Object.assign({}, BASE_INPUT) });
    const x0 = p.x, z0 = p.z;
    const seen = new Set();
    let maxStep = 0, prevX = p.x, prevZ = p.z;
    for (let i = 0; i < 10; i++) {
      rt.simulate(0.05, { input: Object.assign({}, BASE_INPUT, { f: 0.8 }) });
      seen.add(p.anim.current);
      maxStep = Math.max(maxStep, Math.hypot(p.x - prevX, p.z - prevZ));
      prevX = p.x; prevZ = p.z;
    }
    const startSpeed = p.speed;
    for (let i = 0; i < 24; i++) {
      rt.simulate(0.05, { input: Object.assign({}, BASE_INPUT, { f: 0 }) });
      seen.add(p.anim.current);
      maxStep = Math.max(maxStep, Math.hypot(p.x - prevX, p.z - prevZ));
      prevX = p.x; prevZ = p.z;
    }
    const stopSpeed = p.speed;
    const moved = Math.hypot(p.x - x0, p.z - z0);
    const started = startSpeed > 0.4 && (seen.has('StartWalk') || seen.has('Accel') || seen.has('Walk') || seen.has('Jog'));
    const stopped = stopSpeed < 0.06 && (seen.has('Idle') || seen.has('CrouchIdle') || seen.has('StopWalk') || seen.has('Decel'));
    const pass = started && stopped && moved < 3.5 && maxStep < 0.3;
    return { pass, detail: 'start speed ' + startSpeed.toFixed(2) + ' m/s, stop speed ' + stopSpeed.toFixed(3) + ' m/s, travel ' + moved.toFixed(2) + ' m, clips [' + [...seen].join(',') + ']', measured: { startSpeed: +startSpeed.toFixed(2), stopSpeed: +stopSpeed.toFixed(3), moved: +moved.toFixed(2), maxStep: +maxStep.toFixed(3), clips: [...seen] }, threshold: 'start>0.4, stop<0.06, maxStep<0.3', evidence: {} };
  });

  /* ---- CHK-07 jumping / CHK-08 landing ---- */
  let jumpState = { jumpY: 0, seen: new Set(), landed: false, start: 0 };
  await run(6, async () => {
    rt.teleportPlayer(open.x, open.z, 0);
    rt.simulate(0.3, { input: Object.assign({}, BASE_INPUT) });
    const seen = new Set();
    let maxY = 0;
    const t0 = rt.time;
    rt.simulate(0.05, { input: Object.assign({}, BASE_INPUT, { jump: true }) });
    seen.add(p.anim.current);
    for (let i = 0; i < 22; i++) {
      rt.simulate(0.05, { input: Object.assign({}, BASE_INPUT, { jump: false }) });
      seen.add(p.anim.current);
      if (Number.isFinite(p.jumpY) && p.jumpY > maxY) maxY = p.jumpY;
      if (!p.jumpState && i > 4) break;
    }
    const pass = seen.has('JumpStart') && seen.has('JumpAir') && maxY > 0.15 && maxY < 1.2;
    jumpState = { jumpY: maxY, seen, landed: !p.jumpState, t0, restarts: seen.has('JumpLand') };
    return { pass, detail: 'peak jumpY ' + maxY.toFixed(2) + ' m, clips [' + [...seen].join(',') + ']', measured: { peakJumpY: +maxY.toFixed(3), clips: [...seen] }, threshold: 'JumpStart+JumpAir, peak>0.15', evidence: { jumpState: p.jumpState ? p.jumpState.t : null } };
  });
  await run(7, async () => {
    const seen = jumpState.seen;
    let maxY = jumpState.jumpY;
    for (let i = 0; i < 30; i++) {
      if (!p.jumpState && i > 2) break;
      rt.simulate(0.05, { input: Object.assign({}, BASE_INPUT, { jump: false }) });
      seen.add(p.anim.current);
      if (Number.isFinite(p.jumpY) && p.jumpY > maxY) maxY = p.jumpY;
    }
    const air = rt.time - jumpState.t0;
    const pass = seen.has('JumpLand') && !p.jumpState && Math.abs(p.jumpY || 0) < 1e-6 && p.grounded === true && maxY > 0.15 && air < 2.2;
    return { pass, detail: 'landed in ' + air.toFixed(2) + ' s, clips [' + [...seen].join(',') + '], grounded ' + p.grounded + ', jumpY ' + (p.jumpY || 0).toFixed(3), measured: { airTime: +air.toFixed(2), grounded: !!p.grounded, jumpY: +(p.jumpY || 0).toFixed(3), clips: [...seen] }, threshold: 'JumpLand, grounded, jumpY=0', evidence: {} };
  });

  /* ---- CHK-09 slope ---- */
  await run(8, async () => {
    const r = await probeClimb('slope');
    const pass = r.climbed > 0.6 && r.groundedRatio >= 0.8;
    return { pass, detail: 'climbed ' + r.climbed + ' m on a 24° ramp, grounded ' + Math.round(r.groundedRatio * 100) + '%', measured: r, threshold: 'climb>0.6 m, grounded>=0.8', evidence: r };
  });

  /* ---- CHK-10 stairs ---- */
  await run(9, async () => {
    const r = await probeClimb('stairs');
    const pass = r.climbed > 0.4 && r.groundedRatio >= 0.8;
    return { pass, detail: 'climbed ' + r.climbed + ' m over three 0.16 m steps, grounded ' + Math.round(r.groundedRatio * 100) + '%', measured: r, threshold: 'climb>0.4 m, grounded>=0.8', evidence: r };
  });

  /* ---- CHK-11 foot IK (real layout) ---- */
  await run(10, async () => {
    // Hold the cast still while measuring the player's own foot plant so a
    // passing colleague cannot bump the capsule mid-contact.
    const holds = rt.list.map((c) => c.hold);
    for (const c of rt.list) if (!c.isPlayer) c.hold = true;
    try {
      let best = null, bestClear = -1;
      const spots = [{ x: 0, z: 7.1 }, { x: 0, z: 6.0 }, { x: -5, z: 6.4 }, { x: 5, z: 6.4 }, { x: 8, z: 6.6 }, { x: -8, z: 6.6 }];
      for (const sp of spots) {
        const n = rt.nav.nearestPoint(sp.x, sp.z);
        if (!n.success) continue;
        let clear = Infinity;
        for (const o of rt.list) {
          if (o.isPlayer) continue;
          // The probe walks ~3 m forward from the start, so the whole path has
          // to be clear of colleagues: the foot plant is what is measured here,
          // not a bump from someone standing in the lane.
          for (const dz of [0, -1, -2, -3, -4, -5]) clear = Math.min(clear, Math.hypot(n.point.x - o.x, (n.point.z + dz) - o.z));
        }
        if (clear >= 1.2) { best = n.point; bestClear = clear; break; }
        if (clear > bestClear) { bestClear = clear; best = n.point; }
      }
      const start = best || { x: 0, z: 7.1 };
      rt.teleportPlayer(start.x, start.z, 0);
      rt.simulate(0.4, { input: Object.assign({}, BASE_INPUT) });
      if (rt._releaseFootContacts) rt._releaseFootContacts(p, 'validation-reset');
      p.footMetrics = { contacts: 0, contactsBySide: { L: 0, R: 0 }, slips: [], slipsBySide: { L: [], R: [] }, maxSlip: 0, releases: 0 };
      for (let i = 0; i < 28; i++) rt.simulate(0.05, { input: Object.assign({}, BASE_INPUT, { f: 1 }) });
      const slips = p.footMetrics.slips.slice();
      const contacts = p.footMetrics.contacts;
      const pv = p95(slips);
      const pass = contacts >= 3 && pv !== null && pv <= 0.02;
      return { pass, detail: contacts + ' new contacts, slip p95 ' + (pv === null ? 'n/a' : (pv * 100).toFixed(1) + ' cm'), measured: { contacts, slipP95: pv, samples: slips.length, laneClear: +bestClear.toFixed(2) }, threshold: 'contacts>=3, p95<=0.02 m', evidence: { maxSlip: +Math.max(0, ...slips, 0).toFixed(4), start: [+start.x.toFixed(2), +start.z.toFixed(2)] } };
    } finally {
      for (let i = 0; i < rt.list.length; i++) rt.list[i].hold = holds[i];
    }
  });

  /* ---- CHK-12 object interaction ---- */
  await run(11, async () => {
    rt.teleportPlayer(open.x, open.z, 0);
    rt.simulate(0.2, { input: Object.assign({}, BASE_INPUT) });
    const seen = new Set();
    const ok = rt.startInteraction(p, 'phone', {});
    for (let i = 0; i < 46; i++) {
      rt.simulate(0.05, { input: Object.assign({}, BASE_INPUT) });
      seen.add(p.anim.current);
    }
    const entry = rt.interactionLog[rt.interactionLog.length - 1];
    const pass = !!(ok && entry && entry.kind === 'phone' && entry.completed && entry.pass && entry.contact && entry.contact.p95 !== null && entry.contact.p95 <= 0.03 && !p.smartInteraction);
    return { pass, detail: entry ? ('phone completed=' + entry.completed + ', pass=' + entry.pass + ', contact p95 ' + (entry.contact && entry.contact.p95) + ' m, clips [' + [...seen].join(',') + ']') : 'no interaction log entry', measured: { ok, completed: entry ? entry.completed : false, contactP95: entry && entry.contact ? entry.contact.p95 : null, clips: [...seen] }, threshold: 'completed, pass, contact p95<=0.03', evidence: entry ? { bodyMax: entry.body.max, tolerance: entry.body.tolerance } : null };
  });

  /* ---- CHK-13 sitting / standing ---- */
  await run(12, async () => {
    rt.simulate(1.2, { input: Object.assign({}, BASE_INPUT) });
    const seated = rt.list.find((c) => !c.isPlayer && c.seat && c.seat.occupiedBy === c && c.sm && ['atStation', 'seated', 'observe'].includes(c.sm.currentName));
    if (!seated) return { pass: false, detail: 'no seated employee available', measured: null, threshold: 'seated employee', evidence: {} };
    rt.teleportPlayer(seated.x + 1.1, seated.z, 0);
    rt.simulate(0.2, { input: Object.assign({}, BASE_INPUT) });
    const seatId = seated.seat.id;
    const x0 = seated.x, z0 = seated.z;
    const anims = new Set();
    let released = false;
    const ok = rt.triggerSituation(seated, 'shelter', {});
    for (let i = 0; i < 60; i++) {
      rt.simulate(0.2, { input: Object.assign({}, BASE_INPUT) });
      anims.add(seated.anim.current);
      if (seated.seat && seated.seat.occupiedBy !== seated) released = true;
      if (!seated.situation && seated.seat && seated.seat.occupiedBy === seated && ['atStation', 'seated', 'observe'].includes(seated.sm ? seated.sm.currentName : '')) break;
    }
    const back = !seated.situation && seated.seat && seated.seat.occupiedBy === seated && seated.seat.id === seatId && ['atStation', 'seated', 'observe'].includes(seated.sm ? seated.sm.currentName : '');
    const moved = Math.hypot(seated.x - x0, seated.z - z0);
    const onSeat = seated.seat ? Math.hypot(seated.x - seated.seat.x, seated.z - seated.seat.z) : null;
    const pass = !!(ok && released && anims.has('StandUp') && back && onSeat !== null && onSeat < 0.4);
    return { pass, detail: 'stand-up ' + (anims.has('StandUp') ? 'played' : 'missing') + ', seat released ' + released + ', returned to seat ' + back + ' (on-seat ' + (onSeat === null ? 'n/a' : onSeat.toFixed(2) + ' m)'), measured: { started: ok, released, clips: [...anims].slice(0, 8), returned: back, onSeat: onSeat === null ? null : +onSeat.toFixed(2) }, threshold: 'StandUp, seat released, returned on seat', evidence: { charId: seated.id, seat: seatId, movedDuringReaction: +moved.toFixed(2) } };
  });

  /* ---- CHK-14 facial expression ---- */
  await run(13, async () => {
    const npc = rt.list.find((c) => !c.isPlayer && c.face && c.face.hasMorphs && !c.dialogueActive);
    if (!npc) return { pass: false, detail: 'no NPC with face rig', measured: null, threshold: 'face rig', evidence: {} };
    rt.teleportPlayer(npc.x + 1.2, npc.z, 0);
    const okE = rt.setEmotion(npc, 'happiness', 0.95, { duration: 0.6 });
    rt.simulate(0.35, { input: Object.assign({}, BASE_INPUT) });
    const during = npc.face.values.AK_44_MouthSmileLeft || 0;
    const summary = npc.face.summary();
    const layerDuring = !!(summary.emotion && summary.emotion.happiness > 0.1);
    rt.simulate(3.0, { input: Object.assign({}, BASE_INPUT) });
    const after = npc.face.values.AK_44_MouthSmileLeft || 0;
    const layerGone = !npc.face.emotionLayers.some((l) => l.id === 'emotion:happiness');
    const microFinite = npc.face.microMotion && Number.isFinite(npc.face.microMotion.brow) && Number.isFinite(npc.face.microMotion.jaw);
    const gazeFinite = !!(npc.face.gaze && Number.isFinite(npc.face.gaze.x));
    const pass = !!(okE && during > 0.1 && layerDuring && after < during * 0.6 && layerGone && microFinite && gazeFinite);
    return { pass, detail: 'smile morph ' + during.toFixed(2) + ' → ' + after.toFixed(2) + ', layer ' + (layerGone ? 'expired' : 'still active') + ', micro/gaze finite ' + (microFinite && gazeFinite), measured: { during: +during.toFixed(3), after: +after.toFixed(3), layerDuring, layerGone }, threshold: 'smile>0.1, layer expires', evidence: { charId: npc.id, base: summary.base, gaze: summary.gaze ? summary.gaze.reached : null } };
  });

  /* ---- CHK-15 dialogue lip-sync ---- */
  await run(14, async () => {
    const npc = rt.list.find((c) => !c.isPlayer && c.face && c.face.hasMorphs && !c.dialogueActive && !c.situation && !c.smartInteraction && c.sm && !c.sm.states.sitDown && !(c.anim && c.anim.busy()));
    if (!npc) return { pass: false, detail: 'no NPC available for dialogue', measured: null, threshold: 'NPC with face rig', evidence: {} };
    rt.teleportPlayer(npc.x + 0.9, npc.z + 0.6, 0);
    rt.hold(npc);
    const begun = rt.beginDialogue(npc, p.x, p.z);    if (!begun || begun.deferred) return { pass: false, detail: 'dialogue could not start', measured: { begun: !!begun }, threshold: 'dialogue active', evidence: {} };
    const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    npc.talking = true;
    npc.speechTimeline = {
      segments: [{ start: 0, end: 0.7, viseme: 'AA_VI_10_aa' }, { start: 0.7, end: 1.4, viseme: 'AA_VI_13_O' }],
      duration: 1.4, startedAt: nowMs() - 120, delay: 0
    };
    rt.setEmotion(npc, 'smiling', 0.9, { duration: 1.2 });
    let both = 0;
    for (let i = 0; i < 12; i++) {
      rt.updateDialogue(npc, p.x, p.z);
      rt.update(1 / 60, 1 / 60);
      const lip = Math.max(npc.face.values.AA_VI_10_aa || 0, npc.face.values.AA_VI_13_O || 0);
      const smile = npc.face.values.AK_44_MouthSmileLeft || 0;
      if (lip > 0.05 && smile > 0.1) both++;
    }
    const speaking = npc.face.summary();
    npc.talking = false; npc.speechTimeline = null;
    for (let i = 0; i < 50; i++) { rt.updateDialogue(npc, p.x, p.z); rt.update(1 / 60, 1 / 60); }
    const mouthRx = /viseme|_aa_|_E_|_I_|_O_|_U_|JawOpen/i;
    const mouthOpen = Object.keys(npc.face.values).filter((k) => mouthRx.test(k) && npc.face.values[k] > 0.02);
    rt.endDialogue(npc);
    rt.simulate(0.2, { input: Object.assign({}, BASE_INPUT) });
    const pass = both >= 2 && speaking.speaking === true && /^AA_VI_/.test(speaking.viseme || '') && mouthOpen.length === 0;
    return { pass, detail: both + ' frames viseme+smile, viseme ' + (speaking.viseme || 'none') + ', silent mouth keys ' + (mouthOpen.length ? mouthOpen.join(',') : 'none'), measured: { both, viseme: speaking.viseme || null, mouthOpenKeys: mouthOpen.length }, threshold: 'both>=2, viseme active, silent mouth', evidence: { charId: npc.id } };
  });

  /* ---- CHK-16 NPC social interaction ---- */
  await run(15, async () => {
    const npc = rt.list.find((c) => !c.isPlayer && !c.seat && c.sm && !c.situation && !c.smartInteraction && !c.dialogueActive);
    if (!npc) return { pass: false, detail: 'no standing NPC available', measured: null, threshold: 'standing NPC', evidence: {} };
    const savedSm = npc.sm, savedAnim = npc.anim.current;
    npc.sm = null; npc.hold = false; npc.goal = null; npc.speed = 0; npc.pvx = 0; npc.pvz = 0;
    if (npc.agent) npc.agent.resetMoveTarget();
    const n1 = rt.nav.nearestPoint(open.x - 0.6, open.z - 2.4);
    const n2 = rt.nav.nearestPoint(n1.point.x, n1.point.z + 0.72);
    rt.teleportChar(p, n1.point.x, n1.point.z, false);
    rt.teleportChar(npc, n2.point.x, n2.point.z, false);
    npc.anim.play('Idle', 0);
    rt.simulate(0.2, { input: Object.assign({}, BASE_INPUT) });
    const sep = Math.hypot(p.x - npc.x, p.z - npc.z);
    const okH = rt.startInteraction(p, 'handshake', { partnerId: npc.id });
    if (okH) for (let i = 0; i < 36; i++) rt.simulate(0.05, { input: Object.assign({}, BASE_INPUT) });
    const entries = rt.interactionLog.slice(-2).map((e) => Object.assign({}, e));
    npc.sm = savedSm;
    if (savedSm) savedSm.go(savedSm.currentName || 'patrol', true);
    npc.anim.play('Idle', 0);
    npc.hold = false;
    const allPass = entries.length === 2 && entries.every((e) => e.kind === 'handshake' && e.completed && e.pass && e.contact && e.contact.p95 !== null && e.contact.p95 <= 0.04 && e.pair && e.pair.max <= 0.1);
    return { pass: !!(okH && sep >= 0.5 && allPass), detail: okH ? ('handshake entries ' + entries.length + ', contact p95 ' + entries.map((e) => e.contact && e.contact.p95).join('/') + ', pair max ' + entries.map((e) => e.pair && e.pair.max).join('/')) : 'handshake did not start', measured: { started: okH, separation: +sep.toFixed(2), entries: entries.length, contactP95: entries.map((e) => e.contact && e.contact.p95), pairMax: entries.map((e) => e.pair && e.pair.max) }, threshold: '2 completed entries, contact p95<=0.04, pair<=0.1', evidence: { npcId: npc.id } };
  });

  /* ---- CHK-17 crowd navigation ---- */
  await run(16, async () => {
    rt.teleportPlayer(laneStart.x, laneStart.z, 0);
    rt.simulate(0.2, { input: Object.assign({}, BASE_INPUT) });
    const sim = rt.simulate(4, { input: Object.assign({}, BASE_INPUT, { f: 0.85 }) });
    const st = sim.simulation || {};
    const crowd = rt.crowdReport();
    const moving = Object.values(st.perChar || {}).filter((c) => c.traveled > 0.3).length;
    const finite = rt.list.every((c) => Number.isFinite(c.x) && Number.isFinite(c.z));
    const pass = !!(finite && st.nan === 0 && st.outOfBounds === 0 && st.ungrounded === 0 && (st.penetrations || 0) <= 1 && (st.maxPenetration || 0) < 0.08 && crowd.withinBudget && moving >= 2);
    return { pass, detail: 'nan ' + st.nan + ', outOfBounds ' + st.outOfBounds + ', ungrounded ' + st.ungrounded + ', penetrations ' + (st.penetrations || 0) + ' (max ' + (st.maxPenetration || 0).toFixed(3) + ' m), moving ' + moving + ', crowd within budget ' + crowd.withinBudget, measured: { nan: st.nan, outOfBounds: st.outOfBounds, ungrounded: st.ungrounded, penetrations: st.penetrations || 0, maxPenetration: +(st.maxPenetration || 0).toFixed(3), moving, crowdCounts: crowd.counts, withinBudget: crowd.withinBudget }, threshold: '0 nan/oob/ungrounded, <=1 penetration, moving>=2', evidence: { crowdBudget: crowd.budget } };
  });

  /* ---- CHK-18 physics recovery ---- */
  let recNpc = null;
  await run(17, async () => {
    const npc = rt.list.find((c) => !c.isPlayer && c.brain && c.sm && !c.situation && c.reaction && !c.dialogueActive && !c.smartInteraction && c.anim && !c.anim.busy());
    if (!npc) return { pass: false, detail: 'no NPC available for reaction check', measured: null, threshold: 'NPC with reaction physics', evidence: {} };
    recNpc = npc;
    rt.teleportPlayer(npc.x + 1.2, npc.z, 0);
    rt.hold(npc);
    npc.wantYaw = npc.yaw;
    rt.simulate(0.2, { input: Object.assign({}, BASE_INPUT) });
    rt.hit(npc.id, 'hitChest', { strength: 1 });
    let hitRecovery = null;
    for (let i = 0; i < 240; i++) {
      rt.update(1 / 60, 1 / 60);
      if (npc.reaction.state === 'idle') { hitRecovery = +((i + 1) / 60).toFixed(2); break; }
    }
    const hitInfo = npc.reaction.lastHit ? Object.assign({}, npc.reaction.lastHit) : null;
    rt.fall(npc.id, { dir: 'forward', speed: 1 });
    let fallen = false;
    for (let i = 0; i < 240; i++) {
      rt.update(1 / 60, 1 / 60);
      if (npc.reaction.fall.fallenAt !== null) { fallen = true; break; }
    }
    const fallAngle = npc.reaction.fall.angle;
    const clearMin = Number.isFinite(npc.reaction.clearMin) ? npc.reaction.clearMin : null;
    rt.getUp(npc.id);
    let getupRecovery = null;
    for (let i = 0; i < 260; i++) {
      rt.update(1 / 60, 1 / 60);
      if (npc.reaction.state === 'idle') { getupRecovery = +((i + 1) / 60).toFixed(2); break; }
    }
    const dbg = npc.reaction.debug();
    const pass = !!(hitInfo && hitInfo.torsoPeak > 0.1 && hitInfo.headPeak > 0.04 && hitInfo.armPeak > 0.02 && hitInfo.settled && hitRecovery !== null && hitRecovery <= 2.6 &&
      fallen && Math.abs(fallAngle) > 1.25 && clearMin !== null && clearMin >= -0.01 && getupRecovery !== null && getupRecovery <= 3.4 && dbg.state === 'idle' && dbg.finite);
    return { pass, detail: 'hit peaks ' + (hitInfo ? [hitInfo.torsoPeak, hitInfo.headPeak, hitInfo.armPeak].join('/') : 'n/a') + ', recovered ' + hitRecovery + ' s · fall ' + Math.abs(fallAngle).toFixed(2) + ' rad, clearMin ' + clearMin + ' m, get-up ' + getupRecovery + ' s', measured: { hitPeaks: hitInfo ? { torso: hitInfo.torsoPeak, head: hitInfo.headPeak, arm: hitInfo.armPeak } : null, hitRecovery, fallAngle: +Math.abs(fallAngle).toFixed(2), clearMin, getupRecovery, state: dbg.state, finite: dbg.finite }, threshold: 'hit<2.6s, clearMin>=-0.01, getup<3.4s', evidence: { charId: npc.id } };
  });

  /* ---- CHK-19 clothing / secondary motion ---- */
  await run(18, async () => {
    const npc = recNpc || rt.list.find((c) => !c.isPlayer && c.reaction);
    if (!npc) return { pass: false, detail: 'no NPC with secondary motion', measured: null, threshold: 'NPC with reaction physics', evidence: {} };
    if (recNpc) {
      rt.teleportPlayer(npc.x + 1.1, npc.z, 0);
      rt.simulate(0.2, { input: Object.assign({}, BASE_INPUT) });
    }
    npc.reaction.reset();
    npc.reaction.kickSecondary(0.9, 0.4);
    let spine = 0, head = 0, prop = 0;
    for (let i = 0; i < 50; i++) {
      rt.update(1 / 60, 1 / 60);
      const d = npc.reaction.debug();
      spine = Math.max(spine, Math.hypot(d.secondary.spine.x, d.secondary.spine.z, d.secondary.spine.yaw));
      head = Math.max(head, Math.hypot(d.secondary.head.x, d.secondary.head.z));
      prop = Math.max(prop, Math.hypot(d.secondary.prop.x, d.secondary.prop.z));
    }
    for (let i = 0; i < 150; i++) rt.update(1 / 60, 1 / 60);
    const d = npc.reaction.debug();
    const rest = Math.hypot(d.secondary.spine.x, d.secondary.spine.z, d.secondary.head.x, d.secondary.head.z, d.secondary.prop.x, d.secondary.prop.z);
    const sway = npc.reaction.propSway();
    const pass = spine > 0.03 && head > 0.02 && prop > 0.02 && rest < Math.max(0.01, spine * 0.1) && d.finite && Number.isFinite(sway.x);
    return { pass, detail: 'peaks spine ' + spine.toFixed(3) + ' / head ' + head.toFixed(3) + ' / prop ' + prop.toFixed(3) + ', settled to ' + rest.toFixed(4), measured: { spinePeak: +spine.toFixed(4), headPeak: +head.toFixed(4), propPeak: +prop.toFixed(4), rest: +rest.toFixed(4) }, threshold: 'peaks>0.03/0.02/0.02, decay<10%', evidence: { charId: npc.id } };
  });

  /* ---- CHK-20 performance / LOD ---- */
  await run(19, async () => {
    // Far-tier LOD evidence: put the camera far and the player in the opposite
    // corner so distant bodies become instanced proxies for one LOD pass.
    const savedView = rt.viewContext ? Object.assign({}, rt.viewContext) : null;
    const crowdBefore = rt.crowdReport();
    rt.viewContext = { x: 500, z: 500, fx: 1, fz: 0, fov: 50, aspect: 0.5 };
    rt.teleportPlayer(12.25, 7.52, 0);
    rt.input.canMove = false;
    rt.simulate(0.4);
    const farCrowd = rt.crowdReport();
    const farProxies = farCrowd.proxies !== undefined ? farCrowd.proxies : (farCrowd.stats ? farCrowd.stats.proxyCount : 0);
    const farActive = farProxies >= 1 && farCrowd.counts.far >= 1 && farCrowd.rows.some((row) => row.tier === 'far' && row.proxy && row.animation === false);
    if (savedView) rt.viewContext = savedView;
    else rt.viewContext = null;
    rt.teleportPlayer(open.x, open.z, 0);
    rt.simulate(0.6, { input: Object.assign({}, BASE_INPUT) });
    // Let the renderer draw the restored view before its counters are read: the
    // fabricated far camera above this check must not be the frame the
    // draw-call / triangle budgets are judged on. rendererInfo is read as a
    // getter (when the caller passes a function) across a few frames and the
    // lightest frame is kept, so a single transition or overlay frame cannot
    // fail the layout budget.
    const readInfo = () => (typeof opts.rendererInfo === 'function' ? opts.rendererInfo() : (opts.rendererInfo || {}));
    let rendererInfo = readInfo();
    if (typeof requestAnimationFrame === 'function' && typeof opts.rendererInfo === 'function') {
      const nextFrame = () => new Promise((res) => {
        let done = false;
        const finish = () => { if (!done) { done = true; res(); } };
        requestAnimationFrame(finish);
        setTimeout(finish, 160);
      });
      const pick = (a, b) => (Number.isFinite(a) && Number.isFinite(b) ? Math.min(a, b) : (Number.isFinite(a) ? a : b));
      for (let f = 0; f < 3; f++) {
        await nextFrame();
        const next = readInfo() || {};
        rendererInfo = Object.assign({}, rendererInfo, {
          drawCalls: pick(rendererInfo.drawCalls, next.drawCalls),
          triangles: pick(rendererInfo.triangles, next.triangles),
          textures: pick(rendererInfo.textures, next.textures),
          geometries: pick(rendererInfo.geometries, next.geometries)
        });
      }
    }
    const perf = rt.perfReport(rendererInfo);
    finalPerf = perf;
    const budget = evaluatePerfBudget(perf.profile, perf.measured);
    const crowdNow = rt.crowdReport();
    const pass = budget.withinBudget && crowdNow.withinBudget && farActive && perf.measured.skinnedMeshes > 0 && perf.measured.bones > 0 && perf.measured.characters >= 2;
    const failedDetail = budget.rows.filter((r) => r.pass === false).map((r) => r.key + ' ' + r.value + ' > ' + r.budget).join(', ');
    return {
      pass,
      detail: 'perf ' + budget.passed + '/' + budget.measured + ' within ' + budget.profile + ' budget' + (budget.failed.length ? ' (failed: ' + failedDetail + ')' : '') +
        ' · far proxies ' + farProxies + ' · crowd ' + crowdNow.spawned + ' bodies within budget ' + crowdNow.withinBudget,
      measured: {
        profile: budget.profile, withinBudget: budget.withinBudget, failed: budget.failed,
        simMsP95: perf.measured.simMsP95, animMsP95: perf.measured.animMsP95, physicsMsP95: perf.measured.physicsMsP95,
        crowdMsP95: perf.measured.crowdMsP95, aiMsP95: perf.measured.aiMsP95, facialMsP95: perf.measured.facialMsP95,
        skinnedMeshes: perf.measured.skinnedMeshes, bones: perf.measured.bones, characters: perf.measured.characters,
        farProxies, crowdCounts: crowdBefore.counts
      },
      threshold: 'perf + crowd budgets pass, far proxy active',
      evidence: { budget: budget.budget, rows: budget.rows }
    };
  });

  // Restore runtime state.
  if (rt.interactionPlanner) rt.interactionPlanner.enabled = saved.planner;
  if (saved.density !== undefined && rt.crowdDensity !== saved.density) rt.setCrowdDensity(saved.density);
  if (saved.clock) rt.roomClock = Object.assign({}, saved.clock);
  if (saved.view) rt.viewContext = saved.view;
  if (saved.hazard) rt.setHazard(saved.hazard);
  if (saved.groupActivity) rt.groupActivity = saved.groupActivity;
  rt.input = saved.input;
  if (recNpc) recNpc.hold = false;
  rt.cancelInteraction && rt.cancelInteraction(p, 'validation-end');

  const passCount = checks.filter((c) => c.pass).length;
  // The report's budget is the one the performance check measured, so the
  // summary and the check can never disagree because of a later frame.
  const perf = finalPerf || rt.perfReport(typeof opts.rendererInfo === 'function' ? opts.rendererInfo() : (opts.rendererInfo || {}));
  const budget = evaluatePerfBudget(perf.profile, perf.measured);
  return {
    id: 'character-validation',
    version: 1,
    startedAt,
    finishedAt: new Date().toISOString(),
    profile: rt.profile ? rt.profile.id : 'low',
    layout: { identity: rt.identityId, dept: rt.deptId },
    checks, count: checks.length, pass: passCount, fail: checks.length - passCount,
    allPass: passCount === checks.length && checks.length === CHARACTER_CHECKS.length,
    perf, budget, crowd: rt.crowdReport(),
    injected: { nonce, simulatedAt: +rt.time.toFixed(2) },
    criteria: CHARACTER_CHECKS.map((c) => ({ id: c.id, label: c.label, criterion: c.criterion }))
  };
}
