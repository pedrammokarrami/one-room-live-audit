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
import { UI } from './ui.js';
import { IDENTITIES, getIdentity, getDept, ORDER } from './data.js';
import { setTextureAnisotropy, setTextureRenderer, setTextureQualityScale, setTextureRoughnessMaps, textureRegistryBytes } from './textures.js';
import { probeCapabilities, decideProfile, getProfile, describeProfile, readStoredOverride, storeOverride } from './quality.js';
import { RealismEngine } from './realism.js';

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

const dbg = { fps: 0, frameCount: 0, acc: 0, lastTs: 0, errors: [], warnings: [], ready: false, clips: [], characters: null, drawCalls: 0, timing: {} };
window.addEventListener('error', (ev) => { dbg.errors.push(String(ev.message || ev.error || 'error')); });
window.addEventListener('unhandledrejection', (ev) => { dbg.errors.push(String(ev.reason || 'rejection')); });
/* Named load marks so boot cost is measurable instead of guessed. */
const T0 = (typeof performance !== 'undefined' ? performance.now() : 0);
function mark(name) { dbg.timing[name] = Math.round((typeof performance !== 'undefined' ? performance.now() : 0) - T0); }

let renderer, scene, camera, realism, caps, profileInfo;
let mats, K, arch, screenManager, characters;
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
  onHelpClose: () => { state.helpOpen = false; }
});
ui.setupIdentityNav(IDENTITIES);
ui.setIdentity(getIdentity('startup'), 'all');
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
  characters = new CharacterSystem(scene, renderer);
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

  const identity = getIdentity('startup');
  applyIdentityVisuals(identity);
  if (characters.available) {
    characters.spawnMain(identity);
    player.group = characters.main.group;
  }
  ui.setLoading(0.92, 'Furnishing ten worlds');
  await nextFrame();

  activateInitialLayout(identity, 'all');
  mark('layout');
  state.identityId = identity.id; state.deptId = 'all';
  ui.setIdentity(identity, 'all');
  state.ready = true; dbg.ready = true;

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
  if (characters && characters.main && characters.main.group) characters.main.group.visible = q.get('character') === '1';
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
  if (characters && characters.available && characters.main) characters.setMainIdentity(identity);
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
  const npcRoot = new THREE.Group(); npcRoot.name = 'LayoutPeople';
  scene.add(furnRoot); scene.add(npcRoot);
  const castLimit = realism.profile.cast.shadowCastLimit;
  const maxNpc = realism.profile.cast.maxNpc;
  if (characters && characters.available) characters.spawnNPCs(npcRoot, built.characters, identity, { castLimit, maxNpc });
  screenManager.setActive(built.screens);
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
    furnRoot, npcRoot, colliders: built.colliders, interactions, screens: built.screens, lights: built.lights,
    spawn: built.spawn, view: built.view || null, characters: built.characters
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
    if (activeLayout.furnRoot) {
      // Merged batches and per-layout pieces go; cached kit geometries stay.
      const geos = new Set();
      activeLayout.furnRoot.traverse(o => { if (o.isMesh && o.geometry && !(o.geometry.userData && o.geometry.userData.shared)) geos.add(o.geometry); });
      for (const g of geos) { try { g.dispose(); } catch (e) { /* noop */ } }
      if (activeLayout.furnRoot.parent) activeLayout.furnRoot.parent.remove(activeLayout.furnRoot);
    }
    if (activeLayout.npcRoot && activeLayout.npcRoot.parent) activeLayout.npcRoot.parent.remove(activeLayout.npcRoot);
    activeLayout = null;
  }
  activeInteractions = []; promptTarget = null; promptId = null; hidePrompt();
  if (characters) characters.clearNPCs();
}

function activateInitialLayout(identity, deptId) {
  removeActiveLayout();
  activeLayout = createLayout(identity, deptId);
  activeInteractions = activeLayout.interactions;
  teleportPlayer(activeLayout.spawn.x, Math.min(activeLayout.spawn.z, 4.2), 0);
}

function teleportPlayer(x, z, ry = 0) {
  player.x = x; player.z = z; player.yaw = ry; player.vx = 0; player.vz = 0;
  if (player.group) { player.group.position.set(x, 0, z); player.group.rotation.y = ry + Math.PI; }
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
  if (player.group) player.group.rotation.y = player.yaw + Math.PI;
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
    drag = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, moved: 0, type: ev.pointerType };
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
      drag = null; try { canvas.releasePointerCapture(ev.pointerId); } catch (e) { /* noop */ }
      canvas.style.cursor = 'grab';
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
      if (ui.isHelpOpen()) { ui.closeHelp(); return; }
      if (ui.isInspectorOpen()) { ui.closeInspector(true); return; }
      if (cam.mode === 'tour') { exitTour(true); return; }
      return;
    }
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

function resolveCollisions(px, pz) {
  const r = player.radius;
  px = clamp(px, -13.35, 13.35); pz = clamp(pz, -8.35, 8.5);
  const cols = activeLayout ? activeLayout.colliders : [];
  for (let iter = 0; iter < 2; iter++) {
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i]; const cos = Math.cos(c.ry || 0), sin = Math.sin(c.ry || 0);
      const dx = px - c.x, dz = pz - c.z;
      let lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
      const qx = clamp(lx, -c.hw, c.hw), qz = clamp(lz, -c.hd, c.hd);
      let ox = lx - qx, oz = lz - qz; const d2 = ox * ox + oz * oz;
      if (d2 < r * r) {
        if (d2 > 1e-8) { const d = Math.sqrt(d2); const p = (r - d) / d; ox *= p; oz *= p; }
        else {
          const ex = c.hw - Math.abs(lx), ez = c.hd - Math.abs(lz);
          if (ex < ez) { ox = (lx >= 0 ? 1 : -1) * (ex + r); oz = 0; }
          else { ox = 0; oz = (lz >= 0 ? 1 : -1) * (ez + r); }
        }
        lx += ox; lz += oz;
        px = c.x + lx * cos + lz * sin; pz = c.z - lx * sin + lz * cos;
      }
    }
    px = clamp(px, -13.35, 13.35); pz = clamp(pz, -8.35, 8.5);
  }
  return [px, pz];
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

