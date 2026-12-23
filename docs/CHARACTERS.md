# AIGAMERIA Character Engine — NPC & Player rebuild

> **Current cast (later commit):** the RPM avatar + procedural clips described
> in this document were replaced by the Microsoft Rocketbox Business cast
> (10 characters, 32 clips, FBX animations, seat-foot IK). See
> `docs/ANIMATION_ASSETS.md` (UPDATE section) and `docs/ACCEPTANCE_M04.md`
> for what runs now and the measured seats; the procedural path remains as
> the fallback.

Branch `feature/character-ai` · baseline `feature/realism-engine` (`ff8600b`) · the
repository's own default branch untouched. Mission 02 continues this architecture.

## 0. Mission 02 — completion & real-world validation (status: see §6)

Work done after the first CI run (`16fa0ca`, both jobs failed):

- **CI failures fixed**
  - one-shot clips (Sit / StandUp) are now timed by the locomotion controller
    itself (`oneShotTime`), so `simulate` / `settle` finish them; before, the
    mixer-only check left sitters in `sitDown` forever in a fast-forward.
  - seats are spaced `SEAT_SPACING = 0.78 m` apart and each is reserved by one
    sitter only (`reserveSeat`), so two sitters can no longer sit 0.41 m apart.
  - every teleport runs `_resolveOverlap`, nudging the moved capsule out of
    every other capsule (then back inside the room bounds); no overlap can be
    created by a teleport.
  - the wall test's threshold was a tight `-12.6`; the player stopped at an
    obstacle 1 m from the wall (`-12.44`). The test now asserts the player is
    inside the bounds, never past the wall's inner face, grounded, and moved.
- **Dynamic obstacles (TileCache)** — `generateTileCache` (tileSize 32 = 6.4 m
  tiles) replaces the solo NavMesh:
  - `NavEngine.addObstacle / moveObstacle / removeObstacle` drive
    `tileCache.addBoxObstacle` / `removeObstacle`, and `updateMesh(maxPasses)`
    runs `tileCache.update(navMesh)` for a bounded number of passes — only the
    tiles the obstacle touches are rebuilt, never the whole mesh per frame.
  - The obstacles are exported/imported with `exportTileCache` / `importTileCache`
    (the stored cache now contains the TileCache layers too).
  - `CharacterRuntime.addDynamicObstacle` makes the obstacle in both worlds: a
    Rapier dynamic body (low-friction castered cart: friction 0.06, damping 0.35)
    and a TileCache box obstacle, plus a visible box mesh. A driven obstacle
    (`setObstacleVelocity`) is re-commanded each fixed step; `placeObstacle`
    moves it directly. When an obstacle moves > 4 cm, its TileCache obstacle
    moves, the tiles are rebuilt (bounded), and every agent within 3.1 m asks
    for its path again (`_replanNear`) — Crowd steering is preserved.
  - Measured on the phone preview: obstacle moved 4.68 m in 4.2 s; 0 character
    overlaps, 0 penetrations; 84 tile passes; a path across its lane bends to
    4 points; 80 near-agent re-plans.
