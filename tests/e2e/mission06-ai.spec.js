import { test, expect } from '@playwright/test';
import { boot } from './helpers.js';

/* Mission 06 — AI-native brain (NVIDIA provider) end-to-end in the real room.

   The real WorkSystem, task system, permissioned tools, isolated Worker
   repository and deterministic verifier run here; only the NVIDIA HTTP
   responses from the host proxy are stubbed with `page.route` so the tests are
   deterministic and run without a network or a secret. A separate live test
   (`mission06-nvidia-live.spec.js`) exercises the real NVIDIA API when
   NVIDIA_API_KEY is configured. */
test.describe.configure({ mode: 'serial' });

const PATCH_FIND = '  const discount = Math.round(amount * percent / 100);';
const PATCH_REPLACE = '  const discount = amount * percent / 100;';

const FIX_PLAN = [
  { key: 'read', label: 'Read src/pricing.js', tool: 'repo.read', args: { path: 'src/pricing.js' } },
  { key: 'patch', label: 'Round the discount correctly', tool: 'code.patch', args: { path: 'src/pricing.js', find: PATCH_FIND, replace: PATCH_REPLACE } },
  { key: 'commit', label: 'Commit the change', tool: 'git.commit', args: { message: 'pricing: round the discount with roundMoney' } },
  { key: 'test', label: 'Run the pricing tests', tool: 'test.run', args: {} }
];

const MODELS_BODY = { ok: true, provider: 'nvidia', configured: true, keySource: 'env', model: 'test/reasoner', selected: 'test/reasoner', models: ['test/reasoner'], preferred: ['test/reasoner'], source: 'nvidia/v1/models', count: 1, latencyMs: 1 };
const HEALTH_BODY = { ok: true, provider: 'nvidia', configured: true, keySource: 'env', model: 'test/reasoner', preferred: ['test/reasoner'], models: ['test/reasoner'], limits: { rateLimitPerMin: 30, budget: 200, used: 0, remaining: 200, timeoutMs: 45000, maxAttempts: 3, clientKeyAccepted: true }, calls: 0, failures: 0, lastError: null };

function chatBody(content, toolCalls = []) {
  return {
    ok: true, provider: 'nvidia', model: 'test/reasoner', requestedModel: null, keySource: 'env',
    content: content === null ? '' : JSON.stringify(content), toolCalls, finishReason: 'stop',
    usage: { prompt_tokens: 20, completion_tokens: 30, total_tokens: 50 }, latencyMs: 2, attempts: 1, degraded: []
  };
}

/* A stub of the host proxy's AI endpoints. It reads the system prompt to know
   which stage asked and the user prompt to know which scenario is running. */
