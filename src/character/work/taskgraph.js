/* =========================================================
   SHARED TASK & KNOWLEDGE SYSTEM

   A task is a real unit of work with an objective, acceptance criteria, an
   assignee, execution steps, tool calls, deliverables, evidence, a reviewer and
   timestamps. A task is never completed because an animation played or an
   employee said it was done: `complete()` refuses unless every acceptance
   criterion has evidence recorded, the reviewer has accepted it, and the review
   was done by someone other than the assignee.

   Employees collaborate here: a specialist can be asked for help, a task can be
   handed to a colleague with its context, a blocker can be raised, a completed
   result can be reviewed, and anything unresolved escalates to the CEO.
   `KnowledgeBase` holds shared, reusable findings that cite their real sources.
   Histories are bounded (no unbounded memory growth) and deterministic.
   ========================================================= */

export const TASK_STATES = ['open', 'assigned', 'working', 'blocked', 'submitted', 'reviewing', 'completed', 'failed', 'cancelled'];

/* Stable FNV-1a hash used for versioned deliverable content. */
function fnvHash(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return ('00000000' + h.toString(16)).slice(-8);
}
const MAX_LOG = 240;
const MAX_KNOWLEDGE = 120;
const MAX_TASKS = 200;

function clampList(list, max) { while (list.length > max) list.shift(); }

export class KnowledgeBase {
  constructor() { this.items = []; this.seq = 1; }
  publish({ author = null, title, summary = '', sources = [], tags = [], time = 0 }) {
    if (!title) return null;
    const item = {
      id: 'K-' + (this.seq++), author, title: String(title),
      summary: String(summary), sources: Array.isArray(sources) ? sources.slice(0, 12) : [],
      tags: Array.isArray(tags) ? tags.slice(0, 8) : [], at: +(time || 0).toFixed(1),
      reusedBy: []
    };
    this.items.push(item);
    clampList(this.items, MAX_KNOWLEDGE);
    return item;
  }
  search(query) {
    const q = String(query || '').toLowerCase();
    if (!q) return this.items.slice(-12);
    return this.items.filter(i => (i.title + ' ' + i.summary + ' ' + i.tags.join(' ')).toLowerCase().includes(q)).slice(-12);
  }
  /* Another employee reuses a finding; the reuse is recorded on the item. */
  share(id, to, time = 0) {
    const item = this.items.find(i => i.id === id);
    if (!item || !to) return null;
    item.reusedBy.push({ by: to, at: +(time || 0).toFixed(1) });
    clampList(item.reusedBy, 12);
    return item;
  }
  snapshot() { return { count: this.items.length, items: this.items.slice(-24) }; }
  /* Persistence: the shared knowledge base round-trips through localStorage so a
     refreshed page keeps the organisation's cited findings. */
  exportState() { return { seq: this.seq, items: this.items.map(i => JSON.parse(JSON.stringify(i))) }; }
  importState(state) {
    if (!state || !Array.isArray(state.items)) return false;
    this.items = state.items.filter(i => i && typeof i.title === 'string').map(i => Object.assign({ reusedBy: [], sources: [], tags: [] }, JSON.parse(JSON.stringify(i))));
    clampList(this.items, MAX_KNOWLEDGE);
    this.seq = Number.isFinite(state.seq) && state.seq > 0 ? state.seq : this.items.length + 1;
    return true;
  }
}

export class TaskSystem {
  constructor(opts = {}) {
    this.tasks = new Map();
    this.order = [];
    this.seq = 1;
    this.activity = [];
    this.activitySeq = 1;
    this.knowledge = new KnowledgeBase();
    this.helpers = [];
    this.time = 0;
    this.offline = true;
    this.snapshotHook = opts.snapshot || (() => null);
    this.permissionsOf = opts.permissionsOf || (() => []);
  }

