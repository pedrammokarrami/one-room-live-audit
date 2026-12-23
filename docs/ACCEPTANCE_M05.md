# Acceptance M05 — NPC Identity, Specialized Intelligence & Autonomous Workforce

Branch: `feature/mission-05-npc-identity-intelligence`
Base: `3fab638` (Mission 04 seating acceptance `8735e1f` + the `828c6eb` docs
commit + the ten-person workforce commits are ancestors; Mission 04 history is
not modified).
Mission 04 acceptance: `docs/ACCEPTANCE_M04.md` (34 layouts, seating, moving
obstacles and animation regressions must keep passing).

Status: **pending final CI run on this branch** — this file is updated with
the actual GitHub Actions run URL, job IDs and results once the branch has
been pushed. Do not quote a PASS until the CI section below is filled from a
real run.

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

- 10 employees, 10 professions, 10 unique archetypes, 10 unique job titles,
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

## 4. CI

PENDING — updated below after the branch is pushed and the GitHub Actions
run completes.

## 5. Remaining limitations

- No finger rig in the Rocketbox cast; typing is the documented procedural
  wrist/forearm overlay on `SitType`.
- Hairstyles are procedural silhouettes, not a licensed hair asset pack.
- `localStorage` continuity is per origin/browser; clearing site data resets
  the workforce.
- No external LLM is called; the optional planner hook is unconfigured.
- Performance numbers are browser-specific and are reported only for the
  measured preview and CI runs.