function updatePlayer(dt) {
  const raw = readRawInput();
  const movingIntent = raw.mag > 0.18;
  if (state.inspecting) {
    if (movingIntent && cam.mode === 'orbit' && !state.transitioning) { ui.closeInspector(false); state.inspecting = false; }
  }
  const canMove = state.entered && cam.mode === 'orbit' && !state.transitioning && !state.inspecting && !state.introActive && !ui.isHelpOpen() && !state.helpOpen;
  let tvx = 0, tvz = 0;
  if (canMove && movingIntent) {
    const fwdX = -Math.sin(orbit.yaw), fwdZ = -Math.cos(orbit.yaw);
    const rightX = Math.cos(orbit.yaw), rightZ = -Math.sin(orbit.yaw);
    let mx = fwdX * raw.f + rightX * raw.s; let mz = fwdZ * raw.f + rightZ * raw.s;
    const ml = Math.hypot(mx, mz);
    if (ml > 1) { mx /= ml; mz /= ml; }
    const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
    const speed = sprint ? 3.45 : 2.08;
    tvx = mx * speed * raw.mag; tvz = mz * speed * raw.mag;
  }
  const accel = 1 - Math.exp(-(canMove ? 11 : 16) * dt);
  player.vx += (tvx - player.vx) * accel; player.vz += (tvz - player.vz) * accel;
  if (Math.abs(player.vx) < 0.01) player.vx = 0; if (Math.abs(player.vz) < 0.01) player.vz = 0;
  if (player.vx !== 0 || player.vz !== 0) {
    const nx = player.x + player.vx * dt, nz = player.z + player.vz * dt;
    const [cx, cz] = resolveCollisions(nx, nz);
    player.x = cx; player.z = cz;
  }
  const sp = Math.hypot(player.vx, player.vz);
  if (sp > 0.14) {
    const targetYaw = Math.atan2(-player.vx, -player.vz);
    let diff = targetYaw - player.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2; while (diff < -Math.PI) diff += Math.PI * 2;
    player.yaw += diff * Math.min(1, dt * 9.5);
  }
  if (player.group) {
    player.group.position.set(player.x, 0, player.z);
    player.group.rotation.y = player.yaw + Math.PI;
  }
  if (characters && characters.available) characters.setMainLocomotion(sp);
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

  if (state.entered) updatePlayer(dt); else if (characters && characters.available) characters.setMainLocomotion(0);

  if (cam.mode === 'intro') updateIntro(rawDt);
  else if (cam.mode === 'transition') updateTransition(rawDt);
  else if (cam.mode === 'tour') updateTour(rawDt);
  else if (cam.mode === 'orbit') updateOrbitCamera(rawDt);

  if (cam.mode !== 'transition' && state.transitioning) updateTransition(rawDt);

  if (characters) characters.update(animDt);
  if (screenManager) screenManager.update(now, animDt);
  if (arch) arch.update(now, animDt);
  if (state.entered) updatePrompt();
  if (realism && characters && characters.npcs.length) realism.updateNpcContactShadows(characters.npcs);

  renderAll();
  // debug info updates at 1Hz
  if (Math.floor(now) !== Math.floor(now - dt) && window.ONE_ROOM) updateDrawerDebugInfo();
}

function renderAll() {
  if (realism) realism.render(); else renderer.render(scene, camera);
  dbg.drawCalls = renderer.info.render.calls;
  renderer.setRenderTarget(null);
  if (arch) arch.renderOverlay(renderer, camera);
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
    npcCount: characters ? characters.npcs.length : 0, interactions: activeInteractions.length,
    colliders: activeLayout ? activeLayout.colliders.length : 0, charsLoaded: characters ? characters.available : false,
    profile: realism ? realism.profile.id : null, contactDecals: realism ? realism.contact.count : 0,
    textureMB: +(textureRegistryBytes() / (1024 * 1024)).toFixed(1)
  };
}

/* =========================================================
   DEBUG / TEST API
   ========================================================= */
function instantSwitch(identityId, deptId = 'all') {
  if (!dbg.ready) return false;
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
  get interactions() { return activeInteractions.map(i => ({ title: i.spec.title, x: +i.position.x.toFixed(2), z: +i.position.z.toFixed(2) })); },
  get charactersInfo() { return characters ? { available: characters.available, clips: Object.keys(characters.clips), main: !!characters.main, npcs: characters.npcs.map(n => ({ role: n.role, activity: n.activity, x: +n.group.position.x.toFixed(2), z: +n.group.position.z.toFixed(2) })) } : null; },
  get screenManager() { return screenManager; },
  get renderer() { return renderer; },
  get scene() { return scene; },
  get camera() { return camera; },
  get characters() { return characters; },
  get realism() { return realism; },
  get layouts() { return { identity: state.identityId, dept: state.deptId, mode: activeLayout ? activeLayout.mode : null, screens: activeLayout ? activeLayout.screens.length : 0 }; }
};
