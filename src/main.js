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
import { probeCapabilities, decideProfile, getProfile, describeProfile, storeOverride } from './quality.js';
import { RealismEngine } from './realism.js';
import { StartupOrg } from './startup/org.js';
import { StartupWorldUI } from './startup/ui.js';
import { AutonomousOS } from './startup/os/engine.js';
import { OSCommandCenterUI } from './startup/os/ui.js';
import { STARTUP_STAFF_MAP } from './startup/roster.js';
import { STARTUP_WORLD_ROOMS } from './startup/data.js';
import { NpcDialoguePanel } from './dialogue.js';
import { applyPolyHavenPbr, pbrReport } from './pbr.js';
import { preloadFurnitureModels, furnitureModelReport } from './app/furniture-models.js';
import { ASSET_MANIFEST, validateAssetManifest, hashLocalAssets, manifestSummary } from './qa/asset-manifest.js';
import { attachSpeechTimeline, clearSpeechTimeline } from './character/face-rig.js';
import { roomAudio } from './audio.js';
import { validateBuildingSpec, STARTUP_ROOMS } from './startup/building.js';
import { runDayMatrix, simulateWorkday } from './startup/day.js';
import { runCharacterValidation, CHARACTER_CHECKS } from './character/validation.js';
import { evaluatePerfBudget, scalabilityProfiles, PERF_BUDGETS } from './character/perf-budget.js';
import { roomOutputs } from './startup/outputs.js';
import { SyncClient } from './sync.js';
import { PeoplePanel } from './people.js';
import { BoardPanel } from './board-panel.js';
import { ReviewDesk } from './qa/review-desk.js';
import { applyStoredSkills } from './character/skills.js';
import { loadPresets, savePresets, makePreset, encodeRoomHash, decodeRoomHash } from './presets.js';
import { QA_ROOM_VIEWS, qaFrames } from './qa/room-views.js';
import { MOTION_SCENARIOS } from './qa/motion-scenarios.js';
import { QUERY, QUALITY_OVERRIDE, STILL_MODE, MOVE_CODES, clamp, easeInOutCubic, easeOutCubic, easeInCubic, nextFrame } from './app/util.js';
import { liveBoardRoomName, liveClockString, npcStatusLabel } from './app/labels.js';
import { createPeople } from './app/people.js';
import { createDialogueCameraHelpers } from './app/dialogue-camera.js';

/* Skills the visitor added in the People panel are stored per profile id and
   merged into the authored profiles before any layout, brain or prompt reads
   them. */
applyStoredSkills(EMPLOYEES);
applyStoredSkills(Object.values(STARTUP_STAFF_MAP));

function baseFov() {
  // Portrait phones get a wider vertical field of view so a 42° horizontal
  // editorial frame is not cropped into a close-up of two shoulders.
  const a = camera && camera.aspect ? camera.aspect : 1.6;
  return a < 0.85 ? 50 : 42;
}

const dbg = { fps: 0, frameCount: 0, acc: 0, lastTs: 0, errors: [], warnings: [], ready: false, clips: [], characters: null, drawCalls: 0, timing: {}, debugOverlay: false, engine: null, bench: null, benchResult: null };
let lastValidation = null;
let lastPerfSweep = [];
window.addEventListener('error', (ev) => { dbg.errors.push(String(ev.message || ev.error || 'error')); });
window.addEventListener('unhandledrejection', (ev) => { dbg.errors.push(String(ev.reason || 'rejection')); });
/* Named load marks so boot cost is measurable instead of guessed. */
const T0 = (typeof performance !== 'undefined' ? performance.now() : 0);
function mark(name) { dbg.timing[name] = Math.round((typeof performance !== 'undefined' ? performance.now() : 0) - T0); }

let renderer, scene, camera, realism, caps, profileInfo;
let mats, K, arch, screenManager, characters, runtime;
let startupOrg = null, startupUI = null, startupOS = null, osUI = null, dialogueUI = null, peopleUI = null, portraitStudio = null, boardUI = null, reviewDesk = null;
let activeLayout = null, activeInteractions = [], promptTarget = null, promptId = null;
let pixelRatio = 1;
let loopStarted = false;
let transitionSerial = 0;

const state = {
  identityId: 'startup', deptId: 'all', entered: false, transitioning: false, inspecting: false,
  introActive: false, tour: false, helpOpen: false, ready: false
};
const orbit = { yaw: 0.55, pitch: 0.24, dist: 5.6 };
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
  voiceOn: true, busy: false, wasTalking: false, genericUtt: null, speechTimer: null, prevView: null
};
let activeRoomFocus = null;
let syncClient = null;
/* Scene state shared by the time slider, guided tour, presets and share links. */
const TIME_KEY = 'oneRoom.time.v1';
const timeByScene = (() => {
  try {
    const raw = JSON.parse(localStorage.getItem(TIME_KEY) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch (e) { return {}; }
})();
let pendingSharedState = decodeRoomHash(typeof location !== 'undefined' ? location.hash : '');
let presetList = loadPresets();
let accentTimer = 7;
let timeGuardTimer = null;
const tourState = {
  active: false, index: 0, t: 0, stops: null, stopDuration: 6, switching: false,
  targetPos: new THREE.Vector3(), targetLook: new THREE.Vector3(), targetFov: 44
};
const _dlgTop = new THREE.Vector3(), _dlgBot = new THREE.Vector3(), _dlgPos = new THREE.Vector3(), _dlgLook = new THREE.Vector3();
const _dlgPerp = new THREE.Vector3(), _dlgProj = new THREE.Vector3(), _dlgFwd = new THREE.Vector3();

const people = createPeople({
  getRuntime: () => runtime,
  getState: () => state,
  getActiveLayout: () => activeLayout,
  getCharacters: () => characters,
  getStartupOrg: () => startupOrg,
  getPortraitStudio: () => portraitStudio,
  setPortraitStudio: (p) => { portraitStudio = p; }
});
const { npcRoomLabel, npcCharacterByProfile, cachedNpcPhoto, renderNpcPhoto, renderNpcLiveFrame, npcPeopleList, addNpcSkill, removeNpcSkill } = people;
const {
  dialoguePointBlocked: _dialoguePointBlocked,
  dialogueSegmentBlocked: _dialogueSegmentBlocked,
  prefersReducedMotion: _prefersReducedMotion
} = createDialogueCameraHelpers({ getActiveLayout: () => activeLayout });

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
  onHelpOpen: () => { state.helpOpen = true; if (cam.mode === 'screen' || (boardUI && boardUI.isOpen())) closeBoardFocus(); },
  onHelpClose: () => { state.helpOpen = false; },
  onDebug: () => { toggleDebug(); },
  onTimeChange: (hour) => setRoomTime(hour),
  onBulletTime: () => { toggleBulletTime(); },
  onEyeAdapt: () => { toggleEyeAdaptation(); },
  onVolume: (v) => { roomAudio.setVolume(v); ui.setAudioUI(roomAudio.snapshot()); },
  onMuteToggle: () => { roomAudio.setMuted(!roomAudio.muted); ui.setAudioUI(roomAudio.snapshot()); },
  onPresetSave: (name) => { saveRoomPreset(name); },
  onPresetLoad: (id) => { loadRoomPreset(id); },
  onPresetRename: (id) => {
    const p = presetList.find((x) => x.id === id); if (!p) return;
    const name = window.prompt('Rename preset', p.name);
    if (name != null) { p.name = String(name).trim().slice(0, 40) || p.name; savePresets(presetList); ui.setPresetList(presetList); }
  },
  onPresetDelete: (id) => { presetList = presetList.filter((x) => x.id !== id); savePresets(presetList); ui.setPresetList(presetList); },
  onShare: () => { shareRoomLink(); },
  onTour: () => { if (cam.mode === 'tour') exitTour(false); else startGuidedTour(0); },
  onTourPrev: () => tourGo(-1),
  onTourNext: () => tourGo(1),
  onTourExit: () => exitTour(true),
  onReviewDesk: () => { if (reviewDesk) reviewDesk.open(); },
  onCharacterLab: () => { openCharacterLab(); },
  onValidation: () => { runValidationFromUi(); }
});
ui.setupIdentityNav(IDENTITIES);
ui.setIdentity(getIdentity('startup'), 'all');
dialogueUI = new NpcDialoguePanel({
  onClose: closeNpcDialogue,
  onSend: (text) => sendDialogueMessage(text),
  onToggleVoice: (on) => setDialogueVoice(on)
});
peopleUI = new PeoplePanel({
  getNpcs: () => npcPeopleList(),
  getCachedPhoto: (profileId) => cachedNpcPhoto(profileId),
  renderPhoto: (profileId) => renderNpcPhoto(profileId),
  onAddSkill: (profileId, skill) => addNpcSkill(profileId, skill),
  onRemoveSkill: (profileId, skill) => removeNpcSkill(profileId, skill),
  onOpen: () => { try { keys.clear(); } catch (e) { /* noop */ } if (cam.mode === 'screen' || (boardUI && boardUI.isOpen())) closeBoardFocus(); }
});
boardUI = new BoardPanel({
  onClose: () => closeBoardFocus(),
  onCheck: (item) => {
    _liveBaseAt = 0;
    const data = boardProcessData(item, { log: true });
    try { screenManager.redraw(item.id); } catch (e) { /* noop */ }
    return data;
  },
  onNext: (item) => {
    try { screenManager.cycle(item.id); } catch (e) { /* noop */ }
    return boardProcessData(item, { log: false });
  },
  getData: (item) => boardProcessData(item, { log: false })
});
reviewDesk = new ReviewDesk({
  getCast: () => npcPeopleList().map((p) => ({
    id: p.id, name: p.name, job: p.job, profession: p.profession, room: p.room,
    model: p.model || (p.persona && p.persona.model) || null
  })),
  getCachedPhoto: (profileId) => cachedNpcPhoto(profileId),
  renderPhoto: (profileId) => renderNpcPhoto(profileId),
  renderLive: (profileId) => renderNpcLiveFrame(profileId),
  onOpen: () => { try { keys.clear(); } catch (e) { /* noop */ } if (cam.mode === 'screen' || (boardUI && boardUI.isOpen())) closeBoardFocus(); }
});
ui.setLoading(0.02, 'Preparing the room');

/* =========================================================
   BOOT
   ========================================================= */
init().catch((err) => { console.error(err); handleFatal(err); });

async function init() {
  const canvas = document.getElementById('scene');
  // three r163+ renders WebGL 2 only; fail with a readable message instead of a bare context error.
  let hasWebGL2 = false;
  try { hasWebGL2 = !!document.createElement('canvas').getContext('webgl2'); } catch (e) { hasWebGL2 = false; }
  if (!hasWebGL2) throw new Error('ONE ROOM needs WebGL 2. This browser or device exposes only WebGL 1; update the browser/OS or enable WebGL 2.');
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
  // QA 02B/03A: load the CC0 Poly Haven PBR sets from the official files API in
  // the background. The procedural materials are complete and stay in use until
  // (and unless) a set arrives; any failure is recorded in pbrReport().
  const pbrMax = profile.texture.scale >= 1 ? 1024 : 512;
  applyPolyHavenPbr(mats, { maxSize: pbrMax }).then((res) => {
    if (res && res.loaded && res.loaded.length && realism) realism.notes.push('Poly Haven PBR: ' + res.loaded.map((x) => x.id).join(', '));
    // New floor/surface maps can change the frame's highlight budget; guard the
    // exposure again if the visitor is already standing in the room.
    guardExposure();
  }).catch(() => null);
  ui.setLoading(0.16, 'Raising the architecture');
  await nextFrame();

  arch = buildArchitecture(scene, mats, renderer, { profile, realism });
  mark('architecture');
  // Static architecture boxes never change: collect them once.
  archCameraBoxes.length = 0;
  scene.updateMatrixWorld(true);
  const archSkip = new Set();
  if (arch && arch.sky) archSkip.add(arch.sky);
  if (arch && arch.cityGroup) archSkip.add(arch.cityGroup);
  collectCameraBoxes(arch && arch.group, archCameraBoxes, archSkip);
  rebuildCameraOccluders(null);
  ui.setLoading(0.23, 'Lighting the sky');
  await nextFrame();
  await loadEnvironment();
  mark('environment');
  ui.setLoading(0.33, 'Framing the quiet details');
  await nextFrame();

  screenManager = new ScreenManager();
  screenManager.setLiveProvider((spec) => liveBoardProvider(spec));
  K = createFurnitureKit(mats, screenManager);
  realism.setupComposer();

  // characters
  characters = new CharacterSystem(scene, renderer, { profile });
  ui.setLoading(0.36, 'Loading the team and motion clips');
  await nextFrame();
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

  // Ticket da04aa75: the scanned CC0 Product desk loads before the first
  // layout so the kit can build it synchronously; a missing or broken model
  // leaves the procedural desk in place (see ONE_ROOM.furnitureModels).
  try {
    await preloadFurnitureModels({ timeoutMs: 6000 });
  } catch (err) {
    console.warn('[ONE ROOM] Scanned furniture unavailable, keeping procedural desks.', err);
  }

  const identity = getIdentity('startup');
  applyIdentityVisuals(identity);
  ui.setLoading(0.92, 'Furnishing ten worlds');
  await nextFrame();

  activateInitialLayout(identity, 'all');
  mark('layout');
  state.identityId = identity.id; state.deptId = 'all';
  ui.setIdentity(identity, 'all');
  ui.setTimeUI(arch ? arch.timeHour : 12);
  ui.setAudioUI(roomAudio.snapshot());
  ui.setPresetList(presetList);
  state.ready = true; dbg.ready = true;

  // Mission 07 — Startup World organisation brain and its in-room HQ surface.
  // It shares the runtime's TaskSystem, InteractionBus, NpcBrain profiles and
  // WorkSystem activity hooks; it does not replace any existing ONE ROOM HUD.
  try {
    if (runtime && runtime.work) {
      startupOrg = new StartupOrg(runtime, {
        onBlueprintApplied: (bp, meta) => {
          // A live AIGAMERIA analysis finished after the room was built: rebuild
          // the Startup World layout with the new rooms/roles/staff if visible.
          if (!dbg.ready || !state.entered || state.transitioning) return;
          if (state.identityId === 'startupworld') {
            try { instantSwitch('startupworld', 'all'); } catch (e) { /* layout stays usable */ }
            if (startupUI) { try { startupUI.render(); } catch (e2) { /* noop */ } }
          }
          dbg.warnings.push('startup blueprint applied: ' + (bp && bp.rooms ? bp.rooms.length : 0) + ' rooms, ' + (bp && bp.staff ? bp.staff.length : 0) + ' staff (' + ((meta && meta.source) || 'api') + ')');
        }
      });
      startupUI = new StartupWorldUI(startupOrg, {
        autoOpen: !STILL_MODE, showPill: !STILL_MODE,
        getState: () => ({ entered: state.entered, identity: state.identityId, dept: state.deptId, transitioning: state.transitioning, ready: dbg.ready }),
        onSwitchRoom: (roomId) => {
          // 04B: switching rooms in Startup World only moves the camera and the
          // interaction bounds of the existing layout; it never reloads the
          // world, duplicates objects or adds generic NPCs. Custom rooms from
          // the API blueprint fall back to the validated instant switch.
          if (state.identityId === 'startupworld' && activeLayout && activeLayout.identityId === 'startupworld') {
            if (focusStartupRoom(roomId || 'all')) return true;
            instantSwitch('startupworld', roomId || 'all'); return true;
          }
          instantSwitch('startupworld', roomId || 'all'); return true;
        }
      });
    }
  } catch (err) {
    console.warn('[ONE ROOM] Startup World unavailable.', err);
    dbg.warnings.push('startup world: ' + String(err && err.message ? err.message : err));
  }

  // Autonomous Startup OS — the Global Startup Command Center on top of the
  // existing Startup World. Company lifecycle, shared task orchestration,
  // Thinking Room, business plan, deterministic finance, approvals, memory and
  // Petros AI chat. It never auto-opens and never calls the network at boot;
  // the Petros gateway is checked lazily when the founder opens the panel.
  try {
    if (startupOrg && runtime && runtime.work) {
      startupOS = new AutonomousOS({ org: startupOrg, runtime, storage: typeof localStorage !== 'undefined' ? localStorage : null });
      osUI = new OSCommandCenterUI(startupOS, {
        showPill: !STILL_MODE,
        getState: () => ({ entered: state.entered, identity: state.identityId, dept: state.deptId, transitioning: state.transitioning, ready: dbg.ready })
      });
    }
  } catch (err) {
    console.warn('[ONE ROOM] Autonomous OS unavailable.', err);
    dbg.warnings.push('autonomous os: ' + String(err && err.message ? err.message : err));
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
  guardExposure();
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
    // Each identity remembers its own time-of-day setting.
    const th = Number.isFinite(+timeByScene[identity.id]) ? +timeByScene[identity.id] : 12;
    arch.applyTimeOfDay(th);
    if (ui && ui.setTimeUI) ui.setTimeUI(th);
    // The indirect probe follows the identity: each room reflects its own
    // palette and its own window wall instead of a shared stock environment.
    if (realism) realism.buildInteriorProbe(identity.lighting, identity.arch, { windowGain: identity.arch === 'techlab' ? 1.15 : 1 });
  }
  try { roomAudio.setScene(identity.id, identity.id === 'startupworld' ? (state.deptId || 'all') : 'all'); } catch (e) { /* audio optional */ }
  if (characters && characters.available && runtime && runtime.player) characters.setIdentityPalette(runtime.player, identity);
}

/* Highlight-only exposure guard for a settled interior camera. It closes the
   aperture when the bright end of the frame clips (gain <= 1) and never opens
   it up, so an authored identity exposure stays the ceiling of the grade. */
