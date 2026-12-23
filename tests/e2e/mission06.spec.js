import { test, expect } from '@playwright/test';
import { boot } from './helpers.js';

/* Mission 06 — autonomous employee intelligence and real work execution.

   These tests drive the real room and the real tools: the controlled
   repository is patched, committed and tested inside an isolated Web Worker,
   the served repository is fetched and scanned from the same origin, and the
   workforce telemetry is measured from the live runtime. Nothing here is
   completed because an animation played. */
test.describe.configure({ mode: 'serial' });

async function open(page) {
  await boot(page, 'low');
  await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    R.work.reset();
  });
}

test('Mission 06 workflow: CEO assigns, PM breaks down, SWE changes the repo, QA finds and verifies the fix, PM closes', async ({ page }) => {
  test.setTimeout(900000);
  await open(page);
  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    const res = await R.work.runWorkflow();
    const snap = R.work.snapshot();
    const byId = Object.fromEntries(snap.tasks.map(t => [t.id, t]));
    const ids = { root: res.root, swe: res.subtasks[0], qa: res.subtasks[1], defect: res.defect };
    const preview = {};
    for (const [k, id] of Object.entries(ids)) {
      const t = byId[id];
      preview[k] = {
        id, title: t && t.title, status: t && t.status, assignee: t && t.assignee,
        watcher: t && t.review && t.review.reviewer, closedBy: t && t.closedBy,
        review: t && t.review, deliverables: t && t.deliverables.map(d => d.kind),
        evidence: t && t.evidence.map(e => e.kind), toolCalls: t && t.toolCalls.map(c => ({ tool: c.tool, ok: c.ok, result: c.result })),
        steps: t && t.steps.map(s => ({ key: s.key, status: s.status, tool: s.tool }))
      };
    }
    return {
      ok: res.ok, offline: res.offline, testsBefore: res.testsBefore, testsAfter: res.testsAfter,
      trace: res.trace.map(t => t.step), ids, preview, counts: snap.counts,
      activity: snap.activity, workflows: snap.workflows,
      provider: snap.provider, workOffline: snap.offline, errors: R.errors
    };
  });
  expect(r.errors).toEqual([]);
  expect(r.ok, 'the workflow did not complete').toBe(true);
  expect(r.offline, 'the workflow must run offline').toBe(true);
  expect(r.workOffline).toBe(true);

  // 4 real test runs: the first QA run fails, the second passes.
  expect(r.testsBefore, 'the first QA test run must report the real failure').toBeTruthy();
  expect(r.testsBefore.failed, 'the defect must fail real tests').toBeGreaterThan(0);
  expect(r.testsAfter.total, 'the pricing suite size').toBe(6);
  expect(r.testsAfter.pass, 'the corrected code must pass the suite').toBe(true);
  expect(r.testsAfter.passed).toBe(6);
  expect(r.testsAfter.failed).toBe(0);

  // Every task has an owner, an objective, steps, tool calls, deliverables/evidence, a review and a status.
  expect(r.preview.root.status).toBe('completed');
  expect(r.preview.root.closedBy).toBe('ceo');
  expect(r.preview.root.review.accepted).toBe(true);
  expect(r.preview.root.review.reviewer).toBe('ceo');
  expect(r.preview.swe.status).toBe('completed');
  expect(r.preview.swe.assignee).toBe('software-engineer');
  expect(r.preview.swe.review.reviewer).not.toBe('software-engineer');
  expect(r.preview.qa.status).toBe('completed');
  expect(r.preview.qa.assignee).toBe('qa-engineer');
  expect(r.preview.defect.status).toBe('completed');
  expect(r.preview.defect.assignee).toBe('software-engineer');
  expect(r.preview.defect.review.reviewer).toBe('qa-engineer');
  // QA's consultation with the engineer is attached to the defect task as
  // evidence: a work conversation that produces an actionable result.
  expect(r.preview.defect.evidence, 'the defect task should carry the consultation evidence').toContain('consultation');
  expect(r.activity.some(a => a.action === 'consulted' && a.employee === 'qa-engineer')).toBe(true);
  for (const k of ['root', 'swe', 'qa', 'defect']) {
    const t = r.preview[k];
    expect(t.title, k + ' title').toBeTruthy();
    expect(t.deliverables.length, k + ' deliverables').toBeGreaterThan(0);
    expect(t.evidence.length, k + ' evidence').toBeGreaterThan(0);
    expect(t.review, k + ' review').toBeTruthy();
    expect(t.review.reviewer, k + ' reviewer must differ from assignee').not.toBe(t.assignee);
  }
  // The SWE really changed the repository: two patches, two commits, a diff and the failing->passing evidence.
  const sweTools = r.preview.swe.toolCalls.map(c => c.tool);
  expect(sweTools).toContain('repo.read');
  expect(sweTools).toContain('code.patch');
  expect(sweTools).toContain('git.commit');
  const patchCalls = r.preview.swe.toolCalls.filter(c => c.tool === 'code.patch');
  expect(patchCalls.length).toBe(1);
  expect(patchCalls[0].ok).toBe(true);
  expect(patchCalls[0].result.unified).toContain('--- a/src/pricing.js');
  expect(patchCalls[0].result.unified).toContain('+++ b/src/pricing.js');
  const defectTools = r.preview.defect.toolCalls.map(c => c.tool);
  expect(defectTools).toContain('code.patch');
  expect(defectTools).toContain('test.run');
  const fixTest = r.preview.defect.toolCalls.find(c => c.tool === 'test.run');
  expect(fixTest.result.pass).toBe(true);
  // QA ran the real suite and reported the actual errors.
  const qaTests = r.preview.qa.toolCalls.filter(c => c.tool === 'test.run');
  expect(qaTests.length).toBeGreaterThan(0);
  expect(qaTests[0].result.failed).toBeGreaterThan(0);
  expect(qaTests[0].result.results.some(x => !x.pass && /got 2\.12/.test(x.error || ''))).toBe(true);

  // Every employee's contribution is in the workforce activity history.
  const actors = new Set(r.activity.map(a => a.employee));
  for (const who of ['ceo', 'project-manager', 'software-engineer', 'qa-engineer']) {
    expect(actors.has(who), 'activity history is missing ' + who).toBe(true);
  }
  expect(r.activity.some(a => a.action === 'completed' && a.taskId === r.ids.root)).toBe(true);
  expect(r.activity.some(a => a.action === 'review-accepted' && a.employee === 'qa-engineer')).toBe(true);
  expect(r.counts.completed).toBeGreaterThanOrEqual(4);
  console.log('M06 WORKFLOW ' + JSON.stringify({ ids: r.ids, testsBefore: r.testsBefore, testsAfter: r.testsAfter, trace: r.trace, actors: [...actors] }));
});

