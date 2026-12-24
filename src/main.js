import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createMaterials } from './materials.js';
import { buildArchitecture } from './architecture.js';
import { ScreenManager } from './screens.js';
import { createFurnitureKit } from './furniture.js';
import { buildLayout } from './departments.js';
import { CharacterSystem } from './characters.js';
import { CharacterRuntime } from './character/runtime.js';
import { PHYS } from './character/physics.js';
import { UI } from './ui.js';
import { IDENTITIES, getIdentity, getDept, ORDER } from './data.js';
import { EMPLOYEES } from './character/roster.js';
import { setPlanner } from './character/ai/brain.js';
import { setTextureAnisotropy, setTextureRenderer, setTextureQualityScale, setTextureRoughnessMaps, textureRegistryBytes } from './textures.js';
import { probeCapabilities, decideProfile, getProfile, describeProfile, readStoredOverride, storeOverride } from './quality.js';
import { RealismEngine } from './realism.js';
import { StartupOrg } from './startup/org.js';
import { StartupWorldUI } from './startup/ui.js';
import { STARTUP_STAFF_MAP } from './startup/roster.js';
import { STARTUP_WORLD_ROOMS } from './startup/data.js';
import { NpcDialoguePanel } from './dialogue.js';

const QUERY = (() => { try { return new URLSearchParams(window.location.search); } catch (e) { return null; } })();
const QUALITY_OVERRIDE = (QUERY && QUERY.get('quality')) || readStoredOverride();
const STILL_MODE = !!(QUERY && (QUERY.get('still') === '1' || QUERY.get('capture') === '1'));
const MOVE_CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
const clamp = THREE.MathUtils.clamp;
const easeInOutCubic = (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeInCubic = (t) => t * t * t;
const nextFrame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
function baseFov() { return state.deptId === 'all' ? 42 : 50; }

const dbg = { fps: 0, frameCount: 0, acc: 0, lastTs: 0, errors: [], warnings: [], ready: false, clips: [], characters: null, drawCalls: 0, timing: {}, debugOverlay: false, engine: null };
window.addEventListener('error', (ev) => { dbg.errors.push(String(ev.message || ev.error || 'error')); });
window.addEventListener('unhandledrejection', (ev) => { dbg.errors.push(String(ev.reason || 'rejection')); });
/* Named load marks so boot cost is measurable instead of guessed. */
const T0 = (typeof performance !== 'undefined' ? performance.now() : 0);
function mark(name) { dbg.timing[name] = Math.round((typeof performance !== 'undefined' ? performance.now() : 0) - T0); }

let renderer, scene, camera, realism, caps, profileInfo;
let mats, K, arch, screenManager, characters, runtime;
let startupOrg = null, startupUI = null, dialogueUI = null;
let activeLayout = null, activeInteractions = [], promptTarget = null, promptId = null;
let pixelRatio = 1;
let loopStarted = false;
let transitionSerial = 0;

const state = {
  identityId: 'startup', deptId: 'all', entered: false, transitioning: false, inspecting: false,
  introActive: false, tour: false, helpOpen: false, ready: false
};
const orbit = { yaw: 0, pitch: 0.48, dist: 6.4 };
const camLook = new THREE.Vector3(0, 1.3, 2.75);
const cam = { mode: 'boot', intro: null, transition: null, tourTime: 0, tourDuration: 32 };
const player = { x: 0, z: 2.75, yaw: 0, vx: 0, vz: 0, radius: 0.34, group: null };
const keys = new Set();
let drag = null;

/* In-room game dialogue state: camera close-up in front of the NPC, NPC turns
   to face the visitor, two-way chat through StartupOrg (any employee) with
   typewriter dialogue surface, quick choices and voice. */
const dialogue = {
  active: false, ch: null, profile: null, role: null, name: null, title: null, room: null,
  dir: new THREE.Vector3(0, 0, 1), camPos: new THREE.Vector3(), camLook: new THREE.Vector3(),
  voiceOn: true, busy: false, wasTalking: false, genericUtt: null
};
const _dlgTop = new THREE.Vector3(), _dlgBot = new THREE.Vector3(), _dlgPos = new THREE.Vector3(), _dlgLook = new THREE.Vector3();
const _dlgPerp = new THREE.Vector3(), _dlgProj = new THREE.Vector3(), _dlgFwd = new THREE.Vector3();

const ui = new UI({
  onEnter: onEnterRoom,
  onIdentity: onIdentityClick,
  onDepartment: onDepartmentClick,
  onEngage: (spec) => engageInteraction(spec),
  onInteract: () => { if (promptTarget && cam.mode === 'orbit' && !state.transitioning) openInspection(promptTarget); },
  onInspectorClose: () => { state.inspecting = false; },
  onInspectorOpen: () => { state.inspecting = true; hidePrompt(); },
  onCinematic: onCinematicClick,
  onQualityCycle: () => {
    const order = ['low', 'medium', 'high'];
    const i = order.indexOf(realism ? realism.profile.id : 'medium');
    setQuality(order[(i + 1) % order.length]);
  },
  onHelpOpen: () => { state.helpOpen = true; },
  onHelpClose: () => { state.helpOpen = false; },
  onDebug: () => { toggleDebug(); }
});
ui.setupIdentityNav(IDENTITIES);
ui.setIdentity(getIdentity('startup'), 'all');
dialogueUI = new NpcDialoguePanel({
  onClose: closeNpcDialogue,
  onSend: (text) => sendDialogueMessage(text),
  onToggleVoice: (on) => setDialogueVoice(on)
});
ui.setLoading(0.02, 'Preparing the room');

/* =========================================================
   BOOT
   ========================================================= */
init().catch((err) => { console.error(err); handleFatal(err); });

async function init() {
  const canvas = document.getElementById('scene');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', alpha: false });
  caps = probeCapabilities(renderer);
  profileInfo = decideProfile(caps, QUALITY_OVERRIDE);
  const profile = getProfile(profileInfo.id);
  // WebKit sometimes returns null from getProgramInfoLog() on the first draw of a
  // freshly linked program, which makes three.js throw while reading shader logs and
  // drops that frame. Mobile drops the diagnostic check; uniforms are still cached.
  if (profile.rank === 0) renderer.debug.checkShaderErrors = false;

  // Texture authoring resolution is fixed before any material is built, so a low
  // profile pays for small maps instead of uploading large ones and filtering them.
  setTextureQualityScale(profile.texture.scale);
  setTextureRoughnessMaps(profile.texture.roughnessMaps);
  setTextureRenderer(renderer);
  setTextureAnisotropy(Math.min(profile.texture.anisotropy, renderer.capabilities.getMaxAnisotropy()));

  scene = new THREE.Scene();
  scene.background = new THREE.Color('#0a0d13');
  scene.fog = new THREE.FogExp2('#c99070', 0.0017);
  camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.08, 620);
  camera.position.set(10.0, 5.2, -34); camera.lookAt(0, 2.8, -9);

  realism = new RealismEngine({ renderer, scene, camera, profileId: profile.id, caps });
  realism.configureRenderer();
  pixelRatio = realism.pixelRatio;

  await Promise.race([document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve(), new Promise(r => setTimeout(r, 1400))]);
  ui.setLoading(0.08, 'Mixing stone, timber, metal and glass');
  await nextFrame();

  mats = createMaterials(profile);
  mark('materials');
  ui.setLoading(0.16, 'Raising the architecture');
  await nextFrame();

  arch = buildArchitecture(scene, mats, renderer, { profile, realism });
  mark('architecture');
  ui.setLoading(0.23, 'Lighting the sky');
  await nextFrame();
  await loadEnvironment();
  mark('environment');
  ui.setLoading(0.33, 'Framing the quiet details');
  await nextFrame();

  screenManager = new ScreenManager();
  K = createFurnitureKit(mats, screenManager);
  realism.setupComposer();

  // characters
  characters = new CharacterSystem(scene, renderer, { profile });
  try {
    const charInfo = await characters.load((p, label) => { ui.setLoading(0.36 + 0.46 * p, label); });
    dbg.characters = charInfo; dbg.clips = charInfo.clips || [];
  } catch (err) {
    console.warn('[ONE ROOM] Character assets unavailable, continuing without cast.', err);
    dbg.errors.push('characters: ' + String(err && err.message ? err.message : err));
    characters.available = false;
  }
  ui.setLoading(0.86, 'Casting the people');
  await nextFrame();
  mark('characters');

  runtime = new CharacterRuntime({ scene, characters, profile });
  try {
    await runtime.init();
  } catch (err) {
    console.warn('[ONE ROOM] Character engine unavailable.', err);
    dbg.errors.push('engine: ' + String(err && err.message ? err.message : err));
  }
  mark('engine');
  ui.setLoading(0.9, 'Building the navigation mesh');
  await nextFrame();

  const identity = getIdentity('startup');
  applyIdentityVisuals(identity);
  ui.setLoading(0.92, 'Furnishing ten worlds');
  await nextFrame();

  activateInitialLayout(identity, 'all');
  mark('layout');
  state.identityId = identity.id; state.deptId = 'all';
  ui.setIdentity(identity, 'all');
  state.ready = true; dbg.ready = true;

  // Mission 07 — Startup World organisation brain and its in-room HQ surface.
  // It shares the runtime's TaskSystem, InteractionBus, NpcBrain profiles and
  // WorkSystem activity hooks; it does not replace any existing ONE ROOM HUD.
  try {
    if (runtime && runtime.work) {
      startupOrg = new StartupOrg(runtime);
      startupUI = new StartupWorldUI(startupOrg, {
        autoOpen: !STILL_MODE, showPill: !STILL_MODE,
        getState: () => ({ entered: state.entered, identity: state.identityId, dept: state.deptId, transitioning: state.transitioning, ready: dbg.ready }),
        onSwitchRoom: (roomId) => { instantSwitch('startupworld', roomId || 'all'); return true; }
      });
    }
  } catch (err) {
    console.warn('[ONE ROOM] Startup World unavailable.', err);
    dbg.warnings.push('startup world: ' + String(err && err.message ? err.message : err));
  }

  // camera parked at the outside establishing shot until Enter
  cam.mode = 'boot';
  resetOrbit(activeLayout);
  camera.position.set(10.0, 5.2, -34); camLook.set(0, 2.8, -9); camera.lookAt(camLook);

  window.addEventListener('resize', onWindowResize);
  bindInput(canvas);
  renderer.setAnimationLoop(tick);
  loopStarted = true;
  ui.setQuality(profileReport());
  ui.setLoading(1, 'The room is ready');
  ui.setReady();
  updateDrawerDebugInfo();
  mark('ready');

  if (STILL_MODE) enterStillMode();
}

/* Deterministic framing for before/after evidence. Used by ?still=1 and by the
   screenshot harness; it never runs for a normal visit. */
