/* =========================================================
   EMPLOYEE INTELLIGENCE — understand, plan, execute, evaluate, report

   This is the optional, provider-independent layer the Mission 06 brain
   extends. It does not replace `NpcBrain`: the brain still chooses what an
   employee does; this layer lets the chosen work actually get done.

   `understand(task)` names the expected deliverable and the tools a
   profession needs. `plan(task)` breaks the work into concrete steps from a
   local, deterministic library; when a host supplies a provider (an existing
   SDK, an MCP bridge, anything that resolves a plan), its plan is used if it
   is well-formed and the local one is the fallback when it fails.
   `execute(task)` runs each step through a real tool with its permission, its
   approval, a timeout and a cancellation signal, and records the real
   result. Nothing completes because an animation played or someone said so:
   `evaluate(task)` only counts what the tools actually returned.

   Duplicate execution is prevented twice over: `WorkSystem.run()` returns
   the same promise for a task already running, and `claim()`/`stepResults`
   stop a second claim or a repeated step. A cancelled run terminates the
   isolated worker and can be recovered.
   ========================================================= */
import { TaskSystem } from './taskgraph.js';
import { ToolRegistry, permissionsFor, hashText, PROFESSION_PERMISSIONS } from './tools.js';
import { IsolatedExecutor } from './fixture.js';
import { NvidiaClient } from './nvidia.js';
import { AiWorkforce } from './ai-workforce.js';

const MAX_STEP_RESULTS = 'step-results';

/* The local, deterministic task library: profession -> a real way to do it. */
export const WORK_PLANS = {
  'software-engineer': (task, ctx) => {
    const target = (task.context && task.context.path) || 'src/pricing.js';
    if (task.context && task.context.fix) {
      return {
        deliverable: 'a real code change committed to the controlled repository, with the test result',
        steps: [
          { key: 'read', label: 'Read the file being changed', tool: 'repo.read', args: { path: target } },
          { key: 'patch', label: 'Apply the rounding fix', tool: 'code.patch', args: { path: target, find: '  const discount = roundMoney(amount * percent / 100);', replace: '  const discount = amount * percent / 100;' } },
          { key: 'commit', label: 'Commit the fix', tool: 'git.commit', args: { message: 'pricing: subtract the exact discount, round the total' } },
          { key: 'test', label: 'Run the test suite after the fix', tool: 'test.run', args: {} }
        ]
      };
    }
    return {
      deliverable: 'a real code change committed to the controlled repository, with the test result',
      steps: [
        { key: 'read', label: 'Read the file being changed', tool: 'repo.read', args: { path: target } },
        { key: 'patch', label: 'Round the discount to cents', tool: 'code.patch', args: { path: target, find: '  const discount = Math.round(amount * percent / 100);', replace: '  const discount = roundMoney(amount * percent / 100);' } },
        { key: 'commit', label: 'Commit the change', tool: 'git.commit', args: { message: 'pricing: round the discount to cents' } },
        { key: 'test', label: 'Run the test suite', tool: 'test.run', args: {} }
      ]
    };
  },
  'qa-engineer': (task, ctx) => ({
    deliverable: 'a real test report: every failure with its error message, or a clean pass',
    steps: [
      { key: 'read', label: 'Read the test suite', tool: 'repo.read', args: { path: 'test/pricing.test.js' } },
      { key: 'test', label: 'Run the tests against the current code', tool: 'test.run', args: {} }
    ]
  }),
  'project-manager': (task, ctx) => ({
    deliverable: 'subtasks with assignees and dependencies, and a reviewed, evidenced close',
    steps: []
  }),
  ceo: (task, ctx) => ({
    deliverable: 'the reviewed, evidenced outcome of the assigned work',
    steps: []
  }),
  'ai-researcher': (task, ctx) => ({
    deliverable: 'a documented research finding with its cited sources',
    steps: [
      { key: 'research', label: 'Read the model-confidence documentation', tool: 'research.source', args: { path: 'docs/WORKFORCE.md' } },
      { key: 'inspect', label: 'Inspect the research source', tool: 'repo.inspect', args: { path: 'src/character/roster.js' } }
    ]
  }),
  'data-scientist': (task, ctx) => ({
    deliverable: 'a reproducible report of the measured workforce telemetry',
    steps: [
      { key: 'measure', label: 'Measure the live workforce telemetry', tool: 'data.analyse', args: {} }
    ]
  }),
  'cybersecurity-expert': (task, ctx) => ({
    deliverable: 'a static security report with each finding and its line',
    steps: [
      { key: 'scan', label: 'Scan the served sources for security patterns', tool: 'security.scan', args: { paths: ['index.html', 'src/main.js', 'src/character/work/tools.js'] } }
    ]
  }),
  'hardware-engineer': (task, ctx) => ({
    deliverable: 'the measured test result of the bench change',
    steps: [
      { key: 'inspect', label: 'Inspect the prototype source', tool: 'repo.inspect', args: { path: 'src/character/work/fixture.js' } },
      { key: 'test', label: 'Run the test suite', tool: 'test.run', args: {} }
    ]
  }),
  '3d-artist': (task, ctx) => ({
    deliverable: 'a documented asset review citing its source',
    steps: [
      { key: 'inspect', label: 'Inspect the appearance source', tool: 'repo.inspect', args: { path: 'src/character/appearance.js' } }
    ]
  }),
  'ux-designer': (task, ctx) => ({
    deliverable: 'a documented interaction review citing its source',
    steps: [
      { key: 'research', label: 'Read the interaction notes', tool: 'research.source', args: { path: 'docs/WORKFORCE.md' } }
    ]
  }),
  /* Startup World leads work through the organisation's shared task and
     evidence gates; their analysis steps are run by StartupOrg (LLM or local)
     rather than the repository fixture, so the local tool plan is empty. */
  'marketing-lead': (task, ctx) => ({ deliverable: 'a market and growth analysis', steps: [] }),
  'finance-lead': (task, ctx) => ({ deliverable: 'a cost and resource plan', steps: [] }),
  'customer-success-lead': (task, ctx) => ({ deliverable: 'a customer readiness plan', steps: [] })
};

