# Unreal Engine 5.9 handoff — native MetaHuman NPC (Noor Haddad)

**Status: NOT EXECUTED.** This document is the transfer plan for building the native Unreal Engine MetaHuman version of the browser NPC in `metahuman.html`. It was written in the FreeMilk iOS environment, where no Unreal Engine editor or desktop GPU is available. Nothing below is claimed as tested or PASS until it has been run in UE and recorded.

Target: Unreal Engine 5.9 / MetaHuman 5.9 (latest public release at the time of writing, 24 Dec 2026). MetaHuman Creator has been inside Unreal Engine since 5.6 and no longer runs as a standalone browser creator for new work; authoring needs desktop UE and an Epic Games account.

Official references:
- MetaHuman Creator in Unreal Engine — https://dev.epicgames.com/documentation/en-us/metahuman/metahuman-creator-in-unreal-engine
- Getting started — https://dev.epicgames.com/documentation/metahuman/getting-started-with-metahuman-creator-in-unreal-engine
- Creating a character — https://dev.epicgames.com/documentation/metahuman/creating-a-metahuman-character-in-unreal-engine
- Assembly — https://dev.epicgames.com/documentation/metahuman/assembly
- Python scripting for MetaHuman Creator — https://dev.epicgames.com/documentation/metahuman/metahuman-creator-python-scripting-in-unreal-engine
- Hardware requirements — https://dev.epicgames.com/documentation/metahuman/metahuman-hardware-requirements-in-unreal-engine

---

## 0. What already exists from the browser slice

| Browser artifact | Reuse in UE |
| --- | --- |
| Persona, goals, expertise, knowledge, relationships | `src/character/roster.js` (`ai-researcher` = Dr. Noor Haddad); copy into a Data Asset / DataTable |
| Mind logic | `src/metahuman/mind.js` — deterministic utility loop reusing the project's `NpcBrain`, memory facts extraction, emotion state, dialogue intents, optional LLM provider contract |
| Lip-sync viseme timeline | `src/metahuman/voice.js` `textToVisemes` (15 visemes) — can serve as a fallback timeline driver in UE before Audio2Face/Animator is wired |
| Hero look reference | `business-female-02` Rocketbox character screenshots (`docs/METAHUMAN_NPC.md` §3); use them as the art-direction reference for the MetaHuman face/hair/outfit (blonde bob, glasses, rust blazer, striped turtleneck) |
| Motion set reference | `assets/rocketbox/anim/f_*.max.fbx` — walk, idle, sit, stand, seated work, talk, listen, present |
| Test studio reference | `src/metahuman/stage.js` — desk 0.765 m, seat 0.495 m, slat wall, gradient cyclorama, sign, warm key / cool fill / cool rim / warm rim, ACES exposure 1.0 |
| Acceptance intent | `docs/METAHUMAN_NPC.md` §9; do not mark any row PASS until measured in UE |

Suggested project layout in UE:

```
Content/
  MetaHuman/NoorHaddad/          # assembled MetaHuman blueprint + assets
  Characters/NPC_Noor/           # AnimBP, IK Rig/Retargeter, physics asset, data assets
  AI/                            # BP_NPC_Noor_Brain + NoorProfile_DA
  Audio/                         # TTS/lipsync assets
  Levels/Studio_NPC_Lab/         # test studio
  Python/                        # editor bootstrap scripts (optional)
Config/
  DefaultEngine.ini, DefaultGame.ini, DefaultInput.ini
```

---

## 1. Install and create the MetaHuman (desktop UE 5.9)

1. Install Unreal Engine 5.9 via the Epic Games Launcher and include **MetaHuman Creator Core Data** in the install options.
2. Create a Blank project (C++ or Blueprint; C++ recommended if you will add the LLM HTTP client). Enable plugins:
   - **MetaHuman Creator**
   - **MetaHuman Animator** / **Live Link** (if doing capture-driven face/body animation)
   - **Python Editor Script Plugin** (optional, for repeatable setup)
   - Any audio-driven face / lipsync plugin you choose for step 4 (for example an Audio2Face-3D or runtime lipsync plugin; choose one and pin its version).
3. Content Browser → create a **MetaHuman Character** asset and open MetaHuman Creator.
4. Model **Noor Haddad** from the browser reference:
   - face/head sculpt and blend (female, middle-aged, glasses);
   - body proportions and height about 1.73 m;
   - skin tone, eyes, makeup/teeth;
   - hair: blonde bob (use a MetaHuman hair asset or a Fab groom compatible with MetaHuman);
   - outfit: rust/burgundy blazer over a striped turtleneck, dark trousers, dark shoes (MetaHuman wardrobe or Fab MetaHuman-compatible clothing).
5. Save the character asset and use **Assembly** to produce the game-ready MetaHuman blueprint/assets for the target quality level (Cine vs Game). Record the assembly settings.
6. Add the assembled MetaHuman to `Levels/Studio_NPC_Lab`.

