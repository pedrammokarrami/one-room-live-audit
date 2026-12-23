import { test, expect } from '@playwright/test';
import { boot, BOOT_TIMEOUT } from './helpers.js';

/* Mission 07 — ONE ROOM: Unified Autonomous Startup World.

   The real StartupOrg, the real TaskSystem, the real InteractionBus and the
   real WorkSystem run in the room. The local deterministic path is forced by
   stubbing the host proxy's health check as "not configured"; the NVIDIA branch
   is exercised with a proxy stub so no secret or network is required. Nothing
   here is accepted because a label or an animation says so: tasks must have
   deliverables/evidence, the InteractionBus must carry the dialogue, and the
   shared/private data must survive a real page reload. */
test.describe.configure({ mode: 'serial' });

const HEALTH_LOCAL = { ok: true, provider: 'nvidia', configured: false, keySource: 'none', model: null, preferred: [], models: [], limits: { rateLimitPerMin: 30, budget: 200, used: 0, remaining: 200, timeoutMs: 45000, maxAttempts: 3, clientKeyAccepted: true }, calls: 0, failures: 0, lastError: null };
const HEALTH_STUB = { ok: true, provider: 'nvidia', configured: true, keySource: 'env', model: 'test/reasoner', preferred: ['test/reasoner'], models: ['test/reasoner'], limits: { rateLimitPerMin: 30, budget: 200, used: 0, remaining: 200, timeoutMs: 45000, maxAttempts: 3, clientKeyAccepted: true }, calls: 0, failures: 0, lastError: null };
const MODELS_STUB = { ok: true, provider: 'nvidia', configured: true, keySource: 'env', model: 'test/reasoner', selected: 'test/reasoner', models: ['test/reasoner'], preferred: ['test/reasoner'], source: 'nvidia/v1/models', count: 1, latencyMs: 1 };

async function stubLocalProxy(page) {
  await page.route('**/api/ai/health', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(HEALTH_LOCAL) }));
}

async function openWorld(page, opts = {}) {
  if (opts.local !== false) await stubLocalProxy(page);
  await boot(page, 'low');
  await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    R.switchInstant('startupworld', 'all');
    R.startup.reset();
    await R.startup.initAI();
  });
}

test('Mission 07 Startup World: six rooms build clean, one active specialist per room, one shared identity', async ({ page }) => {
  test.setTimeout(900000);
  await openWorld(page);
  const world = await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    const S = R.startup;
    const staff = S.staff();
    const rooms = S.rooms();
    const out = [];
    for (const room of rooms) {
      R.switchInstant('startupworld', room.id);
      await new Promise((r) => setTimeout(r, 600));
      const snap = R.runtime.snapshot();
      out.push({
        room: room.id, dept: R.state.dept, navOk: !!(snap.nav && snap.nav.result && snap.nav.result.success),
        live: S.live().map((c) => c.role), errors: R.errors.length
      });
    }
    return {
      identity: R.state.identity, identities: R.identities.length, allIdentities: R.allIdentities.length,
      staff: staff.map((p) => ({ role: p.id, name: p.name, room: p.roomId, model: p.model, voice: p.voice, prompt: !!p.systemPrompt, title: p.title })),
      rooms: rooms.map((r) => ({ id: r.id, name: r.name, leads: r.leads.map((l) => l.role), builder: r.builder })),
      out, errors: R.errors
    };
  });
  expect(world.errors).toEqual([]);
  expect(world.identity).toBe('startupworld');
  expect(world.identities, 'the original four identities stay the public list').toBe(4);
  expect(world.allIdentities).toBe(5);
  expect(world.staff.length).toBe(9);
  expect(world.rooms.map((r) => r.id)).toEqual(['ceo', 'rnd', 'product', 'marketing', 'finance', 'support']);
  expect(new Set(world.staff.map((s) => s.model)).size, 'every specialist uses a different Rocketbox model').toBe(9);
  expect(new Set(world.staff.map((s) => s.name)).size).toBe(9);
  expect(new Set(world.staff.map((s) => `${s.voice.pitch}|${s.voice.rate}|${s.voice.style}`)).size, 'every specialist has an independent voice profile').toBe(9);
  for (const s of world.staff) {
    expect(s.prompt, s.role + ' dedicated system prompt').toBe(true);
    expect(s.title, s.role + ' role title').toBeTruthy();
    expect(s.voice.style, s.role + ' voice style').toBeTruthy();
  }
  for (const r of world.out) {
    expect(r.errors, r.room + ' runtime errors').toBe(0);
    expect(r.dept).toBe(r.room);
    expect(r.navOk, r.room + ' navigation mesh').toBe(true);
    expect(r.live.length, r.room + ' must have at least one active specialist').toBeGreaterThan(0);
    const expected = world.rooms.find((x) => x.id === r.room);
    for (const lead of expected.leads) expect(r.live, r.room + ' missing ' + lead).toContain(lead);
  }
  console.log('M07 WORLD ' + JSON.stringify({ rooms: world.rooms.map((r) => ({ id: r.id, leads: r.leads })), staff: world.staff.map((s) => ({ role: s.role, model: s.model })), layouts: world.out }));
});

