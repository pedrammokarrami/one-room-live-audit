import { test, expect } from '@playwright/test';
import { boot } from './helpers.js';

test('identity review desk: three judges complete 10 blind cases and the summary reports pass/fail', async ({ page }) => {
  test.setTimeout(420000);
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e && e.message ? e.message : e)));

  await boot(page, 'low');
  const opened = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    try { localStorage.removeItem('oneRoom.reviewDesk.v1'); } catch (e) { /* ignore */ }
    return R.openReviewDesk();
  });
  expect(opened).toBe(true);
  await page.waitForSelector('#reviewDesk:not(.is-hidden)');

  // structure: judge switch, close, live frame, anonymous portrait cards
  expect(await page.locator('#reviewDesk [data-rd-judge]').count()).toBe(3);
  expect(await page.locator('#reviewDesk [data-rd-close]').count()).toBeGreaterThanOrEqual(1);
  expect(await page.locator('#helpReviewBtn').count()).toBe(1);
  const snap0 = await page.evaluate(() => window.ONE_ROOM.reviewDesk);
  expect(snap0.cases.length).toBe(10);
  expect(snap0.threshold).toBe(8);
  expect(snap0.activeJudge).toBe(1);
  expect(snap0.summary).toBe(false);
  expect(snap0.judges.map((j) => j.judge)).toEqual([1, 2, 3]);
  expect(snap0.judges.every((j) => j.answered === 0 && j.complete === false)).toBe(true);
  expect(snap0.cases[0].candidates).toContain(snap0.cases[0].targetId);
  expect(snap0.cases[0].candidates.length).toBeGreaterThanOrEqual(2);

  expect(await page.locator('#rdBody [data-rd-img-live]').count()).toBe(1);
  const cards = page.locator('#rdBody [data-rd-card]');
  const cardCount = await cards.count();
  expect(cardCount).toBeGreaterThanOrEqual(2);
  expect(cardCount).toBeLessThanOrEqual(6);
  const box = await cards.first().boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(await page.locator('#rdNext').isDisabled()).toBe(true);
  expect(await page.locator('#rdProgress').innerText()).toContain('Case 1/10');

  // judge 1 and 2 answer every case correctly; judge 3 always picks a wrong portrait
  for (let step = 0; step < 32; step++) {
    const snap = await page.evaluate(() => window.ONE_ROOM.reviewDesk);
    if (snap.summary) break;
    const judgeIdx = snap.activeJudge - 1;
    const cursor = snap.judges[judgeIdx].cursor;
    const c = snap.cases[cursor];
    const wrong = c.candidates.find((id) => id !== c.targetId);
    const pickId = (judgeIdx === 2) ? wrong : c.targetId;
    await page.locator('#rdBody [data-rd-card="' + pickId + '"]').first().click();
    expect(await page.locator('#rdNext').isDisabled()).toBe(false);
    await page.locator('#rdNext').click();
    await page.waitForTimeout(15);
  }

  // summary card: per-judge scores with pass/fail against the 8/10 threshold
  await page.waitForSelector('#rdBody .rd-summary');
  const summaryText = await page.locator('#rdBody').innerText();
  expect(summaryText).toContain('FINAL SUMMARY');
  const r1 = page.locator('[data-rd-result="1"]');
  const r2 = page.locator('[data-rd-result="2"]');
  const r3 = page.locator('[data-rd-result="3"]');
  expect(await r1.getAttribute('data-rd-score')).toBe('10');
  expect(await r1.getAttribute('data-rd-pass')).toBe('1');
  expect(await r2.getAttribute('data-rd-score')).toBe('10');
  expect(await r2.getAttribute('data-rd-pass')).toBe('1');
  expect(await r3.getAttribute('data-rd-score')).toBe('0');
  expect(await r3.getAttribute('data-rd-pass')).toBe('0');
  expect(await r1.innerText()).toContain('PASS');
  expect(await r3.innerText()).toContain('FAIL');
  expect(await page.locator('#rdBody .rd-table tbody tr').count()).toBe(10);

  const snapDone = await page.evaluate(() => window.ONE_ROOM.reviewDesk);
  expect(snapDone.summary).toBe(true);
  expect(snapDone.judges.map((j) => j.score)).toEqual([10, 10, 0]);
  expect(snapDone.judges.map((j) => j.pass)).toEqual([true, true, false]);
  const saved = await page.evaluate(() => {
    const raw = localStorage.getItem('oneRoom.reviewDesk.v1');
    const d = raw ? JSON.parse(raw) : null;
    return d ? { cases: d.cases.length, judges: d.judges.length, summary: !!d.summary, savedAt: !!d.savedAt } : null;
  });
  expect(saved).toEqual({ cases: 10, judges: 3, summary: true, savedAt: true });

  // new round resets every judge and case
  await page.locator('#rdBody [data-rd-new]').first().click();
  await page.waitForTimeout(50);
  const snapNew = await page.evaluate(() => window.ONE_ROOM.reviewDesk);
  expect(snapNew.summary).toBe(false);
  expect(snapNew.judges.every((j) => j.answered === 0 && !j.complete)).toBe(true);
  expect(await page.locator('#rdBody [data-rd-card]').count()).toBeGreaterThanOrEqual(2);

  // close works from the header button and the API snapshot reflects it
  await page.locator('#reviewDesk [data-rd-close]').first().click();
  await page.waitForTimeout(50);
  expect(await page.evaluate(() => window.ONE_ROOM.reviewDesk.open)).toBe(false);
  expect(await page.locator('#reviewDesk.is-hidden').count()).toBe(1);
  expect(pageErrors.filter(Boolean)).toEqual([]);
  const errors = await page.evaluate(() => (window.ONE_ROOM.errors || []).slice(0, 5));
  expect(errors).toEqual([]);
});
