import { test, expect } from '@playwright/test';
import { boot } from './helpers.js';

/* Character validation suite and performance budget dashboard (ticket 8575b17e):
   the 20 mission checks run against the live room with per-check pass/fail
   evidence, three scalability profiles are measured against their character
   budgets, evidence screenshots are recorded as test artifacts, and the
   dashboard page renders the saved reports. */
test('character validation: 20 mission checks pass with evidence and performance budgets hold per profile', async ({ page }, testInfo) => {
  test.setTimeout(900000);
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e && e.message ? e.message : e)));
  const errors = await boot(page, 'low');
  expect(errors).toEqual([]);

  const meta = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    return { checks: R.characterChecks(), profile: R.runtime && R.runtime.profile ? R.runtime.profile.id : null };
  });
  expect(meta.checks.length).toBe(20);
  expect(meta.checks.map((c) => c.id)).toEqual(Array.from({ length: 20 }, (_, i) => 'CHK-' + String(i + 1).padStart(2, '0')));
  for (const c of meta.checks) { expect(c.label).toBeTruthy(); expect(c.criterion).toBeTruthy(); }

  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    const report = await R.runCharacterValidation();
    const perf = R.perfBudgetReport();
    return { report, perf, last: !!R.lastValidation(), errors: R.errors.slice(0, 5) };
  });
  expect(r.errors).toEqual([]);
  expect(r.last).toBe(true);
  const rep = r.report;
  expect(rep.count).toBe(20);
  expect(rep.checks.length).toBe(20);
  expect(rep.fail, 'failing checks: ' + JSON.stringify(rep.checks.filter((c) => !c.pass).map((c) => ({ id: c.id, detail: c.detail })))).toBe(0);
  expect(rep.pass).toBe(20);
  expect(rep.allPass).toBe(true);
  expect(rep.profile).toBe('low');
  expect(rep.criteria.length).toBe(20);
  for (const c of rep.checks) {
    expect(c.pass, c.id + ' ' + c.label + ': ' + c.detail + ' ' + JSON.stringify(c.measured)).toBe(true);
    expect(c.detail, c.id + ' detail').toBeTruthy();
    expect(c.criterion, c.id + ' criterion').toBeTruthy();
    expect(c.measured !== null || c.evidence !== null, c.id + ' evidence').toBe(true);
    expect(c.threshold, c.id + ' threshold').toBeTruthy();
  }
  const byKey = {};
  for (const c of rep.checks) byKey[c.key] = c;
  for (const key of ['idle', 'walking', 'running', 'sprint', 'turning', 'startStop', 'jumping', 'landing', 'slope', 'stairs',
    'footIk', 'objectInteraction', 'sitStand', 'facial', 'lipSync', 'npcSocial', 'crowd', 'physicsRecovery', 'secondary', 'performance']) {
    expect(byKey[key], key + ' check').toBeTruthy();
  }
  expect(rep.budget.withinBudget, 'validation perf budget: ' + JSON.stringify(rep.budget.failed)).toBe(true);
  // Measured values are real numbers, not placeholders.
  expect(byKey.slope.measured.climbed).toBeGreaterThan(0.6);
  expect(byKey.stairs.measured.climbed).toBeGreaterThan(0.4);
  expect(byKey.footIk.measured.contacts).toBeGreaterThanOrEqual(3);
  expect(byKey.footIk.measured.slipP95).toBeLessThanOrEqual(0.02);
  expect(byKey.objectInteraction.measured.completed).toBe(true);
  expect(byKey.sitStand.measured.returned).toBe(true);
  expect(byKey.facial.measured.layerGone).toBe(true);
  expect(byKey.lipSync.measured.both).toBeGreaterThanOrEqual(2);
  expect(byKey.npcSocial.measured.entries).toBe(2);
  expect(byKey.physicsRecovery.measured.clearMin).toBeGreaterThanOrEqual(-0.01);
  expect(byKey.footIk.detail).toMatch(/slip p95/);
  expect(byKey.performance.measured.farProxies).toBeGreaterThanOrEqual(1);

  // Evidence screenshots recorded as test artifacts and attached to the report.
  await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    R.simulate(0.8, { input: { f: 0, s: 0, sprint: false, canMove: true, yaw: 0, crouch: false, jump: false } });
  });
  const files = [];
  const f1 = testInfo.outputPath('evidence-01-room-idle.png');
  await page.screenshot({ path: f1 });
  files.push('evidence-01-room-idle.png');
  const jumped = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.simulate(0.05, { input: { f: 0, s: 0, sprint: false, canMove: true, yaw: 0, crouch: false, jump: true } });
    R.simulate(0.3, { input: { f: 0, s: 0, sprint: false, canMove: true, yaw: 0, crouch: false, jump: false } });
    const p = R.runtime.player;
    return { jumpY: +(p.jumpY || 0).toFixed(2), anim: p.anim.current };
  });
  const f2 = testInfo.outputPath('evidence-02-jump.png');
  await page.screenshot({ path: f2 });
  files.push('evidence-02-jump.png');
  expect(jumped.anim).toBe('JumpAir');
  expect(jumped.jumpY).toBeGreaterThan(0.05);
  const interacted = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    const rt = R.runtime;
    const p = rt.player;
    const base = { f: 0, s: 0, sprint: false, canMove: true, yaw: 0, crouch: false, jump: false };
    R.simulate(0.8, { input: base });
    const ok = rt.startInteraction(p, 'wave', {});
    R.simulate(0.7, { input: base });
    return { ok, anim: p.anim.current };
  });
  const f3 = testInfo.outputPath('evidence-03-interaction.png');
  await page.screenshot({ path: f3 });
  files.push('evidence-03-interaction.png');
  expect(interacted.ok).toBe(true);
  const attached = await page.evaluate((list) => window.ONE_ROOM.attachValidationEvidence(list), files);
  expect(attached).toBe(true);
  const savedReport = await page.evaluate(() => window.ONE_ROOM.lastValidation().evidenceFiles);
  expect(savedReport).toEqual(files);

  // Performance profile sweep: LOW / MEDIUM / HIGH measured against their budgets.
  const sweep = await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    const rows = await R.runPerfProfileSweep();
    return { rows, after: R.runtime && R.runtime.profile ? R.runtime.profile.id : null, report: R.perfBudgetReport(), errors: R.errors.slice(0, 5) };
  });
  expect(sweep.errors).toEqual([]);
  expect(sweep.rows.length).toBe(3);
  expect(sweep.rows.map((r) => r.profile)).toEqual(['low', 'medium', 'high']);
  for (const row of sweep.rows) {
    expect(row.withinBudget, row.profile + ' budget failed: ' + JSON.stringify(row.failed) + ' ' + JSON.stringify(row.measured)).toBe(true);
    expect(row.rows.length).toBe(14);
    expect(row.measuredRows).toBeGreaterThanOrEqual(7);
    expect(row.passed).toBe(row.measuredRows);
    expect(row.measured.skinnedMeshes).toBeGreaterThan(0);
    expect(row.measured.bones).toBeGreaterThan(0);
    expect(row.measured.characters).toBeGreaterThanOrEqual(10);
    for (const key of ['simMsP95', 'animMsP95', 'physicsMsP95', 'crowdMsP95', 'aiMsP95', 'facialMsP95']) {
      expect(Number.isFinite(row.measured[key]), row.profile + ' ' + key).toBe(true);
    }
  }
  expect(sweep.rows[0].rows.find((x) => x.key === 'characters').budget).toBeLessThan(sweep.rows[2].rows.find((x) => x.key === 'characters').budget);
  expect(sweep.rows[0].rows.find((x) => x.key === 'simMsP95').budget).toBeLessThan(sweep.rows[1].rows.find((x) => x.key === 'simMsP95').budget);
  expect(sweep.after).toBe('low');
  expect(sweep.report.scalability.length).toBe(3);
  expect(sweep.report.scalability.map((p) => p.id)).toEqual(['low', 'medium', 'high']);
  expect(sweep.report.scalability[0].farProxy).toBe(true);
  expect(sweep.report.scalability[0].maxNpc).toBeLessThan(sweep.report.scalability[2].maxNpc);
  // The population ceilings live with the scalability profiles (crowd budgets),
  // not in the character timing budget table.
  expect(sweep.report.scalability[0].maxNpc).toBe(16);
  expect(sweep.report.scalability[2].maxNpc).toBe(30);

  // Dashboard page renders the saved validation report and the profile budgets.
  const dashErrors = [];
  page.on('pageerror', (e) => dashErrors.push(String(e && e.message ? e.message : e)));
  await page.goto('/character-dashboard.html');
  await page.waitForFunction(() => window.CHARACTER_DASHBOARD && window.CHARACTER_DASHBOARD.ready === true, null, { timeout: 60000 });
  const dash = await page.evaluate(() => {
    const D = window.CHARACTER_DASHBOARD;
    const rep = D.report();
    const perf = D.perfReport();
    return {
      checks: rep ? rep.count : 0, pass: rep ? rep.pass : 0, fail: rep ? rep.fail : null,
      files: rep && rep.evidenceFiles ? rep.evidenceFiles.slice() : [],
      profiles: perf && perf.rows ? perf.rows.map((r) => r.profile) : [],
      rows: document.querySelectorAll('#cdChecks .val-row').length,
      passRows: document.querySelectorAll('#cdChecks .val-row[data-status="PASS"]').length,
      scaleRows: document.querySelectorAll('#cdScalability .scale-row').length,
      perfProfiles: document.querySelectorAll('#cdPerf .perf-profile').length,
      perfMarkup: document.querySelectorAll('#cdPerf .perf-profile[data-status="PASS"]').length,
      validationMeta: (document.getElementById('cdValidationMeta') || {}).textContent || '',
      perfMeta: (document.getElementById('cdPerfMeta') || {}).textContent || '',
      errors: D.errors.slice(0, 3)
    };
  });
  expect(pageErrors.filter(Boolean)).toEqual([]);
  expect(dashErrors).toEqual([]);
  expect(dash.errors).toEqual([]);
  expect(dash.checks).toBe(20);
  expect(dash.pass).toBe(20);
  expect(dash.fail).toBe(0);
  expect(dash.files).toEqual(files);
  expect(dash.profiles).toEqual(['low', 'medium', 'high']);
  expect(dash.rows).toBe(20);
  expect(dash.passRows).toBe(20);
  expect(dash.scaleRows).toBe(3);
  expect(dash.perfProfiles).toBe(3);
  expect(dash.perfMarkup).toBe(3);
  expect(dash.validationMeta).toMatch(/20 checks · 20 PASS · 0 FAIL/);
  expect(dash.perfMeta).toMatch(/3 profiles measured/);
  expect(await page.locator('#cdEvidence').textContent()).toContain('evidence-01-room-idle.png');
  expect(await page.locator('#cdValidationSummary .dash-score').first().textContent()).toContain('20/20');
});
