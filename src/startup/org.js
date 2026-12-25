/* =========================================================
   STARTUP WORLD — organisation brain

   One shared company memory, one shared task graph (the existing
   WorkSystem/TaskSystem), independent per-NPC memory, per-NPC system prompts,
   real cross-room task flow and an optional LLM (the existing NVIDIA client and
   same-origin proxy). With no key configured every stage falls back to a
   deterministic local specialist and the UI states that limitation.

   Nothing here is a second task store or a second brain:
   - tasks live in runtime.work.tasks and are exported/imported for refresh;
   - knowledge lives in runtime.work.tasks.knowledge;
   - behaviour stays with NpcBrain; task/consultation activity is shown through
     WorkSystem's real visual activity hooks and the InteractionBus.
   ========================================================= */
import { defaultSharedState, ROLE_ACCESS, STARTUP_WORLD_ROOMS } from './data.js';
import { STARTUP_STAFF, STARTUP_STAFF_MAP, STARTUP_ROOM_ROLES, STARTUP_ROOM_STAFF, startupStaff, startupRoomOf } from './roster.js';
import { LIVE_SCENARIOS, getScenario, withScenarioStages, scenarioTimeline } from './scenarios.js';
import { roomOutputs } from './outputs.js';
import { extractJson } from '../character/work/nvidia.js';
import { customSkills } from '../character/skills.js';
import { attachSpeechTimeline, clearSpeechTimeline } from '../character/face-rig.js';
import {
  applyBlueprintToWorld, sharedStateForBlueprint, defaultBlueprint, readStoredBlueprint, writeStoredBlueprint,
  markBlueprintAttempt, BLUEPRINT_STORAGE_KEY
} from './blueprint.js';

