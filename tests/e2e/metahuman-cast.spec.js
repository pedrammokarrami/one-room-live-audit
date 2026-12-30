import { test, expect } from '@playwright/test';
import { boot } from './helpers.js';
import { MODEL_PREFERENCES } from '../../tools/ai-proxy.mjs';

/* MetaHuman-style PBR cast — the main ONE ROOM NPCs.

   Every one of the ten Rocketbox Business people is now loaded from the
   CodePawl PBR GLB conversion (KTX2 mobile tier, full Bip01 skeleton and 175
   face blendshapes), animated by the existing Rocketbox clips and driven by
   the existing NpcBrain / employee behaviour machine. Each person has their
   own model, PBR materials, resting face expression and behaviour profile. */
test.describe.configure({ mode: 'serial' });

test('MetaHuman PBR cast: ten unique GLB models with full skeletons and face blendshapes load cleanly', async ({ page }) => {
  test.setTimeout(900000);
  const errors = await boot(page, 'low');
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    const C = R.characters;
    return {
      available: R.charactersInfo && R.charactersInfo.available,
      animationMode: R.charactersInfo && R.charactersInfo.animationMode,
      cast: R.charactersInfo && R.charactersInfo.cast,
      protos: C && C.rb && C.rb.protos ? C.rb.protos.map(p => ({ name: p.name, file: p.file, gender: p.gender, tris: p.tris, morphs: p.morphs, height: +p.height.toFixed(3) })) : [],
      clips: C ? Object.keys(C.clips).length : 0,
      sitRoot: C && C.rb ? C.rb.sitRoot : null,
      errors: R.errors
    };
  });
  expect(errors).toEqual([]);
  expect(r.available).toBe(true);
  expect(r.animationMode).toBe('metahuman-glb-pbr');
  expect(r.cast.format).toBe('metahuman-glb');
  expect(r.cast.tier).toBe('mobile');
  expect(r.cast.chars).toBe(10);
  expect(r.cast.bones).toBe(81);
  expect(r.cast.morphTargets).toBe(175);
  expect(r.clips).toBe(60); // 34 Rocketbox (17 logical x 2 genders) + 26 locomotion clips (13 logical x 2 genders)
  expect(r.protos.length).toBe(10);
  expect(new Set(r.protos.map(p => p.name)).size).toBe(10);
  expect(new Set(r.protos.map(p => p.file)).size).toBe(10);
  expect(new Set(r.protos.map(p => p.gender)).size).toBe(2);
  for (const p of r.protos) {
    expect(p.tris, p.name + ' triangles').toBeGreaterThan(2000);
    expect(p.morphs, p.name + ' face blendshapes').toBe(175);
    expect(p.height).toBeGreaterThan(1.5);
    expect(p.file.endsWith('.glb')).toBe(true);
  }
  expect(Math.abs(r.sitRoot.M - 0.59)).toBeLessThan(0.05);
  expect(Math.abs(r.sitRoot.F - 0.61)).toBeLessThan(0.05);
  expect(r.errors).toEqual([]);
});

test('MetaHuman PBR cast: every Startup World specialist renders with their own model, face rig and behaviour profile', async ({ page }) => {
  test.setTimeout(900000);
  await boot(page, 'low');
  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    R.switchInstant('startupworld', 'all');
    await new Promise(res => setTimeout(res, 1200));
    const snap = R.runtime.snapshot();
    const people = snap.chars.filter(c => !c.isPlayer).map(c => ({
      id: c.id, name: c.profile ? c.profile.name : null, role: c.role,
      model: c.castModel, format: c.castFormat, face: c.face, behaviour: c.behaviour,
      state: c.state, anim: c.anim, finite: [c.x, c.z, c.yaw, c.renderY].every(Number.isFinite)
    }));
    const staff = R.startup.staff().map(s => ({ role: s.id, name: s.name, model: s.model, pbr: s.persona && s.persona.model }));
    const sim = R.simulate(1.2);
    return { people, staff, staffCount: staff.length, uniqueModels: new Set(staff.map(s => s.model)).size, sim: { errors: R.errors, nan: sim && sim.simulation ? sim.simulation.nan : 0, outOfBounds: sim && sim.simulation ? sim.simulation.outOfBounds : 0 }, errors: R.errors };
  });
  expect(r.errors).toEqual([]);
  expect(r.staffCount).toBe(9);
  expect(r.uniqueModels).toBe(9);
  expect(r.people.length).toBeGreaterThanOrEqual(9);
  for (const p of r.people) {
    expect(p.finite, p.name + ' finite transform').toBe(true);
    expect(p.format, p.name + ' cast format').toBe('metahuman-glb');
    expect(p.model, p.name + ' model').toMatch(/^Business_(Male|Female)_\d\d$/);
    expect(p.face, p.name + ' face rig').toBeTruthy();
    expect(p.face.morphs, p.name + ' face morphs').toBe(true);
    expect(p.face.active, p.name + ' active face shapes').toBeGreaterThan(0);
    expect(p.behaviour, p.name + ' behaviour profile').toBeTruthy();
    expect(p.behaviour.gesture, p.name + ' gesture').toBeTruthy();
    expect(p.behaviour.workAnim, p.name + ' work animation').toBeTruthy();
  }
  const staffPeople = r.people.filter(p => p.name);
  expect(staffPeople.length).toBeGreaterThanOrEqual(9);
  expect(new Set(staffPeople.map(p => p.model)).size, 'distinct models among the named staff').toBeGreaterThanOrEqual(9);
  expect(new Set(staffPeople.map(p => p.face.base)).size, 'resting expressions differ by personality').toBeGreaterThanOrEqual(3);
  const gestures = new Set(staffPeople.map(p => p.behaviour.gesture));
  expect(gestures.size, 'employees do not all share one gesture').toBeGreaterThanOrEqual(2);
  expect(r.sim.nan, 'simulation with the GLB cast stays finite').toBe(0);
  expect(r.sim.outOfBounds, 'simulation with the GLB cast stays in bounds').toBe(0);
  expect(r.errors).toEqual([]);
});

test('NVIDIA model preference starts with the fast model and the startup AI path still reports its mode', async ({ page }) => {
  test.setTimeout(900000);
  expect(MODEL_PREFERENCES[0]).toBe('nvidia/nemotron-3.5-lightning-30b-a3b');
  await page.route('**/api/ai/health', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, provider: 'nvidia', configured: false, keySource: 'none' }) }));
  await boot(page, 'low');
  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    const S = R.startup;
    R.switchInstant('startupworld', 'rnd');
    S.reset();
    const ai = await S.initAI();
    const local = await S.chat('ai-researcher', 'My name is Saman and I like rigorous evaluation.');
    const mem = S.memoryOf('ai-researcher');
    return {
      ai: { configured: ai.configured, mode: ai.mode, label: ai.label },
      local: { ok: local.ok, source: local.source, text: local.text },
      facts: mem.facts.map(f => f.text), errors: R.errors
    };
  });
  expect(r.errors).toEqual([]);
  expect(r.ai.configured).toBe(false);
  expect(r.ai.mode).toBe('local-fallback');
  expect(r.local.ok).toBe(true);
  expect(r.local.source).toBe('local');
  expect(r.facts.some(x => /Saman/.test(x))).toBe(true);
});