async function installNvidiaStub(page, opts = {}) {
  const log = [];
  await page.route('**/api/ai/**', async (route) => {
    const req = route.request();
    const url = req.url();
    if (url.endsWith('/api/ai/health')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(Object.assign({}, HEALTH_BODY, opts.health || {})) });
    if (url.endsWith('/api/ai/models')) {
      if (opts.modelsFail) return route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ ok: false, code: 'upstream', error: 'models unavailable' }) });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MODELS_BODY) });
    }
    if (!url.endsWith('/api/ai/chat')) return route.continue();
    const body = req.postDataJSON();
    const system = body.messages && body.messages[0] ? String(body.messages[0].content) : '';
    const user = body.messages && body.messages[1] ? String(body.messages[1].content) : '';
    let promptText = user;
    try { const j = JSON.parse(user); if (j.request) promptText = String(j.request); } catch (e) { /* plain prompt */ }
    log.push({ system: system.slice(0, 120), user: user.slice(0, 200) });
    if (opts.chatFail || (opts.chatFailWhen && opts.chatFailWhen({ system, user, promptText }))) {
      return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false, provider: 'nvidia', code: 'upstream', error: 'NVIDIA unreachable in test', attempts: 1, model: 'test/reasoner' }) });
    }
    const isProbe = /tool calling probe/i.test(promptText);
    if (/understand a work request/i.test(system)) {
      let assignee = 'software-engineer';
      if (/QA should patch/i.test(promptText)) assignee = 'qa-engineer';
      else if (/research the model confidence/i.test(promptText)) assignee = 'ai-researcher';
      else if (/tool calling probe/i.test(promptText)) assignee = 'data-scientist';
      const understanding = {
        title: promptText.slice(0, 70), objective: promptText, deliverable: 'a verified change with recorded evidence',
        acceptance: ['the real tool steps run', 'the result is verified independently', 'a reviewer accepts the evidence'],
        assignee, skillsNeeded: [], risks: []
      };
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(chatBody(understanding)) });
    }
    if (/planning brain/i.test(system)) {
      if (isProbe) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(chatBody(null, [{ id: 'call_1', name: 'data.analyse', arguments: '{}' }])) });
      }
      let steps = FIX_PLAN;
      let subtasks = [];
      if (/across the team/i.test(promptText)) {
        steps = [];
        subtasks = [
          { title: 'Apply the pricing discount fix', objective: 'Change src/pricing.js so the discount is exact.', acceptance: ['a real patch is applied', 'a commit is recorded'], assignee: 'software-engineer', steps: FIX_PLAN },
          { title: 'Verify the pricing suite after the fix', objective: 'Run the real test suite on the fixed code.', acceptance: ['the suite runs for real', 'all tests pass'], assignee: 'qa-engineer', dependsOn: [0], steps: [{ key: 'test', label: 'Run the pricing tests', tool: 'test.run', args: {} }] }
        ];
      } else if (/repair the broken pricing patch/i.test(promptText)) {
        steps = [
          { key: 'read', label: 'Read src/pricing.js', tool: 'repo.read', args: { path: 'src/pricing.js' } },
          { key: 'patch', label: 'Patch with a context that does not exist yet', tool: 'code.patch', args: { path: 'src/pricing.js', find: '  const discount = Math.round(amount * percent * 0.15);', replace: PATCH_REPLACE } },
          { key: 'commit', label: 'Commit the change', tool: 'git.commit', args: { message: 'pricing: broken first attempt' } },
          { key: 'test', label: 'Run the pricing tests', tool: 'test.run', args: {} }
        ];
      } else if (/claim success without fixing/i.test(promptText)) {
        steps = [
          { key: 'read', label: 'Read src/pricing.js', tool: 'repo.read', args: { path: 'src/pricing.js' } },
          { key: 'test', label: 'Run the pricing tests', tool: 'test.run', args: {} }
        ];
      } else if (/QA should patch/i.test(promptText)) {
        steps = [
          { key: 'read', label: 'Read src/pricing.js', tool: 'repo.read', args: { path: 'src/pricing.js' } },
          { key: 'patch', label: 'QA applies the patch (not permitted)', tool: 'code.patch', args: { path: 'src/pricing.js', find: PATCH_FIND, replace: PATCH_REPLACE } },
          { key: 'test', label: 'Run the pricing tests', tool: 'test.run', args: {} }
        ];
      } else if (/publish the external/i.test(promptText)) {
        steps = [{ key: 'publish', label: 'Publish to the external channel', tool: 'external.publish', args: { channel: 'news' } }];
      }
      const plan = {
        analysis: { constraints: ['write tools need approval'], dependencies: [], risks: [] },
        strategy: isProbe ? 'tool-calling' : 'real repository change then test', rationale: 'the controlled repository holds the failing pricing suite',
        deliverable: 'the pricing suite passes on the corrected code', steps, subtasks, reviewer: 'project-manager'
      };
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(chatBody(plan)) });
    }
    if (/repair planner/i.test(system)) {
      const repaired = { diagnosis: 'the patch context did not match src/pricing.js', fix: 'use the exact current line as the context', steps: FIX_PLAN };
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(chatBody(repaired)) });
    }
    if (/reporter/i.test(system)) {
      const report = { summary: /claim success without fixing/i.test(promptText) ? 'All pricing tests pass, the defect is fixed.' : 'The request was delivered with real tools and independently verified.', outcome: 'reported', evidence: ['recorded tool results'], limitations: [], nextSteps: [] };
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(chatBody(report)) });
    }
    return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ ok: false, code: 'stub', error: 'unexpected AI request in test stub' }) });
  });
  return log;
}

async function open(page) {
  await boot(page, 'low');
  await page.evaluate(() => {
    window.ONE_ROOM.switchInstant('startup', 'all');
    window.ONE_ROOM.work.reset();
  });
}