**Acceptance for this step:** the assembled MetaHuman opens in the test level, matches the reference's identity (face, hair, glasses, blazer), and has a working face rig and body skeleton. Status: NOT EXECUTED.

---

## 2. Body rig and animation blueprint

1. Build an **IK Rig** for the MetaHuman skeleton and an **IK Retargeter** for the source clips you will use. Either:
   - retarget the existing Rocketbox FK clips (walk/idle/sit/stand/work/talk/listen/present) from Mixamo/Biped sources, or
   - use Epic's first-party animation library/Animations from Fab that already target the MetaHuman skeleton (preferred where available).
2. Create `ABP_Noor` with a state machine that matches the browser behaviour contract:
   - `Idle` (standing loop)
   - `Walk` (1.21 m/s root-driven or root-motion matched to capsule speed)
   - `Sit` (one-shot, about 1.4 s moving span) → `SitType` (seated desk loop)
   - `StandUp` (one-shot, about 1.4 s) → `Idle` / `Walk`
   - `Talk` (talking gestures, used while TTS/lipsync is active)
   - `Listen`
   - `Present` (hand gesture/review)
3. Fit the desk and seat to the animations: seat top **0.495 m**, desk top **0.765 m** (as in the browser stage). If the retargeted seated pose differs, adjust the chair/desk or add an IK offset — measure hand/foot/pelvis heights in the level and record them.
4. Add a `CharacterMovementComponent` capsule (radius ≈ 0.29–0.32 m, height ≈ 1.73 m) for the UE NPC; use simple NavMesh bounds around the stage if you want the same desk walk.
5. Replace or supplement with **MetaHuman Animator** motion capture only if you have capture hardware; otherwise the retargeted library clips are sufficient for this vertical slice.

**Acceptance:** in PIE, the NPC walks to the desk, sits, works, gestures while talking, stands and walks back, with feet on the floor, pelvis on the seat, and no visible slide/skating beyond the recorded threshold (state the threshold). Status: NOT EXECUTED.

---

## 3. Facial animation and lip sync in UE

Choose one path and record which one was used:

**A. Production path (recommended for AAA):**
- Use **MetaHuman Animator** for facial/body capture (head-mounted or single-camera) or **Live Link Face** for real-time face driving.
- For speech, generate voice with your TTS service, feed the audio into **Audio2Face-3D** (or your chosen runtime lipsync plugin) driving the MetaHuman face controls; use MetaHuman's audio-driven animation pipeline to bake a performance if real-time is not required.
- Map emotional expression targets onto MetaHuman face controls or a small set of Montages/Curves driven by the brain's emotion state (happy, curious, thinking, concerned, serious, neutral).

**B. Offline/fallback path:**
- Use the browser viseme timeline from `src/metahuman/voice.js` (15 visemes) as timing data and drive MetaHuman jaw/lip controls via an AnimBP or Control Rig. This is less accurate than Audio2Face but keeps the same contract.

**Acceptance:** speaking a known sentence shows audio and mouth shapes aligned (no more than a defined visible lag; state how it was measured), and each expression preset can be triggered from the brain. Status: NOT EXECUTED.

---

## 4. Voice conversation and AI brain

1. **Voice output:** bring your TTS service into UE (cloud via HTTP or an on-device voice). TTS must expose: text, audio stream/file, start/end events. Route the audio to the MetaHuman lipsync component and to the player speaker.
2. **Voice input:** either use engine speech recognition plugins or a speech-to-text HTTP endpoint; the browser page's push-to-talk microphone is the reference UX.
3. **Mind port:** recreate `HeroMind` as `UNoorMindComponent` (C++) or `BP_NoorMind`:
   - Use `NpcBrain`'s utility logic (needs: focus/energy/social; personality from `ai-researcher`; weighted schedule; four generic/desk/review/break/visit behaviours) as a deterministic fallback planner.
   - Memory: persistent facts (name, likes, dislikes, notes, role), last N turns, reflections. Persist with `SaveGame` or a JSON file; cap sizes (24 facts, 14 turns).
   - Emotion: valence/arousal/trust in [−1, 1]/[0, 1]; update on sentiment, questions, compliments, rudeness, personal disclosure; decay to baseline; drives expression and reply tone.
   - Goals: profile goals with an active goal rotating as work blocks complete.
   - Dialogue: local deterministic intent engine for offline; an **optional** asynchronous LLM provider (HTTP request with provider key stored as an environment variable/secret, never in content) that returns JSON `{ text, gesture?, expression?, action? }` and falls back to local on failure/timeout (8 s).
4. **Events/actions contract** (keep identical to the browser page):
   ```json
   { "text": "reply to speak", "lang": "en-US|fa-IR", "gesture": "Talk|Listen|Present|null", "expression": "neutral|friendly|happy|curious|thinking|concerned|serious|sad", "action": "sit|stand|walk|gesture|null" }
   ```
