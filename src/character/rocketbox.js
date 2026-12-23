import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { applyProportions, createAccessories } from './appearance.js';

/* =========================================================
   MICROSOFT ROCKETBOX CAST (MIT licence, microsoft/Microsoft-Rocketbox)

   Every NPC and the player are drawn with one of ten Rocketbox "Business"
   avatars (Bip01 Biped rig, 81 bones, FBX in centimetres) and animated with
   the Rocketbox animation FBX files. Characters and animations share the same
   Bip01 bone names, so a clip binds straight to a character's own hierarchy
   by name — no retargeting step.

   The root bone Bip01 is NOT part of the skin's skeleton list (it is the
   parent of Bip01_Pelvis), so the clips are played through an AnimationMixer
   rooted at the character model (not at the SkinnedMesh): that is what lets
   the clips' Bip01 tracks through. Bip01.position carries the vertical body
   motion — the sit-down drop from the standing pelvis to the seated one and
   back up — so it is kept (X/Z zeroed). The seated clips' Bip01.quaternion
   is the authored ~18° recline (kept, so their legs, hands and feet stay in
   the frame they were posed in); every other clip's root rotation is
   dropped so the capsule, NavMesh and seat anchor stay authoritative for
   facing. The characters keep their real Rocketbox heights (centimetres ×
   0.01) so the animation clips, which were authored on the same Biped
   proportions, fit them; the runtime's `scale` only applies the requested
   height on top.

   Seated clips: Rocketbox authors them for a standard chair at ~0.5 m with
   the soles on the floor. `SitIdle` (a chair, hands on the lap) is for the
   armchairs and meeting seats; `SitIdleTable` / `SitType` (seated at a table,
   hands at a 0.77 m desk) are for the seated desk workers. Textures are not
   imported (the TGAs are 12 MB each): the three material slots (body / head /
   hair) are recoloured per identity.
   ========================================================= */

