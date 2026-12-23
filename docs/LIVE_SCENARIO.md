# Live Startup Scenario — PetCare Hub Website (Zero → Launch Decision)

**Status: PASS — the full scenario ran live in the published preview, from idea intake at the CEO to the final CEO decision report, through all six rooms and all nine specialists.** Checked 24 December 2026 on iPhone (FreeMilk WKWebView).

> **خلاصهٔ فارسی**
> - **سناریوی آماده و تست‌شده:** ایدهٔ یک وب‌سایت جدید مراقبت از حیوانات خانگی با نام **PetCare Hub** (پیدا کردن دامپزشک/آرایشگر/نگهدارندهٔ مورد اعتماد، مقایسهٔ خدمات، رزرو نوبت و پروندهٔ سلامت حیوان) از صفر تا تصمیم نهایی راه‌اندازی اجرا شد.
> - **۱۱ مرحلهٔ زنده در UI:** دریافت ایده توسط CEO → تجزیهٔ بریف توسط مدیر محصول و انتقال ۸ وظیفه به اتاق‌ها → تحقیق بازار (بازاریابی) → طراحی UX وب‌سایت → برند و هویت بصری → مشخصات محصول → امکان‌سنجی فنی → برنامهٔ توسعه و راه‌اندازی → مالی و منابع → آمادگی مشتری/ارائه‌دهنده → گزارش تصمیم نهایی CEO. همهٔ مراحل در تب Work پنل Startup HQ به‌صورت زنده با وضعیت pending/active/done، مسئول، اتاق، شناسهٔ تسک و خلاصهٔ خروجی نمایش داده می‌شوند و اتاق سه‌بعدی هم به اتاق مسئول هر مرحله سوییچ می‌کند.
> - **اجرای واقعی با کلید NVIDIA (تزریق موقت در تست، بدون ذخیره در فایل):** ۱۸ فراخوانی LLM، ۰ خطا، ۱۱/۱۱ مرحله کامل، ۹ تسک واقعی همه completed با deliverable/evidence/review، ۹ گفتگوی بین‌اتاقی (۸ با NVIDIA و ۱ fallback محلی)، گزارش نهایی `R-1` از نوع `product-decision` با `source: nvidia` و ۱۰۸۹ کاراکتر؛ کل اجرا با احتساب سوییچ اتاق‌ها و مکث زنده ۱۷۴ ثانیه طول کشید.
> - **حالت محلی (بدون کلید):** همان سناریو با خروجی‌های اختصاصی وب‌سایت PetCare (بازار، UX، برند، مشخصات، امکان‌سنجی، توسعه، مالی، آمادگی مشتری و گزارش CEO) کامل اجرا شد: ۹ تسک، ۹ گفتگو، گزارش ۳۱۵۲ کاراکتری `R-1` با `source: local`.
> - **ماندگاری:** پس از Refresh واقعی صفحه، گردش‌کار `WF-1` (۱۱/۱۱ done)، ۹ تسک، ۹ گفتگو، گزارش R-1 (با `source: nvidia`) و تصمیم‌ها/اسناد/دانش سازمانی باقی ماندند؛ ۰ خطا.
> - **اجرا از داخل اپ:** وارد Startup World شوید → دکمهٔ **Startup HQ** → تب **Work** → بخش **Live startup scenario** → دکمهٔ **Run live scenario — from zero to launch**. پنل باز می‌ماند، مراحل زنده به‌روز می‌شوند و اتاق‌ها عوض می‌شوند؛ در پایان گزارش CEO نمایش داده می‌شود.
> - **محدودیت‌ها:** تست Playwright سناریو (`tests/e2e/live-scenario.spec.js`) نوشته شده ولی در این محیط بدون Shell اجرا نشده؛ شواهد زنده از ارزیابی مستقیم مرورگر روی پیش‌نمایش است. کلید NVIDIA برای ماندگاری بعد از reload باید در کارت API Key اپ یا env سرور وارد شود؛ تست زندهٔ بالا با تزریق runtime انجام شد و در فایل‌ها ذخیره نشده است.