5. **Autonomy:** run utility decisions on a timer (initial delay ~15 s, then 5–10 s after each task); conversation pre-empts autonomy, returns the NPC to the conversation mark, and suspends decisions for ~9 s. Show the same debug data (needs, emotion, active goal, facts, recent decisions, current autonomous task) in a UE debug widget or `Display All` screen.

**Acceptance:** a typed/spoken question receives a spoken, lip-synced reply; name and preference are remembered across a level reload; autonomy resumes after conversation and walks the NPC to the desk/gesture; a failed LLM provider falls back locally. Status: NOT EXECUTED.

---

## 5. LOD and performance for the target UE hardware

1. Use the MetaHuman assembly LODs and Unreal's **Significance Manager** / per-actor LOD settings; define at least four tiers matching the browser's intent (Hero / Mid / Far / Crowd, about 100% / 50% / 20% / 6% triangles where the MetaHuman source allows).
2. Set UE scalability groups for LOW/MEDIUM/HIGH equivalents (shadow resolution, texture streaming pool, hair/groom quality, Lumen/Nanite fallbacks if targeting lower-end machines). Pin the UE version and plugins.
3. Keep to one shadow-casting key light shadow, reuse the studio set, avoid per-frame allocations in the mind tick, and update UI/debug widgets at 2 Hz.
4. Measure on the named target hardware:
   - `stat fps`, `stat unit`, `stat gpu`, `stat game`, `stat memory`
   - Unreal Insights or a 60 s capture while idle, walking, sitting, talking, and switching LODs.
5. Record results in a new `docs/METAHUMAN_NPC_UE.md`; only then change the corresponding PARTIAL item in `docs/METAHUMAN_NPC.md`.

**Acceptance:** recorded FPS/frame-time table per profile and hardware, with LOD tiers and triangle counts proven in UE. Status: NOT EXECUTED.

---

## 6. Test level: Studio_NPC_Lab

Port the browser stage as a lit UE level:

- floor with the hero riser and rings at the hero mark;
- gradient cyclorama/backdrop, slat accent wall behind the desk, backlit "NOOR / DIGITAL HUMAN LAB" sign, LED bars;
- desk top 0.765 m with monitor/keyboard/mug/books; task chair with seat top 0.495 m;
- lounge corner with plant, floor lamp (warm practical), low credenza;
- lighting: hemisphere/sky fill, warm key directional with shadows, cool fill, cool rim spot, warm rim spot; ACES/filmic exposure about 1.0;
- dust particles optional/quality-gated;
- a camera-rig or fixed cameras for Portrait / Full body / Face / Studio views (browser camera distances: portrait ≈ 2.4–2.6 m portrait phone / 1.65 m desktop, full ≈ 3.6 m, face ≈ 1.7 m phone / 0.9 m desktop, studio ≈ 4.4–6.6 m).

**Acceptance:** screenshots from the same four views match the composition intent; no cameras clip through geometry. Status: NOT EXECUTED.

---

## 7. Native acceptance checklist (use this to change PARTIAL → PASS)

Copy this table into an acceptance record and fill every row with evidence (screenshot path, captured video, log, measured numbers):

| # | Check | Required evidence | Status |
| --- | --- | --- | --- |
| U1 | UE 5.9 + MetaHuman Creator installed; project opens | editor version log, project settings | NOT RUN |
| U2 | Noor MetaHuman asset authored (face, body, skin, eyes, hair, outfit) | editor screenshots, asset path | NOT RUN |
| U3 | Assembled MetaHuman blueprint in Studio_NPC_Lab | PIE screenshot | NOT RUN |
| U4 | AnimBP: Idle, Walk, Sit, SitType, StandUp, Talk, Listen, Present | AnimBP graph screenshots + PIE video | NOT RUN |
| U5 | Seat/desk measurements (pelvis, feet, hands) within stated tolerance | numbers + tolerance | NOT RUN |
| U6 | Facial expressions driven by emotion state | screenshots/video per expression | NOT RUN |
| U7 | Voice output + lip sync (state pipeline and measured lag) | audio/video capture, lag measurement | NOT RUN |
| U8 | Local mind + persistent memory + autonomy loop | logs, reload test, decision log | NOT RUN |
| U9 | Optional LLM provider + fallback | success + forced-failure log | NOT RUN |
| U10 | LOD/significance switching and triangle counts | per-tier screenshot + stats | NOT RUN |
| U11 | FPS/frame-time per profile on named hardware | stat captures / Insights report | NOT RUN |
| U12 | Test video and technical report for the UE build | saved mp4 + `docs/METAHUMAN_NPC_UE.md` | NOT RUN |

What NOT to write: do not mark U1–U12 PASS from this handoff or from the browser self-test. The browser results in `docs/METAHUMAN_NPC.md` cover only the browser vertical slice.