function enterStillMode() {
  const q = QUERY || new URLSearchParams('');
  const identity = getIdentity(q.get('identity') || 'startup');
  const dept = q.get('dept') || 'all';
  const px = parseFloat(q.get('x') || '4.2'), py = parseFloat(q.get('y') || '1.62'), pz = parseFloat(q.get('z') || '7.8');
  const lx = parseFloat(q.get('lx') || '-1.2'), ly = parseFloat(q.get('ly') || '1.3'), lz = parseFloat(q.get('lz') || '-7.0');
  state.entered = true;
  state.introActive = false;
  ui.el.gate.style.display = 'none';
  ui.el.hud.classList.add('is-hidden');
  const idEl = document.getElementById('veil'); if (idEl) idEl.style.display = 'none';
  instantSwitch(identity.id, dept);
  cam.mode = 'boot';
  if (runtime && runtime.ready) {
    // Settle the room: everyone walks to their place, the sitter sits, before
    // the frame is taken.
    runtime.settle(parseFloat(q.get('settle') || '6'));
  }
  if (runtime && runtime.player && runtime.player.group) runtime.player.group.visible = q.get('character') === '1';
  camera.position.set(px, py, pz);
  camera.fov = parseFloat(q.get('fov') || '60');
  camera.updateProjectionMatrix();
  camera.lookAt(lx, ly, lz);
  dbg.still = true;
}

async function loadEnvironment() {
  // The HDRI is used for the sky beyond the glazing and for grazing reflections
  // on the glass. The room's *interior* reflections come from a probe built from
  // the identity palette (see RealismEngine.buildInteriorProbe), because a stock
  // outdoor HDRI can never reflect this room's own window wall.
  try {
    const hdr = await new RGBELoader().loadAsync('assets/hdr/venice_sunset_1k.hdr');
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const rt = pmrem.fromEquirectangular(hdr);
    realism.useEnvironmentTexture(rt.texture);
    hdr.dispose(); pmrem.dispose();
  } catch (err) {
    console.warn('[ONE ROOM] HDR environment unavailable, using generated studio environment.', err);
    dbg.warnings.push('hdr fallback');
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envScene = new RoomEnvironment();
      const rt = pmrem.fromScene(envScene, 0.04);
      realism.useEnvironmentTexture(rt.texture);
      pmrem.dispose();
    } catch (e2) { dbg.errors.push('environment: ' + String(e2)); }
  }
}

function setupComposer() {
  if (realism) realism.setupComposer();
}

function onWindowResize() {
  if (!renderer) return;
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h; camera.updateProjectionMatrix();
  if (realism) { realism.resize(w, h); pixelRatio = realism.pixelRatio; }
  else { renderer.setPixelRatio(pixelRatio); renderer.setSize(w, h); }
}

function handleFatal(err) {
  const message = err && err.message ? err.message : String(err);
  dbg.errors.push('fatal: ' + message);
  ui.setGateStatus('Could not start the room');
  ui.showFatal('ONE ROOM could not start: ' + message + '\nPlease reload the page or check your connection.');
}

/* =========================================================
   LAYOUT LIFECYCLE
   ========================================================= */
function applyIdentityVisuals(identity) {
  if (arch) {
    arch.applyArchPreset(identity.arch);
    arch.applyLighting(identity.lighting);
    // The indirect probe follows the identity: each room reflects its own
    // palette and its own window wall instead of a shared stock environment.
    if (realism) realism.buildInteriorProbe(identity.lighting, identity.arch, { windowGain: identity.arch === 'techlab' ? 1.15 : 1 });
  }
  if (characters && characters.available && runtime && runtime.player) characters.setIdentityPalette(runtime.player, identity);
}

function collectInteractions(root) {
  const list = []; root.updateMatrixWorld(true);
  root.traverse(o => {
    if (o.userData && o.userData.interaction) {
      const p = new THREE.Vector3(); o.getWorldPosition(p);
      list.push({ spec: o.userData.interaction, position: p, object: o, id: o.uuid });
    }
  });
  return list;
}

function createLayout(identity, deptId) {
  const built = buildLayout({ identityId: identity.id, deptId, mats, K, screenManager });
  const furnRoot = built.root; furnRoot.name = 'LayoutFurniture';
  scene.add(furnRoot);
  const castLimit = realism.profile.cast.shadowCastLimit;
  const maxNpc = realism.profile.cast.maxNpc;
  screenManager.setActive(built.screens);
  let engineStats = null;
  if (runtime && runtime.ready) {
    engineStats = runtime.setLayout({
      identityId: identity.id, deptId: built.mode === 'all' ? 'all' : built.dept.id,
      identity, colliders: built.colliders, seats: built.seats || [], characters: built.characters,
      spawn: built.spawn, parent: scene, maxNpc, castLimit
    });
    if (engineStats && engineStats.nav && !engineStats.nav.success) dbg.warnings.push('navmesh build failed: ' + engineStats.nav.error);
  }
  const npcRoot = runtime && runtime.npcRoot ? runtime.npcRoot : new THREE.Group();
  furnRoot.updateMatrixWorld(true);
  // Contact occlusion is measured from the un-merged meshes: per-piece bounds are
  // still available here, and it costs one instanced draw call afterwards.
  if (realism) realism.buildLayoutContactShadows(furnRoot);
  const merged = mergeLayoutGeometry(furnRoot);
  if (merged.mergedCount) dbg.warnings.push('merged ' + merged.removedCount + ' static meshes into ' + merged.mergedCount + ' batches');
  if (realism) realism.initNpcContactShadows(npcRoot, maxNpc);
  const interactions = collectInteractions(furnRoot);
  return {
    identity, identityId: identity.id, deptId: built.mode === 'all' ? 'all' : built.dept.id, mode: built.mode, dept: built.dept || null,
    furnRoot, npcRoot, colliders: built.colliders, seats: built.seats || [], interactions, screens: built.screens, lights: built.lights,
    spawn: built.spawn, view: built.view || null, characters: built.characters, engine: engineStats
  };
}

function mergeLayoutGeometry(root) {
  root.updateMatrixWorld(true);
  const protectedSet = new Set();
  root.traverse(o => {
    if (o.userData && o.userData.interaction) o.traverse(c => protectedSet.add(c));
  });
  const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map();
  root.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh) return;
    if (protectedSet.has(o) || o.children.length > 0 || Array.isArray(o.material)) return;
    const mat = o.material;
    if (!mat || mat.transparent || o.renderOrder !== 0) return;
    const g = o.geometry;
    if (!g || !g.attributes || !g.attributes.position) return;
    if (g.morphAttributes && Object.keys(g.morphAttributes).length > 0) return;
    const key = mat.uuid + '|' + (o.castShadow ? 1 : 0) + (o.receiveShadow ? 1 : 0) + (g.index ? 1 : 0);
    let b = buckets.get(key);
    if (!b) { b = { mat, cast: !!o.castShadow, recv: !!o.receiveShadow, meshes: [] }; buckets.set(key, b); }
    b.meshes.push(o);
  });
  let mergedCount = 0, removedCount = 0;
  const mtx = new THREE.Matrix4();
  for (const b of buckets.values()) {
    if (b.meshes.length < 2) continue;
    const geos = [];
    for (const m of b.meshes) {
      const g = m.geometry.clone();
      mtx.multiplyMatrices(invRoot, m.matrixWorld);
      g.applyMatrix4(mtx);
      geos.push(g);
    }
    const merged = mergeGeometries(geos, false);
    if (!merged) { for (const g of geos) g.dispose(); continue; }
    const mesh = new THREE.Mesh(merged, b.mat);
    mesh.name = 'MergedStatic'; mesh.castShadow = b.cast; mesh.receiveShadow = b.recv; mesh.frustumCulled = true;
    mesh.userData.merged = true; root.add(mesh); mergedCount++;
    for (const m of b.meshes) if (m.parent) { m.parent.remove(m); removedCount++; }
    for (const g of geos) g.dispose();
  }
  return { mergedCount, removedCount };
}

function removeActiveLayout() {
  if (activeLayout) {
    if (realism) { realism.clearLayoutContactShadows(); realism.disposeNpcContactShadows(); }
    if (runtime) runtime.clearLayout();
    if (activeLayout.furnRoot) {
      // Merged batches and per-layout pieces go; cached kit geometries stay.
      const geos = new Set();
      activeLayout.furnRoot.traverse(o => { if (o.isMesh && o.geometry && !(o.geometry.userData && o.geometry.userData.shared)) geos.add(o.geometry); });
      for (const g of geos) { try { g.dispose(); } catch (e) { /* noop */ } }
      if (activeLayout.furnRoot.parent) activeLayout.furnRoot.parent.remove(activeLayout.furnRoot);
    }
    if (activeLayout.npcRoot && activeLayout.npcRoot.parent) activeLayout.npcRoot.parent.remove(activeLayout.npcRoot);
    activeLayout = null;
  } else if (runtime) runtime.clearLayout();
  activeInteractions = []; promptTarget = null; promptId = null; hidePrompt();
}

function activateInitialLayout(identity, deptId) {
  removeActiveLayout();
  activeLayout = createLayout(identity, deptId);
  activeInteractions = activeLayout.interactions;
  teleportPlayer(activeLayout.spawn.x, Math.min(activeLayout.spawn.z, 4.2), 0);
}

function teleportPlayer(x, z, ry = 0) {
  player.x = x; player.z = z; player.yaw = ry; player.vx = 0; player.vz = 0;
  if (runtime && runtime.player) {
    runtime.teleportPlayer(x, z, ry);
    if (runtime.player.anim) runtime.player.anim.play('Idle', 0);
  }
}
function resetOrbit(layout) {
  const v = layout && layout.view;
  orbit.yaw = v ? v.yaw : 0; orbit.pitch = v ? v.pitch : 0.48; orbit.dist = v ? v.dist : 6.4;
}
function snapOrbitCamera() {
  resetOrbit(activeLayout);
  camera.position.copy(orbitDesired());
  camera.fov = baseFov(); camera.updateProjectionMatrix();
  camLook.set(player.x, 1.3, player.z); camera.lookAt(camLook);
}

/* =========================================================
   ENTER & INTRO
   ========================================================= */
function onEnterRoom() {
  if (!dbg.ready || state.entered) return;
  state.entered = true;
  const ae = document.activeElement; if (ae && ae.blur) ae.blur();
  const appEl = document.getElementById('app'); if (appEl) appEl.scrollTop = 0;
  ui.hideGate();
  ui.el.hud.classList.add('is-intro');
  startIntro();
}

function buildIntroCurves(endPos, endLook) {
  const posCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(10.0, 5.2, -34), new THREE.Vector3(6.8, 4.9, -22), new THREE.Vector3(3.6, 4.3, -12.2),
    new THREE.Vector3(2.3, 4.0, -6.4), new THREE.Vector3(-3.2, 4.2, 1.2), new THREE.Vector3(-2.1, 3.5, 6.2), endPos
  ], false, 'catmullrom', 0.35);
  const lookCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 2.8, -9), new THREE.Vector3(0, 2.6, -8), new THREE.Vector3(0, 2.4, -5.5),
    new THREE.Vector3(-0.5, 2.0, -2.5), new THREE.Vector3(0.2, 1.6, 0.0), new THREE.Vector3(0, 1.4, 4.8), endLook
  ], false, 'catmullrom', 0.35);
  return { posCurve, lookCurve };
}

