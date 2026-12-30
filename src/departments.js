import * as THREE from 'three';
import { getDept, IDENTITIES } from './data.js';
import { applyStartupWorldFocusCast, applyStartupWorldPodCast } from './startup/rooms.js';
import { roomCenter } from './startup/building.js';
import { buildStartupInterior } from './startup/interior.js';

const PI = Math.PI;

function face(px, pz, tx, tz) { return Math.atan2(-(tx - px), -(tz - pz)); }

function rugColors(identity) {
  switch (identity.arch) {
    case 'techlab': return ['#4b555e', '#1b2229', '#62d9cc'];
    case 'psychology': return ['#d8cab5', '#8f7d66', '#b78e63'];
    case 'hq': return ['#2e3239', '#17191e', '#b59562'];
    default: return ['#c9b79f', '#3c3a36', '#b38358'];
  }
}

function makeCtx({ identity, dept, mode, mats, K, screenManager }) {
  const colliders = [], screens = [], lights = [], characterSpecs = [], seats = [], workstations = [];
  /* Accent lights are authored per department, but in the `All` overview five to
     ten pods share one floor: unchained, they summed into a white blow-out. They
     are now scoped like the practical fixtures they represent — a local wash per
     pod, not room lighting — so the sum stays inside the exposure. */
  const ACCENT_GAIN = 0.34;
  const ACCENT_REACH = 6.5;
  const ctx = {
    identity, dept, mode, mats, K, screenManager,
    root: null,   // the group a builder's furniture hangs from (set before it runs)
    accent: dept.accent || identity.accent,
    style: dept.style || 'dark',
    colliders, screens, lights, characterSpecs, seats, workstations,
    ctx: { col(x, z, hw, hd, ry = 0) { colliders.push({ x, z, hw, hd, ry: ry || 0 }); } },
    /* A chair registers its seat so a sitter can find it: its anchor, the
       direction the sitter faces (the chair's own facing), its kind, the
       height of the surface the sitter's hips rest on and the real local
       cushion/back/arm geometry used by seating and camera checks. */
    seat(x, z, ry = 0, kind = 'chair', y = 0.46, geometry = null) {
      seats.push({ x, z, ry: ry || 0, kind, y, geometry: geometry || null });
    },
    spec(overrides = {}) {
      return Object.assign({
        kind: dept.screenKind, title: dept.screenTitle, subtitle: dept.screenSub,
        accent: (overrides.accent || dept.accent || identity.accent), style: dept.style || 'dark', dept: dept.name,
        world: identity.id === 'startupworld', roomId: identity.id === 'startupworld' ? dept.id : null
      }, overrides);
    },
    secondarySpec(overrides = {}) {
      const ex = dept.extra || {};
      return ctx.spec(Object.assign({ kind: ex.secondaryKind || dept.screenKind, title: ex.secondaryTitle || dept.screenTitle, subtitle: ex.secondarySubtitle || dept.screenSub }, overrides));
    },
    interaction(overrides = {}) {
      return Object.assign({ title: dept.heroTitle, kicker: dept.name, description: dept.heroDesc, metrics: dept.metrics, onUse: () => 'The interface responds. Systems nominal.' }, overrides);
    },
    opt(extra = {}) {
      return Object.assign({
        screens, ctx: ctx.ctx, lights, seat: ctx.seat, workstations, accent: ctx.accent, style: ctx.style, deptName: dept.name, seed: 1,
        world: identity.id === 'startupworld', roomId: identity.id === 'startupworld' ? dept.id : null,
        identityId: identity.id, deptId: dept.id
      }, extra);
    },
    light(root, color, intensity, distance, x, y, z) {
      const pl = new THREE.PointLight(color, intensity * ACCENT_GAIN, Math.min(distance, ACCENT_REACH), 2);
      pl.position.set(x, y, z); root.add(pl); lights.push(pl); return pl;
    }
  };
  return ctx;
}

function addWorker(ctx, x, z, ry, o = {}) {
  const spec = Object.assign({ role: o.role || 'worker', x, z, ry, activity: o.activity || 'type', suit: o.suit ?? 0, height: o.height ?? 1.78, seed: ctx.characterSpecs.length + 1 }, o);
  /* A department's primary workstation is offered to its employee: in a pod
     the single desk (or stage) belongs to the department's lead, and in a
     focused room every registered desk is a workstation its builders staff. */
  const isPrimary = (spec.role === 'worker') || (ctx.mode === 'pod' && spec.role === 'presenter');
  if (isPrimary && !spec.employeeDept && ctx.dept) spec.employeeDept = ctx.dept.id;
  ctx.characterSpecs.push(spec);
}
function workerAtDesk(ctx, d, o = {}) {
  const ry = d.ry || 0; const off = (d.d || 0.8) / 2 + (o.gap ?? 0.44);
  const x = d.x + Math.sin(ry) * off, z = d.z + Math.cos(ry) * off;
  addWorker(ctx, x, z, ry, Object.assign({ activity: 'type' }, o));
  // Every desk has a task chair at the worker's place, facing the desk: it is
  // the seat the worker sits on, registered like every other chair.
  if (ctx.root && o.chair !== false) {
    ctx.K.officeChair(ctx.root, ctx.opt({ x, z, ry: ry + PI, material: o.chairMaterial || 'leatherCharcoal', base: 'steel', seatKind: 'deskTask', scanned: o.chairModel || null }));
  }
}
function addTalkers(ctx, x1, z1, x2, z2, o = {}) {
  const r1 = face(x1, z1, x2, z2), r2 = face(x2, z2, x1, z1);
  ctx.characterSpecs.push({ role: 'talker', x: x1, z: z1, ry: r1, activity: 'talk', suit: o.suitA ?? 2, height: o.heightA ?? 1.78, seed: ctx.characterSpecs.length + 1, hat: o.hatA });
  ctx.characterSpecs.push({ role: 'listener', x: x2, z: z2, ry: r2, activity: 'listen', suit: o.suitB ?? 3, height: o.heightB ?? 1.82, seed: ctx.characterSpecs.length + 1, hat: o.hatB });
}
function addWalker(ctx, path, o = {}) {
  const p = path[0];
  ctx.characterSpecs.push({ role: 'walker', x: p.x, z: p.z, ry: o.ry || 0, activity: 'walk', path, speed: o.speed || 1.12, suit: o.suit ?? 1, height: o.height ?? 1.8, seed: 99, hat: o.hat });
}
function focusWalkZ(ctx) { return 3.6; }
const focusPath = [{ x: -12.0, z: -6.6 }, { x: -12.0, z: 7.45 }];

function heroWall(ctx, root, o = {}) {
  const { spec: specOverrides, interaction: customInter, success, ...rest } = o;
  if (ctx.mode === 'pod' && rest.freestanding === undefined) rest.freestanding = true;
  const ref = { item: null };
  const spec = ctx.spec(specOverrides || {});
  const inter = ctx.interaction(Object.assign({}, customInter || {}, {
    onUse: (api) => {
      if (ref.item && api && api.screenManager) api.screenManager.cycle(ref.item.id);
      return success || ('Live wall advanced to view ' + ((ref.item ? ref.item.variant : 0) + 1) + '.');
    }
  }));
  const g = ctx.K.displayWall(root, ctx.opt(Object.assign({ back: 'walnut', spec, interaction: inter }, rest)));
  ref.item = g.userData.screenItem; ref.wall = g;
  return { g, ref, inter };
}
function sideWall(ctx, root, o = {}) {
  const { spec: specOverrides, ...rest } = o;
  const spec = ctx.secondarySpec(specOverrides || {});
  return ctx.K.displayWall(root, ctx.opt(Object.assign({ back: 'walnut', spec }, rest)));
}

function slatPanel(ctx, root, o = {}) {
  const { x0, x1, z, y0 = 0.55, y1 = 5.1, step = 0.16, mat = 'walnutSlat', thick = 0.07, depth = 0.12 } = o;
  const h = y1 - y0, cy = (y0 + y1) / 2;
  for (let x = x0; x <= x1 + 0.001; x += step) {
    const m = ctx.K.box(thick, h, depth, ctx.K.matOf(mat), false, true); m.position.set(x, cy, z); root.add(m);
  }
}

function addSafe(ctx, root, o = {}) {
  const { x, z, y = 0, ry = 0, scale = 0.72 } = o;
  const K = ctx.K, mats = ctx.mats;
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; g.scale.setScalar(scale); root.add(g);
  K.add(g, K.rbox(0.64, 0.64, 0.56, 0.04, mats.blackMetal, true, true, 3), 0, 0.36, 0);
  K.add(g, K.rbox(0.52, 0.52, 0.035, 0.02, mats.graphite, true, true, 3), 0, 0.37, 0.286);
  K.add(g, K.cyl(0.075, 0.075, 0.04, 24, mats.brass, true, true), 0, 0.43, 0.315, 0, PI / 2);
  K.add(g, K.cyl(0.03, 0.03, 0.05, 16, mats.brass, true, true), 0, 0.43, 0.33, 0, PI / 2);
  K.add(g, K.box(0.035, 0.2, 0.035, mats.brass), 0.16, 0.33, 0.325);
  K.add(g, K.sphere(0.028, mats.brass, 12), 0.16, 0.24, 0.335);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) K.add(g, K.cyl(0.04, 0.045, 0.045, 12, mats.rubber), sx * 0.24, 0.025, sz * 0.2);
  if (ctx.ctx && o.col !== false) ctx.ctx.col(x, z, 0.36 * scale, 0.33 * scale, ry);
  return g;
}

function addTableLaptop(ctx, root, x, y, z, ry, spec) {
  const g = ctx.K.laptop(root, ctx.opt({ x, y, z, ry, w: 0.34, spec }));
  return g;
}

function makeLooseInteraction(ctx, ref, text) {
  return ctx.interaction({ onUse: (api) => { if (ref.item && api && api.screenManager) api.screenManager.cycle(ref.item.id); return text; } });
}

/* =========================================================
   BUILDER: THINK TANK / STRATEGY
   ========================================================= */
