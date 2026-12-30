/* =========================================================
   PORTRAIT STUDIO — real front-facing ID photos of the cast

   Renders the actual 3D employee standing in the room (their routed GLB model,
   proportions, hair, glasses and outfit) from the front, framed like a
   personnel photo, into a small image used by the People panel. One extra
   small off-screen WebGL context is created lazily and every photo is cached
   by profile + persona, so opening the panel is instant after the first time.
   ========================================================= */
import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';

const SIZE = 224;

const safeHex = (v, fallback) => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v).toLowerCase() : fallback);
const rgba = (hex, a) => {
  const h = safeHex(hex, '#c8a46f').slice(1);
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

export class PortraitStudio {
  constructor() {
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.current = null;
    this.canvas2d = null;
    this.cache = new Map();
    this.liveCache = new Map();
    this.unavailable = false;
  }

  _ensure() {
    if (this.renderer) return true;
    if (this.unavailable || typeof document === 'undefined') return false;
    try {
      const canvas = document.createElement('canvas');
      const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true, powerPreference: 'low-power' });
      renderer.setPixelRatio(1);
      renderer.setSize(SIZE, SIZE, false);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.18;
      renderer.setClearColor(0x000000, 0);

      const scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight(0xfff2e2, 0x262c35, 2.1));
      const key = new THREE.DirectionalLight(0xfff4e6, 2.4);
      key.position.set(1.1, 1.9, 3.2); scene.add(key);
      const fill = new THREE.DirectionalLight(0xc7d8ff, 1.0);
      fill.position.set(-1.7, 1.1, 2.6); scene.add(fill);
      const rim = new THREE.DirectionalLight(0xffdfb8, 1.3);
      rim.position.set(-0.5, 2.0, -2.6); scene.add(rim);

      const camera = new THREE.PerspectiveCamera(26, 1, 0.05, 30);
      const out = document.createElement('canvas');
      out.width = SIZE; out.height = SIZE;
      this.renderer = renderer; this.scene = scene; this.camera = camera;
      this.canvas2d = out;
      return true;
    } catch (e) {
      this.unavailable = true;
      return false;
    }
  }

  _key(ch) {
    const p = ch && ch.profile ? ch.profile : {};
    const persona = Object.assign({}, (p && p.persona) || {}, (ch && ch.persona) || {});
    return [
      p.id || (ch && ch.id) || 'npc', ch && ch.rbModel || '', persona.model || '',
      Number(persona.height) || 0, Number(persona.build) || 0, Number(persona.torso) || 0, Number(persona.arms) || 0,
      Array.isArray(persona.accessories) ? persona.accessories.join(',') : ''
    ].join('|');
  }

  /* The cached photo for this employee, if it has already been rendered. */
  cached(ch) {
    if (!ch) return null;
    return this.cache.get(this._key(ch)) || null;
  }

  /* A data URL of this employee's front-facing ID photo, or null when WebGL
     is unavailable. */
  photoFor(ch, clips) {
    if (!ch || !ch.model || !ch.group || !clips) return null;
    const key = this._key(ch);
    if (this.cache.has(key)) return this.cache.get(key);
    if (!this._ensure()) return null;
    let root = null;
    let model = null;
    let mixer = null;
    try {
      root = new THREE.Group();
      root.scale.copy(ch.group.scale);
      model = cloneSkeleton(ch.model);
      root.add(model);
      this.scene.add(root);

      // Neutral, front-facing standing pose for the photograph.
      const clip = clips['Idle' + (ch.clipSet || 'M')] || clips.IdleM || clips.IdleF || null;
      if (clip) {
        mixer = new THREE.AnimationMixer(model);
        const action = mixer.clipAction(clip);
        action.play();
        mixer.setTime(0.12);
      }
      model.traverse((o) => {
        if (o.isSkinnedMesh) {
          o.frustumCulled = false;
          if (o.morphTargetInfluences) o.morphTargetInfluences.fill(0);
        }
      });
      root.updateMatrixWorld(true);

      // Framing from the employee's real rendered height (the skinned mesh
      // bounding box is unreliable): head-and-shoulders window with a small
      // margin above the head, like a personnel ID photo.
      const personaAll = Object.assign({}, (ch.profile && ch.profile.persona) || {}, ch.persona || {});
      const bodyH = Number(ch.height) > 0.9 ? Number(ch.height) : (Number(personaAll.height) || 1.75);
      const windowH = bodyH * 0.27;
      const top = bodyH + bodyH * 0.035;
      const targetY = top - windowH / 2;
      const dist = (windowH / 2) / Math.tan((this.camera.fov / 2) * Math.PI / 180);
      this.camera.position.set(0, targetY + 0.004, dist);
      this.camera.lookAt(0, targetY, 0);
      this.camera.updateProjectionMatrix();

      this.renderer.render(this.scene, this.camera);

      const ctx = this.canvas2d.getContext('2d');
      const persona = personaAll;
      const accent = safeHex(persona.accent, '#c8a46f');
      const bg = ctx.createLinearGradient(0, 0, SIZE, SIZE);
      bg.addColorStop(0, '#3c4552');
      bg.addColorStop(1, '#171b22');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, SIZE, SIZE);
      const glow = ctx.createRadialGradient(SIZE * 0.5, SIZE * 0.36, 6, SIZE * 0.5, SIZE * 0.44, SIZE * 0.72);
      glow.addColorStop(0, rgba(accent, 0.34));
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, SIZE, SIZE);
      ctx.drawImage(this.renderer.domElement, 0, 0, SIZE, SIZE);
      // Soft vignette to finish it like a studio headshot.
      const vig = ctx.createRadialGradient(SIZE * 0.5, SIZE * 0.48, SIZE * 0.32, SIZE * 0.5, SIZE * 0.5, SIZE * 0.78);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, 'rgba(4,6,10,0.45)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, SIZE, SIZE);

      const url = this.canvas2d.toDataURL('image/jpeg', 0.88);
      this.cache.set(key, url);
      return url;
    } catch (e) {
      return null;
    } finally {
      if (root) {
        try {
          if (mixer) mixer.stopAllAction();
          const skels = new Set();
          root.traverse((o) => { if (o.isSkinnedMesh && o.skeleton) skels.add(o.skeleton); });
          for (const s of skels) if (s.boneTexture) { try { s.boneTexture.dispose(); } catch (e) { /* noop */ } }
          this.scene.remove(root);
        } catch (e) { /* noop */ }
      }
    }
  }

  /* Wide 1.2 m framing capture of the same employee, used by the blind identity
     review desk as the "live" side: head, shoulders and torso against a cooler
     room-like backdrop (deliberately different from the head-and-shoulders
     People studio photo so matching them is a real identity test). */
  liveFrameFor(ch, clips) {
    if (!ch || !ch.model || !ch.group || !clips) return null;
    const key = 'live|' + this._key(ch);
    if (this.liveCache.has(key)) return this.liveCache.get(key);
    if (!this._ensure()) return null;
    let root = null, model = null, mixer = null;
    try {
      root = new THREE.Group();
      root.scale.copy(ch.group.scale);
      model = cloneSkeleton(ch.model);
      root.add(model);
      this.scene.add(root);
      const clip = clips['Idle' + (ch.clipSet || 'M')] || clips.IdleM || clips.IdleF || null;
      if (clip) {
        mixer = new THREE.AnimationMixer(model);
        const action = mixer.clipAction(clip);
        action.play();
        mixer.setTime(0.31);
      }
      model.traverse((o) => {
        if (o.isSkinnedMesh) {
          o.frustumCulled = false;
          if (o.morphTargetInfluences) o.morphTargetInfluences.fill(0);
        }
      });
      root.updateMatrixWorld(true);
      const personaAll = Object.assign({}, (ch.profile && ch.profile.persona) || {}, ch.persona || {});
      const bodyH = Number(ch.height) > 0.9 ? Number(ch.height) : (Number(personaAll.height) || 1.75);
      const windowH = 1.2; // 1.2 m vertical framing
      const top = bodyH + bodyH * 0.055;
      const targetY = Math.max(windowH / 2 - 0.2, top - windowH / 2);
      const dist = (windowH / 2) / Math.tan((this.camera.fov / 2) * Math.PI / 180);
      this.camera.position.set(0, targetY + 0.06, dist);
      this.camera.lookAt(0, targetY, 0);
      this.camera.updateProjectionMatrix();
      this.renderer.render(this.scene, this.camera);

      const ctx = this.canvas2d.getContext('2d');
      const accent = safeHex(personaAll.accent, '#c8a46f');
      const bg = ctx.createLinearGradient(0, 0, 0, SIZE);
      bg.addColorStop(0, '#2c3644');
      bg.addColorStop(0.70, '#1b2330');
      bg.addColorStop(0.71, '#121821');
      bg.addColorStop(1, '#0a0e14');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, SIZE, SIZE);
      const glow = ctx.createRadialGradient(SIZE * 0.5, SIZE * 0.3, 8, SIZE * 0.5, SIZE * 0.46, SIZE * 0.82);
      glow.addColorStop(0, rgba(accent, 0.26));
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, SIZE, SIZE);
      ctx.drawImage(this.renderer.domElement, 0, 0, SIZE, SIZE);
      const vig = ctx.createRadialGradient(SIZE * 0.5, SIZE * 0.5, SIZE * 0.34, SIZE * 0.5, SIZE * 0.5, SIZE * 0.8);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, 'rgba(4,6,10,0.35)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, SIZE, SIZE);
      const url = this.canvas2d.toDataURL('image/jpeg', 0.88);
      this.liveCache.set(key, url);
      return url;
    } catch (e) {
      return null;
    } finally {
      if (root) {
        try {
          if (mixer) mixer.stopAllAction();
          const skels = new Set();
          root.traverse((o) => { if (o.isSkinnedMesh && o.skeleton) skels.add(o.skeleton); });
          for (const s of skels) if (s.boneTexture) { try { s.boneTexture.dispose(); } catch (e) { /* noop */ } }
          this.scene.remove(root);
        } catch (e) { /* noop */ }
      }
    }
  }

  clear() { this.cache.clear(); this.liveCache.clear(); }

  dispose() {
    try { if (this.renderer) this.renderer.dispose(); } catch (e) { /* noop */ }
    this.renderer = null; this.scene = null; this.camera = null; this.cache.clear(); this.liveCache.clear(); this.current = null;
  }
}