test('a failing provider falls back to the local deterministic plan', async ({ page }) => {
  test.setTimeout(900000);
  await open(page);
  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    R.work.setProvider(async () => { throw new Error('provider unreachable'); });
    const res = await R.work.runWorkflow();
    const snap = R.work.snapshot();
    R.work.setProvider(null);
    return { ok: res.ok, testsAfter: res.testsAfter, provider: snap.provider, offlineAfterReset: (R.work.setProvider(null), R.work.snapshot().offline), errors: R.errors };
  });
  expect(r.errors).toEqual([]);
  expect(r.ok).toBe(true);
  expect(r.testsAfter.pass).toBe(true);
  expect(r.provider.configured).toBe(true);
  expect(r.provider.calls).toBeGreaterThan(0);
  expect(r.provider.failures).toBeGreaterThan(0);
  expect(r.provider.lastError).toContain('provider unreachable');
  expect(r.offlineAfterReset).toBe(true);
});

test('duplicate execution is prevented and cancellation, timeout and recovery work', async ({ page }) => {
  test.setTimeout(900000);
  await open(page);
  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    const out = {};
    // 1. Duplicate execution: two concurrent runs of one task execute it once.
    const t = R.work.createTask({
      title: 'Change the pricing discount rounding', objective: 'Round the discount to cents.', acceptance: ['a patch applies', 'tests pass'],
      assignee: 'software-engineer', creator: 'project-manager', activity: 'coding'
    });
    R.work.approve(t.id, 'project-manager');
    const p1 = R.work.run(t.id);
    const p2 = R.work.run(t.id);
    out.samePromise = p1 === p2;
    await Promise.all([p1, p2]);
    const task = R.work.task(t.id);
    out.duplicate = { status: task.status, patches: task.toolCalls.filter(c => c.tool === 'code.patch').length, tests: task.toolCalls.filter(c => c.tool === 'test.run').length, commits: task.toolCalls.filter(c => c.tool === 'git.commit').length };

    // A clean team workspace and a fresh controlled repository for the rest.
    R.work.reset();
    R.work.registerTool({ name: 'slow.op', label: 'Slow operation', permission: 'repo.read', approval: false, run: () => new Promise(() => {}) });

    // 2. A host-supplied slow tool, a timeout and a provider plan.
    const t2 = R.work.createTask({ title: 'Slow task', objective: 'Waits forever', acceptance: ['done'], assignee: 'software-engineer', creator: 'project-manager' });
    R.work.approve(t2.id, 'project-manager');
    R.work.setProvider(async () => ({ deliverable: 'slow', steps: [{ key: 'slow', tool: 'slow.op', args: {} }] }));
    let timeoutErr = null;
    try { await R.work.run(t2.id, { timeoutMs: 40 }); } catch (e) { timeoutErr = { code: e.code, message: e.message }; }
    const afterTimeout = R.work.task(t2.id);
    out.timeout = { error: timeoutErr, status: afterTimeout.status, blockers: afterTimeout.blockers.length, running: R.work.snapshot().running.length };

    // 3. Recovery after the timeout: the provider is gone, the local plan runs.
    R.work.setProvider(null);
    const recovered = await R.work.recover(t2.id);
    const afterRecover = R.work.task(t2.id);
    out.recover = { status: afterRecover.status, tools: afterRecover.toolCalls.map(c => c.tool), recoveredStatus: recovered.status };

    // 4. Cancellation: a running task is aborted, its worker terminated, the task marked cancelled.
    const t3 = R.work.createTask({ title: 'Cancel me', objective: 'Slow', acceptance: ['done'], assignee: 'software-engineer', creator: 'project-manager' });
    R.work.approve(t3.id, 'project-manager');
    R.work.setProvider(async () => ({ deliverable: 'slow', steps: [{ key: 'slow', tool: 'slow.op', args: {} }] }));
    const p3 = R.work.run(t3.id);
    R.work.cancel(t3.id, 'cancelled by the team');
    let cancelCode = null;
    try { await p3; } catch (e) { cancelCode = e.code || null; }
    const afterCancel = R.work.task(t3.id);
    out.cancel = { code: cancelCode, status: afterCancel.status, running: R.work.snapshot().running.length };
    R.work.setProvider(null);

    // 5. A cancelled task can be recovered from the pristine fixture.
    const rec2 = await R.work.recover(t3.id);
    out.recoverAfterCancel = { status: R.work.task(t3.id).status, tools: R.work.task(t3.id).toolCalls.map(c => c.tool), returned: rec2.status };

    // 6. A dependent task cannot start before its dependency is submitted.
    const parent = R.work.createTask({ title: 'Parent', objective: 'Parent', acceptance: ['done'], assignee: 'software-engineer', creator: 'project-manager' });
    const dep = R.work.createTask({ title: 'Depending task', objective: 'Waits', acceptance: ['done'], assignee: 'qa-engineer', creator: 'project-manager', dependencies: [parent.id] });
    R.work.task(dep.id).dependencies = [parent.id];
    let depCode = null;
    try { await R.work.run(dep.id); } catch (e) { depCode = e.code || null; }
    out.dependency = { code: depCode };
    return Object.assign(out, { errors: R.errors });
  });
  expect(r.errors).toEqual([]);
  expect(r.samePromise, 'a second run returned a different execution').toBe(true);
  expect(r.duplicate.status).toBe('submitted');
  expect(r.duplicate.patches, 'the patch step must run once').toBe(1);
  expect(r.duplicate.tests, 'the test step must run once').toBe(1);
  expect(r.duplicate.commits, 'the commit step must run once').toBe(1);
  expect(r.timeout.error, 'a step that never settles must time out').toBeTruthy();
  expect(r.timeout.error.code).toBe('timeout');
  expect(r.timeout.status).toBe('blocked');
  expect(r.timeout.blockers).toBeGreaterThan(0);
  expect(r.recover.status).toBe('submitted');
  expect(r.recover.tools).toContain('code.patch');
  expect(r.cancel.code).toBe('cancelled');
  expect(r.cancel.status).toBe('cancelled');
  expect(r.cancel.running).toBe(0);
  expect(r.recoverAfterCancel.status).toBe('submitted');
  expect(r.recoverAfterCancel.tools).toContain('code.patch');
  expect(r.dependency.code).toBe('dependency');
});

