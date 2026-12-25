import { test, expect } from '@playwright/test';

/* Mission 07 — MetaHuman NPC vertical slice (metahuman.html).
   Runs the real page in headless Chromium (software WebGL) and records a video
   of each test. The page's own self-test measures the same checks it shows in
   the in-app report; nothing here is mocked. */
test.use({ video: { mode: 'on', size: { width: 393, height: 852 } } });
test.describe.configure({ mode: 'serial' });

const BOOT_TIMEOUT = 240000;

async function openHero(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message ? e.message : e)));
  await page.goto('/metahuman.html?quality=low&ci=1');
  await page.waitForFunction(() => window.METAHUMAN && (window.METAHUMAN.ready || window.METAHUMAN.fatal), null, { timeout: BOOT_TIMEOUT });
  const fatal = await page.evaluate(() => window.METAHUMAN.fatal);
  expect(fatal, 'boot failed: ' + fatal).toBeFalsy();
  await page.evaluate(() => { window.METAHUMAN.resetHero(); });
  page.__heroErrors = errors;
  return errors;
}

test('asset, rig, face, lip sync, mind, LOD and performance self-test', async ({ page }, testInfo) => {
  test.setTimeout(600000);
  const pageErrors = await openHero(page);
  const report = await page.evaluate(async () => await window.METAHUMAN.selfTest());
  const failed = report.checks.filter((c) => c.status === 'FAIL');
  expect(failed, 'failed checks: ' + JSON.stringify(failed)).toEqual([]);
  const byId = Object.fromEntries(report.checks.map((c) => [c.id, c]));
  for (const id of ['assets', 'motion', 'face', 'mind', 'lod']) {
    expect(byId[id], id + ' check missing').toBeTruthy();
    expect(byId[id].status, id + ': ' + byId[id].detail).toBe('PASS');
  }
  expect(['PASS', 'PARTIAL']).toContain(byId.lipsync.status);
  expect(['PASS', 'PARTIAL']).toContain(byId.perf.status);
  expect(byId.lipsync.detail).toMatch(/viseme segments/);
  expect(byId.assets.detail).toMatch(/hero 8640 tris/);
  expect(byId.assets.detail).toMatch(/lod3 797 tris/);
  expect(byId.lod.detail).toMatch(/8640 → 4512 → 1988 → 797/);
  expect(byId.unreal.status, 'native UE runtime must never be claimed as fully verified here').toBe('PARTIAL');
  expect(report.overall).toBe('PARTIAL');
  const info = await page.evaluate(() => {
    const m = window.METAHUMAN;
    return { lods: m.info().lods.length, clips: m.info().clips.map((c) => c.name), bones: m.info().bones, morphs: m.info().morphTargetCount, errors: m.errors, state: m.state };
  });
  expect(info.lods).toBe(4);
  expect(info.bones).toBeGreaterThanOrEqual(80);
  expect(info.morphs).toBeGreaterThanOrEqual(170);
  expect(info.clips).toEqual(expect.arrayContaining(['Idle', 'Walk', 'Sit', 'StandUp', 'SitType', 'Talk', 'Listen', 'Present']));
  expect(info.errors).toEqual([]);
  expect(pageErrors).toEqual([]);
  testInfo.annotations.push({ type: 'self-test', description: 'overall ' + report.overall + '; ' + report.checks.map((c) => c.id + '=' + c.status).join(', ') });
  await page.screenshot({ path: testInfo.outputPath('metahuman-selftest.png') });
});