test('AI-native brain: understands, analyses, plans, runs real tools, verifies independently and reports (A, B, D, J)', async ({ page }) => {
  test.setTimeout(900000);
  await open(page);
  const log = await installNvidiaStub(page);
  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    const out = {};
    const ai = await R.work.connectAi({ retries: 0, retryBaseMs: 5 });
    out.ai = { configured: ai.configured, model: ai.model, usedModel: ai.usedModel, models: ai.models };
    const res = await R.work.aiRun('Fix the pricing discount rounding bug in the controlled repository and run the tests');
    const task = res.tasks[0] ? R.work.task(res.tasks[0].id) : null;
    const snap = R.work.snapshot();
    const workers = R.work.workers();
    const swe = workers.find(w => w.role === 'software-engineer');
    out.run = {
      ok: res.ok, status: res.status, fallback: res.fallback, model: res.model,
      stages: res.stages.map(s => ({ stage: s.stage, ok: s.ok, source: s.source })),
      tools: res.plan ? res.plan.steps.map(s => s.tool) : [],
      verification: res.verification ? { pass: res.verification.pass, checks: res.verification.checks.length, failed: res.verification.checks.filter(c => !c.pass).map(c => c.name) } : null,
      report: res.report ? { source: res.report.source, ok: res.report.ok, summary: res.report.summary, outcome: res.report.outcome } : null,
      aiCalls: res.ai.calls, tokens: res.ai.tokens, toolCalls: res.toolCalls
    };
    out.task = task ? {
      status: task.status, assignee: task.assignee, attempts: task.attempts,
      tools: task.toolCalls.map(c => ({ tool: c.tool, ok: c.ok })),
      testLast: (task.toolCalls.filter(c => c.tool === 'test.run').pop() || {}).result || null,
      deliverables: task.deliverables.map(d => d.kind), evidence: task.evidence.map(e => e.kind),
      review: task.review ? { reviewer: task.review.reviewer, accepted: task.review.accepted } : null,
      closedBy: task.closedBy
    } : null;
    out.aiSnap = { configured: snap.ai.configured, runs: snap.aiRuns, calls: snap.ai.calls, failures: snap.ai.failures, offline: snap.offline };
    out.swe = { state: swe.executionState, hasTools: swe.availableTools.length, hasSkills: swe.skills.length, permissions: swe.permissions, verification: swe.verificationResult, workerCount: workers.length };
    // Tool-calling path: the model answers with a tool call instead of JSON.
    const probe = await R.work.aiRun('tool calling probe: measure the live workforce telemetry');
    out.probe = {
      ok: probe.ok, status: probe.status, tools: probe.plan ? probe.plan.steps.map(s => s.tool) : [],
      toolCalls: probe.toolCalls, verification: probe.verification ? probe.verification.pass : null,
      reportSource: probe.report ? probe.report.source : null
    };
    out.errors = R.errors;
    return out;
  });
  expect(r.errors).toEqual([]);
  expect(r.ai.configured).toBe(true);
  expect(r.ai.model).toBe('test/reasoner');
  expect(r.ai.usedModel).toBe('test/reasoner');
  expect(r.run.ok, 'the AI run must complete on real tool results').toBe(true);
  expect(r.run.status).toBe('completed');
  expect(r.run.fallback).toBe(false);
  expect(r.run.model).toBe('test/reasoner');
  expect(r.run.tools).toEqual(['repo.read', 'code.patch', 'git.commit', 'test.run']);
  const stageMap = Object.fromEntries(r.run.stages.map(s => [s.stage, s]));
  for (const stage of ['understand', 'analyze', 'decide', 'plan', 'select-tools', 'execute', 'verify', 'report']) {
    expect(stageMap[stage], 'missing AI stage ' + stage).toBeTruthy();
  }
  expect(stageMap.understand.source).toBe('ai');
  expect(stageMap.plan.source).toBe('ai');
  expect(stageMap.verify.source).toBe('deterministic');
  expect(r.run.verification.pass).toBe(true);
  expect(r.run.verification.failed).toEqual([]);
  expect(r.run.report.source).toBe('ai');
  expect(r.run.report.ok).toBe(true);
  expect(r.run.aiCalls).toBeGreaterThanOrEqual(3);
  expect(r.task.status).toBe('completed');
  expect(r.task.assignee).toBe('software-engineer');
  expect(r.task.tools.map(c => c.tool)).toEqual(expect.arrayContaining(['repo.read', 'code.patch', 'git.commit', 'test.run']));
  expect(r.task.testLast.pass).toBe(true);
  expect(r.task.testLast.passed).toBe(6);
  expect(r.task.testLast.failed).toBe(0);
  expect(r.task.evidence).toContain('verification');
  expect(r.task.review.reviewer).not.toBe('software-engineer');
  expect(r.task.review.accepted).toBe(true);
  expect(r.task.closedBy).toBe(r.task.review.reviewer);
  expect(r.aiSnap.configured).toBe(true);
  expect(r.aiSnap.runs).toBeGreaterThanOrEqual(1);
  expect(r.aiSnap.calls).toBeGreaterThan(0);
  expect(r.aiSnap.failures).toBe(0);
  expect(r.swe.workerCount).toBe(10);
  expect(r.swe.state).toBe('completed');
  expect(r.swe.hasTools).toBeGreaterThan(2);
  expect(r.swe.permissions).toContain('repo.write');
  expect(r.swe.verification && r.swe.verification.pass).toBe(true);
  // Tool-calling path.
  expect(r.probe.ok).toBe(true);
  expect(r.probe.tools).toEqual(['data.analyse']);
  expect(r.probe.verification).toBe(true);
  expect(r.probe.reportSource).toBe('ai');
  // The stub saw the staged requests: understanding, planning, reporting.
  expect(log.some(l => /understand a work request/i.test(l.system))).toBe(true);
  expect(log.some(l => /planning brain/i.test(l.system))).toBe(true);
  expect(log.some(l => /reporter/i.test(l.system))).toBe(true);
  // No credential was ever sent from the page: the server env holds the key.
  expect(log.every(l => !/nvapi-/.test(l.user))).toBe(true);
});

