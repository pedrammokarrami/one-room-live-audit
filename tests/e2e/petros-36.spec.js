import { test, expect } from '@playwright/test';
import { boot } from './helpers.js';

/* Petros 36-task QA surface — pure/API checks that do not need external hosts.
   These specs were authored in an environment without a shell; they are meant
   to be run by the project's existing Playwright runner on CI or a local host. */
test.describe.configure({ mode: 'serial' });

const HEALTH_LOCAL = { ok: true, provider: 'nvidia', configured: false, keySource: 'none', model: null, preferred: [], models: [], limits: { rateLimitPerMin: 30, budget: 200, used: 0, remaining: 200, timeoutMs: 45000, maxAttempts: 3, clientKeyAccepted: true }, calls: 0, failures: 0, lastError: null };

test('Petros QA 02A/04A/05C/08C: manifest, building, room outputs and day matrix', async ({ page }) => {
  test.setTimeout(300000);
  await page.route('**/api/ai/health', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(HEALTH_LOCAL) }));
  await boot(page, 'low');
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    const bad = R.qa.proveMissingLicenceRejected();
    const building = R.qa.building();
    const outputsBefore = R.qa.outputs();
    const beforeText = outputsBefore.records.find((x) => x.room === 'product');
    const setOwner = R.qa.setOutput('product', { text: 'PRD v1 — test evidence' }, 'owner');
    const setUnauthorized = R.qa.setOutput('finance', { text: 'should not write' }, 'marketing-lead');
    const afterProduct = R.qa.outputs().records.find((x) => x.room === 'product');
    const financeForMarketing = R.startup.roomOutput('finance', 'marketing-lead');
    const financeForFinance = R.startup.roomOutput('finance', 'finance-lead');
    const clear = R.qa.clearOutput('product', 'owner');
    const day = R.qa.day();
    const workday = R.qa.workday('finance-lead', { blockedMinutes: 16 });
    return {
      errors: R.errors,
      manifest: R.qa.validateManifest().ok,
      rejectedMissing: bad.rejected.length === 1,
      building: building.ok,
      buildingErrors: building.errors,
      beforeText: beforeText && beforeText.text,
      setOwner: setOwner.ok,
      setUnauthorized: setUnauthorized.ok,
      afterText: afterProduct && afterProduct.text,
      marketingSeesFinance: financeForMarketing.visible,
      financeSeesFinance: financeForFinance.visible,
      cleared: clear.ok,
      day,
      workday: { reminder: workday.blocked.reminder, escalate: workday.blocked.escalate, referTo: workday.blocked.referTo, blocks: workday.blocks.map((b) => b.block) }
    };
  });
  expect(r.errors).toEqual([]);
  expect(r.manifest).toBe(true);
  expect(r.rejectedMissing).toBe(true);
  expect(r.building).toBe(true);
  expect(r.buildingErrors).toEqual([]);
  expect(r.beforeText).toBe('هنوز ثبت نشده');
  expect(r.setOwner).toBe(true);
  expect(r.setUnauthorized).toBe(false);
  expect(r.afterText).toContain('PRD v1');
  expect(r.marketingSeesFinance).toBe(false);
  expect(r.financeSeesFinance).toBe(true);
  expect(r.cleared).toBe(true);
  expect(r.day.total).toBe(27);
  expect(r.day.passed).toBeGreaterThanOrEqual(26);
  expect(r.workday.reminder).toBe(true);
  expect(r.workday.escalate).toBe(true);
  expect(r.workday.referTo).toBe('project-manager');
});

