import { expect } from '@playwright/test';

// The CI browser rasterises in software and boots the Rocketbox cast from
// FBX; a loaded runner can take over four minutes on a slow boot.
export const BOOT_TIMEOUT = 360000;

/* Opens the room, waits for the engine (Rapier + Recast + the first layout)
   to be ready and selects the LOW profile: the CI browser rasterises in
   software (SwiftShader), and the character engine must hold its budget there. */
export async function boot(page, quality = 'low') {
  const consoleErrors = [];
  page.on('pageerror', (e) => consoleErrors.push(String(e && e.message ? e.message : e)));
  await page.goto('/index.html?ci=1');
  await page.waitForFunction(() => window.ONE_ROOM && window.ONE_ROOM.state.ready && window.ONE_ROOM.runtime && window.ONE_ROOM.runtime.ready, null, { timeout: BOOT_TIMEOUT });
  await page.evaluate((q) => window.ONE_ROOM.setQuality(q), quality);
  page.__consoleErrors = consoleErrors;
  return consoleErrors;
}

export async function layouts(page) {
  const list = await page.evaluate(() => {
    const out = [];
    for (const id of window.ONE_ROOM.identities) {
      out.push({ identity: id.id, dept: 'all' });
      for (const d of id.depts) out.push({ identity: id.id, dept: d.id });
    }
    return out;
  });
  return list;
}

export function expectClean(label, r) {
  expect(r.errors, label + ' runtime errors: ' + JSON.stringify(r.errors)).toEqual([]);
  expect(r.navOk, label + ' navigation mesh failed').toBe(true);
  expect(r.nan, label + ' produced non-finite positions').toBe(0);
  expect(r.outOfBounds, label + ' left the room bounds').toBe(0);
  expect(r.ungrounded, label + ' left the floor').toBe(0);
  expect(r.penetrations, label + ' had ' + r.penetrations + ' inter-character penetrations (max ' + r.maxPenetration + ' m)').toBe(0);
  expect(r.inside, label + ' had ' + r.inside + ' characters inside furniture').toBe(0);
}