---

## 1. The scenario

| Field | Value |
| --- | --- |
| Scenario id | `petcare-website` |
| Title | PetCare Hub — pet care booking website |
| Domain | `website` |
| Brief | Launch a new website for pet owners: find trusted vets, groomers and pet sitters, compare services, book appointments and keep pet health records. Take the idea from zero to a launch decision across all six rooms with real tasks, evidence and a CEO report. |
| Audience | Pet owners (primary) and independent vets, groomers and pet sitters (supply side) |
| Promise | Trusted local pet-care providers, transparent prices and a three-step booking flow |
| Key risks | Provider verification & trust, two-sided marketplace cold start, booking/cancellation/payment handling, privacy of pet health records |

The scenario definition lives in `src/startup/scenarios.js` (`LIVE_SCENARIOS`, `withScenarioStages`, `scenarioTimeline`). It reuses the existing `StartupOrg` workflow, `TaskSystem`, `InteractionBus`, `WorkSystem` activity hooks, NpcBrain profiles and the MetaHuman PBR cast; no separate task store or second brain exists.

## 2. Visible stages and room hand-offs

| # | Stage | Owner | Room shown | Real artefact |
| --- | --- | --- | --- | --- |
| 01 | Idea intake & opportunity brief | Arman Rahimi (CEO) | CEO Office | Root task `T-1` created & assigned to PM |
| 02 | PM breaks brief into room tasks & transfers | Daniel Cho (Product Manager) | Product Studio | 8 subtasks created, 7 real `WorkSystem.transfer` records |
| 03 | Market research & positioning analysis | Camila Torres (Marketing) | Growth Studio | Deliverable + evidence + PM review (`T-2`) |
| 04 | Website UX & journey design review | Elias Brandt (UX Designer) | Product Studio | Deliverable + evidence + review (`T-3`) |
| 05 | Brand, visual identity & asset plan | Yuki Tanabe (Brand/3D Lead) | Product Studio | Deliverable + evidence + review (`T-4`) |
| 06 | Product specification | Daniel Cho (PM) | Product Studio | Deliverable + evidence + CEO review (`T-5`) |
| 07 | Technical feasibility assessment | Dr. Noor Haddad (AI Research) | R&D Lab | Deliverable + evidence + review (`T-6`) |
| 08 | Development plan & prototype milestones | Mateo Rivas (Software Engineer) | R&D Lab | Deliverable + evidence + review (`T-7`) |
| 09 | Cost & resource validation | Omid Karimi (CFO) | Finance Office | Deliverable + evidence + review (`T-8`) |
| 10 | Pilot customer readiness plan | Leila Nouri (Customer Success) | Customer Success Center | Deliverable + evidence + review (`T-9`) |
| 11 | CEO final decision pack & launch gate | Arman Rahimi (CEO) | CEO Office | Decision report `R-1`, root task closed, decision/document/knowledge published |

Nine cross-room dialogues run between the PM and the owning specialist (research, design, brand, spec, feasibility + feasibility peer sync, development, finance, customer success). Each stage on the live timeline shows its owner, room, task id, source (`nvidia`/`local`) and summary; the active stage card carries a LIVE badge and the 3D room switches to the owner's room.

## 3. How to run it

- **UI:** Startup World → **Startup HQ** → **Work** → **Live startup scenario** card → **Run live scenario — from zero to launch**.
- **API:** `ONE_ROOM.startup.runLiveScenario({ fast: false, pauseMs: 1000, onStage })`; `ONE_ROOM.startup.scenarios()` lists built-in scenarios.
- With no NVIDIA key the scenario runs on the deterministic website-specific local specialists (all stages still produce website-grounded outputs and the report). With a key (`NVIDIA_API_KEY` / runtime `connectAi(key)`) the stages and dialogues run on the configured NVIDIA model (`nvidia/nemotron-3.5-lightning-30b-a3b` first preference, non-thinking mode).

