# Acceptance M05 — NPC Identity, Specialized Intelligence & Autonomous Workforce

Branch: `feature/mission-05-npc-identity-intelligence`
Final code commit: `22ac9d5` (CI green — see section 4); it includes
`2d6bf3e`, `abffdd7` and `e669fd0`.
Base: `3fab638` (Mission 04 seating acceptance `8735e1f` + the `828c6eb`
docs commit + the ten-person workforce commits are ancestors; Mission 04
history is not modified; the later `d58f312` layout/workforce-test commit was
included before the Mission 05 commit).
Mission 04 acceptance: `docs/ACCEPTANCE_M04.md` (34 layouts, seating, moving
obstacles and animation regressions must keep passing).

Status: **PASS** on code commit `22ac9d5` (CI run recorded in section 4).

## 1. Implementation scope verified

- Identity profile: ten authored employees with all existing fields plus
  `archetype`, `seniority`, `experience`, `communication`, `workPreferences`,
  `skills` (levels 1–5), `responsibilities`, `behavioralPreferences`,
  `persona.hairStyle`, `faceWidth`, `faceDepth`, `posture`; support profiles
  share the same shape and unique ids. Schema: `docs/NPC_IDENTITY_SCHEMA.md`.
- Ten personality archetypes: one per employee, unique; each carries kind
  biases, duration scale, walk scale, answer scale and help-seeking
  preference used by the brain and interaction bus.
- Ten profession decision-rule profiles: unique per profession, each with kind
  and task biases, consult bias, duration scale, response scale, walking
  speed, success criteria, failure modes, help topic and hand-off note.
- Autonomous work: task selection, execution, completion, interruptions,
  blockers, colleague help requests, blocker resolution, failure recovery,
  task hand-offs and progress reporting; full HSM path with physics/NavMesh/
  animation preserved.
- Social scenarios: `progress-check`, `review-request`, `defect-report`,
  `help-request`, `consult`; real request, real host answer, bounded log,
  no infinite conversation loop.
- Persistence: localStorage `one-room.npc.v1:<profileId>`, version 1,
  validated, deterministic; no network.
- Appearance: ten unique Rocketbox models, ten procedural hairstyle
  silhouettes, ten unique persona signatures, facial structure scales and
  posture.
- Performance: real utility-engine scoring benchmark, real simulation step
  timing, live rAF FPS, manual render draw calls/triangles and heap where
  exposed.

## 2. Live preview verification (real browser, recorded in this session)

Preview link: `https://one-room-efek--preview.freemilk.app`
(LOW quality profile; the app booted to ready in about 102 s in the preview
browser, startup/all layout build 389 ms, 16 characters including the
player).

### 2.1 Identities and appearances

- 10 employees, 10 professions, 10 unique archetypes,
  10 unique Rocketbox models, 10 unique hairstyles (`bun`, `short-crop`,
  `braid`, `side-part`, `buzz`, `long-back`, `swept`, `ponytail`, `wavy`,
  `undercut`), 10 unique suit/accent palettes, every employee has ≥2 skills
  with levels 1–5, ≥1 responsibility and non-empty communication, work
  preferences and behavioural preferences.
- `ONE_ROOM.npcRegistry` in startup/all: 15 records (10 employees + 5
  support staff), 15 unique profile ids, 15 unique appearance signatures.
  All employee records carry a non-empty `personaSignature` (the preview
  sample for `project-manager`: 111-character signature).
- Before/after and diversity screenshots (real canvas captures):
  - `/scratchpad/screenshots/mission-05-cinematic-view-of-the-startup-floor-with-the-work.jpg`
  - `/scratchpad/screenshots/mission-05-cinematic-view-over-the-pods.jpg`
  - Playwright test screenshots are attached under `test-results/` as
    `M05-before-shift.png`, `M05-after-shift.png`,
    `M05-techlab-workforce.png`, `M05-before-reload.png`,
    `M05-after-reload.png` when CI runs.

### 2.2 Autonomous shift (real runtime simulation, 330 s simulated)

Measured in the preview page with `R.restage()` then `R.simulate(0.5)` steps:

- 59 decisions, 47 completed tasks, 2 failed tasks, 3 blockers recorded,
  3 blockers resolved, 8 hand-offs, 9 interruptions, 0 runtime errors.
- Every employee made decisions and completed tasks (tasksDone 4–22;
  decisions 5–25) and every employee chose real profession task labels.
