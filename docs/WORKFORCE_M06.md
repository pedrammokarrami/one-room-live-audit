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

## 5. NVIDIA AI-native activation

The deterministic Mission 06 layer above is unchanged and remains the offline
fallback and the execution substrate. On top of it the workforce now runs an
optional NVIDIA-backed intelligence loop:

```
understand → analyze → decide → plan → select tools → execute → verify → report
```

### Server proxy and key handling (`tools/ai-proxy.mjs`, `tools/serve.mjs`, `Dockerfile`)
The browser never holds a provider credential and cannot call NVIDIA directly
(NVIDIA does not send CORS headers). A small zero-dependency Node handler is
mounted on the same origin:

- `GET /api/ai/health` — configured, key source, selected model, limits, counters (no key).
- `GET /api/ai/models` — the account's real model list from NVIDIA `/v1/models`,
  cached, with the preference order for selection.
- `POST /api/ai/chat` — validated JSON proxy to NVIDIA's OpenAI-compatible
  `/v1/chat/completions` (messages, model, tools/tool_choice, response_format).

The key is read from `process.env.NVIDIA_API_KEY` on the server (`Dockerfile`
runs `node tools/serve.mjs` on `0.0.0.0:$PORT`; nothing secret is baked into the
image). A host without environment configuration may inject a key for the
session via the `x-nvidia-key` header; it is used for that request only, never
stored or logged. Every response and log line is redacted (`nvapi-…`,
`Bearer …`, and the key string itself); no request messages are logged.
The FreeMilk API-key card registers `NVIDIA_API_KEY` for the preview server.

Real controls implemented in the proxy: preference-ordered model selection from
live `/v1/models` with a controlled fallback when a requested model is missing
or a model is unavailable at run time; per-attempt timeout (60 s default),
exponential retry with `Retry-After` for 429/5xx/network (2 retries default);
a local rate limit (30/min default) and a total request budget (200 calls
default); 128 KB body limit and message validation; graceful degradation when
an account model rejects the `tools` or `response_format` parameter (retried
without it and recorded in `degraded`); redaction of upstream errors that echo
the key; `finishReason`/usage passthrough.

**Model choice and limits (live account check).** The account exposes 33
models via `/api/ai/models` (none of the older `llama-3.3`/`deepseek-r1`
entries). `MODEL_PREFERENCES` now lists the live models first:
`nvidia/nemotron-3-ultra-550b-a55b` (default first choice), then
`moonshotai/kimi-k3.1-pro`, `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning`,
`nvidia/nemotron-3.5-super-vl-120b-a12b`, `nvidia/nemotron-3.5-lightning-30b-a3b`,
`qwen/qwen4-35b-a3b`, `minimaxai/minimax-m3.1-flash`,
`nvidia/nemotron-3.5-decision-8b`, `z-ai/glm-5.3-flash`, `google/gemma-3-12b-it`,
`google/gemma-3-4b-it`, `poolside/laguna-xs-2.1`, `stepfun-ai/step-5-preview`,
then the legacy ids as further fallbacks. Observed from this deployment:
`nemotron-3-ultra-550b-a55b` answered 34 s (1 attempt) and 86 s (2 attempts),
`kimi-k3.1-pro` and `glm-5.3-flash` exceeded the 60 s request window,
`nemotron-3.5-lightning` returned reasoning-only/empty content within a small
budget, and `nemotron-3-nano-omni-30b-a3b-reasoning` returned valid JSON in
6–21 s. The live acceptance run therefore used that last model (it is an
available account model, selected through the same proxy); the default
selection stays the best available preference unless a host overrides it.
NVIDIA's API did not expose context-window or pricing metadata in this call;
NVIDIA NIM usage is credit-billed per model on build.nvidia.com — cost is a
remaining unknown that the API does not report.

### AI-native brain (`src/character/work/ai-workforce.js`, `nvidia.js`)
`WorkSystem` keeps `understand/plan/run/runWorkflow` exactly as before for the
offline tests. The AI layer is additive:

