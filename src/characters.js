import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';

/* =========================================================
   AIGAMERIA CHARACTER ENGINE — model, palette and skeletal clips

   This module owns the avatar GLB, the outfit recolouring and the
   keyframed clips. It no longer moves anyone: movement, navigation,
   behaviour and collision belong to src/character/*.
   ========================================================= */

const AX = new THREE.Vector3(1, 0, 0);
const AY = new THREE.Vector3(0, 1, 0);
const AZ = new THREE.Vector3(0, 0, 1);
const FPS = 30;
const CLIP_DEFS = [
  { name: 'Idle', dur: 4.0 }, { name: 'Walk', dur: 1.0 }, { name: 'Run', dur: 0.64 },
  { name: 'Type', dur: 1.8 }, { name: 'Talk', dur: 3.2 }, { name: 'Listen', dur: 2.8 },
  { name: 'Present', dur: 3.0 }, { name: 'Turn', dur: 1.0 },
  { name: 'StartWalk', dur: 0.5 }, { name: 'StopWalk', dur: 0.55 },
  { name: 'Sit', dur: 0.9 }, { name: 'SitIdle', dur: 3.6 }, { name: 'StandUp', dur: 0.9 },
  { name: 'Interact', dur: 1.1 }
];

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
const easeInOut = (u) => u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;

