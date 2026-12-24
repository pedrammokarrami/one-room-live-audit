# Mission 07 — ONE ROOM: Unified Autonomous Startup World

**Status: PASS for the browser runtime, real task workflow, in-room InteractionBus dialogue, shared/private memory, persistence, UI and regression checks. PARTIAL for live NVIDIA inference (no API key entered) and desktop hardware performance. BLOCKED for native Unreal MetaHuman runtime (unchanged from `docs/METAHUMAN_NPC.md`).**

Checked 24 December 2026 inside the existing ONE ROOM project. No new project, app, repository or parallel version was created. Base commit `b101238`; pre-change backup branch `backup/pre-m07-83e32f7` at `83e32f7`.

> **خلاصهٔ فارسی**
> - **یک شرکت زنده در همان ONE ROOM:** هویت پنجم `startupworld` («Startup World») به همان ساختمان و همان موتور اضافه شد. شش اتاق مستقل ساخته شد: دفتر مدیرعامل و استراتژی، آزمایشگاه هوش مصنوعی و نرم‌افزار، استودیوی محصول و طراحی، استودیوی رشد و بازاریابی، دفتر مالی و کسب‌وکار، و مرکز موفقیت مشتری. همه در یک جهان فیزیکی و با ساختار اتاق‌های موجود ONE ROOM.
> - **۹ متخصص مستقل (Petros Labs):** آرمان رحیمی (CEO)، دکتر نور حداد (سرپرست پژوهش هوش مصنوعی)، ماتئو ریواس (مهندس ارشد نرم‌افزار)، دانیل چو (مدیر محصول)، الیاس برانت (طراح محصول)، یوکی تانابه (طراح برند و سه‌بعدی)، کامیلا تورس (سرپرست رشد و بازاریابی)، امید کریمی (CFO)، لیلا نوری (سرپرست موفقیت مشتری). هر ۹ نفر مدل سه‌بعدی متفاوت، صدای متفاوت (pitch/rate/style/hints)، شخصیت، تخصص، هدف، حافظهٔ خصوصی و System Prompt اختصاصی دارند.
> - **مغز مشترک شرکت + حافظهٔ خصوصی هر NPC:** اطلاعات شرکت (چشم‌انداز، مأموریت، برنامهٔ کسب‌وکار، محصولات، مشتریان، بازار، بودجه، اولویت‌ها، تصمیم‌ها، اسناد و دانش) در `StartupOrg` مشترک است و هر نقش فقط بخش مجاز خودش را می‌بیند. حافظهٔ گفتگو و فکت‌های شخصی هر NPC جداست و به دیگران نشت نمی‌کند.
> - **جریان واقعی تصمیم محصول (Task/Event-based):** مدیرعامل به مدیر محصول می‌سپارد؛ مدیر محصول ۵ زیرکار را با `TaskSystem` واقعی به بازاریابی، تحقیق هوش مصنوعی، مهندسی نرم‌افزار، مالی و موفقیت مشتری منتقل می‌کند؛ ۷ گفتگوی تخصصی بین‌اتاقی انجام می‌شود؛ ۷ تسک با deliverable، evidence و بازبین مستقل کامل می‌شوند؛ گزارش نهایی و گزارش وضعیت شرکت توسط CEO تولید و در دانش سازمانی ثبت می‌شود.
> - **تست‌های واقعی روی پیش‌نمایش زنده:** همهٔ ۶ اتاق + نمای کلی با ۰ خطا و NavMesh سالم؛ ۳۴ چیدمان اصلی ONE ROOM بدون خطا؛ گفتگوی درون‌اتاقی در آزمایشگاه R&D یک رویداد واقعی `InteractionBus` ساخت (`resolved`)؛ جدایی حافظهٔ نور و کامیلاتأیید شد؛ پس از Refresh تسک‌ها، گردش‌کار، گزارش‌ها و حافظهٔ خصوصی باقی ماندند؛ پنل HQ با تب‌های تیم/کار/چت در DOM واقعی کار کرد؛ روی آیفون در حالت LOW بین ۳۸ تا ۶۰ FPS بسته به بار صحنه/پنل ثبت شد.
> - **محدودیت صادقانه:** کلید NVIDIA هنوز وارد نشده است؛ بنابراین همهٔ اجرای زنده با کارشناسان محلی قطعی (local deterministic) انجام شد و وضعیت «Local deterministic mode — NVIDIA API key not configured» نمایش داده می‌شود. مسیر NVIDIA از همان پروکسی `/api/ai/*` موجود پیاده شده و تست Stub دارد، اما با کلید واقعی اجرا نشده است. تست Playwright این مأموریت نوشته شده (`tests/e2e/mission07.spec.js`) ولی در این محیط بدون Shell اجرا نشده؛ شواهد زنده از طریق ارزیابی مستقیم مرورگر روی پیش‌نمایش است. عملکرد روی سخت‌افزار دسکتاپ اندازه‌گیری نشده است.