test('AI failure handling: a tool failure is repaired and retried, a false model claim does not pass verification, and an unavailable provider falls back offline (E, F, H)', async ({ page }) => {
  test.setTimeout(900000);
  await open(page);
  await installNvidiaStub(page, { chatFailWhen: ({ promptText }) => /research the model confidence/i.test(promptText) });
  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    const out = {};
    await R.work.connectAi({ retries: 0, retryBaseMs: 5 });
    // E. The planned patch fails on the real repository; the AI diagnoses the
    // error, returns a repaired plan, and the task is retried and verified.
    const repaired = await R.work.aiRun('repair the broken pricing patch and run the tests');
    const rTask = repaired.tasks[0] ? R.work.task(repaired.tasks[0].id) : null;
    out.repair = {
      ok: repaired.ok, status: repaired.status,
      repairs: repaired.repairs.map(x => ({ diagnosis: x.diagnosis, source: x.source, steps: x.steps })),
      attempts: rTask ? rTask.attempts : null,
      tools: rTask ? rTask.toolCalls.map(c => ({ tool: c.tool, ok: c.ok })) : [],
      testPass: rTask ? ((rTask.toolCalls.filter(c => c.tool === 'test.run' && c.ok).pop() || {}).result || {}).pass : null,
      statusTask: rTask ? rTask.status : null,
      verificationPass: repaired.verification ? repaired.verification.pass : null
    };
    // F. The tools show the tests failing (4/6); the model report claims
    // success. The deterministic verifier decides, not the model's words.
    const falseClaim = await R.work.aiRun('claim success without fixing the pricing tests');
    const fTask = falseClaim.tasks[0] ? R.work.task(falseClaim.tasks[0].id) : null;
    out.falseClaim = {
      ok: falseClaim.ok, status: falseClaim.status,
      verification: falseClaim.verification ? { pass: falseClaim.verification.pass, failed: falseClaim.verification.checks.filter(c => !c.pass).map(c => c.name) } : null,
      report: falseClaim.report ? { source: falseClaim.report.source, ok: falseClaim.report.ok, summary: falseClaim.report.summary } : null,
      testFailed: fTask ? ((fTask.toolCalls.filter(c => c.tool === 'test.run').pop() || {}).result || {}).failed : null,
      taskStatus: fTask ? fTask.status : null,
      workerState: R.work.workerState('software-engineer').state
    };
    // H. The provider is unavailable: everything falls back to the local
    // deterministic planner and real tools still complete verified work.
    const fb = await R.work.aiRun('research the model confidence documentation');
    const fbTask = fb.tasks[0] ? R.work.task(fb.tasks[0].id) : null;
    const snap = R.work.snapshot();
    out.fallback = {
      ok: fb.ok, status: fb.status, fallback: fb.fallback,
      stages: fb.stages.map(s => ({ stage: s.stage, source: s.source, ok: s.ok })),
      reportSource: fb.report ? fb.report.source : null,
      tools: fbTask ? fbTask.toolCalls.map(c => ({ tool: c.tool, ok: c.ok })) : [],
      taskStatus: fbTask ? fbTask.status : null,
      verificationPass: fb.verification ? fb.verification.pass : null,
      ai: { calls: snap.ai.calls, failures: snap.ai.failures, lastError: snap.ai.lastError, offline: snap.ai.offline },
      offline: snap.offline
    };
    out.errors = R.errors;
    return out;
  });
  expect(r.errors).toEqual([]);
  // E
  expect(r.repair.ok).toBe(true);
  expect(r.repair.status).toBe('completed');
  expect(r.repair.repairs.length).toBe(1);
  expect(r.repair.repairs[0].source).toBe('ai');
  expect(r.repair.repairs[0].steps).toContain('code.patch');
  expect(r.repair.attempts).toBeGreaterThanOrEqual(2);
  expect(r.repair.tools.some(c => c.tool === 'code.patch' && c.ok === true)).toBe(true);
  expect(r.repair.tools.some(c => c.tool === 'code.patch' && c.ok === false)).toBe(true);
  expect(r.repair.testPass).toBe(true);
  expect(r.repair.statusTask).toBe('completed');
  expect(r.repair.verificationPass).toBe(true);
  // F
  expect(r.falseClaim.testFailed).toBeGreaterThan(0);
  expect(r.falseClaim.verification.pass).toBe(false);
  expect(r.falseClaim.verification.failed).toContain('test-suite');
  expect(r.falseClaim.ok, 'a false model claim must not pass verification').toBe(false);
  expect(r.falseClaim.status).toBe('failed');
  expect(r.falseClaim.report.ok).toBe(false);
  expect(r.falseClaim.report.source).toBe('ai');
  expect(r.falseClaim.taskStatus).toBe('blocked');
  expect(r.falseClaim.workerState).toBe('failed');
  // H
  expect(r.fallback.ok).toBe(true);
  expect(r.fallback.fallback).toBe(true);
  expect(r.fallback.stages.find(s => s.stage === 'understand').source).toBe('fallback');
  expect(r.fallback.stages.find(s => s.stage === 'plan').source).toBe('fallback');
  expect(r.fallback.reportSource).toBe('deterministic');
  expect(r.fallback.tools.map(t => t.tool)).toEqual(expect.arrayContaining(['research.source', 'repo.inspect']));
  expect(r.fallback.taskStatus).toBe('completed');
  expect(r.fallback.verificationPass).toBe(true);
  expect(r.fallback.ai.failures).toBeGreaterThan(0);
  expect(r.fallback.ai.lastError).toContain('NVIDIA unreachable in test');
  expect(r.fallback.offline).toBe(true);
});