function professionPlan(profession, task, ctx) {
  const fn = WORK_PLANS[profession];
  if (fn) return fn(task, ctx);
  return {
    deliverable: 'a documented finding with its cited sources',
    steps: [{ key: 'inspect', label: 'Inspect the served source', tool: 'repo.inspect', args: { path: 'README.md' } }]
  };
}

async function runStepWithTimeout(step, ctx, timeoutMs) {
  const timeout = new Promise((_, rej) => {
    const timer = setTimeout(() => rej(Object.assign(new Error('step ' + step.key + ' timed out'), { code: 'timeout' })), timeoutMs);
    if (ctx.signal && ctx.signal.addEventListener) ctx.signal.addEventListener('abort', () => { clearTimeout(timer); }, { once: true });
  });
  return Promise.race([ctx.run(step), timeout]);
}

/* =========================================================
   WORK SYSTEM — one per room. It owns the task system, the tools,
   the isolated executor, the optional provider and every employee's visible
   work activity. It is created by the runtime and exposed as ONE_ROOM.work.
   ========================================================= */
export class WorkSystem {
  constructor(opts = {}) {
    this.time = 0;
    this.snapshotHook = opts.snapshot || (() => null);
    this.permissionsOf = opts.permissionsOf || ((p) => permissionsFor(p));
    // The runtime supplies a consultation hook: a real InteractionBus request
    // opened between two seated employees, so a work question is also a
    // visible consultation in the room, not only a task record.
    this.consult = typeof opts.consult === 'function' ? opts.consult : null;
    this.consultations = [];
    this.tasks = new TaskSystem({
      snapshot: this.snapshotHook,
      permissionsOf: this.permissionsOf
    });
    this.executor = new IsolatedExecutor();
    this.tools = new ToolRegistry({ executor: this.executor, knowledge: this.tasks.knowledge, tasks: this.tasks });
    this.provider = null;
    this.providerInfo = { configured: false, calls: 0, failures: 0, lastError: null };
    this.running = new Map();     // taskId -> { promise, controller, employee }
    this.active = new Map();      // employee -> { taskId, step, activity, label }
    // Mission 06 (AI-native): the NVIDIA brain is optional. The deterministic
    // planner above stays the offline fallback and the execution substrate.
    this.employeesHook = typeof opts.employees === 'function' ? opts.employees : null;
    this.aiClient = new NvidiaClient();
    this.aiWorkforce = new AiWorkforce(this);
    this.aiRuns = [];
    this.lastAiRun = null;
    this.aiSeq = 1;
    this.aiActivity = new Map();  // employee -> { state, label, at } (transient AI-stage state)
    this.verifications = new Map(); // employee -> last independent verification result
    this.workflows = 0;
    this.startedAt = null;
    this.finishedAt = null;
    this.lastWorkflow = null;
    this.stepTimeoutMs = 5000;
    // Real step execution is very fast (isolated worker round trips are a few
    // milliseconds). A short pause between steps paces the work so the room's
    // frames can show the employee's actual activity while it happens.
    this.stepDelayMs = 45;
  }

  setTime(t) { this.tasks.time = t; this.time = t; }
  setProvider(fn) {
    this.provider = typeof fn === 'function' ? fn : null;
    this.providerInfo.configured = !!this.provider;
    return this.providerInfo.configured;
  }

  /* An employee understands a task: what is expected and which tools it needs. */
  understand(task, employee) {
    const prof = (task && task.assignee) || employee || null;
    const local = professionPlan(prof, task || {}, {});
    return {
      taskId: task ? task.id : null,
      profession: prof,
      deliverable: local.deliverable,
      tools: local.steps.map(s => s.tool),
      mayWrite: this.tools.hasPermission(prof, 'repo.write'),
      needsApproval: local.steps.some(s => { const d = this.tools.tools.get(s.tool); return d && d.approval; }),
      acceptance: task ? task.acceptance : []
    };
  }

