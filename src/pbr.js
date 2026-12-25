/* =========================================================
   FREE PBR TEXTURE LOADER (Poly Haven CC0)
   QA 02B / 03A / 03B / 03C

   Assets are chosen at runtime from the official files API
   (https://api.polyhaven.com/files/<id>), never from guessed URLs:
   the 1k JPG URL for Diffuse, nor_gl and arm is read from the files
   list, fetched once and downscaled to the active quality budget.
   Albedo is uploaded as sRGB; normal and ARM stay linear. ARM packs
   R = ambient occlusion, G = roughness, B = metalness, so roughness and
   metalness are driven by the map with the scalar multipliers set to 1
   (no roughness double-multiply). If the API, CORS or the image fails,
   the existing procedural material remains untouched and usable.
   ========================================================= */

import * as THREE from 'three';
import { applySlotsToMaterialAndTiles } from './materials.js';

export const POLYHAVEN_META = {
  herringbone_parquet: {
    name: 'Herringbone Parquet', dimensionsMm: [3400, 3400], license: 'CC0',
    authors: ['Jenelle van Heerden (processing)', 'Sergej Majboroda (photography)'],
    source: 'https://polyhaven.com/a/herringbone_parquet', api: 'https://api.polyhaven.com/files/herringbone_parquet'
  },
  american_walnut_veneer: {
    name: 'American Walnut Veneer', dimensionsMm: [1000, 1000], license: 'CC0',
    authors: ['Jenelle van Heerden'], source: 'https://polyhaven.com/a/american_walnut_veneer',
    api: 'https://api.polyhaven.com/files/american_walnut_veneer'
  },
  concrete_floor_01: {
    name: 'Concrete Floor 01', dimensionsMm: [2000, 2000], license: 'CC0',
    authors: ['Rob Tuytel'], source: 'https://polyhaven.com/a/concrete_floor_01',
    api: 'https://api.polyhaven.com/files/concrete_floor_01'
  }
};

/* Material name in src/materials.js <- Poly Haven id + physical tile size.
   The tile size equals the real asset dimensions from metadata (3.4 m
   herringbone, 1.0 m walnut veneer, 2.0 m concrete). */
export const PBR_TARGETS = [
  // Diorama material pass: no colour tint and no roughness floor on the floor.
  // Let the scan's own albedo and ARM roughness respond to the calmer IBL; the
  // old tint 0xcbbba4 + minRoughness 0.72 is what made the parquet muddy.
  { material: 'oakFloor', id: 'herringbone_parquet', tileMetres: 3.4, normalScale: 0.5, tint: 0xffffff, roughness: 1.0, metalness: 1.0, envMapIntensity: 0.3, aoMapIntensity: 1.0 },
  { material: 'walnut', id: 'american_walnut_veneer', tileMetres: 1.0, normalScale: 0.45, tint: 0xffffff, roughness: 1.0, metalness: 1.0, envMapIntensity: 0.45, minRoughness: 0.4, aoMapIntensity: 1.0 },
  { material: 'concreteFloor', id: 'concrete_floor_01', tileMetres: 2.0, normalScale: 0.5, tint: 0xffffff, roughness: 1.0, metalness: 1.0, envMapIntensity: 0.42, minRoughness: 0.45, aoMapIntensity: 1.0 }
];

export const pbrStatus = { attempted: false, loaded: [], failed: [], fallback: [] };

function pickUrl(files, key) {
  const set = files && files[key];
  if (!set) return null;
  const res = set['1k'] || set['2k'];
  if (!res) return null;
  return (res.jpg && res.jpg.url) || (res.png && res.png.url) || null;
}

function loadImage(url, crossOrigin = 'anonymous') {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = crossOrigin;
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image failed: ' + url));
    img.src = url;
  });
}

