import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

/* =========================================================
   AIGAMERIA CHARACTER ENGINE — physics core (Rapier 0.21.0)

   Every character, the player included, is a kinematic-position
   rigid body carrying one capsule collider and driven by Rapier's
   KinematicCharacterController. The controller is what slides,
   autosteps, snaps to the ground and stops a character at every
   static collider — the old hand-written box resolver is gone.
   ========================================================= */

export const PHYS = {
  fixedDt: 1 / 60,
  maxSubSteps: 12,
  gravity: -9.81,
  bounds: { minX: -13.45, maxX: 13.45, minZ: -8.45, maxZ: 8.52 },
  // The gap the character controller keeps between a capsule and the floor:
  // the capsule base rests this far above the ground, and the renderer lifts
  // the avatar by the same amount so the soles sit on the floor.
  groundOffset: 0.02,
  player: { radius: 0.3, height: 1.78, walkSpeed: 2.08, runSpeed: 3.45, accel: 11, decel: 16 },
  // Architecture columns inside the room (see src/architecture.js).
  columns: [[-13.6, -3.8], [-13.6, 3.8], [13.6, -3.8], [13.6, 3.8], [13.6, -8.4]]
};

export class PhysicsWorld {
  constructor() {
    this.ready = false;
    this.bounds = PHYS.bounds;
    this.statics = [];
    this.dynamics = [];
    this.actors = new Map();
    this.stepCount = 0;
  }

  async init() {
    if (this.ready) return;
    await RAPIER.init();
    this.world = new RAPIER.World({ x: 0, y: PHYS.gravity, z: 0 });
    this.world.timestep = PHYS.fixedDt;
    this.queryFlags = RAPIER.QueryFilterFlags.EXCLUDE_SENSORS;
    this.ready = true;
  }

