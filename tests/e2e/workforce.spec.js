import { test, expect } from '@playwright/test';
import { boot } from './helpers.js';

/* Mission 05 — the Petros workforce.

   These tests exercise the real room: ten employees with distinct identities
   and appearances, one independent brain each, workstations assigned by
   profession, autonomously selected tasks, and consultations between colleagues.
   Everything runs on local decision logic; no planner is configured. */
test.describe.configure({ mode: 'serial' });

async function open(page, identity = 'startup', dept = 'all') {
  await boot(page, 'low');
  await page.evaluate(({ identity, dept }) => window.ONE_ROOM.switchInstant(identity, dept), { identity, dept });
}

test('ten employees, ten professions, ten distinct appearances', async ({ page }) => {
  test.setTimeout(900000);
  await open(page, 'startup', 'all');
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    const w = R.workforce;
    return { w, roster: R.roster, errors: R.errors };
  });
  expect(r.errors).toEqual([]);
  expect(r.w.employeeCount, 'employees present in startup/all').toBe(10);
  const ids = r.w.employees.map(e => e.profile ? null : e.name);
  expect(new Set(r.w.employees.map(e => e.profession)).size).toBe(10);
  expect(new Set(r.w.employees.map(e => e.brain.id || e.name)).size).toBe(10);
  // Every employee is visually configured: a unique Rocketbox model, palette
  // and accessory set, not a recoloured clone of one character.
  const personas = r.w.employees.map(e => e.persona);
  for (const p of personas) {
    expect(p.model, 'employee without its own model').toBeTruthy();
    expect(p.suit).toBeTruthy();
    expect(Array.isArray(p.accessories)).toBe(true);
    expect(p.accessories.length).toBeGreaterThan(0);
  }
  expect(new Set(personas.map(p => p.model)).size, 'unique character models').toBe(10);
  expect(new Set(personas.map(p => p.suit + '|' + p.accent)).size, 'unique outfit/palette').toBe(10);
  // The roster itself carries the rich profile fields.
  for (const e of r.roster) {
    expect(e.profession).toBeTruthy();
    expect(e.personality).toBeTruthy();
    expect(e.expertise.length).toBeGreaterThan(2);
    expect(e.goals.length).toBeGreaterThan(1);
    expect(e.persona.accessories.length).toBeGreaterThan(0);
  }
  console.log('EMPLOYEES ' + JSON.stringify(r.w.employees.map(e => ({ name: e.name, profession: e.profession, model: e.persona.model, suit: e.persona.suit }))));
});

test('every NPC carries an independent brain and a profession task library', async ({ page }) => {
  test.setTimeout(900000);
  await open(page, 'startup', 'all');
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    const rt = R.runtime;
    R.restage();
    for (let i = 0; i < 8; i++) R.simulate(0.5);
    const npcs = rt.list.filter(c => !c.isPlayer);
    const brains = npcs.map(c => c.brain).filter(Boolean);
    return {
      npcs: npcs.length,
      brains: brains.length,
      distinct: new Set(brains).size,
      employeeBrains: npcs.filter(c => c.employee).map(c => ({
        name: c.profile.name, profession: c.profile.profession,
        decisions: c.brain.decisions, tasks: c.brain.performance.tasks,
        phase: c.brain.phase().label, needs: c.brain.needs,
        personality: c.profile.personality, relationships: c.brain.relationshipSnapshot().length,
        current: c.brain.currentTask ? c.brain.currentTask.label : null
      })),
      allHaveTasks: npcs.every(c => !c.brain || c.brain.decisions >= 0),
      errors: R.errors
    };
  });
  expect(r.errors).toEqual([]);
  expect(r.brains, 'some NPCs have no brain').toBe(r.npcs);
  expect(r.distinct, 'brains are shared between NPCs').toBe(r.brains);
  expect(r.employeeBrains.length).toBe(10);
  for (const b of r.employeeBrains) {
    expect(b.decisions, b.name + ' never made a decision').toBeGreaterThan(0);
    expect(b.phase, b.name + ' has no schedule phase').toBeTruthy();
    expect(b.personality.focus).toBeGreaterThan(0);
  }
  // Personalities differ: the roster is not one personality with ten labels.
  expect(new Set(r.employeeBrains.map(b => JSON.stringify(b.personality))).size).toBe(10);
  console.log('BRAINS ' + JSON.stringify(r.employeeBrains.map(b => ({ name: b.name, decisions: b.decisions, task: b.current, phase: b.phase }))));
});