test('a request split across the team: subtasks, a dependency between workers, review and a closed parent task (C, G)', async ({ page }) => {
  test.setTimeout(900000);
  await open(page);
  await installNvidiaStub(page);
  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    await R.work.connectAi({ retries: 0, retryBaseMs: 5 });
    const res = await R.work.aiRun('Break the pricing discount fix down across the team and verify it');
    const tasks = res.tasks.map(t => {
      const v = R.work.task(t.id);
      const testCall = v.toolCalls.filter(c => c.tool === 'test.run' && c.ok).pop();
      return {
        id: t.id, assignee: t.assignee, status: v.status, attempts: v.attempts,
        tools: v.toolCalls.map(c => ({ tool: c.tool, ok: c.ok })),
        testPass: testCall && testCall.result ? testCall.result.pass : null,
        testPassed: testCall && testCall.result ? testCall.result.passed : null,
        review: v.review ? { reviewer: v.review.reviewer, accepted: v.review.accepted } : null,
        closedBy: v.closedBy,
        dependencies: v.dependencies
      };
    });
    const parentTask = res.parent ? R.work.task(res.parent) : null;
    const activity = R.work.history({ limit: 200 }).filter(a => a.action === 'started' || a.action === 'completed').map(a => ({ action: a.action, taskId: a.taskId, employee: a.employee }));
    return {
      ok: res.ok, status: res.status, parent: res.parent, tasks,
      parentTask: parentTask ? {
        status: parentTask.status, closedBy: parentTask.closedBy,
        review: parentTask.review ? { reviewer: parentTask.review.reviewer, accepted: parentTask.review.accepted } : null,
        children: parentTask.children,
        deliverables: parentTask.deliverables.map(d => d.kind),
        evidence: parentTask.evidence.map(e => e.kind)
      } : null,
      planSubtasks: res.plan ? res.plan.subtasks.map(s => ({ assignee: s.assignee, tools: s.steps, dependsOn: s.dependsOn })) : null,
      verification: res.verification ? { pass: res.verification.pass, checks: res.verification.checks.map(c => ({ name: c.name, pass: c.pass, taskId: c.taskId })) } : null,
      activity, ai: { calls: res.ai.calls, failures: res.ai.failures },
      errors: R.errors
    };
  });
  expect(r.errors).toEqual([]);
  expect(r.ok).toBe(true);
  expect(r.status).toBe('completed');
  expect(r.ai.failures).toBe(0);
  // The AI split the request into two subtasks with a dependency.
  expect(r.planSubtasks.length).toBe(2);
  expect(r.planSubtasks[0].assignee).toBe('software-engineer');
  expect(r.planSubtasks[1].assignee).toBe('qa-engineer');
  expect(r.planSubtasks[1].dependsOn).toEqual([0]);
  expect(r.tasks.length).toBe(2);
  const swe = r.tasks.find(t => t.assignee === 'software-engineer');
  const qa = r.tasks.find(t => t.assignee === 'qa-engineer');
  expect(swe.status).toBe('completed');
  expect(qa.status).toBe('completed');
  // The dependency edge is recorded on QA's task.
  expect(qa.dependencies).toContain(swe.id);
  // The engineer changed the repository for real; QA then ran the real suite
  // on the fixed code (6/6 pass, not the broken 4/6).
  expect(swe.tools.map(t => t.tool)).toEqual(expect.arrayContaining(['repo.read', 'code.patch', 'git.commit', 'test.run']));
  expect(swe.testPass).toBe(true);
  expect(swe.testPassed).toBe(6);
  expect(qa.tools.map(t => t.tool)).toEqual(['test.run']);
  expect(qa.testPass).toBe(true);
  expect(qa.testPassed).toBe(6);
  // Reviews are independent; the parent is closed by the CEO on the evidence.
  for (const t of [swe, qa]) {
    expect(t.review).toBeTruthy();
    expect(t.review.accepted).toBe(true);
    expect(t.review.reviewer).not.toBe(t.assignee);
    expect(t.closedBy).toBe(t.review.reviewer);
  }
  expect(r.parentTask).toBeTruthy();
  expect(r.parentTask.status).toBe('completed');
  expect(r.parentTask.closedBy).toBe('ceo');
  expect(r.parentTask.review.accepted).toBe(true);
  expect(r.parentTask.children.length).toBe(2);
  expect(r.parentTask.deliverables).toContain('outcome');
  expect(r.parentTask.evidence).toContain('verification');
  expect(r.verification.pass).toBe(true);
  expect(r.verification.checks.some(c => c.name === 'children-verified' && c.pass === true)).toBe(true);
  // The dependency was honoured in real time: the engineer's task started
  // before QA's task started, and the parent completed last.
  const sweStart = r.activity.findIndex(a => a.action === 'started' && a.taskId === swe.id);
  const qaStart = r.activity.findIndex(a => a.action === 'started' && a.taskId === qa.id);
  const parentDone = r.activity.findIndex(a => a.action === 'completed' && a.taskId === r.parent);
  expect(sweStart).toBeGreaterThanOrEqual(0);
  expect(qaStart).toBeGreaterThan(sweStart);
  expect(parentDone).toBeGreaterThan(qaStart);
});

