import { test, expect } from '@playwright/test';
import { boot } from './helpers.js';

/* Mission 07 follow-up — dedicated section cast + game-style in-room dialogue.

   1. Startup World rooms contain exactly the employees of that room (no
      generic supporting cast), and the overview shows all nine specialists.
   2. Clicking/tapping a person moves the camera in front of them, turns them
      to face the visitor, opens a game-style dialogue surface with typewriter
      replies, quick choices, free text, voice toggle, private memory and a
      clean return to the room. Every employee profile can hold a two-way
      conversation (NVIDIA when configured, local specialist otherwise). */
test.describe.configure({ mode: 'serial' });

const HEALTH_LOCAL = { ok: true, provider: 'nvidia', configured: false, keySource: 'none', model: null, preferred: [], models: [], limits: { rateLimitPerMin: 30, budget: 200, used: 0, remaining: 200, timeoutMs: 45000, maxAttempts: 3, clientKeyAccepted: true }, calls: 0, failures: 0, lastError: null };
const ROOM_STAFF = {
  ceo: ['ceo'],
  rnd: ['ai-researcher', 'software-engineer'],
  product: ['project-manager', 'ux-designer', '3d-artist'],
  marketing: ['marketing-lead'],
  finance: ['finance-lead'],
  support: ['customer-success-lead']
};
const ALL_STAFF = ['ceo', 'ai-researcher', 'software-engineer', 'project-manager', 'ux-designer', '3d-artist', 'marketing-lead', 'finance-lead', 'customer-success-lead'];

async function openWorld(page) {
  await page.route('**/api/ai/health', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(HEALTH_LOCAL) }));
  await boot(page, 'low');
  await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    R.switchInstant('startupworld', 'rnd');
    R.startup.reset();
    await R.startup.initAI();
  });
}

test('Dedicated section cast: each Startup World room has exactly its own employees and overview has all nine', async ({ page }) => {
  test.setTimeout(900000);
  await openWorld(page);
  const r = await page.evaluate(async (ALL_STAFF) => {
    const R = window.ONE_ROOM;
    const out = {};
    for (const room of ['ceo', 'rnd', 'product', 'marketing', 'finance', 'support', 'all']) {
      R.switchInstant('startupworld', room);
      await new Promise((res) => setTimeout(res, 700));
      const snap = R.runtime.snapshot();
      const people = snap.chars.filter((c) => !c.isPlayer);
      out[room] = {
        count: people.length,
        profiles: people.map((c) => c.profile && c.profile.id),
        employees: people.map((c) => c.employee),
        support: people.map((c) => !!(c.profile && c.profile.support)),
        formats: [...new Set(people.map((c) => c.castFormat))],
        finite: people.every((c) => [c.x, c.z, c.yaw].every(Number.isFinite)),
        navOk: !!(snap.nav && snap.nav.result && snap.nav.result.success),
        errors: R.errors.length
      };
    }
    // Every startup specialist can open a conversation (API path, all profiles).
    R.switchInstant('startupworld', 'all');
    await new Promise((res) => setTimeout(res, 700));
    const talkable = {};
    for (const role of ALL_STAFF) {
      const profile = R.runtime.list.find((c) => !c.isPlayer && c.profile && c.profile.id === role);
      const ok = profile ? R.talkTo(role) : false;
      talkable[role] = { ok, active: R.dialogue.active, name: R.dialogue.name, room: R.dialogue.room };
      if (R.dialogue.active) R.endDialogue();
    }
    return { out, talkable, errors: R.errors };
  }, ALL_STAFF);
  expect(r.errors).toEqual([]);
  for (const [room, expected] of Object.entries(ROOM_STAFF)) {
    const got = r.out[room];
    expect(got.count, room + ' NPC count').toBe(expected.length);
    expect(got.profiles.slice().sort(), room + ' dedicated profiles').toEqual(expected.slice().sort());
    expect(got.employees.every(Boolean), room + ' all dedicated employees').toBe(true);
    expect(got.support.every((x) => x === false), room + ' no generic support profiles').toBe(true);
    expect(got.formats).toEqual(['metahuman-glb']);
    expect(got.finite, room + ' finite transforms').toBe(true);
    expect(got.navOk, room + ' navmesh').toBe(true);
    expect(got.errors, room + ' errors').toBe(0);
  }
  expect(r.out.all.count).toBe(9);
  expect(r.out.all.profiles.slice().sort()).toEqual(ALL_STAFF.slice().sort());
  expect(r.out.all.support.every((x) => x === false)).toBe(true);
  for (const role of ALL_STAFF) {
    expect(r.talkable[role].ok, role + ' talkable').toBe(true);
    expect(r.talkable[role].active, role + ' dialogue active').toBe(true);
    expect(r.talkable[role].room).toBeTruthy();
  }
  console.log('DEDICATED CAST ' + JSON.stringify({ counts: Object.fromEntries(Object.entries(r.out).map(([k, v]) => [k, v.count])) }));
});

