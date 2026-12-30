# Reaction physics and secondary motion (ticket 8f63c4a9)

A lightweight per-character physics layer (`ReactionPhysics` in `src/character/reaction-physics.js`) that complements the animation instead of replacing it: every offset is an additive rotation applied over the animated pose each frame, the legs stay with the foot plant, and hand IK / gaze / typing re-solve on top of the displaced torso.

## What it does

- **Hit reactions** — `HIT_PRESETS`: `hitChest`, `hitHead`, `hitShoulder`, `push`, `stumble`. Each preset kicks damped rotational springs on the spine chain (pitch / yaw / roll), neck + head (pitch / yaw / roll) and both arms with a directional impulse (`opts.dir` world space, `opts.side`, `opts.strength` 0.25–1.6). Offsets are clamped per channel (`torso 0.42`, `head 0.58`, `arm 0.5`, `twist/roll 0.45/0.32` rad) so a hit never breaks the silhouette or folds through the body.
- **Stumble recovery** — the `stumble` preset triggers the same balance-loss springs and the runtime plays the derived `Stumble` one-shot clip; the clip hands back to the gait controller when it finishes, the springs settle into the stance again, and no teleport is used.
- **Collision-safe fall and get-up** — `startFall({ dir: 'forward' | 'back' | 'left' | 'right', speed })` rotates the pelvis about a horizontal axis (ragdoll-lite) while the limbs relax and the root height is solved every frame from the lowest tracked bone (`FALL_BONES`) so no bone goes below the floor (`clearMin`). `getUp()` springs the body back upright and back to root offset 0. While a fall or get-up owns the body the runtime releases the foot contacts, skips the walk foot plant, holds the capsule (player and NPC), suppresses behaviour/planner animation changes and skips stuck detection; it never teleports.
- **Secondary motion** — spring-damper chains drive torso sway (`sec.spine`), head sway (`sec.head`) and carried props (`sec.prop`, applied as rotation to the carried prop mesh in `_syncInteractionProps`). The springs are driven by the body's real filtered acceleration and turn rate (`pvx/pvz`, yaw rate) and can be kicked directly with `kickSecondary(x, z)`. Hair and clothing are skinned to the head/spine bones, so their sway is carried through the head/spine springs; there is no separate cloth or hair solver.
- **Masks** — `mask.torso/head/arms/props` scale the offsets; `legs` is left at 0 (the foot-plant contact solver owns the stance) except during a fall. Seated characters get a reduced seated mask and cannot fall out of their chair (`fall` returns false while seated).

## Runtime API

- `runtime.hit(chOrId, kind, opts)` / `ONE_ROOM.hit(ch, kind, opts)` — trigger a hit or stumble preset (cancels any smart interaction, plays `Stumble` for the stumble preset).
- `runtime.fall(chOrId, opts)` / `ONE_ROOM.fall(ch, opts)` — start a collision-safe fall (player or NPC).
- `runtime.getUp(chOrId)` / `ONE_ROOM.getUp(ch)` — recover to standing.
- `runtime.reactionReport()` / `ONE_ROOM.reactionReport()` — per-character state, torso/head offsets, secondary peak, fall angle, root offset, floor clearance, last hit/fall/recovery and criteria summary (`finite`, `penetration`, `recovered`, hit/fall log).
- `snapshot.chars[].reaction` carries the compact live state for the room snapshot.
- `char.reaction.debug()` returns the full channel state, peaks, last hit (peaks + recovery time + settled), last fall (fall time, recovery time, min clearance) and last recovery.

## Character Lab

`character-lab.html` has a **Reaction physics & secondary motion** section with a Trigger button for every hit preset plus Fall forward, Get up and Reset pose (`CHARACTER_LAB.hit(kind)`, `fall(opts)`, `getUp()`, `resetReaction()`, `reaction()`, `reactionPresets()`, `reactionTest()`). At boot the lab runs four automated checks on the selected model, reported as audit row `RIG-19`:

- `REACT-01` Hit impulse and bounded recovery — torso/head/arm peaks above threshold, recovery within 2.6 s, springs settled, finite.
- `REACT-02` Stumble clip and recovery — the `Stumble` clip is bound to the model and the stumble recovers within 3.0 s.
- `REACT-03` Collision-safe fall and get-up — body tips past 1.25 rad, `clearMin >= -0.01 m`, get-up returns to idle with angle and root offset at 0.
- `REACT-04` Secondary motion springs and no animation fighting — spine/head/prop peaks above threshold, decays below 10 % after settling, and the residual pose offset against the animation-only pose is under 0.03 rad.

`tests/e2e/reaction-physics.spec.js` verifies the same system in the real room: hit impulses and bounded recovery on an NPC, stumble clip and return to Idle, fall/get-up clearance and foot-plant release, player fall/get-up, the reaction report criteria, and secondary motion peaks/decay.

## Limits

- Ragdoll-lite, not a Rapier ragdoll: the fall tips the animated body from the pelvis and solves root height for floor clearance; limbs relax procedurally rather than through joint constraints.
- Hair and clothing sway ride on the head/spine springs; there is no per-cloth or per-hair-strand solver.
- Falls are blocked for seated characters (the seat solver owns the pelvis) and only start from an upright pose.