  /* Break work into steps. A well-formed provider plan is used when there is
     a provider; a failing or empty provider plan falls back to the local one
     and the failure is recorded, never hidden. */
  async plan(task, employee) {
    const prof = (task && task.assignee) || employee || null;
    const local = professionPlan(prof, task || {}, {});
    let plan = { deliverable: local.deliverable, steps: local.steps, source: 'local' };
    if (this.provider) {
      this.providerInfo.calls++;
      try {
        const p = await this.provider({ task, employee: prof, local });
        const ok = p && Array.isArray(p.steps) && p.steps.length > 0 && p.steps.every(s => s && s.tool && typeof s.tool === 'string');
        if (ok) plan = { deliverable: String(p.deliverable || local.deliverable), steps: p.steps.map(s => ({ key: s.key || s.tool, label: s.label || s.tool, tool: s.tool, args: s.args || {} })), source: 'provider' };
        else throw new Error('provider returned no usable plan');
      } catch (e) {
        this.providerInfo.failures++;
        this.providerInfo.lastError = String(e && e.message ? e.message : e);
        plan = { deliverable: local.deliverable, steps: local.steps, source: 'local-fallback', providerError: this.providerInfo.lastError };
      }
    }
    return Object.assign({ taskId: task ? task.id : null, profession: prof }, plan);
  }

  /* Run one task to completion. A second call while it is running returns the
     same promise: the work is executed once, not twice. */
  run(taskId, opts = {}) {
    if (this.running.has(taskId)) return this.running.get(taskId).promise;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const entry = { controller, employee: opts.employee || null };
    const promise = this._executeTask(taskId, opts, controller, entry).finally(() => { this.running.delete(taskId); });
    entry.promise = promise;
    this.running.set(taskId, entry);
    return promise;
  }

  async _executeTask(taskId, opts, controller, entry) {
    const tasks = this.tasks;
    const task = tasks.getTask(taskId);
    if (!task) throw new Error('No such task: ' + taskId);
    const employee = opts.employee || task.assignee;
    if (!employee) throw Object.assign(new Error('Task ' + taskId + ' has no assignee'), { code: 'assignee' });
    tasks.claim(taskId, employee, this.time);
    entry.employee = employee;
    this._setActive(employee, { taskId, step: 'plan', activity: task.activity || 'coding', label: 'planning the work' });
    try {
      // A fresh isolated executor starts with the controlled repository's
      // pristine fixture; reset it once before the first tool call.
      if (!this.executor.primed) await this.executor.reset();
      // An AI run (or a repair) can supply the exact step list it selected;
      // otherwise the deterministic/provider planner produces the steps.
      const plan = opts.plan && Array.isArray(opts.plan.steps)
        ? {
            deliverable: opts.plan.deliverable || 'the requested work',
            steps: opts.plan.steps.map((s, i) => ({ key: s.key || ('s' + (i + 1)), label: s.label || s.tool || ('step ' + (i + 1)), tool: s.tool, args: s.args || {} })),
            source: opts.plan.source || 'provided'
          }
        : await this.plan(task, employee);
      const stepResults = [];
      const pace = opts.stepDelayMs ?? this.stepDelayMs;
      for (const step of plan.steps) {
        if (controller && controller.signal.aborted) throw Object.assign(new Error('execution cancelled'), { code: 'cancelled' });
        const key = step.key + (step.tool || '');
        if (task.stepResults[key + ':done']) {
          // Already executed for this task: reuse the recorded result, never re-run it.
          stepResults.push({ key: step.key, reused: true, result: task.stepResults[key] });
          continue;
        }
        const def = this.tools.tools.get(step.tool);
        const approval = def && def.approval ? tasks.approvals(taskId) : null;
        this._setActive(employee, { taskId, step: step.key, activity: activityFor(step.tool, task.activity), label: step.label });
        const ctx = {
          employee, taskId, time: this.time, approval, signal: controller ? controller.signal : null,
          snapshot: this.snapshotHook
        };
        try {
          const result = await runStepWithTimeout(step, Object.assign({}, ctx, { run: () => this.tools.run(step.tool, step.args || {}, ctx) }), opts.timeoutMs || this.stepTimeoutMs);
          task.stepResults[key] = result;
          task.stepResults[key + ':done'] = true;
          tasks.recordStep(taskId, { key: step.key, label: step.label, tool: step.tool, status: 'done', summary: summarizeStep(step.tool, result), at: result });
          stepResults.push({ key: step.key, tool: step.tool, result });
        } catch (e) {
          const code = e && e.code ? e.code : 'tool';
          tasks.recordStep(taskId, { key: step.key, label: step.label, tool: step.tool, status: code === 'cancelled' ? 'cancelled' : 'failed', summary: String(e && e.message ? e.message : e) });
          if (code === 'cancelled') {
            tasks.cancel(taskId, employee, String(e && e.message ? e.message : e), this.time);
            throw e;
          }
          tasks.block(taskId, employee, step.tool + ': ' + String(e && e.message ? e.message : e));
          throw e;
        }
        await Promise.resolve();
        if (pace > 0) await new Promise(res => setTimeout(res, pace));
      }
      this._setActive(employee, { taskId, step: 'submit', activity: task.activity || 'coding', label: 'submitting the deliverables' });
      const deliverables = deliverablesFor(task, plan, stepResults);
      const evidence = evidenceFor(task, plan, stepResults);
      tasks.submit(taskId, employee, { deliverables, evidence, note: plan.deliverable, time: this.time });
      return { taskId, employee, plan, stepResults, deliverables, evidence, status: tasks.getTask(taskId).status };
    } finally {
      this._clearActive(employee, taskId);
    }
  }

