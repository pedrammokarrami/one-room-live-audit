# Animation asset sources, licences and compatibility (checked 22 Dec 2026)

No licensed clip is integrated in the build. The clips that run in the room are
still the procedural skeletal clips authored in `src/characters.js`. This note
records what was verified about the candidate sources, so a real clip can be
dropped in later with a known licence and a known skeleton, and so nothing is
claimed that was not checked.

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
  - 15 logical clips x 2 genders = 28 animation FBX files from
    `Assets/Animations/all_animations_max_motextr_{static,xy,xyz}`:
    Idle/Type (idle_neutral_01), Walk (walk_neutral_01), Run (run_neutral_01),
    StartWalk/StopWalk (walk_neutral_01), Sit (sit_down_chair_01),
    StandUp (sit_stand_up_chair_01), SitIdle (sit_chair_idle_neutral_01),
    SitType (work_table), Talk (gestic_talk_neutral_01), Listen
    (gestic_listen_neutral_01), Present/Interact (gestic_presentation_left_01),
    Turn (turn_left_90). Clip names in the engine: <Name>M / <Name>F.
- Rig measured by probe (`tools/rb-probe.html`): 3ds Max Biped, 81 bones on the
  character (`Bip01`, `Bip01_Pelvis`, `Bip01_L_UpperArm`, `Bip01_L_Calf`,
  `Bip01_L_Foot`...), 180.6 cm tall; the animation FBXs carry the same `Bip01`
  bone names, so clips bind on the character's own skeleton by name (no
  retarget step). Root X/Z (and root yaw on Turn) are zeroed so the capsule,
  NavMesh and seat anchor still own position and facing; walk/run speed is
  computed from the stripped root motion (measured 1.21 / 2.77 m/s).
- Textures are NOT imported (TGA 2048^2, 12 MB each): three slots
  (body / head / hair) are recoloured per identity by `RocketboxCast.getPalette`.
- Loaded live in the browser: 10 characters, 30 clips, 0 errors; states run
  (worker sitDown/Sit -> atStation/SitType, sitter seated/SitIdle, talker
  approach/Walk...).
- KNOWN MISMATCH: the Rocketbox seated clips put the pelvis at ~0.95 m (a
  higher chair than our 0.495 m seats; feet dangle ~0.2 m above the floor in
  the clip). The runtime lowers the body by `seatLift`
  (seat.y + 0.085*scale - 0.955*scale), which puts the pelvis on the seat but
  drives the feet of `work_table` into the floor and leaves them above it in
  `sit_chair_idle`. Not yet fixed: the seat pose needs either a higher-seat
  offset or an inverse-kinematics foot drop.
