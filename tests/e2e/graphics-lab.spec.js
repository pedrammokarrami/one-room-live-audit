import { test, expect } from '@playwright/test';

const LAB_TIMEOUT = 180000;

async function bootLab(page, query = '') {
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e && e.message ? e.message : e)));
  await page.goto('/graphics-lab.html?ci=1&quality=low' + query);
  await page.waitForFunction(() => window.GRAPHICS_LAB && window.GRAPHICS_LAB.ready === true, null, { timeout: LAB_TIMEOUT });
  return pageErrors;
}

test.describe('graphics benchmark lab and capability dashboard', () => {
  test('lab boots, renders benchmark and gallery, and measures a benchmark run', async ({ page }, testInfo) => {
    const pageErrors = await bootLab(page);
    const info = await page.evaluate(() => window.GRAPHICS_LAB.info());
    expect(info.engine).toContain('three');
    expect(info.renderer).toBe('WebGLRenderer');
    expect(info.presets.length).toBe(7);
    expect(info.features.galleryMaterials).toBe(10);
    expect(info.features.skyShader).toBe(true);
    expect(info.features.waterShader).toBe(true);
    expect(info.features.postChain).toBe(false); // LOW boots direct, matching the room profile
    expect(await page.evaluate(() => window.GRAPHICS_LAB.setPost(true))).toBe(true);
    const postInfo = await page.evaluate(() => window.GRAPHICS_LAB.info());
    expect(postInfo.features.bloom).toBe(true);
    expect(postInfo.features.sharpen).toBe(true);
    expect((await page.evaluate(() => window.GRAPHICS_LAB.snapshot())).postEnabled).toBe(true);
    expect(await page.evaluate(() => window.GRAPHICS_LAB.setPost(null))).toBe(false);

    // every benchmark lighting preset applies without an error
    for (const id of ['daylight', 'sunset', 'night', 'rain', 'fog', 'overcast']) {
      const ok = await page.evaluate((pid) => window.GRAPHICS_LAB.setPreset(pid), id);
      expect(ok, 'preset ' + id).toBe(true);
      const snap = await page.evaluate(() => window.GRAPHICS_LAB.snapshot());
      expect(snap.preset).toBe(id);
    }
    // weather preset turns rain particles on; indoor switches to the material gallery
    expect(await page.evaluate(() => { window.GRAPHICS_LAB.setMode('benchmark'); window.GRAPHICS_LAB.setPreset('rain'); return window.GRAPHICS_LAB.info().features.rain; })).toBe(true);
    expect(await page.evaluate(() => window.GRAPHICS_LAB.setPreset('indoor'))).toBe(true);
    expect((await page.evaluate(() => window.GRAPHICS_LAB.snapshot())).mode).toBe('gallery');
    await page.waitForTimeout(350);
    await page.screenshot({ path: testInfo.outputPath('graphics-lab-gallery.png') });

    // back to the benchmark valley with low quality, run a short measured benchmark
    await page.evaluate(() => { window.GRAPHICS_LAB.setMode('benchmark'); window.GRAPHICS_LAB.setPreset('daylight'); window.GRAPHICS_LAB.clearRecords(); });
    await page.waitForTimeout(250);
    const res = await page.evaluate(() => window.GRAPHICS_LAB.benchmark({ durationMs: 1500, warmupMs: 400 }));
    expect(res.frames).toBeGreaterThan(0);
    expect(res.fpsAvg).toBeGreaterThan(0);
    expect(res.drawCalls).toBeGreaterThan(0);
    expect(res.triangles).toBeGreaterThan(5000);
    expect(res.errors).toBe(0);
    expect(Number.isFinite(res.frameMsP50)).toBe(true);

    // resolution selector drives an internal target without a viewport change
    expect(await page.evaluate(() => window.GRAPHICS_LAB.setResolution('1920x1080'))).toBe(true);
    const resInfo = await page.evaluate(() => window.GRAPHICS_LAB.info());
    expect(resInfo.renderW).toBe(1920);
    expect(resInfo.renderH).toBe(1080);
    await page.evaluate(() => window.GRAPHICS_LAB.setResolution('viewport'));

    // deterministic parts of the registry that the lab's records rely on
    const registry = await page.evaluate(async () => {
      const m = await import('/src/qa/graphics-registry.js');
      const c = m.byStatus();
      return {
        categories: m.CATEGORIES.length, records: m.FEATURES.length, counts: c,
        score: m.qualityScore().score,
        next: m.prioritizedWork().map((f) => ({ id: f.id, priority: f.priority, status: f.status }))
      };
    });
    expect(registry.categories).toBe(34);
    expect(registry.counts.PASS + registry.counts.PARTIAL + registry.counts.FAIL + registry.counts.MISSING + registry.counts.NOT_APPLICABLE).toBe(registry.records);
    expect(registry.score).toBeGreaterThan(0);
    expect(registry.score).toBeLessThan(100);
    expect(registry.next.length).toBeGreaterThan(0);
    expect(['P0', 'P1']).toContain(registry.next[0].priority);
    expect(registry.next.every((f) => f.status !== 'PASS')).toBe(true);
    expect(registry.next.some((f) => f.id === 'STR-03')).toBe(false);

    const errors = await page.evaluate(() => window.GRAPHICS_LAB.errors);
    expect(errors, 'runtime error log: ' + JSON.stringify(errors)).toEqual([]);
    expect(pageErrors.filter(Boolean)).toEqual([]);
  });

  test('capability dashboard derives counts and shows recorded benchmark rows', async ({ page }, testInfo) => {
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e && e.message ? e.message : e)));
    // produce one recorded row through the lab API, then open the dashboard in the same browser context
    await bootLab(page);
    await page.evaluate(() => { window.GRAPHICS_LAB.setMode('benchmark'); window.GRAPHICS_LAB.setPreset('daylight'); window.GRAPHICS_LAB.clearRecords(); });
    const res = await page.evaluate(() => window.GRAPHICS_LAB.benchmark({ durationMs: 900, warmupMs: 300 }));
    expect(res.errors).toBe(0);

    await page.goto('/graphics-dashboard.html?ci=1');
    await page.waitForFunction(() => window.GRAPHICS_DASHBOARD && window.GRAPHICS_DASHBOARD.ready === true, null, { timeout: 30000 });
    const data = await page.evaluate(() => window.GRAPHICS_DASHBOARD.data());
    expect(data.categories).toBe(34);
    expect(data.records).toBeGreaterThan(60);
    const sum = data.counts.PASS + data.counts.PARTIAL + data.counts.FAIL + data.counts.MISSING + data.counts.NOT_APPLICABLE;
    expect(sum).toBe(data.records);
    expect(data.quality.score).toBeGreaterThan(0);
    expect(data.quality.score).toBeLessThan(100);
    expect(data.benchmarks.length).toBeGreaterThanOrEqual(1);
    expect(await page.locator('#dashScores .dash-score').count()).toBe(3);
    expect(await page.locator('#dashCounts .dash-count').count()).toBe(6);
    expect(await page.locator('#dashTable table tbody tr').count()).toBe(data.records);

    // status filter narrows the table to the same count as the registry
    expect(await page.evaluate(() => window.GRAPHICS_DASHBOARD.setFilter({ status: 'MISSING' }))).toBe(true);
    expect(await page.locator('#dashTable table tbody tr').count()).toBe(data.counts.MISSING);
    await page.evaluate(() => window.GRAPHICS_DASHBOARD.setFilter({ status: 'ALL' }));
    await page.screenshot({ path: testInfo.outputPath('graphics-capability-dashboard.png'), fullPage: false });
    expect(pageErrors.filter(Boolean)).toEqual([]);
  });
});