function imageToTexture(img, { maxSize = 1024, colorSpace = THREE.NoColorSpace, repeat = [1, 1], minRoughness = 0 } = {}) {
  let w = img.naturalWidth || img.width || 1024;
  let h = img.naturalHeight || img.height || 1024;
  const scale = Math.min(1, maxSize / Math.max(w, h));
  w = Math.max(1, Math.round(w * scale));
  h = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, w, h);
  if (minRoughness > 0) {
    try {
      // ARM packs AO in R, roughness in G, metalness in B. Lift low G values
      // only, leaving AO/metalness intact: glossy patches of a scan can no
      // longer become a mirror of a bright window or floor bounce.
      const im = ctx.getImageData(0, 0, w, h);
      const min = Math.max(0, Math.min(255, Math.round(minRoughness * 255)));
      const d = im.data;
      for (let i = 1; i < d.length; i += 4) if (d[i] < min) d[i] = min;
      ctx.putImageData(im, 0, 0);
    } catch (e) { /* canvas readback refused: the scalar roughness still applies */ }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = colorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/* Fetch one Poly Haven set from the files API and build three CanvasTextures. */
export async function loadPbrSet(id, { maxSize = 1024, signal, minRoughness = 0 } = {}) {
  const meta = POLYHAVEN_META[id];
  if (!meta) throw new Error('Unknown Poly Haven asset: ' + id);
  const res = await fetch(meta.api, {
    cache: 'force-cache', signal,
    headers: { 'X-Petros-Client': 'one-room-armish-pbr/1.0 (asset metadata; CC0)' }
  });
  if (!res.ok) throw new Error('Poly Haven API HTTP ' + res.status + ' for ' + id);
  const files = await res.json();
  const diffuseUrl = pickUrl(files, 'Diffuse');
  const normalUrl = pickUrl(files, 'nor_gl');
  const armUrl = pickUrl(files, 'arm');
  if (!diffuseUrl || !normalUrl || !armUrl) {
    throw new Error('Poly Haven files list incomplete for ' + id + ' (Diffuse/nor_gl/arm)');
  }
  const [diffuseImg, normalImg, armImg] = await Promise.all([
    loadImage(diffuseUrl), loadImage(normalUrl), loadImage(armUrl)
  ]);
  const map = imageToTexture(diffuseImg, { maxSize, colorSpace: THREE.SRGBColorSpace });
  const normalMap = imageToTexture(normalImg, { maxSize, colorSpace: THREE.NoColorSpace });
  const arm = imageToTexture(armImg, { maxSize, colorSpace: THREE.NoColorSpace, minRoughness });
  arm.channel = 0; // share the primary UV so aoMap needs no second UV set
  return { id, map, normalMap, arm, urls: { diffuseUrl, normalUrl, armUrl } };
}

/* Apply every target after boot, without blocking first paint. Failure of
   any set is recorded and leaves that procedural material in place. */
export async function applyPolyHavenPbr(mats, { maxSize = 1024, signal, only = null } = {}) {
  pbrStatus.attempted = true;
  const result = { loaded: [], failed: [], fallback: [] };
  if (!mats) return result;
  for (const target of PBR_TARGETS) {
    if (only && !only.includes(target.material)) continue;
    const mat = mats[target.material];
    if (!mat) { result.fallback.push(target.material); continue; }
    try {
      const set = await loadPbrSet(target.id, { maxSize, signal, minRoughness: target.minRoughness || 0 });
      const arm = set.arm;
      const slots = {
        map: set.map,
        normalMap: set.normalMap,
        roughnessMap: arm,
        metalnessMap: arm,
        aoMap: arm
      };
      const updated = applySlotsToMaterialAndTiles(mat, slots, {
        roughness: target.roughness ?? 1.0,
        metalness: target.metalness ?? 1.0,
        normalScale: target.normalScale,
        color: target.tint,
        envMapIntensity: target.envMapIntensity,
        aoMapIntensity: 1.0
      });
      // metalnessMap multiplies metalness, so a non-metal stays at 0 through
      // the ARM blue channel; set the scalar to 1 only if we also zero B in
      // the map, which Poly Haven already does for wood/concrete.
      if (mat.metalnessMap) mat.metalness = target.metalness ?? 1.0;
      if (mat.aoMap) mat.aoMapIntensity = 1.0;
      mat.needsUpdate = true;
      const entry = {
        id: target.id, material: target.material, tileMetres: target.tileMetres,
        dimensionsMm: POLYHAVEN_META[target.id].dimensionsMm, license: POLYHAVEN_META[target.id].license,
        channels: { map: 'sRGB', normalMap: 'linear nor_gl', roughnessMap: 'linear ARM.G', metalnessMap: 'linear ARM.B', aoMap: 'linear ARM.R' },
        updated, urls: set.urls
      };
      result.loaded.push(entry);
      pbrStatus.loaded.push(entry);
    } catch (e) {
      const entry = { material: target.material, id: target.id, error: String(e && e.message ? e.message : e) };
      result.failed.push(entry);
      pbrStatus.failed.push(entry);
      result.fallback.push(target.material);
      pbrStatus.fallback.push(target.material);
    }
  }
  return result;
}

export function pbrReport() {
  return {
    attempted: pbrStatus.attempted,
    loaded: pbrStatus.loaded.length,
    failed: pbrStatus.failed.slice(),
    fallback: pbrStatus.fallback.slice(),
    texturesLoaded: pbrStatus.loaded.reduce((n, x) => n + 3, 0),
    meta: POLYHAVEN_META
  };
}