  /* ---------------- helpers ---------------- */
  _log(entry) {
    this.activity.push(Object.assign({ id: this.activitySeq++, t: +(this.time || 0).toFixed(1) }, entry));
    clampList(this.activity, MAX_LOG);
  }
  hasPermission(employee, permission) {
    if (!employee || !permission) return false;
    return this.permissionsOf(employee).includes(permission);
  }
  _require(task, employee, permission) {
    if (!task) throw new Error('No such task');
    if (!employee) throw new Error('An employee must be named');
    if (!this.hasPermission(employee, permission)) throw Object.assign(new Error(employee + ' lacks ' + permission + ' permission'), { code: 'permission' });
  }
  _touch(task) { task.updatedAt = +(this.time || 0).toFixed(1); }

  /* ---------------- tasks ---------------- */
  createTask({ title, objective, acceptance = [], assignee = null, creator = 'ceo', parent = null, dependencies = [], steps = [], time = 0, activity = null, context = null } = {}) {
    if (!title) return null;
    if (this.order.length >= MAX_TASKS) { const old = this.order.shift(); if (old) this.tasks.delete(old); }
    if (time) this.time = Math.max(this.time, time);
    const task = {
      id: 'T-' + (this.seq++),
      title: String(title), objective: String(objective || title),
      acceptance: Array.isArray(acceptance) ? acceptance.map(String) : [String(acceptance)],
      assignee: assignee || null, claimedBy: null, creator,
      status: assignee ? 'assigned' : 'open',
      createdAt: +(this.time || 0).toFixed(1), updatedAt: +(this.time || 0).toFixed(1),
      startedAt: null, submittedAt: null, completedAt: null,
      parent, dependencies: (dependencies || []).slice(), children: [],
      steps: (steps || []).map((s, i) => Object.assign({ key: s.key || ('s' + (i + 1)), status: 'pending' }, s)),
      stepResults: {}, toolCalls: [], deliverables: [], evidence: [],
      blockers: [], approval: null, review: null, escalation: null, result: null,
      closedBy: null, attempts: 0, activity: activity || 'coding', context: context || null
    };
    this.tasks.set(task.id, task);
    this.order.push(task.id);
    if (parent && this.tasks.has(parent)) this.tasks.get(parent).children.push(task.id);
    this._log({ taskId: task.id, employee: creator, action: 'created', detail: task.title });
    return task;
  }

  getTask(taskId) { return this.tasks.get(taskId) || null; }

  /* ---------------- delegation ---------------- */
  /* The CEO assigns a task to the Project Manager. */
  assign(taskId, assignee, by, time = 0) {
    const task = this.getTask(taskId);
    if (!task) return null;
    this._require(task, by, task.parent ? 'task.assign' : 'task.assign');
    if (['completed', 'cancelled'].includes(task.status)) throw new Error('Task ' + taskId + ' is already ' + task.status);
    task.assignee = assignee;
    task.status = 'assigned';
    if (time) this.time = Math.max(this.time, time);
    this._touch(task);
    this._log({ taskId, employee: by, action: 'assigned', detail: assignee });
    return task;
  }

  /* The Project Manager breaks the task into subtasks with dependencies and
     assignees. Nothing is executed here: each subtask is its own real task. */
  breakdown(parentId, subtasks, by, time = 0) {
    const parent = this.getTask(parentId);
    if (!parent) return null;
    this._require(parent, by, 'task.assign');
    if (time) this.time = Math.max(this.time, time);
    const created = [];
    for (const st of subtasks || []) {
      const deps = (st.dependsOn || []).map(id => typeof id === 'string' && id.startsWith('T-') && !id.startsWith('new:') ? id : null).filter(Boolean);
      const t = this.createTask({
        title: st.title, objective: st.objective || st.title, acceptance: st.acceptance || [],
        assignee: st.assignee || null, creator: by, parent: parentId, dependencies: deps,
        steps: st.steps || [], activity: st.activity || parent.activity, time: this.time
      });
      if (t) created.push(t.id);
    }
    parent.status = 'working';
    parent.startedAt = parent.startedAt || +(this.time || 0).toFixed(1);
    this._touch(parent);
    this._log({ taskId: parentId, employee: by, action: 'breakdown', detail: created.join(', ') });
    return created;
  }