function startIntro() {
  state.introActive = true;
  cam.mode = 'intro';
  resetOrbit(activeLayout);
  const endPos = orbitDesired().setZ(8.44);
  const endLook = new THREE.Vector3(player.x, 1.3, player.z);
  cam.intro = { t: 0, duration: 7.4, curves: buildIntroCurves(endPos, endLook), hudShown: false, toastShown: false };
  camera.fov = 46; camera.updateProjectionMatrix();
  keys.clear(); player.vx = 0; player.vz = 0;
  hidePrompt();
}

function updateIntro(dt) {
  const it = cam.intro; if (!it) return;
  it.t += dt;
  const u = clamp(it.t / it.duration, 0, 1);
  const e = easeInOutCubic(u);
  const pos = it.curves.posCurve.getPoint(e), look = it.curves.lookCurve.getPoint(e);
  camera.position.copy(pos); camLook.copy(look); camera.lookAt(camLook);
  camera.fov = 46 - 4 * easeInOutCubic(clamp((u - 0.55) / 0.45, 0, 1)); camera.updateProjectionMatrix();
  if (!it.hudShown && u > 0.68) { it.hudShown = true; ui.el.hud.classList.remove('is-intro'); }
  if (!it.toastShown && u > 0.8) {
    it.toastShown = true;
    ui.toast('Welcome to <b>ONE ROOM</b>. Choose an identity above, or step into a department below.', 5200);
  }
  if (u >= 1) finishIntro();
}

function finishIntro() {
  state.introActive = false;
  cam.intro = null; cam.mode = 'orbit';
  ui.el.hud.classList.remove('is-intro');
  camera.fov = 42; camera.updateProjectionMatrix();
  resetOrbit(activeLayout);
  camLook.set(player.x, 1.3, player.z);
  dbg.enteredAt = performance.now() / 1000;
}

/* =========================================================
   TRANSFORMATIONS
   ========================================================= */
function onIdentityClick(id) {
  if (!state.entered || state.transitioning || state.introActive) return;
  if (cam.mode === 'tour') exitTour(false);
  if (state.identityId === id && state.deptId === 'all') { ui.toast('Already inside <b>' + getIdentity(id).name + '</b>. Choose a department below to focus the room.'); return; }
  beginTransition('identity', getIdentity(id), 'all');
}
function onDepartmentClick(deptId) {
  if (!state.entered || state.transitioning || state.introActive) return;
  if (cam.mode === 'tour') exitTour(false);
  const target = deptId || 'all';
  if (state.deptId === target) return;
  beginTransition('department', getIdentity(state.identityId), target);
}

function beginTransition(kind, identity, deptId, instant = false) {
  if (state.transitioning) return;
  if (dialogue.active) closeNpcDialogue();
  state.transitioning = true;
  transitionSerial++;
  state.inspecting = false;
  if (ui.isInspectorOpen()) ui.closeInspector(false);
  keys.clear(); player.vx = 0; player.vz = 0;
  hidePrompt();
  const dept = deptId === 'all' ? null : getDept(identity, deptId);
  const duration = kind === 'identity' ? 2400 : 1900;
  const fromPos = camera.position.clone(); const fromLook = camLook.clone();
  const targetPos = kind === 'identity' ? new THREE.Vector3(0.0, 4.95, 8.05) : new THREE.Vector3(0.0, 4.25, 8.18);
  const targetLook = kind === 'identity' ? new THREE.Vector3(0, 1.5, -1.5) : new THREE.Vector3(0, 1.3, -0.8);
  const mid = fromPos.clone().lerp(targetPos, 0.5); mid.y = Math.min(6.05, Math.max(mid.y, targetPos.y) + 0.75);
  const endPos = targetPos.clone().add(new THREE.Vector3(kind === 'identity' ? 1.3 : 0.65, -0.3, 0.0));
  const endLook = targetLook.clone().add(new THREE.Vector3(0, 0, 0.7));
  cam.mode = 'transition';
  cam.transition = {
    kind, targetIdentity: identity, targetDeptId: deptId, duration, t: 0, swapAt: 0.42, swapped: false, veilHidden: false,
    posCurve: new THREE.CatmullRomCurve3([fromPos, mid, targetPos, endPos], false, 'catmullrom', 0.3),
    fromLook, targetLook, endLook
  };
  state.identityId = identity.id; state.deptId = deptId;
  ui.setIdentity(identity, deptId);
  ui.setNavBusy(true);
  ui.showVeil({
    kicker: kind === 'identity' ? 'ENTERPRISE TRANSFORMATION' : 'ROOM RECONFIGURATION',
    title: dept ? dept.name : identity.allTitle,
    sub: kind === 'identity' ? identity.tagline : (dept ? dept.tagline : identity.allSub),
    duration
  });
  ui.el.hud.classList.add('is-transforming');
}

function updateTransition(dt) {
  const tr = cam.transition; if (!tr) { finishTransition(); return; }
  const p = clamp(tr.t / tr.duration, 0, 1);
  const e = easeInOutCubic(p);
  camera.position.copy(tr.posCurve.getPoint(e));
  camLook.copy(tr.fromLook).lerp(tr.endLook, e); camera.lookAt(camLook);
  camLook.lerp(tr.endLook, 0); // keep camLook at eased look
  camera.fov = 44; camera.updateProjectionMatrix();

  if (!tr.swapped) {
    const outP = clamp(p / tr.swapAt, 0, 1);
    setLayoutScaleY(activeLayout, Math.max(0.001, 1 - easeInCubic(outP)));
    if (p >= tr.swapAt) {
      tr.swapped = true;
      removeActiveLayout();
      applyIdentityVisuals(tr.targetIdentity);
      activeLayout = createLayout(tr.targetIdentity, tr.targetDeptId);
      activeInteractions = activeLayout.interactions;
      teleportPlayer(activeLayout.spawn.x, Math.min(activeLayout.spawn.z, 6.05), 0);
      setLayoutScaleY(activeLayout, 0.001);
    }
  } else if (activeLayout) {
    const q = clamp((p - tr.swapAt) / (1 - tr.swapAt), 0, 1);
    setLayoutScaleY(activeLayout, Math.max(0.001, easeOutCubic(clamp(q / 0.88, 0, 1))));
  }
  if (!tr.veilHidden && p >= 0.9) { tr.veilHidden = true; ui.hideVeil(); }
  tr.t += dt * 1000;
  if (p >= 1) finishTransition();
}

function setLayoutScaleY(layout, s) {
  if (!layout) return;
  if (layout.furnRoot) layout.furnRoot.scale.y = s;
  if (layout.npcRoot) layout.npcRoot.scale.y = s;
  if (layout.furnRoot) layout.furnRoot.rotation.y = (1 - clamp(s, 0, 1)) * 0.015;
}

function finishTransition() {
  if (activeLayout) setLayoutScaleY(activeLayout, 1);
  cam.transition = null; cam.mode = 'orbit';
  state.transitioning = false; state.inspecting = false;
  resetOrbit(activeLayout);
  camera.fov = baseFov(); camera.updateProjectionMatrix();
  ui.setNavBusy(false);
  ui.el.hud.classList.remove('is-transforming');
  ui.hideVeil();
  ui.setIdentity(getIdentity(state.identityId), state.deptId);
  const identity = getIdentity(state.identityId);
  const dept = state.deptId === 'all' ? null : getDept(identity, state.deptId);
  ui.toast(dept ? ('Now inside <b>' + dept.name + '</b>') : ('<b>' + identity.allTitle + '</b> — ' + identity.tagline), 3200);
}

function forceEndTransition() {
  if (!state.transitioning) return;
  if (cam.mode === 'transition' && cam.transition && !cam.transition.swapped) {
    const tr = cam.transition;
    removeActiveLayout(); applyIdentityVisuals(tr.targetIdentity); activeLayout = createLayout(tr.targetIdentity, tr.targetDeptId); activeInteractions = activeLayout.interactions; teleportPlayer(activeLayout.spawn.x, Math.min(activeLayout.spawn.z, 6.05), 0);
  }
  finishTransition();
}

/* =========================================================
   CINEMATIC OVERVIEW
   ========================================================= */
function onCinematicClick() {
  if (!state.entered || state.transitioning || state.introActive) return;
  if (dialogue.active) closeNpcDialogue();
  if (cam.mode === 'tour') { exitTour(); return; }
  if (cam.mode !== 'orbit') return;
  if (ui.isInspectorOpen()) ui.closeInspector(true);
  hidePrompt(); keys.clear(); player.vx = 0; player.vz = 0;
  cam.mode = 'tour'; cam.tourTime = 0; state.tour = true;
  ui.el.cinematicBtn.classList.add('is-on');
  const sp = ui.el.cinematicBtn.querySelector('span'); if (sp) sp.textContent = 'Exit Tour';
  ui.toast('Cinematic overview — click the room, press <b>Esc</b> or any movement key to return.', 3600);
}
function exitTour(showToast = false) {
  if (cam.mode !== 'tour') return;
  cam.mode = 'orbit'; state.tour = false;
  ui.el.cinematicBtn.classList.remove('is-on');
  const sp = ui.el.cinematicBtn.querySelector('span'); if (sp) sp.textContent = 'Cinematic';
  camLook.copy(new THREE.Vector3(player.x, 1.34, player.z));
  if (showToast) ui.toast('Back with your character.', 1800);
}
function updateTour(dt) {
  cam.tourTime = (cam.tourTime + dt) % cam.tourDuration;
  const a = cam.tourTime * (Math.PI * 2 / cam.tourDuration) - 0.35;
  const px = Math.sin(a) * 10.8, pz = 1.75 + Math.cos(a) * 5.4, py = 4.2 + Math.sin(a * 2) * 0.34;
  camera.position.set(px, Math.max(2.4, py), pz);
  camLook.set(Math.sin(a * 0.5) * 0.5, 1.55, -0.7 + Math.cos(a * 0.7) * 0.4);
  camera.lookAt(camLook);
  if (camera.fov !== 44) { camera.fov = 44; camera.updateProjectionMatrix(); }
}

/* =========================================================
   INPUT
   ========================================================= */
