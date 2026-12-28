import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { boot } from './helpers.js';

/* Motion review evidence: the three phase-01 capture/replay scenarios with
   side/back/front cameras and a recorded film, plus the phase-12 mobile frame
   matrix (three profiles x portrait/split viewport) with UI-overlap checks. */
test.use({ video: { mode: 'on', size: { width: 393, height: 852 } } });

const SCENARIOS = [
  { name: 'startup-sofa', view: 'side' },
  { name: 'product-desk', view: 'back' },
  { name: 'corridor-pass', view: 'front' }
];

for (const s of SCENARIOS) {
  test(`01 ${s.name} scenario capture, frame inspect, replay and film`, async ({ page }, testInfo) => {
    test.setTimeout(900000);
    await boot(page, 'low');
    const stage = await page.evaluate(({ name, view }) => {
      const R = window.ONE_ROOM;
      const scenarios = R.motion.scenarios().map(x => x.name);
      const started = R.motion.captureScenario(name, { view, seed: 5 });
      return { scenarios, started, errors: R.errors.slice(0, 5) };
    }, s);
    expect(stage.errors).toEqual([]);
    expect(stage.scenarios).toEqual(expect.arrayContaining(SCENARIOS.map(x => x.name)));
    expect(stage.started.ok, s.name + ' scenario must stage').toBe(true);
    expect(stage.started.scenario).toBe(s.name);
    expect(stage.started.view).toBe(s.view);
    expect(stage.started.started && stage.started.started.started).toBe(true);

    // Let the real render loop run so the capture gets rendered frames and the
    // Playwright video records the scenario.
    await page.waitForTimeout(6500);

    const r = await page.evaluate(({ name }) => {
      const R = window.ONE_ROOM;
      const trace = R.motion.stopCapture();
      const report = R.motion.report();
      const n = trace && Array.isArray(trace.frames) ? trace.frames.length : 0;
      const idx = Math.max(0, Math.min(n - 1, Math.floor(n / 2)));
      const frame = n ? R.motion.frame(idx, trace) : null;
      const dbgOff = R.motion.debug({ enabled: false });
      const dbgOn = R.motion.debug({ enabled: true });
      const rec = n ? R.motion.replay(trace) : { ok: false };
      const started = n ? R.motion.startReplay(trace) : { ok: false };
      let guard = 0;
      const state = { done: false };
      while (n && !R.motion.replayState().done && guard++ < 600) R.motion.stepReplay(1);
      const replayState = R.motion.replayState();
      if (n) R.motion.stopReplay();
      return {
        frames: n,
        reportCaptured: report && report.capturedFrames,
        captureScenario: trace && trace.scenario,
        captureCamera: trace && trace.camera,
        frame: frame && {
          hasStep: !!frame.nearestStep,
          hasPose: !!frame.nearestPose,
          hasFocus: !!(frame.nearestStep && frame.nearestStep.focus),
          focusLen: frame.nearestStep && frame.nearestStep.focus ? frame.nearestStep.focus.length : 0,
          captureLabel: frame.capture && frame.capture.label,
          scenario: frame.capture && frame.capture.scenario
        },
        recOk: !!(rec && rec.ok),
        startedReplay: !!(started && started.ok),
        replayDone: !!replayState.done,
        replaySteps: guard,
        dbgOff: dbgOff && dbgOff.enabled,
        dbgOn: dbgOn && dbgOn.enabled,
        errors: R.errors.slice(0, 5)
      };
    }, s);
    console.log('MOTION REVIEW ' + s.name + ' ' + JSON.stringify({
      frames: r.frames, scenario: r.captureScenario, camera: r.captureCamera, recOk: r.recOk,
      replayDone: r.replayDone, replaySteps: r.replaySteps, focusLen: r.frame && r.frame.focusLen
    }));
    expect(r.errors).toEqual([]);
    expect(r.frames, s.name + ' captured rendered frames').toBeGreaterThan(1);
    expect(r.reportCaptured, s.name + ' report captured frames').toBeGreaterThan(0);
    expect(r.captureScenario).toBe(s.name);
    expect(r.captureCamera).toBeTruthy();
    expect(r.frame.hasStep, s.name + ' nearest step').toBe(true);
    expect(r.frame.hasPose, s.name + ' nearest pose').toBe(true);
    expect(r.frame.captureLabel).toBeTruthy();
    expect(r.frame.scenario).toBe(s.name);
    expect(r.recOk, s.name + ' capture replay').toBe(true);
    expect(r.startedReplay, s.name + ' frame replay start').toBe(true);
    expect(r.replayDone, s.name + ' frame replay reached the end').toBe(true);
    expect(r.dbgOff, s.name + ' debug toggle off').toBe(false);
    expect(r.dbgOn, s.name + ' debug toggle on').toBe(true);
    await page.screenshot({ path: testInfo.outputPath('01-' + s.name + '.png') });
  });
}

