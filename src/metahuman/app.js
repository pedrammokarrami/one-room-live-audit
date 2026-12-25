import * as THREE from 'three';
import { HeroCharacter, LOD_DEFS } from './hero.js';
import { FaceController, EXPRESSIONS, expressionForMood } from './face.js';
import { VoiceIO, textToVisemes, estimateSpeechMs } from './voice.js';
import { HeroMind } from './mind.js';
import { createStage, HERO_MARK, SEAT } from './stage.js';
import { TestRecorder } from './recorder.js';
import { clamp, lerp, easeInOut, lerpAngle, sleep, detectLang, percentile, bytesToMB } from './util.js';

const $ = (id) => document.getElementById(id);
const QUERY = (() => { try { return new URLSearchParams(window.location.search); } catch (e) { return null; } })();

const PROFILES = {
  low: { id: 'low', label: 'LOW', pixelRatio: 1.0, shadow: 1024, dust: false, lodBase: 1, thresholds: [2.9, 4.1, 6.4] },
  medium: { id: 'medium', label: 'MEDIUM', pixelRatio: 1.35, shadow: 1024, dust: true, lodBase: 0, thresholds: [2.4, 4.3, 6.9] },
  high: { id: 'high', label: 'HIGH', pixelRatio: 2.0, shadow: 2048, dust: true, lodBase: 0, thresholds: [2.9, 4.9, 7.9] }
};
const QUALITY_ORDER = ['low', 'medium', 'high'];
const VIEWS = {
  portrait: { yaw: 0.18, pitch: 0.02, w: 0.68, h: 1.02, kind: 'follow' },
  full: { yaw: 0.3, pitch: 0.06, w: 0.95, h: 2.06, kind: 'follow' },
  face: { yaw: 0.09, pitch: 0.0, w: 0.46, h: 0.52, kind: 'face' },
  stage: { yaw: 0.5, pitch: 0.11, w: 1.75, h: 2.5, kind: 'stage' }
};
const EXPRESSION_ACTIONS = new Set(EXPRESSIONS.filter((e) => e !== 'listening'));
const STATE_KEY_QUALITY = 'metahuman.quality.v1';
const DEMO_LINE = 'Hello. I am Noor, a digital human with production rigging, official motion clips and a local mind. Watch my lips, my hands, and my face.';

const state = {
  ready: false, fatal: null, errors: [],
  quality: 'low', lodOverride: null, view: 'portrait', seated: false,
  token: 0, chatBusy: false, chatChain: Promise.resolve(), chatSpeaking: false,
  demoRunning: false, demoAbort: false, benchRunning: null, selfTesting: false,
  ttsOn: true, autoSet: true, recording: false,
  probe: null, feasibility: null, lastBenchmark: null, lastReport: null,
  bootMs: null, readyAt: null,
  fps: { avg: 0, p95: 0 }, lastStats: { calls: 0, triangles: 0 }, lodDistance: 0,
  lastMoodExpr: null, lowFpsSeconds: 0, lastQualityStepAt: 0,
  pendingVideoNote: ''
};

let renderer, scene, camera, stage, hero, face, mind, voice, recorder;
let canvas;
const cam = {
  yaw: 0.18, pitch: 0.02, dist: 2.5, target: new THREE.Vector3(HERO_MARK.x, 1.4, HERO_MARK.z),
  tYaw: 0.18, tPitch: 0.02, tDist: 2.5, tTarget: new THREE.Vector3(HERO_MARK.x, 1.4, HERO_MARK.z),
  view: 'portrait', userAdjusted: false
};
const frameTimes = [];
let perfHudAt = 0, mindHudAt = 0, lastFrameTs = 0;
const BOOT_T0 = (typeof performance !== 'undefined' ? performance.now() : 0);

/* A stable API object exists before boot finishes so tests and hosts can watch readiness. */
const api = {
  get ready() { return state.ready; },
  get fatal() { return state.fatal; },
  get errors() { return state.errors.slice(); },
  get state() { return snapshotState(); },
  get camera() { return { yaw: +cam.yaw.toFixed(3), pitch: +cam.pitch.toFixed(3), dist: +cam.dist.toFixed(3), view: cam.view, userAdjusted: cam.userAdjusted }; },
  get lastBenchmark() { return state.lastBenchmark; },
  get lastReport() { return state.lastReport; },
  get recorder() { return recorder ? recorder.describe() : null; }
};
window.METAHUMAN = api;

function recordError(where, err) {
  const msg = String((err && err.message) || err || 'error');
  state.errors.push({ where, message: msg, at: Date.now() });
  if (state.errors.length > 40) state.errors.shift();
  console.error('[METAHUMAN]', where, err);
}
window.addEventListener('error', (ev) => recordError('window', ev.message || ev.error || 'script error'));
window.addEventListener('unhandledrejection', (ev) => recordError('promise', ev.reason || 'unhandled rejection'));

function setLoading(p, label) {
  const pct = Math.round(clamp(p) * 100);
  const bar = $('mh-load-bar'), pctEl = $('mh-load-pct'), labelEl = $('mh-load-label');
  if (bar) bar.style.width = pct + '%';
  if (pctEl) pctEl.textContent = pct + '%';
  if (label && labelEl) labelEl.textContent = label;
}

/* =========================================================
   capability / feasibility probing
   ========================================================= */
function probeEnvironment() {
  const gl = renderer.getContext();
  let gpu = 'unknown WebGL renderer';
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) gpu = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || gpu;
  } catch (e) { /* privacy-restricted browser */ }
  const ua = navigator.userAgent || '';
  const platform = /iPhone/i.test(ua) ? 'iPhone' : /iPad/i.test(ua) ? 'iPad' : /Android/i.test(ua) ? 'Android' : /Mac/i.test(ua) ? 'Mac' : /Win/i.test(ua) ? 'Windows' : 'Other';
  const coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  const touch = (navigator.maxTouchPoints || 0) > 0;
  let webgpu = 'gpu' in navigator;
  return {
    at: new Date().toISOString(),
    userAgent: ua, platform, touch, coarsePointer: coarse,
    viewport: { width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio || 1, orientation: window.innerWidth < window.innerHeight ? 'portrait' : 'landscape' },
    hardware: { cores: navigator.hardwareConcurrency || null, deviceMemoryGB: navigator.deviceMemory || null },
    webgl: {
      version: gl.getParameter(gl.VERSION), glsl: gl.getParameter(gl.SHADING_LANGUAGE_VERSION), gpu,
      maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE), maxAnisotropy: renderer.capabilities.getMaxAnisotropy(),
      webgl2: typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext
    },
    apis: {
      webgpu, speechSynthesis: typeof window.speechSynthesis !== 'undefined',
      speechRecognition: typeof (window.SpeechRecognition || window.webkitSpeechRecognition) !== 'undefined',
      mediaRecorder: typeof MediaRecorder !== 'undefined',
      canvasCaptureStream: typeof HTMLCanvasElement.prototype.captureStream === 'function',
      webAudio: typeof (window.AudioContext || window.webkitAudioContext) !== 'undefined',
      secureContext: !!window.isSecureContext, online: navigator.onLine !== false, languages: navigator.languages || [navigator.language]
    }
  };
}

function defaultQuality() {
  const ua = navigator.userAgent || '';
  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  const touch = (navigator.maxTouchPoints || 0) > 0;
  if (/iPhone|iPad|iPod|Android/i.test(ua) || coarse || touch) return 'low';
  return (navigator.hardwareConcurrency || 0) >= 8 ? 'high' : 'medium';
}

function buildFeasibility(probe) {
  return {
    verdict: 'PARTIAL',
    headline: 'Native MetaHuman runtime not executed in this environment; a tested browser vertical slice was built instead.',
    environment: {
      host: 'FreeMilk iOS app · WKWebView · no shell, no desktop GPU, no Unreal Engine editor exposed to this project',
      unrealInstalled: 'Not detectable from the browser sandbox and not installed in this environment (cannot run Unreal Engine on iOS).',
      unrealLatest: 'Unreal Engine 5.9 / MetaHuman 5.9 (released 10 Dec 2026 per public search results; verified 24 Dec 2026).',
      metaHumanCreator: 'MetaHuman Creator has been integrated into Unreal Engine since UE 5.6 (June 2025). The old browser app was wound down in 2026. Authoring or exporting a MetaHuman needs a desktop Unreal Engine install and an Epic Games account.'
    },
    sources: [
      'https://dev.epicgames.com/documentation/en-us/metahuman/metahuman-creator-in-unreal-engine',
      'https://www.unrealengine.com',
      'https://www.metahuman.com',
      'https://github.com/microsoft/Microsoft-Rocketbox',
      'https://huggingface.co/datasets/codepawl/rocketbox-avatars-glb'
    ],
    conclusion: [
      'Feasible now: browser-side hero with PBR textures, 175 blendshapes, official motion clips, lip sync, local brain, memory, LOD ladder, FPS instrumentation and a real test studio — all verified live on this device.',
      'Not done here: authoring a native MetaHuman in MetaHuman Creator, UE MetaHuman Animator body/face capture, Audio2Face / MetaHuman lip sync, UE LODs and UE performance capture. The native path is specified in docs/METAHUMAN_NPC.md and ue/MetaHumanNPC/HANDOFF.md.',
      'Honest label: this build is a production-style browser vertical slice using MIT Rocketbox assets, not an Unreal Engine MetaHuman build.'
    ],
    probe
  };
}

/* =========================================================
   boot
   ========================================================= */