test('conversation, memory, expressions, camera views, LOD and canvas recording', async ({ page }, testInfo) => {
  test.setTimeout(600000);
  const pageErrors = await openHero(page);
  // Headless Chromium has no audible TTS sink: run replies through the silent
  // lip-sync path so each chat turn is bounded by its viseme timeline.
  await page.evaluate(() => { const t = document.getElementById('toggleTts'); if (t && t.checked) t.click(); });

  /* A real conversation through the page UI: share a name and a preference,
     then ask her to recall them. */
  await page.fill('#chatInput', 'My name is Ada. I like telescopes.');
  await page.click('#btn-send');
  await page.waitForFunction(() => [...document.querySelectorAll('.mh-msg.noor')].some((e) => /Ada/.test(e.textContent)), null, { timeout: 60000 });
  await page.fill('#chatInput', 'What do you remember about me?');
  await page.click('#btn-send');
  await page.waitForFunction(() => [...document.querySelectorAll('.mh-msg.noor')].some((e) => /telescopes/i.test(e.textContent)), null, { timeout: 60000 });
  const facts = await page.evaluate(() => window.METAHUMAN.mind().memory.facts.map((f) => f.key + ':' + f.value));
  expect(facts).toContain('name:Ada');
  expect(facts.some((f) => /telescopes/i.test(f))).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('metahuman-memory.png') });

  /* Expressions, viseme lip sync, camera views and forced LOD tiers through the public API. */
  const api = await page.evaluate(async () => {
    const m = window.METAHUMAN;
    m.resetMemory(); m.resetHero();
    await new Promise((r) => setTimeout(r, 350));
    m.setLODOverride(0); const l0 = m.renderNow().tris;
    m.setLODOverride(2); const l2 = m.renderNow().tris;
    m.setLODOverride(null); m.updateLOD();
    m.setExpression('happy');
    for (let i = 0; i < 8; i++) { await new Promise((r) => setTimeout(r, 40)); m.renderNow(); }
    const face = m.face();
    m.setExpression('neutral');
    m.holdViseme('AA_VI_10_aa');
    for (let i = 0; i < 8; i++) { await new Promise((r) => setTimeout(r, 30)); m.renderNow(); }
    const lip = m.face();
    m.holdViseme('off');
    m.setView('full', { instant: true }); m.renderNow(); const full = m.camera;
    m.setView('face', { instant: true }); m.renderNow(); const close = m.camera;
    m.setView('portrait', { instant: true }); m.renderNow();
    return {
      l0, l2, expression: face.face.expression, active: face.hero.face.active.map((a) => a[0]),
      lip: lip.face.lipSync, full, close, errors: m.errors, state: m.state, voice: m.probe.apis
    };
  });
  expect(api.l2).toBeLessThan(api.l0);
  expect(api.active.join(',')).toMatch(/MouthSmile|CheekSquint/);
  expect(api.lip.source).toBe('held');
  expect(api.lip.viseme).toBe('AA_VI_10_aa');
  expect(Number(api.lip.weight)).toBeGreaterThan(0.5);
  expect(api.full.dist).toBeGreaterThan(api.close.dist);
  expect(api.errors).toEqual([]);

  /* A short MediaRecorder clip from the real canvas (video only, no TTS audio). */
  const clip = await page.evaluate(async () => {
    const m = window.METAHUMAN;
    m.resetHero(); m.setView('portrait', { instant: true });
    if (!m.recorder || !m.recorder.supported) return { supported: false };
    m.startRecording();
    for (let i = 0; i < 70; i++) { m.renderNow(); await new Promise((r) => setTimeout(r, 16)); }
    const last = await m.stopRecording();
    return { supported: true, seconds: last && last.seconds, bytes: last && last.bytes, mime: last && last.mime, hasUrl: !!(last && last.url) };
  });
  expect(clip.supported, 'MediaRecorder / canvas.captureStream must be available in CI Chromium').toBe(true);
  expect(clip.seconds).toBeGreaterThan(0.5);
  expect(clip.hasUrl).toBe(true);
  testInfo.annotations.push({ type: 'canvas-recording', description: clip.mime + ' · ' + clip.seconds + ' s · ' + clip.bytes + ' bytes' });

  const final = await page.evaluate(() => ({ errors: window.METAHUMAN.errors, state: window.METAHUMAN.state }));
  expect(final.errors).toEqual([]);
  expect(final.state.ready).toBe(true);
  expect(pageErrors).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath('metahuman-after-recording.png') });
});