test('12 three-profile portrait and split-view frame matrix with safe UI rects', async ({ page }, testInfo) => {
  test.setTimeout(900000);
  await boot(page, 'low');
  await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    R.setTimeHour(12);
    const gate = document.getElementById('gate'); if (gate) gate.style.display = 'none';
    const hud = document.getElementById('hud'); if (hud) hud.classList.remove('is-hidden', 'is-intro');
    const toast = document.getElementById('toast');
    if (toast) { toast.textContent = 'Motion check'; toast.classList.add('is-show'); }
    const joystick = document.querySelector('.joystick'); if (joystick) joystick.style.display = 'block';
  });
  const rows = [];
  const viewports = [[393, 852], [393, 400]];
  for (const q of ['low', 'medium', 'high']) {
    for (const [w, h] of viewports) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(350);
      const r = await page.evaluate(async (q) => {
        const R = window.ONE_ROOM;
        if (R.quality.id !== q) R.setQuality(q);
        const hud = document.getElementById('hud'); if (hud) hud.classList.remove('is-hidden', 'is-intro');
        const toast = document.getElementById('toast');
        if (toast) { toast.textContent = 'Motion check'; toast.classList.add('is-show'); }
        const joystick = document.querySelector('.joystick'); if (joystick) joystick.style.display = 'block';
        await new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res)));
        const report = R.qa.uiOverlaps();
        const white = q === 'low' && window.innerWidth === 393 && window.innerHeight === 852 ? await R.qa.whiteFraction() : null;
        return { quality: R.quality.id, report, white, errors: R.errors.slice(0, 5) };
      }, q);
      expect(r.errors).toEqual([]);
      expect(r.quality).toBe(q);
      expect(r.report.viewport.w).toBe(w);
      expect(r.report.viewport.h).toBe(h);
      expect(r.report.safe.topbarClearOfToast, q + ' ' + w + 'x' + h + ' overlaps ' + JSON.stringify(r.report.overlaps)).toBe(true);
      expect(r.report.safe.toastClearOfControls, q + ' ' + w + 'x' + h + ' overlaps ' + JSON.stringify(r.report.overlaps)).toBe(true);
      expect(r.report.overlaps, q + ' ' + w + 'x' + h + ' overlaps').toEqual([]);
      if (r.white) {
        expect(r.white.whiteFraction, 'noon nearly-white floor pixels in LOW').toBeLessThan(0.01);
        expect(r.white.meanRgb.reduce((a, b) => a + b, 0), 'noon frame must not be black').toBeGreaterThan(30);
      }
      await page.screenshot({ path: testInfo.outputPath('12-' + q + '-' + w + 'x' + h + '.png') });
      rows.push({
        q, w, h, overlaps: r.report.overlaps.length, split: r.report.viewport.splitView,
        white: r.white ? r.white.whiteFraction : null,
        meanRgb: r.white ? r.white.meanRgb : null,
        items: r.report.items.map((it) => it.name)
      });
    }
  }
  fs.writeFileSync(testInfo.outputPath('12-frame-matrix-baseline.json'), JSON.stringify({ commit: process.env.GITHUB_SHA || null, rows }, null, 2));
  console.log('FRAME MATRIX ' + JSON.stringify(rows));
});
