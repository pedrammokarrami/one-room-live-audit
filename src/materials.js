import * as THREE from 'three';
import * as T from './textures.js';

const std = (o) => new THREE.MeshStandardMaterial(o);
const phys = (o) => new THREE.MeshPhysicalMaterial(o);

function applyRepeat(texSet, repeat) {
  if (!texSet) return texSet;
  for (const k of ['map', 'normal']) {
    const t = texSet[k];
    if (t) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); t.needsUpdate = true; }
  }
  return texSet;
}

export function createMaterials() {
  const M = {};

  /* ---------- Texture sets ---------- */
  const oakFloorTex = T.woodTexture({ light: '#c9a070', mid: '#a97b4d', dark: '#7a5233', planks: 16, repeat: [2.1, 1.6], seed: 11, size: 1024 });
  const oakFurnitureTex = T.woodTexture({ light: '#d7b58c', mid: '#bc9469', dark: '#916a45', planks: 6, repeat: [1, 1], seed: 19, size: 512, jointed: false });
  const walnutTex = T.woodTexture({ light: '#7d5437', mid: '#593a26', dark: '#332015', planks: 5, repeat: [1, 1], seed: 23, size: 1024, jointed: false });
  const walnutSlatTex = T.woodTexture({ light: '#80583a', mid: '#5e3d27', dark: '#372216', planks: 4, repeat: [1, 2], seed: 29, size: 512, vertical: true, jointed: false });
  const walnutFloorTex = T.woodTexture({ light: '#6c4830', mid: '#4b3020', dark: '#2a1a11', planks: 14, repeat: [2.0, 1.6], seed: 31, size: 1024 });
  const concreteFloorTex = T.stoneTexture({ base: '#75736d', light: '#939088', dark: '#4f4e4a', style: 'concrete', repeat: [2.2, 1.6], seed: 41 });
  const concreteTex = T.stoneTexture({ base: '#86857f', light: '#a3a097', dark: '#5c5b57', style: 'concrete', repeat: [1.2, 1.2], seed: 47 });
  const plasterWarmTex = T.stoneTexture({ base: '#d4cbbc', light: '#eee6d8', dark: '#b3a895', style: 'plaster', repeat: [1.4, 1.4], seed: 53, size: 512 });
  const plasterCoolTex = T.stoneTexture({ base: '#b5b9bd', light: '#d9dde0', dark: '#8a9097', style: 'plaster', repeat: [1.4, 1.4], seed: 59, size: 512 });
  const plasterSageTex = T.stoneTexture({ base: '#a9b19e', light: '#c8cec0', dark: '#7c8672', style: 'plaster', repeat: [1.4, 1.4], seed: 61, size: 512 });
  const plasterDarkTex = T.stoneTexture({ base: '#4b4f55', light: '#6d7177', dark: '#2c2f34', style: 'plaster', repeat: [1.4, 1.4], seed: 67, size: 512 });
  const travertineTex = T.stoneTexture({ base: '#c3b198', light: '#e4d7c2', dark: '#95856d', style: 'travertine', repeat: [1.4, 1.4], seed: 71 });
  const limestoneTex = T.stoneTexture({ base: '#c7bcaa', light: '#e5dac7', dark: '#a49883', style: 'concrete', repeat: [2.0, 1.5], seed: 73 });
  const marbleLightTex = T.stoneTexture({ base: '#e3dfd7', light: '#ffffff', dark: '#b7b4ae', vein: '#8a8782', style: 'marble', repeat: [1, 1], seed: 79 });
  const marbleDarkTex = T.stoneTexture({ base: '#1b1f25', light: '#bcc4cc', dark: '#0b0d11', vein: '#a3957e', style: 'marble', repeat: [1, 1], seed: 83 });
  const stoneDarkTex = T.stoneTexture({ base: '#46494e', light: '#62666c', dark: '#282b30', style: 'concrete', repeat: [1.2, 1.2], seed: 89 });
  const fabricN = T.weaveTexture({ type: 'fabric', seed: 91, repeat: [7, 7] }).normal;
  const leatherN = T.weaveTexture({ type: 'leather', seed: 97, repeat: [4, 4], base: '#a5a5a5' }).normal;
  const moss = T.mossTexture(101);

  /* ---------- Core PBR materials ---------- */
  M.oakFloor = std({ map: oakFloorTex.map, normalMap: oakFloorTex.normal, normalScale: new THREE.Vector2(0.55, 0.55), roughness: 0.36, metalness: 0.02, envMapIntensity: 0.95 });
  M.walnutFloor = std({ map: walnutFloorTex.map, normalMap: walnutFloorTex.normal, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.32, metalness: 0.03, envMapIntensity: 1.0 });
  M.concreteFloor = std({ map: concreteFloorTex.map, normalMap: concreteFloorTex.normal, normalScale: new THREE.Vector2(0.35, 0.35), roughness: 0.24, metalness: 0.05, envMapIntensity: 1.0 });
  M.limestoneFloor = std({ map: limestoneTex.map, normalMap: limestoneTex.normal, normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.42, metalness: 0.02, envMapIntensity: 0.85 });

  M.walnut = std({ map: walnutTex.map, normalMap: walnutTex.normal, normalScale: new THREE.Vector2(0.45, 0.45), roughness: 0.44, metalness: 0.0, envMapIntensity: 0.75 });
  M.walnutDark = std({ map: walnutTex.map, normalMap: walnutTex.normal, color: 0x8e7b6d, roughness: 0.38, metalness: 0.02, envMapIntensity: 0.9 });
  M.oakLight = std({ map: oakFurnitureTex.map, normalMap: oakFurnitureTex.normal, normalScale: new THREE.Vector2(0.35, 0.35), roughness: 0.46, metalness: 0.0, envMapIntensity: 0.7 });
  M.walnutSlat = std({ map: walnutSlatTex.map, normalMap: walnutSlatTex.normal, normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.48, metalness: 0.0, envMapIntensity: 0.7 });
  M.whiteOak = std({ map: oakFurnitureTex.map, normalMap: oakFurnitureTex.normal, color: 0xeadfce, roughness: 0.5, metalness: 0.0, envMapIntensity: 0.65 });

  M.concrete = std({ map: concreteTex.map, normalMap: concreteTex.normal, normalScale: new THREE.Vector2(0.65, 0.65), roughness: 0.82, metalness: 0.0, envMapIntensity: 0.55 });
  M.travertine = std({ map: travertineTex.map, normalMap: travertineTex.normal, normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.62, metalness: 0.0, envMapIntensity: 0.65 });
  M.stoneDark = std({ map: stoneDarkTex.map, normalMap: stoneDarkTex.normal, normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.44, metalness: 0.05, envMapIntensity: 0.85 });
  M.marbleLight = std({ map: marbleLightTex.map, normalMap: marbleLightTex.normal, normalScale: new THREE.Vector2(0.25, 0.25), roughness: 0.16, metalness: 0.03, envMapIntensity: 1.25 });
  M.marbleDark = std({ map: marbleDarkTex.map, normalMap: marbleDarkTex.normal, normalScale: new THREE.Vector2(0.3, 0.3), roughness: 0.12, metalness: 0.06, envMapIntensity: 1.4 });

  M.plasterWarm = std({ map: plasterWarmTex.map, normalMap: plasterWarmTex.normal, normalScale: new THREE.Vector2(0.35, 0.35), roughness: 0.9, metalness: 0.0, envMapIntensity: 0.5 });
  M.plasterCool = std({ map: plasterCoolTex.map, normalMap: plasterCoolTex.normal, normalScale: new THREE.Vector2(0.35, 0.35), roughness: 0.85, metalness: 0.0, envMapIntensity: 0.55 });
  M.plasterSage = std({ map: plasterSageTex.map, normalMap: plasterSageTex.normal, normalScale: new THREE.Vector2(0.35, 0.35), roughness: 0.9, metalness: 0.0, envMapIntensity: 0.5 });
  M.plasterDark = std({ map: plasterDarkTex.map, normalMap: plasterDarkTex.normal, normalScale: new THREE.Vector2(0.35, 0.35), roughness: 0.82, metalness: 0.02, envMapIntensity: 0.6 });

  /* ---------- Metals ---------- */
  M.brass = std({ color: 0xc8a05c, metalness: 1.0, roughness: 0.22, envMapIntensity: 1.35 });
  M.gold = std({ color: 0xd7b46f, metalness: 1.0, roughness: 0.17, envMapIntensity: 1.45 });
  M.bronze = std({ color: 0x4d3b2c, metalness: 0.95, roughness: 0.34, envMapIntensity: 1.1 });
  M.steel = std({ color: 0xaeb4ba, metalness: 1.0, roughness: 0.27, envMapIntensity: 1.2 });
  M.chrome = std({ color: 0xd5d9dd, metalness: 1.0, roughness: 0.08, envMapIntensity: 1.5 });
  M.blackMetal = std({ color: 0x17191d, metalness: 0.8, roughness: 0.42, envMapIntensity: 0.9 });
  M.graphite = std({ color: 0x2a2d33, metalness: 0.55, roughness: 0.5, envMapIntensity: 0.85 });
  M.whiteMetal = std({ color: 0xe4e2dd, metalness: 0.35, roughness: 0.32, envMapIntensity: 0.9 });

  /* ---------- Glass ---------- */
  M.glass = phys({
    color: 0xc4dbe8, metalness: 0, roughness: 0.035, transparent: true, opacity: 0.16,
    envMapIntensity: 1.8, clearcoat: 1, clearcoatRoughness: 0.03, side: THREE.DoubleSide, depthWrite: false,
    specularIntensity: 1.0, ior: 1.45
  });
  M.glassClear = phys({
    color: 0xd6e7ee, metalness: 0, roughness: 0.03, transparent: true, opacity: 0.12,
    envMapIntensity: 1.65, clearcoat: 1, clearcoatRoughness: 0.02, side: THREE.DoubleSide, depthWrite: false
  });
  M.glassDark = phys({
    color: 0x1b2b33, metalness: 0.1, roughness: 0.06, transparent: true, opacity: 0.36,
    envMapIntensity: 1.5, clearcoat: 1, clearcoatRoughness: 0.04, side: THREE.DoubleSide, depthWrite: false
  });
  M.glassFrost = phys({
    color: 0xdce4e6, metalness: 0, roughness: 0.55, transparent: true, opacity: 0.55,
    envMapIntensity: 0.9, side: THREE.DoubleSide, depthWrite: false
  });
  M.pendantGlass = phys({
    color: 0xffe2b8, metalness: 0, roughness: 0.14, transparent: true, opacity: 0.58,
    emissive: 0xffbf7a, emissiveIntensity: 0.55, envMapIntensity: 1.2, clearcoat: 1, depthWrite: false
  });

  /* ---------- Lacquers / ceramics ---------- */
  M.whiteLacquer = phys({ color: 0xf0ede6, roughness: 0.22, metalness: 0.02, clearcoat: 0.85, clearcoatRoughness: 0.12, envMapIntensity: 0.95 });
  M.creamLacquer = phys({ color: 0xddd2c0, roughness: 0.3, metalness: 0.0, clearcoat: 0.45, clearcoatRoughness: 0.2, envMapIntensity: 0.85 });
  M.blackLacquer = phys({ color: 0x121418, roughness: 0.2, metalness: 0.15, clearcoat: 0.9, clearcoatRoughness: 0.1, envMapIntensity: 1.15 });
  M.sageLacquer = phys({ color: 0x7f8f7a, roughness: 0.42, metalness: 0.0, clearcoat: 0.3, envMapIntensity: 0.7 });
  M.terracotta = std({ color: 0xa76545, roughness: 0.86, metalness: 0.0, envMapIntensity: 0.45 });
  M.ceramicWhite = phys({ color: 0xeeeae2, roughness: 0.25, metalness: 0.0, clearcoat: 0.65, clearcoatRoughness: 0.15, envMapIntensity: 0.9 });
  M.ceramicSand = std({ color: 0xcdbb9f, roughness: 0.76, metalness: 0.0, envMapIntensity: 0.5 });
  M.ceramicDark = std({ color: 0x262b2d, roughness: 0.4, metalness: 0.1, envMapIntensity: 0.9 });
  M.porcelain = std({ color: 0xf4f1ea, roughness: 0.12, metalness: 0.0, envMapIntensity: 1.0 });

  /* ---------- Upholstery ---------- */
  const fabric = (color, rough = 0.86) => std({ color, roughness: rough, metalness: 0.0, normalMap: fabricN, normalScale: new THREE.Vector2(0.18, 0.18), envMapIntensity: 0.55 });
  const leather = (color, rough = 0.42) => std({ color, roughness: rough, metalness: 0.02, normalMap: leatherN, normalScale: new THREE.Vector2(0.28, 0.28), envMapIntensity: 0.9 });

  M.fabricCharcoal = fabric(0x34373c);
  M.fabricGray = fabric(0x7d7e7b);
  M.fabricCream = fabric(0xd7cdbc);
  M.fabricBlue = fabric(0x2f4660);
  M.fabricTeal = fabric(0x2d5a5c);
  M.fabricSage = fabric(0x74806c);
  M.fabricRust = fabric(0x9a5538);
  M.fabricCamel = fabric(0xa88561);
  M.fabricOat = fabric(0xbfb29e);
  M.fabricBlush = fabric(0xc59b8e);
  M.leatherBlack = leather(0x17181b, 0.38);
  M.leatherCharcoal = leather(0x2c2d31, 0.45);
  M.leatherCognac = leather(0x7a4527, 0.4);
  M.leatherTan = leather(0xa8774e, 0.47);
  M.leatherCream = leather(0xd4c4ac, 0.5);
  M.leatherOxblood = leather(0x4c2228, 0.4);

  /* ---------- Plants ---------- */
  M.leafDark = std({ color: 0x28512f, roughness: 0.55, side: THREE.DoubleSide, envMapIntensity: 0.6 });
  M.leafMid = std({ color: 0x3f6a3c, roughness: 0.5, side: THREE.DoubleSide, envMapIntensity: 0.65 });
  M.leafLight = std({ color: 0x698750, roughness: 0.56, side: THREE.DoubleSide, envMapIntensity: 0.6 });
  M.stem = std({ color: 0x4d3c2b, roughness: 0.9 });
  M.soil = std({ color: 0x1c1611, roughness: 1.0 });
  M.moss = std({ map: moss.map, normalMap: moss.normal, normalScale: new THREE.Vector2(1.1, 1.1), roughness: 0.95, metalness: 0.0, envMapIntensity: 0.35 });

  /* ---------- Misc ---------- */
  M.paper = std({ color: 0xf1ebdf, roughness: 0.92 });
  M.paperWarm = std({ color: 0xd8cdb9, roughness: 0.9 });
  M.rubber = std({ color: 0x0e0f11, roughness: 0.82, metalness: 0.0 });
  M.screenBezel = std({ color: 0x0a0b0d, roughness: 0.32, metalness: 0.55, envMapIntensity: 0.9 });
  M.screenOff = std({ color: 0x06080d, roughness: 0.08, metalness: 0.3, envMapIntensity: 1.4 });
  M.cable = std({ color: 0x111214, roughness: 0.8 });
  M.sticky = [
    std({ color: 0xf2d477, roughness: 0.88 }), std({ color: 0xeab3a0, roughness: 0.88 }),
    std({ color: 0xa9d4b6, roughness: 0.88 }), std({ color: 0x9cc3dd, roughness: 0.88 }),
    std({ color: 0xf0b87e, roughness: 0.88 }), std({ color: 0xd0b3dc, roughness: 0.88 })
  ];
  M.books = [
    std({ color: 0x27384d, roughness: 0.75 }), std({ color: 0x8a3f2f, roughness: 0.78 }),
    std({ color: 0xd2c3a5, roughness: 0.82 }), std({ color: 0x3c5145, roughness: 0.78 }),
    std({ color: 0x1c1f24, roughness: 0.72 }), std({ color: 0xb08552, roughness: 0.8 }),
    std({ color: 0x6f7d8c, roughness: 0.8 }), std({ color: 0x7c2f40, roughness: 0.78 })
  ];

  /* ---------- Architecture presets ---------- */
  const glass = M.glass;
  const mkLed = (c, i = 2.6) => std({ color: 0x111111, emissive: c, emissiveIntensity: i, roughness: 0.4, metalness: 0.1 });
  const curtain = (c) => std({ color: c, roughness: 0.92, transparent: true, opacity: 0.86, side: THREE.DoubleSide, envMapIntensity: 0.4 });

  M.arch = {
    startup: {
      floor: M.oakFloor, wall: M.plasterWarm, wallAccent: M.travertine, ceiling: M.plasterWarm,
      ceilingBand: M.plasterWarm, slat: M.walnutSlat, beam: M.concrete, column: M.travertine,
      baseboard: M.walnut, door: M.walnut, led: mkLed(0xffcf9a, 2.8), glass, frame: M.bronze,
      brass: M.brass, curtain: curtain(0xcfc4b2)
    },
    techlab: {
      floor: M.concreteFloor, wall: M.plasterCool, wallAccent: M.concrete, ceiling: M.plasterCool,
      ceilingBand: std({ color: 0x34383e, roughness: 0.6, metalness: 0.35, envMapIntensity: 0.7 }),
      slat: std({ color: 0x3b4046, roughness: 0.42, metalness: 0.72, envMapIntensity: 1.1 }),
      beam: M.concrete, column: M.concrete, baseboard: M.steel,
      door: std({ color: 0x2c3036, roughness: 0.36, metalness: 0.72, envMapIntensity: 1.0 }),
      led: mkLed(0x9ae8ff, 2.9), glass, frame: M.blackMetal, brass: M.steel, curtain: curtain(0x9aa1a8)
    },
    psychology: {
      floor: M.limestoneFloor, wall: M.plasterSage, wallAccent: M.plasterWarm, ceiling: M.plasterWarm,
      ceilingBand: M.plasterWarm, slat: M.oakLight, beam: M.oakLight, column: M.travertine,
      baseboard: M.walnut, door: M.walnut, led: mkLed(0xffd3a0, 2.5), glass, frame: M.brass,
      brass: M.brass, curtain: curtain(0xddd0bc)
    },
    hq: {
      floor: M.walnutFloor, wall: M.plasterDark, wallAccent: M.marbleDark, ceiling: M.plasterDark,
      ceilingBand: M.stoneDark, slat: M.walnutSlat, beam: M.bronze, column: M.stoneDark,
      baseboard: M.bronze, door: M.walnutDark, led: mkLed(0xffdfb0, 2.7), glass, frame: M.bronze,
      brass: M.brass, curtain: curtain(0x2e3742)
    }
  };

  /* ---------- Art materials ---------- */
  M.art = [
    std({ map: T.artTexture(201, ['#1a2637', '#c78954', '#ead8bd', '#6e5340'], 0), roughness: 0.8, metalness: 0.0, envMapIntensity: 0.4 }),
    std({ map: T.artTexture(207, ['#2b2b28', '#9c5b3c', '#d8c8aa', '#596b73'], 1), roughness: 0.8, metalness: 0.0, envMapIntensity: 0.4 })
  ];
  M.sign = new THREE.MeshBasicMaterial({ map: T.brandSignTexture(), transparent: true, toneMapped: false, depthWrite: false });

  return M;
}
