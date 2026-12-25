import * as THREE from 'three';
import * as T from './textures.js';

const std = (o) => new THREE.MeshStandardMaterial(o);
const phys = (o) => new THREE.MeshPhysicalMaterial(o);

/* ---------------------------------------------------------
   World-scale tiling

   A BoxGeometry face carries UVs of 0..1 no matter how large the face is, so a
   single 1024² wood map spread over a 28 x 18 m floor reads as a blurred smear.
   These clones re-tile a material to a physical size in metres. Texture.clone()
   shares the GPU source in three r152+, so a re-tiled material costs no VRAM.
   --------------------------------------------------------- */
const TILE_CACHE = new Map();
export function worldTileMaterial(base, worldW, worldH, metresPerTile) {
  if (!base || !metresPerTile) return base;
  const ru = Math.max(1, worldW / metresPerTile);
  const rv = Math.max(1, worldH / metresPerTile);
  const key = base.uuid + '|' + ru.toFixed(2) + '|' + rv.toFixed(2);
  const hit = TILE_CACHE.get(key);
  if (hit) return hit;
  const mat = base.clone();
  for (const slot of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) {
    const tex = base[slot];
    if (!tex || !tex.isTexture) continue;
    const clone = tex.clone();
    clone.repeat.set(ru, rv);
    clone.wrapS = clone.wrapT = THREE.RepeatWrapping;
    clone.anisotropy = tex.anisotropy;
    clone.needsUpdate = true;
    mat[slot] = clone;
  }
  mat.userData.tiled = { worldW, worldH, metresPerTile };
  mat.userData.baseUuid = base.uuid;
  TILE_CACHE.set(key, mat);
  return mat;
}

/* Replace the texture slots of a base material AND every cached world-tiled
   clone derived from it. Used by the Poly Haven PBR loader (src/pbr.js) so a
   texture that arrives after boot lands on the live architecture floor as well
   as on the material library; the tiled clones keep their metre-correct repeat.
   Returns the number of material instances updated. */
export function applySlotsToMaterialAndTiles(base, slots, opts = {}) {
  if (!base || !slots) return 0;
  let updated = 0;
  const write = (mat, tex, repeat) => {
    for (const slot of Object.keys(slots)) {
      const src = slots[slot];
      if (!src) continue;
      if (!repeat) {
        mat[slot] = src;
      } else {
        const clone = src.clone();
        clone.repeat.set(repeat.x, repeat.y);
        clone.wrapS = clone.wrapT = THREE.RepeatWrapping;
        clone.anisotropy = src.anisotropy || 4;
        clone.needsUpdate = true;
        mat[slot] = clone;
      }
    }
    if (opts.roughness !== undefined) mat.roughness = opts.roughness;
    if (opts.metalness !== undefined) mat.metalness = opts.metalness;
    if (opts.color !== undefined) mat.color.set(opts.color);
    if (opts.envMapIntensity !== undefined) mat.envMapIntensity = opts.envMapIntensity;
    if (opts.aoMapIntensity !== undefined) mat.aoMapIntensity = opts.aoMapIntensity;
    if (opts.normalScale !== undefined && mat.normalScale && mat.normalScale.set) mat.normalScale.set(opts.normalScale, opts.normalScale);
    mat.needsUpdate = true;
    updated++;
  };
  write(base, slots, null);
  for (const mat of TILE_CACHE.values()) {
    if (mat.userData && mat.userData.baseUuid === base.uuid) {
      const ru = mat.repeat || (mat.userData.tiled ? {
        x: mat.userData.tiled.worldW / mat.userData.tiled.metresPerTile,
        y: mat.userData.tiled.worldH / mat.userData.tiled.metresPerTile
      } : null);
      const firstMap = mat.map || mat.normalMap || mat.roughnessMap;
      const repeat = firstMap && firstMap.repeat ? { x: firstMap.repeat.x, y: firstMap.repeat.y } : null;
      write(mat, slots, repeat);
    }
  }
  return updated;
}

/* ---------------------------------------------------------
   The shared material library

   Every entry is a physically based preset with a real roughness response,
   normal detail where the surface has relief, and an environment intensity that
   reflects how much light that material actually bounces.
   --------------------------------------------------------- */