const strategy = {
  focus(ctx, root) {
    const K = ctx.K, mats = ctx.mats, C = rugColors(ctx.identity);
    K.rug(root, ctx.opt({ x: -0.4, z: -0.4, w: 8.6, d: 5.6, colors: C, style: 'organic', seed: 11 }));
    // strategy wall
    heroWall(ctx, root, { x: -2.0, z: -6.78, y: 3.15, w: 6.5, h: 3.0, freestanding: true, back: 'walnut', success: 'Strategy wall advanced — roadmap, opportunity matrix and thesis are in sync.' });
    sideWall(ctx, root, { x: 3.35, z: -6.45, y: 2.72, w: 2.15, h: 1.7, ry: -0.26, freestanding: true, back: 'walnut', spec: { kind: 'strategy', title: 'Opportunity Map', subtitle: 'OPEN BETS & SIGNALS' } });
    sideWall(ctx, root, { x: 5.6, z: -6.15, y: 2.58, w: 1.75, h: 1.35, ry: -0.5, freestanding: true, back: 'walnut', spec: { kind: 'strategy', title: 'Idea Boards', subtitle: '148 NOTES CAPTURED' } });
    // founder desk
    const deskA = { x: -8.4, z: -2.7, ry: 0.08, w: 1.75, d: 0.78, h: 0.75 };
    K.desk(root, ctx.opt(Object.assign({}, deskA, { top: 'walnut', body: 'walnut', base: 'walnut', legs: 'wood', monitors: 1, monitorSpec: ctx.spec({ title: 'Founder Desk', subtitle: 'STRATEGY WORKSPACE' }), lamp: true, pad: true, drawerSide: 1 })));
    workerAtDesk(ctx, deskA, { suit: 0 });
    K.plant(root, ctx.opt({ x: -10.4, z: -3.6, scale: 1.15, height: 1.8, pot: 'ceramicSand', seed: 14 }));
    // founder shelf + globe
    K.shelf(root, ctx.opt({ x: -11.6, z: -0.4, ry: PI / 2, w: 2.4, h: 2.35, d: 0.38, shelves: 5, material: 'walnut', seed: 4 }));
    K.globe(root, { x: -11.45, y: 2.37, z: -0.6, ry: 0.3 });
    // collaboration round table
    const table = { x: -0.3, z: -0.9, ry: 0, w: 3.0, d: 3.0, h: 0.75, round: true };
    K.meetingTable(root, ctx.opt(Object.assign({}, table, { top: 'oakLight', base: 'walnut', frame: 'brass', chairs: 5, chairMaterial: 'leatherCognac', chairLegs: 'walnut', settings: true, centerpiece: true })));
    K.pendantLights(root, ctx.opt({ x: -0.3, z: -0.9, y: 3.65, count: 3, spread: [1.1, 0.35], style: 'globes', light: true, intensity: 20, distance: 9, color: 0xffd09a }));
    // lounge
    K.sofa(root, ctx.opt({ x: 7.8, z: -3.2, ry: -0.65, seats: 3, width: 2.5, fabric: 'fabricCamel', wood: 'walnut', pillows: ['fabricRust', 'fabricCream'] }));
    K.armchair(root, ctx.opt({ x: 6.0, z: -1.1, ry: 2.45, w: 0.86, fabric: 'fabricCream', wood: 'walnut', legs: 'brass', pillow: 'fabricRust', pillowSide: -1 }));
    K.coffeeTable(root, ctx.opt({ x: 6.6, z: -1.9, ry: -0.55, w: 1.2, d: 0.7, round: true, top: 'marbleLight', frame: 'brass', decor: true }));
    K.floorLamp(root, ctx.opt({ x: 9.35, z: -2.1, h: 1.75, meta: 'brass', shade: 0xf2e3cb, light: true, lights: ctx.lights, intensity: 16, distance: 7 }));
    K.sideTable(root, { x: 9.15, z: -4.0, r: 0.27, h: 0.5, top: 'marbleDark', frame: 'brass', decor: true });
    K.plant(root, { x: 9.9, z: -5.1, scale: 1.25, height: 1.8, pot: 'terracotta', seed: 15 });
    // idea boards, front-left
    K.whiteboard(root, ctx.opt({ x: -8.7, z: 1.5, ry: 0.5, w: 2.05, h: 1.3, y: 1.62, style: 'journey', title: 'CUSTOMER JOURNEY', accent: ctx.accent, frame: 'brass', seed: 2 }));
    K.whiteboard(root, ctx.opt({ x: -6.2, z: 0.95, ry: -0.2, w: 1.7, h: 1.12, y: 1.56, style: 'ideas', title: 'WHERE TO PLAY', accent: ctx.accent, frame: 'brass', seed: 5 }));
    // front-right credenza
    K.credenza(root, ctx.opt({ x: 8.4, z: 1.5, ry: -0.1, w: 2.3, top: 'walnut', body: 'walnut', legs: 'brass', seed: 3, vase: 'ceramicSand' }));
    K.plant(root, { x: 10.7, z: 0.6, scale: 1.05, height: 1.75, pot: 'ceramicDark', seed: 16 });
    // people
    addTalkers(ctx, -3.35, 0.95, -2.15, 0.95, { suitA: 2, suitB: 3 });
    K.plant(root, { x: 3.4, z: -0.2, scale: 0.5, height: 1.4, pot: 'ceramicWhite', seed: 17 });
    addWalker(ctx, focusPath, { suit: 1 });
  },
  pod(ctx, root) {
    const K = ctx.K, C = rugColors(ctx.identity);
    const { g: wall } = heroWall(ctx, root, { x: 0, z: -1.38, y: 2.38, w: 3.25, h: 1.72, back: 'walnut', success: 'Strategy views advanced.' });
    const d = { x: -1.0, z: -0.38, ry: -0.04, w: 1.45, d: 0.62, h: 0.75 };
    K.desk(root, ctx.opt(Object.assign({}, d, { top: 'walnut', body: 'walnut', monitors: 1, monitorSpec: ctx.spec({ title: 'Strategy Desk', subtitle: 'FOUNDER WORKSPACE' }), lamp: true, drawerSide: 1, mug: false })));
    workerAtDesk(ctx, d, { suit: 0, gap: 0.42 });
    K.armchair(root, ctx.opt({ x: 1.3, z: -0.12, ry: 0.95, w: 0.76, fabric: 'leatherCognac', wood: 'walnut', legs: 'brass', pillow: 'fabricCream', pillowSide: -1 }));
    K.sideTable(root, { x: 1.42, z: 0.58, r: 0.22, h: 0.45, top: 'marbleDark', frame: 'brass', decor: false });
    K.plant(root, { x: -1.86, z: 0.94, scale: 0.56, height: 1.7, pot: 'ceramicSand', seed: 12 });
  }
};

/* =========================================================
   BUILDER: PRODUCT DEVELOPMENT
   ========================================================= */
const product = {
  focus(ctx, root) {
    const K = ctx.K, mats = ctx.mats; const C = rugColors(ctx.identity);
    K.rug(root, ctx.opt({ x: 0, z: -0.3, w: 9.2, d: 5.4, colors: ['#c8c2b8', '#3e444d', ctx.accent], style: 'check', seed: 21 }));
    heroWall(ctx, root, { x: -1.4, z: -6.78, y: 3.12, w: 7.7, h: 2.98, freestanding: true, back: 'whiteLacquer', success: 'Design wall advanced — layout, system and usability review loaded.' });
    sideWall(ctx, root, { x: 3.65, z: -6.45, y: 2.72, w: 2.25, h: 1.75, ry: -0.24, freestanding: true, back: 'blackMetal', spec: { kind: 'code', title: 'Engine Console', subtitle: 'BUILD & DEPLOY' } });
    sideWall(ctx, root, { x: -6.15, z: -6.42, y: 2.6, w: 1.8, h: 1.4, ry: 0.22, freestanding: true, back: 'blackMetal', spec: { kind: 'design', title: 'Design Tokens', subtitle: 'COMPONENT LIBRARY' } });
    ctx.light(root, new THREE.Color(ctx.accent).getHex(), 13, 10, -1.4, 3.1, -4.2);
    // dev desks, left bank
    const dA = { x: -8.6, z: -4.35, ry: 0.08, w: 1.6, d: 0.74, h: 0.75 };
    K.desk(root, ctx.opt(Object.assign({}, dA, { scanned: 'productDesk', top: 'walnut', body: 'walnut', monitors: 2, monitorSpecs: [ctx.spec({ title: 'Design Ops', subtitle: 'ARTBOARDS' }), ctx.spec({ kind: 'code', title: 'Build', subtitle: 'FEATURE / ATLAS' })], lamp: true, drawerSide: 1 })));
    workerAtDesk(ctx, dA, { suit: 1, chairModel: 'productChair' });
    const dB = { x: -8.45, z: -2.05, ry: -0.05, w: 1.6, d: 0.74, h: 0.75 };
    K.desk(root, ctx.opt(Object.assign({}, dB, { scanned: 'productDesk', top: 'whiteLacquer', body: 'whiteLacquer', base: 'blackMetal', monitors: 2, monitorSpecs: [ctx.spec({ kind: 'code', title: 'IDE', subtitle: 'ENGINEERING' }), ctx.spec({ title: 'Sprint', subtitle: '6 / 8 SHIPPED' })], lamp: false, drawerSide: -1 })));
    workerAtDesk(ctx, dB, { suit: 2, chairModel: 'productChair' });
    // right dev desk
    const dC = { x: 8.45, z: -4.35, ry: -0.08, w: 1.6, d: 0.74, h: 0.75 };
    K.desk(root, ctx.opt(Object.assign({}, dC, { scanned: 'productDesk', top: 'whiteLacquer', body: 'whiteLacquer', base: 'blackMetal', monitors: 2, monitorSpecs: [ctx.spec({ kind: 'code', title: 'Engine', subtitle: 'REALTIME PIPELINE' }), ctx.spec({ kind: 'design', title: 'Prototype', subtitle: 'REVIEW 04' })], lamp: false, drawerSide: 1 })));
    workerAtDesk(ctx, dC, { suit: 3, chairModel: 'productChair' });
    // collaboration table
    const table = { x: 0.2, z: -0.75, ry: 0, w: 3.3, d: 1.35, h: 0.75 };
    K.meetingTable(root, ctx.opt(Object.assign({}, table, { top: 'oakLight', base: 'blackMetal', chairs: 6, chairMaterial: 'leatherCharcoal', chairLegs: 'blackMetal', settings: true, centerpiece: false })));
    K.laptop(root, ctx.opt({ x: -0.6, y: 0.755, z: -0.85, ry: 0.12, spec: ctx.spec({ title: 'Product Spec', subtitle: 'COLLABORATION' }) }));
    K.laptop(root, ctx.opt({ x: 0.85, y: 0.755, z: -0.7, ry: -0.18, spec: ctx.spec({ kind: 'code', title: 'Live Build', subtitle: 'TESTS PASSING' }) }));
    K.productObject(root, { x: 0.1, y: 0.758, z: -0.95, type: 'device', scale: 0.82, accent: ctx.accent, body: 'whiteLacquer' });
    K.productObject(root, { x: 0.18, y: 0.758, z: -0.72, type: 'plant', body: 'ceramicWhite' });
    K.pendantLights(root, ctx.opt({ x: 0.2, z: -0.75, y: 3.7, style: 'linear', length: 3.4, light: true, intensity: 22, distance: 9, color: 0xffd6aa }));
    // prototype credenza, front-right
    K.credenza(root, ctx.opt({ x: 8.55, z: 1.85, ry: -0.12, w: 2.5, top: 'marbleLight', body: 'oakLight', legs: 'blackMetal', decor: false }));
    K.productObject(root, { x: 7.75, y: 0.722, z: 1.87, type: 'speaker', scale: 0.86, body: 'fabricCharcoal' });
    K.productObject(root, { x: 8.42, y: 0.722, z: 1.9, type: 'bottle', scale: 0.82, color: 0xb9c9d4, label: 'paper' });
    K.productObject(root, { x: 9.15, y: 0.722, z: 1.84, type: 'device', scale: 0.76, accent: ctx.accent, body: 'whiteLacquer' });
    K.plant(root, { x: 10.8, z: 0.9, scale: 1.05, pot: 'ceramicWhite', seed: 24 });
    // boards, front-left
    K.whiteboard(root, ctx.opt({ x: -9.1, z: 1.9, ry: 0.48, w: 2.0, h: 1.28, y: 1.62, style: 'journey', title: 'USER JOURNEY', accent: ctx.accent, frame: 'blackMetal', seed: 3 }));
    K.whiteboard(root, ctx.opt({ x: -6.5, z: 1.35, ry: -0.22, w: 1.65, h: 1.1, y: 1.56, style: 'ideas', title: 'DESIGN CRITIQUE', accent: ctx.accent, frame: 'blackMetal', seed: 7 }));
    K.plant(root, { x: -10.8, z: -0.6, scale: 1.15, pot: 'ceramicDark', seed: 25 });
    addTalkers(ctx, 1.75, 0.45, 0.55, 0.45, { suitA: 0, suitB: 3 });
    addWalker(ctx, focusPath, { suit: 1 });
  },
  pod(ctx, root) {
    const K = ctx.K;
    heroWall(ctx, root, { x: 0, z: -1.38, y: 2.38, w: 3.25, h: 1.72, back: 'whiteLacquer', success: 'Design views advanced.' });
    const d = { x: -0.95, z: -0.38, ry: 0.03, w: 1.5, d: 0.62, h: 0.74 };
    K.desk(root, ctx.opt(Object.assign({}, d, { scanned: 'productDesk', top: 'whiteLacquer', body: 'whiteLacquer', base: 'blackMetal', monitors: 2, monitorSpecs: [ctx.spec(), ctx.secondarySpec()], lamp: false, drawerSide: -1, mug: false })));
    workerAtDesk(ctx, d, { suit: 1, gap: 0.42, chairModel: 'productChair' });
    K.productPlinth(root, ctx.opt({ x: 1.38, z: -0.78, h: 0.9, shape: 'box', mat: 'creamLacquer', top: 'marbleLight', type: 'device', accent: ctx.accent, body: 'whiteLacquer' }));
    K.whiteboard(root, ctx.opt({ x: 1.5, z: 0.5, ry: -1.2, w: 0.95, h: 0.72, y: 1.35, style: 'journey', title: 'FLOWS', accent: ctx.accent, frame: 'blackMetal', seed: 4 }));
    K.plant(root, { x: -1.86, z: 0.94, scale: 0.56, pot: 'ceramicWhite', seed: 22 });
  }
};

