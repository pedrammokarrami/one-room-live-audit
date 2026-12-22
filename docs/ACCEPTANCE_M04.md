# Mission 04 — final acceptance evidence (status: PARTIAL)

Branch `feature/character-ai`. Commits: `b049d55` (pose/seat/worker rebuild,
CI failed: 5 tests) → `5bceda9` (CI fault fixes). Preview published from the
working tree; every number below was measured on
`one-room-efek--preview.freemilk.app` in the in-app browser (LOW profile),
not inferred from unit tests.

## 1. CI and regression

- CI for `b049d55`: **failed** — run
  https://github.com/pedrammokarrami/one-room-live-audit/actions/runs/51159722265
  (jobs 158001487499 / 158001449817: 5 failed, 10 passed, 10 did not run).
  Failures: `engine.spec.js` worker test, `scenarios.spec.js` S8,
  `mission03.spec.js` player turn-in-place, `dynamic.spec.js` seat kinds,
  `layouts.spec.js` 34-layout sweep.
- Causes and fixes (in `5bceda9`):
  1+2. the worker tests measured against the navigation goal, which is now
  the stance by the desk chair; they now measure against the workstation
  anchor (`work`, i.e. the seat the worker holds).
  3. the player never turned in place: while standing still nothing set
  `wantYaw`. Now the player turns in place toward the camera view direction;
  the test passes the same yaw it looks with.
  4. the seat anchor check ran during the `sitDown` glide; it now runs once
  the sitter is `seated`.
  5. two real faults in the sweep: one ungrounded step per character right
  after a teleport (capsule dropped 6 cm before the controller measured the
  floor), and a desk task chair could be reserved by the sitter role. Both
  fixed (teleports land at `groundOffset + 2 mm` and the step after a warp
  keeps the body; seats are reserved desk workers first, then sitters
  preferring real seating, then leftover workers).
- CI for `5bceda9`: **queued when this file was written** — not green yet.
- `SitType` preserved: desk workers sit and type (`atStation` / `SitType`),
  asserted by `engine.spec.js` and `scenarios.spec.js` S8.

## 2. Animation

- Poses are authored on the avatar's own rig with correctly conjugated axes
  and play on the skeleton through the AnimationMixer (see `docs/CHARACTERS.md`,
  Mission 04 root causes).
- Licensed sources investigated and licences verified
  (`docs/ANIMATION_ASSETS.md`): Ready Player Me Game-Ready Animation Library
  (free, RPM avatars only, **no redistribution** — repo is public, so nothing
  committed), Mixamo (free with an Adobe ID, royalty-free for games — needs
  the user's login to download). Not integrated; procedural clips remain.
- Transitions: every clip change goes through `LocomotionController.play()`
  cross-fades (0.08–0.3 s), one-shots (`Sit`, `StandUp`, `StartWalk`,
  `StopWalk`, `Interact`) are timed by the controller and cross-faded back.

## 3. Ten-stage browser acceptance (evidence map)

| stage | evidence |
|---|---|
| 1 approach to furniture | seat approaches measured: executive 0.25 m, conference 0.50 m, desk task chair 0.50 m behind, armchair 0.84–0.95 m, sofa 0.83–1.09 m (NavMesh points) |
| 2 natural sitting | `Sit` 0.9 s eased clip + eased glide from the approach; `mission03.spec.js` "sitting down is a move, not a teleport" (CI video) |
| 3 seat alignment | seated hips 0.576 / 0.569 m over a 0.495 m seat (0.085 × scale above the surface); armchair live: 0.718 over 0.625 |
| 4 foot placement | ankle 0.113 / 0.112 m, toe bone 0.027 m (soles on the floor); armchair live: ankle 0.117, toe 0.030 |
| 5 typing posture | `SitType` hands at 0.827 model (wrist 0.81 m world) over the 0.77 m desk; fingers curl out of step |
| 6 looking / idle | `SitIdle` with head sweep; `observe` state pauses typing for 2.4–2.8 s |
| 7 standing up | `StandUp` 0.9 s eased clip + glide to the approach; `scenarios.spec.js` S4, `engine.spec.js` sitter test |
| 8 walking away | worker `stepAside → wander (0.9–2.5 m) → linger → commute`; sitter `stepAside → idle → toSeat` |
| 9 collision-free | 34-layout sweep: 0 penetrations, 0 out of bounds, 0 inside furniture |
| 10 stable transitions | 0 runtime errors; `conversation` interaction faults 60 → 0 in `startup/all` after the waiting fix |

Browser video: the Playwright suite records `video.webm` for `mission03.spec.js`
and `scenarios.spec.js` (CI artifact `playwright-results`), and screenshots
for S1–S8, M03 and the per-layout report. In this session's in-app browser
only still screenshots were taken (listed in `docs/CHARACTERS.md`); no video
was recorded here.

## 4. 34-layout validation (replayed in the browser, LOW)

34 / 34 pass: NavMesh built and imported per layout, 0 runtime errors,
0 penetrations, 0 out of bounds, 0 non-finite, 0 inside furniture,
0 ungrounded after the teleport fix, 0 interaction faults (`startup/all`).

| layout | seats | seat heights (m) | kinds | sitters seated | workers seated |
|---|---|---|---|---|---|
| startup/all | 17 | 0.495, 0.625 | deskTask+armchair+meeting | 2/2 | 7/8 |
| startup/ceo | 9 | 0.495, 0.52, 0.625 | deskTask+executive+office+conference+sofa+armchair | 1/1 | 0/1 at 5 s |
| startup/lab | 2 | 0.495 | deskTask | — (no chair to sit on) | — |
| psychology/all | 8 | 0.495, 0.625 | deskTask+armchair+meeting | 2/2 | — |
| all other 30 layouts | 2–17 | 0.495 / 0.52 / 0.625 where present | deskTask + the room's chairs | every sitter role with a seat | — |

(The full per-layout numbers were produced by the browser sweep; the CI
artifact `playwright-results` holds the same matrix from
`tests/e2e/layouts.spec.js` once the queued run finishes.)

## 5. Runtime error and fault counts

- Reference room `startup/ceo`: 0 runtime errors, 0 interaction faults.
- `startup/all`: 0 runtime errors, 0 interaction faults (was 60).
- 34-layout sweep: 0 runtime errors in all layouts.

## 6. Known limitations

- CI for `5bceda9` is queued, not yet green: the fixes are verified in the
  browser (34/34 sweep, player turn, talker waiting) but not yet proven by a
  CI run.
- The ten stages have CI videos for the covered scenarios, but no single
  ten-stage video was recorded in this session.
- No licensed animation clip is integrated (licences verified only).
- Talkers can still need a recovery while both walk in; the pair talks, but
  the listener was seen in `replan` twice in 16 s in `startup/all`.
- The seated idle hands hover about 10–15 cm above the thighs on the tall
  armchair because its thigh slopes down; the hands rest on the thighs at the
  desk chair height.
- `startup/ceo`'s desk worker was not yet at `SitType` 5 s after a restage
  (still approaching); it sits and types within 8 s (measured earlier).

## Status: PARTIAL

Correct: 34-layout sweep in the browser, reference-room and armchair seating
measurements, seat variants, behaviours, debug overlay layers, licence
investigation. Pending: the queued CI run for `5bceda9` must finish green,
the ten-stage video evidence is still the CI suite's video rather than a
dedicated recording, and licensed animation assets remain un-integrated.