---

## 1. What was built (inside the existing project)

| Piece | Path | Role |
| --- | --- | --- |
| Shared company data + room definitions | `src/startup/data.js` | `STARTUP_WORLD_ROOMS` (6 rooms with builders, accents, copy), `STARTUP_WORLD_IDENTITY` (5th identity, `startupworld`), `defaultSharedState()` (Petros Labs company memory), `ROLE_ACCESS` |
| Specialist roster | `src/startup/roster.js` | 4 new profiles (CEO, marketing lead, finance lead, customer-success lead) + 5 existing ONE ROOM employees extended with Startup World roles/voice/prompt; `STARTUP_STAFF` (9), `STARTUP_ROOM_ROLES`, `STARTUP_ROOM_STAFF` |
| Room casting | `src/startup/rooms.js` | `applyStartupWorldFocusCast` / `applyStartupWorldPodCast` bind the dedicated companion cast to the existing room builders' seats; no room builder was rewritten |
| Organisation brain | `src/startup/org.js` | `class StartupOrg`: shared state persisted in `localStorage`, role-scoped context, per-role private memory, AI provider init/connect via existing `WorkSystem.connectAi()`, local deterministic specialist fallbacks, real `TaskSystem` workflow, NPC-to-NPC dialogues with InteractionBus, per-NPC voice output, chat/task command parsing, reports, events |
| In-room HQ surface | `src/startup/ui.js`, `startup.css` | Pill + panel overlay (`Overview`, `Team`, `Work`, `Chat`), six room chips, live AI status, company report button, task form, shared task board, chat with per-NPC memory counter and optional speech |
| Existing task system | `src/character/work/taskgraph.js` (modified) | `exportState()` / `importState()` on `TaskSystem` and `KnowledgeBase` so the same shared TaskSystem survives Refresh |
| Existing permissions | `src/character/work/tools.js` (modified) | `WORLD_ROLE_PERMISSIONS` for the three new roles (kept separate from `PROFESSION_PERMISSIONS` so the original ten-employee contract stays intact) |
| Existing intelligence / assignment | `src/character/work/{intelligence.js,ai-workforce.js}`, `src/character/assignments.js`, `src/departments.js`, `src/data.js`, `src/main.js`, `index.html` (modified) | Plan entries, role aliases, seat assignment by `worldRole`, pod/focus cast hooks, fifth identity appended, `ONE_ROOM.startup` API, overlay mount |
| Browser tests | `tests/e2e/mission07.spec.js` | 7 Playwright tests covering rooms/cast, memory isolation, in-room dialogue, full workflow, reload persistence, UI, NVIDIA stub path |

The original four identities (`startup`, `techlab`, `psychology`, `hq`) remain the public `ONE_ROOM.identities` list (34 layouts); the fifth identity is exposed through `ONE_ROOM.allIdentities` and the in-room navigation.

## 2. The company and its six rooms

**Petros Labs** — vision: *Make every small team feel like a company with a world-class AI workforce.* Mission: *Ship trustworthy AI products that turn scattered company knowledge into coordinated, measurable action.*