async function boot() {
  try {
    setLoading(0.02, 'Starting WebGL renderer');
    canvas = $('mh-canvas');
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance', stencil: false });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const storedQuality = (() => { try { return localStorage.getItem(STATE_KEY_QUALITY); } catch (e) { return null; } })();
    const urlQuality = QUERY && QUERY.get('quality');
    const q = [urlQuality, storedQuality].find((x) => x && PROFILES[x]) || defaultQuality();
    state.quality = q;

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(32, window.innerWidth / Math.max(1, window.innerHeight), 0.05, 80);
    scene.add(camera);

    setLoading(0.06, 'Lighting the digital-human studio');
    await sleep(30);
    stage = createStage(scene, renderer, { dust: PROFILES[state.quality].dust });

    setLoading(0.1, 'Loading hero LODs and official motion clips');
    await sleep(20);
    hero = new HeroCharacter({ maxAnisotropy: renderer.capabilities.getMaxAnisotropy(), renderer });
    scene.add(hero.group);
    hero.group.position.set(HERO_MARK.x, 0, HERO_MARK.z);
    hero.group.rotation.y = HERO_MARK.ry;
    await hero.load((p, label) => setLoading(0.1 + p * 0.74, label));

    setLoading(0.86, 'Binding 175 face blendshapes');
    await sleep(20);
    face = new FaceController(hero);
    hero.onLODsReady(() => { if (state.ready) { updateLOD(); updatePerfHud(); } });
    mind = new HeroMind();
    voice = new VoiceIO();
    recorder = new TestRecorder();
    await voice.init();

    state.probe = probeEnvironment();
    state.feasibility = buildFeasibility(state.probe);

    setLoading(0.93, 'Calibrating quality, LOD and camera');
    applyProfile(true);
    await sleep(20);
    bindUI();
    updateSuggestions();
    addMessage('noor', "Hello — I'm Noor. I can talk, remember, move and show you how this digital human is built. Ask me anything, or try a prompt below.");
    setChatStatus('Local brain · offline · text-driven lip sync', null);
    setView('portrait', { instant: true });
    updateLOD();
    updateMindPanel();
    updatePerfHud();
    syncControls();

    state.ready = true;
    state.bootMs = Math.round(performance.now() - BOOT_T0);
    state.readyAt = new Date().toISOString();
    setLoading(1, 'Ready');
    $('mh-loader').classList.add('is-hidden');
    lastFrameTs = performance.now();
    requestAnimationFrame(frame);
  } catch (err) {
    state.fatal = String((err && err.stack) || err);
    recordError('boot', err);
    const fatal = $('mh-fatal');
    if (fatal) { fatal.hidden = false; fatal.textContent = 'Boot failed: ' + (err && err.message ? err.message : err); }
    const label = $('mh-load-label');
    if (label) label.textContent = 'Could not start the digital human';
  }
}

/* =========================================================
   quality, LOD, view, camera
   ========================================================= */
function applyProfile(initial) {
  const p = PROFILES[state.quality] || PROFILES.medium;
  const dpr = Math.min(window.devicePixelRatio || 1, p.pixelRatio);
  renderer.setPixelRatio(dpr);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  if (camera) { camera.aspect = window.innerWidth / Math.max(1, window.innerHeight); camera.updateProjectionMatrix(); }
  if (stage) { stage.setShadowQuality(p.shadow); stage.setDust(p.dust); }
  const chip = $('qualityChip');
  if (chip) chip.textContent = p.label;
  const sel = $('qualitySelect');
  if (sel) sel.value = p.id;
  if (!initial) syncViewDistance();
  updateLOD();
}

function setQuality(q, opts = {}) {
  if (!PROFILES[q]) return state.quality;
  state.quality = q;
  try { localStorage.setItem(STATE_KEY_QUALITY, q); } catch (e) { /* noop */ }
  applyProfile(false);
  if (!opts.silent) setChatStatus('Quality profile: ' + PROFILES[q].label + ' · LOD ladder rebuilt', null);
  updatePerfHud();
  return state.quality;
}

function setLODOverride(v) {
  state.lodOverride = (v === null || v === undefined || v === 'auto') ? null : clamp(v | 0, 0, LOD_DEFS.length - 1);
  const sel = $('lodSelect');
  if (sel) sel.value = state.lodOverride === null ? 'auto' : String(state.lodOverride);
  updateLOD();
  updatePerfHud();
  return state.lodOverride;
}

function computeLODIndex() {
  if (state.lodOverride !== null) return state.lodOverride;
  const p = PROFILES[state.quality] || PROFILES.medium;
  const ref = new THREE.Vector3(hero.group.position.x, hero.group.position.y + (state.seated ? 0.95 : 1.25), hero.group.position.z);
  const dist = camera.position.distanceTo(ref);
  state.lodDistance = dist;
  let idx = p.lodBase;
  for (const th of p.thresholds) if (dist >= th) idx++;
  return Math.min(LOD_DEFS.length - 1, idx);
}

function updateLOD() {
  if (!hero || !hero.ready || !camera) return 0;
  const idx = computeLODIndex();
  if (idx !== hero.active) hero.setActive(idx);
  return idx;
}

function fitDistance(desiredW, desiredH) {
  const vFov = THREE.MathUtils.degToRad(camera.fov);
  const aspect = camera.aspect || 1;
  const distH = (desiredH / 2) / Math.tan(vFov / 2);
  const distW = (desiredW / 2) / (Math.tan(vFov / 2) * aspect);
  return Math.max(distH, distW);
}

function syncViewDistance() {
  if (!camera || !hero || !hero.ready) return;
  const v = VIEWS[cam.view] || VIEWS.portrait;
  cam.tDist = clamp(fitDistance(v.w, v.h), 0.6, 8.5);
  if (!cam.userAdjusted) {
    cam.tYaw = v.yaw; cam.tPitch = v.pitch;
    syncViewTarget();
    cam.yaw = cam.tYaw; cam.pitch = cam.tPitch; cam.dist = cam.tDist;
    cam.target.copy(cam.tTarget);
  }
  applyCamera(0);
}

function syncViewTarget() {
  const v = VIEWS[cam.view] || VIEWS.portrait;
  if (v.kind === 'stage') { cam.tTarget.set(0.0, 1.12, -0.2); return; }
  const head = hero.getBoneWorldPosition('Bip01_Head');
  const root = hero.group.position;
  const hx = head ? head.x : root.x, hy = head ? head.y : root.y + 1.5, hz = head ? head.z : root.z;
  if (v.kind === 'face') cam.tTarget.set(hx, hy + 0.01, hz);
  else if (v.kind === 'follow' && cam.view === 'portrait') cam.tTarget.set(hx, hy - 0.12, hz);
  else cam.tTarget.set(root.x, root.y + (state.seated ? 0.8 : 0.93), root.z);
}

function setView(name, opts = {}) {
  if (!VIEWS[name]) return cam.view;
  const v = VIEWS[name];
  cam.view = name; state.view = name; cam.userAdjusted = false;
  cam.tYaw = v.yaw; cam.tPitch = v.pitch;
  cam.tDist = clamp(fitDistance(v.w, v.h), 0.6, 8.5);
  syncViewTarget();
  if (opts.instant) {
    cam.yaw = cam.tYaw; cam.pitch = cam.tPitch; cam.dist = cam.tDist; cam.target.copy(cam.tTarget);
    applyCamera(0);
    updateLOD();
  }
  document.querySelectorAll('#viewRail button').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
  return cam.view;
}

function applyCamera(dt) {
  if (!camera) return;
  const k = dt > 0 ? 1 - Math.exp(-dt * 5.2) : 1;
  const kTarget = dt > 0 ? 1 - Math.exp(-dt * 10) : 1;
  cam.yaw = lerp(cam.yaw, cam.tYaw, k);
  cam.pitch = lerp(cam.pitch, cam.tPitch, k);
  cam.dist = lerp(cam.dist, cam.tDist, k);
  cam.target.lerp(cam.tTarget, kTarget);
  const cp = Math.cos(cam.pitch);
  camera.position.set(
    cam.target.x + Math.sin(cam.yaw) * cp * cam.dist,
    cam.target.y + Math.sin(cam.pitch) * cam.dist,
    cam.target.z + Math.cos(cam.yaw) * cp * cam.dist
  );
  camera.lookAt(cam.target);
}

function onResize() {
  if (!renderer || !camera) return;
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
  camera.updateProjectionMatrix();
  if (!cam.userAdjusted) syncViewDistance();
  else applyCamera(0);
}

/* =========================================================
   hero actions / sequences
   ========================================================= */
async function wait(ms, token) {
  const end = performance.now() + Math.max(0, ms);
  while (performance.now() < end) {
    if (token !== undefined && token !== state.token) return false;
    await sleep(Math.min(40, Math.max(1, end - performance.now())));
  }
  return token === undefined || token === state.token;
}

function atHome() {
  return !state.seated && Math.hypot(hero.group.position.x - HERO_MARK.x, hero.group.position.z - HERO_MARK.z) < 0.07;
}

function setHeroSeated(flag) {
  state.seated = !!flag;
  hero.group.userData.seated = !!flag;
}

async function turnHero(yaw, dur, token) {
  const start = performance.now();
  const y0 = hero.group.rotation.y;
  while (true) {
    if (token !== state.token) return false;
    const t = Math.min(1, (performance.now() - start) / Math.max(1, dur * 1000));
    hero.group.rotation.y = lerpAngle(y0, yaw, easeInOut(t));
    if (t >= 1) break;
    await sleep(16);
  }
  hero.group.rotation.y = yaw;
  return true;
}

/* Tween the hero root to a point while playing Walk (in-place clip + capsule
   movement, the same split the ONE ROOM engine uses). */
async function tweenHero(x, z, dur, opts = {}) {
  const token = opts.token;
  const sx = hero.group.position.x, sz = hero.group.position.z, sy = hero.group.rotation.y;
  const dx = x - sx, dz = z - sz, dist = Math.hypot(dx, dz);
  if (dist < 0.012) return token === undefined || token === state.token;
  const moveYaw = Math.atan2(dx, dz);
  const speed = dist / Math.max(0.15, dur);
  if (opts.walk !== false) { hero.setClip('Walk', { fade: 0.2 }); hero.setSpeed(speed); }
  const start = performance.now();
  let last = start;
  while (true) {
    if (token !== state.token) return false;
    const now = performance.now();
    const t = Math.min(1, (now - start) / Math.max(1, dur * 1000));
    const e = easeInOut(t);
    hero.group.position.x = lerp(sx, x, e);
    hero.group.position.z = lerp(sz, z, e);
    hero.group.rotation.y = lerpAngle(sy, moveYaw, easeInOut(Math.min(1, t * 1.6)));
    last = now;
    if (t >= 1) break;
    await sleep(16);
  }
  void last;
  hero.group.position.set(x, 0, z);
  hero.group.rotation.y = moveYaw;
  return true;
}

