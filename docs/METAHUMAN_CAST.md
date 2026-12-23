# MetaHuman-Style PBR Cast for the Main ONE ROOM

**Status: PASS for the browser runtime (live preview verified).** Checked 24 December 2026 on the FreeMilk iOS app (iPhone, WKWebView, 393×852 @ DPR 2, WebGL2, LOW quality profile).

> **خلاصهٔ فارسی**
> - **همهٔ NPCهای اصلی ONE ROOM عوض شدند:** به‌جای کاراکترهای FBX بی‌بافت قبلی، هر NPC و بازیکن با یکی از **۱۰ مدل PBR GLB رسمی Rocketbox Business** (تبدیل CodePawl، لایسنس MIT) رندر می‌شود؛ با پوست، مو، چشم، لباس و بافت‌های واقعی PBR. این همان مسیر مدل‌های «به سبک MetaHuman» است که در `metahuman.html` استفاده شده بود.
> - **هر شخص متفاوت است:** ۱۰ مدل متفاوت (۶ مرد، ۴ زن) با اسکلت کامل Bip01 (۸۱ گره)، **۱۷۵ بلندشپ چهره** (ویزیم + ARKit + FACS) و اسکلت متحرک؛ هر کارمند مدل، شخصیت، رفتار (workAnim / idleAnim / gesture / سرعت راه‌رفتن / محدودهٔ مشاوره) و **حالت چهرهٔ پایهٔ اختصاصی** بر اساس پروفایل شخصیتی خود دارد.
> - **چهرهٔ زنده:** `face-rig.js` روی بلندشپ‌های خود مدل، پلک‌زدن، حرکت جزئی چشم، حالت چهره بر اساس شخصیت/وضعیت (تمرکز، گوش‌دادن، گفتگو) و حرکت لب هنگام صحبت یا انیمیشن Talk/Present را اجرا می‌کند.
> - **انیمیشن‌ها حفظ شدند:** همان ۳۲ کلیپ رسمی Rocketbox (Idle، Walk، Run، Sit، SitType، Talk، Listen، Present، Interact، Turn و ...) با همان اسکلت Bip01 روی GLBها کار می‌کنند؛ نشستن روی صندلی، بالا آمدن روی سطح صندلی و قرار گرفتن کف پا روی زمین تست شد.
> - **بهینه برای موبایل:** نسخهٔ `mobile` با بافت‌های KTX2 512 پیکسلی و حدود ۲۵٪ مثلث‌ها (~۳۹۷۲۰ مثلث برای ۱۰ کاراکتر) استفاده می‌شود تا حجم صفحه زیر حد انتشار (۱۰۰MB) و مصرف حافظه روی آیفون کنترل‌شده بماند؛ در تست زنده ۵۶–۶۰ FPS و حدود ۸۳–۱۰۰MB بافت ثبت شد.
> - **کلید NVIDIA و تصمیم‌های AI:** پروکسی موجود حالا مدل سریع `nvidia/nemotron-3.5-lightning-30b-a3b` را اولویت اول می‌کند و حالت غیرتفکری (`thinking:false`) را می‌پذیرد. با کلید ارائه‌شده در همین جلسه (تزریق موقت در مرورگر، بدون ذخیره در فایل) یک گفتگوی واقعی NPC در ۴ ثانیه و **کل جریان تصمیم محصول با ۱۵ فراخوانی واقعی LLM و ۰ خطا** در ۱۰۸ ثانیه کامل شد؛ پاسخ‌ها و گزارش نهایی `source: nvidia` داشتند. برای ماندگاری روی سرور، کلید باید در کارت NVIDIA API Key اپ FreeMilk یا متغیر محیطی سرور قرار گیرد (مقدار کلید در مخزن ذخیره نمی‌شود).

---

## 1. What changed

| File | Change |
| --- | --- |
| `assets/metahuman/mobile/*.glb` | 10 KTX2 PBR GLB models (Business_Female_01–04, Business_Male_01–06), each 80 bones + 175 blendshapes, ~3.5–4.6k triangles. Licence bundle in `assets/metahuman/LICENSES.md`. |
| `src/character/rocketbox.js` | `RocketboxCast` now loads the MetaHuman-style PBR GLB cast by default (`format: 'glb'`, tier `mobile`), adapts the existing Rocketbox FBX clips to the GLB armature (root Y cm→m, root quaternion per clip, child positions in cm), keeps the original FBX loader as fallback, and adds the per-character `FaceRig`. |
| `src/character/face-rig.js` | New lightweight face controller on the GLB blendshapes: per-personality resting expression, activity expression (focused/thinking/listening), blink, small eye movement and mouth motion while speaking. |
| `src/character/appearance.js` | `createAccessories(..., { propsOnly: true })` keeps carried role props (tablet/clipboard/toolkit) for the textured cast and skips the old fake eyes/collar geometry (the GLB has real eyes, hair and clothing). |
| `src/characters.js` | Loads the GLB cast first (mobile→web fallback), then the untextured FBX fallback, then the procedural rig; reports `animationMode: 'metahuman-glb-pbr'` and cast stats through `ONE_ROOM.charactersInfo`. |
| `src/character/runtime.js` | Reads the per-model group scale for seat lift/foot planting, updates each character's face rig every frame, and exposes cast model/format/face/behaviour in `ONE_ROOM.snapshot.chars`. |
| `src/startup/org.js` | AI calls use the existing proxy with JSON mode, `chat_template_kwargs: { thinking: false }`, a reasoning-text cleaner, and longer token budgets; `speak()` flags the live character's mouth as talking. |
| `tools/ai-proxy.mjs` | Model preference now starts with `nvidia/nemotron-3.5-lightning-30b-a3b`; optional reasoning controls (`chat_template_kwargs`, `reasoning_effort`, `thinking`) can be passed through. |
| `tests/e2e/metahuman-cast.spec.js` | New Playwright test (not runnable locally — no shell): PBR cast integrity (10 unique GLBs, 81 bones, 175 morphs, 32 clips), per-specialist model/face/behaviour uniqueness, finite simulation, local fallback mode, and model preference order. |
| `assets/rocketbox/chars/*.fbx` | Removed: the old untextured FBX meshes were replaced by the PBR GLB cast and their removal keeps the published site under the 100 MB limit. The Rocketbox animation FBX files in `assets/rocketbox/anim/` are kept and reused. |

