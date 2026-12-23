# Mission 05 — NPC Identity, Specialized Intelligence & Autonomous Workforce

Branch: `feature/mission-05-npc-identity-intelligence` (created from the
Mission 04/worforce baseline `3fab638`, whose Mission 04 seating acceptance
is recorded in `docs/ACCEPTANCE_M04.md` on `8735e1f`).

This mission extends the existing Petros workforce (the ten employees, the
independent brains, the interactive consultation bus and the Mission 04
animation/seating engine) with persistent identities, a real personality
archetype layer, profession-specific decision rules, blocker/help recovery,
progress reporting, task hand-offs and local continuity across reloads. The
workforce stays offline: no planner, no network, no LLM is required for
ordinary simulation.

## 1. What was built

### 1.1 Unique persistent identity profile

All ten authored employees in `src/character/roster.js` now carry, in addition
to their existing profession, callsign, persona, nine personality traits,
expertise, knowledge, goals, schedule, behaviour, relationships and
performance:

- `archetype` — one of the ten personality archetypes (one per employee)
- `seniority` and `experience` — role seniority and years of experience
- `communication` — `style`, `pace`, `candor`, `formality`, `channel`, `note`
- `workPreferences` — `mode`, `collaboration`, `autonomy`, `peak`, `environment`
- `skills` — named skills with levels 1–5
- `responsibilities` — the real duties of the profession
- `behavioralPreferences` — `interruption`, `helpSeeking`, `breakStyle`, `handoff`

Supporting staff (`supportProfile()`) get the same profile shape, deterministic
archetype, seniority, skills, responsibilities, communication, work preferences
and a strengthened unique id suffix. The schema is in
`docs/NPC_IDENTITY_SCHEMA.md`.

### 1.2 Ten personality archetypes that drive behaviour

`src/character/ai/intelligence.js` defines `ARCHETYPES`:

| Archetype | Employee | Behavioural effect |
| --- | --- | --- |
| independent-researcher | Dr. Noor Haddad | deep focus, few consults, shorter answers |
| analytical-problem-solver | Mateo Rivas | evidence-first focus/review/inspect |
| detail-oriented-perfectionist | Ingrid Solberg | longer blocks, more reviews/inspections |
| creative-innovator | Yuki Tanabe | reviews, visits and cross-discipline consults |
| quiet-specialist | Dmitri Volkov | narrow focus lane, short answers, few consults |
| curious-experimentalist | Amara Okafor | inspections, visits and cross-discipline discussion |
| fast-paced-executor | Lucas Ferreira | short frequent blocks, fast walking, brief breaks |
| confident-team-leader | Daniel Cho | floor walks, progress checks, longer answers |
| friendly-collaborator | Elias Brandt | answers first, consults and visits often |
| strategic-thinker | Tomas Novak | longer planning blocks, reviews and gated visits |

Each archetype carries `kindBias`, `durationScale`, `walkScale`, `answerScale`
and `helpSeeking`. The brain applies these at every decision; the chosen
`walkSpeed` and duration scale are observable in the decision log, and the
interaction bus applies `answerScale` to the host's response time.

### 1.3 Profession-specific intelligence

`PROFESSION_RULES` in the same module gives each of the ten professions its
own decision-rule table: `kindBias`, `taskBias`, `consultBias`,
`durationScale`, `responseScale`, `walkSpeed`, `successCriteria`,
`failureModes`, `helpTopic` and `handoff`. The existing per-profession task
libraries (`src/character/tasks/library.js`, 5 profession tasks + 4 generic
tasks each) remain the task set; the rules decide which are chosen, how long
they run, what counts as success and what blocks them. There is no single
generic behaviour tree: the shared HSM is parameterised by the profession's
tasks, rules and archetype.

### 1.4 Autonomous work, blockers, help and hand-offs

`src/character/ai/brain.js` and `src/character/behaviors/employee.js` add:

- **Progress reporting** — `chooseActivity` records planned decisions;
  `beginTask`, `completeTask`, `blockTask`, `resolveBlocker`,
  `interruptTask` and `handoffTask` record status, task, reason, success/failure
  note and time. Reports are aggregated in `workforceReport().reports` and
  stored in the brain's `progressLog`.
- **Blockers** — a walk that times out or is stuck, or a host that became
  busy before arrival, records a real blocker in the brain (`blockers`,
  `progress.blocked`). The employee walks to a colleague selected by
  `chooseHelpHost()` (relationships first, then the employee's
  `behavioralPreferences.helpSeeking`), opens a real `help-request`
  interaction, the host answers, the blocker resolves (`progress.resolved`)
  and the original task continues and completes. If no helper is available
  or the helper walk fails, the behaviour recovers through its own
  `returnHome`/re-plan loop; the blocker history stays visible.
- **Interruptions** — a host answering a colleague while seated records an
  interruption, switches from `SitType` to `SitIdle`, answers for a duration
  scaled by personality/profession and returns to work.
- **Hand-offs** — a completed consultation/hand-off records what was handed
  to whom (`handoffs`, `progress.handoffs`).
- **Recovery** — existing NavMesh stuck recovery, re-planning, step-aside and
  seat conflict handling are preserved; blocked tasks now use the same path.
- **Test hook** — `ONE_ROOM.blockTask(nameOrId, reason)` asks the real
  runtime behaviour handler to inject a blocked condition on one seated
  employee; the same path (walk, help request, answer, resolve/return) runs.
  It is used only for the dedicated blocker test; the long shift test also
  observes naturally occurring blockers and help requests.

### 1.5 Social interaction scenarios

`interactionKind(profile, intent)` in `intelligence.js` classifies a real
request into a professional scenario:

- `progress-check` — a project manager checks progress with a team
- `review-request` — design / code / visual / telemetry review
- `defect-report` — QA reports a regression, or a failed board is handed over
- `help-request` — a blocked employee asks a colleague for help
- `consult` — ordinary technical consultation

`InteractionBus` (`src/character/interactions/events.js`) stores the kind,
topic, both identities, the response time when answered and the outcome. There
is at most one open request per host, requests expire when the visitor never
arrives, and completed requests are bounded in the log.

### 1.6 Appearance diversity

`src/character/appearance.js` now builds a vertex-coloured hairstyle
silhouette per persona (`bun`, `short-crop`, `braid`, `side-part`, `buzz`,
`long-back`, `swept`, `ponytail`, `wavy`, `undercut`) on the head bone,
applies small facial structure scales (`faceWidth`, `faceDepth`) to the head
bone and keeps natural posture (`upright`, `forward`, `focused`, `relaxed`,
`guarded`, `open`) as a head pitch bias in the procedural gaze overlay. The
ten employees have ten unique Rocketbox models, ten unique hairstyles, ten
unique suit/accent palettes, ten unique hairstyle/face/build/posture/accessory
signatures (the full signature is exported in the identity registry).

### 1.7 Procedural typing overlay

The Rocketbox `SitType` clip is the seated-at-table breathing clip and has no
finger animation. `CharacterRuntime._applyTyping()` adds a small post-mixer
wrist/forearm motion on the rig's real `Bip01_*_Hand` and
`Bip01_*_Forearm` bones while the employee is seated at its own workstation,
in `atStation`, on `SitType` and not answering. The amplitude follows
precision and the stroke rate follows diligence; it is applied after
`ch.anim.update(dt)` so it never accumulates, and never fakes an unrelated
clip or prop. This is documented as a temporary procedural stand-in, not a
finger rig.

### 1.8 Local-first memory and continuity

`src/character/storage.js` is the only localStorage access point:

- key prefix `one-room.npc.v1:`
- one record per profile: `one-room.npc.v1:<profileId>`
- schema `{ v: 1, id, name, profession, archetype, personaSignature,
  tasksDone, decisions, intentSerial, lastVisitAt, blockerSerial, needs,
  performance, memory, relationships, blockers, handoffs, progressLog,
  progress, savedAt }`
- validates `v === 1`, matching id, name and profession; a malformed or
  foreign record is ignored and the brain starts fresh
- no network, no external AI API, synchronous small writes; quota/storage
  errors are swallowed safely
- writes happen at meaningful events only: task completion, blocker,
  resolution, interruption, hand-off and every sixth decision — never per frame
- `ONE_ROOM.npcRegistry` exports the live identity registry as JSON data.

### 1.9 Performance instrumentation

`NpcBrain.benchmarkScoring()` runs the real utility engine on every task in
the person's library for a given number of decisions and returns measured
milliseconds. `CharacterRuntime.benchmark()` benchmarks every brain, then runs
a real simulation window and reports fixed-step cost, simulated seconds per
wall second, decisions in the window and AI decision time share. The dedicated
test also measures live rAF frame rate, manual render draw calls/triangles,
geometries/textures and JS heap where the browser exposes
`performance.memory`. No scalability is claimed beyond the measured numbers.

## 2. Architecture

```
src/character/
├── roster.js                       ten identities + supporting-staff profiles (schema in docs/NPC_IDENTITY_SCHEMA.md)
├── ai/intelligence.js              ARCHETYPES, PROFESSION_RULES, interactionKind()
├── ai/brain.js                     utility engine with rules/archetype/work pref, memory,
│                                   blockers/help/hand-offs/progress, persistence, benchmark
├── storage.js                      local-first versioned localStorage schema + registry export
├── assignments.js                  workstation assignment + chooseHelpHost()
├── behaviors/employee.js           HSM walk/perform/consult/help/recovery/hand-off path
├── interactions/events.js          interaction bus with kinds, answer time, bounded log
├── appearance.js                   hairstyles, facial structure, posture, accessories
├── runtime.js                      registryExport(), progress aggregate, typing overlay,
│                                   blockTask hook, benchmark(), persistence via brain
└── …                               (existing engine, physics, nav, seating untouched)
docs/
├── NPC_IDENTITY_SCHEMA.md
├── NPC_BEHAVIOR_ARCHITECTURE.md
└── ACCEPTANCE_M05.md
tests/e2e/mission05.spec.js         Mission 05 acceptance tests (video + screenshots + JSON)
```

## 3. How to run

```bash
npx playwright test tests/e2e/mission05.spec.js      # Mission 05 suite
npx playwright test tests/e2e/workforce.spec.js      # existing workforce regression
npx playwright test tests/e2e                          # full Mission 03/04/05 regression
```

The tests boot the real room in headless Chromium (SwiftShader WebGL), drive
the real runtime (`R.simulate`, real Physics/NavMesh/animation/behaviour) and
record video, screenshots and JSON telemetry under `test-results/`.

## 4. Evidence and limitations

Actual measured evidence, screenshots, JSON reports and CI links are recorded
in `docs/ACCEPTANCE_M05.md`. Honest limitations:

- The Rocketbox characters are low-poly, have no imported textures and no
  finger bones. The typing motion is a procedural wrist/forearm overlay on top
  of `SitType`, documented as a temporary stand-in.
- Hairstyles are procedural vertex-coloured silhouettes built from the room's
  geometry vocabulary, not a licensed hair asset pack. A dedicated hairstyle
  asset pack would be the next visual-quality step.
- The local store is per browser/origin (`localStorage`); clearing site data
  starts the workforce fresh. It stores no secrets and makes no network calls.
- No external LLM is called in this build; `setPlanner` remains an optional
  asynchronous hook and `workforce.offline === true` in this build.
- Performance numbers are specific to the measured browser/browser matrix;
  see `docs/ACCEPTANCE_M05.md` for the actual preview and CI measurements and
  do not extrapolate beyond them.
