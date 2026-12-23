# Mission 06 — Autonomous Employee Intelligence & Real Work Execution

Branch `feature/mission-06-autonomous-workforce`, based on `feature/character-ai`
`1932868` (Mission 05). The existing ten employees, their identities, personas,
workstations, NavMesh navigation, animation, schedules and consultation bus are
unchanged; this adds the work they actually do.

## 1. What was added

```
src/character/work/
├── fixture.js        controlled test repository + isolated Worker executor
├── tools.js          ToolRegistry: permissioned, approval-gated, real tools
├── taskgraph.js      TaskSystem + KnowledgeBase: tasks, dependencies, evidence, reviews, escalation
└── intelligence.js   EmployeeIntelligence (understand/plan/execute/evaluate/report) + WorkSystem
```

`WorkSystem` is owned by the character runtime (`runtime.work`) and exposed as
`ONE_ROOM.work`, and its summary is included in `ONE_ROOM.workforce.work`.

### Provider-independent intelligence layer
`WorkSystem.understand(task)` names the deliverable, the tools the profession
may use and whether the work needs an approval. `plan(task)` produces concrete
steps from a local deterministic library (`WORK_PLANS` per profession); a host
may supply an asynchronous provider through `work.setProvider(fn)` (an existing
SDK, an MCP bridge, anything that resolves a plan). A well-formed provider plan
is used; a failing or malformed one is recorded (`providerInfo.failures`,
`lastError`) and the local plan runs instead. Nothing in the page holds a
credential: the provider function belongs to the host page. No provider is
configured by default, so the room runs fully offline (`work.snapshot().offline`
is `true`).

### Real execution tools (`tools.js`)
| Tool | Permission | Approval | What it really does |
| --- | --- | --- | --- |
| `repo.list` / `repo.read` | `repo.read` | — | list/read files of the controlled repository inside the isolated Worker |
| `code.patch` | `repo.write` | yes | apply a real change to a file in the isolated Worker and return a unified diff + hashes |
| `test.run` | `test.run` | — | execute the controlled repository's test suite in the isolated Worker and return per-test pass/fail |
| `git.commit` | `git.commit` | yes | record a real commit (tree hash, parent, file hashes) in the controlled repository |
| `repo.inspect` | `repo.read` | — | `fetch` a real file served from this repository and statically analyse it (lines, functions, exports, hash) |
| `research.source` | `research` | — | `fetch` a real served document and extract its headings with line numbers |
| `security.scan` | `security.scan` | — | `fetch` real served sources and report line-numbered pattern findings |
| `data.analyse` | `data.analyse` | — | measure the live workforce report (needs means, quality, decisions, task labels) for a reproducible report |
| `knowledge.publish` | `knowledge` | — | publish a reusable finding with its sources to the shared knowledge base |

`work.registerTool(def)` lets the host add existing capabilities (SDK, MCP)
with a permission; external tools require an approval by default. Permissions
are per profession (`PROFESSION_PERMISSIONS`); write tools refuse to run
without an approval object and cannot be approved by their own assignee.

### Controlled test repository and isolated execution (`fixture.js`)
The controlled repository is a small CommonJS `petros-pricing` package with a
genuine defect (`applyDiscount` rounds the discount before subtracting) and a
6-case test suite. The repository, its patch operation, its test runner and its
commit log live **inside a Web Worker built from a Blob**. The page sends
messages with an id and receives the result; a cancellation terminates the
Worker, a timeout rejects the request, and the fixture code is never evaluated
in the page realm. The Worker is re-created from the pristine fixture after a
cancellation. If a Worker cannot be created a same-thread sandbox is used and
reports `isolated: false`.

### Shared task and knowledge system (`taskgraph.js`)
Every task has a unique id (`T-n`), title, objective, acceptance criteria, an
assignee, status, created/updated/started/submitted/completed timestamps,
parent/children dependencies, execution steps, real tool calls with their
results, deliverables, evidence, blockers, approval, reviewer, review outcome,
escalation, attempts and close-out. States: `open → assigned → working →
blocked / submitted → reviewing → completed | failed | cancelled`.

- The Project Manager breaks a task down into subtasks with assignees and
  dependencies.
- A colleague can be asked for help or a task transferred with its context.
- A blocker can be raised and answered; an unresolved decision can be escalated
  to the CEO (`escalate`).
- `openConsultation()` opens a real request in the existing InteractionBus
  between two employees for a work question and records the consultation on the
  task: in the workflow QA's consultation with the engineer carries the failing
  tests and the defect task, so the conversation produces an actionable result.
- `complete()` **refuses** unless there is evidence, an accepted review, a
  reviewer other than the assignee, and every child task is completed — so an
  animation or a verbal "done" can never close a task.
- `KnowledgeBase` holds findings with their sources and records reuse.

### Observable execution and visual integration
`runtime.work.visualFor(employeeId)` exposes the running step's activity
(`coding`, `research`, `review`, `reporting`, `collaborating`); the employee
behaviour switches the seated clip to the actual activity while a task step
runs (`SitType` for coding, `SitIdle` for research, `Present` for review) and
the debug overlay prints the activity label beside the profession. The activity
clears when the step or task ends.

### Acceptance workflow (`work.runWorkflow()`)
1. **CEO** creates and assigns *Ship the pricing discount fix* to the PM.
2. **PM** breaks it down into the SWE change task and the QA verification task
   (dependent), and approves the SWE's write.