  /* ---------------- static environment ---------------- */
  addStaticBox(x, y, z, hw, hh, hd, ry = 0, tag = '') {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry || 0);
    return this.addOrientedBox(x, y, z, hw, hh, hd, q, tag, ry || 0);
  }

  /* A collider tilted on any axis (validation probes for ramps and stairs).
     Not used by the room layouts; the collider lives in the same world. */
  addSlopedBox(x, y, z, hw, hh, hd, rx = 0, ry = 0, rz = 0) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0));
    return this.addOrientedBox(x, y, z, hw, hh, hd, q, 'probe', ry || 0, rx || 0, rz || 0);
  }

  addOrientedBox(x, y, z, hw, hh, hd, q, tag = '', ry = 0, rx = 0, rz = 0) {
    const desc = RAPIER.ColliderDesc.cuboid(hw, hh, hd)
      .setTranslation(x, y, z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setFriction(0.65)
      .setRestitution(0);
    const collider = this.world.createCollider(desc);
    const entry = { collider, x, y, z, hw, hh, hd, ry, rx, rz, tag };
    this.statics.push(entry);
    return entry;
  }

  buildEnvironment(colliders) {
    this.clearEnvironment();
    const b = PHYS.bounds;
    const wallH = 3.0, wallT = 0.5;
    // The floor slab: its top face is y = 0, the room's walkable surface.
    this.addStaticBox(0, -0.1, 0, 15, 0.1, 10, 0, 'floor');
    // The four boundary walls, faces exactly on the interior bounds.
    this.addStaticBox(b.minX - wallT / 2, wallH / 2, 0, wallT / 2, wallH / 2, 12, 0, 'wallW');
    this.addStaticBox(b.maxX + wallT / 2, wallH / 2, 0, wallT / 2, wallH / 2, 12, 0, 'wallE');
    this.addStaticBox(0, wallH / 2, b.minZ - wallT / 2, 15, wallH / 2, wallT / 2, 0, 'wallN');
    this.addStaticBox(0, wallH / 2, b.maxZ + wallT / 2, 15, wallH / 2, wallT / 2, 0, 'wallS');
    for (const [cx, cz] of PHYS.columns) this.addStaticBox(cx, 1.4, cz, 0.25, 1.4, 0.25, 0, 'column');
    for (const c of colliders) {
      this.addStaticBox(c.x, 1.05, c.z, c.hw, 1.05, c.hd, c.ry || 0, 'furniture');
    }
    return this.statics.length;
  }

  clearEnvironment() {
    for (const s of this.statics) this.world.removeCollider(s.collider, false);
    this.statics = [];
  }

  /* ---------------- dynamic objects ---------------- */
  addDynamicBox(x, z, hw, hh, hd, ry = 0, opts = {}) {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry || 0);
    // Moving obstacles are low-friction (a castered cart): sliding friction on
    // a plain box would stop it within centimetres.
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(x, hh, z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setLinearDamping(opts.damping ?? 0.35)
      .setAngularDamping(2.0);
    const body = this.world.createRigidBody(bodyDesc);
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(hw, hh, hd).setFriction(opts.friction ?? 0.06).setRestitution(0).setDensity(opts.density ?? 45), body);
    const entry = { body, collider, hw, hh, hd };
    this.dynamics.push(entry);
    return entry;
  }

  dynamicBoxPosition(entry) {
    const t = entry.body.translation();
    const r = entry.body.rotation();
    return { x: t.x, y: t.y - entry.hh, z: t.z, ry: 2 * Math.atan2(r.y, r.w) };
  }

  moveDynamicBox(entry, x, z, ry = 0) {
    entry.body.setTranslation({ x, y: entry.hh, z }, true);
    entry.body.setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), true);
    entry.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    entry.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  /* ---------------- characters ---------------- */
  addCharacter(id, opts) {
    const radius = opts.radius, height = opts.height;
    const halfHeight = Math.max(0.05, (height - 2 * radius) / 2);
    const bodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(opts.x, 0, opts.z);
    const body = this.world.createRigidBody(bodyDesc);
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.capsule(halfHeight, radius)
        .setTranslation(0, halfHeight + radius, 0)
        .setFriction(0.0)
        .setRestitution(0),
      body);
    const controller = this.world.createCharacterController(PHYS.groundOffset);
    controller.setUp({ x: 0, y: 1, z: 0 });
    controller.enableAutostep(0.32, 0.14, true);
    controller.enableSnapToGround(0.32);
    controller.setMaxSlopeClimbAngle(50 * Math.PI / 180);
    controller.setMinSlopeSlideAngle(38 * Math.PI / 180);
    controller.setApplyImpulsesToDynamicBodies(true);
    controller.setCharacterMass(75);
    controller.setSlideEnabled(true);
    const actor = {
      id, body, collider, controller, radius, height, halfHeight,
      grounded: true, collisions: 0, blockedX: 0, blockedZ: 0,
      x: opts.x, z: opts.z
    };
    this.actors.set(id, actor);
    return actor;
  }

  removeCharacter(actor) {
    if (!actor) return;
    if (this.actors.get(actor.id) === actor) this.actors.delete(actor.id);
    try { if (typeof this.world.removeCharacterController === 'function') this.world.removeCharacterController(actor.controller); } catch (e) { /* noop */ }
    this.world.removeRigidBody(actor.body);
  }

  teleportCharacter(actor, x, y, z) {
    actor.body.setTranslation({ x, y, z }, true);
    actor.body.setNextKinematicTranslation({ x, y, z });
    actor.x = x; actor.z = z;
  }

  /* Move one character by (dx, dy, dz) through the character controller.
     Returns the resolved world position and what the controller saw. */
  moveCharacter(actor, dx, dy, dz) {
    actor.controller.computeColliderMovement(actor.collider, { x: dx, y: dy, z: dz }, this.queryFlags);
    let mv = actor.controller.computedMovement();
    const wantH = Math.hypot(dx, dz);
    const gotH = Math.hypot(mv.x, mv.z);
    // A character resting on the floor can occasionally hit the controller's
    // ground skin at time-of-impact 0 and get its horizontal move swallowed.
    // When the only contact is the upward floor normal, retry the same step
    // without the gravity sweep so walking never stalls for a frame.
    if (wantH > 0.004 && gotH < wantH * 0.2 && actor.controller.numComputedCollisions() === 1) {
      const c = actor.controller.computedCollision(0);
      const n = c && c.normal1;
      if (n && n.y > 0.85) {
        actor.controller.computeColliderMovement(actor.collider, { x: dx, y: 0, z: dz }, this.queryFlags);
        const mv2 = actor.controller.computedMovement();
        if (Math.hypot(mv2.x, mv2.z) > gotH) mv = mv2;
      }
    }
    const t = actor.body.translation();
    const nx = t.x + mv.x, ny = t.y + mv.y, nz = t.z + mv.z;
    actor.body.setNextKinematicTranslation({ x: nx, y: ny, z: nz });
    actor.grounded = actor.controller.computedGrounded();
    actor.collisions = actor.controller.numComputedCollisions();
    actor.blockedX = Math.abs(mv.x - dx) > 0.0001 ? mv.x - dx : 0;
    actor.blockedZ = Math.abs(mv.z - dz) > 0.0001 ? mv.z - dz : 0;
    actor.x = nx; actor.z = nz;
    return { x: nx, y: ny, z: nz, moved: Math.hypot(mv.x, mv.z), collisions: actor.collisions, grounded: actor.grounded };
  }

  position(actor) {
    const t = actor.body.translation();
    return { x: t.x, y: t.y, z: t.z };
  }

  step() {
    this.world.step();
    this.stepCount++;
  }

  dispose() {
    this.clearEnvironment();
    for (const a of Array.from(this.actors.values())) this.removeCharacter(a);
    for (const d of this.dynamics) { try { this.world.removeRigidBody(d.body); } catch (e) { /* noop */ } }
    this.dynamics = [];
    try { this.world.free(); } catch (e) { /* noop */ }
    this.ready = false;
  }
}
