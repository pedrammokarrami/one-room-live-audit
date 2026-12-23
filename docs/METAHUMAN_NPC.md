# Mission 07 — Production-Quality MetaHuman NPC

**Status: PARTIAL — browser vertical slice verified live; native Unreal Engine MetaHuman runtime not executed in this environment.**
Checked 24 December 2026 · Branch `feature/mission-06-autonomous-workforce` (new files only; the main ONE ROOM page, runtime and existing assets were not modified).

> **خلاصهٔ فارسی**
> - محیط اجرا یک آیفون با اپ FreeMilk (WKWebView) است؛ Unreal Engine روی آن نصب نیست و از داخل مرورگر هم قابل اجرا نیست. آخرین نسخهٔ عمومی در زمان بررسی **Unreal Engine 5.9 / MetaHuman 5.9** است و **MetaHuman Creator از UE 5.6 به‌بعد داخل خود ادیتور** قرار دارد (نیازمند UE دسکتاپ و حساب Epic).
> - به‌جای ادعای ساخت MetaHuman بومی، یک **برش عمودی قابل اجرا در مرورگر** ساخته شد: کاراکتر رسمی **Microsoft Rocketbox Business_Female_02** با بافت‌های PBR واقعی (نسخهٔ GLB دارای ۱۷۵ بلندشپ صورت، ویزیم‌ها و ARKit)، چهار سطح LOD (۸۶۴۰ → ۴۵۱۲ → ۱۹۸۸ → ۷۹۷ مثلث)، هشت کلیپ رسمی Rocketbox و صحنهٔ استودیوی واقعی.
> - **دستاوردهای تأییدشده روی دستگاه:** رندر و انیمیشن اسکلت (۸۱ استخوان)، حالات چهره (ARKit)، همگام‌سازی لب متنی با ۱۵ ویزیم، صدای گفتار مرورگر (SpeechSynthesis) و ورودی میکروفون در مرورگر، حافظهٔ ماندگار، احساسات، اهداف، تصمیم‌گیری مستقل با موتور سودمندی `NpcBrain`، تعویض LOD، دویدن بنچمارک (روی هر سه پروفایل LOW/MEDIUM/HIGH در نمونه‌های ۵–۶ ثانیه‌ای حدود ۶۰ FPS)، ضبط ویدئوی MP4 از بوم (۵۳۸ کیلوبایت برای ۱٫۵ ثانیه) و خودآزمون ۹ بخشی (۸ PASS، ۱ PARTIAL مربوط به UE).
> - **آنچه انجام نشده:** ساخت MetaHuman در MetaHuman Creator، انیمیت صورت/بدن با MetaHuman Animator، لیپ‌سینک مبتنی بر موج صوتی (Audio2Face-3D)، LODهای UE و تست FPS در UE. این موارد در `ue/MetaHumanNPC/HANDOFF.md` مشخص شده‌اند و **PASS اعلام نشده‌اند**.
> - **محدودیت صادقانه:** کیفیت بصری از یک مانکن ساده بسیار بالاتر است، اما به MetaHuman بومی UE (موهای رشته‌ای Groom، پوست Subsurface، GI) نمی‌رسد. زمان بارگذاری اولیه روی این شبکه در حالت فعال حدود ۸ تا ۱۲ ثانیه (بسته به کش) و در حالت پس‌زمینه حدود ۵۹ ثانیه اندازه‌گیری شد.
> - فایل اجرایی: `metahuman.html` · گزارش زنده در خود صفحه (دکمهٔ Report) · تست Playwright: `tests/e2e/metahuman.spec.js` · راهنمای UE: `ue/MetaHumanNPC/HANDOFF.md`.

---

## 1. Environment feasibility

### 1.1 What was checked

