# AAA NPC motion & presentation pass

Ten features requested together for every NPC in the room. Six already existed
and were re-verified live; four were added in this pass. Nothing here is
photorealistic rendering: the art direction stays the stylized realism described
in `docs/ART_DIRECTION.md` (editorial lighting, filmic tone map, matte materials,
procedural architecture and Rocketbox cast), and every NPC shares the same
runtime as the player character.

## What was already in place (verified, unchanged)

| # | Feature | Where | How it is verified |
|---|---------|-------|--------------------|
| 1 | **Stylized realism** | `docs/ART_DIRECTION.md`, `docs/REALISM.md`, `src/realism.js` (ACES filmic, grade, GTAO, bloom, contact AO, IBL probe) | `tests/e2e/graphics-lab.spec.js`, `tests/e2e/metaviewer`-level probes in `tests/e2e/reviews`; live preview screenshots |
| 2 | **Walk cycle** | `src/character/locomotion.js` (`LocomotionController`): cadence-matched clips with stride warping (`timeScale = speed / cadence`, clamped per gait) | `locomotion-unified.spec.js`: gait clips, cadence ordering, foot-slip p95 ≤ 0.02 m |
| 3 | **Root motion** | Vertical only: the jump arc and seat height; horizontal travel belongs to the Rapier kinematic capsule / nav crowd | `locomotion-unified.spec.js` (player jump apex/step), `character-lab.spec.js` |
| 4 | **Inverse kinematics** | `src/character/runtime.js`: procedural two-bone leg IK + foot plant for every ground gait and seat, seat solver (pelvis above cushion, soles on floor), two-bone hand IK to interaction anchors | `locomotion-unified.spec.js`, `interactions.spec.js`, `metahuman-cast.spec.js` |
| 5 | **Blend space** | `LocomotionController.blendInfo()`: phase-matched 1D forward blend space with a secondary gait inside ±15 % of a boundary, normalized fraction `w2 / (1 + w2)` | `locomotion-unified.spec.js` (blend fractions, weights within tolerance) |
| 6 | **Ragdoll** (ragdoll-lite) | `src/character/reaction-physics.js`: pelvis-tipped fall, floor clearance solved from the lowest tracked bone, spring get-up, foot plant released while down — documented in `docs/REACTION_PHYSICS.md` | `reaction-physics.spec.js`, `aaa-npc-pass.spec.js` (NPC fall/get-up) |

## What was added in this pass

| # | Feature | Where | How it behaves |
|---|---------|-------|----------------|
| 7 | **Three-part jump for all NPCs** | `runtime.requestJump(ch, opts)` / `ONE_ROOM.jump(ch, { x, z })`, `_stepJump` | `JumpStart` (take-off) → `JumpAir` (parabolic arc, apex ≈ 0.47 m) → `JumpLand`, then the body hands back to its own animation. Works on any non-seated, non-reacting character; the jump can carry a landing point, which is held by motion warping. The player keeps its own input-driven jump. |
| 8 | **Motion warping** | `runtime.warpChar(ch, opts)` / `ONE_ROOM.warpChar`, `_advanceWarp` | A short action re-aims the body along an eased (smoothstep) path to an exact standing point — snapped to the NavMesh, capped by `maxDist` (default 1.8 m), duration default 0.45 s. The capsule is placed on the path each fixed step (no teleport), crowd movement is skipped while warping, the nav agent is re-seated at the end, and every warp is logged. Used by the NPC jump (horizontal travel starts at take-off and spans the air phase). |
| 9 | **Bullet time** | `runtime.setTimeScale(v)` / `ONE_ROOM.setTimeScale`, `ONE_ROOM.bulletTime(on)`, Scene controls → Simulation → **Bullet time** | Scales the simulation clock (`runtime.timeScale`, clamp 0.05–2) for fixed steps, animation, physics, AI and crowds together; the camera and HUD stay real time. `ONE_ROOM.bulletTime(true)` is a ×0.30 preset. `simulate()` / validation steps are unaffected. |
| 10 | **Eye adaptation** | `src/realism.js`: `measureFrame()`, `sampleEyeAdaptation()`, `stepEyeAdaptation()`, `setEyeAdaptation()`, `eyeAdaptationState()`; Scene controls → Simulation → **Eye adaptation** | The exposure meter renders a 64 px frame and reads its median (p50) and highlight (p99) raw linear luminance. The controller converts the median through the renderer's own ACES filmic tone map and sRGB transfer (`displayLuminance`) and chooses the absolute exposure factor that puts the display median at 0.18, bounded to **0.82–1.22** (≈ ±0.3 stops) around the identity's authored exposure. The factor eases toward that target (stop-down 1.4 /s, dark-adapt 0.5 /s) and the meter is sampled about once a second while the visitor is in the room. Switching it off restores the authored exposure (`toneMappingExposure = exposureBase`). `calibrateExposure` still runs as the one-shot highlight guard and seeds the factor. |