- `connectAi({ apiKey?, model?, timeoutMs?, retries? })` — inject a runtime key
  (optional, memory only) or use the server's env key, read `/api/ai/health` and
  `/api/ai/models`.
- `askAi(prompt)` — a single structured understanding answer (A).
- `aiRun(prompt, opts)` — the full loop:
  1. **understand** — AI returns title/objective/deliverable/acceptance/assignee
     (validated against the ten roles, aliases mapped, acceptance required);
  2. **analyze / decide / plan / select-tools** — one structured AI call returns
     analysis (constraints, dependencies, risks), strategy/rationale, deliverable,
     ordered steps `{key,label,tool,args}` and optional subtasks with assignees
     and `dependsOn`. Every step is validated against the tool registry and the
     assignee's permissions (`PROFESSION_PERMISSIONS`); argument aliases are
     normalised; unknown or unpermitted steps are recorded in `plan.rejected`
     and never executed. A tool-calling reply (`tool_calls`) is also accepted
     and converted to steps. A failing/malformed AI stage falls back to the
     local deterministic planner and says so (`fallback: true`, stage `source`).
  3. **execute** — real tasks are created and assigned; write tools receive an
     approval from a permitted approver other than the assignee; subtasks honour
     their dependencies; external/sensitive tools require the **user's**
     approval (`opts.approvals`, or `aiResume(runId, { approvals })` while the
     worker is in `waiting-approval`); commits are recorded only on real tool
     results. On a tool failure the AI repair planner diagnoses the error and
     returns a repaired plan within the assignee's permissions (bounded retries,
     `maxToolRetries` default 1); the controlled repository is reset to its
     pristine fixture before the repaired retry so an already-applied patch is
     not re-applied.
  4. **verify** — a deterministic verifier, not the model, decides: every planned
     step has a successful recorded tool call, the latest `test.run` must report
     `pass: true` with 0 failures when tests were planned, deliverables and
     evidence must exist, the task must be submitted, and child tasks must be
     completed before a parent. It records a `verification` evidence item and
     result like `{ pass, checks[] }`; only then does a non-assignee reviewer
     accept and close the task (the task system's own evidence/review rules stay
     enforced).
  5. **report** — the deterministic report is always produced from the verified
     facts; an AI summary is requested on top and never changes `ok`.
  Every stage is recorded with timing, source (`ai`/`deterministic`/`fallback`),
  summary and error; runs are bounded to the last 12. `snapshot().ai` exposes
  provider status, calls/failures/tokens/last latency and limits; the API key is
  never in any snapshot or error message.

### Worker states and UI
`WorkSystem.workers()` reports each of the ten roles with `role`, `name`,
`skills` (roster expertise), `availableTools`, `permissions`, `currentTask`,
`executionState` and `verificationResult`; `workerState(employee)` derives
`idle | thinking | planning | working | waiting | failed | verifying |
completed` from the real task/AI state (transient AI stage states, active tool
steps, blockers, submitted/reviewing/completed tasks). The room's debug overlay
prints the live worker state next to the profession and `dbg.stats.workers`
carries the non-idle states. `visualFor` still only returns an activity while a
step is actually running (its seated animation is contextual, not proof of
execution; completion is decided by tools, verification and review).

### Automated tests for this layer
- `tests/e2e/mission06-ai.spec.js` (4 Playwright tests, real room): with the
  NVIDIA proxy responses stubbed at the HTTP boundary, the real WorkSystem,
  tools and isolated Worker execute: (1) full AI loop (A, B, D, J) including
  every stage, real patch/commit/test 6/6, independent verification, review,
  worker states, `snapshot().ai`, and a tool-calling reply path; (2) E repair and
  retry after a real `code.patch` failure, F a false AI "all tests pass" claim
  rejected by the verifier, H provider unavailable → offline deterministic
  fallback; (3) C/G a request split by the AI into two subtasks with a
  dependency between two workers (the engineer's patch, then QA's real suite and
  the parent closed by the CEO on the evidence); (4) I permission gate (QA's
  `code.patch` rejected at selection and by direct call), sensitive external
  tool waiting for user approval and resuming with it, worker listing.