test('employees start their shift at their own department workstation', async ({ page }) => {
  test.setTimeout(900000);
  await open(page, 'startup', 'all');
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    const rt = R.runtime;
    R.restage();
    for (let i = 0; i < 26; i++) R.simulate(0.5);
    const out = [];
    for (const ch of rt.list) {
      if (ch.isPlayer || !ch.employee) continue;
      const seat = ch.seat;
      out.push({
        name: ch.profile.name, profession: ch.profile.profession,
        role: ch.role, state: ch.sm ? ch.sm.currentName : null, anim: ch.anim ? ch.anim.current : null,
        seat: seat ? seat.id : null, seatKind: seat ? seat.kind : null,
        onSeat: seat ? +Math.hypot(ch.x - seat.x, ch.z - seat.z).toFixed(2) : null,
        dept: ch.spec.employeeDept || null,
        interaction: ch.interaction ? ch.interaction.kind : null,
        workspace: ch.workplace ? { desk: ch.workplace.desk, plaza: ch.workplace.plaza } : null
      });
    }
    return { out, seats: R.snapshot.seats.filter(s => s.reservedBy || s.occupiedBy).length, errors: R.errors };
  });
  expect(r.errors).toEqual([]);
  expect(r.out.length).toBe(10);
  const seated = r.out.filter(e => e.seat);
  expect(seated.length, 'employees without a seat: ' + JSON.stringify(r.out)).toBeGreaterThanOrEqual(9);
  for (const e of seated) {
    expect(e.state, e.name + ' did not settle at its workstation').toBe('atStation');
    expect(e.anim, e.name + ' is not at the keyboard').toBe('SitType');
    expect(e.interaction, e.name + ' is not engaged at its workstation').toBe('workstation');
    expect(e.onSeat, e.name + ' is ' + e.onSeat + ' m off its seat').toBeLessThan(0.3);
    expect(e.workspace, e.name + ' has no planned workplace').toBeTruthy();
  }
  console.log('WORKSTATIONS ' + JSON.stringify(r.out.map(e => ({ name: e.name, dept: e.dept, seat: e.seat, kind: e.seatKind, state: e.state }))));
});

test('profession-specific autonomous behaviour diverges over a shift', async ({ page }) => {
  test.setTimeout(900000);
  await open(page, 'startup', 'all');
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    const rt = R.runtime;
    R.restage();
    const labels = new Map(), kinds = new Map(), states = new Map(), anims = new Map();
    let leftDesk = 0, consultations = 0;
    for (let i = 0; i < 300; i++) {
      const sim = R.simulate(0.5);
      for (const ch of rt.list) {
        if (ch.isPlayer || !ch.employee) continue;
        const name = ch.profile.name;
        if (ch.intent) { labels.set(name, ch.intent.label); kinds.set(name, ch.intent.kind); }
        if (ch.sm) { if (!states.has(ch.sm.currentName)) states.set(ch.sm.currentName, 0); states.set(ch.sm.currentName, states.get(ch.sm.currentName) + 1); }
        if (ch.anim) { if (!anims.has(ch.anim.current)) anims.set(ch.anim.current, 0); anims.set(ch.anim.current, anims.get(ch.anim.current) + 1); }
        if (['walkTo', 'perform', 'returnHome'].includes(ch.sm && ch.sm.currentName)) leftDesk++;
      }
      if (R.aiEvents) consultations += 0; // read after the loop
    }
    const events = R.aiEvents;
    return {
      labels: [...labels.values()], kinds: [...kinds.values()],
      states: [...states.keys()], anims: [...anims.keys()],
      leftDeskFrames: leftDesk,
      events, performance: R.workforce.employees.map(e => ({ name: e.name, profession: e.profession, decisions: e.brain.decisions, tasks: e.brain.tasksDone, last: e.brain.last, quality: e.brain.performance.quality })),
      errors: R.errors
    };
  });
  expect(r.errors).toEqual([]);
  // Distinct kinds of work, not one generic idle/walk/work loop.
  expect(new Set(r.kinds).size, 'task kinds seen: ' + JSON.stringify(r.kinds)).toBeGreaterThanOrEqual(3);
  expect(new Set(r.labels).size, 'distinct task labels: ' + JSON.stringify(r.labels)).toBeGreaterThanOrEqual(7);
  expect(r.leftDeskFrames, 'nobody ever left the desk').toBeGreaterThan(50);
  expect(r.events.completed, 'no colleague consultation happened').toBeGreaterThan(0);
  const topics = r.events.events.map(e => e.topic).filter(Boolean);
  expect(topics.length).toBeGreaterThan(0);
  expect(topics.some(t => /review|integration|regression|progress|corpus|tolerance|visual|policy|latency/.test(t)), 'topics not professional: ' + JSON.stringify(topics)).toBe(true);
  for (const p of r.performance) expect(p.decisions).toBeGreaterThan(0);
  console.log('SHIFT labels=' + JSON.stringify([...new Set(r.labels)]) + ' kinds=' + JSON.stringify([...new Set(r.kinds)]) + ' states=' + JSON.stringify(r.states) + ' topics=' + JSON.stringify([...new Set(topics)]));
});