test('permissions, approvals and independence are enforced', async ({ page }) => {
  test.setTimeout(900000);
  await open(page);
  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    const out = {};
    const t = R.work.createTask({ title: 'Pricing change', objective: 'Change the rounding', acceptance: ['patch applies'], assignee: 'software-engineer', creator: 'project-manager' });
    const args = { path: 'src/pricing.js', find: '  const discount = Math.round(amount * percent / 100);', replace: '  const discount = roundMoney(amount * percent / 100);' };
    // QA has no repo.write permission.
    try { await R.work.callTool('code.patch', args, { employee: 'qa-engineer', approval: { by: 'project-manager' } }); out.qaPatch = 'allowed'; }
    catch (e) { out.qaPatch = e.code || e.message; }
    // The engineer has the permission but no approval yet.
    try { await R.work.callTool('code.patch', args, { employee: 'software-engineer' }); out.noApproval = 'allowed'; }
    catch (e) { out.noApproval = e.code || e.message; }
    // The engineer cannot approve their own write (no task.approve permission).
    try { R.work.approve(t.id, 'software-engineer'); out.selfApprove = 'allowed'; }
    catch (e) { out.selfApprove = e.code || e.message; }
    // A reviewer cannot review their own task.
    const own = R.work.createTask({ title: 'Own task', objective: 'x', acceptance: ['y'], assignee: 'project-manager', creator: 'ceo' });
    R.work.submit(own.id, 'project-manager', { deliverables: [], evidence: [{ kind: 'note', title: 'done' }], note: 'done' });
    try { R.work.review(own.id, 'project-manager', { accepted: true, note: 'lgtm' }); out.selfReview = 'allowed'; }
    catch (e) { out.selfReview = e.code || e.message; }
    // Completion refuses without evidence and an accepted review.
    const bare = R.work.createTask({ title: 'Bare', objective: 'x', acceptance: ['y'], assignee: 'software-engineer', creator: 'project-manager' });
    try { R.work.complete(bare.id, 'project-manager'); out.completeBare = 'allowed'; }
    catch (e) { out.completeBare = { code: e.code, message: e.message }; }
    // With the PM's approval the engineer's real patch succeeds.
    R.work.approve(t.id, 'project-manager');
    const patched = await R.work.callTool('code.patch', args, { employee: 'software-engineer', approval: R.work.task(t.id).approval, taskId: t.id });
    out.approvedPatch = { path: patched.path, removed: patched.removed, added: patched.added, hasDiff: patched.unified.includes('+  const discount = roundMoney(amount * percent / 100);') };
    // Unknown tool and unpermitted provider tool are refused.
    try { await R.work.callTool('nope', {}, { employee: 'software-engineer' }); out.unknown = 'allowed'; } catch (e) { out.unknown = e.code || e.message; }
    return Object.assign(out, { errors: R.errors });
  });
  expect(r.errors).toEqual([]);
  expect(r.qaPatch).toBe('permission');
  expect(r.noApproval).toBe('approval');
  expect(r.selfApprove).toBe('permission');
  expect(r.selfReview).toBe('self-review');
  expect(r.completeBare.code).toBe('criteria');
  expect(r.completeBare.message).toContain('no evidence');
  expect(r.approvedPatch.path).toBe('src/pricing.js');
  expect(r.approvedPatch.hasDiff).toBe(true);
  expect(r.unknown).toBe('unknown-tool');
});

