import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';

/* =========================================================
   MICROSOFT ROCKETBOX CAST (MIT licence, microsoft/Microsoft-Rocketbox)

   Every NPC and the player are drawn with one of ten Rocketbox "Business"
   avatars (Bip01 Biped rig, 81 bones, FBX in centimetres) and animated with
   the Rocketbox animation FBX files. Characters and animations share the same
   Bip01 bone names, so a clip binds straight to a character's own skeleton
   by name — no retargeting step. Root translation (X/Z) and root yaw are
   stripped from the clips so the capsule, NavMesh and seat anchor stay
   authoritative for position and facing (the same contract the procedural
   clips had). Textures are not imported (the TGAs are 12 MB each): the three
   material slots (body / head / hair) are recoloured per identity.
   ========================================================= */

const ROOT = 'assets/rocketbox/';
const CHARS = [
  'Business_Male_01', 'Business_Male_02', 'Business_Male_03', 'Business_Male_04', 'Business_Male_05', 'Business_Male_06',
  'Business_Female_01', 'Business_Female_02', 'Business_Female_03', 'Business_Female_04'
];
// logical clip -> [male file, female file, options]
const CLIPS = [
  ['Idle', 'm_idle_neutral_01', 'f_idle_neutral_01'],
  ['Type', 'm_idle_neutral_01', 'f_idle_neutral_01'],
  ['Walk', 'm_walk_neutral_01', 'f_walk_neutral_01', { rootXZ: true }],
  ['Run', 'm_run_neutral_01', 'f_run_neutral_01', { rootXZ: true }],
  ['StartWalk', 'm_walk_neutral_01', 'f_walk_neutral_01', { rootXZ: true }],
  ['StopWalk', 'm_walk_neutral_01', 'f_walk_neutral_01', { rootXZ: true }],
  ['Sit', 'm_sit_down_chair_01', 'f_sit_down_chair_01', { once: true, rootXZ: true }],
  ['StandUp', 'm_sit_stand_up_chair_01', 'f_sit_stand_up_chair_01', { once: true, rootXZ: true }],
  ['SitIdle', 'm_sit_chair_idle_neutral_01', 'f_sit_chair_idle_neutral_01'],
  ['SitType', 'm_work_table', 'f_work_table'],
  ['Talk', 'm_gestic_talk_neutral_01', 'f_gestic_talk_neutral_01'],
  ['Listen', 'm_gestic_listen_neutral_01', 'f_gestic_listen_neutral_01'],
  ['Present', 'm_gestic_presentation_left_01', 'f_gestic_presentation_left_01'],
  ['Interact', 'm_gestic_presentation_left_01', 'f_gestic_presentation_left_01', { once: true }],
  ['Turn', 'm_turn_left_90', 'f_turn_left_90', { rootXZ: true, rootYaw: true, once: true }]
];
const SKIN = ['#c99a76', '#a9764f', '#e2b48d', '#7d5238', '#d3a17c'];
const HAIR = ['#1d1712', '#3a2a1b', '#5a4632', '#8d7a62'];
const SLOT = (name) => /body|cloth/i.test(name) ? 'body' : (/head|skin/i.test(name) ? 'head' : 'hair');

export class RocketboxCast {
  constructor(scene) {
    this.scene = scene;
    this.protos = [];
    this.clips = {};
    this.paletteCache = new Map();
    this.baseHeight = 1.8;
    this.animationMode = 'rocketbox-fbx';
    this.ready = false;
    this.walkSpeed = 1.2;
    this.runSpeed = 2.4;
    this.sitRoot = 0.955;    // Bip01 pelvis height (m) in the seated Rocketbox clips (measured live: 0.95-0.96)
  }