function guardExposure() {
  if (!realism || !state.entered || state.introActive || state.transitioning) return null;
  return realism.calibrateExposure({ targetHigh: 0.88, maxGain: 1 });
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
      identity, colliders: built.colliders, seats: built.seats || [], workstations: built.workstations || [], characters: built.characters,
      spawn: built.spawn, parent: scene, maxNpc, castLimit
    });
    if (engineStats && engineStats.nav && !engineStats.nav.success) dbg.warnings.push('navmesh build failed: ' + engineStats.nav.error);
  }
  const npcRoot = runtime && runtime.npcRoot ? runtime.npcRoot : new THREE.Group();
  furnRoot.updateMatrixWorld(true);
  // Per-piece camera boxes must be taken before the static merge collapses the
  // layout into a few room-sized batches (a merged batch's box hides nothing).
  rebuildCameraOccluders(furnRoot);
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

/* gltfpack (KHR_mesh_quantization) stores vertex data in integer arrays
   (often interleaved through meshopt compression) scaled by a node transform.
   BufferGeometry.applyMatrix4 writes the transformed floats back into the same
   array, so integer arrays would be truncated; convert every integer or
   interleaved attribute to a plain Float32 attribute before merging
   (ticket da04aa75). */
function toFloatGeometry(geo) {
  for (const name of Object.keys(geo.attributes)) {
    const attr = geo.attributes[name];
    if (!attr) continue;
    const src = attr.array;
    if (!attr.isInterleavedBufferAttribute && src instanceof Float32Array && !attr.normalized) continue;
    const itemSize = attr.itemSize, count = attr.count;
    const raw = attr.isInterleavedBufferAttribute ? attr.data.array : src;
    let scale = 1;
    if (attr.normalized) {
      if (raw instanceof Int8Array) scale = 1 / 127;
      else if (raw instanceof Uint8Array) scale = 1 / 255;
      else if (raw instanceof Int16Array) scale = 1 / 32767;
      else if (raw instanceof Uint16Array) scale = 1 / 65535;
    }
    const out = new Float32Array(count * itemSize);
    for (let i = 0; i < count; i++) {
      const o = i * itemSize;
      if (attr.isInterleavedBufferAttribute) {
        out[o] = attr.getX(i) * scale;
        if (itemSize > 1) out[o + 1] = attr.getY(i) * scale;
        if (itemSize > 2) out[o + 2] = attr.getZ(i) * scale;
        if (itemSize > 3) out[o + 3] = attr.getW(i) * scale;
      } else {
        for (let k = 0; k < itemSize; k++) out[o + k] = src[o + k] * scale;
      }
    }
    if (scale !== 1) for (let i = 0; i < out.length; i++) out[i] = Math.max(-1, out[i]);
    geo.setAttribute(name, new THREE.BufferAttribute(out, itemSize, false));
  }
  return geo;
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
      const g = toFloatGeometry(m.geometry.clone());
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

function openCharacterLab() {
  // Ticket a0e06a5d: the Character Lab is a separate QA page (not imported by
  // the product); open it beside the room when the host allows, else navigate.
  try {
    const w = window.open('character-lab.html', '_blank', 'noopener');
    if (!w) window.location.href = 'character-lab.html';
  } catch (e) { try { window.location.href = 'character-lab.html'; } catch (e2) { /* noop */ } }
  return true;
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
  cameraBoxes.length = 0;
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
  // Startup World overview: a raised over-the-shoulder view kept inside the
  // open room front so dropped ceilings and dividers never block the corridor.
  const startupAll = !v && state.identityId === 'startupworld' && state.deptId === 'all' && !activeRoomFocus;
  orbit.yaw = v ? v.yaw : (startupAll ? 1.38 : 0.55);
  orbit.pitch = v ? v.pitch : (startupAll ? 0.3 : 0.24);
  orbit.dist = v ? v.dist : (startupAll ? 4.4 : 5.6);
}
/* Editorial three-quarter look: inside a focused Startup World room the camera
   aims at the room's focal centre, otherwise slightly ahead of the visitor. */
function orbitLookTarget(out) {
  if (activeRoomFocus && QA_ROOM_VIEWS[activeRoomFocus]) {
    const v = QA_ROOM_VIEWS[activeRoomFocus];
    return out.set(v.center.x, 1.18, v.center.z);
  }
  const anchor = cameraPlayerAnchor();
  return out.set(anchor.x, 1.34, anchor.z - 0.45);
}
function snapOrbitCamera() {
  resetOrbit(activeLayout);
  orbitLookTarget(camLook);
  // Same clearance rule as live orbit: a wall/column between the look target
  // and camera pulls the shot forward (or swings it clear) instead of hiding
  // the subject.
  const safe = orbitShotFor(camLook);
  camera.position.set(safe.x, safe.y, safe.z);
  camera.fov = baseFov(); camera.updateProjectionMatrix();
  camera.lookAt(camLook);
}

/* =========================================================
   ENTER & INTRO
   ========================================================= */
function onEnterRoom() {
  if (!dbg.ready || state.entered) return;
  state.entered = true;
  // 11C: audio starts only after Enter; before entering the room stays silent.
  try {
    roomAudio.start();
    roomAudio.setScene(state.identityId, state.identityId === 'startupworld' ? (state.deptId || 'all') : 'all');
    ui.setAudioUI(roomAudio.snapshot());
  } catch (e) { /* audio optional */ }
  // One-time AIGAMERIA startup analysis at the first entry. A saved blueprint
  // (localStorage or the server JSON file) is reused; no second API call.
  if (startupOrg) { try { Promise.resolve(startupOrg.ensureBlueprint()).catch(() => null); } catch (e) { /* blueprint is optional */ } }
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
  camera.fov = baseFov(); camera.updateProjectionMatrix();
  resetOrbit(activeLayout);
  camLook.set(player.x, 1.3, player.z);
  // Show the title card for the space just entered, then let it fade.
  try {
    const idn = getIdentity(state.identityId);
    ui.setChapter(idn, state.deptId === 'all' ? null : idn.depts.find((d) => d.id === state.deptId));
  } catch (e) { /* chapter card is optional */ }
  dbg.enteredAt = performance.now() / 1000;
  guardExposure();
  if (pendingSharedState) {
    const ps = pendingSharedState; pendingSharedState = null;
    try { if (applyRoomState(ps)) ui.toast('Shared room restored from the link.', 2800); } catch (e) { /* stay in the default room */ }
  }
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
  if (boardUI && boardUI.isOpen()) closeBoardFocus();
  if (cam.mode === 'screen') closeBoardFocus();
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
  guardExposure();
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
   GUIDED CINEMATIC TOUR (90 seconds, 15 stops)
   ========================================================= */
function buildTourStops() {
  if (tourState.stops) return tourState.stops;
  const stops = [];
  const identities = IDENTITIES.filter((i) => i.id !== 'startupworld');
  for (const idn of identities) {
    stops.push({
      identityId: idn.id, deptId: 'all',
      kicker: idn.chapterKicker,
      title: idn.allTitle,
      sub: idn.allSub,
      cam: { pos: [0, 3.35, 7.0], look: [0, 1.35, -1.2], fov: 44 }
    });
  }
  const startup = getIdentity('startup');
  for (const d of startup.depts) {
    stops.push({
      identityId: 'startup', deptId: d.id,
      kicker: 'STARTUP OFFICE · ' + d.num,
      title: d.name,
      sub: d.tagline,
      cam: { pos: [0, 2.35, 5.9], look: [0, 1.25, 0], fov: 44 }
    });
  }
  stops.push({
    identityId: 'startupworld', deptId: 'all',
    kicker: 'UNIFIED STARTUP WORLD',
    title: 'The Whole Startup World',
    sub: 'Six rooms, one shared company brain, one autonomous team and a living digital twin of the company.',
    cam: { pos: [4.13, 2.66, 0.95], look: [0, 1.34, -0.3], fov: 50 }
  });
  tourState.stops = stops;
  return stops;
}
function applyTourStop(index, instant = false) {
  const stops = buildTourStops();
  if (!stops.length) return;
  tourState.index = ((index % stops.length) + stops.length) % stops.length;
  tourState.t = 0;
  const stop = stops[tourState.index];
  const prevPos = camera.position.clone(), prevLook = camLook.clone(), prevFov = camera.fov;
  if (state.identityId !== stop.identityId || state.deptId !== stop.deptId) {
    tourState.switching = true;
    try { instantSwitch(stop.identityId, stop.deptId); } catch (e) { /* keep current layout */ }
    tourState.switching = false;
  }
  cam.mode = 'tour'; state.tour = true; tourState.active = true;
  tourState.targetPos.set(stop.cam.pos[0], stop.cam.pos[1], stop.cam.pos[2]);
  tourState.targetLook.set(stop.cam.look[0], stop.cam.look[1], stop.cam.look[2]);
  tourState.targetFov = stop.cam.fov || 44;
  if (instant) {
    camera.position.copy(tourState.targetPos);
    camLook.copy(tourState.targetLook);
    camera.lookAt(camLook);
    camera.fov = tourState.targetFov; camera.updateProjectionMatrix();
  } else {
    // Keep the outgoing shot as the dolly start so stop changes ease across.
    camera.position.copy(prevPos);
    camLook.copy(prevLook);
    camera.lookAt(camLook);
    camera.fov = prevFov; camera.updateProjectionMatrix();
  }
  ui.setTourOpen(true);
  ui.setTourStop(stop, tourState.index, stops.length);
}
function startGuidedTour(index = 0) {
  if (!state.entered || state.transitioning || state.introActive) return false;
  if (dialogue.active) closeNpcDialogue();
  if (ui.isInspectorOpen()) ui.closeInspector(true);
  hidePrompt(); keys.clear(); player.vx = 0; player.vz = 0;
  buildTourStops();
  applyTourStop(index, true);
  try { roomAudio.door(0); } catch (e) { /* noop */ }
  return true;
}
function tourGo(delta) {
  if (!tourState.active) return false;
  applyTourStop(tourState.index + delta, true);
  return true;
}
function onCinematicClick() {
  if (!state.entered || state.transitioning || state.introActive) return;
  if (cam.mode === 'tour') { exitTour(); return; }
  if (cam.mode !== 'orbit') return;
  startGuidedTour(0);
}
function exitTour(showToast = false) {
  if (cam.mode !== 'tour' && !tourState.active) return;
  tourState.active = false;
  cam.mode = 'orbit'; state.tour = false;
  ui.setTourOpen(false);
  if (activeLayout) { resetOrbit(activeLayout); snapOrbitCamera(); }
  else camLook.set(player.x, 1.34, player.z);
  if (showToast) ui.toast('Back with your character.', 1800);
}
function updateTour(dt) {
  if (!tourState.active || !tourState.stops) return;
  tourState.t += dt;
  const k = 1 - Math.exp(-3.4 * Math.min(dt, 0.08));
  camera.position.lerp(tourState.targetPos, k);
  camLook.lerp(tourState.targetLook, k);
  camera.lookAt(camLook);
  const f = tourState.targetFov || 44;
  if (Math.abs(camera.fov - f) > 0.02) { camera.fov += (f - camera.fov) * k; camera.updateProjectionMatrix(); }
  if (tourState.t >= tourState.stopDuration) {
    if (tourState.index >= tourState.stops.length - 1) {
      exitTour(false);
      ui.toast('Guided tour complete — you are back in control.', 3600);
    } else {
      applyTourStop(tourState.index + 1, false);
    }
  }
}

/* =========================================================
   BULLET TIME & EYE ADAPTATION (AAA NPC pass)
   ========================================================= */
const BULLET_TIME_SCALE = 0.3;
let bulletTimeOn = false;
function setBulletTime(on) {
  if (!runtime) return false;
  bulletTimeOn = !!on;
  const scale = bulletTimeOn ? BULLET_TIME_SCALE : 1;
  runtime.setTimeScale(scale);
  if (ui) {
    ui.setBulletTime(bulletTimeOn);
    ui.toast(bulletTimeOn
      ? 'Bullet time <b>×' + BULLET_TIME_SCALE.toFixed(2) + '</b> — the room slows, the camera stays real time'
      : 'Bullet time off — real time', 2400);
  }
  return bulletTimeOn;
}
function toggleBulletTime() { return setBulletTime(!bulletTimeOn); }
function toggleEyeAdaptation() {
  if (!realism) return false;
  const next = !realism.eyeAdaptationState().enabled;
  const st = realism.setEyeAdaptation(next);
  if (ui) {
    ui.setEyeAdapt(st.enabled);
    ui.toast(st.enabled ? 'Eye adaptation on — exposure follows the room' : 'Eye adaptation off — fixed exposure', 2400);
  }
  return st.enabled;
}

/* =========================================================
   TIME OF DAY, AMBIENCE ACCENTS, PRESETS & SHARE LINKS
   ========================================================= */
function setRoomTime(hour, persist = true) {
  let h = ((Number(hour) % 24) + 24) % 24;
  if (!Number.isFinite(h)) h = 12;
  if (arch) arch.applyTimeOfDay(h);
  if (ui && ui.setTimeUI) ui.setTimeUI(h);
  if (persist && state.identityId) {
    timeByScene[state.identityId] = +h.toFixed(2);
    try { localStorage.setItem(TIME_KEY, JSON.stringify(timeByScene)); } catch (e) { /* private mode */ }
  }
  clearTimeout(timeGuardTimer);
  timeGuardTimer = setTimeout(() => { if (realism && state.entered && !state.introActive && !state.transitioning) guardExposure(); }, 140);
  return h;
}
function triggerAmbientAccent() {
  if (!roomAudio.ctx || roomAudio.muted) return;
  let nearest = null, best = 7.5;
  for (const it of activeInteractions) {
    if (!it || !it.position) continue;
    const d = Math.hypot(it.position.x - player.x, it.position.z - player.z);
    if (d < best) { best = d; nearest = it; }
  }
  if (!nearest) return;
  const room = state.identityId === 'startupworld' ? (activeRoomFocus || state.deptId || 'all') : state.identityId;
  const pools = {
    startupworld: ['keyboard', 'phone', 'murmur'], ceo: ['phone', 'coffee'], rnd: ['keyboard'],
    product: ['keyboard'], marketing: ['phone', 'keyboard', 'murmur'], finance: ['keyboard', 'phone'],
    support: ['phone', 'keyboard'], startup: ['keyboard', 'coffee', 'phone'], techlab: ['keyboard', 'phone'],
    psychology: ['coffee', 'murmur'], hq: ['phone', 'coffee']
  };
  const pool = pools[room] || pools.startup;
  const kind = pool[Math.floor(Math.random() * pool.length)];
  const pan = clamp((nearest.position.x - player.x) / 6, -1, 1) * 0.5;
  const occluded = runtime ? runtime.audioOccluded(camera.position.x, camera.position.y, camera.position.z, nearest.position.x, 1.15, nearest.position.z) : false;
  if (roomAudio.spatial && roomAudio.spatial(kind, nearest.position.x, 1.15, nearest.position.z, { occluded })) return;
  roomAudio.accent(kind, pan, best);
}
function captureRoomState() {
  return {
    identityId: state.identityId,
    deptId: state.deptId,
    roomFocus: activeRoomFocus || 'all',
    x: +player.x.toFixed(2), z: +player.z.toFixed(2), yaw: +player.yaw.toFixed(2),
    orbitYaw: +orbit.yaw.toFixed(3), orbitPitch: +orbit.pitch.toFixed(3), orbitDist: +orbit.dist.toFixed(2),
    timeHour: arch ? +arch.timeHour.toFixed(2) : 12
  };
}
function applyRoomState(ps) {
  if (!ps || !ps.identityId) return false;
  const targetDept = ps.deptId || 'all';
  if (state.identityId !== ps.identityId || state.deptId !== targetDept) {
    if (!instantSwitch(ps.identityId, targetDept)) return false;
  }
  if (ps.identityId === 'startupworld') {
    if (ps.roomFocus && ps.roomFocus !== 'all') focusStartupRoom(ps.roomFocus);
    else focusStartupRoom('all');
  }
  if (Number.isFinite(+ps.timeHour)) setRoomTime(+ps.timeHour, true);
  if (Number.isFinite(+ps.x) && Number.isFinite(+ps.z)) teleportPlayer(+ps.x, +ps.z, Number(ps.yaw) || 0);
  const hasOrbit = Number.isFinite(+ps.orbitYaw) && Number.isFinite(+ps.orbitPitch) && Number.isFinite(+ps.orbitDist);
  if (hasOrbit) { orbit.yaw = +ps.orbitYaw; orbit.pitch = +ps.orbitPitch; orbit.dist = +ps.orbitDist; }
  else if (!activeRoomFocus && activeLayout) resetOrbit(activeLayout);
  cam.mode = 'orbit';
  camera.position.copy(orbitDesired());
  camLook.copy(orbitLookTarget(new THREE.Vector3()));
  camera.lookAt(camLook);
  camera.fov = baseFov(); camera.updateProjectionMatrix();
  if (realism) guardExposure();
  return true;
}
function saveRoomPreset(name) {
  const preset = makePreset(name, captureRoomState());
  presetList = [preset, ...presetList].slice(0, 24);
  savePresets(presetList);
  ui.setPresetList(presetList);
  if (ui.el.presetName) ui.el.presetName.value = '';
  ui.toast('Saved room preset <b>' + String(preset.name).replace(/[<>&]/g, '') + '</b>.', 2400);
  return preset;
}
function loadRoomPreset(id) {
  const p = presetList.find((x) => x.id === id);
  if (!p) return false;
  const ok = applyRoomState(p);
  if (ok) ui.toast('Loaded preset <b>' + String(p.name).replace(/[<>&]/g, '') + '</b>.', 2400);
  return ok;
}
function shareRoomLink() {
  const hash = encodeRoomHash(captureRoomState());
  let url = '';
  try {
    history.replaceState(null, '', location.pathname + location.search + hash);
    url = location.href;
  } catch (e) { url = hash; }
  if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(
      () => ui.toast('Room link copied to clipboard.', 2600),
      () => ui.toast('Room state is in the address bar — copy the link.', 3400)
    );
  } else {
    ui.toast('Room state is in the address bar — copy the link.', 3400);
  }
  return url;
}

/* =========================================================
   INPUT
   ========================================================= */
function bindInput(canvas) {
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  const appEl = document.getElementById('app');
  if (appEl) appEl.addEventListener('scroll', () => { if (appEl.scrollTop !== 0) appEl.scrollTop = 0; }, { passive: true });
  canvas.addEventListener('pointerdown', (ev) => {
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
    if (cam.mode !== 'orbit') return;
    ev.preventDefault();
    orbit.dist = clamp(orbit.dist + ev.deltaY * 0.0024, 2.8, 8.2);
  }, { passive: false });
  canvas.style.cursor = 'grab';

  window.addEventListener('keydown', (ev) => {
    const code = ev.code;
    if (code === 'Escape') {
      if (dialogue.active) { closeNpcDialogue(); return; }
      if (boardUI && boardUI.isOpen()) { closeBoardFocus(); return; }
      if (cam.mode === 'screen') { closeBoardFocus(); return; }
      if (peopleUI && peopleUI.isOpen()) { peopleUI.close(); return; }
      if (ui.isHelpOpen()) { ui.closeHelp(); return; }
      if (ui.isInspectorOpen()) { ui.closeInspector(true); return; }
      if (cam.mode === 'tour') { exitTour(true); return; }
      return;
    }
    if (dialogue.active) return;
    if (peopleUI && peopleUI.isOpen()) return;
    if (cam.mode === 'screen') return;
    if (ui.isHelpOpen()) return;
    if (!state.entered) {
      if ((code === 'Enter' || code === 'Space') && dbg.ready) { ev.preventDefault(); onEnterRoom(); }
      return;
    }
    if (code === 'KeyE' && !ev.repeat) { ev.preventDefault(); if (cam.mode === 'tour') { exitTour(true); return; } if (!ui.isInspectorOpen() && promptTarget) openInspection(promptTarget); return; }
    if (code === 'KeyC' && !ev.repeat) { toggleCinematicKey(); return; }
    // Motion review keys: M toggles the selected-skeleton overlay, P pauses
    // the fixed clock, N advances one fixed step while paused.
    if (code === 'KeyM' && !ev.repeat) {
      ev.preventDefault();
      if (runtime) {
        const d = runtime.motionDebug;
        const next = !d.enabled;
        runtime.setMotionDebug({ enabled: next });
        if (next) { dbg.debugOverlay = true; ui.setDebug(true); }
        ui.toast('Motion review ' + (next ? 'on · M off · P pause · N step' : 'off'), 2200);
      }
      return;
    }
    if (code === 'KeyP' && !ev.repeat && runtime && runtime.motionDebug.enabled) {
      ev.preventDefault();
      runtime.setMotionPaused(!runtime.motionDebug.paused);
      ui.toast(runtime.motionDebug.paused ? 'Motion paused · press N to step' : 'Motion resumed', 1600);
      return;
    }
    if (code === 'KeyN' && !ev.repeat && runtime && runtime.motionDebug.paused) {
      ev.preventDefault();
      runtime.stepMotionDebug(1);
      return;
    }
    if (code === 'Space' || code === 'ControlLeft' || code === 'ControlRight') { keys.add(code); if (code === 'Space') ev.preventDefault(); return; }
    if (MOVE_CODES.has(code)) { if (cam.mode === 'tour') exitTour(); keys.add(code); ev.preventDefault(); return; }
    if (code === 'ShiftLeft' || code === 'ShiftRight') keys.add(code);
  });
  window.addEventListener('keyup', (ev) => keys.delete(ev.code));
  window.addEventListener('blur', () => keys.clear());
  // A background pause or a room switch clears interpolation history; an
  // ordinary fixed step keeps it. This prevents a catch-up camera jump.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && runtime) runtime.resetInterpolationHistory();
  });
}
function toggleCinematicKey() {
  if (cam.mode === 'tour') exitTour(true); else onCinematicClick();
}