/* =========================================================
   BUILDER: R&D LAB
   ========================================================= */
const lab = {
  focus(ctx, root) {
    const K = ctx.K, mats = ctx.mats, C = rugColors(ctx.identity);
    K.rug(root, ctx.opt({ x: 0, z: -0.4, w: 8.6, d: 5.5, colors: C, style: 'bands', seed: 31 }));
    heroWall(ctx, root, { x: -2.7, z: -6.78, y: 3.15, w: 5.9, h: 2.95, freestanding: true, back: 'graphite', success: 'Research wall advanced — experiment cycle 118 now streaming.' });
    sideWall(ctx, root, { x: 2.95, z: -6.45, y: 2.66, w: 2.45, h: 1.85, ry: -0.2, freestanding: true, back: 'graphite', spec: { kind: 'research', title: 'Prototype Telemetry', subtitle: 'PHOTONICS ARRAY' } });
    ctx.light(root, new THREE.Color(ctx.accent).getHex(), 16, 11, -2.7, 3.1, -4.0);
    // server racks
    const rack = K.serverRack(root, ctx.opt({ x: 5.95, z: -6.4, ry: -0.22, accent: ctx.accent, col: false }));
    K.serverRack(root, ctx.opt({ x: 6.72, z: -6.65, ry: -0.22, accent: ctx.accent, col: false }));
    // research bench A
    const dA = { x: -8.45, z: -4.4, ry: 0.06, w: 2.05, d: 0.82, h: 0.9 };
    K.desk(root, ctx.opt(Object.assign({}, dA, { top: 'graphite', body: 'graphite', base: 'steel', monitors: 0, drawers: true, accessories: false, mug: false, notebook: false, pad: false, lamp: false })));
    K.oscilloscope(root, { x: -8.85, baseY: 0.905, z: -4.47, ry: 0.08, accent: ctx.accent });
    K.productObject(root, { x: -7.95, y: 0.9, z: -4.42, type: 'device', scale: 0.72, accent: ctx.accent, body: 'blackLacquer', ry: -0.2 });
    workerAtDesk(ctx, dA, { suit: 1, gap: 0.44 });
    // research bench B
    const dB = { x: -8.45, z: -1.95, ry: -0.04, w: 2.05, d: 0.82, h: 0.9 };
    K.desk(root, ctx.opt(Object.assign({}, dB, { top: 'whiteLacquer', body: 'whiteLacquer', base: 'steel', monitors: 1, monitorSpec: ctx.secondarySpec({ title: 'Experiment Log', subtitle: 'RUN 041 · LIVE' }), drawers: true, accessories: true, lamp: true, mug: true })));
    workerAtDesk(ctx, dB, { suit: 2, gap: 0.44 });
    // central experiment island
    const isl = { x: 0.0, z: -0.95, ry: 0.0, w: 3.2, d: 1.0, h: 0.9 };
    K.desk(root, ctx.opt(Object.assign({}, isl, { top: 'graphite', body: 'graphite', base: 'steel', monitors: 0, drawers: false, modesty: false, accessories: false, mug: false, notebook: false, pad: false, lamp: false })));
    K.laptop(root, ctx.opt({ x: -0.7, y: 0.906, z: -1.12, ry: 0.1, spec: ctx.spec({ title: 'Model Garden', subtitle: 'LIVE EXPERIMENT' }) }));
    K.oscilloscope(root, { x: 0.65, baseY: 0.905, z: -1.2, ry: -0.12, accent: ctx.accent });
    K.productObject(root, { x: 1.15, y: 0.9, z: -0.85, type: 'device', scale: 0.78, accent: ctx.accent, body: 'whiteLacquer' });
    for (let i = 0; i < 3; i++) { const g = K.cyl(0.035, 0.045, 0.18, 16, mats.glassClear, false, false); K.add(root, g, -0.2 + i * 0.13, 0.99, -0.72); }
    K.pendantLights(root, ctx.opt({ x: 0, z: -0.95, y: 3.75, style: 'linear', length: 3.5, body: 'blackMetal', light: true, intensity: 22, distance: 9, color: 0xd8ecff }));
    // robotics bay
    const bay = { x: 8.45, z: -3.55, ry: -0.05, w: 2.1, d: 1.0, h: 0.86 };
    K.desk(root, ctx.opt(Object.assign({}, bay, { top: 'graphite', body: 'graphite', base: 'steel', monitors: 0, drawers: false, modesty: false, accessories: false, mug: false, notebook: false, pad: false, lamp: false })));
    K.robotArm(root, { x: 8.55, baseY: 0.865, z: -3.6, scale: 1.02, turretAngle: -0.5, shoulderAngle: 0.18, elbowAngle: -1.45, wristAngle: 0.65, accent: ctx.accent, ry: -0.2 });
    K.productObject(root, { x: 7.72, y: 0.865, z: -3.42, type: 'device', scale: 0.55, accent: ctx.accent, body: 'blackLacquer', ry: 0.4 });
    // photonics vitrine
    K.glassVitrine(root, ctx.opt({
      x: 5.25, z: -0.15, ry: -0.36, accent: ctx.accent, lights: ctx.lights,
      interaction: ctx.interaction({ title: 'Photonics Array', description: 'A working optical computing prototype, held in a sealed nitrogen vitrine. Engage it to pulse the calibration sequence and read live coherence.', metrics: [['Coherence', '0.981'], ['Channels', '16'], ['Temp', '−196 °C'], ['Status', 'Stable'], ['Cycle', 'Lab 118']], onUse: () => 'Photonics array pulsed — coherence holds at 0.981.' })
    }));
    K.plant(root, { x: -10.9, z: 0.4, scale: 1.1, pot: 'ceramicDark', seed: 36 });
    K.plant(root, { x: -10.8, z: -4.8, scale: 1.0, pot: 'ceramicWhite', seed: 37 });
    // front credenza & prototypes
    K.credenza(root, ctx.opt({ x: 8.45, z: 1.8, ry: -0.1, w: 2.4, top: 'whiteLacquer', body: 'graphite', legs: 'steel', decor: false, seed: 9 }));
    K.productObject(root, { x: 7.72, y: 0.722, z: 1.82, type: 'headphones', scale: 0.9 });
    K.productPlinth(root, ctx.opt({ x: 10.35, z: 1.15, h: 0.92, shape: 'round', mat: 'whiteLacquer', top: 'marbleLight', type: 'device', accent: ctx.accent, body: 'blackLacquer', col: false }));
    K.plant(root, { x: 10.85, z: 0.1, scale: 1.0, pot: 'ceramicDark', seed: 38 });
    addTalkers(ctx, 2.65, 0.35, 3.85, 0.25, { suitA: 2, suitB: 3 });
    addWalker(ctx, focusPath, { suit: 0 });
  },
  pod(ctx, root) {
    const K = ctx.K, C = rugColors(ctx.identity);
    heroWall(ctx, root, { x: 0, z: -1.38, y: 2.38, w: 3.25, h: 1.72, back: 'graphite', success: 'Research views advanced.' });
    const rack = K.serverRack(root, ctx.opt({ x: 1.68, z: -1.02, ry: -0.38, accent: ctx.accent, col: false }));
    rack.scale.setScalar(0.78);
    const d = { x: -0.84, z: -0.38, ry: 0.02, w: 1.5, d: 0.62, h: 0.86 };
    K.desk(root, ctx.opt(Object.assign({}, d, { top: 'graphite', body: 'graphite', base: 'steel', monitors: 1, monitorSpec: ctx.spec({ title: 'Lab Bench', subtitle: 'EXPERIMENT 118' }), drawers: false, modesty: false, lamp: false, pad: false, mug: false, notebook: false })));
    K.oscilloscope(root, { x: -0.32, baseY: 0.865, z: -0.55, ry: -0.08, accent: ctx.accent });
    workerAtDesk(ctx, d, { suit: 2, gap: 0.42 });
    K.productObject(root, { x: -1.38, y: 0.865, z: -0.55, type: 'device', scale: 0.42, accent: ctx.accent, body: 'blackLacquer', ry: 0.2 });
    K.plant(root, { x: -1.86, z: 0.94, scale: 0.56, pot: 'ceramicDark', seed: 32 });
  }
};

/* =========================================================
   BUILDER: MARKETING & GROWTH
   ========================================================= */