| Item | Finding | How it was established |
| --- | --- | --- |
| Host | FreeMilk iOS app (WKWebView), iPhone, iOS 18.6 user-agent, 393×852 @ DPR 2, orientation portrait | Live probe inside the running page (`METAHUMAN.probe`) |
| Hardware exposed to the page | Apple GPU via WebGL2 (`ANGLE`/WebKit), 4 logical cores, device memory class not exposed, no desktop GPU, no shell | Live WebGL probe (`WEBGL_debug_renderer_info`, `navigator.hardwareConcurrency`) |
| Unreal Engine installed | **No UE process or editor is exposed to this project**; Unreal Engine cannot run inside this iOS sandbox. Not a UE test machine. | Environment inspection + live probe |
| Current public UE / MetaHuman | **Unreal Engine 5.9 / MetaHuman 5.9** is the latest release found (10 Dec 2026); UE 5.8 shipped June 2026 | Public search results checked 24 Dec 2026 |
| MetaHuman Creator access | **Integrated into Unreal Engine since UE 5.6** (June 2025) as the MetaHuman Character Editor; the legacy browser app was wound down in 2026. Authoring/exporting needs desktop UE and an Epic Games account. | Epic documentation: [MetaHuman Creator in Unreal Engine](https://dev.epicgames.com/documentation/en-us/metahuman/metahuman-creator-in-unreal-engine) |
| Browser capabilities | WebGL2, WebGPU present, SpeechSynthesis, SpeechRecognition, MediaRecorder (MP4/AVC1), `canvas.captureStream`, WebAudio, secure context, online | Live probe (`METAHUMAN.probe.apis`) |

### 1.2 Feasibility verdict

- **Native Unreal path:** feasible in principle, but **not executable here**. It requires a desktop with Unreal Engine 5.9 (with the MetaHuman Creator plugin and MetaHuman Creator Core Data), MetaHuman Animator/Live Link hardware for capture, and an Epic account. The exact transfer path is written down in `ue/MetaHumanNPC/HANDOFF.md`; it has **not** been run and is marked accordingly.
- **What was built instead:** a runnable browser vertical slice that uses official MIT-licensed Microsoft Rocketbox assets, real PBR textures, real face blendshapes, real motion files and a real local AI brain. It is labelled everywhere as a **browser vertical slice**, never as an Unreal MetaHuman build.
- **Why this is not "from scratch":** no engine, animation library, voice stack or AI framework was invented. Three.js r164, the project's existing `NpcBrain`, browser SpeechSynthesis/SpeechRecognition/MediaRecorder, official Rocketbox characters/clips and the CodePawl MIT GLB conversion are reused.

---

## 2. Deliverables and how to run

| Deliverable | Path / link |
| --- | --- |
| Runnable build (open in the preview) | `https://one-room-efek--preview.freemilk.app/metahuman.html` (or `?quality=low|medium|high`) |
| Page source | `metahuman.html`, `metahuman.css`, `src/metahuman/` |
| Hero asset (LOD0, LOD1, LOD2, LOD3) | `assets/metahuman/business-female-02*.glb` (MIT, see §3 and `assets/metahuman/LICENSE-ROCKETBOX.md`) |
| Official motion clips | existing `assets/rocketbox/anim/f_*.max.fbx` (MIT, unchanged) |
| In-app self-test & report | **Report** button in the top bar (runs the 9-check suite live) |
| In-app test video | **Perf → Record test demo** (~45 s scripted demo, MediaRecorder MP4/WebM, preview + "Save video to Files") |
| Automated Playwright spec | `tests/e2e/metahuman.spec.js` (records video via Playwright; runs in the existing CI job after a push) |
| Technical report | this file |
| Unreal Engine 5.9 handoff | `ue/MetaHumanNPC/HANDOFF.md` |
| Asset credits | `assets/metahuman/README.md`, `assets/metahuman/LICENSE-ROCKETBOX.md` |
| Reproducibility probes | `tools/mh-probe.html` (GLB inventory), `tools/mh-rig-probe.html` (rig/clip contract) |

The build is purely additive: no existing ONE ROOM file (`index.html`, `src/main.js`, `src/character/**`, existing assets, tests or CI) was edited. Existing uncommitted work on the branch was left untouched.

### 2.1 Page controls

- **Views:** Portrait, Full body, Face, Studio. Drag the canvas to orbit, wheel/pinch to zoom.
- **Motion rail:** Idle, Talk, Listen, Gesture, Walk, Sit at desk, Stand up (plus expression buttons: Happy, Curious, Thinking, Concerned, Serious, Neutral — horizontally scrollable on a phone).
- **Chat dock:** type or use the microphone button (SpeechRecognition where available; the text field is always available). Suggested prompts are bilingual.
- **Mind panel** (mobile: **Mind** button): valence/arousal/trust, needs (focus/energy/social), active goal, autonomy status, persistent memory, recent utility decisions, counts, "Forget memory".
- **Perf panel** (mobile: **Perf** button): FPS, p95 frame, LOD, triangles, draw calls, camera distance, quality profile, LOD override, TTS/autonomy toggles, 8 s benchmark, record/stop demo.
- **Feasibility / Report** dialogs show the live probe and test results.

---

## 3. Character, appearance and rig

### 3.1 Hero asset and licences

| Asset | Source | Licence | Notes |
| --- | --- | --- | --- |
| `Business_Female_02` PBR glTF + 3 LODs | Microsoft Rocketbox (`microsoft/Microsoft-Rocketbox`, commit `0943055…`) converted by CodePawl's `rocketbox-avatars-glb` dataset | MIT (Rocketbox); conversion notes in `assets/metahuman/README.md` | PBR colour + normal maps, hair/eyelashes alpha cutout, 175 blendshapes, same Bip01 skeleton |
| 8 motion clips (`f_idle_neutral_01`, `f_walk_neutral_01`, `f_sit_down_chair_01`, `f_sit_stand_up_chair_01`, `f_sit_table_breathe_01`, `f_gestic_talk_neutral_01`, `f_gestic_listen_neutral_01`, `f_gestic_presentation_left_01`) | Microsoft Rocketbox animation library | MIT | Already present in `assets/rocketbox/anim/`; not modified |
| Three.js r164, GLTFLoader, KTX2Loader, MeshoptDecoder, FBXLoader | three.js | MIT | loaded from jsDelivr via the page import map |
| Studio, lighting, monitor UI, sign, floor | generated in code (`src/metahuman/stage.js`) | project | no external textures |

**What the hero includes:** face, body, skin, eyes, hair, glasses, blazer, turtleneck, trousers and shoes from the authored Rocketbox character, with real PBR maps (body colour/normal, head colour/normal, hair/eyelash RGBA cutout, glasses RGBA + normal). 7 texture maps are bound on LOD0 (four meshes: body, head, hair/eyelash, glasses).

**Fixes made to the converted asset at runtime (not by editing files):**
- The conversion left the `f015_glasses` material opaque even though its map is the RGBA `f015_glasses_opacity_color` texture; the lenses painted over the eyes. The loader restores alpha blending (`transparent`, `depthWrite=false`, `alphaTest=0.02`) for the glasses. Before/after was checked visually: eyes now show through the frames.
- Material roughness/env intensity were tuned slightly for the studio rig (head 0.6, body 0.78, glasses 0.32).
- Lighting was reduced after the first screenshot (key 2.35 → 1.95, fill 0.85 → 0.62, exposure 1.08 → 1.0) because the skin was washing out.

### 3.2 Rig contract (measured, not assumed)

Measured with `tools/mh-rig-probe.html` and live `METAHUMAN.info()`:

- Hierarchy: `gltf.scene → Bip01 (Object3D armature, scale 0.01, rest y 0.923, quaternion [0,-0.707,0,0.707]) → Bip01_Pelvis → …` with **80 skeleton bones + the `Bip01` armature node = 81 animated nodes**.
- `Bip01` is not in `skeleton.bones` (same situation as the project's FBX cast). The mixer is rooted at `gltf.scene`, so tracks bind by node name and the armature's tracks are included.
- Clip adaptation (in `src/metahuman/hero.js`):
  - `Bip01.position`: X/Z zeroed, Y multiplied by 0.01 (the armature object's own scale does not scale its position in its parent).
  - `Bip01.quaternion`: kept for **every** clip. The GLB armature's root orientation differs from the FBX cast; dropping it breaks Idle/Walk. Verified by comparing world bone positions across strategies (walk head y 1.501 m, one foot at 0.105 m, the other lifted at 0.242 m).
  - Child bone `.position` values kept in centimetres (the armature's 0.01 scale converts them); `.scale` tracks dropped.
  - Unmatched helper nodes are dropped (`Bip01_Footsteps`, `MotionExtractionHelper`).
- Height 1.729 m; model faces +Z in the default standing pose.

### 3.3 LOD ladder

| Tier | File | Triangles | Share | Textures | Selected when |
| --- | --- | --- | --- | --- | --- |
| LOD0 Hero | `business-female-02.glb` | 8,640 | 100% | WebP colour + normal | Close/portrait on HIGH/MEDIUM; never on LOW |
| LOD1 Mid | `business-female-02_lod1.glb` | 4,512 | 50% | KTX2/Basis | LOW close/portrait; MEDIUM/HIGH mid distance |
| LOD2 Far | `business-female-02_lod2.glb` | 1,988 | 20% | KTX2/Basis | Mid/far distance; LOW full-body |
| LOD3 Crowd | `business-female-02_lod3.glb` | 797 | 6% | KTX2/Basis | Wide/studio distance |

All tiers keep the 175 blendshapes. LOD2/LOD3 are streamed after the first interactive frame to shorten time-to-first-frame; the face controller refreshes its morph lookup tables when they arrive (`FaceController.refreshLookups`). Each tier has its own `AnimationMixer` and action table; switching copies the current action time and re-applies the current face pose.

### 3.4 Honest visual assessment

- **Better than a placeholder:** a recognisable, authored person with real face/skin/clothing textures, glasses transparency, hair cutout, actual facial geometry deformation and real body motion. The close-up shows eyes, lips, brows and a speaking mouth.
- **Below a native UE MetaHuman:** no strand-based Groom hair (hair is an alpha-cutout card), no Subsurface Profile skin scattering, no ray-traced GI, no MetaHuman teeth/tongue/eye shading model, and the source textures are from the Rocketbox library (soft when inspected at extreme close-up). The LODs and KTX2 textures also soften detail on LOW.
- **Not claimed:** "AAA parity". It is a production-style vertical slice built from ready MIT assets.

---

## 4. Animation, facial rig and lip sync

### 4.1 Body animation

| Logical clip | Rocketbox source | Behaviour in this build |
| --- | --- | --- |
| Idle | `f_idle_neutral_01` | default standing loop; breath and small weight shifts |
| Walk | `f_walk_neutral_01` | plays while the root moves to the desk/seat or on the walk demo; time-scale follows real speed (`speed / 1.21 m/s`, clamped 0.55–1.45) |
| Sit | `f_sit_down_chair_01` | one-shot, timed over the moving span (1.4 s), then SitType |
| StandUp | `f_sit_stand_up_chair_01` | one-shot, timed to 1.4 s, then Walk back to the mark |
| SitType | `f_sit_table_breathe_01` | seated at the desk (0.495 m chair, 0.765 m desk top); hands at the desk |
| Talk | `f_gestic_talk_neutral_01` | plays during every spoken reply |
| Listen | `f_gestic_listen_neutral_01` | Listen action and while waiting |
| Present | `f_gestic_presentation_left_01` | Gesture action and autonomous review behaviour |

Only clips that are actually played are loaded (8 × FBX, fetched in parallel). One-shots are timed by the controller, not by the FBX's trailing settle frames. The hero has no physics capsule or collision in this scene; the stage is a controlled test studio, not a walkable level.

### 4.2 Facial rig

- **175 blendshapes** per mesh, carried by all four meshes. The page uses:
  - 15 Rocketbox visemes (`AA_VI_00_Sil` … `AA_VI_14_U`)
  - ARKit shapes (`AK_01…52`) for expressions, brows, smile, frown, squint, eye look, jaw and blinks
- **Expressions:** neutral, friendly, happy, excited, curious, thinking, concerned, serious, sad, listening. `happy` reaches peak influence 0.699 (`MouthSmileLeft/Right` + cheek squint); `concerned` reaches 0.637 (`BrowInnerUp`, `MouthFrown`). Mood is mapped automatically from the emotion state (valence/arousal).
- **Blinking:** automatic 2–5.4 s schedule, 65 ms close / 135 ms open, 22% double-blink chance, using `EyeBlinkLeft/Right`.
- **Gaze:** ARKit eye-look shapes with saccade targets every 1.1–3.5 s, gentle pointer following on canvas hover/drag, "thinking" gaze up-left, "concerned/sad" gaze down.
- **Head/body:** head motion comes from the authored motion clips; no extra face bone rig or jaw bone is driven (all facial motion is morph-based).

### 4.3 Lip sync (text-driven, honest scope)

- `src/metahuman/voice.js` converts the reply text into a timed viseme sequence (`textToVisemes`): 15 visemes, digraph rules (`th, sh, ch, ph, oo, ee, ar, …`), Persian letter mapping, word gaps and punctuation pauses, ~70–108 ms per phone at rate 1.0. A test sentence yields 27 segments / 3.94 s.
- The face controller samples the timeline from utterance start, smoothly blends the active viseme (weight ~0.9), adds a small `JawOpen` component on open vowels, and stops on utterance end or timeline end. `onstart`/`onend` come from the real SpeechSynthesis utterance; `onboundary` is forwarded but not required.
- If TTS is unavailable, blocked or silent (headless/test), the same timeline runs as a **silent lip-sync fallback** (the status line says so; `source` becomes `silent-fallback`).
- **Limit:** this is **not** audio DSP on the rendered waveform. It does not analyse microphone input or the synthesised voice signal. MetaHuman Animator / Audio2Face-3D is required for waveform-accurate lip sync in Unreal; the handoff covers it.

---

## 5. Voice, AI brain, memory, personality, goals, emotions and autonomy

### 5.1 Voice I/O

- **Output:** browser `speechSynthesis`. Voice selection prefers Samantha / Google US English / Microsoft Aria-type voices for English and Persian voices for Persian text. Live probe selected **Samantha**; a reply with a 5.27 s viseme timeline finished in **5.39 s** on the utterance `end` event. SpeechSynthesis was unavailable/blocked only in background/static testing, where the fallback ran.
- **Input:** `SpeechRecognition` / `webkitSpeechRecognition` when the browser exposes it (the iPhone probe reports it available). One shot, 9 s timeout, language chosen from the text field's script; the transcript is sent as a normal chat message. If unsupported or refused, the text field works and the mic button is disabled with a title explaining why. The mic UI was not exercised by voice here (no spoken audio environment); text input and TTS were.
- **Bilingual:** Persian input gets Persian replies and Persian TTS language code (`fa-IR`), English input gets English. Memory extraction understands both scripts.

### 5.2 Local dialogue engine and optional provider

- Local replies are intent-based (greeting, identity, work/goal, feelings, memory, capabilities, technical, thanks, goodbye, compliment, insult, joke, commands: sit/stand/walk/gesture/smile/concerned/think; plus personal facts). Replies are generated from live state: mood, needs, active goal, knowledge bullets, expertise and recalled facts. Text length is capped for TTS.
- A host may register an asynchronous LLM planner through `METAHUMAN.setLLMProvider(fn)`. The provider receives persona, emotion, needs, active goal, facts/reflections/last turns and returns `{text, gesture?, expression?, action?}`. It is optional; 8 s timeout; malformed output or errors fall back to the local reply and are recorded in `providerInfo.failures`. **No provider is configured in this build; no cloud call is made; no API key lives in the page.**
- This is not a general-purpose LLM. It is a deterministic local conversational layer with an LLM hook, and it says so in the report and handoff.

### 5.3 Mind: reuse of the existing `NpcBrain` + conversational layer

`src/metahuman/mind.js` (`HeroMind`) wraps the project's existing `NpcBrain` (`src/character/ai/brain.js`) with the authored `ai-researcher` profile from `src/character/roster.js` (cloned, so the roster is untouched):

| Mission requirement | Implementation | Status |
| --- | --- | --- |
| Personality | `NpcBrain.personality` (curiosity, focus, sociability, pace, diligence, precision, creativity, empathy, stress) + persona goals/expertise/knowledge | verified via summary/UI |
| Goals | Profile goals, an active goal that advances with completed work blocks; commands and replies reference it | verified in chat ("What are you working on?" uses active goal) |
| Emotions | Valence/arousal/trust updated by sentiment, questions, compliments, rudeness and personal disclosure; decays toward baseline; drives expression, mood label, TTS-friendly wording | verified in summary/UI and self-test |
| Memory | Short-term turns (last 14) + persistent facts in `localStorage` (`metahuman.noor.memory.v1`, max 24 facts), facts extraction for name/likes/dislikes/notes/role in English and Persian, periodic reflection, recall queries, "Forget memory" | verified live: name + "old cameras" stored and recalled; persisted design documented |
| Decision-making | `NpcBrain.chooseActivity` utility engine over the profession task library (focus, review, break, visit, station tasks), weighted by personality, needs, schedule phase, cooldowns and deterministic noise; decisions logged | verified in self-test (utility decision "start (focus)", 1 decision) and live room state |
| Autonomous interaction | After a quiet period the NPC chooses a task and performs it: walks to the desk and sits/works (SitType), stands and presents, takes a lounge break on the stage, or walks the floor; conversation pre-empts and returns her to the mark; loop can be paused in Perf | verified live: status changed to "Autonomous work …" and she sat at the desk; self-test exercises decision start |
| Relationships | `NpcBrain.relationships` (colleagues/topics/strength) exposed in summary | data present; not used for dialogue |
| Performance/needs | `NpcBrain.needs` focus/energy/social shown in Mind panel and reflected in replies | verified via UI/summary |

### 5.4 Behaviour mapping used by autonomy

| Brain intent | Place | Body performance |
| --- | --- | --- |
| focus | desk | Walk to the 0.495 m seat, Sit one-shot, SitType loop (seated work) |
| review / inspect | station / deskStand | Ensure standing at home, Present gesture, return to Idle |
| break | lounge | Ensure standing at home, Idle (breathing/looking) |
| visit | plaza | Walk demo out and back, return to Idle |

---

## 6. LOD and performance optimisation

### 6.1 Quality profiles

| Profile | Pixel ratio cap | Shadows | Dust | LOD base | LOD thresholds (m) |
| --- | --- | --- | --- | --- | --- |
| LOW (phones, touch, default here) | 1.0 | 1024² PCFSoft | off | LOD1 | 2.9 / 4.1 / 6.4 |
| MEDIUM | 1.35 | 1024² | on | LOD0 | 2.4 / 4.3 / 6.9 |
| HIGH (desktop ≥ 8 cores) | 2.0 | 2048² | on | LOD0 | 2.9 / 4.9 / 7.9 |

- Auto default: phone/tablet/touch → LOW; desktop with ≥ 8 logical cores → HIGH; otherwise MEDIUM. `?quality=` and the quality chip / Perf select override; choice is stored in `localStorage`.
- LOD is chosen every frame from camera distance to the hero; manual override 0–3 exists for testing/demo. The Perf panel and HUD show the active tier and its triangle count.
- If sustained FPS stays under 18 for 12 s (and profile is not LOW), the page steps down one profile and reports it in the status line.
- Performance budget choices: renderer at ACES filmic tone mapping, PCFSoft shadows, one directional shadow caster; 17–26 draw calls; 6 k triangles at LOD1; DOM HUD updates at 2 Hz; face morph values only written to the active tier; no per-frame allocations in the loop; only the active mixer is advanced.
- LOD2/LOD3 stream after first frame; face lookup tables refresh when they land.

### 6.2 Measured performance on this device

Conditions: FreeMilk iOS app, iPhone (iOS 18.6, 393×852 CSS px @ DPR 2, Apple GPU, 4 logical cores), foreground/full mode, portrait view, hero reset to the home mark, no demo running. Each row is a real `METAHUMAN.benchmark(seconds)` call on the live page, measuring requestAnimationFrame intervals:

| Profile | Pixel ratio | LOD active | Triangles | Draw calls | Avg FPS | p50 frame | p95 frame | 1% low FPS | Samples | Sample length |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| LOW | 1.0 | LOD1 | 5,876 | 15 | **60.1** | 17 ms | 17 ms | 55.6 | 361 | 6 s |
| MEDIUM | 1.35 | LOD1 | 5,876 | 16 | **60.0** | 17 ms | 17 ms | 55.6 | 360 | 6 s |
| HIGH | 2.0 | LOD0 | 10,114 | 16 | **60.0** | 17 ms | 17 ms | 58.8 | 300 | 5 s |

The 2.5 s sample inside the self-test measured **60 FPS avg / p95 17 ms / 1% low 58.8 FPS / 150 frames / 15 draws / 5,876 triangles** on LOW. All three profiles sit at the display's 60 Hz cap in these short foreground samples.

- **Do not over-read these numbers.** They are 5–6 second idle/portrait samples on one phone inside a WebView; they do not cover thermal throttling, long sessions, full-body/studio camera views, heavy point lights or a multi-NPC crowd. An earlier, busier test session (before the lazy-LOD change and while other tabs were loading) measured a 2.5 s LOW sample of 35.8 FPS / p95 46 ms / 1% low 9.9 FPS with 90 samples; the table above is the final, cleaner re-run and is the headline FPS result.
- Idle HUD readings at LOW during conversation were 43–60 FPS; the benchmark table is the reproducible measurement.
- The Perf panel's **Benchmark 8 s** button uses the same measurement code for a longer sample; `METAHUMAN.benchmark(8)` is the API equivalent.
- Load time measured on this device: **14.35 s** with all four LODs loaded before ready; after moving LOD2/LOD3 to post-first-frame streaming, **11.59 s and 12.44 s** on cold/uncached foreground runs and **8.30 s / 7.48 s** on warm-cache runs (final verification / final smoke test). In background/static mode (app off-screen) it took **59.1 s** because timers and KTX2 workers are throttled. First load fetches ~24 MB of official FBX clips plus ~5.3 MB of hero GLBs; assets are fetched in parallel and browser caching applies on reload.
- **Not measured here:** desktop Chrome/Edge/Safari, Android, real UE FPS, thermal throttling over long sessions, memory usage in UE or a native profiler. No claim is made for those.

---

## 7. Test environment

`src/metahuman/stage.js` builds an 18 × 14 m stage around a 9 × 7 m set:

- polished dark concrete floor with a 512² procedural tile map, roughness 0.3 / metalness 0.18, and a raised hero riser with teal/gold measurement rings;
- gradient cyclorama backdrop (unlit), a walnut slat wall confined to the desk side, a backlit "NOOR / DIGITAL HUMAN LAB" sign, cool vertical LED bars, warm cove strip;
- desk (0.765 m top) with a live CanvasTexture monitor (redraws at 2.5 Hz with eval metrics and a moving curve), keyboard, mug, books, task chair with the seat surface at exactly 0.495 m;
- lounge corner (potted plant, floor lamp with warm practical light, credenza and books);
- three-point lighting rig: hemisphere sky/ground, warm key directional (shadows, 1024²/2048²), cool fill, cool rim spot, warm rim spot, lamp point; ACES filmic tone mapping, exposure 1.0;
- 220 additive dust motes (off on LOW);
- a soft blob contact shadow that follows the hero, plus real shadow-map shadows;
- environment reflections from three.js `RoomEnvironment` PMREM.

The studio is a real lit 3D scene, not a backdrop image. The hero stands on the riser mark, walks to the desk chair, sits/works/stands, and returns; the camera view presets frame the same live scene.

---

## 8. Verification: what was actually run and what was not

### 8.1 Live browser verification (this session, on the iPhone preview)

The page was loaded from `https://one-room-efek--preview.freemilk.app/metahuman.html` in the shared browser and driven through `window.METAHUMAN`. Confirmed results:

| Area | Observed evidence |
| --- | --- |
| Boot | Ready with 0 runtime errors; four LODs, 8 clips, 81 animated nodes, 175 morphs, 7 PBR maps; foreground boot 11.59–12.44 s on cold/uncached runs and **8.30 s / 7.48 s** on warm-cache runs after the lazy-LOD change (14.35 s before); final smoke test after the last code edit: ready, 0 errors, 7.48 s |
| Visual | Screenshots checked at portrait and face close-up; glasses alpha fix verified (eyes visible); lighting reduced; hero rendered at LOD0/HIGH in close-up and LOD1/LOW in portrait |
| Rig/animation | Deterministic rig test: right hand moved **0.113 m** when switching Idle → Walk and advancing the rig 0.35 s (an earlier frame-rate-dependent test measured 0.018–0.054 m); all 8 required clips present |
| Facial | `happy` peak influence 0.699 (`AK_44_MouthSmileLeft/Right`); `concerned` peak 0.637 (`AK_03_BrowInnerUp`); mid-speech screenshot shows an open speaking mouth |
| Lip sync | Timeline fixed from a measured bug (punctuation pauses were added as seconds, giving an 853 s timeline); now 27 segments / **3.94 s** for the test sentence, active `AA_VI_04_DD` at weight 0.51 during the check; `Who are you?` timeline 8.79 s with `source: tts`, active at 2.0 s |
| TTS | Voice **Samantha** selected; `Thanks` reply timeline 5.27 s completed in **5.39 s** on utterance end, source `tts` |
| Memory | `My name is Samaneh. I like old cameras.` stored `name` and `like`; `What do you remember about me?` returned both. A bug where the question stored the note "about me" was found and fixed; memory was then tested and cleared |
| Mind | Self-test isolated mind: name acknowledged, recall true, utility decision `start (focus)`, emotion 0.28 after two turns; live status showed autonomous tasks starting and the hero walking/sitting at the desk |
| LOD | Forced 0→3 verified active IDs and triangles 8640 → 4512 → 1988 → 797 |
| Recorder | MediaRecorder MP4/AVC1. A short 1.5 s clip with painted frames produced **538,226 bytes**. The full **Record test demo** sequence was then run end-to-end in the preview on this device: 44.6 s, **16,662,528 bytes (15.9 MB) MP4**, playable `<video>` preview shown in the "Test demo recorded" dialog with a "Save video to Files" button. In background static mode a 2.5 s capture produced 0 bytes (no frames painted) — the UI now shows a specific "captured no frames" explanation instead of a broken player |
| Self-test | Final run `overall: PARTIAL` — assets, motion, face, lip sync, mind, LOD, performance, capture = **PASS**; native Unreal runtime = **PARTIAL**. Performance check in that run: LOW, **60 FPS avg, p95 17 ms, 1% low 58.8 FPS, 150 frames, 15 draws, 5,876 tris** |
| Errors | `window.METAHUMAN.errors` empty at the end of the checks |

### 8.2 Automated Playwright spec (added, not executed in this session)

`tests/e2e/metahuman.spec.js` is included in `tests/e2e/`, which the existing CI workflow runs on pushes to `feature/mission-06-autonomous-workforce` and on pull requests (it uploads `test-results/` as an artifact). It:

1. boots `/metahuman.html?quality=low&ci=1`, waits for readiness, runs `METAHUMAN.selfTest()`, asserts no FAIL, asserts asset/rig/face/mind/LOD PASS, asserts native UE is `PARTIAL` and overall is `PARTIAL`;
2. drives a real UI conversation (name + preference, then recall), checks stored facts, exercises expressions, viseme hold, LOD forcing and camera views via the public API, records a short canvas clip and asserts MediaRecorder/captureStream works.

Playwright video is enabled for both tests. **This spec was not run in this session** (no shell/local Playwright in the FreeMilk iOS environment). Status: written, not executed here; CI result pending a push.

### 8.3 What was NOT verified

- No native Unreal Engine run, no MetaHuman Creator character saved/exported, no MetaHuman Animator capture, no UE FPS.
- No binary video file is committed to the repository. The test video is produced two ways: in-app **Record test demo** (verified end-to-end on this device: 44.6 s MP4, 15.9 MB, playable in the dialog, saved via the iOS download/share path) and Playwright's recorded video when the new spec runs in CI. The in-app MP4 was previewed and its metadata/player verified, but its frames were not reviewed one by one after export, and it was not written back into the repo from the phone.
- Playwright spec not executed (see above).
- SpeechRecognition push-to-talk not exercised with real speech.
- No Android/desktop browser testing; no long-duration thermal or memory soak; no multi-NPC crowd test in this page.

---

## 9. Mission checklist (honest status)

| # | Requirement | Status | Evidence / gap |
| --- | --- | --- | --- |
| 1 | Feasibility: UE version, hardware, MetaHuman Creator access | **PASS for the browser environment; UE runtime N/A** | Live probe + official docs; UE not installed; native path in handoff |
| 2 | Fully designed human with AAA face/body/skin/eyes/hair/clothes | **PARTIAL** | PBR Rocketbox Business_Female_02, real textures, glasses, hair cutout, 175 blendshapes, 4 LODs; not a UE MetaHuman, no Groom/Subsurface/RT GI; some softness at extreme close-up |
| 3 | Face + body rig, walk, idle, sit, hand gestures, facial expressions | **PASS (browser slice)** | 81 animated nodes; 8 official clips; Sit/Stand/SitType; Talk/Listen/Present gestures; ARKit expressions; self-test PASS; Walk/Sit/WalkDemo sequences implemented |
| 4 | Voice conversation, lip sync, connection to AI Brain | **PARTIAL → PASS for the browser slice** | TTS (Samantha) and SpeechRecognition available, local dialogue + provider hook, text-driven 15-viseme lip sync with silent fallback; not waveform DSP, no cloud LLM configured |
| 5 | Memory, personality, goals, emotions, decision-making, independent interaction | **PASS (browser slice)** | NpcBrain reuse, persistent facts, emotion state, utility decisions, autonomous desk/review/walk/break loop, conversation pre-emption; tested live and in self-test |
| 6 | LOD and performance optimisation for target hardware | **PASS (browser slice)** | 4 tiers (8640→4512→1988→797), 3 profiles, distance thresholds, adaptive step-down, lazy LOD streaming, 2 Hz HUD, benchmark; UE per-platform optimisation not done |
| 7 | Real test environment and run the NPC in it | **PASS (browser slice)** | Lit studio stage with desk/chair/monitor/lounge/lights/dust; hero runs, sits, walks, talks and works in it |
| 8 | Visual test, animation test, interaction test, FPS report | **PARTIAL** | Live probes + screenshots + in-app 9-check suite + 5–6 s profile FPS benchmarks + Playwright spec + in-app MP4 recorder (full 44.6 s demo recorded and previewed on device); no binary video committed, Playwright not run in this session, UE tests not run |

**Overall mission status: PARTIAL.** Incomplete items (native UE MetaHuman authoring/runtime, waveform lip sync, CI execution of the new spec, end-to-end recorded demo video) are not marked PASS.

---

## 10. Known limitations

1. **Not an Unreal Engine build.** The name "MetaHuman NPC" describes the mission target; the executed build is browser-based. Always read it with the PARTIAL status.
2. **Lip sync is text-driven visemes**, not audio analysis. It is visibly synchronised to speech start/end and follows word timing, but phoneme boundaries are estimated.
3. **Local dialogue is not an LLM.** It is varied and state-aware, with a real optional LLM provider hook, but it cannot hold open-ended conversations like a cloud model.
4. **Asset fidelity:** Rocketbox textures/hair card are older than MetaHuman 5.x assets; no facial bone rig, no Groom, no subsurface scattering, no cloth/hair physics.
5. **Load time:** ~12 s foreground on this phone network for ~30 MB of assets; ~59 s when the app is in the background. A production build would package clips into a compressed binary format or lazy-load action clips.
6. **Memory storage:** facts live in `localStorage` of the preview origin; they can be cleared with "Forget memory" and do not sync between devices. If storage is unavailable, memory stays in-session.
7. **Recorder:** canvas video only (browser SpeechSynthesis output is not routable into the canvas stream); background mode may capture zero frames and now explains that. On iOS, saving the file uses the download/share-sheet path.
8. **Input:** microphone push-to-talk relies on browser SpeechRecognition, which may use the network and is not available in every embedded WebView; the text field is the reliable path.
9. **Stage scope:** single NPC, no collision/navmesh/physics in this page; the ONE ROOM engine remains untouched.

---

## 11. Unreal Engine 5.9 native path (summary; details in `ue/MetaHumanNPC/HANDOFF.md`)

1. Install Unreal Engine 5.9 with **MetaHuman Creator Core Data**; enable the **MetaHuman Creator** plugin in a desktop project (Epic account required).
2. Create a MetaHuman character asset ("Noor Haddad") in the MetaHuman Creator editor: face/body/height, skin/eyes/makeup, hair, outfit from the MetaHuman wardrobe or Fab; assemble/export game-ready assets using the MetaHuman assembly tools.
3. Animation: retarget the existing Rocketbox/Mixamo-style clips or use Epic's animation library on the MetaHuman skeleton via IK Rig/IK Retargeter; build an AnimBP with Idle/Walk/Sit/Stand/Talk/Listen/Present states and a seated-work state. For production facial/body capture use **MetaHuman Animator** (or Live Link Face).
4. Voice/lip sync: choose a TTS service (cloud or on-device) and drive a MetaHuman face with **Audio2Face-3D** or a MetaHuman Lipsync/Animator runtime pipeline; route TTS output into the lip-sync component instead of the browser timeline.
5. AI brain: port `HeroMind`'s state/utility loop into a UE Subsystem or Blueprint; call an LLM through a C++ HTTP client or an async Blueprint REST plugin; keep the same intent contract (`sit`, `stand`, `walk`, `gesture`, `expression`, memory facts, emotion) as the browser page.
6. LOD/performance: use MetaHuman LODs/Significance Manager, Nanite where appropriate, and platform scalability; measure with `stat fps`, `stat unit`, `stat gpu` and Unreal Insights on the target hardware.
7. Test level: port the studio layout concept into a UE level with the same props/lighting intentions and run the acceptance checklist in the handoff. **All of steps 1–7 are not executed in this environment.**

---

## 12. Credits and licences

- Microsoft Rocketbox avatar library and animations — MIT, © Microsoft, commit `0943055…`; citation: Gonzalez-Franco et al., *The Rocketbox library and the utility of freely available rigged avatars*, Frontiers in Virtual Reality 2020, doi:10.3389/frvir.2020.561558.
- `business-female-02*.glb` — converted from Rocketbox by CodePawl's `rocketbox-avatars-glb` (MIT), with meshopt compression, WebP/KTX2 textures, LODs and 175 blendshapes; not made or endorsed by Microsoft. Conversion notes and the licence text ship in `assets/metahuman/`.
- Three.js r164 — MIT.
- Epic documentation references: [MetaHuman Creator in Unreal Engine](https://dev.epicgames.com/documentation/en-us/metahuman/metahuman-creator-in-unreal-engine), [Unreal Engine](https://www.unrealengine.com), [MetaHuman](https://www.metahuman.com).