/* =========================================================
   PLAYER, CAMERA, PROMPT
   ========================================================= */
function cameraPlayerAnchor() {
  const rp = runtime && runtime.player;
  if (rp && Number.isFinite(rp.renderX) && Number.isFinite(rp.renderZ)) {
    return { x: rp.renderX, z: rp.renderZ };
  }
  return { x: player.x, z: player.z };
}
function orbitDesired() {
  const cp = Math.cos(orbit.pitch), d = orbit.dist;
  const anchor = cameraPlayerAnchor();
  let x = anchor.x + Math.sin(orbit.yaw) * d * cp;
  let y = 1.36 + Math.sin(orbit.pitch) * d; if (y < 0.7) y = 0.7;
  let z = anchor.z + Math.cos(orbit.yaw) * d * cp;
  x = clamp(x, -12.95, 12.95);
  // Stay clear of the wall planes themselves, not just the physics bounds: a
  // camera parked on the glazing renders the wall slab instead of the room.
  z = clamp(z, -8.0, 8.2);
  y = clamp(y, 0.6, 5.7);
  return new THREE.Vector3(x, y, z);
}

/* Pull the orbit camera in front of walls and furniture without ever letting
   the shot collapse onto the visitor: a jammed camera (a metre or less from the
   look target) used to end up inside the avatar's own body, filling the frame
   with its suit or hair. Every candidate heading is measured against the
   physics colliders and the visual occluder boxes together, and when the
   requested heading is blocked the shot swings to the nearest one that clears —
   or rises over low furniture when no eye-level heading is free. */
function shotClearance(target, desired) {
  const dx = desired.x - target.x, dy = desired.y - target.y, dz = desired.z - target.z;
  const full = Math.hypot(dx, dy, dz);
  if (full < 0.25) return { full, factor: 1, dist: full };
  let factor = sceneCameraFactor(target, desired);
  if (runtime) {
    const safe = runtime.cameraClearance(target, desired);
    if (safe && Number.isFinite(safe.fraction)) factor = Math.min(factor, safe.fraction);
  }
  factor = Math.max(0.05, Math.min(1, factor));
  // Keep a margin in front of the blocker so the near plane never clips into it.
  const margin = factor < 1 ? Math.min(0.34, 0.14 + full * 0.02) : 0;
  return { full, factor, dist: Math.max(0.2, full * factor - margin) };
}

/* Shortest shot still worth taking: closer than this the frame is floor and
   feet, which is exactly the "broken render" a tight corner used to produce. */
const MIN_SHOT_DIST = 2.1;

/* The orbit shot: the requested orbit when it clears, otherwise the nearest
   heading (and, if needed, a higher three-quarter angle) whose shot is clear.
   The visitor's own orbit yaw and pitch are never changed; only this frame's
   shot swings. */
const shotCache = { at: -1e9, key: '', from: new THREE.Vector3(), goal: null };
function orbitShotFor(target) {
  const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const key = orbit.yaw.toFixed(3) + ',' + orbit.pitch.toFixed(3) + ',' + orbit.dist.toFixed(2) + '|' + cameraBoxes.length;
  if (shotCache.goal && now - shotCache.at < 90 && shotCache.key === key && shotCache.from.distanceToSquared(target) < 0.03) {
    return shotCache.goal.clone();
  }
  const baseYaw = orbit.yaw, basePitch = orbit.pitch, baseDist = orbit.dist;
  const desired = orbitDesired();
  let best = { desired, clear: shotClearance(target, desired) };
  const want = Math.min(baseDist * 0.9, 3.6);
  if (best.clear.factor < 0.999 && best.clear.dist < Math.min(MIN_SHOT_DIST, baseDist * 0.85)) {
    const yawOffsets = [0.55, -0.55, 1.05, -1.05, 1.55, -1.55, 2.1, -2.1, Math.PI];
    const pitches = [basePitch, Math.min(1.02, basePitch + 0.34), Math.min(1.06, basePitch + 0.66)];
    let done = false;
    for (let pi = 0; pi < pitches.length && !done; pi++) {
      for (let yi = 0; yi < yawOffsets.length; yi++) {
        if (pi === 0 && yi === 0) continue;
        orbit.yaw = baseYaw + yawOffsets[yi];
        orbit.pitch = pitches[pi];
        const alt = orbitDesired();
        const clear = shotClearance(target, alt);
        if (clear.dist > best.clear.dist + (pi === 0 ? 0.25 : 0.5)) best = { desired: alt, clear };
        if (best.clear.dist >= want) { done = true; break; }
      }
    }
    orbit.yaw = baseYaw; orbit.pitch = basePitch;
  }
  const full = best.clear.full || 0;
  const k = full > 0 ? Math.max(0.1, Math.min(1, best.clear.dist / full)) : 1;
  const goal = new THREE.Vector3(
    target.x + (best.desired.x - target.x) * k,
    target.y + (best.desired.y - target.y) * k,
    target.z + (best.desired.z - target.z) * k
  );
  shotCache.at = now; shotCache.key = key; shotCache.from.copy(target); shotCache.goal = goal.clone();
  return goal;
}

/* Visual occluders for the camera shot: world-space boxes of the static scene
   pieces that have no physics collider — dropped ceilings, soffits, wall and
   glass panels, big screens, interaction vitrines — which used to swallow half
   the frame when the camera ended up behind or above one. Boxes are cheap slab
   tests, so the cast runs on the phone too (a triangle raycast over the merged
   batches cost ~40 ms here). The sky, city backdrop and characters are skipped.
   Rebuilt whenever a layout changes. */
const cameraBoxes = [];
const archCameraBoxes = [];
const CAMERA_OCCLUDER_SKIP_NAMES = new Set(['CitySkyline', 'LayoutPeople', 'Human_main']);
function collectCameraBoxes(root, out, skip) {
  if (!root || !root.traverse) return;
  root.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh) return;
    for (let p = o; p; p = p.parent) {
      if ((skip && skip.has(p)) || (p.name && CAMERA_OCCLUDER_SKIP_NAMES.has(p.name))) return;
    }
    const g = o.geometry;
    if (!g) return;
    if (!g.boundingBox) { try { g.computeBoundingBox(); } catch (e) { return; } }
    if (!g.boundingBox) return;
    const bb = g.boundingBox.clone().applyMatrix4(o.matrixWorld);
    const sx = bb.max.x - bb.min.x, sy = bb.max.y - bb.min.y, sz = bb.max.z - bb.min.z;
    if (Math.max(sx, sy, sz) < 0.55) return; // a mug or a keyboard never blinds the camera
    if (!Number.isFinite(bb.min.x + bb.max.x + bb.min.y + bb.max.y + bb.min.z + bb.max.z)) return;
    out.push({ minX: bb.min.x, maxX: bb.max.x, minY: bb.min.y, maxY: bb.max.y, minZ: bb.min.z, maxZ: bb.max.z });
  });
}
function rebuildCameraOccluders(furnRoot) {
  cameraBoxes.length = 0;
  if (!scene) return;
  for (const b of archCameraBoxes) cameraBoxes.push(b);
  if (furnRoot) collectCameraBoxes(furnRoot, cameraBoxes, null);
  if (runtime && runtime.interactionRoot) {
    runtime.interactionRoot.updateMatrixWorld(true);
    collectCameraBoxes(runtime.interactionRoot, cameraBoxes, null);
  }
}

/* Entry distance (0..1 along the shot) of the first blocker box, or -1. Boxes
   that contain the look target itself (the room shell, a merged floor span)
   are ignored: they are what the camera is in, not what blocks it. */
function cameraBoxEntry(ox, oy, oz, dx, dy, dz, b) {
  let lo = 0, hi = 1;
  for (let axis = 0; axis < 3; axis++) {
    const p = axis === 0 ? ox : (axis === 1 ? oy : oz);
    const v = axis === 0 ? dx : (axis === 1 ? dy : dz);
    const mn = axis === 0 ? b.minX : (axis === 1 ? b.minY : b.minZ);
    const mx = axis === 0 ? b.maxX : (axis === 1 ? b.maxY : b.maxZ);
    if (Math.abs(v) < 1e-9) { if (p < mn || p > mx) return -1; continue; }
    let t0 = (mn - p) / v, t1 = (mx - p) / v;
    if (t0 > t1) { const q = t0; t0 = t1; t1 = q; }
    lo = Math.max(lo, t0); hi = Math.min(hi, t1);
    if (lo > hi) return -1;
  }
  return (lo > 0.04 && lo < 1) ? lo : -1;
}

const _camRayFrom = new THREE.Vector3();
const _camRayTo = new THREE.Vector3();
let camRayAt = -1e9, camRayFactor = 1;
/* Fraction of the target→desired shot that is clear of visual geometry. The
   result is cached for a few frames and a small camera move, so the cast costs
   nothing while the camera is still. */
function sceneCameraFactor(target, desired) {
  if (!cameraBoxes.length) return 1;
  const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
  if (now - camRayAt < 70 && _camRayFrom.distanceToSquared(target) < 0.02 && _camRayTo.distanceToSquared(desired) < 0.02) return camRayFactor;
  camRayAt = now;
  _camRayFrom.copy(target); _camRayTo.copy(desired);
  const dx = desired.x - target.x, dy = desired.y - target.y, dz = desired.z - target.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.08) { camRayFactor = 1; return 1; }
  let nearest = 1;
  for (let i = 0; i < cameraBoxes.length; i++) {
    const t = cameraBoxEntry(target.x, target.y, target.z, dx, dy, dz, cameraBoxes[i]);
    if (t > 0 && t < nearest) nearest = t;
  }
  camRayFactor = nearest >= 1 ? 1 : Math.max(0.14, nearest - 0.12 / dist);
  return camRayFactor;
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
  const keyLen = Math.hypot(f, s);
  if (keyLen > 1e-4) {
    // Keyboard is digital: normalise diagonal and keep full pressure.
    f /= Math.max(1, keyLen); s /= Math.max(1, keyLen);
    return { f, s, mag: Math.min(1, keyLen), curve: 1 };
  }
  if (ui.joystick.active) {
    let jf = -ui.joystick.y, js = ui.joystick.x;
    const rawLen = Math.min(1, Math.hypot(jf, js));
    // One explicit analog curve: dead zone 0.12, then a gentle 1.45 exponent.
    // Low pressure gives a shorter, slower step; diagonal is never faster.
    const dead = 0.12;
    const u = Math.max(0, Math.min(1, (rawLen - dead) / (1 - dead)));
    const mag = rawLen > dead ? Math.pow(u, 1.45) : 0;
    if (rawLen > 1e-5) { jf = jf / rawLen * mag; js = js / rawLen * mag; }
    return { f: jf, s: js, mag, curve: 1.45, deadZone: dead };
  }
  return { f: 0, s: 0, mag: 0, curve: 1.45, deadZone: 0.12 };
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
  const jump = canMove && keys.has('Space');
  const crouch = canMove && (keys.has('ControlLeft') || keys.has('ControlRight'));
  if (runtime) runtime.setPlayerControl({ f: canMove ? raw.f : 0, s: canMove ? raw.s : 0, sprint, canMove, yaw: orbit.yaw, jump, crouch });
  // Camera and prompts follow the body the physics core actually moved.
  const ps = runtime ? runtime.playerState() : { x: player.x, z: player.z, yaw: player.yaw };
  player.x = ps.x; player.z = ps.z; player.yaw = ps.yaw;
  player.radius = PHYS.player.radius;
}

function updateOrbitCamera(dt) {
  const target = orbitLookTarget(_tmpLook);
  // Keep the camera out of furniture, walls, ceilings and glass: pull the shot
  // in front of them, or swing it to a clear heading, before smoothing it.
  const goal = orbitShotFor(target);
  const posK = 1 - Math.exp(-8.5 * dt);
  camera.position.lerp(goal, posK);
  camLook.lerp(target, 1 - Math.exp(-10 * dt));
  camera.lookAt(camLook);
  const fov = baseFov();
  if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
  // In a corner where even the best shot is at arm's length, hide the visitor's
  // own avatar instead of filling the frame with the inside of its body.
  const pg = runtime && runtime.player ? runtime.player.group : null;
  if (pg && !dbg.still) {
    const inside = Math.hypot(camera.position.x - player.x, camera.position.z - player.z) < 0.55;
    if (pg.visible === inside) pg.visible = !inside;
  }
}
const _tmpLook = new THREE.Vector3();

function hidePrompt() { promptTarget = null; promptId = null; ui.setPrompt(null); }

/* 04B: interactions available in the focused Startup World room. The object
   set never changes; only the interaction bounds move. */
function focusedInteractions() {
  if (!activeRoomFocus || state.identityId !== 'startupworld') return activeInteractions;
  const v = QA_ROOM_VIEWS[activeRoomFocus];
  if (!v) return activeInteractions;
  return activeInteractions.filter((it) => Math.hypot(it.position.x - v.center.x, it.position.z - v.center.z) <= 5.2);
}

