import { test, expect } from '@playwright/test';

/* Character Lab (ticket a0e06a5d): the opt-in rig/animation audit page.
   It loads the real Rocketbox PBR cast through RocketboxCast (KTX2 mobile
   GLBs + compact clip packs + derived interaction clips), validates the
   81-bone Bip01 rig, 175 blendshapes and skin weights, lists all 80 clips
   (34 Rocketbox + 26 locomotion + 20 interaction, tickets ebfcba90 / 740f7efd)
   and plays any clip on any model. */
const LOCO_KEYS = ['Accel', 'CrouchIdle', 'CrouchWalk', 'Decel', 'Jog', 'JumpAir', 'JumpLand', 'JumpStart', 'Sprint', 'StrafeLeft', 'StrafeRight', 'Stumble', 'WalkBack']
  .flatMap((l) => [l + 'M', l + 'F']);
const INTERACTION_KINDS = ['OpenDoor', 'CloseDoor', 'Wave', 'Point', 'Handshake', 'Hug', 'Phone', 'PickUp', 'PutDown', 'LeanWall'];
const INTERACTION_KEYS = INTERACTION_KINDS.flatMap((l) => [l + 'M', l + 'F']);
test('Character Lab: rig audit validates the Rocketbox cast and plays clips on any model', async ({ page }) => {
  test.setTimeout(600000);
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e && e.message ? e.message : e)));

  await page.goto('/character-lab.html?ci=1');
  await page.waitForFunction(() => window.CHARACTER_LAB && window.CHARACTER_LAB.ready === true, null, { timeout: 480000 });

  const r = await page.evaluate(() => {
    const L = window.CHARACTER_LAB;
    return { info: L.info(), audit: L.audit(), models: L.models(), clips: L.clips(), interactions: L.interactions(), specs: L.interactionSpecs(), expressions: L.expressions(), faceTest: L.expressionTest(), reactionTest: L.reactionTest(), reactionPresets: L.reactionPresets(), crowdTest: L.crowdTest(), crowdTiers: L.crowdTiers(), crowdBudgets: L.crowdBudgets(), crowdSim: L.crowdSim(16, 'low'), variation: L.variation(), utilityTest: L.utilityTest(), utilityGoals: L.utilityGoals(), utilityRoutines: L.utilityRoutines(), utilityLunch: L.utilitySim({ hour: 12.0, energy: 0.15, social: 0.4, focus: 0.55 }), utilityTired: L.utilitySim({ hour: 14, energy: 0.08, social: 0.4, focus: 0.5 }), snap: L.snapshot() };
  });
  expect(pageErrors.filter(Boolean)).toEqual([]);
  expect(r.info.format).toBe('metahuman-glb');
  expect(r.info.clipSource).toBe('pack');
  expect(r.info.locoSource).toBe('pack');
  expect(r.info.locoPackError).toBeNull();
  expect(r.info.locoClips).toBe(26);
  expect(r.info.chars).toBe(10);
  expect(r.audit).toBeTruthy();
  expect(r.audit.checks).toBeGreaterThanOrEqual(15);
  const byId = {};
  for (const row of r.audit.rows) byId[row.id] = row;
  for (const id of ['RIG-01', 'RIG-02', 'RIG-03', 'RIG-04', 'RIG-05', 'RIG-06', 'RIG-07', 'RIG-08', 'RIG-09', 'RIG-10', 'RIG-11', 'RIG-12', 'RIG-13', 'RIG-15', 'RIG-17', 'RIG-18', 'RIG-19', 'RIG-20', 'RIG-21']) {
    expect(byId[id], id + ' row').toBeTruthy();
    expect(byId[id].status, id + ': ' + byId[id].detail).toBe('PASS');
  }
  // The mission asks for authored IK helper bones; the skeleton has none and
  // the runtime solves foot/hand/seat IK procedurally — recorded as a FAIL row.
  expect(byId['RIG-14'].status).toBe('FAIL');
  expect(byId['RIG-14'].detail).toMatch(/IK/i);
  expect(r.audit.bones).toBe(81);
  expect(r.audit.skeletonBones).toBe(80);
  expect(r.audit.morphs).toBe(175);
  expect(r.audit.faceBones).toBeGreaterThanOrEqual(12);
  expect(r.audit.skin.meshes).toBeGreaterThanOrEqual(3);
  expect(r.audit.skin.zero).toBe(0);
  expect(r.audit.skin.badSum).toBe(0);
  expect(r.audit.pass).toBe(r.audit.checks - r.audit.fail);
  expect(r.audit.fail).toBe(1);

  expect(r.models.length).toBe(10);
  for (const m of r.models) {
    expect(m.morphs, m.name + ' blendshapes').toBe(175);
    expect(m.bones, m.name + ' bones').toBe(81);
    expect(m.tris, m.name + ' triangles').toBeGreaterThan(2000);
    expect(m.skins, m.name + ' skinned meshes').toBeGreaterThanOrEqual(2);
  }
  expect(r.clips.length).toBe(80);
  for (const k of LOCO_KEYS) expect(r.clips.find((c) => c.key === k), k + ' clip row').toBeTruthy();
  for (const k of INTERACTION_KEYS) expect(r.clips.find((c) => c.key === k), k + ' clip row').toBeTruthy();
  for (const c of r.clips) {
    expect(c.duration, c.key + ' duration').toBeGreaterThan(0.1);
    // Rocketbox clips carry the full 81-bone rig (200+ tracks); clips captured or
    // derived from the Quaternius locomotion pack carry its 54 tracks (PickUp and
    // PutDown are slices of CrouchIdle), so only a floor applies to those.
    if (LOCO_KEYS.includes(c.key) || c.derived) expect(c.tracks, c.key + ' tracks').toBeGreaterThanOrEqual(40);
    else expect(c.tracks, c.key + ' tracks').toBeGreaterThan(100);
  }
  // Interactive derived clips are marked combined with their source slice.
  const waveM = r.clips.find((c) => c.key === 'WaveM');
  expect(waveM.derived).toBe(true);
  expect(waveM.source).toMatch(/^combined · /);
  expect(r.info.interactionClips).toBe(20);
  // Provenance is explicit: captured Quaternius clips vs derived (combined) ones.
  const jogM = r.clips.find((c) => c.key === 'JogM');
  expect(jogM.derived).toBe(false);
  expect(jogM.source).toMatch(/Jog_Fwd_Loop/);
  expect(jogM.source).not.toMatch(/^combined · /);
  const stumbleM = r.clips.find((c) => c.key === 'StumbleM');
  expect(stumbleM.derived).toBe(true);
  expect(stumbleM.source).toMatch(/^combined · /);
  const walkM = r.clips.find((c) => c.key === 'WalkM');
  expect(walkM.rootY).toBeTruthy();
  expect(walkM.rootY[1]).toBeGreaterThan(0.2);
  expect(walkM.rootY[1]).toBeLessThan(1.4);

  // DOM: validation rows, model table and clip table are rendered.
  expect(await page.locator('#clAudit .cl-audit-row').count()).toBe(r.audit.checks);
  expect(await page.locator('#clAudit .cl-audit-row[data-cl-check="RIG-14"][data-cl-status="FAIL"]').count()).toBe(1);
  expect(await page.locator('#clAudit .cl-audit-row[data-cl-check="RIG-06"][data-cl-status="PASS"]').count()).toBe(1);
  expect(await page.locator('#clModels .cl-model-row').count()).toBe(10);
  expect(await page.locator('#clClips .cl-clip-row').count()).toBe(80);
  expect(await page.locator('#clInteract .cl-interact-row').count()).toBe(10);
  expect(r.interactions.length).toBe(10);
  for (const row of r.interactions) {
    expect(row.available, row.kind + ' interaction clip').toBe(true);
    expect(row.duration).toBeGreaterThan(0.3);
  }
  expect(Object.keys(r.specs).length).toBeGreaterThanOrEqual(12);
  expect(r.specs.openDoor.anchorKind).toBe('doorHandle');
  expect(r.specs.phone.anchorKind).toBe('selfHead');
  expect(r.specs.handshake.contactTolerance).toBeLessThanOrEqual(0.05);

  // Facial expression system (ticket a0ea733b): 13 presets + automated checks.
  expect(r.expressions.length).toBe(13);
  for (const e of r.expressions) {
    expect(e.shapes, e.name + ' preset shapes').toBeGreaterThanOrEqual(3);
    expect(e.mapped, e.name + ' mapped morphs').toBe(e.shapes);
    expect(e.peak, e.name + ' peak influence').toBeGreaterThan(0.12);
    expect(e.active, e.name + ' active morphs').toBeGreaterThan(0);
  }
  expect(r.faceTest.checks.length).toBeGreaterThanOrEqual(6);
  expect(r.faceTest.fail).toBe(0);
  expect(r.faceTest.pass).toBe(r.faceTest.checks.length);
  for (const id of ['FACE-01', 'FACE-02', 'FACE-03', 'FACE-04', 'FACE-05', 'FACE-06']) {
    const row = r.faceTest.checks.find((c) => c.id === id);
    expect(row, id + ' check').toBeTruthy();
    expect(row.pass, id + ': ' + row.detail).toBe(true);
  }
  expect(await page.locator('#clFace .cl-face-row').count()).toBe(13);

  // Reaction physics (ticket 8f63c4a9): presets, automated checks and toggles.
  expect(Object.keys(r.reactionPresets).sort()).toEqual(['hitChest', 'hitHead', 'hitShoulder', 'push', 'stumble']);
  expect(r.reactionPresets.stumble.clip).toBe('Stumble');
  expect(r.reactionTest.checks.length).toBeGreaterThanOrEqual(4);
  expect(r.reactionTest.fail).toBe(0);
  expect(r.reactionTest.pass).toBe(r.reactionTest.checks.length);
  for (const id of ['REACT-01', 'REACT-02', 'REACT-03', 'REACT-04']) {
    const row = r.reactionTest.checks.find((c) => c.id === id);
    expect(row, id + ' check').toBeTruthy();
    expect(row.pass, id + ': ' + row.detail).toBe(true);
  }
  expect(await page.locator('#clReaction .cl-react-row').count()).toBe(8);
  const reactUi = await page.evaluate(() => {
    const L = window.CHARACTER_LAB;
    const hit = L.hit('hitChest', { strength: 1 });
    L.advance(0.2);
    const during = L.snapshot().reaction;
    L.advance(3.0);
    const after = L.snapshot().reaction;
    const fall = L.fall({ dir: 'forward' });
    L.advance(2.2);
    const fallen = L.snapshot().reaction;
    const getUp = L.getUp();
    L.advance(3.0);
    const stood = L.snapshot().reaction;
    L.resetReaction();
    const reset = L.snapshot().reaction;
    return { hit, during, after, fall, fallen, getUp, stood, reset, full: L.reaction(), errors: L.errors.slice(0, 3) };
  });
  expect(reactUi.errors).toEqual([]);
  expect(reactUi.hit).toBe(true);
  expect(reactUi.during.state).toBe('hit');
  expect(Math.abs(reactUi.during.torso)).toBeGreaterThan(0.02);
  expect(reactUi.after.state).toBe('idle');
  expect(reactUi.fall).toBe(true);
  expect(reactUi.fallen.fallAngle).toBeGreaterThan(1.2);
  expect(reactUi.fallen.clearMin).toBeGreaterThanOrEqual(-0.01);
  expect(reactUi.getUp).toBe(true);
  expect(reactUi.stood.state).toBe('idle');
  expect(Math.abs(reactUi.stood.fallAngle)).toBeLessThan(0.02);
  expect(reactUi.reset.rootY).toBe(0);
  expect(reactUi.full.finite).toBe(true);

  // Crowd LOD, budgets, density and variation (ticket ee59505c).
  expect(r.crowdTest.checks.length).toBeGreaterThanOrEqual(4);
  expect(r.crowdTest.fail).toBe(0);
  expect(r.crowdTest.pass).toBe(r.crowdTest.checks.length);
  for (const id of ['CROWD-01', 'CROWD-02', 'CROWD-03', 'CROWD-04']) {
    const row = r.crowdTest.checks.find((c) => c.id === id);
    expect(row, id + ' check').toBeTruthy();
    expect(row.pass, id + ': ' + row.detail).toBe(true);
  }
  expect(Object.keys(r.crowdTiers).sort()).toEqual(['far', 'medium', 'near']);
  expect(r.crowdTiers.near.lodDiv).toBe(1);
  expect(r.crowdTiers.medium.lodDiv).toBe(2);
  expect(r.crowdTiers.far.lodDiv).toBe(3);
  expect(r.crowdTiers.far.proxy).toBe(true);
  expect(r.crowdTiers.far.animation).toBe(false);
  expect(r.crowdTiers.far.physics).toBe(false);
  expect(Object.keys(r.crowdBudgets).sort()).toEqual(['high', 'low', 'medium']);
  expect(r.crowdBudgets.low.maxNpc).toBeLessThan(r.crowdBudgets.medium.maxNpc);
  expect(r.crowdBudgets.medium.maxNpc).toBeLessThan(r.crowdBudgets.high.maxNpc);
  expect(r.crowdBudgets.low.nearLimit).toBeLessThanOrEqual(r.crowdBudgets.low.maxNpc);
  expect(r.crowdSim.counts.near).toBeLessThanOrEqual(r.crowdSim.budget.nearLimit);
  expect(r.crowdSim.counts.medium).toBeLessThanOrEqual(r.crowdSim.budget.mediumLimit);
  expect(r.crowdSim.proxies).toBe(r.crowdSim.counts.far);
  expect(r.crowdSim.withinBudget).toBe(true);
  expect(r.variation.models).toBe(10);
  expect(new Set(r.variation.rows.map((v) => v.signature)).size).toBe(10);
  for (const v of r.variation.rows) {
    expect(v.voice && Number.isFinite(v.voice.pitch), v.model + ' voice').toBe(true);
    expect(v.gaitPhase).toBeGreaterThanOrEqual(0);
    expect(v.gaitPhase).toBeLessThan(1);
    expect(v.idlePhase).toBeGreaterThanOrEqual(0);
    expect(v.accessories.length).toBeGreaterThan(0);
  }
  expect(await page.locator('#clCrowd .cl-crowd-row').count()).toBe(3);
  expect(await page.locator('#clVariation .cl-var-row').count()).toBe(10);

  // Local utility AI routines and reactions (ticket 2ec66f69).
  expect(r.utilityTest.checks.length).toBeGreaterThanOrEqual(4);
  expect(r.utilityTest.fail).toBe(0);
  expect(r.utilityTest.pass).toBe(r.utilityTest.checks.length);
  for (const id of ['UTIL-01', 'UTIL-02', 'UTIL-03', 'UTIL-04']) {
    const row = r.utilityTest.checks.find((c) => c.id === id);
    expect(row, id + ' check').toBeTruthy();
    expect(row.pass, id + ': ' + row.detail).toBe(true);
  }
  expect(r.utilityGoals.length).toBe(12);
  expect(r.utilityGoals).toEqual(expect.arrayContaining(['work', 'eat', 'rest', 'talk', 'shelter', 'alert', 'follow', 'greet']));
  expect(r.utilityRoutines.length).toBeGreaterThanOrEqual(4);
  expect(r.utilityRoutines.map((p) => p.id)).toEqual(expect.arrayContaining(['morning', 'lunch', 'afternoon', 'break']));
  expect(r.utilityLunch.length).toBe(10);
  for (const row of r.utilityLunch) {
    expect(row.routine, row.name + ' lunch routine').toBe('lunch');
    expect(row.goal, row.name + ' lunch goal').toBe('eat');
    expect(row.top.length).toBe(4);
    expect(row.preferences.work).toBeGreaterThan(0);
    expect(row.emotion).toBe('tired');
  }
  let tiredGoals = 0;
  for (const row of r.utilityTired) {
    expect(row.emotion, row.name + ' emotion').toBe('tired');
    if (['rest', 'eat', 'sit'].includes(row.goal)) tiredGoals++;
  }
  expect(tiredGoals).toBeGreaterThanOrEqual(8);
  expect(await page.locator('#clUtility .cl-util-row').count()).toBe(10);
  const faceUi = await page.evaluate(() => {
    const L = window.CHARACTER_LAB;
    const ok = L.showExpression('laughing');
    const s1 = L.snapshot();
    const bad = L.showExpression('not-a-preset');
    L.clearExpression();
    const s2 = L.snapshot();
    const t = L.expressionTest();
    return { ok, bad, preset: s1.face && s1.face.preset, active: s1.face && s1.face.active, cleared: s2.face && s2.face.preset, tPass: t.pass, tFail: t.fail, tChecks: t.checks.length, errors: L.errors.slice(0, 3) };
  });
  expect(faceUi.errors).toEqual([]);
  expect(faceUi.ok).toBe(true);
  expect(faceUi.bad).toBe(false);
  expect(faceUi.preset).toBe('laughing');
  expect(faceUi.active).toBeGreaterThan(3);
  expect(faceUi.cleared).toBeNull();
  expect(faceUi.tFail).toBe(0);
  expect(faceUi.tPass).toBe(faceUi.tChecks);

  // Playback: model swap, clip switch, mixer advance, speed, pause, skeleton overlay.
  const p = await page.evaluate(() => {
    const L = window.CHARACTER_LAB;
    const okModel = L.selectModel('Business_Female_02');
    const okClip = L.playClip('WalkF');
    const t0 = L.advance(0.3);
    const s1 = L.snapshot();
    const okInter = L.playClip('WaveF');
    const ti = L.advance(0.25);
    const si = L.snapshot();
    L.playClip('WalkF');
    L.setSpeed(1);
    const v1 = L.advance(0.25);
    L.setSpeed(2);
    const t2 = L.advance(0.25);
    L.setSkeleton(true);
    const sk = L.snapshot();
    L.setSkeleton(false);
    const stopped = L.setPlaying(false);
    const pausedT = L.advance(0.4);
    const playing = L.setPlaying(true);
    const sEnd = L.snapshot();
    return { okModel, okClip, t0, s1, okInter, ti, si, v1, t2, sk, stopped, pausedT, playing, sEnd, errors: L.errors.slice(0, 5) };
  });
  expect(p.errors).toEqual([]);
  expect(p.okModel).toBe(true);
  expect(p.okClip).toBe(true);
  expect(p.s1.model).toBe('Business_Female_02');
  expect(p.s1.clip).toBe('WalkF');
  expect(p.s1.playing).toBe(true);
  expect(p.t0).toBeGreaterThan(0.25);
  expect(p.okInter).toBe(true);
  expect(p.si.clip).toBe('WaveF');
  expect(Number.isFinite(p.ti)).toBe(true);
  // 0.25 s at speed 1 advances the mixer by ~0.25 s; 0.25 s at speed 2 by ~0.5 s.
  const advSlow = p.v1;
  const advFast = p.t2 - p.v1;
  expect(advSlow, 'speed 1 mixer advance').toBeGreaterThan(0.2);
  expect(advFast, 'speed 2 doubles the mixer advance').toBeGreaterThan(advSlow * 1.7);
  expect(advFast, 'speed 2 doubles the mixer advance').toBeLessThan(advSlow * 2.3);
  expect(p.sk.skeleton).toBe(true);
  expect(p.sk.skeletonVisible).toBe(true);
  expect(p.stopped).toBe(false);
  expect(p.pausedT).toBeCloseTo(p.t2, 2);     // paused mixer holds its time
  expect(p.playing).toBe(true);
  expect(p.sEnd.playing).toBe(true);

  const errors = await page.evaluate(() => (window.CHARACTER_LAB.errors || []).slice(0, 5));
  expect(errors).toEqual([]);
});

test('Character Lab: the help sheet links to the lab page', async ({ page }) => {
  const res = await page.request.get('/index.html');
  expect(res.ok()).toBe(true);
  const html = await res.text();
  expect(html).toContain('id="helpCharacterLabBtn"');
  expect(html).toContain('Character lab');
  const lab = await page.request.get('/character-lab.html');
  expect(lab.ok()).toBe(true);
  expect(await lab.text()).toContain('src="src/qa/character-lab.js"');
});