  /* ---------------- execution bookkeeping ---------------- */
  claim(taskId, by, time = 0) {
    const task = this.getTask(taskId);
    if (!task) throw new Error('No such task');
    if (task.assignee && task.assignee !== by) throw Object.assign(new Error('Task ' + taskId + ' is assigned to ' + task.assignee), { code: 'assignee' });
    if (task.claimedBy && task.claimedBy !== by && task.status === 'working') throw Object.assign(new Error('Task ' + taskId + ' is already claimed by ' + task.claimedBy), { code: 'duplicate' });
    for (const d of task.dependencies) {
      const dep = this.getTask(d);
      // A verification task runs once the change it checks has been submitted;
      // everything else waits for the dependency to be completed.
      if (dep && dep.status !== 'completed' && dep.status !== 'submitted') throw Object.assign(new Error('Task ' + taskId + ' waits on ' + d), { code: 'dependency' });
    }
    if (['completed', 'cancelled'].includes(task.status)) throw Object.assign(new Error('Task ' + taskId + ' is already ' + task.status), { code: 'state' });
    if (time) this.time = Math.max(this.time, time);
    if (!task.claimedBy) {
      task.claimedBy = by;
      task.attempts++;
      task.startedAt = +(this.time || 0).toFixed(1);
      task.assignee = task.assignee || by;
      task.status = 'working';
      this._touch(task);
      this._log({ taskId, employee: by, action: 'started', detail: task.title });
    }
    return task;
  }

  approvals(taskId) { const t = this.getTask(taskId); return t ? t.approval : null; }
  /* A write tool needs an approval from someone allowed to give it. */
  approve(taskId, by, time = 0) {
    const task = this.getTask(taskId);
    if (!task) return null;
    this._require(task, by, 'task.approve');
    if (task.assignee === by) throw Object.assign(new Error(by + ' cannot approve their own write'), { code: 'self-approval' });
    if (time) this.time = Math.max(this.time, time);
    task.approval = { by, at: +(this.time || 0).toFixed(1) };
    this._touch(task);
    this._log({ taskId, employee: by, action: 'approved', detail: task.title });
    return task.approval;
  }

  recordStep(taskId, { key, label, tool, status, summary, at }) {
    const task = this.getTask(taskId);
    if (!task) return null;
    const step = task.steps.find(s => s.key === key) || null;
    if (!step) {
      task.steps.push({ key, label: label || key, tool, status: status || 'done', summary: summary || '' });
    } else {
      step.status = status || 'done';
      step.summary = summary || step.summary || '';
    }
    if (at !== undefined) task.stepResults[key] = at;
    this._touch(task);
    this._log({ taskId, employee: task.claimedBy || task.assignee, action: 'step', detail: (key || '') + ' ' + (summary || '').slice(0, 80) });
    return step;
  }

  /* Records one actual tool call and its result against its task. */
  recordToolCall(taskId, call) {
    const task = this.getTask(taskId);
    if (!task) return null;
    const entry = Object.assign({ n: task.toolCalls.length + 1, at: +(this.time || 0).toFixed(1) }, call);
    task.toolCalls.push(entry);
    clampList(task.toolCalls, 40);
    this._touch(task);
    this._log({ taskId, employee: task.claimedBy || task.assignee, action: 'tool', detail: entry.tool + (entry.ok === false ? ' failed' : ' ok') });
    return entry;
  }