function updatePrompt() {
  const can = state.entered && cam.mode === 'orbit' && !state.transitioning && !state.introActive && !state.inspecting && !ui.isInspectorOpen() && !ui.isHelpOpen();
  if (!can) { if (promptTarget || promptId) hidePrompt(); return; }
  let best = null, bestD = 2.65;
  const list = focusedInteractions();
  for (let i = 0; i < list.length; i++) {
    const it = list[i]; const dx = it.position.x - player.x, dz = it.position.z - player.z; const d = Math.hypot(dx, dz);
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
  const boardItem = boardItemForEntry(entry);
  if (boardItem && cam.mode === 'orbit') {
    if (openBoardFocus(entry, boardItem)) return;
  }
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
  const status = startupOrg && startupOrg.aiStatus ? startupOrg.aiStatus() : null;
  const configured = !!(status && status.configured);
  const label = status ? status.label.split('·')[0].trim() : 'AI';
  if (source === 'local') return configured ? 'Local fallback · private memory' : 'Local specialist · private memory';
  if (source && source !== 'local' && source !== 'visitor') return label + ' · private memory';
  return configured ? label + ' ready · private memory' : 'Local specialist · private memory';
}

/* =========================================================
   PEOPLE PANEL — live cast, details and added skills
   ========================================================= */
/* =========================================================
   LIVE BOARDS — real room data and process checks
   ========================================================= */
let _liveBase = null;
let _liveBaseAt = 0;

function buildLiveBase() {
  const nowMs = Date.now();
  if (_liveBase && nowMs - _liveBaseAt < 400) return _liveBase;
  _liveBaseAt = nowMs;
  const now = new Date();
  const clock = liveClockString(now);
  const stamp = now.toISOString();
  if (!runtime || !runtime.work || !startupOrg) {
    _liveBase = { ready: false, clock, updatedAt: stamp, epoch: nowMs };
    return _liveBase;
  }
  let snap = null;
  try { snap = startupOrg.snapshot(); } catch (e) { snap = null; }
  if (!snap) {
    _liveBase = { ready: false, clock, updatedAt: stamp, epoch: nowMs };
    return _liveBase;
  }
  const identity = getIdentity(state.identityId) || { id: state.identityId, name: state.identityId, depts: [] };
  let dept = null;
  try { dept = state.deptId && state.deptId !== 'all' ? getDept(identity, state.deptId) : null; } catch (e) { dept = null; }
  const cast = [];
  let working = 0, talking = 0, moving = 0;
  for (const ch of (runtime.list || [])) {
    if (!ch || ch.isPlayer || !ch.profile) continue;
    const p = ch.profile;
    const anim = ch.anim ? ch.anim.current : null;
    const stateLabel = npcStatusLabel(ch) || 'In the room';
    const taskTitle = ch.intent && ch.intent.label ? String(ch.intent.label) : null;
    const isMoving = /Walk|Run/i.test(String(anim || ''));
    const isTalking = !isMoving && (/Talk|Listen|Present/i.test(String(anim || '')) || /talk|present|listen/i.test(stateLabel));
    const isWorking = !isMoving && !isTalking && !!(taskTitle || ch.seat);
    if (isMoving) moving++; else if (isTalking) talking++; else if (isWorking) working++;
    cast.push({
      id: p.id, name: p.name || 'Specialist', title: p.startupTitle || p.title || p.profession || 'Specialist',
      role: p.profession || '', state: stateLabel, anim,
      roomId: p.startupRoom || null, roomName: npcRoomLabel(ch, p),
      currentTask: taskTitle ? { title: taskTitle, status: ch.intent && ch.intent.phase ? String(ch.intent.phase) : 'active' } : null,
      present: true
    });
  }
  const castById = new Map(cast.map((c) => [c.id, c]));
  const empById = new Map(EMPLOYEES.map((e) => [e.id, e]));
  const orgStaffRaw = Array.isArray(snap.staff) ? snap.staff : [];
  const orgStaffById = new Map(orgStaffRaw.map((s) => [s.id, s]));
  const nameOf = (id) => {
    if (!id) return '';
    if (STARTUP_STAFF_MAP[id] && STARTUP_STAFF_MAP[id].name) return STARTUP_STAFF_MAP[id].name;
    if (castById.has(id)) return castById.get(id).name;
    if (empById.has(id)) return empById.get(id).name;
    if (orgStaffById.has(id)) return orgStaffById.get(id).name;
    return String(id);
  };
  const orgStaff = orgStaffRaw.map((s) => ({
    id: s.id, name: s.name, title: s.title || s.profession || 'Specialist', role: s.profession || '',
    state: s.state || 'idle', roomId: s.roomId || null, roomName: s.roomName || liveBoardRoomName(s.roomId),
    currentTask: s.currentTask || null, present: !!s.present
  }));
  const staff = orgStaff.length ? orgStaff : cast;
  const staffById = new Map(staff.map((s) => [s.id, s]));
  const roomOf = (id) => (staffById.get(id) && staffById.get(id).roomId) || (castById.get(id) && castById.get(id).roomId) || null;
  const rawTasks = Array.isArray(snap.tasks && snap.tasks.recent) ? snap.tasks.recent.map((t) => Object.assign({}, t, {
    assigneeName: nameOf(t.assignee), roomId: roomOf(t.assignee)
  })) : [];
  const wfRaw = snap.workflow || null;
  const wfStages = wfRaw && Array.isArray(wfRaw.stageLog) ? wfRaw.stageLog.map((st) => ({
    key: st.key, title: st.title || st.key, status: st.status || 'pending',
    role: st.role || null, roleName: nameOf(st.role), room: st.room || null, roomName: liveBoardRoomName(st.room)
  })) : [];
  const shared = {
    company: snap.company || {}, vision: snap.vision || '', mission: snap.mission || '',
    priorities: Array.isArray(snap.priorities) ? snap.priorities.map((p) => Object.assign({}, p, { ownerName: nameOf(p.owner) })) : [],
    decisions: Array.isArray(snap.decisions) ? snap.decisions.map((d) => Object.assign({}, d, { ownerName: nameOf(d.owner) })) : [],
    products: Array.isArray(snap.products) ? snap.products.map((p) => Object.assign({}, p, { ownerName: nameOf(p.owner) })) : [],
    customers: snap.customers || {}, market: snap.market || {}, budget: snap.budget || {}, businessPlan: snap.businessPlan || {},
    documents: Array.isArray(snap.documents) ? snap.documents.map((d) => Object.assign({}, d, { ownerName: nameOf(d.owner) })) : []
  };
  const bp = snap.blueprint || {};
  const budget = shared.budget || {}; const plan = shared.businessPlan || {};
  const reports = Array.isArray(snap.reports) ? snap.reports.slice() : [];
  const latest = snap.latestReport ? {
    title: snap.latestReport.title || snap.latestReport.kind || 'Report',
    text: String(snap.latestReport.text || '').slice(0, 600),
    iso: snap.latestReport.iso || null, source: snap.latestReport.source || 'local', kind: snap.latestReport.kind || null
  } : null;
  const events = Array.isArray(snap.events) ? snap.events.slice(0, 12).map((e) => ({
    type: e.type || 'event', label: e.title || e.topic || e.name || e.skill || e.type || 'event',
    roleName: e.name || nameOf(e.role) || '', iso: e.iso || null, at: e.at
  })) : [];
  const knowledge = {
    count: (snap.knowledge && snap.knowledge.count) || 0,
    items: Array.isArray(snap.knowledge && snap.knowledge.items)
      ? snap.knowledge.items.slice(-8).map((k) => ({ title: k.title || k.text || '', authorName: nameOf(k.author) || k.author || '' }))
      : []
  };
  const planBP = snap.blueprint && snap.blueprint.businessPlan ? snap.blueprint.businessPlan : plan;
  const bpSummary = Object.assign({}, bp, { rooms: (Array.isArray(STARTUP_WORLD_ROOMS) ? STARTUP_WORLD_ROOMS.length : (typeof bp.rooms === 'number' ? bp.rooms : 0)) });
  _liveBase = {
    ready: true, clock, updatedAt: stamp, epoch: nowMs,
    identityId: state.identityId, identityName: identity.name || identity.id,
    deptId: state.deptId, deptName: dept ? dept.name : (identity.allTitle || identity.name || ''),
    world: state.identityId === 'startupworld',
    roomId: activeRoomFocus || (state.identityId === 'startupworld' && state.deptId !== 'all' ? state.deptId : null),
    roomName: '',
    companyName: (shared.company && shared.company.name) || 'ONE ROOM',
    tagline: (shared.company && shared.company.tagline) || '', vision: shared.vision, mission: shared.mission,
    priorities: shared.priorities, decisions: shared.decisions, products: shared.products,
    customers: shared.customers, market: shared.market, documents: shared.documents,
    business: {
      valueProp: shared.market.differentiation || (shared.company && shared.company.northStar) || shared.mission || '',
      arrCurrent: planBP.arrCurrent || plan.arrCurrent || '—', arrTarget: planBP.arrTarget || plan.arrTarget || '—',
      growthTarget: planBP.growthTarget || plan.growthTarget || '—',
      runwayMonths: budget.runwayMonths || planBP.runwayMonths || plan.runwayMonths || null,
      monthlyBurn: budget.monthlyBurn || planBP.monthlyBurn || plan.monthlyBurn || null,
      newProductEnvelope: budget.newProductEnvelope || planBP.newProductEnvelope || plan.newProductEnvelope || null,
      revenueModel: (bp.finance && bp.finance.revenueModel) || ''
    },
    businessPlan: planBP,
    staff: orgStaff, cast,
    tasks: {
      total: (snap.tasks && snap.tasks.total) || 0, completed: (snap.tasks && snap.tasks.completed) || 0,
      open: (snap.tasks && snap.tasks.open) || 0, deliverables: (snap.tasks && snap.tasks.deliverables) || 0,
      evidence: (snap.tasks && snap.tasks.evidence) || 0, counts: (snap.tasks && snap.tasks.counts) || {}, recent: rawTasks
    },
    workflow: wfRaw ? { running: wfRaw.status === 'running', status: wfRaw.status || 'idle', title: wfRaw.title || 'Workflow', stages: wfStages, activeStage: wfRaw.activeStage || null, liveBar: wfRaw.liveBar || null } : null,
    reports: reports.map((r) => ({ id: r.id, title: r.title || r.kind || 'Report', source: r.source || 'local', iso: r.iso || null })),
    report: latest, events, knowledge,
    capabilities: (bp && bp.capabilities) || { active: [], future: [] },
    blueprint: bpSummary, blueprintSummary: bp,
    activity: { npcs: cast.length, working, talking, moving, seats: cast.filter((c) => /seat/i.test(c.state)).length },
    ai: snap.ai || null
  };
  return _liveBase;
}

function liveBoardProvider(spec = {}) {
  const base = buildLiveBase();
  if (!base.ready) return base;
  const world = !!spec.world || state.identityId === 'startupworld';
  const roomId = world ? (spec.roomId || activeRoomFocus || (state.deptId !== 'all' ? state.deptId : null)) : null;
  const castByRoom = roomId ? base.cast.filter((c) => c.roomId === roomId) : base.cast;
  let staffNow;
  if (world) {
    staffNow = roomId ? base.staff.filter((s) => s.roomId === roomId) : base.staff.slice();
    if (roomId) {
      const liveById = new Map(castByRoom.map((c) => [c.id, c]));
      staffNow = staffNow.map((s) => {
        const live = liveById.get(s.id);
        return Object.assign({}, s, { present: !!(live || s.present), state: (live && live.state) || s.state, currentTask: (live && live.currentTask) || s.currentTask });
      });
    }
  } else {
    staffNow = base.cast.slice();
  }
  const roomTasks = (() => {
    if (world && roomId) {
      const ids = new Set(staffNow.map((s) => s.id));
      return base.tasks.recent.filter((t) => ids.has(t.assignee) || t.roomId === roomId);
    }
    if (!world) {
      const ids = new Set(base.cast.map((c) => c.id));
      const mine = base.tasks.recent.filter((t) => ids.has(t.assignee));
      return mine.length ? mine : base.tasks.recent;
    }
    return base.tasks.recent;
  })();
  const output = roomId ? roomOutputs.get(roomId, null) : null;
  const roomName = world
    ? (roomId ? liveBoardRoomName(roomId) : (base.deptName || base.identityName))
    : (base.deptName || base.identityName);
  return Object.assign({}, base, {
    world, roomId, roomName, staffNow, roomTasks, output,
    outputRecorded: !!(output && output.status === 'recorded')
  });
}

function boardItemForEntry(entry) {
  if (!entry) return null;
  const sp = entry.spec || {};
  if (sp.screenItem) return sp.screenItem;
  const ud = entry.object && entry.object.userData;
  if (ud && ud.screenItem) return ud.screenItem;
  return null;
}

function boardProcessData(item, opts = {}) {
  const spec = (item && item.spec) || {};
  const live = liveBoardProvider(spec);
  const clock = live.clock || liveClockString();
  if (!live.ready) {
    return {
      title: spec.title || 'Live Board', kicker: 'LIVE BOARD', clock, checkedClock: clock,
      overall: 'progress', summary: 'Waiting for the room state to load.', checks: [], readout: [], stages: [], tasks: [],
      report: null, output: null, variant: item ? (item.variant || 0) : 0, sig: 'not-ready~' + clock
    };
  }
  const roomId = live.roomId || null;
  const world = !!live.world;
  const staffNow = live.staffNow || [];
  const present = staffNow.filter((s) => s.present !== false).length;
  const related = live.roomTasks || [];
  const relatedCompleted = related.filter((t) => /complete|done|approved|accepted/i.test(String(t.status || ''))).length;
  const relatedOpen = related.length - relatedCompleted;
  const tasksAll = live.tasks || {};
  const wf = live.workflow || null;
  const wfStages = wf && Array.isArray(wf.stages) ? wf.stages : [];
  const wfDone = wfStages.filter((s) => /done|complete/i.test(String(s.status || ''))).length;
  const wfActive = wfStages.find((s) => /active|running|working/i.test(String(s.status || ''))) || null;
  const output = live.output || null;
  const outputRecorded = !!(output && output.status === 'recorded');
  const report = live.report || null;
  const checks = [
    { key: 'feed', label: 'Live board feed', status: live.ready ? 'pass' : 'attention', detail: live.ready ? ('Board redrawing from the room state at ' + clock) : 'Room state is not ready yet' },
    { key: 'team', label: 'Team in room', status: present > 0 ? 'pass' : (staffNow.length > 0 ? 'attention' : 'pending'), detail: staffNow.length ? (present + ' present · ' + staffNow.length + ' in scope') : (world && roomId ? 'No specialist assigned to this room' : 'No people in this room') },
    { key: 'tasks', label: 'Task progress', status: related.length ? (relatedOpen ? 'active' : 'pass') : 'pending', detail: related.length ? (relatedCompleted + ' done · ' + relatedOpen + ' open' + (world && roomId ? ' in this room' : '')) : ('No tasks assigned yet · ' + (tasksAll.completed || 0) + '/' + (tasksAll.total || 0) + ' in the shared graph') },
    { key: 'workflow', label: 'Workflow', status: !wf ? 'pending' : (wf.running ? 'active' : (/completed|done/i.test(String(wf.status)) ? 'pass' : (/fail|blocked|stopped/i.test(String(wf.status)) ? 'attention' : 'pending'))), detail: wf ? ((wf.title || 'Workflow') + ' · ' + wfDone + '/' + wfStages.length + ' stages' + (wfActive ? ' · active: ' + (wfActive.title || wfActive.key) : '')) : 'No workflow has been run yet' },
    { key: 'output', label: 'Room output', status: world && roomId ? (outputRecorded ? 'pass' : 'pending') : 'pending', detail: world && roomId ? (outputRecorded ? String(output.text || '').slice(0, 90) : 'No room output recorded yet') : 'Not bound to a Startup World room' },
    { key: 'report', label: 'Report', status: report ? 'pass' : 'pending', detail: report ? String(report.title || 'Report') : 'No report saved yet' }
  ];
  const attention = checks.some((c) => c.status === 'attention');
  const allPass = checks.every((c) => c.status === 'pass');
  const overall = attention ? 'attention' : (allPass ? 'healthy' : 'progress');
  const passed = checks.filter((c) => c.status === 'pass').length;
  const activeCount = checks.filter((c) => c.status === 'active').length;
  const pendingCount = checks.filter((c) => c.status === 'pending').length;
  const summary = overall === 'healthy'
    ? (passed + ' of ' + checks.length + ' checks passed — the process is running clean.')
    : overall === 'attention'
      ? ('Attention needed: ' + checks.filter((c) => c.status === 'attention').map((c) => c.label).join(', ') + '.')
      : (passed + ' of ' + checks.length + ' checks passed · ' + activeCount + ' in progress · ' + pendingCount + ' waiting.');
  const readout = [
    { label: 'Room', value: live.roomName || live.deptName || '—' },
    { label: 'Team present', value: present + ' / ' + staffNow.length },
    { label: 'Tasks', value: (tasksAll.completed || 0) + '/' + (tasksAll.total || 0) + ' done · ' + (tasksAll.open || 0) + ' open' },
    { label: 'Workflow', value: wf ? ((wf.title || 'Workflow') + ' (' + wfDone + '/' + wfStages.length + ')') : 'none' },
    { label: 'Room output', value: outputRecorded ? String(output.text || '').slice(0, 80) : (world && roomId ? 'not recorded yet' : '—') },
    { label: 'Latest report', value: report ? String(report.title || 'Report') : 'none' }
  ];
  if (/finance|ceo|strategy/i.test(String(spec.kind || '')) || /finance|ceo/i.test(String(roomId || ''))) {
    const b = live.business || {};
    readout.push({ label: 'ARR', value: (b.arrCurrent || '—') + ' → ' + (b.arrTarget || '—') });
    readout.push({ label: 'Runway', value: b.runwayMonths ? (b.runwayMonths + ' months') : '—' });
  }
  if (opts.log && startupOrg) {
    try {
      startupOrg.logEvent('board.checked', { board: spec.title || 'Live board', room: roomId || null, result: overall, passed, total: checks.length, source: opts.source || 'panel' });
    } catch (e) { /* log only */ }
  }
  const variant = item ? (item.variant || 0) : 0;
  return {
    title: spec.title || 'Live Board',
    kicker: (((live.roomName || live.deptName || 'ONE ROOM') + ' · LIVE BOARD').toUpperCase()),
    clock, checkedClock: clock, overall, summary, checks, readout,
    stages: wfStages, tasks: related.slice().reverse(),
    report, output: (outputRecorded || (world && roomId)) ? output : null,
    variant,
    sig: [clock, overall, checks.map((c) => c.status).join('|'), (tasksAll.total || 0), (tasksAll.completed || 0), wf ? wf.status : '', report ? report.title : '', variant, live.roomName, outputRecorded ? (output.updatedAt || 1) : 0].join('~')
  };
}

function screenFocusPose(obj) {
  if (!obj || !camera) return null;
  try {
    obj.updateMatrixWorld(true);
    const center = new THREE.Vector3().setFromMatrixPosition(obj.matrixWorld);
    const normal = new THREE.Vector3(0, 0, 1).transformDirection(obj.matrixWorld).normalize();
    let w = 2, h = 1.2;
    const params = obj.geometry && obj.geometry.parameters;
    if (params && Number(params.width) > 0 && Number(params.height) > 0) { w = Number(params.width); h = Number(params.height); }
    const scale = new THREE.Vector3(); obj.getWorldScale(scale);
    w *= Math.abs(scale.x) || 1; h *= Math.abs(scale.y) || 1;
    const fov = 48;
    const vf = fov * Math.PI / 180;
    const aspect = camera.aspect || (window.innerWidth / Math.max(1, window.innerHeight));
    const tanV = Math.tan(vf / 2), tanH = tanV * aspect;
    const fitH = (h / 2) / tanV * 1.05;
    const fitW = (w / 2) / tanH * 0.8;
    const allPods = !!(activeLayout && activeLayout.mode === 'all');
    let dist = Math.max(fitH, fitW, 0.5);
    dist = Math.min(dist, allPods ? 3.2 : 5.2);
    const pos = center.clone().addScaledVector(normal, dist);
    pos.y = Math.max(0.7, pos.y);
    // Aim slightly below the board centre so the board sits in the upper part
    // of the screen, clear of the process panel at the bottom.
    const look = center.clone(); look.y -= h * 0.18;
    return { pos, look, fov };
  } catch (e) { return null; }
}

function openBoardFocus(entry, item) {
  const it = item || boardItemForEntry(entry);
  const mesh = (entry && entry.object) || (it && it.mesh);
  if (!it || !mesh) return false;
  if (!state.entered || state.transitioning) return false;
  if (state.introActive) { try { finishIntro(); } catch (e) { /* noop */ } }
  if (dialogue.active) closeNpcDialogue();
  if (ui.isInspectorOpen()) ui.closeInspector(false);
  if (ui.isHelpOpen()) ui.closeHelp();
  if (startupUI && startupUI.panelOpen) startupUI.closePanel();
  if (cam.mode === 'tour') exitTour(false);
  keys.clear(); hidePrompt();
  const pose = screenFocusPose(mesh);
  if (!pose) return false;
  cam.mode = 'screen';
  cam.screen = {
    itemId: it.id, item: it, t: 0, duration: 0.55,
    fromPos: camera.position.clone(), fromLook: camLook.clone(), toPos: pose.pos, toLook: pose.look, fov: pose.fov
  };
  state.inspecting = false;
  try { screenManager.redraw(it.id); } catch (e) { /* noop */ }
  const data = boardProcessData(it, { log: true, source: 'open' });
  if (boardUI) boardUI.open(it, data);
  return true;
}

function closeBoardFocus() {
  if (boardUI) boardUI.close();
  if (cam.mode === 'screen') {
    cam.mode = 'orbit';
    cam.screen = null;
    const fov = baseFov();
    if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
  }
  return true;
}

function updateScreenFocus(dt) {
  const s = cam.screen;
  if (!s) { cam.mode = 'orbit'; return; }
  s.t = Math.min(s.duration, s.t + dt);
  const e = easeInOutCubic(s.duration > 0 ? s.t / s.duration : 1);
  camera.position.lerpVectors(s.fromPos, s.toPos, e);
  camLook.lerpVectors(s.fromLook, s.toLook, e);
  camera.lookAt(camLook);
  if (Math.abs(camera.fov - s.fov) > 0.02) { camera.fov = s.fov; camera.updateProjectionMatrix(); }
}

function pickBoardAt(clientX, clientY) {
  if (!renderer || !camera) return null;
  const rect = renderer.domElement.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
  const ny = -((clientY - rect.top) / rect.height) * 2 + 1;
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2(nx, ny), camera);
  const objs = []; const entries = [];
  for (const entry of activeInteractions) {
    const item = boardItemForEntry(entry);
    if (!item) continue;
    if (!entry.object || !entry.object.isMesh) continue;
    objs.push(entry.object); entries.push(entry);
  }
  if (!objs.length) return null;
  const hits = ray.intersectObjects(objs, false);
  if (!hits.length) return null;
  if (hits[0].distance > 16) return null;
  const idx = objs.indexOf(hits[0].object);
  return idx >= 0 ? entries[idx] : null;
}