test('profession tools execute for real against the served repository and the live telemetry', async ({ page }) => {
  test.setTimeout(900000);
  await open(page);
  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    const out = {};
    // A researcher inspects the real served source file.
    const inspect = await R.work.callTool('repo.inspect', { path: 'src/character/roster.js' }, { employee: 'ai-researcher' });
    out.inspect = { lines: inspect.lines, functions: inspect.functions, hash: inspect.hash, exports: inspect.exports.length, source: inspect.source };
    // A researcher reads a real served document and its sections.
    const doc = await R.work.callTool('research.source', { path: 'docs/WORKFORCE.md' }, { employee: 'ai-researcher' });
    out.research = { lines: doc.lines, sections: doc.sections.length, hash: doc.hash, first: doc.sections[0] && doc.sections[0].title };
    // Security scans real served files and reports line-numbered findings.
    const scan = await R.work.callTool('security.scan', { paths: ['src/character/work/fixture.js', 'src/character/work/tools.js'] }, { employee: 'cybersecurity-expert' });
    out.security = { scanned: scan.scanned, total: scan.counts.total, sample: scan.findings.slice(0, 3) };
    // The data scientist measures the live workforce telemetry.
    const data = await R.work.callTool('data.analyse', {}, { employee: 'data-scientist' });
    out.data = { sample: data.sample, needsMean: data.needsMean, decisions: data.decisions, reproducible: data.reproducible };
    // A finding needs a source to be published.
    let noSource = null;
    try { await R.work.callTool('knowledge.publish', { title: 'No source' }, { employee: 'ai-researcher' }); } catch (e) { noSource = e.message; }
    const pub = await R.work.callTool('knowledge.publish', { title: 'Model confidence wall', summary: 'The wall reports 0.94 alignment across 184 tasks.', sources: [{ path: 'docs/WORKFORCE.md', line: 1 }], tags: ['research'] }, { employee: 'ai-researcher' });
    out.knowledge = { id: pub.item.id, count: pub.count, noSource };
    // QA cannot run the security scan; the security lead can.
    let qaScan = null;
    try { await R.work.callTool('security.scan', { paths: ['index.html'] }, { employee: 'qa-engineer' }); } catch (e) { qaScan = e.code || e.message; }
    out.qaScan = qaScan;
    out.tools = R.work.tools().map(t => t.name);
    out.snapshotTools = R.work.snapshot().tools.calls;
    return Object.assign(out, { errors: R.errors });
  });
  expect(r.errors).toEqual([]);
  expect(r.inspect.lines, 'the real roster source must be read').toBeGreaterThan(200);
  expect(r.inspect.functions).toBeGreaterThan(3);
  expect(r.inspect.hash).toMatch(/^[0-9a-f]{8}$/);
  expect(r.inspect.source).toBe('served-repository');
  expect(r.research.lines).toBeGreaterThan(100);
  expect(r.research.sections).toBeGreaterThan(4);
  expect(r.security.scanned).toBe(2);
  expect(r.security.total, 'the scan must find the real patterns').toBeGreaterThan(0);
  expect(r.security.sample[0].line).toBeGreaterThan(0);
  expect(r.data.sample).toBe(10);
  expect(typeof r.data.needsMean.focus).toBe('number');
  expect(r.data.reproducible).toBe(true);
  expect(r.knowledge.id).toMatch(/^K-\d+$/);
  expect(r.knowledge.noSource).toContain('source');
  expect(r.qaScan).toBe('permission');
  expect(r.tools).toEqual(expect.arrayContaining(['repo.read', 'code.patch', 'test.run', 'git.commit', 'repo.inspect', 'research.source', 'security.scan', 'data.analyse', 'knowledge.publish']));
  expect(r.snapshotTools).toBeGreaterThan(3);
});

