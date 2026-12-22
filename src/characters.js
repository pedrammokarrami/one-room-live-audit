import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';

const AX = new THREE.Vector3(1, 0, 0);
const AY = new THREE.Vector3(0, 1, 0);
const AZ = new THREE.Vector3(0, 0, 1);
const FPS = 30;

function hexToRgb(hex) {
  let h = String(hex || '#ffffff').replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mixHex(hex, factor) {
  const [r, g, b] = hexToRgb(hex);
  const f = (v) => Math.max(0, Math.min(255, Math.round(v * factor)));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

export class CharacterSystem {
  constructor(scene, renderer) {
    this.scene = scene; this.renderer = renderer;
    this.available = false;
    this.avatarProto = null;
    this.baseMats = new Map();
    this.clips = {};
    this.paletteCache = new Map();
    this.mapCache = new Map();
    this.npcs = [];
    this.main = null;
    this.npcRoot = null;
    this.isMobile = false;
    this.castLimit = 6;
    this.triangles = 0;
    this.animationMode = 'procedural-skeletal-clips';
  }

  async load(onProgress) {
    const loader = new GLTFLoader();
    const avatar = await new Promise((res, rej) => {
      loader.load('assets/models/avatar.glb', res, (ev) => {
        if (ev && ev.total && onProgress) onProgress(Math.min(1, ev.loaded / ev.total), 'Realistic human cast');
      }, (err) => rej(new Error('Could not load assets/models/avatar.glb: ' + (err && err.message ? err.message : err))));
    });
    this.avatarProto = avatar;
    const proto = avatar.scene; proto.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(proto);
    this.baseHeight = Math.max(1.5, box.max.y - box.min.y);

    let driverProto = null;
    proto.traverse(o => {
      if (o.isSkinnedMesh) {
        this.triangles += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
        if (!driverProto || o.name === 'Wolf3D_Outfit_Top') driverProto = o;
      }
      if (o.isMesh && o.material && o.material.name && !this.baseMats.has(o.material.name)) {
        this.baseMats.set(o.material.name, o.material);
      }
    });
    if (!driverProto) throw new Error('Rigged character mesh missing from avatar asset.');

    // Bind pose from the skeleton's inverse bind matrices. The generated clips are authored
    // relative to this pose, so no cross-model retargeting can distort the character.
    driverProto.skeleton.pose();
    proto.updateMatrixWorld(true);
    const rest = { quat: new Map(), pos: new Map(), scale: new Map() };
    for (const b of driverProto.skeleton.bones) {
      rest.quat.set(b.name, b.quaternion.clone());
      rest.pos.set(b.name, b.position.clone());
      rest.scale.set(b.name, b.scale.clone());
    }
    this.rest = rest; this.protoScene = proto; this.protoSkeleton = driverProto.skeleton; this.protoDriver = driverProto;
    this.clips = this._buildClips(driverProto.skeleton, proto, rest);
    // Leave the prototype itself in its clean bind pose for cloning.
    this._restoreBones(driverProto.skeleton.bones, rest);
    proto.updateMatrixWorld(true);

    this.available = true;
    return { height: this.baseHeight, clips: Object.keys(this.clips), bones: driverProto.skeleton.bones.length };
  }

  /* =========================================================
     PROCEDURAL SKELETAL CLIPS (authored on the avatar's own rig)
     ========================================================= */
  _restoreBones(bones, rest) {
    for (const b of bones) {
      const q = rest.quat.get(b.name), p = rest.pos.get(b.name), s = rest.scale.get(b.name);
      if (p) b.position.copy(p); if (q) b.quaternion.copy(q); if (s) b.scale.copy(s);
    }
  }

  _applyPose(B, kind, P, rest) {
    const scene = this.protoScene;
    const upd = () => scene.updateMatrixWorld(true);
    const rot = (name, axis, angle) => { const b = B[name]; if (b && angle) b.rotateOnWorldAxis(axis, angle); };
    const hipsRest = rest.pos.get('Hips') || new THREE.Vector3(0, 1, 0);
    const pos = { x: hipsRest.x, y: hipsRest.y, z: hipsRest.z };
    const armsDown = (amount = 1.02, elbow = 0.18) => {
      rot('RightArm', AZ, -amount); rot('LeftArm', AZ, amount); upd();
      rot('RightForeArm', AX, -elbow); rot('LeftForeArm', AX, -elbow); upd();
    };

    if (kind === 'Idle') {
      armsDown(1.12, 0.22);
      rot('Spine2', AX, 0.012 * Math.sin(P)); rot('Spine2', AZ, 0.009 * Math.sin(P)); upd();
      rot('RightArm', AX, 0.018 * Math.sin(P + 0.4)); rot('LeftArm', AX, -0.018 * Math.sin(P + 0.4)); upd();
      rot('Head', AY, 0.085 * Math.sin(P)); rot('Head', AX, -0.012 + 0.014 * Math.sin(2 * P)); upd();
      pos.x += 0.007 * Math.sin(P); pos.y += 0.003 * Math.sin(2 * P);
    } else if (kind === 'Walk') {
      const s = Math.sin(P);
      armsDown(1.1, 0.34);
      rot('RightArm', AX, -0.36 * s); rot('LeftArm', AX, 0.36 * s); upd();
      rot('RightForeArm', AX, -0.26 * Math.max(0, -s)); rot('LeftForeArm', AX, -0.26 * Math.max(0, s)); upd();
      rot('LeftUpLeg', AX, -0.62 * s); rot('RightUpLeg', AX, 0.62 * s); upd();
      rot('LeftLeg', AX, Math.max(0, -s) * 0.9 + 0.08); rot('RightLeg', AX, Math.max(0, s) * 0.9 + 0.08); upd();
      rot('Hips', AY, 0.05 * s); rot('Spine2', AY, -0.095 * s); rot('Spine2', AZ, 0.018 * s); upd();
      rot('Head', AY, 0.045 * s); upd();
      pos.x += 0.012 * s; pos.y += -0.018 * Math.cos(2 * P);
    } else if (kind === 'Run') {
      const s = Math.sin(P);
      armsDown(1.1, 0.3);
      rot('Spine', AX, 0.07); rot('Spine2', AX, 0.09); upd();
      rot('RightArm', AX, -0.62 * s - 0.22); rot('LeftArm', AX, 0.62 * s - 0.22); upd();
      rot('RightForeArm', AX, -0.92 + 0.12 * s); rot('LeftForeArm', AX, -0.92 - 0.12 * s); upd();
      rot('LeftUpLeg', AX, -0.8 * s - 0.08); rot('RightUpLeg', AX, 0.8 * s - 0.08); upd();
      rot('LeftLeg', AX, Math.max(0, -s) * 1.3 + 0.32); rot('RightLeg', AX, Math.max(0, s) * 1.3 + 0.32); upd();
      rot('Hips', AY, 0.075 * s); rot('Spine2', AY, -0.14 * s); rot('Head', AY, 0.05 * s); upd();
      pos.x += 0.01 * s; pos.y += -0.045 * Math.cos(2 * P) + 0.02;
    } else if (kind === 'Type') {
      const wig = Math.sin(P * 9), wigL = Math.sin(P * 9 + 1.4);
      armsDown(1.1, 0.14);
      rot('Spine2', AX, 0.06); upd();
      rot('RightArm', AX, -0.3 + wig * 0.018); rot('LeftArm', AX, -0.3 + wigL * 0.018); upd();
      rot('RightForeArm', AZ, -0.45); rot('LeftForeArm', AZ, 0.45); upd();
      rot('RightForeArm', AX, -0.78 + wig * 0.035); rot('LeftForeArm', AX, -0.78 + wigL * 0.035); upd();
      rot('RightHand', AX, -0.08 + wig * 0.05); rot('LeftHand', AX, -0.08 + wigL * 0.05); upd();
      rot('Head', AX, 0.12); rot('Head', AY, 0.04 * Math.sin(P * 2)); upd();
    } else if (kind === 'Talk') {
      const g1 = Math.sin(P * 2), g2 = Math.sin(P * 3 + 0.7);
      armsDown(1.1, 0.24);
      rot('Spine2', AX, 0.015 * g1); rot('Spine2', AY, 0.06 * Math.sin(P)); upd();
      rot('RightArm', AZ, -0.1 + 0.06 * g1); rot('LeftArm', AZ, 0.06); upd();
      rot('RightArm', AX, -0.12 + 0.16 * g1); rot('LeftArm', AX, -0.05 + 0.07 * g2); upd();
      rot('RightForeArm', AZ, -0.12); rot('LeftForeArm', AZ, 0.1); upd();
      rot('RightForeArm', AX, -0.36 + 0.22 * g1); rot('LeftForeArm', AX, -0.26 + 0.1 * g2); upd();
      rot('RightHand', AX, 0.15 * g1); rot('Head', AY, 0.2 * Math.sin(P)); rot('Head', AX, 0.035 * Math.sin(P * 2)); upd();
    } else if (kind === 'Listen') {
      armsDown(1.08, 0.28);
      rot('Spine2', AX, 0.035); upd();
      rot('RightArm', AX, -0.1); rot('LeftArm', AX, -0.1); upd();
      rot('RightForeArm', AZ, -0.42); rot('LeftForeArm', AZ, 0.42); upd();
      rot('RightForeArm', AX, -0.5); rot('LeftForeArm', AX, -0.5); upd();
      rot('RightHand', AX, 0.08); rot('LeftHand', AX, 0.08); upd();
      rot('Head', AY, 0.12 * Math.sin(P)); rot('Head', AX, 0.02 + Math.max(0, Math.sin(P * 2)) * 0.07); upd();
    } else if (kind === 'Present') {
      armsDown(1.08, 0.2);
      rot('Spine2', AX, 0.035); upd();
      rot('LeftArm', AX, -0.12); rot('LeftForeArm', AX, -0.55); upd();
      rot('RightArm', AZ, -0.25 - 0.06 * Math.sin(P * 2)); upd();
      rot('RightArm', AX, -1.05 + 0.12 * Math.sin(P * 2)); upd();
      rot('RightForeArm', AX, -0.28 + 0.14 * Math.sin(P * 3 + 0.5)); upd();
      rot('RightHand', AX, 0.15 * Math.sin(P * 3 + 0.8)); upd();
      rot('Head', AY, 0.18 * Math.sin(P)); rot('Spine2', AY, 0.05 * Math.sin(P * 2)); upd();
    } else {
      armsDown(1.1, 0.2);
    }
    if (B.Hips) { B.Hips.position.set(pos.x, pos.y, pos.z); scene.updateMatrixWorld(true); }
  }

  _buildClips(skeleton, scene, rest) {
    const bones = skeleton.bones;
    const B = Object.fromEntries(bones.map(b => [b.name, b]));
    const names = bones.map(b => b.name);
    const hasHips = !!B.Hips;
    const defs = [
      { name: 'Idle', dur: 4.0 }, { name: 'Walk', dur: 1.0 }, { name: 'Run', dur: 0.64 },
      { name: 'Type', dur: 1.8 }, { name: 'Talk', dur: 3.2 }, { name: 'Listen', dur: 2.8 }, { name: 'Present', dur: 3.0 }
    ];
    const clips = {};
    for (const def of defs) {
      const frames = Math.max(2, Math.round(def.dur * FPS) + 1);
      const times = new Float32Array(frames);
      const qVals = {}; for (const n of names) qVals[n] = new Float32Array(frames * 4);
      const hipVals = hasHips ? new Float32Array(frames * 3) : null;
      for (let i = 0; i < frames; i++) {
        const t = i / (frames - 1);
        times[i] = t * def.dur;
        this._restoreBones(bones, rest);
        scene.updateMatrixWorld(true);
        this._applyPose(B, def.name, t * Math.PI * 2, rest);
        scene.updateMatrixWorld(true);
        for (const n of names) B[n].quaternion.toArray(qVals[n], i * 4);
        if (hipVals) B.Hips.position.toArray(hipVals, i * 3);
      }
      const tracks = [];
      for (const n of names) tracks.push(new THREE.QuaternionKeyframeTrack('.bones[' + n + '].quaternion', times, qVals[n]));
      if (hipVals) tracks.push(new THREE.VectorKeyframeTrack('.bones[Hips].position', times, hipVals));
      clips[def.name] = new THREE.AnimationClip(def.name, def.dur, tracks);
    }
    this._restoreBones(bones, rest);
    scene.updateMatrixWorld(true);
    return clips;
  }

  /* =========================================================
     OUTFITS
     ========================================================= */
  _recolorMap(origMap, hex, key) {
    if (!origMap || !origMap.image) return null;
    const cacheKey = key + '|' + hex + '|' + origMap.uuid;
    if (this.mapCache.has(cacheKey)) return this.mapCache.get(cacheKey);
    const img = origMap.image;
    const w = Math.min(512, img.width || 512), h = Math.min(512, img.height || 512);
    const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h); const d = data.data;
    const T = typeof hex === 'string' && hex[0] === '#' ? hexToRgb(hex) : ((hex || '').match(/\d+/g) || [255, 255, 255]).map(Number);
    const R = T[0], G = T[1], B = T[2];
    for (let i = 0; i < d.length; i += 4) {
      const lum = (0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]) / 255;
      const k = Math.min(1.22, 0.38 + 1.16 * lum);
      d[i] = Math.min(255, R * k); d[i + 1] = Math.min(255, G * k); d[i + 2] = Math.min(255, B * k);
    }
    ctx.putImageData(data, 0, 0);
    const tex = new THREE.CanvasTexture(canvas);
    tex.flipY = origMap.flipY; tex.wrapS = origMap.wrapS; tex.wrapT = origMap.wrapT;
    tex.minFilter = origMap.minFilter; tex.magFilter = origMap.magFilter;
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.needsUpdate = true;
    try { if (this.renderer) this.renderer.initTexture(tex); } catch (e) { /* noop */ }
    this.mapCache.set(cacheKey, tex);
    return tex;
  }

  _clothMat(baseName, baseMat, hex, rough = 0.74) {
    const m = baseMat.clone();
    const recolored = this._recolorMap(baseMat.map, hex, baseName);
    if (recolored) m.map = recolored;
    m.color.set(0xffffff); m.roughness = rough; m.metalness = 0.0; m.envMapIntensity = 0.95;
    m.emissive = new THREE.Color(0x000000); m.emissiveMap = null; m.emissiveIntensity = 0;
    m.transparent = false; m.opacity = 1; m.depthWrite = true;
    return m;
  }

  getPalette(identity, suitIndex = 0) {
    const suit = ((suitIndex % identity.suitColors.length) + identity.suitColors.length) % identity.suitColors.length;
    const key = identity.id + ':' + suit;
    if (this.paletteCache.has(key)) return this.paletteCache.get(key);
    const palette = {};
    const suitHex = identity.suitColors[suit];
    const bottomHex = mixHex(suitHex, 0.76);
    for (const [name, base] of this.baseMats.entries()) {
      if (/Outfit_Top/i.test(name)) palette[name] = this._clothMat(name, base, suitHex, 0.72);
      else if (/Outfit_Bottom/i.test(name)) palette[name] = this._clothMat(name, base, bottomHex, 0.78);
      else if (/Outfit_Footwear/i.test(name)) palette[name] = this._clothMat(name, base, '#1c1714', 0.5);
      else if (/Headwear/i.test(name)) palette[name] = this._clothMat(name, base, mixHex(suitHex, 0.6), 0.68);
      else {
        const m = base.clone();
        m.envMapIntensity = /Skin|Body/i.test(name) ? 1.0 : 1.05;
        if (/Skin|Head/i.test(name)) m.roughness = Math.min(0.85, base.roughness ?? 0.7);
        palette[name] = m;
      }
    }
    this.paletteCache.set(key, palette);
    return palette;
  }

  _applyPalette(model, palette, hat = true, castShadow = true, receiveShadow = true) {
    model.traverse(o => {
      if (!o.isMesh) return;
      const baseName = o.userData.baseMatName || (o.material && o.material.name) || '';
      if (!o.userData.baseMatName) o.userData.baseMatName = baseName;
      const m = palette[baseName]; if (m) o.material = m;
      o.castShadow = castShadow; o.receiveShadow = receiveShadow; o.frustumCulled = false;
      if (/Headwear/i.test(baseName)) o.visible = !!hat;
      else if (/Teeth/i.test(baseName)) o.visible = false;
      else o.visible = true;
    });
  }

  /* =========================================================
     INSTANCES & ANIMATION CONTROL
     ========================================================= */
  _makeInstance(spec, identity, opts = {}) {
    const proto = this.avatarProto.scene;
    const group = new THREE.Group(); group.name = 'Human_' + (spec.role || 'npc');
    const model = cloneSkeleton(proto);
    const height = spec.height || 1.78;
    const scale = height / this.baseHeight;
    const rnd = (spec.seed || 1) * 9301 + 49297;
    const widthScale = 0.95 + ((rnd % 100) / 100) * 0.11;
    group.scale.set(scale * widthScale, scale, scale * widthScale);
    group.add(model);

    const palette = this.getPalette(identity, spec.suit || 0);
    const showHat = spec.hat === undefined ? true : !!spec.hat;
    const cast = opts.castShadow !== false;
    this._applyPalette(model, palette, showHat, cast, opts.receiveShadow !== false);

    let driver = null;
    model.traverse(o => {
      if (o.isSkinnedMesh && (!driver || o.name === 'Wolf3D_Outfit_Top')) {
        if (!driver || o.name === 'Wolf3D_Outfit_Top') driver = o;
      }
    });
    const mixer = new THREE.AnimationMixer(driver);
    const actions = {};
    for (const [name, clip] of Object.entries(this.clips)) {
      const a = mixer.clipAction(clip); a.enabled = true; a.clampWhenFinished = false; actions[name] = a;
    }
    const bones = {};
    if (driver && driver.skeleton) for (const b of driver.skeleton.bones) bones[b.name.replace(/^mixamorig/, '')] = b;
    // Avatar +Z is its forward direction; every authored ry in the project uses the camera/game
    // convention (0 = north/-Z), so rotate the visual root by PI.
    const baseRy = (spec.ry || 0) + Math.PI;
    const char = {
      spec, group, model, mixer, actions, bones, activity: spec.activity || 'idle', role: spec.role || 'npc',
      phase: (spec.seed || 1) * 1.37, loco: null, path: null, pathTarget: 0, pathDir: 1, speed: spec.speed || 1.1,
      baseX: spec.x || 0, baseZ: spec.z || 0, baseRy, identityId: identity.id, suit: spec.suit || 0, hat: showHat, driver
    };
    group.position.set(char.baseX, 0, char.baseZ);
    group.rotation.y = baseRy;
    return char;
  }

  _loco(char, name, fade = 0.25) {
    if (char.loco === name) return;
    const next = char.actions[name] || char.actions.Idle;
    const prev = char.loco ? char.actions[char.loco] : null;
    if (!next) return;
    next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1);
    if (fade <= 0) {
      next.play(); if (prev && prev !== next) prev.stop();
    } else {
      next.fadeIn(fade).play(); if (prev && prev !== next) prev.fadeOut(fade);
    }
    char.loco = name; char._locoAction = next;
  }

  spawnMain(identity) {
    if (!this.available) return null;
    const spec = { role: 'main', x: 0, z: 2.75, ry: 0, activity: 'idle', suit: 0, height: 1.8, seed: 3 };
    const char = this._makeInstance(spec, identity, { castShadow: true });
    char.group.name = 'MainCharacter';
    this.scene.add(char.group);
    char.isMain = true;
    this._loco(char, 'Idle', 0);
    this.main = char;
    return char;
  }

  setMainIdentity(identity) {
    if (!this.main) return;
    const palette = this.getPalette(identity, 0);
    this._applyPalette(this.main.model, palette, this.main.hat, true, true);
    this.main.identityId = identity.id;
  }

  spawnNPCs(parent, specs, identity, opts = {}) {
    this.clearNPCs();
    if (!this.available || !parent) return;
    this.npcRoot = parent;
    const limit = opts.maxNpc || 30;
    const list = specs.slice(0, limit);
    const castLimit = opts.castLimit ?? this.castLimit;
    list.forEach((spec, i) => {
      const char = this._makeInstance(spec, identity, { castShadow: i < castLimit });
      parent.add(char.group);
      const actMap = { type: 'Type', talk: 'Talk', listen: 'Listen', present: 'Present', walk: 'Walk' };
      const want = actMap[char.activity] || 'Idle';
      if (char.activity === 'walk' && spec.path && spec.path.length > 1) {
        const path = spec.path.map(p => ({ x: p.x, z: p.z }));
        char.path = path; char.pathTarget = 1; char.pathDir = 1;
        char.group.position.set(path[0].x, 0, path[0].z);
        const dx = path[1].x - path[0].x, dz = path[1].z - path[0].z;
        char.baseRy = Math.atan2(dx, dz); char.group.rotation.y = char.baseRy;
        this._loco(char, 'Walk', 0);
        if (char._locoAction) char._locoAction.setEffectiveTimeScale(Math.max(0.55, char.speed / 2.08));
      } else if (char.actions[want]) {
        this._loco(char, want, 0);
      } else {
        this._loco(char, 'Idle', 0);
      }
      if (char._locoAction) char._locoAction.time = (i * 0.63) % (char._locoAction.getClip().duration || 1);
      this.npcs.push(char);
    });
  }

  clearNPCs() {
    for (const ch of this.npcs) {
      // SkeletonUtils.clone gives every skinned mesh its own skeleton, and each
      // skeleton owns a bone-matrix texture; free them or every transform leaks.
      const skels = new Set();
      ch.group.traverse(o => { if (o.isSkinnedMesh && o.skeleton) skels.add(o.skeleton); });
      for (const s of skels) {
        if (s.boneTexture) { try { s.boneTexture.dispose(); } catch (e) { /* noop */ } s.boneTexture = null; }
      }
      if (ch.group.parent) ch.group.parent.remove(ch.group);
      try { ch.mixer.stopAllAction(); } catch (e) { /* noop */ }
    }
    this.npcs = [];
    this.npcRoot = null;
  }

  setMainLocomotion(speed) {
    const m = this.main; if (!m) return;
    if (speed > 2.25) {
      this._loco(m, 'Run', 0.22);
      if (m._locoAction) m._locoAction.setEffectiveTimeScale(Math.min(1.5, speed / 3.45));
    } else if (speed > 0.12) {
      this._loco(m, 'Walk', 0.22);
      if (m._locoAction) m._locoAction.setEffectiveTimeScale(Math.max(0.55, Math.min(1.3, speed / 2.08)));
    } else {
      this._loco(m, 'Idle', 0.3);
      if (m._locoAction) m._locoAction.setEffectiveTimeScale(1);
    }
  }

  update(dt) {
    if (!this.available) return;
    if (this.main) this.main.mixer.update(dt);
    const turn = Math.min(1, dt * 5.2);
    for (const ch of this.npcs) {
      if (ch.path && ch.path.length > 1) {
        const target = ch.path[ch.pathTarget];
        const dx = target.x - ch.group.position.x, dz = target.z - ch.group.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.13) {
          let next = ch.pathTarget + ch.pathDir;
          if (next >= ch.path.length) { ch.pathDir = -1; next = ch.pathTarget - 1; }
          else if (next < 0) { ch.pathDir = 1; next = ch.pathTarget + 1; }
          ch.pathTarget = Math.max(0, Math.min(ch.path.length - 1, next));
        } else {
          const step = Math.min(dist, ch.speed * dt);
          ch.group.position.x += (dx / dist) * step; ch.group.position.z += (dz / dist) * step;
          const desired = Math.atan2(dx, dz);
          let diff = desired - ch.group.rotation.y;
          while (diff > Math.PI) diff -= Math.PI * 2; while (diff < -Math.PI) diff += Math.PI * 2;
          ch.group.rotation.y += diff * turn;
        }
      }
      ch.mixer.update(dt);
    }
  }
}