function openBoardById(screenId) {
  if (!screenManager) return false;
  const item = screenManager.itemForId(screenId);
  if (!item) return false;
  let entry = activeInteractions.find((it) => boardItemForEntry(it) === item) || null;
  if (!entry && item.mesh) entry = { object: item.mesh, spec: Object.assign({}, item.spec, { screenItem: item }), position: new THREE.Vector3() };
  return entry ? openBoardFocus(entry, item) : false;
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
  if (dialogue.active || cam.mode !== 'orbit' || state.transitioning || state.introActive) return false;
  if (state.inspecting || ui.isInspectorOpen() || ui.isHelpOpen() || (boardUI && boardUI.isOpen())) return false;
  if (startupUI && startupUI.panelOpen) return false;
  const ch = pickNpcAt(clientX, clientY);
  if (ch) return openNpcDialogue(ch);
  const board = pickBoardAt(clientX, clientY);
  if (board) return openBoardFocus(board, boardItemForEntry(board));
  return false;
}

function dialogueSpeak(role, profile, text) {
  if (!dialogue.voiceOn || !text || !dialogue.ch) return;
  const ch = dialogue.ch;
  if (role && startupOrg) {
    try { startupOrg.speak(role, text).catch(() => null); } catch (e) { /* noop */ }
    return;
  }
  attachSpeechTimeline(ch, text, { rate: 1 });
  if (dialogue.speechTimer) clearTimeout(dialogue.speechTimer);
  const dur = (ch.speechTimeline ? ch.speechTimeline.duration : 2) * 1000 + 350;
  dialogue.speechTimer = setTimeout(() => { if (dialogue.ch === ch) clearSpeechTimeline(ch); }, dur);
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    const synth = window.speechSynthesis; synth.cancel();
    const utt = new SpeechSynthesisUtterance(text);
    const female = /she|her|female/i.test((profile && profile.pronouns) || '');
    utt.lang = 'en-US'; utt.pitch = female ? 1.08 : 0.94; utt.rate = 1.0;
    ch.talking = true; dialogue.genericUtt = utt;
    utt.onstart = () => { if (ch.speechTimeline) ch.speechTimeline.startedAt = (typeof performance !== 'undefined' ? performance.now() : Date.now()); };
    const done = () => { if (dialogue.genericUtt === utt) dialogue.genericUtt = null; if (dialogue.ch === ch) clearSpeechTimeline(ch); };
    utt.onend = done; utt.onerror = done;
    synth.speak(utt);
  } catch (e) { ch.talking = false; }
}

function openNpcDialogue(ch) {
  if (!ch || ch.isPlayer || dialogue.active || state.transitioning) return false;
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
  // Seated: frame the conversation from the front of the chair so the pelvis
  // and feet stay planted on the seat while the head/eyes follow the visitor.
  if (ch.seat && ch.anim && /^Sit/.test(ch.anim.current)) {
    const faceYaw = ch.seat && Number.isFinite(ch.seat.ry) ? ch.seat.ry : ch.yaw;
    dir.set(Math.sin(faceYaw), 0, Math.cos(faceYaw));
  }
  dir.normalize();
  dialogue.active = true; dialogue.ch = ch; dialogue.profile = profile; dialogue.role = role;
  dialogue.name = name; dialogue.title = title; dialogue.room = room;
  dialogue.dir.copy(dir); dialogue.camPos.copy(camera.position); dialogue.camLook.copy(camLook);
  dialogue.prevView = { x: player.x, z: player.z, yaw: orbit.yaw, pitch: orbit.pitch, dist: orbit.dist };
  dialogue.busy = false; dialogue.wasTalking = false; dialogue.genericUtt = null;
  dialogue.voiceOn = startupUI ? startupUI.ttsOn !== false : true;
  cam.mode = 'dialogue';
  // Cut most of the way to the conversation framing at once: on a slow frame
  // the first rendered dialogue frame must already be in front of the person.
  updateDialogueCamera(0.35, true);
  try { roomAudio.duck(true); } catch (e) { /* audio optional */ }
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
  if (dialogue.speechTimer) { clearTimeout(dialogue.speechTimer); dialogue.speechTimer = null; }
  if (ch) {
    clearSpeechTimeline(ch);
    if (runtime) { try { runtime.endDialogue(ch); } catch (e) { /* noop */ } }
  }
  dialogue.active = false; dialogue.ch = null; dialogue.profile = null; dialogue.role = null;
  dialogue.name = null; dialogue.title = null; dialogue.room = null; dialogue.busy = false; dialogue.wasTalking = false;
  if (dialogueUI) dialogueUI.close();
  if (cam.mode === 'dialogue') {
    cam.mode = 'orbit';
    const fov = baseFov(); if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
    // 11B: return to the view the visitor had before the conversation.
    if (dialogue.prevView) { orbit.yaw = dialogue.prevView.yaw; orbit.pitch = dialogue.prevView.pitch; orbit.dist = dialogue.prevView.dist; }
  }
  dialogue.prevView = null;
  try { roomAudio.duck(false); } catch (e) { /* audio optional */ }
  document.body.classList.remove('is-dialogue');
  return true;
}