function bindInput(canvas) {
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  const appEl = document.getElementById('app');
  if (appEl) appEl.addEventListener('scroll', () => { if (appEl.scrollTop !== 0) appEl.scrollTop = 0; }, { passive: true });
  canvas.addEventListener('pointerdown', (ev) => {
    if (!state.entered) return;
    if (cam.mode === 'tour') exitTour();
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    drag = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, t: performance.now(), moved: 0, type: ev.pointerType };
    try { canvas.setPointerCapture(ev.pointerId); } catch (e) { /* noop */ }
    canvas.style.cursor = 'grabbing';
  });
  canvas.addEventListener('pointermove', (ev) => {
    if (!drag || ev.pointerId !== drag.id) return;
    const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
    drag.x = ev.clientX; drag.y = ev.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
    if (cam.mode === 'orbit' && !state.transitioning && !state.inspecting) {
      const k = drag.type === 'touch' ? 0.0054 : 0.0037;
      orbit.yaw -= dx * k;
      orbit.pitch = clamp(orbit.pitch + dy * k * 0.85, -0.06, 0.95);
    }
  });
  const endDrag = (ev) => {
    if (drag && ev.pointerId === drag.id) {
      const was = drag;
      drag = null; try { canvas.releasePointerCapture(ev.pointerId); } catch (e) { /* noop */ }
      canvas.style.cursor = 'grab';
      // A short tap/click (not an orbit drag) selects the person under it and
      // opens the game-style conversation.
      if (ev.type === 'pointerup' && was.moved < 9 && (performance.now() - was.t) < 750) {
        handleCanvasTap(ev.clientX, ev.clientY);
      }
    }
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('wheel', (ev) => {
    if (cam.mode !== 'orbit' || !state.entered) return;
    ev.preventDefault();
    orbit.dist = clamp(orbit.dist + ev.deltaY * 0.0024, 2.8, 8.2);
  }, { passive: false });
  canvas.style.cursor = 'grab';

  window.addEventListener('keydown', (ev) => {
    const code = ev.code;
    if (code === 'Escape') {
      if (dialogue.active) { closeNpcDialogue(); return; }
      if (ui.isHelpOpen()) { ui.closeHelp(); return; }
      if (ui.isInspectorOpen()) { ui.closeInspector(true); return; }
      if (cam.mode === 'tour') { exitTour(true); return; }
      return;
    }
    if (dialogue.active) return;
    if (ui.isHelpOpen()) return;
    if (!state.entered) {
      if ((code === 'Enter' || code === 'Space') && dbg.ready) { ev.preventDefault(); onEnterRoom(); }
      return;
    }
    if (code === 'KeyE' && !ev.repeat) { ev.preventDefault(); if (cam.mode === 'tour') { exitTour(true); return; } if (!ui.isInspectorOpen() && promptTarget) openInspection(promptTarget); return; }
    if (code === 'KeyC' && !ev.repeat) { toggleCinematicKey(); return; }
    if (MOVE_CODES.has(code)) { if (cam.mode === 'tour') exitTour(); keys.add(code); ev.preventDefault(); return; }
    if (code === 'ShiftLeft' || code === 'ShiftRight') keys.add(code);
  });
  window.addEventListener('keyup', (ev) => keys.delete(ev.code));
  window.addEventListener('blur', () => keys.clear());
}
function toggleCinematicKey() {
  if (cam.mode === 'tour') exitTour(true); else onCinematicClick();
}

/* =========================================================
   PLAYER, CAMERA, PROMPT
   ========================================================= */
function orbitDesired() {
  const cp = Math.cos(orbit.pitch), d = orbit.dist;
  let x = player.x + Math.sin(orbit.yaw) * d * cp;
  let y = 1.36 + Math.sin(orbit.pitch) * d; if (y < 0.7) y = 0.7;
  let z = player.z + Math.cos(orbit.yaw) * d * cp;
  x = clamp(x, -13.2, 13.2);
  z = clamp(z, -8.1, 8.46);
  y = clamp(y, 0.6, 5.9);
  return new THREE.Vector3(x, y, z);
}

function toggleDebug() {
  dbg.debugOverlay = !dbg.debugOverlay;
  ui.setDebug(dbg.debugOverlay);
  return dbg.debugOverlay;
}

function readRawInput() {
  let f = 0, s = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) f += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) f -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) s += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) s -= 1;
  if (ui.joystick.active) { f -= ui.joystick.y; s += ui.joystick.x; }
  const len = Math.hypot(f, s);
  if (len > 1) { f /= len; s /= len; }
  return { f, s, mag: Math.min(1, len) };
}

/* Turns the keyboard / joystick / drag state into the player's desired
   movement and hands it to the character runtime. The body itself is moved by
   the same Rapier character controller that moves every NPC. */
function updatePlayerControl() {
  const raw = readRawInput();
  const movingIntent = raw.mag > 0.18;
  if (state.inspecting) {
    if (movingIntent && cam.mode === 'orbit' && !state.transitioning) { ui.closeInspector(false); state.inspecting = false; }
  }
  const canMove = state.entered && cam.mode === 'orbit' && !state.transitioning && !state.inspecting && !state.introActive && !ui.isHelpOpen() && !state.helpOpen;
  const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
  if (runtime) runtime.setPlayerControl({ f: canMove ? raw.f : 0, s: canMove ? raw.s : 0, sprint, canMove, yaw: orbit.yaw });
  // Camera and prompts follow the body the physics core actually moved.
  const ps = runtime ? runtime.playerState() : { x: player.x, z: player.z, yaw: player.yaw };
  player.x = ps.x; player.z = ps.z; player.yaw = ps.yaw;
  player.radius = PHYS.player.radius;
}

function updateOrbitCamera(dt) {
  const desired = orbitDesired();
  const posK = 1 - Math.exp(-8.5 * dt);
  camera.position.lerp(desired, posK);
  const target = _tmpLook.set(player.x, 1.3, player.z);
  camLook.lerp(target, 1 - Math.exp(-10 * dt));
  camera.lookAt(camLook);
  const fov = baseFov();
  if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
}
const _tmpLook = new THREE.Vector3();

function hidePrompt() { promptTarget = null; promptId = null; ui.setPrompt(null); }

function updatePrompt() {
  const can = state.entered && cam.mode === 'orbit' && !state.transitioning && !state.introActive && !state.inspecting && !ui.isInspectorOpen() && !ui.isHelpOpen();
  if (!can) { if (promptTarget || promptId) hidePrompt(); return; }
  let best = null, bestD = 2.65;
  for (let i = 0; i < activeInteractions.length; i++) {
    const it = activeInteractions[i]; const dx = it.position.x - player.x, dz = it.position.z - player.z; const d = Math.hypot(dx, dz);
    if (d < bestD) { bestD = d; best = it; }
  }
  if (best) {
    if (promptId !== best.id) {
      promptId = best.id; promptTarget = best;
      const spec = best.spec;
      ui.setPrompt({ verb: spec.promptVerb || (ui.mobile ? 'Tap to inspect' : 'Inspect'), label: spec.title || 'Object' });
    } else promptTarget = best;
  } else if (promptId) hidePrompt();
}

/* =========================================================
   INTERACTION
   ========================================================= */
function api() {
  return {
    screenManager, K, mats, characters, camera, scene,
    layout: activeLayout,
    ui,
    shake: () => { /* reserved for engagement feedback */ }
  };
}
function openInspection(entry) {
  if (!entry) return;
  if (dialogue.active) closeNpcDialogue();
  state.inspecting = true;
  keys.clear();
  hidePrompt();
  if (ui.isInspectorOpen()) ui.closeInspector(false);
  const spec = entry.spec;
  let result = '';
  try { result = spec.onUse ? spec.onUse(api()) : 'Engaged.'; } catch (err) { dbg.errors.push('interact: ' + String(err)); result = 'The interface did not respond.'; }
  ui.showInspector(spec, result);
}
function engageInteraction(spec) {
  if (!spec) return;
  let result = '';
  try { result = spec.onUse ? spec.onUse(api()) : 'Engaged.'; } catch (err) { dbg.errors.push('engage: ' + String(err)); result = 'The interface did not respond.'; }
  ui.setInspectorStatus(result);
}
function onInteractButton() {
  if (!promptTarget || cam.mode !== 'orbit' || state.transitioning) return;
  openInspection(promptTarget);
}

/* =========================================================
   IN-ROOM NPC DIALOGUE — click a person, camera moves in front,
   the NPC turns to the visitor and a game-style two-way conversation opens
   ========================================================= */
function dialogueRoomName(profile) {
  if (profile && profile.startupRoom) {
    const r = STARTUP_WORLD_ROOMS.find((x) => x.id === profile.startupRoom);
    if (r) return r.name;
  }
  if (profile && profile.dept && profile.dept[state.identityId]) {
    const d = getDept(getIdentity(state.identityId), profile.dept[state.identityId]);
    if (d && d.name) return d.name;
  }
  if (activeLayout && activeLayout.dept) return activeLayout.dept.name;
  return (activeLayout && activeLayout.identity && (activeLayout.identity.allTitle || activeLayout.identity.name)) || 'ONE ROOM';
}

function dialogueStatusText(source) {
  const configured = !!(startupOrg && startupOrg.aiStatus && startupOrg.aiStatus().configured);
  if (source === 'nvidia') return 'NVIDIA · private memory';
  if (source === 'local') return configured ? 'Local fallback · private memory' : 'Local specialist · private memory';
  return configured ? 'NVIDIA ready · private memory' : 'Local specialist · private memory';
}

function npcScreenBox(ch, rect) {
  if (!runtime || !ch || !ch.group || !camera) return null;
  ch.group.updateMatrixWorld(true);
  const head = ch.bones && ch.bones.Head;
  if (head) head.getWorldPosition(_dlgTop); else _dlgTop.set(ch.x, (ch.renderY || 0) + (ch.height || 1.75) * 0.93, ch.z);
  _dlgBot.set(ch.x, (ch.renderY || 0) + 0.02, ch.z);
  _dlgFwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
  _dlgProj.copy(_dlgTop).sub(camera.position);
  if (_dlgProj.dot(_dlgFwd) <= 0.15) return null;
  _dlgProj.copy(_dlgTop).project(camera);
  if (_dlgProj.z > 1.05) return null;
  const topX = (_dlgProj.x * 0.5 + 0.5) * rect.width;
  const topY = (-_dlgProj.y * 0.5 + 0.5) * rect.height;
  _dlgProj.copy(_dlgBot).project(camera);
  const botX = (_dlgProj.x * 0.5 + 0.5) * rect.width;
  const botY = (-_dlgProj.y * 0.5 + 0.5) * rect.height;
  const hpx = Math.max(26, Math.abs(botY - topY));
  const cx = (topX + botX) / 2;
  const half = Math.max(17, hpx * 0.25);
  return {
    x0: rect.left + cx - half, x1: rect.left + cx + half,
    y0: rect.top + Math.min(topY, botY) - hpx * 0.05, y1: rect.top + Math.max(topY, botY) + hpx * 0.02
  };
}

function pickNpcAt(clientX, clientY) {
  if (!runtime || !camera || !renderer) return null;
  const rect = renderer.domElement.getBoundingClientRect();
  if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return null;
  let best = null, bestD = Infinity;
  for (const ch of runtime.list) {
    if (ch.isPlayer) continue;
    const box = npcScreenBox(ch, rect);
    if (!box) continue;
    const pad = 8;
    if (clientX < box.x0 - pad || clientX > box.x1 + pad || clientY < box.y0 - pad || clientY > box.y1 + pad) continue;
    const cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2;
    const d = Math.hypot((clientX - cx) / Math.max(1, box.x1 - box.x0), (clientY - cy) / Math.max(1, box.y1 - box.y0));
    if (d < bestD) { bestD = d; best = ch; }
  }
  return best;
}

function findNpcByKey(nameOrId) {
  if (!runtime || !nameOrId) return null;
  const q = String(nameOrId).toLowerCase();
  return runtime.list.find((c) => !c.isPlayer && c.profile && (c.profile.id === nameOrId || String(c.profile.name || '').toLowerCase() === q || c.profile.id === q)) || null;
}

