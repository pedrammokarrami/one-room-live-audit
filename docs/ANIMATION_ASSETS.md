# Animation asset sources, licences and compatibility (checked 22 Dec 2026)

The first sections below are the original survey of candidate sources (Ready
Player Me, Mixamo, three.js examples). **The Microsoft Rocketbox cast is now
integrated** — read the UPDATE section at the end for what actually runs, the
root-track fix, the seated clips and the seat IK; the procedural clips in
`src/characters.js` remain only as the fallback. The snapshots in the survey
(procedural clips only, "not integrated") are kept as history, not as the
current state.

## Avatar rig the clips must run on

`assets/models/avatar.glb` is a Ready Player Me avatar (outfit material names
`Wolf3D_Outfit_Top` / `Wolf3D_Outfit_Bottom` / `Wolf3D_Outfit_Footwear`,
`Wolf3D_Headwear`, `Wolf3D_Head`). Measured in the browser:

- 67 bones, names without any prefix: `Hips`, `Spine`, `Spine1`, `Spine2`,
  `Neck`, `Head`, `HeadTop_End`, `LeftEye`/`RightEye`, `LeftShoulder`,
  `LeftArm`, `LeftForeArm`, `LeftHand` (+ 5 fingers × 4 joints per hand),
  `LeftUpLeg`, `LeftLeg`, `LeftFoot`, `LeftToeBase`, `LeftToe_End` (same on the
  right). This is the Ready Player Me / Mixamo humanoid naming.
- Height 1.873 m at scale 1 (hip bone y = 1.019, ankle y = 0.126, toe bone
  y = 0.036); rest pose is an A-pose facing +Z, left = +X.
- The clips are played by `THREE.AnimationMixer` on the `Wolf3D_Outfit_Top`
  SkinnedMesh (tracks `.bones[Name].quaternion` + `.bones[Hips].position`).

## Candidate 1 — Ready Player Me Game-Ready Animation Library

- Source: https://github.com/readyplayerme/animation-library (public repository,
  `readyplayerme` organisation, version 1.0.0, published June 2023, default
  branch `master`). GLB folder: `masculine/glb/…` and `feminine/glb/…`.
- Licence: `LICENSE.md` in that repository ("Ready Player Me Animation Library
  License, Copyright (c) 2023 Ready Player Me OÜ"), fetched and read:
  1. free for personal and commercial use;
  2. **licensed for use with Ready Player Me avatars** (our avatar is one);
  3. **may not be redistributed, sold or transferred to a third party, in
     whole or in part, without prior written consent** — this repository is
     public, so committing the FBX/GLB files here would be redistribution;
  4. modifications allowed, redistribution of modified clips still restricted;
  5. ownership stays with Ready Player Me.
- What the library actually contains (listed through the GitHub API): 200+
  motion-captured clips retargeted to the Ready Player Me masculine and
  feminine armatures, in `idle` (`M_Standing_Idle_001`, `M_Standing_Idle_Variations_001…010`,
  `F_…`), `expression` (`M_Talking_Variations_001…010`,
  `F_Talking_Variations_001…006`, `M/F_Standing_Expressions_…`), `locomotion`
  and `dance`. Each clip is a separate small GLB (about 90–520 KB).
- Compatibility: the clips are retargeted to RPM armatures, i.e. the same
  humanoid naming as `assets/models/avatar.glb` (see the rig above) and the
  README states they are meant for Ready Player Me avatars only. A clip would
  be loaded with `GLTFLoader`, its `AnimationClip` taken from
  `gltf.animations[0]` and played on the same mixer (track paths are bone
  names), replacing the clip of the same role.
- **Gap for this mission**: the library has no sitting, sitting-idle, sitting
  typing, stand-up, walking-to-sit or leaning-over-a-desk clips (only idle,
  expression, locomotion, dance). So it could replace *Idle*, *Talk* and
  *Walk/Run*, not the seated and desk clips the acceptance stages 3–8 are
  about.
- Not integrated: nothing was downloaded or committed (licence term 3, public
  repository), and no clip was played on the avatar in this session.

## Candidate 2 — Mixamo

- Source: https://www.mixamo.com (Adobe). FAQ "Mixamo | Common questions"
  (helpx.adobe.com/creative-cloud/faq/mixamo-faq.html, last updated 14 Sep
  2021), fetched and read: "Mixamo is available free for anyone with an Adobe
  ID… You can use both characters and animations royalty free for personal,
  commercial, and non-profit projects including: … Create video games."
- Mixamo has the clips this mission needs (Sitting, Sitting Idle, Typing,
  Walking, Turning, Standing Up, Looking Around, Looking at the phone,
  Talking…), on the Mixamo humanoid rig (same bone naming as the RPM avatar —
  RPM avatars are Mixamo-rigged, which is why the bone list above has the
  Mixamo names).
- **Not accessible from this session**: downloads need a signed-in Adobe ID
  (a browser login); the API is not public. Nothing was downloaded, so nothing
  was integrated or claimed.
- Licence note: the FAQ grants royalty-free use of characters *and
  animations* for games; Mixamo clips downloaded by the user can be committed
  only if the user's Adobe/Mixamo terms allow it (they are the user's licence,
  not ours).

