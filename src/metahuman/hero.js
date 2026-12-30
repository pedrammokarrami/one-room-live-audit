import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/* =========================================================
   METAHUMAN NPC — hero cast, LOD ladder and official clips

   Hero: Microsoft Rocketbox Business_Female_02, converted to PBR
   glTF (milestone: codepawl/rocketbox-avatars-glb, MIT, source
   microsoft/Microsoft-Rocketbox commit 0943055) with four LODs and
   175 face blendshapes (visemes + ARKit + FACS).

   Animations: the project's existing official Rocketbox FBX clips
   (MIT), authored on the same Bip01 skeleton. The GLB keeps the
   original Biped bone names, so one clip set drives every LOD.

   Measured rig contract (tools/mh-rig-probe.html):
   - gltf.scene -> Bip01 (Object3D armature, scale 0.01, rest y 0.923)
     -> Bip01_Pelvis -> ... (80 bones; no Bip01 in skeleton.bones).
   - Mixer is rooted at gltf.scene so tracks bind by node name:
       Bip01.position     -> armature object, y in cm -> *0.01, x/z 0
       Bip01.quaternion   -> kept for every clip (the armature's facing
                             and the seated recline are authored in it)
       child *.position   -> kept in cm (the armature's 0.01 scales them)
   ========================================================= */

export const HERO_DIR = 'assets/metahuman/';
export const ANIM_DIR = 'assets/rocketbox/anim/';

/* The Rocketbox clips are stored gzip-compressed inside their *.max.fbx files
   (tools/compress-anim-fbx.mjs, to keep the published site under its size
   limit). Inflate when the gzip magic is present, then parse the FBX. */
async function loadFbxAsset(loader, url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('FBX ' + url + ': HTTP ' + res.status);
  let buffer = await res.arrayBuffer();
  const head = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
  if (head.length === 2 && head[0] === 0x1f && head[1] === 0x8b) {
    if (typeof DecompressionStream === 'undefined') throw new Error('gzip DecompressionStream unavailable');
    const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
    buffer = await new Response(stream).arrayBuffer();
  }
  const base = url.slice(0, url.lastIndexOf('/') + 1);
  return new Promise((resolve, reject) => loader.parse(buffer, base, resolve, (err) => reject(new Error('FBX ' + url + ': ' + (err && err.message ? err.message : err)))));
}

export const LOD_DEFS = [
  { id: 0, key: 'hero', file: 'business-female-02.glb', label: 'LOD0 Hero', share: '100%' },
  { id: 1, key: 'lod1', file: 'business-female-02_lod1.glb', label: 'LOD1 Mid', share: '50%' },
  { id: 2, key: 'lod2', file: 'business-female-02_lod2.glb', label: 'LOD2 Far', share: '20%' },
  { id: 3, key: 'lod3', file: 'business-female-02_lod3.glb', label: 'LOD3 Crowd', share: '6%' }
];

/* logical clip -> [Rocketbox FBX basename, options]
   The eight clips the NPC actually plays; every one is an official Rocketbox
   motion file, loaded in parallel so the page is interactive sooner. */
export const CLIP_SPECS = {
  Idle: ['f_idle_neutral_01', {}],
  Walk: ['f_walk_neutral_01', { locomotion: true }],
  Sit: ['f_sit_down_chair_01', { once: true, max: 1.4 }],
  StandUp: ['f_sit_stand_up_chair_01', { once: true, max: 1.4 }],
  SitType: ['f_sit_table_breathe_01', {}],
  Talk: ['f_gestic_talk_neutral_01', {}],
  Listen: ['f_gestic_listen_neutral_01', {}],
  Present: ['f_gestic_presentation_left_01', {}]
};

const _v = new THREE.Vector3();

function countTriangles(mesh) {
  const g = mesh.geometry;
  if (!g) return 0;
  if (g.index) return g.index.count / 3;
  return (g.attributes.position ? g.attributes.position.count : 0) / 3;
}

export class HeroCharacter {
  constructor(options = {}) {
    this.group = new THREE.Group();
    this.group.name = 'HeroNPC';
    this.instances = [];
    this.clips = {};
    this.clipSpecs = {};
    this.active = 0;
    this.current = null;
    this.currentStartedAt = 0;
    this.ready = false;
    this.maxAnisotropy = options.maxAnisotropy || 4;
    this.renderer = options.renderer || null;
    this.missingBones = [];
    this.clipDurations = {};
    this._switchHook = null;
    this._mixerTime = 0;
    this.height = 1.729;
    this._lodsReady = false;
    this._lodsError = null;
    this._restPromise = null;
    this._lodsHooks = [];
    this._gltfLoader = null;
    this.ktx2 = null;
  }