test('an employee executing a real task reflects its activity in the room and in the debug state', async ({ page }) => {
  test.setTimeout(900000);
  await open(page);
  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    R.restage();
    for (let i = 0; i < 30; i++) { R.simulate(0.5); if (R.runtime.list.filter(c => c.employee).every(c => c.sm && c.sm.currentName === 'atStation')) break; }
    // The SWE is seated. Start a real task and look at the runtime while it runs.
    const t = R.work.createTask({ title: 'Change the pricing discount rounding', objective: 'Round the discount to cents.', acceptance: ['patch applies', 'tests pass'], assignee: 'software-engineer', creator: 'project-manager', activity: 'coding' });
    R.work.approve(t.id, 'project-manager');
    const vis = [];
    const p = R.work.run(t.id);
    for (let i = 0; i < 6; i++) {
      const v = R.work.visualFor('software-engineer');
      if (v) vis.push({ taskId: v.taskId, activity: v.activity, anim: v.anim, label: v.label });
      await new Promise(res => setTimeout(res, 5));
    }
    const result = await p;
    const after = R.work.visualFor('software-engineer');
    const ch = R.runtime.list.find(c => c.profile && c.profile.id === 'software-engineer');
    return { vis, after, status: result.status, employeeState: ch.sm.currentName, employeeAnim: ch.anim.current, workAnim: ch.workAnim || null, errors: R.errors };
  });
  expect(r.errors).toEqual([]);
  expect(r.status).toBe('submitted');
  expect(r.vis.length, 'no visible work activity was observed while the task ran').toBeGreaterThan(0);
  expect(r.vis.every(v => v.taskId)).toBe(true);
  expect(r.vis.some(v => v.anim === 'SitType' || v.anim === 'SitIdle' || v.anim === 'Present')).toBe(true);
  expect(r.after, 'the activity must clear when the task finishes').toBeNull();
  expect(r.employeeState).toBe('atStation');
  // The seated clip follows the real step activity (coding SitType, review
  // Present, research SitIdle); it is never an unrelated animation.
  expect(['SitType', 'SitIdle', 'Present']).toContain(r.employeeAnim);
});

test('workforce report carries the shared tasks, activity history and knowledge', async ({ page }) => {
  test.setTimeout(900000);
  await open(page);
  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    const res = await R.work.runWorkflow();
    const w = R.workforce;
    return {
      ok: res.ok, hasWork: !!w.work, counts: w.work && w.work.counts, toolCalls: w.work && w.work.toolCalls,
      deliverables: w.work && w.work.deliverables, evidence: w.work && w.work.evidence,
      activity: w.work && w.work.activity.length, employees: w.employeeCount, brains: w.brains,
      errors: R.errors
    };
  });
  expect(r.errors).toEqual([]);
  expect(r.ok).toBe(true);
  expect(r.employees).toBe(10);
  expect(r.brains).toBe(15);
  expect(r.hasWork, 'workforce report should include the work system').toBe(true);
  expect(r.counts.completed).toBeGreaterThanOrEqual(4);
  expect(r.toolCalls).toBeGreaterThan(6);
  expect(r.deliverables).toBeGreaterThan(4);
  expect(r.evidence).toBeGreaterThan(4);
  expect(r.activity).toBeGreaterThan(10);
});