test('colleagues are consulted with a real request and a visible answer', async ({ page }) => {
  test.setTimeout(900000);
  await open(page, 'startup', 'all');
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    const rt = R.runtime;
    R.restage();
    let sawVisitor = false, sawHost = false, sawConversation = false, sawListening = false;
    for (let i = 0; i < 340; i++) {
      R.simulate(0.5);
      for (const ch of rt.list) {
        if (ch.isPlayer || !ch.employee) continue;
        if (ch.sm && ch.sm.currentName === 'perform' && ch.interaction === 'conversation') sawVisitor = true;
        if (ch.responding) sawHost = true;
        if (ch.consultRequest) sawListening = true;
      }
    }
    const w = R.workforce;
    return { sawVisitor, sawHost, sawListening, ev: w.interactions, offline: w.offline, planner: w.planner, errors: R.errors };
  });
  expect(r.errors).toEqual([]);
  expect(r.ev.completed, 'no completed consultation').toBeGreaterThan(0);
  for (const e of r.ev.events) {
    expect(e.from).toBeGreaterThan(0);
    expect(e.to).toBeGreaterThan(0);
    expect(e.from).not.toBe(e.to);
    expect(e.topic).toBeTruthy();
  }
  expect(r.sawVisitor || r.sawHost || r.sawListening, 'no consultation state was observed').toBe(true);
  expect(r.offline, 'the workforce should run without a planner').toBe(true);
  console.log('INTERACTIONS ' + JSON.stringify(r.ev.events.slice(0, 6)));
});

test('every identity and a representative department still runs clean with the workforce', async ({ page }) => {
  test.setTimeout(1200000);
  await boot(page, 'low');
  // The full 34-layout sweep runs in layouts.spec. Here the room's four
  // identities and the six Technology R&D groups are enough to prove the
  // workforce does not depend on one layout.
  const list = await page.evaluate(() => {
    const out = window.ONE_ROOM.identities.map(id => ({ identity: id.id, dept: 'all' }));
    const tech = window.ONE_ROOM.identities.find(i => i.id === 'techlab');
    if (tech) for (const d of tech.depts) out.push({ identity: 'techlab', dept: d.id });
    return out;
  });
  const failures = [];
  for (const l of list) {
    const res = await page.evaluate(({ identity, dept }) => {
      const R = window.ONE_ROOM;
      const before = R.errors.length;
      R.switchInstant(identity, dept);
      R.restage();
      const sim = R.simulate(6);
      const w = R.workforce;
      return {
        errors: R.errors.slice(before),
        nav: !!(R.navInfo && R.navInfo.result && R.navInfo.result.success),
        chars: R.snapshot.characters,
        penn: sim.simulation.penetrations,
        employees: w.employeeCount,
        brains: w.brains,
        decisions: w.decisions
      };
    }, l);
    if (!res.nav || res.errors.length || res.penn !== 0 || res.brains !== res.chars - 1) {
      failures.push({ room: l.identity + '/' + l.dept, ...res });
    }
  }
  expect(failures, 'workforce failures: ' + JSON.stringify(failures)).toEqual([]);
});