test('Mission 07 Startup World: independent private memory, role-scoped shared knowledge and no cross-NPC confusion', async ({ page }) => {
  test.setTimeout(900000);
  await openWorld(page);
  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    const S = R.startup;
    const noor1 = await S.chat('ai-researcher', 'My name is Saman and I like compact dashboards.');
    const camila1 = await S.chat('marketing-lead', 'What do you remember about me?');
    const noor2 = await S.chat('ai-researcher', 'What do you remember about me?');
    const noorMem = S.memoryOf('ai-researcher');
    const camilaMem = S.memoryOf('marketing-lead');
    const financeMem = S.memoryOf('finance-lead');
    // Shared company state is read through a role-scoped slice.
    const marketingCtx = S.contextFor('marketing-lead');
    const financeCtx = S.contextFor('finance-lead');
    const noorCtx = S.contextFor('ai-researcher');
    const ceoCtx = S.contextFor('ceo');
    return {
      noor1: noor1.text, camila1: camila1.text, noor2: noor2.text,
      camilaFacts: camilaMem.facts.length, noorFacts: noorMem.facts.map((f) => f.text), financeFacts: financeMem.facts.length,
      allowed: {
        ceo: S.allowedSections('ceo'), marketing: S.allowedSections('marketing-lead'),
        finance: S.allowedSections('finance-lead'), rnd: S.allowedSections('ai-researcher'), cs: S.allowedSections('customer-success-lead')
      },
      slices: {
        marketingHasBudget: 'budget' in marketingCtx, financeHasBudget: 'budget' in financeCtx,
        rndHasCustomers: 'customers' in noorCtx, ceoHasBudget: 'budget' in ceoCtx,
        allSeeVision: [ceoCtx, marketingCtx, financeCtx, noorCtx].every((c) => typeof c.vision === 'string' && c.vision.length > 10)
      },
      components: ['company', 'vision', 'mission', 'businessPlan', 'products', 'customers', 'market', 'budget', 'resources', 'priorities', 'decisions', 'documents'].map((k) => ({ key: k, present: k in S.snapshot() })),
      errors: R.errors
    };
  });
  expect(r.errors).toEqual([]);
  expect(r.noorFacts.some((x) => /Saman/.test(x))).toBe(true);
  expect(r.camilaFacts, 'the marketing lead must not inherit Noor\'s private facts').toBe(0);
  expect(r.financeFacts).toBe(0);
  expect(r.camila1).not.toContain('Saman');
  expect(r.camila1).not.toMatch(/about me/i);
  expect(r.noor2).toContain('Saman');
  expect(r.noor1).toMatch(/private memory/i);
  // Role-scoped shared access: CEO sees budget and customers, Marketing no budget, R&D no customers.
  expect(r.allowed.ceo).toEqual(expect.arrayContaining(['budget', 'customers', 'market', 'products', 'decisions', 'documents']));
  expect(r.allowed.marketing).toContain('market');
  expect(r.allowed.marketing).not.toContain('budget');
  expect(r.allowed.finance).toContain('budget');
  expect(r.allowed.rnd).not.toContain('customers');
  expect(r.allowed.cs).not.toContain('market');
  expect(r.slices).toEqual({ marketingHasBudget: false, financeHasBudget: true, rndHasCustomers: false, ceoHasBudget: true, allSeeVision: true });
  for (const c of r.components) expect(c.present, 'shared company context missing ' + c.key).toBe(true);
});