function handleCanvasTap(clientX, clientY) {
  if (!state.entered || dialogue.active || cam.mode !== 'orbit' || state.transitioning || state.introActive) return false;
  if (state.inspecting || ui.isInspectorOpen() || ui.isHelpOpen()) return false;
  if (startupUI && startupUI.panelOpen) return false;
  const ch = pickNpcAt(clientX, clientY);
  if (!ch) return false;
  return openNpcDialogue(ch);
}

function dialogueSpeak(role, profile, text) {
  if (!dialogue.voiceOn || !text || !dialogue.ch) return;
  const ch = dialogue.ch;
  if (role && startupOrg) {
    try { startupOrg.speak(role, text).catch(() => null); } catch (e) { /* noop */ }
    return;
  }
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    const synth = window.speechSynthesis; synth.cancel();
    const utt = new SpeechSynthesisUtterance(text);
    const female = /she|her|female/i.test((profile && profile.pronouns) || '');
    utt.lang = 'en-US'; utt.pitch = female ? 1.08 : 0.94; utt.rate = 1.0;
    ch.talking = true; dialogue.genericUtt = utt;
    const done = () => { if (dialogue.genericUtt === utt) dialogue.genericUtt = null; if (dialogue.ch === ch) ch.talking = false; };
    utt.onend = done; utt.onerror = done;
    synth.speak(utt);
  } catch (e) { ch.talking = false; }
}

function openNpcDialogue(ch) {
  if (!ch || ch.isPlayer || dialogue.active || !state.entered || state.transitioning) return false;
  if (cam.mode === 'tour') exitTour(true);
  if (cam.mode !== 'orbit') return false;
  const profile = ch.profile || null;
  if (!profile) return false;
  if (ui.isInspectorOpen()) ui.closeInspector(true);
  if (ui.isHelpOpen()) ui.closeHelp();
  if (startupUI && startupUI.panelOpen) startupUI.closePanel();
  keys.clear(); hidePrompt();
  const role = STARTUP_STAFF_MAP[profile.id] ? profile.id : null;
  const name = profile.name || 'Colleague';
  const title = profile.startupTitle || profile.title || profile.profession || 'Specialist';
  const room = dialogueRoomName(profile);
  if (startupOrg) { try { startupOrg.cancelSpeech(); } catch (e) { /* noop */ } }
  if (typeof window !== 'undefined' && window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (e) { /* noop */ } }
  runtime.beginDialogue(ch, camera.position.x, camera.position.z);
  const dir = _dlgPerp.set(camera.position.x - ch.x, 0, camera.position.z - ch.z);
  if (dir.lengthSq() < 0.001) dir.set(player.x - ch.x, 0, player.z - ch.z);
  if (dir.lengthSq() < 0.001) dir.set(0, 0, 1);
  dir.normalize();
  dialogue.active = true; dialogue.ch = ch; dialogue.profile = profile; dialogue.role = role;
  dialogue.name = name; dialogue.title = title; dialogue.room = room;
  dialogue.dir.copy(dir); dialogue.camPos.copy(camera.position); dialogue.camLook.copy(camLook);
  dialogue.busy = false; dialogue.wasTalking = false; dialogue.genericUtt = null;
  dialogue.voiceOn = startupUI ? startupUI.ttsOn !== false : true;
  cam.mode = 'dialogue';
  const quick = startupOrg ? startupOrg.dialogueQuick(profile) : ['Who are you?', 'What are you working on?'];
  dialogueUI.open({ name, title, room, quick, voiceOn: dialogue.voiceOn, status: dialogueStatusText(null) });
  const greeting = startupOrg ? startupOrg.greetingForProfile(profile) : `Hello — I'm ${name}.`;
  dialogueUI.addLine('npc', greeting, { speaker: name, source: 'local' });
  if (dialogue.voiceOn) dialogueSpeak(role, profile, greeting);
  return true;
}

function closeNpcDialogue() {
  if (!dialogue.active) return false;
  const ch = dialogue.ch;
  if (startupOrg) { try { startupOrg.cancelSpeech(); } catch (e) { /* noop */ } }
  if (typeof window !== 'undefined' && window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (e) { /* noop */ } }
  dialogue.genericUtt = null;
  if (ch) {
    ch.talking = false;
    if (runtime) { try { runtime.endDialogue(ch); } catch (e) { /* noop */ } }
  }
  dialogue.active = false; dialogue.ch = null; dialogue.profile = null; dialogue.role = null;
  dialogue.name = null; dialogue.title = null; dialogue.room = null; dialogue.busy = false; dialogue.wasTalking = false;
  if (dialogueUI) dialogueUI.close();
  if (cam.mode === 'dialogue') {
    cam.mode = 'orbit';
    const fov = baseFov(); if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
  }
  document.body.classList.remove('is-dialogue');
  return true;
}

function setDialogueVoice(on) {
  dialogue.voiceOn = !!on;
  if (!dialogue.voiceOn) {
    if (startupOrg) { try { startupOrg.cancelSpeech(); } catch (e) { /* noop */ } }
    if (typeof window !== 'undefined' && window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (e) { /* noop */ } }
    dialogue.genericUtt = null;
    if (dialogue.ch) dialogue.ch.talking = false;
  }
}

async function sendDialogueMessage(raw) {
  const text = String(raw || '').trim();
  if (!text || !dialogue.active || dialogue.busy) return false;
  const ch = dialogue.ch, profile = dialogue.profile, role = dialogue.role;
  dialogue.busy = true;
  if (startupOrg) { try { startupOrg.cancelSpeech(); } catch (e) { /* noop */ } }
  if (typeof window !== 'undefined' && window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (e) { /* noop */ } }
  if (ch) { ch.talking = false; runtime.updateDialogue(ch, camera.position.x, camera.position.z); }
  dialogueUI.addLine('user', text);
  dialogueUI.setBusy(true); dialogueUI.setThinking(true);
  let res = null;
  try {
    if (role && startupOrg) res = await startupOrg.chat(role, text, { silent: false });
    else if (profile && startupOrg) {
      const ctxBits = [];
      if (ch && ch.profile) ctxBits.push(ch.profile.profession || ch.profile.title || '');
      if (ch && ch.sm) ctxBits.push('state: ' + ch.sm.currentName);
      if (ch && ch.workLabel) ctxBits.push('working on: ' + ch.workLabel);
      res = await startupOrg.chatProfile(profile, text, { context: ctxBits.join(' · ') });
    } else res = { ok: true, text: `I'm ${dialogue.name}. I don't have more context here right now.`, source: 'local' };
  } catch (e) { res = { ok: false, error: String(e && e.message ? e.message : e) }; }
  if (!dialogue.active || dialogue.ch !== ch) return false;
  dialogueUI.setThinking(false); dialogueUI.setBusy(false);
  if (res && res.ok) {
    dialogueUI.addLine('npc', res.text, { speaker: dialogue.name, source: res.source || 'local', model: res.model || null });
    dialogueUI.setStatus(dialogueStatusText(res.source || 'local'));
    if (dialogue.voiceOn) dialogueSpeak(role, profile, res.text);
  } else {
    dialogueUI.addLine('npc', res && res.error ? `Sorry — ${res.error}` : 'Something went wrong.', { speaker: dialogue.name, source: 'error' });
  }
  dialogue.busy = false;
  return true;
}

function updateDialogueCamera(dt) {
  const ch = dialogue.ch;
  if (!ch) { closeNpcDialogue(); return; }
  ch.group.updateMatrixWorld(true);
  const head = ch.bones && ch.bones.Head;
  if (head) head.getWorldPosition(_dlgTop); else _dlgTop.set(ch.x, (ch.renderY || 0) + (ch.height || 1.75) * 0.9, ch.z);
  const seated = !!ch.seat;
  const dist = seated ? 1.6 : 1.95; const side = 0.42;
  const dir = dialogue.dir;
  _dlgPerp.set(-dir.z, 0, dir.x);
  _dlgPos.set(
    ch.x + dir.x * dist + _dlgPerp.x * side,
    Math.max(0.78, _dlgTop.y + 0.03),
    ch.z + dir.z * dist + _dlgPerp.z * side
  );
  _dlgPos.x = clamp(_dlgPos.x, -13.0, 13.0); _dlgPos.z = clamp(_dlgPos.z, -7.9, 8.2); _dlgPos.y = clamp(_dlgPos.y, 0.65, 2.3);
  _dlgLook.set(ch.x, _dlgTop.y - 0.08, ch.z);
  const step = Math.min(0.1, Math.max(0.001, dt || 0.016));
  dialogue.camPos.lerp(_dlgPos, 1 - Math.exp(-6.5 * step));
  dialogue.camLook.lerp(_dlgLook, 1 - Math.exp(-9 * step));
  camera.position.copy(dialogue.camPos); camLook.copy(dialogue.camLook); camera.lookAt(camLook);
  if (camera.fov !== 36) { camera.fov = 36; camera.updateProjectionMatrix(); }
  // The employee turns to face the visitor and reacts with the talking pose.
  runtime.updateDialogue(ch, camera.position.x, camera.position.z);
}

/* =========================================================
   MAIN LOOP
   ========================================================= */
function tick(ts) {
  try { tickInner(ts); }
  catch (err) {
    const msg = 'tick: ' + (err && err.stack ? err.stack : String(err));
    if (!dbg.lastTickError || dbg.lastTickError !== msg) { dbg.errors.push(msg); dbg.lastTickError = msg; }
    console.error(err);
  }
}

function tickInner(ts) {
  const now = ts * 0.001;
  let rawDt = dbg.lastTs ? now - dbg.lastTs : 0.016; dbg.lastTs = now;
  if (!(rawDt > 0)) rawDt = 0.001;
  if (rawDt > 0.1) rawDt = 0.1;
  const dt = rawDt > 0.06 ? 0.06 : rawDt;
  const animDt = rawDt;

  // frame timing
  dbg.acc += dt; dbg.frameCount++;
  if (realism) realism.sampleFrame(rawDt);
  if (dbg.acc >= 0.5) {
    dbg.fps = Math.round(dbg.frameCount / dbg.acc); dbg.frameCount = 0; dbg.acc = 0;
    if (dbg.enteredAt && !dbg.degraded && now - dbg.enteredAt > 8 && cam.mode === 'orbit') {
      if (dbg.fps < 24) { dbg.lowFrames = (dbg.lowFrames || 0) + 0.5; if (dbg.lowFrames >= 2.5) degradeGraphics(); }
      else dbg.lowFrames = 0;
    }
  }

  updatePlayerControl();

  if (cam.mode === 'intro') updateIntro(rawDt);
  else if (cam.mode === 'transition') updateTransition(rawDt);
  else if (cam.mode === 'tour') updateTour(rawDt);
  else if (cam.mode === 'orbit') updateOrbitCamera(rawDt);
  else if (cam.mode === 'dialogue') updateDialogueCamera(rawDt);

  if (cam.mode !== 'transition' && state.transitioning) updateTransition(rawDt);

  if (runtime) runtime.update(animDt);
  if (screenManager) screenManager.update(now, animDt);
  if (arch) arch.update(now, animDt);
  if (state.entered) updatePrompt();
  if (realism && runtime && runtime.list.length) realism.updateNpcContactShadows(runtime.list);

  renderAll();
  if (dbg.debugOverlay) drawDebugOverlay();
  // debug info updates at 1Hz
  if (Math.floor(now) !== Math.floor(now - dt) && window.ONE_ROOM) updateDrawerDebugInfo();
}