async function performSit(token) {
  if (state.seated) {
    if (hero.current !== 'SitType') hero.setClip('SitType', { fade: 0.3 });
    return token === state.token;
  }
  if (!(await tweenHero(SEAT.x, SEAT.z, 1.45, { walk: true, token }))) return false;
  if (!(await turnHero(SEAT.ry, 0.3, token))) return false;
  hero.setClip('Sit', { fade: 0.12, restart: true });
  if (!(await wait(hero.oneShotSpan('Sit') * 1000, token))) return false;
  setHeroSeated(true);
  hero.setClip('SitType', { fade: 0.3 });
  return true;
}

async function performStand(token) {
  if (!state.seated) {
    if (atHome()) { if (hero.current !== 'Idle') hero.setClip('Idle', { fade: 0.25 }); return token === state.token; }
    if (!(await tweenHero(HERO_MARK.x, HERO_MARK.z, 0.8, { walk: true, token }))) return false;
    if (!(await turnHero(HERO_MARK.ry, 0.3, token))) return false;
    hero.setClip('Idle', { fade: 0.25 });
    return true;
  }
  hero.setClip('StandUp', { fade: 0.14, restart: true });
  if (!(await wait(hero.oneShotSpan('StandUp') * 1000, token))) return false;
  setHeroSeated(false);
  if (!(await tweenHero(HERO_MARK.x, HERO_MARK.z, 1.3, { walk: true, token }))) return false;
  if (!(await turnHero(HERO_MARK.ry, 0.3, token))) return false;
  hero.setClip('Idle', { fade: 0.3 });
  return true;
}

async function ensureStandingHome(token) {
  if (token !== state.token) return false;
  if (state.seated) return await performStand(token);
  if (!atHome()) {
    if (!(await tweenHero(HERO_MARK.x, HERO_MARK.z, 0.8, { walk: true, token }))) return false;
    if (!(await turnHero(HERO_MARK.ry, 0.3, token))) return false;
    hero.setClip('Idle', { fade: 0.25 });
  }
  return token === state.token;
}

async function performWalkDemo(token) {
  if (!(await ensureStandingHome(token))) return false;
  const ax = HERO_MARK.x + 0.78, az = HERO_MARK.z - 0.92;
  if (!(await tweenHero(ax, az, 1.15, { walk: true, token }))) return false;
  if (!(await turnHero(Math.atan2(HERO_MARK.x - ax, HERO_MARK.z - az), 0.34, token))) return false;
  if (!(await wait(240, token))) return false;
  if (!(await tweenHero(HERO_MARK.x, HERO_MARK.z, 1.15, { walk: true, token }))) return false;
  if (!(await turnHero(HERO_MARK.ry, 0.34, token))) return false;
  hero.setClip('Idle', { fade: 0.3 });
  return true;
}

/* One action from the rail / chat / demo. Expects a current token. */
async function runActionInternal(kind, opts = {}) {
  const token = opts.token !== undefined ? opts.token : state.token;
  switch (kind) {
    case 'sit': await performSit(token); break;
    case 'stand': await performStand(token); break;
    case 'walk': await performWalkDemo(token); break;
    case 'gesture':
      if (!(await ensureStandingHome(token))) break;
      hero.setClip('Present', { fade: 0.2, restart: true });
      if (await wait(2700, token)) hero.setClip('Idle', { fade: 0.3 });
      break;
    case 'talk':
      if (!(await ensureStandingHome(token))) break;
      hero.setClip('Talk', { fade: 0.25, restart: true });
      if (await wait(3600, token)) hero.setClip('Idle', { fade: 0.3 });
      break;
    case 'listen':
      if (!(await ensureStandingHome(token))) break;
      face.setListening(true);
      hero.setClip('Listen', { fade: 0.25, restart: true });
      if (await wait(3600, token)) hero.setClip('Idle', { fade: 0.3 });
      face.setListening(false);
      break;
    case 'idle':
      await ensureStandingHome(token);
      if (token === state.token) hero.setClip('Idle', { fade: 0.25 });
      break;
    default: break;
  }
  return token === state.token;
}

async function handleAction(kind) {
  if (!state.ready || state.demoRunning) return;
  if (EXPRESSION_ACTIONS.has(kind)) {
    mind.conversationStarted();
    face.setExpression(kind === 'neutral' ? null : kind, { duration: kind === 'neutral' ? 0 : 6 });
    highlightAction(kind);
    return;
  }
  const token = ++state.token;
  mind.conversationStarted();
  voice.cancel();
  face.stopLipSync();
  face.setExpression(null);
  highlightAction(kind);
  await runActionInternal(kind, { token });
}

function highlightAction(kind) {
  document.querySelectorAll('#actionRail button').forEach((b) => b.classList.toggle('active', b.dataset.action === kind));
}

function resetHeroToMark() {
  hero.group.position.set(HERO_MARK.x, 0, HERO_MARK.z);
  hero.group.rotation.y = HERO_MARK.ry;
  setHeroSeated(false);
  hero.setClip('Idle', { fade: 0.2, restart: true });
  face.stopLipSync();
  face.setExpression(null);
  face.setListening(false);
}

/* =========================================================
   autonomous work (NpcBrain decides, body performs)
   ========================================================= */
async function runAutonomous(intent, duration) {
  const token = ++state.token;
  const label = intent.label || intent.kind;
  setChatStatus('Autonomous work · ' + label, 'busy');
  const place = intent.place;
  try {
    if (place === 'desk') {
      const ok = await performSit(token);
      if (ok && token === state.token) {
        hero.setClip('SitType', { fade: 0.3 });
        await wait(duration * 1000, token);
      }
    } else if (place === 'plaza') {
      if (await ensureStandingHome(token)) {
        if (token === state.token) await performWalkDemo(token);
        await wait(Math.max(0, duration * 1000 - 4300), token);
      }
    } else if (place === 'lounge') {
      if (await ensureStandingHome(token)) {
        hero.setClip('Idle', { fade: 0.3 });
        await wait(duration * 1000, token);
      }
    } else {
      if (await ensureStandingHome(token)) {
        const clip = 'Present';
        hero.setClip(clip, { fade: 0.25, restart: true });
        if (await wait(Math.min(duration * 1000, 2800), token)) {
          if (token === state.token) hero.setClip('Idle', { fade: 0.3 });
          await wait(Math.max(0, duration * 1000 - 2800), token);
        }
      }
    }
  } catch (e) { recordError('autonomy', e); }
  if (token === state.token) {
    if (hero.current === 'Present') hero.setClip('Idle', { fade: 0.3 });
    setChatStatus('Local brain · offline · text-driven lip sync', null);
  }
  updateMindPanel();
}

/* =========================================================
   conversation
   ========================================================= */
async function prepareForConversation(token) {
  if (state.seated) return await performStand(token);
  if (!atHome()) {
    if (!(await tweenHero(HERO_MARK.x, HERO_MARK.z, 0.8, { walk: true, token }))) return false;
    if (!(await turnHero(HERO_MARK.ry, 0.3, token))) return false;
    hero.setClip('Idle', { fade: 0.25 });
  }
  return token === state.token;
}

function sendChat(text) {
  const t = String(text || '').trim();
  if (!t || !state.ready || state.demoRunning) return Promise.resolve();
  voice.cancel();
  state.token++;
  const run = () => processChat(t);
  state.chatChain = state.chatChain.then(run, run).catch((e) => recordError('chat', e));
  return state.chatChain;
}

async function processChat(text) {
  if (state.demoRunning) return;
  addMessage('user', text);
  const input = $('chatInput'); if (input) input.value = '';
  state.chatBusy = true; updateChatControls(true);
  const token = ++state.token;
  voice.cancel(); face.stopLipSync(); face.setExpression(null);
  setChatStatus('Thinking…', 'busy');
  const replyPromise = mind.respond(text);
  const homePromise = prepareForConversation(token);
  let reply = null;
  try { reply = await replyPromise; } catch (e) { recordError('mind', e); }
  if (!reply) {
    state.chatBusy = false; updateChatControls(false); setChatStatus('Local brain · offline', null); return;
  }
  addMessage('noor', reply.text, reply.source === 'provider' ? 'LLM provider' : null);
  const homeOk = await homePromise;
  state.chatBusy = false; updateChatControls(false);
  if (!homeOk || token !== state.token) { setChatStatus('Interrupted', null); return; }
  await deliverReply(reply, token);
  updateMindPanel(); updateSuggestions();
}