export const MATERIAL_LIBRARY = {
  architecturalGlass: { family: 'glass', source: 'procedural', maps: ['dirt (clearcoat roughness)'], notes: 'Clearcoat dielectric with IOR 1.52; true refraction only where the profile affords it.' },
  brushedAluminium: { family: 'metal', source: 'procedural brushed roughness', maps: ['roughness', 'normal'], notes: 'Streak roughness stands in for the anisotropy term this three.js build does not expose.' },
  stainlessSteel: { family: 'metal', source: 'procedural brushed roughness', maps: ['roughness', 'normal'] },
  naturalWood: { family: 'wood', source: 'procedural albedo + derived roughness', maps: ['albedo', 'normal', 'roughness'] },
  concrete: { family: 'stone', source: 'procedural albedo + derived roughness', maps: ['albedo', 'normal', 'roughness'] },
  marble: { family: 'stone', source: 'procedural albedo + derived roughness', maps: ['albedo', 'normal', 'roughness'] },
  stone: { family: 'stone', source: 'procedural albedo + derived roughness', maps: ['albedo', 'normal', 'roughness'] },
  fabric: { family: 'textile', source: 'procedural weave', maps: ['normal', 'roughness'] },
  leather: { family: 'textile', source: 'procedural grain', maps: ['normal', 'roughness'] },
  ceramic: { family: 'mineral', source: 'procedural glaze', maps: ['micro normal'] },
  paintedSurface: { family: 'coating', source: 'procedural micro-normal', maps: ['micro normal'] },
  plastic: { family: 'polymer', source: 'procedural', maps: ['micro normal'] },
  carpetAndFlooring: { family: 'textile', source: 'procedural wool', maps: ['normal', 'roughness'] },
  displayScreen: { family: 'emissive', source: 'live canvas', maps: ['emissive'] }
};