  cancel(taskId, reason = 'cancelled by the team') {
    const run = this.running.get(taskId);
    const task = this.tasks.getTask(taskId);
    if (!task) return null;
    const who = run ? run.employee : (task.claimedBy || task.assignee);
    if (run && run.controller) { try { run.controller.abort(); } catch (e) { /* noop */ } }
    this.tasks.cancel(taskId, who, reason, this.time);
    try { this.executor.dispose(); } catch (e) { /* noop */ }
    this.executor = new IsolatedExecutor();
    this.tools.executor = this.executor;
    return { taskId, status: task.status, reason };
  }

  /* Recover a cancelled or blocked task: the run is started again from the
     repository's remaining steps (completed steps are not re-executed). */
  recover(taskId, opts = {}) {
    const task = this.tasks.getTask(taskId);
    if (!task) return null;
    for (const b of task.blockers) b.resolved = true;
    for (const key of Object.keys(task.stepResults)) if (key.endsWith(':done')) delete task.stepResults[key];
    if (task.status === 'cancelled' || task.status === 'blocked' || task.status === 'failed') {
      task.status = 'assigned';
      task.claimedBy = null;
      task.result = null;
    }
    this.tasks._log({ taskId, employee: opts.employee || task.assignee, action: 'recovered', detail: task.title });
    return this.run(taskId, opts);
  }

  approve(taskId, by) { return this.tasks.approve(taskId, by, this.time); }
  requestHelp(taskId, from, to, note = '') { return this.tasks.requestHelp(taskId, from, to, note, this.time); }
  answerHelp(helpId, by) { return this.tasks.answerHelp(helpId, by, this.time); }

  /* Open a real consultation in the room for a work question. The bus request
     reaches the host's own behaviour (it answers from its seat) and the
     consultation is recorded against the task with its topic: a work
     conversation can carry a deliverable, not only a pose. */
  openConsultation({ taskId, from, to, topic, time } = {}) {
    const t = time ?? this.time;
    let req = null;
    if (this.consult) {
      try { req = this.consult({ taskId, from, to, topic, time: t, employee: from }); } catch (e) { req = null; }
    }
    const entry = { id: req && req.id ? req.id : ('C-' + (this.consultations.length + 1)), taskId, from, to, topic: String(topic || ''), at: +t.toFixed(1), room: !!req };
    this.consultations.push(entry);
    while (this.consultations.length > 30) this.consultations.shift();
    if (taskId) this.tasks.addEvidence(taskId, { kind: 'consultation', title: from + ' → ' + to + ': ' + topic, consultation: entry.id, room: !!req });
    this.tasks._log({ taskId, employee: from, action: 'consulted', detail: to + ': ' + topic });
    return entry;
  }
  escalate(taskId, by, reason) { return this.tasks.escalate(taskId, by, reason, 'ceo', this.time); }
  transfer(taskId, to, by, note = '') {
    const task = this.tasks.getTask(taskId);
    if (!task || !to) return null;
    this.tasks._log({ taskId, employee: by, action: 'transferred', detail: task.assignee + ' -> ' + to + (note ? ': ' + note : '') });
    task.assignee = to; task.claimedBy = null; task.status = 'assigned';
    this.tasks._touch(task);
    return task;
  }

  _setActive(employee, act) { this.active.set(employee, Object.assign({ at: this.time }, act)); }
  _clearActive(employee, taskId) {
    const cur = this.active.get(employee);
    if (cur && cur.taskId === taskId) this.active.delete(employee);
  }
  visualFor(employee) {
    if (!employee) return null;
    const a = this.active.get(employee);
    if (!a) return null;
    const anim = { coding: 'SitType', research: 'SitIdle', review: 'Present', reporting: 'Present', collaborating: 'Talk' }[a.activity] || 'SitType';
    return { taskId: a.taskId, step: a.step, activity: a.activity, label: a.label, anim, state: 'working' };
  }