test('Game dialogue: tapping an NPC moves the camera in front, turns the NPC to the visitor, and supports two-way Q&A then closes cleanly', async ({ page }) => {
  test.setTimeout(900000);
  await openWorld(page);
  // Bring the seated Software Engineer into view and get his screen hit box.
  const bounds = await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    R.switchInstant('startupworld', 'rnd');
    await new Promise((res) => setTimeout(res, 1200));
    R.startup.closeHQ();
    let ch = R.runtime.list.find((c) => !c.isPlayer && c.profile && c.profile.id === 'software-engineer');
    for (let i = 0; i < 16 && ch && !(ch.seat && /atStation|sitDown|seated|observe/.test(ch.sm ? ch.sm.currentName : '')); i++) await new Promise((res) => setTimeout(res, 300));
    if (!ch) return null;
    R.teleport(ch.x + 1.4, ch.z + 1.2);
    R.look(Math.atan2(1.4, 1.2) + 0.35, 0.25, 4.2);
    await new Promise((res) => setTimeout(res, 900));
    let b = R.npcScreenBounds('software-engineer');
    if (!b || b.x < 20 || b.x > 370 || b.y < 70 || b.y > 640) {
      R.teleport(ch.x + 1.1, ch.z + 1.0);
      R.look(Math.atan2(1.1, 1.0), 0.3, 3.6);
      await new Promise((res) => setTimeout(res, 700));
      b = R.npcScreenBounds('software-engineer');
    }
    return b;
  });
  expect(bounds, 'NPC must be on screen for the tap test').toBeTruthy();
  expect(bounds.x).toBeGreaterThan(5); expect(bounds.x).toBeLessThan(388);
  expect(bounds.y).toBeGreaterThan(60); expect(bounds.y).toBeLessThan(700);

  await page.mouse.click(bounds.x, bounds.y);
  await expect(page.locator('#npcDialogue')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#dlgName')).toHaveText('Mateo Rivas');
  await expect(page.locator('#dlgLog')).toContainText('Staff Software Engineer');
  await expect(page.locator('#dlgLog')).toContainText('AI & Software R&D Lab');
  await page.waitForTimeout(1400);
  // The HUD fades out over a 1 s transition; on a software-rendered CI frame
  // that transition can still be a few percent from zero when the wait ends.
  await expect.poll(async () => Number(await page.evaluate(() => getComputedStyle(document.querySelector('.hud')).opacity)), { timeout: 15000 }).toBeLessThan(0.01);

  const view = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    const d = R.dialogue;
    const tgt = Math.atan2(-(d.camera.x - d.npc.x), -(d.camera.z - d.npc.z)) + Math.PI;
    let diff = Math.abs(d.npc.facing - tgt);
    while (diff > Math.PI) diff = Math.abs(diff - 2 * Math.PI);
    const dist = Math.hypot(d.camera.x - d.npc.x, d.camera.z - d.npc.z);
    return {
      active: d.active, camMode: d.camMode, name: d.name, role: d.role, room: d.room, dist: +dist.toFixed(2), facingDiff: +diff.toFixed(2), anim: d.npc.anim, npcState: d.npc.z !== undefined,
      bodyClass: document.body.className, hudOpacity: getComputedStyle(document.querySelector('.hud')).opacity,
      panelDisplay: getComputedStyle(document.getElementById('npcDialogue')).display, errors: R.errors
    };
  });
  expect(view.errors).toEqual([]);
  expect(view.active).toBe(true);
  expect(view.camMode).toBe('dialogue');
  expect(view.name).toBe('Mateo Rivas');
  expect(view.role).toBe('software-engineer');
  expect(view.room).toBe('AI & Software R&D Lab');
  expect(view.dist).toBeGreaterThan(1.1);
  expect(view.dist).toBeLessThan(2.6);
  expect(view.facingDiff, 'NPC turns to face the visitor/camera').toBeLessThan(0.35);
  expect(['SitType', 'SitIdle', 'SitIdleTable']).toContain(view.anim);
  expect(view.bodyClass).toContain('is-dialogue');
  expect(view.hudOpacity).toBe('0');
  expect(view.panelDisplay).toBe('flex');

  // Free-form two-way Q&A through the dialogue input.
  await page.locator('#dlgInput').fill('What are you working on?');
  await page.locator('#dlgForm button[type="submit"]').click();
  await expect(page.locator('#dlgLog')).toContainText('What are you working on?', { timeout: 10000 });
  await expect(page.locator('#dlgLog .dlg-bubble.npc')).toHaveCount(2, { timeout: 15000 });
  await expect(page.locator('#dlgLog')).not.toContainText('Thinking');
  // Private memory works inside the dialogue and stays with this NPC.
  await page.locator('#dlgInput').fill('My name is Saman and I like concise architecture');
  await page.locator('#dlgForm button[type="submit"]').click();
  await expect(page.locator('#dlgLog')).toContainText('private memory', { timeout: 15000 });
  await page.locator('#dlgInput').fill('What do you remember about me?');
  await page.locator('#dlgForm button[type="submit"]').click();
  await expect(page.locator('#dlgLog')).toContainText('Saman', { timeout: 15000 });
  const mem = await page.evaluate(() => window.ONE_ROOM.startup.memoryOf('software-engineer').facts.map((f) => f.text));
  expect(mem.some((x) => /Saman/.test(x))).toBe(true);
  expect(mem.some((x) => /concise architecture/.test(x))).toBe(true);

  // Quick choice and voice toggle are live controls.
  const quickCount = await page.locator('#dlgQuick button').count();
  expect(quickCount).toBeGreaterThan(0);
  const voice = page.locator('#dlgVoice');
  await expect(voice).toHaveAttribute('aria-pressed', 'true');
  await voice.click();
  await expect(voice).toHaveAttribute('aria-pressed', 'false');
  await voice.click();
  await expect(voice).toHaveAttribute('aria-pressed', 'true');

  // End conversation: camera returns to orbit, HUD returns, behaviour resumes.
  await page.locator('#dlgClose').click();
  await expect(page.locator('#npcDialogue')).toBeHidden();
  // The HUD fades back over a 1 s transition; on a software-rendered CI frame
  // that transition can still be at its first sample when the click resolves.
  await expect.poll(async () => Number(await page.evaluate(() => getComputedStyle(document.querySelector('.hud')).opacity)), { timeout: 15000 }).toBeGreaterThan(0.5);
  const closed = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    return {
      dialogue: R.dialogue, state: R.state, bodyClass: document.body.className,
      hudOpacity: getComputedStyle(document.querySelector('.hud')).opacity,
      ch: (() => { const c = R.runtime.list.find((x) => !x.isPlayer && x.profile && x.profile.id === 'software-engineer'); return c ? { dialogueActive: !!c.dialogueActive, state: c.sm ? c.sm.currentName : null } : null; })(),
      errors: R.errors
    };
  });
  expect(closed.errors).toEqual([]);
  expect(closed.dialogue.active).toBe(false);
  expect(closed.dialogue.camMode).toBe('orbit');
  expect(closed.state.camMode).toBe('orbit');
  expect(closed.bodyClass).not.toContain('is-dialogue');
  expect(Number(closed.hudOpacity)).toBeGreaterThan(0.5);
  expect(closed.ch && closed.ch.dialogueActive).toBe(false);
  console.log('GAME DIALOGUE ' + JSON.stringify({ dist: view.dist, facingDiff: view.facingDiff, facts: mem.length }));
});