test('Mission 07 Startup World: real NPC-to-NPC dialogue in the R&D room raises an InteractionBus consultation and private notes', async ({ page }) => {
  test.setTimeout(900000);
  await openWorld(page);
  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    const S = R.startup;
    R.switchInstant('startupworld', 'rnd');
    await new Promise((x) => setTimeout(x, 700));
    const live = S.live().map((c) => c.role);
    const conv = await S.dialogue('ai-researcher', 'software-engineer', 'Feasibility of the paid-pilot onboarding concierge', { context: 'Mission 07 acceptance' });
    const ev = R.aiEvents;
    const hist = R.work.history({ limit: 120 });
    const noorMem = S.memoryOf('ai-researcher');
    const mateoMem = S.memoryOf('software-engineer');
    const camilaMem = S.memoryOf('marketing-lead');
    return {
      live, conv: conv && { id: conv.id, roles: conv.roles, names: conv.names, inRoom: conv.inRoom, eventId: conv.eventId, eventStatus: conv.eventStatus, source: conv.source, lines: conv.lines.map((l) => ({ role: l.role, name: l.name, len: l.text.length })) },
      event: ev.events.find((e) => e.id === (conv && conv.eventId)) || null,
      open: ev.open, completed: ev.completed,
      consulted: hist.filter((h) => h.action === 'consulted' && h.employee === 'ai-researcher'),
      noorNotes: noorMem.notes, mateoNotes: mateoMem.notes, camilaNotes: camilaMem.notes,
      conversations: S.conversationsFor('ai-researcher').map((c) => c.id),
      errors: R.errors
    };
  });
  expect(r.errors).toEqual([]);
  expect(r.live).toEqual(expect.arrayContaining(['ai-researcher', 'software-engineer']));
  expect(r.conv).toBeTruthy();
  expect(r.conv.roles).toEqual(['ai-researcher', 'software-engineer']);
  expect(r.conv.names).toEqual(['Dr. Noor Haddad', 'Mateo Rivas']);
  expect(r.conv.lines.length).toBe(4);
  expect(r.conv.lines.map((l) => l.role)).toEqual(['ai-researcher', 'software-engineer', 'ai-researcher', 'software-engineer']);
  for (const l of r.conv.lines) expect(l.len, 'each dialogue line must carry real text').toBeGreaterThan(20);
  expect(r.conv.inRoom).toBe(true);
  expect(r.conv.eventStatus).toBe('resolved');
  expect(r.event, 'InteractionBus event for the dialogue').toBeTruthy();
  expect(r.event.fromProfile).toBe('ai-researcher');
  expect(r.event.toProfile).toBe('software-engineer');
  expect(r.event.outcome).toBe('resolved');
  expect(r.open).toBe(0);
  expect(r.completed).toBeGreaterThanOrEqual(1);
  expect(r.consulted.length).toBeGreaterThanOrEqual(1);
  expect(r.noorNotes.some((n) => /Conversation CV-/.test(n))).toBe(true);
  expect(r.mateoNotes.some((n) => /Conversation CV-/.test(n))).toBe(true);
  expect(r.camilaNotes.some((n) => /Conversation CV-/.test(n))).toBe(false);
  expect(r.conversations).toContain(r.conv.id);
});

