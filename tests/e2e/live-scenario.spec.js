import { test, expect } from '@playwright/test';
import { boot, BOOT_TIMEOUT } from './helpers.js';

/* Live startup scenario — the built-in PetCare Hub website idea.

   Drives the real StartupOrg, TaskSystem, InteractionBus and WorkSystem from
   idea intake at the CEO to the final launch decision: every stage is a real
   task with deliverables/evidence/review, every room contributes, the live
   stage log is persisted and the HQ surface exposes the whole run. */
test.describe.configure({ mode: 'serial' });

const HEALTH_LOCAL = { ok: true, provider: 'nvidia', configured: false, keySource: 'none', model: null, preferred: [], models: [], limits: { rateLimitPerMin: 30, budget: 200, used: 0, remaining: 200, timeoutMs: 45000, maxAttempts: 3, clientKeyAccepted: true }, calls: 0, failures: 0, lastError: null };

async function openWorld(page) {
  await page.route('**/api/ai/health', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(HEALTH_LOCAL) }));
  await boot(page, 'low');
  await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    R.switchInstant('startupworld', 'all');
    R.startup.reset();
    await R.startup.initAI();
  });
}

test('Live scenario: PetCare Hub website runs from idea intake to CEO launch decision through all six rooms', async ({ page }) => {
  test.setTimeout(900000);
  await openWorld(page);
  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    const S = R.startup;
    const seen = [];
    const res = await S.runLiveScenario({ fast: true, onStage: (st) => seen.push({ key: st.key, status: st.status, role: st.role, room: st.room, taskId: st.taskId || null }) });
    const snap = S.snapshot();
    const wf = res.workflow;
    const tasks = (res.tasks || []).map((t) => ({
      id: t.id, title: t.title, status: t.status, assignee: t.assignee, parent: t.parent,
      deliverables: (t.deliverables || []).map((d) => ({ kind: d.kind, source: d.data ? d.data.source : null, text: d.data && d.data.text ? d.data.text : '' })),
      evidence: (t.evidence || []).length
    }));
    const hist = R.work.history({ limit: 250 });
    return {
      ok: res.ok, error: res.error || null, workflow: { id: wf.id, status: wf.status, domain: wf.domain, live: wf.live, activeStage: wf.activeStage, pendingSteps: wf.pendingSteps, completedSteps: wf.completedSteps, stageLog: wf.stageLog, dialogues: (wf.dialogues || []).length, reportId: wf.reportId },
      tasks, counts: snap.tasks.counts, total: snap.tasks.total, completed: snap.tasks.completed, open: snap.tasks.open, deliverables: snap.tasks.deliverables, evidence: snap.tasks.evidence,
      transfers: hist.filter((h) => h.action === 'transferred').map((h) => h.detail),
      conversations: snap.conversations.map((c) => ({ id: c.id, roles: c.roles, source: c.source, lines: c.lines.length })),
      report: snap.latestReport && { id: snap.latestReport.id, kind: snap.latestReport.kind, title: snap.latestReport.title, source: snap.latestReport.source, text: snap.latestReport.text, len: snap.latestReport.text.length },
      reportFull: res.report && res.report.text, decisions: snap.decisions.length, documents: snap.documents.length, knowledge: snap.knowledge.count,
      scenarios: S.scenarios(), seen, errors: R.errors
    };
  });
  expect(r.errors).toEqual([]);
  expect(r.ok).toBe(true);
  expect(r.error).toBeNull();
  expect(r.scenarios[0].id).toBe('petcare-website');
  expect(r.scenarios[0].title).toMatch(/PetCare Hub/);
  expect(r.workflow.id).toBe('WF-1');
  expect(r.workflow.status).toBe('completed');
  expect(r.workflow.domain).toBe('website');
  expect(r.workflow.live).toBe(true);
  expect(r.workflow.activeStage).toBeNull();
  expect(r.workflow.pendingSteps).toEqual([]);
  // 11 visible stages: intake, plan, 8 room stages (research, design, brand, spec, feasibility, development, finance, cs), report.
  expect(r.workflow.stageLog.length).toBe(11);
  expect(r.workflow.stageLog.map((s) => s.key)).toEqual(['intake', 'plan', 'research', 'design', 'brand', 'spec', 'feasibility', 'development', 'finance', 'cs', 'report']);
  for (const st of r.workflow.stageLog) {
    expect(st.status, st.key + ' status').toBe('done');
    expect(st.title, st.key + ' title').toBeTruthy();
    expect(st.role, st.key + ' role').toBeTruthy();
    expect(st.room, st.key + ' room').toBeTruthy();
    expect(st.summary, st.key + ' summary').toBeTruthy();
  }
  // Every one of the six rooms and every one of the nine specialists takes part.
  const rooms = new Set(r.workflow.stageLog.map((s) => s.room));
  for (const room of ['ceo', 'product', 'marketing', 'rnd', 'finance', 'support']) expect(rooms, 'missing room ' + room).toContain(room);
  const roles = new Set(r.workflow.stageLog.map((s) => s.role));
  for (const role of ['ceo', 'project-manager', 'marketing-lead', 'ux-designer', '3d-artist', 'ai-researcher', 'software-engineer', 'finance-lead', 'customer-success-lead']) {
    expect(roles, 'missing specialist ' + role).toContain(role);
  }
  // Live stage events arrived in order and included the active room hand-offs.
  const active = r.seen.filter((s) => s.status === 'active');
  expect(active.map((s) => s.key)).toEqual(['intake', 'plan', 'research', 'design', 'brand', 'spec', 'feasibility', 'development', 'finance', 'cs', 'report']);
  expect(active.filter((s) => s.room).map((s) => s.room)).toEqual(['ceo', 'product', 'marketing', 'product', 'product', 'product', 'rnd', 'rnd', 'finance', 'support', 'ceo']);
  expect(active.every((s) => s.taskId), 'every active stage is backed by a shared task').toBe(true);
  // 1 root + 8 room tasks, all completed with deliverables, evidence and independent review.
  expect(r.total).toBe(9);
  expect(r.completed).toBe(9);
  expect(r.open).toBe(0);
  expect(r.tasks.length).toBe(9);
  for (const t of r.tasks) {
    expect(t.status, t.id + ' status').toBe('completed');
    expect(t.deliverables.length, t.id + ' deliverables').toBeGreaterThan(0);
    expect(t.evidence, t.id + ' evidence').toBeGreaterThan(0);
    expect(t.title, t.id + ' title').toBeTruthy();
  }
  const byRole = Object.fromEntries(r.tasks.map((t) => [t.assignee, t]));
  for (const role of ['project-manager', 'marketing-lead', 'ux-designer', '3d-artist', 'ai-researcher', 'software-engineer', 'finance-lead', 'customer-success-lead']) {
    expect(byRole[role], 'missing task assigned to ' + role).toBeTruthy();
  }
  // Website deliverables are grounded in the PetCare idea, not generic text.
  for (const t of r.tasks) {
    if (t.parent === null) continue; // root is the CEO commission
    const text = t.deliverables.map((d) => d.text).join('\n');
    expect(text, t.title + ' should describe the pet-care website').toMatch(/pet|PetCare|website/i);
  }
  expect(r.transfers.length).toBeGreaterThanOrEqual(7);
  for (const to of ['marketing-lead', 'ux-designer', '3d-artist', 'ai-researcher', 'software-engineer', 'finance-lead', 'customer-success-lead']) {
    expect(r.transfers.some((x) => x.includes('-> ' + to)), 'missing transfer to ' + to).toBe(true);
  }
  expect(r.workflow.dialogues).toBe(9);
  expect(r.conversations.length).toBe(9);
  for (const c of r.conversations) expect(c.lines).toBe(4);
  expect(r.report).toBeTruthy();
  expect(r.report.kind).toBe('product-decision');
  expect(r.report.source).toBe('local');
  expect(r.report.text).toMatch(/PetCare Hub/i);
  expect(r.report.text).toMatch(/website/i);
  expect(r.report.text).toMatch(/provider/i);
  expect(r.report.text).toMatch(/APPROVE/i);
  expect(r.decisions).toBeGreaterThanOrEqual(3);
  expect(r.documents).toBeGreaterThanOrEqual(5);
  expect(r.knowledge).toBeGreaterThanOrEqual(1);
  expect(r.errors).toEqual([]);
  console.log('LIVE SCENARIO ' + JSON.stringify({ workflow: r.workflow.id, stages: r.workflow.stageLog.map((s) => s.key), tasks: r.total, completed: r.completed, dialogues: r.workflow.dialogues, transfers: r.transfers.length, report: r.report.id }));
});