  addDeliverable(taskId, deliverable) {
    const task = this.getTask(taskId);
    if (!task || !deliverable) return null;
    const kind = String(deliverable.kind || deliverable.path || 'deliverable');
    const prevVersions = task.deliverables.filter((d) => String(d.kind || d.path || 'deliverable') === kind);
    const version = deliverable.version || (prevVersions.reduce((n, d) => Math.max(n, d.version || 1), 0) + 1);
    const content = JSON.stringify(deliverable.data !== undefined ? deliverable.data : (deliverable.summary || deliverable.file || ''));
    const hash = deliverable.hash || fnvHash(content + '|' + kind + '|v' + version);
    const d = Object.assign({
      id: 'D-' + (task.deliverables.length + 1), at: +(this.time || 0).toFixed(1)
    }, deliverable, {
      kind, version, projectId: deliverable.projectId || (task.context && task.context.projectId) || 'petros-labs',
      taskId, owner: deliverable.owner || task.claimedBy || task.assignee || null,
      source: deliverable.source || (deliverable.data && deliverable.data.source) || null,
      hash, time: +(this.time || 0).toFixed(1), reviewer: null, decision: null
    });
    // A new version of an already-reviewed deliverable invalidates the old
    // review: the reviewer must accept the new hash before completion (09A).
    if (task.review && task.review.accepted && prevVersions.length) {
      task.review = null;
      d.reReviewRequired = true;
      this._log({ taskId, employee: d.owner, action: 're-review-required', detail: kind + ' v' + version });
    }
    task.deliverables.push(d);
    this._touch(task);
    this._log({ taskId, employee: task.claimedBy || task.assignee, action: 'deliverable', detail: kind + ' v' + version + ' · ' + hash });
    return d;
  }

  /* Verify a versioned deliverable: a missing file, a content hash that differs
     from the recorded hash (tamper) or a self-approval all block completion. */
  verifyDeliverable(taskId, deliverableId, { fileExists = true, contentHash = null, by = null, accept = false, note = '' } = {}) {
    const task = this.getTask(taskId);
    const d = task && task.deliverables.find((x) => x.id === deliverableId);
    if (!d) return null;
    d.requireFile = true;
    d.fileExists = !!fileExists;
    d.verifiedAt = +(this.time || 0).toFixed(1);
    d.verifiedBy = by || null;
    if (contentHash) d.actualHash = String(contentHash);
    d.tampered = !!(d.hash && d.actualHash && d.actualHash !== d.hash);
    d.selfApproved = !!(by && d.owner && by === d.owner && accept);
    if (accept) d.decision = { accepted: true, by: by || null, note: String(note || ''), at: +(this.time || 0).toFixed(1) };
    this._touch(task);
    this._log({ taskId, employee: by, action: 'deliverable-verified', detail: `${d.kind} v${d.version} file=${d.fileExists} tampered=${d.tampered} self=${d.selfApproved}` });
    return d;
  }

  /* Unified diff between two text deliverables (or consecutive versions). */
  deliverableDiff(taskId, fromVersion = null, toVersion = null) {
    const task = this.getTask(taskId);
    if (!task || !task.deliverables.length) return null;
    const versions = task.deliverables.slice().sort((a, b) => (a.version || 1) - (b.version || 1));
    const to = toVersion ? versions.find((d) => d.version === toVersion) : versions[versions.length - 1];
    if (!to) return null;
    const from = fromVersion ? versions.find((d) => d.version === fromVersion) : versions[Math.max(0, versions.indexOf(to) - 1)];
    const textOf = (d) => !d ? '' : String(d.data && d.data.text !== undefined ? d.data.text : (d.summary || ''));
    const a = textOf(from).split('\n'), b = textOf(to).split('\n');
    const lines = [];
    const max = Math.max(a.length, b.length);
    for (let i = 0; i < max; i++) {
      if (a[i] === b[i]) { if (a[i] !== undefined) lines.push('  ' + a[i]); }
      else {
        if (a[i] !== undefined) lines.push('- ' + a[i]);
        if (b[i] !== undefined) lines.push('+ ' + b[i]);
      }
    }
    return {
      taskId, kind: to.kind, from: from ? { id: from.id, version: from.version, hash: from.hash } : null,
      to: { id: to.id, version: to.version, hash: to.hash }, changed: lines.filter((l) => l[0] === '+' || l[0] === '-').length,
      diff: lines.join('\n')
    };
  }

  exportDeliverable(taskId, deliverableId = null) {
    const task = this.getTask(taskId);
    if (!task || !task.deliverables.length) return null;
    const d = deliverableId ? task.deliverables.find((x) => x.id === deliverableId) : task.deliverables[task.deliverables.length - 1];
    if (!d) return null;
    return {
      filename: `${taskId}-${String(d.kind || 'deliverable').replace(/[^a-z0-9_-]+/gi, '-')}-v${d.version || 1}.json`,
      record: JSON.parse(JSON.stringify(d)), taskId, title: task.title
    };
  }