test('Mission 07 Startup World: CEO → PM → Marketing/R&D/Finance/CS product decision flow is task/evidence based and ends with a CEO report', async ({ page }) => {
  test.setTimeout(900000);
  await openWorld(page);
  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    const S = R.startup;
    const res = await S.runProductDecision('Launch an AI onboarding concierge for paid pilots', { fast: true });
    const snap = S.snapshot();
    const hist = R.work.history({ limit: 250 });
    const ceo = await S.chat('ceo', 'Give me the company status report');
    const byId = Object.fromEntries(snap.tasks.recent.map((t) => [t.id, t]));
    return {
      ok: res.ok, error: res.error || null,
      workflow: snap.workflow && { id: snap.workflow.id, status: snap.workflow.status, completedSteps: snap.workflow.completedSteps, pendingSteps: snap.workflow.pendingSteps, dialogues: snap.workflow.dialogues.length, reportId: snap.workflow.reportId },
      tasks: { total: snap.tasks.total, completed: snap.tasks.completed, open: snap.tasks.open, deliverables: snap.tasks.deliverables, evidence: snap.tasks.evidence, recent: snap.tasks.recent },
      byId,
      transfers: hist.filter((h) => h.action === 'transferred').map((h) => ({ detail: h.detail, employee: h.employee, taskId: h.taskId })),
      conversations: snap.conversations.map((c) => ({ id: c.id, topic: c.topic, roles: c.roles, inRoom: c.inRoom })),
      report: snap.latestReport && { id: snap.latestReport.id, kind: snap.latestReport.kind, source: snap.latestReport.source, text: snap.latestReport.text, len: snap.latestReport.text.length },
      decisions: snap.decisions.length, documents: snap.documents.length, knowledge: snap.knowledge.count,
      share: { decisions: snap.decisions.map((d) => d.title), documents: snap.documents.map((d) => d.title) },
      ceo: { ok: ceo.ok, source: ceo.source, len: ceo.text.length, text: ceo.text },
      errors: R.errors
    };
  });
  expect(r.errors).toEqual([]);
  expect(r.ok).toBe(true);
  expect(r.workflow.id).toBe('WF-1');
  expect(r.workflow.status).toBe('completed');
  expect(r.workflow.pendingSteps).toEqual([]);
  for (const step of ['brief', 'plan', 'research', 'spec', 'feasibility', 'development', 'finance', 'cs', 'report']) {
    expect(r.workflow.completedSteps, 'workflow step ' + step).toContain(step);
  }
  expect(r.workflow.dialogues).toBe(7);
  expect(r.tasks.total).toBe(7);
  expect(r.tasks.completed).toBe(7);
  expect(r.tasks.open).toBe(0);
  expect(r.tasks.deliverables).toBeGreaterThanOrEqual(7);
  expect(r.tasks.evidence).toBeGreaterThanOrEqual(7);
  const expected = { 'T-1': 'project-manager', 'T-2': 'marketing-lead', 'T-3': 'project-manager', 'T-4': 'ai-researcher', 'T-5': 'software-engineer', 'T-6': 'finance-lead', 'T-7': 'customer-success-lead' };
  for (const [id, role] of Object.entries(expected)) {
    const t = r.byId[id];
    expect(t, 'missing task ' + id).toBeTruthy();
    expect(t.status).toBe('completed');
    expect(t.assignee).toBe(role);
    expect(t.evidence, id + ' evidence').toBeGreaterThan(0);
    expect(t.deliverables, id + ' deliverables').toBeGreaterThan(0);
    if (id !== 'T-1') expect(t.parent).toBe('T-1');
  }
  // The PM really transferred the owning subtasks to the other departments.
  expect(r.transfers.length).toBeGreaterThanOrEqual(5);
  for (const to of ['marketing-lead', 'ai-researcher', 'software-engineer', 'finance-lead', 'customer-success-lead']) {
    expect(r.transfers.some((t) => t.employee === 'project-manager' && t.detail.includes('project-manager -> ' + to)), 'missing transfer to ' + to).toBe(true);
  }
  expect(r.conversations.length).toBe(7);
  for (const c of r.conversations) expect(c.roles.length).toBe(2);
  expect(r.report).toBeTruthy();
  expect(r.report.kind).toBe('product-decision');
  expect(r.report.len).toBeGreaterThan(1200);
  expect(r.report.text).toMatch(/PRODUCT DECISION REPORT/);
  expect(r.decisions).toBeGreaterThanOrEqual(3);
  expect(r.documents).toBeGreaterThanOrEqual(5);
  expect(r.knowledge).toBeGreaterThanOrEqual(1);
  // CEO status report answers from the real shared state and names all six rooms.
  expect(r.ceo.ok).toBe(true);
  expect(r.ceo.text).toMatch(/COMPANY STATUS REPORT/);
  for (const roomName of ['CEO & Strategy Office', 'AI & Software R&D Lab', 'Product & Design Studio', 'Marketing & Growth Studio', 'Finance & Business Office', 'Customer Success Center']) {
    expect(r.ceo.text, 'CEO report missing ' + roomName).toContain(roomName);
  }
  expect(r.ceo.text).toMatch(/7 tasks total|7 completed/);
  console.log('M07 WORKFLOW ' + JSON.stringify({ workflow: r.workflow.id, tasks: r.tasks.total, transfers: r.transfers.length, dialogues: r.workflow.dialogues, report: r.report.id, ceoReportLen: r.ceo.len }));
});