function setDialogueVoice(on) {
  dialogue.voiceOn = !!on;
  if (!dialogue.voiceOn) {
    if (startupOrg) { try { startupOrg.cancelSpeech(); } catch (e) { /* noop */ } }
    if (typeof window !== 'undefined' && window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (e) { /* noop */ } }
    dialogue.genericUtt = null;
  if (dialogue.ch) { if (dialogue.speechTimer) { clearTimeout(dialogue.speechTimer); dialogue.speechTimer = null; } clearSpeechTimeline(dialogue.ch); }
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
  try { roomAudio.typing(0); } catch (e) { /* noop */ }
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

function updateDialogueCamera(dt, snap = false) {
  const ch = dialogue.ch;
  if (!ch) { closeNpcDialogue(); return; }
  ch.group.updateMatrixWorld(true);
  const head = ch.bones && ch.bones.Head;
  if (head) head.getWorldPosition(_dlgTop); else _dlgTop.set(ch.x, (ch.renderY || 0) + (ch.height || 1.75) * 0.9, ch.z);
  const seated = !!ch.seat;
  const dist = seated ? 1.6 : 1.95; const side = 0.42;
  const dir = dialogue.dir;
  _dlgPerp.set(-dir.z, 0, dir.x);
  // 11B: try the preferred side, then the other side, then a closer framing,
  // keeping the face camera out of furniture/walls.
  let chosen = null;
  for (const [d, sd, lift] of [[dist, side, 0.03], [dist, -side, 0.03], [dist * 0.82, side, 0.03], [dist, side, 0.45]]) {
    const cx = clamp(ch.x + dir.x * d + _dlgPerp.x * sd, -13.0, 13.0);
    const cz = clamp(ch.z + dir.z * d + _dlgPerp.z * sd, -7.9, 8.2);
    const cy = clamp(Math.max(0.78, _dlgTop.y + lift), 0.65, 2.3);
    const cand = { x: cx, y: cy, z: cz };
    if (!_dialoguePointBlocked(cx, cz) && !_dialogueSegmentBlocked(ch.x, ch.z, cx, cz)) { chosen = cand; break; }
    if (!chosen) chosen = cand;
  }
  _dlgPos.set(chosen.x, chosen.y, chosen.z);
  _dlgLook.set(ch.x, _dlgTop.y - 0.08, ch.z);
  const reduced = snap || _prefersReducedMotion();
  const step = Math.min(0.1, Math.max(0.001, dt || 0.016));
  if (reduced) { dialogue.camPos.copy(_dlgPos); dialogue.camLook.copy(_dlgLook); }
  else {
    dialogue.camPos.lerp(_dlgPos, 1 - Math.exp(-6.5 * step));
    dialogue.camLook.lerp(_dlgLook, 1 - Math.exp(-9 * step));
  }
  camera.position.copy(dialogue.camPos); camLook.copy(dialogue.camLook); camera.lookAt(camLook);
  if (camera.fov !== 36) { camera.fov = 36; camera.updateProjectionMatrix(); }
  // The employee turns to face the visitor and reacts with the talking pose.
  runtime.updateDialogue(ch, camera.position.x, camera.position.z);
}

/* 04B: camera-only Startup World room focus. All objects stay in the same
   layout; only camera, player anchor and interaction bounds change. */
function focusStartupRoom(roomId) {
  if (!dbg.ready || state.identityId !== 'startupworld' || !activeLayout) return false;
  if (dialogue.active) closeNpcDialogue();
  if (state.transitioning) return false;
  const id = roomId || 'all';
  if (id === 'all') {
    activeRoomFocus = null;
    teleportPlayer(activeLayout.spawn.x, Math.min(activeLayout.spawn.z, 4.2), 0);
    cam.mode = 'orbit'; resetOrbit(activeLayout); snapOrbitCamera();
    if (realism) guardExposure();
    if (startupUI) { try { startupUI.render(); } catch (e) { /* noop */ } }
    try { ui.setChapter(getIdentity(state.identityId), null); } catch (e) { /* noop */ }
    try { roomAudio.setScene('startupworld', 'all'); } catch (e) { /* noop */ }
    return true;
  }
  const v = QA_ROOM_VIEWS[id];
  if (!v) return false;
  activeRoomFocus = id;
  // Hero framing from the corridor: the visitor stands just inside the room,
  // the camera sits across the corridor looking through the door at the room's
  // focal wall (three-quarter over-the-shoulder, editorial lens).
  const north = v.center.z < 0;
  const corridorZ = north ? 0.9 : -0.9;
  const px = v.center.x - 0.7;
  const pz = clamp(v.center.z + (north ? 2.15 : -2.15), -6.2, 7.0);
  teleportPlayer(px, pz, 0);
  cam.mode = 'orbit';
  const camX = v.center.x + 0.35;
  const dx = camX - px, dz = corridorZ - pz;
  const horiz = Math.hypot(dx, dz);
  const dy = 1.9 - 1.36;
  orbit.yaw = Math.atan2(dx, dz);
  orbit.pitch = Math.asin(dy / Math.hypot(horiz, dy));
  orbit.dist = Math.hypot(horiz, dy);
  camera.position.copy(orbitDesired());
  orbitLookTarget(camLook); camera.lookAt(camLook);
  camera.fov = baseFov(); camera.updateProjectionMatrix();
  if (realism) guardExposure();
  try { roomAudio.setScene('startupworld', id); roomAudio.door(0); } catch (e) { /* noop */ }
  if (realism && realism.profile.rank > 0) {
    try { realism.captureRoomProbe(id, { x: v.center.x, y: 1.6, z: v.center.z }); } catch (e) { /* palette probe fallback */ }
  }
  if (startupUI) { try { startupUI.render(); } catch (e) { /* noop */ } }
  try {
    const idn = getIdentity(state.identityId);
    ui.setChapter(idn, (idn.depts || []).find((d) => d.id === id) || null);
  } catch (e) { /* chapter card is optional */ }
  dbg.warnings.push('startup room focus ' + id);
  return true;
}

/* =========================================================
   MAIN LOOP
   ========================================================= */
let detailLodNextAt = 0;
let whiteProbeWaiters = [];
function resolveWhiteProbe() {
  if (!whiteProbeWaiters.length || !renderer) return;
  let result = null;
  try {
    const glCanvas = renderer.domElement;
    const c = document.createElement('canvas');
    c.width = 160; c.height = Math.max(60, Math.round(160 * glCanvas.height / Math.max(1, glCanvas.width)));
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(glCanvas, 0, 0, c.width, c.height);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    let white = 0, total = c.width * c.height, sum = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      sum[0] += r; sum[1] += g; sum[2] += b;
      if (r > 250 && g > 250 && b > 250) white++;
    }
    result = {
      width: c.width, height: c.height, total, white,
      whiteFraction: +(white / Math.max(1, total)).toFixed(4),
      meanRgb: sum.map(v => Math.round(v / Math.max(1, total))),
      threshold: 250, profile: realism ? realism.profile.id : null,
      at: new Date().toISOString()
    };
  } catch (e) { result = { error: String(e && e.message ? e.message : e) }; }
  const waiters = whiteProbeWaiters; whiteProbeWaiters = [];
  for (const resolve of waiters) resolve(result);
}
function requestWhiteProbe() {
  return new Promise((resolve) => {
    if (!renderer) return resolve(null);
    whiteProbeWaiters.push(resolve);
    setTimeout(() => {
      const i = whiteProbeWaiters.indexOf(resolve);
      if (i >= 0) { whiteProbeWaiters.splice(i, 1); resolve(null); }
    }, 2500);
  });
}
function motionUiRectReport() {
  const pick = (sel, name) => {
    const el = typeof document !== 'undefined' ? document.querySelector(sel) : null;
    if (!el) return null;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity || '1') < 0.05) return null;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return null;
    return { name, x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
  };
  const items = [
    pick('.topbar', 'topbar'), pick('#chapter', 'chapter'), pick('#toast.is-show', 'toast'),
    pick('#deptDock', 'dock'), pick('.joystick', 'joystick'),
    pick('#interactPrompt:not(.is-hidden)', 'prompt'),
    pick('#debugStats:not(.is-hidden)', 'debugStats'),
    pick('#studioPanel:not(.is-hidden)', 'studioPanel'),
    pick('#peoplePanel:not(.is-hidden) .people-card', 'peopleCard'),
    pick('#boardPanel:not(.is-hidden) .board-card', 'boardCard')
  ].filter(Boolean);
  const overlaps = [];
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = items[i], b = items[j];
    const ix = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const iy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    if (ix > 2 && iy > 2) overlaps.push({ a: a.name, b: b.name, area: ix * iy, overlap: [ix, iy] });
  }
  const rectOf = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return null;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1 ? r : null;
  };
  const hits = (a, b) => !!(a && b) && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
  const brandBox = rectOf('.brand-mark'), actionsBox = rectOf('.top-actions');
  const navEl = document.getElementById('identityNav');
  const navBox = navEl && getComputedStyle(navEl).display !== 'none' ? navEl.getBoundingClientRect() : null;
  const pillBox = rectOf('#osPill');
  return {
    viewport: { w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio || 1, splitView: window.innerWidth > window.innerHeight && window.innerHeight <= 540 },
    items, overlaps,
    safe: { topbarClearOfToast: !overlaps.some(o => (o.a === 'topbar' && o.b === 'toast') || (o.a === 'toast' && o.b === 'topbar')),
      toastClearOfControls: !overlaps.some(o => ['toast', 'prompt', 'joystick', 'dock'].includes(o.a) && ['toast', 'prompt', 'joystick', 'dock'].includes(o.b)),
      // The wordmark must not run under the controls, the Command Center pill
      // must not sit on the identity rail, and no identity tab may be cut off.
      brandClearOfActions: !brandBox || !actionsBox || brandBox.right <= actionsBox.left + 1,
      pillClearOfNav: !hits(navBox, pillBox),
      navTabsFit: !navEl || navEl.scrollWidth <= navEl.clientWidth + 2 }
  };
}
function updateCharacterDetail(now) {
  if (!runtime || !characters || typeof characters.upgradeCharacterDetail !== 'function') return;
  if (now < detailLodNextAt) return;
  detailLodNextAt = now + 0.9;
  const hero = characters.rb && characters.rb.heroDetail && characters.rb.heroDetail.name;
  if (!hero) return;
  let best = null, bestD = Infinity;
  for (const ch of runtime.list) {
    if (!ch || ch.rbModel !== hero || !ch.group) continue;
    const d = Math.hypot((ch.renderX ?? ch.x) - camera.position.x, (ch.renderZ ?? ch.z) - camera.position.z);
    if (d < bestD) { bestD = d; best = ch; }
  }
  if (!best) return;
  // Hysteresis: full model only for a close shot; return to the lighter tier
  // after the camera leaves, so the budget is not held by an off-screen hero.
  if (bestD < 2.6 && best.detailLevel !== 'high') {
    Promise.resolve(characters.upgradeCharacterDetail(best, 'high')).catch(() => false);
  } else if (bestD > 6.2 && best.detailLevel === 'high') {
    Promise.resolve(characters.upgradeCharacterDetail(best, 'mid')).catch(() => false);
  }
}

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
  let measuredRawDt = dbg.lastTs ? now - dbg.lastTs : 0.016; dbg.lastTs = now;
  if (!(measuredRawDt > 0)) measuredRawDt = 0.001;
  const rawDt = Math.min(measuredRawDt, 0.1);
  const dt = rawDt > 0.06 ? 0.06 : rawDt;
  const animDt = rawDt;

  // 01C benchmark recorder: warm-up is excluded, then every raw frame delta,
  // draw call, triangle count, pass count and texture estimate is accumulated.
  const bm = dbg.bench;
  if (bm) {
    bm.elapsed += measuredRawDt;
    if (bm.elapsed >= bm.warmup && !bm.recording) { bm.recording = true; bm.samples = []; bm.triSamples = []; bm.drawSamples = []; }
    if (bm.recording) {
      bm.samples.push(measuredRawDt * 1000);
      if (realism) { bm.triSamples.push(realism.renderer.info.render.triangles); bm.drawSamples.push(realism.renderer.info.render.calls); }
      if (bm.elapsed >= bm.warmup + bm.duration) {
        const n = bm.samples.length || 1;
        const sorted = bm.samples.slice().sort((a, b) => a - b);
        const avgMs = bm.samples.reduce((a, b) => a + b, 0) / n;
        const stats = realism ? realism.stats() : null;
        dbg.benchResult = {
          profile: realism ? realism.profile.id : null,
          device: { ua: navigator.userAgent, dpr: window.devicePixelRatio, cores: navigator.hardwareConcurrency || 0, screen: [window.innerWidth, window.innerHeight] },
          warmupSec: bm.warmup, durationSec: bm.duration, frames: n,
          avgFps: +(1000 / Math.max(0.001, avgMs)).toFixed(1), avgFrameMs: +avgMs.toFixed(2),
          p50Ms: +sorted[Math.floor(n * 0.5)].toFixed(2), p95Ms: +sorted[Math.min(n - 1, Math.floor(n * 0.95))].toFixed(2),
          maxMs: +sorted[n - 1].toFixed(2),
          trianglesAvg: Math.round(bm.triSamples.reduce((a, b) => a + b, 0) / Math.max(1, bm.triSamples.length)),
          drawCallsAvg: Math.round(bm.drawSamples.reduce((a, b) => a + b, 0) / Math.max(1, bm.drawSamples.length)),
          renderPasses: stats ? stats.renderPasses : null, passNames: stats ? stats.passNames : [],
          textureMB: stats ? stats.textureMB : null, textures: stats ? stats.textures : null,
          profileStable: !(realism && realism.degraded), at: new Date().toISOString()
        };
        dbg.bench = null;
      }
    }
  }
  // frame timing
  dbg.acc += dt; dbg.frameCount++;
  if (realism) realism.sampleFrame(measuredRawDt);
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
  else if (cam.mode === 'screen') updateScreenFocus(rawDt);

  if (cam.mode !== 'transition' && state.transitioning) updateTransition(rawDt);

  if (runtime) {
    // Sampling priority needs the real camera: a distant worker held in a
    // close shot stays at full rate, while off-screen far bodies can step down.
    runtime.setViewContext({
      x: camera.position.x, y: camera.position.y, z: camera.position.z,
      tx: camLook.x, tz: camLook.z, fov: camera.fov, aspect: camera.aspect,
      width: window.innerWidth, height: window.innerHeight
    });
    runtime.update(measuredRawDt, measuredRawDt);
    updateCharacterDetail(now);
    // Eye adaptation: once the visitor is in the room the exposure follows the
    // measured frame brightness (paused in ?still captures and in benchmarks
    // so evidence frames stay comparable).
    if (realism && state.entered && !dbg.still && !dbg.bench) realism.stepEyeAdaptation(dt, now);
  }
  // 11C: footsteps follow real movement and stay silent while standing still.
  if (state.entered && roomAudio.ctx) {
    const fdx = camLook.x - camera.position.x, fdy = camLook.y - camera.position.y, fdz = camLook.z - camera.position.z;
    roomAudio.setListener(camera.position.x, camera.position.y, camera.position.z, fdx, fdy, fdz);
    const last = dbg._lastStepPos || { x: player.x, z: player.z, t: 0 };
    const moved = Math.hypot(player.x - last.x, player.z - last.z);
    dbg._lastStepPos = { x: player.x, z: player.z };
    if (moved > 0.04 && cam.mode === 'orbit' && !state.transitioning) {
      dbg._stepAcc = (dbg._stepAcc || 0) + moved;
      if (dbg._stepAcc >= 0.72) { dbg._stepAcc = 0; roomAudio.footstep(Math.min(2, moved / Math.max(0.001, animDt)), Math.sin(orbit.yaw) * 0.35); }
    } else if (moved <= 0.004) dbg._stepAcc = 0;
  }
  // Ambient department accents (keyboard, phone, espresso, murmur) fire near
  // the closest interactive desk/screen, so they follow nearby activity.
  if (state.entered && roomAudio.ctx && cam.mode === 'orbit' && !state.introActive && !state.transitioning) {
    accentTimer -= animDt;
    if (accentTimer <= 0) { accentTimer = 4.5 + Math.random() * 4.5; triggerAmbientAccent(); }
  }
  if (screenManager) screenManager.update(now, animDt);
  if (arch) arch.update(now, animDt);
  if (state.entered) updatePrompt();
  if (realism && runtime && runtime.list.length) realism.updateNpcContactShadows(runtime.list);

  renderAll();
  resolveWhiteProbe();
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

  const motionDebug = runtime.motionDebug;
  if (motionDebug && motionDebug.enabled) {
    if (motionDebug.characterId === null) {
      const first = runtime.list.find(c => !c.isPlayer) || runtime.player;
      if (first) motionDebug.characterId = first.id;
    }
    const selected = runtime.byId.get(motionDebug.characterId);
    if (selected && selected.bones) {
      selected.group.updateMatrixWorld(true);
      const B = selected.bones;
      const qAt = (from, to, color) => {
        const a = B[from] || (from.endsWith('Forearm') ? B[from.replace('Forearm', 'ForeArm')] : null);
        const b = B[to] || (to.endsWith('Forearm') ? B[to.replace('Forearm', 'ForeArm')] : null);
        if (!a || !b) return;
        a.getWorldPosition(_wv); if (!projectPoint(_wv.x, _wv.y, _wv.z, _p0)) return;
        b.getWorldPosition(_wv); if (!projectPoint(_wv.x, _wv.y, _wv.z, _p1)) return;
        ctx.strokeStyle = color; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(_p0.x, _p0.y); ctx.lineTo(_p1.x, _p1.y); ctx.stroke();
      };
      const dotAt = (bone, color, radius) => {
        if (!bone) return null;
        bone.getWorldPosition(_wv);
        if (!projectPoint(_wv.x, _wv.y, _wv.z, _p0)) return null;
        ctx.fillStyle = color;
        ctx.beginPath(); ctx.arc(_p0.x, _p0.y, radius, 0, Math.PI * 2); ctx.fill();
        return { x: _wv.x, y: _wv.y, z: _wv.z };
      };
      // Skeleton: spine/head green, legs amber, arms blue; knee/wrist markers.
      for (const [from, to, color] of [
        ['Hips', 'Spine', '#7dff9b'], ['Spine', 'Head', '#7dff9b'],
        ['Hips', 'LeftThigh', '#ffcb70'], ['LeftThigh', 'LeftLeg', '#ffcb70'], ['LeftLeg', 'LeftFoot', '#ffcb70'],
        ['Hips', 'RightThigh', '#ffcb70'], ['RightThigh', 'RightLeg', '#ffcb70'], ['RightLeg', 'RightFoot', '#ffcb70'],
        ['Bip01_L_UpperArm', 'Bip01_L_Forearm', '#70d8ff'], ['Bip01_L_Forearm', 'LeftHand', '#70d8ff'],
        ['Bip01_R_UpperArm', 'Bip01_R_Forearm', '#70d8ff'], ['Bip01_R_Forearm', 'RightHand', '#70d8ff']
      ]) qAt(from, to, color);
      // Contact points: toe (cyan) and heel (violet), pelvis (green), root (magenta).
      dotAt(B.LeftToe_End || B.Bip01_L_Toe0, '#35e8ff', 3);
      dotAt(B.RightToe_End || B.Bip01_R_Toe0, '#35e8ff', 3);
      dotAt(B.LeftFoot, '#b388ff', 3);
      dotAt(B.RightFoot, '#b388ff', 3);
      dotAt(B.LeftLeg, '#ffcb70', 2.5);
      dotAt(B.RightLeg, '#ffcb70', 2.5);
      dotAt(B.LeftHand, '#70d8ff', 2.5);
      dotAt(B.RightHand, '#70d8ff', 2.5);
      dotAt(B.Hips || B.Bip01_Pelvis, '#5cff8a', 4);
      if (projectPoint(selected.renderX ?? selected.x, selected.renderY || 0, selected.renderZ ?? selected.z, _p0)) {
        ctx.strokeStyle = 'rgba(255, 96, 210, 0.95)'; ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(_p0.x - 7, _p0.y); ctx.lineTo(_p0.x + 7, _p0.y);
        ctx.moveTo(_p0.x, _p0.y - 7); ctx.lineTo(_p0.x, _p0.y + 7);
        ctx.stroke();
      }
      // Hand targets (magenta) and actual fingertip/wrist link.
      for (const side of ['left', 'right']) {
        const target = selected.handTargets && selected.handTargets[side];
        const hand = B[side === 'left' ? 'LeftHand' : 'RightHand'];
        if (!target || !hand) continue;
        hand.getWorldPosition(_wv);
        if (!projectPoint(_wv.x, _wv.y, _wv.z, _p0) || !projectPoint(target.x, target.y, target.z, _p1)) continue;
        ctx.strokeStyle = '#ff72d2'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(_p0.x, _p0.y); ctx.lineTo(_p1.x, _p1.y); ctx.stroke();
        ctx.beginPath(); ctx.arc(_p1.x, _p1.y, 4, 0, Math.PI * 2); ctx.stroke();
      }
      // Gaze target line (white) if a valid attention point exists.
      if (selected.gazeTarget && selected.gazeTarget.visible && selected.gazeTarget.world) {
        const gw = selected.gazeTarget.world;
        const head = B.Head || B.Bip01_Head;
        if (head) {
          head.getWorldPosition(_wv);
          if (projectPoint(_wv.x, _wv.y, _wv.z, _p0) && projectPoint(gw.x, gw.y, gw.z, _p1)) {
            ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1;
            ctx.setLineDash([4, 4]);
            ctx.beginPath(); ctx.moveTo(_p0.x, _p0.y); ctx.lineTo(_p1.x, _p1.y); ctx.stroke();
            ctx.setLineDash([]);
            ctx.strokeRect(_p1.x - 4, _p1.y - 4, 8, 8);
          }
        }
      }
      // The selected seat's local cushion edges / back line.
      if (selected.seat) {
        const s = selected.seat, g = s.geometry || {};
        const cs = Math.cos(s.ry || 0), sn = Math.sin(s.ry || 0);
        const P = (lx, lz, y) => ({ x: s.x + lx * cs + lz * sn, y, z: s.z - lx * sn + lz * cs });
        const front = P(0, g.frontZ || 0.3, s.y), back = P(0, g.backZ || -0.25, s.y + (g.backHeight || 0.4));
        const l = P(-(g.cushionHalfWidth || 0.24), 0, s.y), r = P(g.cushionHalfWidth || 0.24, 0, s.y);
        if (projectPoint(front.x, front.y, front.z, _p0) && projectPoint(back.x, back.y, back.z, _p1)) {
          ctx.strokeStyle = '#ffb347'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(_p0.x, _p0.y); ctx.lineTo(_p1.x, _p1.y); ctx.stroke();
        }
        if (projectPoint(l.x, l.y, l.z, _p0) && projectPoint(r.x, r.y, r.z, _p1)) {
          ctx.strokeStyle = '#ffe066'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(_p0.x, _p0.y); ctx.lineTo(_p1.x, _p1.y); ctx.stroke();
        }
      }
      const action = selected.anim && selected.anim.current ? selected.anim.clip(selected.anim.current) : null;
      const raw = runtime.motionDiagnostics.report();
      const realClip = selected.anim && selected.anim.clipName ? selected.anim.clipName() : (action && action.getClip ? action.getClip().name : '-');
      const phase = selected.anim && selected.anim.phase ? selected.anim.phase().toFixed(2) : '0.00';
      const fc = selected.footContacts || {};
      const contact = (fc.L && fc.L.locked ? 'L:' + fc.L.mode + ' ' + (fc.L.lastSlip || 0).toFixed(3) : '') +
        (fc.R && fc.R.locked ? ' R:' + fc.R.mode + ' ' + (fc.R.lastSlip || 0).toFixed(3) : '');
      const lines = [
        'motion #' + selected.id + ' · ' + (selected.sm ? selected.sm.currentName : 'player') + ' · ' + (motionDebug.paused ? 'PAUSED (P/N)' : 'live (P pause)'),
        'state ' + (selected.sm ? selected.sm.time.toFixed(2) : '0.00') + 's · logical ' + (selected.anim ? selected.anim.current : '-') + ' · real clip ' + realClip,
        'clip t ' + (action ? action.time.toFixed(2) : '0.00') + 's · phase ' + phase + ' · weight ' + (action && action.getEffectiveWeight ? action.getEffectiveWeight().toFixed(2) : '-') + ' · speed ' + (selected.speed || 0).toFixed(2) + ' / ' + (selected.goal && selected.goal.speed ? selected.goal.speed.toFixed(2) : '-') + ' m/s',
        'raw frame ' + raw.rawFrameMs.p50 + '/' + raw.rawFrameMs.p95 + '/' + raw.rawFrameMs.max + ' ms · sim ' + runtime.time.toFixed(2) + 's · LOD 1/' + (selected.lodDiv || 1) + ' · cam ' + (Number.isFinite(selected.cameraDistance) ? selected.cameraDistance.toFixed(1) : '-') + 'm',
        'seat ' + (selected.seat ? selected.seat.id + ' ' + (selected.seat.phase || '') + ' · hip y ' + (selected.seat.y || 0).toFixed(2) : '-') +
          ' · contact ' + (contact.trim() || 'free') + ' · recovery ' + (selected.recoverCount || 0),
        'gaze ' + (selected.gazeTarget ? (selected.gazeTarget.target || 'idle') + ' yaw ' + (selected.gazeTarget.yaw || 0).toFixed(2) + ' head ' + (selected.gazeTarget.headYaw || 0).toFixed(2) + ' ' + (selected.gazeTarget.visible ? 'visible' : 'lost') : '-'),
        'intent ' + (selected.intent ? (selected.intent.taskId + ' · ' + (selected.intent.label || '')) : '-') +
          ' · yield ' + (selected.yieldInfo ? selected.yieldInfo.action + (selected.yieldInfo.blocking ? ' @' + selected.yieldInfo.blocking : '') : 'clear'),
        'M off · P pause/step clock · N one fixed step · colors: capsule blue, root pink, hips green, toes cyan, heels violet, targets magenta'
      ];
      const panelW = Math.min(w - 16, 390);
      const panelH = lines.length * 13 + 12;
      ctx.fillStyle = 'rgba(8, 12, 18, 0.88)'; ctx.fillRect(8, 8, panelW, panelH);
      ctx.font = '10px ui-monospace, Menlo, monospace'; ctx.fillStyle = '#fff';
      for (let i = 0; i < lines.length; i++) ctx.fillText(lines[i], 16, 23 + i * 13);
      ctx.lineWidth = 1;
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
      'raw frame ms p95 ' + info.frame.rawTiming.rawFrameMs.p95 + ' · max ' + info.frame.rawTiming.rawFrameMs.max + ' · fixed steps ' + info.frame.lastFixedSteps,
      'motion capture ' + (info.frame.rawTiming.capturing ? 'ON' : 'off') + ' · frames ' + info.frame.rawTiming.capturedFrames + ' · poses ' + info.frame.rawTiming.capturedPoses,
      'blue capsule · pink render root · green hips · feet green/amber · yellow nav · white workstation · diamond seat'
    ];
    ui.el.debugStats.textContent = lines.join('\n');
  }
}

