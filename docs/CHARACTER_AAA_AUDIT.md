# AAA character, animation & living NPC ecosystem — technical audit

**Ticket:** `a0e06a5d` — Character Lab rig and animation audit page.
**Status:** audit complete and reproducible in-app; audit findings drive the remaining roadmap tickets.
**Where to verify:** open `character-lab.html` (help sheet → **Character lab**, or `ONE_ROOM.openCharacterLab()`), or run `tests/e2e/character-lab.spec.js`. Everything below is measured from the live page and the repository, not assumed.

---

## 1. Engine and runtime (measured)

| Item | Finding |
| --- | --- |
| Engine | **three.js r164.1**, vendored at `vendor/three/three.module.min.js` + `vendor/three/addons/` (import map in every page). No bundler, no build step; plain ES modules. |
| Renderer | `THREE.WebGLRenderer`, WebGL 2 required (hard gate in `src/main.js init()` with a readable message when only WebGL 1 exists). ACES filmic tone mapping, sRGB output, PCF soft shadows, PMREM HDR environment. |
| Physics / navigation | Rapier 0.21 and Recast Navigation 0.44 loaded from CDN; navmesh pipeline in `tests/pipeline/navmesh.pipeline.spec.js`; `src/character/physics.js`, `src/character/navigation.js`. |
| App shell | Vanilla JS/HTML/CSS (no React/Unity/Unreal at runtime). Node static + API server `tools/serve.mjs` (Docker image for the published preview). |
| QA pages | `graphics-lab.html`, `graphics-dashboard.html`, `metahuman.html`, `petcare.html` and now **`character-lab.html`** — all opt-in, never imported by the room's `main.js`. |
| CI | GitHub Actions: pipeline spec + sharded Playwright e2e (`tests/e2e/*.spec.js`), clip pack builder, furniture model builder, FBX compressor. |

## 2. Character architecture

| Layer | Files | What it does today |
| --- | --- | --- |
| Cast & rig loader | `src/character/rocketbox.js` (`RocketboxCast`), `src/characters.js` (`CharacterSystem`) | Loads the ten Microsoft Rocketbox Business avatars as CodePawl PBR GLB conversions (MIT), KTX2 **mobile** tier (512 px textures, ~25 % triangles) through `GLTFLoader` + `KTX2Loader` + `MeshoptDecoder`; falls back to the untextured FBX cast, then to the Ready Player Me procedural avatar. Builds per-character clones via `SkeletonUtils.clone`, per-character morph arrays, persona material tinting and proportions. |
| Animation storage | `assets/anim-pack/rocketbox-clips.v1.pack` (built by `tools/build-clip-pack.mjs`) + `assets/anim-pack/locomotion-clips.v1.pack` (built by `tools/build-locomotion-pack.mjs`) | Base pack: one 7.19 MiB gzip container (7.54 MB transfer) with **34 clips / 5,508 tracks** (q16 quaternions, collapsed static tracks, shared times). Locomotion pack: **26 clips / 1,404 tracks** in 194.0 KiB gzip (Quaternius UAL CC0 retargeted to Bip01; 7 captured, 6 derived/combined × M/F). The 32 Rocketbox animation FBX files remain gzipped in place as fallback. IndexedDB cache `clips-v2:glb:<tier>` (base 34 clips; locomotion clips merge at load). |
| Animation runtime | `src/character/runtime.js`, `locomotion.js`, `src/character/behavior*` | Unified locomotion state set (forward blend space with stride warping, directional/crouch/jump/stumble states, weighted transitions; see `docs/LOCOMOTION.md`); `AnimationMixer` under the model root; one action per clip pre-bound; heel-toe foot plant, seat IK/anchors, turn-root neutralisation, look-at and dialogue turn-taking. Deterministic fixed-step simulation for tests. |
| Behaviour & work | `src/character/runtime.js`, `work/*`, `ai/brain.js`, `src/startup/*` | NpcBrain needs/roles, work system (tasks, tools, knowledge), Startup World org/OS layer, shared schedule/day state. Behaviour is currently state/task driven, not a utility planner. |
| Face | `src/character/face-rig.js` (`FaceRig`), `src/metahuman/face.js` (`EXPRESSION_SHAPES`, `VISEME_CYCLE`), `src/metahuman/voice.js` (`textToVisemes`) | Drives the 175 blendshapes per character: resting personality expression, activity expression (listening/thinking/talking), blinking, small gaze drift, viseme timeline lip-sync when `attachSpeechTimeline` supplies a timed utterance, synthetic jaw/mouth fallback while talking. |
| Audio / dialogue | `src/audio.js`, `src/dialogue.js`, `src/character/face-rig.js` | HRTF spatial ambience + department accents with raycast occlusion; NPC dialogue panel, per-NPC speech synthesis, conversation turn-taking and memory; speech timeline feeds the viseme lip-sync. |
| Presentation / QA | `src/character/portrait.js`, `src/qa/*`, `tests/e2e/motion-*.spec.js` | Off-screen portrait studio for People/review desk, motion review/capture, phases 01–12 acceptance tests (foot contact, seats, hands on keyboard, crowding, dialogue, review desk). |

