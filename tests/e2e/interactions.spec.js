import { test, expect } from '@playwright/test';
import { boot } from './helpers.js';

/* Contextual smart-object interactions (ticket 740f7efd): registered anchors
   (door handles, seat approach/exit, wall leans, pickup props), derived
   one-shot clips, hand IK to the real targets, body alignment, measured
   contact error, prop carry and the idle-NPC planner. */
test.describe.configure({ mode: 'serial' });

function expectEntry(entry, label, opts = {}) {
  expect(entry, label + ' log entry').toBeTruthy();
  expect(entry.completed, label + ' completed').toBe(true);
  expect(entry.pass, label + ' pass: ' + JSON.stringify(entry)).toBe(true);
  if (opts.contactTolerance != null) {
    expect(entry.contact.p95, label + ' contact p95').not.toBeNull();
    expect(entry.contact.p95, label + ' contact p95: ' + JSON.stringify(entry.contact)).toBeLessThanOrEqual(opts.contactTolerance);
  }
  expect(entry.body.max, label + ' body alignment').toBeLessThanOrEqual(entry.body.tolerance);
  expect(entry.facing.max, label + ' facing').toBeLessThanOrEqual(0.45);
  if (entry.feet.min !== null) {
    expect(entry.feet.min, label + ' feet on floor (min)').toBeGreaterThanOrEqual(0.018);
    expect(entry.feet.max, label + ' feet on floor (max)').toBeLessThanOrEqual(0.26);
  }
  expect(entry.samples, label + ' contact samples').toBeGreaterThan(0);
}

