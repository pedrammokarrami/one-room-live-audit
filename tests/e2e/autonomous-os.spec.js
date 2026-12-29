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
    for (const t of ['command', 'lifecycle', 'thinking', 'chat', 'tasks', 'plan', 'finance', 'memory', 'meetings', 'approvals', 'workforce', 'analytics', 'investor', 'settings']) {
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

test('OS scale-up: recruitment approval, board review votes, analytics, investor data room, investor update and automation policy', async ({ page }) => {
  test.setTimeout(300000);
  await boot(page, 'low');
  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM; const os = R.os;
    os.reset();
    os.initCompany('A subscription platform for independent clinics', { name: 'ScaleUp Test', currency: 'USD' });
    os.setFinanceInputs({ price: 49, customers: 0, newCustomersPerMonth: 6, growthRatePct: 8, churnRatePct: 2, cogsPerCustomer: 4, cacPerCustomer: 120, fixedMonthly: 12000, aiCostMonthly: 1500, cash: 150000, headcount: 6, months: 24 });
    const out = {};

    // 1. Recruitment: HR request -> owner approval -> role registered -> onboarding task -> retire.
    const before = os.workforce().roleCount;
    const rc = os.recruitRole({ title: 'Pricing Analyst', dept: 'finance', level: 'L2', expertise: 'pricing experiments, willingness to pay', duties: 'Design pricing tests | Analyse willingness to pay', rationale: 'Pricing evidence is missing' });
    const pendingAfterRequest = os.pendingApprovals().some((a) => a.id === rc.approval.id && a.type === 'recruitment');
    const unknownBefore = await os.chat({ role: rc.roleId, message: 'What should we price at?', useAI: false });
    const dec = await os.decideApproval(rc.approval.id, 'approved', { by: 'owner' });
    const afterRecruit = os.workforce().roleCount;
    const customAfter = os.customRoles();
    const chatCustom = await os.chat({ role: rc.roleId, message: 'What should we price at?', useAI: false });
    const onboarding = dec.result && dec.result.taskId ? await os.runTask(dec.result.taskId, { useAI: false }) : null;
    const retireReq = os.retireRole(rc.roleId);
    const retireDec = retireReq.ok ? await os.decideApproval(retireReq.approval.id, 'approved', { by: 'owner' }) : null;
    out.recruit = {
      ok: rc.ok, roleId: rc.roleId, approvalType: rc.approval.type, pendingAfterRequest, customBefore: before,
      unknownBeforeRole: unknownBefore.role, decideOk: dec.ok, roleIdFromResult: dec.result && dec.result.roleId, afterRecruit, customCount: customAfter.length,
      chatOk: chatCustom.ok, chatRole: chatCustom.role, selfRegistered: chatCustom.role === rc.roleId, onboardingStatus: onboarding && onboarding.status,
      retireOk: retireReq.ok, retireApprovalType: retireReq.approval && retireReq.approval.type, retireDecided: !!(retireDec && retireDec.ok), customAfterRetire: os.customRoles().length, roleCountAfterRetire: os.workforce().roleCount
    };

    // 2. Board review: directors vote with reasons and conditions.
    const br = os.scheduleMeeting({ type: 'board-review', topic: 'Approve the launch budget and go-to-market plan' });
    const brRun = await os.runMeeting(br.meeting.id, { useAI: false });
    const brDoc = brRun.document;
    const brEv = os.evidence().find((e) => /Board review verdict/.test(e.claim));
    out.board = {
      scheduled: br.ok, ok: brRun.ok, verdict: brRun.meeting && brRun.meeting.verdict,
      votes: ((brRun.meeting && brRun.meeting.votes) || []).map((v) => ({ role: v.role, vote: v.vote, rationaleLen: (v.rationale || '').length, conditions: v.conditions.length })),
      votersAreDirectors: ((brRun.meeting && brRun.meeting.votes) || []).every((v) => v.role !== 'ceo'),
      minutes: brRun.meeting && brRun.meeting.minutes.length, actions: brRun.meeting && brRun.meeting.actionItems.length, tasks: brRun.meeting && brRun.meeting.taskIds.length,
      docKind: brDoc && brDoc.kind, docHasVotes: !!(brDoc && brDoc.sections.some((s) => /Board votes/.test(s.title))), evidence: brEv && brEv.kind
    };

    // 3. Analytics + Investor Centre (deterministic, no network).
    const an = os.analytics();
    const rep0 = os.investorReport();
    os.buildBusinessPlan();
    const rep1 = os.investorReport();
    const upd = os.buildInvestorUpdate();
    const ex = os.exportInvestorUpdate();
    out.analytics = {
      months: an.finance.months.length, stagesTotal: an.execution.stagesTotal, kpis: an.kpis.length,
      kpiKinds: [...new Set(an.kpis.map((k) => k.kind))], hasKpiIds: an.kpis.every((k) => !!k.id && !!k.label), aiConnected: an.ai.connected
    };
    out.investor = {
      dataRoom: rep0.dataRoom.length, readyBefore: rep0.dataRoom.filter((d) => d.status === 'ready').length,
      completenessBefore: rep0.completenessPct, completenessAfterPlan: rep1.completenessPct,
      planReady: rep1.dataRoom.find((d) => d.id === 'business_plan').status,
      askAmount: rep0.fundingAsk.amount, askKind: rep0.fundingAsk.calculatedKind, burn: rep0.fundingAsk.monthlyNetBurn, gap: rep0.fundingAsk.gapMonths,
      usePct: rep0.fundingAsk.useOfFunds.reduce((s, u) => s + u.pct, 0), faq: rep0.faq.length,
      updateKind: upd.kind, updateSections: upd.sections.length, exportOk: ex.ok, exportHasProvenance: /Provenance/.test(ex.markdown || ''), exportFilename: ex.filename
    };

    // 4. Automation policy: one bounded tick advances the lifecycle, respects disable and emergency stop.
    os.setAutomation({ enabled: true, autoApprove: true, runStages: true, runReadyTasks: true, intervalMs: 60000, maxStagesPerTick: 1, maxTasksPerTick: 3 });
    const tick = await os.automationTick();
    const progAfterTick = os.snapshot().progress;
    os.setAutomation({ enabled: false });
    const tickDisabled = await os.automationTick();
    os.setAutomation({ enabled: true, intervalMs: 60000 });
    os.setEmergencyStop(true);
    const tickStopped = await os.automationTick();
    os.setEmergencyStop(false);
    os.setAutomation({ enabled: false });
    out.automation = {
      tickOk: tick.ok, tickStatus: tick.status, actionTypes: (tick.actions || []).map((x) => x.type), doneAfter: progAfterTick.done,
      disabledStatus: tickDisabled.status, stoppedStatus: tickStopped.status, settingSaved: os.automation().enabled
    };

    // 5. UI tabs in the Command Center render cleanly with the new features.
    R.enter();
    await new Promise((res) => setTimeout(res, 1200));
    const opened = R.openCommandCenter();
    await new Promise((res) => setTimeout(res, 500));
    const cc = R.commandCenter;
    const tabs = [];
    for (const t of ['command', 'lifecycle', 'thinking', 'chat', 'tasks', 'plan', 'finance', 'memory', 'meetings', 'approvals', 'workforce', 'analytics', 'investor', 'settings']) {
      cc.setTab(t);
      await new Promise((res) => setTimeout(res, 80));
      const body = document.getElementById('osBody');
      tabs.push({ t, chars: body ? body.innerText.length : 0, hasError: body ? /TypeError|undefined|NaN/.test(body.innerText) : true, html: body ? body.innerHTML.length : 0 });
    }
    cc.setTab('analytics');
    await new Promise((res) => setTimeout(res, 80));
    const analyticsUi = { chart: !!document.querySelector('#osBody .os-chart'), kpiRows: document.querySelectorAll('#osBody .os-kpi-row').length };
    cc.setTab('investor');
    await new Promise((res) => setTimeout(res, 80));
    const investorUi = { faq: document.querySelectorAll('#osBody .os-faq-item').length, hasExport: !!document.querySelector('#osBody [data-os-action="export-investor-update"]') };
    cc.setTab('workforce');
    await new Promise((res) => setTimeout(res, 80));
    const workforceUi = { recruitForm: !!document.querySelector('#osBody form[data-os-form="recruit"]') };
    cc.setTab('command');
    await new Promise((res) => setTimeout(res, 80));
    const commandUi = { automationForm: !!document.querySelector('#osBody form[data-os-form="automation"]') };
    R.closeCommandCenter();
    out.ui = { opened, tabs, analyticsUi, investorUi, workforceUi, commandUi };
    out.errors = R.errors.slice(0, 6);
    return out;
  });

  expect(r.errors).toEqual([]);
  expect(r.recruit.ok).toBe(true);
  expect(r.recruit.approvalType).toBe('recruitment');
  expect(r.recruit.pendingAfterRequest).toBe(true);
  expect(r.recruit.unknownBeforeRole).toBe('ceo');
  expect(r.recruit.decideOk).toBe(true);
  expect(r.recruit.roleIdFromResult).toBe(r.recruit.roleId);
  expect(r.recruit.afterRecruit).toBe(r.recruit.customBefore + 1);
  expect(r.recruit.customCount).toBe(1);
  expect(r.recruit.chatOk).toBe(true);
  expect(r.recruit.selfRegistered).toBe(true);
  expect(r.recruit.onboardingStatus).toBe('completed');
  expect(r.recruit.retireOk).toBe(true);
  expect(r.recruit.retireApprovalType).toBe('role-retirement');
  expect(r.recruit.retireDecided).toBe(true);
  expect(r.recruit.customAfterRetire).toBe(0);
  expect(r.recruit.roleCountAfterRetire).toBe(r.recruit.customBefore);

  expect(r.board.scheduled).toBe(true);
  expect(r.board.ok).toBe(true);
  expect(['approved', 'conditional', 'rejected']).toContain(r.board.verdict);
  expect(r.board.votes.length).toBeGreaterThanOrEqual(3);
  expect(r.board.votersAreDirectors).toBe(true);
  for (const v of r.board.votes) {
    expect(['approve', 'conditional', 'reject']).toContain(v.vote);
    expect(v.rationaleLen).toBeGreaterThan(30);
  }
  expect(r.board.minutes).toBeGreaterThanOrEqual(3);
  expect(r.board.actions).toBeGreaterThanOrEqual(1);
  expect(r.board.tasks).toBeGreaterThanOrEqual(1);
  expect(r.board.docKind).toBe('board_minutes');
  expect(r.board.docHasVotes).toBe(true);
  expect(r.board.evidence).toBe('Observed');

  expect(r.analytics.months).toBe(24);
  expect(r.analytics.stagesTotal).toBe(29);
  expect(r.analytics.kpis).toBeGreaterThanOrEqual(8);
  expect(r.analytics.hasKpiIds).toBe(true);
  for (const k of r.analytics.kpiKinds) expect(['Calculated', 'Observed', 'Estimated', 'Hypothesis']).toContain(k);
  expect(r.investor.dataRoom).toBe(13);
  expect(r.investor.readyBefore).toBe(0);
  expect(r.investor.completenessBefore).toBe(0);
  expect(r.investor.completenessAfterPlan).toBeGreaterThan(0);
  expect(r.investor.planReady).toBe('ready');
  expect(r.investor.askKind).toBe('Calculated');
  expect(r.investor.askAmount).toBeGreaterThan(0);
  expect(r.investor.burn).toBeGreaterThan(0);
  expect(r.investor.gap).toBeGreaterThan(0);
  expect(r.investor.usePct).toBe(100);
  expect(r.investor.faq).toBeGreaterThanOrEqual(5);
  expect(r.investor.updateKind).toBe('investor_update_report');
  expect(r.investor.updateSections).toBeGreaterThanOrEqual(5);
  expect(r.investor.exportOk).toBe(true);
  expect(r.investor.exportHasProvenance).toBe(true);
  expect(r.investor.exportFilename).toMatch(/^investor-update-.*\.md$/);

  expect(r.automation.tickOk).toBe(true);
  expect(r.automation.actionTypes).toContain('stage');
  expect(r.automation.doneAfter).toBeGreaterThanOrEqual(1);
  expect(r.automation.disabledStatus).toBe('disabled');
  expect(r.automation.stoppedStatus).toBe('stopped');
  expect(r.automation.settingSaved).toBe(false);

  expect(r.ui.opened).toBe(true);
  for (const tab of r.ui.tabs) {
    expect(tab.chars, 'tab ' + tab.t + ' rendered content').toBeGreaterThan(60);
    expect(tab.hasError, 'tab ' + tab.t + ' has no error text').toBe(false);
  }
  expect(r.ui.analyticsUi.chart).toBe(true);
  expect(r.ui.analyticsUi.kpiRows).toBeGreaterThanOrEqual(8);
  expect(r.ui.investorUi.faq).toBeGreaterThanOrEqual(5);
  expect(r.ui.investorUi.hasExport).toBe(true);
  expect(r.ui.workforceUi.recruitForm).toBe(true);
  expect(r.ui.commandUi.automationForm).toBe(true);
});