- **Universal seating** — every chair registers a seat with its kind:
  `officeChair` (office / executive via `high`), `conferenceChair`
  (`conference`), `armchair` (`armchair`), `sofa` (one seat per cushion,
  `sofa`), `meetingTable` (world-transformed seats for its chairs, `meeting`).
  `departments.js` collects them (focus layouts included). Each seat carries an
  anchor, facing (the chair's own facing), the NavMesh approach/exit point
  nearest the anchor, occupancy (`occupiedBy`) and reservation (`reservedBy`).
  Sitters are reserved seats by `reserveSeat` (nearest free, spaced ≥ 0.78 m);
  `seatKind(kind)` re-seats a sitter on a seat of a given kind for tests;
  `sitDown` refuses an occupied seat and steps aside. Sitting is always on the
  registered anchor (no random position).
- **Tests added** — `tests/e2e/dynamic.spec.js` (seat kinds + no double
  occupancy; every seating kind sat on / stood up; moving obstacle avoided &
  re-planned around with bounded tile rebuilds; two simultaneous moving
  obstacles), `tests/e2e/scenarios.spec.js` (the 8 required scenarios, with
  Playwright video recording and the Debug overlay visible), and the wall test
  threshold fix in `tests/e2e/layouts.spec.js`.

### Remaining limitations (Mission 02)

- The CI run for this push is the source of truth for PASS/FAIL; until it is
  green the status stays **PARTIAL**.
- TileCache rebuild cost is per moved step (≤ 3 passes); at 1.15 m/s that is
  about 2 passes per 0.1 s on the phone preview (84 passes in 4.2 s). No worker
  was added: `tileCache` and `Crowd` are WASM objects and are not structured
  cloneable across workers in this library; moving generation to a worker would
  need `createNavMeshData` in a worker and a main-thread TileCache rebuild,
  which was not measurable as a win at these tile sizes here.
- A dynamic obstacle is still also a Rapier body, so a character can push it
  slightly; it is driven (velocity re-commanded) so this only redirects it.
- NavMesh build remains on the main thread for the first visit per layout
  (22 ms on the phone preview) and is cached in localStorage afterwards.


## 1. Repositories used (exact versions, licenses)

| Library | Version | License | Role |
| --- | --- | --- | --- |
| [recast-navigation-js](https://github.com/isaac-mason/recast-navigation-js) — `@recast-navigation/core`, `@recast-navigation/generators`, `@recast-navigation/wasm` | **0.44.0** | MIT | NavMesh generation, pathfinding, crowd steering & separation (the whole navigation and avoidance system) |
| [rapier.js](https://github.com/dimforge/rapier.js) — `@dimforge/rapier3d-compat` | **0.21.0** | Apache-2.0 | Kinematic character bodies, capsule colliders, `KinematicCharacterController`, static environment colliders, dynamic objects |
| three.js (already in the project) | 0.164.1 | MIT | `AnimationMixer`, `AnimationAction`, `Skeleton`, GLB |
| Yuka | — | — | **Not needed**: Detour `Crowd` already provides steering, separation and avoidance; adding it would duplicate the crowd system |
| MeshWalk (`yomotsu/meshwalk`) | — | — | Reference only; its controller needs a physics of its own, while Rapier is already the physics core here |

All four libraries are loaded from jsDelivr through the import map in `index.html`. No
third-party models or asset packs were downloaded.

## 2. Final architecture

```
CharacterRuntime (src/character/runtime.js)
├── PhysicsWorld (src/character/physics.js, Rapier 0.21.0)
│     └── one KinematicCharacterController per character (player + NPC)
│         capsule collider · autostep · snap-to-ground · slope · impulses
│         static colliders: floor, 4 walls, 5 columns, every layout collider
│         dynamic bodies: opt-in (ONE_ROOM.addDynamicBox)
├── NavEngine (src/character/navigation.js, recast-navigation 0.44.0)
│     └── NavMesh generated from the real layout colliders (grid → greedy
│         rectangles → triangle soup → Recast → exportNavMesh), kept in
│         localStorage and imported on the next visit; NavMeshQuery + Crowd
├── LocomotionController (src/character/locomotion.js)
│     └── one AnimationMixer per character, keyframed skeletal clips,
│         Walk/Run cadence tied to the actual speed
├── StateMachine + role behaviours (runtime.js)
│     ├── worker  : commute → atStation (workstation anchor) → replan
│     ├── presenter: commute → atStation (stage)
│     ├── talker / listener: approach → converse (facing the partner)
│     ├── walker  : patrol ↔ pause (reverses at the route ends)
│     └── sitter  : toSeat → sitDown → seated → standUp → stepAside → pause
└── Recovery (stuck detection, recorded & shown in the debug overlay)
```

**Player and NPC share one movement core.** Both are Rapier kinematic capsules
moved through `computeColliderMovement`; only the desired velocity differs
(keyboard/joystick for the player, a Detour crowd agent for everyone else). The
old hand-written AABB resolver (`resolveCollisions`) and the old
`characters.js` movement code were deleted.

**Collision**
- Character↔character: each capsule is a collider in the Rapier world, so every
  character controller stops, slides and autosteps against the others.
- Character↔environment: floor, walls, columns and every furniture collider.
- Player: capsule, ground detection (`computedGrounded`), slide, autostep, no
  floor/wall penetration; movement stays within the room bounds.
- Dynamic objects: `ONE_ROOM.addDynamicBox(x, z, hw, hh, hd, ry)` creates a
  Rapier dynamic body; character controllers push it via
  `setApplyImpulsesToDynamicBodies` and never pass through it.
- The overview's pod rugs no longer block anyone; the walkable layout is derived
  from the layout colliders themselves.

**Navigation**
- NavMesh per layout: `rasterizeFloor` (0.25 m cells, every collider footprint
  removed) → `walkableRectangles` (greedy maximal rectangles) →
  `rectanglesToTriangles` (up-facing winding) → `generateSoloNavMesh`
  (cs 0.2, ch 0.1, walkableRadius 2, walkableHeight 19, walkableClimb 3,
  slope 50°).
- Exported with `exportNavMesh` and stored base64 in `localStorage` keyed by
  version + identity + department + a hash of the colliders; the second visit
  imports with `importNavMesh` (`cached: true`, 0 ms build).
- `NavMeshQuery`: `findClosestPoint`, `findRandomPointAroundCircle`,
  `computePath`; `Crowd`: one agent per NPC, `requestMoveTarget`, `maxSpeed`,
  separation weight.

**Behaviours** are role state machines. Workers walk to their workstation,
turn to it and type; presenters take the stage; talkers/listeners walk in,
turn to each other and converse; walkers patrol their route and pause at its
ends; sitters walk to a registered chair, sit down (Sit clip), wait, stand up
(StandUp clip) and step back out. Every NPC starts a few metres from its
place and walks in.

**Animation** — `characters.js` now only supplies the avatar, the outfit palette
and the keyframed skeletal clips (Idle, Walk, Run, Type, Talk, Listen, Present,
Sit, StandUp). The clips are quaternion tracks on the avatar's own skeleton.
`LocomotionController` cross-fades actions and sets Walk/Run time-scaled by the
actual ground speed (clamped to 0.5–1.35× / 0.65–1.45×), so stride and motion
agree; turns are turned at a limited rate, one-shots (Sit, StandUp) clamp on
their last frame.

**Stuck detection and recovery** — a character with a goal that makes no
progress (12 mm) for 1.6 s is recorded, stopped, re-planned onto another
reachable point near its goal, and on a third failure recovered to the nearest
NavMesh point. Every recovery is kept in `runtime.recoveries` and shown in the
debug overlay. No hidden teleports.

**LOD / performance** — the crowd and Rapier run at a fixed 1/60 s timestep
with a 5-substep accumulator and interpolated animation each frame. NPC AI runs
at 1/2 rate beyond 8 m and 1/3 rate beyond 15 m from the player. Shadow casting
follows the quality profile. Static colliders and character bodies are shared
objects, no per-frame allocations, and node modules are not re-created.

**Debug overlay** — the **Debug** button in the top bar (or
`ONE_ROOM.toggleDebug()`): 2D canvas over the WebGL frame that draws every
furniture/column collider (red), the walkable NavMesh rectangles after agent
erosion (green), each character's Detour path corners, its goal marker, its
capsule ring and facing line (red ring when colliding), labels, and a stats
panel. It is off by default and does not run for normal visits.

## 3. Files created or changed

New: `src/character/physics.js`, `src/character/navigation.js`,
`src/character/locomotion.js`, `src/character/runtime.js`,
`tests/e2e/helpers.js`, `tests/e2e/layouts.spec.js`, `tests/e2e/engine.spec.js`,
`tests/pipeline/navmesh.pipeline.spec.js`, `tools/serve.mjs`, `package.json`,
`playwright.config.js`, `.github/workflows/ci.yml`, `docs/CHARACTERS.md`.
Changed: `src/characters.js` (now model/clip/palette provider with Sit and
StandUp clips; movement API removed), `src/main.js` (runtime wiring, player
control, debug overlay, API), `src/departments.js` (seats registry, sitter
specs), `src/furniture.js` (armchair/sofa register seats), `index.html`
(import map entries, debug button, debug canvas), `styles.css`, `README.md`.

## 4. How to verify

- `npm run test:pipeline` — NavMesh build/store/validate for all 34 layouts
  (`tests/pipeline/navmesh.pipeline.spec.js`).
- `npm run test:e2e` — the 34-layout sweep and the collision, navigation,
  behaviour and animation scenarios (`tests/e2e/*.spec.js`).
- In the browser: `tests/selftest.html` (20 pure-logic checks), the **Debug**
  button, `ONE_ROOM.snapshot`, `ONE_ROOM.simulate(seconds, {input})`,
  `ONE_ROOM.restage()`, `ONE_ROOM.settle(seconds)`.

## 5. Final report (this session)

1. **Repositories**: recast-navigation 0.44.0 (MIT), Rapier 3D compat 0.21.0
   (Apache-2.0), three.js 0.164.1 (MIT). Yuka not used (Detour Crowd covers
   steering/avoidance); MeshWalk reference only.
2. **Architecture**: see §2 — one physics core, one navigation system, one
   animation controller, role state machines for all 15 NPCs and the player.
3. **Files**: see §3.
4. **NPCs actually exercised**: 15 NPCs + the player in `startup/all` (LOW: 13
   NPCs); all 34 layouts swept with `restage` + `simulate(5)` (measured on the
   phone preview as well: `simulate(8)` → 0 errors, 0 penetrations, 0
   out-of-bounds, 0 interaction faults, min NPC spacing 0.60 m, min player
   spacing 1.66 m, 6 recoveries logged).
5. **Layouts**: **the browser-run sweep on this phone before CI**: 34/34 build
   with zero runtime errors and a valid NavMesh (LOW `simulate` sample above);
   **CI pass/fail table (PASS/FAIL per layout) is produced by the workflow**
   (`.github/workflows/ci.yml`) — see the CI run link below. Results on CI are
   pending the first run; until it is green the status is **PARTIAL**.
6. **Collision**: 0 interpenetrations in the measured runs (min centre spacing
   0.60 m against 0.58 m of capsule radii); 0 character centres inside furniture
   footprints; 0 out-of-bounds; the player stops/slides at the wall and at NPCs.
7. **Navigation**: NavMesh valid for every layout, builds in ~31 ms on the
   phone (12 KB stored), imported from storage on revisit; every workplace
   reachable from the spawn; blocked-route recovery replans (see
   `tests/e2e/engine.spec.js`).
8. **Animation**: Walk/Run cadence tied to actual speed; Sit/StandUp one-shots;
   sitters play Sit, clamp, then StandUp.
9. **Performance**: the engine adds ~0.5 s to load on the phone (engine mark
   6996 ms vs characters 6941 ms in the LOW run); no measurable frame cost at
   LOW beyond the existing budget; CI numbers (Chromium software WebGL) are in
   the workflow log — they are not a GPU measurement.
10. **CI & PR**: see the PR and its checks for this branch.
11. **Evidence**: screenshots in `/scratchpad/screenshots/` (the debug overlay
    can be enabled for any frame with the Debug button); no video was captured
    this session — the scenario tests are the automated evidence.
12. **Remaining problems**:
    - CI (`tests/**`) has not produced a green run yet; the pipeline and e2e
      specs are written but unexecuted until the workflow runs.
    - Dynamic obstacles are supported in Rapier, but the NavMesh is rebuilt
      from the layout colliders, not from a TileCache, so moving a dynamic box
      does not automatically re-path the crowd (the character controller still
      stops at it, and recovery replans around it).
    - NavMesh is built on the main thread (cached after the first visit); a Web
      Worker build was not added.
    - The overview seat filter only registers armchairs/sofas; `officeChair`
      and `conferenceChair` are not seats yet.
    - No walking on stairs (the room is a single floor).
    - Only one layout's screenshots were re-captured this session; the full
      34-layout screenshot set is still the earlier realism pass.



## Mission 03 — natural locomotion, NPC intelligence and animation transitions

Built on the same architecture (Rapier physics + Recast TileCache + Three.js
AnimationMixer); nothing was replaced or duplicated.

- **Animation set** (`src/characters.js`): Idle, Walk, Run, **Turn**,
  **StartWalk**, **StopWalk**, **Sit** (fades in over 0.9 s), **SitIdle**,
  **StandUp** (fades out over 0.9 s), Type, Talk, Listen, Present,
  **Interact** — all authored as quaternion tracks on the avatar's skeleton.
  `LocomotionController` treats Sit/StandUp/StartWalk/StopWalk/Interact as timed
  one-shots and the rest as loops, with cross-fades.
- **Natural locomotion** (`src/character/runtime.js`): the player accelerates and
  decelerates through an exponential ramp, plays StartWalk out of idle and
  StopWalk into a stop, and turns in place with the Turn clip at a limited yaw
  rate. NPCs turn toward their wanted facing at a limited rate while held
  (4.2 rad/s) and while walking (6.5 rad/s); no sudden rotation.
- **NPC intelligence**: the role state machines now include `idle` (waiting),
  `patrol`, `walk` (commute/approach/toSeat/avoid), `atStation` (working),
  `observe` (scan the room, Turn clip, then Idle), `interact` (Interact clip at
  the desk), `turnToSeat`, `sitDown`, `seated` (SitIdle), `standUp`, `avoid`,
  `talk`/`converse`, `replan`. Workers cycle atStation → interact → observe →
  atStation; they never wander aimlessly.
- **Sitting is a move, not a teleport**: toSeat (walk to the NavMesh approach
  point) → turnToSeat (limited-rate turn to the chair's facing) → sitDown
  (eased glide of the capsule from the approach into the anchor over the Sit
  clip) → seated (SitIdle) → standUp (eased glide back out over StandUp) →
  avoid → idle. Measured in the phone preview: 0 errors, 0 penetrations, 0
  interaction faults, sitters in `seated/SitIdle`, workers in `atStation/Type`,
  walker `patrol/Walk`, talkers `converse/Talk`, cached NavMesh import (0 ms).
- **Mission 03 tests** — `tests/e2e/mission03.spec.js`: smooth acceleration /
  deceleration with StartWalk/StopWalk; turn in place with the Turn clip and a
  bounded yaw step; sitting without a teleport (max 50 ms step < 0.35 m, on the
  anchor, facing the chair, occupying the seat); behaviour coverage (cycling,
  observing, interacting); and a changed destination mid-walk. Each test records
  Playwright video with the Debug overlay visible.

Remaining limitations: the same as Mission 02 (CI is the source of truth; the
TileCache update is main-thread; a driven obstacle can be nudged; the worker,
office and sofa seats have not yet been seen in a green CI run).


## Mission 04 — character realism and behaviour rebuild (quality recovery)

Not a feature: the character engine was audited in a real browser and rebuilt
where it was wrong. Every number below was measured on the live preview
(`one-room-efek--preview.freemilk.app`) through `window.ONE_ROOM`, not inferred
from unit tests.

### Root cause analysis (what was actually wrong)

1. **The animation never played on the skeleton.** The clips were authored as
   `.bones[Name].quaternion` tracks and the mixer was created on the SkinnedMesh
   driver. Such a track does bind (PropertyBinding resolves `objectName: 'bones'`
   to `driver.skeleton.bones`), but it cannot be re-posed: `PropertyMixer.apply`
   only calls `binding.setValue` when the value changed since the last frame,
   and the earlier code turned bones with `rotateOnWorldAxis` *after* the mixer
   had written them. The mixer's change detection saw a constant clip and wrote
   nothing, so each frame's extra rotation was applied on top of the last one
   and accumulated (measured: a 0.072 rad leg tilt growing to 1.58 rad after
   ~22 frames; the seated sitter's knee ended up 0.26 m *above* the hips and the
   feet at y = 0.874 m, "legs straight out, sitting sideways").
2. **World-axis rotations were not world-axis.** `Object3D.rotateOnWorldAxis`
   premultiplies the bone's *local* quaternion and is only correct while the
   parents are unturned. The leg bones rest half a turn over under the hips
   (LeftUpLeg world rest quaternion ≈ 180° about +Z), so a "world X" turn on a
   shin was an X turn the other way: the shins folded upward whenever the
   thighs came forward. The arms had the same class of error, so `armsDown()`
   lifted the arms from the A-pose to horizontal instead of lowering them
   (measured: standing hands at y ≈ 1.2 m, 0.4 m above the desk).
3. **Nothing stood a body on the floor at its real position.** The physics
   capsule base is the body's own height and the character controller keeps it
   `groundOffset` (0.02 m) above the floor, while the avatar was drawn at
   y = 0; the seated pose used one fixed hip drop for every chair, so a sitter
   in the 0.625 m armchair sank 8.5 cm into the cushion.
4. **Desk workers never sat.** Every worker stood in front of a chairless desk
   and played a standing `Type` clip with the hands in the air at ~1.19 m.
5. **Seat approaches were not approaches.** `approach` was the NavMesh point
   nearest the chair anchor — for a chair on the NavMesh that is the chair
   itself, so "walk to the chair" was standing up inside it.
6. **Behaviour was named, not shown.** `atStation` was a standing worker in the
   Idle pose (the clip never ran, see 1); `seated` was a body with folded-up
   legs. The internal state and the visible activity disagreed.

### What changed

- `src/characters.js`
  - Pose authoring is now in true avatar-space axes: every joint rotation is
    conjugated into the bone's parent frame (`P⁻¹·R_axis·P`), so a rotation
    about X stays an X rotation under any turned parent. All clips were
    re-authored on that base: arms hang from the A-pose (0.52 rad), walk/run
    swing the legs with knee flexion in the swing phase and the soles kept
    level, `Type`/`SitType` put both hands over the keys with the fingers
    running out of step (Index/Middle/Ring/Pinky 1–2), Talk/Listen/Present/
    Interact/Turn/StartWalk/StopWalk are real poses rather than raised arms.
  - New `SitType` clip (seated working at the keyboard) and **seat-height clip
    variants** (`SitC`, `SitIdleC`, `StandUpC`, `SitTypeC`) that fold the
    thighs down for the 0.625 m armchair; the runtime picks the variant when
    it seats a character (the fold cannot be applied after the mixer, see 1).
  - `SEAT_POSE` exports the numbers the runtime needs (hip above seat 0.085 m,
    thigh 0.457 m, bag tilt 0.059 rad reference / 0.367 rad armchair).
- `src/character/locomotion.js` — `clip()` maps the logical seated clip name
  to the character's seat variant, so `anim.current` still reports `Sit`,
  `SitIdle`, `SitType`, `StandUp`.
- `src/character/physics.js` — `PHYS.groundOffset` (0.02) is the controller's
  offset and the amount the renderer lowers the avatar by.
- `src/character/runtime.js`
  - `_syncVisuals()` draws every avatar at the point physics resolved minus
    `groundOffset`, plus `seatLift` × the clip's own seated fold during
    Sit/StandUp (read from the action's time), so nothing floats or sinks.
  - Seat registry carries the seat surface height (`y`), the anchor at the
    cushion, and a real **approach point in front of the chair** on the
    NavMesh (`_approachPoint`: in front first, behind the backrest for a desk
    chair, sides last, snapped to the NavMesh edge, never invented).
  - `_seatSetup()` picks the seat clip variant and the lift for the chair.
  - **Desk workers sit**: `makeDeskWorkerBehavior` — commute to the task chair
    → turnToSeat → sitDown (glide + Sit) → `atStation` with `SitType` and the
    workstation anchor → `observe` (typing stops, `SitIdle`, look at the
    screen) → `atStation` again, and every third pause `standUp` → stepAside →
    wander (walks off 0.9–2.5 m on the NavMesh) → linger → back to the chair.
  - `snapshot()` exposes the layers the overlay and tests need: `capY` (physics
    capsule base), `renderY` (drawn root), `nav` (Detour agent), `pvx/pvz`
    (resolved velocity), `seatY`, `work` (workstation anchor).
- `src/furniture.js` / `src/departments.js` — every chair registers its seat
  surface height (0.495 office/executive/conference/meeting, 0.52 sofa,
  0.625 armchair) and the armchair anchors on its cushion; `workerAtDesk()`
  now builds the task chair at the worker's place, facing the desk, and the
  desk gap was tightened to 0.44 m so a seated worker's hands land on the desk.
- `src/main.js` — the Debug overlay draws every layer the mission asked for:
  physics capsule (blue), rendered root (pink cross), skeleton hips (green),
  foot/sole bones coloured by height (green on the floor, amber lifted),
  NavMesh agent (yellow), facing line, seat anchors with their facing and
  height (diamond + label), workstation anchor (white box), resolved velocity
  arrow, the current behaviour and animation in the label, and a text panel
  with the lowest foot bone height and capsule gap.
- `tests/e2e/engine.spec.js`, `tests/e2e/scenarios.spec.js`,
  `tests/e2e/mission03.spec.js` — the worker assertions now expect the seated
  working clip (`SitType`); nothing was removed or loosened.

### Measured evidence (browser, LOW profile, Startup / CEO & Founder Office)

Clip poses, model units (scale 1):

| clip | hips y | knee y | sole/toe y | hands |
|---|---|---|---|---|
| Idle | 1.019 | 0.567 | 0.037 | (0.228, 1.008) at the sides |
| Walk | 0.995 | 0.577 | 0.050 | swings ±0.32 rad |
| SitIdle (0.495 seat) | 0.579 | 0.533 | 0.002 | (0.166, 0.713) on the thighs |
| SitIdleC (0.625 seat) | 0.579 | 0.398 | −0.133 (lift +0.156) | (0.166, 0.713) |
| SitType | 0.579 | 0.533 | 0.002 | (0.118, 0.827, 0.359) over the keys |

Runtime, CEO office after `settle(8)`:

| character | state / clip | hips y | ankle y | toe y | seat |
|---|---|---|---|---|---|
| desk worker | `atStation` / `SitType` | 0.576 | 0.113 | 0.027 | office 0.495 |
| sitter | `seated` / `SitIdle` | 0.569 | 0.112 | 0.027 | executive 0.495 |

- The desk worker's hip is 0.081 m above its 0.495 m seat (0.085 × scale) and
  its soles are 2.7 cm above the floor at the toe *bone* (the mesh sole is at
  y ≈ 0). The sitter's sitting surface is the same. The armchair variant was
  authored and measured in the clip (the thighs slope 0.367 rad so a 1.76 m
  sitter's soles still reach the floor from the 0.625 m cushion).
- Physics: `capY` = 0.020 m for every grounded body (capsule base resting
  `groundOffset` above the floor), drawn root `renderY` = 0.000 standing and
  0.026 seated (the lift onto the seat), so capsule, root and model agree.
- Seat approaches are now real stances: executive chair 0.25 m in front,
  desk task chair 0.50 m behind the backrest, conference 0.50 m, armchair
  0.84–0.95 m, sofa 0.83–1.09 m — each the nearest NavMesh point to the floor
  in front of the chair, not an invented coordinate.
- Behaviour observed live: worker `commute → sitDown → atStation (SitType) →
  observe (SitIdle) → standUp → stepAside → wander → commute`; sitter
  `toSeat → turnToSeat → sitDown → seated (SitIdle) → standUp → stepAside →
  idle`; 0 runtime errors, 0 interaction faults.

### Screenshots (this session)

- `/scratchpad/screenshots/startup-ceo-sitter-and-desk-worker-seated-debug-overlay-on.jpg`
- `/scratchpad/screenshots/sitter-seated-at-the-executive-chair-three-quarter-view.jpg`
- `/scratchpad/screenshots/sitter-seated-in-the-executive-chair-full-body.jpg`
- `/scratchpad/screenshots/sitter-at-the-executive-chair-from-the-desk-side.jpg`

### Remaining limitations (honest status)

- **Animations are still procedural skeletal clips, not licensed motion
  capture.** They now play on the skeleton with the right joints and stay on
  the floor, but nothing was downloaded from Mixamo / Ready Player Me / Rokoko:
  this session has no browser login to those libraries, and no asset was
  inspected for its licence, so none was claimed as licensed. The required set
  (Idle, Walk, Start/StopWalk, Turn, Walk-to-sit, Sit, SitIdle, StandUp, Type,
  Work at desk, Talk, Listen, Look around, Reach/Interact) exists as
  authored clips; replacing them with licensed clips is still open.
- The reference room's talking pair can still need one recovery while both
  approach at the same time (observed: the listener stops 0.58 m from its own
  spot beside the talker, then both converse stably).
- Acceptance is **PARTIAL**: the reference room was measured and inspected in
  the browser with the Debug overlay, but no real video of all ten mandatory
  stages was recorded yet, the armchair seat variant has not been exercised in
  a layout with a sitter, and the extensions to the other 34 layouts and the
  CI run of this commit are still to be checked.

### Acceptance pass (same day, after the first CI run of b049d55)

**CI for b049d55: failed** (job `158001487499`, run `51159722265`; 5 failed,
10 passed, 10 did not run):
- `engine.spec.js` worker test and `scenarios.spec.js` S8: they measured the
  worker against its navigation goal, which is now the stance by the chair
  (0.53 m from the seat anchor) — the worker was on its workstation anchor.
  Both now measure against `work` (the workstation / seat anchor).
- `mission03.spec.js` "player turns in place": the player never turned: with
  `f = s = 0` nothing set `wantYaw`, so the Turn clip could never play. The
  player now turns in place toward the camera's view direction when standing
  still (`wantYaw = input.yaw + PI`); the test's loop now passes the same
  `yaw` it looks with (`Math.PI / 2`). Measured in the browser: Turn plays,
  yaw moves by > 0.3 rad in steps below 0.55 rad.
- `dynamic.spec.js` seats test: the anchor check now applies to a sitter that
  has finished `sitDown` (`seated`), because during the glide it is mid-move
  from the approach to the anchor.
- `layouts.spec.js` 34-layout sweep: two real causes found by replaying the
  sweep in the browser — every character was counted `ungrounded` on the
  first step after a teleport (the capsule dropped 6 cm before the controller
  measured the floor; now the step after a teleport keeps the body where it
  was put and teleports land at `groundOffset + 2 mm`), and a desk task chair
  could be taken by the sitter role (leaving the worker standing and, in
  `startup/lab`, the sitter role seatless). Seats are now reserved workers
  first (their own task chair), then sitters (preferring non-desk seating),
  then any desk worker left; desk chairs register as kind `deskTask`.

**34-layout sweep replayed in the browser (LOW, after the fixes): 34/34 pass.**
Per layout: NavMesh ok, 0 runtime errors, 0 penetrations, 0 out of bounds,
0 non-finite, 0 inside furniture, 0 ungrounded, purposeful states 2–12,
every layout has a moving character, sitters seated where they exist, seat
surface heights present are 0.495 m (desk / executive / conference / meeting),
0.52 m (sofa) and 0.625 m (armchair).

**0.625 m armchair in a live layout** (`startup/all`, via `ONE_ROOM.seatKind('armchair')`,
measured with the mixer running, not from clip data): seat surface 0.625 m,
seat clip variant `C`, body lift 0.158 m, hips bone y = 0.718 m (target
0.625 + 0.085 × 0.966 = 0.707 m, 1.1 cm above the cushion), knee y = 0.543 m
(thigh slopes down to the floor), ankle 0.117 m, toe 0.030 m (soles on the
floor). Screenshot: `/scratchpad/screenshots/startup-all-sitter-seated-in-the-0-625-m-armchair-with-the-s.jpg`.

**Talking pair fault fixed**: `conversation` interaction faults (60 in
`startup/all`) came from a talker starting to converse while its partner was
still walking over (distance > 2.2 m). A talker that arrives first now waits
at its spot facing the partner until they are within 2.1 m.

**Licensed animation sources**: see `docs/ANIMATION_ASSETS.md` — Ready Player
Me animation library licence verified (free, RPM avatars only, no
redistribution) and Mixamo FAQ verified (free with an Adobe ID, royalty-free
for games); neither was downloaded, so nothing is claimed as integrated.