async function deliverReply(reply, token) {
  const text = reply.text;
  const lang = detectLang(text);
  const fa = lang === 'fa-IR';
  const est = estimateSpeechMs(text);
  const timeline = textToVisemes(text);
  if (reply.expression) face.setExpression(reply.expression, { duration: est / 1000 + 2.2 });
  else face.setExpression(null);
  if (reply.gesture === 'Listen') face.setListening(true);
  let actionPromise = null;
  if (reply.action) {
    actionPromise = runActionInternal(reply.action, { token });
  } else {
    hero.setClip('Talk', { fade: 0.25, restart: true });
  }
  state.chatSpeaking = true;
  face.startLipSync(timeline, state.ttsOn ? 'tts' : 'silent');
  const speechStart = performance.now();
  if (state.ttsOn) {
    setChatStatus('Speaking…', 'busy');
    let result = null;
    try {
      const speakPromise = voice.speak(text, {
        lang: fa ? 'fa-IR' : 'en-US',
        onStart: () => setChatStatus('Speaking…', 'busy')
      });
      // Never let a stuck speech engine block the conversation: the viseme
      // timeline's own length (+margin) bounds the wait.
      const capPromise = sleep(Math.min(12000, timeline.duration * 1000 + 2400)).then(() => null);
      result = await Promise.race([speakPromise, capPromise]);
    } catch (e) { recordError('voice', e); }
    if (token !== state.token) { face.stopLipSync(); state.chatSpeaking = false; face.setListening(false); return; }
    if (!result || (!result.spoken && !result.started)) {
      // Browser TTS unavailable or blocked: keep demonstrating the viseme
      // timeline silently so lip sync can still be judged visually.
      face.lip.source = 'silent-fallback';
      setChatStatus('TTS unavailable — silent lip sync fallback', 'warn');
      const remaining = timeline.duration * 1000 - (performance.now() - speechStart);
      if (remaining > 0) await wait(Math.min(remaining, 6000), token);
    }
  } else {
    setChatStatus('Silent lip sync · voice output off', 'warn');
    await wait(Math.min(timeline.duration * 1000, 8000), token);
  }
  face.stopLipSync();
  face.setListening(false);
  state.chatSpeaking = false;
  if (token !== state.token) return;
  await wait(110, token);
  if (!reply.action && token === state.token && !state.seated) {
    // Only fade to Idle if the body is not being driven by the action sequence.
    hero.setClip('Idle', { fade: 0.35 });
  }
  if (actionPromise) actionPromise.catch((e) => recordError('reply-action', e));
  setChatStatus('Local brain · offline · text-driven lip sync', null);
  updateMindPanel();
}

async function toggleMic() {
  const btn = $('btn-mic');
  if (!voice.Recognition) { setChatStatus('Speech recognition is not available in this browser — type instead', 'warn'); return; }
  if (btn.classList.contains('listening')) { return; }
  voice.cancel(); face.stopLipSync();
  btn.classList.add('listening'); btn.disabled = true;
  face.setListening(true);
  setChatStatus('Listening… speak now', 'busy');
  const input = $('chatInput');
  try {
    const res = await voice.listen({ lang: detectLang(input.value) === 'fa-IR' ? 'fa-IR' : 'en-US', timeoutMs: 9000 });
    setChatStatus('Heard: ' + res.transcript, null);
    btn.classList.remove('listening'); btn.disabled = false; face.setListening(false);
    await sendChat(res.transcript);
  } catch (e) {
    btn.classList.remove('listening'); btn.disabled = false; face.setListening(false);
    setChatStatus('Mic: ' + String((e && e.message) || e).replace('Speech recognition: ', ''), 'warn');
  }
}

/* =========================================================
   UI helpers
   ========================================================= */
function addMessage(role, text, tag) {
  const box = $('transcript'); if (!box) return;
  const el = document.createElement('div');
  el.className = 'mh-msg ' + (role === 'user' ? 'user' : 'noor');
  if (tag) { const t = document.createElement('span'); t.className = 'mh-msg-tag'; t.textContent = tag; el.appendChild(t); }
  const body = document.createElement('span'); body.textContent = text; el.appendChild(body);
  box.appendChild(el);
  while (box.children.length > 10) box.removeChild(box.firstChild);
  box.scrollTop = box.scrollHeight;
}

function setChatStatus(text, tone) {
  const el = $('chatStatus'), dot = $('statusDot');
  if (el) el.textContent = text;
  if (dot) dot.className = 'mh-dot' + (tone ? ' ' + tone : '');
}

function updateChatControls(disabled) {
  const input = $('chatInput'), send = $('btn-send');
  if (input) { input.disabled = !!disabled; }
  if (send) { send.disabled = !!disabled; send.textContent = disabled ? '…' : 'Send'; }
}

function updateSuggestions() {
  const box = $('suggestions'); if (!box) return;
  const list = mind.suggestions().slice(0, 5);
  box.textContent = '';
  for (const s of list) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = s;
    b.addEventListener('click', () => sendChat(s));
    box.appendChild(b);
  }
}

function setBar(id, value) { const el = $(id); if (el) el.style.width = Math.round(clamp(value) * 100) + '%'; }

function updateMindPanel() {
  if (!mind || !$('moodBadge')) return;
  const s = mind.summary();
  $('moodBadge').textContent = s.mood.en;
  $('mindPhase').textContent = s.phase + ' · ' + (s.provider.configured ? 'LLM provider connected' : 'offline local brain') + ' · v' + s.emotion.valence.toFixed(2);
  $('valValence').textContent = s.emotion.valence.toFixed(2);
  $('valArousal').textContent = s.emotion.arousal.toFixed(2);
  $('valTrust').textContent = s.emotion.trust.toFixed(2);
  $('valFocus').textContent = s.needs.focus.toFixed(2);
  $('valEnergy').textContent = s.needs.energy.toFixed(2);
  $('valSocial').textContent = s.needs.social.toFixed(2);
  setBar('barValence', (s.emotion.valence + 1) / 2);
  setBar('barArousal', s.emotion.arousal);
  setBar('barTrust', s.emotion.trust);
  setBar('barFocus', s.needs.focus);
  setBar('barEnergy', s.needs.energy);
  setBar('barSocial', s.needs.social);
  $('mindGoal').textContent = s.activeGoal.en;
  if (s.autonomy.active && s.autonomy.intent) $('mindAutonomy').textContent = 'Working: ' + s.autonomy.intent.label + ' (' + s.autonomy.intent.place + ', ' + s.autonomy.intent.endsIn + ' s left)';
  else if (!s.autonomy.enabled) $('mindAutonomy').textContent = 'Autonomous loop paused';
  else if (s.autonomy.nextIn > 0) $('mindAutonomy').textContent = 'Observing · next decision in ' + Math.max(0, Math.round(s.autonomy.nextIn)) + ' s';
  else $('mindAutonomy').textContent = 'Deciding what to do next…';
  const mem = $('mindMemory'); mem.textContent = '';
  if (!s.memory.facts.length) { const li = document.createElement('li'); li.textContent = 'Nothing stored yet. Tell Noor your name or something you enjoy.'; mem.appendChild(li); }
  else for (const f of s.memory.facts.slice(-5)) { const li = document.createElement('li'); li.textContent = f.text; mem.appendChild(li); }
  const dec = $('mindDecisions'); dec.textContent = '';
  if (!s.decisionLog.length) { const li = document.createElement('li'); li.textContent = 'No decisions yet.'; dec.appendChild(li); }
  else for (const d of s.decisionLog.slice(-4).reverse()) { const li = document.createElement('li'); li.textContent = 't=' + d.t + 's · ' + d.task + ' (' + d.kind + ', score ' + d.score + ')'; dec.appendChild(li); }
  $('mindCounts').textContent = s.decisions + ' decisions · ' + s.tasksDone + ' tasks done · ' + s.memory.interactions + ' chats';
}

function updatePerfHud() {
  if (!hero || !hero.ready) return;
  const inst = hero.activeInstance();
  const fps = state.fps.avg || 0;
  $('statFps').textContent = fps ? fps.toFixed(0) : '—';
  $('statP95').textContent = state.fps.p95 ? state.fps.p95.toFixed(1) : '—';
  $('statLod').textContent = state.lodOverride !== null ? 'L' + hero.active + ' (forced)' : 'L' + hero.active;
  $('statTris').textContent = (inst.tris / 1000).toFixed(1) + 'k';
  $('statCalls').textContent = String(state.lastStats.calls || 0);
  $('statDist').textContent = state.lodDistance ? state.lodDistance.toFixed(1) + ' m' : '—';
  const chip = $('qualityChip'); if (chip) chip.textContent = (PROFILES[state.quality] || PROFILES.medium).label;
  const gpu = $('gpuLine');
  if (gpu && state.probe) gpu.textContent = 'GPU: ' + state.probe.webgl.gpu + ' · ' + (state.probe.webgl.webgl2 ? 'WebGL2' : 'WebGL1') + ' · pixel ratio ' + renderer.getPixelRatio().toFixed(2) + ' · ' + state.probe.hardware.cores + ' cores';
}

function renderBenchmark(result) {
  const el = $('benchResult'); if (!el) return;
  el.textContent = 'Benchmark · ' + result.seconds + ' s · ' + result.frames + ' frames\n' +
    'FPS avg ' + result.fps.avg + ' · p95 frame ' + result.frameMs.p95 + ' ms · 1% low ' + result.fps.min + '\n' +
    'Quality ' + result.quality.toUpperCase() + ' · active LOD ' + result.lodActive + ' · draws ' + result.drawCalls + ' · tris ' + result.triangles + '\n' +
    'Pixel ratio ' + result.pixelRatio + ' · ' + result.viewport[0] + '×' + result.viewport[1] + ' · ' + result.renderer;
}

function syncControls() {
  const q = $('qualitySelect'); if (q) q.value = state.quality;
  const l = $('lodSelect'); if (l) l.value = state.lodOverride === null ? 'auto' : String(state.lodOverride);
  const t = $('toggleTts'); if (t) t.checked = state.ttsOn;
  const a = $('toggleAuto'); if (a) a.checked = state.autoSet;
  const chip = $('qualityChip'); if (chip) chip.textContent = PROFILES[state.quality].label;
}

function syncLodSelect() { const l = $('lodSelect'); if (l) l.value = state.lodOverride === null ? 'auto' : String(state.lodOverride); }

/* =========================================================
   benchmark / self-test / report
   ========================================================= */