const marketing = {
  focus(ctx, root) {
    const K = ctx.K, mats = ctx.mats, C = rugColors(ctx.identity);
    K.rug(root, ctx.opt({ x: 0, z: -0.3, w: 8.8, d: 5.4, colors: ['#d8c9ba', '#5b4a48', ctx.accent], style: 'organic', seed: 41 }));
    heroWall(ctx, root, { x: -2.0, z: -6.78, y: 3.15, w: 6.3, h: 2.98, freestanding: true, back: 'whiteLacquer', success: 'Growth wall advanced — acquisition, brand and campaign views loaded.' });
    sideWall(ctx, root, { x: 2.85, z: -6.45, y: 2.68, w: 2.2, h: 1.72, ry: -0.24, freestanding: true, back: 'whiteLacquer', spec: { kind: 'brand', title: 'Brand Studio', subtitle: 'CAMPAIGN 04' } });
    ctx.light(root, new THREE.Color(ctx.accent).getHex(), 15, 10, -1.8, 3.2, -4.0);
    // content studio, left-back
    K.backdropRoll(root, { x: -8.6, z: -4.5, ry: 0.36, w: 2.45, h: 2.55, colors: ['#ead8c8', '#d6b4a3'] });
    ctx.ctx.col(-8.55, -4.48, 1.18, 0.2, 0.36);
    K.ringLight(root, { x: -7.2, z: -2.7, ry: 0.75, h: 1.55 }).scale.setScalar(0.95);
    K.cameraRig(root, { x: -10.2, z: -2.1, ry: 0.95, h: 1.42 });
    ctx.ctx.col(-10.15, -2.08, 0.34, 0.34, 0.95);
    K.productPlinth(root, ctx.opt({ x: -8.35, z: -3.72, h: 0.86, shape: 'round', mat: 'creamLacquer', top: 'marbleLight', type: 'bottle', color: 0xd9a48e, accent: ctx.accent, col: false }));
    K.plant(root, { x: -10.9, z: -4.9, scale: 1.0, pot: 'terracotta', seed: 44 });
    // marketing desks
    const dA = { x: -3.25, z: -2.1, ry: 0.1, w: 1.6, d: 0.72, h: 0.75 };
    K.desk(root, ctx.opt(Object.assign({}, dA, { top: 'whiteLacquer', body: 'whiteLacquer', base: 'blackMetal', monitors: 1, monitorSpec: ctx.spec({ title: 'Growth Desk', subtitle: 'ALWAYS-ON MARKETING' }), lamp: true, drawerSide: -1 })));
    workerAtDesk(ctx, dA, { suit: 2 });
    const dB = { x: -0.35, z: -2.2, ry: -0.06, w: 1.6, d: 0.72, h: 0.75 };
    K.desk(root, ctx.opt(Object.assign({}, dB, { top: 'oakLight', body: 'oakLight', base: 'blackMetal', monitors: 1, monitorSpec: ctx.secondarySpec({ title: 'Editorial', subtitle: 'CONTENT CALENDAR' }), lamp: false, drawerSide: 1 })));
    workerAtDesk(ctx, dB, { suit: 0 });
    // right bar / ideation table
    K.meetingTable(root, ctx.opt({ x: 7.1, z: -2.1, w: 2.25, d: 2.25, h: 0.76, round: true, top: 'oakLight', base: 'walnut', frame: 'brass', chairs: 3, chairMaterial: 'leatherTan', chairLegs: 'walnut', settings: false, centerpiece: false }));
    K.laptop(root, ctx.opt({ x: 7.0, y: 0.765, z: -2.2, ry: 0.4, spec: ctx.spec({ title: 'Campaign', subtitle: 'Q3 LAUNCH' }) }));
    K.add(root, K.mug(mats.ceramicWhite, 'terracotta'), 7.6, 0.765, -1.7);
    K.productObject(root, { x: 6.55, y: 0.758, z: -1.75, type: 'bottle', scale: 0.85, color: 0xe4b09d, label: 'paper' });
    K.pendantLights(root, ctx.opt({ x: 7.1, z: -2.1, y: 3.65, count: 3, spread: [0.75, 0.25], style: 'globes', light: true, intensity: 19, distance: 8, color: 0xffd3ad }));
    K.plant(root, { x: 9.55, z: -3.9, scale: 1.25, pot: 'terracotta', seed: 46 });
    // front
    K.whiteboard(root, ctx.opt({ x: 2.45, z: 0.95, ry: -0.45, w: 1.95, h: 1.22, y: 1.6, style: 'journey', title: 'CAMPAIGN CALENDAR', accent: ctx.accent, frame: 'brass', seed: 6 }));
    K.credenza(root, ctx.opt({ x: 8.7, z: 1.8, ry: -0.12, w: 2.4, top: 'whiteLacquer', body: 'whiteLacquer', legs: 'brass', seed: 5, vase: 'ceramicWhite' }));
    K.productPlinth(root, ctx.opt({ x: 6.1, z: 1.75, h: 0.86, shape: 'box', mat: 'creamLacquer', top: 'marbleLight', type: 'speaker', body: 'fabricBlush' }));
    K.armchair(root, ctx.opt({ x: -9.6, z: 0.9, ry: 0.9, w: 0.82, fabric: 'fabricBlush', wood: 'oakLight', legs: 'brass', pillow: 'fabricCream', pillowSide: -1 }));
    K.sideTable(root, { x: -8.55, z: 1.25, r: 0.25, h: 0.46, top: 'marbleLight', frame: 'brass', decor: false });
    K.floorLamp(root, ctx.opt({ x: -10.8, z: 0.0, h: 1.65, meta: 'brass', shade: 0xf4dfcd, light: true, lights: ctx.lights, intensity: 14, distance: 6.5 }));
    addTalkers(ctx, 7.65, -0.35, 6.45, -0.3, { suitA: 3, suitB: 2 });
    addWalker(ctx, focusPath, { suit: 1 });
  },
  pod(ctx, root) {
    const K = ctx.K;
    heroWall(ctx, root, { x: 0, z: -1.38, y: 2.38, w: 3.25, h: 1.72, back: 'whiteLacquer', success: 'Campaign views advanced.' });
    const ring = K.ringLight(root, { x: 1.62, z: -0.35, ry: -0.45, h: 1.55 }); ring.scale.setScalar(0.62);
    K.productPlinth(root, ctx.opt({ x: 1.28, z: -0.98, h: 0.82, shape: 'round', mat: 'creamLacquer', top: 'marbleLight', type: 'bottle', color: 0xe7b59a, accent: ctx.accent, productScale: 0.95 }));
    const d = { x: -0.95, z: -0.38, ry: 0.02, w: 1.45, d: 0.6, h: 0.75 };
    K.desk(root, ctx.opt(Object.assign({}, d, { top: 'whiteLacquer', body: 'whiteLacquer', base: 'blackMetal', monitors: 1, monitorSpec: ctx.secondarySpec(), lamp: false, drawerSide: -1, mug: false })));
    workerAtDesk(ctx, d, { suit: 2, gap: 0.42 });
    K.plant(root, { x: -1.86, z: 0.94, scale: 0.56, pot: 'terracotta', seed: 42 });
  }
};

/* =========================================================
   BUILDER: SALES & BUSINESS DEVELOPMENT
   ========================================================= */
const sales = {
  focus(ctx, root) {
    const K = ctx.K; const C = rugColors(ctx.identity);
    K.rug(root, ctx.opt({ x: 0, z: -0.3, w: 8.8, d: 5.5, colors: ['#c9bba7', '#30343d', ctx.accent], style: 'bands', seed: 51 }));
    heroWall(ctx, root, { x: -2.1, z: -6.78, y: 3.15, w: 6.5, h: 2.98, freestanding: true, back: 'walnut', success: 'Revenue wall advanced — pipeline, deal desk and forecast updated.' });
    sideWall(ctx, root, { x: 3.15, z: -6.45, y: 2.68, w: 2.2, h: 1.72, ry: -0.24, freestanding: true, back: 'walnut', spec: { kind: 'crm', title: 'Deal Desk', subtitle: 'ENTERPRISE PIPELINE' } });
    ctx.light(root, new THREE.Color(ctx.accent).getHex(), 13, 10, -1.8, 3.2, -4.0);
    const dA = { x: -8.4, z: -4.1, ry: 0.08, w: 1.7, d: 0.75, h: 0.75 };
    K.desk(root, ctx.opt(Object.assign({}, dA, { top: 'walnut', body: 'walnut', monitors: 2, monitorSpecs: [ctx.spec({ title: 'Revenue Desk', subtitle: 'ACCOUNT PIPELINE' }), ctx.spec({ kind: 'growth', title: 'Account Signal', subtitle: 'INTENT & HEALTH' })], lamp: true, drawerSide: 1 })));
    workerAtDesk(ctx, dA, { suit: 0 });
    const dB = { x: -8.25, z: -1.85, ry: -0.05, w: 1.65, d: 0.74, h: 0.75 };
    K.desk(root, ctx.opt(Object.assign({}, dB, { top: 'whiteLacquer', body: 'whiteLacquer', base: 'blackMetal', monitors: 1, monitorSpec: ctx.secondarySpec({ title: 'Partnerships', subtitle: 'DEAL FLOW' }), lamp: false, drawerSide: -1 })));
    workerAtDesk(ctx, dB, { suit: 2 });
    // client meeting table
    K.meetingTable(root, ctx.opt({ x: 6.0, z: -2.2, w: 2.65, d: 2.65, h: 0.76, round: true, top: 'marbleLight', base: 'walnut', frame: 'brass', chairs: 4, chairMaterial: 'leatherCognac', chairLegs: 'walnut', settings: true, centerpiece: true }));
    K.pendantLights(root, ctx.opt({ x: 6.0, z: -2.2, y: 3.65, style: 'ring', radius: 0.78, light: true, intensity: 22, distance: 9, color: 0xffd2a4 }));
    K.sideTable(root, { x: 8.85, z: -4.7, r: 0.28, h: 0.5, top: 'marbleDark', frame: 'brass', decor: true });
    K.plant(root, { x: 10.35, z: -4.3, scale: 1.3, pot: 'ceramicDark', seed: 54 });
    // partnership lounge, front-right
    K.armchair(root, ctx.opt({ x: 7.25, z: 1.85, ry: 1.57, w: 0.84, fabric: 'leatherCognac', wood: 'walnut', legs: 'brass', pillow: 'fabricCamel', pillowSide: 1 }));
    K.armchair(root, ctx.opt({ x: 9.65, z: 1.85, ry: -1.57, w: 0.84, fabric: 'leatherCharcoal', wood: 'walnut', legs: 'brass', pillow: 'fabricRust', pillowSide: -1 }));
    K.sideTable(root, { x: 8.45, z: 1.9, r: 0.29, h: 0.5, top: 'marbleLight', frame: 'brass', decor: true });
    K.floorLamp(root, ctx.opt({ x: 10.85, z: 1.2, h: 1.7, meta: 'brass', shade: 0xf2e3cb, light: true, lights: ctx.lights, intensity: 13, distance: 6.5 }));
    // front-left credenza & board
    K.credenza(root, ctx.opt({ x: -8.35, z: 1.85, ry: 0.1, w: 2.35, top: 'walnut', body: 'walnut', legs: 'brass', seed: 7, vase: 'ceramicDark', largeDecor: false }));
    K.award(root, { x: -8.95, y: 0.721, z: 1.85, ry: 0.2 });
    K.award(root, { x: -8.55, y: 0.721, z: 1.9, ry: -0.3 });
    K.productPlinth(root, ctx.opt({ x: -5.6, z: 1.8, h: 0.88, shape: 'box', mat: 'creamLacquer', top: 'marbleLight', type: 'speaker', body: 'fabricCharcoal' }));
    K.whiteboard(root, ctx.opt({ x: 2.1, z: 1.45, ry: -0.4, w: 1.95, h: 1.22, y: 1.6, style: 'numbers', title: 'QUARTERLY FORECAST', accent: ctx.accent, frame: 'brass', seed: 8 }));
    addTalkers(ctx, 6.85, -0.38, 5.7, -0.32, { suitA: 0, suitB: 3 });
    addWalker(ctx, focusPath, { suit: 1 });
  },
  pod(ctx, root) {
    const K = ctx.K;
    heroWall(ctx, root, { x: 0, z: -1.38, y: 2.38, w: 3.25, h: 1.72, back: 'walnut', success: 'Revenue views advanced.' });
    const d = { x: -0.95, z: -0.38, ry: 0.02, w: 1.5, d: 0.62, h: 0.75 };
    K.desk(root, ctx.opt(Object.assign({}, d, { top: 'walnut', body: 'walnut', monitors: 2, monitorSpecs: [ctx.spec(), ctx.secondarySpec()], lamp: true, drawerSide: 1, mug: false })));
    workerAtDesk(ctx, d, { suit: 0, gap: 0.42 });
    K.armchair(root, ctx.opt({ x: 1.32, z: -0.2, ry: 1.0, w: 0.76, fabric: 'leatherCognac', wood: 'walnut', legs: 'brass', pillow: 'fabricCamel', pillowSide: -1 }));
    K.sideTable(root, { x: 1.42, z: 0.6, r: 0.21, h: 0.45, top: 'marbleLight', frame: 'brass', decor: false });
    K.plant(root, { x: -1.86, z: 0.94, scale: 0.56, pot: 'ceramicDark', seed: 52 });
  }
};