/* Adaptive fallback steps the whole profile down one level, so what the user is
   told in the HUD is always what is actually rendering. */
function degradeGraphics() {
  if (!realism) return;
  // First a cheap, reversible step: cut far effects (dust, half shaft opacity,
  // distant decor, two extra casters) while contact shadows, face and near
  // motion stay at full quality. Only sustained low frames step the profile.
  if (!realism.farReduced) {
    if (realism.reduceFarEffects()) {
      dbg.farReduced = true;
      applyProfileToScene();
      ui.setQuality(profileReport());
      ui.toast('Far effects reduced to hold frame rate.', 3600);
      return;
    }
  }
  if (dbg.degraded) return;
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
  // configureRenderer/applyLighting reset toneMappingExposure to the authored
  // value; recalibrate so a profile change or adaptive step-down never blows
  // out the floor again.
  guardExposure();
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
  realism.degraded = false; realism.degradeReason = null; realism.farReduced = false;
  dbg.degraded = false; dbg.farReduced = false;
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
  if (cam.mode === 'tour' && !tourState.switching) exitTour(false);
  if (state.transitioning) forceEndTransition();
  if (ui.isInspectorOpen()) ui.closeInspector(false);
  state.inspecting = false;
  removeActiveLayout();
  applyIdentityVisuals(identity);
  activeRoomFocus = null;
  try { roomAudio.setScene(identity.id, identity.id === 'startupworld' ? target : 'all'); roomAudio.door(0); } catch (e) { /* noop */ }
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
  if (!STILL_MODE) guardExposure();
  return true;
}

/* =========================================================
   MOTION REVIEW SCENARIOS
   ========================================================= */
function motionScenarioInfo() {
  return Object.keys(MOTION_SCENARIOS).map(name => ({ name, identity: MOTION_SCENARIOS[name].identity, dept: MOTION_SCENARIOS[name].dept, label: MOTION_SCENARIOS[name].label }));
}
function stageMotionScenario(name, opts = {}) {
  const cfg = MOTION_SCENARIOS[name];
  if (!cfg || !runtime || !runtime.ready) return { ok: false, reason: 'unknown-scenario' };
  instantSwitch(cfg.identity, cfg.dept);
  const rt = runtime;
  const focus = cfg.pick(rt) || rt.player;
  if (!focus) return { ok: false, reason: 'no-subject' };
  // Deterministic starting pose for the selected subject from its real anchor
  // or patrol origin, not a random restage position.
  if (!focus.isPlayer) {
    let tx = focus.x, tz = focus.z;
    if (focus.seat) { tx = focus.seat.approach.x; tz = focus.seat.approach.z; }
    else if (focus.wps && focus.wps.length) { tx = focus.wps[0].x; tz = focus.wps[0].z; }
    rt.teleportChar(focus, tx, tz, true);
    rt._placeAgent(focus);
    if (focus.sm) {
      if (focus.seat) focus.sm.go(focus.sm.states.toSeat ? 'toSeat' : 'commute', true);
      else if (focus.sm.states.patrol) focus.sm.go('patrol', true);
    }
  }
  const view = opts.view || (name === 'product-desk' ? 'back' : name === 'corridor-pass' ? 'front' : 'side');
  const fx = Math.sin(focus.yaw || 0), fz = Math.cos(focus.yaw || 0);
  const rx = Math.cos(focus.yaw || 0), rz = -Math.sin(focus.yaw || 0);
  let ox, oz, camYaw, camDist;
  if (view === 'back') {
    ox = -fx * 1.3 + rx * 0.65; oz = -fz * 1.3 + rz * 0.65;
    camYaw = Math.atan2(-fx * 1.3, -fz * 1.3); camDist = 1.7;
  } else if (view === 'front') {
    ox = fx * 1.45 + rx * 0.45; oz = fz * 1.45 + rz * 0.45;
    camYaw = Math.atan2(fx, fz); camDist = 1.7;
  } else {
    ox = rx * 1.45 + fx * 0.15; oz = rz * 1.45 + fz * 0.15;
    camYaw = Math.atan2(rx, rz); camDist = 1.7;
  }
  // Put the visitor on walkable floor beside the subject, then frame from the
  // clear side with the real collision-avoiding orbit camera.
  const n = rt.nav.nearestPoint(focus.x + ox, focus.z + oz);
  const px = n.success ? n.point.x : focus.x + ox;
  const pz = n.success ? n.point.z : focus.z + oz;
  teleportPlayer(px, pz, 0);
  orbit.yaw = camYaw; orbit.pitch = 0.16; orbit.dist = camDist;
  cam.mode = 'orbit';
  // Frame the selected subject directly; snapOrbitCamera would reset the orbit
  // to the layout default and lose this scenario's side/back/front angle.
  const desired = orbitDesired();
  orbitLookTarget(camLook);
  const safe = runtime && runtime.cameraClearance ? runtime.cameraClearance(camLook, desired) : desired;
  camera.position.set(safe.x, safe.y, safe.z);
  camera.lookAt(camLook);
  camera.fov = baseFov(); camera.updateProjectionMatrix();
  rt.setMotionDebug({ enabled: opts.debug !== false, characterId: focus.id });
  if (opts.debug !== false) { dbg.debugOverlay = true; ui.setDebug(true); }
  if (opts.clean) { if (ui.el.hud) ui.el.hud.classList.add('is-hidden'); }
  else if (ui.el.hud) ui.el.hud.classList.remove('is-hidden');
  if (opts.capture) {
    const started = rt.startMotionCapture({
      label: opts.label || cfg.label, seed: opts.seed ?? 1, scenario: name,
      characterId: focus.id
    });
    return { ok: true, scenario: name, focus: focus.id, role: focus.role, view, camera: { yaw: orbit.yaw, pitch: orbit.pitch, dist: orbit.dist }, started };
  }
  return { ok: true, scenario: name, focus: focus.id, role: focus.role, view, camera: { yaw: orbit.yaw, pitch: orbit.pitch, dist: orbit.dist } };
}

/* ---------------- character validation & performance budget ---------------- */
function rendererPerfInfo() {
  const info = renderer && renderer.info ? renderer.info : null;
  let heapMB = null;
  try {
    if (typeof performance !== 'undefined' && performance.memory && performance.memory.usedJSHeapSize) {
      heapMB = +(performance.memory.usedJSHeapSize / 1048576).toFixed(1);
    }
  } catch (e) { /* WebKit has no heap counter */ }
  return {
    drawCalls: info && info.render ? info.render.calls : null,
    triangles: info && info.render ? info.render.triangles : null,
    textures: info && info.memory ? info.memory.textures : null,
    geometries: info && info.memory ? info.memory.geometries : null,
    fps: dbg.fps || null,
    heapMB
  };
}

function oneRoomPerfBudgetReport() {
  if (!runtime) return null;
  const prof = runtime.profile ? runtime.profile.id : 'low';
  const perf = runtime.perfReport(rendererPerfInfo());
  const evalRes = evaluatePerfBudget(prof, perf.measured);
  return {
    profile: prof, measured: perf.measured, times: perf.times,
    rows: evalRes.rows, passed: evalRes.passed, measuredRows: evalRes.measured,
    failed: evalRes.failed, withinBudget: evalRes.withinBudget, unmeasured: evalRes.unmeasured,
    crowd: perf.crowd, skinnedTriangles: perf.skinnedTriangles, meshes: perf.meshes,
    scalability: scalabilityProfiles(), budgets: PERF_BUDGETS, fps: perf.fps
  };
}

async function runCharacterValidationOnRoom(opts = {}) {
  if (!runtime || !runtime.ready) return { ok: false, reason: 'runtime-not-ready', checks: [] };
  const prev = { identity: state.identityId, dept: state.deptId };
  let switched = false;
  if (prev.identity !== 'startup' || prev.dept !== 'all') {
    switched = instantSwitch('startup', 'all');
  }
  try {
    const report = await runCharacterValidation(runtime, Object.assign({}, opts, { rendererInfo: rendererPerfInfo }));
    if (switched) { try { instantSwitch(prev.identity, prev.dept); } catch (e) { /* noop */ } }
    report.evidenceFiles = [];
    report.savedAt = new Date().toISOString();
    if (switched) report.restoredLayout = prev;
    lastValidation = report;
    try { localStorage.setItem('character.validation.v1', JSON.stringify(report)); } catch (e) { /* storage full */ }
    return report;
  } catch (e) {
    // Never leave the room on the validation layout if a check throws.
    if (switched) { try { instantSwitch(prev.identity, prev.dept); } catch (e2) { /* noop */ } }
    throw e;
  }
}

async function runPerfProfileSweep() {
  if (!runtime) return [];
  const prev = runtime.profile || null;
  const rows = [];
  for (const id of ['low', 'medium', 'high']) {
    runtime.applyProfile(getProfile(id));
    runtime.simulate(1.2);
    const perf = runtime.perfReport(rendererPerfInfo());
    const ev = evaluatePerfBudget(id, perf.measured);
    rows.push({
      profile: id, at: new Date().toISOString(), measured: perf.measured, times: perf.times,
      rows: ev.rows, passed: ev.passed, measuredRows: ev.measured,
      failed: ev.failed, withinBudget: ev.withinBudget,
      crowd: perf.crowd, skinnedTriangles: perf.skinnedTriangles, fps: perf.fps
    });
  }
  if (prev) runtime.applyProfile(prev);
  lastPerfSweep = rows;
  try { localStorage.setItem('character.perf.v1', JSON.stringify({ at: new Date().toISOString(), rows, scalability: scalabilityProfiles() })); } catch (e) { /* storage full */ }
  return rows;
}

function attachValidationEvidence(files = []) {
  if (!lastValidation) return false;
  lastValidation.evidenceFiles = Array.isArray(files) ? files.map(String) : [];
  try { localStorage.setItem('character.validation.v1', JSON.stringify(lastValidation)); } catch (e) { /* storage full */ }
  return true;
}