function runBenchmark(seconds = 8) {
  if (state.benchRunning) return state.benchRunning;
  const sec = clamp(+seconds || 8, 1, 30);
  state.benchRunning = new Promise((resolve) => {
    const frames = [];
    const lods = {};
    const start = performance.now();
    let last = start;
    let first = true;
    let ticks = 0;
    const tick = (now) => {
      ticks++;
      const dt = now - last; last = now;
      if (first) first = false;
      else if (dt > 0) frames.push(dt);
      lods[hero.active] = (lods[hero.active] || 0) + 1;
      if (now - start < sec * 1000) { requestAnimationFrame(tick); return; }
      const samples = frames.filter((v) => v > 0);
      const sorted = samples.slice().sort((a, b) => a - b);
      const sum = samples.reduce((a, b) => a + b, 0);
      const avgMs = samples.length ? sum / samples.length : Math.max(0.001, (now - start) / Math.max(1, ticks - 1));
      const p50 = samples.length ? percentile(sorted, 50) : avgMs, p95 = samples.length ? percentile(sorted, 95) : avgMs;
      const lowMs = samples.length ? percentile(sorted, 99) : avgMs;
      const highMs = samples.length ? sorted[0] : avgMs;
      const result = {
        at: new Date().toISOString(), seconds: sec, frames: samples.length, ticks,
        fps: { avg: +(1000 / Math.max(0.001, avgMs)).toFixed(1), min: +(1000 / Math.max(0.001, lowMs)).toFixed(1), max: +(1000 / Math.max(0.001, highMs)).toFixed(1), p50: +(1000 / Math.max(0.001, p50)).toFixed(1) },
        frameMs: { avg: +avgMs.toFixed(2), p50: +p50.toFixed(2), p95: +p95.toFixed(2), max: +(samples.length ? sorted[sorted.length - 1] : avgMs).toFixed(2) },
        drawCalls: state.lastStats.calls || 0, triangles: state.lastStats.triangles || 0,
        quality: state.quality, lodActive: hero.active, lodFrames: lods,
        pixelRatio: renderer.getPixelRatio(), viewport: [window.innerWidth, window.innerHeight], dpr: window.devicePixelRatio || 1,
        renderer: state.probe ? state.probe.webgl.gpu : 'unknown', cores: navigator.hardwareConcurrency || null
      };
      state.lastBenchmark = result; state.benchRunning = null;
      renderBenchmark(result); updatePerfHud();
      resolve(result);
    };
    requestAnimationFrame(tick);
  });
  return state.benchRunning;
}

async function selfTest() {
  if (state.selfTesting) return state.lastReport;
  state.selfTesting = true;
  const checks = [];
  const add = (id, title, status, detail) => checks.push({ id, title, status, detail });
  const saved = { view: cam.view, quality: state.quality, lodOverride: state.lodOverride, token: state.token };
  const prevAuto = state.autoSet;
  state.token++; voice.cancel(); face.stopLipSync();
  resetHeroToMark();
  mind.autoEnabled = false;
  try { await hero.whenLODsReady(); } catch (e) { recordError('lods', e); }
  try {
    /* 1 — hero assets, rig and LOD ladder */
    const info = hero.info();
    const lodsOk = info.lods.length === 4 && info.lods.every((l, i, a) => l.triangles > 0 && (i === 0 || l.triangles < a[i - 1].triangles));
    const texCount = countHeroTextures(hero);
    add('assets', 'Hero, rig & LOD ladder',
      (info.lods.length === 4 && lodsOk && info.bones >= 80 && info.morphTargetCount >= 170 && info.clips.length >= 8 && texCount >= 4) ? 'PASS' : 'FAIL',
      info.lods.map((l) => l.key + ' ' + l.triangles + ' tris').join(' · ') + ' · ' + info.bones + ' bones · ' + info.morphTargetCount + ' morphs · ' + info.clips.length + ' clips · ' + texCount + ' PBR maps');

    /* 2 — motion: a clip must move real bones (advanced deterministically so
       the check is independent of the host's frame rate) */
    hero.setClip('Idle', { fade: 0, restart: true }); hero.update(0.05); hero.update(0.05);
    const h0 = hero.getBoneWorldPosition('Bip01_R_Hand');
    hero.setClip('Walk', { fade: 0, restart: true }); hero.update(0.1); hero.update(0.25);
    const h1 = hero.getBoneWorldPosition('Bip01_R_Hand');
    const moved = h0 && h1 ? h0.distanceTo(h1) : 0;
    const required = ['Idle', 'Walk', 'Sit', 'StandUp', 'SitType', 'Talk', 'Listen', 'Present'];
    const missingClips = required.filter((c) => !info.clips.some((x) => x.name === c));
    add('motion', 'Rig animation', (!missingClips.length && moved > 0.012) ? 'PASS' : 'FAIL',
      'Right hand travelled ' + moved.toFixed(3) + ' m when switching Idle → Walk (rig advanced 0.35 s) · required clips ' + (missingClips.length ? 'missing ' + missingClips.join(', ') : 'all present'));

    /* 3 — facial expressions */
    hero.setClip('Idle', { fade: 0.1 }); face.setExpression('happy'); await sleep(420);
    const happy = hero.snapshot().face;
    const happyOk = happy.active.some((a) => /MouthSmile/.test(a[0]) && a[1] > 0.15);
    face.setExpression('concerned'); await sleep(360);
    const concerned = hero.snapshot().face;
    const concernedOk = concerned.active.some((a) => /BrowInnerUp|MouthFrown/.test(a[0]) && a[1] > 0.15);
    face.setExpression(null); await sleep(160);
    add('face', 'Facial expressions (ARKit morphs)', (happyOk && concernedOk) ? 'PASS' : 'FAIL',
      'happy peak ' + happy.maxInfluence + ' (' + happy.active.slice(0, 2).map((a) => a[0]).join(', ') + ') · concerned peak ' + concerned.maxInfluence + ' (' + concerned.active.slice(0, 2).map((a) => a[0]).join(', ') + ')');

    /* 4 — lip sync timeline + viseme morphs */
    const tl = textToVisemes('Hello, I am Noor. This is a lip sync check.');
    face.startLipSync(tl, 'selftest'); await sleep(260);
    // Evaluate the active viseme at the current moment even when a slow frame
    // has not run since the timer elapsed (software WebGL / busy devices).
    face.update(0.05);
    const lipSnap = face.snapshot().lipSync;
    const lipFace = hero.snapshot().face;
    const lipOk = lipSnap.active && lipSnap.viseme.startsWith('AA_VI_') && lipSnap.viseme !== 'AA_VI_00_Sil' && lipFace.active.some((a) => a[0].startsWith('AA_VI_')) && tl.duration > 0.2 && tl.duration < 30;
    face.stopLipSync(); await sleep(100);
    const ttsOk = !!(state.probe && state.probe.apis.speechSynthesis);
    add('lipsync', 'Lip sync & voice', lipOk ? (ttsOk ? 'PASS' : 'PARTIAL') : 'FAIL',
      tl.segments.length + ' viseme segments / ' + tl.duration.toFixed(2) + ' s · active ' + lipSnap.viseme + ' at weight ' + lipSnap.weight + ' · TTS ' + (ttsOk ? 'available (' + (voice.capabilities().voiceEn || 'default voice') + ')' : 'unavailable — silent fallback runs') + ' · text-driven viseme timeline, not audio DSP');

    /* 5 — local mind, memory and autonomy */
    const tempKey = 'metahuman.selftest.' + Date.now();
    let mindOk = false, mindDetail = '';
    try {
      const tm = new HeroMind({ storageKey: tempKey, autonomy: true });
      const r1 = await tm.respond('Hello, my name is Ada.');
      const r2 = await tm.respond('What do you remember about me?');
      tm.tick(20);
      const ev = tm.pollAutonomy();
      const memOk = r2.text.includes('Ada') && tm.facts.some((f) => f.key === 'name' && f.value === 'Ada');
      const ackOk = /Ada/.test(r1.text);
      mindOk = memOk && ackOk && !!ev && ev.type === 'start';
      const sum = tm.summary();
      mindDetail = 'reply mentions name: ' + ackOk + ' · recall: ' + memOk + ' · utility decision: ' + (ev ? ev.type + ' (' + (ev.intent && ev.intent.kind) + ')' : 'none') + ' · emotion ' + sum.emotion.valence + ' · decisions ' + sum.decisions;
    } catch (e) { mindDetail = 'error: ' + String(e && e.message || e); }
    try { localStorage.removeItem(tempKey); } catch (e) { /* noop */ }
    add('mind', 'AI brain, memory & autonomy', mindOk ? 'PASS' : 'FAIL', mindDetail + ' · tested in an isolated mind instance');

    /* 6 — LOD switching */
    const tris = [];
    let lodOk = true;
    for (let i = 0; i < LOD_DEFS.length; i++) {
      state.lodOverride = i; updateLOD(); await sleep(35);
      if (hero.active !== i) lodOk = false;
      tris.push(hero.activeInstance().tris);
    }
    for (let i = 1; i < tris.length; i++) if (!(tris[i] < tris[i - 1])) { lodOk = false; break; }
    state.lodOverride = saved.lodOverride; updateLOD();
    add('lod', 'LOD switching', lodOk ? 'PASS' : 'FAIL', 'Active IDs 0→3 forced · triangles ' + tris.join(' → ') + ' · thresholds from quality profile');

    /* 7 — performance measurement */
    setView('portrait', { instant: true });
    const bench = await runBenchmark(2.5);
    const perfStatus = (bench.frames > 10 && bench.fps.avg >= 24 && bench.fps.avg < 240) ? 'PASS' : 'PARTIAL';
    add('perf', 'Performance on this device', perfStatus,
      'Current profile ' + bench.quality.toUpperCase() + ' · avg ' + bench.fps.avg + ' FPS · p95 frame ' + bench.frameMs.p95 + ' ms · 1% low ' + bench.fps.min + ' FPS · ' + bench.frames + ' frame samples · ' + bench.drawCalls + ' draws · ' + bench.triangles + ' tris · ' + bench.viewport[0] + '×' + bench.viewport[1] + ' @' + bench.pixelRatio + ' · ' + bench.renderer + ((bench.frames <= 10 || bench.fps.avg < 24) ? ' (below the 24 FPS live target on this profile/device)' : ''));

    /* 8 — recorder / I/O capability */
    const rec = recorder.describe();
    const capOk = !!(rec.supported && rec.supported === true);
    add('capture', 'Test video recorder', capOk ? 'PASS' : 'PARTIAL',
      'MediaRecorder ' + (rec.mediaRecorder ? 'yes' : 'no') + ' · canvas.captureStream ' + (rec.captureStream ? 'yes' : 'no') + ' · mime ' + (rec.mime || 'n/a') + ' · canvas video only (TTS audio is not routable into Web Audio)');

    /* 9 — native Unreal MetaHuman status */
    add('unreal', 'Native Unreal Engine MetaHuman runtime', 'PARTIAL',
      'Not executed here: this sandbox is the FreeMilk iOS app with no Unreal Editor/engine. Official path specified in docs/METAHUMAN_NPC.md and ue/MetaHumanNPC/HANDOFF.md. Do not read this browser slice as a UE MetaHuman build.');
  } catch (e) {
    recordError('selftest', e);
    add('exception', 'Test run', 'FAIL', String((e && e.message) || e));
  } finally {
    state.lodOverride = saved.lodOverride;
    state.selfTesting = false;
    mind.autoEnabled = prevAuto;
    resetHeroToMark();
    setQuality(saved.quality, { silent: true });
    setView(saved.view || 'portrait', { instant: true });
    updateLOD(); syncControls(); updateMindPanel(); updatePerfHud();
  }
  const overall = checks.some((c) => c.status === 'FAIL') ? 'FAIL' : checks.some((c) => c.status === 'PARTIAL') ? 'PARTIAL' : 'PASS';
  const report = {
    at: new Date().toISOString(), overall, checks,
    frame: 'Browser vertical slice (Rocketbox MIT assets) — native Unreal Engine MetaHuman runtime not executed',
    asset: hero.info().source,
    measurements: {
      benchmark: state.lastBenchmark, quality: state.quality, pixelRatio: renderer.getPixelRatio(),
      viewport: [window.innerWidth, window.innerHeight], dpr: window.devicePixelRatio || 1,
      renderer: state.probe.webgl.gpu, cores: navigator.hardwareConcurrency || null, memoryGB: navigator.deviceMemory || null
    }
  };
  state.lastReport = report;
  return report;
}