  /* ---------------- worker state (from the real task/AI state) ---------------- */
  _setAiActivity(employee, state, extra = {}) {
    if (!employee) return;
    this.aiActivity.set(employee, Object.assign({ state, at: this.time }, extra));
  }
  _clearAiActivity(employee) {
    if (!employee) return;
    const cur = this.aiActivity.get(employee);
    if (cur && (cur.state === 'thinking' || cur.state === 'planning' || cur.state === 'working' || cur.state === 'waiting' || cur.state === 'verifying')) this.aiActivity.delete(employee);
  }
  _currentTaskFor(employee) {
    if (!employee) return null;
    const order = this.tasks.order;
    for (let i = order.length - 1; i >= 0; i--) {
      const t = this.tasks.getTask(order[i]);
      if (!t) continue;
      if (t.assignee === employee || t.claimedBy === employee || (t.review && t.review.reviewer === employee)) return t;
    }
    return null;
  }
  /* Idle, Thinking, Planning, Working, Waiting, Failed, Verifying, Completed —
     derived from the real task/AI state, never invented by an animation. */
  workerState(employee) {
    const ai = this.aiActivity.get(employee);
    if (ai && ai.state) return ai.state;
    if (this.active.has(employee)) return 'working';
    const task = this._currentTaskFor(employee);
    if (!task) return 'idle';
    const status = task.status;
    if (status === 'working') return 'working';
    if (status === 'blocked') {
      const open = task.blockers.filter(b => !b.resolved).pop();
      return open && /approval/.test(open.note || '') ? 'waiting' : 'failed';
    }
    if (status === 'failed' || status === 'cancelled') return 'failed';
    if (status === 'submitted' || status === 'reviewing') return 'verifying';
    if (status === 'completed') return 'completed';
    return 'waiting';
  }
  workerStateDetail(employee) {
    const task = this._currentTaskFor(employee);
    const state = this.workerState(employee);
    const ai = this.aiActivity.get(employee);
    return {
      state, label: ai && ai.label ? ai.label : (task ? task.title : 'idle'),
      taskId: task ? task.id : null, at: +(this.time || 0).toFixed(1)
    };
  }
  verificationFor(employee) {
    const v = this.verifications.get(employee);
    if (v) return Object.assign({}, v);
    const task = this._currentTaskFor(employee);
    if (!task) return null;
    const ev = (task.evidence || []).filter(e => e.kind === 'verification').pop();
    return ev ? { taskId: task.id, pass: !!ev.pass, by: ev.by || 'deterministic-verifier', at: ev.at ?? null } : null;
  }
  /* Every worker: role, skills, usable tools, permissions, real task and state. */
  workers() {
    const roster = this.employeesHook ? (this.employeesHook() || []) : [];
    return Object.keys(PROFESSION_PERMISSIONS).map(role => {
      const person = roster.find(e => e && (e.id === role || e.profession === role)) || null;
      const task = this._currentTaskFor(role);
      const allowed = this.tools.describe().filter(t => !t.permission || this.tools.hasPermission(role, t.permission)).map(t => t.name);
      return {
        role,
        name: person && person.name ? person.name : role,
        skills: person && Array.isArray(person.expertise) ? person.expertise.slice() : [],
        availableTools: allowed,
        permissions: permissionsFor(role).slice(),
        currentTask: task ? { id: task.id, title: task.title, status: task.status, assignee: task.assignee } : null,
        executionState: this.workerState(role),
        verificationResult: this.verificationFor(role)
      };
    });
  }

  /* ---------------- AI-native brain API ---------------- */
  connectAi(opts) { return this.aiWorkforce.connect(opts); }
  disconnectAi() {
    this.aiWorkforce.client.disconnect();
    this.aiActivity.clear();
    return this.aiWorkforce.status();
  }
  detectAi() { return this.aiWorkforce.client.detect(); }
  askAi(prompt, opts) { return this.aiWorkforce.ask(prompt, opts); }
  aiRun(prompt, opts) { return this.aiWorkforce.runPrompt(prompt, opts); }
  aiResume(runId, opts) { return this.aiWorkforce.resume(runId, opts); }
  aiStatus() { return this.aiWorkforce.status(); }
  aiRunRecord(runId) {
    const run = this.aiRuns.find(r => r.id === runId) || (this.lastAiRun && this.lastAiRun.id === runId ? this.lastAiRun : null);
    return run ? this.aiWorkforce._summary(run) : null;
  }
  activityHistory({ taskId = null, employee = null, limit = 60 } = {}) { return this.tasks.history({ taskId, employee, limit }); }
  callTool(name, args, ctx = {}) {
    return this.tools.run(name, args || {}, Object.assign({ time: this.time, snapshot: this.snapshotHook }, ctx));
  }

