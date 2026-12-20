import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton, retargetClip } from 'three/addons/utils/SkeletonUtils.js';

const SIDE = new THREE.Vector3(1, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3();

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
    this.prototypes = null;
    this.avatarProto = null; this.rigProto = null;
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
  }

  async load(onProgress) {
    const loader = new GLTFLoader();
    const loadOne = (url, label, p0, p1) => new Promise((res, rej) => {
      loader.load(url, res, (ev) => {
        if (ev && ev.total && onProgress) onProgress(p0 + (p1 - p0) * (ev.loaded / ev.total), label);
      }, (err) => rej(new Error('Could not load ' + url + ': ' + (err && err.message ? err.message : err))));
    });
    const [avatar, rig] = await Promise.all([
      loadOne('assets/models/avatar.glb', 'Realistic human cast', 0.52, 0.86),
      loadOne('assets/models/rig_source.glb', 'Animation rig', 0.86, 0.99)
    ]);
    this.avatarProto = avatar; this.rigProto = rig;
    this.avatarProto.scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(avatar.scene);
    this.baseHeight = Math.max(1.5, box.max.y - box.min.y);
    // Because the sampled character's origin is at the feet, the bounding box min y is used to normalise.
    this.footOffset = box.min.y;

    // Gather skinned meshes
    let targetMesh = null, sourceMesh = null;
    avatar.scene.traverse(o => { if (o.isSkinnedMesh && !targetMesh) targetMesh = o; if (o.isMesh) { this.triangles += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; } });
    rig.scene.traverse(o => { if (o.isSkinnedMesh && !sourceMesh) sourceMesh = o; });
    if (!targetMesh || !sourceMesh) throw new Error('Rigged meshes missing from character assets.');

    // Base materials by name
    avatar.scene.traverse(o => { if (o.isMesh && o.material && o.material.name && !this.baseMats.has(o.material.name)) this.baseMats.set(o.material.name, o.material); });

    // Retarget Idle / Walk / Run from the rig source onto the avatar skeleton
    const targetBoneNames = targetMesh.skeleton.bones.map(b => b.name);
    const sourceBoneNames = new Set(sourceMesh.skeleton.bones.map(b => b.name));
    const names = {};
    for (const b of targetBoneNames) {
      if (sourceBoneNames.has('mixamorig' + b)) names[b] = 'mixamorig' + b;
      else if (sourceBoneNames.has(b)) names[b] = b;
    }
    const wanted = [['Idle', /idle/i], ['Walk', /walk/i], ['Run', /run/i]];
    for (const [key, re] of wanted) {
      const src = rig.animations.find(a => re.test(a.name));
      if (!src) continue;
      try {
        const clip = retargetClip(targetMesh, sourceMesh, src, { hip: 'Hips', names, fps: 30 });
        clip.name = key;
        this.clips[key] = clip;
      } catch (err) {
        console.warn('[ONE ROOM] Could not retarget ' + key, err);
      }
    }
    if (!this.clips.Idle) throw new Error('Animation retargeting produced no Idle clip.');
    this.available = true;
    return { height: this.baseHeight, clips: Object.keys(this.clips), bones: targetBoneNames.length };
  }

  /* ---------- Outfit recolouring ---------- */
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
    this.mapCache.set(cacheKey, tex);
    return tex;
  }

  _clothMat(baseName, baseMat, hex, rough = 0.74) {
    const m = baseMat.clone();
    const recolored = this._recolorMap(baseMat.map, hex, baseName);
    if (recolored) m.map = recolored;
    m.color.set(0xffffff); m.roughness = rough; m.metalness = 0.0; m.envMapIntensity = 0.75;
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
    const footwearHex = '#1c1714';
    const hatHex = mixHex(suitHex, 0.6);
    for (const [name, base] of this.baseMats.entries()) {
      if (/Outfit_Top/i.test(name)) palette[name] = this._clothMat(name, base, suitHex, 0.72);
      else if (/Outfit_Bottom/i.test(name)) palette[name] = this._clothMat(name, base, bottomHex, 0.78);
      else if (/Outfit_Footwear/i.test(name)) palette[name] = this._clothMat(name, base, footwearHex, 0.5);
      else if (/Headwear/i.test(name)) palette[name] = this._clothMat(name, base, hatHex, 0.66);
      else {
        const m = base.clone();
        m.envMapIntensity = /Skin|Body/i.test(name) ? 0.7 : 0.9;
        if (/Skin|Head/i.test(name)) m.roughness = Math.min(0.85, base.roughness ?? 0.7);
        palette[name] = m;
      }
    }
    this.paletteCache.set(key, palette);
    return palette;
  }

  _applyPalette(model, palette, hat = false, castShadow = true, receiveShadow = true) {
    model.traverse(o => {
      if (!o.isMesh) return;
      const baseName = o.userData.baseMatName || (o.material && o.material.name) || '';
      if (!o.userData.baseMatName) o.userData.baseMatName = baseName;
      const m = palette[baseName];
      if (m) o.material = m;
      o.castShadow = castShadow; o.receiveShadow = receiveShadow; o.frustumCulled = false;
      if (/Headwear/i.test(baseName)) o.visible = !!hat;
    });
  }

  _makeInstance(spec, identity, opts = {}) {
    const proto = this.avatarProto.scene;
    const group = new THREE.Group(); group.name = 'Human_' + (spec.role || 'npc');
    const model = cloneSkeleton(proto);
    const height = spec.height || 1.78;
    const scale = height / this.baseHeight;
    const rnd = (spec.seed || 1) * 9301 + 49297;
    const widthScale = 0.95 + ((rnd % 100) / 100) * 0.11;
    group.scale.set(scale * widthScale, scale, scale * widthScale);
    model.position.y = -this.footOffset * 0; // origin is already at the feet of the normalised avatar
    group.add(model);
    const palette = this.getPalette(identity, spec.suit || 0);
    const cast = opts.castShadow !== false;
    const showHat = spec.hat === undefined ? true : !!spec.hat;
    this._applyPalette(model, palette, showHat, cast, opts.receiveShadow !== false);
    // find skinned mesh to drive bone tracks
    let driver = null;
    model.traverse(o => {
      if (o.isSkinnedMesh && (!driver || o.name === 'Wolf3D_Outfit_Top')) { if (!driver || o.name === 'Wolf3D_Outfit_Top') driver = o; }
    });
    if (!driver) { model.traverse(o => { if (o.isSkinnedMesh && !driver) driver = o; }); }
    const mixer = new THREE.AnimationMixer(driver);
    const actions = {};
    for (const [name, clip] of Object.entries(this.clips)) {
      const a = mixer.clipAction(clip); a.enabled = true; actions[name] = a;
    }
    const bones = {};
    if (driver && driver.skeleton) {
      for (const b of driver.skeleton.bones) {
        const simple = b.name.replace(/^mixamorig/, '');
        bones[simple] = b;
      }
    }
    const char = {
      spec, group, model, mixer, actions, bones, activity: spec.activity || 'idle', role: spec.role || 'npc',
      phase: (spec.seed || 1) * 1.37, loco: null, path: null, pathIndex: 0, pathDir: 1, speed: spec.speed || 1.1,
      baseX: spec.x || 0, baseZ: spec.z || 0, baseRy: spec.ry || 0, hat: showHat, identityId: identity.id, suit: spec.suit || 0,
      driver
    };
    group.position.set(char.baseX, 0, char.baseZ);
    group.rotation.y = char.baseRy;
    return char;
  }

  _loco(char, name, fade = 0.25) {
    if (char.loco === name) return;
    const next = char.actions[name] || char.actions.Idle;
    const prev = char.loco ? char.actions[char.loco] : null;
    if (!next) return;
    if (fade <= 0) {
      next.reset().setEffectiveWeight(1).play();
      if (prev && prev !== next) prev.stop();
    } else {
      next.reset().setEffectiveWeight(1).fadeIn(fade).play();
      if (prev && prev !== next) prev.fadeOut(fade);
    }
    char.loco = name;
    char._locoAction = next;
  }

  spawnMain(identity) {
    if (!this.available) return null;
    const spec = { role: 'main', x: 0, z: 6.45, ry: 0, activity: 'idle', suit: 0, height: 1.8, seed: 3 };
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
    this._applyPalette(this.main.model, palette, this.main.hat === undefined ? true : this.main.hat, true, true);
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
      if (char.actions.Walk && char.activity === 'walk' && spec.path && spec.path.length > 1) {
        const path = spec.path.map(p => ({ x: p.x, z: p.z }));
        char.path = path; char.pathTarget = 1; char.pathDir = 1;
        char.group.position.set(path[0].x, 0, path[0].z);
        const dx = path[1].x - path[0].x, dz = path[1].z - path[0].z;
        char.baseRy = Math.atan2(-dx, -dz); char.group.rotation.y = char.baseRy;
        this._loco(char, 'Walk', 0);
        char._locoAction.timeScale = Math.max(0.7, char.speed / 1.22);
      } else if (char.actions.Idle) {
        this._loco(char, 'Idle', 0);
        char.actions.Idle.time = (i * 0.37) % 1.8;
      }
      this.npcs.push(char);
    });
  }

  clearNPCs() {
    for (const ch of this.npcs) {
      if (ch.group.parent) ch.group.parent.remove(ch.group);
      try { ch.mixer.stopAllAction(); } catch (e) { /* noop */ }
    }
    this.npcs = [];
    this.npcRoot = null;
  }

  /* ---------- Per-frame posing on top of idle animation ---------- */
  _pose(char, dt, time) {
    const act = char.activity; if (act === 'idle' || act === 'walk') return;
    const B = char.bones; if (!B) return;
    const rArm = B.RightArm, lArm = B.LeftArm, rFore = B.RightForeArm, lFore = B.LeftForeArm, neck = B.Neck, head = B.Head, spine = B.Spine2;
    if (!rArm || !lArm) return;
    const side = _v.copy(SIDE).applyQuaternion(char.group.quaternion).normalize();
    const t = time + char.phase;
    const g = char.group; g.updateMatrixWorld(true);
    // NOTE: around the character's right axis, a POSITIVE angle swings a hanging arm forward.
    if (act === 'type') {
      rArm.rotateOnWorldAxis(side, 0.42); lArm.rotateOnWorldAxis(side, 0.42);
      g.updateMatrixWorld(true);
      if (rFore) rFore.rotateOnWorldAxis(side, 0.92 + Math.sin(t * 8.4) * 0.055);
      if (lFore) lFore.rotateOnWorldAxis(side, 0.92 + Math.sin(t * 8.1 + 1.2) * 0.055);
      g.updateMatrixWorld(true);
      if (B.RightHand) B.RightHand.rotateOnWorldAxis(side, 0.12 + Math.sin(t * 8.4 + 0.6) * 0.08);
      if (B.LeftHand) B.LeftHand.rotateOnWorldAxis(side, 0.12 + Math.sin(t * 8.1 + 1.8) * 0.08);
      if (head) head.rotateOnWorldAxis(UP, Math.sin(t * 0.5) * 0.12);
    } else if (act === 'present') {
      const swing = Math.sin(t * 1.6) * 0.16;
      rArm.rotateOnWorldAxis(side, 1.12 + swing);
      lArm.rotateOnWorldAxis(side, 0.25);
      g.updateMatrixWorld(true);
      if (rFore) rFore.rotateOnWorldAxis(side, 0.42 + Math.sin(t * 1.6 + 0.6) * 0.15);
      if (lFore) lFore.rotateOnWorldAxis(side, 0.7);
      g.updateMatrixWorld(true);
      if (head) head.rotateOnWorldAxis(UP, Math.sin(t * 0.55) * 0.22);
    } else if (act === 'talk') {
      const s1 = Math.sin(t * 2.0), s2 = Math.sin(t * 1.4 + 1.1);
      rArm.rotateOnWorldAxis(side, 0.42 + s1 * 0.16);
      lArm.rotateOnWorldAxis(side, 0.26 + s2 * 0.08);
      g.updateMatrixWorld(true);
      if (rFore) rFore.rotateOnWorldAxis(side, 0.74 + s1 * 0.22);
      if (lFore) lFore.rotateOnWorldAxis(side, 0.52 + s2 * 0.12);
      g.updateMatrixWorld(true);
      if (head) { head.rotateOnWorldAxis(UP, Math.sin(t * 0.9) * 0.26); head.rotateOnWorldAxis(side, Math.sin(t * 1.7) * 0.05); }
      if (spine) spine.rotateOnWorldAxis(UP, Math.sin(t * 0.8 + 0.4) * 0.07);
    } else if (act === 'listen') {
      lArm.rotateOnWorldAxis(side, 0.12); rArm.rotateOnWorldAxis(side, 0.24);
      g.updateMatrixWorld(true);
      if (rFore) rFore.rotateOnWorldAxis(side, 0.62 + Math.sin(t * 1.1) * 0.05);
      g.updateMatrixWorld(true);
      if (head) { head.rotateOnWorldAxis(UP, Math.sin(t * 0.5 + 0.8) * 0.14); head.rotateOnWorldAxis(side, Math.max(0, Math.sin(t * 1.9)) * 0.08); }
    }
  }

  setMainLocomotion(speed) {
    const m = this.main; if (!m) return;
    if (speed > 2.2) { this._loco(m, 'Run', 0.22); if (m._locoAction) m._locoAction.timeScale = Math.min(1.5, speed / 3.55); }
    else if (speed > 0.12) { this._loco(m, 'Walk', 0.22); if (m._locoAction) m._locoAction.timeScale = Math.max(0.65, Math.min(1.35, speed / 1.25)); }
    else this._loco(m, 'Idle', 0.3);
  }

  update(dt, time) {
    if (!this.available) return;
    // main
    if (this.main) {
      this.main.mixer.update(dt);
    }
    // NPCs
    for (const ch of this.npcs) {
      if (ch.path && ch.path.length > 1) {
        const target = ch.path[ch.pathTarget];
        const dx = target.x - ch.group.position.x, dz = target.z - ch.group.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.12) {
          let next = ch.pathTarget + ch.pathDir;
          if (next >= ch.path.length) { ch.pathDir = -1; next = ch.pathTarget - 1; }
          else if (next < 0) { ch.pathDir = 1; next = ch.pathTarget + 1; }
          ch.pathTarget = Math.max(0, Math.min(ch.path.length - 1, next));
        } else {
          const step = Math.min(dist, ch.speed * dt);
          ch.group.position.x += (dx / dist) * step; ch.group.position.z += (dz / dist) * step;
          const desired = Math.atan2(-dx, -dz);
          let diff = desired - ch.group.rotation.y;
          while (diff > Math.PI) diff -= Math.PI * 2; while (diff < -Math.PI) diff += Math.PI * 2;
          ch.group.rotation.y += diff * Math.min(1, dt * 5.5);
        }
      }
      ch.mixer.update(dt);
      this._pose(ch, dt, time);
    }
  }
}