function countHeroTextures(h) {
  const seen = new Set();
  let n = 0;
  h.instances[0].root.traverse((o) => {
    if (!o.isMesh) return;
    const ms = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of ms) {
      if (!m) continue;
      for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap']) {
        if (m[k] && m[k].isTexture && !seen.has(m[k].uuid)) { seen.add(m[k].uuid); n++; }
      }
    }
  });
  return n;
}

/* =========================================================
   modals: feasibility, report, video
   ========================================================= */
function openModal(html) {
  const m = $('mh-modal'); if (!m) return;
  $('modalContent').innerHTML = html;
  m.hidden = false;
  closePanels();
}

function closeModal() { const m = $('mh-modal'); if (m) m.hidden = true; }

function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function modalHeader(kicker, title) {
  return '<div class="mh-modal-kicker">' + esc(kicker) + '</div><h1 id="modalTitle">' + esc(title) + '</h1>';
}

function openFeasibility() {
  const f = state.feasibility; if (!f) return;
  const p = f.probe; const env = f.environment;
  const kv = (k, v) => '<dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd>';
  const html = modalHeader('FEASIBILITY · CHECKED 24 DEC 2026', 'Environment & MetaHuman access') +
    '<div class="mh-report-summary"><span class="mh-pill partial">PARTIAL</span><span>' + esc(f.headline) + '</span></div>' +
    '<h2>1 · What the environment actually is</h2>' +
    '<dl class="mh-kv-table">' +
      kv('Host', env.host) +
      kv('Unreal Engine installed', env.unrealInstalled) +
      kv('Current public release', env.unrealLatest) +
      kv('MetaHuman Creator access', env.metaHumanCreator) +
    '</dl>' +
    '<h2>2 · Live probe of this device & browser</h2>' +
    '<dl class="mh-kv-table">' +
      kv('Platform', p.platform + ' · ' + p.viewport.width + '×' + p.viewport.height + ' @' + p.viewport.dpr + ' · ' + p.viewport.orientation) +
      kv('Hardware exposed', (p.hardware.cores ? p.hardware.cores + ' logical cores' : 'cores not exposed') + ' · ' + (p.hardware.deviceMemoryGB ? p.hardware.deviceMemoryGB + ' GB device memory' : 'memory class not exposed')) +
      kv('WebGL', p.webgl.version + ' · ' + (p.webgl.webgl2 ? 'WebGL2' : 'WebGL1') + ' · max texture ' + p.webgl.maxTextureSize + ' px') +
      kv('GPU renderer', p.webgl.gpu) +
      kv('APIs', 'SpeechSynthesis ' + (p.apis.speechSynthesis ? 'yes' : 'no') + ' · SpeechRecognition ' + (p.apis.speechRecognition ? 'yes' : 'no') + ' · MediaRecorder ' + (p.apis.mediaRecorder ? 'yes' : 'no') + ' · canvas.captureStream ' + (p.apis.canvasCaptureStream ? 'yes' : 'no') + ' · WebGPU ' + (p.apis.webgpu ? 'present' : 'absent')) +
      kv('User agent', p.userAgent) +
    '</dl>' +
    '<h2>3 · Feasibility verdict</h2><ul>' + f.conclusion.map((c) => '<li>' + esc(c) + '</li>').join('') + '</ul>' +
    '<h2>4 · Sources</h2><ul>' + f.sources.map((s) => '<li><a href="' + esc(s) + '" target="_blank" rel="noopener">' + esc(s) + '</a></li>').join('') + '</ul>' +
    '<p class="mh-modal-note">No Unreal Engine process can be started from this sandbox; nothing in this report claims a UE run was executed.</p>';
  openModal(html);
}

function checkRow(c) {
  const cls = c.status === 'PASS' ? 'pass' : c.status === 'FAIL' ? 'fail' : 'partial';
  return '<div class="mh-check"><span class="mh-pill ' + cls + '">' + esc(c.status) + '</span><div><b>' + esc(c.title) + '</b><p>' + esc(c.detail) + '</p></div></div>';
}

function renderReport(report) {
  const cls = report.overall === 'PASS' ? 'pass' : report.overall === 'FAIL' ? 'fail' : 'partial';
  const b = report.measurements.benchmark;
  const html = modalHeader('TEST REPORT · ' + report.at.replace('T', ' ').slice(0, 19) + ' UTC', 'Verification report') +
    '<div class="mh-report-summary"><span class="mh-pill ' + cls + '">' + esc(report.overall) + '</span><span>' + esc(report.frame) + '</span></div>' +
    '<div class="mh-check-list">' + report.checks.map(checkRow).join('') + '</div>' +
    '<h2>Measured on this device</h2>' +
    '<dl class="mh-kv-table">' +
      '<dt>Benchmark</dt><dd>' + (b ? esc(b.fps.avg + ' FPS avg · p95 frame ' + b.frameMs.p95 + ' ms · 1% low ' + b.fps.min + ' FPS · ' + b.drawCalls + ' draws · ' + b.triangles + ' tris · ' + b.quality.toUpperCase() + ' profile') : 'not recorded') + '</dd>' +
      '<dt>Viewport</dt><dd>' + esc(report.measurements.viewport.join('×') + ' @' + report.measurements.dpr + ' · pixel ratio ' + report.measurements.pixelRatio) + '</dd>' +
      '<dt>GPU</dt><dd>' + esc(report.measurements.renderer) + '</dd>' +
      '<dt>CPU / memory</dt><dd>' + esc((report.measurements.cores || 'n/a') + ' cores · ' + (report.measurements.memoryGB ? report.measurements.memoryGB + ' GB' : 'memory class not exposed')) + '</dd>' +
      '<dt>Asset</dt><dd>' + esc(report.asset) + '</dd>' +
    '</dl>' +
    '<h2>Honest limits</h2><ul>' +
      '<li><b>Native Unreal MetaHuman is not executed.</b> UE 5.9 / MetaHuman 5.9 authoring runs in Unreal Editor on a desktop GPU, which this iOS sandbox does not expose. See <code>ue/MetaHumanNPC/HANDOFF.md</code>.</li>' +
      '<li><b>Visual bar:</b> a PBR-textured Rocketbox Business_Female_02 with 175 FACE/viseme/ARKit blendshapes and an MIT-licensed LOD ladder — clearly above a flat mannequin, below a native UE MetaHuman (no strand grooms, no Subsurface Profile skin, no ray-traced GI).</li>' +
      '<li><b>Lip sync is text-driven visemes, not audio DSP.</b> The timeline follows the utterance and stops on its end; it is not analysed from the rendered waveform. MetaHuman Animator / Audio2Face-3D is required for waveform-accurate lip sync in UE.</li>' +
      '<li><b>Test video:</b> MediaRecorder captures the canvas only; browser TTS audio is not embedded. A Playwright spec records the same flow in CI if run on a desktop runner.</li>' +
    '</ul>' +
    '<div class="mh-modal-actions"><button class="mh-btn primary" id="rerunTests" type="button">Re-run tests</button><button class="mh-btn" id="reportFeasBtn" type="button">Feasibility details</button></div>';
  openModal(html);
  const rerun = $('rerunTests');
  if (rerun) rerun.addEventListener('click', () => openReport(true));
  const feas = $('reportFeasBtn');
  if (feas) feas.addEventListener('click', () => openFeasibility());
}

async function openReport(force) {
  if (state.lastReport && !force) { renderReport(state.lastReport); return; }
  openModal(modalHeader('TEST REPORT', 'Running live verification') + '<p class="mh-modal-lead">The suite is testing rig motion, facial morphs, lip-sync visemes, the local mind and memory, LOD switching, and measuring a 2.5 s frame-time sample. This takes about 5–7 seconds.</p><p id="reportProgress" class="mh-modal-note">Starting…</p>');
  const p = $('reportProgress');
  try {
    const report = await selfTest();
    if (p) p.textContent = 'Done.';
    renderReport(report);
  } catch (e) {
    recordError('report', e);
    openModal(modalHeader('TEST REPORT', 'The suite could not finish') + '<p>' + esc(String((e && e.message) || e)) + '</p>');
  }
}