export class CharacterSystem {
  constructor(scene, renderer) {
    this.scene = scene; this.renderer = renderer;
    this.available = false;
    this.avatarProto = null;
    this.baseMats = new Map();
    this.clips = {};
    this.paletteCache = new Map();
    this.mapCache = new Map();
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

    // Bind pose from the skeleton's inverse bind matrices. The clips are
    // authored on this rig, so no cross-model retargeting can distort them.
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
      // one stride, expressed in the hips' own travel so the root motion and
      // the ground speed can be matched (no foot skating).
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
    } else if (kind === 'Turn') {
      // In-place turning steps: the weight shifts to alternating feet while the
      // body turns, so a turn never looks like a sliding model.
      const s = Math.sin(P);
      armsDown(1.11, 0.24);
      rot('Hips', AY, 0.16 * s); rot('Spine2', AY, -0.1 * s); rot('Head', AY, 0.12 * s); upd();
      rot('LeftUpLeg', AX, -0.3 * Math.max(0, s)); rot('RightUpLeg', AX, -0.3 * Math.max(0, -s)); upd();
      rot('LeftLeg', AX, 0.5 * Math.max(0, s)); rot('RightLeg', AX, 0.5 * Math.max(0, -s)); upd();
      pos.x += 0.006 * s;
    } else if (kind === 'StartWalk' || kind === 'StopWalk') {
      // First step out of idle / the last step into a stop: the walk pose is
      // faded in (StartWalk) or out (StopWalk) over the clip.
      const u = P / (Math.PI * 2);
      const s = kind === 'StartWalk' ? Math.sin(Math.PI * u) : Math.sin(P) * (1 - u);
      armsDown(1.1, 0.34);
      rot('RightArm', AX, -0.36 * s); rot('LeftArm', AX, 0.36 * s); upd();
      rot('LeftUpLeg', AX, -0.62 * s); rot('RightUpLeg', AX, 0.62 * s); upd();
      rot('LeftLeg', AX, Math.max(0, -s) * 0.9 + 0.08); rot('RightLeg', AX, Math.max(0, s) * 0.9 + 0.08); upd();
      rot('Spine2', AX, 0.05 * Math.abs(s)); rot('Hips', AY, 0.05 * s); rot('Head', AY, 0.04 * s); upd();
      pos.x += 0.012 * s; pos.y += -0.014 * Math.abs(s);
    } else if (kind === 'Interact') {
      // Reach out, touch, return: the right arm leads and the torso follows.
      const u = P / (Math.PI * 2);
      const reach = Math.sin(Math.PI * Math.min(1, Math.max(0, u)));
      armsDown(1.08, 0.2);
      rot('Spine2', AX, 0.1 * reach); upd();
      rot('RightArm', AX, -0.95 * reach); upd();
      rot('RightForeArm', AX, -0.5 * reach); upd();
      rot('RightHand', AX, 0.12 * reach); upd();
      rot('Head', AX, 0.14 * reach); rot('Head', AY, 0.05 * Math.sin(P)); upd();
    } else if (kind === 'Sit' || kind === 'SitIdle' || kind === 'StandUp') {
      // The seated pose is built from the standing rest pose: hips drop onto
      // the seat and travel back, thighs come forward, shins drop, the torso
      // leans and the hands rest near the knees. StandUp blends it out.
      const u = Math.min(1, Math.max(0, P / (Math.PI * 2)));
      // 1 = standing, 0 = seated: Sit fades in, StandUp fades out, SitIdle holds.
      const k = kind === 'StandUp' ? easeInOut(u) : kind === 'Sit' ? 1 - easeInOut(u) : 0;
      const seat = 1 - k;
      pos.y += -0.46 * seat; pos.z += -0.17 * seat;
      armsDown(1.1 - 0.18 * seat, 0.3);
      rot('LeftUpLeg', AX, -1.44 * seat); rot('RightUpLeg', AX, -1.44 * seat); upd();
      rot('LeftLeg', AX, 1.38 * seat); rot('RightLeg', AX, 1.38 * seat); upd();
      rot('Spine', AX, 0.1 * seat); rot('Spine2', AX, 0.08 * seat); upd();
      rot('RightArm', AX, -0.46 * seat + 0.012 * Math.sin(P)); rot('LeftArm', AX, -0.46 * seat - 0.012 * Math.sin(P)); upd();
      rot('RightForeArm', AX, -0.55 * seat); rot('LeftForeArm', AX, -0.55 * seat); upd();
      rot('Head', AX, -0.03 * seat); rot('Head', AY, 0.03 * Math.sin(P)); upd();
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
    const clips = {};
    for (const def of CLIP_DEFS) {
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
     INSTANCES (animation only; movement belongs to CharacterRuntime)
     ========================================================= */
  createCharacter(spec, identity, opts = {}) {
    const proto = this.avatarProto.scene;
    const group = new THREE.Group(); group.name = 'Human_' + (spec.role || 'npc');
    const model = cloneSkeleton(proto);
    const height = spec.height || 1.78;
    const scale = height / this.baseHeight;
    const seed = spec.seed || 1;
    const widthScale = 0.95 + (((seed * 9301 + 49297) % 100) / 100) * 0.11;
    group.scale.set(scale * widthScale, scale, scale * widthScale);
    group.add(model);

    const palette = this.getPalette(identity, spec.suit || 0);
    const showHat = spec.hat === undefined ? true : !!spec.hat;
    this._applyPalette(model, palette, showHat, opts.shadow !== false, opts.receiveShadow !== false);

    let driver = null;
    model.traverse(o => {
      if (o.isSkinnedMesh && (!driver || o.name === 'Wolf3D_Outfit_Top')) {
        if (!driver || o.name === 'Wolf3D_Outfit_Top') driver = o;
      }
    });
    const mixer = new THREE.AnimationMixer(driver);
    const actions = {};
    for (const [name, clip] of Object.entries(this.clips)) {
      const a = mixer.clipAction(clip); a.enabled = true; a.setEffectiveWeight(0); actions[name] = a;
    }
    const bones = {};
    if (driver && driver.skeleton) for (const b of driver.skeleton.bones) bones[b.name.replace(/^mixamorig/, '')] = b;
    return {
      spec, role: spec.role || 'npc', activity: spec.activity || 'idle',
      group, model, mixer, actions, bones, driver, height, seed
    };
  }

  setIdentityPalette(char, identity) {
    if (!char || !char.model) return;
    const palette = this.getPalette(identity, char.spec.suit || 0);
    this._applyPalette(char.model, palette, char.spec.hat === undefined ? true : !!char.spec.hat, true, true);
  }

  disposeCharacter(char) {
    if (!char) return;
    if (char.mixer) { try { char.mixer.stopAllAction(); } catch (e) { /* noop */ } }
    const skels = new Set();
    if (char.group) char.group.traverse(o => { if (o.isSkinnedMesh && o.skeleton) skels.add(o.skeleton); });
    for (const s of skels) {
      if (s.boneTexture) { try { s.boneTexture.dispose(); } catch (e) { /* noop */ } s.boneTexture = null; }
    }
  }
}