/* =========================================================
   BUILDER: CUSTOMER SUPPORT
   ========================================================= */
const support = {
  focus(ctx, root) {
    const K = ctx.K, C = rugColors(ctx.identity);
    K.rug(root, ctx.opt({ x: 0, z: -0.3, w: 8.8, d: 5.4, colors: ['#c8ccc4', '#303a3b', ctx.accent], style: 'check', seed: 61 }));
    heroWall(ctx, root, { x: -1.5, z: -6.78, y: 3.12, w: 6.4, h: 2.95, freestanding: true, back: 'oakLight', success: 'Support queue advanced — SLA ring refreshed.' });
    sideWall(ctx, root, { x: 3.8, z: -6.45, y: 2.66, w: 2.15, h: 1.68, ry: -0.22, freestanding: true, back: 'oakLight', spec: { kind: 'tickets', title: 'Escalation Board', subtitle: 'PRIORITY QUEUE' } });
    ctx.light(root, new THREE.Color(ctx.accent).getHex(), 12, 10, -1.5, 3.1, -4.0);
    K.acousticPanel(root, { x: -3.3, y: 5.05, z: -2.7, w: 7.8, d: 1.8, fabric: 'fabricGray' });
    const desks = [
      { x: -7.3, z: -2.85, ry: -0.08, w: 1.55, d: 0.72, h: 0.74, ms: [ctx.spec({ title: 'Support Desk', subtitle: 'LIVE QUEUE' }), ctx.spec({ kind: 'tickets', title: 'Conversations', subtitle: 'OMNICHANNEL' })], suit: 0 },
      { x: -3.55, z: -2.65, ry: 0.04, w: 1.55, d: 0.72, h: 0.74, ms: [ctx.spec({ title: 'Agent Console', subtitle: 'PRIORITY QUEUE' }), ctx.spec({ kind: 'tickets', title: 'SLA Watch', subtitle: 'FIRST RESPONSE' })], suit: 2 },
      { x: 0.25, z: -2.85, ry: 0.0, w: 1.55, d: 0.72, h: 0.74, ms: [ctx.spec({ title: 'Agent Console', subtitle: 'CUSTOMER CARE' }), ctx.spec({ kind: 'tickets', title: 'Queue Health', subtitle: 'TEAM PULSE' })], suit: 3 }
    ];
    desks.forEach((d, i) => {
      K.desk(root, ctx.opt(Object.assign({}, d, { top: 'whiteLacquer', body: 'whiteLacquer', base: 'blackMetal', monitors: 2, monitorSpecs: d.ms, lamp: false, drawerSide: i % 2 ? -1 : 1 })));
      K.productObject(root, { x: d.x + 0.55, y: 0.75, z: d.z - 0.26, type: 'headphones', scale: 0.45, ry: 0.5 });
      workerAtDesk(ctx, d, { suit: d.suit });
    });
    // huddle booth, right
    K.meetingTable(root, ctx.opt({ x: 7.3, z: -2.45, w: 2.25, d: 2.25, h: 0.75, round: true, top: 'oakLight', base: 'blackMetal', frame: 'brass', chairs: 3, chairMaterial: 'leatherCharcoal', chairLegs: 'walnut', settings: true, centerpiece: true }));
    K.pendantLights(root, ctx.opt({ x: 7.3, z: -2.45, y: 3.6, style: 'ring', radius: 0.66, light: true, intensity: 18, distance: 8, color: 0xffd3a4 }));
    K.acousticPanel(root, { x: 7.3, y: 5.2, z: -2.45, w: 3.3, d: 2.1, fabric: 'fabricGray' });
    K.plant(root, { x: 9.75, z: -4.4, scale: 1.2, pot: 'ceramicWhite', seed: 65 });
    // break credenza, front-left
    K.credenza(root, ctx.opt({ x: -8.45, z: 1.8, ry: 0.08, w: 2.4, top: 'whiteLacquer', body: 'oakLight', legs: 'blackMetal', decor: false }));
    K.coffeeStation(root, { x: -7.8, y: 0.722, z: 1.82, ry: 0.15 });
    K.vase(root, { x: -8.85, y: 0.722, z: 1.82, h: 0.24, mat: 'ceramicSand', stems: false });
    K.plant(root, { x: -10.75, z: 0.75, scale: 1.15, pot: 'terracotta', seed: 66 });
    // soft seating, front-right
    K.armchair(root, ctx.opt({ x: 6.4, z: 1.75, ry: 0.9, w: 0.82, fabric: 'fabricSage', wood: 'oakLight', legs: 'blackMetal', pillow: 'fabricCream', pillowSide: 1 }));
    K.sideTable(root, { x: 7.45, z: 1.6, r: 0.25, h: 0.46, top: 'oakLight', frame: 'blackMetal', decor: true });
    K.armchair(root, ctx.opt({ x: 8.55, z: 1.72, ry: -0.9, w: 0.82, fabric: 'fabricGray', wood: 'oakLight', legs: 'blackMetal', pillow: 'fabricRust', pillowSide: -1 }));
    K.plant(root, { x: 10.55, z: 0.7, scale: 1.2, pot: 'ceramicWhite', seed: 67 });
    K.floorLamp(root, ctx.opt({ x: 5.2, z: 1.1, h: 1.68, meta: 'blackMetal', shade: 0xe7e2d8, light: true, lights: ctx.lights, intensity: 12, distance: 6 }));
    addTalkers(ctx, 5.3, 0.3, 6.45, 0.4, { suitA: 1, suitB: 3 });
    addWalker(ctx, focusPath, { suit: 0 });
  },
  pod(ctx, root) {
    const K = ctx.K;
    heroWall(ctx, root, { x: 0, z: -1.38, y: 2.34, w: 3.25, h: 1.66, back: 'oakLight', success: 'Queue views advanced.' });
    const d = { x: -0.9, z: -0.38, ry: 0.02, w: 1.55, d: 0.62, h: 0.74 };
    K.desk(root, ctx.opt(Object.assign({}, d, { top: 'whiteLacquer', body: 'whiteLacquer', base: 'blackMetal', monitors: 1, monitorSpec: ctx.spec({ title: 'Agent Console', subtitle: 'LIVE QUEUE' }), lamp: false, drawerSide: -1, mug: false })));
    K.productObject(root, { x: -0.28, y: 0.752, z: -0.5, type: 'headphones', scale: 0.42, ry: 0.5 });
    workerAtDesk(ctx, d, { suit: 1, gap: 0.42 });
    K.armchair(root, ctx.opt({ x: 1.32, z: -0.2, ry: 1.05, w: 0.76, fabric: 'fabricSage', wood: 'oakLight', legs: 'blackMetal', pillow: 'fabricCream', pillowSide: -1 }));
    K.sideTable(root, { x: 1.42, z: 0.6, r: 0.2, h: 0.44, top: 'oakLight', frame: 'blackMetal', decor: false });
    K.plant(root, { x: -1.86, z: 0.94, scale: 0.56, pot: 'ceramicWhite', seed: 62 });
    K.acousticPanel(root, { x: 0, y: 4.5, z: 0.25, w: 3.05, d: 1.25, fabric: 'fabricGray' });
  }
};

/* =========================================================
   BUILDER: FINANCE & OPERATIONS
   ========================================================= */
