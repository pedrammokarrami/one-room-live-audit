import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { applyProportions, createAccessories } from './appearance.js';
import { FaceRig } from './face-rig.js';

/* =========================================================
   MICROSOFT ROCKETBOX CAST (MIT licence, microsoft/Microsoft-Rocketbox)

   Every NPC and the player is drawn with one of ten Rocketbox "Business"
   avatars and animated with the Rocketbox animation FBX files.

   Default format: MetaHuman-style PBR GLB conversion (codepawl/
   rocketbox-avatars-glb, MIT) of the same ten official avatars. Each GLB keeps
   the Bip01 skeleton and the 175 face blendshapes (visemes + ARKit + FACS) and
   carries its own PBR colour/normal maps, hair, eyes and clothing. The KTX2
   `mobile` tier is used for the ten-person room cast (512 px compressed
   textures, ~25 % triangles, full 175 blendshapes) to stay inside the phone
   texture budget; the full WebP `objects` tier is a fallback where a WebP file
   is present (the hero female-02 slice). Characters and animations share the
   same Bip01 bone names, so one clip set drives every person with no
   retargeting step.

   Fallback format `'fbx'`: the original untextured Rocketbox FBX loader path
   with runtime recolouring (kept for setups that restore those meshes).

   GLB rig contract (verified in docs/METAHUMAN_NPC.md):
   - gltf.scene -> Bip01 (Object3D armature, scale 0.01, rest y ~0.923)
     -> Bip01_Pelvis -> ... (80 bones; Bip01 is not in skeleton.bones).
   - Clips are adapted to the GLB: Bip01.position y is cm -> m and X/Z are
     zeroed; Bip01.quaternion is kept for every clip (the armature's root
     orientation differs from the FBX cast); child bone positions stay in cm
     and scale tracks are dropped.
   ========================================================= */

const ROOT = 'assets/rocketbox/';
const GLB_ROOT = 'assets/metahuman/';
const BASIS_PATH = 'https://cdn.jsdelivr.net/npm/three@0.164.1/examples/jsm/libs/basis/';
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

function glbFile(name) { return name.toLowerCase().replace(/_/g, '-') + '.glb'; }