## 4. Live test results (24 Dec 2026)

### 4.1 Real NVIDIA run (runtime-injected key)

- Entry: clicked **Run live scenario** in HQ Work tab.
- Model: `nvidia/nemotron-3.5-lightning-30b-a3b`; LLM calls **18**, failures **0**.
- Stages: **11/11 done**; room sequence: CEO → Product → Marketing → Product → Product → Product → R&D → R&D → Finance → Customer Success → CEO.
- Tasks: root + 8 subtasks = **9 total, 9 completed, 0 open**, 9 deliverables, 13 evidence records.
- Dialogues: **9** (8 `source:nvidia`, 1 local fallback); each 4 lines.
- Final report: `R-1` — **Product decision: PetCare Hub — pet care booking website**, `source: nvidia`, 1,089 chars (`DECISION: Approve PetCare Hub discovery bet ($145k, within $150k envelope)…` with six-week plan, owners, budget guardrails and risks).
- Duration: **174 s** including live stage pauses and room switches.
- Errors: `ONE_ROOM.errors = []`.
- Reload check: after a real page reload, `WF-1` remained `completed`, 11/11 stages done, 9 tasks completed, 9 conversations, report `R-1` persisted with `source: nvidia`, 3 decisions, 5 documents, 1 knowledge item, 0 errors.

### 4.2 Local deterministic run (forced "not configured" health stub)

- Fast run: 11/11 stages done, **9 tasks completed**, 9 deliverables, 13 evidence, **9 dialogues**, report `R-1` 3,152 chars `source: local`, all eight stage deliverables name PetCare Hub/pet-care website, 7 real PM transfers, all six rooms and all nine specialists involved, 0 errors.

### 4.3 Automated test written (not run here)

`tests/e2e/live-scenario.spec.js` (2 Playwright tests):
1. runs the PetCare Hub scenario through `runLiveScenario`, asserting the 11-stage log, room/role coverage, real tasks/deliverables/evidence, 7 transfers, 9 dialogues, website-grounded deliverables, report content, org records and 0 errors;
2. drives the HQ Work tab button, asserts the live timeline/LIVE banner/11 done stages/report, room switches and persistence after a real reload.

No shell is available in this environment, so the Playwright spec was not executed here; the live evidence above comes from browser evaluations and UI clicks on the published preview.

## 5. Files

| File | Role |
| --- | --- |
| `src/startup/scenarios.js` | Scenario definition, website extra stages (design/brand), full live timeline helper |
| `src/startup/org.js` | `runLiveScenario`, live stage log (`stageLog`/`activeStage`), room hook, website-specific local specialist outputs and website decision report, persisted workflow/tasks |
| `src/startup/ui.js`, `startup.css` | Live scenario card, 11-stage live timeline, LIVE banner, run button, auto room switching, active-stage scrolling |
| `src/main.js` | `ONE_ROOM.startup.runLiveScenario()` and `scenarios()` API |
| `tests/e2e/live-scenario.spec.js` | End-to-end scenario + UI/persistence test spec |

## 6. Honest limitations & next steps

- The scenario is a **startup/product decision process**, not a deployed public PetCare Hub website; it produces the full evidence pack and CEO launch decision, owner assignments and budget gate. Building the actual public website would be a separate implementation ticket after the CEO gate.
- The Playwright spec needs a run on a machine with Node (`npx playwright test tests/e2e/live-scenario.spec.js`).
- Live NVIDIA runs require the key to be present on the preview server (enter it in the FreeMilk NVIDIA API Key card) — otherwise the same scenario runs in clearly labelled local deterministic mode.
- The NVIDIA result is model-generated and can contain arithmetic slips (e.g. budget phrasing) or one dialogue falling back to local; every artifact records its real source and the local fallback remains available.