const finance = {
  focus(ctx, root) {
    const K = ctx.K, mats = ctx.mats; const C = rugColors(ctx.identity);
    K.rug(root, ctx.opt({ x: 0, z: -0.3, w: 8.8, d: 5.5, colors: C, style: 'bands', seed: 71 }));
    heroWall(ctx, root, { x: -2.1, z: -6.78, y: 3.15, w: 6.6, h: 3.0, freestanding: true, back: 'walnut', success: 'Finance wall advanced — capital plan and close status refreshed.' });
    sideWall(ctx, root, { x: 3.35, z: -6.45, y: 2.68, w: 2.2, h: 1.74, ry: -0.24, freestanding: true, back: 'walnut', spec: { kind: 'ops', title: 'Operations Grid', subtitle: 'RESOURCE PLAN' } });
    ctx.light(root, new THREE.Color(ctx.accent).getHex(), 12, 10, -1.8, 3.2, -4.0);
    // finance bench
    const dA = { x: -5.65, z: -3.75, ry: 0.02, w: 2.1, d: 0.84, h: 0.76 };
    K.desk(root, ctx.opt(Object.assign({}, dA, { top: 'walnut', body: 'walnut', monitors: 2, monitorSpecs: [ctx.spec({ title: 'Finance Bench', subtitle: 'CLOSE & FORECAST' }), ctx.spec({ kind: 'finance', title: 'Ledger', subtitle: 'MAY CLOSE' })], lamp: true, drawerSide: -1 })));
    workerAtDesk(ctx, dA, { suit: 0, gap: 0.44 });
    const dB = { x: -3.35, z: -3.75, ry: -0.02, w: 2.1, d: 0.84, h: 0.76 };
    K.desk(root, ctx.opt(Object.assign({}, dB, { top: 'walnut', body: 'walnut', monitors: 2, monitorSpecs: [ctx.spec({ kind: 'finance', title: 'Planning', subtitle: 'DRIVER MODEL' }), ctx.spec({ kind: 'ops', title: 'Ops Telemetry', subtitle: 'THROUGHPUT' })], lamp: true, drawerSide: 1 })));
    workerAtDesk(ctx, dB, { suit: 3, gap: 0.44 });
    // planning table
    const table = { x: 1.25, z: -0.9, ry: 0.05, w: 3.05, d: 1.32, h: 0.75 };
    K.meetingTable(root, ctx.opt(Object.assign({}, table, { top: 'oakLight', base: 'walnut', frame: 'brass', chairs: 6, chairMaterial: 'leatherCharcoal', chairLegs: 'walnut', settings: true, centerpiece: true })));
    K.pendantLights(root, ctx.opt({ x: 1.25, z: -0.9, y: 3.72, style: 'linear', length: 3.2, meta: 'brass', light: true, intensity: 21, distance: 9, color: 0xffd3a4 }));
    // glass planning board
    K.whiteboard(root, ctx.opt({ x: 7.8, z: -4.25, ry: -0.28, w: 2.35, h: 1.45, y: 1.78, style: 'numbers', title: 'CASH FLOW · 12 MONTHS', accent: ctx.accent, frame: 'brass', seed: 9, stand: true }));
    // safe on credenza, front-left
    K.credenza(root, ctx.opt({ x: -8.35, z: 1.85, ry: 0.08, w: 2.4, top: 'walnut', body: 'walnut', legs: 'brass', decor: false }));
    addSafe(ctx, root, { x: -8.7, z: 1.85, y: 0.722, ry: 0.12, scale: 0.72, col: false });
    K.vase(root, { x: -7.55, y: 0.722, z: 1.85, h: 0.27, mat: 'ceramicSand', stems: true });
    K.add(root, K.rbox(0.3, 0.035, 0.22, 0.008, mats.books[3], true, true), -7.85, 0.74, 1.92, 0.1);
    K.add(root, K.rbox(0.27, 0.03, 0.2, 0.008, mats.books[2], true, true), -7.85, 0.772, 1.92, -0.05);
    K.plant(root, { x: -10.7, z: 0.8, scale: 1.15, pot: 'ceramicDark', seed: 75 });
    // right lounge
    K.armchair(root, ctx.opt({ x: 8.6, z: 1.35, ry: 1.05, w: 0.82, fabric: 'leatherCognac', wood: 'walnut', legs: 'brass', pillow: 'fabricCamel', pillowSide: -1 }));
    K.sideTable(root, { x: 9.62, z: 1.5, r: 0.25, h: 0.47, top: 'marbleDark', frame: 'brass', decor: true });
    K.armchair(root, ctx.opt({ x: 10.65, z: 0.4, ry: -2.1, w: 0.82, fabric: 'leatherCharcoal', wood: 'walnut', legs: 'brass', pillow: 'fabricRust', pillowSide: 1 }));
    K.floorLamp(root, ctx.opt({ x: 10.5, z: -1.3, h: 1.72, meta: 'brass', shade: 0xf3e2c4, light: true, lights: ctx.lights, intensity: 14, distance: 7 }));
    K.plant(root, { x: 7.55, z: -4.9, scale: 1.25, pot: 'ceramicWhite', seed: 76 });
    addTalkers(ctx, 2.05, 0.3, 0.85, 0.35, { suitA: 0, suitB: 2 });
    addWalker(ctx, focusPath, { suit: 1 });
  },
  pod(ctx, root) {
    const K = ctx.K, mats = ctx.mats;
    heroWall(ctx, root, { x: 0, z: -1.38, y: 2.38, w: 3.25, h: 1.72, back: 'walnut', success: 'Finance views advanced.' });
    const d = { x: -0.95, z: -0.38, ry: 0.02, w: 1.5, d: 0.62, h: 0.75 };
    K.desk(root, ctx.opt(Object.assign({}, d, { top: 'walnut', body: 'walnut', monitors: 2, monitorSpecs: [ctx.spec(), ctx.secondarySpec()], lamp: true, drawerSide: 1, mug: false })));
    workerAtDesk(ctx, d, { suit: 0, gap: 0.42 });
    addSafe(ctx, root, { x: 1.48, z: -0.88, ry: -0.2, scale: 0.68, col: false });
    K.plant(root, { x: 1.62, z: 0.64, scale: 0.55, pot: 'ceramicDark', seed: 72 });
  }
};

/* =========================================================
   BUILDER: HR & TALENT
   ========================================================= */
const hr = {
  focus(ctx, root) {
    const K = ctx.K, mats = ctx.mats, C = rugColors(ctx.identity);
    K.rug(root, ctx.opt({ x: 0, z: -0.3, w: 8.6, d: 5.4, colors: ['#d3c8b7', '#5d6a5d', ctx.accent], style: 'organic', seed: 81 }));
    heroWall(ctx, root, { x: -2.0, z: -6.78, y: 3.15, w: 6.0, h: 2.95, freestanding: true, back: 'oakLight', success: 'Talent wall advanced — candidate pipeline and team pulse updated.' });
    sideWall(ctx, root, { x: 3.25, z: -6.45, y: 2.66, w: 2.1, h: 1.68, ry: -0.24, freestanding: true, back: 'oakLight', spec: { kind: 'wellbeing', title: 'Wellbeing Studio', subtitle: 'TEAM PULSE' } });
    ctx.light(root, new THREE.Color(ctx.accent).getHex(), 11, 10, -1.8, 3.2, -4.0);
    // living moss wall, right-back
    K.add(root, K.rbox(3.36, 3.56, 0.09, 0.03, mats.graphite, false, true, 2), 8.35, 3.05, -6.84);
    const mossPanel = K.add(root, new THREE.Mesh(new THREE.BoxGeometry(3.16, 3.36, 0.05), mats.moss), 8.35, 3.05, -6.78);
    mossPanel.castShadow = false; mossPanel.receiveShadow = true;
    for (const y of [1.34, 4.76]) { const led = K.add(root, K.box(3.25, 0.035, 0.03, K.glowMat(ctx.accent, 0.9), false, false), 8.35, y, -6.74); led.castShadow = false; }
    ctx.ctx.col(8.35, -6.6, 1.65, 0.2, 0);
    K.plant(root, { x: 9.95, z: -5.55, scale: 1.2, pot: 'terracotta', seed: 84 });
    // recruitment desk
    const dA = { x: -8.4, z: -4.2, ry: 0.07, w: 1.75, d: 0.78, h: 0.75 };
    K.desk(root, ctx.opt(Object.assign({}, dA, { top: 'oakLight', body: 'oakLight', base: 'walnut', legs: 'wood', monitors: 2, monitorSpecs: [ctx.spec({ title: 'Talent Desk', subtitle: 'CANDIDATE PIPELINE' }), ctx.spec({ kind: 'people', title: 'Interviews', subtitle: 'TODAY · 6' })], lamp: true, drawerSide: 1 })));
    workerAtDesk(ctx, dA, { suit: 1 });
    K.plant(root, { x: -10.5, z: -2.0, scale: 1.25, pot: 'ceramicWhite', seed: 85 });
    // team development round table, left-center
    K.meetingTable(root, ctx.opt({ x: -1.5, z: -1.65, w: 2.55, d: 2.55, h: 0.75, round: true, top: 'oakLight', base: 'walnut', frame: 'brass', chairs: 4, chairMaterial: 'leatherTan', chairLegs: 'walnut', settings: true, centerpiece: true }));
    K.pendantLights(root, ctx.opt({ x: -1.5, z: -1.65, y: 3.62, count: 3, spread: [0.8, 0.2], style: 'globes', light: true, intensity: 19, distance: 8.5, color: 0xffd3a6 }));
    // interview lounge, right
    K.rug(root, ctx.opt({ x: 6.05, z: -1.25, w: 3.5, d: 2.85, colors: ['#d9cdbd', '#7a6d60', ctx.accent], style: 'bands', seed: 83 }));
    K.armchair(root, ctx.opt({ x: 4.65, z: -1.65, ry: PI / 2, w: 0.83, fabric: 'fabricCream', wood: 'oakLight', legs: 'brass', pillow: 'fabricSage', pillowSide: 1 }));
    K.armchair(root, ctx.opt({ x: 7.45, z: -1.65, ry: -PI / 2, w: 0.83, fabric: 'fabricOat', wood: 'oakLight', legs: 'brass', pillow: 'fabricRust', pillowSide: -1 }));
    K.coffeeTable(root, ctx.opt({ x: 6.05, z: -1.65, w: 0.95, d: 0.95, h: 0.4, round: true, top: 'marbleLight', frame: 'brass', decor: true }));
    K.floorLamp(root, ctx.opt({ x: 8.45, z: -0.85, h: 1.72, meta: 'brass', shade: 0xf3e5d2, light: true, lights: ctx.lights, intensity: 14, distance: 7 }));
    K.sideTable(root, { x: 8.45, z: -2.55, r: 0.24, h: 0.48, top: 'marbleLight', frame: 'brass', decor: false });
    K.plant(root, { x: 8.65, z: 0.35, scale: 1.15, pot: 'ceramicSand', seed: 86 });
    // front
    K.credenza(root, ctx.opt({ x: -8.35, z: 1.85, ry: 0.1, w: 2.35, top: 'marbleLight', body: 'oakLight', legs: 'brass', seed: 8, vase: 'ceramicSand', largeDecor: true }));
    K.whiteboard(root, ctx.opt({ x: 5.6, z: 1.3, ry: -0.3, w: 1.85, h: 1.15, y: 1.58, style: 'ideas', title: 'TEAM DEVELOPMENT', accent: ctx.accent, frame: 'brass', seed: 10 }));
    K.plant(root, { x: 10.6, z: 1.0, scale: 1.25, pot: 'ceramicWhite', seed: 87 });
    addTalkers(ctx, 5.25, -0.55, 6.85, -0.55, { suitA: 1, suitB: 2, heightA: 1.74, heightB: 1.8 });
    addWalker(ctx, focusPath, { suit: 0 });
  },
  pod(ctx, root) {
    const K = ctx.K, mats = ctx.mats;
    heroWall(ctx, root, { x: 0, z: -1.38, y: 2.38, w: 3.25, h: 1.72, back: 'oakLight', success: 'People views advanced.' });
    const d = { x: -0.92, z: -0.38, ry: 0.02, w: 1.5, d: 0.6, h: 0.74 };
    K.desk(root, ctx.opt(Object.assign({}, d, { top: 'oakLight', body: 'oakLight', base: 'walnut', legs: 'wood', monitors: 1, monitorSpec: ctx.spec({ title: 'Talent Desk', subtitle: 'PEOPLE & TALENT' }), lamp: false, drawerSide: -1, mug: false })));
    workerAtDesk(ctx, d, { suit: 1, gap: 0.42 });
    K.armchair(root, ctx.opt({ x: 1.32, z: -0.2, ry: 1.15, w: 0.78, fabric: 'fabricCream', wood: 'oakLight', legs: 'brass', pillow: 'fabricBlush', pillowSide: -1 }));
    K.sideTable(root, { x: 1.4, z: 0.6, r: 0.21, h: 0.45, top: 'marbleLight', frame: 'brass', decor: true });
    K.plant(root, { x: -1.86, z: 0.94, scale: 0.56, pot: 'ceramicSand', seed: 82 });
  }
};

/* =========================================================
   BUILDER: MEETING & CONFERENCE
   ========================================================= */