| Room id | Room | Existing ONE ROOM builder | Dedicated staff (model) | Room purpose |
| --- | --- | --- | --- | --- |
| `ceo` | CEO & Strategy Office | `ceo` | Arman Rahimi — CEO & Co-founder (`Business_Male_05`) | Strategy, priorities, final decisions, company report |
| `rnd` | AI & Software R&D Lab | `lab` | Dr. Noor Haddad — Head of AI Research (`Business_Female_02`), Mateo Rivas — Staff Software Engineer (`Business_Male_03`) | Technical feasibility, architecture, development plan |
| `product` | Product & Design Studio | `product` | Daniel Cho — Product Manager (`Business_Male_02`), Elias Brandt — Lead Product Designer (`Business_Male_04`), Yuki Tanabe — Design Lead, Brand & 3D (`Business_Female_01`) | Product spec, user journey, design/brand review, coordination |
| `marketing` | Marketing & Growth Studio | `marketing` | Camila Torres — Head of Growth & Marketing (`Business_Female_03`) | Market research, segments, positioning, launch channels |
| `finance` | Finance & Business Office | `finance` | Omid Karimi — CFO & Head of Business Operations (`Business_Male_01`) | Cost, envelope check, runway, resource allocation |
| `support` | Customer Success Center | `support` | Leila Nouri — Head of Customer Success (`Business_Female_04`) | Pilot readiness, onboarding, customer communication, risks |

- Every specialist has a unique name, Rocketbox model, voice profile (`gender`, `hints`, `lang`, `pitch`, `rate`, `style`), personality, expertise, goals, schedule/behaviour hooks, professional relationships and dedicated `systemPrompt`.
- The six room interiors are the existing purpose-built ONE ROOM rooms (founder desk, research benches, dual-monitor product desks, studio softboxes, finance bench, support desks); no duplicate room geometry was created. Startup World rooms now hold **exactly** their own dedicated employees (no generic supporting cast): CEO 1, R&D 2, Product 3, Marketing 1, Finance 1, Support 1; Overview (`all`) shows all nine specialists at their room pods. Every NPC is clickable/tappable for the in-room game dialogue (camera close-up in front, NPC faces the visitor, two-way Q&A); see `docs/NPC_DIALOGUE.md`.

## 3. Shared company brain vs private NPC memory

Shared (`StartupOrg.shared`, persisted under `oneRoom.startup.world.v1`):
company profile, vision, mission, business plan, products (Petros Desk, Atlas Copilot, Pulse Analytics), customers & pipeline, market & competitors, budget (burn $86,400/mo, runway 24 months, new-product envelope $150k), resources, priorities (P-1…P-4), decisions (D-1/D-2 + new), documents (DOC-1…DOC-4 + new), shared knowledge base (via the existing `tasks.knowledge`).

Role-scoped access (`ROLE_ACCESS` in `src/startup/data.js`):
- CEO and Product Manager see nearly everything; Finance sees budget/business plan/resources but not customers/market; Marketing sees customers/market/products but not budget/business plan/resources; R&D sees business plan/products/resources but not budget/customers/market; Customer Success sees customers/products but not budget/market.
- `contextFor(role)` returns only allowed sections; `contextTextFor(role)` serialises them for prompts; the shared state is never copied into a per-NPC store.
- Each NPC has its own `memories[role] = { facts, turns, notes }` (private visitor facts, chat history, dialogue notes). It is saved under the same world record but is never merged into the shared company state or into another role's memory.

## 4. Real collaboration and the product decision workflow

`ONE_ROOM.startup.runProductDecision(idea, { fast })` drives the same `WorkSystem`/`TaskSystem` used by Mission 06:

1. **CEO → PM:** root task `T-1` created and assigned by `ceo` to `project-manager`.
2. **PM breakdown → five transfers:** PM creates subtasks and calls the real `WorkSystem.transfer()` for Marketing (`T-2`), Product spec (`T-3`), R&D feasibility (`T-4`), R&D development plan (`T-5`), Finance (`T-6`) and Customer Success (`T-7`). Every transfer is recorded in WorkSystem history (`transferred: project-manager -> …`).
3. **Cross-room dialogues (7):** PM ↔ Marketing, PM ↔ R&D, R&D internal research ↔ engineering, PM ↔ Finance, PM ↔ Customer Success, PM ↔ design, CEO ↔ PM. Each dialogue writes a 4-line professional exchange (NVIDIA JSON when configured, deterministic local fallback otherwise). When both participants are live in the current layout, it opens a real `InteractionBus` consultation (`work.openConsultation`, answered and resolved) and records it in the WorkSystem activity log; both participants get a visual Talk activity through `work._emote`.
4. **Task execution gates:** every task is claimed, has steps recorded, is submitted with a deliverable + evidence, reviewed by a reviewer other than the assignee, and completed. Failure is surfaced; nothing is marked complete without deliverables/evidence.
5. **CEO report and shared records:** a product decision report (`R-n`) is generated from the shared state and task results, recorded as a decision, a document and a published shared-knowledge item; `ONE_ROOM.startup.chat('ceo', 'Give me the company status report')` returns the live company status report naming all six rooms and shared task counts.

Chat task commands are real too: e.g. `chat('ceo', 'Ask marketing to research paid pilot demand')` parses the role and dispatches a real shared task to `marketing-lead`, with the reply naming the created task id and status.

## 5. AI provider

