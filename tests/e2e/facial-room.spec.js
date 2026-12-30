import { test, expect } from '@playwright/test';
import { boot } from './helpers.js';

/* Facial expression & micro-animation system in the room (ticket a0ea733b):
   additive emotion layers over movement and dialogue, saccadic gaze toward a
   visible visitor, blink cadence, micro-expressions and silent-mouth safety. */
test('facial system in the room: additive emotions, gaze acquisition, blinks and lip-sync', async ({ page }) => {
  test.setTimeout(900000);
  const errors = await boot(page, 'low');
  expect(errors).toEqual([]);
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    R.simulate(6);
    const rt = R.runtime;
    const rep = R.faceReport();
    const rows = rep.rows;
    const worker = rt.list.find((c) => !c.isPlayer && c.seat && c.workstation && c.workstation.screen && c.face && c.face.hasMorphs);
    const ch = worker || rt.list.find((c) => !c.isPlayer && c.face && c.face.hasMorphs);
    if (!ch) return { missing: true, report: rep };
    const beforeSmile = ch.face.values.AK_44_MouthSmileLeft || 0;
    const okE = R.setExpression(ch.id, 'happiness', 0.95, { duration: 0.7 });
    for (let i = 0; i < 20; i++) rt.update(1 / 60, 1 / 60);
    const duringSmile = ch.face.values.AK_44_MouthSmileLeft || 0;
    const duringSummary = ch.face.summary();
    const layerDuring = !!(duringSummary.emotion && duringSummary.emotion.happiness > 0.1);
    for (let i = 0; i < 130; i++) rt.update(1 / 60, 1 / 60);
    const afterSmile = ch.face.values.AK_44_MouthSmileLeft || 0;
    const layerGone = !ch.face.emotionLayers.some((l) => l.id === 'emotion:happiness');
    // Gaze: a seated desk worker attends its real screen; a standing NPC looks
    // at the visitor when one is placed in front.
    let gaze = null;
    if (worker) {
      R.simulate(0.6);
      const gt = worker.gazeTarget || {};
      const fs = worker.face ? worker.face.summary() : {};
      gaze = { visible: !!gt.visible, target: gt.target || null, faceGaze: fs.gaze || null, headYaw: +(gt.headYaw || 0).toFixed(3), shoulder: +(gt.shoulder || 0).toFixed(3) };
    } else {
      const stand = rt.list.find((c) => !c.isPlayer && !c.seat);
      if (stand) {
        const fx = Math.sin(stand.yaw || 0), fz = Math.cos(stand.yaw || 0);
        R.teleport(stand.x + fx * 1.15, stand.z + fz * 1.15);
        R.simulate(0.9);
        const gt = stand.gazeTarget || {};
        const fs = stand.face ? stand.face.summary() : {};
        gaze = { visible: !!gt.visible, target: gt.target || null, faceGaze: fs.gaze || null, headYaw: +(gt.headYaw || 0).toFixed(3), shoulder: +(gt.shoulder || 0).toFixed(3) };
      }
    }
    // Lip-sync additive over an explicit emotion, then silent mouth.
    ch.talking = true;
    ch.speechTimeline = {
      segments: [{ start: 0, end: 0.7, viseme: 'AA_VI_10_aa' }, { start: 0.7, end: 1.4, viseme: 'AA_VI_13_O' }],
      duration: 1.4, startedAt: (typeof performance !== 'undefined' ? performance.now() : Date.now()) - 200, delay: 0
    };
    R.setExpression(ch.id, 'smiling', 0.9, { duration: 1.2 });
    let both = 0;
    for (let i = 0; i < 10; i++) {
      rt.update(1 / 60, 1 / 60);
      const lip = Math.max(ch.face.values.AA_VI_10_aa || 0, ch.face.values.AA_VI_13_O || 0);
      const smile = ch.face.values.AK_44_MouthSmileLeft || 0;
      if (lip > 0.05 && smile > 0.1) both++;
    }
    const speakingState = ch.face.summary();
    ch.talking = false; ch.speechTimeline = null;
    for (let i = 0; i < 50; i++) rt.update(1 / 60, 1 / 60);
    const mouthRx = /viseme|_aa_|_E_|_I_|_O_|_U_|JawOpen/i;
    const mouthSilent = Object.keys(ch.face.values).filter((k) => mouthRx.test(k) && ch.face.values[k] > 0.02);
    R.setExpression(ch.id, 'smiling', 0.2, { duration: 0.1 });
    let microPeak = 0;
    for (let i = 0; i < 80; i++) {
      rt.update(1 / 60, 1 / 60);
      microPeak = Math.max(microPeak, ch.face.microMotion.brow || 0, ch.face.microMotion.jaw || 0, ch.face.microMotion.lip || 0);
    }
    const finalFace = ch.face.summary();
    return {
      missing: false,
      report: { count: rep.count, withMorphs: rep.withMorphs, speaking: rep.speaking },
      blinkRows: rows.filter((x) => x.blink && x.blink.count > 0).length,
      blinkBad: rows.filter((x) => x.blink && x.blink.meanInterval !== null && (x.blink.meanInterval < 1.0 || x.blink.meanInterval > 9)).length,
      gazeRows: rows.filter((x) => x.gaze && typeof x.gaze.reached === 'boolean').length,
      microRows: rows.filter((x) => x.microMotion && typeof x.microMotion.brow === 'number').length,
      okE, beforeSmile: +beforeSmile.toFixed(3), duringSmile: +duringSmile.toFixed(3), afterSmile: +afterSmile.toFixed(3),
      layerDuring, layerGone, gaze,
      both, speaking: { speaking: speakingState.speaking, viseme: speakingState.viseme },
      mouthSilent, microPeak: +microPeak.toFixed(4), finalFace: { blink: finalFace.blink, microMotion: finalFace.microMotion, gaze: finalFace.gaze, emotion: finalFace.emotion },
      errors: R.errors.slice(0, 5)
    };
  });
  expect(r.errors).toEqual([]);
  if (r.missing) return;
  expect(r.report.count).toBeGreaterThanOrEqual(10);
  expect(r.report.withMorphs).toBe(r.report.count);
  expect(r.blinkRows, 'characters with blink cadence recorded').toBeGreaterThanOrEqual(Math.ceil(r.report.count * 0.6));
  expect(r.blinkBad).toBe(0);
  expect(r.gazeRows).toBe(r.report.count);
  expect(r.microRows).toBe(r.report.count);
  expect(r.okE).toBe(true);
  expect(r.layerDuring).toBe(true);
  expect(r.duringSmile, 'additive happiness over the base expression').toBeGreaterThan(r.beforeSmile + 0.12);
  expect(r.layerGone, 'temporary emotion layer expired').toBe(true);
  expect(r.afterSmile, 'smile relaxed after the layer faded').toBeLessThan(r.duringSmile - 0.05);
  if (r.gaze) {
    expect(r.gaze.visible, 'gaze target visible in the room').toBe(true);
    expect(['visitor', 'partner', 'peer', 'screen', 'keyboard', 'room', 'front']).toContain(r.gaze.target);
    expect(r.gaze.faceGaze.source).toBe('target');
    expect(r.gaze.faceGaze.reached).toBe(true);
    expect(Math.abs(r.gaze.headYaw)).toBeLessThanOrEqual(0.721);
    expect(Math.abs(r.gaze.shoulder)).toBeLessThanOrEqual(0.241);
  }
  expect(r.both, 'viseme and smile active together').toBeGreaterThanOrEqual(2);
  expect(r.speaking.speaking).toBe(true);
  expect(r.speaking.viseme).toMatch(/^AA_VI_/);
  expect(r.mouthSilent, 'silent mouth after the utterance').toEqual([]);
  expect(r.finalFace.blink.count).toBeGreaterThanOrEqual(1);
  expect(r.microPeak, 'eyebrow / jaw / lip micro-movement peak').toBeGreaterThan(0.004);
});