  get lodsReady() { return this._lodsReady; }
  onLODsReady(fn) {
    if (typeof fn !== 'function') return;
    if (this._lodsReady) { setTimeout(() => fn(this._lodsError), 0); return; }
    this._lodsHooks.push(fn);
  }
  whenLODsReady() {
    if (this._lodsReady) return Promise.resolve(this.instances.length);
    return (this._restPromise || Promise.resolve()).then(() => {
      if (this._lodsError) throw this._lodsError;
      return this.instances.length;
    });
  }

  async load(onProgress) {
    const total = 2 + Object.keys(CLIP_SPECS).length;
    let done = 0;
    const tick = (label) => { done++; if (onProgress) onProgress(Math.min(1, done / total), label); };
    const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    // LOD tiers ship KTX2/Basis textures (the hero GLB uses WebP); one loader
    // with both decoders handles every tier.
    let ktx2 = null;
    if (this.renderer) {
      ktx2 = new KTX2Loader()
        .setTranscoderPath('https://cdn.jsdelivr.net/npm/three@0.164.1/examples/jsm/libs/basis/')
        .detectSupport(this.renderer);
      gltfLoader.setKTX2Loader(ktx2);
    }

    /* LOD ladder: LOD0 + LOD1 are required to become interactive (LOW starts
       at LOD1; portrait views use LOD0/LOD1). LOD2/LOD3 stream in after the
       first frame so the page is usable sooner on a phone connection. */
    const loaded = await Promise.all(LOD_DEFS.slice(0, 2).map((def) =>
      gltfLoader.loadAsync(HERO_DIR + def.file).then((gltf) => {
        tick('Loaded ' + def.label);
        return { def, gltf };
      })
    ));
    for (const { def, gltf } of loaded) {
      const inst = this._makeInstance(def, gltf);
      this.instances[def.id] = inst;
    }

    /* Clip set: fetch every FBX in parallel, then adapt each track list once
       (the adapted clips are shared by all LOD instances). */
    const fbxLoader = new FBXLoader();
    const boneNames = this.instances[0].bones;
    const missing = new Set();
    const loadedClips = await Promise.all(Object.entries(CLIP_SPECS).map(async ([logical, [file, opts]]) => {
      const fbx = await loadFbxAsset(fbxLoader, ANIM_DIR + file + '.max.fbx');
      tick('Loaded clip ' + logical);
      return { logical, file, opts, src: fbx.animations && fbx.animations[0] };
    }));
    for (const { logical, file, opts, src } of loadedClips) {
      if (!src) throw new Error('Rocketbox clip has no animation: ' + file);
      const tracks = [];
      for (const tr of src.tracks) {
        const dot = tr.name.lastIndexOf('.');
        const node = tr.name.slice(0, dot);
        const prop = tr.name.slice(dot + 1);
        if (!boneNames.has(node)) { if (missing.size < 48) missing.add(node); continue; }
        if (node === 'Bip01') {
          if (prop === 'position') {
            const vals = new Float32Array(tr.values);
            for (let i = 0; i + 2 < vals.length; i += 3) {
              vals[i] = 0;
              vals[i + 2] = 0;
              vals[i + 1] *= 0.01;
            }
            tracks.push(new THREE.VectorKeyframeTrack(tr.name, tr.times, vals));
          } else if (prop === 'quaternion') {
            // The armature's root orientation (walk facing / seated recline) is
            // authored here and is required by the GLB hierarchy.
            tracks.push(new THREE.QuaternionKeyframeTrack(tr.name, tr.times, new Float32Array(tr.values)));
          }
          continue;
        }
        if (prop === 'position' || prop === 'quaternion') {
          tracks.push(tr.clone());
        }
      }
      const clip = new THREE.AnimationClip(logical, src.duration, tracks);
      clip.userData = Object.assign({ source: file + '.max.fbx', logical }, opts);
      this.clips[logical] = clip;
      this.clipSpecs[logical] = Object.assign({}, opts);
      this.clipDurations[logical] = src.duration;
    }
    this.missingBones = [...missing];

    /* One mixer + action table per loaded LOD instance. */
    for (const inst of this.instances) if (inst) this._setupInstance(inst, false);
    this._gltfLoader = gltfLoader;
    this.ktx2 = ktx2;
    this.instances[0].root.visible = true;
    this.active = 0;
    this.ready = true;
    this.setClip('Idle', { fade: 0, restart: true });
    // LOD2/LOD3 are not needed for the first frame: stream them now and let the
    // quality/LOD controller pick them up through the callback when they land.
    this._restPromise = this._loadRestLODs();
    return this.info();
  }