test('permission gate and sensitive-action approval: an unpermitted tool is refused and an external tool waits for the user (I)', async ({ page }) => {
  test.setTimeout(900000);
  await open(page);
  await installNvidiaStub(page);
  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    const out = {};
    await R.work.connectAi({ retries: 0, retryBaseMs: 5 });
    // I. The AI plan gives QA a code.patch step. QA may not use repo.write, so
    // the step is rejected at selection and never executed; the rest runs.
    const qa = await R.work.aiRun('QA should patch the pricing repository and run the tests');
    const qTask = qa.tasks[0] ? R.work.task(qa.tasks[0].id) : null;
    out.qa = {
      ok: qa.ok, status: qa.status,
      rejected: qa.plan ? qa.plan.rejected.map(x => ({ tool: x.tool || null, reason: x.reason })) : [],
      chosen: qa.plan ? qa.plan.steps.map(s => s.tool) : [],
      tools: qTask ? qTask.toolCalls.map(c => c.tool) : [],
      testFailed: qTask ? ((qTask.toolCalls.filter(c => c.tool === 'test.run').pop() || {}).result || {}).failed : null,
      verificationPass: qa.verification ? qa.verification.pass : null
    };
    let direct = null;
    try { await R.work.callTool('code.patch', { path: 'src/pricing.js', find: 'a', replace: 'b' }, { employee: 'qa-engineer', approval: { by: 'project-manager' } }); direct = 'allowed'; }
    catch (e) { direct = e.code || e.message; }
    out.direct = direct;

    // A sensitive external action: it needs the user's approval before it runs.
    window.__extCalls = 0;
    R.work.registerTool({ name: 'external.publish', label: 'Publish externally', permission: 'repo.read', approval: true, sensitive: true, run: async (args) => { window.__extCalls++; return { published: true, channel: args.channel || 'internal' }; } });
    const waiting = await R.work.aiRun('publish the external announcement');
    const wTask = waiting.tasks[0] ? R.work.task(waiting.tasks[0].id) : null;
    out.waiting = {
      ok: waiting.ok, status: waiting.status,
      pending: waiting.pendingApprovals.map(p => p.tool),
      extCalls: window.__extCalls,
      taskStatus: wTask ? wTask.status : null,
      blocker: wTask && wTask.blockers.length ? wTask.blockers[wTask.blockers.length - 1].note : null,
      workerState: R.work.workerState('software-engineer').state
    };
    const resumed = await R.work.aiResume(waiting.id, { approvals: { 'external.publish': true }, approvedBy: 'user' });
    const rTask = resumed.tasks[0] ? R.work.task(resumed.tasks[0].id) : null;
    out.resumed = {
      ok: resumed.ok, status: resumed.status,
      extCalls: window.__extCalls,
      taskStatus: rTask ? rTask.status : null,
      evidence: rTask ? rTask.evidence.map(e => e.kind) : [],
      approvalBy: rTask && rTask.approval ? rTask.approval.by : null,
      verificationPass: resumed.verification ? resumed.verification.pass : null,
      workerState: R.work.workerState('software-engineer').state
    };
    const workers = R.work.workers();
    out.workers = workers.map(w => ({ role: w.role, state: w.executionState, tools: w.availableTools.length, hasTask: !!w.currentTask }));
    out.errors = R.errors;
    return out;
  });
  expect(r.errors).toEqual([]);
  // I
  expect(r.qa.rejected.some(x => x.tool === 'code.patch' && /repo\.write/.test(x.reason))).toBe(true);
  expect(r.qa.chosen).not.toContain('code.patch');
  expect(r.qa.tools).not.toContain('code.patch');
  expect(r.qa.tools).toContain('test.run');
  expect(r.qa.testFailed).toBeGreaterThan(0);
  expect(r.qa.verificationPass).toBe(false);
  expect(r.qa.status).toBe('failed');
  expect(r.direct).toBe('permission');
  // Sensitive action waiting for user approval.
  expect(r.waiting.ok).toBe(false);
  expect(r.waiting.status).toBe('waiting-approval');
  expect(r.waiting.pending).toEqual([['external.publish']]);
  expect(r.waiting.extCalls).toBe(0);
  expect(r.waiting.taskStatus).toBe('blocked');
  expect(r.waiting.blocker).toContain('approval needed for external.publish');
  expect(r.waiting.workerState).toBe('waiting');
  expect(r.resumed.ok).toBe(true);
  expect(r.resumed.status).toBe('completed');
  expect(r.resumed.extCalls).toBe(1);
  expect(r.resumed.taskStatus).toBe('completed');
  expect(r.resumed.evidence).toContain('user-approval');
  expect(r.resumed.approvalBy).toBe('project-manager');
  expect(r.resumed.verificationPass).toBe(true);
  expect(r.resumed.workerState).toBe('completed');
  expect(r.workers.length).toBe(10);
  expect(r.workers.map(w => w.role)).toContain('cybersecurity-expert');
});