export class RocketboxCast {
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.format = opts.format || 'glb';
    this.tier = opts.tier || 'mobile';
    this.renderer = opts.renderer || null;
    if (this.format === 'glb' && this.tier === 'mobile' && !this.renderer) this.tier = 'web';
    this.maxAnisotropy = opts.maxAnisotropy || (this.renderer && this.renderer.capabilities && this.renderer.capabilities.getMaxAnisotropy ? this.renderer.capabilities.getMaxAnisotropy() : 4);
    this.protos = [];
    this.clips = {};
    this.paletteCache = new Map();
    this.baseHeight = 1.8;
    this.animationMode = this.format === 'glb' ? 'metahuman-glb-pbr' : 'rocketbox-fbx';
    this.ready = false;
    this.walkSpeed = 1.2;
    this.runSpeed = 2.4;
    // Bip01 (pelvis) height in the seated clips (m at model scale): read from
    // the clips themselves in load(), per gender.
    this.sitRoot = { M: 0.59, F: 0.61 };
    this.stats = { format: this.format, tier: this.format === 'glb' ? this.tier : 'fbx', chars: 0, triangles: 0, morphs: 0 };
  }

  async load(onProgress) {
    if (this.format === 'glb') return this._loadGLB(onProgress);
    return this._loadFBX(onProgress);
  }

  /* ---------------- MetaHuman-style PBR GLB cast ---------------- */
  async _loadGLB(onProgress) {
    const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    let ktx2 = null;
    if (this.tier === 'mobile') {
      ktx2 = new KTX2Loader().setTranscoderPath(BASIS_PATH).detectSupport(this.renderer);
      gltfLoader.setKTX2Loader(ktx2);
    }
    const base = GLB_ROOT + (this.tier === 'mobile' ? 'mobile/' : '');
    const total = CHARS.length + CLIPS.length * 2;
    let done = 0;
    const tick = (label) => { done++; if (onProgress) onProgress(Math.min(1, done / total), label); };
    let heightSum = 0, trisSum = 0, morphMax = 0;
    for (const name of CHARS) {
      const file = glbFile(name);
      const gltf = await gltfLoader.loadAsync(base + file);
      const root = gltf.scene;
      root.updateMatrixWorld(true);
      let driver = null, tris = 0, morphs = 0;
      root.traverse((o) => {
        if (o.isSkinnedMesh) {
          o.frustumCulled = false; o.castShadow = true; o.receiveShadow = true;
          if (o.skeleton && !driver) driver = o;
          tris += (o.geometry.index ? o.geometry.index.count : (o.geometry.attributes.position ? o.geometry.attributes.position.count : 0)) / 3;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) if (m) this._tuneMaterial(m);
          if (o.morphTargetDictionary) morphs = Math.max(morphs, Object.keys(o.morphTargetDictionary).length);
        } else if (o.isMesh) {
          o.castShadow = true; o.receiveShadow = true;
        }
      });
      if (!driver || !driver.skeleton) throw new Error('MetaHuman GLB without a skeleton: ' + file);
      const box = new THREE.Box3().setFromObject(root);
      const h = isFinite(box.max.y) ? Math.max(1.4, box.max.y - Math.min(0, box.min.y)) : 1.78;
      heightSum += h; trisSum += tris; morphMax = Math.max(morphMax, morphs);
      this.protos.push({
        name, model: root, driver, skeleton: driver.skeleton, gender: /Female/i.test(name) ? 'F' : 'M',
        height: h, tris: Math.round(tris), morphs, file
      });
      tick('Loaded PBR ' + name);
    }
    const boneNames = new Set();
    this.protos[0].model.traverse(o => { if (o.isBone || o.name === 'Bip01') boneNames.add(o.name); });
    const loader = new FBXLoader();
    const load = (url) => new Promise((res, rej) => loader.load(url, res, undefined, (e) => rej(new Error('FBX ' + url + ': ' + (e && e.message ? e.message : e)))));
    await this._loadClips(load, boneNames, tick, true);
    // The adapted Bip01.position values are already in metres.
    for (const g of ['M', 'F']) {
      const cl = this.clips['SitIdle' + g] || this.clips['SitIdleTable' + g] || this.clips['SitType' + g];
      const t = cl && cl.tracks.find(tr => tr.name === 'Bip01.position');
      if (t && t.values.length >= 3) {
        const n = Math.floor(t.values.length / 6);
        this.sitRoot[g] = Math.abs(t.values[n * 3 + 1]);
      }
    }
    if (ktx2 && ktx2.dispose) { try { ktx2.dispose(); } catch (e) { /* noop */ } }
    this.baseHeight = heightSum / this.protos.length;
    this.stats = { format: 'glb', tier: this.tier, chars: this.protos.length, triangles: Math.round(trisSum), morphs: morphMax };
    this.ready = true;
    return {
      height: +this.baseHeight.toFixed(3), clips: Object.keys(this.clips), bones: boneNames.size, chars: this.protos.length,
      format: 'metahuman-glb', tier: this.tier, triangles: this.stats.triangles, morphTargets: morphMax, animationMode: this.animationMode
    };
  }

  _tuneMaterial(m) {
    m.envMapIntensity = 0.78;
    // Restore alpha blending for the glasses (the conversion leaves them
    // opaque though their map is the RGBA glasses_opacity_color texture).
    if (/glasses/i.test(m.name || '')) {
      m.transparent = true; m.depthWrite = false; m.alphaTest = 0.02; m.roughness = 0.32; m.envMapIntensity = 1.05;
    } else if (/opacity/i.test(m.name || '')) {
      m.transparent = false; m.alphaTest = 0.44; m.depthWrite = true;
    } else if (/head/i.test(m.name || '')) {
      m.roughness = 0.58; m.envMapIntensity = 0.72;
    } else if (/body/i.test(m.name || '')) {
      m.roughness = 0.78;
    }
    for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap']) {
      const tex = m[key];
      if (tex && tex.isTexture) {
        if (tex.anisotropy) tex.anisotropy = Math.min(this.maxAnisotropy, 8);
        tex.needsUpdate = true;
      }
    }
    m.needsUpdate = true;
  }

  /* ---------------- original untextured FBX cast (fallback) ---------------- */
  async _loadFBX(onProgress) {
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
      const box = new THREE.Box3().setFromObject(model);
      const h = isFinite(box.max.y) ? Math.max(1.4, box.max.y - Math.min(0, box.min.y)) : 1.8;
      this.protos.push({ name, model, driver, skeleton: driver.skeleton, gender: /Female/i.test(name) ? 'F' : 'M', height: h, tris: 0, morphs: 0 });
      tick(name);
    }
    // Every bone of the character hierarchy, the root Bip01 included: the
    // skin's skeleton list omits Bip01, but the clips animate it (the sit
    // drop) and the mixer rooted at the model binds it by name.
    const boneNames = new Set();
    this.protos[0].model.traverse(o => { if (o.isBone) boneNames.add(o.name); });
    await this._loadClips(load, boneNames, tick, false);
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
    this.stats = { format: 'fbx', tier: 'fbx', chars: this.protos.length, triangles: 0, morphs: 0 };
    this.ready = true;
    return { height: this.baseHeight, clips: Object.keys(this.clips), bones: boneNames.size, chars: this.protos.length, format: 'rocketbox-fbx' };
  }

  /* Shared Rocketbox animation import for both character formats. */
  async _loadClips(load, boneNames, tick, glb) {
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
              // the capsule, the seat anchor and the NavMesh. The GLB armature
              // node sits at the scene root, so its y is in metres; the FBX
              // model root scales centimetres itself.
              const vals = new Float32Array(tr.values);
              for (let i = 0; i < vals.length; i += 3) {
                vals[i] = 0; vals[i + 2] = 0;
                if (glb) vals[i + 1] *= 0.01;
              }
              tracks.push(new THREE.VectorKeyframeTrack(tr.name, tr.times, vals));
            } else if (prop === 'quaternion') {
              // FBX cast: only the seated clips keep the authored recline.
              // GLB cast: the armature's root orientation differs from FBX and
              // is required by every clip (verified in docs/METAHUMAN_NPC.md).
              if (glb || SEATED_CLIPS.includes(logical)) tracks.push(new THREE.QuaternionKeyframeTrack(tr.name, tr.times, new Float32Array(tr.values)));
            }
            continue;
          }
          if (glb) {
            // The GLB armature's 0.01 scale converts child centimetres; its
            // own position/quaternion tracks are the complete animated set.
            if (prop === 'position' || prop === 'quaternion') tracks.push(tr.clone());
          } else {
            tracks.push(tr);
          }
        }
        this.clips[logical + g] = new THREE.AnimationClip(logical + g, src.duration, tracks);
        tick(logical + g);
      }
    }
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
    const pbr = this.format === 'glb';
    const persona = spec.profile ? spec.profile.persona : (spec.persona || null);
    let proto = null;
    const wanted = (persona && persona.model) || spec.model;
    if (wanted) proto = this.protos.find(p => p.name === wanted) || null;
    if (!proto) {
      const key = String((identity && identity.id) || '') + ':' + (spec.role || '') + ':' + (spec.seed || 0) + ':' + (opts.isPlayer ? 'p' : 'n');
      let h = 7;
      for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
      proto = this.protos[h % this.protos.length];
    }
    const model = cloneSkeleton(proto.model);
    const group = new THREE.Group(); group.name = 'Human_' + (spec.role || 'npc');
    const height = spec.height || (persona && persona.height) || 1.78;
    const nativeHeight = pbr ? (proto.height || this.baseHeight) : this.baseHeight;
    const scale = height / nativeHeight;
    // Build: a person is not just a colour. Width varies with the persona and
    // the torso / arm bones carry a small length change of their own.
    const build = persona && persona.build ? persona.build : 1;
    group.scale.set(scale * build, scale, scale * build);
    group.add(model);
    let palette = null;
    if (pbr) {
      // Each GLB carries its own PBR materials, textures, hair, eyes and
      // clothing; clone only the per-character morph influences so two people
      // with the same model never share a face expression.
      model.traverse(o => {
        if (!o.isSkinnedMesh) return;
        o.frustumCulled = false;
        o.castShadow = opts.shadow !== false; o.receiveShadow = opts.receiveShadow !== false;
        if (o.morphTargetInfluences) o.morphTargetInfluences = new Float32Array(o.morphTargetInfluences.length);
      });
    } else {
      palette = persona ? this.getPersonaPalette(persona) : this.getPalette(identity, spec.suit || 0);
      this._applyPalette(model, palette, opts.shadow, opts.receiveShadow);
    }
    applyProportions(model, persona);
    const accessories = createAccessories(model, persona, pbr ? { propsOnly: true } : undefined);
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
    const face = pbr ? new FaceRig(model, { profile: spec.profile || null, seed: spec.seed || 1, isPlayer: !!opts.isPlayer }) : null;
    return {
      spec, role: spec.role || 'npc', activity: spec.activity || 'idle',
      group, model, mixer, actions, bones, driver, height, seed: spec.seed || 1,
      clipSet: proto.gender, sitSuffix: '',
      walkClipSpeed: this.walkSpeed, runClipSpeed: this.runSpeed,
      rbModel: proto.name, persona, accessories, face, pbr, palette
    };
  }

  setIdentityPalette(char, identity) {
    if (!char || !char.model || this.format === 'glb') return;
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
