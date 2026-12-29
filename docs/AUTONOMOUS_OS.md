# AUTONOMOUS STARTUP OS — Global Startup Command Center

ONE ROOM already contains a living 3D company: six Startup World rooms, nine
live Rocketbox employees, a shared StartupOrg brain, a shared TaskSystem and
the Mission 06 AI workforce. The **Autonomous Startup OS** adds the operating
layer that turns that environment into a company the founder can actually run:

- a 29-stage startup lifecycle from idea discovery to continuous optimisation;
- a shared task orchestration layer with dependencies, parallel execution,
  owner approval gates, evidence and independent review;
- a Thinking Room, meetings, multi-specialist chat, an organisational memory
  and a 27-section business plan;
- a deterministic finance engine (AI explains and proposes, it never
  calculates silently);
- human governance: nothing financial, contractual, published or external
  happens without explicit owner approval;
- the **Petros AI API** as the model backend.

Nothing here replaces the 3D room, the ONE ROOM HUD, the Startup World HQ
panel or any existing asset. The OS is an additive layer with its own glass
Command Center overlay (`os.css`) and pill button.

## Files

| File | Role |
|---|---|
| `src/startup/os/catalog.js` | Data: 14 departments, 63 specialist roles (9 live staff + 54 virtual), runtime recruitment helpers (`registerRole`/`unregisterRole`), 29 lifecycle stages, 27 business-plan sections, 11 meeting types incl. Board Review, Thinking Room specialist selection |
| `src/startup/os/finance.js` | Deterministic finance engine: inputs, 6–60 month projection, runway, break-even, unit economics, CAC/LTV/payback, three scenarios, assumptions & validation |
| `src/startup/os/petros.js` | OpenAI-compatible Petros AI client: `GET /models`, `POST /chat/completions` (JSON, tools, JSON mode), SSE streaming, sanitized errors, token/cost accounting |
| `src/startup/os/engine.js` | `AutonomousOS`: state, lifecycle orchestration, shared TaskSystem integration, evidence/assumption registers with owner verification, approvals, memory graph, Thinking Room, meetings (incl. Board Review), chat, business plan, finance, dynamic workforce (recruitment/retirement), analytics, investor centre, automation policy, goals/OKRs, global search, operating report, risks, next actions, persistence |
| `src/startup/os/ui.js` | `OSCommandCenterUI`: the Global Startup Command Center sheet and OS pill (14 tabs incl. Analytics and Investor Centre, global search, goals editor, event delegation, polling, streaming chat display) |
| `os.css` | Architectural Liquid Glass styling for the Command Center (responsive phone first, readable without effects) |
| `tests/e2e/autonomous-os.spec.js` | Deterministic lifecycle/governance tests + mocked Petros gateway + UI tab rendering + recruitment, Board Review, analytics, investor centre, automation, goals/verification/search tests |

`index.html` links `os.css` and `src/main.js` mounts the OS after Startup World
initialises. It never auto-opens and never calls the network at boot.

## Backend: Petros AI API