3. **SWE** claims the task, reads `src/pricing.js`, applies a real patch
   (`roundMoney` on the discount), commits it and runs the suite.
4. **QA** runs the real tests against the changed code and reports the 2
   failures; it files a defect task for the SWE, assigned and approved.
5. **SWE** fixes the failure with a second real patch (exact discount, rounded
   total), commits, and runs the suite (6/6 pass).
6. **QA** reviews the fix and re-verifies the corrected code with a real test
   run (6/6 pass) and submits its verification evidence.
7. **PM** reviews and closes QA's task and the SWE's task.
8. **CEO** accepts the evidence and closes the assignment.
9. Every action is recorded in the workforce activity history under
   `ceo`, `project-manager`, `software-engineer` and `qa-engineer`.

## 2. Real evidence recorded in the preview

From the live preview page (`one-room-efek--preview.freemilk.app`, LOW profile,
WebKit), after `ONE_ROOM.work.runWorkflow()`:

- Workflow `ok: true`, `offline: true`, 0 runtime errors.
- Before the fix QA's real test run: **4/6 passed, 2 failed** (e.g.
  `applyDiscount(2.5, 15): expected 2.13, got 2.12`); after the fix: **6/6 passed**.
- 4 tasks completed (root, SWE, QA, defect), 10 real tool calls, 12 deliverables
  and 12 evidence records; the trace is
  `ceo.assign → pm.breakdown → pm.approve → swe.change → qa.report-failure →
  swe.fix → pm.close-defect → qa.verify → pm.close-qa → pm.close-swe → ceo.accept`.
- Tool calls recorded: SWE `repo.read, code.patch, git.commit, test.run`, QA
  `repo.read, test.run` (twice), the defect fix `repo.read, code.patch,
  git.commit, test.run`.

## 3. Automated tests

`tests/e2e/mission06.spec.js` (Playwright, serial):
1. the complete workflow with real tool calls, tests failing then passing,
   reviews, evidence and the activity history of every employee;
2. a failing provider falls back to the local deterministic plan;
3. duplicate-execution prevention (two concurrent runs execute once),
   timeout → blocked, recovery, cancellation (worker terminated) and recovery
   from the pristine fixture, dependency gating;
4. permissions, approval enforcement, no self-approval, no self-review, and
   `complete()` refusing without evidence/review;
5. real tools on the served repository and the live telemetry
   (`repo.inspect`, `research.source`, `security.scan`, `data.analyse`,
   `knowledge.publish`) and a permission refusal;
6. an employee executing a real task shows its activity in the room state and
   clears it when done;
7. the workforce report carries the shared tasks, activity history and
   knowledge.

All existing suites are unchanged and run in the same CI job
(`tests/pipeline` + `tests/e2e`). The CI workflow now also triggers on pushes
to `feature/mission-06-autonomous-workforce`.

## 4. What is real and what remains simulated

**Real:** the controlled repository is executed (patched, committed, tested) in
an isolated Worker; the served source files and documents are fetched from the
same origin and analysed; the telemetry report is measured from the live
runtime; tasks, dependencies, tool calls, deliverables, evidence, reviews,
blockers, escalation, history and knowledge are recorded by real code and real
results.

**Not done here / still simulated:**
- The "repository change" is applied to the controlled in-browser test
  repository, not to the GitHub repository: a browser page cannot push commits
  without a credential, and credentials must not live in the frontend. An MCP
  or Git-backed tool can be registered through `work.registerTool` by the host.
- The employee's physical animation is still the existing clip library: the
  visual layer reflects task state (which activity, which task step) but there
  is no literal typing of source characters on screen — the typing animation is
  contextual, and completion is decided only by tool results and evidence.
- The local planner is a deterministic profession task library for the
  controlled repository; a general-purpose LLM planner is an optional provider,
  never required and not called by this build.
- The Worker runs our own fixture code; it is isolated from the page, not a
  security sandbox for untrusted code (no CSP/iframe boundary beyond the Worker
  realm).

## 5. CI record

Workflow `CI` (`.github/workflows/ci.yml`, job `character-engine`), run on
pushes to `feature/mission-06-autonomous-workforce`:

| Commit | Job | Result |
| --- | --- | --- |
| `ceab39b` | 158892723075 | passed (42m 14s) |
| `2e0729c` | 158896166314 | passed (23m 16s) |
| `ce47ca5` | 158896933078 | **cancelled by the 45m job timeout during artifact upload**, after every test had passed |

Job 158896933078 on `ce47ca5`: the log shows `38 passed (41.1m)` —
`e2e/mission06.spec.js` 7/7 (lines 13–19), `e2e/workforce.spec.js` 6/6
(Mission 05 identity, brains, workstations, behaviour, consultation and
identity runs, lines 20–25), `e2e/mission03.spec.js` 5/5,
`e2e/scenarios.spec.js` 8/8, plus the remaining `tests/e2e` and
`tests/pipeline` cases — and only afterwards
`.github:1 The job has exceeded the maximum execution time of 45m0s`.
No test failed; the job's 45-minute cap was too tight for the 41-minute
suite. The only change made for this was raising `timeout-minutes` from 45 to
75 in `.github/workflows/ci.yml`; no test, source or architecture file was
touched.