const ROOT = 'assets/rocketbox/';
const NATIVE = 0.01;             // FBX centimetres -> metres
const CHARS = [
  'Business_Male_01', 'Business_Male_02', 'Business_Male_03', 'Business_Male_04', 'Business_Male_05', 'Business_Male_06',
  'Business_Female_01', 'Business_Female_02', 'Business_Female_03', 'Business_Female_04'
];
// logical clip -> [male file, female file, options]
// SitIdleTable / SitType are the seated-at-a-table clips the desk seats
// select with the 'Table' seat suffix (see LocomotionController.clip).
const CLIPS = [
  ['Idle', 'm_idle_neutral_01', 'f_idle_neutral_01'],
  ['Type', 'm_work_table', 'f_work_table'],
  ['Walk', 'm_walk_neutral_01', 'f_walk_neutral_01'],
  ['Run', 'm_run_neutral_01', 'f_run_neutral_01'],
  ['StartWalk', 'm_walk_neutral_01', 'f_walk_neutral_01'],
  ['StopWalk', 'm_walk_neutral_01', 'f_walk_neutral_01'],
  ['Sit', 'm_sit_down_chair_01', 'f_sit_down_chair_01', { once: true }],
  ['StandUp', 'm_sit_stand_up_chair_01', 'f_sit_stand_up_chair_01', { once: true }],
  ['SitIdle', 'm_sit_chair_idle_neutral_01', 'f_sit_chair_idle_neutral_01'],
  ['SitIdleTable', 'm_sit_table_idle_look_around', 'f_sit_table_idle_look_around'],
  ['SitType', 'm_sit_table_breathe_01', 'f_sit_table_breathe_01'],
  ['Talk', 'm_gestic_talk_neutral_01', 'f_gestic_talk_neutral_01'],
  ['Listen', 'm_gestic_listen_neutral_01', 'f_gestic_listen_neutral_01'],
  ['Present', 'm_gestic_presentation_left_01', 'f_gestic_presentation_left_01'],
  ['Interact', 'm_gestic_presentation_left_01', 'f_gestic_presentation_left_01', { once: true }],
  ['Turn', 'm_turn_left_90', 'f_turn_left_90', { once: true }]
];
const SKIN = ['#c99a76', '#a9764f', '#e2b48d', '#7d5238', '#d3a17c'];
const HAIR = ['#1d1712', '#3a2a1b', '#5a4632', '#8d7a62'];
const SLOT = (name) => /body|cloth/i.test(name) ? 'body' : (/head|skin/i.test(name) ? 'head' : 'hair');
// The seated clips tilt the root back by ~18° (the authored recline) and
// their legs, hands and feet are posed in that tilted frame: keep that root
// rotation. Every other clip keeps the capsule's facing instead (Walk/Run
// sway and the Turn clip's 90° yaw are dropped).
const SEATED_CLIPS = ['Sit', 'StandUp', 'SitIdle', 'SitIdleTable', 'SitType'];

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
    // Bip01 (pelvis) height in the seated Rocketbox clips (m at model
    // scale): read from the clips themselves in load(), per gender.
    this.sitRoot = { M: 0.59, F: 0.61 };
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
      // Keep the character's own height: the clips are authored on the same
      // Biped proportions, so a normalised (taller) model would not fit them.
      model.scale.setScalar(NATIVE);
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
    // Every bone of the character hierarchy, the root Bip01 included: the
    // skin's skeleton list omits Bip01, but the clips animate it (the sit
    // drop) and the mixer rooted at the model binds it by name.
    const boneNames = new Set();
    this.protos[0].model.traverse(o => { if (o.isBone) boneNames.add(o.name); });
    for (const [logical, mFile, fFile] of CLIPS) {
      for (const [g, file] of [['M', mFile], ['F', fFile]]) {
        const fbx = await load(ROOT + 'anim/' + file + '.max.fbx');
        const src = fbx.animations && fbx.animations[0];
        if (!src) throw new Error('Rocketbox animation without a clip: ' + file);
        const rootTrack = src.tracks.find(t => t.name === 'Bip01.position');
        if (rootTrack && (logical === 'Walk' || logical === 'Run')) {
          const n = rootTrack.values.length;
          const dist = Math.hypot(rootTrack.values[n - 3] - rootTrack.values[0], rootTrack.values[n - 1] - rootTrack.values[2]) * NATIVE;
          const sp = dist / src.duration;
          if (logical === 'Walk') this.walkSpeed = Math.max(0.6, sp); else this.runSpeed = Math.max(1.4, sp);
        }
        const tracks = [];
        for (const tr of src.tracks) {
          const dot = tr.name.lastIndexOf('.');
          const node = tr.name.slice(0, dot), prop = tr.name.slice(dot + 1);
          if (!boneNames.has(node)) continue;                  // nubs, eyes, footsteps helper
          if (node === 'Bip01') {
            if (prop === 'position') {
              // Keep the vertical root motion (the sit drop); X/Z belong to
              // the capsule, the seat anchor and the NavMesh.
              const vals = new Float32Array(tr.values);
              for (let i = 0; i < vals.length; i += 3) { vals[i] = 0; vals[i + 2] = 0; }
              tracks.push(new THREE.VectorKeyframeTrack(tr.name, tr.times, vals));
            } else if (prop === 'quaternion') {
              // The seated clips' root rotation is the authored recline;
              // everything else keeps the capsule's facing.
              if (SEATED_CLIPS.includes(logical)) tracks.push(tr);
            }
            continue;
          }
          tracks.push(tr);
        }
        this.clips[logical + g] = new THREE.AnimationClip(logical + g, src.duration, tracks);
        tick(logical + g);
      }
    }
    // The seated pelvis height (m) the chair/table idle clips are authored at:
    // the runtime lifts the body onto a seat from this height.
    for (const g of ['M', 'F']) {
      const cl = this.clips['SitIdle' + g] || this.clips['SitIdleTable' + g] || this.clips['SitType' + g];
      const t = cl && cl.tracks.find(tr => tr.name === 'Bip01.position');
      if (t && t.values.length >= 3) {
        const n = Math.floor(t.values.length / 6);
        this.sitRoot[g] = Math.abs(t.values[n * 3 + 1]) * NATIVE;
      }
    }
    this.ready = true;
    return { height: this.baseHeight, clips: Object.keys(this.clips), bones: boneNames.size, chars: this.protos.length };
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

  /* An employee's palette is authored, not derived from the identity: the
     outfit, hair and skin belong to the professional. */
  getPersonaPalette(persona) {
    if (!persona) return null;
    const key = 'persona:' + [persona.suit, persona.skin, persona.hair].join('|');
    if (this.paletteCache.has(key)) return this.paletteCache.get(key);
    const mk = (hex, rough, metal = 0) => new THREE.MeshStandardMaterial({ color: new THREE.Color(hex || '#38414d'), roughness: rough, metalness: metal });
    const pal = {
      body: mk(persona.suit, 0.78),
      head: mk(persona.skin, 0.64),
      hair: mk(persona.hair, 0.72),
      accent: persona.accent || '#8ea8ff'
    };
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
    const persona = spec.persona || null;
    let proto = null;
    if (persona && persona.model) proto = this.protos.find(p => p.name === persona.model) || null;
    if (!proto) {
      const key = String((identity && identity.id) || '') + ':' + (spec.role || '') + ':' + (spec.seed || 0) + ':' + (opts.isPlayer ? 'p' : 'n');
      let h = 7;
      for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
      proto = this.protos[h % this.protos.length];
    }
    const model = cloneSkeleton(proto.model);
    const group = new THREE.Group(); group.name = 'Human_' + (spec.role || 'npc');
    const height = spec.height || 1.78;
    const scale = height / this.baseHeight;
    // Build: a person is not just a colour. Width varies with the persona and
    // the torso / arm bones carry a small length change of their own.
    const build = persona && persona.build ? persona.build : 1;
    group.scale.set(scale * build, scale, scale * build);
    group.add(model);
    const palette = persona ? this.getPersonaPalette(persona) : this.getPalette(identity, spec.suit || 0);
    this._applyPalette(model, palette, opts.shadow, opts.receiveShadow);
    applyProportions(model, persona);
    const accessories = createAccessories(model, persona);
    let driver = null;
    model.traverse(o => { if (o.isSkinnedMesh && (!driver || o.name === proto.driver.name)) driver = o; });
    if (!driver) driver = model.getObjectByProperty && model.getObjectByProperty('isSkinnedMesh', true);
    // Rooted at the model: its subtree holds Bip01 and every bone the clips
    // animate (a mixer on the SkinnedMesh would only see the skin's bones).
    const mixer = new THREE.AnimationMixer(model);
    const actions = {};
    for (const [name, clip] of Object.entries(this.clips)) { const a = mixer.clipAction(clip); a.enabled = true; a.setEffectiveWeight(0); actions[name] = a; }
    const bones = {};
    const alias = {
      Hips: 'Bip01_Pelvis', Spine: 'Bip01_Spine', Head: 'Bip01_Head',
      LeftThigh: 'Bip01_L_Thigh', RightThigh: 'Bip01_R_Thigh',
      LeftFoot: 'Bip01_L_Foot', RightFoot: 'Bip01_R_Foot', LeftLeg: 'Bip01_L_Calf', RightLeg: 'Bip01_R_Calf',
      LeftHand: 'Bip01_L_Hand', RightHand: 'Bip01_R_Hand', LeftToe_End: 'Bip01_L_Toe0', RightToe_End: 'Bip01_R_Toe0'
    };
    model.traverse(o => { if (o.isBone) bones[o.name] = o; });
    for (const [k, v] of Object.entries(alias)) if (bones[v]) bones[k] = bones[v];
    return {
      spec, role: spec.role || 'npc', activity: spec.activity || 'idle',
      group, model, mixer, actions, bones, driver, height, seed: spec.seed || 1,
      clipSet: proto.gender, sitSuffix: '',
      walkClipSpeed: this.walkSpeed, runClipSpeed: this.runSpeed,
      rbModel: proto.name, persona, accessories
    };
  }

  setIdentityPalette(char, identity) {
    if (!char || !char.model) return;
    this._applyPalette(char.model, this.getPalette(identity, (char.spec && char.spec.suit) || 0), true, true);
  }

  disposeCharacter(char) {
    if (!char) return;
    if (char.mixer) { try { char.mixer.stopAllAction(); } catch (e) { /* noop */ } }
    if (char.accessories && char.accessories.meshes) {
      for (const m of char.accessories.meshes) { try { m.geometry.dispose(); } catch (e) { /* noop */ } }
    }
    const skels = new Set();
    if (char.group) char.group.traverse(o => { if (o.isSkinnedMesh && o.skeleton) skels.add(o.skeleton); });
    for (const s of skels) if (s.boneTexture) { try { s.boneTexture.dispose(); } catch (e) { /* noop */ } s.boneTexture = null; }
  }
}