test('smart-object interactions: anchors, IK contact, body alignment, doors, props and social contact', async ({ page }) => {
  test.setTimeout(900000);
  const errors = await boot(page, 'low');
  expect(errors).toEqual([]);

  const setup = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startupworld', 'product');
    R.simulate(0.6);
    const rt = R.runtime;
    const anchors = rt.interactionAnchors;
    const firstSeat = rt.seats[0];
    const ap = anchors.find((a) => a.id === 'seat:' + firstSeat.id + ':approach');
    const ex = anchors.find((a) => a.id === 'seat:' + firstSeat.id + ':exit');
    const doorFind = [...rt.interactionDoors.values()][0];
    const stand = doorFind ? rt.doorStand(doorFind.id) : null;
    return {
      kinds: rt._anchorCounts(), total: anchors.length,
      doors: rt.doorSnapshot().total, props: rt.interactionProps.size,
      seatApproachOk: !!(ap && Math.abs(ap.x - firstSeat.approach.x) < 1e-3 && Math.abs(ap.z - firstSeat.approach.z) < 1e-3),
      seatExitOk: !!(ex && Math.abs(ex.x - firstSeat.exit.x) < 1e-3 && Math.abs(ex.z - firstSeat.exit.z) < 1e-3),
      doorStandFinite: !!(stand && Number.isFinite(stand.x) && Number.isFinite(stand.z) && Number.isFinite(stand.yaw)),
      specs: R.interactions().specs.slice(),
      errors: R.errors.slice(0, 5)
    };
  });
  expect(setup.errors).toEqual([]);
  expect(setup.kinds.doorHandle).toBeGreaterThanOrEqual(1);
  expect(setup.kinds.seatApproach).toBeGreaterThanOrEqual(1);
  expect(setup.kinds.seatExit).toBeGreaterThanOrEqual(1);
  expect(setup.kinds.wallLean).toBeGreaterThanOrEqual(1);
  expect(setup.kinds.prop).toBeGreaterThanOrEqual(1);
  expect(setup.props).toBeGreaterThanOrEqual(1);
  expect(setup.doors).toBeGreaterThanOrEqual(1);
  expect(setup.seatApproachOk).toBe(true);
  expect(setup.seatExitOk).toBe(true);
  expect(setup.doorStandFinite).toBe(true);
  expect(setup.specs).toEqual(expect.arrayContaining(['openDoor', 'closeDoor', 'phone', 'wave', 'point', 'handshake', 'hug', 'pickUp', 'putDown', 'leanWall', 'sit', 'stand', 'carry']));

  // ---- self interactions on the player: phone, wave, point, wall lean
  const selfRes = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    const rt = R.runtime;
    const p = rt.player;
    const base = { s: 0, sprint: false, canMove: true, yaw: 0, crouch: false, jump: false };
    const wall = rt.interactionAnchors.find((a) => a.kind === 'wallLean');
    const row = (kind, opts, sec) => {
      const ok = rt.startInteraction(p, kind, opts || {});
      if (!ok) return { kind, ok: false };
      const seen = new Set();
      const n = Math.round(sec / 0.05);
      for (let i = 0; i < n; i++) { R.simulate(0.05, { input: base }); seen.add(p.anim.current); }
      return { kind, ok: true, seen: [...seen].filter((a) => a !== 'Idle' && a !== 'Turn'), active: !!p.smartInteraction, entry: rt.interactionLog[rt.interactionLog.length - 1] };
    };
    const out = [];
    R.teleport(0, 4.2); R.simulate(0.2, { input: base });
    out.push(row('phone', {}, 2.3));
    out.push(row('wave', {}, 1.9));
    const target = rt._nearestLookTarget(p);
    out.push(row('point', { target }, 1.7));
    R.teleport(wall.standX, wall.standZ); R.simulate(0.2, { input: base });
    out.push(row('leanWall', { anchorId: wall.id }, 3.5));
    return { out, errors: R.errors.slice(0, 5) };
  });
  expect(selfRes.errors).toEqual([]);
  for (const r of selfRes.out) {
    expect(r.ok, r.kind + ' started').toBe(true);
    expect(r.active, r.kind + ' finished').toBe(false);
    expectEntry(r.entry, r.kind);
    expect(r.seen.join(','), r.kind + ' clip played').toContain(r.entry.clip);
    if (r.kind === 'point') expect(r.entry.aim.max).toBeLessThanOrEqual(0.2);
  }

  // ---- doors: close → open → close with the hand on the live handle
  const doorRes = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    const rt = R.runtime;
    const p = rt.player;
    const base = { s: 0, sprint: false, canMove: true, yaw: 0, crouch: false, jump: false };
    const door = [...rt.interactionDoors.values()][0];
    const id = door.id;
    rt.updateDoor(id, false);
    R.simulate(0.5, { input: base });
    const runAt = (kind, sec, stand) => {
      R.teleport(stand.x, stand.z); R.simulate(0.15, { input: base });
      const ok = rt.startInteraction(p, kind, { doorId: id });
      if (ok) { const n = Math.round(sec / 0.05); for (let i = 0; i < n; i++) R.simulate(0.05, { input: base }); }
      return { kind, ok, entry: rt.interactionLog[rt.interactionLog.length - 1], door: rt.doorSnapshot().doors[0] };
    };
    const stClosed = rt.doorStand(id);
    const open = runAt('openDoor', 1.6, stClosed);
    const stOpen = rt.doorStand(id);
    const close = runAt('closeDoor', 1.6, stOpen);
    return { id, open, close, errors: R.errors.slice(0, 5) };
  });
  expect(doorRes.errors).toEqual([]);
  expect(doorRes.open.ok).toBe(true);
  expectEntry(doorRes.open.entry, 'openDoor', { contactTolerance: 0.03 });
  expect(doorRes.open.door.open).toBe(true);
  expect(doorRes.close.ok).toBe(true);
  expectEntry(doorRes.close.entry, 'closeDoor', { contactTolerance: 0.03 });
  expect(doorRes.close.door.open).toBe(false);

  // ---- pickup / carry / put down on a real workstation prop
  const propRes = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    const rt = R.runtime;
    const p = rt.player;
    const base = { s: 0, sprint: false, canMove: true, yaw: 0, crouch: false, jump: false };
    const pr = [...rt.interactionProps.values()][0];
    const a = pr.anchor;
    const run = (kind, sec) => {
      const ok = rt.startInteraction(p, kind, { propId: pr.id });
      if (ok) { const n = Math.round(sec / 0.05); for (let i = 0; i < n; i++) R.simulate(0.05, { input: base }); }
      return { kind, ok, entry: rt.interactionLog[rt.interactionLog.length - 1] };
    };
    R.teleport(a.standX, a.standZ); R.simulate(0.25, { input: base });
    const pick = run('pickUp', 1.7);
    const carriedAfterPick = pr.carriedBy === p.id;
    R.simulate(0.6, { input: Object.assign({}, base, { f: 1 }) });
    p.group.updateMatrixWorld(true);
    const hand = p.bones.Bip01_R_Hand;
    const hx = hand.matrixWorld.elements[12], hy = hand.matrixWorld.elements[13], hz = hand.matrixWorld.elements[14];
    const handDelta = Math.hypot(pr.mesh.position.x - hx, pr.mesh.position.y - hy, pr.mesh.position.z - hz);
    const carriedWhileWalking = pr.carriedBy === p.id;
    R.simulate(0.2, { input: base });
    R.teleport(a.standX, a.standZ); R.simulate(0.25, { input: base });
    const put = run('putDown', 1.7);
    const homeErr = Math.hypot(pr.mesh.position.x - pr.home.x, pr.mesh.position.y - pr.home.y, pr.mesh.position.z - pr.home.z);
    // Read the prop's state before the carry check below picks it up again.
    const carriedAfterPut = pr.carriedBy;
    const carryOk = rt.startInteraction(p, 'carry', { propId: pr.id });
    const carriedByCarry = pr.carriedBy === p.id;
    const report = rt.interactionReport();
    return {
      pick, carriedAfterPick, handDelta: +handDelta.toFixed(3), carriedWhileWalking,
      put, homeErr: +homeErr.toFixed(3), carriedAfterPut,
      carryOk, carriedByCarry, carryEntry: rt.interactionLog[rt.interactionLog.length - 1],
      summary: report.summary, errors: R.errors.slice(0, 5)
    };
  });
  expect(propRes.errors).toEqual([]);
  expect(propRes.pick.ok).toBe(true);
  expectEntry(propRes.pick.entry, 'pickUp', { contactTolerance: 0.03 });
  expect(propRes.carriedAfterPick).toBe(true);
  expect(propRes.handDelta, 'carried prop rides in the hand while walking').toBeLessThan(0.12);
  expect(propRes.carriedWhileWalking).toBe(true);
  expect(propRes.put.ok).toBe(true);
  expectEntry(propRes.put.entry, 'putDown', { contactTolerance: 0.03 });
  expect(propRes.homeErr, 'prop returned to its surface anchor').toBeLessThan(0.02);
  expect(propRes.carriedAfterPut).toBe(null);
  expect(propRes.carryOk).toBe(true);
  expect(propRes.carriedByCarry).toBe(true);
  expect(propRes.carryEntry.kind).toBe('carry');
  expect(propRes.summary.failed).toBe(0);
  expect(propRes.summary.entries).toBeGreaterThanOrEqual(4);

  // ---- social interactions between the player and a controlled partner
  const socialRes = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    const rt = R.runtime;
    const p = rt.player;
    const base = { s: 0, sprint: false, canMove: true, yaw: 0, crouch: false, jump: false };
    const pr = [...rt.interactionProps.values()][0];
    pr.carriedBy = null;
    const npc = rt.list.find((c) => !c.isPlayer);
    if (npc.seat) {
      const s = npc.seat;
      if (s.occupiedBy === npc) s.occupiedBy = null;
      if (s.reservedBy === npc) s.reservedBy = null;
      npc.seat = null;
    }
    npc.sm = null; npc.hold = false; npc.goal = null; npc.speed = 0;
    if (npc.agent) npc.agent.resetMoveTarget();
    npc.anim.play('Idle', 0);
    const n = rt.nav.nearestPoint(-2.5, 3.0);
    rt.teleportChar(p, n.point.x, n.point.z, false);
    const place = () => {
      const n2 = rt.nav.nearestPoint(p.x, p.z + 0.6);
      rt.teleportChar(npc, n2.point.x, n2.point.z, false);
      npc.anim.play('Idle', 0);
    };
    place();
    rt.input = base;
    R.simulate(0.25, { input: base });
    const sep0 = +Math.hypot(p.x - npc.x, p.z - npc.z).toFixed(3);
    const okH = rt.startInteraction(p, 'handshake', { partnerId: npc.id });
    if (okH) for (let i = 0; i < 34; i++) R.simulate(0.05, { input: base });
    const handEntries = rt.interactionLog.slice(-2).map((e) => Object.assign({}, e));
    const afterH = { p: p.anim.current, n: npc.anim.current, activeP: !!p.smartInteraction, activeN: !!npc.smartInteraction };
    place();
    R.simulate(0.2, { input: base });
    const sep1 = +Math.hypot(p.x - npc.x, p.z - npc.z).toFixed(3);
    const okG = rt.startInteraction(p, 'hug', { partnerId: npc.id });
    if (okG) for (let i = 0; i < 44; i++) R.simulate(0.05, { input: base });
    const hugEntries = rt.interactionLog.slice(-2).map((e) => Object.assign({}, e));
    const report = rt.interactionReport();
    return { sep0, sep1, okH, handEntries, afterH, okG, hugEntries, summary: report.summary, errors: R.errors.slice(0, 5) };
  });
  expect(socialRes.errors).toEqual([]);
  expect(socialRes.okH).toBe(true);
  expect(socialRes.sep0).toBeGreaterThanOrEqual(0.5);
  expect(socialRes.handEntries.length).toBe(2);
  for (const e of socialRes.handEntries) {
    expect(e.kind).toBe('handshake');
    expectEntry(e, 'handshake', { contactTolerance: 0.04 });
    expect(e.pair.max, 'handshake pair hand distance').toBeLessThanOrEqual(0.1);
  }
  expect(socialRes.afterH.activeP).toBe(false);
  expect(socialRes.afterH.activeN).toBe(false);
  expect(['Idle', 'Turn']).toContain(socialRes.afterH.p);
  expect(socialRes.afterH.n).toBe('Idle');
  expect(socialRes.okG).toBe(true);
  expect(socialRes.hugEntries.length).toBe(2);
  for (const e of socialRes.hugEntries) {
    expect(e.kind).toBe('hug');
    expectEntry(e, 'hug', { contactTolerance: 0.05 });
  }
  expect(socialRes.summary.failed).toBe(0);
});