  async load(onProgress) {
    const loader = new FBXLoader();
    const load = (url) => new Promise((res, rej) => loader.load(url, res, undefined, (e) => rej(new Error('FBX ' + url + ': ' + (e && e.message ? e.message : e)))));
    const total = CHARS.length + CLIPS.length * 2;
    let done = 0;
    const tick = (label) => { done++; if (onProgress) onProgress(done / total, label); };
    for (const name of CHARS) {
      const model = await load(ROOT + 'chars/' + name + '.fbx');
      model.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(model);
      const native = Math.max(120, box.max.y - box.min.y);     // centimetres in the FBX
      model.scale.setScalar(1.8 / native);                      // normalise to 1.80 m
      model.updateMatrixWorld(true);
      let driver = null;
      model.traverse(o => {
        if (o.isSkinnedMesh) {
          o.frustumCulled = false; o.castShadow = true; o.receiveShadow = true;
          o.material = (Array.isArray(o.material) ? o.material : [o.material]).map(m => {
            const slot = SLOT(m.name || '');
            return new THREE.MeshStandardMaterial({ color: slot === 'body' ? 0x39424f : (slot === 'head' ? 0xc99a76 : 0x2a2018), roughness: slot === 'head' ? 0.68 : 0.84, metalness: 0 });
          });
          o.userData.rbSlots = true;
          if (!driver) driver = o;
        } else if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
      });
      if (!driver || !driver.skeleton) throw new Error('Rocketbox character without a skeleton: ' + name);
      driver.skeleton.pose();
      this.protos.push({ name, model, driver, skeleton: driver.skeleton, gender: /Female/i.test(name) ? 'F' : 'M' });
      tick(name);
    }
    const boneNames = new Set(this.protos[0].skeleton.bones.map(b => b.name));
    for (const [logical, mFile, fFile, opts = {}] of CLIPS) {
      for (const [g, file] of [['M', mFile], ['F', fFile]]) {
        const fbx = await load(ROOT + 'anim/' + file + '.max.fbx');
        const src = fbx.animations && fbx.animations[0];
        if (!src) throw new Error('Rocketbox animation without a clip: ' + file);
        const rootTrack = src.tracks.find(t => t.name === 'Bip01.position');
        if (rootTrack && (logical === 'Walk' || logical === 'Run')) {
          const n = rootTrack.values.length;
          const dist = Math.hypot(rootTrack.values[n - 3] - rootTrack.values[0], rootTrack.values[n - 1] - rootTrack.values[2]) * (1.8 / 180);
          const sp = dist / src.duration;
          if (logical === 'Walk') this.walkSpeed = Math.max(0.6, sp); else this.runSpeed = Math.max(1.4, sp);
        }
        const tracks = [];
        for (const tr of src.tracks) {
          const dot = tr.name.lastIndexOf('.');
          const node = tr.name.slice(0, dot), prop = tr.name.slice(dot + 1);
          if (!boneNames.has(node)) continue;                  // nubs, eyes, footsteps helper
          if (opts.rootXZ && node === 'Bip01' && prop === 'position') {
            const vals = new Float32Array(tr.values); for (let i = 0; i < vals.length; i += 3) { vals[i] = 0; vals[i + 2] = 0; }
            tracks.push(new THREE.VectorKeyframeTrack(tr.name, tr.times, vals)); continue;
          }
          if (opts.rootYaw && node === 'Bip01' && prop === 'quaternion') continue;
          tracks.push(tr);
        }
        this.clips[logical + g] = new THREE.AnimationClip(logical + g, src.duration, tracks);
        tick(logical + g);
      }
    }
    this.ready = true;
    return { height: this.baseHeight, clips: Object.keys(this.clips), bones: this.protos[0].skeleton.bones.length, chars: this.protos.length };
  }