const meeting = {
  focus(ctx, root) {
    const K = ctx.K, mats = ctx.mats, C = rugColors(ctx.identity);
    K.rug(root, ctx.opt({ x: 0, z: -0.9, w: 8.3, d: 5.2, colors: C, style: 'bands', seed: 91 }));
    heroWall(ctx, root, { x: 0, z: -6.82, y: 3.22, w: 5.25, h: 2.96, freestanding: true, back: 'walnut', success: 'Conference wall advanced — agenda item 2 and active speaker updated.' });
    // walnut pilasters either side of the video wall
    slatPanel(ctx, root, { x0: -4.25, x1: -3.05, z: -6.85, y0: 0.55, y1: 5.3, step: 0.15, mat: 'walnut' });
    slatPanel(ctx, root, { x0: 3.05, x1: 4.25, z: -6.85, y0: 0.55, y1: 5.3, step: 0.15, mat: 'walnut' });
    for (const sx of [-1, 1]) { const strip = K.add(root, K.box(0.035, 4.4, 0.04, K.glowMat(ctx.accent, 0.85), false, false), sx * 2.98, 2.9, -6.71); strip.castShadow = false; }
    ctx.ctx.col(0, -6.6, 3.4, 0.22, 0);
    ctx.ctx.col(-3.65, -6.7, 0.6, 0.16, 0); ctx.ctx.col(3.65, -6.7, 0.6, 0.16, 0);
    ctx.light(root, new THREE.Color(ctx.accent).getHex(), 10, 10, 0, 3.0, -4.2);
    // boardroom table
    K.meetingTable(root, ctx.opt({ x: 0, z: -1.25, ry: 0, w: 5.2, d: 1.75, h: 0.76, top: 'walnut', base: 'blackMetal', chairs: 8, chairMaterial: 'leatherBlack', chairLegs: 'walnut', settings: true, centerpiece: true }));
    K.pendantLights(root, ctx.opt({ x: 0, z: -1.25, y: 3.78, style: 'linear', length: 4.3, body: 'blackMetal', light: true, intensity: 24, distance: 10, color: 0xffd3a4 }));
    K.pendantLights(root, ctx.opt({ x: 0, z: -5.15, y: 4.3, style: 'linear', length: 2.3, body: 'blackMetal', light: false }));
    // water / coffee credenza, left
    K.credenza(root, ctx.opt({ x: -8.45, z: -4.0, ry: 0.08, w: 2.35, top: 'marbleDark', body: 'walnutDark', legs: 'brass', decor: false }));
    K.decanterSet(root, { x: -8.7, y: 0.722, z: -4.0, ry: 0.15 });
    K.coffeeStation(root, { x: -7.8, y: 0.722, z: -4.02, ry: 0.1 });
    K.plant(root, { x: -10.6, z: -5.4, scale: 1.15, pot: 'ceramicDark', seed: 94 });
    // producer desk, right-back
    const dP = { x: 7.2, z: -4.55, ry: -0.12, w: 1.25, d: 0.55, h: 0.86 };
    K.desk(root, ctx.opt(Object.assign({}, dP, { top: 'blackLacquer', body: 'blackLacquer', base: 'blackMetal', monitors: 'laptop', monitorSpec: ctx.spec({ title: 'Producer Console', subtitle: 'MEETING CONTROL' }), drawers: false, modesty: false, accessories: false, mug: false, notebook: false, pad: false, lamp: false })));
    workerAtDesk(ctx, dP, { suit: 3, gap: 0.42 });
    K.plant(root, { x: 8.4, z: -5.65, scale: 1.3, pot: 'ceramicWhite', seed: 95 });
    // right lounge
    K.armchair(root, ctx.opt({ x: 8.65, z: -2.0, ry: -1.1, w: 0.82, fabric: 'leatherCharcoal', wood: 'walnutDark', legs: 'brass', pillow: 'fabricCream', pillowSide: -1 }));
    K.sideTable(root, { x: 9.65, z: -1.85, r: 0.25, h: 0.47, top: 'marbleDark', frame: 'brass', decor: true });
    K.floorLamp(root, ctx.opt({ x: 10.1, z: -3.4, h: 1.72, meta: 'brass', shade: 0xf1dfc2, light: true, lights: ctx.lights, intensity: 14, distance: 7 }));
    // front-left lounge
    K.armchair(root, ctx.opt({ x: -8.55, z: 1.7, ry: 0.95, w: 0.82, fabric: 'leatherCognac', wood: 'walnutDark', legs: 'brass', pillow: 'fabricCamel', pillowSide: 1 }));
    K.sideTable(root, { x: -7.45, z: 1.8, r: 0.24, h: 0.46, top: 'marbleDark', frame: 'brass', decor: true });
    K.plant(root, { x: -10.65, z: 0.6, scale: 1.25, pot: 'ceramicWhite', seed: 96 });
    // people: presenter, listener, producer, walker
    addWorker(ctx, -1.45, -5.05, PI, { role: 'presenter', activity: 'present', suit: 0 });
    addWorker(ctx, 0.15, -4.75, face(0.15, -4.75, -1.45, -5.05), { role: 'listener', activity: 'listen', suit: 2, height: 1.82 });
    addWalker(ctx, focusPath, { suit: 1 });
  },
  pod(ctx, root) {
    const K = ctx.K;
    // No rug in the overview: ten pods abreast put ten pale 3.6 x 2.4 m rugs in
    // one continuous field, which reads as a white band across the whole floor.
    // The focused layouts keep their rug; the overview uses the architecture floor.
    heroWall(ctx, root, { x: 0, z: -1.38, y: 2.34, w: 3.25, h: 1.66, back: 'walnut', success: 'Conference views advanced.' });
    K.meetingTable(root, ctx.opt({ x: 0, z: -0.25, ry: 0, w: 2.5, d: 0.8, h: 0.74, top: 'walnut', base: 'blackMetal', chairs: 4, oneSide: true, chairMaterial: 'leatherCharcoal', chairLegs: 'walnut', settings: true, centerpiece: true }));
    addWorker(ctx, 0.25, -0.99, PI, { role: 'presenter', activity: 'present', suit: 0, height: 1.8 });
    K.plant(root, { x: 1.78, z: 0.2, scale: 0.45, height: 1.5, pot: 'ceramicWhite', seed: 92 });
  }
};

/* =========================================================
   BUILDER: CEO & FOUNDER OFFICE
   ========================================================= */
const ceo = {
  focus(ctx, root) {
    const K = ctx.K, mats = ctx.mats, C = rugColors(ctx.identity);
    K.rug(root, ctx.opt({ x: -1.6, z: -0.6, w: 6.8, d: 5.0, colors: C, style: 'bands', seed: 101 }));
    K.rug(root, ctx.opt({ x: 6.95, z: -1.3, w: 4.3, d: 3.3, colors: ['#cdbfa9', '#4a443c', '#a68552'], style: 'organic', seed: 103 }));
    heroWall(ctx, root, { x: -1.6, z: -6.8, y: 3.25, w: 5.7, h: 3.08, freestanding: true, back: 'walnutDark', success: 'Executive wall advanced — company overview, board pack and watchlist updated.' });
    slatPanel(ctx, root, { x0: -6.25, x1: -4.8, z: -6.86, y0: 0.5, y1: 5.4, step: 0.15, mat: 'walnut' });
    slatPanel(ctx, root, { x0: 1.6, x1: 3.05, z: -6.86, y0: 0.5, y1: 5.4, step: 0.15, mat: 'walnut' });
    ctx.ctx.col(-1.6, -6.6, 3.0, 0.22, 0); ctx.ctx.col(-5.5, -6.7, 0.8, 0.16, 0); ctx.ctx.col(2.3, -6.7, 0.8, 0.16, 0);
    ctx.light(root, new THREE.Color(ctx.accent).getHex(), 12, 11, -1.6, 3.2, -4.2);
    // executive desk (founder faces the room)
    const d = { x: -5.9, z: -2.65, ry: PI - 0.16, w: 2.4, d: 1.0, h: 0.77 };
    K.desk(root, ctx.opt(Object.assign({}, d, { top: 'walnut', body: 'walnut', base: 'walnut', legs: 'wood', modesty: 'wood', monitors: 2, monitorSpecs: [ctx.spec({ title: 'Founder Console', subtitle: 'EXECUTIVE OVERVIEW' }), ctx.spec({ kind: 'finance', title: 'Company Pulse', subtitle: 'REAL-TIME KPIs' })], lamp: true, drawerSide: 1, pad: true, notebook: true })));
    workerAtDesk(ctx, d, { suit: 0, gap: 0.44 });
    // Founder's high-back office chair (executive) and a visitor's task chair
    // (office), beside a guest conference chair: one seat of every kind.
    K.officeChair(root, ctx.opt({ x: -6.65, z: -1.38, ry: PI + 0.08, high: true, base: 'brass', material: 'leatherCognac', legs: 'walnut' }));
    K.officeChair(root, ctx.opt({ x: -5.1, z: -1.28, ry: PI - 0.12, base: 'steel', material: 'leatherCognac', legs: 'walnut' }));
    K.conferenceChair(root, ctx.opt({ x: -7.55, z: -1.2, ry: PI + 0.16, material: 'leatherCognac', legs: 'walnut', col: false }));
    K.floorLamp(root, ctx.opt({ x: -8.45, z: -4.1, h: 1.78, meta: 'brass', shade: 0xf2e3cb, light: true, lights: ctx.lights, intensity: 16, distance: 7.5 }));
    // library shelf, left wall
    K.shelf(root, ctx.opt({ x: -11.35, z: -2.0, ry: PI / 2, w: 2.55, h: 2.45, d: 0.4, shelves: 5, material: 'walnutDark', seed: 11 }));
    K.globe(root, { x: -11.2, y: 2.47, z: -2.6, ry: 0.2 });
    K.award(root, { x: -11.25, y: 1.35, z: -1.4, ry: 0.5 });
    K.award(root, { x: -11.22, y: 1.36, z: -3.2, ry: -0.3 });
    K.plant(root, { x: -10.4, z: -0.3, scale: 1.15, pot: 'ceramicDark', seed: 104 });
    // private lounge, right
    K.sofa(root, ctx.opt({ x: 7.1, z: -3.3, ry: -0.22, seats: 3, width: 2.45, fabric: 'fabricBlue', wood: 'walnutDark', pillows: ['fabricCream', 'leatherCognac'] }));
    K.coffeeTable(root, ctx.opt({ x: 6.65, z: -1.35, w: 1.3, d: 0.78, h: 0.42, top: 'marbleDark', frame: 'brass', shelf: 'walnutDark', decor: true, bowl: 'ceramicWhite' }));
    K.armchair(root, ctx.opt({ x: 8.75, z: -0.75, ry: -1.75, w: 0.84, fabric: 'leatherTan', wood: 'walnutDark', legs: 'brass', pillow: 'fabricBlue', pillowSide: 1 }));
    K.armchair(root, ctx.opt({ x: 4.85, z: -0.3, ry: 2.25, w: 0.84, fabric: 'fabricCream', wood: 'walnutDark', legs: 'brass', pillow: 'fabricRust', pillowSide: -1 }));
    K.sideTable(root, { x: 9.0, z: -4.3, r: 0.26, h: 0.5, top: 'marbleDark', frame: 'brass', decor: true });
    K.floorLamp(root, ctx.opt({ x: 9.7, z: -2.85, h: 1.78, meta: 'brass', shade: 0xf1dfc4, light: true, lights: ctx.lights, intensity: 15, distance: 7.5 }));
    K.plant(root, { x: 10.35, z: 0.55, scale: 1.35, pot: 'ceramicDark', seed: 105 });
    // bar credenza, front-left
    K.credenza(root, ctx.opt({ x: -8.2, z: 1.95, ry: 0.08, w: 2.4, top: 'marbleDark', body: 'walnutDark', legs: 'brass', decor: false }));
    K.decanterSet(root, { x: -8.25, y: 0.722, z: 1.95, ry: 0.15 });
    K.plant(root, { x: -10.55, z: 1.0, scale: 1.2, pot: 'ceramicDark', seed: 106 });
    // art on easel
    K.tripodPlinth(root, { x: 9.95, z: 1.85, ry: -0.55, h: 1.86, art: 2, artW: 1.0, artH: 1.32 });
    ctx.ctx.col(9.95, 1.85, 0.4, 0.32, -0.55);
    // people
    addTalkers(ctx, 6.0, -0.55, 7.15, -0.38, { suitA: 1, suitB: 3 });
    addWalker(ctx, focusPath, { suit: 2 });
  },
  pod(ctx, root) {
    const K = ctx.K;
    heroWall(ctx, root, { x: 0, z: -1.38, y: 2.38, w: 3.15, h: 1.66, back: 'walnutDark', success: 'Executive views advanced.' });
    const d = { x: -0.95, z: -0.38, ry: 0.02, w: 1.5, d: 0.62, h: 0.75 };
    K.desk(root, ctx.opt(Object.assign({}, d, { top: 'walnut', body: 'walnut', modesty: 'wood', monitors: 1, monitorSpec: ctx.spec({ title: 'Founder Desk', subtitle: 'CEO OFFICE' }), lamp: true, drawerSide: 1, mug: false })));
    workerAtDesk(ctx, d, { suit: 0, gap: 0.42 });
    K.armchair(root, ctx.opt({ x: 1.32, z: -0.2, ry: 1.1, w: 0.76, fabric: 'leatherCognac', wood: 'walnutDark', legs: 'brass', pillow: 'fabricCream', pillowSide: -1 }));
    K.sideTable(root, { x: 1.4, z: 0.6, r: 0.21, h: 0.45, top: 'marbleDark', frame: 'brass', decor: false });
    const lamp = K.floorLamp(root, { x: 1.82, z: -1.06, h: 1.72, meta: 'brass', shade: 0xf1dfc4, light: false }); lamp.scale.setScalar(0.68);
    K.plant(root, { x: -1.86, z: 0.94, scale: 0.56, pot: 'ceramicDark', seed: 102 });
  }
};