let validationUiBusy = false;
async function runValidationFromUi() {
  if (validationUiBusy) return false;
  validationUiBusy = true;
  try {
    if (ui) ui.toast('Running the 20 character checks…', 2600);
    const rep = await runCharacterValidationOnRoom();
    if (ui) ui.toast('Character validation: ' + rep.pass + '/' + rep.count + ' passed' + (rep.fail ? ' (' + rep.fail + ' failed)' : ''), 3800);
    try { window.location.href = 'character-dashboard.html'; } catch (e) { /* noop */ }
    return rep;
  } catch (e) {
    if (ui) ui.toast('Character validation failed: ' + String(e && (e.message || e)), 4200);
    return null;
  } finally { validationUiBusy = false; }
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
  focusStartupRoom: (roomId) => focusStartupRoom(roomId),
  get roomFocus() { return activeRoomFocus; },
  setTimeOfDay: (mode) => {
    if (!arch) return null;
    const r = arch.applyTimeOfDay(mode);
    if (ui && ui.setTimeUI) ui.setTimeUI(arch.timeHour);
    if (state.identityId) { timeByScene[state.identityId] = +arch.timeHour.toFixed(2); try { localStorage.setItem(TIME_KEY, JSON.stringify(timeByScene)); } catch (e) { /* noop */ } }
    return r;
  },
  setTimeHour: (h) => setRoomTime(h),
  get timeOfDay() { return arch ? arch.timeOfDay : null; },
  get timeHour() { return arch ? arch.timeHour : 12; },
  /* AAA NPC pass: bullet time, eye adaptation, NPC motion warping and jumps. */
  setTimeScale: (v) => (runtime ? runtime.setTimeScale(v) : null),
  get timeScale() { return runtime ? runtime.timeScale : 1; },
  bulletTime: (on) => setBulletTime(on),
  jump: (ch, opts) => (runtime ? runtime.requestJump(ch, opts || {}) : false),
  warpChar: (ch, opts) => (runtime ? runtime.warpChar(ch, opts || {}) : false),
  directionReport: () => (runtime ? runtime.directionReport() : null),
  eyeAdaptation: () => (realism ? realism.eyeAdaptationState() : null),
  setEyeAdaptation: (on) => (realism ? realism.setEyeAdaptation(on) : null),
  setAmbience: (identityId, roomId) => { roomAudio.setScene(identityId, roomId); return roomAudio.snapshot(); },
  get tour() {
    return {
      start: (i = 0) => startGuidedTour(i),
      next: () => tourGo(1),
      prev: () => tourGo(-1),
      exit: () => exitTour(false),
      get active() { return tourState.active; },
      get index() { return tourState.index; },
      get total() { return buildTourStops().length; },
      get duration() { return buildTourStops().length * (tourState.stopDuration || 6); },
      get stop() {
        const st = tourState.stops && tourState.stops[tourState.index];
        return st ? { identityId: st.identityId, deptId: st.deptId, title: st.title } : null;
      }
    };
  },
  get presets() {
    return {
      list: () => presetList.map((p) => Object.assign({}, p)),
      save: (name) => saveRoomPreset(name),
      load: (id) => loadRoomPreset(id),
      remove: (id) => { presetList = presetList.filter((x) => x.id !== id); savePresets(presetList); ui.setPresetList(presetList); return true; },
      rename: (id, name) => {
        const p = presetList.find((x) => x.id === id); if (!p) return false;
        p.name = String(name || '').trim().slice(0, 40) || p.name;
        savePresets(presetList); ui.setPresetList(presetList); return true;
      },
      share: () => shareRoomLink(),
      capture: () => captureRoomState(),
      apply: (ps) => applyRoomState(ps),
      hash: () => encodeRoomHash(captureRoomState()),
      decode: (h) => decodeRoomHash(h)
    };
  },
  get audio() {
    return {
      snapshot: () => roomAudio.snapshot(),
      setMuted: (m) => { roomAudio.setMuted(m); return roomAudio.snapshot(); },
      setVolume: (v) => { roomAudio.setVolume(v); return roomAudio.snapshot(); },
      duck: (on) => { roomAudio.duck(on); return roomAudio.snapshot(); },
      start: () => roomAudio.start(),
      spatial: (kind, x, y, z, opts) => roomAudio.spatial(kind, x, y, z, opts || {}),
      setListener: (x, y, z, fx, fy, fz) => { roomAudio.setListener(x, y, z, fx, fy, fz); return roomAudio.snapshot().spatial.listener; },
      occluded: (ax, ay, az, bx, by, bz) => (runtime ? runtime.audioOccluded(ax, ay, az, bx, by, bz) : false),
      event: (name) => { if (typeof roomAudio[name] === 'function') { roomAudio[name](); return true; } return false; }
    };
  },
  get pbr() { return pbrReport(); },
  get sync() {
    const ensure = () => (syncClient || (syncClient = new SyncClient({ role: 'owner' })));
    return {
      connect: (baseUrl, token, role, projectId) => { syncClient = new SyncClient({ baseUrl: baseUrl || '', token: token || '', role: role || 'owner', projectId: projectId || 'petros-labs' }); return syncClient.snapshot(); },
      state: () => ensure().snapshot(),
      localEvent: (type, data) => ensure().localEvent(type, data || {}),
      push: () => ensure().push(),
      pull: (since) => ensure().pull(since || 0),
      resolveConflict: (choice) => ensure().resolveConflict(choice || 'server'),
      events: () => ensure().events.slice()
    };
  },
  get qa() {
    return {
      manifest: () => ({ summary: manifestSummary(), records: ASSET_MANIFEST }),
      validateManifest: (records) => validateAssetManifest(records || ASSET_MANIFEST),
      proveMissingLicenceRejected: () => validateAssetManifest([{ path: 'assets/probe.bin', author: 'x', license: '', licenseUrl: 'https://example.invalid', rawRedistribution: true, attribution: 'none', destination: 'published' }]),
      hashLocalAssets: (baseUrl) => hashLocalAssets(baseUrl || ''),
      frames: () => qaFrames(),
      building: () => validateBuildingSpec(STARTUP_ROOMS),
      day: () => runDayMatrix(),
      workday: (role, opts) => simulateWorkday(role, opts || {}),
      outputs: (role) => roomOutputs.snapshot(role || null),
      setOutput: (roomId, data, role) => roomOutputs.set(roomId, data, role || 'owner'),
      clearOutput: (roomId, role) => roomOutputs.clear(roomId, role || 'owner'),
      passInfo: () => (realism ? realism.framePassInfo() : null),
      textureReport: (limit = 12) => (realism ? realism.textureReport(limit) : null),
      whiteFraction: () => requestWhiteProbe(),
      uiOverlaps: () => motionUiRectReport(),
      eyeAdapt: () => (realism ? realism.sampleEyeAdaptation() : null),
      direction: () => (runtime ? runtime.directionReport() : null),
      warpLog: () => (runtime ? runtime.warpLog.slice(-8) : []),
      jumpLog: () => (runtime ? runtime.jumpLog.slice(-8) : []),
      cameraClear: () => {
        const target = orbitLookTarget(new THREE.Vector3());
        const desired = orbitDesired();
        const t0 = performance.now();
        camRayAt = -1e9;
        const g = orbitShotFor(target);
        const ms = +(performance.now() - t0).toFixed(2);
        let inside = 0;
        for (let i = 0; i < cameraBoxes.length; i++) {
          const b = cameraBoxes[i];
          if (g.x > b.minX + 0.05 && g.x < b.maxX - 0.05 && g.y > b.minY + 0.05 && g.y < b.maxY - 0.05 && g.z > b.minZ + 0.05 && g.z < b.maxZ - 0.05) inside++;
        }
        return {
          boxes: cameraBoxes.length, castMs: ms, inside,
          desired: [+desired.x.toFixed(2), +desired.y.toFixed(2), +desired.z.toFixed(2)],
          goal: [+g.x.toFixed(2), +g.y.toFixed(2), +g.z.toFixed(2)],
          cam: [+camera.position.x.toFixed(2), +camera.position.y.toFixed(2), +camera.position.z.toFixed(2)],
          target: [+target.x.toFixed(2), +target.y.toFixed(2), +target.z.toFixed(2)],
          dist: +target.distanceTo(g).toFixed(2)
        };
      },
      benchmark: () => dbg.benchResult,
      startBenchmark: (opts = {}) => {
        const warmup = opts.warmup !== undefined ? +opts.warmup : 30;
        const duration = opts.duration !== undefined ? +opts.duration : 120;
        dbg.benchResult = null;
        dbg.bench = { warmup, duration, elapsed: 0, recording: false, samples: [], triSamples: [], drawSamples: [], startedAt: new Date().toISOString() };
        return { started: true, warmup, duration };
      },
      cancelBenchmark: () => { dbg.bench = null; return true; },
      probeRoom: (roomId) => {
        if (!realism) return null;
        const v = QA_ROOM_VIEWS[roomId]; if (!v) return null;
        return !!realism.captureRoomProbe(roomId, { x: v.center.x, y: 1.6, z: v.center.z });
      },
      interactionBounds: () => focusedInteractions().map((i) => i.spec.title)
    };
  },
  enter: () => onEnterRoom(),
  setIdentity: (id) => { if (!state.entered) return instantSwitch(id, 'all'); onIdentityClick(id); return true; },
  setDepartment: (deptId) => { if (!state.entered) return instantSwitch(state.identityId, deptId); onDepartmentClick(deptId); return true; },
  switchInstant: (identityId, deptId) => {
    const ok = instantSwitch(identityId, deptId);
    // Programmatic layout switching exposes the room immediately (tests, presets
    // and deep links); the interactive gate flow still owns first entry.
    if (ok && !state.entered) { try { ui.hideGate(); } catch (e) { /* noop */ } }
    return ok;
  },
  teleport: (x, z) => { teleportPlayer(x, z, player.yaw); snapOrbitCamera(); },
  look: (yaw, pitch, dist) => { if (yaw !== undefined) orbit.yaw = yaw; if (pitch !== undefined) orbit.pitch = pitch; if (dist !== undefined) orbit.dist = dist; },
  interactNearest: (maxDist = 12) => {
    let best = null, bd = maxDist;
    for (const it of focusedInteractions()) { const d = Math.hypot(it.position.x - player.x, it.position.z - player.z); if (d < bd) { bd = d; best = it; } }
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
  get interactions() { return focusedInteractions().map(i => ({ title: i.spec.title, x: +i.position.x.toFixed(2), z: +i.position.z.toFixed(2) })); },
  get charactersInfo() { return runtime ? { available: characters ? characters.available : false, clips: characters ? Object.keys(characters.clips) : [], animationMode: characters ? characters.animationMode : null, cast: characters ? characters.castInfo : null, engineReady: runtime.ready, nav: runtime.navResult, characters: runtime.snapshot().chars } : null; },
  /* Ticket da04aa75: scanned CC0 furniture models (state, triangles, instance count). */
  get furnitureModels() { return furnitureModelReport(); },
  get workforce() { return runtime ? runtime.workforceReport() : null; },
  get roster() { return EMPLOYEES.map(e => ({ id: e.id, name: e.name, profession: e.profession, title: e.title, dept: e.dept, persona: e.persona, personality: e.personality, expertise: e.expertise, goals: e.goals })); },
  /* People panel: the live cast of the room with their details and skills. */
  get people() { return npcPeopleList().map((p) => ({ id: p.id, name: p.name, job: p.job, profession: p.profession, room: p.room, level: p.level, status: p.status, skills: p.skills.slice(), customSkills: p.customSkills.slice() })); },
  openPeople: () => { if (peopleUI) peopleUI.open(); return !!(peopleUI && peopleUI.isOpen()); },
  closePeople: () => { if (peopleUI) peopleUI.close(); return false; },
  openReviewDesk: () => { if (reviewDesk) reviewDesk.open(); return !!(reviewDesk && reviewDesk.isOpen()); },
  closeReviewDesk: () => { if (reviewDesk) reviewDesk.close(); return false; },
  openCharacterLab: () => openCharacterLab(),
  /* Smart-object interactions (ticket 740f7efd): anchors, doors, props,
     interaction log and a direct start/cancel entry for QA and automation. */
  interactions: () => runtime ? runtime.interactionReport() : null,
  interactionAnchors: () => runtime ? runtime.interactionAnchors.map((a) => Object.assign({}, a)) : [],
  startInteraction: (ch, kind, opts) => runtime ? runtime.startInteraction(ch, kind, opts) : false,
  cancelInteraction: (ch, reason) => runtime ? runtime.cancelInteraction(ch, reason) : false,
  doors: () => runtime ? runtime.doorSnapshot() : null,
  openDoor: (id) => runtime ? runtime.updateDoor(id, true) : false,
  closeDoor: (id) => runtime ? runtime.updateDoor(id, false) : false,
  /* Facial expression automation and live face rig report (ticket a0ea733b). */
  setExpression: (ch, name, weight, opts) => runtime ? runtime.setEmotion(ch, name, weight, opts) : false,
  faceReport: () => runtime ? runtime.faceReport() : null,
  /* Character reaction physics (ticket 8f63c4a9): hit impulses, stumble,
     collision-safe fall and get-up, secondary-motion report. */
  hit: (ch, kind, opts) => runtime ? runtime.hit(ch, kind, opts) : false,
  fall: (ch, opts) => runtime ? runtime.fall(ch, opts) : false,
  getUp: (ch) => runtime ? runtime.getUp(ch) : false,
  reactionReport: () => runtime ? runtime.reactionReport() : null,
  /* Crowd LOD, simulation budgets, density and variation (ticket ee59505c). */
  setCrowdDensity: (density) => runtime ? runtime.setCrowdDensity(density) : null,
  crowdReport: () => runtime ? runtime.crowdReport() : null,
  variationReport: () => runtime ? runtime.variationReport() : null,
  /* Utility AI routines and situational reactions (ticket 2ec66f69). */
  utilityReport: () => runtime ? runtime.utilityReport() : null,
  /* Character validation suite (20 mission checks) and performance budgets (ticket 8575b17e). */
  characterChecks: () => CHARACTER_CHECKS.map((c) => Object.assign({}, c)),
  runCharacterValidation: (opts) => runCharacterValidationOnRoom(opts || {}),
  lastValidation: () => lastValidation,
  attachValidationEvidence: (files) => attachValidationEvidence(files),
  perfBudgetReport: () => oneRoomPerfBudgetReport(),
  runPerfProfileSweep: () => runPerfProfileSweep(),
  setCharacterProfile: (id) => {
    if (!runtime) return null;
    const p = getProfile(id);
    runtime.applyProfile(p);
    return p.id;
  },
  lastPerfSweep: () => lastPerfSweep.slice(),
  characterPerfReport: () => (runtime ? runtime.perfReport(rendererPerfInfo()) : null),
  setRoomClockHour: (hour) => runtime ? runtime.setRoomClockHour(hour) : null,
  roomClockHour: () => runtime ? runtime.roomClockHour() : null,
  setHazard: (hazard) => runtime ? runtime.setHazard(hazard) : null,
  clearHazard: () => runtime ? runtime.clearHazard() : false,
  groupActivity: (kind, opts) => runtime ? runtime.startGroupActivity(kind, opts) : null,
  situation: (kind, opts) => {
    if (!runtime) return false;
    const o = opts || {};
    if (kind === 'hazard' || kind === 'danger') { runtime.setHazard(o); return true; }
    if (kind === 'clear-hazard') return runtime.clearHazard();
    if (kind === 'follow' && o.char === undefined && o.charId === undefined && o.leaderId !== undefined) {
      return runtime.startGroupActivity('follow', o);
    }
    const target = o.char !== undefined ? o.char : (o.charId !== undefined ? o.charId : null);
    if (target === null) return false;
    return runtime.triggerSituation(target, kind, o);
  },
  get reviewDesk() { return reviewDesk ? reviewDesk.snapshot() : null; },
  addNpcSkill: (profileId, skill) => addNpcSkill(profileId, skill),
  removeNpcSkill: (profileId, skill) => removeNpcSkill(profileId, skill),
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
      verifyDeliverable: (taskId, deliverableId, opts) => ws.tasks.verifyDeliverable(taskId, deliverableId, opts || {}),
      deliverableDiff: (taskId, fromVersion, toVersion) => ws.tasks.deliverableDiff(taskId, fromVersion || null, toVersion || null),
      exportDeliverable: (taskId, deliverableId) => ws.tasks.exportDeliverable(taskId, deliverableId || null),
      addDeliverable: (taskId, d) => ws.tasks.addDeliverable(taskId, d || {}),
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
      ensureBlueprint: (opts) => org.ensureBlueprint(opts || {}),
      reanalyzeBlueprint: (opts) => org.reanalyzeBlueprint(opts || {}),
      blueprint: () => org.blueprint,
      blueprintSummary: () => org.blueprintSummary(),
      speak: (role, text) => org.speak(role, text),
      cancelSpeech: () => org.cancelSpeech(),
      voice: () => org.voiceCaps(),
      live: () => org.liveStaff(),
      reset: () => org.reset(),
      openHQ: () => { if (startupUI) startupUI.openPanel(); return !!(startupUI && startupUI.panelOpen); },
      closeHQ: () => { if (startupUI) startupUI.closePanel(); return true; },
      setTab: (tab) => { if (startupUI) startupUI.setTab(tab); return !!(startupUI && startupUI.tab === tab); },
      selectRole: (role) => { if (startupUI) startupUI.selectRole(role); return !!(startupUI && startupUI.selectedRole === role); },
      setRoomOutput: (roomId, data, role) => org.setRoomOutput(roomId, data || {}, role || 'owner'),
      roomOutput: (roomId, role) => org.roomOutput(roomId, role || null),
      roomOutputs: (role) => org.roomOutputs(role || null),
      clearRoomOutput: (roomId, role) => org.clearRoomOutput(roomId, role || 'owner'),
      exportBackup: () => org.exportBackup(),
      importBackup: (raw, opts) => org.importBackup(raw, opts || {}),
      privacyReport: () => org.privacyReport(),
      setPrivateFact: (role, text) => { const f = org.rememberFact(role, 'private', text); org.save(); return f; },
      runDayMatrix: () => runDayMatrix(),
      workday: (role, opts) => simulateWorkday(role, opts || {}),
      liveBar: () => (org.workflow && org.workflow.liveBar) || null,
      ui: () => ({ mounted: !!startupUI, open: !!(startupUI && startupUI.panelOpen), tab: startupUI ? startupUI.tab : null, selectedRole: startupUI ? startupUI.selectedRole : null, ttsOn: !!(startupUI && startupUI.ttsOn) }),
      os: () => (startupOS ? startupOS.api() : null)
    };
  },
  /* Autonomous Startup Operating System — full API (same facade as startup.os()). */
  get os() { return startupOS ? startupOS.api() : null; },
  openCommandCenter: () => { if (osUI) osUI.openPanel(); return !!(osUI && osUI.panelOpen); },
  closeCommandCenter: () => { if (osUI) osUI.closePanel(); return !(osUI && osUI.panelOpen); },
  get commandCenter() { return osUI ? { mounted: true, open: !!osUI.panelOpen, tab: osUI.tab, setTab: (t) => osUI.setTab(t) } : { mounted: false, open: false, tab: null, setTab: () => false }; },
  get runtime() { return runtime; },
  get snapshot() { return runtime ? runtime.snapshot() : null; },
  get navInfo() { return runtime ? runtime.snapshot().nav : null; },
  get motion() {
    return {
      report: () => runtime ? runtime.motionDiagnostics.report() : null,
      startCapture: (opts) => runtime ? runtime.startMotionCapture(opts || {}) : { started: false, reason: 'runtime-unavailable' },
      stopCapture: () => runtime ? runtime.stopMotionCapture() : null,
      replay: (trace) => runtime ? runtime.replayMotionCapture(trace) : { ok: false, reason: 'runtime-unavailable' },
      startReplay: (trace, opts) => runtime ? runtime.startMotionReplay(trace, opts || {}) : { ok: false, reason: 'runtime-unavailable' },
      stepReplay: (n) => runtime ? runtime.stepMotionReplay(n || 1) : { ok: false, reason: 'runtime-unavailable' },
      stopReplay: () => runtime ? runtime.stopMotionReplay() : false,
      replayState: () => runtime ? runtime.motionReplayInfo() : { active: false },
      compare: (a, b) => runtime ? runtime.motionDiagnostics.compareCaptures(a || runtime.motionDiagnostics.snapshot(), b) : { comparable: false },
      frame: (index, trace) => runtime ? runtime.inspectMotionFrame(index, trace) : null,
      step: (n) => runtime ? runtime.stepMotionDebug(n || 1) : null,
      pause: (p) => runtime ? runtime.setMotionPaused(p === undefined ? true : p) : false,
      resetInterpolation: () => runtime ? runtime.resetInterpolationHistory() : 0,
      foot: () => runtime ? runtime.footMetric() : null,
      debug: (opts) => {
        if (!runtime) return null;
        const res = runtime.setMotionDebug(opts || {});
        if (runtime.motionDebug.enabled) { dbg.debugOverlay = true; ui.setDebug(true); }
        return res;
      },
      scenario: (name, opts) => stageMotionScenario(name, opts || {}),
      scenarios: () => motionScenarioInfo(),
      captureScenario: (name, opts) => stageMotionScenario(name, Object.assign({ capture: true }, opts || {}))
    };
  },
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
  seatKind: (kind, opts) => (runtime ? runtime.seatKind(kind, opts || {}) : null),
  addDynamicBox: (x, z, hw, hh, hd, ry = 0) => {
    if (!runtime || !runtime.ready) return null;
    const e = runtime.physics.addDynamicBox(x, z, hw, hh, hd, ry);
    return e ? { x, z, hw, hh, hd, ry } : null;
  },
  get screenManager() { return screenManager; },
  /* Live boards: every screen and whiteboard is drawn from real room state and
     can be zoomed into with a process check. */
  get boards() { return screenManager ? screenManager.snapshot() : []; },
  get boardPanelOpen() { return !!(boardUI && boardUI.isOpen()); },
  get boardFocus() { return cam.mode === 'screen' && cam.screen ? { itemId: cam.screen.itemId, title: cam.screen.item && cam.screen.item.spec ? cam.screen.item.spec.title : null } : null; },
  openBoard: (screenId) => openBoardById(screenId),
  closeBoard: () => closeBoardFocus(),
  boardProcess: (itemOrId) => {
    const it = typeof itemOrId === 'string' ? (screenManager && screenManager.itemForId(itemOrId)) : itemOrId;
    return it ? boardProcessData(it, { log: false }) : null;
  },
  liveBoardData: (spec) => liveBoardProvider(spec || {}),
  get renderer() { return renderer; },
  get scene() { return scene; },
  get camera() { return camera; },
  get characters() { return characters; },
  get realism() { return realism; },
  get layouts() { return { identity: state.identityId, dept: state.deptId, mode: activeLayout ? activeLayout.mode : null, screens: activeLayout ? activeLayout.screens.length : 0 }; }
};