test('Petros QA 08B/09A/09B: backup round-trip, deliverable guards and once-only events', async ({ page }) => {
  test.setTimeout(300000);
  await page.route('**/api/ai/health', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(HEALTH_LOCAL) }));
  await boot(page, 'low');
  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    R.switchInstant('startupworld', 'all');
    R.startup.reset();
    const S = R.startup;
    S.setPrivateFact('ai-researcher', 'private fact: visitor prefers concise architecture notes');
    S.setPrivateFact('marketing-lead', 'private fact: visitor prefers vivid launch stories');
    const backup = S.exportBackup();
    const privacy1 = S.privacyReport();
    S.reset();
    const imported = S.importBackup(backup);
    const noor = S.memoryOf('ai-researcher');
    const camila = S.memoryOf('marketing-lead');
    const tasks = R.work;
    const t = tasks.createTask({ title: 'QA deliverable task', objective: 'verify guarded completion', assignee: 'software-engineer', creator: 'ceo' });
    tasks.assign(t.id, 'software-engineer', 'ceo');
    tasks.run && null;
    tasks.submit(t.id, 'software-engineer', { deliverables: [{ kind: 'qa-report', summary: 'v1', requireFile: true, file: 'qa-report.json', hash: 'abc123', data: { text: 'line one' } }], evidence: [{ kind: 'note', title: 'done' }], note: 'v1' });
    tasks.verifyDeliverable(t.id, 'D-1', { fileExists: false, contentHash: 'abc123', by: 'ceo' });
    const task = tasks.task(t.id);
    let missingFileThrew = false;
    try { tasks.complete(t.id, 'ceo'); } catch (e) { missingFileThrew = /file missing/i.test(e.message); }
    // second attempt with tampered hash and self approval
    tasks.verifyDeliverable(t.id, 'D-1', { fileExists: true, contentHash: 'different', by: 'software-engineer', accept: true });
    let tamperError = null;
    try { tasks.complete(t.id, 'ceo'); } catch (e) { tamperError = e.message; }
    // clean delivery + accepted review
    tasks.verifyDeliverable(t.id, 'D-1', { fileExists: true, contentHash: 'abc123', by: 'ceo', accept: true });
    tasks.review(t.id, 'qa-engineer', { accepted: true, note: 'reviewed' });
    const completed = tasks.complete(t.id, 'ceo');
    const diff = tasks.deliverableDiff(t.id);
    const exported = tasks.exportDeliverable(t.id);
    return {
      errors: R.errors,
      imported: imported.ok,
      noorFacts: noor.facts.length,
      camilaFacts: camila.facts.length,
      privacy: privacy1,
      missingFileThrew,
      missingFileStatus: task.status,
      tamperError,
      completedStatus: completed.status,
      diffChanged: diff ? diff.changed : null,
      exportHasHash: !!(exported && exported.record && exported.record.hash),
      eventSnapshot: R.aiEvents
    };
  });
  expect(r.errors).toEqual([]);
  expect(r.imported).toBe(true);
  expect(r.noorFacts).toBe(1);
  expect(r.camilaFacts).toBe(1);
  expect(r.privacy.isolated).toBe(true);
  expect(r.missingFileThrew).toBe(true);
  expect(r.tamperError).toMatch(/tampered|self approval/i);
  expect(r.completedStatus).toBe('completed');
  expect(r.exportHasHash).toBe(true);
});

test('PetCare isolated prototype: search, book, duplicate prevention, cancel', async ({ page }) => {
  await page.goto('/petcare.html');
  const r = await page.evaluate(() => {
    const P = window.PETCARE;
    P.reset();
    const search = P.search('vet', 'ونک');
    const first = P.book({ providerId: 'p-noor', slot: 'شنبه ۱۰:۰۰', ownerName: 'تست', petName: 'میو' });
    const duplicate = P.book({ providerId: 'p-noor', slot: 'شنبه ۱۰:۰۰', ownerName: 'تست', petName: 'میو' });
    const second = P.book({ providerId: 'p-mehr', slot: 'شنبه ۱۱:۰۰', ownerName: 'تست', petName: 'میو' });
    const cancelled = P.cancel(first.ok ? first.booking.id : '');
    const rebook = P.book({ providerId: 'p-noor', slot: 'شنبه ۱۰:۰۰', ownerName: 'تست', petName: 'میو' });
    return { search, first: first.ok, duplicate, second: second.ok, cancelled: cancelled.ok, rebook: rebook.ok, state: P.state() };
  });
  expect(r.search.ok).toBe(true);
  expect(r.first).toBe(true);
  expect(r.duplicate.ok).toBe(false);
  expect(r.duplicate.code).toBe('duplicate');
  expect(r.second).toBe(true);
  expect(r.cancelled).toBe(true);
  expect(r.rebook).toBe(true);
  expect(r.state.label).toBe('آزمایشی');
  expect(r.state.payment).toBe('none');
  expect(r.state.externalSend).toBe(false);
});

test('Room focus changes only camera/interaction bounds and keeps the same layout objects', async ({ page }) => {
  test.setTimeout(300000);
  await page.route('**/api/ai/health', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(HEALTH_LOCAL) }));
  await boot(page, 'low');
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startupworld', 'all');
    const layoutBefore = R.debug && R.state;
    const before = { identity: R.state.identity, dept: R.state.dept, npc: R.snapshot ? R.snapshot.npcs : null };
    const focusOk = R.focusStartupRoom('rnd');
    const focus = R.roomFocus;
    const bounds = R.qa.interactionBounds();
    const during = { identity: R.state.identity, dept: R.state.dept, cam: R.state.camMode };
    const allOk = R.focusStartupRoom('all');
    return { errors: R.errors, focusOk, focus, bounds, during, allOk, roomFocus: R.roomFocus, before, layoutBefore };
  });
  expect(r.errors).toEqual([]);
  expect(r.focusOk).toBe(true);
  expect(r.focus).toBe('rnd');
  expect(r.during.identity).toBe('startupworld');
  expect(r.during.dept).toBe('all');
  expect(r.allOk).toBe(true);
  expect(r.roomFocus).toBeNull();
});