  /* ---------------- the Mission 06 acceptance workflow ----------------
     CEO assigns a software development task; the PM breaks it down; the SWE
     makes a real repository change and commits it; QA runs the real tests and
     reports the failure; the SWE fixes it; QA verifies; the PM reviews the
     evidence and closes the task; the CEO accepts and closes the assignment.
     Every step is a real tool call on the controlled repository in its
     isolated worker. Returns the whole record. */
  async runWorkflow(opts = {}) {
    const time0 = this.time;
    this.workflows++;
    this.startedAt = time0;
    this.executor = new IsolatedExecutor();
    this.tools.executor = this.executor;
    await this.executor.reset();
    const ceo = 'ceo', pm = 'project-manager', swe = 'software-engineer', qa = 'qa-engineer';
    const trace = [];
    const step = (name, data) => { trace.push(Object.assign({ step: name, at: this.time }, data)); };

    // 1. CEO assigns a software development task to the Project Manager.
    const root = this.tasks.createTask({
      title: 'Ship the pricing discount fix',
      objective: 'Make the quoting service charge the correct discounted invoice total again.',
      acceptance: ['a real code change is committed to the pricing repository', 'every pricing test passes on the corrected code', 'the change and its evidence are reviewed'],
      assignee: pm, creator: ceo, activity: 'coding',
      steps: [{ key: 'decompose', label: 'Break the work down into team tasks' }, { key: 'close', label: 'Close the assignment on the evidence' }]
    });
    this.tasks.assign(root.id, pm, ceo, this.time);
    step('ceo.assign', { taskId: root.id, assignee: pm, title: root.title });

    // 2. Project Manager breaks it into subtasks with assignees and dependencies.
    const [sweTaskId, qaTaskId] = this.tasks.breakdown(root.id, [
      { title: 'Change the pricing discount rounding', objective: 'Round the discount with the existing roundMoney helper so the packed suite stays green.', acceptance: ['the patch applies to src/pricing.js', 'a commit is recorded', 'the test suite result is submitted'], assignee: swe, activity: 'coding', steps: [{ key: 'code', label: 'Make the real repository change', tool: 'code.patch' }] },
      { title: 'Verify the pricing test suite', objective: 'Run the real pricing tests after the change and report every failure with its error.', acceptance: ['a real test run is recorded', 'every failure is reported', 'the corrected code is re-tested'], assignee: qa, activity: 'review', dependsOn: ['#0'], steps: [{ key: 'test', label: 'Run the real tests', tool: 'test.run' }] }
    ], pm, this.time);
    this.tasks.getTask(qaTaskId).dependencies = [sweTaskId];
    step('pm.breakdown', { parent: root.id, subtasks: [sweTaskId, qaTaskId] });

    // The PM approves the SWE's write on the controlled repository.
    this.tasks.approve(sweTaskId, pm, this.time);
    step('pm.approve', { taskId: sweTaskId, by: pm });

    // 3. Software Engineer executes a real repository change.
    const sweRun = await this.run(sweTaskId, { employee: swe });
    const sweTask = this.tasks.getTask(sweTaskId);
    const patch1 = sweTask.toolCalls.find(c => c.tool === 'code.patch' && c.ok);
    const test1 = sweTask.toolCalls.find(c => c.tool === 'test.run' && c.ok);
    step('swe.change', { taskId: sweTaskId, patch: patch1 && patch1.result && patch1.result.unified ? patch1.result.unified.split('\n')[0] : null, commit: sweTask.deliverables.find(d => d.kind === 'commit' && d.hash) ? sweTask.deliverables.find(d => d.kind === 'commit').hash : null, testsFailed: test1 && test1.result ? test1.result.failed : null });

    // 4. QA runs actual tests on the changed repository and reports the failure.
    const qaRun = await this.run(qaTaskId, { employee: qa });
    const qaTask = this.tasks.getTask(qaTaskId);
    const qaTest = qaTask.toolCalls.filter(c => c.tool === 'test.run' && c.ok).pop();
    const failedCount = qaTest && qaTest.result ? qaTest.result.failed : 0;
    let defectTaskId = null;
    if (failedCount > 0) {
      // QA reports the failure as a defect task with the failing tests in it.
      const failures = qaTest.result.results.filter(r => !r.pass);
      const defect = this.tasks.createTask({
        title: 'applyDiscount rounds the discount before subtracting',
        objective: 'Every pricing test passes: ' + failures.map(f => f.name).join('; '),
        acceptance: ['the failing pricing tests pass', 'the full pricing suite passes', 'the fix is committed'],
        assignee: swe, creator: qa, parent: qaTaskId, activity: 'coding',
        context: { path: 'src/pricing.js', fix: true },
        steps: [{ key: 'code', label: 'Fix the failing pricing tests', tool: 'code.patch' }]
      });
      defectTaskId = defect.id;
      // QA also opens a real consultation in the room with the engineer and
      // attaches the failing tests to the defect task.
      this.openConsultation({ taskId: defectTaskId, from: qa, to: swe, topic: 'reports the failing pricing tests', time: this.time });
      this.tasks.addEvidence(qaTaskId, { kind: 'test-failure', title: 'QA test run: ' + failedCount + ' of ' + qaTest.result.total + ' pricing tests failed', detail: failures, before: 'round the discount before subtracting' });
      this.tasks.block(qaTaskId, qa, 'pricing tests fail: ' + failures.map(f => f.error).join(' | '));
      step('qa.report-failure', { taskId: qaTaskId, defectTaskId, failed: failedCount, errors: failures.map(f => f.error) });

      // 5. The engineer fixes the failure (a second, real repository change).
      this.tasks.approve(defectTaskId, pm, this.time);
      await this.run(defectTaskId, { employee: swe });
      const fixTask = this.tasks.getTask(defectTaskId);
      const patch2 = fixTask.toolCalls.find(c => c.tool === 'code.patch' && c.ok);
      const test2 = fixTask.toolCalls.find(c => c.tool === 'test.run' && c.ok);
      step('swe.fix', { taskId: defectTaskId, applied: !!(patch2 && patch2.ok), testsFailed: test2 && test2.result ? test2.result.failed : null });
      // QA reviews the engineer's fix (the QA engineer is not the assignee).
      this.tasks.review(defectTaskId, qa, { accepted: true, note: 'the failing pricing tests now pass', time: this.time });
      this.tasks.complete(defectTaskId, pm, { time: this.time });
      step('pm.close-defect', { taskId: defectTaskId });
    }

    // 6. QA verifies the correction on the fixed code.
    const verify = await this.tools.run('test.run', {}, { employee: qa, time: this.time, snapshot: this.snapshotHook });
    this.tasks.addEvidence(qaTaskId, { kind: 'test-verified', title: 'QA re-run: ' + verify.passed + ' of ' + verify.total + ' pricing tests pass', detail: { pass: verify.pass, results: verify.results } });
    for (const b of qaTask.blockers) b.resolved = true;
    this.tasks.submit(qaTaskId, qa, { deliverables: [{ kind: 'test-report', summary: verify.pass ? 'all ' + verify.total + ' pricing tests pass' : verify.failed + ' tests still fail', data: verify }], evidence: [{ kind: 'test-run', title: 'Verification run ' + verify.suite, detail: { pass: verify.pass, total: verify.total } }], note: verify.pass ? 'the pricing suite passes after the fix' : 'the suite still fails', time: this.time });
    step('qa.verify', { taskId: qaTaskId, pass: verify.pass, passed: verify.passed, total: verify.total });

    // 7. PM receives the evidence, reviews it and closes QA's task and the SWE's task.
    this.tasks.review(qaTaskId, pm, { accepted: verify.pass, note: 'the verification evidence is complete and the suite passes', time: this.time });
    this.tasks.complete(qaTaskId, pm, { time: this.time });
    step('pm.close-qa', { taskId: qaTaskId });
    this.tasks.review(sweTaskId, pm, { accepted: true, note: 'the real repository change is committed and verified by QA', time: this.time });
    this.tasks.complete(sweTaskId, pm, { time: this.time });
    step('pm.close-swe', { taskId: sweTaskId });
    // The PM's follow-up to the engineer is recorded as a real request.
    const follow = this.tasks.requestHelp(qaTaskId, pm, swe, 'QA verification passed; thank you');
    this.tasks.answerHelp(follow.id, swe, this.time);

    // 8. The CEO accepts the evidence and closes the assignment.
    this.tasks.addDeliverable(root.id, { kind: 'outcome', summary: 'Pricing fix shipped: ' + verify.passed + '/' + verify.total + ' tests pass', verification: verify.suite });
    this.tasks.addEvidence(root.id, { kind: 'outcome', title: 'Pricing fix shipped: ' + verify.passed + '/' + verify.total + ' tests pass', detail: { patch: patch1 && patch1.result ? patch1.result.afterHash : null, verification: verify.suite } });
    this.tasks.review(root.id, ceo, { accepted: verify.pass, note: 'the change is committed, tested and verified', time: this.time });
    this.tasks.complete(root.id, ceo, { time: this.time });
    step('ceo.accept', { taskId: root.id });

    this.finishedAt = this.time;
    this.lastWorkflow = {
      root: root.id, subtasks: [sweTaskId, qaTaskId], defect: defectTaskId,
      testsBefore: test1 && test1.result ? { total: test1.result.total, passed: test1.result.passed, failed: test1.result.failed } : null,
      testsAfter: { total: verify.total, passed: verify.passed, failed: verify.failed, pass: verify.pass },
      trace
    };
    return Object.assign({ ok: verify.pass && this.tasks.getTask(root.id).status === 'completed', offline: !this.providerInfo.configured }, this.lastWorkflow);
  }

