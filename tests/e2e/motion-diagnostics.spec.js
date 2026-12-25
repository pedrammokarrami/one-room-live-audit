import { test, expect } from '@playwright/test';
import { boot } from './helpers.js';
import { NpcBrain, mulberry32 } from '../../src/character/ai/brain.js';

test('motion capture records the unclamped raw frame delta', async ({ page }) => {
  await boot(page, 'low');
  const result = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    const started = R.motion.startCapture({ label: 'raw-delta regression' });
    R.runtime.update(0.016, 0.15);
    const trace = R.motion.stopCapture();
    return { started, last: trace.frames[trace.frames.length - 1], report: R.motion.report() };
  });
  expect(result.started.started).toBe(true);
  expect(result.last.rawDtMs).toBe(150);
  expect(result.report.rawFrameMs.max).toBe(150);
});

test('a captured input command replays from its saved room state', async ({ page }) => {
  await boot(page, 'low');
  const result = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    R.restage();
    const started = R.motion.startCapture({ label: 'repeatable player walk' });
    const first = R.simulate(0.75, { input: { f: 1, s: 0, sprint: false, canMove: true, yaw: 0 } });
    const trace = R.motion.stopCapture();
    const expected = first.chars.find(c => c.isPlayer);
    R.teleport(5, 5);
    const replay = R.motion.replay(trace);
    const actual = replay.snapshot && replay.snapshot.chars.find(c => c.isPlayer);
    return { started, replay: replay.ok, expected: expected && [expected.x, expected.z], actual: actual && [actual.x, actual.z], reason: replay.reason };
  });
  expect(result.started.started).toBe(true);
  expect(result.replay, result.reason || 'replay refused').toBe(true);
  expect(result.actual).toEqual(result.expected);
});

test('far-field NPC decision scheduling keeps accumulating simulation time', async ({ page }) => {
  await boot(page, 'low');
  const result = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    const rt = R.runtime;
    const ch = rt.list.find(c => !c.isPlayer && c.sm);
    if (!ch) return null;
    ch.lodDiv = 3; ch.aiAccum = 0; ch.motionStats.aiUpdates = 0;
    R.simulate(3);
    return { updates: ch.motionStats.aiUpdates, debt: ch.aiAccum, time: rt.time };
  });
  expect(result).toBeTruthy();
  expect(result.time).toBeGreaterThanOrEqual(2.9);
  expect(result.updates).toBeGreaterThan(0);
  expect(result.debt).toBeLessThan(0.06);
});

test('desk employees receive registered keyboard and mouse targets', async ({ page }) => {
  await boot(page, 'low');
  const result = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    const rt = R.runtime;
    const seated = rt.list.filter(c => !c.isPlayer && c.seat && c.seat.kind === 'deskTask');
    const withKeyboard = seated.filter(c => c.workstation && c.workstation.keyboard);
    return {
      workstationCount: rt.workstations.length,
      seatedCount: seated.length,
      withKeyboard: withKeyboard.map(c => ({
        id: c.id,
        left: c.workstation.keyboard.left,
        right: c.workstation.keyboard.right,
        mouse: c.workstation.mouse,
        targetOwner: c.workstation.id
      }))
    };
  });
  expect(result.workstationCount).toBeGreaterThan(0);
  expect(result.seatedCount).toBeGreaterThan(0);
  expect(result.withKeyboard.length).toBeGreaterThan(0);
  for (const c of result.withKeyboard) {
    for (const p of [c.left, c.right]) {
      expect(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)).toBe(true);
    }
    expect(c.targetOwner).toMatch(/^workstation-/);
  }
});



test('interrupted work stays incomplete and resumes with the same intent', () => {
  const brain = new NpcBrain({ id: 'test-employee', personality: {} }, { id: 7 }, { seed: 19 });
  const intent = { serial: 4, taskId: 'focus', kind: 'focus', place: 'desk', label: 'Review a prototype' };
  brain.currentTask = intent;
  brain.intent = intent;
  const paused = brain.interruptTask(intent, { time: 12, reason: 'conversation' });
  expect(paused.serial).toBe(intent.serial);
  expect(brain.tasksDone).toBe(0);
  expect(brain.memory).toHaveLength(0);
  const resumed = brain.takeInterruptedTask({ time: 18, resolve: () => true });
  expect(resumed.serial).toBe(intent.serial);
  expect(resumed.resumedAt).toBe(18);
  expect(brain.currentTask.serial).toBe(intent.serial);
});

test('dialogue restores the exact interrupted state-machine progress', async ({ page }) => {
  await boot(page, 'low');
  const result = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    const rt = R.runtime;
    const ch = rt.list.find(c => !c.isPlayer && c.profile && !c.profile.support && c.sm);
    if (!ch) return null;
    const before = {
      state: ch.sm.currentName, time: ch.sm.time,
      intent: ch.intent && ch.intent.serial,
      goal: ch.goal && [ch.goal.x, ch.goal.z], held: ch.hold
    };
    rt.beginDialogue(ch, ch.x + 1, ch.z + 1);
    rt.endDialogue(ch);
    return {
      before,
      after: {
        state: ch.sm.currentName, time: ch.sm.time,
        intent: ch.intent && ch.intent.serial,
        goal: ch.goal && [ch.goal.x, ch.goal.z], held: ch.hold
      }
    };
  });
  expect(result).toBeTruthy();
  expect(result.after).toEqual(result.before);
});

test('the deterministic brain RNG restores from a captured state', () => {
  const rng = mulberry32(123456);
  rng(); rng();
  const saved = rng.getState();
  const expected = rng();
  rng.setState(saved);
  expect(rng()).toBe(expected);
});