test('Mission 07 Startup World: shared tasks, workflow, reports and each NPC private memory survive a real page reload', async ({ page }) => {
  test.setTimeout(900000);
  await openWorld(page);
  await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    const S = R.startup;
    await S.runProductDecision('Ship a guided onboarding workflow for design partners', { fast: true });
    await S.chat('ai-researcher', 'My name is Saman and I like rigorous evaluation.');
    await S.chat('finance-lead', 'Remember that the pilot budget cap is 60k.');
  });
  await page.reload();
  await page.waitForFunction(() => window.ONE_ROOM && window.ONE_ROOM.state.ready && window.ONE_ROOM.runtime && window.ONE_ROOM.runtime.ready, null, { timeout: BOOT_TIMEOUT });
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    const S = R.startup;
    const snap = S.snapshot();
    return {
      tasks: snap.tasks.total, completed: snap.tasks.completed, open: snap.tasks.open,
      wf: snap.workflow && { id: snap.workflow.id, status: snap.workflow.status, dialogues: snap.workflow.dialogues.length },
      reports: snap.reports.length, latestReport: snap.latestReport && { id: snap.latestReport.id, len: snap.latestReport.text.length },
      conversations: snap.conversations.length, decisions: snap.decisions.length, documents: snap.documents.length, knowledge: snap.knowledge.count,
      noor: S.memoryOf('ai-researcher').facts.map((f) => f.text),
      finance: S.memoryOf('finance-lead').facts.map((f) => f.text),
      marketing: S.memoryOf('marketing-lead').facts,
      errors: R.errors
    };
  });
  expect(r.errors).toEqual([]);
  expect(r.tasks).toBe(7);
  expect(r.completed).toBe(7);
  expect(r.open).toBe(0);
  expect(r.wf).toEqual({ id: 'WF-1', status: 'completed', dialogues: 7 });
  expect(r.reports).toBeGreaterThanOrEqual(1);
  expect(r.latestReport.len).toBeGreaterThan(1200);
  expect(r.conversations).toBe(7);
  expect(r.decisions).toBeGreaterThanOrEqual(3);
  expect(r.documents).toBeGreaterThanOrEqual(5);
  expect(r.knowledge).toBeGreaterThanOrEqual(1);
  expect(r.noor.some((x) => /Saman/.test(x))).toBe(true);
  expect(r.finance.some((x) => /60k/.test(x))).toBe(true);
  expect(r.marketing, 'marketing memory must stay empty after reload').toEqual([]);
});

test('Mission 07 Startup World: HQ surface works end to end (Team, Chat, task form) and the room pill/panel never collides', async ({ page }) => {
  test.setTimeout(900000);
  await openWorld(page);
  await page.evaluate(() => window.ONE_ROOM.startup.openHQ());
  await expect(page.locator('#swPanel')).toBeVisible();
  await expect(page.locator('.sw-room-chip')).toHaveCount(6);
  await expect(page.locator('[data-sw-tab]')).toHaveCount(4);
  await expect(page.locator('#swAi')).toContainText('Local deterministic mode');
  // Team tab lists all nine independent specialists with their own voice and memory.
  await page.locator('[data-sw-tab="team"]').click();
  await expect(page.locator('.sw-team-card')).toHaveCount(9);
  // Talk to the marketing lead through the real chat form.
  await page.locator('[data-sw-action="chat"][data-role="marketing-lead"]').click();
  await expect(page.locator('#swChatInput')).toBeVisible();
  await page.locator('#swChatInput').fill('My name is Saman and I like concise launch briefs');
  await page.locator('form[data-sw-form="chat"] button[type="submit"]').click();
  await expect(page.locator('#swChatLog')).toContainText('private memory', { timeout: 15000 });
  const facts = await page.evaluate(() => window.ONE_ROOM.startup.memoryOf('marketing-lead').facts.map((f) => f.text));
  expect(facts.some((x) => /Saman/.test(x))).toBe(true);
  // Assign a real task through the Work form and see the result.
  await page.locator('[data-sw-tab="work"]').click();
  await page.locator('#swTaskRole').selectOption('finance-lead');
  await page.locator('#swTaskTitle').fill('Validate pilot cloud budget');
  await page.locator('#swTaskBrief').fill('Check the pilot run-rate against the 150k envelope');
  await page.locator('form[data-sw-form="task"] button[type="submit"]').click();
  await expect(page.locator('#swTaskResult')).toContainText('Omid Karimi', { timeout: 15000 });
  await expect(page.locator('#swTaskResult')).toContainText('completed');
  const after = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    const snap = R.startup.snapshot();
    const chips = Array.from(document.querySelectorAll('.sw-room-chip')).map((el) => { const r = el.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; });
    const pills = Array.from(document.querySelectorAll('.sw-pill')).slice(0, 3).map((el) => { const r = el.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), position: getComputedStyle(el).position }; });
    return { tasks: snap.tasks.total, completed: snap.tasks.completed, chips, pills, errors: R.errors };
  });
  expect(after.errors).toEqual([]);
  expect(after.tasks).toBe(1);
  expect(after.completed).toBe(1);
  for (const c of after.chips) { expect(c.w).toBeGreaterThan(30); expect(c.h).toBeGreaterThan(18); }
  for (const p of after.pills) { expect(p.position, 'status pills must stay in flow').not.toBe('absolute'); }
  console.log('M07 UI ' + JSON.stringify({ tasks: after.tasks, facts: facts.length, chips: after.chips }));
});

