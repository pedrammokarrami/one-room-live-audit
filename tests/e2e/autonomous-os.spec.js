import { test, expect } from '@playwright/test';
import { boot } from './helpers.js';

/* Autonomous Startup OS (Global Startup Command Center) — deterministic
   lifecycle, finance, evidence, Thinking Room, meetings, governance and the
   Petros AI gateway (OpenAI-compatible https://aipetros.xyz/v1). Model calls
   are mocked at the network boundary so the suite never depends on a live
   provider; the live gateway is exercised separately when connected by hand. */
test.use({ video: { mode: 'off' } });

async function mockPetros(page) {
  await page.route('**/aipetros.xyz/v1/**', async (route) => {
    const req = route.request();
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, accept', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const url = req.url();
    if (url.endsWith('/models')) {
      return route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ object: 'list', data: [{ id: 'petros-auto' }, { id: 'mock/chat-model' }] }) });
    }
    let body = {};
    try { body = JSON.parse(req.postData() || '{}'); } catch (e) { body = {}; }
    if (body.stream) {
      const sse = 'data: {"model":"mock/chat-model","choices":[{"delta":{"content":"Mock "}}]}\n\ndata: {"model":"mock/chat-model","choices":[{"delta":{"content":"streamed answer."}}]}\n\ndata: [DONE]\n\n';
      return route.fulfill({ status: 200, headers: Object.assign({ 'content-type': 'text/event-stream' }, headers), body: sse });
    }
    const wantsJson = !!(body.response_format && body.response_format.type === 'json_object');
    const content = wantsJson
      ? JSON.stringify({
          title: 'Mock AI deliverable', summary: 'Mock summary grounded in the provided context.',
          sections: [{ title: 'Findings', content: 'Mock finding text grounded in the context.' }],
          keyPoints: ['One point'], risks: ['One risk'], nextSteps: ['One next step'],
          metrics: [{ label: 'Mock verified market claim', value: 123, unit: 'accounts', kind: 'Verified', method: 'mock method' }],
          assumptions: [{ statement: 'Mock assumption from AI', confidence: 'Low' }], confidence: 0.72
        })
      : 'Mock reply from Petros.';
    return route.fulfill({
      status: 200, contentType: 'application/json', headers,
      body: JSON.stringify({
        id: 'chatcmpl-mock', object: 'chat.completion', model: 'mock/chat-model',
        choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 20, completion_tokens: 30, total_tokens: 50 },
        petros: { provider: 'mock', model: 'mock/chat-model', requested_model: body.model || 'petros-auto', cost_usd: 0 }
      })
    });
  });
}