function openVideoModal(last, note, aborted) {
  if (!last || !last.url || !last.bytes) {
    openModal(modalHeader('TEST VIDEO', last && last.url ? 'Recording captured no frames' : 'Recording unavailable') + '<p class="mh-modal-lead">' + esc(note || 'This browser did not produce a recording.') + '</p>' + (last && last.url && !last.bytes ? '<p>The recorder ran for ' + esc(last.seconds) + ' s but the canvas produced no frames — this happens when the app is in the background and nothing is being painted. Keep this page on screen while the demo records.</p>' : '<p>Canvas recording needs <code>MediaRecorder</code> and <code>canvas.captureStream</code>. The demo still ran on screen; use the on-page Report for the measured results.</p>') + '<div class="mh-modal-actions"><button class="mh-btn" id="videoReportBtn" type="button">Open test report</button></div>');
    const rb = $('videoReportBtn'); if (rb) rb.addEventListener('click', () => openReport(false));
    return;
  }
  const html = modalHeader('TEST VIDEO', aborted ? 'Demo stopped early' : 'Test demo recorded') +
    '<p class="mh-modal-lead">' + esc(note || 'Recorded in the live WebGL canvas by MediaRecorder.') + '</p>' +
    '<video class="mh-video" controls playsinline src="' + esc(last.url) + '"></video>' +
    '<dl class="mh-kv-table"><dt>Format</dt><dd>' + esc(last.mime) + '</dd><dt>Duration / size</dt><dd>' + esc(last.seconds + ' s · ' + bytesToMB(last.bytes)) + '</dd><dt>Audio</dt><dd>Video only — browser speechSynthesis output is not routable into the canvas stream.</dd></dl>' +
    '<div class="mh-modal-actions"><button class="mh-btn primary" id="dlVideo" type="button">Save video to Files</button><button class="mh-btn" id="videoReportBtn" type="button">Open test report</button></div>' +
    '<p class="mh-modal-note">On iOS the button triggers a download; if the share sheet appears, choose “Save to Files”. In the FreeMilk in-app browser, long-press the player if the download does not open.</p>';
  openModal(html);
  const dl = $('dlVideo'); if (dl) dl.addEventListener('click', () => { const ok = recorder.download(last); dl.textContent = ok ? 'Download started' : 'Could not start download'; });
  const rb = $('videoReportBtn'); if (rb) rb.addEventListener('click', () => openReport(false));
}

/* =========================================================
   demo recording sequence
   ========================================================= */
async function runDemo(opts = {}) {
  if (state.demoRunning) return { ok: false, reason: 'already-running' };
  const record = opts.record !== false;
  const download = !!opts.download;
  state.demoRunning = true; state.demoAbort = false;
  const token = ++state.token;
  const prevAuto = state.autoSet;
  mind.autoEnabled = false; state.autoSet = false;
  mind.interruptAutonomy();
  voice.cancel(); face.stopLipSync(); face.setExpression(null);
  syncControls(); closePanels();
  const stopBtn = $('btn-stop-demo'); if (stopBtn) stopBtn.hidden = false;
  const recBtn = $('btn-record'); if (recBtn) recBtn.textContent = 'Recording…';
  let recError = null, recording = false;
  const rec = recorder.describe();
  if (record) {
    if (rec.supported) {
      try { recorder.start(canvas, { fps: 30, bitsPerSecond: 2600000 }); recording = true; state.recording = true; }
      catch (e) { recError = String((e && e.message) || e); recordError('recorder', e); }
    } else recError = 'MediaRecorder / canvas.captureStream is not available in this browser';
  }
  let aborted = false;
  const abortError = () => { const e = new Error('__demo_abort__'); e.demoAbort = true; return e; };
  const step = async (ms) => { if (!(await wait(ms, token))) throw abortError(); };
  try {
    resetHeroToMark();
    setView('full', { instant: true });
    setChatStatus(recording ? 'Recording test demo · full body' : 'Test demo · full body', recording ? 'rec' : 'busy');
    await step(2100);
    cam.tYaw = 0.78; await step(2300);
    cam.tYaw = 0.3; await step(500);
    setView('portrait'); await step(1100);
    for (const expr of ['friendly', 'curious', 'thinking', 'concerned', 'happy']) {
      face.setExpression(expr, { duration: 0 });
      setChatStatus('Demo · expression: ' + expr, recording ? 'rec' : 'busy');
      await step(1250);
    }
    face.setExpression(null); await step(450);
    // spoken line + lip sync
    setView('portrait', { instant: true });
    setChatStatus('Demo · lip sync & voice', recording ? 'rec' : 'busy');
    const tl = textToVisemes(DEMO_LINE);
    face.setExpression('friendly', { duration: tl.duration + 1.5 });
    hero.setClip('Talk', { fade: 0.25, restart: true });
    face.startLipSync(tl, state.ttsOn ? 'tts' : 'silent');
    const sp = state.ttsOn ? voice.speak(DEMO_LINE, { lang: 'en-US' }) : Promise.resolve({ spoken: false, started: false, reason: 'tts-off' });
    const t0 = performance.now();
    await Promise.race([sp, step(tl.duration * 1000 + 2200).catch(() => null)]);
    if (token !== state.token || state.demoAbort) throw abortError();
    if (!state.ttsOn) await step(Math.min(tl.duration * 1000, 6500));
    face.stopLipSync(); hero.setClip('Idle', { fade: 0.3 }); face.setExpression(null);
    await step(320);
    // hand gesture
    setChatStatus('Demo · hand gesture (Present)', recording ? 'rec' : 'busy');
    face.setExpression('friendly', { duration: 3 });
    hero.setClip('Present', { fade: 0.2, restart: true });
    await step(2700);
    hero.setClip('Idle', { fade: 0.3 }); face.setExpression(null); await step(180);
    // walk
    setChatStatus('Demo · walk cycle', recording ? 'rec' : 'busy');
    setView('full'); await step(850);
    await performWalkDemo(token);
    await step(250);
    // sit, work at desk, stand back up
    setChatStatus('Demo · sit at desk / seated work', recording ? 'rec' : 'busy');
    await performSit(token); await step(1900);
    setChatStatus('Demo · stand up', recording ? 'rec' : 'busy');
    await performStand(token); await step(350);
    // LOD ladder sweep (the tiers that finished streaming; normally all four)
    setView('portrait', { instant: true });
    const maxLod = Math.min(LOD_DEFS.length, hero.instances.length) - 1;
    for (let i = 0; i <= maxLod; i++) {
      state.lodOverride = i; syncLodSelect(); updateLOD();
      setChatStatus('Demo · ' + LOD_DEFS[i].label + ' · ' + hero.activeInstance().tris + ' tris', recording ? 'rec' : 'busy');
      await step(900);
    }
    state.lodOverride = null; syncLodSelect(); updateLOD();
    setView('portrait', { instant: true }); face.setExpression(null); hero.setClip('Idle', { fade: 0.25 });
    await step(800);
  } catch (e) {
    if (e && e.demoAbort) aborted = true; else recordError('demo', e);
  } finally {
    const wasRecorded = recording;
    face.stopLipSync(); voice.cancel(); face.setExpression(null); face.setListening(false);
    state.lodOverride = null; syncLodSelect();
    mind.autoEnabled = prevAuto; state.autoSet = prevAuto;
    mind.interruptAutonomy();
    mind.autonomy.nextDecisionAt = mind.time + 9;
    resetHeroToMark();
    setView('portrait', { instant: true });
    updateLOD(); syncControls(); updateMindPanel(); updatePerfHud();
    setChatStatus('Local brain · offline · text-driven lip sync', null);
    const stopBtn2 = $('btn-stop-demo'); if (stopBtn2) stopBtn2.hidden = true;
    const recBtn2 = $('btn-record'); if (recBtn2) recBtn2.textContent = 'Record test demo';
    state.demoRunning = false; state.demoAbort = false; state.recording = false;
    if (wasRecorded) {
      try {
        const last = await recorder.stop();
        if (download && last) recorder.download(last);
        openVideoModal(last, aborted ? 'The demo was stopped before the end; the segment recorded so far is below.' : 'About 45 seconds: full-body orbit, face expressions, spoken lip sync, hand gesture, walk, sit/stand and the LOD ladder.', aborted);
        return { ok: true, aborted, recorded: true, last };
      } catch (e) { recordError('recorder-stop', e); recError = String((e && e.message) || e); }
    }
    if (record) openVideoModal(null, recError || 'Recording did not produce a file.', aborted);
    else if (opts.showModal !== false) openVideoModal(null, aborted ? 'Demo stopped.' : 'Demo finished (recording was off).', aborted);
    return { ok: !aborted, aborted, recorded: false, error: recError };
  }
}

function stopDemo() {
  if (!state.demoRunning) return;
  state.demoAbort = true;
  state.token++;
  voice.cancel();
}

/* =========================================================
   frame loop
   ========================================================= */
