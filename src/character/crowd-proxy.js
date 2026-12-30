import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* =========================================================
   FAR-CROWD INSTANCED SILHOUETTES (ticket ee59505c)

   One InstancedMesh draws every far-tier NPC as a low-poly humanoid body
   (torso, head, arms, legs, ~700 triangles) instead of running its skinned
   meshes, morph targets and animation mixer. The full model is hidden while a
   character is in the far tier and restored as soon as it moves closer.
   The proxy material is plain vertex-coloured standard, no skinning, no
   morphs, one draw call for the whole far crowd.
   ========================================================= */

function paint(geo, hex) {
  const raw = String(hex).replace('#', '');
  const n = parseInt(raw, 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const count = geo.attributes.position.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) { colors[i * 3] = r; colors[i * 3 + 1] = g; colors[i * 3 + 2] = b; }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

export function buildCrowdBodyGeometry() {
  const suit = '#2c3642', skin = '#c9a184', hair = '#2a2118', shoe = '#1c1f24';
  const parts = [];
  const add = (geo, hex, x, y, z) => { geo.translate(x, y, z); parts.push(paint(geo, hex)); };
  // Torso (chest + hips) and neck, sized for a 1.78 m body standing at y = 0.
  add(new THREE.CapsuleGeometry(0.165, 0.36, 3, 8), suit, 0, 1.16, 0);
  add(new THREE.CapsuleGeometry(0.145, 0.14, 3, 8), suit, 0, 0.92, 0);
  add(new THREE.CapsuleGeometry(0.05, 0.06, 2, 6), skin, 0, 1.49, 0);
  // Head + a hair cap on top/back.
  add(new THREE.SphereGeometry(0.105, 10, 8), skin, 0, 1.61, 0.005);
  const cap = new THREE.SphereGeometry(0.108, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55);
  add(cap, hair, 0, 1.625, -0.012);
  // Arms hanging at the sides, slightly forward.
  for (const s of [-1, 1]) {
    add(new THREE.CapsuleGeometry(0.05, 0.26, 2, 6), suit, s * 0.225, 1.22, 0.02);
    add(new THREE.CapsuleGeometry(0.042, 0.24, 2, 6), suit, s * 0.235, 0.92, 0.05);
    add(new THREE.SphereGeometry(0.045, 6, 5), skin, s * 0.24, 0.765, 0.07);
  }
  // Legs + feet.
  for (const s of [-1, 1]) {
    add(new THREE.CapsuleGeometry(0.07, 0.34, 2, 6), suit, s * 0.085, 0.62, 0);
    add(new THREE.CapsuleGeometry(0.058, 0.34, 2, 6), suit, s * 0.09, 0.27, 0);
    add(new THREE.BoxGeometry(0.105, 0.07, 0.235), shoe, s * 0.09, 0.035, 0.045);
  }
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (merged) { merged.computeBoundingSphere(); merged.computeBoundingBox(); }
  return merged;
}

export class CrowdProxy {
  constructor(parent, capacity = 32) {
    this.capacity = Math.max(1, capacity);
    this.geometry = buildCrowdBodyGeometry();
    this.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.03, envMapIntensity: 0.7 });
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, this.capacity);
    this.mesh.name = 'CrowdFarProxy';
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.triangles = this.geometry && this.geometry.index ? this.geometry.index.count / 3 : (this.geometry && this.geometry.attributes.position ? this.geometry.attributes.position.count / 3 : 0);
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._axisY = new THREE.Vector3(0, 1, 0);
    this.count = 0;
    this.parent = parent || null;
    if (this.parent) this.parent.add(this.mesh);
  }

  begin() { this.count = 0; }

  add(x, y, z, yaw, scale = 1) {
    if (this.count >= this.capacity) return false;
    this._p.set(x, y, z);
    this._q.setFromAxisAngle(this._axisY, yaw || 0);
    this._s.setScalar(scale);
    this._m.compose(this._p, this._q, this._s);
    this.mesh.setMatrixAt(this.count, this._m);
    this.count++;
    return true;
  }

  end() {
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    if (this.count > 0) this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    if (this.mesh.parent) this.mesh.parent.remove(this.mesh);
    try { this.geometry.dispose(); } catch (e) { /* noop */ }
    try { this.material.dispose(); } catch (e) { /* noop */ }
    this.mesh.dispose && this.mesh.dispose();
    this.parent = null;
  }
}