## Candidate 3 — three.js examples

- `three.js` r164 ships `examples/models/gltf/Soldier.glb` and `Xbot.glb`,
  MIT-licensed repository. They carry `Idle`, `Walk`, `Run`, `TPose` (Soldier)
  and `Idle`, `Walk`, `Run`, `Sitting`, `Standing`, `Agreement`, `Punch`,
  `Death` (Xbot) on a different (Mixamo-derived) skeleton with its own bone
  names and proportions. They would need retargeting onto the RPM skeleton
  (different rest pose and bone lengths), and contain no typing / listening /
  working-at-desk clip. Not integrated.

## Retargeting evaluation

- A Ready Player Me animation-library clip needs **no retargeting**: both are
  the same RPM humanoid armature; only the mixer root/bone naming differs
  (our tracks are `.bones[Name]` on the SkinnedMesh; a glTF clip comes as
  `Name.quaternion` tracks for the armature scene — the names match the
  skeleton's bone names, `Hips` etc.).
- A Mixamo clip (if the user downloads one with the "Without Skin" option on
  a standard Mixamo skeleton) also shares the bone names, but its rest pose and
  bone lengths differ from the RPM avatar; it would need a retarget step
  (`SkeletonUtils.retargetClip`) with the avatar's own proportions, and its
  hips translation would have to be scaled by 1.78 / 1.873 for our seated and
  standing heights.
- Soldier/Xbot would need both a retarget and a name remap.
- **Procedural fallback is preserved**: `CharacterSystem.load()` builds every
  clip itself, and `LocomotionController` selects clips by name (with the
  seat-height variant suffix), so an external clip can replace any single clip
  by name without touching the behaviour state machines.

## What this means for the acceptance status

The mission asks for licensed clips if the procedural ones are poor. After the
Mission 04 pose rebuild the procedural clips are anatomically correct and
measured on the skeleton (feet on the floor, hips on the seat, hands on the
desk), but they are still authored, not motion captured. The two sources that
have real motion-captured clips verified for licence are Ready Player Me
(sitting clips missing) and Mixamo (needs the user's Adobe sign-in; full set).
Status: **investigated, licence verified, not integrated** — no claim of real
animation asset integration is made.



## UPDATE — Microsoft Rocketbox cast integrated (replaces the RPM avatar + procedural clips)

- Source: https://github.com/microsoft/Microsoft-Rocketbox (MIT licence, public).
  Downloaded into `assets/rocketbox/`:
  - 10 characters (`Assets/Avatars/Professions/Business_*`, `Export/<Name>.fbx`):
    Business_Male_01..06, Business_Female_01..04.
  - 16 logical clips x 2 genders = 32 engine clips loaded from 28 animation
    FBX files (the folder holds 32 files; StartWalk / StopWalk reuse the walk
    clip, Present / Interact reuse the presentation clip, and
    idle_look_around, sit_chair_idle_look_around and turn_right_90 are kept
    unused):
    Idle (idle_neutral_01), Type (work_table, standing at a table),
    Walk (walk_neutral_01), Run (run_neutral_01), StartWalk / StopWalk
    (walk_neutral_01), Sit (sit_down_chair_01), StandUp
    (sit_stand_up_chair_01), SitIdle (sit_chair_idle_neutral_01),
    SitIdleTable (sit_table_idle_look_around), SitType (sit_table_breathe_01),
    Talk (gestic_talk_neutral_01), Listen (gestic_listen_neutral_01),
    Present / Interact (gestic_presentation_left_01), Turn (turn_left_90).
    Clip names in the engine: <Name>M / <Name>F.
- Rig measured by probe (`tools/rb-probe.html`) and in the live page: 3ds Max
  Biped, 81 bones (`Bip01`, `Bip01_Pelvis`, `Bip01_L_UpperArm`, `Bip01_L_Calf`,
  `Bip01_L_Foot`...), native heights 180.1-182.3 cm (male) and 172.9-174.3 cm
  (female). The characters keep their real heights (FBX cm x 0.01): the
  animations were authored on the same Biped proportions, so a character
  normalised to a single height (the first pass scaled everyone to 1.80 m)
  would no longer fit the seated clips.
- **Root bone fixed.** The skin's skeleton list has 80 bones and omits the root
  `Bip01`; the first pass created the `AnimationMixer` on the SkinnedMesh, so
  every `Bip01.*` track was silently dropped — the pelvis stayed at the
  standing height (the live page measured ~0.95 m with the root track
  missing; the first pass's `sitRoot = 0.955` was that standing height, not
  the clip's seated height). The clips are now played through a mixer rooted
  at the character model, and the track filter includes every bone of the
  hierarchy (81).
  - `Bip01.position` is kept (X/Z zeroed): it carries the real vertical
    body motion — the sit clips lower the root from the standing pelvis
    (0.895 m male, 0.919 m female) to the seated one (0.591 m male, 0.610 m
    female), the stand-up clips raise it back.
  - `Bip01.quaternion` is kept only for the seated clips: their root carries
    the authored ~18 deg recline that the legs, hands and feet are posed in.
    For every other clip the root rotation is dropped (the Walk/Run sway, the
    90 deg yaw of Turn): the capsule, NavMesh and seat anchor own facing.
- **Seated clips chosen per seat.** Rocketbox authors its seated poses for a
  ~0.5 m chair with the soles on the floor. Desk seats (`deskTask`) select the
  seated-at-a-table clips with the `Table` seat suffix — `SitType`
  (sit_table_breathe_01) and the observe pause `SitIdle` ->
  `SitIdleTable` (sit_table_idle_look_around) — so the hands rest at the
  0.77 m desk. Armchairs, sofas and meeting seats play `SitIdle`
  (sit_chair_idle_neutral_01, hands on the lap). `Type` (non-seated workers
  at a station) plays work_table, the standing-at-a-table clip.
- **Seat lift read from the clips.** `RocketboxCast.load` measures the
  seated pelvis height from the clips (`sitRoot` 0.5939 m male / 0.6098 m
  female); the runtime lifts the body by
  `seatLift = seat.y + 0.085 * scale - sitRoot * scale`. The pelvis lands
  0.085 x scale above the seat surface (as the old procedural pose did).
- **Feet planted (two-bone IK).** A seated Rocketbox character's legs are a
  thigh -> calf -> foot chain (each child along its parent's +X). In
  `CharacterRuntime._plantFeet` (called from `_syncVisuals` while the seat
  factor is above 0) the thigh and calf are re-solved so the ankle reaches
  the floor at its own horizontal position, bending in the plane the clip
  already bends it in, and the foot keeps the clip's flat world orientation.
  This is what makes the 0.625 m armchair (a taller chair than the clip's
  ~0.5 m) extend the legs to the floor instead of leaving the feet dangling,
  and it also removes the 1-2 cm of sole sink on the shorter female models.
- **One-shot spans.** The Rocketbox Sit (2.9 s), StandUp (2.5 s), Interact
  (22.4 s) and walk clips include long settles or whole presentations; the
  controller times Sit / StandUp / Interact / StartWalk / StopWalk over the
  moving part of the clip (`ONE_SHOT_MAX` in `locomotion.js`: 1.4 / 1.4 /
  2.4 / 0.5 / 0.5 s), then cross-fades to the next clip.
- Textures are NOT imported (TGA 2048^2, 12 MB each): three slots
  (body / head / hair) are recoloured per identity by `RocketboxCast.getPalette`.
- Measured live in the app's browser (startup/all, LOW, 2026-12-23):
  - 10 characters, 32 clips, 0 runtime errors; 14 characters in the layout.
  - Standing: ankles 0.099-0.109 m, toes 0.003-0.010 m (soles on the floor),
    the hall's player and NPCs alike.
  - Desk seats (0.495 m): pelvis 0.580-0.581 m (male and female workers),
    ankles 0.104 m, toes 0.005-0.019 m; hands 0.771-0.775 m (male) /
    0.741-0.745 m (female) over the desk top (~0.75-0.77 m).
  - Meeting seats (0.495 m): pelvis 0.578-0.582 m, ankles 0.101-0.106 m,
    toes 0.005-0.019 m, hands 0.608-0.634 m on the lap.
  - Armchair (0.625 m): pelvis 0.712 m (0.087 above the seat), ankles
    0.106 m, toes 0.006-0.019 m (the IK extends the legs to the floor).
  - Every seating kind in startup/all (deskTask, armchair, meeting) sits and
    reaches `seated` within 6 s with 0 penetrations; the sitter sits down
    over `Sit` (no teleport larger than 0.13 m per 50 ms) and stands up.
- Known limits of the integrated cast:
  - No dedicated typing / keystroke clip exists in Rocketbox: `SitType` is
    the seated-at-table breathing idle (hands at the desk), not a recorded
    typing motion.
  - The seated clips recline the torso ~18 deg at the root (authored); the
    desk workers keep that recline.
  - No finger animation is kept (the hands are rigged but the clips' finger
    tracks are not filtered out only because they are part of the bone set;
    they are static).
  - The procedural RPM avatar + clips remain as the fallback if the Rocketbox
    cast fails to load (`CharacterSystem.load`).

## Final verification — seating acceptance (details and CI in `docs/ACCEPTANCE_M04.md`)

- In-app browser probes on the acceptance code (the published preview at
  that time was still from `fcbac95`, the code of `a895d8f`): one fresh page
  loaded **10 character protos and 32 clips** with 0 runtime errors; the
  seat-registry script over **all 34 layouts** found all seven seat kinds
  (deskTask 78, meeting 142, armchair 54, sofa 18, executive 2, office 2,
  conference 2), no seat shared by two people, every sitter with a seat on
  its anchor and every seat with an approach/exit; the **34-layout sweep**
  (switch → restage → 5 s simulate) reported 0 runtime errors,
  0 penetrations, 0 out-of-bounds, 0 non-finite, 0 inside furniture and
  **0 ungrounded in all 34 layouts**.
- The seating mechanics were probed again on the preview after another chat
  republished its uncommitted workforce work on top (the seat/IK code is
  unchanged): meeting 0.577 m pelvis over 0.495 m, feet 0.099–0.101 m, toes
  0.004–0.020 m; armchair 0.707 m over 0.625 m, feet 0.098–0.099 m, toes
  0.005–0.016 m; sofa 0.596 m over 0.52 m, feet 0.095–0.097 m, toes
  0.003–0.005 m; executive / office / conference 0.571 m over 0.495 m,
  feet 0.092–0.095 m, toes −0.001–0.003 m; anchors within 0.001 m;
  `group.rotation.y === ch.yaw`; `Sit` (1.85–2.65 s) → `SitIdle` → `StandUp`
  → `avoid`/`Walk` (stood at 24–36 s); 0 runtime errors.
- The definitive proof for the acceptance commit (`8735e1f`) is the CI run:
  **passed** — https://github.com/pedrammokarrami/one-room-live-audit/actions/runs/51334702317
  (pipeline 2/2: 34/34 layouts validated; e2e 25/25: dynamic 4, engine 5,
  layouts 3 with `LAYOUT SWEEP 34/34 PASS`, mission03 5, scenarios 8; the
  second job for the same commit also passed). See
  `docs/ACCEPTANCE_M04.md` §1 for the full result and the uploaded
  `playwright-results` artifact (46.5 MB: `results.json`, HTML report,
  `per-layout-report.json`, M03/S1–S8 screenshots, mission03 and scenarios
  videos). The branch has since moved on with two later workforce commits
  from another chat, outside this pass.


## Compact clip pack builder (ticket 9d4a96d4)

`tools/build-clip-pack.mjs` builds a compact, versioned animation clip pack without changing runtime loading yet:

1. starts `tools/serve.mjs` on a local port;
2. boots the real app in headless Chromium (Playwright, SwiftShader flags, `?quality=low`);
3. reads the adapted clip record the existing loader writes to IndexedDB (`oneRoomAssets` → `clips`, key `clips-v1:glb:<tier>`);
4. rewrites it as one compact binary file `<name>.pack`: `uint32 LE` JSON-header length, JSON manifest padded to 4 bytes (format, version, cache key, tier, clip list with track names/types/offsets, clip metrics, walk/run speeds), then a typed blob of every track's times and values. Compaction: constant tracks (static face bones, non-root position tracks) collapse to 2 keys; moving tracks of one clip share a single times array when their key times are equal; the track type is derived from the values/times ratio (4 = quaternion, 3 = vector) instead of the minified constructor name; quaternion values are stored as `int16` scaled by 32767 (`q16`, error < 3×10⁻⁵, scaled back without renormalisation so a rebuild from the cached tracks is byte-identical) while position values and times stay `Float32`;
5. validates all 34 clip keys (`Idle`…`TurnRight` × M/F), positive durations, track dimension/key-count consistency and the `Bip01.position` root track (X/Z zeroed, standing/seated Y in metre range);
6. gzips the pack into `<name>.pack` (the publish host rejects `.gz` files, so the runtime file carries the gzip stream under the `.pack` name; the uncompressed build stays beside it as `<name>.raw.pack`, target under 10 MB), writes `<name>.manifest.json` with SHA-256, source/gzip sizes, collapsed/moving track counts and a per-clip table (duration, tracks, static tracks, stored keys, bytes, root Y range), prints the table and appends it to the GitHub Actions step summary. The manifest carries no timestamp, so an unchanged clip set rebuilds to the same bytes.

`.github/workflows/clip-pack.yml` runs it on `ubuntu-latest` (path-filtered on the script, the workflow, `assets/rocketbox/anim/**` and `src/character/rocketbox.js`, plus `workflow_dispatch`), uploads `rocketbox-clips.v1.pack` and `rocketbox-clips.v1.manifest.json` as the `rocketbox-clip-pack` artifact, and commits both files back to the branch when they changed (`permissions: contents: write`). The committed pack (7,525,220 bytes of gzip) is what the app serves from `assets/anim-pack/`.

## Loader integration (ticket ec823052)

`RocketboxCast._loadClips` for the GLB cast now resolves its clips in this order:

1. **IndexedDB cache** under `clips-v2:glb:<tier>` (v1 records from before the pack are ignored and refreshed). Restored records still rebuild every track; track types are no longer read from the minified constructor name but from the data (`values.length === times.length * 4` = quaternion, `.position`/`.quaternion` suffix kept as a cross-check), which also fixes a latent v1 cache bug in the minified production build.
2. **Compact pack** `assets/anim-pack/rocketbox-clips.v1.pack` (gzip stream inside a `.pack` name, because the publish host rejects `.gz` files): fetched as one file; when the gzip magic `1f 8b` is present it is inflated with `DecompressionStream('gzip')` (a host that already set `Content-Encoding: gzip` hands over the inflated bytes). The header manifest is parsed, `format`/`version` and the binary bounds are checked, and each clip is rebuilt as an `AnimationClip` with `QuaternionKeyframeTrack`/`VectorKeyframeTrack`: `q16` values are scaled by `1/32767` (no renormalisation), static 2-key tracks keep their 2-key times, and moving tracks reuse the clip's shared times array. The manifest's `clipMetrics`, `walkSpeeds` and `runSpeeds` replace what the FBX parser would have measured. Verified contents: 34 clips, 5,508 tracks (539 collapsed static, 4,969 moving), key times and root motion identical to the FBX-derived tracks (`Bip01.position` X/Z zeroed, WalkM Y 0.864–0.898 m, SitIdleM Y 0.587–0.602 m).
3. **FBX fallback**: any failure in step 2 (`clip pack HTTP 404`, missing `DecompressionStream`, bad header/format, truncated blob, key-count mismatch, unexpected track) records `cast.clipPackError`, clears the partial clips and runs the unchanged 32-FBX path, which caches under `clips-v1:fbx:fbx`. The FBX sources are stored gzip-compressed in place inside their `assets/rocketbox/anim/*.max.fbx` files (83.3 MB → about 15.5 MB, converted and round-trip verified by `tools/compress-anim-fbx.mjs` in `.github/workflows/compress-anim.yml`) so the published site stays under its 100 MB limit; `loadFbxAsset` inflates a fetched FBX when the gzip magic is present and accepts a plain uncompressed one too, and `tools/serve.mjs` no longer gzips `.fbx` on the wire.

After a pack boot the restored tracks are written to IndexedDB as `{ version: 2, clips, clipMetrics, walkSpeeds, runSpeeds }`. `ONE_ROOM.charactersInfo.cast` exposes `clipSource` (`pack` | `cache` | `fbx`) and `clipPackError`. First-boot clip transfer is the pack request: 7.54 MB (under the 10 MB target). `tests/e2e/clip-pack.spec.js` checks the pack boot (34 clip names, durations, track types/key counts, walk/sit root motion, zero FBX requests, pack transfer < 10 MB, v2 cache record) and the FBX fallback when the pack returns 404.

## Locomotion mocap clip pack (ticket ebfcba90)

`tools/build-locomotion-pack.mjs` adds a second, versioned clip pack with the locomotion set the mission asks for, from licence-checked CC0 humanoid animation:

- **Source:** Quaternius **Universal Animation Library** (standard free pack, author Quaternius) — licence **CC0 1.0** (`https://creativecommons.org/publicdomain/zero/1.0/`), pack page `https://quaternius.com/packs/universalanimationlibrary.html`. The build reads the glTF mirror `https://github.com/J-Ponzo/gltf-universal-animation-library` pinned to commit `e24c23cf2a1323488a3faa226ea7ea21f644b73e` (`glTF/AnimationLibrary_Godot_Standard.gltf` + `.bin`), so every build is byte-reproducible and the licence/provenance is recorded in `assets/anim-pack/locomotion-clips.v1.manifest.json` and `src/qa/asset-manifest.js`.
- **Retarget:** the script reads the target Rocketbox Bip01 rest rig straight from `assets/metahuman/mobile/business-male-01.glb` / `business-female-01.glb` (81 bones, `Bip01` rest height 0.8952 m / 0.9233 m), samples each Quaternius clip at 30 fps, and retargets in world-space delta form: `q_target_world(t) = (q_src_world(t) · q_src_world_rest⁻¹) · q_target_world_rest` for 22 body bones (`DEF-*` → `Bip01_*`) plus 30 finger bones (5 digits × 3 segments per hand), converted back to parent-local rotations top-down. Hip vertical delta becomes the `Bip01.position` Y root track (X/Z zeroed, scaled to the target hip height); `Bip01.quaternion` keeps the GLB rest orientation. Face bones stay at rest.
- **Clips (13 logical × M/F = 26 keys, 54 tracks each, 1,404 tracks total: 696 collapsed static, 682 moving):**

| Logical clip | Kind | Duration (s) | Source / derivation |
| --- | --- | --- | --- |
| `Jog` | captured | 0.92 | `Jog_Fwd_Loop` (in-place jog cycle) |
| `Sprint` | captured | 0.67 | `Sprint_Loop` (in-place sprint cycle) |
| `CrouchIdle` | captured | 2.92 | `Crouch_Idle_Loop` (crouched idle) |
| `CrouchWalk` | captured | 2.00 | `Crouch_Fwd_Loop` (crouched walk cycle) |
| `JumpStart` | captured | 1.33 | `Jump_Start` (take-off) |
| `JumpAir` | captured | 2.50 | `Jump_Loop` (airborne loop) |
| `JumpLand` | captured | 1.25 | `Jump_Land` (landing) |
| `WalkBack` | derived | 1.33 | `Walk_Loop` time-reversed |
| `StrafeLeft` | derived | 1.33 | `Walk_Loop`, leg chain yawed +90° in world space, torso facing forward |
| `StrafeRight` | derived | 1.33 | `Walk_Loop`, leg chain yawed −90° in world space, torso facing forward |
| `Accel` | derived | 0.55 | `Idle_Loop` → `Jog_Fwd_Loop` blend (0.55 s ease) |
| `Decel` | derived | 0.65 | `Jog_Fwd_Loop` → `Idle_Loop` blend (0.65 s ease) |
| `Stumble` | derived | 1.33 | `Walk_Loop` + procedural forward torso lean (0.26 rad) and hip dip (−0.05 m) |

The free pack has **no captured** backward walk, strafe, acceleration, deceleration or stumble clips, so those six are derived from captured Quaternius loops and labelled `combined · …` (`derived` field in the pack manifest, `clip.derived` / `clip.sourceClips` in the loader, `Source` column in Character Lab). Captured clips keep `source · <Quaternius clip>`.

- **Pack:** same `one-room-clip-pack` v1 binary layout as the base pack (`uint32 LE` header length | 4-byte-padded JSON manifest | typed blob; q16 quaternions, Float32 root positions and times, 2-key static collapse, shared times per clip), gzipped into `assets/anim-pack/locomotion-clips.v1.pack` (506.7 KiB raw → **194.0 KiB gzip**, sha256 `6cacae2588a00d044950d3937043522e6eca515e83017f4ee4fdffd98f1a2987`), with `locomotion-clips.v1.manifest.json` recording provenance, capture map, sizes and validation. Root Y ranges are in metre range: standing loops 0.846–0.949 m, crouch 0.453–0.529 m, jump land 0.423–0.933 m. The builder validates all 26 keys, every track node against the target rig, q16/f32 encodings and key counts, and the 1.5 MB gzip budget.
- **Workflow:** `.github/workflows/locomotion-pack.yml` runs the builder on `ubuntu-latest` (path-filtered on the script and workflow, plus `workflow_dispatch`, no npm install), uploads the pack + manifest as the `locomotion-clip-pack` artifact and commits them back to the branch when they changed.
- **Loader:** `RocketboxCast._loadClips` merges `locomotion-clips.v1.pack` on the GLB path only — after a compact-pack boot (before returning) and after a cache restore — through the same `fetchClipPack` + `decodeClipPack` path (gzip sniffed, format/version/bounds checked, q16/f32 rebuilt). `cast` info exposes `locoSource` (`pack` | `none` | `pending`), `locoPackError` and `locoClips`; a missing or invalid locomotion pack only sets `locoPackError` and leaves the 34 base clips working. The locomotion clips are **not** written into the IndexedDB base clip cache (`clips-v2:glb:<tier>` still stores 34 clips), so `tools/build-clip-pack.mjs` rebuilds the base pack unchanged. The FBX fallback path keeps its 34 clips and sets `locoSource = 'none'`. Root causes/limits: the derived strafes and stumble are approximations built from the walk cycle (marked combined), not captured performances; no crawl, fall, slide, climb/vault/mantle, stairs/slope or swim clips yet.
- **Tests:** `tests/e2e/clip-pack.spec.js` (60 clips total, locomotion pack loaded under 1.5 MB, base cache still 34, FBX fallback still 34 with `locoSource: none`), `tests/e2e/character-lab.spec.js` (60 clip rows, captured vs combined labels, 15 PASS / 1 FAIL audit) and `tests/e2e/metahuman-cast.spec.js` (60 clips).
