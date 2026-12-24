# Dedicated Section NPCs & In-Room Game Dialogue

**Status: PASS — verified live in the published preview on iPhone (FreeMilk WKWebView).** Checked 24 December 2026.

> **خلاصهٔ فارسی**
> - **هر بخش فقط کارمندان خودش را دارد:** در Startup World تعداد NPC هر اتاق دقیقاً برابر تعداد کارمندان همان بخش است و هیچ NPC عمومی/پشتیبان اضافه‌ای وجود ندارد: دفتر CEO ۱ (آرمان رحیمی)، آزمایشگاه R&D ۲ (نور حداد، ماتئو ریواس)، استودیوی محصول ۳ (دانیل چو، الیاس برانت، یوکی تانابه)، بازاریابی ۱ (کامیلا تورس)، مالی ۱ (امید کریمی)، موفقیت مشتری ۱ (لیلا نوری). نمای کلی «All» هم دقیقاً همان ۹ متخصص را در محل پادهای اتاق‌هایشان نشان می‌دهد.
> - **کلیک/تپ روی NPC = دیالوگ داخل بازی:** با کلیک یا لمس روی هر شخص، دوربین به مقابل صورت او نزدیک می‌شود (نمای سینمایی از بالا تنه)، شخص به سمت بازدیدکننده می‌چرخد و یک پنل دیالوگ پایین صفحه باز می‌شود: نام و عنوان گوینده، نمایش تایپی پاسخ، دکمه‌های پاسخ سریع، ورودی آزاد برای پرسش‌وپاسخ دوطرفه، دکمهٔ صدا (Voice on/off) و دکمهٔ پایان. HUD هنگام مکالمه محو می‌شود و با پایان مکالمه دوربین به حالت عادی و رفتار قبلی NPC برمی‌گردد.
> - **پرسش‌وپاسخ واقعی برای همهٔ کارمندان:** برای ۹ متخصص Startup World همان موتور `StartupOrg.chat` (حافظهٔ خصوصی، دسترسی نقش‌محور به اطلاعات شرکت، NVIDIA یا fallback محلی، صدای اختصاصی) استفاده می‌شود. برای سایر کارمندان ONE ROOM هم `chatProfile` اضافه شد تا هر NPC قابل صحبت باشد (با حافظهٔ خصوصی و پاسخ محلی/مدل).
> - **تست زنده:** شمارش دقیق کارمندان هر اتاق و نمای کلی تأیید شد (۰ NPC اضافه، ۰ خطا، NavMesh سالم)؛ کلیک واقعی روی ماتئو ریواس در آزمایشگاه R&D دوربین را در فاصلهٔ ۱٫۶ متری مقابل او برد، او کاملاً رو به دوربین چرخید (اختلاف زاویه ۰ درجه) و مکالمهٔ دوطرفه با پاسخ محلی و سپس پاسخ واقعی NVIDIA انجام شد؛ حافظهٔ خصوصی («نام من سامان است…») ذخیره و در پرسش بعدی یادآوری شد؛ پس از End مکالمه، دوربین/HUD/NPC به حالت عادی برگشتند و ۰ خطا ثبت شد.
> - **فایل‌ها:** `src/dialogue.js` و `dialogue.css` (پنل دیالوگ)، `src/main.js` (کلیک روی NPC، دوربین دیالوگ، چرخاندن NPC به سمت کاربر، صدا، API `ONE_ROOM.talkTo/endDialogue/dialogue`)، `src/character/runtime.js` (فریز رفتار در دیالوگ و بازگشت به حالت قبل)، `src/startup/org.js` (خوشامدگویی، پاسخ سریع، `chatProfile`)، `src/startup/rooms.js` و `src/departments.js` (کست دقیق هر بخش)، تست `tests/e2e/npc-dialogue.spec.js`.

---

## 1. Dedicated section cast (no extra NPCs)

For the `startupworld` identity the layout builders now keep only the dedicated Startup World staff:

| Room | NPCs (exact) | Profiles |
| --- | --- | --- |
| CEO & Strategy Office | 1 | `ceo` — Arman Rahimi |
| AI & Software R&D Lab | 2 | `ai-researcher` — Dr. Noor Haddad, `software-engineer` — Mateo Rivas |
| Product & Design Studio | 3 | `project-manager` — Daniel Cho, `ux-designer` — Elias Brandt, `3d-artist` — Yuki Tanabe |
| Marketing & Growth Studio | 1 | `marketing-lead` — Camila Torres |
| Finance & Business Office | 1 | `finance-lead` — Omid Karimi |
| Customer Success Center | 1 | `customer-success-lead` — Leila Nouri |
| Overview (All) | 9 | All nine specialists, placed at their own room pods |

- Focus rooms: every dedicated employee sits at one of the room's real desks; the generic talker/listener/walker/sitter filler is removed for Startup World. (Other ONE ROOM identities keep their original validated cast and tests.)
- Overview: each room's lead takes the pod desk and the remaining employees of that room (R&D's second engineer; Product's designer and brand lead) stand beside the pod workstation, so all nine appear and every one is clickable. Simulated 2 s: 0 penetrations, 0 NaN, 0 out-of-bounds, 0 recoveries.

## 2. In-room game dialogue

