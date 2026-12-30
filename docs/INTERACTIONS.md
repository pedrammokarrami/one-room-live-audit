# Contextual smart-object interactions (ticket 740f7efd)

Characters act on registered smart objects instead of miming in empty space. The layer lives in `src/character/interactions/smart-objects.js` (specs + derived clips) and `src/character/runtime.js` (anchors, execution, hand IK, props, doors, planner, report).

## Interaction specs

| Kind | Clip | Hand IK | Anchor | Contact tol (m) | Body tol (m) | Behaviour |
| --- | --- | --- | --- | --- | --- | --- |
| `openDoor` / `closeDoor` | `OpenDoor` / `CloseDoor` | right | `doorHandle` | 0.03 | 0.60 | Hand reaches the live handle; at 44 % of the clip the door swings open/closed; the hand releases as the leaf moves. |
| `phone` | `Phone` | right | `selfHead` (ear from head bone) | 0.03 | 0.60 | Hand held at the ear for the call loop. |
| `wave` | `Wave` | right | `self` (moving target above the shoulder) | 0.05 | 0.60 | Raised hand oscillates side to side. |
| `point` | `Point` | right | `lookTarget` (nearest screen or given target) | 0.05 | 0.60 | Arm aims at the target; aim error ≤ 0.2 rad. |
| `handshake` | `Handshake` | right (both characters) | `social` midpoint | 0.04 | pair spacing 0.66 ± 0.22 | Both hands meet; partner hand distance ≤ 0.10 m. |
| `hug` | `Hug` | both (both characters) | `social` partner sides | 0.05 | pair spacing 0.52 ± 0.25 | Both hands wrap to the partner's sides. |
| `pickUp` / `putDown` | `PickUp` / `PutDown` | right | `prop` surface anchor | 0.03 | 0.65 | Hand reaches the prop on the desk; at 58 % it attaches to the hand (carried) / returns to its surface anchor. |
| `leanWall` | `LeanWall` | right | `wallLean` | 0.03 | 0.50 | Hand rests on the wall spot with a torso lean pose; feet stay planted. |
| `sit` / `stand` | `Sit` / `StandUp` | none | `seatApproach` | — | 0.35 | Registered alongside the existing seat system (seat glide and IK unchanged). |
| `carry` | — | right | `prop` | — | 0.65 | Marks a prop as carried by the character; it follows the hand while walking. |

## Derived clips

`buildInteractionClips()` (called by `RocketboxCast` after the base clips load, before the clip cache is written) slices the existing Rocketbox/locomotion cast clips into 10 one-shot clips × M/F:

`OpenDoor`, `CloseDoor` (Interact slice / reversed), `Wave` (Talk), `Point` (Present), `Handshake` (Talk), `Hug` (Listen), `Phone` (Listen), `PickUp`, `PutDown` (CrouchIdle slice / reversed; on the FBX fallback cast without the locomotion pack they fall back to a `Sit` slice), `LeanWall` (Idle).

They are labelled `combined · <source> slice + IK (<kind>)` in the Character Lab and never written into the base IndexedDB clip cache (the 34-clip cache record and the compact pack rebuild are unchanged).

## Anchors registered per layout

`runtime.interactionAnchors` (and `ONE_ROOM.interactionAnchors()`):

- `doorHandle`: one per door — Startup World overview uses the seven building room doorways from `STARTUP_ROOMS`; all other layouts (including single-pod focus layouts) use the vestibule entrance double doors. Each anchor carries the live handle point, a navmesh-valid stand point and facing yaw; `runtime.doorStand(doorId)` recomputes the stance for the current leaf angle so closing an open door is reachable from the open side.
- `seatApproach` / `seatExit`: one pair per registered seat, matching `seat.approach` / `seat.exit` exactly.
- `wallLean`: up to four wall spots derived from the real navmesh near the room (or focused room) perimeter.
- `prop`: up to two pickup props (folder, mug) placed on real workstation desks, with a navmesh-valid stance in front of the desk.

Doors start open (matching the open doorways the navmesh was built for) and animate on a pivot; door state is visual/smart-object (the doorway collider is unchanged in this pass). `runtime.updateDoor(id, open)`, `ONE_ROOM.openDoor/closeDoor`.

## IK, body alignment and measurements

- Hands use the existing two-bone solver (`_applyArmTarget` → `solveTwoBoneTarget`) with a short ramp at the start and release for doors/props. When a target is out of reach the spine leans toward it in bounded steps (max 4 passes per presentation, same idea as the desk-typing solver); `leanWall` also adds a procedural torso lean toward the wall normal.
- Body alignment: `startInteraction` faces the character at the anchor stand point / partner / point target and rejects bodies further than `bodyTolerance`; the planner only picks characters already standing at an anchor stance.
- Every interaction samples the real hand-bone-to-target distance, body error, facing error, foot heights and (for point/handshake) aim and pair-hand errors during its contact window. `_finishInteraction` writes a log entry with p95/max contact error and a `pass` flag; `runtime.interactionReport()` / `ONE_ROOM.interactions()` summarise entries, worst contact p95, anchors, doors, props and planner state. `snapshot.chars[].smartInteraction` carries the live target/error readout.

## NPC planner

`runtime._tickInteractionPlanner` runs every ~3.4–5 s and picks one standing idle NPC (not seated, not a walker, not in dialogue/speech, out of the 11 s per-character cooldown):

1. opens a closed door when standing within 0.7 m of its handle stance;
2. picks up / puts down a desk prop when standing at its stance;
3. leans on a wall when standing at a wall spot;
4. otherwise cycles `phone` / `point` / `wave`.

Planner interactions are logged with `planned: true` and are cancelled cleanly if the character starts walking or a dialogue begins (dialogue keeps the previous clip so `endDialogue` restores it).

## Tests and Character Lab

- `tests/e2e/interactions.spec.js`: anchor registration and seat approach/exit parity, self interactions (phone, wave, point, wall lean) with contact p95 ≤ spec tolerance, door open/close on the live handle, prop pick-up → carry while walking → put-down returning to the surface anchor, handshake and hug with both partners' contact/pair measurements, and the planner performing a planned wall lean with `pass: true`.
- `character-lab.html` lists the ten interaction specs with their derived clips and tolerances (`CHARACTER_LAB.interactions()`), plays them on any model, and audits them as `RIG-17`.
- Existing motion metrics (contact solver, turn root, seat phases, phase 03–08 acceptance) are unchanged; `beginDialogue` cancels any active smart interaction.

## Limits

- Interaction clips are derived slices of the cast clips (labelled combined), not newly captured performances.
- Doors are animation/smart-object state only (no physics/nav blocking when closed); the planner opens closed doors but does not close doors behind people to avoid trapping routes.
- `PickUp`/`PutDown` use the crouched idle slice with hand IK; there is no authored bend-down clip yet.