The model backend is the user's OpenAI-compatible gateway
[`pedrammokarrami/petros-ai-api`](https://github.com/pedrammokarrami/petros-ai-api):

- Base URL: `https://aipetros.xyz/v1` (configurable in Settings)
- Keyless by default: the gateway accepts no key or the placeholder
  `Authorization: Bearer petros-open`; an optional API key can be entered in
  Settings (kept in memory only, never written to storage)
- Endpoints used: `GET /models`, `POST /chat/completions` with
  `response_format: {type:"json_object"}` for structured specialist output and
  `stream: true` (SSE) for the chat panel
- Default model: `petros-auto` (the gateway routes across its configured
  providers and handles failover internally); the model list returned by
  `/models` is selectable in Settings.

Every model call is counted (`calls`, `failures`, prompt/completion tokens,
cost from `petros.cost_usd`, latency, per-model breakdown) and errors are
sanitized. If the gateway is offline or `connectAI()` was not run, every
feature still works through deterministic local specialists and the UI states
that mode clearly. The existing Mission 06/07 `/api/ai` proxy client is left
untouched so its tests and behaviour are preserved.

## Lifecycle — 29 stages

`catalog.js` defines each stage with owner, collaborators, inputs, tasks,
deliverable kind/title, success criteria, owner gate and dependencies. Phases:

- **A Discover & Validate** — idea discovery, market research, problem
  validation, competitor intelligence, customer research
- **B Design the Business** — business model, business plan, financial
  planning, legal & company formation research, branding & identity
- **C Build the Product** — product strategy, product design, UI/UX design,
  software development, quality assurance
- **D Go to Market** — marketing strategy, content production, growth &
  acquisition, sales & CRM, customer support
- **E Operate & Scale** — financial management, operations, hiring &
  workforce, investor relations, fundraising, partnerships, international
  expansion, business intelligence, continuous optimisation

`runStage(id, opts)` respects dependencies, creates the stage tasks in the
shared `runtime.work.tasks` TaskSystem, executes them with the assigned roles,
records evidence and deliverables, asks for owner approval at gated stages and
produces a versioned stage document. `runAll({autoApprove, useAI})` runs the
lifecycle with parallel independent stages (`settings.concurrency`, default 2)
and stops at the first owner gate unless `autoApprove: true` (each
auto-approval is still recorded with `decidedBy: "autopilot (owner policy)"`).
`setEmergencyStop(true)` halts new stages/tasks immediately.

## Agents, tasks and the existing 3D room

- Tasks live in the **existing shared TaskSystem** (`runtime.work.tasks`); the
  OS never creates a second task store. OS tasks carry stage/role/priority/
  deadline/expectedOutput/approval metadata in `task.context`.
- Completion follows TaskSystem rules: evidence added, deliverable recorded,
  independent reviewer (never the assignee) accepts, then `complete()`.
- Dependencies are enforced before claim/run. Approval-gated tasks block with an
  approval request; approving runs the task.
- Role status is mapped onto the existing WorkSystem hooks (`_setAiActivity`,
  `_setActive`, StartupOrg `_emote`) so the nine live 3D employees visibly
  show Thinking / Researching / Working / Coding / Analyzing / Writing /
  InMeeting / Waiting for Approval / Completed / Blocked. Virtual specialists
  are callable without adding more 3D characters (cost control).
- Company context is role-scoped: staff roles use
  `StartupOrg.contextTextFor(role)`; virtual roles receive the current
  company profile, finance summary, lifecycle status, open tasks, approvals,
  recent deliverables/evidence and the top matching memory entries only.

## Evidence & provenance

The evidence register (`os.evidence()`) and assumption register
(`os.assumptions()`) back the business plan and every decision:

- Kinds: `Verified`, `Sourced`, `Observed`, `Calculated`, `Estimated`,
  `Hypothesis`, `Unknown`, `Disputed`.
- Finance figures are `Calculated` by `finance.js` from editable inputs, which
  are explicitly labelled as assumptions.
- Local specialist market figures are `Hypothesis` (the OS has no web-search
  tool and never claims external sources).
- AI-produced metrics are downgraded to `Estimated` (or `Hypothesis`) even if
  the model labels them Verified/Sourced/Calculated; only deterministic or
  human-verified values keep those labels.
- Unknown values are stored as `null` with kind `Unknown`.

### Owner verification

`verifyEvidence(id, {kind, source, note})` lets the owner relabel an item
`Verified`, `Sourced` (a named source is required), `Observed`, `Disputed` or
`Unknown`. It stores `verifiedBy: 'owner'`, `verifiedAt` and an audit event,
without changing the underlying value. `resolveAssumption(id, status, note)`
moves an assumption to `validated`, `invalidated`, `testing` or `untested`;
validated and invalidated items register an `Observed` evidence row
("Assumption validated: …") carrying the owner's note. AI never performs these
transitions.

## Goals & OKRs

`goals()` returns the seeded and owner-added goals with a computed current
value, percentage and status (`behind`, `on-track`, `achieved`, `paused`).
Auto metrics are derived from OS records, never from an AI: `validated stages`
(completed Discovery & Validation stages), `business plan completeness`
(ready sections), `customers` (forecast at horizon, Calculated), `runway
months` (Calculated, flagged `positive` when cash-flow positive), `task
completion rate` (Observed) and `evidence coverage` (Verified/Sourced/Observed
items). `addGoal()` / `updateGoal()` manage manual goals, targets, owner and
period.

## Global search & operating report

`search(query, limit)` scores matches across documents (including full section
text), tasks, evidence, assumptions, decisions, meetings, thinking sessions,
memory facts, roles, lifecycle stages and events, returning grouped results
the UI can jump to. `companyReport()` returns the consolidated operating state
(progress, goals, KPIs, finance, tasks, evidence, assumptions, risks, pending
approvals, decisions, documents, next actions) and
`exportCompanyReportMarkdown()` returns it as a Markdown report with
provenance labels and the ledger actuals kept separate from forecasts.

## Finance engine

`finance.js` computes a monthly projection (default 24 months, 6–60 allowed)
from explicit inputs: price, starting customers, new customers/month, monthly
growth, churn, variable cost/customer, CAC, fixed monthly cost, monthly AI
cost, starting cash, headcount. Outputs: MRR/ARR at horizon, gross margin,
break-even customers and month, deterministic runway (or cash-flow-positive),
LTV, CAC payback, LTV/CAC, total revenue/cost, ending cash, plus conservative /
base / optimistic scenarios. AI may explain and propose, never change the
math. `addLedgerEntry` records actuals/budgets; `proposeFinancialAction`
creates an owner approval and, once approved, records the commitment as
`approved` (no real money transfer is performed).

## Governance & approvals

`requestApproval` / `decideApproval` handle stage gates, task approvals,
Thinking Room decisions and financial actions. Each approval records type,
title, summary, requestedBy, payload, cost, risk, reversible, timestamps,
decision and note; approved decisions enter the decision log. The Approvals
tab shows pending decisions and history; the Emergency stop toggle pauses new
stages and tasks.

## Thinking Room

`startThinking(question, {context, useAI})`:
1. selects relevant specialists (finance/market/product/technology/legal/
   operations/sales rules, plus CEO & CSO, max 5);
2. asks the Petros gateway (single grounded JSON call) or the deterministic
   local specialists for perspectives (stance, points, risks, evidence,
   confidence), assumptions, weaknesses, 3 alternatives (pros, cons, cost
   estimate, risk, reversibility, heuristic score) and a recommendation with
   next steps;
3. stores evidence (AI estimates marked Estimated/Hypothesis), an assumption
   register and a full report document (`kind: thinking_room`);
4. opens an owner approval; approving creates the recommended tasks
   (sensitive steps flagged for approval), rejecting closes the session.

Private chain-of-thought is never shown; the report contains a decision record
(problem frame, perspectives, assumptions, weaknesses, alternatives,
recommendation, decision requested, limits).

## Meetings

`scheduleMeeting` + `runMeeting` implement the meeting types from the plan
(Daily Standup, Strategy, Decision, Problem Solving, Performance Review,
Crisis, Product Planning, Financial Review, Investment Review,
Retrospective, plus **Board Review**). A meeting runs as one grounded Petros
JSON call (or the local deterministic facilitator), produces minutes, proposed
decisions and action items, creates action tasks in the shared TaskSystem, and
records a `meeting_minutes` document. Live employees mapped to participants show
the InMeeting state in the room; no 3D movement is required for the company to
work.

### Board Review

`type: 'board-review'` is independent scrutiny before the founder decides.
Every non-executive director on the panel (the CEO chairs and does not vote)
returns a vote — `approve`, `conditional` or `reject` — with a rationale and,
where conditional, concrete conditions. The deterministic rule computes the
verdict: a majority of rejections is `rejected`, any condition or rejection is
`conditional`, otherwise `approved`. Votes, verdict and conditions are stored on
the meeting (`meeting.votes`, `meeting.verdict`), in a `board_minutes` document,
recorded as `Observed` evidence, and turned into action tasks owned by the
voting director. The Board Review can be started from the Thinking Room tab
(“Take to Board Review”); AI votes are requested through Petros JSON mode and
fall back to the deterministic board logic when offline.

## Dynamic workforce (recruitment & retirement)

`recruitRole({title, dept, level, expertise, duties, rationale, monthlyCostUsd})`
creates an HR approval request (`type: 'recruitment'`). On owner approval the
role is registered in the same catalog registry (`registerRole`), persisted in
`state.customRoles`, and an onboarding task assigned to the new specialist is
created. The role is immediately usable in Chat, Tasks, Meetings and the
Thinking Room, and `workforce.roleCount` grows accordingly. `retireRole(id)`
requests approval (`role-retirement`); on approval open tasks are reassigned to
the role's visual lead and the role is removed from the registry. Costs are
modelled estimates (L1–L4 defaults) — no external hiring or payment happens.

## Analytics & Investor Centre

`analytics()` returns the deterministic finance months (cash, revenue, gross
profit), execution analytics (stages, tasks by department, evidence provenance
counts, assumptions, workforce), a KPI register where each KPI carries value,
target, status, provenance kind and formula, plus AI usage. `investorReport()`
builds a 13-item data room checklist (each item linked to its document version
and evidence count, `ready`/`stale`/`missing`), a funding ask calculated from
the deterministic finance model (gap to an 18-month runway at the current net
burn, with use-of-funds split), FAQ answers drawn only from company records,
risks and open assumptions. `buildInvestorUpdate()` creates a versioned
`investor_update_report` document; `exportInvestorUpdate()` returns its
Markdown with a provenance section.

## Automation policy

`setAutomation({enabled, autoApprove, runStages, runReadyTasks, intervalMs,
maxStagesPerTick, maxTasksPerTick})` stores an owner policy and starts a timer
**only while the page is open** (2–60 s, default 8 s). Each `automationTick()`
is bounded: it optionally approves the oldest pending gate, runs up to
`maxTasksPerTick` ready tasks and advances up to `maxStagesPerTick` stages; it
stops at an owner gate when auto-approve is off, obeys the emergency stop, and
respects the AI budget (`aiBudgetUsd`) by falling back to deterministic
specialists. The Command tab exposes the policy form, a “Run one tick now”
button and the last tick result. No payment or external message is ever sent by
a tick.

## Business Plan

`buildBusinessPlan()` creates a versioned 27-section plan (Executive Summary
through International Expansion) assembled from company records: stage
deliverables, the deterministic finance model, evidence register and
assumptions. Each section carries status (`ready`, `draft`, `needs-evidence`),
evidence IDs and its owner. `exportBusinessPlanMarkdown()` returns a Markdown
document with sections, evidence table and assumption register. No valuation
or market size is presented as fact without provenance.

## Memory & knowledge graph

`os.memory` combines the shared StartupOrg state, TaskSystem knowledge,
documents, decisions, evidence, assumptions and OS facts. `remember()` stores
owner/observed facts; `searchMemory(query, role)` scores facts, documents,
decisions, evidence and shared knowledge; `memoryGraph()` exposes nodes
(departments, roles, stages, documents, evidence, decisions, tasks, meetings,
thinking sessions, facts) and edges (contains, staffed-by, manages, depends-on,
produces, cites, records, assigned, needs, attends, decided) for the
Cross-Department Knowledge Graph view. Role-scoped access is applied on read
paths and context building; facts are labelled by kind/source.

## Command Center UI

Open with the **Command Center** pill (visible after entering any identity;
placed below the Startup HQ pill in Startup World) or
`ONE_ROOM.openCommandCenter()`. Tabs:

1. **Command** — global search across all company records with jump-to-result,
   company status, next best action, run next / autopilot / emergency stop,
   owner decisions, KPIs, goals summary, live AI workforce states, risks,
   automation policy form (enable, auto-approve, interval, caps, run one tick),
   activity feed.
2. **Lifecycle** — 5 phases, 29 stage cards with owner, gate, dependencies,
   tasks, deliverable, success criteria and actions.
3. **Thinking Room** — question form, session selector, perspectives,
   assumptions/weaknesses, alternatives with score/risk/cost, recommendation,
   approval actions and “Take to Board Review”.
4. **Chat** — role selector (all 63 roles), optional invite for multi-role
   conversations, streaming replies from Petros (or local fallback), quick
   prompts, clear chat.
5. **Tasks** — task stats, create form (role, priority, deadline,
   dependencies, expected output, acceptance, approval), run-ready, details
   with deliverables/blockers/review, run/retry/cancel, full task table.
6. **Business Plan** — build/rebuild, 27-section viewer with status badges,
   evidence register with owner verification form, assumption register with
   validate/invalidate actions, document list, Markdown/JSON download.
7. **Finance** — editable inputs, base-case KPIs, scenarios, monthly
   projection table, ledger form/list, approval-gated spend proposal.
8. **Memory** — search, add fact, knowledge graph counts/edges, recent facts,
   decisions, shared knowledge.
9. **Meetings** — schedule form (type incl. Board Review, participants,
   agenda), history, run, minutes/decisions/action items detail, board votes
   and verdict cards.
10. **Approvals** — pending cards (summary, cost, risk, reversibility,
    requestedBy), approve/reject, decision history, emergency stop.
11. **Workforce** — 14 departments, 63 roles plus recruited specialists, with
    personality, expertise, duties, daily focus, manager, peers, tools, access
    level, memory scope, KPIs, outputs, live state and current task; nine live
    staff strip; recruitment request form, custom role list and retire action.
12. **Analytics** — SVG cash/revenue trajectory chart, KPI register with
    provenance, execution analytics by department, evidence provenance bars,
    AI usage and ledger actuals, goals/OKR editor (add, edit, auto metrics) and
    the operating report download.
13. **Investor** — data room checklist with completeness bar and document
    links, calculated funding ask and use of funds, KPI snapshot, investor FAQ,
    build/export investor update.
14. **Settings** — Petros AI connection (base URL, model list, optional key,
    test/disconnect, usage stats), company profile, backup export/import,
    reset, provenance policy.

The sheet is full-screen on phones, centered glass on desktop, honors
`prefers-reduced-motion`, and keeps text/buttons readable when
`backdrop-filter` is unavailable.

## API (`ONE_ROOM.os`, also `ONE_ROOM.startup.os()`)

```js
ONE_ROOM.os.snapshot()                       // compact OS state for the UI/tests
ONE_ROOM.os.initCompany(idea, profile)       // company profile + lifecycle init
ONE_ROOM.os.updateCompany(patch)
ONE_ROOM.os.connectAI({baseUrl, model, apiKey}) // test the Petros gateway
ONE_ROOM.os.aiStatus(); ONE_ROOM.os.setAIModel(model); ONE_ROOM.os.disconnectAI()
ONE_ROOM.os.lifecycle()
ONE_ROOM.os.runStage(id, {autoApprove, useAI})
ONE_ROOM.os.runAll({autoApprove, useAI, maxStages})
ONE_ROOM.os.tasks({limit, status, stageId, role, activeOnly})
ONE_ROOM.os.createTask({title, role, priority, deadline, dependsOn, expectedOutput, acceptance, approvalRequired, stageId})
ONE_ROOM.os.taskDetail(id); ONE_ROOM.os.runTask(id, {useAI}); ONE_ROOM.os.runReadyTasks({useAI})
ONE_ROOM.os.assignTask(id, role); ONE_ROOM.os.retryTask(id); ONE_ROOM.os.cancelTask(id, reason)
ONE_ROOM.os.approvals(); ONE_ROOM.os.pendingApprovals()
ONE_ROOM.os.decideApproval(id, 'approved'|'rejected', {by, note})
ONE_ROOM.os.requestApproval({type, title, summary, ...}); ONE_ROOM.os.setEmergencyStop(bool)
ONE_ROOM.os.startThinking(question, {context, useAI}); ONE_ROOM.os.thinkingSessions()
ONE_ROOM.os.chat({role, message, invite, onDelta, useAI}); ONE_ROOM.os.chatMulti({roles, message})
ONE_ROOM.os.chatHistory(key); ONE_ROOM.os.clearChat(key)
ONE_ROOM.os.buildBusinessPlan(); ONE_ROOM.os.exportBusinessPlan(id)
ONE_ROOM.os.finance(); ONE_ROOM.os.setFinanceInputs(patch); ONE_ROOM.os.financeScenarios()
ONE_ROOM.os.addLedgerEntry(entry); ONE_ROOM.os.proposeFinancialAction({label, amount, rationale})
ONE_ROOM.os.scheduleMeeting({type, topic, participants, agenda}); ONE_ROOM.os.runMeeting(id, {useAI}); ONE_ROOM.os.meetings()
ONE_ROOM.os.memory.search(q, role); ONE_ROOM.os.memory.remember(...); ONE_ROOM.os.memory.graph()
ONE_ROOM.os.workforce(); ONE_ROOM.os.departments(); ONE_ROOM.os.risks(); ONE_ROOM.os.nextActions()
ONE_ROOM.os.recruitRole({title, dept, level, expertise, duties, rationale}); ONE_ROOM.os.retireRole(id); ONE_ROOM.os.customRoles()
ONE_ROOM.os.analytics(); ONE_ROOM.os.investorReport()
ONE_ROOM.os.buildInvestorUpdate(); ONE_ROOM.os.exportInvestorUpdate(id)
ONE_ROOM.os.setAutomation({enabled, autoApprove, runStages, runReadyTasks, intervalMs, maxStagesPerTick, maxTasksPerTick})
ONE_ROOM.os.automationTick({force}); ONE_ROOM.os.automation()
ONE_ROOM.os.verifyEvidence(id, {kind, source, note}); ONE_ROOM.os.resolveAssumption(id, status, note)
ONE_ROOM.os.goals(); ONE_ROOM.os.addGoal({title, metric, target, owner, period}); ONE_ROOM.os.updateGoal(id, patch)
ONE_ROOM.os.search(query, limit); ONE_ROOM.os.companyReport(); ONE_ROOM.os.exportCompanyReport()
ONE_ROOM.os.exportBackup(); ONE_ROOM.os.importBackup(raw); ONE_ROOM.os.reset()
ONE_ROOM.openCommandCenter(); ONE_ROOM.closeCommandCenter(); ONE_ROOM.commandCenter
```

Persistence: OS state is stored in `localStorage` under
`oneRoom.startup.os.v1`; the shared TaskSystem state is persisted by StartupOrg
(`oneRoom.startup.world.v1`). Exported backups include both. Nothing is sent
to a server except model calls to the configured Petros gateway. Backup export
never includes API keys (a key lives in memory only).

## Honest limitations

- The OS has **no external web-search or browser tool**: market sizes and
  customer claims from local specialists remain `Hypothesis`; AI outputs are
  `Estimated`/`Hypothesis` unless deterministic or human verified.
- No real payments, contracts, emails or publications are sent; approvals
  record intent/commitments in the ledger and create internal tasks. External
  action remains a human step.
- Legal output is research support with explicit unknowns, not legal advice.
- The 54 virtual specialists are roles with prompts/configurations, not 54
  simultaneously running models; execution is bounded by
  `settings.concurrency` and the cost ceiling in Settings (`aiBudgetUsd` is
  displayed; Petros free-model cost is often 0 and is recorded from the
  gateway response when provided).
- The Petros gateway is a shared free-tier keyless service; latency and model
  availability depend on its upstream providers. Failures fall back to local
  deterministic specialists and are shown in the UI (`lastError`, `failures`).
- State is browser-local; cross-device persistence requires the existing sync
  service or a future backend store (the Petros API is a model gateway, not a
  company data store).
- The automation timer only runs while the page is open (no server-side cron);
  a tick is bounded and stops at an owner gate unless auto-approve is enabled.
- The funding ask, use-of-funds split and recruited-role monthly cost are
  deterministic estimates from assumed inputs, not offers or payroll; every
  spend or commitment still needs owner approval.
- Custom recruited roles live in `state.customRoles` and are re-registered on
  load; they are roles with prompts/configurations like the built-in virtual
  specialists, not additional 3D characters.
- Owner verification (`verifyEvidence`, `resolveAssumption`) is a recorded human
  assertion, not an automated fact-check; the OS keeps the audit trail and
  never upgrades its own output to Verified. Auto-tracked goal values are
  derived from the same records (forecast goals are Calculated from assumed
  inputs). Global search is token-overlap matching over local records, not
  semantic search or web search.

## Tests

`tests/e2e/autonomous-os.spec.js` covers:
1. full 29-stage deterministic lifecycle (`useAI:false`): 29 docs, 58 shared
   tasks completed, 27-section plan exported with evidence register, finance
   calculations, evidence kinds, backup round-trip;
2. governance: Thinking Room perspectives/alternatives/approval → tasks,
   meeting minutes/decisions/actions, dependency + approval-gated task flow,
   chat + multi-role fallback, memory, ledger + approved spend, emergency stop;
3. mocked Petros gateway: `/models` connect, SSE streaming chat, grounded JSON
   AI task deliverable with AI metric downgraded to Estimated, and the Command
   Center UI opening and rendering all 14 tabs on the phone viewport;
4. scale-up: recruitment request → approval → registered role usable in chat →
   onboarding task → retirement, Board Review votes/verdict/minutes/evidence,
   analytics KPIs, investor data room/funding ask/investor update export, and
   automation policy tick (including disable and emergency stop) with the new
   UI tabs rendering cleanly;
5. owner cockpit: global search across records, auto-tracked and manual goals
   (add/edit/achieve), assumption validation/invalidation creating Observed
   evidence, owner evidence verification (Sourced requires a named source),
   operating report Markdown export and the new UI forms/actions.

Run the suite in CI (two shards) as before. Live preview checks were also done
by hand against the real gateway (`https://aipetros.xyz/v1`) with
`petros-auto`.