test('smart-object planner: an idle NPC performs an anchored wall lean with measured contact', async ({ page }) => {
  test.setTimeout(900000);
  const errors = await boot(page, 'low');
  expect(errors).toEqual([]);
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startupworld', 'product');
    R.simulate(0.6);
    const rt = R.runtime;
    const base = { s: 0, sprint: false, canMove: true, yaw: 0, crouch: false, jump: false };
    const npc = rt.list.find((c) => !c.isPlayer);
    if (!npc) return { missing: true };
    if (npc.seat) {
      const s = npc.seat;
      if (s.occupiedBy === npc) s.occupiedBy = null;
      if (s.reservedBy === npc) s.reservedBy = null;
      npc.seat = null;
    }
    npc.sm = null; npc.hold = false; npc.goal = null; npc.speed = 0; npc.pvx = 0; npc.pvz = 0;
    if (npc.agent) npc.agent.resetMoveTarget();
    const wall = rt.interactionAnchors.find((a) => a.kind === 'wallLean');
    rt.teleportChar(npc, wall.standX, wall.standZ, false);
    npc.yaw = wall.standYaw; npc.wantYaw = wall.standYaw;
    npc.anim.play('Idle', 0);
    npc.lastInteractionAt = -999;
    rt.interactionPlanner.nextAt = rt.time + 0.2;
    const before = rt.interactionLog.length;
    const t0 = rt.time;
    let started = null;
    for (let i = 0; i < 120; i++) {
      R.simulate(0.05, { input: base });
      if (!started && npc.smartInteraction) started = npc.smartInteraction.kind;
      if (rt.interactionLog.length > before) break;
    }
    const entry = rt.interactionLog[rt.interactionLog.length - 1];
    const report = rt.interactionReport();
    const simTime = +(rt.time - t0).toFixed(1);
    for (let i = 0; i < 20; i++) R.simulate(0.05, { input: base });
    return {
      missing: false, started, entry, simTime,
      planner: report.planner, summary: report.summary,
      npcAnimAfter: npc.anim.current, activeAfter: !!npc.smartInteraction,
      errors: R.errors.slice(0, 5)
    };
  });
  expect(r.errors).toEqual([]);
  if (r.missing) return;
  expect(r.started, 'planner started an interaction').toBe('leanWall');
  expect(r.entry.planned).toBe(true);
  expectEntry(r.entry, 'planner leanWall', { contactTolerance: 0.03 });
  expect(r.planner.ticks).toBeGreaterThan(0);
  expect(r.planner.started).toBeGreaterThanOrEqual(1);
  expect(r.summary.failed).toBe(0);
  expect(r.activeAfter).toBe(false);
  expect(r.npcAnimAfter).toBe('Idle');
});