const STORAGE_KEY = 'oneRoom.startup.world.v1';
const VERSION = 2;
const COMPAT_VERSIONS = [1, 2];
const PROJECT_ID = 'petros-labs';
const MAX_EVENTS = 180;
const MAX_CONVERSATIONS = 40;
const MAX_REPORTS = 12;
const MAX_TURNS = 20;
const MAX_FACTS = 30;
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const cap = (s, n) => { s = String(s === undefined || s === null ? '' : s); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const iso = () => new Date().toISOString();

/* Stage descriptors for the six-room product decision flow. */
const STAGES = [
  { key: 'research', role: 'marketing-lead', kind: 'market_research', title: 'Market research & positioning analysis', reviewer: 'project-manager',
    acceptance: ['customer segments and demand signals are grounded in shared data', 'competitive alternatives and a positioning recommendation are stated'], briefDialogue: ['project-manager', 'marketing-lead'] },
  { key: 'spec', role: 'project-manager', kind: 'product_spec', title: 'Product specification', reviewer: 'ceo',
    acceptance: ['problem, target user, MVP scope and out-of-scope items are defined', 'success metrics and dependencies are concrete'], dependsOn: ['research'], briefDialogue: ['project-manager', 'ux-designer'] },
  { key: 'feasibility', role: 'ai-researcher', kind: 'feasibility', title: 'Technical feasibility assessment', reviewer: 'project-manager',
    acceptance: ['technical approach reuses existing components where possible', 'risks and a six-week prototype scope are identified'], dependsOn: ['spec'], briefDialogue: ['project-manager', 'ai-researcher'], peerDialogue: ['ai-researcher', 'software-engineer'] },
  { key: 'development', role: 'software-engineer', kind: 'development_plan', title: 'Development plan & prototype milestones', reviewer: 'project-manager',
    acceptance: ['architecture, milestones and test strategy are specified', 'engineering effort is estimated with its assumptions'], dependsOn: ['feasibility'], briefDialogue: ['ai-researcher', 'software-engineer'] },
  { key: 'finance', role: 'finance-lead', kind: 'finance_plan', title: 'Cost & resource validation', reviewer: 'project-manager',
    acceptance: ['estimated build cost is checked against the $150k new-product envelope', 'monthly run-rate impact and runway impact are stated'], dependsOn: ['spec'], briefDialogue: ['project-manager', 'finance-lead'] },
  { key: 'cs', role: 'customer-success-lead', kind: 'cs_plan', title: 'Pilot customer readiness plan', reviewer: 'project-manager',
    acceptance: ['onboarding plan, support coverage and pilot success measures are stated', 'customer communication and key risks are covered'], dependsOn: ['spec'], briefDialogue: ['project-manager', 'customer-success-lead'] }
];

const ROLE_ALIASES = [
  ['customer success', 'customer-success-lead'], ['success lead', 'customer-success-lead'], ['leila', 'customer-success-lead'], ['leila nouri', 'customer-success-lead'],
  ['marketing', 'marketing-lead'], ['growth', 'marketing-lead'], ['camila', 'marketing-lead'], ['cmo', 'marketing-lead'],
  ['finance', 'finance-lead'], ['cfo', 'finance-lead'], ['omid', 'finance-lead'], ['budget office', 'finance-lead'],
  ['product manager', 'project-manager'], ['product', 'project-manager'], ['daniel', 'project-manager'], ['daniel cho', 'project-manager'], ['pm', 'project-manager'],
  ['elias', 'ux-designer'], ['ux', 'ux-designer'], ['designer', 'ux-designer'], ['design', 'ux-designer'],
  ['yuki', '3d-artist'], ['3d artist', '3d-artist'], ['artist', '3d-artist'],
  ['noor', 'ai-researcher'], ['a i research', 'ai-researcher'], ['ai research', 'ai-researcher'], ['research', 'ai-researcher'],
  ['mateo', 'software-engineer'], ['engineering', 'software-engineer'], ['software engineer', 'software-engineer'], ['software', 'software-engineer'], ['developer', 'software-engineer'],
  ['arman', 'ceo'], ['chief executive', 'ceo'], ['ceo', 'ceo']
];

function mergeShared(defaults, saved) {
  const out = clone(defaults);
  if (!saved || typeof saved !== 'object') return out;
  for (const key of Object.keys(out)) {
    if (!(key in saved)) continue;
    const d = out[key], s = saved[key];
    if (Array.isArray(d)) { if (Array.isArray(s)) out[key] = s.slice(0, 80); }
    else if (d && typeof d === 'object') { if (s && typeof s === 'object' && !Array.isArray(s)) out[key] = Object.assign({}, d, s); }
    else if (typeof s === typeof d) out[key] = s;
  }
  return out;
}

function emptyMemory() { return { facts: [], turns: [], notes: [] }; }
function defaultMemories() { return Object.fromEntries(STARTUP_STAFF.map((s) => [s.id, emptyMemory()])); }

export class StartupOrg {
  constructor(runtime, opts = {}) {
    this.runtime = runtime;
    this.storage = opts.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    this.storageKey = opts.storageKey || STORAGE_KEY;
    this.stepDelayMs = opts.stepDelayMs !== undefined ? opts.stepDelayMs : 420;
    this.listeners = new Set();
    this._emoteTimers = {};
    this._emoteSeq = 0;
    this._wfPromise = null;
    this._speaking = null;
    this.shared = defaultSharedState();
    this.memories = defaultMemories();
    this.conversations = [];
    this.reports = [];
    this.events = [];
    this.workflow = null;
    this.projectId = PROJECT_ID;
    this.counters = { event: 1, conversation: 1, workflow: 1, report: 1 };
    this.ai = { configured: false, checked: false, checking: false, provider: 'aigameria', proxy: false, keySource: 'none', model: null, usedModel: null, error: null, calls: 0, failures: 0, lastSource: 'local', lastLatencyMs: null };
    this.blueprint = null;
    this.blueprintStatus = { loaded: false, checking: false, source: null, savedAt: null, model: null, error: null };
    this._blueprintPromise = null;
    this.onBlueprintApplied = typeof opts.onBlueprintApplied === 'function' ? opts.onBlueprintApplied : null;
    this.loaded = false;
    this.load();
    this.loaded = true;
    const storedBlueprint = readStoredBlueprint(this.storage);
    if (storedBlueprint && storedBlueprint.blueprint) {
      try { this.applyBlueprint(storedBlueprint.blueprint, { source: storedBlueprint.source || 'local-storage', savedAt: storedBlueprint.savedAt }); } catch (e) { /* keep the validated static world */ }
    }
    if (opts.autoDetect !== false) this.initAI().catch(() => null);
  }

  /* ---------------- API-driven startup blueprint ---------------- */
  chiefRole() {
    if (STARTUP_STAFF_MAP.ceo) return 'ceo';
    const p = STARTUP_STAFF.find((x) => /ceo|founder|chief executive|owner/i.test((x.startupTitle || '') + ' ' + (x.profession || ''))) || STARTUP_STAFF[0];
    return p ? p.id : null;
  }
  coordinatorRole() {
    if (STARTUP_STAFF_MAP['project-manager']) return 'project-manager';
    const p = STARTUP_STAFF.find((x) => /product manager|project manager|program manager|operations lead|chief of staff/i.test((x.startupTitle || '') + ' ' + (x.profession || ''))) || STARTUP_STAFF.find((x) => x.id !== this.chiefRole()) || STARTUP_STAFF[0];
    return p ? p.id : null;
  }
  reviewerFor(role) {
    const chief = this.chiefRole(); const pm = this.coordinatorRole();
    if (chief && role !== chief) return chief;
    if (pm && role !== pm) return pm;
    const other = STARTUP_STAFF.find((p) => p.id !== role);
    return other ? other.id : role;
  }
  blueprintSummary() {
    const bp = this.blueprint;
    const st = this.blueprintStatus || {};
    if (!bp) return { loaded: false, checking: !!st.checking, source: st.source || 'static-default', savedAt: null, model: null, error: st.error || null, rooms: STARTUP_WORLD_ROOMS.length, staff: STARTUP_STAFF.length };
    return {
      loaded: true, checking: !!st.checking, source: st.source || (bp.meta && bp.meta.provider) || 'aigameria',
      savedAt: st.savedAt || (bp.meta && bp.meta.generatedAt) || null, model: st.model || (bp.meta && bp.meta.model) || null,
      error: st.error || null, title: (bp.meta && bp.meta.title) || 'Startup Blueprint',
      industry: (bp.meta && bp.meta.industry) || null, summary: (bp.meta && bp.meta.summary) || bp.vision || '',
      company: bp.company ? bp.company.name : null, rooms: bp.rooms ? bp.rooms.length : STARTUP_WORLD_ROOMS.length,
      staff: bp.staff ? bp.staff.length : STARTUP_STAFF.length, workflows: bp.workflows ? bp.workflows.map((w) => ({ id: w.id, title: w.title, stages: w.stages.length })) : [],
      tasks: bp.tasks ? bp.tasks.length : 0, capabilities: bp.capabilities ? { active: (bp.capabilities.active || []).slice(0, 12), future: (bp.capabilities.future || []).slice(0, 12) } : { active: [], future: [] },
      futureRequirements: (bp.futureRequirements || []).slice(0, 8), businessModel: bp.businessModel || {}, businessPlan: bp.businessPlan || {},
      marketing: bp.marketing || {}, sales: bp.sales || {}, finance: bp.finance || {}, operations: bp.operations || {}, product: bp.product || {},
      equipment: bp.equipment || [], processes: bp.processes || []
    };
  }
  seedBlueprintTasks(bp) {
    if (!this.tasks || !bp || !Array.isArray(bp.tasks) || !bp.tasks.length) return 0;
    const chief = this.chiefRole() || (STARTUP_STAFF[0] && STARTUP_STAFF[0].id);
    const existing = new Set();
    for (const id of this.tasks.order) {
      const t = this.tasks.getTask(id);
      if (t && t.context && t.context.blueprintTaskId) existing.add(t.context.blueprintTaskId);
    }
    let created = 0;
    for (const task of bp.tasks) {
      if (!task || !task.title || existing.has(task.id)) continue;
      if (!STARTUP_STAFF_MAP[task.assignee]) continue;
      try {
        const rec = this.tasks.createTask({
          title: task.title, objective: task.objective || task.title,
          acceptance: task.acceptance && task.acceptance.length ? task.acceptance : this._acceptanceFor(task.assignee),
          assignee: null, creator: chief, activity: 'focus',
          context: { world: true, key: 'blueprint', blueprintTaskId: task.id, room: task.room, priority: task.priority }, time: this.time()
        });
        this.tasks.assign(rec.id, task.assignee, chief, this.time());
        existing.add(task.id); created++;
      } catch (e) { /* keep seeding the rest */ }
    }
    if (created) this.logEvent('blueprint.tasks_seeded', { count: created });
    return created;
  }
  applyBlueprint(rawBlueprint, meta = {}) {
    const bp = applyBlueprintToWorld(rawBlueprint);
    this.blueprint = bp;
    this.shared = sharedStateForBlueprint(bp);
    for (const p of STARTUP_STAFF) if (!this.memories[p.id]) this.memories[p.id] = emptyMemory();
    this.blueprintStatus = {
      loaded: true, checking: false, source: meta.source || (bp.meta && bp.meta.provider) || 'aigameria',
      savedAt: meta.savedAt || (bp.meta && bp.meta.generatedAt) || null,
      model: meta.model || (bp.meta && bp.meta.model) || null, error: null
    };
    try { roomOutputs.ensureRooms(bp.rooms || []); } catch (e) { /* room outputs remain available for known rooms */ }
    this.seedBlueprintTasks(bp);
    this.logEvent('blueprint.applied', { rooms: bp.rooms.length, staff: bp.staff.length, workflows: bp.workflows.length, source: this.blueprintStatus.source });
    try { this.save(); } catch (e) { /* noop */ }
    this.emit();
    if (this.onBlueprintApplied) { try { this.onBlueprintApplied(bp, this.blueprintStatus); } catch (e) { /* room callback must not break analysis */ } }
    return bp;
  }
  async _syncBlueprintToServer(blueprint) {
    try {
      await fetch('/api/startup/blueprint', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ blueprint }) });
    } catch (e) { /* preview/server persistence is optional */ }
  }
  async ensureBlueprint(opts = {}) {
    if (this.blueprint && !opts.force && !opts.recheck) {
      return { ok: true, cached: true, source: this.blueprintStatus.source, savedAt: this.blueprintStatus.savedAt, model: this.blueprintStatus.model, blueprint: this.blueprint };
    }
    if (this._blueprintPromise) return this._blueprintPromise;
    this._blueprintPromise = (async () => {
      this.blueprintStatus = Object.assign({}, this.blueprintStatus, { checking: true, error: null });
      this.emit();
      const fallback = (error) => {
        if (!this.blueprint) {
          const def = defaultBlueprint();
          this.blueprint = def;
          this.blueprintStatus = { loaded: true, checking: false, source: def.meta.provider || 'local-default', savedAt: null, model: null, error: error || null };
        } else {
          this.blueprintStatus = Object.assign({}, this.blueprintStatus, { checking: false, error: error || null });
        }
        return { ok: !!this.blueprintStatus.loaded && !error, source: this.blueprintStatus.source, error: error || null, blueprint: this.blueprint };
      };
      try {
        if (!opts.force) {
          const stored = readStoredBlueprint(this.storage);
          if (stored && stored.blueprint) {
            this.applyBlueprint(stored.blueprint, { source: stored.source || 'local-storage', savedAt: stored.savedAt });
            this._syncBlueprintToServer(this.blueprint);
            return { ok: true, cached: true, source: this.blueprintStatus.source, savedAt: this.blueprintStatus.savedAt, model: this.blueprintStatus.model, blueprint: this.blueprint };
          }
          try {
            const r = await fetch('/api/startup/blueprint', { headers: { accept: 'application/json' } });
            if (r.ok) {
              const body = await r.json();
              if (body && body.exists && body.blueprint) {
                this.applyBlueprint(body.blueprint, { source: 'saved', savedAt: body.savedAt, model: body.meta && body.meta.model });
                writeStoredBlueprint(this.blueprint, { source: 'saved', savedAt: body.savedAt, model: body.meta && body.meta.model });
                return { ok: true, cached: true, source: 'saved', savedAt: body.savedAt, model: body.meta && body.meta.model, blueprint: this.blueprint };
              }
            }
          } catch (e) { /* fall through to analysis when the host has no saved file */ }
        }
        const res = await fetch('/api/startup/analyze', {
          method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ force: !!opts.force, previous: opts.force && this.blueprint ? this.blueprint : null })
        });
        let body = null; try { body = await res.json(); } catch (e) { body = null; }
        if (res.ok && body && body.ok && body.blueprint) {
          this.applyBlueprint(body.blueprint, { source: body.source || 'aigameria', savedAt: body.savedAt, model: body.model });
          writeStoredBlueprint(this.blueprint, { source: body.source || 'aigameria', savedAt: body.savedAt, model: body.model });
          markBlueprintAttempt({ ok: true, source: body.source || 'aigameria', model: body.model || null });
          return { ok: true, cached: false, source: body.source || 'aigameria', savedAt: body.savedAt, model: body.model || null, blueprint: this.blueprint };
        }
        const err = body && (body.error || body.code) ? String(body.error || body.code) : ('startup analysis failed (HTTP ' + res.status + ')');
        this.logEvent('blueprint.failed', { error: cap(err, 240), code: body && body.code || null });
        const out = fallback(err);
        this.emit();
        return out;
      } catch (e) {
        const err = String(e && e.message ? e.message : e);
        const out = fallback(err);
        this.emit();
        return out;
      } finally { this._blueprintPromise = null; }
    })();
    return this._blueprintPromise;
  }
  async reanalyzeBlueprint(opts = {}) {
    return this.ensureBlueprint(Object.assign({}, opts, { force: true }));
  }
  blueprintWorkflowStages() {
    const bp = this.blueprint;
    if (!bp || !Array.isArray(bp.workflows)) return null;
    const wf = bp.workflows.find((w) => w && Array.isArray(w.stages) && w.stages.length >= 2);
    if (!wf) return null;
    const stages = wf.stages.filter((s) => s && startupStaff(s.role)).map((s) => ({
      key: s.key, role: s.role, kind: s.kind, title: s.title,
      reviewer: startupStaff(s.reviewer) && s.reviewer !== s.role ? s.reviewer : this.reviewerFor(s.role),
      acceptance: Array.isArray(s.acceptance) && s.acceptance.length ? s.acceptance : this._acceptanceFor(s.role),
      dependsOn: Array.isArray(s.dependsOn) ? s.dependsOn.filter((k) => wf.stages.some((x) => x.key === k)) : [],
      briefDialogue: Array.isArray(s.briefDialogue) && s.briefDialogue.length === 2 ? s.briefDialogue : null,
      peerDialogue: Array.isArray(s.peerDialogue) && s.peerDialogue.length === 2 ? s.peerDialogue : null,
      activity: s.activity || null
    }));
    return stages.length >= 2 ? stages : null;
  }
  blueprintWorkflowTitle() {
    const bp = this.blueprint;
    const wf = bp && Array.isArray(bp.workflows) ? bp.workflows.find((w) => w && Array.isArray(w.stages) && w.stages.length) : null;
    return wf ? wf.title : null;
  }

  /* ---------------- helpers & events ---------------- */
  get work() { return this.runtime && this.runtime.work ? this.runtime.work : null; }
  get tasks() { return this.work ? this.work.tasks : null; }
  time() { return +(this.work && Number.isFinite(this.work.time) ? this.work.time : 0).toFixed(1); }
  on(fn) { if (typeof fn === 'function') this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) { try { fn(this); } catch (e) { /* listener must not break the org */ } } }
  _bump(key) { const n = this.counters[key] || 1; this.counters[key] = n + 1; return n; }
  _push(list, item, max) { list.push(item); while (list.length > max) list.shift(); return item; }

  logEvent(type, data = {}) {
    const ev = Object.assign({ id: 'EV-' + this._bump('event'), type, at: this.time(), iso: iso() }, data);
    this._push(this.events, ev, MAX_EVENTS);
    return ev;
  }

  /* ---------------- persistence ---------------- */
  load() {
    let data = null;
    let rawSaved = null;
    try { rawSaved = this.storage && this.storage.getItem(this.storageKey); if (rawSaved) data = JSON.parse(rawSaved); } catch (e) { data = null; }
    if (!data || typeof data !== 'object' || !COMPAT_VERSIONS.includes(data.version)) return false;
    this.projectId = data.projectId || PROJECT_ID;
    // 08B migration: copy the previous version before any upgrade so a failed
    // migration can be restored untouched.
    if (data.version < VERSION && rawSaved) {
      try { this.storage.setItem(this.storageKey + '.v' + data.version + '.backup', rawSaved); } catch (e) { /* quota: continue without backup copy */ }
      this.migratedFrom = data.version;
    }
    this.shared = mergeShared(defaultSharedState(), data.shared);
    const mems = defaultMemories();
    if (data.memories && typeof data.memories === 'object') {
      for (const role of Object.keys(mems)) {
        const m = data.memories[role];
        if (!m || typeof m !== 'object') continue;
        mems[role] = {
          facts: Array.isArray(m.facts) ? m.facts.filter((f) => f && typeof f.text === 'string').slice(-MAX_FACTS).map((f) => ({ kind: String(f.kind || 'note'), text: cap(f.text, 240), at: f.at || null })) : [],
          turns: Array.isArray(m.turns) ? m.turns.filter((t) => t && (t.who === 'user' || t.who === 'npc') && typeof t.text === 'string').slice(-MAX_TURNS).map((t) => ({ who: t.who, text: cap(t.text, 900), at: t.at || null, source: t.source || null })) : [],
          notes: Array.isArray(m.notes) ? m.notes.slice(-20).map(String) : []
        };
      }
    }
    this.memories = mems;
    this.conversations = Array.isArray(data.conversations) ? data.conversations.slice(-MAX_CONVERSATIONS) : [];
    this.reports = Array.isArray(data.reports) ? data.reports.slice(-MAX_REPORTS) : [];
    this.events = Array.isArray(data.events) ? data.events.slice(-MAX_EVENTS) : [];
    this.counters = Object.assign({ event: 1, conversation: 1, workflow: 1, report: 1 }, data.counters || {});
    this.workflow = data.workflow && typeof data.workflow === 'object' ? data.workflow : null;
    if (this.workflow && this.workflow.status === 'running') { this.workflow.status = 'interrupted'; this.workflow.interruptedAt = iso(); }
    // Restore the shared task graph (the same TaskSystem the room uses).
    if (data.tasksState && this.tasks) {
      try { this.tasks.importState(data.tasksState); } catch (e) { /* corrupt snapshot: keep fresh task graph */ }
    }
    return true;
  }

  save() {
    if (!this.loaded && !this.storage) return false;
    if (!this.storage) return false;
    const write = () => {
      const data = {
        version: VERSION, savedAt: iso(), projectId: this.projectId || PROJECT_ID, shared: this.shared, memories: this.memories,
        conversations: this.conversations.slice(-MAX_CONVERSATIONS), reports: this.reports.slice(-MAX_REPORTS),
        events: this.events.slice(-MAX_EVENTS), workflow: this.workflow, counters: this.counters,
        tasksState: this.tasks ? this.tasks.exportState() : null
      };
      this.storage.setItem(this.storageKey, JSON.stringify(data));
    };
    try { write(); return true; } catch (e) {
      // Storage quota: trim the log once and retry; never throw into the room.
      try { this.events = this.events.slice(-40); this.conversations = this.conversations.slice(-12); write(); return true; } catch (e2) { return false; }
    }
  }

  reset(opts = {}) {
    if (this.work && opts.resetTasks !== false) { try { this.work.reset(); } catch (e) { /* noop */ } }
    this.shared = this.blueprint ? sharedStateForBlueprint(this.blueprint) : defaultSharedState(); this.memories = defaultMemories(); this.conversations = []; this.reports = []; this.events = [];
    this.workflow = null; this.counters = { event: 1, conversation: 1, workflow: 1, report: 1 };
    try { if (this.storage) this.storage.removeItem(this.storageKey); } catch (e) { /* noop */ }
    if (this.blueprint) this.seedBlueprintTasks(this.blueprint);
    this.logEvent('world.reset', {});
    this.save(); this.emit();
    return this.snapshot();
  }

  /* ---------------- backup / restore (08B) ----------------
     Export is a versioned JSON document namespaced by project and containing
     each person's private memory separately from the shared state. Import
     checks the version and project id, copies the current storage before
     replacing it, and rejects a future or foreign backup. */
  exportBackup() {
    const data = {
      kind: 'one-room-startup-backup', version: VERSION, projectId: this.projectId || PROJECT_ID, savedAt: iso(),
      shared: this.shared, memories: this.memories,
      conversations: this.conversations.slice(-MAX_CONVERSATIONS),
      reports: this.reports.slice(-MAX_REPORTS), events: this.events.slice(-MAX_EVENTS),
      workflow: this.workflow, counters: this.counters,
      tasksState: this.tasks ? this.tasks.exportState() : null
    };
    return JSON.stringify(data);
  }

  importBackup(raw, opts = {}) {
    let data = null;
    try { data = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { return { ok: false, error: 'backup is not valid JSON' }; }
    if (!data || typeof data !== 'object' || !COMPAT_VERSIONS.includes(data.version)) {
      return { ok: false, error: 'unsupported backup version: ' + (data && data.version) };
    }
    if (data.projectId && data.projectId !== (this.projectId || PROJECT_ID) && !opts.allowOtherProject) {
      return { ok: false, error: 'backup belongs to project ' + data.projectId + ', expected ' + (this.projectId || PROJECT_ID) };
    }
    try {
      if (this.storage) {
        const current = this.storage.getItem(this.storageKey);
        if (current) this.storage.setItem(this.storageKey + '.pre-import.backup', current);
      }
    } catch (e) { /* storage quota: import still attempted */ }
    try {
      this.shared = mergeShared(defaultSharedState(), data.shared);
      const mems = defaultMemories();
      if (data.memories && typeof data.memories === 'object') {
        for (const role of Object.keys(mems)) {
          const m = data.memories[role];
          if (!m || typeof m !== 'object') continue;
          mems[role] = {
            facts: Array.isArray(m.facts) ? m.facts.filter((f) => f && typeof f.text === 'string').slice(-MAX_FACTS).map((f) => ({ kind: String(f.kind || 'note'), text: cap(f.text, 240), at: f.at || null })) : [],
            turns: Array.isArray(m.turns) ? m.turns.filter((t) => t && (t.who === 'user' || t.who === 'npc') && typeof t.text === 'string').slice(-MAX_TURNS).map((t) => ({ who: t.who, text: cap(t.text, 900), at: t.at || null, source: t.source || null })) : [],
            notes: Array.isArray(m.notes) ? m.notes.slice(-20).map(String) : []
          };
        }
      }
      this.memories = mems;
      this.conversations = Array.isArray(data.conversations) ? data.conversations.slice(-MAX_CONVERSATIONS) : [];
      this.reports = Array.isArray(data.reports) ? data.reports.slice(-MAX_REPORTS) : [];
      this.events = Array.isArray(data.events) ? data.events.slice(-MAX_EVENTS) : [];
      this.counters = Object.assign({ event: 1, conversation: 1, workflow: 1, report: 1 }, data.counters || {});
      this.workflow = data.workflow && typeof data.workflow === 'object' ? data.workflow : null;
      if (data.tasksState && this.tasks) {
        try { this.tasks.importState(data.tasksState); } catch (e) { /* corrupt task snapshot */ }
      }
      this.save(); this.emit();
      return { ok: true, version: data.version, projectId: this.projectId || PROJECT_ID, memories: Object.keys(this.memories).length };
    } catch (e) {
      return { ok: false, error: String(e && e.message ? e.message : e) };
    }
  }

  /* Privacy audit for 08B: one private fact per role is never visible in the
     public report or event log; returns any leaks found. */
  privacyReport() {
    const roles = Object.keys(this.memories);
    const publicText = JSON.stringify({ reports: this.reports, events: this.events });
    const leaks = [];
    for (const role of roles) {
      for (const f of (this.memories[role].facts || [])) {
        if (f.kind === 'private' && publicText.includes(f.text)) leaks.push({ role, fact: f.text });
      }
    }
    return { roles: roles.length, privateFacts: roles.reduce((n, r) => n + (this.memories[r].facts || []).filter((f) => f.kind === 'private').length, 0), leaks, isolated: leaks.length === 0 && roles.length >= Math.min(9, STARTUP_STAFF.length) };
  }

  /* ---------------- AI provider (AIGAMERIA bridge; legacy NVIDIA compatible) ---------------- */
  providerId() { return String(this.ai.provider || 'aigameria').toLowerCase(); }
  providerLabel() { const p = this.providerId(); return p === 'aigameria' ? 'AIGAMERIA' : (p === 'nvidia' ? 'NVIDIA' : p.toUpperCase()); }
  async initAI() {
    if (!this.work) return this.aiStatus();
    if (this.ai.checking) return this.aiStatus();
    this.ai.checking = true;
    try {
      const st = await this.work.connectAi({ retries: 0, timeoutMs: 8000 });
      this.ai.proxy = true; this.ai.checked = true;
      this.ai.provider = st.provider || this.ai.provider || 'aigameria';
      this.ai.configured = !!st.configured; this.ai.keySource = st.keySource || 'none';
      this.ai.model = st.model || st.usedModel || null; this.ai.error = st.lastError || null;
    } catch (e) {
      this.ai.checked = true; this.ai.configured = false; this.ai.error = cap(e && e.message ? e.message : e, 200);
    }
    this.ai.checking = false; this.emit();
    return this.aiStatus();
  }

  async connectAI(apiKey) {
    if (!this.work) return this.aiStatus();
    try {
      const opts = {}; if (apiKey) opts.apiKey = apiKey; opts.retries = 0; opts.timeoutMs = 10000;
      const st = await this.work.connectAi(opts);
      this.ai.provider = st.provider || this.ai.provider || 'aigameria';
      this.ai.checked = true; this.ai.configured = !!st.configured; this.ai.keySource = st.keySource || 'none';
      this.ai.model = st.model || st.usedModel || null; this.ai.error = st.lastError || null;
    } catch (e) { this.ai.error = cap(e && e.message ? e.message : e, 200); this.ai.configured = false; }
    this.emit(); return this.aiStatus();
  }

  aiStatus() {
    const provider = this.providerId();
    return {
      provider, configured: !!this.ai.configured, checked: !!this.ai.checked, checking: !!this.ai.checking,
      keySource: this.ai.keySource, model: this.ai.model, usedModel: this.ai.usedModel, error: this.ai.error,
      calls: this.ai.calls, failures: this.ai.failures, lastSource: this.ai.lastSource, lastLatencyMs: this.ai.lastLatencyMs,
      mode: this.ai.configured ? provider : 'local-fallback',
      label: this.ai.configured ? (this.providerLabel() + ' · ' + (this.ai.model || 'auto model')) : (this.ai.checked ? 'Local deterministic mode — ' + this.providerLabel() + ' API key not configured' : 'Checking AI provider…')
    };
  }

  async llmText({ role, system, prompt, temperature = 0.35, maxTokens = 520 }) {
    if (!this.ai.configured || !this.work) return { ok: false, source: 'local', error: 'not-configured', text: '' };
    this.ai.calls++;
    try {
      // JSON mode keeps reasoning models from leaking their analysis into the
      // reply (the configured fast NVIDIA model is a reasoning model).
      const jsonPrompt = prompt + '\n\nReturn a JSON object with one key "text" holding your actual final answer as a string. Do not echo these instructions or show your reasoning.';
      const res = await this.work.aiClient.chat({
        messages: [{ role: 'system', content: system }, { role: 'user', content: jsonPrompt }],
        temperature, max_tokens: maxTokens, response_format: { type: 'json_object' },
        chat_template_kwargs: { thinking: false }
      }, { timeoutMs: 45000, retries: 1 });
      const raw = String(res && res.content ? res.content : '').trim();
      if (!raw) throw new Error('empty model reply');
      let text = raw;
      const parsed = extractJson(raw);
      if (parsed && typeof parsed === 'object') {
        const picked = parsed.text || parsed.reply || parsed.answer || parsed.content || '';
        if (typeof picked === 'string' && picked.trim()) text = picked.trim();
      }
      // Some NVIDIA reasoning models may still wrap a short preamble around
      // the answer; keep the final answer only and drop explicit think blocks.
      text = text.replace(/^<think>[\s\S]*?<\/think>\s*/i, '').trim();
      const finalHit = text.match(/(?:^|\n)\s*(?:\*\*)?final answer(?:\*\*)?\s*:\s*([\s\S]+)$/i);
      if (finalHit && finalHit[1].trim()) text = finalHit[1].trim();
      const src = this.providerId();
      this.ai.lastSource = src; this.ai.model = res.model || this.ai.model; this.ai.usedModel = res.model || null;
      this.ai.error = null; this.ai.lastLatencyMs = res.latencyMs ?? null;
      return { ok: true, source: src, model: res.model || null, text, usage: res.usage || null };
    } catch (e) {
      this.ai.failures++; this.ai.lastSource = 'local'; this.ai.error = cap((e && e.message) || e, 240); this.emit();
      return { ok: false, source: 'local', error: this.ai.error, text: '' };
    }
  }

  async llmJson({ role, system, prompt, schemaHint, temperature = 0.2, maxTokens = 700 }) {
    if (!this.ai.configured || !this.work) return { ok: false, source: 'local', error: 'not-configured', json: null, text: '' };
    this.ai.calls++;
    try {
      const out = await this.work.aiClient.completeJson({ system, user: prompt, schemaHint, temperature, maxTokens, timeoutMs: 45000, retries: 1, chatTemplateKwargs: { thinking: false } });
      const json = out.json || extractJson(out.raw);
      if (!json || typeof json !== 'object') throw new Error('model did not return JSON');
      const src = this.providerId();
      this.ai.lastSource = src; this.ai.model = out.model || this.ai.model; this.ai.usedModel = out.model || null;
      this.ai.error = null; this.ai.lastLatencyMs = out.latencyMs ?? null;
      return { ok: true, source: src, model: out.model || null, json, text: String(out.raw || '') };
    } catch (e) {
      this.ai.failures++; this.ai.lastSource = 'local'; this.ai.error = cap((e && e.message) || e, 240); this.emit();
      return { ok: false, source: 'local', error: this.ai.error, json: null, text: '' };
    }
  }

  /* ---------------- shared company memory (role-scoped) ---------------- */
  allowedSections(role) { return (ROLE_ACCESS[role] || ['vision', 'mission', 'priorities', 'products', 'documents']).slice(); }
  canRead(role, section) { return this.allowedSections(role).includes(section); }
  contextFor(role) {
    const out = {};
    for (const key of this.allowedSections(role)) { if (key in this.shared) out[key] = clone(this.shared[key]); }
    return out;
  }

  contextTextFor(role) {
    const c = this.contextFor(role); const L = [];
    L.push('Company: ' + JSON.stringify(c.company || this.shared.company));
    if (c.vision) L.push('Vision: ' + c.vision);
    if (c.mission) L.push('Mission: ' + c.mission);
    if (c.businessPlan) L.push('Business plan: ' + JSON.stringify(c.businessPlan));
    if (c.products) L.push('Products: ' + c.products.map((p) => `${p.name} [${p.status}] owner=${p.owner} customers=${p.customers} arr=${p.arr} — ${p.summary}`).join(' | '));
    if (c.customers) L.push('Customers & market demand: ' + JSON.stringify(c.customers));
    if (c.market) L.push('Market: ' + JSON.stringify(c.market));
    if (c.budget) L.push('Budget: ' + JSON.stringify(c.budget));
    if (c.resources) L.push('Resources: ' + JSON.stringify(c.resources));
    if (c.priorities) L.push('Priorities: ' + c.priorities.map((p) => `${p.id} ${p.title} (owner ${p.owner}, ${p.status})`).join(' | '));
    if (c.decisions) L.push('Decisions: ' + c.decisions.map((d) => `${d.id} ${d.title} [${d.status}]`).join(' | '));
    if (c.documents) L.push('Documents: ' + c.documents.map((d) => `${d.id} ${d.title}: ${d.summary}`).join(' | '));
    const bp = this.blueprint;
    if (bp) {
      L.push('Operating model: ' + cap(JSON.stringify({ businessModel: bp.businessModel || {}, executiveStructure: bp.executiveStructure || {}, operations: bp.operations || {}, processes: (bp.processes || []).slice(0, 12) }), 2200));
      if (c.market || c.customers) L.push('Marketing, branding & sales: ' + cap(JSON.stringify({ marketing: bp.marketing || {}, branding: bp.branding || {}, sales: bp.sales || {} }), 1800));
      if (c.budget || c.market) L.push('Finance model: ' + cap(JSON.stringify(bp.finance || {}), 1600));
      if (c.products) L.push('Product & technology: ' + cap(JSON.stringify({ product: bp.product || {}, technology: bp.technology || {} }), 1800));
      L.push('KPIs and risks: ' + cap(JSON.stringify({ kpis: bp.kpis || [], risks: bp.risks || [] }), 1500));
      L.push('AI capabilities & future requirements: ' + cap(JSON.stringify({ capabilities: bp.capabilities || {}, futureRequirements: bp.futureRequirements || [] }), 1200));
      L.push('Rooms and equipment: ' + cap(JSON.stringify((bp.rooms || []).map((r) => ({ id: r.id, name: r.name, purpose: r.tagline, equipment: r.equipment, aiCapabilities: r.aiCapabilities }))), 1400));
    }
    const kb = this.tasks ? this.tasks.knowledge.snapshot().items.slice(-6) : [];
    if (kb.length) L.push('Shared findings: ' + kb.map((k) => `${k.id} ${k.title}: ${k.summary}`).join(' | '));
    return L.join('\n');
  }

  recordDecision({ title, owner = null, status = 'approved', rationale = '' }) {
    owner = owner || this.chiefRole() || 'ceo';
    const d = { id: 'D-' + (this.shared.decisions.length + 1), title: String(title), owner, status, rationale: String(rationale), at: new Date().toISOString().slice(0, 10) };
    this._push(this.shared.decisions, d, 40);
    this.logEvent('decision.recorded', { title: d.title, owner, decisionId: d.id });
    return d;
  }

  recordDocument({ title, owner = null, tags = [], summary = '' }) {
    owner = owner || this.chiefRole() || 'ceo';
    const doc = { id: 'DOC-' + (this.shared.documents.length + 1), title: String(title), owner, tags: tags.slice(0, 6), summary: cap(summary, 800) };
    this._push(this.shared.documents, doc, 60);
    this.logEvent('document.created', { title: doc.title, owner, documentId: doc.id });
    return doc;
  }

  publishKnowledge({ author, title, summary, sources = [], tags = [] }) {
    if (!this.tasks) return null;
    const item = this.tasks.knowledge.publish({ author, title, summary, sources, tags, time: this.time() });
    if (item) this.logEvent('knowledge.published', { knowledgeId: item.id, title: item.title, author });
    return item;
  }

  /* ---------------- per-NPC personal memory ---------------- */
  memoryOf(role) {
    if (!this.memories[role]) this.memories[role] = emptyMemory();
    return this.memories[role];
  }
  rememberFact(role, kind, text) {
    const m = this.memoryOf(role); const t = cap(text, 220).trim().replace(/[.!?;]+$/, ''); if (!t) return null;
    if (m.facts.some((f) => f.kind === kind && f.text.toLowerCase() === t.toLowerCase())) return null;
    const fact = { kind, text: t, at: iso() };
    this._push(m.facts, fact, MAX_FACTS);
    return fact;
  }
  extractFacts(role, text) {
    const found = []; let m; const t = String(text || '');
    m = t.match(/\b(?:my name is|call me|i(?:'m| am) called)\s+([A-Za-z][A-Za-z'-]{1,24})/i);
    if (m && !/^(tired|fine|good|happy|sad|sorry|here|ready|looking|feeling|working|from|not|just|so|very|and|but|because)$/i.test(m[1].toLowerCase())) found.push(this.rememberFact(role, 'name', 'Visitor name: ' + m[1].replace(/[.,!?;]+$/, '')));
    const memoryQuery = /\b(?:(?:do|did|can|could|would|will)\s+you\s+remember|what\s+(?:do\s+you|you)\s+remember|tell\s+me\s+(?:what\s+)?you\s+remember|anything\s+about\s+me)\b/i.test(t);
    m = t.match(/\bremember (?:that )?(.{3,140})/i);
    if (m && !memoryQuery) found.push(this.rememberFact(role, 'note', m[1]));
    m = t.match(/\bI (?:like|love|enjoy|prefer)\s+([^.,!?;]{2,80})/i);
    if (m) found.push(this.rememberFact(role, 'like', 'Visitor likes ' + m[1]));
    m = t.match(/\bI (?:don't like|do not like|hate|dislike)\s+([^.,!?;]{2,80})/i);
    if (m) found.push(this.rememberFact(role, 'dislike', 'Visitor dislikes ' + m[1]));
    return found.filter(Boolean);
  }
  personalMemoryText(role) {
    const m = this.memoryOf(role); const L = [];
    if (m.facts.length) L.push('Private facts you remember: ' + m.facts.slice(-10).map((f) => f.text).join('; '));
    if (m.notes.length) L.push('Private notes: ' + m.notes.slice(-5).join('; '));
    const recent = m.turns.slice(-6).map((t) => (t.who === 'user' ? 'Visitor: ' : 'You: ') + t.text).join('\n');
    if (recent) L.push('Recent conversation:\n' + recent);
    return L.join('\n');
  }
  chatHistory(role) { return this.memoryOf(role).turns.map((t) => ({ who: t.who, text: t.text, at: t.at, source: t.source || null })); }

  systemPromptFor(role, kind = 'chat') {
    const p = startupStaff(role); const company = (this.shared && this.shared.company && this.shared.company.name) || 'the company';
    if (!p) return 'You are a specialist at ' + company + '.';
    const rules = [
      'You are ' + p.name + ', ' + p.title + ' at ' + ((this.shared && this.shared.company && this.shared.company.name) || 'the company') + ', working from the ' + (STARTUP_WORLD_ROOMS.find((r) => r.id === p.startupRoom) || {}).name + '.',
      'Voice: ' + (p.voice && p.voice.style ? p.voice.style : 'clear and direct') + '.',
      p.systemPrompt || '',
      (customSkills(p.id).length ? 'Skills the visitor added to your profile (use them when relevant): ' + customSkills(p.id).join(', ') + '.' : ''),
      'Only use the shared organisation context and your private memory; never invent metrics, customers, decisions or results. If something is unknown, name the assumption or ask the right colleague.',
      'Do not show your reasoning, thinking steps or analysis; return only the final answer.',
      kind === 'chat' ? 'Reply in the visitor’s language when practical. Chat replies: at most 3 sentences, no markdown headings.' : 'Deliver a concrete, decision-ready analysis with short labelled lines; keep it under 220 words. Include assumptions and recommendations.'
    ];
    return rules.filter(Boolean).join('\n');
  }

  /* ---------------- local specialist fallback ---------------- */
  _localWebsiteStage(role, kind, idea = {}, prior = '') {
    const title = cap(idea.title || 'PetCare Hub website', 110);
    const brief = cap(idea.brief || title, 320);
    const s = this.shared; const b = s.budget || {}; const cust = s.customers || {}; const market = s.market || {};
    const budgetLine = 'monthly burn ' + (b.monthlyBurn ? '$' + Number(b.monthlyBurn).toLocaleString('en-US') : 'see shared budget') + ', runway ' + (b.runwayMonths || 24) + ' months, new-product envelope ' + (b.newProductEnvelope ? '$' + Number(b.newProductEnvelope).toLocaleString('en-US') : '$150,000');
    const segments = 'urban pet owners 25–45 who book care on mobile, plus independent vets, groomers and pet sitters who need a trusted booking channel';
    switch (kind) {
      case 'market_research':
        return [
          'MARKET RESEARCH — ' + title,
          'Idea: ' + brief,
          'Segments: ' + segments + '. Existing Petros customers (' + (cust.segments || []).slice(0, 2).join('; ') + ') are adjacent, not the first target.',
          'Demand signals to validate (planning assumptions, not measured): pet owners prioritise verified providers, transparent prices and fast mobile booking; providers want predictable bookings without another heavy dashboard. Validate with 12 owner interviews and 6 provider interviews before build.',
          'Competitive alternatives: ' + ((market.competitors || []).slice(0, 4).join(', ') || 'local directories, social groups and clinic reception desks') + '; direct pet-care booking sites are fragmented by city, so local trust and supply density are the wedge.',
          'Positioning: “Trusted neighbourhood pet care, booked in under two minutes.” Lead with verified providers, real reviews and a simple booking promise rather than another listings directory.',
          'Launch channels: local SEO for “vet / groomer / pet sitter near me”, partnerships with 8–12 clinics and groomers, neighbourhood pet-owner communities, and referral credits after a completed booking.',
          'Risks to test: ' + (idea.risks || []).join('; ') + '; validate provider supply density and willingness to pay a booking fee before spending on acquisition.'
        ].join('\n');
      case 'design_review':
        return [
          'WEBSITE UX & JOURNEY DESIGN — ' + title,
          'Primary journey: open on mobile → choose service (vet, groomer, sitter) → see verified providers near the postcode with price and next availability → open a provider profile with trust signals → pick a slot → confirm booking and receive reminder. Secondary journey: pet health record and booking history.',
          'Homepage structure: clear promise + service search bar above the fold, trust strip (verified providers, reviews, secure booking), three service cards, how it works in three steps, provider sign-up call to action and FAQ.',
          'Biggest usability risks: too many form fields before availability; unclear verification or cancellation policy; provider cards that look like ads. Reduce booking to three steps, show price and cancellation terms before confirmation and keep verification badges visible.',
          'Accessibility and mobile criteria: WCAG 2.2 AA contrast and focus states, 44 px touch targets, works at 393 px width, first meaningful booking action reachable in under 30 seconds, no carousel-only content.',
          'Measurement: booking funnel events (search → profile → slot → confirmation), drop-off per step, time-to-first-booking and mobile Core Web Vitals targets (LCP under 2.5 s on 4G).',
          'Design dependency from market research: ' + (prior ? cap(prior.replace(/\s+/g, ' '), 240) : 'requested from Growth')
        ].join('\n');
      case 'brand_review':
        return [
          'BRAND, VISUAL IDENTITY & ASSET PLAN — ' + title,
          'Brand fit: “PetCare Hub” should feel warm, local and trustworthy while staying inside the ONE ROOM Petros palette (brass, walnut, glass) with a soft teal accent for care and a clear verification mark.',
          'Visual direction: real photography of pets and providers over generic stock illustrations; friendly rounded wordmark; one simple paw-plus-calendar mark; strong verification badge system; no heavy 3D hero that slows mobile load.',
          'Asset list and cost (planning estimate): logo and icon set $2.5k, 12 licensed/commissioned photo assets $3.5k, design tokens and component theming $1.5k; total about $7.5k, reusable across web and future mobile.',
          'Web asset budget: SVG icons, responsive WebP/AVIF images under 180 KB each, system-friendly fonts, total landing weight under 1.2 MB; reuse the existing Petros component tokens and room visual language.',
          'Brand risks: looking like a generic classifieds site or making medical claims; keep “trusted, verified, local” visible and avoid rainbow colour density. Keep the name and promise consistent across SEO, booking emails and provider onboarding.',
          'Design dependency: ' + (prior ? cap(prior.replace(/\s+/g, ' '), 220) : 'built on the UX journey from the design review')
        ].join('\n');
      case 'product_spec':
        return [
          'PRODUCT SPEC — ' + title,
          'Problem: ' + brief + ' Pet owners face fragmented local search, unclear prices and unreliable availability; providers lack a simple trusted booking channel.',
          'Target user: ' + segments + '. Primary persona: a mobile-first pet owner who needs care this week; secondary persona: a small clinic or groomer who wants bookings without managing another calendar tool.',
          'Value proposition: one trustworthy local website where owners compare verified pet-care providers, see real prices and availability, and book in under two minutes.',
          'MVP must-haves: (1) postcode + service search; (2) verified provider profiles with services, prices, reviews and next availability; (3) booking request or slot reservation with confirmation and reminder; (4) provider onboarding and verification queue; (5) basic admin view for bookings and provider status.',
          'Out of scope for the first release: in-app chat, insurance, tele-vet video, native apps, multi-city expansion, subscription plans and a full pet medical record; keep a simple pet-profile section as a phase-two hook.',
          'Success metrics: 20 verified providers in the launch city, 40 completed bookings in the first four weeks, booking completion above 55% once a slot is viewed, mobile LCP under 2.5 s and zero double-bookings.',
          'Dependencies and prior evidence: market research, UX journey and brand plan are attached; R&D must confirm booking/calendar integration, Finance must approve the envelope and Customer Success must own provider onboarding.'
        ].join('\n');
      case 'feasibility':
        return [
          'TECHNICAL FEASIBILITY — ' + title,
          'Approach: build PetCare Hub as a public responsive website with a server-side booking API: provider directory, availability calendar, booking/reservation state machine, email/SMS reminders and a verification/admin queue. Prefer extending the existing Petros web stack and shared design tokens over a new platform.',
          'Reuse: existing Petros component library, task/notification primitives, static-web/API deployment pipeline, authentication for providers and the shared analytics pattern; no custom ML model is required for the MVP. Use a mainstream payment provider only for optional deposits in phase two.',
          'Prototype scope (planning estimate): two-week feasibility spike to validate calendar sync, booking concurrency and provider verification flow; four weeks to build and harden search, profiles, booking and admin.',
          'Main technical risks: double-booking across provider calendars, personal/health data privacy, payment/cancellation edge cases and provider onboarding friction. Mitigate with idempotent booking locks, a minimal data-retention policy, explicit cancellation rules and a CSV/calendar import first.',
          'Evaluation: replay search → profile → slot → confirmation on mobile; simulate two users booking the same slot; verify accessibility and Web Vitals; check that every booking state is auditable and every provider has a verification record.',
          'Effort estimate: 2 research/feasibility weeks + 4 engineering weeks, subject to the development plan and Finance envelope.'
        ].join('\n');
      case 'development_plan':
        return [
          'DEVELOPMENT PLAN — ' + title,
          'Architecture: responsive web front end served by the existing static/API deployment; booking API with Postgres-style relational storage for providers, services, availability slots, bookings and verification records; background reminders; admin queue for provider verification.',
          'Milestones: week 1 search + provider directory; week 2 verification + provider onboarding; week 3 availability and booking flow; week 4 reminders, admin dashboard and analytics; week 5 accessibility, security and load hardening; week 6 design-partner pilot readiness.',
          'Test strategy: mobile end-to-end booking with two concurrent users on the same slot; provider verification and suspension checks; cancellation/refund path; WCAG checks; booking API contract tests; Playwright flow for search to confirmation; staging data seeded with fictional providers and pets.',
          'Reused components: Petros design tokens, existing API proxy/deployment pipeline, shared analytics and notification helpers. New code is limited to the PetCare Hub directory, booking state machine and provider verification queue.',
          'Effort: 5 engineering weeks after the two-week feasibility spike, inside the six-week launch window. Mitigation for the calendar risk: launch with booking requests + provider confirmation first if calendar sync slips.',
          'Definition of done: every booking state has an audit trail, double-booking test passes, mobile Lighthouse performance above 90 and provider onboarding completes in under 10 minutes.'
        ].join('\n');
      case 'finance_plan':
        return [
          'COST & RESOURCE PLAN — ' + title,
          'Known guardrails: ' + budgetLine + '.',
          'Estimated discovery and build cost (planning estimate): $48,000 one-time — 5 engineering weeks and 1 design/brand cycle from existing headcount, $9,000 for provider verification/legal review, photography and launch marketing, and $4,000 contingency. No new hires are assumed.',
          'Monthly run-rate impact (planning estimate): +$2,600/month for hosting, reminders, payment fees during the pilot and analytics; cloud credits absorb part of it. Runway impact is about 0.1 months, leaving runway above 23 months.',
          'Envelope check: $48,000 is 32% of the $150,000 new-product envelope. Stage-gate the rest: release up to $55,000 for the pilot only after technical feasibility and 12 confirmed provider commitments.',
          'Unit economics to watch: provider acquisition cost, booking fee or subscription willingness, cancellation/no-show cost and support minutes per booking. Recommend no paid acquisition until 40 completed bookings prove retention.',
          'Recommendation: GO within the envelope, capped at $55,000 until the week-three gate and pilot success criteria are met; Finance reviews monthly run-rate at each close.'
        ].join('\n');
      case 'cs_plan':
        return [
          'CUSTOMER & PROVIDER READINESS — ' + title,
          'Pilot cohort: 4 design-partner pet-care providers (one vet clinic, two groomers, one sitter) and up to 40 pet owners recruited from their client lists and neighbourhood communities.',
          'Provider onboarding plan (3 days): day 1 verify business details and insurance or licence document; day 2 import services, prices and availability via CSV/calendar; day 3 review profile, cancellation policy and go live with a test booking.',
          'Pet-owner support: FAQ and booking confirmation email with provider contact, a simple reschedule/cancel link, and a support inbox with first response under two business hours during the pilot; escalation path for safety or payment complaints.',
          'Pilot success measures: 20 verified providers in the launch city, 40 completed bookings in four weeks, booking completion above 55%, CSAT at or above 4.6/5, no unresolved trust or safety complaints and at least 3 repeat bookings per provider.',
          'Communication: weekly 20-minute provider office hours, a shared decision log, and a same-day note when a booking fails or a policy changes. Pet health data stays minimal: only what the provider needs for the appointment.',
          'Key risks: provider no-shows and cancellations, low supply density in the first postcode, unclear pricing expectations and trust incidents. Mitigate with a named provider success owner, a manual backup queue in week one and a visible verification badge.'
        ].join('\n');
      default:
        return 'WEBSITE ANALYSIS — ' + title + '\nBrief: ' + brief + '\nHandled by ' + ((startupStaff(role) || {}).name || role) + ' using the shared organisation context.';
    }
  }

  localStage(role, kind, idea = {}, prior = '') {
    if (idea && (idea.domain === 'website' || idea.scenarioId === 'petcare-website')) return this._localWebsiteStage(role, kind, idea, prior);
    const title = cap(idea.title || 'the new product bet', 110);
    const brief = cap(idea.brief || idea.title || 'validate a new product with all six rooms', 300);
    const s = this.shared;
    const bp = s.businessPlan || {}, b = s.budget || {}, res = s.resources || {}, cust = s.customers || {}, market = s.market || {};
    switch (kind) {
      case 'market_research':
        return [
          'MARKET RESEARCH — ' + title,
          'Segments: ' + (cust.segments || []).join('; ') + '.',
          'Demand signals: ' + (cust.pipeline ? `${cust.pipeline.trials} active trials, ${cust.pipeline.paidPilots} paid pilots, win rate ${Math.round((cust.pipeline.winRate || 0) * 100)}%, NPS ${cust.pipeline.nps}` : 'see shared pipeline') + '; top customer requests: ' + (cust.topRequests || []).join('; ') + '.',
          'Competitive alternatives: ' + (market.competitors || []).join(', ') + '. Differentiation: ' + (market.differentiation || '').trim(),
          'Positioning for this idea: lead with the shared organisation memory, auditable decisions and a short path to a first verified task, not another standalone workspace.',
          'Recommended launch channels: design-partner referrals (' + (cust.designPartners || []).join(', ') + '), founder-led paid pilots and the existing Petros Desk customer base.',
          'Risks to test: ' + (market.risks || []).join('; ') + '; validate willingness to pay with four design partners before a broad campaign.'
        ].join('\n');
      case 'product_spec':
        return [
          'PRODUCT SPEC — ' + title,
          'Problem: ' + brief + ' Teams lack one trusted place where company knowledge becomes assigned, evidenced work.',
          'Target user: ' + ((cust.segments || [])[0] || 'Series A SaaS teams') + ' — product, operations and customer-facing leads.',
          'Value proposition: turn a validated market need into one guided workflow inside the shared company brain, with clear ownership and visible progress.',
          'MVP must-haves: (1) one guided ' + title.replace(/^product decision:\s*/i, '') + ' workflow; (2) shared task board with owner, status and evidence; (3) specialist chat with role-scoped company knowledge; (4) decision-ready export for the CEO.',
          'Out of scope for the first six weeks: billing changes, custom model training, marketplace integrations and mobile-native clients.',
          'Success metrics: four design partners complete onboarding; each team closes at least three real tasks per week through the shared workflow; zero unverified completion claims; CEO can trace every decision to evidence.',
          'Dependencies: market analysis (marketing), technical feasibility (R&D), cost envelope (finance), pilot readiness (customer success); input from market research: ' + (prior ? cap(prior.replace(/\s+/g, ' '), 220) : 'requested from Growth') + '.'
        ].join('\n');
      case 'feasibility':
        return [
          'TECHNICAL FEASIBILITY — ' + title,
          'Approach: reuse the existing Petros shared brain (role-scoped company context), the WorkSystem TaskSystem for assignments/reviews/evidence and the established specialist UI. Build the new workflow as a configuration plus one new stage adapter rather than a new platform.',
          'Reuse: task graph, knowledge base, NvidiaClient/provider abstraction with local fallback, ONE ROOM room-switching HUD; no new database or model is required for the pilot.',
          'Prototype scope (planning estimate): two-week feasibility spike with the six-room workflow, one shared task board and role-scoped chat; four weeks to harden permissions, persistence and regression tests before a design-partner pilot.',
          'Main technical risks: stale shared context between rooms; model cost and latency when the NVIDIA key is unavailable; approval and review bypasses in new roles. Mitigate with role-scoped context snapshots, deterministic fallbacks and task completion gates.',
          'Evaluation: replay a complete product decision and verify every completed task has deliverables, evidence and a reviewer different from the assignee; measure task success and decision trace completeness.',
          'Effort estimate: 2 research/feasibility weeks + 4 engineering weeks, subject to the development plan.'
        ].join('\n');
      case 'development_plan':
        return [
          'DEVELOPMENT PLAN — ' + title,
          'Architecture: keep the organisation brain as one shared module; UI and voice are adapters over it. Tasks persist by exporting/importing the existing TaskSystem; per-NPC memory is stored separately and merged at load.',
          'Milestones: (1) shared world and role-scoped context; (2) workflow runner with real task transfers, reviews and CEO close; (3) chat/voice and in-room progress surface; (4) persistence, regression suite and performance checks on iPhone and desktop.',
          'Test strategy: unit-level role-scoped access and persistence checks; end-to-end browser runs for all six rooms, a cross-room task transfer, an NPC-to-NPC exchange, a refresh-and-reload check and a regression sweep of the four original identities.',
          'Reused components: ' + (this.tasks ? this.tasks.order.length : 0) + ' shared tasks already recorded; one WorkSystem, one InteractionBus, one NvidiaClient. New code is limited to the StartupOrg layer and its UI overlay.',
          'Effort: 5 engineering weeks for a hardened pilot, inside the six-week window; incremental cloud cost is covered by the existing $6.5k monthly cloud credits, leaving roughly $650/month if extra inference capacity is needed. This is a planning estimate, not a vendor quote.'
        ].join('\n');
      case 'finance_plan':
        return [
          'COST & RESOURCE PLAN — ' + title,
          'Known guardrails: monthly burn ' + (b.monthlyBurn ? '$' + Number(b.monthlyBurn).toLocaleString('en-US') : 'see shared budget') + ', runway ' + (b.runwayMonths || bp.runwayMonths || 24) + ' months, new-product envelope ' + (b.newProductEnvelope ? '$' + Number(b.newProductEnvelope).toLocaleString('en-US') : '$150,000') + '.',
          'Estimated discovery cost (planning estimate): $42,000 one-time — about 4 engineering weeks plus 2 feasibility weeks from existing headcount, with $6,000 for design-partner onboarding and evaluation support. No new hires are assumed.',
          'Monthly run-rate impact (planning estimate): +$3,800/month while the pilot runs, mainly inference and support tooling; cloud credits absorb part of the inference cost. Runway impact is about 0.1–0.2 months, leaving runway above 23 months.',
          'Envelope check: $42,000 is 28% of the $150,000 new-product envelope. Stage-gate the remaining $108,000: release up to $60,000 for the pilot only after the technical feasibility gate and four confirmed design partners.',
          'Recommendation: GO within the envelope, capped at $60,000 until pilot success criteria are met; finance reviews monthly run-rate at each close.'
        ].join('\n');
      case 'cs_plan':
        return [
          'CUSTOMER READINESS — ' + title,
          'Pilot cohort: four design partners from ' + (cust.designPartners || []).join(', ') + ', plus up to three Petros Desk customers from the paid pilot pool (' + ((cust.pipeline || {}).paidPilots || 12) + ' currently).',
          'Onboarding plan: reuse the five-day playbook — import company knowledge on day 1, invite the core team on day 2, configure one product-decision workflow on day 3, run a live task on day 4 and review outcomes with the CEO on day 5.',
          'Support coverage: one Customer Success lead owns the pilot, backed by a shared escalation queue and weekly office hours; first response target stays under two minutes for paid pilots and under one business day for design partners.',
          'Pilot success measures: each team completes at least three real tasks per week through the shared workflow, every completed task carries evidence and an independent review, CSAT at or above 4.6/5, and a documented go/no-go review in week six.',
          'Customer communication: weekly 20-minute office hours, a shared decision log the customer can read, and a same-day note whenever a task is blocked or an assumption changes.',
          'Key risks: onboarding load on a small success team; expectation gaps about autonomous decisions; stale knowledge if a customer stops updating shared documents. Mitigate with a named owner per pilot, a daily queue review and a knowledge freshness check at week three.'
        ].join('\n');
      case 'design_review':
        return [
          'DESIGN REVIEW — ' + title,
          'Primary journey: the team opens one room-like workspace, sees the company priorities and current tasks, talks to the right specialist and watches the work move from assigned to verified without hunting across tools.',
          'Biggest usability risks: too many panels competing for attention; unclear ownership of a task; a failed AI call looking like a silent failure. Keep one progress surface, show owner and state on every task, and state the provider mode (`local fallback` vs `NVIDIA`) plainly.',
          'Design criteria: a first-time user can start a product decision in under 30 seconds; every task shows status, owner and evidence; the same interaction works at 393px phone width and on desktop; text remains readable on glass panels without low-contrast accents.',
          'Recommendation: ship the single Startup HQ surface with progressive disclosure — overview first, then team, work and chat — and keep the room itself visible behind it.'
        ].join('\n');
      case 'brand_review':
        return [
          'BRAND REVIEW — ' + title,
          'Brand fit: keep the warm brass, walnut and glass ONE ROOM language; the new surface should feel like an extension of the building, not a separate dashboard. Use one accent per room and avoid rainbow density.',
          'Visual asset cost: reuse the existing procedural UI and three.js assets; no new heavy 3D assets are required for the pilot. Any new icon set stays vector and small.',
          'Risk: the product can start to look like six disconnected demos. Keep the "one company, six rooms, one shared brain" line visible in every room.'
        ].join('\n');
      default:
        return 'ANALYSIS — ' + title + '\nBrief: ' + brief + '\nObservation: this stage is handled by ' + (startupStaff(role) || {}).name + ' using the shared organisation context.';
    }
  }

  localReply(role, text) {
    const p = startupStaff(role); const low = String(text || '').toLowerCase(); const mem = this.memoryOf(role);
    const first = p.name.split(' ')[0];
    if (/\b(what do you remember|remember about me|my memory)\b/i.test(low)) {
      if (!mem.facts.length) return `I keep my own memory, ${first === 'Arman' ? 'and' : 'so'} this is the first thing you have told me. Share a name or a preference and only I will remember it in the Startup World.`;
      return 'From our conversations I remember: ' + mem.facts.slice(-5).map((f) => f.text.replace(/^Visitor /, '')).join('; ') + '.';
    }
    if (/^(hi|hello|hey|good morning|good afternoon|good evening)\b/i.test(low) && !/\b(remember|my name|i prefer|i like|i love)\b/i.test(low)) {
      return `Hello — I'm ${p.name}, ${p.startupTitle} in the ${(STARTUP_WORLD_ROOMS.find((r) => r.id === p.startupRoom) || {}).name}. ${this._roleLine(role)}`;
    }
    if (/\b(remember (?:that )?.+|my name is|i prefer|i like|i love|i enjoy)\b/i.test(low) && !/\?\s*$/.test(low.trim())) {
      const last = mem.facts[mem.facts.length - 1];
      return `Noted — I'll keep that in my private memory${last ? ': ' + last.text.replace(/^Visitor /, '') : ''}. It stays with me; shared company facts remain separate.`;
    }
    if (/\b(who are you|what do you do|your role|introduce yourself|about you)\b/i.test(low)) {
      return `I'm ${p.name}, ${p.startupTitle}. I focus on ${p.expertise.slice(0, 3).join(', ')}, and my current goal is ${p.goals[0]}. ${this._roleLine(role)}`;
    }
    if (/\b(report|status|how is the company|company overview|what is happening|progress)\b/i.test(low)) {
      if (role === this.chiefRole()) return this._localCompanyReportText();
      const task = this._currentTaskFor(role);
      const chiefP = startupStaff(this.chiefRole());
      return `${p.name} — ${p.startupTitle}: ${task ? `currently ${task.status} on “${task.title}”` : 'no open task right now'}. ${this._roleSummary(role)} For a whole-company view, ask ${chiefP ? chiefP.name : 'the CEO'}.`;
    }
    if (/\b(vision|mission|strategy|strategy office)\b/i.test(low)) {
      if (this.canRead(role, 'vision')) return `Our vision: ${this.shared.vision} Mission: ${this.shared.mission} ${p.startupTitle === 'Chief Executive Officer' ? 'My current priority: ' + (this.shared.priorities[0] || {}).title + '.' : 'In my room that means ' + p.goals[0] + '.'}`;
      return `Vision: ${this.shared.vision} My part is ${p.goals[0]}.`;
    }
    if (/\b(priority|priorities|focus|plan)\b/i.test(low)) {
      if (this.canRead(role, 'priorities')) return 'Current company priorities: ' + this.shared.priorities.slice(0, 3).map((x) => `${x.title} (${x.owner})`).join('; ') + '.';
      return `I don't have the full priority list in my slice; my own focus is ${p.goals[0]}.`;
    }
    if (/\b(budget|runway|cost|burn|finance|money)\b/i.test(low)) {
      if (this.canRead(role, 'budget')) { const b = this.shared.budget; return `Monthly burn is $${Number(b.monthlyBurn).toLocaleString('en-US')} with ${b.runwayMonths} months of runway. The new-product envelope is $${Number(b.newProductEnvelope).toLocaleString('en-US')}; ${role === 'finance-lead' ? 'I would keep any discovery spend under $60k until the feasibility gate.' : 'Finance owns the envelope.'}`; }
      return `Budget details sit with Omid in the Finance Office; I can tell you about ${p.expertise.slice(0, 2).join(' and ')}.`;
    }
    if (/\b(customer|market|segment|competitor|positioning|growth|channel)\b/i.test(low)) {
      if (this.canRead(role, 'customers') && this.canRead(role, 'market')) return `We focus on ${this.shared.customers.segments.join('; ')}. Our differentiation is ${this.shared.market.differentiation} Top customer requests: ${this.shared.customers.topRequests.join('; ')}.`;
      if (this.canRead(role, 'customers')) return `Customer segments: ${this.shared.customers.segments.join('; ')}. Top requests: ${this.shared.customers.topRequests.join('; ')}.`;
      return `Customer details are owned by Leila; in my role I focus on ${p.expertise[0]}.`;
    }
    if (/\b(product|atlas|desk|pulse|spec|mvp)\b/i.test(low)) {
      if (this.canRead(role, 'products')) return 'Products: ' + this.shared.products.map((x) => `${x.name} (${x.status}, ${x.customers} customers)`).join('; ') + '. Atlas Copilot is the current beta bet owned by Daniel.';
      return `Product details are outside my slice; ask Daniel or the CEO.`;
    }
    const task = this._currentTaskFor(role);
    if (/\b(task|working on|doing|busy|current)\b/i.test(low)) {
      return task ? `I'm ${task.status} on “${task.title}”, task ${task.id}. ${this._roleLine(role)}` : `I have no open task right now — ${this._roleLine(role)}`;
    }
    return `${this._roleLine(role)} Ask me about ${p.expertise.slice(0, 2).join(' or ')}, or give me a task and I will log it in our shared task system.`;
  }

  _roleLine(role) {
    const p = startupStaff(role); const task = this._currentTaskFor(role);
    if (task) return `Current shared task: “${task.title}” (${task.status}).`;
    switch (role) {
      case 'ceo': return `Company status: ${this.tasks ? this.tasks.order.filter((id) => this.tasks.getTask(id).status === 'completed').length : 0} completed tasks; top priority is ${(this.shared.priorities[0] || {}).title}.`;
      case 'project-manager': return 'I turn CEO briefs into product specs and coordinate Growth, R&D, Finance and Customer Success.';
      case 'marketing-lead': return 'I own market research, positioning and launch channels for our product bets.';
      case 'finance-lead': return `I protect the ${this.shared.budget.runwayMonths}-month runway and the $${Number(this.shared.budget.newProductEnvelope).toLocaleString('en-US')} new-product envelope.`;
      case 'customer-success-lead': return `I represent our ${this.shared.customers.pipeline.paidPilots} paid pilots and four design partners in every decision.`;
      case 'ai-researcher': return 'I test what the benchmarks miss and turn the findings into a feasible prototype scope.';
      case 'software-engineer': return 'I turn validated ideas into shippable architecture and honest estimates.';
      case 'ux-designer': return 'I keep the first journey short, clear and accessible for the person using the product.';
      case '3d-artist': return 'I keep every new product visually coherent with the Petros brand without heavy assets.';
      default: return '';
    }
  }
  _roleSummary(role) {
    const p = startupStaff(role);
    if (p && Array.isArray(p.responsibilities) && p.responsibilities.length) return 'I focus on ' + p.responsibilities.slice(0, 2).join(' and ') + '.';
    const map = { ceo: 'I watch priorities, runway and approvals.', 'project-manager': 'I coordinate the product decision tasks.', 'marketing-lead': 'I own market analysis and launch positioning.', 'finance-lead': 'I own cost validation and the budget envelope.', 'customer-success-lead': 'I own pilot onboarding and customer readiness.', 'ai-researcher': 'I own technical feasibility.', 'software-engineer': 'I own the development plan.', 'ux-designer': 'I own user journeys and design criteria.', '3d-artist': 'I own brand coherence.' };
    return map[role] || '';
  }

  /* ---------------- live room helpers ---------------- */
  liveChar(role) {
    if (!this.runtime || !this.runtime.list) return null;
    return this.runtime.list.find((c) => !c.isPlayer && c.profile && c.profile.id === role) || null;
  }
  liveStaff() {
    if (!this.runtime || !this.runtime.list) return [];
    return this.runtime.list.filter((c) => !c.isPlayer && c.profile && STARTUP_STAFF_MAP[c.profile.id]).map((c) => ({ role: c.profile.id, name: c.profile.name, id: c.id, state: c.sm ? c.sm.currentName : null, anim: c.anim ? c.anim.current : null, x: +c.x.toFixed(2), z: +c.z.toFixed(2) }));
  }
  _currentTaskFor(role) {
    if (!this.tasks) return null;
    for (let i = this.tasks.order.length - 1; i >= 0; i--) {
      const t = this.tasks.getTask(this.tasks.order[i]);
      if (t && (t.assignee === role || t.claimedBy === role) && !['completed', 'cancelled'].includes(t.status)) return t;
    }
    return null;
  }
  _emote(role, activity, label, ms = 5000) {
    const ws = this.work; if (!ws) return;
    const prev = ws.active.get(role) || null;
    ws._setActive(role, { taskId: prev ? prev.taskId : null, step: prev ? prev.step : 'startup-world', activity, label });
    const seq = ++this._emoteSeq;
    if (this._emoteTimers[role]) clearTimeout(this._emoteTimers[role]);
    this._emoteTimers[role] = setTimeout(() => {
      if (seq !== this._emoteSeq) { /* newer emote owns the slot */ }
      const cur = ws.active.get(role);
      if (cur && cur.label === label) { if (prev) ws.active.set(role, prev); else ws.active.delete(role); }
    }, Math.max(1200, ms));
  }
  _beginTask(role, taskId, kind, label) {
    if (!this.work) return null;
    const prev = this.work.active.get(role) || null;
    const activity = kind === 'market_research' || kind === 'feasibility' ? 'research' : kind === 'cs_plan' ? 'collaborating' : kind === 'development_plan' ? 'coding' : 'reporting';
    this.work._setActive(role, { taskId, step: kind, activity, label });
    return prev;
  }
  _endTask(role, prev, taskId) {
    if (!this.work) return;
    const cur = this.work.active.get(role);
    if (cur && cur.taskId === taskId) { if (prev) this.work.active.set(role, prev); else this.work.active.delete(role); }
  }

  async _delay(ms) { if (ms > 0) await new Promise((r) => setTimeout(r, ms)); }

  /* ---------------- dialogues (real generated exchange + interaction event) ---------------- */
  async dialogue(roleA, roleB, topic, opts = {}) {
    const a = startupStaff(roleA), b = startupStaff(roleB);
    if (!a || !b || roleA === roleB) return null;
    const task = opts.taskId && this.tasks ? this.tasks.getTask(opts.taskId) : null;
    let lines = null, source = 'local', model = null;
    const system = [
      'You write a short, realistic professional exchange between two colleagues in the startup.',
      'A = ' + a.name + ', ' + a.startupTitle + ' (' + a.startupRoom + '). ' + (a.systemPrompt || ''),
      'B = ' + b.name + ', ' + b.startupTitle + ' (' + b.startupRoom + '). ' + (b.systemPrompt || ''),
      'Shared company context (both colleagues may use):\n' + this.contextTextFor(roleA).slice(0, 2500),
      'Write 4 alternating lines: A asks or hands over, B responds with concrete specialist input, A follows up, B commits to a next step. Keep each line under 45 words. Return JSON {"lines":[{"speaker":"A"|"B","text":"..."}]}.'
    ].join('\n');
    const prompt = `Topic: ${topic}\n${task ? 'Related shared task: ' + task.id + ' — ' + task.title : ''}\nContext: ${cap(opts.context || 'A real cross-room exchange in the current company workflow.', 400)}`;
    const r = await this.llmJson({ role: roleA, system, prompt, schemaHint: '{"lines":[{"speaker":"A"|"B","text":string}]}', maxTokens: 560, temperature: 0.45 });
    if (r.ok && r.json && Array.isArray(r.json.lines)) {
      const mapped = r.json.lines.map((l) => {
        const sp = String(l.speaker || '').trim().toUpperCase();
        const role = sp === 'A' || sp === roleA || sp === a.name ? roleA : roleB;
        return { role, name: (role === roleA ? a : b).name, text: cap(String(l.text || '').trim(), 360) };
      }).filter((l) => l.text);
      if (mapped.length >= 2) { lines = mapped.slice(0, 6); source = this.providerId(); model = r.model || null; }
    }
    if (!lines) lines = this._localDialogue(roleA, roleB, topic, opts);
    const conv = {
      id: 'CV-' + this._bump('conversation'), at: this.time(), iso: iso(), topic: cap(topic, 120),
      roles: [roleA, roleB], names: [a.name, b.name], room: [a.startupRoom, b.startupRoom],
      workflowId: opts.workflowId || null, taskId: opts.taskId || null, lines,
      source, model, inRoom: false, eventId: null, eventStatus: null
    };
    // A real InteractionBus event whenever both colleagues are present in the
    // current layout; the same WorkSystem/consultation record is used by M06.
    const ca = this.liveChar(roleA), cb = this.liveChar(roleB);
    if (ca && cb && this.runtime.events && this.work) {
      try {
        const entry = this.work.openConsultation({ taskId: opts.taskId || null, from: roleA, to: roleB, topic: conv.topic, time: this.runtime.time });
        conv.eventId = entry ? entry.id : null; conv.inRoom = !!(entry && entry.room);
        if (entry && entry.room) {
          this.runtime.events.answer(cb, this.runtime.time);
          const req = this.runtime.events.open.get(cb.id);
          if (req && req.from === ca.id) this.runtime.events.finish(cb, this.runtime.time + 0.2, 'resolved');
          conv.eventStatus = 'resolved';
        } else if (entry) conv.eventStatus = 'recorded-outside-room';
      } catch (e) { conv.eventStatus = 'event-error'; }
    }
    // Both participants visibly work the conversation through the existing
    // WorkSystem activity hook (employee behaviours play the Talk clip).
    this._emote(roleA, 'collaborating', 'In conversation with ' + b.name, 5200);
    this._emote(roleB, 'collaborating', 'In conversation with ' + a.name, 5200);
    // Private memory for each participant (they do not share a memory store).
    for (const role of [roleA, roleB]) {
      const m = this.memoryOf(role); const other = role === roleA ? b : a;
      this._push(m.notes, `Conversation ${conv.id} with ${other.name}: ${conv.topic}`, 20);
      this._push(m.turns, { who: 'npc', text: `[dialogue ${conv.id}] ${other.name}: ${conv.topic}`, at: iso(), source }, MAX_TURNS);
    }
    this._push(this.conversations, conv, MAX_CONVERSATIONS);
    this.logEvent('dialogue.completed', { conversationId: conv.id, topic: conv.topic, participants: conv.roles, inRoom: conv.inRoom, source });
    if (opts.workflowId && this.workflow) { (this.workflow.dialogues = this.workflow.dialogues || []).push(conv.id); }
    this.save(); this.emit();
    return conv;
  }

  _localDialogue(roleA, roleB, topic, opts = {}) {
    const a = startupStaff(roleA), b = startupStaff(roleB);
    const t = cap(topic, 90);
    const ask = {
      'project-manager': `I'm coordinating “${t}” for the CEO. Could you give me your specialist read before I lock the product spec?`,
      ceo: `Before I take “${t}” to the next gate, I need your honest assessment.`,
      'marketing-lead': `I need the market view on “${t}” — what should we validate first?`,
      'finance-lead': `I need the financial guardrails for “${t}”.`,
      'customer-success-lead': `From the customer side, what should “${t}” get right first?`,
      'ai-researcher': `Let's review the technical side of “${t}” together.`,
      'software-engineer': `Can we align on how “${t}” fits the existing architecture?`,
      'ux-designer': `I need the design read on “${t}” for the product spec.`,
      '3d-artist': `Let's check the brand and visual cost of “${t}”.`
    };
    const answer = {
      'marketing-lead': 'Our strongest segment is Series A SaaS teams. I would validate positioning with four design partners first, then open organic and referral channels only after the paid-pilot signal.',
      'finance-lead': 'Stay inside the $150k envelope and release no more than $60k before the feasibility gate. A discovery phase this size keeps runway above 23 months if no new hires are added.',
      'customer-success-lead': 'Give me four design partners and a five-day onboarding playbook. I will measure three completed real tasks per week per team and bring blockers back to the product spec.',
      'ai-researcher': 'The feasibility is strong if we reuse the shared brain, the task graph and our provider bridge. I would prototype the workflow first, measure decision trace completeness, and gate the pilot after two weeks.',
      'software-engineer': 'I can build this as a configuration over the existing task system and HUD rather than a new platform. Five engineering weeks is realistic if the scope stays at one workflow.',
      'ux-designer': 'Keep one surface with progressive disclosure: overview first, then team, work and chat. If a user cannot start a product decision in under 30 seconds, the flow is too heavy.',
      'project-manager': 'I will turn the evidence into a crisp spec with MVP scope, out-of-scope items and measurable success criteria, then route it to R&D and Finance.',
      'ceo': 'I will approve the next gate only when market, technical, cost and customer evidence are all attached. Keep the recommendation explicit.',
      '3d-artist': 'We can keep the visual language of ONE ROOM and reuse the existing asset kit. No heavy new models are needed for the pilot.'
    };
    const follow = {
      'project-manager': `Good — I'll attach that to the shared task as evidence and make the owner explicit.`,
      ceo: `Then I'll hold the decision to those conditions and ask for the evidence at the next review.`,
      default: `That's clear. Send me the concrete deliverable and I'll fold it into “${t}”.`
    };
    const commit = {
      'marketing-lead': `I'll deliver the market research note with segments, demand signals and launch channels.`,
      'finance-lead': `I'll deliver the cost and resource plan with the envelope check and a stage-gated recommendation.`,
      'customer-success-lead': `I'll deliver the pilot readiness plan with onboarding, success measures and risks.`,
      'ai-researcher': `I'll deliver the feasibility note with reuse, prototype scope, risks and effort.`,
      'software-engineer': `I'll deliver the development plan with milestones, test strategy and honest assumptions.`,
      'ux-designer': `I'll deliver the user journey and design criteria for the spec.`,
      'project-manager': `I'll deliver the spec and keep the task board current.`,
      ceo: `I'll take the decision once the evidence is on the table.`,
      '3d-artist': `I'll deliver the brand and visual-cost check.`
    };
    return [
      { role: roleA, name: a.name, text: ask[roleA] || ask['project-manager'] },
      { role: roleB, name: b.name, text: answer[roleB] || answer['project-manager'] },
      { role: roleA, name: a.name, text: follow[roleA] || follow.default },
      { role: roleB, name: b.name, text: commit[roleB] || commit['project-manager'] }
    ];
  }

  /* ---------------- task helpers & execution ---------------- */
  _acceptanceFor(role) { return ['A concrete deliverable is produced and recorded with evidence', 'A reviewer other than the assignee accepts the evidence']; }

  async generateStage(role, kind, idea, opts = {}) {
    const p = startupStaff(role); if (!p) return { text: '', source: 'local', model: null };
    const priorText = opts.prior ? cap(String(opts.prior), 5000) : '';
    const system = this.systemPromptFor(role, kind);
    const prompt = [
      'Authorised shared company context:', this.contextTextFor(role),
      opts.workflowContext ? '\nWorkflow context:\n' + cap(opts.workflowContext, 2500) : '',
      '\nTask: ' + (opts.title || kind) + '\nBrief: ' + (idea.brief || idea.title || ''),
      priorText ? '\nPrior colleague deliverables:\n' + priorText : '',
      '\nProduce the ' + kind.replace(/_/g, ' ') + ' now as plain text with short labelled lines.'
    ].filter(Boolean).join('\n');
    const res = await this.llmText({ role, system, prompt, temperature: 0.3, maxTokens: 900 });
    if (res.ok && res.text) return { text: cap(res.text, 5000), source: this.providerId(), model: res.model || null };
    return { text: this.localStage(role, kind, idea, priorText), source: 'local', model: null };
  }

  async _executeOrgTask(opts = {}) {
    const { taskId, role, kind, idea = {}, reviewer, prior = '', workflowContext = '', fast = false, delay = null } = opts;
    const task = this.tasks.getTask(taskId); if (!task) throw new Error('No such task ' + taskId);
    if (task.status === 'completed') return { task: this.tasks.view(task), text: this._deliverableText(task), skipped: true };
    const p = startupStaff(role); if (!p) throw new Error('Unknown Startup World role ' + role);
    const rev = reviewer && reviewer !== role && startupStaff(reviewer) ? reviewer : this.reviewerFor(role);
    const prevActive = this._beginTask(role, task.id, kind, task.title);
    let generated;
    try {
      if (!this.tasks.getTask(taskId).claimedBy) this.tasks.claim(taskId, role, this.time());
      this.logEvent('task.started', { taskId, role, name: p.name, title: task.title, kind });
      this.emit();
      generated = await this.generateStage(role, kind, idea, { prior, title: task.title, workflowContext });
      const deliverable = { kind, summary: cap(generated.text.replace(/\s+/g, ' '), 300), data: { text: generated.text, source: generated.source, model: generated.model || null } };
      const evidence = { kind: 'specialist-analysis', title: `${p.name} — ${kind.replace(/_/g, ' ')}`, detail: { source: generated.source, model: generated.model || null, chars: generated.text.length } };
      this.tasks.recordStep(taskId, { key: kind, label: task.title, tool: 'startup.' + kind, status: 'done', summary: cap(deliverable.summary, 140) });
      this.tasks.submit(taskId, role, {
        deliverables: [deliverable], evidence: [evidence], note: cap(generated.text, 320), time: this.time()
      });
      this.tasks.review(taskId, rev, { accepted: true, note: `${startupStaff(rev) ? startupStaff(rev).name : rev} accepts the recorded evidence`, time: this.time() });
      this.tasks.complete(taskId, rev, { time: this.time() });
      this.logEvent('task.completed', { taskId, role, reviewer: rev, title: task.title, source: generated.source });
    } finally {
      this._endTask(role, prevActive, taskId);
    }
    this.save(); this.emit();
    if (delay !== null) await this._delay(fast ? 0 : delay);
    return { task: this.tasks.view(this.tasks.getTask(taskId)), text: generated.text, source: generated.source, model: generated.model || null, reviewer: rev };
  }

  _deliverableText(task) {
    if (!task || !task.deliverables || !task.deliverables.length) return '';
    for (let i = task.deliverables.length - 1; i >= 0; i--) {
      const d = task.deliverables[i];
      if (d && d.data && typeof d.data.text === 'string' && d.data.text.trim()) return d.data.text;
    }
    return task.deliverables[task.deliverables.length - 1].summary || '';
  }

  transferTask(taskId, toRole, byRole = null, note = '') {
    if (!this.tasks) return null;
    const task = this.tasks.getTask(taskId); if (!task) return null;
    if (!startupStaff(toRole)) throw new Error('Unknown Startup World role ' + toRole);
    const fromRole = task.assignee;
    if (fromRole === toRole) return task;
    const chief = this.chiefRole(); const coordinator = this.coordinatorRole();
    byRole = byRole || coordinator || chief;
    if (byRole !== chief && byRole !== coordinator) {
      const p = startupStaff(byRole);
      if (!p) byRole = coordinator || chief;
    }
    this.work.transfer(taskId, toRole, byRole, note || `transferred from ${fromRole || 'unassigned'} to ${toRole}`);
    this.logEvent('task.transferred', { taskId, from: fromRole, to: toRole, by: byRole, note: note || '', title: task.title });
    this.save(); this.emit();
    return this.tasks.view(task);
  }

  /* User/e.g. CEO assigns a single task to a specialist and (by default) runs it. */
  async assignTask(role, input, opts = {}) {
    const p = startupStaff(role); if (!p) return { ok: false, error: 'Unknown Startup World role ' + role };
    if (!this.tasks) return { ok: false, error: 'The room is not ready yet' };
    const titleRaw = typeof input === 'string' ? input : (input && input.title) || '';
    const brief = typeof input === 'string' ? input : (input && input.brief) || titleRaw;
    if (!cap(titleRaw, 160).trim()) return { ok: false, error: 'A task title or brief is required' };
    const title = cap(titleRaw.replace(/\s+/g, ' ').trim(), 120);
    const creator = this.chiefRole() || 'ceo';
    const task = this.tasks.createTask({ title, objective: brief, acceptance: this._acceptanceFor(role), assignee: null, creator, activity: 'focus', context: { world: true, key: 'user-task', requestedBy: opts.requestedBy || 'visitor' }, time: this.time() });
    this.tasks.assign(task.id, role, creator, this.time());
    this.logEvent('task.assigned', { taskId: task.id, role, name: p.name, title, requestedBy: opts.requestedBy || 'visitor' });
    this.save(); this.emit();
    const kindFor = { ceo: 'final_report', 'project-manager': 'product_spec', 'marketing-lead': 'market_research', 'finance-lead': 'finance_plan', 'customer-success-lead': 'cs_plan', 'ai-researcher': 'feasibility', 'software-engineer': 'development_plan', 'ux-designer': 'design_review', '3d-artist': 'brand_review' };
    const kindByTitle = /market|growth|brand|content/i.test(p.startupTitle || '') ? 'market_research'
      : /finance|account|cfo/i.test(p.startupTitle || '') ? 'finance_plan'
        : /engineer|developer|software|tech/i.test(p.startupTitle || '') ? 'development_plan'
          : /research|data|ai/i.test(p.startupTitle || '') ? 'feasibility'
            : /support|success|customer/i.test(p.startupTitle || '') ? 'cs_plan'
              : /design|ux|product/i.test(p.startupTitle || '') ? 'product_spec' : 'analysis';
    let run = null;
    if (opts.run !== false) {
      const reviewer = this.reviewerFor(role);
      run = await this._executeOrgTask({ taskId: task.id, role, kind: kindFor[role] || kindByTitle, idea: { title, brief: String(brief) }, reviewer, fast: opts.fast !== false, delay: 0 });
    }
    return { ok: true, task: this.tasks.view(this.tasks.getTask(task.id)), name: p.name, role, text: run ? run.text : '', source: run ? run.source : null, reviewer: run ? run.reviewer : null, deliverable: run ? cap(run.text.replace(/\s+/g, ' '), 260) : null };
  }

  /* ---------------- company report (CEO) ---------------- */
  _companyStats() {
    const counts = {}; let total = 0, completed = 0, evidence = 0, deliverables = 0, open = 0;
    if (this.tasks) for (const id of this.tasks.order) {
      const t = this.tasks.getTask(id); if (!t) continue; total++; counts[t.status] = (counts[t.status] || 0) + 1;
      if (t.status === 'completed') completed++;
      if (!['completed', 'cancelled'].includes(t.status)) open++;
      evidence += t.evidence.length; deliverables += t.deliverables.length;
    }
    const rooms = STARTUP_WORLD_ROOMS.map((r) => {
      const staff = (STARTUP_ROOM_STAFF[r.id] || []).map((p) => { const task = this._currentTaskFor(p.id); return { role: p.id, name: p.name, title: p.startupTitle, state: task ? task.status : 'idle', task: task ? task.title : null }; });
      return { id: r.id, name: r.name, short: r.short, staff };
    });
    return { tasks: { total, completed, open, counts, evidence, deliverables }, rooms, staff: this.liveStaff() };
  }

  _localCompanyReportText() {
    const st = this._companyStats(); const s = this.shared;
    const L = [];
    L.push('COMPANY STATUS REPORT — ' + s.company.name + ' (' + iso().slice(0, 10) + ')');
    L.push('Vision: ' + s.vision);
    L.push('North star: ' + s.company.northStar + ' · ARR ' + s.businessPlan.arrCurrent + ' → target ' + s.businessPlan.arrTarget + ' · runway ' + s.budget.runwayMonths + ' months.');
    L.push('Top priority: ' + s.priorities.map((p) => `${p.title} (${p.owner}, ${p.status})`).slice(0, 3).join(' | '));
    L.push('Shared task system: ' + st.tasks.total + ' tasks total, ' + st.tasks.completed + ' completed, ' + st.tasks.open + ' open; ' + st.tasks.deliverables + ' deliverables and ' + st.tasks.evidence + ' evidence records.');
    if (this.workflow) L.push('Latest product decision flow: ' + this.workflow.id + ' — “' + this.workflow.title + '” is ' + this.workflow.status + ' (' + (this.workflow.completedSteps || []).length + '/' + ((this.workflow.completedSteps || []).length + (this.workflow.pendingSteps || []).length || 0) + ' stages recorded).');
    L.push('Rooms:');
    for (const r of st.rooms) L.push('- ' + r.name + ': ' + (r.staff.length ? r.staff.map((p) => `${p.name} (${p.title}) — ${p.task ? p.state + ': ' + p.task : 'no open task'}`).join('; ') : 'no dedicated lead'));
    const decisions = s.decisions.slice(-2);
    if (decisions.length) L.push('Recent decisions: ' + decisions.map((d) => `${d.title} [${d.status}]`).join(' | '));
    if (this.reports.length) L.push('Latest saved report: ' + this.reports[this.reports.length - 1].id + ' (' + this.reports[this.reports.length - 1].title + ').');
    L.push('Risks to watch: ' + (s.market.risks || []).join('; ') + '; maintain the $150k new-product envelope and keep the 24-month runway protection.');
    L.push('Next decisions: validate the current product bet through the six-room flow; improve qualified pipeline for paid pilots; keep every completed task tied to evidence and an independent review.');
    L.push('AI provider: ' + this.aiStatus().label + '.');
    const wfReport = this.reports.length ? this.reports[this.reports.length - 1].text : '';
    if (wfReport && wfReport.startsWith('PRODUCT DECISION')) L.push('Latest decision pack: ' + cap(wfReport.replace(/\s+/g, ' '), 280));
    return L.join('\n');
  }

  async companyReport(opts = {}) {
    const chief = this.chiefRole() || 'ceo';
    const p = startupStaff(chief); const stats = this._companyStats(); const s = this.shared;
    let text = null, source = 'local', model = null;
    const system = this.systemPromptFor(chief, 'report');
    const prompt = [
      'Shared company context (full access):', this.contextTextFor(chief),
      '\nLive organisation state:\n' + JSON.stringify({ taskCounts: stats.tasks.counts, openTasks: stats.tasks.open, completedTasks: stats.tasks.completed, deliverables: stats.tasks.deliverables, evidence: stats.tasks.evidence, rooms: stats.rooms }),
      this.workflow ? '\nCurrent product-decision flow: ' + JSON.stringify({ id: this.workflow.id, title: this.workflow.title, status: this.workflow.status, completedSteps: this.workflow.completedSteps }) : '',
      '\nWrite the CEO company status report to the founder: vision in one line, priorities, real task progress by room, latest product decision, risks and the next decisions you need from the team. Use only these facts; under 220 words.'
    ].filter(Boolean).join('\n');
    const res = await this.llmText({ role: chief, system, prompt, temperature: 0.25, maxTokens: 900 });
    if (res.ok && res.text) { text = cap(res.text, 5000); source = this.providerId(); model = res.model || null; }
    else text = this._localCompanyReportText();
    const report = {
      id: 'R-' + this._bump('report'), kind: 'company-status', title: 'Company status report', at: this.time(), iso: iso(),
      requestedBy: opts.requestedBy || 'visitor', text, source, model, stats: { tasks: { total: stats.tasks.total, completed: stats.tasks.completed, open: stats.tasks.open }, rooms: stats.rooms.length }
    };
    this._push(this.reports, report, MAX_REPORTS);
    this.logEvent('report.created', { reportId: report.id, kind: report.kind, source, model });
    this.memoryOf('ceo').notes.push('Delivered company status report ' + report.id);
    if (this.memoryOf('ceo').notes.length > 20) this.memoryOf('ceo').notes.shift();
    this.save(); this.emit();
    return report;
  }

  /* ---------------- six-room product decision workflow ---------------- */
  async runProductDecision(input, opts = {}) {
    const idea = typeof input === 'string'
      ? { title: cap(input, 120), brief: input, domain: opts.domain || null, scenarioId: opts.scenarioId || null }
      : {
        title: cap((input && input.title) || (input && input.brief) || 'New product decision', 120),
        brief: String((input && input.brief) || (input && input.title) || ''),
        domain: (input && input.domain) || opts.domain || null,
        scenarioId: (input && input.scenarioId) || opts.scenarioId || null
      };
    if (!idea.brief.trim()) return { ok: false, error: 'A product idea or brief is required' };
    if (this.workflow && this.workflow.status === 'running' && this._wfPromise) return this._wfPromise;
    const stageDefs = opts.stages || this.blueprintWorkflowStages() || withScenarioStages(STAGES, idea.domain);
    const chief = this.chiefRole() || 'ceo';
    const coordinator = this.coordinatorRole() || chief;
    const timeline = scenarioTimeline(stageDefs, (role) => startupRoomOf(role) || null, chief, coordinator);
    // 10A: without market evidence the decision is a hypothesis (فرضیه) and is
    // stopped; any run driven by sample data carries the «آزمایشی» label for
    // its whole life. 10C: a budget cap below the estimated discovery cost stops
    // the run at a local pilot only.
    const marketEvidence = opts.marketEvidence || (input && typeof input === 'object' ? input.marketEvidence : null) || null;
    const sampleData = !!(opts.sampleData || (input && typeof input === 'object' && input.sampleData) || marketEvidence);
    const estimatedCost = idea.domain === 'website' ? 48000 : 60000;
    const budgetCap = opts.budgetCap !== undefined ? Number(opts.budgetCap) : null;
    const budgetSufficient = budgetCap === null ? true : budgetCap >= estimatedCost;
    const wf = {
      id: 'WF-' + this._bump('workflow'), title: idea.title, brief: idea.brief, domain: idea.domain || null,
      scenarioId: idea.scenarioId || null, live: !!opts.live, status: 'running',
      startedAtMs: Date.now(), startedIso: iso(), finishedIso: null,
      parentTaskId: null, tasks: {}, completedSteps: [], pendingSteps: stageDefs.map((s) => s.key).concat(['report']),
      dialogues: [], reportId: null, error: null, source: null,
      evidence: {
        marketEvidence: marketEvidence ? clone(marketEvidence) : null,
        status: marketEvidence ? 'evidence' : 'hypothesis', label: marketEvidence ? 'آزمایشی' : 'فرضیه',
        sampleData, permanentLabel: sampleData ? 'آزمایشی' : null
      },
      budget: { cap: budgetCap, estimatedCost, sufficient: budgetSufficient, mode: budgetCap === null ? 'envelope' : (budgetSufficient ? 'sufficient' : 'insufficient') },
      decision: { status: marketEvidence ? (budgetSufficient ? 'approved-local-pilot' : 'stopped-budget') : 'stopped-hypothesis', label: marketEvidence ? 'آزمایشی' : 'فرضیه' },
      liveBar: { owner: chief, room: startupRoomOf(chief) || 'ceo', source: null, blocker: null, output: null },
      stageDefs: stageDefs.map((s) => ({ key: s.key, title: s.title, role: s.role, kind: s.kind, acceptance: s.acceptance || [], activity: s.activity || null, dependsOn: s.dependsOn || [], briefDialogue: s.briefDialogue || null, peerDialogue: s.peerDialogue || null, reviewer: s.reviewer || null })),
      stageLog: timeline.map((t) => ({ key: t.key, title: t.title, role: t.role, room: t.room, status: 'pending', source: null, taskId: null, detail: '', summary: '', startedIso: null, finishedIso: null })),
      activeStage: null
    };
    this.workflow = wf;
    this.logEvent('workflow.started', { workflowId: wf.id, title: wf.title, live: wf.live, stages: stageDefs.map((s) => s.key), scenarioId: wf.scenarioId });
    this.save(); this.emit();
    const run = this._executeWorkflow(wf, { fast: !!opts.fast, resume: false, live: !!opts.live, pauseMs: opts.pauseMs, onStage: opts.onStage }).finally(() => { this._wfPromise = null; });
    this._wfPromise = run;
    return run;
  }

  /* Run the built-in end-to-end website scenario (PetCare Hub) or a supplied
     scenario object through the same real six-room workflow, with live stage
     events and room-switch hooks for the in-room HQ surface. */
  async runLiveScenario(input, opts = {}) {
    const scenario = input && typeof input === 'object' && input.brief ? input : getScenario((input && input.id) || opts.scenarioId);
    const request = Object.assign({
      title: scenario.title, brief: scenario.brief, domain: scenario.domain || 'website', scenarioId: scenario.id
    }, input && typeof input === 'object' ? input : {});
    return this.runProductDecision(request, Object.assign({
      live: true, fast: false, pauseMs: opts.pauseMs !== undefined ? opts.pauseMs : 950,
      domain: scenario.domain || 'website', scenarioId: scenario.id, onStage: opts.onStage
    }, opts));
  }

  scenariosList() { return LIVE_SCENARIOS.map((s) => ({ id: s.id, title: s.title, short: s.short, domain: s.domain, brief: s.brief })); }

  async resumeWorkflow(opts = {}) {
    if (!this.workflow) return { ok: false, error: 'No product decision workflow to resume' };
    if (this.workflow.status === 'running' && this._wfPromise) return this._wfPromise;
    if (this.workflow.status === 'completed') return { ok: true, resumed: false, workflow: clone(this.workflow), message: 'The last workflow already completed.' };
    this.workflow.status = 'running'; this.workflow.error = null;
    this.logEvent('workflow.resumed', { workflowId: this.workflow.id });
    const run = this._executeWorkflow(this.workflow, { fast: !!opts.fast, resume: true, live: !!this.workflow.live, pauseMs: opts.pauseMs, onStage: opts.onStage }).finally(() => { this._wfPromise = null; });
    this._wfPromise = run; return run;
  }

  _markStep(wf, key) {
    if (!wf.completedSteps.includes(key)) wf.completedSteps.push(key);
    const defs = wf.stageDefs || STAGES;
    wf.pendingSteps = defs.map((s) => s.key).concat(['report']).filter((k) => !wf.completedSteps.includes(k));
  }

  async _stageDialogue(wf, key, roleA, roleB, topic, opts = {}) {
    const stepKey = 'dialogue:' + key;
    if (wf.completedSteps.includes(stepKey)) return null;
    const conv = await this.dialogue(roleA, roleB, topic, Object.assign({ workflowId: wf.id, taskId: opts.taskId || null, context: 'Workflow ' + wf.title + ': ' + wf.brief }, opts));
    this._markStep(wf, stepKey); this.save(); this.emit();
    if (!opts.fast) await this._delay(260);
    return conv;
  }

  /* Visible live-stage log: every stage moves pending → active → done/failed
     and optionally calls the UI's room-switch hook so the user sees the room
     that owns the current stage. */
  async _stageMark(wf, key, patch = {}, opts = {}) {
    if (!Array.isArray(wf.stageLog)) wf.stageLog = [];
    let entry = wf.stageLog.find((s) => s.key === key);
    if (!entry) {
      entry = { key, title: key, role: null, room: null, status: 'pending', source: null, taskId: null, detail: '', summary: '', startedIso: null, finishedIso: null };
      wf.stageLog.push(entry);
    }
    Object.assign(entry, patch);
    // 10C live bar: owner, room, source, blocker and output of the active stage.
    wf.liveBar = {
      owner: patch.role || entry.role || null,
      room: patch.room || entry.room || null,
      source: patch.source !== undefined ? patch.source : entry.source || null,
      blocker: patch.error || null,
      output: patch.summary || entry.summary || null,
      stage: key, status: entry.status, at: iso()
    };
    if (patch.status === 'active') { wf.activeStage = key; if (!entry.startedIso) entry.startedIso = iso(); }
    else if (patch.status && wf.activeStage === key) wf.activeStage = null;
    if (patch.status === 'done' || patch.status === 'failed') entry.finishedIso = iso();
    this.logEvent('scenario.stage', {
      workflowId: wf.id, stage: key, title: entry.title, role: entry.role, room: entry.room,
      status: entry.status, taskId: entry.taskId || null, source: entry.source || null, error: patch.error || null
    });
    this.save(); this.emit();
    if (opts && typeof opts.onStage === 'function') {
      try {
        opts.onStage({
          workflowId: wf.id, key, title: entry.title, role: entry.role, room: entry.room,
          status: entry.status, taskId: entry.taskId || null, source: entry.source || null, summary: entry.summary || ''
        });
      } catch (e) { /* the UI listener must never break the scenario */ }
    }
    return entry;
  }

  async _executeWorkflow(wf, opts = {}) {
    const fast = !!opts.fast;
    const pauseMs = opts.pauseMs !== undefined ? opts.pauseMs : this.stepDelayMs;
    const pause = () => this._delay(fast ? 0 : pauseMs);
    const stageDefs = wf.stageDefs || STAGES;
    const chief = this.chiefRole() || 'ceo';
    const coordinator = this.coordinatorRole() || chief;
    const chiefRoom = startupRoomOf(chief) || 'ceo';
    const coordRoom = startupRoomOf(coordinator) || chiefRoom || 'product';
    const chiefName = (startupStaff(chief) || {}).name || chief;
    const coordName = (startupStaff(coordinator) || {}).name || coordinator;
    const idea = { title: wf.title, brief: wf.brief, domain: wf.domain || null, scenarioId: wf.scenarioId || null };
    const stageOpts = { onStage: opts.onStage };
    const lead = async () => { if (!fast && (opts.live || wf.live)) await this._delay(Math.min(600, pauseMs)); };
    const activeKey = () => wf.activeStage || null;
    try {
      const tasks = this.tasks;
      /* 0–1 — CEO receives the idea brief and commissions the product decision to the PM. */
      let root = wf.parentTaskId ? tasks.getTask(wf.parentTaskId) : null;
      let createdRoot = false;
      if (!root) {
        root = tasks.createTask({
          title: 'Product decision: ' + wf.title, objective: wf.brief, creator: chief, activity: 'focus',
          acceptance: ['all required workflow stages record their deliverables with evidence', 'every subtask has deliverables, evidence and an independent accepted review', 'the ' + chiefName + ' has received and closed the final decision pack'],
          context: { world: true, workflowId: wf.id, key: 'root' }, time: this.time()
        });
        tasks.assign(root.id, coordinator, chief, this.time());
        wf.parentTaskId = root.id; wf.tasks.root = root.id; createdRoot = true;
        this.logEvent('task.assigned', { taskId: root.id, role: coordinator, by: chief, title: root.title, workflowId: wf.id });
        this._emote(chief, 'reporting', 'Commissioning product decision: ' + wf.title, 4200);
        this._emote(coordinator, 'collaborating', 'Receiving brief: ' + wf.title, 4200);
        this._markStep(wf, 'brief');
      }
      if (!wf.completedSteps.includes('intake')) {
        await this._stageMark(wf, 'intake', { status: 'active', taskId: root.id, role: chief, room: chiefRoom, detail: 'CEO is reading the idea brief' }, stageOpts);
        await lead();
        await this._stageMark(wf, 'intake', {
          status: 'done', taskId: root.id, role: chief, room: chiefRoom, source: 'ceo-brief',
          summary: 'Brief received; root task ' + root.id + ' assigned to ' + coordName
        }, stageOpts);
        this._markStep(wf, 'intake');
      }
      if (createdRoot) { this.save(); this.emit(); await pause(); }

      /* 2 — PM breaks the brief down into the room plan, transferring each
         subtask to its owning department (real TaskSystem transfers). */
      await this._stageMark(wf, 'plan', { status: 'active', taskId: wf.parentTaskId, role: coordinator, room: coordRoom, detail: 'PM is splitting the brief into room tasks' }, stageOpts);
      await lead();
      let children = (tasks.getTask(wf.parentTaskId).children || []).map((id) => tasks.getTask(id)).filter(Boolean);
      if (!children.length) {
        const created = tasks.breakdown(wf.parentTaskId, stageDefs.map((st) => ({
          title: st.title, objective: `For “${wf.title}”: ${st.acceptance.join('; ')}`, acceptance: st.acceptance,
          assignee: coordinator, activity: st.activity || (st.role === 'ai-researcher' ? 'research' : st.role === 'software-engineer' ? 'coding' : 'focus')
        })), coordinator, this.time());
        created.forEach((id, i) => {
          const st = stageDefs[i]; const task = tasks.getTask(id);
          if (!task) return;
          task.context = { world: true, workflowId: wf.id, key: st.key };
          wf.tasks[st.key] = id;
          if (task.assignee !== st.role) this.transferTask(id, st.role, coordinator, `${st.title} belongs to ${(STARTUP_WORLD_ROOMS.find((r) => r.id === startupRoomOf(st.role)) || {}).name || st.role}`);
        });
        children = created.map((id) => tasks.getTask(id)).filter(Boolean);
        for (const st of stageDefs) {
          const task = children.find((c) => c.context && c.context.key === st.key);
          if (task && st.dependsOn && st.dependsOn.length) task.dependencies = st.dependsOn.map((k) => wf.tasks[k]).filter(Boolean);
        }
        this.logEvent('workflow.planned', { workflowId: wf.id, tasks: children.map((c) => c.id), plan: stageDefs.map((s) => ({ key: s.key, role: s.role, task: (children.find((c) => c.context.key === s.key) || {}).id || null })) });
        this._emote(coordinator, 'reporting', 'Planning the decision across ' + STARTUP_WORLD_ROOMS.length + ' rooms', 4200);
      }
      for (const st of stageDefs) {
        const task = children.find((c) => c.context && c.context.key === st.key);
        if (!task) throw new Error('Missing workflow subtask ' + st.key);
        wf.tasks[st.key] = task.id;
      }
      if (!wf.completedSteps.includes('plan')) {
        await this._stageMark(wf, 'plan', {
          status: 'done', taskId: wf.parentTaskId, role: coordinator, room: coordRoom, source: 'pm-plan',
          summary: stageDefs.length + ' room tasks created and transferred; owners: ' + [...new Set(stageDefs.map((s) => s.role))].join(', ')
        }, stageOpts);
        this._markStep(wf, 'plan');
      }
      this.save(); this.emit(); await pause();

      /* 3 — Each room contributes through real dialogues and an evidenced task. */
      const outputs = {};
      for (const st of stageDefs) {
        const taskId = wf.tasks[st.key];
        let task = tasks.getTask(taskId);
        const room = (wf.stageLog.find((s) => s.key === st.key) || {}).room || startupRoomOf(st.role) || null;
        if (task.status === 'completed') {
          outputs[st.key] = this._deliverableText(task);
          this._markStep(wf, st.key);
          const d = task.deliverables && task.deliverables.length ? task.deliverables[task.deliverables.length - 1] : null;
          const src = d && d.data ? d.data.source : null;
          await this._stageMark(wf, st.key, { status: 'done', taskId, role: st.role, room: room || 'all', source: src || null, summary: cap(String(outputs[st.key] || '').replace(/\s+/g, ' '), 280) }, stageOpts);
          continue;
        }
        await this._stageMark(wf, st.key, {
          status: 'active', taskId, role: st.role, room: room || 'all', detail: 'Working with ' + ((startupStaff(st.role) || {}).name || st.role)
        }, stageOpts);
        await lead();
        // pre-task dialogues (only once)
        if (st.briefDialogue) {
          await this._stageDialogue(wf, st.key + ':brief', st.briefDialogue[0], st.briefDialogue[1], `Brief for ${st.title.toLowerCase()} — ${wf.title}`, { taskId, fast });
        }
        if (st.peerDialogue) {
          await this._stageDialogue(wf, st.key + ':peer', st.peerDialogue[0], st.peerDialogue[1], `Architecture sync for ${wf.title}`, { taskId, fast });
        }
        const prior = st.dependsOn ? st.dependsOn.map((k) => `[${st.dependsOn.join('+')}] ` + (outputs[k] || '')).join('\n') : '';
        const workflowContext = 'CEO brief: ' + wf.brief + '\nCompleted stage summaries: ' + Object.entries(outputs).map(([k, v]) => `${k}: ${cap(String(v).replace(/\s+/g, ' '), 260)}`).join(' | ');
        const res = await this._executeOrgTask({ taskId, role: st.role, kind: st.kind, idea, reviewer: st.reviewer, prior, workflowContext, fast, delay: 0 });
        outputs[st.key] = res.text;
        wf.source = res.source;
        this._markStep(wf, st.key);
        await this._stageMark(wf, st.key, {
          status: 'done', taskId, role: st.role, room: room || 'all', source: res.source, model: res.model || null,
          summary: cap(String(res.text || '').replace(/\s+/g, ' '), 280),
          detail: (wf.dialogues || []).length + ' cross-room dialogues recorded'
        }, stageOpts);
        await pause();
      }

      /* 4 — PM hands the evidence pack to the CEO; CEO writes and closes the decision. */
      const stepKey = 'report';
      root = tasks.getTask(wf.parentTaskId);
      if (!wf.completedSteps.includes(stepKey)) {
        await this._stageMark(wf, 'report', { status: 'active', role: chief, room: chiefRoom, taskId: root.id, detail: chiefName + ' is reviewing the evidence pack' }, stageOpts);
        await lead();
        const pack = stageDefs.map((st) => {
          const taskId = wf.tasks[st.key];
          const task = tasks.getTask(taskId);
          const d = task && task.deliverables && task.deliverables.length ? task.deliverables[task.deliverables.length - 1] : null;
          const ev = this.events.slice().reverse().find((e) => e.type === 'scenario.stage' && e.stage === st.key && e.status === 'done');
          return {
            key: st.key, taskId, role: st.role, title: st.title,
            deliverableId: d ? d.id : null, version: d ? (d.version || 1) : null, hash: d ? d.hash || null : null,
            eventId: ev ? ev.id : null,
            summary: cap(String(outputs[st.key] || '').replace(/\s+/g, ' '), 420)
          };
        });
        const reportText = await this._generateProductDecisionReport(wf, pack);
        const source = reportText.source; const text = reportText.text;
        this._emote(coordinator, 'reporting', 'Submitting the decision pack to ' + chiefName, 4200);
        this._emote(chief, 'reporting', 'Reviewing the decision pack', 4200);
        if (root.status === 'working' || root.status === 'assigned' || root.status === 'open') { try { tasks.claim(root.id, coordinator, this.time()); } catch (e) { /* already claimed is fine */ } }
        tasks.submit(root.id, coordinator, {
          deliverables: [{ kind: 'product-decision-pack', summary: 'Evidence pack and recommendation for ' + wf.title, data: { stages: pack, provider: source } }],
          evidence: [{ kind: 'workflow-evidence', title: 'Reviewed deliverables from ' + pack.length + ' stages', detail: { tasks: pack.map((p) => p.taskId), dialogues: wf.dialogues || [] } }],
          note: cap(text, 320), time: this.time()
        });
        tasks.review(root.id, chief, { accepted: true, note: 'All contributing rooms recorded deliverables, evidence and independent review. Decision accepted.', time: this.time() });
        tasks.complete(root.id, chief, { time: this.time() });
        const report = {
          id: 'R-' + this._bump('report'), kind: 'product-decision', title: 'Product decision: ' + wf.title, workflowId: wf.id, at: this.time(), iso: iso(),
          text, source, model: reportText.model || null, taskIds: pack.map((p) => p.taskId), pack,
          evidenceLabel: wf.evidence ? wf.evidence.label : null,
          decisionStatus: wf.decision ? wf.decision.status : null,
          stats: { tasksCompleted: pack.length + 1, stages: pack.map((p) => p.key) }
        };
        this._push(this.reports, report, MAX_REPORTS);
        wf.reportId = report.id; wf.reportSource = source; wf.reportModel = reportText.model || null;
        this.recordDecision({ title: 'Proceed with product discovery: ' + wf.title, owner: chief, status: 'approved for discovery', rationale: cap(text.replace(/\s+/g, ' '), 400) });
        this.recordDocument({ title: 'Product decision pack — ' + wf.title, owner: coordinator, tags: ['product', 'decision', wf.id], summary: cap(text, 800) });
        this.publishKnowledge({ author: coordinator, title: 'Product decision pack: ' + wf.title, summary: cap(text.replace(/\s+/g, ' '), 460), sources: pack.map((p) => ({ taskId: p.taskId, title: p.title })), tags: ['product-decision', wf.id, 'startup-world'] });
        this._markStep(wf, stepKey);
        this.logEvent('report.created', { reportId: report.id, kind: 'product-decision', workflowId: wf.id, source });
        await this._stageMark(wf, 'report', {
          status: 'done', role: chief, room: chiefRoom, taskId: root.id, source, model: reportText.model || null,
          reportId: report.id, summary: cap(String(text || '').replace(/\s+/g, ' '), 280)
        }, stageOpts);
      } else {
        const report = wf.reportId ? this.reports.find((r) => r.id === wf.reportId) : null;
        await this._stageMark(wf, 'report', {
          status: 'done', role: chief, room: chiefRoom, taskId: root ? root.id : null,
          source: report ? report.source : null, reportId: report ? report.id : null,
          summary: report ? cap(String(report.text || '').replace(/\s+/g, ' '), 280) : ''
        }, stageOpts);
      }
      wf.status = 'completed'; wf.finishedIso = iso(); wf.finishedAtMs = Date.now(); wf.error = null;
      wf.pendingSteps = [];
      wf.decision = {
        status: wf.evidence && wf.evidence.status === 'hypothesis' ? 'stopped-hypothesis'
          : (wf.budget && wf.budget.mode === 'insufficient' ? 'stopped-budget' : 'approved-local-pilot'),
        label: wf.evidence ? wf.evidence.label : null,
        localPilotOnly: wf.budget ? wf.budget.mode !== 'envelope' : false,
        reason: wf.evidence && wf.evidence.status === 'hypothesis' ? 'no market evidence — فرضیه' : null
      };
      wf.liveBar = Object.assign({}, wf.liveBar || {}, { stage: 'report', status: 'done', output: wf.reportId || null, blocker: null });
      this.logEvent('workflow.completed', { workflowId: wf.id, title: wf.title, reportId: wf.reportId || null, tasks: Object.values(wf.tasks) });
      this.save(); this.emit();
      const result = this._workflowResult(wf, true);
      return result;
    } catch (e) {
      const key = activeKey();
      if (key) { try { await this._stageMark(wf, key, { status: 'failed', error: cap(e && e.message ? e.message : e, 300) }, stageOpts); } catch (e2) { /* noop */ } }
      wf.status = 'failed'; wf.error = cap(e && e.message ? e.message : e, 300); wf.finishedIso = iso(); wf.finishedAtMs = Date.now();
      this.logEvent('workflow.failed', { workflowId: wf.id, error: wf.error });
      this.save(); this.emit();
      return this._workflowResult(wf, false, wf.error);
    }
  }

  async _generateProductDecisionReport(wf, pack) {
    const stats = this._companyStats();
    const local = wf.domain === 'website' ? this._localWebsiteDecisionReport(wf, pack, stats) : this._localProductDecisionReport(wf, pack, stats);
    const chief = this.chiefRole() || 'ceo';
    const system = this.systemPromptFor(chief, 'report');
    const prompt = [
      'Shared company context:', this.contextTextFor(chief),
      '\nProduct decision workflow ' + wf.id + ': “' + wf.title + '”\nBrief: ' + wf.brief,
      '\nEvidence pack from the rooms:\n' + JSON.stringify(pack),
      '\nTask system totals: ' + JSON.stringify(stats.tasks.counts) + '.',
      '\nWrite the decision report to the founder and board: decision (approve discovery with conditions, or constrain/stop), why (grounded only in the recorded evidence), budget/resource guardrails, the plan with owners, top risks and the next gate. Under 240 words, plain text with short labelled lines.'
    ].join('\n');
    const res = await this.llmText({ role: chief, system, prompt, temperature: 0.25, maxTokens: 650 });
    if (res.ok && res.text) return { text: cap(res.text, 5000), source: this.providerId(), model: res.model || null };
    return { text: local, source: 'local', model: null };
  }

  _localProductDecisionReport(wf, pack, stats) {
    const g = (k) => pack.find((p) => p.key === k) || {};
    const b = this.shared.budget;
    const L = [];
    L.push('PRODUCT DECISION REPORT — ' + wf.title);
    L.push('Decision: APPROVE A SIX-WEEK DISCOVERY for “' + wf.title + '”, within the existing $150,000 new-product envelope and capped at $60,000 until the week-three feasibility gate.');
    L.push('Why: ' + cap(String(g('research').summary || 'market research completed'), 190) + ' ' + cap(String(g('feasibility').summary || 'technical feasibility completed'), 190));
    L.push('Product scope: ' + cap(String(g('spec').summary || 'product spec recorded'), 220));
    L.push('Build & plan: ' + cap(String(g('development').summary || 'development plan recorded'), 190));
    L.push('Money & guardrails: ' + cap(String(g('finance').summary || 'finance plan recorded'), 200) + ' Known guardrails: burn $' + Number(b.monthlyBurn).toLocaleString('en-US') + '/month, runway ' + b.runwayMonths + ' months.');
    L.push('Customers: ' + cap(String(g('cs').summary || 'customer readiness plan recorded'), 190));
    L.push('Owners: Daniel Cho (product decision pack and spec), Camila Torres (market), Dr. Noor Haddad (feasibility), Mateo Rivas (development), Omid Karimi (cost), Leila Nouri (pilot readiness).');
    L.push('Six-week plan: weeks 1–2 feasibility spike and four design-partner confirmations; weeks 3–4 pilot workflow and shared task board; weeks 5–6 onboarding and hardening; week 3 gate reviews feasibility, four confirmed partners and spend under $60k.');
    L.push('Top risks: ' + (this.shared.market.risks || []).join('; ') + '; onboarding load on Customer Success; scope drift beyond one workflow. Mitigation: one named owner per workstream, weekly evidence review, no new hires in discovery.');
    L.push('Evidence: ' + stats.tasks.completed + ' completed shared tasks and ' + pack.length + ' reviewed stage deliverables; every completed task carries evidence and a reviewer who is not its assignee. Provider: ' + this.aiStatus().label + '.');
    L.push('Next gate: week 3 — CEO review of feasibility, confirmed design partners, spend-to-date and updated runway; only then release the remaining envelope.');
    return L.join('\n');
  }

  _localWebsiteDecisionReport(wf, pack, stats) {
    const g = (k) => pack.find((p) => p.key === k) || {};
    const b = this.shared.budget || {};
    const L = [];
    L.push('PRODUCT DECISION REPORT — ' + wf.title);
    const ev = wf.evidence || { status: 'hypothesis', label: 'فرضیه' };
    const budget = wf.budget || { sufficient: true, mode: 'envelope' };
    if (ev.status === 'hypothesis') {
      L.push('Evidence status: فرضیه (hypothesis) — no market evidence has been recorded yet, so the decision is STOPPED at hypothesis stage; the proposed decision below is conditional.');
    } else {
      L.push('Evidence status: ' + ev.label + (ev.sampleData ? ' (sample data — label permanent)' : '') + ' — market evidence recorded: ' + cap(JSON.stringify(ev.marketEvidence), 180));
    }
    if (budget.mode === 'insufficient') {
      L.push('Budget: STOPPED — cap $' + Number(budget.cap).toLocaleString('en-US') + ' is below the estimated $' + Number(budget.estimatedCost).toLocaleString('en-US') + '; continue as a local pilot only, with no external spend or launch.');
    }
    L.push('Decision: STOPPED unless evidence is recorded; proposed decision: APPROVE A SIX-WEEK WEBSITE DISCOVERY & BUILD for PetCare Hub, within the existing $' + Number(b.newProductEnvelope || 150000).toLocaleString('en-US') + ' new-product envelope and capped at $55,000 until the week-three gate.' + (ev.sampleData ? ' [آزمایشی]' : ' [فرضیه]'));
    L.push('Why: ' + cap(String(g('research').summary || 'market research completed'), 200) + ' ' + cap(String(g('feasibility').summary || 'technical feasibility completed'), 190));
    L.push('Website scope: ' + cap(String(g('spec').summary || 'product spec recorded'), 230));
    L.push('UX & brand: ' + cap(String(g('design').summary || 'UX design review recorded'), 170) + ' ' + cap(String(g('brand').summary || 'brand and asset plan recorded'), 150));
    L.push('Build & plan: ' + cap(String(g('development').summary || 'development plan recorded'), 200));
    L.push('Money & guardrails: ' + cap(String(g('finance').summary || 'finance plan recorded'), 200) + ' Monthly burn $' + Number(b.monthlyBurn || 86400).toLocaleString('en-US') + ', runway ' + (b.runwayMonths || 24) + ' months.');
    L.push('Customers & providers: ' + cap(String(g('cs').summary || 'customer readiness plan recorded'), 200));
    L.push('Owners: Daniel Cho (product spec and coordination), Camila Torres (market research), Elias Brandt (website UX), Yuki Tanabe (brand and web assets), Dr. Noor Haddad (feasibility), Mateo Rivas (development), Omid Karimi (finance), Leila Nouri (provider and pet-owner readiness), Arman Rahimi (CEO decision).');
    L.push('Six-week plan: weeks 1–2 provider verification, search and booking spike with 6 provider interviews; weeks 3–4 provider directory, booking flow and admin queue; weeks 5–6 reminders, accessibility, performance and 4 design-partner providers live.');
    L.push('Top risks: ' + (this.shared.market.risks || []).slice(0, 3).join('; ') + '; provider supply density; double-booking; pet health data privacy. Mitigation: manual verification queue, idempotent booking locks, minimal data retention, weekly trust review.');
    L.push('Evidence: ' + stats.tasks.completed + ' completed shared tasks and ' + pack.length + ' reviewed stage deliverables; every completed task carries evidence and a reviewer who is not its assignee. Provider: ' + this.aiStatus().label + '.');
    L.push('Trace: each number above links to its event and deliverable version — ' + pack.map((p) => `${p.key}:${p.taskId || 'n/a'}${p.deliverableId ? '/' + p.deliverableId + ' v' + (p.version || 1) + ' #' + (p.hash || '') : ''}${p.eventId ? ' @' + p.eventId : ''}`).join(', ') + '; task totals from tasks ' + pack.map((p) => p.taskId).filter(Boolean).join(',') + '.');
    L.push('Next gate: week 3 — CEO review of 12 confirmed provider commitments, booking prototype results, spend-to-date under $55k and updated runway; only then release the remaining build budget.');
    return L.join('\n');
  }

  _workflowResult(wf, ok, error) {
    const taskIds = Object.values(wf.tasks || {});
    const tasks = taskIds.map((id) => this.tasks && this.tasks.view(this.tasks.getTask(id))).filter(Boolean);
    const report = wf.reportId ? this.reports.find((r) => r.id === wf.reportId) || null : null;
    const counts = { completed: tasks.filter((t) => t.status === 'completed').length, total: tasks.length };
    const evidence = tasks.reduce((n, t) => n + (t.evidence ? t.evidence.length : 0), 0);
    const deliverables = tasks.reduce((n, t) => n + (t.deliverables ? t.deliverables.length : 0), 0);
    return {
      ok: !!ok, error: error || null, workflow: clone(wf), tasks, report: report ? clone(report) : null,
      dialogues: (wf.dialogues || []).map((id) => this.conversations.find((c) => c.id === id)).filter(Boolean),
      verification: { completedTasks: counts.completed, totalTasks: counts.total, allCompleted: counts.total > 0 && counts.completed === counts.total, evidence, deliverables, provider: this.aiStatus().label }
    };
  }

  /* ---------------- in-room game-style dialogue: any employee ---------------- */
  greetingForProfile(profile) {
    if (!profile) return 'Hello — how can I help?';
    const role = STARTUP_STAFF_MAP[profile.id] ? profile.id : null;
    if (role) {
      const p = startupStaff(role); const room = STARTUP_WORLD_ROOMS.find((r) => r.id === p.startupRoom);
      const parts = p.name.split(/\s+/); const first = (parts.length > 1 && /^(dr|prof|mr|ms|mrs)\.?$/i.test(parts[0])) ? parts[0] + ' ' + parts[1] : parts[0];
      return `Hello — I'm ${first}, ${p.startupTitle} in the ${room ? room.name : 'Startup World'}. ${this._roleLine(role)} Ask me anything about my room or our current work.`;
    }
    const parts = String(profile.name || 'there').split(/\s+/);
    const first = (parts.length > 1 && /^(dr|prof|mr|ms|mrs)\.?$/i.test(parts[0])) ? parts[0] + ' ' + parts[1] : parts[0];
    const exp = Array.isArray(profile.expertise) && profile.expertise.length ? ` I focus on ${profile.expertise.slice(0, 3).join(', ')}.` : '';
    return `Hello — I'm ${first}, ${profile.title || profile.profession || 'part of the team'}.${exp} Ask me about my work or this room.`;
  }

  dialogueQuick(profile) {
    const role = profile && STARTUP_STAFF_MAP[profile.id] ? profile.id : null;
    if (role === this.chiefRole()) return ['Give me the company status report', 'What is our top priority?', 'What do you remember about me?'];
    if (role) return ['What are you working on?', 'What do you remember about me?', 'What is your role here?', 'What should I know about this room?'];
    return ['Who are you?', 'What are you working on?', 'What are your goals?', 'What do you remember about me?'];
  }

  _localProfileReply(profile, text, mem, opts = {}) {
    const low = String(text || '').toLowerCase();
    const first = String(profile.name || 'there').split(' ')[0];
    const title = profile.startupTitle || profile.title || profile.profession || 'specialist';
    if (/\b(what do you remember|remember about me|my memory)\b/i.test(low)) {
      if (!mem.facts.length) return `I keep my own memory, so this is the first thing you have told me. Share a name or a preference and only I will remember it.`;
      return 'From our conversations I remember: ' + mem.facts.slice(-5).map((f) => f.text.replace(/^Visitor /, '')).join('; ') + '.';
    }
    if (/\b(remember (?:that )?.+|my name is|i prefer|i like|i love|i enjoy)\b/i.test(low) && !/\?\s*$/.test(low.trim())) {
      const last = mem.facts[mem.facts.length - 1];
      return `Noted — I'll keep that in my private memory${last ? ': ' + last.text.replace(/^Visitor /, '') : ''}. It stays with me.`;
    }
    if (/^(hi|hello|hey|good morning|good afternoon|good evening)\b/i.test(low)) {
      return `Hello — I'm ${first}, ${title}.${Array.isArray(profile.expertise) && profile.expertise.length ? ` I work on ${profile.expertise.slice(0, 2).join(' and ')}.` : ''} What would you like to know?`;
    }
    if (/\b(who are you|what do you do|your role|introduce yourself|about you)\b/i.test(low)) {
      return `I'm ${profile.name}, ${title}.${Array.isArray(profile.expertise) && profile.expertise.length ? ` My focus is ${profile.expertise.slice(0, 3).join(', ')}.` : ''}${Array.isArray(profile.goals) && profile.goals.length ? ` Right now I'm working toward: ${profile.goals[0]}.` : ''}`;
    }
    if (/\b(working on|current task|doing|busy|task|status)\b/i.test(low)) {
      return `${first} — ${title}${opts.context ? ` (${opts.context})` : ''}.${Array.isArray(profile.goals) && profile.goals.length ? ` Current goal: ${profile.goals[0]}.` : ''}${Array.isArray(profile.knowledge) && profile.knowledge.length ? ` Latest note: ${profile.knowledge[0]}.` : ''}`;
    }
    if (/\b(goal|priority|focus|plan)\b/i.test(low)) {
      if (Array.isArray(profile.goals) && profile.goals.length) return `My current goals: ${profile.goals.slice(0, 3).join('; ')}.`;
      return `I'm focused on ${profile.expertise && profile.expertise[0] ? profile.expertise[0] : 'my work in this room'}.`;
    }
    if (/\b(room|team|know|section|department)\b/i.test(low)) {
      const note = Array.isArray(profile.knowledge) && profile.knowledge.length ? ` One thing I keep in mind: ${profile.knowledge[0]}.` : '';
      return `I work in this room as ${title}.${note} Ask me about ${profile.expertise && profile.expertise.length ? profile.expertise.slice(0, 2).join(' or ') : 'my work'}.`;
    }
    return `I'm ${first}, ${title}.${Array.isArray(profile.expertise) && profile.expertise.length ? ` I focus on ${profile.expertise.slice(0, 3).join(', ')}.` : ''} Ask me about my work, my goals or what this room is doing.`;
  }

  async chatProfile(profile, rawText, opts = {}) {
    if (!profile) return { ok: false, error: 'No employee profile' };
    const role = STARTUP_STAFF_MAP[profile.id] ? profile.id : null;
    if (role) return this.chat(role, rawText, opts);
    const text = cap(String(rawText || '').trim(), 1000);
    if (!text) return { ok: false, error: 'A message is required' };
    const mem = this.memoryOf(profile.id);
    if (!opts.silent) this._push(mem.turns, { who: 'user', text: cap(text, 900), at: iso(), source: 'visitor' }, MAX_TURNS);
    const facts = this.extractFacts(profile.id, text);
    const title = profile.startupTitle || profile.title || profile.profession || 'specialist';
    const room = STARTUP_WORLD_ROOMS.find((r) => r.id === profile.startupRoom);
    const local = this._localProfileReply(profile, text, mem, opts);
    const system = [
      `You are ${profile.name}, ${title} at ${(this.shared.company && this.shared.company.name) || 'the company'}${room ? ' in the ' + room.name : ''}.`,
      Array.isArray(profile.expertise) && profile.expertise.length ? 'Expertise: ' + profile.expertise.slice(0, 5).join(', ') + '.' : '',
      (customSkills(profile.id).length ? 'Skills the visitor added to your profile (use them when relevant): ' + customSkills(profile.id).join(', ') + '.' : ''),
      Array.isArray(profile.goals) && profile.goals.length ? 'Goals: ' + profile.goals.slice(0, 3).join('; ') + '.' : '',
      Array.isArray(profile.knowledge) && profile.knowledge.length ? 'Private working notes: ' + profile.knowledge.slice(0, 3).join('; ') + '.' : '',
      'Stay in character. Reply in the visitor’s language when practical, at most 3 sentences, plain text. Never invent metrics, customers or decisions. Use only the shared company context and your private memory. Do not show your reasoning.'
    ].filter(Boolean).join('\n');
    const prompt = [
      'Shared company context (role-scoped):', this.contextTextFor(profile.id),
      '\nYour private memory (not shared with colleagues):', this.personalMemoryText(profile.id) || '(empty)',
      opts.context ? '\nYour current live state in the room: ' + opts.context : '',
      '\nVisitor message: ' + text,
      'Reply in character as ' + profile.name + '.'
    ].filter(Boolean).join('\n');
    const res = await this.llmText({ role: profile.id, system, prompt, temperature: 0.4, maxTokens: 650 });
    const reply = res.ok && res.text ? cap(res.text.trim(), 1200) : local;
    const source = res.ok ? this.providerId() : 'local';
    this._push(mem.turns, { who: 'npc', text: reply, at: iso(), source }, MAX_TURNS);
    if (facts.length) this._push(mem.notes, 'Learned from visitor: ' + facts.map((f) => f.text).join('; '), 20);
    this.logEvent('npc.chat', { role: profile.id, name: profile.name, intent: 'dialogue', source, model: res.model || null, facts: facts.length });
    this._emote(profile.id, 'collaborating', 'Talking with visitor', 4200);
    this.save(); this.emit();
    return { ok: true, role: profile.id, name: profile.name, title, text: reply, source, model: res.model || null, memoryFacts: mem.facts.length };
  }

  /* ---------------- chat (per-NPC voice, prompt, memory, scoped context) ---------------- */
  resolveRoleFromText(text) {
    const t = String(text || '').toLowerCase();
    for (const [alias, role] of ROLE_ALIASES) {
      if ((t === alias || new RegExp('(^|[^a-z])' + alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z]|$)').test(t)) && STARTUP_STAFF_MAP[role]) return role;
    }
    for (const p of STARTUP_STAFF) {
      const names = [p.id, String(p.name || '').toLowerCase(), String(p.startupTitle || '').toLowerCase(), String(p.profession || '').toLowerCase(), String(p.callsign || '').toLowerCase()].filter((x) => x && x.length > 2);
      for (const n of names) if (t.includes(n)) return p.id;
    }
    return null;
  }

  _parseTaskCommand(text) {
    const t = String(text || '').trim();
    let m = t.match(/^(?:please\s+)?(?:assign|delegate)\s+(.+?)\s+to\s+(.+)$/i);
    if (m) { const role = this.resolveRoleFromText(m[2]); if (role) return { role, brief: m[1].replace(/^(?:a\s+)?task[:\s]+/i, '').trim() }; }
    m = t.match(/^(?:please\s+)?(?:ask|tell|have)\s+(.+?)\s+to\s+(.+)$/i);
    if (m) { const role = this.resolveRoleFromText(m[1]); if (role && !/^(me|us|you|him|her|them)$/i.test(m[1].trim())) return { role, brief: m[2].trim() }; }
    return null;
  }

  async chat(role, rawText, opts = {}) {
    const p = startupStaff(role);
    if (!p) return { ok: false, error: 'Unknown Startup World role ' + role };
    const text = cap(String(rawText || '').trim(), 1200);
    if (!text) return { ok: false, error: 'A message is required' };
    const mem = this.memoryOf(role);
    if (!opts.silent) this._push(mem.turns, { who: 'user', text: cap(text, 900), at: iso(), source: 'visitor' }, MAX_TURNS);
    const facts = this.extractFacts(role, text);

    /* A natural-language task assignment inside chat, e.g. addressed to the
       CEO: "ask marketing to research paid pilot demand". */
    const cmd = this._parseTaskCommand(text);
    if (cmd && cmd.brief && opts.allowTaskCommand !== false) {
      const assignerAllowed = [this.chiefRole(), this.coordinatorRole()].includes(role) || opts.allowAnyRoleCommand;
      if (assignerAllowed) {
        const res = await this.assignTask(cmd.role, cmd.brief, { requestedBy: 'visitor via ' + p.name, run: true, fast: true });
        const target = startupStaff(cmd.role);
        const reply = res.ok
          ? `Done — I've asked ${target.name} (${target.startupTitle}) to handle that as shared task ${res.task.id}. It is already ${res.task.status}: ${cap(String(res.deliverable || '').replace(/\s+/g, ' '), 220)}`
          : `I couldn't assign that: ${res.error}`;
        this._push(mem.turns, { who: 'npc', text: reply, at: iso(), source: 'task-dispatch' }, MAX_TURNS);
        this.logEvent('npc.chat', { role, name: p.name, intent: 'task-command', target: cmd.role, taskId: res.ok ? res.task.id : null, source: 'task-dispatch' });
        this.save(); this.emit();
        return { ok: true, role, name: p.name, room: p.startupRoom, text: reply, source: 'task-dispatch', model: null, task: res.ok ? { id: res.task.id, status: res.task.status, assignee: cmd.role, role: cmd.role, name: target.name, title: res.task.title } : null, voice: p.voice, memoryFacts: mem.facts.length };
      }
    }

    /* The CEO answers a company report request directly from the shared state. */
    if (role === 'ceo' && /\b(company report|status report|company status|report card|how is the company|company overview|give me (a )?report|full report|گزارش)\b/i.test(text)) {
      const report = await this.companyReport({ requestedBy: 'visitor' });
      const reply = report.text;
      this._push(mem.turns, { who: 'npc', text: reply, at: iso(), source: report.source }, MAX_TURNS);
      this.logEvent('npc.chat', { role, name: p.name, intent: 'company-report', reportId: report.id, source: report.source });
      this.save(); this.emit();
      return { ok: true, role, name: p.name, room: p.startupRoom, text: reply, source: report.source, model: report.model || null, reportId: report.id, voice: p.voice, memoryFacts: mem.facts.length };
    }

    const prompt = [
      'Authorised shared company context (role-scoped; do not assume sections you cannot see):', this.contextTextFor(role),
      '\nYour private memory (not shared with other colleagues):', this.personalMemoryText(role) || '(empty)',
      '\nVisitor message: ' + text,
      'Reply in character as ' + p.name + ' (' + p.startupTitle + '). Stay within the authorised context. If the visitor asks what you remember, use only your private memory.'
    ].join('\n');
    const res = await this.llmText({ role, system: this.systemPromptFor(role, 'chat'), prompt, temperature: 0.4, maxTokens: 700 });
    const reply = res.ok && res.text ? cap(res.text.trim(), 1200) : this.localReply(role, text);
    const source = res.ok ? this.providerId() : 'local';
    this._push(mem.turns, { who: 'npc', text: reply, at: iso(), source }, MAX_TURNS);
    if (facts.length) this._push(mem.notes, 'Learned from visitor: ' + facts.map((f) => f.text).join('; '), 20);
    this.logEvent('npc.chat', { role, name: p.name, intent: /\breport\b/i.test(text) ? 'report' : 'chat', source, model: res.model || null, facts: facts.length });
    if (/\b(report|status|progress)\b/i.test(text)) this._emote(role, 'reporting', 'Giving a status update to the visitor', 4200);
    else this._emote(role, 'collaborating', 'Talking with visitor', 4200);
    this.save(); this.emit();
    return { ok: true, role, name: p.name, room: p.startupRoom, text: reply, source, model: res.model || null, voice: p.voice, memoryFacts: mem.facts.length, sharedSections: this.allowedSections(role) };
  }

  /* ---------------- speech output: one voice profile per NPC ---------------- */
  _pickVoice(v) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
    let voices = [];
    try { voices = window.speechSynthesis.getVoices() || []; } catch (e) { voices = []; }
    if (!voices.length) return null;
    const lang = (v && v.lang) || 'en-US'; const base = lang.slice(0, 2).toLowerCase();
    let pool = voices.filter((x) => String(x.lang || '').toLowerCase().startsWith(base));
    if (!pool.length) pool = voices.filter((x) => String(x.lang || '').toLowerCase().startsWith('en'));
    if (!pool.length) return null;
    for (const hint of ((v && v.hints) || [])) {
      const hit = pool.find((x) => new RegExp(hint, 'i').test(x.name || ''));
      if (hit) return hit;
    }
    const gender = v && v.gender === 'male' ? /male|daniel|alex|fred|guy|david|george|mark/i : /female|samantha|victoria|karen|moira|aria|zira|susan|tessa/i;
    return pool.find((x) => gender.test(x.name || '')) || pool.find((x) => x.localService) || pool[0];
  }

  voiceCaps() {
    const supported = typeof window !== 'undefined' && 'speechSynthesis' in window;
    let count = 0; try { count = supported ? (window.speechSynthesis.getVoices() || []).length : 0; } catch (e) { count = 0; }
    return { supported, voices: count, note: supported ? (count ? count + ' system voices available' : 'system voices load lazily') : 'speechSynthesis unavailable — text chat still works' };
  }

  speak(role, text, opts = {}) {
    const p = startupStaff(role);
    if (!p) return Promise.resolve({ spoken: false, reason: 'unknown-role' });
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return Promise.resolve({ spoken: false, reason: 'unsupported' });
    const synth = window.speechSynthesis; const msg = cap(text, 1200);
    if (!msg) return Promise.resolve({ spoken: false, reason: 'empty' });
    if (this._speaking && this._speaking.utterance) { try { synth.cancel(); } catch (e) { /* noop */ } }
    const v = p.voice || {};
    return new Promise((resolve) => {
      let settled = false, started = false;
      let utt;
      try { utt = new SpeechSynthesisUtterance(msg); } catch (e) { resolve({ spoken: false, reason: 'unsupported' }); return; }
      utt.lang = v.lang || 'en-US'; utt.pitch = v.pitch ?? 1; utt.rate = v.rate ?? 1; utt.volume = opts.volume ?? 1;
      const voice = this._pickVoice(v); if (voice) utt.voice = voice;
      const est = Math.max(2600, Math.min(16000, msg.split(/\s+/).length * 430 + 1200));
      const emote = this._emote(role, 'collaborating', 'Speaking with visitor', est + 800);
      const liveCh = this.liveChar(role);
      if (liveCh) { attachSpeechTimeline(liveCh, msg, { rate: v.rate ?? 1 }); liveCh.talking = true; }
      this._speaking = { role, utterance: utt, until: Date.now() + est };
      this.logEvent('npc.speaking', { role, name: p.name, voice: voice ? voice.name : 'default', chars: msg.length });
      const finish = (result) => {
        if (settled) return; settled = true; clearTimeout(watch);
        if (liveCh && (!this._speaking || this._speaking.utterance === utt)) { clearSpeechTimeline(liveCh); liveCh.talking = false; }
        if (this._speaking && this._speaking.utterance === utt) this._speaking = null; resolve(result);
      };
      utt.onstart = () => {
        started = true;
        if (liveCh && liveCh.speechTimeline) liveCh.speechTimeline.startedAt = (typeof performance !== 'undefined' ? performance.now() : Date.now());
        if (opts.onStart) opts.onStart();
      };
      utt.onend = () => { if (opts.onEnd) opts.onEnd(); finish({ spoken: true, started: true, voice: voice ? voice.name : 'default', reason: 'ended' }); };
      utt.onerror = (ev) => { if (opts.onEnd) opts.onEnd(); finish({ spoken: started, started, voice: voice ? voice.name : 'default', reason: (ev && ev.error) || 'error' }); };
      const watch = setTimeout(() => { if (opts.onEnd) opts.onEnd(); finish({ spoken: started, started, voice: voice ? voice.name : 'default', reason: started ? 'timeout' : 'no-start' }); }, est + 6000);
      try { synth.speak(utt); } catch (e) { finish({ spoken: false, started: false, reason: 'speak-threw' }); }
    });
  }

  cancelSpeech() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) { try { window.speechSynthesis.cancel(); } catch (e) { /* noop */ } }
    if (this._speaking && this._speaking.role) { const ch = this.liveChar(this._speaking.role); if (ch) { clearSpeechTimeline(ch); ch.talking = false; } }
    this._speaking = null;
  }

  /* ---------------- room outputs bound to screens (05C) ---------------- */
  roomOutput(roomId, role = null) {
    return roomOutputs.get(roomId, role);
  }
  roomOutputs(role = null) {
    return roomOutputs.snapshot(role);
  }
  setRoomOutput(roomId, data, role = 'owner') {
    const res = roomOutputs.set(roomId, data, role);
    if (res.ok) {
      this.logEvent('room.output', { room: roomId, by: role, text: String((data && (data.text || data.value)) || '').slice(0, 140) });
      this.save(); this.emit();
    }
    return res;
  }
  clearRoomOutput(roomId, role = 'owner') {
    const res = roomOutputs.clear(roomId, role);
    if (res.ok) { this.save(); this.emit(); }
    return res;
  }

  /* ---------------- views ---------------- */
  staffSnapshot() {
    return STARTUP_STAFF.map((p) => {
      const task = this._currentTaskFor(p.id); const mem = this.memoryOf(p.id);
      const live = this.liveChar(p.id);
      const room = STARTUP_WORLD_ROOMS.find((r) => r.id === p.startupRoom) || {};
      const ws = this.work;
      const state = task ? (task.status === 'working' ? 'working' : task.status === 'submitted' || task.status === 'reviewing' ? 'verifying' : task.status === 'blocked' ? 'waiting' : task.status) : (ws && ws.workerState ? ws.workerState(p.id) : 'idle');
      return {
        id: p.id, name: p.name, callsign: p.callsign, profession: p.profession, title: p.startupTitle, roomId: p.startupRoom, roomName: room.name || p.startupRoom,
        model: p.persona && p.persona.model, persona: clone(p.persona), personality: clone(p.personality), expertise: p.expertise.slice(), goals: p.goals.slice(),
        voice: clone(p.voice), systemPrompt: p.systemPrompt, relationships: clone(p.relationships || []),
        memory: { facts: mem.facts.length, turns: mem.turns.length, notes: mem.notes.length },
        currentTask: task ? { id: task.id, title: task.title, status: task.status, role: task.assignee } : null,
        state, present: !!live, live: live ? { id: live.id, x: +live.x.toFixed(2), z: +live.z.toFixed(2), anim: live.anim ? live.anim.current : null, behaviour: live.sm ? live.sm.currentName : null } : null
      };
    });
  }

  roomsSnapshot() {
    return STARTUP_WORLD_ROOMS.map((r) => {
      const leads = (STARTUP_ROOM_STAFF[r.id] || []).map((p) => ({ role: p.id, name: p.name, title: p.startupTitle, present: !!this.liveChar(p.id), task: (() => { const t = this._currentTaskFor(p.id); return t ? { id: t.id, title: t.title, status: t.status } : null; })() }));
      return { id: r.id, name: r.name, short: r.short, tagline: r.tagline, description: r.description, builder: r.builder, accent: r.accent, leads, present: leads.filter((l) => l.present).map((l) => l.role) };
    });
  }

  snapshot() {
    const st = this._companyStats();
    const taskSnap = this.tasks ? this.tasks.snapshot() : { tasks: [], counts: {}, deliverables: 0, evidence: 0 };
    return {
      company: clone(this.shared.company), vision: this.shared.vision, mission: this.shared.mission,
      priorities: clone(this.shared.priorities), decisions: clone(this.shared.decisions), products: clone(this.shared.products),
      budget: clone(this.shared.budget), businessPlan: clone(this.shared.businessPlan), customers: clone(this.shared.customers), market: clone(this.shared.market),
      resources: clone(this.shared.resources || {}),
      documents: clone(this.shared.documents), knowledge: taskSnap.knowledge ? clone(taskSnap.knowledge) : { count: 0, items: [] },
      rooms: this.roomsSnapshot(), staff: this.staffSnapshot(),
      tasks: { counts: taskSnap.counts, total: st.tasks.total, completed: st.tasks.completed, open: st.tasks.open, deliverables: st.tasks.deliverables, evidence: st.tasks.evidence, recent: taskSnap.tasks.slice(-14).map((t) => ({ id: t.id, title: t.title, status: t.status, assignee: t.assignee, parent: t.parent, evidence: t.evidence.length, deliverables: t.deliverables.length })) },
      workflow: this.workflow ? clone(this.workflow) : null, workflowRunning: !!(this.workflow && this.workflow.status === 'running'),
      reports: this.reports.slice(-5).map((r) => ({ id: r.id, kind: r.kind, title: r.title, iso: r.iso, source: r.source, model: r.model || null })).reverse(),
      latestReport: this.reports.length ? clone(this.reports[this.reports.length - 1]) : null,
      conversations: this.conversations.slice(-12).map((c) => ({ id: c.id, topic: c.topic, roles: c.roles, names: c.names, at: c.at, iso: c.iso, source: c.source, inRoom: c.inRoom, eventId: c.eventId, eventStatus: c.eventStatus, lines: c.lines })).reverse(),
      events: this.events.slice(-24).reverse(),
      ai: this.aiStatus(), blueprint: this.blueprintSummary(), voice: this.voiceCaps(), speaking: this._speaking ? { role: this._speaking.role, until: this._speaking.until } : null,
      liveStaff: this.liveStaff(), counters: clone(this.counters)
    };
  }

  /* ---------------- read helpers for the UI ---------------- */
  conversationsFor(role) { return this.conversations.filter((c) => c.roles.includes(role)).slice(-6).map((c) => ({ id: c.id, topic: c.topic, roles: c.roles, names: c.names, iso: c.iso, inRoom: c.inRoom, lines: c.lines })); }
  memSummary(role) { const m = this.memoryOf(role); return { role, facts: clone(m.facts), notes: m.notes.slice(-6), turns: m.turns.length }; }
}

export { STARTUP_STAFF_MAP, STARTUP_ROOM_ROLES, STARTUP_ROOM_STAFF };