test('Mission 07 Startup World: NVIDIA branch uses the existing /api/ai proxy for chat and cross-NPC dialogue when configured', async ({ page }) => {
  test.setTimeout(900000);
  const log = [];
  await page.route('**/api/ai/**', async (route) => {
    const req = route.request(); const url = req.url();
    if (url.endsWith('/api/ai/health')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(HEALTH_STUB) });
    if (url.endsWith('/api/ai/models')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MODELS_STUB) });
    if (!url.endsWith('/api/ai/chat')) return route.continue();
    const body = req.postDataJSON();
    const system = body.messages && body.messages[0] ? String(body.messages[0].content) : '';
    const user = body.messages && body.messages[1] ? String(body.messages[1].content) : '';
    log.push({ system: system.slice(0, 140), user: user.slice(0, 160) });
    let content;
    if (/realistic professional exchange/i.test(system)) {
      content = JSON.stringify({ lines: [
        { speaker: 'A', text: 'NVIDIA stub Noor asks Mateo for the feasibility risks of the onboarding concierge.' },
        { speaker: 'B', text: 'NVIDIA stub Mateo proposes reusing the task graph and adds a two-week evaluation gate.' },
        { speaker: 'A', text: 'NVIDIA stub Noor asks for the measurable acceptance criteria before the pilot.' },
        { speaker: 'B', text: 'NVIDIA stub Mateo commits to a development plan with milestones and tests.' }
      ] });
    } else if (/You are Dr\. Noor Haddad/.test(system)) {
      content = 'NVIDIA stub reply from Dr. Noor Haddad: I would validate the evaluation gate before the pilot.';
    } else if (/Write the CEO company status report/i.test(user) || /chief executive/i.test(system)) {
      content = 'NVIDIA stub CEO report: seven shared tasks are complete across all six rooms.';
    } else {
      content = 'NVIDIA stub stage deliverable.';
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, provider: 'nvidia', model: 'test/reasoner', requestedModel: null, keySource: 'env', content, toolCalls: [], finishReason: 'stop', usage: { prompt_tokens: 20, completion_tokens: 30, total_tokens: 50 }, latencyMs: 2, attempts: 1, degraded: [] }) });
  });
  await boot(page, 'low');
  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    const S = R.startup;
    R.switchInstant('startupworld', 'rnd');
    S.reset();
    const ai = await S.connectAi('test-key');
    const chat = await S.chat('ai-researcher', 'What is your technical view on the onboarding concierge?');
    const conv = await S.dialogue('ai-researcher', 'software-engineer', 'Feasibility of the onboarding concierge');
    const report = await S.companyReport({ requestedBy: 'visitor' });
    return {
      ai: { configured: ai.configured, mode: ai.mode, label: ai.label, model: ai.model, calls: ai.calls },
      chat: { ok: chat.ok, source: chat.source, model: chat.model, text: chat.text },
      conv: conv && { source: conv.source, model: conv.model, lines: conv.lines.map((l) => l.role + ':' + l.text.slice(0, 40)) },
      report: { source: report.source, model: report.model, text: report.text.slice(0, 80) },
      errors: R.errors
    };
  });
  expect(r.errors).toEqual([]);
  expect(r.ai.configured).toBe(true);
  expect(r.ai.mode).toBe('nvidia');
  expect(r.ai.model).toBe('test/reasoner');
  expect(r.chat.ok).toBe(true);
  expect(r.chat.source).toBe('nvidia');
  expect(r.chat.text).toContain('NVIDIA stub reply from Dr. Noor Haddad');
  expect(r.conv.source).toBe('nvidia');
  expect(r.conv.lines.length).toBe(4);
  expect(r.conv.lines[0]).toContain('NVIDIA stub Noor');
  expect(r.report.source).toBe('nvidia');
  expect(r.report.text).toContain('NVIDIA stub CEO report');
  expect(log.length).toBeGreaterThanOrEqual(3);
  expect(log.some((l) => /You are Dr\. Noor Haddad/.test(l.system)), 'per-NPC system prompt must reach the provider').toBe(true);
  expect(log.some((l) => /feasibility|onboarding concierge/i.test(l.user))).toBe(true);
});
