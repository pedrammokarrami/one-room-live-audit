# Unified locomotion state set (ticket 7f4a5d66)

The character controller (`src/character/locomotion.js`, wired in `src/character/runtime.js`) now resolves every ground movement from one state set selected from the body's real velocity and heading against its facing. It uses the CC0 locomotion mocap clips from `assets/anim-pack/locomotion-clips.v1.pack` (ticket ebfcba90) on top of the existing Rocketbox clips.

## States

| Group | States | Notes |
| --- | --- | --- |
| Idle | `Idle`, `CrouchIdle` | Standing / crouched rest. |
| Forward blend space | `Walk`, `Jog`, `Run`, `Sprint` | Ordered by speed; each advances at the body's real speed (stride warping). |
| Directional | `WalkBack`, `StrafeLeft`, `StrafeRight` | Chosen from the velocity in the body frame (backward / sideways). The player keeps the body on the camera axis while strafing or backpedalling so the clips line up with the input. |
| Crouched | `CrouchWalk` | Single crouched gait for any heading at 55 % speed. |
| Transitions | `StartWalk`, `Accel`, `StopWalk`, `Decel`, `Turn` | One-shots weighted by the controller: `StartWalk` / `Accel` on starting, `StopWalk` / `Decel` on stopping, `Turn` for in-place turns (root yaw neutralised, never doubled). |
| Reaction / air | `Stumble`, `JumpStart` → `JumpAir` → `JumpLand` | `Stumble` (and `Decel` fallback) triggers on a collision impact at speed; jump is a take-off → airborne loop → landing timeline with a 0.47 m visual arc. |
| Existing | `Sit`, `StandUp`, `SitIdle`, `SitIdleTable`, `SitType`, `Type`, `Talk`, `Listen`, `Present`, `Interact` | Unchanged; seat clips keep their seat suffix selection. |

When the locomotion pack is absent (the FBX fallback path has only the 34 Rocketbox clips), the locomotion-only states degrade to the closest existing clip (`Jog`/`Sprint` → `Run`, `WalkBack`/`Strafe*`/`CrouchWalk`/`Accel`/`Decel` → `Walk`, `CrouchIdle`/`Jump*`/`Stumble` → `Idle`) instead of dropping to Idle.

## Selection, blend space and stride warping

- **Cadences** are per character: `Walk` and `Run` use the measured clip cadence of that rig/scale; `Jog` = 0.78 × run cadence, `Sprint` = 1.32 × run cadence, `WalkBack` = 0.80 × walk, `Strafe*` = 0.85 × walk, `CrouchWalk` = 0.55 × walk.
- **Forward boundaries** are `Walk|Jog = 1.45 × walkCadence`, `Jog|Run = 0.95 × runCadence`, `Run|Sprint = 1.12 × runCadence` (monotonic, clamped so adjacent bands never cross; the Run|Sprint boundary stays below the player's 3.45 m/s sprint speed even inside the hysteresis band). The current gait is kept inside a ±4 % hysteresis band, so speed hovering on a boundary does not flicker.
- **Stride warping**: every gait's `timeScale = clamp(speed / cadence, warpMin, warpMax)` (Walk 0.5–1.6, Jog 0.55–1.5, Run 0.4–1.45, Sprint 0.55–1.35, feedback 0.5–1.5, crouch 0.45–1.5).
- **1D blend space**: inside ±15 % of a forward boundary the neighbouring gait runs as a secondary action, phase-matched to the primary, with normalised blend fraction `w2 / (1 + w2)` (three.js normalises cumulative weights). `LocomotionController.blendInfo()` and `snapshot.chars[].locoBlend` expose `primary`, `secondary`, `weight`, `secondaryFraction`.
- **Root motion** stays with the physics capsule (all locomotion clips are in-place with `Bip01.position` Y only); the foot contact solver (`_plantWalkFeet`) now covers every ground gait and transition, pivots the sole around the foot's own right axis and uses per-gait stance times (Run 0.34 s, Sprint 0.30 s, Jog 0.38 s, CrouchWalk 0.62 s, others 0.52 s).

## Controls

| Action | Input |
| --- | --- |
| Walk / Jog / Run | WASD / arrows / joystick (analog pressure scales speed) |
| Sprint | hold Shift (plus move) |
| Strafe | A / D without forward, or joystick sideways — plays `StrafeLeft` / `StrafeRight` |
| Walk backward | S / down (body keeps facing the camera) — plays `WalkBack` |
| Crouch / crouch-walk | hold Ctrl (left or right) — plays `CrouchIdle` / `CrouchWalk` |
| Jump | Space — `JumpStart` → `JumpAir` → `JumpLand` → back to the ground state |

NPCs use the same controller: their real velocity in the body frame picks forward, backward or strafe gaits and the same forward blend space; the behaviour state machines keep stating intent (`Walk` / `Run` / `Idle`) as before.

## Automated checks

`tests/e2e/locomotion-unified.spec.js`:

1. **State selection** — slow forward walk → `Walk` (with `StartWalk`), normal player speed → `Jog` (with `Accel`), sprint → `Sprint`, backward → `WalkBack` facing the camera, sideways → `StrafeLeft` / `StrafeRight`, crouch → `CrouchIdle` / `CrouchWalk`, jump → `JumpStart` → `JumpAir` → `JumpLand` → `Idle` with a bounded arc, blend space at the Walk|Jog boundary (secondary `Jog` at ≈50 % fraction, phase/duration valid) and stride-warp time scale equals `speed / cadence`.
2. **Contacts and transitions** — p95 foot slip ≤ 0.02 m for walk, walk-back, both strafes and sprint; pelvis world position step across Idle → Walk → Jog → Sprint → Stop stays below 0.16 m per rendered frame with finite action weights; in-place turn still uses the neutralised `Turn` clip with yaw steps < 0.55 rad and returns to Idle; sprinting into the west wall triggers `Stumble`/`Decel` and recovers without a frame jump, staying grounded and inside the room.

The existing phase 03–08 metrics (`tests/e2e/motion-roadmap.spec.js`, `tests/e2e/motion-acceptance.spec.js`, `tests/e2e/mission03.spec.js`) remain the regression gate for stride source, contact solver, weighted start/stop/turn and seat phases.

## Known limits

- The jump is an animation-layer arc (the capsule keeps its horizontal physics on the same floor height); there is no vertical physics or slope/stair gait yet.
- `WalkBack`, `StrafeLeft`, `StrafeRight`, `Accel`, `Decel` and `Stumble` are derived from the captured Quaternius walks (marked `combined` in the pack and Character Lab), not captured performances.
- There is no motion-matching pose database or animator graph: selection is analytic (velocity band + direction + hysteresis + two-state blend).