## 3. Rig inventory (live measurement, `character-lab.html`)

Measured on the loaded cast (`Business_Male_01`; the other nine GLBs verified identical):

| Check | Result | Detail |
| --- | --- | --- |
| Root | **PASS** | `Bip01` is the armature root above the pelvis; not a child of another bone. |
| Bone count | **PASS** | **81 bones** in the hierarchy, **80** in `skeleton.bones` (`Bip01` drives the sit drop and root orientation but is outside the skin's bone list). |
| Spine | **PASS** | `Bip01 → Bip01_Pelvis → Bip01_Spine → Bip01_Spine1 → Bip01_Spine2`. |
| Neck / head | **PASS** | `Bip01_Spine2 → Bip01_Neck → Bip01_Head`. |
| Arms | **PASS** | Both sides: `Clavicle → UpperArm → Forearm → Hand`, clavicles under `Spine2`. |
| Fingers | **PASS** | **15 bones per hand** (5 digits × 3 segments: `Finger0/01/02`, `Finger1/11/12`, `Finger2/21/22`, `Finger3/31/32`, `Finger4/41/42`), 30 finger bones total. |
| Legs & feet | **PASS** | Both sides: `Pelvis → Thigh → Calf → Foot`. |
| Toes | **PASS** | `Bip01_L_Toe0` / `Bip01_R_Toe0` under both feet. |
| Face bones | **PASS** | **24 facial bones** (jaw `Bip01_MJaw`, eyes + blink lids, brows, mouth corners, lips, cheeks, caninus, masseter, tongue, nose). |
| Blendshapes | **PASS** | **175** on every model: 15 visemes `AA_VI_00…14` plus ARKit/FACS shapes (`AK_01_BrowDownLeft` … `AK_25_JawOpen`, eye blink, cheek puff…). |
| Skin weights | **PASS** | 3 skinned meshes per model (2,681 vertices on `Business_Male_01`), skin indices + weights on every mesh, 0 unweighted vertices, every row sums to 1 (normalized integer weights). |
| Shared skeleton | **PASS** | All 10 GLBs share the identical 81-bone Bip01 skeleton; clips bind by bone name, retargeting across the cast is a rebind-free scale/build on the group. |
| Varied proportions | **PASS** | Male/female heights 1.69–1.88 m (per-model measured); per-persona scale, build width and torso/arm length are applied at clone time without touching clips. |
| **IK helper bones** | **FAIL (gap)** | No authored IK/pole target bones exist in the skeleton. Foot, hand, seat and look-at IK are procedural in `src/character/runtime.js`; a retarget/export workflow (Unreal Control Rig / IK Rig) will need helper bones authored or generated. |
| Clip binding | **PASS** | All 6,912 track node names resolve to rig bones (5,508 Rocketbox tracks + 1,404 locomotion tracks: 3,786 quaternion + 3,126 vector tracks after both packs are loaded). |
| Export readiness | **PARTIAL** | The rig is clean and reusable, but exporting to FBX/glTF or retargeting to MetaHuman/Mixamo needs a bake step; this is the sourcing ticket's job (`ebfcba90`). |

## 4. Animation asset inventory (loaded from the compact clip packs)

**Base pack — 34 clips = 17 logical rows × M/F.** Source: Microsoft Rocketbox animation FBX (MIT), adapted to the GLB armature; `StartWalk`/`StopWalk` are combined blends derived from Idle + Walk (labelled `combined`).

| Category | Clips (× M/F) | Duration range (s) | Notes |
| --- | --- | --- | --- |
| Idle | Idle | 11.7 – 15.5 | Long neutral loops with breathing/weight shifts. No separate "look around" clip. |
| Walk | Walk | 1.2 | In-place walk cycle; cadence 1.11 m/s (M measured in the pack). |
| Run | Run | 0.73 – 0.77 | In-place run cycle (2.82 m/s). No jog/sprint variants. |
| Start / Stop | StartWalk, StopWalk | 0.48 / 0.55 | Derived transitions from Idle ↔ Walk; weighted blend + collecting step. |
| Seated | Sit, StandUp, SitIdle, SitIdleTable, SitType | 2.9 / 2.5 / 33.2–36.1 / 4.0–8.7 / 12.7–19.2 | Chair and table variants; `SitType` is a seated breathing idle, not a recorded typing performance. |
| Gesture / work | Type, Talk, Listen, Present, Interact | 11.3–35.6 / 21.4–32.5 / 21.4–32.5 / 16.0–22.4 / 16.0–22.4 | Long gesture loops; `Interact` reuses the presentation clip. |
| Turn | TurnLeft, TurnRight | 2.2 – 2.3 | Authored 90° turns; runtime neutralises the root yaw so the capsule owns heading. |

**Locomotion pack (ticket ebfcba90) — 26 clips = 13 logical rows × M/F, 194.0 KiB gzip.** Source: Quaternius Universal Animation Library (CC0 1.0, glTF mirror pinned to commit `e24c23cf`), retargeted to the Bip01 rig by `tools/build-locomotion-pack.mjs`; every clip carries a `source` label and derived clips are marked `combined`.

| Category | Clips (× M/F) | Duration range (s) | Notes |
| --- | --- | --- | --- |
| Captured | Jog, Sprint, CrouchIdle, CrouchWalk, JumpStart, JumpAir, JumpLand | 0.92 / 0.67 / 2.92 / 2.00 / 1.33 / 2.50 / 1.25 | Direct Quaternius loops retargeted (22 body + 30 finger bones, `Bip01.position` Y root motion). |
| Derived | WalkBack, StrafeLeft, StrafeRight, Accel, Decel, Stumble | 1.33 / 1.33 / 1.33 / 0.55 / 0.65 / 1.33 | `combined · …`: time-reversed walk, walk with leg chain yawed ±90°, Idle↔Jog blends, walk + procedural stumble lean; not captured mocap. |

**Root motion:** `Bip01.position` is kept for the vertical root motion only (X/Z zeroed); standing clips Y 0.86–0.93 m, seated clip Y 0.59–0.61 m, locomotion standing loops 0.846–0.949 m, crouch 0.453–0.529 m. Full locomotion root motion stays with the capsule by design (phase 03–08 acceptance).

**Missing clip inventory (gap vs the mission):**

- Locomotion: crawl, fall, slide, climb/vault/mantle, stairs and slope gait, swim/dive; captured (non-derived) backward walk, strafe and stumble performances; slow/fast walk variants beyond Jog/Sprint.
- Interaction: door open/close, wall lean, pick up / put down, phone use, wave, point, handshake, hug, carrying, vehicle enter/exit, public-facility use (several one-shots can be blended from existing clips later, but no authored clips exist today).
- Facial: 13 full emotions are not shipped as presets (`EXPRESSION_SHAPES` currently covers neutral/friendly/serious/focused/listening/thinking and similar tonal variants); laughing and crying clips do not exist.

## 5. Capability gap matrix vs the mission phases

| Mission phase | State today | Gap / next ticket |
| --- | --- | --- |
| 1. Project audit | **Done** — this document + `character-lab.html` | — |
| 2. Rigging | **Mostly done** — 81-bone Bip01 rig, 15 finger bones/hand, toe bones, 24 face bones, 175 blendshapes, clean weights, 10 models share the skeleton; no authored IK helper bones (procedural IK) | IK/export bake step in `ebfcba90`/`7f4a5d66`; body-proportion presets already work via persona scale/build. |
| 3. Locomotion | **Partial** — Idle/Walk/Jog/Run/Sprint blend space with stride warping, backward/strafe/crouch gaits, weighted StartWalk/Accel/StopWalk/Decel/Turn transitions, jump take-off/air/land and impact Stumble; 26 locomotion clips loaded from the CC0 mocap pack; foot plant covers every ground gait (jog/sprint/crouch/strafe/back) | No motion-matching pose database, slope/stairs gait or vertical jump physics. |
| 4. Environmental interaction | **Partial** — smart-object layer with registered anchors (door handles, seat approach/exit, wall leans, desk props), derived one-shot clips + two-bone hand IK and measured contact/body/feet errors: doors open/close, wall lean, pickup/carry/put down, phone, wave, point, handshake, hug; existing seat system and desk keyboard/mouse contact preserved (`docs/INTERACTIONS.md`) | Authored bend-down/pickup clips and full interaction library for every prop type (doors, hug, phone, wave, point, handshake) → further content pass; door physics/nav blocking not enabled. |
| 5. Facial animation | **Mostly done** — 175 blendshapes driven by 13 emotion presets (additive layers over dialogue, interactions, brain needs), micro-expressions, eyebrow/jaw/lip micro-movements, automatic blink cadence with metrics, saccadic gaze toward visible targets, timed viseme lip-sync (`docs/FACIAL_EXPRESSIONS.md`); Character Lab expression tester + 6 automated face checks (RIG-18) | No waveform audio lip-sync, no tear/fluid shading; emotion recognition from speech is not driven by AI planning yet. |
| 6. Speech & conversation | **Partial** — NPC↔NPC and player↔NPC dialogue, turn-taking, listening/speaking states, HRTF audio, voice variation, speech-timeline visemes | Gesture synchronisation to speech beats, emotion-based voice delivery beyond tone tags, interruption edge cases → covered inside `a0ea733b` and `2ec66f69`. |
| 7. Intelligent NPC behaviour | **Mostly done** — NpcBrain needs, role/work states, deterministic work simulation, daily schedule; deterministic local utility AI scoring 12 goals (work, inspect, talk, walk, shop, eat, rest, sit, alert, shelter, follow, greet) from personality, needs, routine phases, occupation preferences, relationships, emotion, awareness, memory and cooldowns, with hysteresis and situational interrupts (hazard → alert/shelter with seat stand-up and return, obstacle step-aside, group follow, visitor greeting, alert propagation) wired to the existing behaviours, work system, dialogue and room schedule (`docs/UTILITY_AI.md`); Character Lab utility view + 4 automated checks (RIG-21) | Goals are local arithmetic on authored profiles (optional LLM planner stays asynchronous); hazards are app/QA-registered, no physics fire/smoke simulation. |
| 8. Character physics | **Mostly done** — capsule/kinematic character physics + procedural foot/seat IK; impulse-driven hit reactions (spine/head/arms springs), stumble recovery with the Stumble clip, collision-safe ragdoll-lite fall and get-up (floor clearance solved every frame, foot plant released while down), spring-damper secondary motion on torso, head and carried props (`docs/REACTION_PHYSICS.md`); Character Lab reaction toggles + 4 automated physics checks (RIG-19) | Full constraint ragdoll and per-cloth/hair simulation are not included; hair/cloth sway rides the head/spine springs. |
| 9. Crowd simulation | **Mostly done** — up to ~16 characters on the coarse profile, navmesh avoidance (phase 08), per-layout merged batches, static layout merging; three LOD tiers (near/medium/far with instanced far silhouettes, frozen far mixers and throttled far brains), per-profile animation/AI budget ceilings, spawn/despawn density control keeping employees first, crowd LOD/variation counters (`docs/CROWD_LOD.md`) | No GPU instancing of near/medium skinned bodies; density changes re-add actors synchronously (bounded by cast size). |
| 10. Character variation | **Mostly done** — 10 GLBs, per-persona outfit tint, height/build/torso variation, beards/glasses/accessories, distinct voices, per-person resting faces and idle seeds; deterministic per-NPC variation (proportions, hair/skin/suit shading, accessory set, resting face, micro/blink phase, gait phase + cadence, idle rate/phase, gesture style, generated voice when unauthored) with unique signatures and anti-synchronised loop phases (`docs/CROWD_LOD.md`) | No clothing mesh swaps or authored variation clip library. |
| 11. Performance | **Mostly done** — measured budgets in `docs/PERFORMANCE.md`; LOW 58–60 FPS on the target phone; 15–16 people on the coarse profile; clip pack cut first-boot transfer from 67.5 MB to ~7.5 MB of clips; character-subsystem performance instrumentation (p95 simulation, animation/face, physics, crowd and AI passes, skinned meshes/bones/triangles, renderer draw calls/textures, heap) with per-profile budget tables and LOW/MEDIUM/HIGH scalability profiles (`docs/CHARACTER_VALIDATION.md`), shown on `character-dashboard.html` | GPU-side per-pass timing remains aggregate in `docs/PERFORMANCE.md`; heap unmeasured on WebKit. |
| 12. Asset & technology research | **Done** — table in §6; CC0 Quaternius locomotion pack sourced, retargeted and licensed in `ebfcba90` | Further clips (crawl/fall/slide/climb/stairs/swim, interactions) need additional CC0 sources. |
| 13. Automated validation | **Done** — 34-layout sweep, motion acceptance/roadmap phases 01–12, review desk, cast, clip-pack, scanned-furniture, facial, interaction, reaction, crowd and utility specs plus the 20-check character validation suite (`ONE_ROOM.runCharacterValidation()`, audit evidence per check, CI screenshots as artifacts) and the validation/performance dashboard (`character-dashboard.html`) | Slope/stairs use synthetic Rapier probes (single-level rooms); screenshots are CI artifacts, not embedded in the in-page report. |
| 14. Deliverables | **Partial** — this audit plus in-app lab; implementation follows the roadmap | Remaining roadmap tickets. |

## 6. Asset sourcing & licence table (checked terms — verify before download in `ebfcba90`)

| Source | Licence / terms | Fit for this web project | Notes |
| --- | --- | --- | --- |
| Microsoft Rocketbox (`microsoft/Microsoft-Rocketbox`) | **MIT** | Already used (avatars + animation FBX). | Raw redistribution allowed; attribution kept. |
| CodePawl PBR GLB conversion (`codepawl/rocketbox-avatars-glb`) | **MIT** | Already used (ten Business GLBs). | Same skeleton/bone names as the FBX clips. |
| three.js r164.1 (`vendor/three`) | **MIT** | Already vendored. | Loaders: GLTF, KTX2 (Basis transcoder via jsDelivr), FBX, Meshopt. |
| Rapier (`@dimforge/rapier3d-compat` 0.21) | **Apache-2.0** | Already loaded via CDN. | Physics only; no animation content. |
| Recast & Detour 0.44 | **zlib** | Already loaded via CDN. | Navmesh. |
| Poly Haven | **CC0** | Already used (HDRI, 3 PBR texture sets, three scanned furniture models). | API metadata recorded in the asset manifest. |
| Ready Player Me sample (`avatar.glb`) | RPM sample terms (review before commercial redistribution) | Fallback avatar only. | Flagged in `src/qa/asset-manifest.js`. |
| Mixamo (Adobe) | Adobe terms: free with an Adobe account, usable in projects, **raw asset redistribution not allowed** | Usable as *source* for extra mocap after a signed-in download + retarget, not for committing raw packs without checking terms. | Bone names differ (mixamorig:*), needs retarget onto Bip01. |
| Unreal Engine Game Animation Sample / MetaHuman Animator / City Sample | **Epic Games EULA** (content licensed for use in Unreal Engine projects; redistributing standalone assets outside UE is restricted) | **Reference only** for motion-matching/pose-search design, not for direct web redistribution. | Exporting UE assets to a web game needs a licence review. |
| Carnegie Mellon Graphics Lab Motion Capture Database | Free for use; cite the database (check exact terms before shipping) | Possible CCR/BVH source if a clean licence statement is archived. | BVH skeletons need retargeting. |
| Quaternius (CC0 packs), Kenney (CC0) | **CC0** | **Used** for the locomotion pack (`ebfcba90`): Universal Animation Library, humanoid Bip01-compatible retarget, CC0 1.0 recorded in `src/qa/asset-manifest.js` and `locomotion-clips.v1.manifest.json`. | Stylised mannequin source rig (no scanned faces); clips retargeted to the Rocketbox Bip01 rig. |

**Decision for the next ticket:** prefer a CC0 mocap library whose licence page explicitly allows commercial use and redistribution (archived in the asset manifest); avoid UE/MetaHuman assets unless the licence permits redistribution outside Unreal Engine.

## 7. Performance bottlenecks (from `docs/PERFORMANCE.md` and the live lab)

| Cost | Measured today | Notes |
| --- | --- | --- |
| Reticle boot / cast | Clip pack 7.54 MB transfer (7.19 MiB gzip) instead of ~80 MB FBX; 10 KTX2 mobile GLBs ~5.9 MB; KTX2 decode + 7.5 MB pack parse on first load, then IndexedDB `clips-v2` cache. | Boot measured in the room: `characters` mark 3.3–5.8 s on the phone with cached clips; first visit before the pack was 12.7–14.8 s. |
| Per-character draw/skin cost | 3 skinned meshes per character × 15–16 characters in `startup/all`; each skinned mesh skinned on CPU/GPU per frame; 175 morph targets per skinned mesh. | No LOD tiers; facial morph updates run per character every simulation tick (FaceRig has a cheap morph write, but all characters stay at LOD 0). |
| Animation evaluation | 34 actions pre-bound per character; only the active/idle actions run, but mixer evaluates 162 tracks per clip. | No animation budgeting or distance-based update skipping (`ee59505c`). |
| Memory | Room texture memory 117–136 MB (dominated by procedural materials, not the cast); per-character cloned materials for persona tinting. | Cast memory stays reasonable; morph target arrays are 175 floats per mesh. |
| Physics/nav | Rapier rigid bodies per character + Recast navmesh; fixed-step deterministic simulation. | Reaction physics is procedural spring math (no extra rigid bodies); no cloth solver. |
| Facial | 175 blendshape writes per character per tick; only the sampled face rig drives a handful of shapes. | Cheap at 15 people; will need LOD gating at larger crowd sizes. |
| Frame budget | LOW holds ~58–60 FPS on the target phone with 15–16 characters (docs/PERFORMANCE.md); Product focus view measured 207 draw calls / 278,869 triangles / 4 passes after the scanned pilot. | Character-specific budgets only exist as aggregate room numbers until `8575b17e`. |

## 8. Character Lab (`character-lab.html`) — what it does

- Loads the real cast through `RocketboxCast` (`format: glb`, `tier: mobile`, the same clip pack and fallback path as the room). No mock data.
- Renders the **rig validation table** (21 checks, PASS/FAIL badges, evidence text) live from the loaded skeleton, morph dictionaries, skin-weight attributes, derived interaction clips, the face test, the reaction physics test, the crowd LOD/variation test and the utility AI test; the current run reports **20 PASS / 1 FAIL (no authored IK helper bones)**.
- Lists the **ten models** (GLB, gender, height, triangles, blendshapes, bones), the **80 clips** (34 Rocketbox + 26 locomotion + 20 derived interaction slices; duration, track count, root-motion Y range, source/derived label), the **10 contextual interaction specs** (clip, hand, anchor kind, contact/body tolerances, play button), the **13 facial expression presets** (shape/mapped morphs, peak influence, active morphs, Show button), the **reaction physics presets** (hit chest/head/shoulder, push, stumble, fall, get-up, reset with Trigger buttons), the **crowd LOD & variation view** (tier table with per-profile budgets, simulated 16-body line counters, far-proxy count, variation per model) and the **utility AI view** (ten employee brains with routine, emotion, chosen goal, top scores, awareness and plan/interrupt totals).
- Plays any clip on any model with an orbit camera (drag to orbit, wheel to zoom), playback speed slider (0.1–2×), pause/play, skeleton overlay toggle and camera reset.
- Exposes `window.CHARACTER_LAB` (`ready`, `info()`, `audit()`, `models()`, `clips()`, `snapshot()`, `selectModel(name)`, `playClip(key)`, `setPlaying`, `setSpeed`, `setSkeleton`, `setOrbit`, `advance(seconds)`, `errors`) for tests and automation.
- Linked from the room's help sheet (**Character lab**) and `ONE_ROOM.openCharacterLab()`; never imported by `src/main.js`. The header links to `character-dashboard.html` (validation suite results, per-profile performance budgets and the LOW/MEDIUM/HIGH scalability table).
- Covered by `tests/e2e/character-lab.spec.js` (rig audit rows, ten models, 80 clips, captured vs combined labels, model swap + clip playback + mixer advance + speed + pause + skeleton overlay, facial, reaction, crowd and utility sections, help-sheet link) and `tests/e2e/character-validation.spec.js` (20-check validation suite, evidence screenshots, three-profile budget sweep and dashboard rendering).
- Live preview check (`character-lab.html?ci=1`): page READY with `info.format: metahuman-glb`, 10 chars, 81 bones, 80 clips (`locoSource: pack`, 20 interaction clips), all tracks bound, audit **21 checks / 20 PASS / 1 FAIL** (`RIG-14` IK helper bones); zero runtime errors.

## 9. Why these systems were not replaced

- The Rocketbox PBR GLB cast + compact clip pack already gives a full 81-bone rig, 175 blendshapes and a 7.5 MB first-boot budget with an IndexedDB cache — replacing it would cost payload and re-validation without a measured gain.
- The procedural IK layer (foot planting, heel-toe, seats, hand/keyboard contact) is covered by phases 01–12 CI tests with real measured percentiles; the new clip pack and locomotion tickets extend it rather than replace it.
- The FaceRig already consumes timed viseme timelines from the speech layer; the facial ticket extends the preset set and micro-animation on top of the same 175 shapes.

## 10. Recommended next work (roadmap order)

1. `ebfcba90` — done: licence-checked CC0 locomotion mocap clip pack + retarget build workflow.
2. `7f4a5d66` — done: unified locomotion state set (`docs/LOCOMOTION.md`).
3. `740f7efd` — done: contextual smart-object interactions (`docs/INTERACTIONS.md`).
4. `a0ea733b` — done: facial expression and micro-animation system (`docs/FACIAL_EXPRESSIONS.md`).
5. `8f63c4a9` — done: hit reactions, stumble recovery and secondary-motion physics (`docs/REACTION_PHYSICS.md`).
6. `ee59505c` — done: crowd LOD, simulation budgeting and character variation (`docs/CROWD_LOD.md`).
7. `2ec66f69` — done: utility routines and situational reactions for NPCs (`docs/UTILITY_AI.md`).
8. `8575b17e` — done: 20-check character validation suite and performance budget dashboard (`docs/CHARACTER_VALIDATION.md`).