  _makeInstance(def, gltf) {
    const root = gltf.scene;
    root.name = 'Hero_' + def.key;
    const meshes = [];
    const morphMaps = [];
    const faceIndex = [];
    const bones = new Set();
    let tris = 0;
    let morphCount = 0;
    root.traverse((o) => {
      if (o.isBone || o.name === 'Bip01') bones.add(o.name);
      if (!o.isSkinnedMesh) return;
      o.frustumCulled = false;
      o.castShadow = true;
      o.receiveShadow = true;
      meshes.push(o);
      tris += countTriangles(o);
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m) continue;
        m.envMapIntensity = 0.78;
        // The source conversion leaves the glasses material opaque even though
        // its map is the RGBA glasses_opacity_color texture: the lenses then
        // paint over the eyes. Restore alpha blending for the glasses and keep
        // the hair/eyelash cutout crisp.
        if (/glasses/i.test(m.name || '')) {
          m.transparent = true; m.depthWrite = false; m.alphaTest = 0.02; m.roughness = 0.32; m.envMapIntensity = 1.05;
        } else if (/opacity/i.test(m.name || '')) {
          m.transparent = false; m.alphaTest = 0.44; m.depthWrite = true;
        } else if (/head/i.test(m.name || '')) {
          m.roughness = 0.6; m.envMapIntensity = 0.72;
        } else if (/body/i.test(m.name || '')) {
          m.roughness = 0.78;
        }
        for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap']) {
          const tex = m[key];
          if (tex && tex.isTexture) { tex.anisotropy = Math.min(this.maxAnisotropy, 8); tex.needsUpdate = true; }
        }
        m.needsUpdate = true;
      }
      const dict = o.morphTargetDictionary || {};
      morphCount = Math.max(morphCount, Object.keys(dict).length);
      morphMaps.push(dict);
      faceIndex.push(new Int16Array(175).fill(-1));
      if (o.morphTargetInfluences) o.morphTargetInfluences.fill(0);
    });
    root.visible = false;
    this.group.add(root);
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    if (def.id === 0 && isFinite(box.max.y)) this.height = box.max.y - Math.min(0, box.min.y);
    return { def, root, meshes, morphMaps, faceIndex, bones, tris: Math.round(tris), morphCount, mixer: null, actions: {}, armature: root.getObjectByName('Bip01') };
  }

  _setupInstance(inst, sync) {
    inst.mixer = new THREE.AnimationMixer(inst.root);
    for (const [name, clip] of Object.entries(this.clips)) {
      const action = inst.mixer.clipAction(clip);
      const spec = this.clipSpecs[name] || {};
      action.enabled = true;
      if (spec.once) { action.setLoop(THREE.LoopOnce, 1); action.clampWhenFinished = true; }
      else action.setLoop(THREE.LoopRepeat, Infinity);
      inst.actions[name] = action;
    }
    if (sync && this.current) {
      const name = this.current;
      const oldInst = this.instances[this.active];
      const oldAct = oldInst && oldInst.actions[name];
      const act = inst.actions[name];
      if (act) {
        act.reset(); act.enabled = true; act.setEffectiveWeight(1);
        act.setEffectiveTimeScale(oldAct ? oldAct.getEffectiveTimeScale() : 1);
        if (this.clipSpecs[name].once) { act.setLoop(THREE.LoopOnce, 1); act.clampWhenFinished = true; }
        else act.setLoop(THREE.LoopRepeat, Infinity);
        act.play();
        if (oldAct) act.time = oldAct.time;
        inst.current = name;
        inst.mixer.update(0);
      }
    }
  }

  async _loadRestLODs() {
    try {
      const rest = LOD_DEFS.slice(2).filter((def) => !this.instances[def.id]);
      if (rest.length) {
        const loaded = await Promise.all(rest.map((def) =>
          this._gltfLoader.loadAsync(HERO_DIR + def.file).then((gltf) => ({ def, gltf }))
        ));
        for (const { def, gltf } of loaded) {
          const inst = this._makeInstance(def, gltf);
          this.instances[def.id] = inst;
          this._setupInstance(inst, true);
        }
      }
      this.instances = this.instances.filter(Boolean);
    } catch (e) {
      this._lodsError = e;
      console.warn('[METAHUMAN] extra LODs unavailable', e);
    } finally {
      this._lodsReady = true;
      if (this.ktx2) { try { this.ktx2.dispose(); } catch (e) { /* noop */ } this.ktx2 = null; }
      for (const fn of this._lodsHooks) { try { fn(this._lodsError); } catch (e) { console.warn('[METAHUMAN] LOD hook failed', e); } }
      this._lodsHooks = [];
    }
  }

  info() {
    return {
      source: 'Microsoft Rocketbox Business_Female_02 (PBR GLB conversion)',
      licences: 'MIT (Microsoft Rocketbox, CodePawl GLB conversion), Rocketbox clips MIT',
      lods: this.instances.map((i) => ({ id: i.def.id, key: i.def.key, file: i.def.file, label: i.def.label, triangles: i.tris, morphTargets: i.morphCount, meshes: i.meshes.length })),
      clips: Object.keys(this.clips).map((name) => ({ name, duration: +this.clipDurations[name].toFixed(2), once: !!this.clipSpecs[name].once, max: this.clipSpecs[name].max || null })),
      bones: this.instances[0].bones.size,
      boneNames: [...this.instances[0].bones],
      morphTargets: this.instances[0].morphMaps[0] ? Object.keys(this.instances[0].morphMaps[0]) : [],
      morphTargetCount: this.instances[0].morphCount,
      missingBones: this.missingBones,
      height: +this.height.toFixed(3),
      activeLOD: this.active,
      lodsReady: this._lodsReady,
      clip: this.current
    };
  }

  _playOn(inst, name, fade, restart) {
    const next = inst.actions[name];
    if (!next) return;
    const prev = inst.current ? inst.actions[inst.current] : null;
    if (prev === next && !restart) return;
    const spec = this.clipSpecs[name] || {};
    next.reset();
    next.enabled = true;
    next.setEffectiveWeight(1);
    next.setEffectiveTimeScale(1);
    if (spec.once) { next.setLoop(THREE.LoopOnce, 1); next.clampWhenFinished = true; }
    else { next.setLoop(THREE.LoopRepeat, Infinity); next.clampWhenFinished = false; }
    if (fade > 0) { next.fadeIn(fade).play(); if (prev && prev !== next) prev.fadeOut(fade); }
    else { next.play(); if (prev && prev !== next) prev.stop(); }
    inst.current = name;
  }

  setClip(name, opts = {}) {
    if (!this.ready) return;
    if (!this.clips[name]) return;
    const fade = opts.fade === undefined ? 0.25 : opts.fade;
    if (this.current === name && !opts.restart) return;
    for (const inst of this.instances) if (inst) this._playOn(inst, name, fade, !!opts.restart);
    this.current = name;
    this.currentStartedAt = this._mixerTime;
    if (this.current === 'Walk' || this.current === 'Run') this.setSpeed(this._speed || 1.2);
  }

  setSpeed(speed) {
    this._speed = speed;
    const name = this.current;
    if (name !== 'Walk' && name !== 'Run') return;
    const inst = this.instances[this.active];
    const act = inst && inst.actions[name];
    if (!act) return;
    const base = name === 'Walk' ? 1.21 : 2.77;
    act.setEffectiveTimeScale(THREE.MathUtils.clamp(speed / base, 0.55, 1.45));
  }

  playOneShot(name) {
    if (!this.clips[name]) return 0;
    this.setClip(name, { fade: 0.16, restart: true });
    return Math.min(this.clipDurations[name], this.clipSpecs[name].max || this.clipDurations[name]);
  }

  /* One-shot clips are timed by the caller over the moving span (the FBX Sit /
     StandUp / Present clips carry long settles). */
  oneShotSpan(name) {
    const d = this.clipDurations[name] || 1;
    const spec = this.clipSpecs[name] || {};
    return Math.min(d, spec.max || d);
  }

  setActive(index, opts = {}) {
    const n = THREE.MathUtils.clamp(index | 0, 0, this.instances.length - 1);
    if (n === this.active || !this.instances[n]) return this.active;
    const oldInst = this.instances[this.active];
    const newInst = this.instances[n];
    const name = this.current || 'Idle';
    const oldAct = oldInst.actions[name];
    const time = oldAct ? oldAct.time : 0;
    oldInst.root.visible = false;
    newInst.root.visible = true;
    for (const inst of this.instances) {
      if (inst && inst !== newInst) for (const a of Object.values(inst.actions)) a.stop();
    }
    const act = newInst.actions[name];
    newInst.mixer.stopAllAction();
    for (const [k, a] of Object.entries(newInst.actions)) { a.stop(); a.enabled = true; a.setEffectiveWeight(0); }
    act.reset();
    act.enabled = true;
    act.setEffectiveWeight(1);
    act.setEffectiveTimeScale(oldAct ? oldAct.getEffectiveTimeScale() : 1);
    if (this.clipSpecs[name].once) { act.setLoop(THREE.LoopOnce, 1); act.clampWhenFinished = true; }
    else act.setLoop(THREE.LoopRepeat, Infinity);
    act.play();
    act.time = time;
    newInst.current = name;
    this.active = n;
    newInst.mixer.update(0);
    newInst.root.updateMatrixWorld(true);
    if (this._switchHook) this._switchHook(n);
    return n;
  }

  update(dt) {
    if (!this.ready) return;
    const inst = this.instances[this.active];
    if (!inst || !inst.mixer) return;
    this._mixerTime += dt;
    inst.mixer.update(dt);
  }

  onLODSwitch(fn) { this._switchHook = fn; }

  activeInstance() { return this.instances[this.active]; }

  getBoneWorldPosition(name, target = _v) {
    const inst = this.instances[this.active];
    const b = inst && inst.root.getObjectByName(name);
    if (!b) return null;
    inst.root.updateMatrixWorld(true);
    return b.getWorldPosition(target).clone();
  }

  /* Snapshot used by tests: proves that a clip is moving real bones and that
     the requested facial morphs are being applied. */
  snapshot() {
    const inst = this.instances[this.active];
    const out = {
      lod: this.active, lodLabel: inst.def.label, clip: this.current, triangles: inst.tris,
      ready: this.ready, time: +this._mixerTime.toFixed(2)
    };
    if (!inst) return out;
    const head = inst.root.getObjectByName('Bip01_Head');
    const hand = inst.root.getObjectByName('Bip01_R_Hand');
    const foot = inst.root.getObjectByName('Bip01_L_Foot');
    inst.root.updateMatrixWorld(true);
    if (head) out.head = head.getWorldPosition(new THREE.Vector3()).toArray().map((v) => +v.toFixed(3));
    if (hand) out.hand = hand.getWorldPosition(new THREE.Vector3()).toArray().map((v) => +v.toFixed(3));
    if (foot) out.foot = foot.getWorldPosition(new THREE.Vector3()).toArray().map((v) => +v.toFixed(3));
    let maxInfluence = 0;
    let activeTops = [];
    for (let m = 0; m < inst.meshes.length; m++) {
      const infl = inst.meshes[m].morphTargetInfluences;
      const dict = inst.morphMaps[m];
      if (!infl || !dict) continue;
      for (const name of Object.keys(dict)) {
        const v = infl[dict[name]];
        if (v > maxInfluence) maxInfluence = v;
        if (v > 0.08) activeTops.push([name, +v.toFixed(2)]);
      }
    }
    activeTops.sort((a, b) => b[1] - a[1]);
    out.face = { maxInfluence: +maxInfluence.toFixed(3), active: activeTops.slice(0, 6) };
    return out;
  }

  dispose() {
    for (const inst of this.instances) {
      if (inst.mixer) inst.mixer.stopAllAction();
      inst.root.traverse((o) => {
        if (o.isMesh) {
          if (o.geometry) o.geometry.dispose();
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            if (!m) continue;
            for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'alphaMap']) {
              if (m[k] && m[k].isTexture) m[k].dispose();
            }
            m.dispose();
          }
        }
      });
    }
  }
}