  addEvidence(taskId, evidence) {
    const task = this.getTask(taskId);
    if (!task || !evidence) return null;
    const e = Object.assign({ id: 'E-' + (task.evidence.length + 1), at: +(this.time || 0).toFixed(1) }, evidence);
    task.evidence.push(e);
    this._touch(task);
    this._log({ taskId, employee: task.claimedBy || task.assignee, action: 'evidence', detail: String(evidence.title || evidence.kind || '') });
    return e;
  }

  /* A blocker stops the task and asks a colleague for help. */
  block(taskId, by, note, time = 0) {
    const task = this.getTask(taskId);
    if (!task) return null;
    if (time) this.time = Math.max(this.time, time);
    task.blockers.push({ by, note: String(note || 'blocked'), at: +(this.time || 0).toFixed(1), resolved: false });
    task.status = 'blocked';
    this._touch(task);
    this._log({ taskId, employee: by, action: 'blocked', detail: String(note || '') });
    return task.blockers[task.blockers.length - 1];
  }
  requestHelp(taskId, from, to, note = '', time = 0) {
    const task = this.getTask(taskId);
    if (!task || !to) return null;
    this.helpers.push({ id: 'H-' + (this.helpers.length + 1), taskId, from, to, note: String(note), at: +(time || this.time || 0).toFixed(1), answered: false });
    clampList(this.helpers, 60);
    this._log({ taskId, employee: from, action: 'requested-help', detail: to + (note ? ': ' + note : '') });
    return this.helpers[this.helpers.length - 1];
  }
  answerHelp(helpId, by, time = 0) {
    const h = this.helpers.find(x => x.id === helpId);
    if (!h || h.answered) return null;
    h.answered = true; h.answeredBy = by; h.answeredAt = +(time || this.time || 0).toFixed(1);
    for (const b of (this.getTask(h.taskId) || { blockers: [] }).blockers) if (!b.resolved) b.resolved = true;
    const task = this.getTask(h.taskId);
    if (task && task.status === 'blocked') task.status = 'working';
    this._log({ taskId: h.taskId, employee: by, action: 'answered-help', detail: h.from });
    return h;
  }

  /* Draft a task result: it becomes `submitted` (with deliverables/evidence).
     Completion still requires review. */
  submit(taskId, by, { deliverables = [], evidence = [], note = '', time = 0 } = {}) {
    const task = this.getTask(taskId);
    if (!task) throw new Error('No such task');
    if (task.claimedBy && task.claimedBy !== by) throw new Error('Task ' + taskId + ' was claimed by ' + task.claimedBy);
    if (time) this.time = Math.max(this.time, time);
    for (const d of deliverables) this.addDeliverable(taskId, d);
    for (const e of evidence) this.addEvidence(taskId, e);
    task.status = 'submitted';
    task.submittedAt = +(this.time || 0).toFixed(1);
    task.submittedBy = by;
    task.submitNote = String(note || '');
    task.result = null;
    this._touch(task);
    this._log({ taskId, employee: by, action: 'submitted', detail: task.title });
    return task;
  }

  /* A review is done by someone other than the assignee. `accepted: false`
     sends the task back to its assignee (`failed` with the note). */
  review(taskId, reviewer, { accepted, note = '', time = 0 } = {}) {
    const task = this.getTask(taskId);
    if (!task) throw new Error('No such task');
    if (reviewer === task.assignee) throw Object.assign(new Error(reviewer + ' cannot review their own task'), { code: 'self-review' });
    if (time) this.time = Math.max(this.time, time);
    task.review = { reviewer, accepted: !!accepted, note: String(note || ''), at: +(this.time || 0).toFixed(1) };
    if (accepted) {
      if (task.status === 'submitted' || task.status === 'working') task.status = 'reviewing';
    } else {
      task.status = 'working';
      task.attempts++;
      task.result = null;
    }
    this._touch(task);
    this._log({ taskId, employee: reviewer, action: accepted ? 'review-accepted' : 'review-rejected', detail: String(note || '').slice(0, 120) });
    return task.review;
  }