function frame(now) {
  requestAnimationFrame(frame);
  if (!state.ready) return;
  const rawMs = now - lastFrameTs; lastFrameTs = now;
  if (rawMs > 0 && rawMs < 1000) {
    frameTimes.push(rawMs);
    if (frameTimes.length > 180) frameTimes.shift();
  }
  const dt = clamp(rawMs / 1000, 0.0001, 0.05);

  mind.tick(dt);
  const autoExpr = expressionForMood(mind.emotion);
  if (autoExpr !== state.lastMoodExpr) { state.lastMoodExpr = autoExpr; face.setMood(mind.emotion); }

  if (!state.demoRunning && !state.selfTesting && !state.chatBusy && !state.benchRunning) {
    const ev = mind.pollAutonomy();
    if (ev && ev.type === 'start') runAutonomous(ev.intent, ev.duration);
    else if (ev && ev.type === 'done') setChatStatus('Local brain · offline · text-driven lip sync', null);
  }

  syncViewTarget();
  applyCamera(dt);
  updateLOD();
  hero.update(dt);
  face.update(dt);
  stage.update(dt, hero.group);
  renderer.render(scene, camera);
  state.lastStats.calls = renderer.info.render.calls;
  state.lastStats.triangles = renderer.info.render.triangles;

  /* HUD cadence: 2 Hz — DOM work stays off the per-frame path. */
  if (now - perfHudAt > 500) {
    perfHudAt = now;
    if (frameTimes.length > 4) {
      const sorted = frameTimes.slice().sort((a, b) => a - b);
      const avgMs = frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length;
      state.fps.avg = 1000 / Math.max(0.001, avgMs);
      state.fps.p95 = percentile(sorted, 95);
    }
    updatePerfHud();
    const low = state.fps.avg > 0 && state.fps.avg < 18;
    state.lowFpsSeconds = low ? state.lowFpsSeconds + 0.5 : 0;
    if (state.lowFpsSeconds >= 12 && state.quality !== 'low' && !state.demoRunning && !state.selfTesting && !state.benchRunning && Date.now() - state.lastQualityStepAt > 20000) {
      const next = QUALITY_ORDER[Math.max(0, QUALITY_ORDER.indexOf(state.quality) - 1)];
      state.lastQualityStepAt = Date.now(); state.lowFpsSeconds = 0;
      setQuality(next, { silent: true });
      setChatStatus('Adaptive step-down → ' + PROFILES[next].label + ' (FPS held under 18 for 12 s)', 'warn');
    }
  }
  if (now - mindHudAt > 700) { mindHudAt = now; updateMindPanel(); }
}

/* =========================================================
   input & bindings
   ========================================================= */
function bindUI() {
  $('btn-feasibility').addEventListener('click', openFeasibility);
  $('btn-report').addEventListener('click', () => openReport(false));
  $('modalClose').addEventListener('click', closeModal);
  $('mh-modal').addEventListener('click', (e) => { if (e.target === $('mh-modal')) closeModal(); });
  $('qualityChip').addEventListener('click', () => {
    const next = QUALITY_ORDER[(QUALITY_ORDER.indexOf(state.quality) + 1) % QUALITY_ORDER.length];
    setQuality(next);
  });
  $('qualitySelect').addEventListener('change', (e) => setQuality(e.target.value));
  $('lodSelect').addEventListener('change', (e) => setLODOverride(e.target.value));
  $('toggleTts').addEventListener('change', (e) => { state.ttsOn = e.target.checked; if (!state.ttsOn) voice.cancel(); setChatStatus(state.ttsOn ? 'Voice output on' : 'Voice output off — replies show silent lip sync', state.ttsOn ? null : 'warn'); });
  $('toggleAuto').addEventListener('change', (e) => { state.autoSet = e.target.checked; mind.autoEnabled = state.autoSet; if (!state.autoSet) { mind.interruptAutonomy(); setChatStatus('Autonomous loop paused', 'warn'); } else { mind.autonomy.nextDecisionAt = mind.time + 3; setChatStatus('Autonomous loop resumed', null); } });
  $('btn-benchmark').addEventListener('click', async () => {
    const b = $('btn-benchmark'); if (state.benchRunning) return;
    b.disabled = true; b.textContent = 'Measuring…';
    try { await runBenchmark(8); } catch (e) { recordError('benchmark', e); }
    b.disabled = false; b.textContent = 'Benchmark 8 s';
  });
  $('btn-record').addEventListener('click', () => { runDemo({ record: true }); });
  $('btn-stop-demo').addEventListener('click', stopDemo);
  $('btn-reset-memory').addEventListener('click', () => {
    mind.resetMemory(); updateMindPanel(); updateSuggestions();
    addMessage('noor', 'My memory of our conversation is clear again. We can start fresh.');
  });

  document.querySelectorAll('#viewRail button').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
  document.querySelectorAll('#actionRail button').forEach((b) => b.addEventListener('click', () => handleAction(b.dataset.action)));

  $('chatForm').addEventListener('submit', (e) => { e.preventDefault(); const input = $('chatInput'); const v = input.value.trim(); if (v) sendChat(v); input.blur(); });
  $('btn-mic').addEventListener('click', toggleMic);
  if (!voice.Recognition) { $('btn-mic').disabled = true; $('btn-mic').title = 'Speech recognition is not available in this browser — type instead'; }

  document.querySelectorAll('[data-close-panel]').forEach((b) => b.addEventListener('click', closePanels));
  $('sheetBackdrop').addEventListener('click', closePanels);
  $('btn-mind').addEventListener('click', () => openPanel('mind'));
  $('btn-perf').addEventListener('click', () => openPanel('perf'));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (!$('mh-modal').hidden) closeModal(); else closePanels(); } });

  bindCanvasControls();
  window.addEventListener('resize', onResize);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', () => requestAnimationFrame(onResize));
}

function openPanel(which) {
  closePanels();
  const el = $(which === 'mind' ? 'mind-panel' : 'perf-panel');
  if (el) el.classList.add('open');
  const bd = $('sheetBackdrop'); if (bd) bd.hidden = false;
}
function closePanels() {
  document.querySelectorAll('.mh-panel.open').forEach((p) => p.classList.remove('open'));
  const bd = $('sheetBackdrop'); if (bd) bd.hidden = true;
}

function bindCanvasControls() {
  const pointers = new Map();
  let drag = null, pinch = null;
  const gazeFromEvent = (e) => {
    const w = window.innerWidth, h = window.innerHeight;
    face.setPointer((e.clientX / w - 0.5) * 2, (e.clientY / h - 0.5) * 2, true);
  };
  canvas.addEventListener('pointerdown', (e) => {
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    else if (pointers.size === 2) {
      const pts = [...pointers.values()];
      pinch = { dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y), d: cam.tDist };
      drag = null;
    }
    gazeFromEvent(e);
  });
  canvas.addEventListener('pointermove', (e) => {
    gazeFromEvent(e);
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2 && pinch) {
      const pts = [...pointers.values()];
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (d > 10) { cam.tDist = clamp(pinch.d * (pinch.dist / d), 0.55, 9); cam.userAdjusted = true; }
      return;
    }
    if (drag && drag.id === e.pointerId && pointers.size === 1) {
      cam.tYaw -= dx * 0.0052;
      cam.tPitch = clamp(cam.tPitch + dy * 0.0038, -0.18, 0.6);
      if (Math.abs(dx) + Math.abs(dy) > 1.5) { drag.moved = true; cam.userAdjusted = true; }
    }
  });
  const end = (e) => {
    pointers.delete(e.pointerId);
    if (drag && drag.id === e.pointerId) drag = null;
    if (pointers.size < 2) pinch = null;
    if (!pointers.size) face.setPointer(0, 0, false);
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('pointerleave', () => { if (!pointers.size) face.setPointer(0, 0, false); });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    cam.tDist = clamp(cam.tDist * (1 + e.deltaY * 0.0011), 0.55, 9);
    cam.userAdjusted = true;
  }, { passive: false });
}

/* =========================================================
   public API for tests & hosts
   ========================================================= */
function snapshotState() {
  return {
    ready: state.ready, fatal: state.fatal, quality: state.quality, qualityLabel: (PROFILES[state.quality] || PROFILES.medium).label,
    view: state.view, lodOverride: state.lodOverride, lodActive: hero ? hero.active : null,
    seated: state.seated, chatBusy: state.chatBusy, chatSpeaking: state.chatSpeaking,
    demoRunning: state.demoRunning, benchRunning: !!state.benchRunning, selfTesting: state.selfTesting,
    ttsOn: state.ttsOn, autoOn: state.autoSet, fps: +state.fps.avg.toFixed(1), errors: state.errors.length,
    recording: recorder ? recorder.active : false, bootMs: state.bootMs, readyAt: state.readyAt,
    lodsReady: hero ? hero.lodsReady : false, lodsLoaded: hero ? hero.instances.length : 0
  };
}

Object.assign(api, {
  info: () => (hero ? hero.info() : null),
  feasibility: () => state.feasibility,
  mind: () => (mind ? mind.summary() : null),
  face: () => (face ? { face: face.snapshot(), hero: hero.snapshot() } : null),
  setView: (name, opts) => setView(name, opts || {}),
  setExpression: (name) => { const r = face.setExpression(name === 'auto' ? null : name); highlightAction(name); return r; },
  setClip: (name) => { if (!hero.clips[name]) return false; hero.setClip(name, { fade: 0.2, restart: true }); return true; },
  holdViseme: (name) => { face.holdViseme(name === 'off' ? null : name); return face.snapshot(); },
  setQuality,
  setLODOverride,
  updateLOD,
  ask: (text) => sendChat(text),
  respond: (text) => mind.respond(text),
  runAction: (kind) => handleAction(kind),
  benchmark: (sec) => runBenchmark(sec === undefined ? 8 : sec),
  selfTest: () => selfTest(),
  runDemo: (opts) => runDemo(opts || {}),
  stopDemo,
  startRecording: () => recorder.start(canvas),
  stopRecording: async () => { const last = await recorder.stop(); return last; },
  downloadRecording: () => recorder.download(),
  setLLMProvider: (fn) => mind.setProvider(fn),
  resetMemory: () => mind.resetMemory(),
  resetHero: () => { state.token++; resetHeroToMark(); face.setExpression(null); mind.interruptAutonomy(); if (mind) mind.autonomy.nextDecisionAt = mind.time + 12; },
  renderNow: () => {
    if (!state.ready) return false;
    applyCamera(0); syncViewTarget(); updateLOD(); hero.update(0.016); face.update(0.016); stage.update(0.016, hero.group);
    renderer.render(scene, camera);
    state.lastStats.calls = renderer.info.render.calls; state.lastStats.triangles = renderer.info.render.triangles;
    return { lod: hero.active, tris: hero.activeInstance().tris, clip: hero.current, face: face.snapshot(), calls: state.lastStats.calls };
  },
  get stage() { return { heroMark: HERO_MARK, seat: SEAT }; }
});
Object.defineProperty(api, 'probe', { get: () => state.probe, enumerable: true });
Object.defineProperty(api, 'capture', { get: () => (recorder ? recorder.describe() : null), enumerable: true });

boot();