- `tests/e2e/mission06-ai-proxy.spec.js` (5 Node tests): the real proxy HTTP
  code against a local NVIDIA stub — model preference/fallback, retries on
  503/429, model-not-found fallback, tools degradation, timeout with coded
  error, 401/500 redaction, invalid body, missing key, runtime-key health,
  rate limit, budget, HTTP wrapper and oversized body.
- `tests/e2e/mission06-nvidia-live.spec.js` (2 live tests): runs only when
  `NVIDIA_API_KEY` is set in the server environment; otherwise skipped and
  reported as BLOCKED. Never faked.
- Existing Mission 06 tests (`tests/e2e/mission06.spec.js`) and all earlier
  suites are untouched and still pass (workflow reports `offline: true` because
  that field means "no planner provider configured"; AI status is separate).

### Live NVIDIA evidence (deployed preview)
On the published preview (server app built from `Dockerfile`) the real
`WorkSystem` module was instantiated and `aiRun` was given the prompt:

> Fix the pricing discount rounding defect in src/pricing.js of the controlled repository and run its test suite so all tests pass.

with a runtime-injected key (x-nvidia-key, memory only, because the server env
key is entered by the user in the API-key card; responses checked for key leakage
— none). Result, saved in `/scratchpad/m06-nvidia-live-evidence.json`:

- Model `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` (live account model);
  3 AI calls, 0 failures, 5,996 tokens, 37.0 s total, `fallback: false`.
- All eight stages recorded; understand/analyze/decide/plan/select-tools came
  from the AI (`source: "ai"`), execute from the system, verify deterministic,
  report from AI. One real NVIDIA 400 for the `tools` parameter was degraded by
  the proxy (attempts 2, `degraded: ["tools"]`) and JSON mode stayed active.
- Real tools: `repo.read src/pricing.js`; `code.patch` with a real unified diff
  from hash `cb847ec7` → `44eab444` (line changed to
  `const discount = amount * percent / 100;`); `git.commit` hash `666c3e21`;
  `test.run` **6/6 passed** (suite `d4298d50`, `failed: 0`).
- Independent verifier passed **8/8** checks; the task was reviewed and closed
  by `project-manager` (not the assignee); workers reported `completed` with
  `verificationResult.pass: true`; the AI report summary was "Fixed the pricing
  discount rounding defect in src/pricing.js and ran the test suite, confirming
  all 6 tests pass."
- Earlier live attempts were honestly failed by the verifier: one AI patch left
  tests at 4/6 and was reported failed (worker state `failed`); another failed on
  an extra `repo.inspect` step and exposed a repair re-apply bug that was fixed
  (reset pristine repo before repaired retry) and re-verified by the successful
  run above.

**Remaining limitations of this activation**
- Live calls were verified with a runtime-injected key through the same server
  proxy. In normal use the key must be entered once in the FreeMilk API-key card
  for `NVIDIA_API_KEY` and the preview republished; the CI live tests skip when
  the secret is not configured (BLOCKED, not faked).
- No native `tool_calls` response was observed live from this account's model
  (NVIDIA returned 400 for `tools` and the proxy degraded); the tool-calling
  path is covered by the stub tests. Structured JSON planning was used live.
- Model latency from this deployment is high (ultra 34–86 s, kimi/glm > 60 s);
  the default preference still lists the strongest available model, while the
  live acceptance run used the faster available reasoning model. Cost per call
  and context window are not reported by the API; NVIDIA bills in credits.
- The AI-in-room path is exercised through `ONE_ROOM.work` and the debug
  overlay/HUD worker-state map; there is no new visible chat box in the room.


## 6. CI record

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