Every employee keeps the existing authored profile from `src/character/roster.js` and `src/startup/roster.js`; no persona, memory, schedule or relationship was flattened. The new cast is an appearance/face upgrade on top of the same `NpcBrain` and employee behaviour state machine.

## 2. Personality → face and behaviour

- Resting face expression is derived deterministically from each profile's `personality` (creativity → curious, empathy/sociability → friendly, precision/focus → serious, stress → concerned, diligence → thinking, otherwise a seeded neutral/listening/friendly/curious choice).
- During work/listening/talking the `FaceRig` blends an activity expression (thinking while typing, listening during consultation, serious focus for highly precise roles) without erasing the person's resting character.
- Existing behaviour fields are still authored per person: `workAnim`, `idleAnim`, `gesture`, `focusSeconds`, `walkSpeed`, `consultRange`, schedule and relationships. Live snapshot showed distinct face expressions (`curious` 3, `friendly` 5, `serious` 2, `listening` 1 in the 11-person overview) and multiple gestures/walk speeds.
- Every GLB character gets its own cloned `morphTargetInfluences` arrays, so two characters using the same underlying model never share a face expression.

## 3. Live verification (24 Dec 2026, iPhone preview)

| Check | Result | Evidence |
| --- | --- | --- |
| PBR GLB cast loads | **PASS** | `charactersInfo`: `animationMode: 'metahuman-glb-pbr'`, format `metahuman-glb`, tier `mobile`, 10 characters, 81 bones, 175 morphs, 32 clips, 39,720 triangles, 0 errors |
| Unique models / identity | **PASS** | 10 distinct GLB files and names; 9 Startup World specialists → 9 distinct models; every visible NPC snapshot had `castFormat: metahuman-glb`, its persona model, valid finite transforms |
| Per-employee face + behaviour | **PASS** | Every NPC `face.morphs: true` with active shapes; 4 distinct resting/active expressions observed; 2 gestures, different work/idle animations and walk speeds; no NaN/out-of-bounds during simulated movement |
| Seated + walking animation | **PASS** | Noor walking in R&D room screenshot (PBR hair/suit/shoes, normal stride); seated characters resolve `sitRoot` M 0.594 / F 0.610; physics/seat tests simulated 3 s cleanly; 56–60 FPS observed, texture memory ~61–100 MB |
| Texture/memory budget | **PASS** | Mobile KTX2 tier keeps whole app at ~105 MB → reduced under the 100 MB publish limit after dropping duplicate web-tier files; live texture MB 61–100 during room switches |
| Original ONE ROOM layouts | **PASS** | Cast is used by all identities; live startupworld layouts and original navigation/physics behavior remained 0 errors |
| NVIDIA live AI with key | **PASS (runtime injection)** | `connectAi(key)` selected `nvidia/nemotron-3.5-lightning-30b-a3b`; real chat reply in 4.0 s (`source: nvidia`, 0 failures); full 6-room product-decision workflow: 108 s, 15 LLM calls, 0 failures, 7/7 tasks completed, 7 dialogues (6 NVIDIA, 1 local), report `R-1` `source: nvidia` (1,294 chars); CEO status report `R-2` `source: nvidia` in 5.0 s (850 chars, all room areas + decision + risks) |
| Local deterministic fallback | **PASS** | With no key, all workflows run local (`source: local`), UI reports “Local deterministic mode — NVIDIA API key not configured” |
| Playwright specs | **WRITTEN, NOT RUN HERE** | `tests/e2e/metahuman-cast.spec.js` + existing `mission07.spec.js`; no shell in this environment, so executed live checks are browser evaluations on the published preview |
| Server-persisted NVIDIA key | **PENDING USER ACTION** | Key value is not stored in the repo; enter it in the FreeMilk NVIDIA API Key card (or server `NVIDIA_API_KEY`) to make `health.configured` true after reload. Live tests used the runtime `x-nvidia-key` injection path. |
| Desktop performance | **NOT MEASURED** | Verified on iPhone WKWebView only |

## 4. Honest limitations

- The main-room cast uses the KTX2 **mobile** tier (512 px textures, ~25 % triangles) to fit the phone budget and the 100 MB published-site limit; full-resolution WebP `objects` GLBs were removed to meet that limit. The `metahuman.html` hero slice still uses the full PBR GLB + 4 LODs for close-up demonstration.
- The main room does not run the MetaHuman slice's viseme lip-sync timeline or ARKit expression presets; it uses the same 175 blendshapes for personality expression, blinking, eye movement and simple Talking mouth motion. Full viseme lip sync remains in `metahuman.html`.
- The untextured FBX character meshes were removed (the animation FBX files remain); if the GLB cast ever fails, `characters.js` still falls back to the procedural avatar rig instead of the removed FBX meshes.
- NVIDIA quota/budget and latency depend on the account; with the provided key, only `nvidia/nemotron-3.5-lightning-30b-a3b` answered reliably inside the proxy timeout, so it is now the first preference. Reasoning mode is disabled per request (`chat_template_kwargs: { thinking: false }`) and the startup LLM parser accepts plain-text fallback for stub tests.
- The key was injected at runtime for verification and is not written into any project file or commit.
