import { test, expect } from '@playwright/test';
import { boot } from './helpers.js';

/* HRTF spatial audio, wall occlusion and identity room reverb. */
test('audio: positional HRTF sources, wall occlusion low-pass and identity reverb', async ({ page }) => {
  test.setTimeout(600000);
  await boot(page, 'low');
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    const before = R.audio.snapshot();
    R.enter();
    const after = R.audio.snapshot();
    const openOk = R.audio.spatial('phone', 2, 1.2, 2, { occluded: false });
    const openLast = R.audio.snapshot().spatial.last;
    const occOk = R.audio.spatial('phone', 2, 1.2, 2, { occluded: true });
    const occLast = R.audio.snapshot().spatial.last;
    R.audio.setListener(1, 1.6, 4, 0, 0, -1);
    const listener = R.audio.snapshot().spatial.listener;
    const statics = R.runtime.physics.statics || [];
    const tall = statics.find(c => c && c.tag !== 'floor' && Number.isFinite(c.y) && c.hw > 0.05 && c.hd > 0.05 && (c.y + c.hh) > 1.3);
    let blocked = null;
    if (tall) {
      const ry = tall.ry || 0, cs = Math.cos(ry), sn = Math.sin(ry);
      const reach = Math.min(tall.hw, tall.hd) + 0.4;
      for (const [dx, dz] of [[cs, -sn], [-sn, -cs], [1, 0], [0, 1]]) {
        const len = Math.hypot(dx, dz) || 1;
        const ax = tall.x - (dx / len) * reach, az = tall.z - (dz / len) * reach;
        const bx = tall.x + (dx / len) * reach, bz = tall.z + (dz / len) * reach;
        if (R.audio.occluded(ax, 1.2, az, bx, 1.2, bz)) { blocked = { ax, az, bx, bz }; break; }
      }
    }
    let clear = null;
    for (let x = -10; x <= 10 && !clear; x += 1.5) {
      for (let z = -6; z <= 6 && !clear; z += 1.5) {
        if (!R.audio.occluded(x, 1.5, z, x + 0.01, 1.5, z + 0.01)) clear = { x, z };
      }
    }
    const revTech = R.setAmbience('techlab', 'ai').spatial.reverb;
    const revHq = R.setAmbience('hq', 'all').spatial.reverb;
    return {
      before, after, openOk, openLast, occOk, occLast, listener, blocked, clear,
      revTech, revHq, errors: R.errors.slice(0, 5)
    };
  });
  expect(r.errors).toEqual([]);
  expect(r.before.running, 'audio must not start before Enter').toBe(false);
  expect(r.after.running, 'audio starts on Enter').toBe(true);
  expect(r.after.spatial.supported, 'PannerNode available').toBe(true);
  expect(r.after.spatial.panningModel).toBe('HRTF');
  expect(r.after.spatial.reverb.convolver).toBe(true);
  expect(r.openOk).toBe(true);
  expect(r.occOk).toBe(true);
  expect(r.openLast.occluded).toBe(false);
  expect(r.openLast.filterHz).toBeGreaterThanOrEqual(8000);
  expect(r.occLast.occluded).toBe(true);
  expect(r.occLast.filterHz).toBeLessThanOrEqual(1000);
  expect(r.occLast.panningModel).toBe('HRTF');
  expect(r.listener.x).toBe(1);
  expect(r.listener.z).toBe(4);
  expect(r.listener.fz).toBe(-1);
  expect(r.blocked, 'a line across a tall collider must be occluded').toBeTruthy();
  expect(r.clear, 'open floor must not be occluded').toBeTruthy();
  expect(r.revTech.identity).toBe('techlab');
  expect(r.revTech.seconds).toBe(1.8);
  expect(r.revHq.identity).toBe('hq');
  expect(r.revHq.seconds).toBe(1.45);
});