  getPalette(identity, suitIndex = 0) {
    const suits = (identity && identity.suitColors && identity.suitColors.length) ? identity.suitColors : ['#38414d'];
    const suit = ((suitIndex % suits.length) + suits.length) % suits.length;
    const key = ((identity && identity.id) || 'x') + ':' + suit;
    if (this.paletteCache.has(key)) return this.paletteCache.get(key);
    const mk = (hex, rough) => new THREE.MeshStandardMaterial({ color: new THREE.Color(hex), roughness: rough, metalness: 0 });
    const pal = { body: mk(suits[suit], 0.84), head: mk(SKIN[(suit + key.length) % SKIN.length], 0.66), hair: mk(HAIR[(suit + 1) % HAIR.length], 0.7) };
    this.paletteCache.set(key, pal);
    return pal;
  }

  _applyPalette(model, palette, shadow, receive) {
    model.traverse(o => {
      if (!o.isSkinnedMesh) return;
      o.castShadow = shadow !== false; o.receiveShadow = receive !== false;
      if (o.userData.rbSlots) {
        o.material = (Array.isArray(o.material) ? o.material : [o.material]).map((m, i) => palette[['body', 'head', 'hair'][i] || 'body'] || m);
      }
    });
  }

  createCharacter(spec, identity, opts = {}) {
    const key = String((identity && identity.id) || '') + ':' + (spec.role || '') + ':' + (spec.seed || 0) + ':' + (opts.isPlayer ? 'p' : 'n');
    let h = 7;
    for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
    const proto = this.protos[h % this.protos.length];
    const model = cloneSkeleton(proto.model);
    const group = new THREE.Group(); group.name = 'Human_' + (spec.role || 'npc');
    const height = spec.height || 1.78;
    const scale = height / this.baseHeight;
    group.scale.set(scale, scale, scale);
    group.add(model);
    const palette = this.getPalette(identity, spec.suit || 0);
    this._applyPalette(model, palette, opts.shadow, opts.receiveShadow);
    let driver = null;
    model.traverse(o => { if (o.isSkinnedMesh && (!driver || o.name === proto.driver.name)) driver = o; });
    if (!driver) driver = model.getObjectByProperty && model.getObjectByProperty('isSkinnedMesh', true);
    const mixer = new THREE.AnimationMixer(driver);
    const actions = {};
    for (const [name, clip] of Object.entries(this.clips)) { const a = mixer.clipAction(clip); a.enabled = true; a.setEffectiveWeight(0); actions[name] = a; }
    const bones = {};
    const alias = {
      Hips: 'Bip01_Pelvis', Spine: 'Bip01_Spine', Head: 'Bip01_Head',
      LeftFoot: 'Bip01_L_Foot', RightFoot: 'Bip01_R_Foot', LeftLeg: 'Bip01_L_Calf', RightLeg: 'Bip01_R_Calf',
      LeftHand: 'Bip01_L_Hand', RightHand: 'Bip01_R_Hand', LeftToe_End: 'Bip01_L_Toe0', RightToe_End: 'Bip01_R_Toe0'
    };
    if (driver && driver.skeleton) for (const b of driver.skeleton.bones) bones[b.name] = b;
    for (const [k, v] of Object.entries(alias)) if (bones[v]) bones[k] = bones[v];
    return {
      spec, role: spec.role || 'npc', activity: spec.activity || 'idle',
      group, model, mixer, actions, bones, driver, height, seed: spec.seed || 1,
      clipSet: proto.gender, sitSuffix: '',
      walkClipSpeed: this.walkSpeed, runClipSpeed: this.runSpeed,
      rbModel: proto.name
    };
  }

  setIdentityPalette(char, identity) {
    if (!char || !char.model) return;
    this._applyPalette(char.model, this.getPalette(identity, (char.spec && char.spec.suit) || 0), true, true);
  }

  disposeCharacter(char) {
    if (!char) return;
    if (char.mixer) { try { char.mixer.stopAllAction(); } catch (e) { /* noop */ } }
    const skels = new Set();
    if (char.group) char.group.traverse(o => { if (o.isSkinnedMesh && o.skeleton) skels.add(o.skeleton); });
    for (const s of skels) if (s.boneTexture) { try { s.boneTexture.dispose(); } catch (e) { /* noop */ } s.boneTexture = null; }
  }
}