function renderAll() {
  if (realism) realism.render(); else renderer.render(scene, camera);
  dbg.drawCalls = renderer.info.render.calls;
  renderer.setRenderTarget(null);
  if (arch) arch.renderOverlay(renderer, camera);
}

/* =========================================================
   COLLISION & NAVIGATION DEBUG OVERLAY (2D, over the WebGL frame)
   ========================================================= */
function projectPoint(x, y, z, out) {
  _dbgV.set(x, y, z).project(camera);
  if (_dbgV.z > 1) return false;
  out.x = (_dbgV.x * 0.5 + 0.5) * dbgCtx.canvas.width;
  out.y = (-_dbgV.y * 0.5 + 0.5) * dbgCtx.canvas.height;
  return true;
}
const _dbgV = new THREE.Vector3();
const _p0 = { x: 0, y: 0 }, _p1 = { x: 0, y: 0 }, _p2 = { x: 0, y: 0 }, _p3 = { x: 0, y: 0 };
let dbgCtx = null;

function drawDebugOverlay() {
  const cv = ui.el.debugOverlay; if (!cv || !runtime) return;
  dbgCtx = dbgCtx || cv.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const w = cv.clientWidth || window.innerWidth, h = cv.clientHeight || window.innerHeight;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  }
  const ctx = dbgCtx;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const scale = 1;
  const snap = runtime.snapshot();
  ctx.lineWidth = 1;

  // Obstacles (collider footprints).
  ctx.strokeStyle = 'rgba(255, 92, 80, 0.85)';
  for (const c of snap.colliders) {
    if (c.tag === 'wallW' || c.tag === 'wallE' || c.tag === 'wallN' || c.tag === 'wallS' || c.tag === 'floor') continue;
    const corners = [[-c.hw, -c.hd], [c.hw, -c.hd], [c.hw, c.hd], [-c.hw, c.hd]];
    ctx.beginPath();
    let started = false;
    for (const [lx, lz] of corners) {
      const x = c.x + lx * Math.cos(c.ry) + lz * Math.sin(c.ry);
      const z = c.z - lx * Math.sin(c.ry) + lz * Math.cos(c.ry);
      if (!projectPoint(x, 0.02, z, _p0)) { started = false; break; }
      if (!started) { ctx.moveTo(_p0.x * scale, _p0.y * scale); started = true; }
      else ctx.lineTo(_p0.x * scale, _p0.y * scale);
    }
    if (started) ctx.closePath();
    ctx.stroke();
  }

  // Navigation mesh: the walkable rectangles after agent-radius erosion.
  ctx.fillStyle = 'rgba(90, 220, 170, 0.16)';
  ctx.strokeStyle = 'rgba(90, 220, 170, 0.55)';
  for (const r of snap.nav.meshRects) {
    if (!projectPoint(r.x, 0.02, r.z, _p0)) continue;
    if (!projectPoint(r.x + r.w, 0.02, r.z + r.d, _p2)) continue;
    const x = Math.min(_p0.x, _p2.x) * scale, y = Math.min(_p0.y, _p2.y) * scale;
    const ww = Math.abs(_p2.x - _p0.x) * scale, hh = Math.abs(_p2.y - _p0.y) * scale;
    ctx.fillRect(x, y, ww, hh);
    ctx.strokeRect(x, y, ww, hh);
  }

  // Bodies and their paths, then every layer of each character: the physics
  // capsule, the rendered root, the NavMesh agent, the skeleton's hips and
  // feet (ground contact), the seat and workstation anchors, the facing and
  // the velocity physics actually resolved.
  const _wv = new THREE.Vector3();
  for (const ch of snap.chars) {
    const rt = runtime.byId.get(ch.id) || null;
    if (ch.corners && ch.corners.length > 1) {
      ctx.strokeStyle = ch.isPlayer ? 'rgba(255, 255, 255, 0.8)' : 'rgba(110, 210, 255, 0.85)';
      ctx.beginPath();
      let started = false;
      for (const p of ch.corners) {
        if (!projectPoint(p.x, 0.05, p.z, _p0)) { started = false; continue; }
        if (!started) { ctx.moveTo(_p0.x * scale, _p0.y * scale); started = true; }
        else ctx.lineTo(_p0.x * scale, _p0.y * scale);
      }
      ctx.stroke();
    }
    if (ch.goal) {
      if (projectPoint(ch.goal.x, 0.05, ch.goal.z, _p0)) {
        ctx.strokeStyle = ch.isPlayer ? '#ffffff' : '#ffd479';
        ctx.beginPath(); ctx.arc(_p0.x * scale, _p0.y * scale, 4 * scale, 0, Math.PI * 2); ctx.stroke();
      }
    }
    // Physics capsule: the kinematic body and its collider, base to head.
    const radius = rt ? rt.radius : 0.29;
    const height = rt ? rt.height : 1.78;
    const capBase = ch.capY !== null ? ch.capY : 0;
    if (projectPoint(ch.x, capBase, ch.z, _p0) && projectPoint(ch.x, capBase + height, ch.z, _p1)) {
      ctx.strokeStyle = 'rgba(96, 214, 255, 0.9)';
      ctx.beginPath(); ctx.moveTo(_p0.x, _p0.y); ctx.lineTo(_p1.x, _p1.y); ctx.stroke();
      let rx = 8 * scale;
      if (projectPoint(ch.x + radius, capBase, ch.z, _p2)) rx = Math.abs(_p2.x - _p0.x);
      ctx.beginPath(); ctx.ellipse(_p0.x, _p0.y, rx, rx * 0.4, 0, 0, Math.PI * 2); ctx.stroke();
    }
    // Ground contact: the soles the skeleton actually has, coloured by height.
    if (rt && rt.bones) {
      let lowest = Infinity;
      for (const n of ['LeftFoot', 'RightFoot', 'LeftToe_End', 'RightToe_End']) {
        const b = rt.bones[n]; if (!b) continue;
        b.getWorldPosition(_wv);
        if (_wv.y < lowest) lowest = _wv.y;
        if (projectPoint(_wv.x, _wv.y, _wv.z, _p0)) {
          ctx.fillStyle = _wv.y < 0.04 ? '#7dff9b' : '#ffa94d';
          ctx.beginPath(); ctx.arc(_p0.x, _p0.y, 2 * scale, 0, Math.PI * 2); ctx.fill();
        }
      }
      // Skeleton root (the hips bone) against the rendered root.
      const hips = rt.bones.Hips;
      if (hips) {
        hips.getWorldPosition(_wv);
        if (projectPoint(_wv.x, _wv.y, _wv.z, _p0)) {
          ctx.fillStyle = '#5cff8a';
          ctx.beginPath(); ctx.arc(_p0.x, _p0.y, 3 * scale, 0, Math.PI * 2); ctx.fill();
        }
      }
      // Rendered root: where the model was drawn.
      if (projectPoint(ch.x, ch.renderY || 0, ch.z, _p0)) {
        ctx.strokeStyle = 'rgba(255, 96, 210, 0.95)';
        ctx.beginPath();
        ctx.moveTo(_p0.x - 5 * scale, _p0.y); ctx.lineTo(_p0.x + 5 * scale, _p0.y);
        ctx.moveTo(_p0.x, _p0.y - 5 * scale); ctx.lineTo(_p0.x, _p0.y + 5 * scale);
        ctx.stroke();
      }
      // NavMesh agent position.
      if (ch.nav && projectPoint(ch.nav.x, 0.02, ch.nav.z, _p0)) {
        ctx.fillStyle = 'rgba(255, 232, 96, 0.95)';
        ctx.beginPath(); ctx.arc(_p0.x, _p0.y, 2.5 * scale, 0, Math.PI * 2); ctx.fill();
      }
    }
    // Physics velocity: the motion the fixed steps actually resolved.
    if ((ch.pvx || ch.pvz) && projectPoint(ch.x, capBase + 0.1, ch.z, _p0) && projectPoint(ch.x + ch.pvx * 0.3, capBase + 0.1, ch.z + ch.pvz * 0.3, _p1)) {
      ctx.strokeStyle = 'rgba(96, 214, 255, 0.9)';
      ctx.beginPath(); ctx.moveTo(_p0.x, _p0.y); ctx.lineTo(_p1.x, _p1.y); ctx.stroke();
    }
    // Workstation / seat anchor the character is interacting with.
    if (ch.work && projectPoint(ch.work.x, 0.75, ch.work.z, _p0)) {
      const s = 5 * scale;
      ctx.strokeStyle = '#ffffff';
      ctx.strokeRect(_p0.x - s, _p0.y - s, s * 2, s * 2);
    }
    if (projectPoint(ch.x, 0.03, ch.z, _p0)) {
      const cx = _p0.x * scale, cy = _p0.y * scale;
      // radius circle projected as a small ring; the facing line shows the yaw
      const fx = Math.sin(ch.yaw) * 0.55, fz = Math.cos(ch.yaw) * 0.55;
      ctx.strokeStyle = ch.collisions > 0 ? '#ff5c50' : (ch.isPlayer ? '#ffffff' : '#70e0b0');
      ctx.beginPath(); ctx.arc(cx, cy, Math.max(3, 10 * scale), 0, Math.PI * 2); ctx.stroke();
      if (projectPoint(ch.x + fx, 0.03, ch.z + fz, _p1)) {
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(_p1.x * scale, _p1.y * scale); ctx.stroke();
      }
      ctx.font = `${9 * scale}px ui-monospace, Menlo, monospace`;
      ctx.fillStyle = ch.isPlayer ? '#ffffff' : (ch.collisions > 0 ? '#ff9d94' : '#c8f5e1');
      const who = ch.isPlayer ? 'player' : (ch.profile ? ch.profile.profession : ch.role);
      const work = (!ch.isPlayer && ch.profile && runtime && runtime.work) ? runtime.work.visualFor(ch.profile.id) : null;
      const workerState = (!ch.isPlayer && ch.profile && runtime && runtime.work) ? runtime.work.workerState(ch.profile.id) : null;
      ctx.fillText(who + ' · ' + ch.state + ' · ' + ch.anim + (work ? ' · ' + work.label : '') + (workerState && workerState !== 'idle' ? ' · ' + workerState : ''), cx + 12 * scale, cy - 8 * scale);
    }
  }
  // Seat anchors: the registered seat surface, its facing and who holds it.
  for (const s of snap.seats) {
    if (!projectPoint(s.x, s.y, s.z, _p0)) continue;
    const d = 4 * scale;
    ctx.strokeStyle = s.occupiedBy ? '#ffb347' : (s.reservedBy ? '#ffe066' : 'rgba(200, 200, 200, 0.7)');
    ctx.beginPath();
    ctx.moveTo(_p0.x, _p0.y - d); ctx.lineTo(_p0.x + d, _p0.y); ctx.lineTo(_p0.x, _p0.y + d); ctx.lineTo(_p0.x - d, _p0.y);
    ctx.closePath(); ctx.stroke();
    if (projectPoint(s.x + Math.sin(s.ry) * 0.35, s.y, s.z + Math.cos(s.ry) * 0.35, _p1)) {
      ctx.beginPath(); ctx.moveTo(_p0.x, _p0.y); ctx.lineTo(_p1.x, _p1.y); ctx.stroke();
    }
    ctx.font = `${8 * scale}px ui-monospace, Menlo, monospace`;
    ctx.fillStyle = 'rgba(230, 230, 230, 0.85)';
    ctx.fillText('seat ' + s.id + ' ' + s.kind + ' y' + s.y.toFixed(2), _p0.x + 6 * scale, _p0.y + d + 8 * scale);
  }

  if (ui.el.debugStats) {
    const info = runtime.snapshot();
    let seated = 0, working = 0, walking = 0, grounded = 0, lowestFoot = Infinity;
    for (const c of info.chars) {
      if (c.state === 'seated' || c.anim === 'Sit' || c.anim === 'SitIdle' || c.anim === 'SitType') seated++;
      if (c.state === 'atStation') working++;
      if (c.anim === 'Walk') walking++;
      if (c.grounded) grounded++;
    }
    for (const ch of runtime.list) {
      if (!ch.bones) continue;
      for (const n of ['LeftFoot', 'RightFoot', 'LeftToe_End', 'RightToe_End']) {
        const b = ch.bones[n]; if (!b) continue;
        b.getWorldPosition(_wv);
        if (_wv.y < lowestFoot) lowestFoot = _wv.y;
      }
    }
    const lines = [
      'COLLISION & NAV DEBUG',
      'profile ' + (realism ? realism.profile.label : '-') + ' · fps ' + dbg.fps,
      'nav ' + (info.nav.result && info.nav.result.success ? 'OK' : 'FAIL') + ' · cages ' + info.nav.navRects + ' rects · ' + (info.nav.bytes / 1024).toFixed(0) + ' KB' + (info.nav.cached ? ' (stored)' : ' (built ' + info.nav.buildMs + ' ms)'),
      'bodies ' + info.characters + ' (npcs ' + info.npcs + ') · working ' + working + ' · walking ' + walking + ' · seated ' + seated + ' · grounded ' + grounded,
      'lowest foot bone y ' + (isFinite(lowestFoot) ? lowestFoot.toFixed(3) : '-') + ' m · capsule gap ' + PHYS.groundOffset.toFixed(2) + ' m',
      'colliders ' + (info.colliders.length) + ' static · ' + info.recoveries.length + ' recoveries · ' + info.violations.length + ' interaction faults',
      'blue capsule · pink render root · green hips · feet green/amber · yellow nav · white workstation · diamond seat'
    ];
    ui.el.debugStats.textContent = lines.join('\n');
  }
}