test('OS owner cockpit: global search, goals/OKRs, evidence verification, assumption resolution and operating report', async ({ page }) => {
  test.setTimeout(300000);
  await boot(page, 'low');
  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM; const os = R.os;
    os.reset();
    os.initCompany('A subscription platform for independent clinics', { name: 'Owner Cockpit Test', currency: 'USD' });
    os.setFinanceInputs({ price: 49, customers: 0, newCustomersPerMonth: 6, growthRatePct: 8, churnRatePct: 2, cogsPerCustomer: 4, cacPerCustomer: 120, fixedMonthly: 12000, aiCostMonthly: 1500, cash: 150000, headcount: 6, months: 24 });
    const out = {};

    // Search across records.
    const task = os.createTask({ title: 'Zebra pricing interview plan', role: 'market-researcher', expectedOutput: 'Interview plan' });
    os.remember({ text: 'Zebra clinic confirmed willingness to pay by phone' });
    const found = os.search('zebra', 30);
    const empty = os.search('', 30);
    out.search = { taskId: task.id, total: found.total, groups: Object.keys(found.counts), hasTask: found.results.some((x) => x.group === 'tasks' && x.id === task.id), hasMemory: found.results.some((x) => x.group === 'memory'), emptyTotal: empty.total, snippetLen: (found.results[0] || {}).snippet ? found.results[0].snippet.length : 0, scored: found.results.every((x) => typeof x.score === 'number') };

    // Goals: seeded auto metrics + manual add/edit/achieve.
    const g0 = os.goals();
    const validated0 = g0.find((g) => g.metric === 'validated stages');
    const run = await os.runStage('idea-discovery', { autoApprove: true, useAI: false });
    const g1 = os.goals();
    const validated1 = g1.find((g) => g.metric === 'validated stages');
    const added = os.addGoal({ title: 'Sign five paid pilot clinics', metric: 'manual', target: 5, current: 2, owner: 'ceo', period: 'quarter' });
    const edited = os.updateGoal(added.goal.id, { current: 5 });
    const plan = os.buildBusinessPlan();
    const g2 = os.goals();
    const planGoal = g2.find((g) => g.metric === 'business plan completeness');
    const retired = os.updateGoal(validated1.id, { target: 5, title: 'Validate the core problem with real customer evidence', status: 'paused' });
    out.goals = {
      seeded: g0.length, validated0: { value: validated0.current, pct: validated0.pct, status: validated0.status }, runOk: run.ok,
      validated1: { value: validated1.current, pct: validated1.pct, kind: validated1.kind },
      added: { ok: added.ok, id: added.goal.id, pct: added.goal.pct, status: added.goal.status }, edited: { ok: edited.ok, pct: edited.goal.pct, status: edited.goal.status, achieved: edited.goal.achieved },
      planGoal: { value: planGoal.current, target: planGoal.target, kind: planGoal.kind, sections: plan.sections.length },
      paused: { ok: retired.ok, status: retired.goal.status, target: retired.goal.target }
    };

    // Assumption resolution + owner evidence verification.
    const assumptions = os.assumptions();
    const a1 = assumptions[0]; const a2 = assumptions[1];
    const untestedBefore = os.snapshot().assumptions.untested;
    const res1 = os.resolveAssumption(a1.id, 'validated', 'Confirmed in five customer calls');
    const res2 = os.resolveAssumption(a2.id, 'invalidated', 'Price sensitivity higher than assumed');
    const badRes = os.resolveAssumption(a1.id, 'nonsense');
    const evItems = os.evidence();
    const targetEv = evItems[0];
    const sourcedNoSource = os.verifyEvidence(targetEv.id, { kind: 'Sourced' });
    const sourced = os.verifyEvidence(targetEv.id, { kind: 'Sourced', source: 'Official market report 2026-01-10 https://example.org/report', note: 'Checked table 3' });
    const verified2 = os.verifyEvidence(evItems[1].id, { kind: 'Verified', note: 'Owner counted directly' });
    const badKind = os.verifyEvidence(evItems[1].id, { kind: 'Calculated' });
    const analytics = os.analytics();
    const searchValidated = os.search('Assumption validated', 10);
    out.verify = {
      untestedBefore, untestedAfter: os.snapshot().assumptions.untested,
      res1: { ok: res1.ok, status: res1.assumption.status, evidenceKind: res1.evidence && res1.evidence.kind, evidenceClaim: res1.evidence && res1.evidence.claim.slice(0, 26) },
      res2: { ok: res2.ok, status: res2.assumption.status }, badStatus: badRes.ok,
      sourcedNoSource: { ok: sourcedNoSource.ok, error: sourcedNoSource.error },
      sourced: { ok: sourced.ok, kind: sourced.evidence.kind, source: sourced.evidence.source, by: sourced.evidence.verifiedBy },
      verified2: { ok: verified2.ok, kind: verified2.evidence.kind }, badKind: badKind.ok,
      analyticsValidated: analytics.execution.assumptions.validated, analyticsInvalidated: analytics.execution.assumptions.invalidated,
      searchValidated: searchValidated.results.some((x) => x.group === 'evidence' && /Assumption validated/.test(x.title))
    };

    // Operating report + UI.
    const rep = os.companyReport();
    const md = os.exportCompanyReport();
    out.report = { ok: md.ok, filename: md.filename, hasGoals: /## Goals & OKRs/.test(md.markdown || ''), hasKpis: /## KPI register/.test(md.markdown || ''), hasFinance: /## Finance/.test(md.markdown || ''), hasPending: /## Pending approvals/.test(md.markdown || ''), len: (md.markdown || '').length, goals: rep.goals.length, risks: rep.risks.length };

    R.enter(); await new Promise((res) => setTimeout(res, 1200));
    R.openCommandCenter(); await new Promise((res) => setTimeout(res, 500));
    const cc = R.commandCenter;
    cc.setTab('command'); await new Promise((res) => setTimeout(res, 120));
    const qInput = document.querySelector('#osBody input[name="q"]');
    const searchUi = { hasForm: !!qInput };
    if (qInput) {
      qInput.value = 'zebra';
      const f = qInput.closest('form');
      f.requestSubmit();
      await new Promise((res) => setTimeout(res, 180));
      const body = document.getElementById('osBody');
      searchUi.hits = body.querySelectorAll('[data-os-action="search-jump"]').length;
      searchUi.bad = /TypeError|undefined|NaN/.test(body.innerText);
    }
    const goalsMini = document.querySelectorAll('#osBody .os-goal-row').length;
    cc.setTab('analytics'); await new Promise((res) => setTimeout(res, 120));
    const ana = document.getElementById('osBody');
    const analyticsUi = { goalItems: ana.querySelectorAll('.os-goal-item').length, goalAdd: !!ana.querySelector('form[data-os-form="goal-add"]'), reportBtn: !!ana.querySelector('[data-os-action="export-company-report"]'), bad: /TypeError|undefined|NaN/.test(ana.innerText) };
    cc.setTab('plan'); await new Promise((res) => setTimeout(res, 120));
    const planEl = document.getElementById('osBody');
    const planUi = { verifyForm: !!planEl.querySelector('form[data-os-form="verify-evidence"]'), resolveButtons: planEl.querySelectorAll('[data-os-action="resolve-assumption"]').length, bad: /TypeError|undefined|NaN/.test(planEl.innerText) };
    R.closeCommandCenter();
    out.ui = { searchUi, goalsMini, analyticsUi, planUi, errors: R.errors.slice(0, 6) };
    return out;
  });

  expect(r.ui.errors).toEqual([]);
  expect(r.search.total).toBeGreaterThanOrEqual(2);
  expect(r.search.groups).toEqual(expect.arrayContaining(['tasks', 'memory']));
  expect(r.search.hasTask).toBe(true);
  expect(r.search.hasMemory).toBe(true);
  expect(r.search.emptyTotal).toBe(0);
  expect(r.search.scored).toBe(true);
  expect(r.goals.seeded).toBe(4);
  expect(r.goals.validated0.value).toBe(0);
  expect(r.goals.validated0.pct).toBe(0);
  expect(r.goals.runOk).toBe(true);
  expect(r.goals.validated1.value).toBe(1);
  expect(r.goals.validated1.pct).toBe(33);
  expect(r.goals.validated1.kind).toBe('Observed');
  expect(r.goals.added.ok).toBe(true);
  expect(r.goals.added.pct).toBe(40);
  expect(r.goals.edited.ok).toBe(true);
  expect(r.goals.edited.achieved).toBe(true);
  expect(r.goals.edited.status).toBe('achieved');
  expect(r.goals.planGoal.kind).toBe('Observed');
  expect(r.goals.planGoal.target).toBe(27);
  expect(r.goals.planGoal.value).toBeGreaterThanOrEqual(0);
  expect(r.goals.paused.ok).toBe(true);
  expect(r.goals.paused.status).toBe('paused');
  expect(r.goals.paused.target).toBe(5);
  expect(r.verify.untestedAfter).toBe(r.verify.untestedBefore - 2);
  expect(r.verify.res1.ok).toBe(true);
  expect(r.verify.res1.status).toBe('validated');
  expect(r.verify.res1.evidenceKind).toBe('Observed');
  expect(r.verify.res1.evidenceClaim).toMatch(/^Assumption validated/);
  expect(r.verify.res2.status).toBe('invalidated');
  expect(r.verify.badStatus).toBe(false);
  expect(r.verify.sourcedNoSource.ok).toBe(false);
  expect(r.verify.sourced.ok).toBe(true);
  expect(r.verify.sourced.kind).toBe('Sourced');
  expect(r.verify.sourced.source).toContain('Official market report');
  expect(r.verify.sourced.by).toBe('owner');
  expect(r.verify.verified2.ok).toBe(true);
  expect(r.verify.verified2.kind).toBe('Verified');
  expect(r.verify.badKind).toBe(false);
  expect(r.verify.analyticsValidated).toBeGreaterThanOrEqual(1);
  expect(r.verify.analyticsInvalidated).toBeGreaterThanOrEqual(1);
  expect(r.verify.searchValidated).toBe(true);
  expect(r.report.ok).toBe(true);
  expect(r.report.filename).toMatch(/^company-report-.*\.md$/);
  expect(r.report.hasGoals).toBe(true);
  expect(r.report.hasKpis).toBe(true);
  expect(r.report.hasFinance).toBe(true);
  expect(r.report.hasPending).toBe(true);
  expect(r.report.goals).toBeGreaterThanOrEqual(5);
  expect(r.ui.searchUi.hasForm).toBe(true);
  expect(r.ui.searchUi.hits).toBeGreaterThanOrEqual(1);
  expect(r.ui.searchUi.bad).toBe(false);
  expect(r.ui.goalsMini).toBeGreaterThanOrEqual(1);
  expect(r.ui.analyticsUi.goalItems).toBeGreaterThanOrEqual(5);
  expect(r.ui.analyticsUi.goalAdd).toBe(true);
  expect(r.ui.analyticsUi.reportBtn).toBe(true);
  expect(r.ui.analyticsUi.bad).toBe(false);
  expect(r.ui.planUi.verifyForm).toBe(true);
  expect(r.ui.planUi.resolveButtons).toBeGreaterThan(0);
  expect(r.ui.planUi.bad).toBe(false);
});