export function createMaterials(profile = {}) {
  const M = {};
  const wantRoughness = profile.texture ? profile.texture.roughnessMaps : true;
  const glassDirtOn = profile.glass ? profile.glass.dirt : true;

  /* ---------- Texture sets ---------- */
  /* Floor albedos are deliberately a step darker than a swatch: a sunlit oak
     floor is one of the brightest large surfaces in the room, and at this
     exposure a light-swatch floor clips to white in the lit zone. */
  const oakFloorTex = T.woodTexture({ light: '#d2ac7e', mid: '#b3875a', dark: '#87613d', planks: 16, repeat: [2.1, 1.6], seed: 11, size: 1024 });
  const oakFurnitureTex = T.woodTexture({ light: '#d7b58c', mid: '#bc9469', dark: '#916a45', planks: 6, repeat: [1, 1], seed: 19, size: 512, jointed: false });
  const walnutTex = T.woodTexture({ light: '#7d5437', mid: '#593a26', dark: '#332015', planks: 5, repeat: [1, 1], seed: 23, size: 1024, jointed: false });
  const walnutSlatTex = T.woodTexture({ light: '#71573f', mid: '#4d3928', dark: '#2c1f15', planks: 4, repeat: [1, 2], seed: 29, size: 512, vertical: true, jointed: false });
  const walnutFloorTex = T.woodTexture({ light: '#5e3f2a', mid: '#43291b', dark: '#26160e', planks: 14, repeat: [2.0, 1.6], seed: 31, size: 1024 });
  const concreteFloorTex = T.stoneTexture({ base: '#75736d', light: '#939088', dark: '#4f4e4a', style: 'concrete', repeat: [2.2, 1.6], seed: 41 });
  const concreteTex = T.stoneTexture({ base: '#86857f', light: '#a3a097', dark: '#5c5b57', style: 'concrete', repeat: [1.2, 1.2], seed: 47 });
  const plasterWarmTex = T.stoneTexture({ base: '#d8d1c4', light: '#efe9dd', dark: '#b6ae9f', style: 'plaster', repeat: [1.4, 1.4], seed: 53, size: 512 });
  const plasterCoolTex = T.stoneTexture({ base: '#b5b9bd', light: '#d9dde0', dark: '#8a9097', style: 'plaster', repeat: [1.4, 1.4], seed: 59, size: 512 });
  const plasterSageTex = T.stoneTexture({ base: '#a9b19e', light: '#c8cec0', dark: '#7c8672', style: 'plaster', repeat: [1.4, 1.4], seed: 61, size: 512 });
  const plasterDarkTex = T.stoneTexture({ base: '#4b4f55', light: '#6d7177', dark: '#2c2f34', style: 'plaster', repeat: [1.4, 1.4], seed: 67, size: 512 });
  const travertineTex = T.stoneTexture({ base: '#c3b198', light: '#e4d7c2', dark: '#95856d', style: 'travertine', repeat: [1.4, 1.4], seed: 71 });
  const limestoneTex = T.stoneTexture({ base: '#c7bcaa', light: '#e5dac7', dark: '#a49883', style: 'concrete', repeat: [2.0, 1.5], seed: 73 });
  const marbleLightTex = T.stoneTexture({ base: '#e3dfd7', light: '#ffffff', dark: '#b7b4ae', vein: '#8a8782', style: 'marble', repeat: [1, 1], seed: 79 });
  const marbleDarkTex = T.stoneTexture({ base: '#1b1f25', light: '#bcc4cc', dark: '#0b0d11', vein: '#a3957e', style: 'marble', repeat: [1, 1], seed: 83 });
  const stoneDarkTex = T.stoneTexture({ base: '#46494e', light: '#62666c', dark: '#282b30', style: 'concrete', repeat: [1.2, 1.2], seed: 89 });
  const fabricWeave = T.weaveTexture({ type: 'fabric', seed: 91, repeat: [7, 7] });
  const leatherWeave = T.weaveTexture({ type: 'leather', seed: 97, repeat: [4, 4], base: '#a5a5a5' });
  const fabricN = fabricWeave.normal, leatherN = leatherWeave.normal;
  const fabricRough = wantRoughness ? fabricWeave.roughness : null;
  const leatherRough = wantRoughness ? leatherWeave.roughness : null;
  const moss = T.mossTexture(101);
  const brushed = T.brushedTexture({ seed: 21, size: 256, repeat: [3, 1] });
  const paintNormal = T.microNormalTexture({ seed: 33, size: 128, strength: 0.4, repeat: [10, 10] });
  const glassDirt = glassDirtOn ? T.glassDirtTexture({ seed: 9, size: 256, repeat: [4, 2] }) : null;

  const rough = (texSet) => (wantRoughness && texSet ? texSet.roughness : null) || null;

  /* ---------- Floors ---------- */
  /* Floors keep most of their indirect light (envMapIntensity above 0.5) because
     that is what makes a floor read as part of the room rather than a dark slab;
     what they must not do is mirror the window at grazing incidence, so the
     reflectivity is spent on roughness instead of on killing the IBL term. */
  M.oakFloor = std({
    map: oakFloorTex.map, normalMap: oakFloorTex.normal, normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: rough(oakFloorTex), roughness: 0.88, metalness: 0.0, envMapIntensity: 0.28
  });
  M.walnutFloor = std({
    map: walnutFloorTex.map, normalMap: walnutFloorTex.normal, normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: rough(walnutFloorTex), roughness: 0.78, metalness: 0.0, envMapIntensity: 0.42
  });
  M.concreteFloor = std({
    map: concreteFloorTex.map, normalMap: concreteFloorTex.normal, normalScale: new THREE.Vector2(0.32, 0.32),
    roughnessMap: rough(concreteFloorTex), roughness: 0.84, metalness: 0.0, envMapIntensity: 0.42
  });
  M.limestoneFloor = std({
    map: limestoneTex.map, normalMap: limestoneTex.normal, normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: rough(limestoneTex), roughness: 0.86, metalness: 0.0, envMapIntensity: 0.34
  });

  /* ---------- Timbers ----------
     Diorama finish: satin-matte timber with broad soft highlight and low IBL,
     never a lacquer mirror. */
  M.walnut = std({ map: walnutTex.map, normalMap: walnutTex.normal, normalScale: new THREE.Vector2(0.45, 0.45), roughnessMap: rough(walnutTex), roughness: 0.62, metalness: 0.0, envMapIntensity: 0.5 });
  M.walnutDark = std({ map: walnutTex.map, normalMap: walnutTex.normal, color: 0x9a8474, roughnessMap: rough(walnutTex), roughness: 0.58, metalness: 0.0, envMapIntensity: 0.55 });
  M.oakLight = std({ map: oakFurnitureTex.map, normalMap: oakFurnitureTex.normal, normalScale: new THREE.Vector2(0.35, 0.35), roughnessMap: rough(oakFurnitureTex), roughness: 0.66, metalness: 0.0, envMapIntensity: 0.48 });
  M.walnutSlat = std({ map: walnutSlatTex.map, normalMap: walnutSlatTex.normal, normalScale: new THREE.Vector2(0.5, 0.5), roughnessMap: rough(walnutSlatTex), roughness: 0.68, metalness: 0.0, envMapIntensity: 0.48 });
  M.whiteOak = std({ map: oakFurnitureTex.map, normalMap: oakFurnitureTex.normal, color: 0xeadfce, roughnessMap: rough(oakFurnitureTex), roughness: 0.72, metalness: 0.0, envMapIntensity: 0.45 });

  /* ---------- Stone, plaster, concrete ---------- */
  M.concrete = std({ map: concreteTex.map, normalMap: concreteTex.normal, normalScale: new THREE.Vector2(0.65, 0.65), roughnessMap: rough(concreteTex), roughness: 0.92, metalness: 0.0, envMapIntensity: 0.42 });
  M.travertine = std({ map: travertineTex.map, normalMap: travertineTex.normal, normalScale: new THREE.Vector2(0.5, 0.5), roughnessMap: rough(travertineTex), roughness: 0.78, metalness: 0.0, envMapIntensity: 0.45 });
  M.stoneDark = std({ map: stoneDarkTex.map, normalMap: stoneDarkTex.normal, normalScale: new THREE.Vector2(0.5, 0.5), roughnessMap: rough(stoneDarkTex), roughness: 0.72, metalness: 0.03, envMapIntensity: 0.55 });
  M.marbleLight = std({ map: marbleLightTex.map, normalMap: marbleLightTex.normal, normalScale: new THREE.Vector2(0.24, 0.24), roughnessMap: rough(marbleLightTex), roughness: 0.42, metalness: 0.0, envMapIntensity: 0.8 });
  M.marbleDark = std({ map: marbleDarkTex.map, normalMap: marbleDarkTex.normal, normalScale: new THREE.Vector2(0.3, 0.3), roughnessMap: rough(marbleDarkTex), roughness: 0.36, metalness: 0.02, envMapIntensity: 0.9 });
  M.plasterWarm = std({ map: plasterWarmTex.map, normalMap: plasterWarmTex.normal, roughnessMap: rough(plasterWarmTex), normalScale: new THREE.Vector2(0.3, 0.3), roughness: 0.95, metalness: 0.0, envMapIntensity: 0.38 });
  M.plasterCool = std({ map: plasterCoolTex.map, normalMap: plasterCoolTex.normal, roughnessMap: rough(plasterCoolTex), normalScale: new THREE.Vector2(0.3, 0.3), roughness: 0.93, metalness: 0.0, envMapIntensity: 0.4 });
  M.plasterSage = std({ map: plasterSageTex.map, normalMap: plasterSageTex.normal, roughnessMap: rough(plasterSageTex), normalScale: new THREE.Vector2(0.3, 0.3), roughness: 0.95, metalness: 0.0, envMapIntensity: 0.36 });
  M.plasterDark = std({ map: plasterDarkTex.map, normalMap: plasterDarkTex.normal, roughnessMap: rough(plasterDarkTex), normalScale: new THREE.Vector2(0.3, 0.3), roughness: 0.9, metalness: 0.0, envMapIntensity: 0.45 });

  /* ---------- Metals ----------
     Brushed satin rather than mirror: highlights stretch and stay soft so the
     brass and blackened steel read as tactile props in a lit model. */
  M.brushedAlu = std({ color: 0xc9ced4, metalness: 1.0, roughness: 0.55, roughnessMap: brushed.roughness, normalMap: brushed.normal, normalScale: new THREE.Vector2(0.12, 0.12), envMapIntensity: 1.05 });
  M.stainlessSteel = std({ color: 0xa8afb6, metalness: 1.0, roughness: 0.46, roughnessMap: brushed.roughness, normalMap: brushed.normal, normalScale: new THREE.Vector2(0.09, 0.09), envMapIntensity: 1.1 });
  M.steel = M.stainlessSteel;
  M.brass = std({ color: 0xc39a56, metalness: 1.0, roughness: 0.4, metalnessMap: brushed.roughness, envMapIntensity: 1.15 });
  M.gold = std({ color: 0xd2ad63, metalness: 1.0, roughness: 0.34, metalnessMap: brushed.roughness, envMapIntensity: 1.2 });
  M.bronze = std({ color: 0x4a382a, metalness: 0.95, roughness: 0.5, metalnessMap: brushed.roughness, envMapIntensity: 1.0 });
  M.chrome = std({ color: 0xd8dce0, metalness: 1.0, roughness: 0.2, envMapIntensity: 1.3 });
  M.blackMetal = std({ color: 0x14161a, metalness: 0.82, roughness: 0.58, roughnessMap: brushed.roughness, envMapIntensity: 0.75 });
  M.graphite = std({ color: 0x272a30, metalness: 0.55, roughness: 0.66, roughnessMap: brushed.roughness, envMapIntensity: 0.7 });
  M.whiteMetal = std({ color: 0xe2e0db, metalness: 0.4, roughness: 0.48, roughnessMap: brushed.roughness, envMapIntensity: 0.8 });

  /* ---------- Glass ----------
     Panes are dielectric slabs: almost no diffuse, a strong specular reflection
     of the room, and a dirt map on the clearcoat so the reflection breaks up the
     way handling marks and dust actually do. */
  /* Dielectric glass: IOR 1.5 (soda-lime/architectural pane), Fresnel edge
     response through clearcoat + reflectivity; maps kept off glass on purpose
     (a tinted pane needs no unrelated albedo/normal maps). */
  const glassBase = {
    color: 0xdceaf2, metalness: 0, roughness: 0.045, transparent: true, opacity: 0.2,
    envMapIntensity: 2.1, clearcoat: 1, clearcoatRoughness: 0.05, side: THREE.DoubleSide, depthWrite: false,
    ior: 1.5, reflectivity: 0.42, specularIntensity: 1.0,
    clearcoatRoughnessMap: glassDirt
  };
  M.glass = phys(Object.assign({}, glassBase));
  M.glassClear = phys(Object.assign({}, glassBase, { color: 0xe4f0f5, opacity: 0.15, envMapIntensity: 2.25 }));
  M.glassDark = phys(Object.assign({}, glassBase, { color: 0x14212a, metalness: 0.1, opacity: 0.45, roughness: 0.07, envMapIntensity: 1.7 }));
  M.glassFrost = phys({
    color: 0xdce4e6, metalness: 0, roughness: 0.6, transparent: true, opacity: 0.62,
    envMapIntensity: 1.0, side: THREE.DoubleSide, depthWrite: false, clearcoat: 0.4, clearcoatRoughnessMap: glassDirt
  });
  M.pendantGlass = phys({
    color: 0xffe2b8, metalness: 0, roughness: 0.16, transparent: true, opacity: 0.58,
    emissive: 0xffbf7a, emissiveIntensity: 0.35, envMapIntensity: 1.3, clearcoat: 1, depthWrite: false
  });
  /* Vitrine panes may use true refraction on profiles that can afford the extra
     opaque scene pass it costs. */
  M.glassFine = (profile.glass && profile.glass.transmission)
    ? phys({
      color: 0xffffff, metalness: 0, roughness: 0.04, transmission: 1.0, thickness: 0.02,
      ior: 1.5, transparent: true, envMapIntensity: 1.8, side: THREE.DoubleSide,
      clearcoat: 1, clearcoatRoughness: 0.04, clearcoatRoughnessMap: glassDirt
    })
    : M.glassClear;
  if (profile.glass && profile.glass.reflectionOnly) {
    // LOW budget: vitrine uses the low-cost reflection path (opaque-ish tinted
    // reflection, no refraction pass).
    M.glassFine = M.glass;
  }

  /* ---------- Coatings ---------- */
  M.whiteLacquer = phys({ color: 0xf1eee8, roughness: 0.42, metalness: 0.0, clearcoat: 0.5, clearcoatRoughness: 0.28, normalMap: paintNormal, normalScale: new THREE.Vector2(0.14, 0.14), envMapIntensity: 0.8 });
  M.creamLacquer = phys({ color: 0xddd2c0, roughness: 0.48, metalness: 0.0, clearcoat: 0.3, clearcoatRoughness: 0.32, normalMap: paintNormal, normalScale: new THREE.Vector2(0.12, 0.12), envMapIntensity: 0.75 });
  M.blackLacquer = phys({ color: 0x101216, roughness: 0.36, metalness: 0.1, clearcoat: 0.55, clearcoatRoughness: 0.22, normalMap: paintNormal, normalScale: new THREE.Vector2(0.1, 0.1), envMapIntensity: 0.95 });
  M.sageLacquer = phys({ color: 0x7f8f7a, roughness: 0.55, metalness: 0.0, clearcoat: 0.2, normalMap: paintNormal, normalScale: new THREE.Vector2(0.12, 0.12), envMapIntensity: 0.65 });
  M.paintedWhite = std({ color: 0xe9e6df, roughness: 0.72, metalness: 0.0, normalMap: paintNormal, normalScale: new THREE.Vector2(0.16, 0.16), envMapIntensity: 0.65 });
  M.paintedGraphite = std({ color: 0x2f333a, roughness: 0.74, metalness: 0.03, normalMap: paintNormal, normalScale: new THREE.Vector2(0.16, 0.16), envMapIntensity: 0.68 });
  M.plastic = std({ color: 0xd6d4cf, roughness: 0.52, metalness: 0.0, normalMap: paintNormal, normalScale: new THREE.Vector2(0.1, 0.1), envMapIntensity: 0.7 });
  M.terracotta = std({ color: 0xa76545, roughness: 0.9, metalness: 0.0, envMapIntensity: 0.42 });
  M.ceramicWhite = phys({ color: 0xefece5, roughness: 0.38, metalness: 0.0, clearcoat: 0.4, clearcoatRoughness: 0.24, normalMap: paintNormal, normalScale: new THREE.Vector2(0.08, 0.08), envMapIntensity: 0.75 });
  M.ceramicSand = std({ color: 0xcdbb9f, roughness: 0.84, metalness: 0.0, normalMap: paintNormal, normalScale: new THREE.Vector2(0.14, 0.14), envMapIntensity: 0.48 });
  M.ceramicDark = std({ color: 0x262b2d, roughness: 0.52, metalness: 0.08, envMapIntensity: 0.85 });
  M.porcelain = std({ color: 0xf4f1ea, roughness: 0.28, metalness: 0.0, envMapIntensity: 0.85 });

  /* ---------- Textiles ----------
     One editorial palette: warm ivory/oat, sage, teal, coral and cobalt accents
     over charcoal and walnut, with matte weave and low sheen. */
  const fabric = (color, rough = 0.95) => std({
    color, roughness: rough, metalness: 0.0,
    normalMap: fabricN, normalScale: new THREE.Vector2(0.2, 0.2),
    roughnessMap: fabricRough, envMapIntensity: 0.45
  });
  const leather = (color, rough = 0.58) => std({
    color, roughness: rough, metalness: 0.0,
    normalMap: leatherN, normalScale: new THREE.Vector2(0.3, 0.3),
    roughnessMap: leatherRough, envMapIntensity: 0.65
  });

  M.fabricCharcoal = fabric(0x34373c);
  M.fabricGray = fabric(0x7d7e7b);
  M.fabricCream = fabric(0xe3d8c7);
  M.fabricBlue = fabric(0x2f4f86);
  M.fabricTeal = fabric(0x2f6668);
  M.fabricSage = fabric(0x8c9a86);
  M.fabricRust = fabric(0xb36550);
  M.fabricCamel = fabric(0xb08f6a);
  M.fabricOat = fabric(0xc8bba4);
  M.fabricBlush = fabric(0xd0a79b);
  M.leatherBlack = leather(0x17181b, 0.55);
  M.leatherCharcoal = leather(0x2c2d31, 0.6);
  M.leatherCognac = leather(0x7a4527, 0.58);
  M.leatherTan = leather(0xa8774e, 0.62);
  M.leatherCream = leather(0xd4c4ac, 0.66);
  M.leatherOxblood = leather(0x4c2228, 0.58);

  /* ---------- Plants ---------- */
  M.leafDark = std({ color: 0x28512f, roughness: 0.78, side: THREE.DoubleSide, envMapIntensity: 0.45 });
  M.leafMid = std({ color: 0x3f6a3c, roughness: 0.74, side: THREE.DoubleSide, envMapIntensity: 0.48 });
  M.leafLight = std({ color: 0x698750, roughness: 0.78, side: THREE.DoubleSide, envMapIntensity: 0.45 });
  M.stem = std({ color: 0x4d3c2b, roughness: 0.95 });
  M.soil = std({ color: 0x1c1611, roughness: 1.0 });
  M.moss = std({ map: moss.map, normalMap: moss.normal, normalScale: new THREE.Vector2(1.1, 1.1), roughnessMap: wantRoughness ? moss.roughness : null, roughness: 0.97, metalness: 0.0, envMapIntensity: 0.35 });

  /* ---------- Misc ---------- */
  M.paper = std({ color: 0xf1ebdf, roughness: 0.96 });
  M.paperWarm = std({ color: 0xd8cdb9, roughness: 0.95 });
  M.rubber = std({ color: 0x0e0f11, roughness: 0.85, metalness: 0.0 });
  M.screenBezel = std({ color: 0x0a0b0d, roughness: 0.36, metalness: 0.55, envMapIntensity: 0.95 });
  M.screenOff = std({ color: 0x06080d, roughness: 0.1, metalness: 0.3, envMapIntensity: 1.5 });
  M.cable = std({ color: 0x111214, roughness: 0.85 });
  M.sticky = [
    std({ color: 0xf2d477, roughness: 0.9 }), std({ color: 0xeab3a0, roughness: 0.9 }),
    std({ color: 0xa9d4b6, roughness: 0.9 }), std({ color: 0x9cc3dd, roughness: 0.9 }),
    std({ color: 0xf0b87e, roughness: 0.9 }), std({ color: 0xd0b3bc, roughness: 0.9 })
  ];
  M.books = [
    std({ color: 0x27384d, roughness: 0.8 }), std({ color: 0x8a3f2f, roughness: 0.82 }),
    std({ color: 0xd2c3a5, roughness: 0.86 }), std({ color: 0x3c5145, roughness: 0.82 }),
    std({ color: 0x1c1f24, roughness: 0.78 }), std({ color: 0xb08552, roughness: 0.84 }),
    std({ color: 0x6f7d8c, roughness: 0.84 }), std({ color: 0x7c2f40, roughness: 0.82 })
  ];

  /* ---------- Display screens ----------
     A screen is an emissive panel behind glossy glass, not an unlit texture.
     Keeping it on MeshStandardMaterial means it is exposed, tone mapped and
     reflects the room, which is what stops dashboards reading as neon decals. */
  const screenCache = new Map();
  M.screenPanel = (texture, opts = {}) => {
    if (!texture) return M.screenOff;
    const key = texture.uuid + '|' + (opts.intensity ?? '');
    const hit = screenCache.get(key);
    if (hit) return hit;
    const mat = std({
      color: 0x05070a,
      emissive: 0xffffff,
      emissiveMap: texture,
      emissiveIntensity: opts.intensity ?? 1.15,
      roughness: 0.3,
      metalness: 0.05,
      envMapIntensity: 0.75
    });
    screenCache.set(key, mat);
    return mat;
  };

  /* ---------- Architecture presets ---------- */
  const glass = M.glass;
  const mkLed = (c, i = 2.6) => std({ color: 0x111111, emissive: c, emissiveIntensity: i, roughness: 0.4, metalness: 0.1 });
  const curtain = (c) => std({ color: c, roughness: 0.95, transparent: true, opacity: 0.9, side: THREE.DoubleSide, envMapIntensity: 0.45, normalMap: fabricN, normalScale: new THREE.Vector2(0.3, 0.3) });

  /* Metres covered by one texture tile, per architectural role. */
  M.tileMetres = { floor: 2.4, wall: 2.2, ceiling: 3.0, wallAccent: 1.8, column: 1.6, beam: 1.6 };

  /* A soffit / bulkhead band is a shadowed underside, never the same white as
     the ceiling plane: in a sunlit interior a white band at 1.4 m from the cove
     fixtures is the first thing to clip. */
  const soffit = (c = 0x9c968c, e = 0.52) => std({ color: c, roughness: 0.9, metalness: 0.0, envMapIntensity: e });

  M.arch = {
    startup: {
      floor: M.oakFloor, wall: M.plasterWarm, wallAccent: M.travertine, ceiling: M.plasterWarm,
      ceilingBand: soffit(), slat: M.walnutSlat, beam: M.concrete, column: M.travertine,
      baseboard: M.walnut, door: M.walnut, led: mkLed(0xffcf9a, 2.2), glass, frame: M.bronze,
      brass: M.brass, curtain: curtain(0xcfc4b2)
    },
    techlab: {
      floor: M.concreteFloor, wall: M.plasterCool, wallAccent: M.concrete, ceiling: M.plasterCool,
      ceilingBand: soffit(0x30343a, 0.7),
      slat: std({ color: 0x363b41, roughness: 0.46, metalness: 0.72, roughnessMap: brushed.roughness, envMapIntensity: 1.15 }),
      beam: M.concrete, column: M.concrete, baseboard: M.stainlessSteel,
      door: std({ color: 0x282c32, roughness: 0.4, metalness: 0.7, roughnessMap: brushed.roughness, envMapIntensity: 1.05 }),
      led: mkLed(0x9ae8ff, 2.4), glass, frame: M.blackMetal, brass: M.stainlessSteel, curtain: curtain(0x9aa1a8)
    },
    psychology: {
      floor: M.limestoneFloor, wall: M.plasterSage, wallAccent: M.plasterWarm, ceiling: M.plasterWarm,
      ceilingBand: soffit(0x9a938a, 0.5), slat: M.oakLight, beam: M.oakLight, column: M.travertine,
      baseboard: M.walnut, door: M.walnut, led: mkLed(0xffd3a0, 2.0), glass, frame: M.brass,
      brass: M.brass, curtain: curtain(0xddd0bc)
    },
    hq: {
      floor: M.walnutFloor, wall: M.plasterDark, wallAccent: M.marbleDark, ceiling: M.plasterDark,
      ceilingBand: M.stoneDark, slat: M.walnutSlat, beam: M.bronze, column: M.stoneDark,
      baseboard: M.bronze, door: M.walnutDark, led: mkLed(0xffdfb0, 2.1), glass, frame: M.bronze,
      brass: M.brass, curtain: curtain(0x2e3742)
    }
  };

  /* ---------- Art ---------- */
  M.art = [
    std({ map: T.artTexture(201, ['#1a2637', '#c78954', '#ead8bd', '#6e5340'], 0), roughness: 0.82, metalness: 0.0, envMapIntensity: 0.45 }),
    std({ map: T.artTexture(207, ['#2b2b28', '#9c5b3c', '#d8c8aa', '#596b73'], 1), roughness: 0.82, metalness: 0.0, envMapIntensity: 0.45 })
  ];
  M.sign = new THREE.MeshBasicMaterial({ map: T.brandSignTexture(), transparent: true, toneMapped: false, depthWrite: false });

  return M;
}