test('Live scenario: HQ Work tab shows the live timeline, switches rooms with active stages and keeps the result after reload', async ({ page }) => {
  test.setTimeout(900000);
  await openWorld(page);
  await page.evaluate(() => { const R = window.ONE_ROOM; R.startup.openHQ(); R.startup.setTab('work'); });
  await expect(page.locator('#swPanel')).toBeVisible();
  await expect(page.locator('.sw-scenario-card')).toContainText('PetCare Hub');
  const btn = page.locator('[data-sw-action="run-scenario"]');
  await expect(btn).toBeVisible();
  await btn.click();
  await expect(page.locator('.sw-stage')).toHaveCount(11, { timeout: 15000 });
  await expect(page.locator('.sw-live-now')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.sw-stage.done')).toHaveCount(11, { timeout: 120000 });
  await expect(page.locator('.sw-progress i')).toHaveAttribute('style', /width:\s*100%/);
  await expect(page.locator('.sw-workflow')).toContainText('PetCare Hub');
  await expect(page.locator('.sw-workflow .sw-report')).toContainText('PRODUCT DECISION REPORT');
  const stateAfter = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    const S = R.startup;
    const snap = S.snapshot();
    return {
      identity: R.state.identity, dept: R.state.dept, panel: S.ui(),
      wf: snap.workflow && { id: snap.workflow.id, status: snap.workflow.status, live: snap.workflow.live, stages: snap.workflow.stageLog.map((s) => s.status), domain: snap.workflow.domain },
      tasks: snap.tasks.total, completed: snap.tasks.completed, report: snap.latestReport && { id: snap.latestReport.id, kind: snap.latestReport.kind },
      errors: R.errors
    };
  });
  expect(stateAfter.errors).toEqual([]);
  expect(stateAfter.identity).toBe('startupworld');
  expect(stateAfter.panel.open).toBe(true);
  expect(stateAfter.panel.tab).toBe('work');
  expect(stateAfter.wf).toEqual({ id: 'WF-1', status: 'completed', live: true, stages: Array(11).fill('done'), domain: 'website' });
  expect(stateAfter.tasks).toBe(9);
  expect(stateAfter.completed).toBe(9);
  expect(stateAfter.report.kind).toBe('product-decision');
  await page.reload();
  await page.waitForFunction(() => window.ONE_ROOM && window.ONE_ROOM.state.ready && window.ONE_ROOM.runtime && window.ONE_ROOM.runtime.ready, null, { timeout: BOOT_TIMEOUT });
  const afterReload = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    const S = R.startup;
    const snap = S.snapshot();
    return {
      wf: snap.workflow && { id: snap.workflow.id, status: snap.workflow.status, live: snap.workflow.live, domain: snap.workflow.domain, stages: snap.workflow.stageLog.map((s) => s.status) },
      tasks: snap.tasks.total, completed: snap.tasks.completed,
      report: snap.latestReport && { id: snap.latestReport.id, kind: snap.latestReport.kind, text: snap.latestReport.text.slice(0, 120) },
      errors: R.errors
    };
  });
  expect(afterReload.errors).toEqual([]);
  expect(afterReload.wf).toEqual({ id: 'WF-1', status: 'completed', live: true, domain: 'website', stages: Array(11).fill('done') });
  expect(afterReload.tasks).toBe(9);
  expect(afterReload.completed).toBe(9);
  expect(afterReload.report.kind).toBe('product-decision');
  expect(afterReload.report.text).toMatch(/PRODUCT DECISION REPORT/);
});