test('OS lifecycle: 29 stages, shared task graph, evidence register, deterministic finance and 27-section business plan', async ({ page }) => {
  test.setTimeout(300000);
  await boot(page, 'low');
  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM; const os = R.os;
    os.reset();
    const init = os.initCompany('An AI concierge that helps independent veterinary clinics manage bookings and follow-ups', { name: 'VetFlow Test', sector: 'Veterinary SaaS', geography: 'UAE & GCC', targetCustomer: 'Independent veterinary clinics with 2–10 vets', stage: 'idea', currency: 'USD' });
    const fin0 = os.setFinanceInputs({ price: 59, customers: 0, newCustomersPerMonth: 8, growthRatePct: 8, churnRatePct: 2, cogsPerCustomer: 4, cacPerCustomer: 120, fixedMonthly: 9000, aiCostMonthly: 800, cash: 120000, headcount: 5, months: 24 });
    const run = await os.runAll({ autoApprove: true, useAI: false });
    const snap = os.snapshot();
    const plan = os.buildBusinessPlan();
    const md = os.exportBusinessPlan();
    const docs = os.documents();
    const ev = os.evidence();
    const backup = os.exportBackup();
    const imported = os.importBackup(backup);
    return {
      initOk: init.ok, company: snap.company.name, run: { ok: run.ok, completed: run.completed.length, waiting: run.waiting.length, failed: run.failed.length },
      progress: snap.progress, tasks: snap.tasks.counts, docsCount: docs.length, kinds: [...new Set(docs.map((d) => d.kind))],
      plan: { id: plan.id, sections: plan.sections.length, titles: plan.sections.map((s) => s.title), ready: plan.sections.filter((s) => s.status === 'ready').length, minContent: Math.min(...plan.sections.map((s) => s.content.length)) },
      markdown: { ok: md.ok, hasEvidence: /Evidence register/.test(md.markdown || ''), hasProvenance: /Provenance/.test(md.markdown || ''), hasAssumptions: /Assumptions register/.test(md.markdown || ''), filename: md.filename },
      finance: { breakEven: fin0.summary.breakEvenUnits, scenarioKeys: Object.keys(fin0.scenarios), summary: snap.finance.summary, runStatus: snap.finance.summary.runwayStatus },
      financeEvidence: ev.filter((e) => e.dedupeKey && e.dedupeKey.startsWith('fin:')).map((e) => ({ claim: e.claim, kind: e.kind, value: e.value })),
      kindsAllowed: [...new Set(ev.map((e) => e.kind))], assumptions: snap.assumptions.count, risks: snap.risks.length, nextActions: snap.nextActions.length,
      backupOk: typeof backup === 'string' && backup.includes('one-room-autonomous-os'), importedOk: imported.ok, errors: R.errors.slice(0, 6)
    };
  });
  expect(r.errors).toEqual([]);
  expect(r.initOk).toBe(true);
  expect(r.company).toBe('VetFlow Test');
  expect(r.run).toEqual({ ok: true, completed: 29, waiting: 0, failed: 0 });
  expect(r.progress).toEqual({ current: null, done: 29, pct: 100, total: 29 });
  expect(r.tasks.completed).toBe(58);
  expect(r.tasks.blocked).toBe(0);
  expect(r.tasks.waitingApproval).toBe(0);
  expect(r.docsCount).toBeGreaterThanOrEqual(29);
  expect(r.kinds).toEqual(expect.arrayContaining(['idea_brief', 'market_research', 'financial_model', 'business_plan', 'legal_memo', 'build_plan', 'qa_report', 'gtm_plan', 'finance_report', 'expansion_plan']));
  expect(r.plan.sections).toBe(27);
  expect(r.plan.titles).toEqual(expect.arrayContaining(['Executive Summary', 'TAM / SAM / SOM', 'Business Model', 'Financial Forecast', 'Break-even Analysis', 'Risk Assessment', 'International Expansion']));
  expect(r.plan.ready).toBeGreaterThanOrEqual(20);
  expect(r.plan.minContent).toBeGreaterThan(40);
  expect(r.markdown.ok).toBe(true);
  expect(r.markdown.hasEvidence).toBe(true);
  expect(r.markdown.hasProvenance).toBe(true);
  expect(r.markdown.hasAssumptions).toBe(true);
  expect(r.finance.breakEven).toBe(Math.ceil((9000 + 800) / (59 - 4)));
  expect(r.finance.scenarioKeys).toEqual(['conservative', 'base', 'optimistic']);
  expect(r.finance.summary.grossMarginPct).toBeGreaterThan(0);
  expect(r.financeEvidence.some((e) => /Break-even customers/.test(e.claim) && e.kind === 'Calculated')).toBe(true);
  for (const k of r.kindsAllowed) expect(['Verified', 'Sourced', 'Observed', 'Calculated', 'Estimated', 'Hypothesis', 'Unknown', 'Disputed']).toContain(k);
  expect(r.assumptions).toBeGreaterThan(5);
  expect(r.risks).toBeGreaterThanOrEqual(0);
  expect(r.nextActions).toBeGreaterThan(0);
  expect(r.backupOk).toBe(true);
  expect(r.importedOk).toBe(true);
});