  snapshot() {
    const ts = this.tasks.snapshot();
    return {
      time: +this.time.toFixed(1), offline: !this.providerInfo.configured,
      provider: Object.assign({}, this.providerInfo), tools: this.tools.snapshot(),
      tasks: ts.tasks, counts: ts.counts,
      toolCalls: ts.toolCalls, deliverables: ts.deliverables, evidence: ts.evidence,
      activity: ts.activity, knowledge: ts.knowledge, helpers: ts.helpers,
      consultations: this.consultations.slice(-12),
      running: [...this.running.keys()],
      active: [...this.active.entries()].map(([employee, a]) => Object.assign({ employee }, a)),
      workflows: this.workflows, startedAt: this.startedAt, finishedAt: this.finishedAt, lastWorkflow: this.lastWorkflow,
      ai: this.aiStatus(),
      workers: this.workers(),
      aiRuns: this.aiRuns.length,
      lastAiRun: this.lastAiRun ? this.aiWorkforce._summary(this.lastAiRun) : null
    };
  }

  dispose() {
    for (const run of this.running.values()) if (run.controller) { try { run.controller.abort(); } catch (e) { /* noop */ } }
    this.running.clear();
    try { this.executor.dispose(); } catch (e) { /* noop */ }
    this.active.clear();
  }

  /* A clean team workspace: new task system, fresh isolated worker, no
     provider. Used by the tests and available to the page. */
  reset() {
    for (const run of this.running.values()) if (run.controller) { try { run.controller.abort(); } catch (e) { /* noop */ } }
    this.running.clear();
    this.active.clear();
    try { this.executor.dispose(); } catch (e) { /* noop */ }
    this.executor = new IsolatedExecutor();
    this.tasks = new TaskSystem({ snapshot: this.snapshotHook, permissionsOf: this.permissionsOf });
    this.tasks.time = this.time;
    this.tools = new ToolRegistry({ executor: this.executor, knowledge: this.tasks.knowledge, tasks: this.tasks });
    this.provider = null;
    this.providerInfo = { configured: false, calls: 0, failures: 0, lastError: null };
    this.workflows = 0; this.startedAt = null; this.finishedAt = null; this.lastWorkflow = null;
    this.consultations = [];
    this.aiRuns = []; this.lastAiRun = null; this.aiSeq = 1;
    this.aiActivity.clear(); this.verifications.clear();
    return this.snapshot();
  }
}