test('Game dialogue: any employee in the original ONE ROOM identities is also talkable with a local persona reply', async ({ page }) => {
  test.setTimeout(900000);
  await openWorld(page);
  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    await new Promise((res) => setTimeout(res, 900));
    const other = R.runtime.list.find((c) => !c.isPlayer && c.profile && !['ceo', 'project-manager', 'ux-designer', '3d-artist', 'ai-researcher', 'software-engineer'].includes(c.profile.id));
    if (!other) return { error: 'no other employee' };
    const ok = R.talkTo(other.profile.id);
    await new Promise((res) => setTimeout(res, 500));
    const input = document.getElementById('dlgInput');
    const form = document.getElementById('dlgForm');
    input.value = 'Who are you?';
    form.requestSubmit();
    await new Promise((res) => setTimeout(res, 900));
    const log = document.getElementById('dlgLog').innerText;
    const d = R.dialogue;
    R.endDialogue();
    return { ok, name: d.name, title: d.title, role: d.role, log: log.slice(0, 500), errors: R.errors };
  });
  expect(r.errors).toEqual([]);
  expect(r.ok).toBe(true);
  expect(r.name).toBeTruthy();
  expect(r.role).toBeNull();
  expect(r.log).toContain('Who are you?');
  expect(r.log).toContain(r.name.split(' ')[0]);
  expect(r.log).toContain(r.title);
});