test('OS governance: Thinking Room, meetings, dependency + approval gated tasks, finance ledger, memory and emergency stop', async ({ page }) => {
  test.setTimeout(300000);
  await boot(page, 'low');
  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM; const os = R.os;
    os.reset();
    os.initCompany('A subscription platform for independent clinics', { name: 'ClinicOS Test', currency: 'USD' });
    os.setFinanceInputs({ price: 59, fixedMonthly: 9000, aiCostMonthly: 800, cash: 120000 });
    const out = {};

    // Thinking Room (deterministic local specialists, no network).
    const th = await os.startThinking('Should we keep a free pilot for three months or charge $59 now?', { useAI: false });
    out.thinking = { ok: th.ok, status: th.session && th.session.status, persp: th.session && th.session.perspectives.length, alts: th.session && th.session.alternatives.length, weaknesses: th.session && th.session.weaknesses.length, assumptions: th.session && th.session.assumptions.length, approval: th.approval && th.approval.id, doc: th.session && th.session.documentId, source: th.session && th.session.source };
    const thDec = th.approval ? await os.decideApproval(th.approval.id, 'approved', { by: 'owner' }) : null;
    out.thinkingDecision = { ok: thDec && thDec.ok, taskIds: thDec && thDec.result && thDec.result.taskIds };

    // Meeting.
    const mt = os.scheduleMeeting({ type: 'strategy', topic: 'Pilot pricing and clinic onboarding', participants: ['ceo', 'finance-lead', 'product-manager'] });
    const mr = await os.runMeeting(mt.meeting.id, { useAI: false });
    out.meeting = { scheduled: mt.ok, ok: mr.ok, status: mr.meeting && mr.meeting.status, minutes: mr.meeting && mr.meeting.minutes.length, decisions: mr.meeting && mr.meeting.decisions.length, actions: mr.meeting && mr.meeting.actionItems.length, tasks: mr.meeting && mr.meeting.taskIds.length, doc: mr.document && mr.document.id, source: mr.source };

    // Dependency + approval gated task.
    const t1 = os.createTask({ title: 'Prepare pricing evidence pack', role: 'market-researcher', priority: 'high', expectedOutput: 'Evidence pack', acceptance: ['Evidence recorded'] });
    const t2 = os.createTask({ title: 'Send pricing proposal to pilot clinics', role: 'sales-manager', dependsOn: [t1.id], expectedOutput: 'Proposal draft', acceptance: ['Approved proposal draft'], approvalRequired: true });
    const early = await os.runTask(t2.id, { useAI: false });
    const first = await os.runTask(t1.id, { useAI: false });
    const wait = await os.runTask(t2.id, { useAI: false });
    const apprId = wait.approval && wait.approval.id;
    const decided = apprId ? await os.decideApproval(apprId, 'approved', { by: 'owner' }) : null;
    const t2d = os.taskDetail(t2.id);
    out.tasks = { early: early.status, first: first.status, wait: wait.status, apprId, decidedOk: decided && decided.ok, runStatus: decided && decided.result && decided.result.status, final: t2d && t2d.status, evidence: t2d && t2d.evidenceCount, reviewBy: t2d && t2d.review && t2d.review.reviewer, assignee: t2d && t2d.assignee };

    // Chat fallback + multi-role + memory.
    const chat = await os.chat({ role: 'finance-lead', message: 'What is our break-even and runway?', useAI: false });
    const multi = await os.chat({ role: 'ceo', invite: ['finance-lead'], message: 'What should we validate first?', useAI: false });
    const mem = os.remember({ text: 'Two clinics confirmed pilot interest by phone' });
    out.chat = { ok: chat.ok, source: chat.source, textLen: (chat.text || '').length };
    out.multi = { ok: multi.ok, replies: multi.replies && multi.replies.length, source: multi.source };
    out.memory = { ok: mem.ok, found: os.searchMemory('clinic pilot interest', null, 5).filter((x) => x.kind === 'fact').length, graph: os.memoryGraph().counts };
    os.linkMemory('company', 'doc:test', 'test-link');
    out.memory.graphEdges = os.memoryGraph().counts.edges;

    // Finance ledger + approval-gated spend.
    const led = os.addLedgerEntry({ type: 'expense', label: 'Cloud invoice', amount: 420 });
    const prop = await os.proposeFinancialAction({ label: 'Research data subscription', amount: 300, rationale: 'Pricing benchmark' });
    const pdec = prop.ok ? await os.decideApproval(prop.approval.id, 'approved', { by: 'owner' }) : null;
    const fin = os.financeSummary();
    out.finance = { ledger: led.ok, proposed: prop.ok, approved: !!(pdec && pdec.ok), simulated: pdec && pdec.result && pdec.result.simulated, entryStatus: pdec && pdec.result && pdec.result.entry && pdec.result.entry.status, expense: fin.ledgerTotals.expense, approvedCommitments: fin.ledgerTotals.approvedCommitments, scenarios: Object.keys(os.financeScenarios()) };

    // Emergency stop blocks new work, release lets it run.
    os.setEmergencyStop(true);
    const stopped = await os.runStage('idea-discovery', { autoApprove: true, useAI: false });
    os.setEmergencyStop(false);
    const resumed = await os.runStage('idea-discovery', { autoApprove: true, useAI: false });
    out.stop = { stoppedStatus: stopped.status, stoppedOk: stopped.ok, resumedOk: resumed.ok, resumedStatus: resumed.status };

    out.approvals = os.pendingApprovals().length;
    out.errors = R.errors.slice(0, 6);
    return out;
  });
  expect(r.errors).toEqual([]);
  expect(r.thinking.ok).toBe(true);
  expect(r.thinking.status).toBe('awaiting-approval');
  expect(r.thinking.persp).toBeGreaterThanOrEqual(3);
  expect(r.thinking.alts).toBeGreaterThanOrEqual(3);
  expect(r.thinking.weaknesses).toBeGreaterThanOrEqual(3);
  expect(r.thinking.assumptions).toBeGreaterThanOrEqual(3);
  expect(r.thinking.source).toBe('local-specialist');
  expect(r.thinking.approval).toBeTruthy();
  expect(r.thinking.doc).toBeTruthy();
  expect(r.thinkingDecision.ok).toBe(true);
  expect(r.thinkingDecision.taskIds.length).toBeGreaterThanOrEqual(1);
  expect(r.meeting.scheduled).toBe(true);
  expect(r.meeting.ok).toBe(true);
  expect(r.meeting.status).toBe('done');
  expect(r.meeting.minutes).toBeGreaterThanOrEqual(3);
  expect(r.meeting.decisions).toBeGreaterThanOrEqual(1);
  expect(r.meeting.actions).toBeGreaterThanOrEqual(2);
  expect(r.meeting.tasks).toBeGreaterThanOrEqual(2);
  expect(r.meeting.doc).toBeTruthy();
  expect(r.tasks.early).toBe('waiting-dependency');
  expect(r.tasks.first).toBe('completed');
  expect(r.tasks.wait).toBe('waiting-approval');
  expect(r.tasks.decidedOk).toBe(true);
  expect(r.tasks.runStatus).toBe('completed');
  expect(r.tasks.final).toBe('completed');
  expect(r.tasks.evidence).toBeGreaterThan(0);
  expect(r.tasks.reviewBy).not.toBe(r.tasks.assignee);
  expect(r.chat.ok).toBe(true);
  expect(r.chat.source).toBe('local-specialist');
  expect(r.chat.textLen).toBeGreaterThan(40);
  expect(r.multi.ok).toBe(true);
  expect(r.multi.replies).toBe(2);
  expect(r.memory.ok).toBe(true);
  expect(r.memory.found).toBeGreaterThanOrEqual(1);
  expect(r.memory.graph.nodes).toBeGreaterThan(20);
  expect(r.memory.graphEdges).toBeGreaterThan(r.memory.graph.edges);
  expect(r.finance.ledger).toBe(true);
  expect(r.finance.proposed).toBe(true);
  expect(r.finance.approved).toBe(true);
  expect(r.finance.simulated).toBe(true);
  expect(r.finance.entryStatus).toBe('approved');
  expect(r.finance.expense).toBeGreaterThanOrEqual(420);
  expect(r.finance.approvedCommitments).toBeGreaterThanOrEqual(300);
  expect(r.finance.scenarios).toEqual(['conservative', 'base', 'optimistic']);
  expect(r.stop.stoppedOk).toBe(false);
  expect(r.stop.stoppedStatus).toBe('stopped');
  expect(r.stop.resumedOk).toBe(true);
  expect(r.stop.resumedStatus).toBe('done');
  expect(r.approvals).toBeGreaterThanOrEqual(0);
});