/* Adaptive fallback steps the whole profile down one level, so what the user is
   told in the HUD is always what is actually rendering. */
function degradeGraphics() {
  if (dbg.degraded || !realism) return;
  if (!realism.degrade()) { dbg.degraded = true; return; }
  dbg.degraded = true;
  pixelRatio = realism.pixelRatio;
  applyProfileToScene();
  onWindowResize();
  dbg.warnings.push('adaptive quality → ' + realism.profile.id + ' at ' + dbg.fps + ' fps');
  ui.setQuality(profileReport());
  ui.toast('Rendering quality reduced to <b>' + realism.profile.label + '</b> to hold frame rate.', 4200);
}

/* Re-apply everything that depends on the active profile. */
function applyProfileToScene() {
  if (!realism) return;
  const p = realism.profile;
  realism.configureRenderer();
  realism.setupComposer();
  setTextureAnisotropy(Math.min(p.texture.anisotropy, renderer.capabilities.getMaxAnisotropy()));
  if (arch) {
    arch.applyLightBudget();
    realism.applyShadowQuality(arch.lights.sun);
    arch.applyLighting(getIdentity(state.identityId).lighting);
  }
  if (runtime) runtime.applyProfile(p);
}

function profileReport() {
  const p = realism.profile;
  return {
    id: p.id, label: p.label, source: profileInfo.source, reason: profileInfo.reason,
    detail: describeProfile(p), blurb: p.blurb, features: realism.features,
    degraded: realism.degraded, caps: { gpu: caps.gpu, family: caps.gpuFamily, cores: caps.cores, memoryGB: caps.deviceMemory || null, dpr: caps.dpr, webgl: caps.webgl }
  };
}

function setQuality(id, persist = true) {
  if (!realism) return false;
  const next = getProfile(id);
  if (next.id === realism.profile.id) return false;
  realism.profile = next;
  realism.degraded = false; realism.degradeReason = null;
  dbg.degraded = false;
  profileInfo = { id: next.id, source: 'manual', reason: 'chosen in the quality control' };
  applyProfileToScene();
  pixelRatio = realism.pixelRatio;
  onWindowResize();
  if (persist) storeOverride(next.id);
  ui.setQuality(profileReport());
  ui.toast('Quality <b>' + next.label + '</b> — ' + describeProfile(next), 3600);
  return true;
}

function updateDrawerDebugInfo() {
  if (!renderer) return;
  dbg.drawCalls = renderer.info.render.calls;
  dbg.stats = {
    fps: dbg.fps, drawCalls: dbg.drawCalls, triangles: renderer.info.render.triangles,
    npcCount: runtime ? runtime.list.length - (runtime.player ? 1 : 0) : 0, interactions: activeInteractions.length,
    colliders: activeLayout ? activeLayout.colliders.length : 0, charsLoaded: characters ? characters.available : false,
    profile: realism ? realism.profile.id : null, contactDecals: realism ? realism.contact.count : 0,
    engine: runtime && runtime.ready ? { nav: !!(runtime.navResult && runtime.navResult.success), recoveries: runtime.recoveries.length } : null,
    textureMB: +(textureRegistryBytes() / (1024 * 1024)).toFixed(1),
    // Real worker state from the work system (idle/thinking/planning/working/
    // waiting/failed/verifying/completed), only for employees not idle.
    workers: runtime && runtime.work ? runtime.work.workers().reduce((m, w) => { if (w.executionState !== 'idle') m[w.role] = w.executionState; return m; }, {}) : {}
  };
}

/* =========================================================
   DEBUG / TEST API
   ========================================================= */
function instantSwitch(identityId, deptId = 'all') {
  if (!dbg.ready) return false;
  if (dialogue.active) closeNpcDialogue();
  const identity = getIdentity(identityId); const target = deptId || 'all';
  if (state.entered && cam.mode === 'intro') { state.introActive = false; cam.intro = null; ui.el.hud.classList.remove('is-intro'); camera.fov = 42; camera.updateProjectionMatrix(); }
  if (cam.mode === 'tour') exitTour(false);
  if (state.transitioning) forceEndTransition();
  if (ui.isInspectorOpen()) ui.closeInspector(false);
  state.inspecting = false;
  removeActiveLayout();
  applyIdentityVisuals(identity);
  state.identityId = identity.id; state.deptId = target;
  ui.setIdentity(identity, target);
  activeLayout = createLayout(identity, target);
  activeInteractions = activeLayout.interactions;
  teleportPlayer(activeLayout.spawn.x, Math.min(activeLayout.spawn.z, 6.05), 0);
  cam.mode = 'orbit';
  resetOrbit(activeLayout);
  camera.fov = baseFov(); camera.updateProjectionMatrix();
  snapOrbitCamera();
  ui.hideVeil(); ui.setNavBusy(false); ui.el.hud.classList.remove('is-transforming');
  hidePrompt();
  updateDrawerDebugInfo();
  return true;
}