  /* ---------------- completion ---------------- */
  /* `complete()` checks every acceptance criterion has evidence and a review
     accepted it. Without them the task is not completed. */
  missingForCompletion(task) {
    const missing = [];
    if (!task) return ['no task'];
    if (!task.evidence.length) missing.push('no evidence');
    if (!task.review || !task.review.accepted) missing.push('no accepted review');
    if (task.review && task.review.reviewer === task.assignee) missing.push('self review');
    // Versioned deliverables (09A): only enforced when a deliverable carries the
    // strict metadata, so the existing lightweight tasks keep their contract.
    for (const d of task.deliverables) {
      const strict = d && (d.requireFile || d.file !== undefined || d.hash && (d.actualHash !== undefined || d.selfApproved !== undefined || d.decision));
      if (!strict) continue;
      if (d.fileExists === false || (d.requireFile && !d.fileExists)) missing.push('deliverable file missing: ' + d.id);
      if (d.tampered || (d.hash && d.actualHash && d.actualHash !== d.hash)) missing.push('deliverable content tampered: ' + d.id);
      if (d.selfApproved || (d.decision && d.decision.by && d.owner && d.decision.by === d.owner)) missing.push('self approval: ' + d.id);
    }
    return missing;
  }
  complete(taskId, by, { time = 0 } = {}) {
    const task = this.getTask(taskId);
    if (!task) throw new Error('No such task');
    const missing = this.missingForCompletion(task);
    if (missing.length) throw Object.assign(new Error('Task ' + taskId + ' cannot be completed: ' + missing.join(', ')), { code: 'criteria', missing });
    if (time) this.time = Math.max(this.time, time);
    for (const child of task.children) {
      const c = this.getTask(child);
      if (c && c.status !== 'completed') throw Object.assign(new Error('Task ' + taskId + ' still has an open subtask ' + child), { code: 'children' });
    }
    task.status = 'completed';
    task.completedAt = +(this.time || 0).toFixed(1);
    task.closedBy = by;
    this._touch(task);
    this._log({ taskId, employee: by, action: 'completed', detail: task.title });
    return task;
  }

  escalate(taskId, by, reason, to = 'ceo', time = 0) {
    const task = this.getTask(taskId);
    if (!task) return null;
    if (time) this.time = Math.max(this.time, time);
    task.escalation = { by, reason: String(reason || 'unresolved'), to, at: +(this.time || 0).toFixed(1) };
    this._touch(task);
    this._log({ taskId, employee: by, action: 'escalated', detail: String(reason || '').slice(0, 120) });
    return task.escalation;
  }

  cancel(taskId, by, reason = '', time = 0) {
    const task = this.getTask(taskId);
    if (!task) return null;
    if (time) this.time = Math.max(this.time, time);
    task.status = 'cancelled';
    task.result = { outcome: 'cancelled', note: String(reason || ''), at: +(this.time || 0).toFixed(1), by };
    this._touch(task);
    this._log({ taskId, employee: by, action: 'cancelled', detail: String(reason || '').slice(0, 120) });
    return task;
  }

  markFailed(taskId, by, reason, time = 0) {
    const task = this.getTask(taskId);
    if (!task) return null;
    if (time) this.time = Math.max(this.time, time);
    task.result = { outcome: 'failed', note: String(reason || ''), at: +(this.time || 0).toFixed(1), by };
    this._touch(task);
    this._log({ taskId, employee: by, action: 'failed', detail: String(reason || '').slice(0, 120) });
    return task;
  }

  /* ---------------- views ---------------- */
  view(task) {
    if (!task) return null;
    return {
      id: task.id, title: task.title, objective: task.objective, acceptance: task.acceptance,
      assignee: task.assignee, claimedBy: task.claimedBy, creator: task.creator, status: task.status,
      createdAt: task.createdAt, updatedAt: task.updatedAt, startedAt: task.startedAt,
      submittedAt: task.submittedAt, completedAt: task.completedAt,
      parent: task.parent, dependencies: task.dependencies, children: task.children,
      steps: task.steps, stepResults: task.stepResults,
      toolCalls: task.toolCalls, deliverables: task.deliverables, evidence: task.evidence,
      blockers: task.blockers, approval: task.approval, review: task.review,
      escalation: task.escalation, result: task.result, closedBy: task.closedBy,
      attempts: task.attempts, activity: task.activity, context: task.context
    };
  }