test('Petros AI gateway + Command Center UI: mocked OpenAI-compatible chat, streaming, grounded JSON task and rendered tabs', async ({ page }) => {
  test.setTimeout(300000);
  await mockPetros(page);
  await boot(page, 'low');
  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM; const os = R.os;
    os.reset();
    os.initCompany('A subscription platform for independent clinics', { name: 'Petros UI Test' });
    const status = await os.connectAI({ baseUrl: 'https://aipetros.xyz/v1', model: 'petros-auto', timeoutMs: 8000 });
    const chunks = [];
    const chat = await os.chat({ role: 'ceo', message: 'What is the next step?', useAI: true, onDelta: (d) => chunks.push(d) });
    const task = os.createTask({ title: 'Outline market validation experiments', role: 'market-researcher', expectedOutput: 'Validation brief', acceptance: ['Three experiments'], approvalRequired: false });
    const run = await os.runTask(task.id, { useAI: true });
    const ev = os.evidence().find((e) => e.claim === 'Mock verified market claim');
    R.enter();
    await new Promise((res) => setTimeout(res, 1200));
    const opened = R.openCommandCenter();
    await new Promise((res) => setTimeout(res, 500));
    const cc = R.commandCenter;
    const tabs = [];
    for (const t of ['command', 'lifecycle', 'thinking', 'chat', 'tasks', 'plan', 'finance', 'memory', 'meetings', 'approvals', 'workforce', 'settings']) {
      cc.setTab(t);
      await new Promise((res) => setTimeout(res, 80));
      const body = document.getElementById('osBody');
      tabs.push({ t, chars: body ? body.innerText.length : 0, hasError: body ? /TypeError|undefined|NaN/.test(body.innerText) : true });
    }
    cc.setTab('chat');
    await new Promise((res) => setTimeout(res, 150));
    const chatUi = { hasLog: !!document.getElementById('osChatLog'), hasInput: !!document.getElementById('osChatInput'), roleOptions: document.querySelectorAll('#osChatRole option').length, inviteOptions: document.querySelectorAll('#osChatInvite option').length };
    const title = document.getElementById('osTitle') ? document.getElementById('osTitle').textContent : null;
    const closed = R.closeCommandCenter();
    const panelHidden = document.getElementById('osPanel') ? document.getElementById('osPanel').hidden : null;
    R.setTabTest = null;
    return {
      status: { connected: status.connected, model: status.model, models: status.models.slice(0, 3), usedModel: status.usedModel },
      chat: { ok: chat.ok, source: chat.source, model: chat.model, chunks: chunks.length, text: chat.text },
      run: { ok: run.ok, status: run.status, source: run.source, model: run.model, deliverableSections: run.deliverable && run.deliverable.sections.length, evidenceKind: ev && ev.kind, evidenceSource: ev && ev.source, taskStatus: run.task && run.task.status || (os.taskDetail(task.id) || {}).status },
      opened, tabs, chatUi, title, closed, panelHidden, ai: os.aiStatus(), errors: R.errors.slice(0, 6)
    };
  });
  expect(r.errors).toEqual([]);
  expect(r.status.connected).toBe(true);
  expect(r.status.models).toEqual(expect.arrayContaining(['petros-auto', 'mock/chat-model']));
  expect(r.chat.ok).toBe(true);
  expect(r.chat.source).toBe('petros');
  expect(r.chat.model).toBe('mock/chat-model');
  expect(r.chat.chunks).toBeGreaterThanOrEqual(1);
  expect(r.chat.text).toContain('Mock streamed answer.');
  expect(r.run.ok).toBe(true);
  expect(r.run.status).toBe('completed');
  expect(r.run.source).toBe('petros');
  expect(r.run.model).toBe('mock/chat-model');
  expect(r.run.deliverableSections).toBeGreaterThanOrEqual(1);
  // An AI-produced number cannot claim Verified by itself: the OS downgrades it to Estimated.
  expect(r.run.evidenceKind).toBe('Estimated');
  expect(r.run.evidenceSource).toMatch(/Petros AI/);
  expect(r.run.taskStatus).toBe('completed');
  expect(r.ai.calls).toBeGreaterThanOrEqual(1);
  expect(r.opened).toBe(true);
  expect(r.title).toBe('Petros UI Test');
  for (const tab of r.tabs) {
    expect(tab.chars, 'tab ' + tab.t + ' rendered content').toBeGreaterThan(60);
    expect(tab.hasError, 'tab ' + tab.t + ' has no error text').toBe(false);
  }
  expect(r.chatUi.hasLog).toBe(true);
  expect(r.chatUi.hasInput).toBe(true);
  expect(r.chatUi.roleOptions).toBeGreaterThan(50);
  expect(r.chatUi.inviteOptions).toBeGreaterThan(50);
  expect(r.closed).toBe(true);
  expect(r.panelHidden).toBe(true);
});