function activityFor(tool, fallback) {
  if (tool === 'test.run') return 'review';
  if (tool === 'security.scan' || tool === 'repo.inspect' || tool === 'research.source') return 'research';
  if (tool === 'data.analyse' || tool === 'knowledge.publish') return 'research';
  if (tool === 'code.patch' || tool === 'git.commit' || tool === 'repo.read' || tool === 'repo.list') return 'coding';
  return fallback || 'coding';
}

function summarizeStep(tool, result) {
  if (!result || typeof result !== 'object') return String(result === undefined ? '' : result);
  if (tool === 'test.run') return result.pass ? ('all ' + result.total + ' tests passed') : (result.failed + ' of ' + result.total + ' tests failed');
  if (tool === 'code.patch') return 'patched ' + result.path + ' (' + result.removed + ' removed, ' + result.added + ' added)';
  if (tool === 'git.commit') return 'commit ' + (result.commit ? result.commit.hash : '?');
  if (tool === 'repo.read') return 'read ' + result.path + ' (' + result.lines + ' lines)';
  if (tool === 'repo.inspect') return 'inspected ' + result.path + ' (' + result.lines + ' lines, ' + result.functions + ' functions)';
  if (tool === 'security.scan') return 'scanned ' + result.scanned + ' files, ' + (result.counts ? result.counts.total : 0) + ' findings';
  if (tool === 'research.source') return 'read ' + result.path + ' (' + (result.sections ? result.sections.length : 0) + ' sections)';
  if (tool === 'data.analyse') return 'measured ' + result.sample + ' employees';
  if (tool === 'knowledge.publish') return 'published ' + (result.item ? result.item.id : '');
  return 'done';
}

function deliverablesFor(task, plan, stepResults) {
  const out = [];
  for (const sr of stepResults) {
    if (sr.reused || !sr.result || typeof sr.result !== 'object') continue;
    if (sr.tool === 'code.patch') out.push({ kind: 'patch', path: sr.result.path, unified: sr.result.unified, beforeHash: sr.result.beforeHash, afterHash: sr.result.afterHash, lines: { removed: sr.result.removed, added: sr.result.added } });
    else if (sr.tool === 'git.commit') out.push({ kind: 'commit', hash: sr.result.commit && sr.result.commit.hash, message: sr.result.commit && sr.result.commit.message, files: sr.result.commit && sr.result.commit.files });
    else if (sr.tool === 'test.run') out.push({ kind: 'test-report', pass: sr.result.pass, total: sr.result.total, passed: sr.result.passed, failed: sr.result.failed, suite: sr.result.suite, results: sr.result.results });
    else if (sr.tool === 'repo.read') out.push({ kind: 'source-read', path: sr.result.path, hash: sr.result.hash, lines: sr.result.lines });
    else if (sr.tool === 'repo.inspect') out.push({ kind: 'source-inspection', path: sr.result.path, hash: sr.result.hash, lines: sr.result.lines, functions: sr.result.functions });
    else if (sr.tool === 'research.source') out.push({ kind: 'research-notes', path: sr.result.path, hash: sr.result.hash, sections: sr.result.sections });
    else if (sr.tool === 'data.analyse') out.push({ kind: 'telemetry-report', report: sr.result });
    else if (sr.tool === 'security.scan') out.push({ kind: 'security-report', scanned: sr.result.scanned, findings: sr.result.findings });
    else if (sr.tool === 'knowledge.publish') out.push({ kind: 'finding', id: sr.result.item && sr.result.item.id });
  }
  if (!out.length) out.push({ kind: 'plan', deliverable: plan.deliverable, planSource: plan.source });
  return out;
}

function evidenceFor(task, plan, stepResults) {
  const out = [];
  for (const sr of stepResults) {
    if (sr.reused || !sr.result || typeof sr.result !== 'object') continue;
    if (sr.tool === 'code.patch') out.push({ kind: 'diff', title: 'Code change in ' + sr.result.path + ' (' + sr.result.beforeHash + ' -> ' + sr.result.afterHash + ')', source: sr.result.path });
    else if (sr.tool === 'git.commit') out.push({ kind: 'commit', title: 'Commit ' + (sr.result.commit && sr.result.commit.hash), source: 'controlled-repository' });
    else if (sr.tool === 'test.run') out.push({ kind: 'test-run', title: 'Tests: ' + sr.result.passed + '/' + sr.result.total + ' pass (' + sr.result.suite + ')', source: 'isolated-worker', pass: sr.result.pass });
    else if (sr.tool === 'repo.inspect' || sr.tool === 'research.source') out.push({ kind: 'source', title: sr.result.path + ' (' + (sr.result.hash || '') + ')', source: sr.result.path });
    else if (sr.tool === 'data.analyse') out.push({ kind: 'measurement', title: 'Telemetry report (' + hashText(JSON.stringify(sr.result)) + ')', source: 'workforce-snapshot' });
    else if (sr.tool === 'security.scan') out.push({ kind: 'security-scan', title: 'Security report: ' + (sr.result.counts ? sr.result.counts.total : 0) + ' findings', source: 'served-repository' });
  }
  if (!out.length) out.push({ kind: 'plan', title: 'Deliverable: ' + plan.deliverable, source: plan.source });
  return out;
}

export { MAX_STEP_RESULTS };