### Interaction
1. **Tap/click an NPC** in the 3D room (pointer hit-testing projects each character's head-to-feet capsule to screen coordinates; generous padding for touch).
2. Camera smoothly moves to the **front close-up** of the NPC: ~1.95 m away standing / 1.6 m seated, slightly off-axis (0.42 m), height at head level, FOV 36°, looking at the face.
3. The NPC's autonomous state machine pauses (`runtime.beginDialogue`), the body is held and smoothly turns to face the camera (`faceYawTo` + `Math.PI`), keeping the authored seated clip (so GLB root orientation stays correct).
4. A game-style bottom dialogue panel opens: speaker name/title/room, typewriter text (tap a reply to reveal it immediately), quick-choice chips, free-text input, voice toggle, End button, thinking dots while waiting. HUD fades out and comes back when the conversation ends.
5. End with **End ×** or **Esc**; the camera returns to orbit, the NPC resumes its own behaviour state (and turns back to its desk if seated).

### Conversation brain
- Startup World specialists use the existing `StartupOrg.chat(role, text)` — private per-NPC memory, role-scoped shared company context, JSON-mode NVIDIA model with `thinking:false` when configured, deterministic local specialist otherwise, and the per-NPC SpeechSynthesis voice profile.
- Every other ONE ROOM employee uses `StartupOrg.chatProfile(profile, text)` — same private memory (`memoryOf(profile.id)`), a persona prompt built from the profile's name, title, expertise, goals and private working notes, NVIDIA when configured and a local persona reply otherwise.
- Greeting lines are local and instant (no model call) so the conversation opens immediately; subsequent replies use the provider.
- API: `ONE_ROOM.talkTo(nameOrId)`, `ONE_ROOM.endDialogue()`, `ONE_ROOM.dialogue` (active, name, role, title, room, camera, npc facing/anim), `ONE_ROOM.npcScreenBounds(nameOrId)`.

## 3. Live verification

| Check | Result | Evidence |
| --- | --- | --- |
| Exact staff per Startup World room | **PASS** | ceo 1, rnd 2 (Noor + Mateo), product 3 (Daniel + Elias + Yuki), marketing 1 (Camila), finance 1 (Omid), support 1 (Leila), overview 9; every profile employee=true, support=false; NavMesh ok, 0 errors |
| No extra filler in Startup World rooms | **PASS** | Live snapshot counts match the table exactly in all seven `startupworld` layouts (`all` + 6 rooms) |
| Real tap/click picks the NPC | **PASS** | Pointer events dispatched at the projected screen box of Mateo Rivas (x=297, y=452 on 393×852) opened `npcDialogue` titled **Mateo Rivas — Staff Software Engineer — AI & Software R&D Lab** |
| Camera moves in front of NPC | **PASS** | `camMode: dialogue`; camera at (-7.25, 1.25, 0.00) vs NPC (-8.48, -1.10): horizontal distance 1.61 m at head height; FOV 36° |
| NPC turns to face the visitor | **PASS** | Facing angle diff between `wantYaw` and direction to camera = **0°** after 1.9 s; seated `SitType` preserved; screenshot shows Mateo facing the viewer head-on |
| Two-way Q&A in the dialogue UI | **PASS** | Free-text question through `#dlgInput` → local reply displayed with LOCAL badge; with NVIDIA key injected: reply displayed with **NVIDIA** badge and status `NVIDIA · private memory`, 1 call / 0 failures |
| Private memory inside dialogue | **PASS** | “My name is Saman and I like concise architecture” → stored in `software-engineer` private facts; next question “What do you remember about me?” recalled both facts; other NPCs do not inherit them |
| Quick choices, voice toggle, End | **PASS** | Quick chips rendered; Voice on/off toggles `aria-pressed`; End closes panel, camera returns to orbit, HUD opacity restores, NPC `dialogueActive=false` and returns to `atStation` |
| Any other ONE ROOM employee talkable | **PASS** | Original `startup` identity generic employee (e.g. Product Analyst) opened dialogue with local persona greeting and answered “Who are you?” with name/title/focus |
| Errors / regressions | **PASS** | `ONE_ROOM.errors = []` through all tests; original identities' layout builders untouched except Startup World cast overlay |

Screenshots from the live preview:
- `/scratchpad/screenshots/game-style-dialogue-in-r-d-lab-camera-in-front-of-mateo-riva.jpg` — final front close-up dialogue view.
- `/scratchpad/screenshots/in-room-game-dialogue-camera-moved-in-front-of-mateo-rivas-h.jpg` — earlier click-test capture.

## 4. Automated test (written, not executed here)

`tests/e2e/npc-dialogue.spec.js` (3 Playwright tests):
1. exact section cast counts/profile sets across all six rooms + overview, all nine profiles talkable;
2. real screen click on the seated NPC, camera/front/facing assertions, two-way Q&A, private memory, quick chips, voice toggle, clean close and return to orbit/behaviour;
3. generic employee dialogue in an original ONE ROOM identity.

No shell is available in this environment, so the spec was not executed here; all behaviour above was verified live against the published preview.

## 5. Honest limitations

- Startup World's exact-cast rule is scoped to the `startupworld` identity; the four original identities keep their existing validated supporting cast so the existing 34-layout/engine tests do not regress. Clicking those supporting NPCs still opens the new game dialogue with the generic employee Q&A.
- The dialogue panel uses typewriter reveal + per-NPC SpeechSynthesis; it does not implement viseme-accurate lip sync (the face rig animates the mouth from the `talking` flag, and full viseme lip sync remains in `metahuman.html`).
- Live NVIDIA replies require the key to be present on the server (enter it in the FreeMilk NVIDIA API Key card); without it the same conversation runs with the clearly labelled local specialist, which was also tested.
- Camera placement uses the viewer side and room bounds; in a corner with a wall directly behind the viewer the close-up can clip close to the wall, though bounds clamping keeps it inside the room.