### Forward-vector audit ("main direction vector")

`runtime.directionReport()` / `ONE_ROOM.directionReport()` compares every body's
velocity with its own forward axis `(sin yaw, cos yaw)`: cosine alignment per
character, `moving` (speed > 0.3 m/s) and `worstAlign` across the moving bodies.
Facing is derived from velocity when the crowd steps a character, so walking
NPCs stay aligned (live measurements: `worstAlign` 0.85–0.95 while turning;
`tests/e2e/aaa-npc-pass.spec.js` asserts > 0.5).

## Runtime API (new)

- `ONE_ROOM.jump(chOrId, { x?, z?, maxDist? })` — three-part jump with an optional warped landing point. Returns `false` for seated, reacting, already-jumping or unknown characters.
- `ONE_ROOM.warpChar(chOrId, { x, z, duration?, maxDist?, yaw?, reason? })` — motion warp to a point.
- `ONE_ROOM.setTimeScale(v)` / `ONE_ROOM.timeScale` / `ONE_ROOM.bulletTime(true|false)` — bullet time.
- `ONE_ROOM.eyeAdaptation()` / `ONE_ROOM.setEyeAdaptation(on)` — state `{ enabled, factor, target, min, max, medianTarget, p50, p99, display, samples, exposure, base }`.
- `ONE_ROOM.directionReport()` — `{ count, moving, worstAlign, rows: [{ id, isPlayer, speed, align }] }`.
- `ONE_ROOM.qa.jumpLog()`, `qa.warpLog()`, `qa.direction()`, `qa.eyeAdapt()` — QA views used by the spec.

## Verification

- `tests/e2e/aaa-npc-pass.spec.js` — NPC jump (all three clips, apex 0.2–0.7 m, lands within 0.15 m of the warped target, no step over 0.25 m, state cleared), motion warp (ends on target, no teleport), bullet time (clock ratio ≈ scale, clamped bounds, preset scale), eye adaptation (bounded factor/target, finite meter, off restores authored exposure), forward-vector audit and ragdoll-lite fall/get-up.
- Existing suites still cover the six earlier features: `locomotion-unified.spec.js`, `motion-acceptance.spec.js`, `reaction-physics.spec.js`, `camera-clearance.spec.js`, `character-validation.spec.js`.
- Live preview (phone, 393 × 852, LOW): character validation **20/20**, jump `JumpStart → JumpAir → JumpLand → Idle` with apex 0.471 m and max step 0.036 m, warp landing on target, bullet time ratio 0.25 at `setTimeScale(0.25)`, eye adaptation at noon factor 0.978 (display median 0.186) and at 23:00 factor 1.216, `directionReport` worst alignment 0.85–0.95, no runtime errors.

## Limits

- Root motion horizontal travel is still owned by the capsule/warp rather than by animation tracks: the locomotion clips are in-place with `Bip01.position` Y only.
- Ragdoll is ragdoll-lite (procedural pelvis fall + spring get-up), not Rapier joint constraints.
- Motion warping is a short exact correction (≤ 1.8 m by default), not a general motion-matching system.
- Bullet time scales the simulation clock only; the render loop, orbit camera and HUD stay at real time, and audio is not time-stretched.
- Eye adaptation measures the whole frame at 64 px once per second and is bounded to ±0.3 stops; it does not metering per object, does not adapt to a local dark corner, and does not drive the grade pass.
- Stylized realism remains the existing art direction: Unreal-inspired architectural rendering, not photorealism or engine parity.