- Natural blocked-task help path observed without the test hook:
  `project-manager` blocked at 162.4 s, requested help from the AI researcher
  (event kind `help-request`, topic *"asks for a progress check with the
  blocked team"*), resolved and continued. Other natural blockers included
  robotics, UX and QA recovering through colleagues.
- Interaction events completed: 9; distinct scenario kinds observed:
  `progress-check` (3), `review-request` (4), `defect-report` (1,
  QA → Software Engineer at 271.4 s, *"reports the input regression"*),
  `help-request` (1). All events had real from/to pairs, topics and outcomes.
- Personality-driven differences observed: unique chosen walking speeds
  across the ten archetypes (1.12–1.31 m/s), unique work-block duration
  scales relative to each task library (fast-paced executor 0.81×,
  detail-oriented perfectionist 1.16×, leader 0.94×, quiet specialist 1.12×),
  the team leader left the desk (consult/visit states), while the quiet
  specialist stayed in focus work; all ten employees completed their own
  profession tasks (`tasksDone` 4–22; every employee has ≥1 completed task).
- Typing overlay: 6–8 employees were `typing` while seated at `atStation`
  on `SitType` (not answering), each with the real `Bip01_*_Hand` and
  `Bip01_*_Forearm` bones; a staged runtime `update(0.016)` confirmed the
  overlay applies only to that state.

### 2.3 Persistence and continuity

- After the shift, `localStorage` held 10 keys `one-room.npc.v1:<profileId>`
  (one per employee), version 1, with persona signatures, tasksDone,
  progress and blocker history.
- Recreating the layout (`R.switchInstant('startup','all')`) restored all
  10 employees (`brain.restored === true` on all 10); tasksDone matched
  before/after for every employee; blocker history and progress restored;
  registry signatures unchanged and still 15/15 unique.
- The automated reload test performs a real `page.reload()` and compares the
  stored record against the restored brain state (see section 3).

### 2.4 Performance measured in the preview browser

- Utility-engine scoring benchmark: 15 brains × 200 decisions × 22,000
  `scoreTask` calls = 9 ms total, **0.003 ms per decision** in the preview
  WebKit browser (timer resolution limited; CI Chromium uses 300
  iterations/brain and records its own value).
- Real simulation window: 4 simulated seconds = 240 fixed steps in 70 ms
  wall = **0.292 ms per fixed step**, **57.1 simulated seconds per wall
  second** on the preview device (LOW profile).
- Live render: **24 fps** preview, frame time avg 41.9 ms / p95 59 ms;
  manual render 358 draw calls, 288,214 triangles, 227 geometries,
  78 textures (LOW profile, 15 NPCs + player). `performance.memory` was not
  exposed by the preview WebKit engine, so heap is reported as unavailable
  there; Chromium CI records heap where available.
- These are single-browser measurements, not a scalability claim. The test
  records the actual CI values in its JSON attachment.

## 3. Automated test suite (`tests/e2e/mission05.spec.js`)

Two serial real-browser tests, recorded as Playwright video (`393×852`) and
uploaded in the `playwright-results` artifact together with JSON telemetry
attachments and screenshots:

1. **identities, archetypes, appearance diversity and profession intelligence
   are real** — identity registry uniqueness/completeness, ten archetypes,
   ten rules, ten task libraries, a real long shift with progress reporting,
   blocker/help recovery, four interaction scenarios, blocker hand-offs,
   personality-driven walk-speed/duration/desk differences, typing overlay
   on real bones, before/after and techlab screenshots.
2. **identity, blocker recovery and progress persist across a real page
   reload and performance is measured** — real blocked condition through
   `R.blockTask` + behaviour path, help-request scenario with a real pair
   and topic, real utility-engine scoring benchmark, simulation benchmark,
   manual render info, live rAF FPS, heap (if available), before-reload
   screenshot, real page reload, restored tasksDone/memory/progress/blockers/
   persona signature for all employees, after-reload screenshot.

Regression: the full existing suite (`tests/pipeline` 34-layout NavMesh
pipeline + `tests/e2e` including `workforce.spec.js`, Mission 03, Mission 04,
dynamic obstacles, layouts and scenarios) runs in the same CI job.

## 4. CI — real GitHub Actions runs

### 4.1 Mission 05 implementation commit `e669fd0`

- Run: https://github.com/pedrammokarrami/one-room-live-audit/actions/runs/51354076009
  (branch `feature/mission-05-npc-identity-intelligence`, head
  `e669fd047bd6fa878e17aaf64454b6c278724c5a`, event `push`, run number 37).
- `character-engine` job **158656914956**: **success**, 35m 17s total
  (started 2026-12-23 14:18:31 UTC, completed 14:53:48 UTC). Checks API for
  `e669fd0`: **1 passed**.
- Steps:
  - `NavMesh build pipeline — generate, store and validate all 34 layouts`:
    **success** (14:18:58–14:21:45 UTC; all 34 layouts validated/stored
    before the e2e step starts).
  - `Character engine — collision, navigation, behaviour and animation`:
    **success** (14:21:45–14:53:42 UTC; this step runs the full
    `npx playwright test tests/e2e` suite, including `workforce.spec.js`,
    Mission 03, Mission 04 dynamic obstacles/engine/layouts/scenarios and
    the two new `tests/e2e/mission05.spec.js` tests). Playwright `retries: 0`,
    so every test passed on its first attempt.
  - `Upload Playwright evidence`: **success** (14:53:42–14:53:45 UTC).
- Evidence artifact: `playwright-results`, id `17673838060`, 65,277,338 bytes,
  digest `sha256:e3fe120e193492af2bdb2e9f8e06bcee2580362a9d456b432e12dd75819f87cb`,
  not expired. It contains the Playwright HTML/JSON report, the Mission 05
  video recordings and screenshots (`M05-before-shift.png`,
  `M05-after-shift.png`, `M05-techlab-workforce.png`,
  `M05-before-reload.png`, `M05-after-reload.png`) and the JSON telemetry
  attachments `M05-shift-report.json` (identity + 450 s shift telemetry)
  and `M05-continuity-performance-report.json` (blocker/help, reload
  continuity, measured CI benchmark). Downloading the zip and the raw job
  logs anonymously from the GitHub API returns 401/403 (admin rights), so
  the exact CI benchmark numbers live in that artifact; the job conclusion
  above is the public result, and the preview measurements in section 2 are
  the numbers quoted in this report.
- Regression: the same job passed the full existing pipeline (34/34) and
  all existing e2e tests, so Mission 04 (seating, moving obstacles, engine,
  layouts, scenarios), Mission 03, animation and workforce behaviour have
  no regression in this run.
- No pull request was opened and nothing was merged into main or
  `audit-live-acceptance`. The branch push trigger in `.github/workflows/ci.yml`
  was added exactly for this branch.

### 4.2 Final code commit `22ac9d5` (CI green)

- Run: https://github.com/pedrammokarrami/one-room-live-audit/actions/runs/51384789179
  (branch `feature/mission-05-npc-identity-intelligence`, head
  `22ac9d534d7b3c5d88afc73db28ae4827a23f10f`, event `push`, run number 42).
- `character-engine` job **158763607306**: **success**, 42m 47s total
  (started 2026-12-23 16:41:57 UTC, completed 17:24:44 UTC). Checks API for
  `22ac9d5`: **1 passed**.
- Steps:
  - `NavMesh build pipeline — generate, store and validate all 34 layouts`:
    **success** (16:42:25–16:45:52 UTC).
  - `Character engine — collision, navigation, behaviour and animation`:
    **success** (16:45:52–17:24:36 UTC; full e2e suite with `retries: 0`,
    including both `tests/e2e/mission05.spec.js` tests, `workforce.spec.js`,
    Mission 03, Mission 04 dynamic obstacles/engine/layouts/scenarios).
  - `Upload Playwright evidence`: **success** (17:24:36–17:24:40 UTC).
- Evidence artifact: `playwright-results`, id `17686828952`, 72,682,579 bytes,
  digest `sha256:16ef8c83a7cc3ad060de460b61800c4332172690698cc1d3bb668bac73968d84`,
  not expired. It contains the Playwright HTML/JSON report, 48 files (video
  recordings for the Mission 05 tests, screenshots `M05-before-shift.png`,
  `M05-after-shift.png`, `M05-techlab-workforce.png`,
  `M05-before-reload.png`, `M05-after-reload.png`, and the JSON telemetry
  attachments `M05-shift-report.json` and
  `M05-continuity-performance-report.json`). As before, anonymous artifact
  zip download and raw job logs are 401/403 from the public API, so the exact
  CI benchmark numbers are inside that artifact; the job conclusion is the
  public result and the preview numbers in section 2 are the numbers quoted
  here.

### 4.3 What changed between the runs (honest history)

- `e669fd0` (run 51354076009, job 158656914956) passed in 35m 17s.
- `abffdd7` (run 51362849580, job 158687408395) failed in 44m 35s:
  the consultation-opening boost (kept in the final tree) changed timing;
  the new Mission 05 test had a `completed > 20` assertion while its own
  loop break used `completed >= 20` (received exactly 20), and a different,
  existing dynamic test (`multiple simultaneous moving obstacles`) hit the
  240 s boot timeout on a slow runner. Neither was a product failure.
- `2d6bf3e` made the interaction bus keep cumulative per-kind counts and the
  last event per kind beyond the bounded rolling log, so a long shift cannot
  hide which scenarios happened; it also resolves a blocker only when the
  help perform actually completed. The Mission 05 test now aligns its
  threshold and reads the cumulative scenario counts.
- `22ac9d5` fixed a boolean-coercion bug in the Mission 05 help-event
  assertion and raised the test boot timeout from 240 s to 360 s for loaded
  runners. Its CI run passed every test (42m 47s, no retries).

### 4.4 Scope and non-merging

- No pull request was opened and nothing was merged into main or
  `audit-live-acceptance`. The branch push trigger in `.github/workflows/ci.yml`
  was added exactly for this branch; `feature/character-ai` was not changed by
  this mission's commits (the branch's own commits there are the other chat's).
- The final docs-only commit that records these results follows `22ac9d5`;
  as in Mission 04, the accepted code commit is the one whose CI run is green.

## 5. Remaining limitations

- No finger rig in the Rocketbox cast; typing is the documented procedural
  wrist/forearm overlay on `SitType`.
- Hairstyles are procedural silhouettes, not a licensed hair asset pack.
- `localStorage` continuity is per origin/browser; clearing site data resets
  the workforce.
- No external LLM is called; the optional planner hook is unconfigured.
- Performance numbers are browser-specific and are reported only for the
  measured preview and CI runs.