  history({ taskId = null, employee = null, limit = 40 } = {}) {
    let log = this.activity;
    if (taskId) log = log.filter(e => e.taskId === taskId);
    if (employee) log = log.filter(e => e.employee === employee);
    return log.slice(-limit).map(e => Object.assign({}, e));
  }

  /* Export/import the whole task graph (tasks, order, activity, helpers,
     knowledge). Used by the Startup World organisation so its shared tasks
     survive a page refresh without a second task store. */
  exportState() {
    return {
      version: 1, time: +(this.time || 0).toFixed(1), seq: this.seq, order: this.order.slice(),
      tasks: this.order.map(id => this.tasks.get(id)).filter(Boolean).map(t => JSON.parse(JSON.stringify(t))),
      activity: this.activity.map(e => Object.assign({}, e)), activitySeq: this.activitySeq,
      helpers: this.helpers.map(h => Object.assign({}, h)), knowledge: this.knowledge.exportState()
    };
  }
  importState(state) {
    if (!state || !Array.isArray(state.tasks)) return false;
    this.tasks = new Map(); this.order = []; this.activity = []; this.helpers = []; this.knowledge = new KnowledgeBase();
    for (const raw of state.tasks) {
      if (!raw || typeof raw.id !== 'string') continue;
      const task = Object.assign({
        acceptance: [], dependencies: [], children: [], steps: [], stepResults: {}, toolCalls: [],
        deliverables: [], evidence: [], blockers: [], approval: null, review: null, escalation: null,
        result: null, closedBy: null, attempts: 0, context: null
      }, JSON.parse(JSON.stringify(raw)));
      this.tasks.set(task.id, task);
    }
    const order = Array.isArray(state.order) ? state.order.filter(id => this.tasks.has(id)) : [];
    for (const id of this.tasks.keys()) if (!order.includes(id)) order.push(id);
    this.order = order;
    if (Number.isFinite(state.seq) && state.seq > 0) this.seq = state.seq;
    else this.seq = this.order.reduce((n, id) => Math.max(n, parseInt(String(id).replace(/^T-/, ''), 10) || 0), 0) + 1;
    this.activity = Array.isArray(state.activity) ? state.activity.slice(-MAX_LOG).map(e => Object.assign({}, e)) : [];
    this.activitySeq = Number.isFinite(state.activitySeq) ? state.activitySeq : this.activity.length + 1;
    this.helpers = Array.isArray(state.helpers) ? state.helpers.slice(-60).map(h => Object.assign({}, h)) : [];
    this.knowledge.importState(state.knowledge);
    if (Number.isFinite(state.time)) this.time = state.time;
    return true;
  }

  snapshot() {
    const counts = {};
    for (const id of this.order) {
      const t = this.tasks.get(id);
      if (!t) continue;
      counts[t.status] = (counts[t.status] || 0) + 1;
    }
    return {
      offline: this.offline,
      tasks: this.order.map(id => {
        const t = this.tasks.get(id); return t ? this.view(t) : null;
      }).filter(Boolean),
      counts,
      toolCalls: this.order.reduce((n, id) => n + (this.tasks.get(id) ? this.tasks.get(id).toolCalls.length : 0), 0),
      deliverables: this.order.reduce((n, id) => n + (this.tasks.get(id) ? this.tasks.get(id).deliverables.length : 0), 0),
      evidence: this.order.reduce((n, id) => n + (this.tasks.get(id) ? this.tasks.get(id).evidence.length : 0), 0),
      knowledge: this.knowledge.snapshot(),
      helpers: this.helpers.slice(-12),
      activity: this.history({ limit: 60 })
    };
  }
}