const BUILDERS = { strategy, product, lab, marketing, sales, support, finance, hr, meeting, ceo };
const ORDER = ['strategy', 'product', 'lab', 'marketing', 'sales', 'support', 'finance', 'hr', 'meeting', 'ceo'];

/* =========================================================
   ALL-DEPARTMENTS OVERVIEW
   ========================================================= */
function getAnchors(n) {
  if (n >= 10) {
    return [
      { x: -8.1, z: -5.65 }, { x: -2.7, z: -5.65 }, { x: 2.7, z: -5.65 }, { x: 8.1, z: -5.65 },
      { x: -8.1, z: 0.8 }, { x: -2.7, z: 0.8 }, { x: 2.7, z: 0.8 }, { x: 8.1, z: 0.8 },
      { x: -6.4, z: 6.05 }, { x: 6.4, z: 6.05 }
    ];
  }
  if (n >= 6) {
    if (n > 6) return getAnchors(10).slice(0, n);
    return [
      { x: -5.5, z: -3.65 }, { x: 0, z: -3.65 }, { x: 5.5, z: -3.65 },
      { x: -5.5, z: 2.55 }, { x: 0, z: 2.55 }, { x: 5.5, z: 2.55 }
    ];
  }
  if (n === 5) return getAnchors(6).slice(0, 5);
  return [{ x: -3.55, z: -3.4 }, { x: 3.55, z: -3.4 }, { x: -3.55, z: 2.55 }, { x: 3.55, z: 2.55 }].slice(0, n);
}

function buildAll({ identity, mats, K, screenManager }) {
  const depts = identity.depts;
  // Startup World: each pod sits at the centre of its real room in the building
  // plan (src/startup/building.js), the same source of truth the QA room views
  // and focusStartupRoom() read. Other identities keep the overview grid.
  const grid = getAnchors(depts.length);
  const anchors = identity.id === 'startupworld'
    ? depts.map((d, i) => roomCenter(d.id) || grid[i])
    : grid;
  const root = new THREE.Group(); root.name = 'AllDepartments';
  const colliders = [], screens = [], lights = [], podChars = [], seats = [], workstations = [];
  // Startup World: open-front film-set shell (dropped ceilings, room dividers,
  // fascia signs and linear LEDs) built from the building plan before the pods.
  if (identity.id === 'startupworld') {
    buildStartupInterior({ root, mats, colliders, rooms: depts });
  }
  depts.forEach((dept, i) => {
    const a = anchors[i]; if (!a) return;
    const sub = makeCtx({ identity, dept, mode: 'pod', mats, K, screenManager });
    const pg = new THREE.Group(); pg.position.set(a.x, 0, a.z); pg.name = 'Pod_' + dept.id; root.add(pg);
    sub.root = pg;
    BUILDERS[dept.builder].pod(sub, pg);
    // Startup World: the pod's own desk goes to the room's lead profile and
    // its remaining employees stand beside it; no generic supporting cast.
    if (identity.id === 'startupworld') applyStartupWorldPodCast(sub, dept);
    sub.colliders.forEach(c => colliders.push({ x: c.x + a.x, z: c.z + a.z, hw: c.hw, hd: c.hd, ry: c.ry }));
    sub.seats.forEach(s => seats.push({ x: s.x + a.x, z: s.z + a.z, ry: s.ry, kind: s.kind, y: s.y, geometry: s.geometry || null }));
    sub.workstations.forEach(w => workstations.push(Object.assign({}, w, {
      x: w.x + a.x, z: w.z + a.z,
      keyboard: w.keyboard ? Object.fromEntries(Object.entries(w.keyboard).map(([k, p]) => [k, Object.assign({}, p, { x: p.x + a.x, z: p.z + a.z })])) : null,
      mouse: w.mouse ? Object.assign({}, w.mouse, { x: w.mouse.x + a.x, z: w.mouse.z + a.z }) : null,
      screen: w.screen ? Object.assign({}, w.screen, { x: w.screen.x + a.x, z: w.screen.z + a.z }) : null
    })));
    screens.push(...sub.screens); lights.push(...sub.lights);
    const cast = identity.id === 'startupworld' ? sub.characterSpecs.filter(cs => cs.worldRole) : sub.characterSpecs;
    cast.forEach(cs => podChars.push(Object.assign({}, cs, { x: cs.x + a.x, z: cs.z + a.z, seed: i * 10 + cs.seed })));
  });
  const n = depts.length;
  const aisleZ = 4.05;
  const plazaZ = 3.95;
  const talkX = 4.25;
  const characters = [];
  if (identity.id !== 'startupworld') {
    characters.push({ role: 'walker', x: -11.9, z: 7.5, ry: 0, activity: 'walk', path: [{ x: -11.9, z: 7.5 }, { x: -11.9, z: -7.8 }], speed: 1.12, suit: 1 + (ORDER.indexOf(depts[0].builder) % 3), height: 1.8, seed: 201 });
    characters.push({ role: 'talker', x: talkX, z: plazaZ, ry: face(talkX, plazaZ, talkX + 1.15, plazaZ), activity: 'talk', suit: 2, height: 1.77, seed: 202 });
    characters.push({ role: 'listener', x: talkX + 1.15, z: plazaZ, ry: face(talkX + 1.15, plazaZ, talkX, plazaZ), activity: 'listen', suit: 3, height: 1.83, seed: 203 });
    // Two people sit in the overview: the runtime reserves one free seat each
    // (anchor, facing and approach come from the registered chair, never a
    // random position) and they walk to it, sit, wait, stand and come back.
    if (seats.some(s => s.kind !== 'deskTask')) {
      for (let i = 0; i < 2; i++) {
        characters.push({ role: 'sitter', x: 0, z: aisleZ, ry: 0, activity: 'sit', suit: 3 + i, height: i ? 1.74 : 1.81, seed: 301 + i });
      }
    }
  }
  characters.push(...podChars);
  return { root, colliders, screens, lights, characters, seats, workstations, mode: 'all',
    spawn: identity.id === 'startupworld' ? { x: 0, z: 0.15 } : { x: 0, z: 2.75 }, anchorCount: depts.length };
}

function buildFocus({ identity, dept, mats, K, screenManager }) {
  const ctx = makeCtx({ identity, dept, mode: 'focus', mats, K, screenManager });
  const root = new THREE.Group(); root.name = 'Focus_' + dept.id;
  ctx.root = root;
  const builder = BUILDERS[dept.builder] || BUILDERS.strategy;
  builder.focus(ctx, root);
  // Startup World: attach the room's dedicated lead profiles to its own desks;
  // the room holds exactly those employees and no generic supporting cast.
  if (identity.id === 'startupworld') applyStartupWorldFocusCast(ctx, dept);
  // The founder office is laid out off-centre (desk left, lounge right); a slight
  // orbit offset keeps the desk and the executive wall inside the spawn framing.
  const view = dept.builder === 'ceo' ? { yaw: 0.32, pitch: 0.36, dist: 7.4 } : null;
  if (identity.id === 'startupworld') {
    const characters = ctx.characterSpecs.filter(s => s.worldRole);
    return { root, colliders: ctx.colliders, screens: ctx.screens, lights: ctx.lights, characters, seats: ctx.seats, workstations: ctx.workstations, mode: 'focus', spawn: { x: 0, z: 3.7 }, view };
  }
  const characters = ctx.characterSpecs.slice();
  // One person sits in a focused room when it has a chair to sit on (a desk
  // task chair belongs to its own worker); the runtime reserves that seat from
  // the registered seats with the chair's own anchor.
  const realSeat = ctx.seats.find(s => s.kind !== 'deskTask');
  if (realSeat) characters.push({ role: 'sitter', x: realSeat.x, z: realSeat.z, ry: realSeat.ry, activity: 'sit', suit: 2, height: 1.76, seed: 311 });
  return { root, colliders: ctx.colliders, screens: ctx.screens, lights: ctx.lights, characters, seats: ctx.seats, workstations: ctx.workstations, mode: 'focus', spawn: { x: 0, z: 3.7 }, view };
}

export function buildLayout({ identityId, deptId = 'all', mats, K, screenManager }) {
  const identity = IDENTITIES.find(i => i.id === identityId) || IDENTITIES[0];
  if (!deptId || deptId === 'all') return Object.assign(buildAll({ identity, mats, K, screenManager }), { identity, dept: null });
  const dept = getDept(identity, deptId);
  return Object.assign(buildFocus({ identity, dept, mats, K, screenManager }), { identity, dept });
}

export { BUILDERS, ORDER };