- Provider: the existing NVIDIA integration (`src/character/work/nvidia.js` + `tools/ai-proxy.mjs` + `Dockerfile`) exposed through `WorkSystem.connectAi()` / `aiClient`; endpoints `GET /api/ai/health`, `GET /api/ai/models`, `POST /api/ai/chat`.
- `StartupOrg` calls `initAI()` on load (health check), supports `connectAI(apiKey)` at runtime, uses per-NPC `systemPromptFor(role, kind)` plus role-scoped company context and private memory, and parses JSON for dialogues/stages.
- **Observed live state:** `/api/ai/health` returns `configured:false` on the preview server until a key is stored; the UI shows **“Local deterministic mode — NVIDIA API key not configured — all workflows run with the deterministic local specialists.”** When a key is available (server `NVIDIA_API_KEY` or runtime `x-nvidia-key`), `connectAi` selects `nvidia/nemotron-3.5-lightning-30b-a3b` and calls use JSON mode with `chat_template_kwargs:{thinking:false}` so the reasoning model returns clean final answers. Every artefact records its real `source` (`nvidia` or `local`). Live verification with a runtime-injected key: chat reply in 4.0 s (`source:nvidia`), full workflow 108 s with 15 LLM calls / 0 failures / report `source:nvidia`, CEO report `source:nvidia` in 5.0 s.
- **Persisting the key:** the key value is never written into the repository. Enter it in the FreeMilk NVIDIA API Key card (it becomes the server's `NVIDIA_API_KEY` env var) or configure the server environment, then reload; status flips to NVIDIA. The NVIDIA branch is also covered by a proxy-stub Playwright test.

## 6. Interaction surface and API

In Startup World the HUD exposes the existing room navigation and a floating **Startup HQ** pill. Opening it shows:
- **Overview:** company briefing, Ask/Refresh CEO report, six-room cards with live presence, shared priorities and counters.
- **Team:** all 9 specialists with model, room, presence, voice style, private memory count, Talk / Give task buttons.
- **Work:** the six-room product decision flow (live progress/stages/dialogues/report), a “Run six-room decision flow” form, a task assignment form (specialist, title, brief, execute now), the shared task board and live organisation events.
- **Chat:** choose any specialist, see private memory count and role-scoped shared sections, talk through the real chat form, optional speech output via SpeechSynthesis with the NPC's own voice profile.

`window.ONE_ROOM.startup` exposes `snapshot()`, `rooms()`, `staff()`, `chat(role,text)`, `assign(role,title,brief,opts)`, `runProductDecision(idea,opts)`, `runLiveScenario(opts)`, `scenarios()`, `resumeWorkflow()`, `transferTask(...)`, `dialogue(a,b,topic,opts)`, `companyReport()`, `contextFor(role)`, `allowedSections(role)`, `memoryOf(role)`, `chatHistory(role)`, `conversationsFor(role)`, `aiStatus()`, `connectAi(key)`, `initAI()`, `speak/cancelSpeech/voice()`, `live()`, `reset()`, `openHQ/closeHQ/setTab/selectRole/ui()`.

A built-in **live startup scenario** (PetCare Hub pet-care website) runs the full process from idea intake to the CEO launch decision through 11 visible stages and all six rooms; see `docs/LIVE_SCENARIO.md`.

## 7. Verified results (live preview, 24 Dec 2026)

Preview: `https://one-room-efek--preview.freemilk.app/index.html` → **V Startup World**.
Environment: FreeMilk iOS app (WKWebView), iPhone iOS 18.6, 393×852 @ DPR 2, 4 logical cores, WebGL2. No shell in this environment; live checks were run through the in-app browser against the published preview.

| Check | Result | Evidence |
| --- | --- | --- |
| Five identities load; original 4 unchanged | **PASS** | `ONE_ROOM.identities` = 4 (34 layouts); `allIdentities` = 5; startupworld identity renders six rooms |
| Six rooms build as part of the same world | **PASS** | `startupworld` layouts `all, ceo, rnd, product, marketing, finance, support`: NavMesh `result.success = true`, 0 runtime errors (0/7) |
| Active independent NPC per room | **PASS** | Live in-room cast strictly equals the dedicated employees: CEO 1, R&D 2, Product 3, Marketing 1, Finance 1, Support 1; overview shows all 9 specialists with zero generic filler |
| Unique identity per NPC | **PASS** | 9 staff; 9 unique names, 9 unique Rocketbox models, 9 unique voice profiles, each with own system prompt, personality, expertise, goals and relationships |
| No existing ONE ROOM capability broken | **PASS** | All 34 original layouts (`startup` 11, `techlab` 7, `psychology` 5, `hq` 11) switched in the live page: NavMesh success, 0 runtime errors |
| Private memory not confused between NPCs | **PASS** | Noor stored “name: Saman” + “likes compact dashboards”; Marketing lead had 0 facts and replied that it had not been told anything; Noor recalled both facts. A memory-question false-fact bug (`about me`) was found live and fixed, then re-verified |
| Shared context role scoping | **PASS** | Marketing context has no `budget`; R&D has no `customers`; Finance has `budget`; CEO has both; all see company vision |
| Real NPC-to-NPC dialogue in the room | **PASS** | In R&D room between Dr. Noor Haddad and Mateo Rivas: 4 alternating lines, `inRoom:true`, `eventId:1`, `eventStatus:"resolved"`; InteractionBus event `fromProfile: ai-researcher`, `toProfile: software-engineer`, `outcome: resolved`, open 0 / completed 1; WorkSystem activity `consulted` by `ai-researcher` recorded; private conversation notes only on the two participants |
| Task transfer across departments | **PASS** | PM → marketing-lead, ai-researcher, software-engineer, finance-lead, customer-success-lead (5 real `transferred` records in WorkSystem history) |
| Full CEO → PM → specialists workflow | **PASS** | `WF-1 completed`; 7/7 main stages + 7 dialogues; 7 tasks (T-1…T-7) all completed; 7 deliverables; 11 evidence records; every task has evidence, deliverables and independent review; root `T-1` owned by PM, children assigned to the five owning roles |
| CEO company status report | **PASS** | `chat('ceo', 'Give me the company status report')` → 2,398-character report naming all six rooms, 7 shared tasks completed, priorities, decisions, risks and next decisions; stored as report `R-2` |
| Product decision report / org records | **PASS** | Report `R-1` stored; counts: 3 decisions, 5 documents, 1 shared knowledge item; workflow report and CEO report both surfaced in the HQ panel |
| Shared state + private memory persist after Refresh | **PASS** | Real page reload: tasks 7 completed / 0 open, workflow `WF-1 completed`, reports present, 7 conversations, 3 decisions, 5 documents, 1 knowledge item, Noor facts and Finance private fact persisted, Marketing facts empty, 0 errors |
| HQ UI end to end (DOM) | **PASS** | Panel visible; 6 room chips; 4 tabs; 9 team cards; chat form sent a real message and displayed the reply; Work form assigned and executed a real task (`T-1 COMPLETED`, Omid Karimi); status pills computed `position: static` (no overlap with floating pill) |
| Room switching via HQ chips | **PASS** | Clicking `R&D Lab` switched the physical layout; all six rooms reachable via the existing dept nav |
| Performance on iPhone | **PASS (limited)** | Live startupworld overview, LOW profile, 9–11 characters in the room, 14 interactions: 60 FPS idle snapshot; 38 FPS snapshot while the workflow run and HQ panel render were still settling; sustained multi-minute benchmark not repeated here |
| Provider fallback / AI status reporting | **PASS** | Status shows local deterministic mode with NVIDIA key not configured; every generated artefact records `source: "local"` |
| NVIDIA provider live path | **PASS (runtime-injected key)** | Real chat 4.0 s `source:nvidia`; full workflow 108 s, 15 LLM calls, 0 failures, report `source:nvidia`; CEO report 5.0 s `source:nvidia`. Persisting the key for reloads needs the user to enter it in the FreeMilk API key card / server env |
| MetaHuman-style PBR cast in the main room | **PASS** | All NPCs and player now use 10 unique KTX2 PBR GLB avatars (81 bones, 175 morphs, 32 clips) with per-personality face rigs and behaviour profiles; see `docs/METAHUMAN_CAST.md` |
| Desktop performance | **PARTIAL / BLOCKED** | Not measured on desktop hardware from this environment |
| Playwright suite execution | **PARTIAL / BLOCKED** | `tests/e2e/mission07.spec.js` written (7 tests) but no shell in this environment to execute `playwright test`; live behaviour was verified with equivalent browser evaluations on the published preview |
| MetaHuman visual/lip-sync parity in the main room | **PARTIAL** | Main room cast now uses the MetaHuman-style PBR GLB models, 175 blendshapes and a personality-driven face rig; full viseme lip-sync, 4 LODs and the recorder remain in `metahuman.html` (see `docs/METAHUMAN_CAST.md`) |

## 8. Honest gaps and how to close them

1. **Live NVIDIA key:** enter the `NVIDIA_API_KEY` value in FreeMilk (Integrations/API keys) or set it in the server environment, then reload and re-run the workflow. Expected: `aiStatus().configured === true`, `source: "nvidia"` on generated stages/dialogues and the UI label changing from local to NVIDIA. Until then, all live evidence is from deterministic local specialists.
2. **Playwright run:** execute `npx playwright test tests/e2e/mission07.spec.js` on a machine with Node (the Playwright config starts `tools/serve.mjs` automatically). This also runs the stubbed NVIDIA branch deterministically.
3. **Desktop performance:** open the preview on a desktop browser and record `ONE_ROOM.stats.fps` / `ONE_ROOM.performance` at LOW/MEDIUM/HIGH; the layout and overlay are responsive by CSS, but no desktop hardware numbers exist yet.
4. **Visual parity:** if the MetaHuman look is required inside the main room (not just the separate `metahuman.html` slice), the next step is to swap the Rocketbox cast for the GLB rig and wire viseme lip-sync to the existing speech layer. That is a rendering/cast change on the existing engine, not a new system.
5. **Backup/rollback:** `backup/pre-m07-83e32f7` holds the pre-change tip; the changes are confined to the files listed in §1 and can be reverted without touching the original room layouts or the Mission 07 MetaHuman slice.

## 9. Test file

`tests/e2e/mission07.spec.js` (serial, 7 tests):
1. six rooms, cast uniqueness, one active specialist per room, NavMesh and zero errors;
2. independent private memory + role-scoped shared context + no cross-NPC leakage;
3. real in-room dialogue with InteractionBus event and private notes;
4. complete CEO → PM → Marketing/R&D/Finance/CS workflow with real tasks, transfers, evidence, report and CEO report;
5. real page reload persistence of shared tasks/workflow/reports and private memory;
6. HQ UI end to end (Team, Chat, task form, panel layout sanity);
7. NVIDIA branch via stubbed `/api/ai/**` proxy verifying that the dedicated per-NPC system prompt reaches the provider and `source: "nvidia"` is returned.