window.ONE_ROOM = {
  get state() { return { identity: state.identityId, dept: state.deptId, entered: state.entered, transitioning: state.transitioning, inspecting: state.inspecting, camMode: cam.mode, ready: dbg.ready, activeDeptId: activeLayout ? activeLayout.deptId : null, activeMode: activeLayout ? activeLayout.mode : null }; },
  get stats() { return dbg.stats || { fps: dbg.fps, npcCount: 0, interactions: 0, colliders: 0, drawCalls: 0, clips: dbg.clips, characters: dbg.characters }; },
  get errors() { return dbg.errors.slice(); },
  get warnings() { return dbg.warnings.slice(); },
  get quality() { return profileReport(); },
  get performance() { return realism ? realism.stats() : null; },
  get exposure() { return realism ? realism.calibrated : null; },
  recalibrate: () => (realism ? realism.calibrateExposure({ targetHigh: 0.84 }) : null),
  get timing() { return { marks: dbg.timing, t0: Math.round(T0) }; },
  get debug() { return { dbg, state, orbit, player: { x: player.x, z: player.z, yaw: player.yaw }, cam }; },
  setQuality: (id) => setQuality(id),
  enter: () => onEnterRoom(),
  setIdentity: (id) => { if (!state.entered) return instantSwitch(id, 'all'); onIdentityClick(id); return true; },
  setDepartment: (deptId) => { if (!state.entered) return instantSwitch(state.identityId, deptId); onDepartmentClick(deptId); return true; },
  switchInstant: instantSwitch,
  teleport: (x, z) => { teleportPlayer(x, z, player.yaw); snapOrbitCamera(); },
  look: (yaw, pitch, dist) => { if (yaw !== undefined) orbit.yaw = yaw; if (pitch !== undefined) orbit.pitch = pitch; if (dist !== undefined) orbit.dist = dist; },
  interactNearest: (maxDist = 12) => {
    let best = null, bd = maxDist;
    for (const it of activeInteractions) { const d = Math.hypot(it.position.x - player.x, it.position.z - player.z); if (d < bd) { bd = d; best = it; } }
    if (best) { openInspection(best); return best.spec.title; } return null;
  },
  engage: () => { if (ui.inspectorSpec) engageInteraction(ui.inspectorSpec); },
  closeInspector: () => ui.closeInspector(true),
  cinematic: () => onCinematicClick(),
  get dialogue() {
    return {
      active: dialogue.active, name: dialogue.name, role: dialogue.role, title: dialogue.title, room: dialogue.room,
      busy: dialogue.busy, voiceOn: dialogue.voiceOn, camMode: cam.mode,
      charId: dialogue.ch ? dialogue.ch.id : null, profileId: dialogue.profile ? dialogue.profile.id : null,
      camera: { x: +camera.position.x.toFixed(2), y: +camera.position.y.toFixed(2), z: +camera.position.z.toFixed(2) },
      npc: dialogue.ch ? { x: +dialogue.ch.x.toFixed(2), z: +dialogue.ch.z.toFixed(2), yaw: +dialogue.ch.yaw.toFixed(2), facing: +(dialogue.ch.wantYaw).toFixed(2), anim: dialogue.ch.anim ? dialogue.ch.anim.current : null } : null
    };
  },
  talkTo: (nameOrId) => {
    const ch = findNpcByKey(nameOrId);
    return ch ? openNpcDialogue(ch) : false;
  },
  endDialogue: () => closeNpcDialogue(),
  npcScreenBounds: (nameOrId) => {
    const ch = findNpcByKey(nameOrId);
    if (!ch || !renderer) return null;
    const box = npcScreenBox(ch, renderer.domElement.getBoundingClientRect());
    if (!box) return null;
    return { x: Math.round((box.x0 + box.x1) / 2), y: Math.round((box.y0 + box.y1) / 2), box: { x0: Math.round(box.x0), y0: Math.round(box.y0), x1: Math.round(box.x1), y1: Math.round(box.y1) } };
  },
  get interactions() { return activeInteractions.map(i => ({ title: i.spec.title, x: +i.position.x.toFixed(2), z: +i.position.z.toFixed(2) })); },
  get charactersInfo() { return runtime ? { available: characters ? characters.available : false, clips: characters ? Object.keys(characters.clips) : [], animationMode: characters ? characters.animationMode : null, cast: characters ? characters.castInfo : null, engineReady: runtime.ready, nav: runtime.navResult, characters: runtime.snapshot().chars } : null; },
  get workforce() { return runtime ? runtime.workforceReport() : null; },
  get roster() { return EMPLOYEES.map(e => ({ id: e.id, name: e.name, profession: e.profession, title: e.title, dept: e.dept, persona: e.persona, personality: e.personality, expertise: e.expertise, goals: e.goals })); },
  inspectEmployee: (nameOrId) => {
    if (!runtime) return null;
    const ch = runtime.list.find(c => c.profile && (c.profile.id === nameOrId || c.profile.name === nameOrId));
    if (!ch) return null;
    return Object.assign(runtime.workforceReport().employees.find(e => e.charId === ch.id) || {}, {
      brain: ch.brain ? ch.brain.summary() : null,
      memories: ch.brain ? ch.brain.memory.slice() : [],
      relationships: ch.brain ? ch.brain.relationshipSnapshot() : []
    });
  },
  get aiEvents() { return runtime && runtime.events ? runtime.events.snapshot() : { open: 0, completed: 0, events: [] }; },
  /* Mission 06 — the team's work: tasks, tools, knowledge and real execution. */
  get work() {
    const ws = runtime && runtime.work ? runtime.work : null;
    if (!ws) return null;
    const now = () => ws.time;
    return {
      snapshot: () => ws.snapshot(),
      tools: () => ws.tools.describe(),
      history: (opts) => ws.activityHistory(opts || {}),
      knowledge: () => ws.tasks.knowledge.snapshot(),
      task: (taskId) => ws.tasks.view(ws.tasks.getTask(taskId)),
      tasks: () => ws.tasks.snapshot().tasks,
      understand: (taskId) => ws.understand(ws.tasks.getTask(taskId), null),
      plan: (taskId, employee) => ws.plan(ws.tasks.getTask(taskId), employee || null),
      createTask: (t) => ws.tasks.createTask(Object.assign({ time: now() }, t || {})),
      assign: (taskId, assignee, by) => ws.tasks.assign(taskId, assignee, by, now()),
      breakdown: (parentId, subtasks, by) => ws.tasks.breakdown(parentId, subtasks, by, now()),
      approve: (taskId, by) => ws.approve(taskId, by),
      run: (taskId, opts) => ws.run(taskId, opts || {}),
      cancel: (taskId, reason) => ws.cancel(taskId, reason),
      recover: (taskId, opts) => ws.recover(taskId, opts || {}),
      submit: (taskId, by, data) => ws.tasks.submit(taskId, by, Object.assign({ time: now() }, data || {})),
      review: (taskId, reviewer, data) => ws.tasks.review(taskId, reviewer, Object.assign({ time: now() }, data || {})),
      complete: (taskId, by) => ws.tasks.complete(taskId, by, { time: now() }),
      escalate: (taskId, by, reason) => ws.escalate(taskId, by, reason),
      requestHelp: (taskId, from, to, note) => ws.requestHelp(taskId, from, to, note),
      answerHelp: (helpId, by) => ws.answerHelp(helpId, by),
      transfer: (taskId, to, by, note) => ws.transfer(taskId, to, by, note),
      callTool: (name, args, ctx) => ws.callTool(name, args || {}, ctx || {}),
      registerTool: (def) => ws.tools.registerToolProvider(def),
      setProvider: (fn) => ws.setProvider(fn),
      /* AI-native brain (NVIDIA): status, connection, prompt execution, retries. */
      connectAi: (opts) => ws.connectAi(opts || {}),
      disconnectAi: () => ws.disconnectAi(),
      detectAi: () => ws.detectAi(),
      askAi: (prompt, opts) => ws.askAi(prompt, opts || {}),
      aiRun: (prompt, opts) => ws.aiRun(prompt, opts || {}),
      aiResume: (runId, opts) => ws.aiResume(runId, opts || {}),
      aiStatus: () => ws.aiStatus(),
      aiRuns: () => ws.aiRuns.map(r => ws.aiWorkforce._summary(r)),
      aiRunRecord: (runId) => ws.aiRunRecord(runId),
      workers: () => ws.workers(),
      workerState: (employee) => ws.workerStateDetail(employee),
      runWorkflow: (opts) => ws.runWorkflow(opts || {}),
      reset: () => ws.reset(),
      visualFor: (employee) => ws.visualFor(employee)
    };
  },
  setPlanner: (fn) => { setPlanner(fn); return true; },
  /* Existing four identities stay the public `identities` list (the 34-layout
     sweeps depend on it); the Startup World rooms are reported separately. */
  get identities() { return IDENTITIES.filter(i => i.id !== 'startupworld').map(i => ({ id: i.id, name: i.name, depts: i.depts.map(d => ({ id: d.id, builder: d.builder, name: d.name })) })); },
  get allIdentities() { return IDENTITIES.map(i => ({ id: i.id, name: i.name, depts: i.depts.map(d => ({ id: d.id, builder: d.builder, name: d.name })) })); },
  /* Mission 07 — the unified Startup World: one shared company brain, six rooms,
     independent specialists, real tasks/dialogues/reports and per-NPC voice. */
  get startup() {
    if (!startupOrg) return null;
    const org = startupOrg;
    return {
      snapshot: () => org.snapshot(),
      rooms: () => org.roomsSnapshot(),
      staff: () => org.staffSnapshot(),
      chat: (role, text) => org.chat(role, text),
      ask: (role, text) => org.chat(role, text),
      assign: (role, title, brief, opts) => org.assignTask(role, (title && typeof title === 'object') ? title : { title, brief: brief === undefined ? title : brief }, opts || {}),
      runProductDecision: (idea, opts) => org.runProductDecision(idea, opts || {}),
      runLiveScenario: (opts) => org.runLiveScenario(null, opts || {}),
      scenarios: () => org.scenariosList(),
      resumeWorkflow: (opts) => org.resumeWorkflow(opts || {}),
      transferTask: (taskId, to, by, note) => org.transferTask(taskId, to, by || 'project-manager', note || ''),
      dialogue: (from, to, topic, opts) => org.dialogue(from, to, topic, opts || {}),
      companyReport: (opts) => org.companyReport(opts || {}),
      contextFor: (role) => org.contextFor(role),
      allowedSections: (role) => org.allowedSections(role),
      memoryOf: (role) => org.memSummary(role),
      chatHistory: (role) => org.chatHistory(role),
      conversationsFor: (role) => org.conversationsFor(role),
      aiStatus: () => org.aiStatus(),
      connectAi: (apiKey) => org.connectAI(apiKey),
      initAI: () => org.initAI(),
      speak: (role, text) => org.speak(role, text),
      cancelSpeech: () => org.cancelSpeech(),
      voice: () => org.voiceCaps(),
      live: () => org.liveStaff(),
      reset: () => org.reset(),
      openHQ: () => { if (startupUI) startupUI.openPanel(); return !!(startupUI && startupUI.panelOpen); },
      closeHQ: () => { if (startupUI) startupUI.closePanel(); return true; },
      setTab: (tab) => { if (startupUI) startupUI.setTab(tab); return !!(startupUI && startupUI.tab === tab); },
      selectRole: (role) => { if (startupUI) startupUI.selectRole(role); return !!(startupUI && startupUI.selectedRole === role); },
      ui: () => ({ mounted: !!startupUI, open: !!(startupUI && startupUI.panelOpen), tab: startupUI ? startupUI.tab : null, selectedRole: startupUI ? startupUI.selectedRole : null, ttsOn: !!(startupUI && startupUI.ttsOn) })
    };
  },
  get runtime() { return runtime; },
  get snapshot() { return runtime ? runtime.snapshot() : null; },
  get navInfo() { return runtime ? runtime.snapshot().nav : null; },
  simulate: (seconds, opts) => (runtime ? runtime.simulate(seconds, opts) : null),
  settle: (seconds) => (runtime ? runtime.settle(seconds) : null),
  restage: () => (runtime ? runtime.restage() : null),
  toggleDebug: () => toggleDebug(),
  setDebug: (on) => { dbg.debugOverlay = !!on; ui.setDebug(dbg.debugOverlay); return dbg.debugOverlay; },
  addDynamicObstacle: (x, z, hw, hd, h, opts) => (runtime && runtime.ready ? !!runtime.addDynamicObstacle(x, z, hw, hd, h, opts) : false),
  setObstacleVelocity: (obstacleOrVx, vx, vz) => {
    if (!runtime || !runtime.obstacles.length) return false;
    let entry = runtime.obstacles[runtime.obstacles.length - 1], v1 = obstacleOrVx, v2 = vx;
    if (obstacleOrVx && typeof obstacleOrVx === 'object') { entry = obstacleOrVx; v1 = vx; v2 = vz; }
    runtime.setObstacleVelocity(entry, v1, v2);
    return true;
  },
  placeObstacle: (x, z, ry = 0) => { if (!runtime || !runtime.obstacles.length) return false; runtime.placeObstacle(runtime.obstacles[runtime.obstacles.length - 1], x, z, ry); return true; },
  removeDynamicObstacle: () => { if (!runtime || !runtime.obstacles.length) return false; runtime.removeDynamicObstacle(runtime.obstacles[runtime.obstacles.length - 1]); return true; },
  seatKind: (kind) => (runtime ? runtime.seatKind(kind) : null),
  addDynamicBox: (x, z, hw, hh, hd, ry = 0) => {
    if (!runtime || !runtime.ready) return null;
    const e = runtime.physics.addDynamicBox(x, z, hw, hh, hd, ry);
    return e ? { x, z, hw, hh, hd, ry } : null;
  },
  get screenManager() { return screenManager; },
  get renderer() { return renderer; },
  get scene() { return scene; },
  get camera() { return camera; },
  get characters() { return characters; },
  get realism() { return realism; },
  get layouts() { return { identity: state.identityId, dept: state.deptId, mode: activeLayout ? activeLayout.mode : null, screens: activeLayout ? activeLayout.screens.length : 0 }; }
};
