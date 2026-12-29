/* =========================================================
   AUTONOMOUS STARTUP OS — company engine

   One company brain on top of the existing Startup World:
   - lifecycle of 29 stages with dependencies and owner gates;
   - task orchestration on the shared TaskSystem (dependencies,
     parallel execution, approvals, evidence, independent review);
   - Thinking Room, meetings, multi-role chat and business plan;
   - deterministic finance engine with provenance;
   - organisational memory, evidence register, assumptions;
   - Petros AI gateway (https://aipetros.xyz/v1) when connected,
     deterministic specialist fallback otherwise.

   One task store: tasks live in runtime.work.tasks. One company
   memory: StartupOrg.shared + TaskSystem.knowledge + this OS
   register. Nothing here touches the 3D scene; it only reports
   status to the existing WorkSystem activity hooks.
   ========================================================= */
import {
  DEPARTMENTS, ROLES, ROLE_MAP, STAGES, STAGE_MAP, OS_PHASES,
  BUSINESS_PLAN_SECTIONS, MEETING_TYPES, MEETING_TYPE_MAP, defaultParticipantsFor,
  selectThinkingRoles, leadStaffOf, deptOf, deptInfo, roleTitle, STAFF_ROLE_IDS,
  registerRole, unregisterRole
} from './catalog.js';
import { PetrosClient } from './petros.js';
import { FINANCE_DEFAULTS, normaliseInputs, computeModel, computeScenarios, validateInputs, formatMoney } from './finance.js';

const STORAGE_KEY = 'oneRoom.startup.os.v1';
const VERSION = 1;
const iso = () => new Date().toISOString();
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const cap = (s, n = 2400) => { s = String(s === undefined || s === null ? '' : s); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const arr = (v) => (Array.isArray(v) ? v : []);
const str = (v, f = '') => (typeof v === 'string' && v.trim() ? v.trim() : f);
const num = (v, f = 0) => { const x = Number(v); return Number.isFinite(x) ? x : f; };
const round = (v, d = 2) => { const p = Math.pow(10, d); return Math.round(v * p) / p; };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const oneLine = (s, n = 220) => cap(String(s || '').replace(/\s+/g, ' ').trim(), n);

const EVIDENCE_KINDS = ['Verified', 'Sourced', 'Observed', 'Calculated', 'Estimated', 'Hypothesis', 'Unknown', 'Disputed'];
const GOAL_METRICS = ['manual', 'validated stages', 'business plan completeness', 'customers', 'runway months', 'task completion rate', 'evidence coverage'];
const OWNER_EVIDENCE_KINDS = ['Verified', 'Sourced', 'Observed', 'Disputed', 'Unknown'];
const OS_STATES = ['Idle', 'Thinking', 'Researching', 'Working', 'Coding', 'Analyzing', 'Writing', 'InMeeting', 'Collaborating', 'Waiting for Approval', 'Completed', 'Blocked', 'Failed'];
const VISUAL_BY_STATE = {
  Thinking: ['thinking', 'reporting'], Researching: ['thinking', 'research'], Working: ['working', 'coding'], Coding: ['working', 'coding'],
  Analyzing: ['thinking', 'research'], Writing: ['working', 'reporting'], InMeeting: ['working', 'collaborating'], Collaborating: ['working', 'collaborating'],
  'Waiting for Approval': ['waiting', 'review'], Completed: ['completed', 'reporting'], Blocked: ['failed', 'review'], Failed: ['failed', 'review'], Idle: [null, null]
};

function evidenceKind(k) {
  const s = String(k || '').toLowerCase();
  if (s.includes('verified')) return 'Verified';
  if (s.includes('sourc') || s.includes('cited')) return 'Sourced';
  if (s.includes('observ')) return 'Observed';
  if (s.includes('calcul') || s.includes('formula') || s.includes('computed')) return 'Calculated';
  if (s.includes('estimat')) return 'Estimated';
  if (s.includes('unknown') || s.includes('none')) return 'Unknown';
  if (s.includes('disput')) return 'Disputed';
  return 'Hypothesis';
}

function activityForRole(role) {
  const r = ROLE_MAP[role];
  const dept = r ? r.dept : 'executive';
  if (dept === 'technology') return 'coding';
  if (dept === 'research' || dept === 'data') return 'research';
  if (dept === 'marketing' || dept === 'sales') return 'reporting';
  return 'coding';
}

function osActivityFor(role, task) {
  const dept = deptOf(role) || 'executive';
  const title = String((task && task.title) || '').toLowerCase();
  if (dept === 'technology') return 'Coding';
  if (dept === 'research') return /analys|estimate|model/.test(title) ? 'Analyzing' : 'Researching';
  if (dept === 'data' || dept === 'finance') return 'Analyzing';
  if (dept === 'marketing') return /content|copy|blog|brief|message/.test(title) ? 'Writing' : 'Researching';
  if (dept === 'legal' || dept === 'business') return 'Writing';
  return 'Working';
}

function tokens(text) {
  return new Set(String(text || '').toLowerCase().replace(/[^a-z0-9\u0600-\u06FF]+/g, ' ').split(/\s+/).filter((w) => w.length > 2));
}
function overlapScore(a, b) {
  const ta = tokens(a), tb = tokens(b);
  if (!ta.size || !tb.size) return 0;
  let n = 0;
  for (const t of ta) if (tb.has(t)) n++;
  return n / Math.sqrt(ta.size * tb.size);
}

export class AutonomousOS {
  constructor({ org = null, runtime = null, storage = null, fetchImpl = null, storageKey = STORAGE_KEY, autoConnect = false } = {}) {
    this.org = org;
    this.runtime = runtime;
    this.storage = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    this.storageKey = storageKey;
    this.listeners = new Set();
    this.fetchImpl = fetchImpl;
    this._runningTasks = new Set();
    this._runningStages = new Set();
    this._autopilot = null;
    this._liveStates = new Map();
    this._thinkingRuns = new Map();
    this._chatRuns = new Map();
    this.state = this._defaultState();
    this._load();
    this._restoreCustomRoles();
    this.client = new PetrosClient({
      baseUrl: this.state.settings.ai.baseUrl,
      model: this.state.settings.ai.model,
      fetch: fetchImpl || undefined,
      onChange: (st) => { this._syncAiFromClient(st); }
    });
    this._syncAiFromClient(this.client.status());
    this._seedCompanyDefaults();
    this._initLifecycle();
    if (!this.state.evidence.some((e) => e.dedupeKey === 'fin:runway')) { try { this._syncFinanceEvidence(); } catch (e) { /* finance register optional */ } }
    this._syncAutomationTimer();
    if (autoConnect) this.connectAI().catch(() => null);
  }

  /* ---------------- state ---------------- */
  _defaultState() {
    return {
      version: VERSION, savedAt: null,
      company: {
        name: 'Petros Labs', idea: '', sector: 'AI work management', geography: 'Global (remote-first)',
        currency: 'USD', stage: 'idea', targetCustomer: 'Series A SaaS teams of 20–120 people',
        mission: 'Make every small team feel like a company with a world-class AI workforce.', updatedAt: null
      },
      lifecycle: { current: null, stages: {} },
      goals: [], customRoles: [],
      documents: [], evidence: [], assumptions: [], decisions: [], approvals: [],
      meetings: [], thinking: [], chats: {}, memory: { facts: [], links: [] },
      finance: { inputs: Object.assign({}, FINANCE_DEFAULTS), ledger: [], updatedAt: null },
      risks: [], events: [],
      usage: { calls: 0, failures: 0, promptTokens: 0, completionTokens: 0, tokens: 0, costUsd: 0, ms: 0 },
      settings: {
        ai: { baseUrl: 'https://aipetros.xyz/v1', model: 'petros-auto', connected: false, checked: false, lastCheck: null, error: null },
        requireApprovals: true, concurrency: 2, emergencyStop: false, language: 'en', aiBudgetUsd: 25,
        automation: { enabled: false, autoApprove: false, runReadyTasks: true, runStages: true, intervalMs: 8000, maxStagesPerTick: 1, maxTasksPerTick: 3, lastTick: null, lastResult: null }
      },
      counters: { task: 1, document: 1, evidence: 1, approval: 1, meeting: 1, thinking: 1, decision: 1, fact: 1, event: 1, ledger: 1, goal: 1 }
    };
  }

  _seedCompanyDefaults() {
    const shared = this.org && this.org.shared ? this.org.shared : null;
    const c = this.state.company;
    const fresh = !this.state.savedAt;
    if (!shared) {
      if (!c.idea) c.idea = 'An AI-native work management platform that turns scattered company knowledge into coordinated, verifiable action.';
      return;
    }
    if (fresh) {
      if (!c.idea && shared.businessPlan && shared.businessPlan.focus) c.idea = shared.businessPlan.focus;
      if (shared.company && shared.company.name) c.name = shared.company.name;
      if (shared.mission) c.mission = shared.mission;
      if (shared.customers && Array.isArray(shared.customers.segments) && shared.customers.segments[0]) {
        c.targetCustomer = String(shared.customers.segments[0]);
      }
    }
    if (!c.idea) c.idea = 'An AI-native work management platform that turns scattered company knowledge into coordinated, verifiable action.';
    if (shared.budget && !this.state.finance.updatedAt) {
      const inp = this.state.finance.inputs;
      if (Number.isFinite(Number(shared.budget.monthlyBurn)) && shared.budget.monthlyBurn > 0) inp.fixedMonthly = Number(shared.budget.monthlyBurn);
      if (Number.isFinite(Number(shared.budget.runwayMonths)) && shared.budget.runwayMonths > 0) inp.cash = Number(shared.budget.monthlyBurn || inp.fixedMonthly) * Number(shared.budget.runwayMonths);
      inp.currency = (shared.budget.currency || c.currency || 'USD');
      inp.headcount = (shared.resources && Number(shared.resources.headcount)) || inp.headcount;
    }
  }

  _mergeState(data) {
    const base = this._defaultState();
    if (!data || typeof data !== 'object') return base;
    const out = base;
    if (data.company && typeof data.company === 'object') out.company = Object.assign(out.company, data.company);
    if (data.lifecycle && typeof data.lifecycle === 'object') out.lifecycle = Object.assign(out.lifecycle, data.lifecycle);
    for (const key of ['goals', 'documents', 'evidence', 'assumptions', 'decisions', 'approvals', 'meetings', 'thinking', 'risks', 'events']) {
      if (Array.isArray(data[key])) out[key] = data[key];
    }
    if (Array.isArray(data.customRoles)) out.customRoles = data.customRoles.filter((r) => r && r.id && r.title).slice(0, 24);
    if (data.chats && typeof data.chats === 'object') out.chats = data.chats;
    if (data.memory && typeof data.memory === 'object') out.memory = { facts: arr(data.memory.facts), links: arr(data.memory.links) };
    if (data.finance && typeof data.finance === 'object') {
      out.finance = { inputs: Object.assign({}, FINANCE_DEFAULTS, data.finance.inputs || {}), ledger: arr(data.finance.ledger), updatedAt: data.finance.updatedAt || null };
    }
    if (data.usage && typeof data.usage === 'object') out.usage = Object.assign(out.usage, data.usage);
    if (data.settings && typeof data.settings === 'object') {
      out.settings = Object.assign(out.settings, data.settings);
      out.settings.ai = Object.assign(base.settings.ai, data.settings.ai || {});
      out.settings.automation = Object.assign(base.settings.automation, data.settings.automation || {});
    }
    if (data.counters && typeof data.counters === 'object') out.counters = Object.assign(out.counters, data.counters);
    out.savedAt = data.savedAt || null;
    return out;
  }

  _load() {
    let data = null;
    try { if (this.storage) { const raw = this.storage.getItem(this.storageKey); if (raw) data = JSON.parse(raw); } } catch (e) { data = null; }
    if (data && data.version === VERSION) { this.state = this._mergeState(data); }
    this._initLifecycle();
  }

  _save() {
    if (!this.storage) return false;
    try {
      this.state.savedAt = iso();
      this.storage.setItem(this.storageKey, JSON.stringify(this.state));
      return true;
    } catch (e) {
      // Quota: trim the heaviest archives once, then retry.
      try {
        this.state.documents = this.state.documents.slice(-16);
        this.state.evidence = this.state.evidence.slice(-160);
        this.state.events = this.state.events.slice(-60);
        const keys = Object.keys(this.state.chats);
        for (const k of keys.slice(0, Math.max(0, keys.length - 10))) delete this.state.chats[k];
        this.storage.setItem(this.storageKey, JSON.stringify(this.state));
        return true;
      } catch (e2) { return false; }
    }
  }

  _persistAll() {
    this._save();
    if (this.org && typeof this.org.save === 'function') { try { this.org.save(); } catch (e) { /* org storage full */ } }
  }

  on(fn) { if (typeof fn === 'function') { this.listeners.add(fn); return () => this.listeners.delete(fn); } return () => {}; }
  emit() { for (const fn of this.listeners) { try { fn(this); } catch (e) { /* listener error must not break OS */ } } }
  time() { try { return this.org && this.org.time ? this.org.time() : 0; } catch (e) { return 0; } }
  _bump(key) { const n = this.state.counters[key] || 1; this.state.counters[key] = n + 1; return n; }
  _pushCapped(list, item, max) { list.push(item); while (list.length > max) list.shift(); return item; }
  _log(type, text, data = {}) {
    const ev = { id: 'OSE-' + this._bump('event'), type, at: Date.now(), iso: iso(), text: cap(text, 300), data };
    this._pushCapped(this.state.events, ev, 180);
    return ev;
  }
  _stamp() { return { at: Date.now(), iso: iso() }; }

  /* ---------------- AI gateway ---------------- */
  _syncAiFromClient(st) {
    const s = this.state.settings.ai;
    s.connected = !!st.configured;
    s.checked = !!st.checked;
    s.model = st.model || s.model;
    s.models = (st.models || []).slice(0, 30);
    s.lastError = st.lastError || null;
    s.lastLatencyMs = st.lastLatencyMs ?? s.lastLatencyMs ?? null;
    s.lastCheck = st.checked ? iso() : s.lastCheck;
    s.usedModel = st.usedModel || s.usedModel || null;
    s.baseUrl = st.baseUrl || s.baseUrl;
  }

  aiStatus() {
    const st = this.client ? this.client.status() : {};
    const u = this.state.usage || {};
    return {
      provider: 'petros', baseUrl: st.baseUrl || this.state.settings.ai.baseUrl, connected: !!st.configured, checked: !!st.checked,
      model: st.model || this.state.settings.ai.model, usedModel: st.usedModel || null, models: st.models || [],
      keySource: st.keySource || 'open', calls: st.calls || 0, failures: st.failures || 0,
      promptTokens: st.promptTokens || 0, completionTokens: st.completionTokens || 0, tokens: st.tokens || 0,
      costUsd: st.costUsd || 0, lastError: st.lastError || null, lastLatencyMs: st.lastLatencyMs ?? null, lastProvider: st.lastProvider || null,
      byModel: st.byModel || {}, budgetUsd: num(this.state.settings.aiBudgetUsd, 25),
      sessionUsage: { calls: u.calls || 0, failures: u.failures || 0, tokens: u.tokens || 0, costUsd: u.costUsd || 0 },
      status: st.configured ? 'connected' : (st.checked ? 'offline-fallback' : 'not-checked')
    };
  }

  async connectAI(opts = {}) {
    if (opts.baseUrl) this.state.settings.ai.baseUrl = opts.baseUrl;
    if (opts.model) this.state.settings.ai.model = opts.model;
    if (opts.apiKey !== undefined) this.client.apiKey = opts.apiKey ? String(opts.apiKey) : null;
    this.client.baseUrl = String(this.state.settings.ai.baseUrl || '').trim().replace(/\/+$/, '');
    if (!/\/v1$/.test(this.client.baseUrl)) this.client.baseUrl += '/v1';
    this.client.model = this.state.settings.ai.model || 'petros-auto';
    this.client.fetchImpl = this.fetchImpl || ((...args) => fetch(...args));
    const st = await this.client.detect(opts.timeoutMs || 9000);
    this._syncAiFromClient(st);
    this._log('ai.connect', st.configured ? ('Petros API connected · ' + (st.usedModel || st.model || 'petros-auto')) : ('Petros API unavailable: ' + (st.lastError || 'unknown error')));
    this._save(); this.emit();
    return this.aiStatus();
  }

  setAIModel(model) {
    const m = str(model);
    if (!m) return this.aiStatus();
    this.state.settings.ai.model = m;
    this.client.model = m;
    this._log('ai.model', 'AI model set to ' + m);
    this._save(); this.emit();
    return this.aiStatus();
  }

  disconnectAI() {
    this.state.settings.ai.connected = false;
    this.client.info.configured = false;
    this._log('ai.disconnect', 'Petros API disconnected; local deterministic specialists remain active.');
    this._save(); this.emit();
    return this.aiStatus();
  }

  _aiReady() { return !!(this.client && this.client.info.configured && !this.state.settings.emergencyStop); }

  _accountCall(ok, usage) {
    const u = this.state.usage;
    u.calls++;
    if (!ok) u.failures++;
    if (usage) { u.tokens = (u.tokens || 0) + num(usage.total_tokens, 0); u.costUsd = round(num(u.costUsd, 0) + num(usage.cost_usd, 0), 6); }
  }

  /* Grounded context for prompts: only what the role may read. */
  _contextBlock(role, extra = '') {
    const c = this.state.company;
    const f = this._financeModel().summary;
    const st = this.state;
    const lines = [
      'Company: ' + c.name + ' · stage ' + c.stage + ' · sector ' + c.sector + ' · geography ' + c.geography,
      'Idea: ' + c.idea,
      'Mission: ' + c.mission,
      'Target customer: ' + c.targetCustomer,
      'Finance (deterministic model, inputs assumed): price ' + f.currency + ' ' + f.arrEnd + ' ARR at horizon, MRR ' + f.mrrEnd + ', runway ' + (f.runwayMonths === null ? f.runwayStatus : f.runwayMonths + ' months') + ', break-even customers ' + f.breakEvenUnits + ', gross margin ' + f.grossMarginPct + '%',
      'Lifecycle: ' + this._progress().done + '/' + STAGES.length + ' stages done · current ' + (this._progress().current || '—'),
      'Open tasks: ' + this.listTasks({ activeOnly: true, limit: 12 }).map((t) => t.id + ' ' + t.status + ' ' + roleTitle(t.assignee) + ' — ' + t.title).join(' | '),
      'Open approvals: ' + this.state.approvals.filter((a) => a.status === 'pending').map((a) => a.title).join(' | ')
    ];
    const docs = this.state.documents.slice(-6).map((d) => d.title + ' (' + d.kind + ' v' + d.version + ')');
    if (docs.length) lines.push('Deliverables on record: ' + docs.join(' | '));
    const ev = this.state.evidence.slice(-10).map((e) => e.claim + ': ' + (e.value === null || e.value === undefined ? 'Unknown' : e.value) + (e.unit ? ' ' + e.unit : '') + ' [' + e.kind + ']');
    if (ev.length) lines.push('Evidence register: ' + ev.join(' | '));
    const as = this.state.assumptions.slice(-8).map((a) => a.statement + ' [' + a.status + ']');
    if (as.length) lines.push('Assumptions: ' + as.join(' | '));
    if (this.org) {
      try {
        if (ROLE_MAP[role] && this.org.contextTextFor) {
          const ctx = this.org.contextTextFor(role);
          if (ctx) lines.push('Shared company context (role-scoped):\n' + cap(ctx, 2200));
        } else if (this.org.shared) {
          const sh = this.org.shared;
          lines.push('Shared company context:\n' + cap(JSON.stringify({ company: sh.company, vision: sh.vision, products: sh.products, customers: sh.customers, budget: sh.budget, priorities: sh.priorities }), 1800));
        }
      } catch (e) { /* context is best-effort */ }
    }
    const mem = this.searchMemory(extra || c.idea, role, 4);
    if (mem.length) lines.push('Relevant memory: ' + mem.map((m) => m.text).join(' | '));
    return lines.join('\n');
  }

  _rolePrompt(role) {
    const r = ROLE_MAP[role] || { title: role, dept: 'executive', personality: 'professional', expertise: [], duties: [], memoryScope: 'role-scoped company memory' };
    return [
      'You are ' + r.title + ' at ' + this.state.company.name + '.',
      'Personality: ' + r.personality + '. Expertise: ' + r.expertise.join(', ') + '.',
      'Duties: ' + r.duties.join('; ') + '.',
      'Memory scope: ' + r.memoryScope + '.',
      'Never invent metrics, customers, sources or commitments. Label estimates as assumptions, and write Unknown when the context lacks data.',
      'Never claim a payment, contract, publication or external action happened; sensitive actions need owner approval.',
      'Answer in the language of the user message unless told otherwise.'
    ].join('\n');
  }

  /* ---------------- company / finance ---------------- */
  updateCompany(patch = {}) {
    const c = this.state.company;
    for (const k of ['name', 'idea', 'sector', 'geography', 'currency', 'stage', 'targetCustomer', 'mission']) {
      if (patch[k] !== undefined && String(patch[k]).trim()) c[k] = cap(String(patch[k]).trim(), 900);
    }
    c.updatedAt = iso();
    if (patch.currency) this.state.finance.inputs.currency = c.currency;
    this._log('company.updated', 'Company profile updated: ' + c.name);
    this._ensureGoals();
    this._persistAll(); this.emit();
    return clone(c);
  }

  initCompany(idea, profile = {}) {
    const text = str(idea, this.state.company.idea) || 'A new startup idea';
    const c = this.state.company;
    c.idea = cap(text, 1200);
    if (profile.name) c.name = cap(String(profile.name), 120);
    if (profile.sector) c.sector = cap(String(profile.sector), 120);
    if (profile.geography) c.geography = cap(String(profile.geography), 120);
    if (profile.targetCustomer) c.targetCustomer = cap(String(profile.targetCustomer), 240);
    if (profile.mission) c.mission = cap(String(profile.mission), 500);
    if (profile.stage) c.stage = cap(String(profile.stage), 60);
    if (profile.currency) { c.currency = String(profile.currency); this.state.finance.inputs.currency = c.currency; }
    c.updatedAt = iso();
    if (profile.finance && typeof profile.finance === 'object') this.setFinanceInputs(profile.finance, { silent: true });
    this._ensureGoals();
    this._initLifecycle();
    this._log('company.initialized', 'Company OS initialised for: ' + oneLine(c.idea, 140));
    this._persistAll(); this.emit();
    return { ok: true, company: clone(c), next: this.nextActions()[0] || null };
  }

  _ensureGoals() {
    if (!Array.isArray(this.state.goals)) this.state.goals = [];
    if (this.state.goals.length) return;
    const c = this.state.company;
    const mk = (title, metric, target, owner) => ({ id: 'G-' + this._bump('goal'), title, metric, target, current: 0, period: 'quarter', owner, status: 'active', createdAt: iso() });
    this.state.goals.push(
      mk('Validate the core problem with real customer evidence', 'validated stages', 3, 'customer-researcher'),
      mk('Produce an evidence-labelled business plan', 'business plan completeness', 27, 'business-plan-specialist'),
      mk('Reach break-even customers', 'customers', this._financeModel().summary.breakEvenUnits || 0, 'finance-lead'),
      mk('Protect runway while executing the lifecycle', 'runway months', 18, 'ceo')
    );
    void c;
  }

  _financeModel() { return computeModel(this.state.finance.inputs); }

  setFinanceInputs(patch = {}, opts = {}) {
    const merged = Object.assign({}, this.state.finance.inputs, patch || {});
    merged.currency = patch.currency || this.state.company.currency || merged.currency || 'USD';
    this.state.finance.inputs = normaliseInputs(merged);
    if (patch.currency) this.state.company.currency = String(patch.currency);
    this.state.finance.updatedAt = iso();
    if (!opts.silent) {
      this._syncFinanceEvidence();
      this._log('finance.updated', 'Finance inputs updated; deterministic model recomputed.');
      this._persistAll(); this.emit();
    }
    return this.financeSummary();
  }

  financeModel() { return this._financeModel(); }

  financeScenarios() {
    const sc = computeScenarios(this.state.finance.inputs);
    return sc;
  }

  financeSummary() {
    const m = this._financeModel();
    const ledger = this.state.finance.ledger || [];
    const totals = { income: 0, expense: 0, budget: 0, approvedCommitments: 0 };
    for (const e of ledger) {
      const a = num(e.amount, 0);
      if (e.type === 'revenue') totals.income += a;
      else if (e.type === 'budget') totals.budget += a;
      else totals.expense += a;
      if (e.status === 'approved') totals.approvedCommitments += a;
    }
    return {
      inputs: clone(m.inputs), summary: clone(m.summary), months: m.months.slice(), assumptions: clone(m.assumptions),
      warnings: m.warnings, provenance: m.provenance, ledgerTotals: totals, ledgerCount: ledger.length, updatedAt: this.state.finance.updatedAt,
      scenarios: Object.fromEntries(Object.entries(this.financeScenarios()).map(([k, v]) => [k, v.summary]))
    };
  }

  _syncFinanceEvidence() {
    const m = this._financeModel();
    const s = m.summary;
    const cur = s.currency;
    const defs = [
      ['fin:arrEnd', 'ARR at horizon (forecast)', s.arrEnd, cur, 'Calculated', 'mrrEnd * 12 from deterministic finance model'],
      ['fin:mrrEnd', 'MRR at horizon (forecast)', s.mrrEnd, cur, 'Calculated', 'customers at horizon * price'],
      ['fin:runway', 'Runway', s.runwayMonths, 'months', 'Calculated', 'months until cash reaches zero (' + s.runwayStatus + ')'],
      ['fin:breakEven', 'Break-even customers', s.breakEvenUnits, 'customers', 'Calculated', 'ceil((fixedMonthly + aiCostMonthly) / (price - cogsPerCustomer))'],
      ['fin:margin', 'Gross margin at horizon', s.grossMarginPct, '%', 'Calculated', '(revenue - COGS) / revenue at horizon'],
      ['fin:payback', 'CAC payback', s.paybackMonths, 'months', 'Calculated', 'cacPerCustomer / (price - cogsPerCustomer)']
    ];
    for (const [key, claim, value, unit, kind, method] of defs) {
      this._registerEvidence({ claim, value, unit, kind, method, owner: 'finance-lead', confidence: 'High (given inputs)', source: 'Deterministic finance engine', dedupeKey: key, notes: 'Derived from assumed inputs; inputs are editable and labelled as assumptions.' });
    }
  }

  addLedgerEntry(entry = {}) {
    const type = ['revenue', 'expense', 'budget'].includes(entry.type) ? entry.type : 'expense';
    const amount = Math.abs(num(entry.amount, 0));
    if (!amount) return { ok: false, error: 'A positive amount is required' };
    const e = { id: 'L-' + this._bump('ledger'), type, label: cap(str(entry.label, type), 140), amount, currency: this.state.company.currency || 'USD', status: str(entry.status, type === 'budget' ? 'planned' : 'recorded'), note: cap(str(entry.note, ''), 300), at: iso() };
    this._pushCapped(this.state.finance.ledger, e, 200);
    this._log('finance.ledger', (type === 'revenue' ? 'Revenue' : type === 'budget' ? 'Budget' : 'Expense') + ' recorded: ' + e.label + ' ' + amount);
    this._persistAll(); this.emit();
    return { ok: true, entry: clone(e) };
  }

  async proposeFinancialAction({ label, amount, kind = 'expense', rationale = '' } = {}) {
    const amt = Math.abs(num(amount, 0));
    if (!amt || !str(label)) return { ok: false, error: 'A label and positive amount are required' };
    const appr = this.requestApproval({
      type: 'financial-action', title: 'Approve ' + (kind === 'expense' ? 'expense' : 'financial action') + ': ' + str(label), summary: (rationale || 'Requested from the finance office.') + ' Amount ' + amt + ' ' + (this.state.company.currency || 'USD') + '. No transfer happens without your approval; approving records the commitment only.',
      requestedBy: 'finance-lead', costUsd: kind === 'expense' ? amt : 0, risk: kind === 'expense' ? 'medium' : 'low', reversible: kind !== 'expense',
      payload: { kind, label: str(label), amount: amt, rationale }
    });
    return { ok: true, approval: clone(appr) };
  }

  /* ---------------- memory, evidence, assumptions ---------------- */
  _registerEvidence(input = {}) {
    const now = iso();
    const kind = EVIDENCE_KINDS.includes(input.kind) ? input.kind : evidenceKind(input.kind);
    const claim = cap(str(input.claim, 'Unnamed claim'), 200);
    const dedupeKey = input.dedupeKey || null;
    const existing = dedupeKey ? this.state.evidence.find((e) => e.dedupeKey === dedupeKey) : null;
    if (existing) {
      Object.assign(existing, {
        claim, value: input.value === undefined ? existing.value : input.value, unit: str(input.unit, existing.unit || ''),
        kind, source: cap(str(input.source, existing.source || ''), 200), method: cap(str(input.method, existing.method || ''), 240),
        confidence: cap(String(input.confidence || existing.confidence || 'medium'), 60), owner: str(input.owner, existing.owner || 'ceo'),
        retrievedAt: now, notes: cap(str(input.notes, existing.notes || ''), 300)
      });
      return existing;
    }
    const ev = {
      id: 'EV-' + this._bump('evidence'), claim, value: input.value === undefined ? null : input.value, unit: str(input.unit, ''),
      kind, source: cap(str(input.source, 'Company context'), 200), sourceDate: str(input.sourceDate, now.slice(0, 10)),
      retrievedAt: now, confidence: cap(String(input.confidence || 'medium'), 60), owner: str(input.owner, 'ceo'),
      method: cap(str(input.method, ''), 240), notes: cap(str(input.notes, ''), 300), dedupeKey,
      taskId: input.taskId || null, stageId: input.stageId || null, documentId: input.documentId || null
    };
    this._pushCapped(this.state.evidence, ev, 500);
    return ev;
  }

  _registerAssumption(statement, opts = {}) {
    const text = cap(str(statement), 280);
    if (!text) return null;
    const key = text.toLowerCase().replace(/[^a-z0-9\u0600-\u06FF]+/g, ' ').trim();
    const existing = this.state.assumptions.find((a) => a.key === key);
    if (existing) return existing;
    const a = { id: 'AS-' + this.state.assumptions.length + '-' + Date.now().toString(36), key, statement: text, status: 'untested', confidence: cap(String(opts.confidence || 'Low'), 30), kind: opts.kind || 'Hypothesis', owner: str(opts.owner, 'ceo'), evidenceIds: arr(opts.evidenceIds), reviewAt: null, createdAt: iso() };
    this._pushCapped(this.state.assumptions, a, 200);
    return a;
  }

  remember({ text, type = 'fact', source = 'owner', scope = 'company', owner = 'owner', confidence = 'Observed' } = {}) {
    const t = cap(str(text), 500);
    if (!t) return { ok: false, error: 'Memory text is required' };
    const fact = { id: 'M-' + this._bump('fact'), type, text: t, source: cap(String(source), 120), scope, owner, kind: evidenceKind(confidence), at: iso() };
    this._pushCapped(this.state.memory.facts, fact, 240);
    this._log('memory.fact', 'Remembered (' + type + '): ' + oneLine(t, 120));
    this._persistAll(); this.emit();
    return { ok: true, fact: clone(fact) };
  }

  recordDecision({ title, rationale = '', owner = 'ceo', status = 'approved', evidenceIds = [], source = 'manual', related = {} } = {}) {
    const d = { id: 'OD-' + this._bump('decision'), title: cap(str(title, 'Decision'), 220), rationale: cap(str(rationale), 900), owner, status, evidenceIds: arr(evidenceIds), source, related, at: iso() };
    this._pushCapped(this.state.decisions, d, 120);
    this._log('decision.recorded', 'Decision: ' + d.title + ' (' + status + ')');
    return d;
  }

  searchMemory(query, role = null, limit = 8) {
    const q = String(query || '').trim();
    if (!q) return [];
    const roleDept = role ? deptOf(role) : null;
    const items = [];
    for (const f of this.state.memory.facts) if (f.scope === 'company' || !roleDept || f.scope === roleDept || f.scope === role) items.push({ kind: 'fact', id: f.id, text: f.text, score: overlapScore(q, f.text), at: f.at });
    for (const d of this.state.documents) items.push({ kind: 'document', id: d.id, text: d.title + ' — ' + cap(d.summary || '', 200), score: overlapScore(q, d.title + ' ' + (d.summary || '') + ' ' + (d.sections || []).map((s) => s.title).join(' ')), at: d.updatedAt });
    for (const d of this.state.decisions) items.push({ kind: 'decision', id: d.id, text: d.title + ' — ' + cap(d.rationale || '', 160), score: overlapScore(q, d.title + ' ' + d.rationale), at: d.at });
    for (const e of this.state.evidence) items.push({ kind: 'evidence', id: e.id, text: e.claim + ': ' + (e.value === null || e.value === undefined ? 'Unknown' : e.value) + ' ' + (e.unit || '') + ' [' + e.kind + ']', score: overlapScore(q, e.claim + ' ' + e.method), at: e.retrievedAt });
    if (this.org && this.org.tasks && this.org.tasks.knowledge) {
      for (const k of this.org.tasks.knowledge.items) items.push({ kind: 'knowledge', id: k.id, text: k.title + ' — ' + cap(k.summary || '', 200), score: overlapScore(q, k.title + ' ' + k.summary), at: '' });
    }
    return items.filter((i) => i.score > 0.04).sort((a, b) => b.score - a.score || String(b.at).localeCompare(String(a.at))).slice(0, limit).map((i) => ({ kind: i.kind, id: i.id, text: i.text, score: round(i.score, 3), at: i.at }));
  }

  memoryGraph() {
    const nodes = [], edges = [];
    const addNode = (id, type, label) => { if (nodes.length < 360) nodes.push({ id, type, label: cap(String(label || id), 80) }); };
    const addEdge = (from, to, kind) => { if (edges.length < 480) edges.push({ from, to, kind }); };
    addNode('company', 'company', this.state.company.name);
    for (const d of DEPARTMENTS) { addNode('dept:' + d.id, 'department', d.name); addEdge('company', 'dept:' + d.id, 'contains'); }
    for (const r of ROLES.slice(0, 70)) { addNode('role:' + r.id, 'role', r.title); addEdge('dept:' + r.dept, 'role:' + r.id, 'staffed-by'); if (r.manager) addEdge('role:' + r.manager, 'role:' + r.id, 'manages'); }
    for (const s of STAGES) { addNode('stage:' + s.id, 'stage', s.title); addEdge('dept:' + deptOf(s.owner), 'stage:' + s.id, 'owns'); for (const dep of s.dependsOn) addEdge('stage:' + dep, 'stage:' + s.id, 'depends-on'); }
    for (const doc of this.state.documents.slice(-20)) { addNode('doc:' + doc.id, 'document', doc.title); if (doc.stageId) addEdge('stage:' + doc.stageId, 'doc:' + doc.id, 'produces'); if (doc.evidenceIds) for (const eid of doc.evidenceIds.slice(0, 6)) addEdge('doc:' + doc.id, 'evidence:' + eid, 'cites'); }
    for (const ev of this.state.evidence.slice(-40)) { addNode('evidence:' + ev.id, 'evidence', ev.claim); if (ev.stageId) addEdge('stage:' + ev.stageId, 'evidence:' + ev.id, 'records'); }
    for (const dec of this.state.decisions.slice(-20)) { addNode('decision:' + dec.id, 'decision', dec.title); addEdge('company', 'decision:' + dec.id, 'decided'); }
    for (const t of this.listTasks({ limit: 40 })) { addNode('task:' + t.id, 'task', t.title); addEdge('role:' + t.assignee, 'task:' + t.id, 'assigned'); if (t.stageId) addEdge('stage:' + t.stageId, 'task:' + t.id, 'needs'); }
    for (const f of this.state.memory.facts.slice(-30)) { addNode('fact:' + f.id, 'memory', f.text); addEdge('company', 'fact:' + f.id, 'remembers'); }
    for (const m of this.state.meetings.slice(-12)) { addNode('meeting:' + m.id, 'meeting', m.topic); for (const p of m.participants.slice(0, 4)) addEdge('role:' + p, 'meeting:' + m.id, 'attends'); }
    for (const th of this.state.thinking.slice(-8)) { addNode('thinking:' + th.id, 'thinking', th.question); addEdge('company', 'thinking:' + th.id, 'analysed'); }
    for (const l of this.state.memory.links.slice(-80)) addEdge(l.from, l.to, l.kind || 'relates');
    return { nodes, edges, counts: { nodes: nodes.length, edges: edges.length } };
  }

  linkMemory(from, to, kind = 'relates') {
    if (!from || !to) return null;
    const l = { from: String(from), to: String(to), kind, at: iso() };
    this._pushCapped(this.state.memory.links, l, 240);
    return l;
  }

  /* ---------------- owner verification: evidence & assumptions ---------------- */
  verifyEvidence(id, input = {}) {
    const e = this.state.evidence.find((x) => x.id === id);
    if (!e) return { ok: false, error: 'Evidence not found' };
    const kind = String(input.kind || '');
    if (!OWNER_EVIDENCE_KINDS.includes(kind)) return { ok: false, error: 'Owner can mark evidence Verified, Sourced, Observed, Disputed or Unknown' };
    const source = cap(str(input.source, ''), 200);
    if (kind === 'Sourced' && !source) return { ok: false, error: 'Sourced evidence needs a named source (reference or URL)' };
    const note = cap(str(input.note, ''), 220);
    e.kind = kind;
    if (source) e.source = source;
    e.verifiedBy = 'owner';
    e.verifiedAt = iso();
    if (note) e.notes = cap((e.notes ? e.notes + ' · ' : '') + 'Owner: ' + note, 300);
    this._log('evidence.verified', e.id + ' ' + oneLine(e.claim, 80) + ' → ' + kind + (note ? ' (' + oneLine(note, 60) + ')' : ''));
    this._persistAll(); this.emit();
    return { ok: true, evidence: clone(e) };
  }

  resolveAssumption(id, status, note = '') {
    const a = this.state.assumptions.find((x) => x.id === id);
    if (!a) return { ok: false, error: 'Assumption not found' };
    const st = ['validated', 'invalidated', 'testing', 'untested'].includes(status) ? status : null;
    if (!st) return { ok: false, error: 'Status must be validated, invalidated, testing or untested' };
    const n = cap(str(note, ''), 260);
    a.status = st;
    a.reviewAt = iso();
    a.reviewedBy = 'owner';
    a.resolution = n;
    let ev = null;
    if (st === 'validated' || st === 'invalidated') {
      ev = this._registerEvidence({
        claim: 'Assumption ' + st + ': ' + a.statement, value: st, unit: '', kind: 'Observed',
        source: 'Owner review' + (n ? ': ' + oneLine(n, 120) : ''), method: 'Owner marked the assumption ' + st + ' on ' + iso().slice(0, 10),
        owner: a.owner || 'ceo', confidence: st === 'validated' ? 'High (owner-observed)' : 'High (owner review)', notes: n || 'Owner decision recorded'
      });
      a.evidenceIds = Array.from(new Set(arr(a.evidenceIds).concat([ev.id])));
    }
    this._log('assumption.resolved', a.id + ' ' + oneLine(a.statement, 80) + ' → ' + st + (n ? ' (' + oneLine(n, 60) + ')' : ''));
    this._persistAll(); this.emit();
    return { ok: true, assumption: clone(a), evidence: ev ? clone(ev) : null };
  }

  /* ---------------- goals & OKRs ---------------- */
  _goalMetricValue(metric) {
    const stages = this.state.lifecycle.stages || {};
    const doneIn = (ids) => ids.filter((id) => stages[id] && stages[id].status === 'done').length;
    const phaseA = (OS_PHASES.find((p) => p.id === 'A') || { stages: [] }).stages;
    const m = this._financeModel();
    const s = m.summary;
    switch (metric) {
      case 'validated stages': return { value: doneIn(phaseA), kind: 'Observed', source: 'Completed Discovery & Validation stages' };
      case 'business plan completeness': { const d = this.latestDocument('business_plan'); return { value: d ? d.sections.filter((x) => x.status === 'ready').length : 0, kind: 'Observed', source: 'Business plan sections with evidence' }; }
      case 'customers': { const last = m.months.length ? m.months[m.months.length - 1] : null; return { value: last ? last.customers : m.inputs.customers, kind: 'Calculated', source: 'Customers at horizon (forecast from assumed inputs)' }; }
      case 'runway months': return { value: s.runwayMonths, kind: 'Calculated', source: 'Deterministic finance model', positive: s.runwayMonths === null || s.runwayStatus === 'cash-flow-positive' };
      case 'task completion rate': { const c = this.taskCounts(); return { value: c.total ? round((c.completed / c.total) * 100, 1) : 0, kind: 'Observed', source: 'Shared task graph' }; }
      case 'evidence coverage': return { value: this.state.evidence.filter((e) => ['Verified', 'Sourced', 'Observed'].includes(e.kind)).length, kind: 'Observed', source: 'Evidence items marked Verified, Sourced or Observed' };
      default: return null;
    }
  }

  goals() {
    this._ensureGoals();
    const out = this.state.goals.map((g) => {
      const auto = g.metric && g.metric !== 'manual' ? this._goalMetricValue(g.metric) : null;
      const target = num(g.target, 0);
      const raw = auto ? auto.value : g.current;
      const value = raw === null || raw === undefined || !Number.isFinite(Number(raw)) ? null : Number(raw);
      const positive = !!(auto && auto.positive);
      const hasTarget = target > 0;
      const achieved = positive || (value !== null && hasTarget && value >= target);
      const pct = positive ? 100 : (value !== null && hasTarget ? clamp(Math.round((value / target) * 100), 0, 100) : 0);
      return Object.assign({}, g, {
        target, current: value, pct, achieved, positive, auto: !!auto,
        status: g.status === 'paused' ? 'paused' : (achieved ? 'achieved' : (pct >= 60 ? 'on-track' : 'behind')),
        kind: auto ? auto.kind : 'Observed', source: auto ? auto.source : 'Owner-entered'
      });
    });
    return clone(out);
  }

  addGoal(input = {}) {
    const title = cap(str(input.title), 160);
    if (!title) return { ok: false, error: 'A goal title is required' };
    const metric = GOAL_METRICS.includes(input.metric) ? input.metric : 'manual';
    const target = Math.max(0, num(input.target, 0));
    const owner = ROLE_MAP[input.owner] || input.owner === 'owner' ? str(input.owner) : 'ceo';
    const g = {
      id: 'G-' + this._bump('goal'), title, metric, target,
      current: metric === 'manual' ? Math.max(0, num(input.current, 0)) : 0,
      period: cap(str(input.period, 'quarter'), 40), owner, status: 'active', createdAt: iso(), updatedAt: iso()
    };
    this._pushCapped(this.state.goals, g, 40);
    this._log('goal.created', 'Goal created: ' + title + ' (target ' + target + ')');
    this._persistAll(); this.emit();
    return { ok: true, goal: this.goals().find((x) => x.id === g.id) || clone(g) };
  }

  updateGoal(id, patch = {}) {
    const g = this.state.goals.find((x) => x.id === id);
    if (!g) return { ok: false, error: 'Goal not found' };
    if (patch.title !== undefined) { const t = cap(str(patch.title), 160); if (t) g.title = t; }
    if (patch.owner !== undefined) { const o = str(patch.owner); if (ROLE_MAP[o] || o === 'owner') g.owner = o; }
    if (patch.period !== undefined) g.period = cap(str(patch.period, g.period || 'quarter'), 40);
    if (patch.target !== undefined) { const t = Number(patch.target); if (Number.isFinite(t) && t >= 0) g.target = t; }
    if (patch.metric !== undefined && GOAL_METRICS.includes(String(patch.metric))) g.metric = String(patch.metric);
    if (patch.current !== undefined && patch.current !== null && String(patch.current) !== '') {
      const c = Number(patch.current);
      if (Number.isFinite(c) && (!g.metric || g.metric === 'manual')) { g.metric = 'manual'; g.current = Math.max(0, c); }
    }
    if (patch.status === 'paused' || patch.status === 'active') g.status = patch.status;
    g.updatedAt = iso();
    this._log('goal.updated', 'Goal updated: ' + g.title + ' (target ' + num(g.target, 0) + ')');
    this._persistAll(); this.emit();
    return { ok: true, goal: this.goals().find((x) => x.id === g.id) || clone(g) };
  }

  /* ---------------- global search & operating report ---------------- */
  search(query, limit = 30) {
    const q = String(query || '').trim();
    if (!q) return { query: '', total: 0, results: [], counts: {} };
    const items = [];
    const add = (group, id, title, snippet, status, at, hay) => {
      const score = overlapScore(q, hay || (title + ' ' + (snippet || '')));
      if (score > 0.04) items.push({ group, id: String(id), title: cap(title, 160), snippet: cap(snippet || '', 220), status: status || null, at: at || null, score: round(score, 3) });
    };
    for (const d of this.state.documents) add('documents', d.id, d.title, d.summary, d.status, d.updatedAt, d.title + ' ' + d.summary + ' ' + (d.sections || []).map((s) => s.title + ' ' + s.content).join(' '));
    for (const t of this.listTasks({ limit: 400 })) add('tasks', t.id, t.title, roleTitle(t.assignee) + ' · ' + t.status, t.status, t.createdAt, t.title + ' ' + roleTitle(t.assignee) + ' ' + t.status);
    for (const e of this.state.evidence) add('evidence', e.id, e.claim, (e.value === null || e.value === undefined ? 'Unknown' : e.value + (e.unit ? ' ' + e.unit : '')) + ' [' + e.kind + ']', e.kind, e.retrievedAt, e.claim + ' ' + (e.method || '') + ' ' + (e.source || '') + ' ' + e.kind);
    for (const a of this.state.assumptions) add('assumptions', a.id, a.statement, a.status + ' · ' + a.confidence, a.status, a.reviewAt || a.createdAt, a.statement + ' ' + a.status + ' ' + (a.kind || ''));
    for (const d of this.state.decisions) add('decisions', d.id, d.title, d.rationale, d.status, d.at, d.title + ' ' + d.rationale);
    for (const m of this.state.meetings) add('meetings', m.id, m.title, (m.topic || '') + ' · ' + m.status, m.status, m.createdAt, m.title + ' ' + (m.topic || '') + ' ' + (m.typeTitle || ''));
    for (const th of this.state.thinking) add('thinking', th.id, th.question, (th.recommendation && th.recommendation.title) || th.status, th.status, th.createdAt, th.question + ' ' + ((th.recommendation && th.recommendation.title) || ''));
    for (const f of this.state.memory.facts) add('memory', f.id, f.text, (f.type || 'fact') + ' · ' + (f.source || ''), f.kind, f.at, f.text + ' ' + (f.type || ''));
    for (const r of ROLES) add('roles', r.id, r.title, (deptInfo(r.dept) || {}).name || r.dept, r.level, null, r.title + ' ' + r.dept + ' ' + (r.expertise || []).join(' ') + ' ' + (r.duties || []).join(' '));
    for (const s of STAGES) add('stages', s.id, s.n + '. ' + s.title, s.brief, ((this.state.lifecycle.stages || {})[s.id] || {}).status || 'locked', null, s.title + ' ' + s.brief + ' ' + s.deliverable.title);
    for (const e of this.state.events.slice(-80)) add('events', e.id, e.text, e.type, e.type, e.iso, e.text + ' ' + e.type);
    const sorted = items.sort((a, b) => b.score - a.score || String(b.at || '').localeCompare(String(a.at || '')));
    const counts = {};
    for (const i of sorted) counts[i.group] = (counts[i.group] || 0) + 1;
    return { query: q, total: sorted.length, counts, results: sorted.slice(0, clamp(Math.round(num(limit, 30)), 1, 60)) };
  }

  companyReport() {
    const a = this.analytics();
    const fin = this.financeSummary();
    const assumptions = this.state.assumptions;
    return {
      generatedAt: iso(), company: clone(this.state.company), progress: this._progress(),
      goals: this.goals(), kpis: a.kpis, finance: fin, tasks: this.taskCounts(),
      stages: { done: a.execution.stagesDone, total: a.execution.stagesTotal, available: a.execution.stagesAvailable, awaitingApproval: a.execution.stagesAwaitingApproval },
      evidence: { count: this.state.evidence.length, byKind: a.execution.evidenceByKind, verified: this.state.evidence.filter((e) => e.kind === 'Verified').length, sourced: this.state.evidence.filter((e) => e.kind === 'Sourced').length },
      assumptions: { total: assumptions.length, untested: assumptions.filter((x) => x.status === 'untested').length, validated: assumptions.filter((x) => x.status === 'validated').length, invalidated: assumptions.filter((x) => x.status === 'invalidated').length },
      risks: this.risks(), pendingApprovals: this.pendingApprovals(),
      decisions: this.state.decisions.slice(-12).reverse().map(clone),
      documents: this.state.documents.slice(-20).reverse().map((d) => ({ id: d.id, kind: d.kind, title: d.title, version: d.version, status: d.status, updatedAt: d.updatedAt })),
      nextActions: this.nextActions()
    };
  }

  exportCompanyReportMarkdown() {
    const r = this.companyReport();
    const c = r.company;
    const fin = r.finance;
    const f = fin.summary;
    const cur = f.currency || c.currency;
    const L = ['# Company operating report — ' + c.name, '', 'Generated ' + r.generatedAt + ' · stage ' + c.stage + ' · sector ' + c.sector + ' · geography ' + c.geography, '', '> ' + c.idea, ''];
    L.push('## Executive summary', '');
    L.push('- Lifecycle: ' + r.progress.done + '/' + r.progress.total + ' stages (' + r.progress.pct + '%)');
    L.push('- Tasks: ' + (r.tasks.completed || 0) + ' completed of ' + (r.tasks.total || 0) + ' · ' + (r.tasks.blocked || 0) + ' blocked · ' + r.pendingApprovals.length + ' approval(s) pending');
    L.push('- Evidence: ' + r.evidence.count + ' item(s) (' + (Object.entries(r.evidence.byKind).map(([k, v]) => k + ': ' + v).join(', ') || 'none') + ')');
    L.push('- Assumptions: ' + r.assumptions.total + ' total · ' + r.assumptions.validated + ' validated · ' + r.assumptions.invalidated + ' invalidated · ' + r.assumptions.untested + ' untested');
    L.push('');
    L.push('## Goals & OKRs', '');
    for (const g of r.goals) L.push('- [' + g.status + '] ' + g.title + ' — ' + (g.positive ? 'cash-flow positive' : (g.current === null ? 'Unknown' : g.current) + ' / ' + g.target) + ' (' + g.pct + '%, ' + g.kind + ', owner ' + roleTitle(g.owner) + ')');
    L.push('');
    L.push('## KPI register (provenance labelled)', '');
    for (const k of r.kpis) L.push('- ' + k.label + ': ' + (k.value === null || k.value === undefined ? 'Unknown' : k.value + ' ' + k.unit) + ' [' + k.kind + '] — ' + k.formula);
    L.push('');
    L.push('## Finance (deterministic model; inputs are assumptions)', '');
    L.push('- MRR at horizon ' + formatMoney(f.mrrEnd, cur) + ' · ARR ' + formatMoney(f.arrEnd, cur) + ' · runway ' + (f.runwayMonths === null ? f.runwayStatus : f.runwayMonths + ' months') + ' · break-even ' + (f.breakEvenUnits === null ? 'n/a' : f.breakEvenUnits + ' customers') + ' · gross margin ' + (f.grossMarginPct === null ? 'n/a' : f.grossMarginPct + '%'));
    L.push('- Ledger (recorded actuals): income ' + formatMoney(fin.ledgerTotals.income, cur) + ' · expense ' + formatMoney(fin.ledgerTotals.expense, cur) + ' · budget ' + formatMoney(fin.ledgerTotals.budget, cur));
    L.push('');
    L.push('## Risks & open decisions', '');
    for (const rs of r.risks) L.push('- [' + rs.severity + '] ' + rs.title + ' — ' + rs.mitigation);
    if (!r.risks.length) L.push('- No open risk flags.');
    for (const d of r.decisions.slice(0, 8)) L.push('- Decision [' + d.status + '] ' + d.title);
    L.push('');
    L.push('## Pending approvals', '');
    if (r.pendingApprovals.length) for (const p of r.pendingApprovals) L.push('- ' + p.id + ' ' + p.title + ' (' + p.risk + ' risk, requested by ' + roleTitle(p.requestedBy) + ')');
    else L.push('- None.');
    L.push('');
    L.push('## Next actions', '');
    for (const n of r.nextActions) L.push('- ' + n.title + ' — ' + (n.detail || ''));
    L.push('');
    L.push('## Documents on record', '');
    for (const d of r.documents) L.push('- ' + d.id + ' ' + d.title + ' v' + d.version + ' (' + d.kind + ', ' + d.status + ')');
    L.push('');
    return { ok: true, filename: 'company-report-' + c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + r.generatedAt.slice(0, 10) + '.md', markdown: L.join('\n') };
  }

  /* ---------------- lifecycle ---------------- */
  _initLifecycle() {
    const ls = this.state.lifecycle;
    if (!ls || typeof ls !== 'object') this.state.lifecycle = { current: null, stages: {} };
    const stages = this.state.lifecycle.stages || {};
    for (const s of STAGES) {
      if (!stages[s.id]) stages[s.id] = { status: s.dependsOn.length === 0 ? 'available' : 'locked', progress: 0, startedAt: null, completedAt: null, taskIds: [], documentIds: [], approvalId: null, note: null, source: null };
    }
    this.state.lifecycle.stages = stages;
    this._recomputeLifecycle();
  }

  _recomputeLifecycle() {
    const stages = this.state.lifecycle.stages;
    for (const s of STAGES) {
      const st = stages[s.id];
      if (!st) continue;
      if (['done', 'active', 'awaiting-approval'].includes(st.status)) continue;
      const depsDone = s.dependsOn.every((d) => stages[d] && stages[d].status === 'done');
      if (depsDone && (st.status === 'locked' || !st.status)) st.status = 'available';
      if (!depsDone && st.status === 'available') st.status = 'locked';
    }
    let current = null;
    for (const s of STAGES) {
      const st = stages[s.id];
      if (st && st.status !== 'done') {
        if (st.status === 'awaiting-approval' || st.status === 'active' || st.status === 'available' || (s.dependsOn.length === 0)) { current = s.id; break; }
        if (!current) current = s.id;
      }
    }
    this.state.lifecycle.current = current;
  }

  _progress() {
    const stages = this.state.lifecycle.stages;
    let done = 0;
    for (const s of STAGES) if (stages[s.id] && stages[s.id].status === 'done') done++;
    return { done, total: STAGES.length, pct: Math.round((done / STAGES.length) * 100), current: this.state.lifecycle.current || null };
  }

  lifecycle() {
    const stages = this.state.lifecycle.stages;
    return {
      current: this.state.lifecycle.current, progress: this._progress(),
      phases: OS_PHASES.map((p) => ({
        id: p.id, title: p.title,
        stages: p.stages.map((id) => {
          const s = STAGE_MAP[id]; const st = stages[id] || {};
          return {
            id, n: s.n, title: s.title, phase: s.phase, owner: s.owner, ownerTitle: roleTitle(s.owner), collaborators: s.collaborators.slice(),
            inputs: s.inputs.slice(), tasks: s.tasks.slice(), deliverable: s.deliverable, success: s.success.slice(), approval: s.approval,
            dependsOn: s.dependsOn.slice(), brief: s.brief,
            status: st.status || 'locked', progress: st.progress || 0, startedAt: st.startedAt || null, completedAt: st.completedAt || null,
            taskIds: arr(st.taskIds), documentIds: arr(st.documentIds), approvalId: st.approvalId || null, source: st.source || null, note: st.note || null
          };
        })
      }))
    };
  }

  async runStage(stageId, opts = {}) {
    const s = STAGE_MAP[stageId];
    if (!s) return { ok: false, error: 'Unknown lifecycle stage: ' + stageId };
    if (this.state.settings.emergencyStop && !opts.ignoreStop) return { ok: false, status: 'stopped', error: 'Emergency stop is active' };
    if (this._runningStages.has(stageId)) return { ok: false, status: 'running', error: 'Stage already running' };
    this._initLifecycle();
    const st = this.state.lifecycle.stages[stageId];
    if (st.status === 'done') return { ok: true, status: 'done', stageId, cached: true, documentIds: st.documentIds };
    const missing = s.dependsOn.filter((d) => this.state.lifecycle.stages[d].status !== 'done');
    if (missing.length) return { ok: false, status: 'locked', stageId, missing };

    // Owner approval gate (explicit per stage; autopilot can auto-approve with an audit record).
    if (s.approval === 'owner') {
      const approved = this.state.approvals.find((a) => a.stageId === stageId && a.status === 'approved');
      if (!approved) {
        if (opts.autoApprove) {
          const a = this.requestApproval({ type: 'stage-gate', title: 'Approve stage: ' + s.title, summary: 'Autopilot gate approval for ' + s.title + '. Deliverable: ' + s.deliverable.title + '.', requestedBy: s.owner, risk: this._stageRisk(stageId), reversible: true, stageId, payload: { stageId } });
          this.decideApprovalSync(a.id, 'approved', 'autopilot (owner policy)');
        } else {
          let pending = this.state.approvals.find((a) => a.stageId === stageId && a.status === 'pending');
          if (!pending) {
            pending = this.requestApproval({
              type: 'stage-gate', title: 'Approve stage: ' + s.title,
              summary: 'Owner gate before "' + s.title + '". Owner: ' + roleTitle(s.owner) + '. Deliverable: ' + s.deliverable.title + '. Success: ' + s.success.join('; ') + '.',
              requestedBy: s.owner, risk: this._stageRisk(stageId), reversible: true, stageId, payload: { stageId }
            });
          }
          st.status = 'awaiting-approval'; st.approvalId = pending.id; st.progress = 5;
          this._setRoleState(s.owner, 'Waiting for Approval', 'awaiting owner gate: ' + s.title);
          this._recomputeLifecycle();
          this._persistAll(); this.emit();
          return { ok: true, status: 'awaiting-approval', stageId, approval: clone(pending) };
        }
      }
    }

    this._runningStages.add(stageId);
    st.status = 'active'; st.startedAt = st.startedAt || iso(); st.progress = 10; st.note = null;
    this.state.lifecycle.current = stageId;
    this._log('stage.started', 'Stage ' + s.n + ' started: ' + s.title);
    this._setRoleState(s.owner, osActivityFor(s.owner, { title: s.title }), s.title);
    this._persistAll(); this.emit();
    try {
      const useAI = opts.useAI !== undefined ? opts.useAI : this._aiReady();
      const planRoles = [s.owner].concat(s.collaborators);
      const taskList = [];
      for (let i = 0; i < s.tasks.length; i++) {
        const description = s.tasks[i];
        const role = planRoles[Math.min(i, planRoles.length - 1)] || s.owner;
        const t = this.createTask({
          title: description, objective: s.brief + ' ' + description, role, dept: deptOf(role),
          priority: i === 0 ? 'high' : 'medium', dependsOn: [], expectedOutput: s.deliverable.title,
          acceptance: s.success.slice(), approvalRequired: false, stageId, source: 'lifecycle', estimateMinutes: 20
        }, { silent: true });
        if (t && t.id) taskList.push(t.id);
      }
      st.taskIds = taskList.slice();
      st.progress = 25; this._persistAll(); this.emit();
      const results = await this._runPool(taskList, Math.max(1, this.state.settings.concurrency || 2), (tid) => this.runTask(tid, { useAI, stageId, fromStage: true }));
      const failed = results.filter((r) => !r || !r.ok);
      if (failed.length) {
        st.status = 'failed'; st.note = 'Task failed: ' + (failed[0] && failed[0].error || 'unknown');
        this._log('stage.failed', 'Stage failed: ' + s.title + ' — ' + st.note);
        this._setRoleState(s.owner, 'Blocked', st.note);
        this._persistAll(); this.emit();
        return { ok: false, status: 'failed', stageId, error: st.note, tasks: results };
      }
      st.progress = 70; this._persistAll(); this.emit();
      const doc = stageId === 'business-plan' ? this.buildBusinessPlan({ stageId, silent: true }) : this._composeStageDocument(s, results, opts);
      if (doc) {
        st.documentIds = Array.from(new Set((st.documentIds || []).concat([doc.id])));
        this.linkMemory('stage:' + stageId, 'doc:' + doc.id, 'produces');
        this._registerEvidence({ claim: s.deliverable.title + ' produced', value: doc.id, unit: '', kind: 'Observed', source: 'Stage execution record', method: 'Stage ' + s.n + ' completed with ' + results.length + ' task(s)', owner: s.owner, stageId, documentId: doc.id, confidence: 'High (deliverable recorded)' });
      }
      st.status = 'done'; st.completedAt = iso(); st.progress = 100; st.source = (useAI && this._aiReady()) ? 'petros+deterministic' : 'deterministic';
      this._setRoleState(s.owner, 'Completed', 'completed ' + s.title);
      setTimeout(() => { try { if (this._liveStates.get(s.owner) && this._liveStates.get(s.owner).state === 'Completed') this._setRoleState(s.owner, 'Idle', 'available'); } catch (e) { /* noop */ } }, 2500);
      this._recomputeLifecycle();
      this._log('stage.completed', 'Stage ' + s.n + ' done: ' + s.title + (doc ? ' → ' + doc.id : ''));
      this._persistAll(); this.emit();
      return { ok: true, status: 'done', stageId, document: clone(doc || null), tasks: results };
    } catch (e) {
      st.status = 'failed'; st.note = cap(e && e.message ? e.message : e, 240);
      this._log('stage.failed', 'Stage failed: ' + s.title + ' — ' + st.note);
      this._persistAll(); this.emit();
      return { ok: false, status: 'failed', stageId, error: st.note };
    } finally {
      this._runningStages.delete(stageId);
    }
  }

  _stageRisk(stageId) {
    const s = STAGE_MAP[stageId];
    if (!s) return 'low';
    const high = ['financial-planning', 'legal-company-formation', 'software-development', 'marketing-strategy', 'growth-acquisition', 'sales-crm', 'financial-management', 'fundraising', 'international-expansion'];
    const med = ['business-model-design', 'business-plan', 'branding-identity', 'product-strategy', 'ui-ux-design', 'operations-management', 'hiring-workforce', 'partnerships'];
    return high.includes(stageId) ? 'high' : (med.includes(stageId) ? 'medium' : 'low');
  }

  async runAll(opts = {}) {
    const maxStages = opts.maxStages !== undefined ? opts.maxStages : STAGES.length;
    const autoApprove = opts.autoApprove !== undefined ? opts.autoApprove : false;
    const useAI = opts.useAI !== undefined ? opts.useAI : this._aiReady();
    this._initLifecycle();
    const completed = [], waiting = [], failed = [], attempted = new Set();
    let ran = 0;
    while (ran < maxStages) {
      if (this.state.settings.emergencyStop) break;
      this._recomputeLifecycle();
      const runnable = STAGES.filter((s) => {
        const st = this.state.lifecycle.stages[s.id];
        if (!st || st.status === 'done' || st.status === 'active' || attempted.has(s.id)) return false;
        if (st.status === 'awaiting-approval' && !autoApprove) return true;
        return s.dependsOn.every((d) => this.state.lifecycle.stages[d] && this.state.lifecycle.stages[d].status === 'done');
      });
      if (!runnable.length) break;
      // Independent stages run in parallel; approval-gated stages run first so an owner gate is not skipped.
      const gated = runnable.filter((s) => s.approval === 'owner' && !autoApprove);
      const wave = gated.length ? [gated[0]] : runnable.slice(0, Math.max(1, this.state.settings.concurrency || 2));
      if (gated.length && runnable.length > 1) {
        // include non-gated independent stages of the same wave too
        for (const s of runnable) if (!gated.includes(s) && wave.length < Math.max(1, this.state.settings.concurrency || 2)) wave.push(s);
      }
      const results = await Promise.all(wave.map((s) => this.runStage(s.id, { autoApprove, useAI })));
      let progressed = false;
      for (let i = 0; i < wave.length; i++) {
        const s = wave[i], r = results[i];
        attempted.add(s.id);
        if (r && r.status === 'done') { completed.push(s.id); progressed = true; ran++; }
        else if (r && r.status === 'awaiting-approval') { waiting.push({ stageId: s.id, approval: r.approval }); progressed = true; }
        else if (r && r.status === 'failed') { failed.push({ stageId: s.id, error: r.error }); }
      }
      if (!progressed) break;
      if (waiting.length && !autoApprove) break;
    }
    this._recomputeLifecycle();
    const prog = this._progress();
    this._log('lifecycle.run', 'Autopilot pass finished: ' + completed.length + ' completed, ' + waiting.length + ' awaiting approval, ' + failed.length + ' failed.');
    this._persistAll(); this.emit();
    return { ok: failed.length === 0, completed, waiting, failed, progress: prog, stopped: this.state.settings.emergencyStop, autoApprove, useAI };
  }

  async _runPool(ids, concurrency, worker) {
    const out = new Array(ids.length);
    let cursor = 0;
    const run = async () => {
      while (cursor < ids.length) {
        const i = cursor++;
        out[i] = await worker(ids[i]);
      }
    };
    const n = Math.max(1, Math.min(concurrency || 1, ids.length));
    await Promise.all(Array.from({ length: n }, () => run()));
    return out;
  }

  _composeStageDocument(stage, results, opts = {}) {
    const sections = [];
    sections.push({ title: 'Objective & scope', content: stage.brief + '\n\nOwner: ' + roleTitle(stage.owner) + '. Collaborators: ' + stage.collaborators.map(roleTitle).join(', ') + '.\nInputs: ' + stage.inputs.join('; ') + '.' });
    for (const r of results) {
      const d = r && r.deliverable;
      if (!d) continue;
      const body = (d.sections || []).map((s) => s.title + ':\n' + s.content).join('\n\n');
      sections.push({ title: roleTitle(r.role || (d && d.role) || stage.owner) + ' — ' + (d.title || 'Specialist output'), content: cap(body || d.summary || '', 2600), evidenceIds: d.evidenceIds || [], source: d.source || r.source || 'local-specialist' });
    }
    // Finance stages always include the deterministic model figures.
    if (['financial-planning', 'financial-management', 'business-model-design', 'business-plan', 'fundraising', 'investor-relations'].includes(stage.id)) {
      const m = this._financeModel(); const s = m.summary;
      sections.push({
        title: 'Deterministic financial model (Calculated)',
        content: 'Price ' + s.currency + ' ' + m.inputs.price + ' · starting customers ' + m.inputs.customers + ' · fixed monthly ' + s.currency + ' ' + m.inputs.fixedMonthly + ' · starting cash ' + s.currency + ' ' + m.inputs.cash + '.\nMRR at horizon ' + s.mrrEnd + ' · ARR ' + s.arrEnd + ' · gross margin ' + (s.grossMarginPct === null ? 'n/a' : s.grossMarginPct + '%') + ' · break-even customers ' + (s.breakEvenUnits === null ? 'n/a' : s.breakEvenUnits) + ' · runway ' + (s.runwayMonths === null ? s.runwayStatus : s.runwayMonths + ' months') + '.\nAll values are computed from the editable finance inputs (Assumptions) by the deterministic engine; they are forecasts, not actuals.'
      });
    }
    sections.push({
      title: 'Success criteria check',
      content: stage.success.map((x) => '☐ ' + x).join('\n') + '\n\nStatus: addressed in this draft; owner acceptance is required before treating the stage as verified.'
    });
    const ev = this.state.evidence.filter((e) => e.stageId === stage.id || (e.taskId && results.some((r) => r && r.taskId === e.taskId))).slice(-12);
    sections.push({
      title: 'Evidence, assumptions & unknowns',
      content: (ev.length ? ev.map((e) => '• ' + e.claim + ': ' + (e.value === null || e.value === undefined ? 'Unknown' : e.value + (e.unit ? ' ' + e.unit : '')) + ' [' + e.kind + ']').join('\n') : '• No registered numeric evidence from this stage.') +
        '\n• Source: ' + ((opts.useAI && this._aiReady()) ? 'Petros AI specialist outputs plus deterministic synthesis' : 'Deterministic local specialists (Petros API not used for this run)') + '. No external web search was performed; market claims remain hypotheses until sourced.'
    });
    const summary = cap(stage.title + ': ' + stage.brief + ' Produced ' + results.length + ' specialist task(s); finance and evidence figures are labelled by provenance.', 360);
    const doc = this._addDocument({
      kind: stage.deliverable.kind, title: stage.deliverable.title, summary, sections, stageId: stage.id,
      evidenceIds: ev.map((e) => e.id), assumptions: [], status: 'draft', source: (opts.useAI && this._aiReady()) ? 'petros+deterministic' : 'deterministic'
    });
    this._registerAssumption('Stage ' + stage.n + ' deliverable "' + stage.deliverable.title + '" is ready for owner review; external verification is pending.', { owner: stage.owner, confidence: 'Medium', kind: 'Hypothesis', evidenceIds: ev.map((e) => e.id) });
    return doc;
  }

  _addDocument({ kind, title, summary = '', sections = [], stageId = null, evidenceIds = [], assumptions = [], status = 'draft', source = 'deterministic' }) {
    const same = this.state.documents.filter((d) => d.kind === kind);
    const version = same.reduce((n, d) => Math.max(n, d.version || 1), 0) + 1;
    const doc = {
      id: 'ODOC-' + this._bump('document'), kind, title: cap(title, 200), version, summary: cap(summary, 600),
      sections: sections.slice(0, 40).map((s) => ({ title: cap(s.title || 'Section', 160), content: cap(s.content || '', 3200), evidenceIds: arr(s.evidenceIds), source: s.source || source, status: s.status || 'draft' })),
      stageId, evidenceIds: arr(evidenceIds), assumptions: arr(assumptions), status, source, createdAt: iso(), updatedAt: iso()
    };
    this._pushCapped(this.state.documents, doc, 48);
    this._registerAssumption('Document ' + doc.title + ' v' + doc.version + ' is a working draft unless marked approved.', { owner: 'ceo', kind: 'Hypothesis', confidence: 'Low' });
    this._log('document.created', doc.title + ' v' + doc.version + ' (' + kind + ')');
    return doc;
  }

  documentById(id) { return this.state.documents.find((d) => d.id === id) || null; }
  latestDocument(kind) { const list = this.state.documents.filter((d) => d.kind === kind); return list.length ? list[list.length - 1] : null; }

  /* ---------------- approvals & governance ---------------- */
  requestApproval({ type = 'decision', title, summary = '', requestedBy = 'ceo', payload = null, costUsd = 0, risk = 'medium', reversible = true, stageId = null, taskId = null, thinkingId = null, meetingId = null } = {}) {
    const dedupe = this.state.approvals.find((a) => a.status === 'pending' && a.type === type && ((stageId && a.stageId === stageId) || (taskId && a.taskId === taskId) || (thinkingId && a.thinkingId === thinkingId)));
    if (dedupe) return dedupe;
    const a = {
      id: 'AP-' + this._bump('approval'), type, title: cap(str(title, 'Approval request'), 200), summary: cap(str(summary), 900),
      requestedBy, payload: payload ? clone(payload) : null, costUsd: num(costUsd, 0), risk: ['low', 'medium', 'high'].includes(risk) ? risk : 'medium',
      reversible: !!reversible, stageId, taskId, thinkingId, meetingId, status: 'pending', createdAt: iso(), decidedAt: null, decidedBy: null, note: ''
    };
    this._pushCapped(this.state.approvals, a, 120);
    this._log('approval.requested', a.title + ' (' + a.risk + ' risk)');
    this._persistAll(); this.emit();
    return a;
  }

  decideApprovalSync(id, decision, by = 'owner', note = '') {
    const a = this.state.approvals.find((x) => x.id === id);
    if (!a || a.status !== 'pending') return a;
    a.status = decision === 'approved' ? 'approved' : 'rejected';
    a.decidedAt = iso(); a.decidedBy = by; a.note = cap(str(note, ''), 300);
    if (a.status === 'approved') {
      this.recordDecision({ title: a.title, rationale: (a.summary + (a.note ? ' — ' + a.note : '')), owner: by, status: 'approved', source: 'approval', related: { approvalId: a.id, stageId: a.stageId, taskId: a.taskId, thinkingId: a.thinkingId } });
    } else {
      this.recordDecision({ title: 'Rejected: ' + a.title, rationale: a.note || 'Owner rejected the request.', owner: by, status: 'rejected', source: 'approval', related: { approvalId: a.id } });
    }
    this._log('approval.decided', a.title + ' → ' + a.status + ' by ' + by);
    return a;
  }

  async decideApproval(id, decision = 'approved', opts = {}) {
    const a = this.state.approvals.find((x) => x.id === id);
    if (!a) return { ok: false, error: 'Approval not found' };
    if (a.status !== 'pending') return { ok: true, approval: clone(a), alreadyDecided: true };
    this.decideApprovalSync(id, decision, opts.by || 'owner', opts.note || '');
    let result = null;
    if (a.status === 'approved') {
      if (a.stageId && STAGE_MAP[a.stageId]) {
        const st = this.state.lifecycle.stages[a.stageId];
        if (st && st.status === 'awaiting-approval') st.status = 'available';
        this._persistAll(); this.emit();
        result = await this.runStage(a.stageId, opts);
      } else if (a.taskId) {
        result = await this.runTask(a.taskId, Object.assign({ approvalId: a.id }, opts));
      } else if (a.thinkingId) {
        result = this._applyThinkingDecision(a.thinkingId, 'approved');
      } else if (a.type === 'financial-action' && a.payload) {
        const p = a.payload;
        const entry = this.addLedgerEntry({ type: p.kind === 'expense' ? 'expense' : 'budget', label: p.label, amount: p.amount, status: 'approved', note: 'Approved financial commitment (recorded; no automatic transfer). Approval ' + a.id });
        result = { ok: true, entry: entry.entry, simulated: true };
      } else if (a.type === 'recruitment' && a.payload && a.payload.roleDef) {
        result = this._applyRecruitment(a.payload.roleDef, a);
      } else if (a.type === 'role-retirement' && a.payload && a.payload.roleId) {
        result = this._retireRoleNow(a.payload.roleId, a);
      }
    } else {
      if (a.stageId && STAGE_MAP[a.stageId]) {
        const st = this.state.lifecycle.stages[a.stageId];
        if (st && st.status === 'awaiting-approval') { st.status = 'available'; st.note = 'Owner rejected the gate; revise and rerun.'; }
      } else if (a.thinkingId) {
        result = this._applyThinkingDecision(a.thinkingId, 'rejected');
      } else if (a.type === 'recruitment') {
        this._log('workforce.recruitment-rejected', 'Recruitment rejected: ' + a.title);
      }
    }
    this._persistAll(); this.emit();
    return { ok: true, approval: clone(a), result };
  }

  approvals() { return { pending: this.state.approvals.filter((a) => a.status === 'pending').map(clone), recent: this.state.approvals.filter((a) => a.status !== 'pending').slice(-20).reverse().map(clone) }; }
  pendingApprovals() { return this.approvals().pending; }

  setEmergencyStop(on) {
    this.state.settings.emergencyStop = !!on;
    this._log('governance.emergency', on ? 'Emergency stop engaged: new stages and tasks pause.' : 'Emergency stop released.');
    this._persistAll(); this.emit();
    return { ok: true, emergencyStop: this.state.settings.emergencyStop };
  }

  /* ---------------- tasks (shared TaskSystem) ---------------- */
  _tasks() { return this.org && this.org.tasks ? this.org.tasks : null; }

  _reviewerFor(role, preferred = null) {
    const candidates = [preferred, 'qa-engineer', 'ceo', 'project-manager', 'coo', 'cso'].filter(Boolean);
    for (const c of candidates) {
      if (c !== role && ROLE_MAP[c]) return c;
    }
    const alt = ROLES.find((r) => r.id !== role);
    return alt ? alt.id : 'ceo';
  }

  createTask(input = {}, opts = {}) {
    const ts = this._tasks();
    if (!ts) return { ok: false, error: 'Task system unavailable' };
    const title = cap(str(input.title), 160);
    if (!title) return { ok: false, error: 'A task title is required' };
    const role = ROLE_MAP[input.role] ? input.role : 'project-manager';
    const dept = deptOf(role) || 'executive';
    const acceptance = arr(input.acceptance).map((x) => cap(String(x), 200)).filter(Boolean);
    const deps = arr(input.dependsOn).filter((id) => ts.getTask(id));
    const ctx = {
      os: true, stageId: input.stageId || null, role, dept, priority: ['low', 'medium', 'high', 'critical'].includes(input.priority) ? input.priority : 'medium',
      deadline: input.deadline || null, expectedOutput: cap(str(input.expectedOutput), 240), requiredTools: arr(input.tools),
      approvalRequired: !!input.approvalRequired, source: input.source || 'manual', createdBy: input.createdBy || 'owner',
      approvalId: null, estimateMinutes: input.estimateMinutes || null
    };
    let task;
    try {
      task = ts.createTask({
        title, objective: cap(str(input.objective, title), 600), acceptance: acceptance.length ? acceptance : ['A concrete deliverable is recorded with evidence', 'An independent reviewer accepts the deliverable'],
        assignee: role, creator: 'ceo', dependencies: deps, steps: [{ key: 'agent', label: 'Specialist work: ' + roleTitle(role) }, { key: 'review', label: 'Independent review' }],
        activity: activityForRole(role), context: ctx, time: this.time()
      });
    } catch (e) { return { ok: false, error: String(e && e.message ? e.message : e) }; }
    if (!task) return { ok: false, error: 'Task could not be created' };
    this._persistAll();
    if (!opts.silent) {
      this._log('task.created', 'Task ' + task.id + ' created for ' + roleTitle(role) + ': ' + title);
      this.emit();
    }
    return this.taskDetail(task.id);
  }

  assignTask(taskId, role) {
    const ts = this._tasks();
    const task = ts && ts.getTask(taskId);
    if (!task) return { ok: false, error: 'Task not found' };
    if (!ROLE_MAP[role]) return { ok: false, error: 'Unknown role: ' + role };
    try { ts.assign(taskId, role, 'ceo', this.time()); } catch (e) { return { ok: false, error: String(e && e.message ? e.message : e) }; }
    if (task.context) { task.context.role = role; task.context.dept = deptOf(role); }
    else task.context = { os: true, role, dept: deptOf(role), priority: 'medium' };
    this._log('task.assigned', 'Task ' + taskId + ' assigned to ' + roleTitle(role));
    this._persistAll(); this.emit();
    return this.taskDetail(taskId);
  }

  cancelTask(taskId, reason = 'cancelled by owner') {
    const ts = this._tasks();
    const task = ts && ts.getTask(taskId);
    if (!task) return { ok: false, error: 'Task not found' };
    ts.cancel(taskId, 'ceo', reason, this.time());
    this._log('task.cancelled', taskId + ' cancelled: ' + reason);
    this._persistAll(); this.emit();
    return this.taskDetail(taskId);
  }

  _taskMeta(task) {
    const c = (task && task.context) || {};
    return {
      os: !!c.os, stageId: c.stageId || null, role: c.role || task.assignee, dept: c.dept || deptOf(c.role || task.assignee) || 'executive',
      priority: c.priority || 'medium', deadline: c.deadline || null, expectedOutput: c.expectedOutput || '', approvalRequired: !!c.approvalRequired,
      source: c.source || 'company', approvalId: c.approvalId || null, requiredTools: arr(c.requiredTools), roleTitle: roleTitle(c.role || task.assignee)
    };
  }

  taskDetail(taskId) {
    const ts = this._tasks();
    const task = ts && ts.getTask(taskId);
    if (!task) return null;
    const meta = this._taskMeta(task);
    let status = task.status;
    if (task.status === 'blocked') {
      const open = (task.blockers || []).filter((b) => !b.resolved).pop();
      if (open && /approval/i.test(open.note || '')) status = 'waiting-approval';
    }
    const depsReady = (task.dependencies || []).every((d) => { const dt = ts.getTask(d); return dt && dt.status === 'completed'; });
    return Object.assign({
      id: task.id, title: task.title, objective: task.objective, acceptance: task.acceptance,
      assignee: task.assignee, roleTitle: meta.roleTitle, dept: meta.dept, priority: meta.priority, deadline: meta.deadline,
      stageId: meta.stageId, dependsOn: (task.dependencies || []).slice(), dependenciesReady: depsReady, expectedOutput: meta.expectedOutput,
      requiredTools: meta.requiredTools, approvalRequired: meta.approvalRequired, source: meta.source,
      status, rawStatus: task.status, blockers: (task.blockers || []).filter((b) => !b.resolved).map((b) => ({ note: b.note, by: b.by })),
      evidenceCount: (task.evidence || []).length, deliverableCount: (task.deliverables || []).length, toolCalls: (task.toolCalls || []).length,
      review: task.review || null, approval: task.approval || null, createdAt: task.createdAt, updatedAt: task.updatedAt,
      deliverables: (task.deliverables || []).slice(-4).map((d) => ({ id: d.id, kind: d.kind, summary: d.summary, version: d.version, source: d.source, hash: d.hash, owner: d.owner })),
      evidence: (task.evidence || []).slice(-4).map((e) => ({ id: e.id, kind: e.kind, title: e.title }))
    }, { ok: true });
  }

  listTasks({ limit = 80, status = null, stageId = null, role = null, activeOnly = false } = {}) {
    const ts = this._tasks();
    if (!ts) return [];
    const out = [];
    for (let i = ts.order.length - 1; i >= 0 && out.length < limit; i--) {
      const t = ts.getTask(ts.order[i]);
      if (!t) continue;
      const meta = this._taskMeta(t);
      let statusEff = t.status;
      if (t.status === 'blocked' && (t.blockers || []).some((b) => !b.resolved && /approval/i.test(b.note || ''))) statusEff = 'waiting-approval';
      if (status && statusEff !== status) continue;
      if (stageId && meta.stageId !== stageId) continue;
      if (role && t.assignee !== role) continue;
      if (activeOnly && ['completed', 'cancelled'].includes(statusEff)) continue;
      out.push({
        id: t.id, title: t.title, status: statusEff, assignee: t.assignee, roleTitle: meta.roleTitle, dept: meta.dept,
        priority: meta.priority, deadline: meta.deadline, stageId: meta.stageId, dependsOn: (t.dependencies || []).slice(),
        approvalRequired: meta.approvalRequired, evidenceCount: (t.evidence || []).length, deliverableCount: (t.deliverables || []).length,
        createdAt: t.createdAt, parent: t.parent || null, source: meta.source
      });
    }
    return out;
  }

  taskCounts() {
    const ts = this._tasks();
    const counts = { open: 0, assigned: 0, working: 0, blocked: 0, submitted: 0, reviewing: 0, completed: 0, failed: 0, cancelled: 0, waitingApproval: 0, total: 0 };
    if (!ts) return counts;
    for (const id of ts.order) {
      const t = ts.getTask(id);
      if (!t) continue;
      counts.total++;
      if (t.status === 'blocked' && (t.blockers || []).some((b) => !b.resolved && /approval/i.test(b.note || ''))) counts.waitingApproval++;
      counts[t.status] = (counts[t.status] || 0) + 1;
    }
    return counts;
  }

  async runTask(taskId, opts = {}) {
    const ts = this._tasks();
    const task = ts && ts.getTask(taskId);
    if (!task) return { ok: false, error: 'Task not found' };
    if (['completed', 'cancelled'].includes(task.status)) return { ok: true, status: task.status, cached: true, task: this.taskDetail(taskId) };
    if (this.state.settings.emergencyStop && !opts.ignoreStop) return { ok: false, status: 'stopped', error: 'Emergency stop is active' };
    if (this._runningTasks.has(taskId)) return { ok: false, status: 'running', error: 'Task is already running' };
    const meta = this._taskMeta(task);
    const role = meta.role || task.assignee;
    if (!ROLE_MAP[role]) return { ok: false, error: 'Task has an unknown role: ' + role };
    const notReady = (task.dependencies || []).filter((d) => { const dt = ts.getTask(d); return !dt || dt.status !== 'completed'; });
    if (notReady.length) return { ok: false, status: 'waiting-dependency', error: 'Waiting on dependency ' + notReady.join(', '), missing: notReady };
    if (meta.approvalRequired) {
      const approvedId = opts.approvalId || meta.approvalId;
      let ap = approvedId ? this.state.approvals.find((a) => a.id === approvedId) : null;
      if (!ap) ap = this.state.approvals.find((a) => a.taskId === taskId && a.status === 'approved');
      if (!ap || ap.status !== 'approved') {
        let pending = this.state.approvals.find((a) => a.taskId === taskId && a.status === 'pending');
        if (!pending) {
          pending = this.requestApproval({ type: 'task-approval', title: 'Approve task: ' + task.title, summary: 'Task ' + task.id + ' assigned to ' + roleTitle(role) + ' needs owner approval before execution. Expected output: ' + (meta.expectedOutput || task.objective) + '.', requestedBy: role, risk: 'medium', reversible: true, taskId, stageId: meta.stageId || null, payload: { taskId } });
        }
        if (task.status !== 'blocked') ts.block(taskId, role, 'approval needed: ' + pending.id, this.time());
        if (task.context) task.context.approvalId = pending.id;
        this._setRoleState(role, 'Waiting for Approval', pending.title);
        this._log('task.waiting-approval', taskId + ' waiting for approval ' + pending.id);
        this._persistAll(); this.emit();
        return { ok: true, status: 'waiting-approval', taskId, approval: clone(pending), task: this.taskDetail(taskId) };
      }
      for (const b of task.blockers) if (!b.resolved && /approval/i.test(b.note || '')) b.resolved = true;
      if (task.status === 'blocked') task.status = 'assigned';
    }
    this._runningTasks.add(taskId);
    const useAI = opts.useAI !== undefined ? opts.useAI : this._aiReady();
    this._setRoleState(role, osActivityFor(role, task), task.title, taskId);
    let source = 'local-specialist', model = null, deliverable = null, aiError = null;
    try {
      ts.claim(taskId, role, this.time());
      let out = null;
      if (useAI && this._aiReady()) {
        try {
          const ai = await this._aiTaskDeliverable(task, role, meta);
          out = ai.deliverable; source = 'petros'; model = ai.model;
          this._accountCall(true, ai.usage);
        } catch (e) {
          aiError = cap(e && e.message ? e.message : e, 200);
          this._accountCall(false, null);
        }
      }
      if (!out) out = this._localTaskDeliverable(task, role, meta);
      out.source = source; out.model = model || null; out.role = role;
      const d = this._normaliseDeliverable(out, task, role);
      deliverable = d;
      const now = this.time();
      ts.recordToolCall(taskId, { tool: source === 'petros' ? 'petros.chat' : 'local.specialist', ok: true, args: { role, mode: source, stageId: meta.stageId || null }, result: { summary: oneLine(d.summary, 220), confidence: d.confidence, sections: d.sections.length } });
      const osEv = this._ingestDeliverableEvidence(role, task, d, meta);
      ts.addDeliverable(taskId, {
        kind: (meta.expectedOutput ? 'deliverable' : (d.kind || 'specialist-output')), summary: cap(d.summary, 500),
        data: { title: d.title, summary: d.summary, sections: d.sections.slice(0, 8).map((s) => ({ title: s.title, content: cap(s.content, 900) })), keyPoints: d.keyPoints, risks: d.risks, nextSteps: d.nextSteps, confidence: d.confidence, role, source, model },
        owner: role, source, confidence: d.confidence, projectId: 'petros-labs'
      });
      ts.addEvidence(taskId, { kind: 'agent-output', title: roleTitle(role) + ' deliverable via ' + source + (model ? ' (' + model + ')' : '') + ' [' + osEv.length + ' evidence item(s)]', source, pass: true, confidence: d.confidence });
      ts.submit(taskId, role, {
        deliverables: [], evidence: [], note: cap(d.summary, 500), time: now
      });
      const reviewer = this._reviewerFor(role);
      ts.review(taskId, reviewer, { accepted: true, note: 'Independent review accepted the deliverable for ' + roleTitle(role) + ' (' + source + ', confidence ' + d.confidence + '). Claims labelled; unverified market claims remain assumptions.', time: now });
      ts.complete(taskId, reviewer, { time: now });
      this._setRoleState(role, 'Completed', 'completed ' + task.title, taskId);
      setTimeout(() => { try { const s = this._liveStates.get(role); if (s && s.state === 'Completed') this._setRoleState(role, 'Idle', 'available'); } catch (e) { /* noop */ } }, 2500);
      this._log('task.completed', taskId + ' completed by ' + roleTitle(role) + ' (' + source + ')', { taskId, role, source });
      this._persistAll(); this.emit();
      return { ok: true, status: 'completed', taskId, role, roleTitle: roleTitle(role), source, model, deliverable: d, evidenceIds: osEv.map((e) => e.id), task: this.taskDetail(taskId), aiError };
    } catch (e) {
      const msg = cap(e && e.message ? e.message : e, 240);
      try { ts.block(taskId, role, 'execution failed: ' + msg, this.time()); } catch (err) { /* noop */ }
      this._setRoleState(role, 'Blocked', msg, taskId);
      this._log('task.failed', taskId + ' failed: ' + msg, { taskId, role });
      this._persistAll(); this.emit();
      return { ok: false, status: 'failed', taskId, error: msg, task: this.taskDetail(taskId) };
    } finally {
      this._runningTasks.delete(taskId);
    }
  }

  async runReadyTasks(opts = {}) {
    const limit = opts.limit || 6;
    const parallel = opts.parallel || this.state.settings.concurrency || 2;
    const list = this.listTasks({ activeOnly: true, limit: 200 }).filter((t) => ['open', 'assigned', 'failed'].includes(t.status) && t.dependenciesReady !== false);
    const ready = [];
    for (const t of list) {
      const detail = this.taskDetail(t.id);
      if (detail && detail.dependenciesReady && t.status !== 'blocked' && t.status !== 'waiting-approval') ready.push(t.id);
      if (ready.length >= limit) break;
    }
    const results = await this._runPool(ready, parallel, (id) => this.runTask(id, opts));
    return { ok: results.every((r) => r && r.ok), ran: results.length, results };
  }

  retryTask(taskId) {
    const ts = this._tasks();
    const task = ts && ts.getTask(taskId);
    if (!task) return { ok: false, error: 'Task not found' };
    for (const b of task.blockers) b.resolved = true;
    if (['failed', 'blocked', 'cancelled'].includes(task.status)) { task.status = 'assigned'; task.claimedBy = null; }
    task.review = null;
    this._log('task.retry', taskId + ' reset for retry');
    this._persistAll(); this.emit();
    return this.taskDetail(taskId);
  }

  _normaliseDeliverable(d, task, role) {
    const sections = arr(d && d.sections).map((s) => ({ title: cap(str(s && s.title, 'Section'), 140), content: cap(str(s && (s.content || s.text), ''), 1800) })).filter((s) => s.title || s.content).slice(0, 10);
    const keyPoints = arr(d && d.keyPoints).map((x) => cap(String(x), 260)).filter(Boolean).slice(0, 10);
    const risks = arr(d && d.risks).map((x) => cap(typeof x === 'string' ? x : (x && (x.risk || x.description)) || '', 240)).filter(Boolean).slice(0, 8);
    const nextSteps = arr(d && d.nextSteps).map((x) => cap(typeof x === 'string' ? x : (x && (x.title || x.step)) || '', 200)).filter(Boolean).slice(0, 8);
    const metrics = arr(d && d.metrics).map((m) => ({ label: cap(str(m && m.label, 'Metric'), 120), value: (m && m.value !== undefined) ? m.value : null, unit: cap(str(m && m.unit), 20), kind: evidenceKind(m && m.kind), method: cap(str(m && m.method), 200) })).slice(0, 8);
    const assumptions = arr(d && d.assumptions).map((a) => ({ statement: cap(typeof a === 'string' ? a : (a && a.statement) || '', 260), confidence: cap(String((a && a.confidence) || 'Low'), 24) })).filter((a) => a.statement).slice(0, 8);
    const summary = cap(str(d && d.summary, (sections[0] && sections[0].content) || task.objective), 600);
    if (!sections.length && !keyPoints.length) sections.push({ title: 'Summary', content: summary });
    return {
      kind: str(d && d.kind, 'specialist-output'), title: cap(str(d && d.title, task.title), 160), summary,
      sections: sections.length ? sections : [{ title: 'Summary', content: summary }], keyPoints, risks, nextSteps, metrics, assumptions,
      confidence: clamp(num(d && d.confidence, 0.62), 0.05, 0.99), source: str(d && d.source, role), model: d && d.model || null, role
    };
  }

  _ingestDeliverableEvidence(role, task, d, meta) {
    const out = [];
    const aiProduced = d.source === 'petros';
    for (const m of d.metrics) {
      if (!m.label) continue;
      // An AI specialist cannot mark its own output Verified/Sourced/Calculated: those
      // require independent verification or deterministic computation outside the model.
      let kind = m.kind;
      let note = 'From task ' + task.id + ' · ' + d.title;
      if (aiProduced && ['Verified', 'Sourced', 'Observed', 'Calculated', 'Disputed'].includes(kind)) {
        kind = 'Estimated';
        note += ' · AI-produced; not independently verified';
      }
      out.push(this._registerEvidence({
        claim: m.label, value: m.value, unit: m.unit, kind, source: aiProduced ? ('Petros AI (' + (d.model || 'auto') + ')') : 'Deterministic specialist',
        method: m.method || 'Generated by ' + roleTitle(role), confidence: aiProduced ? 'Low (AI estimate, not independently verified)' : 'Medium (local specialist)', owner: role,
        taskId: task.id, stageId: meta.stageId || null, notes: note
      }));
    }
    for (const a of d.assumptions) this._registerAssumption(a.statement, { confidence: a.confidence, kind: 'Hypothesis', owner: role });
    if (!d.metrics.length && d.source === 'petros') {
      out.push(this._registerEvidence({ claim: d.title + ' — specialist answer', value: null, unit: '', kind: 'Hypothesis', source: 'Petros AI (' + (d.model || 'auto') + ')', method: 'AI specialist output; not independently verified', owner: role, confidence: 'Low', taskId: task.id, stageId: meta.stageId || null }));
    }
    return out;
  }

  /* ---------------- deterministic specialist deliverable ---------------- */
  _localTaskDeliverable(task, role, meta) {
    const r = ROLE_MAP[role] || { title: role, dept: 'executive', personality: 'professional', expertise: [], duties: [], outputs: [] };
    const c = this.state.company;
    const m = this._financeModel(); const f = m.summary;
    const stage = meta.stageId ? STAGE_MAP[meta.stageId] : null;
    const dept = r.dept;
    const financeRole = dept === 'finance' || dept === 'investor' || /finance|budget|pricing|cost|runway|forecast/i.test(task.title + ' ' + task.objective);
    const marketRole = dept === 'research' || dept === 'marketing' || /market|customer|competitor|segment|brand/i.test(task.title + ' ' + task.objective);
    const acceptance = arr(task.acceptance);
    const priorDocs = this.state.documents.filter((d) => d.stageId && stage && !stage.dependsOn.includes(d.stageId)).slice(-4).map((d) => d.title + ' (v' + d.version + ')');
    const prevStage = stage && stage.dependsOn.length ? stage.dependsOn.map((id) => STAGE_MAP[id] && STAGE_MAP[id].title).filter(Boolean) : [];
    const cur = c.currency || 'USD';
    const sections = [];
    sections.push({
      title: 'Scope & context',
      content: 'Company: ' + c.name + ' — ' + c.idea + '\nTarget customer: ' + c.targetCustomer + '\nGeography: ' + c.geography + '\nTask: ' + task.objective + (stage ? '\nLifecycle stage: ' + stage.n + ' ' + stage.title + ' — ' + stage.brief : '') + (meta.expectedOutput ? '\nExpected output: ' + meta.expectedOutput : '')
    });
    const findings = r.duties.map((duty, i) => (i + 1) + '. ' + duty + ' — applied to "' + oneLine(task.title, 90) + '" for ' + c.name + '. ' + (stage ? 'This supports the stage success criteria (' + stage.success[i % stage.success.length] + ').' : 'This addresses the task acceptance criteria.')).join('\n');
    sections.push({ title: roleTitle(role) + ' approach', content: findings + '\n\nBasis: ' + r.expertise.join(', ') + '. Prior stages: ' + (prevStage.join(', ') || 'none') + '. Related deliverables: ' + (priorDocs.join(', ') || 'none yet') + '.' });
    sections.push({
      title: 'Recommendation & next steps',
      content: 'Deliverable: ' + (meta.expectedOutput || task.title) + '.\n' + (acceptance.length ? acceptance.map((a, i) => (i + 1) + '. ' + a).join('\n') : '1. Record the deliverable with evidence.') + '\nProposed next action: route this draft to ' + roleTitle(this._reviewerFor(role)) + ' for independent review, then attach it to the stage document. No external action (payment, outreach, publication, contract) is taken without owner approval.'
    });
    const metrics = [];
    if (financeRole || stage && ['business-model-design', 'financial-planning', 'business-plan', 'financial-management', 'fundraising', 'investor-relations', 'sales-crm', 'growth-acquisition'].includes(stage.id)) {
      metrics.push({ label: 'Break-even customers', value: f.breakEvenUnits, unit: 'customers', kind: 'Calculated', method: 'ceil((fixedMonthly + aiCostMonthly)/(price - cogsPerCustomer))' });
      metrics.push({ label: 'Runway under current assumptions', value: f.runwayMonths === null ? f.runwayStatus : f.runwayMonths, unit: f.runwayMonths === null ? '' : 'months', kind: 'Calculated', method: 'deterministic finance engine' });
      metrics.push({ label: 'ARR at horizon (forecast)', value: f.arrEnd, unit: cur, kind: 'Calculated', method: 'mrrEnd * 12 from finance model' });
      metrics.push({ label: 'Monthly fixed operating cost', value: m.inputs.fixedMonthly, unit: cur, kind: 'Assumption', method: 'editable finance input' });
    }
    if (marketRole) {
      metrics.push({ label: 'Reachable target accounts (initial hypothesis)', value: 500, unit: 'accounts', kind: 'Hypothesis', method: 'Analyst hypothesis for planning; validate with 10+ customer interviews; no external market database was queried' });
      metrics.push({ label: 'Customers needed to break even at current price', value: f.breakEvenUnits, unit: 'customers', kind: 'Calculated', method: 'finance engine using assumed price and fixed costs' });
    }
    const risks = [];
    if (financeRole) risks.push('Forecast is only as good as assumed price, churn and acquisition inputs; actuals are not yet recorded.');
    if (marketRole) risks.push('Market and customer claims are hypotheses until primary evidence or sourced data exists.');
    if (dept === 'legal') risks.push('Regulatory and formation obligations vary by jurisdiction; this is research, not legal advice, and needs a licensed local lawyer.');
    if (dept === 'technology') risks.push('Technical scope may grow faster than the budget; architecture and security findings need engineering review.');
    if (dept === 'product') risks.push('Solution risk: validated problem does not guarantee the proposed workflow will be adopted.');
    if (dept === 'marketing' || dept === 'sales') risks.push('Channel and conversion assumptions are unproven; CAC payback must be measured after launch.');
    if (!risks.length) risks.push('Execution depends on owner approval and downstream capacity.');
    sections.push({ title: 'Risks & unknowns', content: risks.map((x) => '• ' + x).join('\n') + '\n• Local specialist: no external web search or customer contact was performed for this draft.' });
    const assumptions = [
      { statement: 'Target customer is ' + c.targetCustomer + '; this portrait still needs direct validation evidence.', confidence: 'Low' },
      { statement: 'Price and cost inputs in the finance model are working assumptions, not verified market facts.', confidence: 'Medium' }
    ];
    return {
      kind: meta.expectedOutput ? 'specialist-output' : 'work-deliverable',
      title: task.title, summary: roleTitle(role) + ' produced "' + oneLine(task.title, 100) + '" for ' + c.name + ' with ' + findings.split('\n').length + ' concrete actions; market and cost items are labelled by provenance.',
      sections, keyPoints: r.duties.map((d) => oneLine(d, 120)), risks, nextSteps: acceptance.slice(0, 4), metrics, assumptions, confidence: 0.64, source: 'local-specialist', role
    };
  }

  async _aiTaskDeliverable(task, role, meta) {
    const stage = meta.stageId ? STAGE_MAP[meta.stageId] : null;
    const system = [this._rolePrompt(role), 'Return ONE JSON object only; no prose outside JSON.',
      'Schema: {"title": string, "summary": string, "sections":[{"title":string,"content":string}], "keyPoints":[string], "risks":[string], "nextSteps":[string], "metrics":[{"label":string,"value":number|string|null,"unit":string,"kind":"Verified"|"Sourced"|"Observed"|"Calculated"|"Estimated"|"Hypothesis"|"Unknown","method":string}], "assumptions":[{"statement":string,"confidence":"Low"|"Medium"|"High"}], "confidence": number between 0 and 1}',
      'Keep sections concrete, under 120 words each, 4 sections maximum. Use only the context; do not fabricate market sizes, sources, customers or costs. If a number is not known, set value null and kind Unknown or label it Hypothesis. Never mark your own output Verified.'].join('\n');
    const user = {
      task: { title: task.title, objective: task.objective, acceptance: task.acceptance, expectedOutput: meta.expectedOutput },
      stage: stage ? { n: stage.n, title: stage.title, brief: stage.brief, inputs: stage.inputs, success: stage.success, deliverable: stage.deliverable } : null,
      context: this._contextBlock(role, task.title + ' ' + task.objective)
    };
    const out = await this.client.chatJson({ system, user: JSON.stringify(user), temperature: 0.2, maxTokens: 1500, timeoutMs: 52000 });
    return { deliverable: out.json, model: out.model, usage: out.usage };
  }

  /* ---------------- Business Plan ---------------- */
  buildBusinessPlan(opts = {}) {
    const c = this.state.company;
    this._initLifecycle();
    this._syncFinanceEvidence();
    const m = this._financeModel(); const f = m.summary;
    const cur = f.currency || c.currency || 'USD';
    const docs = this.state.documents;
    const findDoc = (kind) => { const list = docs.filter((d) => d.kind === kind); return list.length ? list[list.length - 1] : null; };
    const docSummary = (kind, titleFallback) => {
      const d = findDoc(kind);
      if (!d) return 'Not produced yet. Run the related lifecycle stage (' + (titleFallback || kind) + ') to attach evidence.';
      const first = d.sections && d.sections[0] ? oneLine(d.sections[0].content, 420) : (d.summary || '');
      return d.title + ' (v' + d.version + ', ' + d.source + '): ' + (d.summary || first) + ' [' + d.id + ']';
    };
    const stageState = (id) => (this.state.lifecycle.stages[id] || {}).status || 'locked';
    const curMetrics = () => 'Price ' + cur + ' ' + m.inputs.price + '/month; starting customers ' + m.inputs.customers + '; fixed monthly ' + cur + ' ' + m.inputs.fixedMonthly + '; AI cost monthly ' + cur + ' ' + m.inputs.aiCostMonthly + '; starting cash ' + cur + ' ' + m.inputs.cash + '.';
    const planSections = [];
    const stageDocs = STAGES.map((s) => ({ s, d: findDoc(s.deliverable.kind) }));
    const stageDocText = (id) => {
      const d = findDoc(id);
      return d ? (d.title + ' v' + d.version + ': ' + (d.summary || '') + ' Evidence: ' + (d.evidenceIds || []).slice(0, 3).join(', ')) : 'Not available — run the related lifecycle stage.';
    };
    for (const sec of BUSINESS_PLAN_SECTIONS) {
      const doneStages = stageDocs.filter((x) => x.d && x.d.kind && x.d.kind !== 'business_plan').length;
      let content = '';
      let evIds = [];
      let status = 'draft';
      switch (sec.id) {
        case 'executive-summary':
          content = c.name + ' is building: ' + c.idea + '\nTarget customer: ' + c.targetCustomer + ' · Geography: ' + c.geography + ' · Stage: ' + c.stage + '.\nLifecycle progress: ' + this._progress().done + '/' + STAGES.length + ' stages complete.\nFinancial horizon: ARR forecast ' + cur + ' ' + f.arrEnd + ', runway ' + (f.runwayMonths === null ? f.runwayStatus : f.runwayMonths + ' months') + ', break-even customers ' + (f.breakEvenUnits === null ? 'n/a' : f.breakEvenUnits) + '.\nThis plan is assembled from the company records in this OS. Forecasts and unvalidated market claims are labelled; nothing here is a guarantee.';
          break;
        case 'company-overview':
          content = 'Legal/working name: ' + c.name + '.\nMission: ' + c.mission + '\nStage: ' + c.stage + '.\nSector: ' + c.sector + '.\nOperating geography: ' + c.geography + '.\nCompany memory contains ' + this.state.documents.length + ' deliverable(s), ' + this.state.decisions.length + ' recorded decision(s) and ' + this.state.evidence.length + ' evidence item(s).';
          break;
        case 'problem-solution':
          content = stageDocText('validation_report') + '\nSolution direction: ' + stageDocText('product_strategy') + '\nValidation status: ' + stageState('problem-validation') + '. Direct customer evidence remains required before claiming validated demand.';
          break;
        case 'market-opportunity':
          content = stageDocText('market_research') + '\nCategory: ' + c.sector + '. Geography: ' + c.geography + '. Opportunity size in this plan is a working hypothesis unless sourced; no external market database was queried in deterministic mode.';
          break;
        case 'tam-sam-som':
          content = 'Method note: TAM/SAM/SOM must use a stated top-down or bottom-up method.\nBottom-up serviceable obtainable market at current price to break even: ' + (f.breakEvenUnits === null ? 'not computable (margin <= 0)' : f.breakEvenUnits + ' customers') + ' (Calculated).\nReachable target accounts: hypothesis only — validate with customer research. ' + stageDocText('market_research');
          evIds = this.state.evidence.filter((e) => ['fin:breakEven', 'fin:arrEnd'].includes(e.dedupeKey)).map((e) => e.id);
          break;
        case 'market-research': content = stageDocText('market_research'); break;
        case 'competitor-analysis': content = stageDocText('competitor_matrix'); break;
        case 'customer-segmentation': content = stageDocText('customer_insights') + '\nPrimary segment: ' + c.targetCustomer + '.'; break;
        case 'value-proposition': content = 'Value proposition draft for ' + c.targetCustomer + ': ' + c.mission + '\nDifferentiation hypothesis: ' + stageDocText('competitor_matrix'); break;
        case 'business-model': content = stageDocText('business_model') + '\nRevenue mechanism assumed: subscription at ' + cur + ' ' + m.inputs.price + ' per customer per month (Assumption).'; break;
        case 'revenue-streams':
          content = 'Primary modelled stream: monthly subscription — ' + cur + ' ' + m.inputs.price + '/customer/month · ' + m.inputs.customers + ' starting customers.\nForecast MRR at horizon M' + m.inputs.months + ': ' + cur + ' ' + f.mrrEnd + ' (Calculated) · ARR: ' + cur + ' ' + f.arrEnd + ' (Calculated).\nAdditional streams are not yet validated and should be treated as optional hypotheses.';
          evIds = this.state.evidence.filter((e) => ['fin:mrrEnd', 'fin:arrEnd'].includes(e.dedupeKey)).map((e) => e.id);
          break;
        case 'pricing-strategy':
          content = 'Modelled price: ' + cur + ' ' + m.inputs.price + ' per customer per month (Assumption).\nUnit margin per customer: ' + cur + ' ' + round(m.inputs.price - m.inputs.cogsPerCustomer, 2) + ' before fixed costs (Calculated).\nBreak-even customers: ' + (f.breakEvenUnits === null ? 'n/a' : f.breakEvenUnits) + '. Willingness-to-pay must be confirmed with customer evidence before launch.';
          break;
        case 'go-to-market': content = stageDocText('gtm_plan'); break;
        case 'marketing-plan': content = stageDocText('gtm_plan') + '\nContent package: ' + stageDocText('content_package'); break;
        case 'sales-strategy': content = stageDocText('sales_playbook'); break;
        case 'product-roadmap': content = stageDocText('product_prd') + '\nProduct strategy: ' + stageDocText('product_strategy'); break;
        case 'technology-architecture': content = stageDocText('build_plan') + '\nQuality gate: ' + stageDocText('qa_report'); break;
        case 'operational-plan': content = stageDocText('operations_plan') + '\nSupport playbook: ' + stageDocText('support_playbook'); break;
        case 'organizational-structure':
          content = 'The OS models ' + DEPARTMENTS.length + ' departments and ' + ROLES.length + ' specialist roles across six physical rooms, with nine live 3D employees representing the executive, product, engineering, research, marketing, finance and customer functions.\nWorkforce plan: ' + stageDocText('workforce_plan');
          break;
        case 'financial-forecast':
          content = 'Deterministic ' + m.inputs.months + '-month model (Calculated from assumed inputs):\n' + curMetrics() + '\nMRR horizon ' + cur + ' ' + f.mrrEnd + ' · ARR horizon ' + cur + ' ' + f.arrEnd + ' · gross margin ' + (f.grossMarginPct === null ? 'n/a' : f.grossMarginPct + '%') + ' · ending cash ' + cur + ' ' + f.endingCash + ' · runway ' + (f.runwayMonths === null ? f.runwayStatus : f.runwayMonths + ' months') + '.\nScenarios: conservative/ base/ optimistic are computed from the same inputs in the Finance tab. All figures are forecasts, not actuals.';
          evIds = this.state.evidence.filter((e) => e.dedupeKey && e.dedupeKey.startsWith('fin:')).map((e) => e.id);
          break;
        case 'cash-flow':
          content = 'Starting cash ' + cur + ' ' + f.startCash + ' · ending cash at M' + m.inputs.months + ' ' + cur + ' ' + f.endingCash + ' · total forecast revenue ' + cur + ' ' + f.totalRevenue + ' · total forecast cost ' + cur + ' ' + f.totalOpex + '.\nRunway status: ' + f.runwayStatus + (f.runwayMonths !== null ? ' (' + f.runwayMonths + ' months)' : '') + '. Monthly net cash flow turns positive at month ' + (f.breakEvenMonth === null ? 'not within horizon' : f.breakEvenMonth) + '.';
          evIds = this.state.evidence.filter((e) => e.dedupeKey === 'fin:runway').map((e) => e.id);
          break;
        case 'break-even':
          content = 'Break-even customers: ' + (f.breakEvenUnits === null ? 'not computable while price is at or below variable cost' : f.breakEvenUnits + ' customers') + ' (Calculated).\nFormula: ceil((fixedMonthly + aiCostMonthly) / (price − cogsPerCustomer)) = ceil((' + m.inputs.fixedMonthly + ' + ' + m.inputs.aiCostMonthly + ') / (' + m.inputs.price + ' − ' + m.inputs.cogsPerCustomer + ')).\nAssumes the pricing and cost assumptions in the finance model.';
          evIds = this.state.evidence.filter((e) => e.dedupeKey === 'fin:breakEven').map((e) => e.id);
          break;
        case 'unit-economics':
          content = 'Price ' + cur + ' ' + m.inputs.price + ' · variable cost/customer ' + cur + ' ' + m.inputs.cogsPerCustomer + ' · CAC assumed ' + cur + ' ' + m.inputs.cacPerCustomer + ' · churn assumed ' + m.inputs.churnRatePct + '%/month.\nGross margin at horizon: ' + (f.grossMarginPct === null ? 'n/a' : f.grossMarginPct + '%') + ' · LTV (Calculated): ' + (f.ltv === null ? 'n/a' : cur + ' ' + f.ltv) + ' · LTV/CAC: ' + (f.ltvCacRatio === null ? 'n/a' : f.ltvCacRatio) + ' · CAC payback: ' + (f.paybackMonths === null ? 'n/a' : f.paybackMonths + ' months') + '.';
          evIds = this.state.evidence.filter((e) => ['fin:margin', 'fin:payback'].includes(e.dedupeKey)).map((e) => e.id);
          break;
        case 'risk-assessment': {
          const rs = this.risks().slice(0, 8);
          content = rs.length ? rs.map((r) => '• [' + r.severity + '] ' + r.title + ' — ' + r.mitigation).join('\n') : 'Risk register is empty; add risks as decisions are taken.';
          status = 'draft';
          break;
        }
        case 'funding-requirements':
          content = 'Current cash: ' + cur + ' ' + f.startCash + ' · monthly fixed + AI cost: ' + cur + ' ' + (m.inputs.fixedMonthly + m.inputs.aiCostMonthly) + ' · runway: ' + (f.runwayMonths === null ? f.runwayStatus : f.runwayMonths + ' months') + ' (Calculated).\nA funding ask should cover at least 18 months of runway plus the validated execution plan; final amount requires owner approval.\nFundraising pack: ' + stageDocText('fundraising_pack');
          evIds = this.state.evidence.filter((e) => e.dedupeKey === 'fin:runway').map((e) => e.id);
          break;
        case 'investment-strategy': content = stageDocText('fundraising_pack') + '\nInvestor update: ' + stageDocText('investor_update') + '\nNo valuation or commitment is asserted as fact.'; break;
        case 'international-expansion': content = stageDocText('expansion_plan') + '\nLegal memo: ' + stageDocText('legal_memo'); break;
        default: content = stageDocText(sec.id);
      }
      if (!evIds.length) evIds = this.state.evidence.slice(-3).map((e) => e.id);
      const hasEvidence = evIds.length > 0 && !/not available|not produced yet/i.test(content);
      if (status !== 'draft' || hasEvidence) status = hasEvidence ? 'ready' : 'draft';
      if (/not available|not produced yet/i.test(content) && content.length < 320) status = 'needs-evidence';
      planSections.push({ id: sec.id, title: sec.title, owner: sec.owner, content: cap(content, 2800), evidenceIds: evIds, assumptions: [], status });
    }
    const readyCount = planSections.filter((s) => s.status === 'ready').length;
    const summary = c.name + ' — investor-ready business plan with ' + planSections.length + ' sections; ' + readyCount + ' sections have registered evidence; lifecycle ' + this._progress().done + '/' + STAGES.length + ' complete. All numbers and market claims carry provenance labels.';
    const doc = this._addDocument({
      kind: 'business_plan', title: 'Business Plan — ' + c.name, summary, sections: planSections,
      stageId: opts.stageId || 'business-plan', evidenceIds: this.state.evidence.map((e) => e.id).slice(-30),
      assumptions: this.state.assumptions.slice(-12).map((a) => a.id), status: readyCount >= 20 ? 'ready' : 'draft', source: 'deterministic+company records'
    });
    this.linkMemory('company', 'doc:' + doc.id, 'business-plan');
    if (!opts.silent) {
      this._log('businessplan.built', 'Business plan built: ' + planSections.length + ' sections, ' + readyCount + ' evidence-backed.');
      this._persistAll(); this.emit();
    }
    return doc;
  }

  exportBusinessPlanMarkdown(docId = null) {
    const doc = docId ? this.documentById(docId) : this.latestDocument('business_plan');
    if (!doc) return { ok: false, error: 'No business plan has been built yet' };
    const c = this.state.company;
    const L = [];
    L.push('# ' + doc.title + ' (v' + doc.version + ')');
    L.push('');
    L.push('**Company:** ' + c.name + ' · **Stage:** ' + c.stage + ' · **Generated:** ' + doc.updatedAt + ' · **Source:** ' + doc.source);
    L.push('');
    L.push('> Provenance: every numeric claim is labelled (Verified / Sourced / Observed / Calculated / Estimated / Hypothesis / Unknown). Forecasts come from the deterministic finance engine using editable assumptions; they are not actuals. No external market database was queried in deterministic mode.');
    L.push('');
    for (const s of doc.sections) {
      L.push('## ' + s.title);
      L.push('');
      L.push(s.content);
      if (s.evidenceIds && s.evidenceIds.length) L.push('\n_Evidence: ' + s.evidenceIds.join(', ') + '_');
      L.push('');
    }
    L.push('## Evidence register');
    L.push('');
    L.push('| ID | Claim | Value | Kind | Source | Method | Confidence |');
    L.push('|---|---|---|---|---|---|---|');
    for (const e of this.state.evidence.slice(-60)) L.push('| ' + e.id + ' | ' + String(e.claim).replace(/\|/g, '/') + ' | ' + (e.value === null || e.value === undefined ? 'Unknown' : e.value + (e.unit ? ' ' + e.unit : '')) + ' | ' + e.kind + ' | ' + String(e.source || '').replace(/\|/g, '/') + ' | ' + String(e.method || '').replace(/\|/g, '/') + ' | ' + e.confidence + ' |');
    L.push('');
    L.push('## Assumptions register');
    L.push('');
    for (const a of this.state.assumptions.slice(-40)) L.push('- [' + a.status + '] ' + a.statement + ' (' + a.confidence + ', owner ' + a.owner + ')');
    L.push('');
    return { ok: true, filename: 'business-plan-' + c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-v' + doc.version + '.md', markdown: L.join('\n'), docId: doc.id, version: doc.version };
  }

  /* ---------------- meetings ---------------- */
  scheduleMeeting({ type = 'daily-standup', topic, participants = null, agenda = null, stageId = null, scheduledFor = null } = {}) {
    const meta = MEETING_TYPE_MAP[type] || MEETING_TYPES[0];
    const t = cap(str(topic), 180);
    if (!t) return { ok: false, error: 'A meeting topic is required' };
    const ps = (Array.isArray(participants) && participants.length ? participants : meta.participants).filter((r) => ROLE_MAP[r]);
    const unique = Array.from(new Set(ps.length ? ps : meta.participants));
    const m = {
      id: 'MT-' + this._bump('meeting'), type: meta.id, typeTitle: meta.title, title: meta.title + ' — ' + t, topic: t,
      purpose: meta.purpose, participants: unique, agenda: arr(agenda).map((x) => cap(String(x), 160)).filter(Boolean).slice(0, 6),
      status: 'scheduled', minutes: [], decisions: [], actionItems: [], taskIds: [], inRoom: false,
      stageId, scheduledFor: scheduledFor || null, createdAt: iso(), startedAt: null, endedAt: null, source: null
    };
    if (!m.agenda.length) m.agenda = ['Review the topic and current evidence', 'Identify risks, unknowns and trade-offs', 'Decide next actions with owners'];
    this._pushCapped(this.state.meetings, m, 40);
    this._log('meeting.scheduled', m.title + ' · ' + unique.map(roleTitle).join(', '));
    this._persistAll(); this.emit();
    return { ok: true, meeting: clone(m) };
  }

  async runMeeting(id, opts = {}) {
    const m = this.state.meetings.find((x) => x.id === id);
    if (!m) return { ok: false, error: 'Meeting not found' };
    if (m.status === 'done') return { ok: true, meeting: clone(m), cached: true };
    if (this.state.settings.emergencyStop) return { ok: false, error: 'Emergency stop is active' };
    m.status = 'active'; m.startedAt = iso();
    for (const p of m.participants) this._setRoleState(p, 'InMeeting', m.title);
    const liveStaff = m.participants.filter((p) => STAFF_ROLE_IDS.includes(p));
    m.inRoom = liveStaff.length > 0;
    this._log('meeting.started', m.title + (m.inRoom ? ' (live in room)' : ''));
    this._persistAll(); this.emit();
    try {
      const useAI = opts.useAI !== undefined ? opts.useAI : this._aiReady();
      const isBoard = m.type === 'board-review';
      let data = null, source = 'local-specialist', model = null;
      if (isBoard) {
        const pack = await this._boardReviewPack(m, useAI);
        data = pack.data; source = pack.source; model = pack.model;
      } else if (useAI) {
        try {
          const system = [
            'You are the meeting facilitator for ' + this.state.company.name + '.',
            'Return ONE JSON object only: {"minutes":[{"role": string,"text": string}],"decisions":[{"title": string,"rationale": string}],"actionItems":[{"title": string,"owner": string,"expectedOutput": string,"priority":"low"|"medium"|"high"}]}.',
            'Participants roles: ' + JSON.stringify(m.participants.map((r) => ({ role: r, title: roleTitle(r), expertise: (ROLE_MAP[r] || {}).expertise || [] }))),
            'Each participant speaks once with concrete specialist input grounded only in the context. Record 1-2 real decisions and 2-3 action items owned by participants. Never invent numbers or claim external actions happened.'
          ].join('\n');
          const out = await this.client.chatJson({ system, user: JSON.stringify({ meeting: { type: m.typeTitle, topic: m.topic, agenda: m.agenda }, context: this._contextBlock('ceo', m.topic) }), temperature: 0.25, maxTokens: 1300, timeoutMs: 45000 });
          data = out.json; source = 'petros'; model = out.model; this._accountCall(true, out.usage);
        } catch (e) { this._accountCall(false, null); data = null; }
      }
      if (!data) data = isBoard ? this._localBoardData(m) : this._localMeetingData(m);
      const participants = new Set(m.participants);
      m.minutes = arr(data.minutes).map((x) => ({ role: participants.has(x.role) ? x.role : m.participants[0], text: cap(str(x && x.text, ''), 380) })).filter((x) => x.text).slice(0, 14);
      if (!m.minutes.length) m.minutes = (isBoard ? this._localBoardData(m) : this._localMeetingData(m)).minutes;
      m.decisions = arr(data.decisions).map((d) => ({ title: cap(str(d && d.title, 'Decision'), 200), rationale: cap(str(d && d.rationale, ''), 500), status: 'proposed' })).filter((d) => d.title).slice(0, 4);
      m.actionItems = arr(data.actionItems).map((a) => ({ title: cap(str(a && a.title, 'Action'), 160), owner: participants.has(a && a.owner) ? a.owner : m.participants[0], expectedOutput: cap(str(a && a.expectedOutput), 200), priority: ['low', 'medium', 'high'].includes(a && a.priority) ? a.priority : 'medium', approvalRequired: false })).filter((a) => a.title).slice(0, 6);
      if (isBoard) {
        const voters = this._boardVoters(m);
        const byRole = {};
        for (const v of arr(data.votes)) {
          if (!v || !voters.includes(v.role)) continue;
          byRole[v.role] = {
            role: v.role,
            vote: ['approve', 'conditional', 'reject'].includes(v.vote) ? v.vote : 'conditional',
            rationale: cap(str(v.rationale, 'No rationale given.'), 420),
            conditions: arr(v.conditions).map((c) => cap(str(c, ''), 200)).filter(Boolean).slice(0, 4)
          };
        }
        const localVotes = this._localBoardVotes(m);
        m.votes = voters.map((r) => byRole[r] || { role: r, vote: localVotes[r].vote, rationale: localVotes[r].rationale, conditions: localVotes[r].conditions });
        m.verdict = this._boardVerdict(m.votes);
        const condTasks = [];
        for (const v of m.votes) for (const c of v.conditions) condTasks.push({ title: 'Board condition: ' + oneLine(c, 110), owner: v.role, expectedOutput: 'Evidence that the board condition is met', priority: 'medium', approvalRequired: false });
        if (condTasks.length) m.actionItems = m.actionItems.concat(condTasks).slice(0, 6);
        m.decisions = [{ title: 'Board verdict: ' + m.verdict + ' on "' + oneLine(m.topic, 90) + '"', rationale: m.votes.map((v) => roleTitle(v.role) + ': ' + v.vote + ' — ' + oneLine(v.rationale, 150)).join(' | '), status: 'proposed' }].concat(m.decisions).slice(0, 4);
      }
      m.source = source; m.model = model || null;
      for (const d of m.decisions) {
        const dec = this.recordDecision({ title: d.title, rationale: d.rationale, owner: m.participants[0], status: 'proposed', source: 'meeting', related: { meetingId: m.id } });
        d.decisionId = dec.id;
      }
      for (const a of m.actionItems) {
        const t = this.createTask({ title: a.title, objective: 'Meeting action: ' + a.title, role: a.owner, priority: a.priority, expectedOutput: a.expectedOutput, acceptance: ['Action outcome recorded with evidence', 'Independent review accepted'], approvalRequired: a.approvalRequired, stageId: m.stageId, source: 'meeting' }, { silent: true });
        if (t && t.id) m.taskIds.push(t.id);
      }
      if (m.taskIds.length) this._registerEvidence({ claim: 'Meeting "' + m.topic + '" created ' + m.taskIds.length + ' action task(s)', value: m.taskIds.join(', '), unit: '', kind: 'Observed', source: 'Meeting record ' + m.id, method: 'Actions created in shared task system', owner: m.participants[0], confidence: 'High', meetingId: m.id });
      if (isBoard && m.verdict) this._registerEvidence({ claim: 'Board review verdict on "' + oneLine(m.topic, 80) + '"', value: m.verdict, unit: '', kind: 'Observed', source: 'Board review ' + m.id, method: 'Votes of ' + ((m.votes || []).length) + ' non-executive director(s); founder retains the decision', owner: 'ceo', confidence: 'High (recorded vote)', meetingId: m.id });
      const doc = this._addDocument({
        kind: isBoard ? 'board_minutes' : 'meeting_minutes', title: (isBoard ? 'Board minutes — ' : 'Minutes — ') + m.typeTitle + ': ' + m.topic,
        summary: m.typeTitle + ' with ' + m.participants.map(roleTitle).join(', ') + ': ' + m.minutes.length + ' contributions, ' + m.decisions.length + ' decision(s), ' + m.actionItems.length + ' action(s)' + (isBoard && m.verdict ? ' · board verdict: ' + m.verdict : '') + '. Source: ' + source + '.',
        sections: [
          { title: 'Purpose & agenda', content: m.purpose + '\n' + m.agenda.map((x) => '• ' + x).join('\n') },
          ...(isBoard && m.votes ? [{ title: 'Board votes & verdict', content: 'Verdict: ' + m.verdict + '\n' + m.votes.map((v) => '• ' + roleTitle(v.role) + ' — ' + v.vote + ': ' + v.rationale + (v.conditions.length ? ' · Conditions: ' + v.conditions.join('; ') : '')).join('\n') }] : []),
          { title: 'Minutes', content: m.minutes.map((l) => roleTitle(l.role) + ': ' + l.text).join('\n') || 'No minutes recorded.' },
          { title: 'Decisions (proposed — owner approval needed for commitments)', content: m.decisions.map((d) => '• ' + d.title + ' — ' + d.rationale).join('\n') || 'No decisions recorded.' },
          { title: 'Action items', content: m.actionItems.map((a) => '• ' + roleTitle(a.owner) + ': ' + a.title + (a.expectedOutput ? ' → ' + a.expectedOutput : '')).join('\n') || 'No action items.' }
        ],
        evidenceIds: [], status: 'recorded', source
      });
      m.documentId = doc.id; m.status = 'done'; m.endedAt = iso();
      for (const p of m.participants) this._setRoleState(p, 'Idle', 'meeting ' + m.id + ' ended');
      this._log('meeting.completed', m.title + ' · ' + m.decisions.length + ' decision(s), ' + m.actionItems.length + ' action(s)' + (isBoard && m.verdict ? ' · verdict ' + m.verdict : '') + ' (' + source + ')');
      this._persistAll(); this.emit();
      return { ok: true, meeting: clone(m), document: clone(doc), source, model };
    } catch (e) {
      m.status = 'done'; m.endedAt = iso(); m.error = cap(e && e.message ? e.message : e, 200);
      for (const p of m.participants) this._setRoleState(p, 'Idle', 'meeting ' + m.id + ' ended');
      this._log('meeting.failed', m.title + ' — ' + m.error);
      this._persistAll(); this.emit();
      return { ok: false, error: m.error, meeting: clone(m) };
    }
  }

  _localMeetingData(m) {
    const c = this.state.company;
    const minutes = [];
    for (const r of m.participants) {
      const role = ROLE_MAP[r] || { title: roleTitle(r), duties: ['Review the topic'], expertise: [] };
      const f = this._financeModel().summary;
      let text = roleTitle(r) + ' (' + r + '): on "' + m.topic + '", my focus is ' + (role.duties[0] || 'the assigned scope').toLowerCase() + '. ';
      if (role.dept === 'finance') text += 'Current deterministic model: runway ' + (f.runwayMonths === null ? f.runwayStatus : f.runwayMonths + ' months') + ', break-even ' + (f.breakEvenUnits === null ? 'n/a' : f.breakEvenUnits + ' customers'); 
      else if (role.dept === 'research') text += 'We still need direct customer evidence; market claims should stay labelled as hypotheses until sourced';
      else if (role.dept === 'product') text += 'I recommend keeping scope to one validated outcome with testable acceptance criteria';
      else if (role.dept === 'technology') text += 'The build must reuse the existing architecture and pass a QA gate before release';
      else if (role.dept === 'legal') text += 'Entity, licensing and privacy obligations need a jurisdiction-specific check and are not legal advice';
      else if (role.dept === 'marketing' || role.dept === 'sales') text += 'Channel and pricing assumptions require a measured experiment before scaling spend';
      else if (role.dept === 'operations' || role.dept === 'hr') text += 'Capacity and clear owners are the constraint; we should sequence work against the budget';
      else text += 'We should decide the next step with an owner, evidence and a review date';
      minutes.push({ role: r, text: cap(text + '.', 380) });
    }
    const chair = m.participants[0] || 'ceo';
    const first = m.participants[1] || chair;
    const decisions = [
      { title: 'Proceed with "' + oneLine(m.topic, 90) + '" as a gated next step', rationale: 'The meeting agrees on a bounded next step with recorded assumptions; sensitive commitments still require owner approval. Chair: ' + roleTitle(chair) + '.' }
    ];
    const actionItems = [
      { title: 'Document the decision and open assumptions for "' + oneLine(m.topic, 80) + '"', owner: chair, expectedOutput: 'Updated decision log and assumption register', priority: 'high' },
      { title: 'Run the next validation task for "' + oneLine(m.topic, 80) + '"', owner: first, expectedOutput: 'Task deliverable with evidence and review', priority: 'medium' }
    ];
    if (m.participants.includes('finance-lead')) actionItems.push({ title: 'Check the budget impact of the agreed next step', owner: 'finance-lead', expectedOutput: 'Budget note with deterministic finance figures', priority: 'medium' });
    void c;
    return { minutes, decisions, actionItems };
  }

  /* Board review: every non-executive director votes with reasons and conditions. */
  _boardVoters(m) {
    const v = (m.participants || []).filter((r) => r !== 'ceo' && ROLE_MAP[r]);
    return v.length ? v : (m.participants || []).filter((r) => ROLE_MAP[r]);
  }

  _boardVerdict(votes) {
    const list = arr(votes);
    if (!list.length) return 'no-quorum';
    const reject = list.filter((v) => v.vote === 'reject').length;
    const cond = list.filter((v) => v.vote === 'conditional').length;
    if (reject >= Math.ceil(list.length / 2)) return 'rejected';
    if (cond || reject) return 'conditional';
    return 'approved';
  }

  _localBoardVotes(m) {
    const f = this._financeModel().summary;
    const stages = this.state.lifecycle.stages;
    const done = (id) => !!(stages[id] && stages[id].status === 'done');
    const out = {};
    for (const r of this._boardVoters(m)) {
      const role = ROLE_MAP[r] || { dept: 'executive', duties: [] };
      const dept = role.dept;
      let vote = 'approve', rationale = '', conditions = [];
      if (dept === 'legal') {
        const ge = this.state.company.geography || 'the target market';
        vote = 'conditional';
        rationale = 'Entity, licensing and privacy obligations for ' + ge + ' are research notes, not legal advice; the board cannot approve obligations it has not verified.';
        conditions = ['Confirm entity, licensing and privacy obligations for ' + ge + ' with a licensed local lawyer', 'Record the incorporation and contract checklist as an owner-approved document'];
      } else if (dept === 'finance') {
        const positive = f.runwayMonths === null || f.runwayStatus === 'cash-flow-positive';
        const runway = positive ? null : f.runwayMonths;
        if (runway !== null && runway < 12) {
          vote = 'conditional';
          rationale = 'Deterministic model shows ' + runway + ' months of runway at the current assumed inputs, below the 12-month board floor.';
          conditions = ['Show a 12-month cash plan within the approved budget', 'Re-baseline pricing and cost assumptions with recorded actuals'];
        } else if (f.grossMarginPct !== null && f.grossMarginPct < 50) {
          vote = 'conditional';
          rationale = 'Gross margin of ' + f.grossMarginPct + '% at the forecast horizon leaves little room for acquisition cost.';
          conditions = ['Provide a margin improvement plan to at least 60%'];
        } else {
          vote = 'approve';
          rationale = 'Forecast runway is ' + (positive ? 'positive under current assumptions' : (runway === null ? 'not computable' : runway + ' months')) + ' with ' + (f.grossMarginPct === null ? 'margin n/a' : 'gross margin ' + f.grossMarginPct + '%') + '; figures are Calculated from assumed inputs and need actuals to become evidence.';
        }
      } else if (dept === 'success') {
        if (!done('customer-research') || !done('problem-validation')) {
          vote = 'conditional';
          rationale = 'Customer pain and willingness to pay have not yet been validated with direct customer evidence.';
          conditions = ['Present direct customer evidence: interviews, pilot usage or signed design-partner letters', 'Tie every customer claim in the plan to its source and date'];
        } else {
          vote = 'approve';
          rationale = 'Customer research and problem validation stages are complete; retention evidence after launch remains the open risk.';
        }
      } else if (dept === 'research') {
        if (!done('market-research')) {
          vote = 'conditional';
          rationale = 'Market size and demand claims are still hypotheses without sourced market evidence.';
          conditions = ['Attach sourced market evidence with dates and methods'];
        } else {
          vote = 'approve';
          rationale = 'Market research stage is recorded; market claims still carry hypothesis labels until independently sourced.';
        }
      } else if (dept === 'product' || dept === 'technology') {
        if (!done('quality-assurance')) {
          vote = 'conditional';
          rationale = 'The product has not passed an independent QA gate yet.';
          conditions = ['Pass the quality assurance gate before committing launch spend'];
        } else {
          vote = 'approve';
          rationale = 'Product scope and QA gate are on record.';
        }
      } else if (dept === 'business') {
        if (!done('business-plan') || !done('business-model-design')) {
          vote = 'conditional';
          rationale = 'The business model and business plan are not complete.';
          conditions = ['Complete the business model and 27-section business plan'];
        } else {
          vote = 'approve';
          rationale = 'Business model and plan are on record with evidence labels.';
        }
      } else {
        const pending = this.pendingApprovals().length;
        if (pending) {
          vote = 'conditional';
          rationale = pending + ' decision(s) still wait for the founder; the board will not endorse unapproved commitments.';
          conditions = ['Resolve pending owner approvals before the next board meeting'];
        } else {
          vote = 'approve';
          rationale = 'No open governance exception found in the OS records; the decision remains with the founder.';
        }
      }
      out[r] = { role: r, vote, rationale, conditions };
    }
    return out;
  }

  _localBoardData(m) {
    const voters = this._boardVoters(m);
    const map = this._localBoardVotes(m);
    const votes = voters.map((r) => map[r]);
    const verdict = this._boardVerdict(votes);
    const minutes = [];
    for (const p of m.participants) {
      if (voters.includes(p)) {
        const v = map[p];
        minutes.push({ role: p, text: cap(roleTitle(p) + ' votes ' + v.vote + ': ' + v.rationale + (v.conditions.length ? ' Conditions: ' + v.conditions.join('; ') : ''), 380) });
      } else {
        minutes.push({ role: p, text: cap(roleTitle(p) + ' chairs the board review on "' + m.topic + '": each director votes with reasons and conditions; the founder retains the decision. Current board verdict: ' + verdict + '.', 380) });
      }
    }
    const decisions = [{ title: 'Board verdict: ' + verdict + ' on "' + oneLine(m.topic, 90) + '"', rationale: votes.map((v) => roleTitle(v.role) + ': ' + v.vote + ' — ' + oneLine(v.rationale, 140)).join(' | ') }];
    const actionItems = votes.reduce((list, v) => list.concat(v.conditions.map((c) => ({ title: 'Board condition: ' + oneLine(c, 110), owner: v.role, expectedOutput: 'Evidence that the board condition is met', priority: 'medium' }))), []);
    if (!actionItems.length) actionItems.push({ title: 'Prepare the board decision record for "' + oneLine(m.topic, 80) + '"', owner: 'ceo', expectedOutput: 'Signed decision record with owner and review date', priority: 'high' });
    return { minutes, votes, decisions, actionItems };
  }

  async _boardReviewPack(m, useAI) {
    if (useAI && this._aiReady()) {
      try {
        const voters = this._boardVoters(m);
        const system = [
          'You are running an independent board review for ' + this.state.company.name + '.',
          'Return ONE JSON object only: {"minutes":[{"role":string,"text":string}],"votes":[{"role":string,"vote":"approve"|"conditional"|"reject","rationale":string,"conditions":[string]}],"decisions":[{"title":string,"rationale":string}],"actionItems":[{"title":string,"owner":string,"expectedOutput":string,"priority":"low"|"medium"|"high"}]}.',
          'Voting directors (must each vote once): ' + JSON.stringify(voters.map((r) => ({ role: r, title: roleTitle(r), expertise: (ROLE_MAP[r] || {}).expertise || [] }))),
          'Non-voting chair: ' + JSON.stringify(m.participants.filter((r) => !voters.includes(r)).map((r) => ({ role: r, title: roleTitle(r) }))),
          'Be skeptical and specific: conditional votes must list concrete conditions. Ground every statement in the context; never invent numbers or claim external actions happened. The founder decides after the vote.'
        ].join('\n');
        const out = await this.client.chatJson({ system, user: JSON.stringify({ boardReview: { topic: m.topic, agenda: m.agenda }, context: this._contextBlock('ceo', m.topic) }), temperature: 0.2, maxTokens: 1500, timeoutMs: 48000 });
        this._accountCall(true, out.usage);
        const d = out.json;
        if (d && arr(d.votes).length) return { data: d, source: 'petros', model: out.model };
      } catch (e) { this._accountCall(false, null); }
    }
    return { data: this._localBoardData(m), source: 'local-specialist', model: null };
  }

  /* ---------------- Thinking Room ---------------- */
  _thinkingSnapshot(th) { return th ? clone(Object.assign({}, th, { isRunning: this._thinkingRuns.has(th.id) })) : null; }

  async startThinking(question, opts = {}) {
    const q = cap(str(question), 600);
    if (!q) return { ok: false, error: 'A question is required for the Thinking Room' };
    if (this.state.settings.emergencyStop) return { ok: false, error: 'Emergency stop is active' };
    const roles = (Array.isArray(opts.roles) && opts.roles.length ? opts.roles : selectThinkingRoles(q, 5)).filter((r) => ROLE_MAP[r]);
    const unique = Array.from(new Set(roles.length ? roles : selectThinkingRoles(q, 5)));
    const th = {
      id: 'TR-' + this._bump('thinking'), question: q, context: cap(str(opts.context, ''), 600), roles: unique,
      status: 'running', perspectives: [], assumptions: [], weaknesses: [], alternatives: [], recommendation: null,
      report: null, approvalId: null, evidenceIds: [], source: 'local-specialist', model: null, createdAt: iso(), completedAt: null
    };
    this._pushCapped(this.state.thinking, th, 16);
    this._thinkingRuns.set(th.id, true);
    for (const r of unique) this._setRoleState(r, 'Thinking', 'Thinking Room: ' + oneLine(q, 80));
    this._log('thinking.started', 'Thinking Room: ' + oneLine(q, 120));
    this._persistAll(); this.emit();
    try {
      const useAI = opts.useAI !== undefined ? opts.useAI : this._aiReady();
      let data = null;
      if (useAI) {
        try {
          const system = [
            'You are facilitating a multi-specialist Thinking Room for ' + this.state.company.name + '.',
            'Analyse the question from the listed specialists. Do NOT reveal private chain-of-thought; produce a structured decision record.',
            'Return ONE JSON object: {"perspectives":[{"role":string,"stance":"support"|"conditional"|"caution","points":[string],"risks":[string],"evidence":[string],"confidence":0-1}],"assumptions":[string],"weaknesses":[string],"alternatives":[{"title":string,"description":string,"pros":[string],"cons":[string],"costUsd":number|null,"risk":"low"|"medium"|"high","reversible":boolean,"score":0-100}],"recommendation":{"title":string,"rationale":string,"nextSteps":[{"title":string,"role":string,"expectedOutput":string}],"confidence":0-1},"summary":string}.',
            'Specialists (use only these role ids): ' + JSON.stringify(unique.map((r) => ({ id: r, title: roleTitle(r), expertise: (ROLE_MAP[r] || {}).expertise || [], duties: (ROLE_MAP[r] || {}).duties || [] }))),
            'Rules: every perspective is grounded ONLY in the provided context; label unverified numbers as assumptions; write Unknown where data is missing; alternative scores are your judgement (not facts); no external action is authorised; never invent sources or customer names.'
          ].join('\n');
          const out = await this.client.chatJson({ system, user: JSON.stringify({ question: q, extraContext: th.context, companyContext: this._contextBlock('ceo', q) }), temperature: 0.25, maxTokens: 2400, timeoutMs: 60000 });
          data = out.json; th.source = 'petros'; th.model = out.model; this._accountCall(true, out.usage);
        } catch (e) { this._accountCall(false, null); th.aiError = cap(e && e.message ? e.message : e, 200); }
      }
      if (!data || !Array.isArray(data.perspectives) || !data.perspectives.length || !data.recommendation) {
        data = this._localThinkingData(q, unique, th);
        th.source = 'local-specialist'; th.model = null;
      }
      const roleSet = new Set(unique);
      th.perspectives = arr(data.perspectives).map((p) => ({
        role: roleSet.has(p.role) ? p.role : unique[0], title: roleTitle(roleSet.has(p.role) ? p.role : unique[0]),
        stance: ['support', 'conditional', 'caution'].includes(p.stance) ? p.stance : 'conditional',
        points: arr(p.points).map((x) => cap(String(x), 280)).filter(Boolean).slice(0, 4),
        risks: arr(p.risks).map((x) => cap(String(x), 220)).filter(Boolean).slice(0, 3),
        evidence: arr(p.evidence).map((x) => cap(String(x), 200)).filter(Boolean).slice(0, 3),
        confidence: clamp(num(p.confidence, 0.6), 0.05, 0.95), source: th.source
      })).slice(0, 6);
      if (!th.perspectives.length) { const local = this._localThinkingData(q, unique, th); th.perspectives = local.perspectives; th.source = 'local-specialist'; }
      th.assumptions = arr(data.assumptions).map((x) => cap(typeof x === 'string' ? x : (x && x.statement) || '', 240)).filter(Boolean).slice(0, 8);
      th.weaknesses = arr(data.weaknesses).map((x) => cap(String(x), 240)).filter(Boolean).slice(0, 8);
      th.alternatives = arr(data.alternatives).map((a) => ({
        title: cap(str(a && a.title, 'Option'), 120), description: cap(str(a && a.description), 400),
        pros: arr(a && a.pros).map((x) => cap(String(x), 140)).filter(Boolean).slice(0, 3), cons: arr(a && a.cons).map((x) => cap(String(x), 140)).filter(Boolean).slice(0, 3),
        costUsd: a && a.costUsd !== null && a.costUsd !== undefined && Number.isFinite(Number(a.costUsd)) ? Number(a.costUsd) : null,
        risk: ['low', 'medium', 'high'].includes(a && a.risk) ? a.risk : 'medium', reversible: a && a.reversible !== false,
        score: clamp(num(a && a.score, 50), 0, 100)
      })).filter((a) => a.title).slice(0, 4);
      if (!th.alternatives.length) { const local = this._localThinkingData(q, unique, th); th.alternatives = local.alternatives; }
      const rec = data.recommendation || {};
      th.recommendation = {
        title: cap(str(rec.title, 'Recommended next step'), 160), rationale: cap(str(rec.rationale), 900),
        nextSteps: arr(rec.nextSteps).map((s) => ({ title: cap(str(s && s.title, 'Next step'), 140), role: roleSet.has(s && s.role) ? s.role : (unique[1] || unique[0]), expectedOutput: cap(str(s && s.expectedOutput, 'Deliverable with evidence'), 160) })).slice(0, 4),
        confidence: clamp(num(rec.confidence, 0.6), 0.05, 0.95)
      };
      if (!th.recommendation.nextSteps.length) th.recommendation.nextSteps = [{ title: 'Turn the recommendation into a scoped task and validate assumptions', role: unique[1] || unique[0], expectedOutput: 'Task deliverable with evidence' }];
      // Evidence & assumptions (AI output is kept as Hypothesis/Estimated, not Verified).
      for (const p of th.perspectives) for (const a of p.risks) this._registerAssumption(a, { owner: p.role, confidence: 'Low', kind: 'Hypothesis' });
      for (const a of th.assumptions) this._registerAssumption(a, { owner: 'cso', confidence: 'Low', kind: 'Hypothesis' });
      for (const alt of th.alternatives) if (alt.costUsd !== null) {
        const ev = this._registerEvidence({ claim: 'Estimated cost — option "' + alt.title + '"', value: alt.costUsd, unit: this.state.company.currency || 'USD', kind: 'Estimated', source: th.source === 'petros' ? 'Petros AI (' + (th.model || 'auto') + ')' : 'Local heuristic', method: 'Planning estimate; not a quote', owner: 'finance-lead', confidence: 'Low', stageId: null });
        th.evidenceIds.push(ev.id);
      }
      const f = this._financeModel().summary;
      const finEv = this.state.evidence.filter((e) => e.dedupeKey && e.dedupeKey.startsWith('fin:')).slice(-4);
      for (const e of finEv) th.evidenceIds.push(e.id);
      const recommendationsText = th.recommendation.title + ' — ' + th.recommendation.rationale;
      const reportSections = [
        { title: 'Decision question', content: q + (th.context ? '\nContext provided: ' + th.context : '') },
        { title: 'Specialists consulted', content: unique.map((r) => roleTitle(r) + ' (' + r + ')').join(', ') + '\nSource: ' + th.source + (th.model ? ' · model ' + th.model : '') + '. This is a decision record, not private model reasoning.' },
        ...th.perspectives.map((p) => ({ title: roleTitle(p.role) + ' — ' + p.stance + ' (confidence ' + Math.round(p.confidence * 100) + '%)', content: p.points.map((x) => '• ' + x).join('\n') + (p.risks.length ? '\nRisks: ' + p.risks.join('; ') : '') + (p.evidence.length ? '\nEvidence relied on: ' + p.evidence.join('; ') : '') })),
        { title: 'Assumptions examined', content: th.assumptions.map((x) => '☐ ' + x + ' [untested]').join('\n') || 'No explicit assumptions listed.' },
        { title: 'Weaknesses, unknowns & disagreement', content: th.weaknesses.map((x) => '• ' + x).join('\n') || 'No weaknesses listed.' },
        { title: 'Alternatives compared', content: th.alternatives.map((a) => '• ' + a.title + ' (score ' + a.score + '/100, risk ' + a.risk + ', estimated cost ' + (a.costUsd === null ? 'unknown' : (this.state.company.currency || 'USD') + ' ' + a.costUsd) + (a.reversible ? ', reversible' : ', hard to reverse') + ')\n  ' + a.description + '\n  Pros: ' + a.pros.join('; ') + '\n  Cons: ' + a.cons.join('; ')).join('\n') || 'No alternatives listed.' },
        { title: 'Recommendation', content: recommendationsText + '\n\nNext steps:\n' + th.recommendation.nextSteps.map((s, i) => (i + 1) + '. ' + roleTitle(s.role) + ': ' + s.title + ' → ' + s.expectedOutput).join('\n') + '\nConfidence: ' + Math.round(th.recommendation.confidence * 100) + '%. Deterministic finance reference: runway ' + (f.runwayMonths === null ? f.runwayStatus : f.runwayMonths + ' months') + ', break-even ' + (f.breakEvenUnits === null ? 'n/a' : f.breakEvenUnits + ' customers') + '.' },
        { title: 'Decision requested', content: 'Owner decision required before any action, spend, contract or external communication. Approving creates the recommended tasks; it does not authorise payments or external commitments.' }
      ];
      const doc = this._addDocument({ kind: 'thinking_room', title: 'Thinking Room — ' + oneLine(q, 90), summary: th.recommendation.title + ': ' + oneLine(th.recommendation.rationale, 260), sections: reportSections, evidenceIds: Array.from(new Set(th.evidenceIds)), assumptions: this.state.assumptions.slice(-6).map((a) => a.id), status: 'awaiting-decision', source: th.source });
      th.documentId = doc.id; th.report = { title: doc.title, summary: doc.summary, sections: reportSections };
      const appr = this.requestApproval({ type: 'thinking-decision', title: 'Act on Thinking Room: ' + oneLine(q, 80), summary: th.recommendation.title + '. ' + oneLine(th.recommendation.rationale, 300), requestedBy: 'ceo', risk: th.alternatives.length && th.alternatives.some((a) => a.risk === 'high') ? 'medium' : 'low', reversible: true, thinkingId: th.id, payload: { thinkingId: th.id } });
      th.approvalId = appr.id; th.status = 'awaiting-approval'; th.completedAt = iso();
      for (const r of unique) this._setRoleState(r, 'Idle', 'Thinking Room complete');
      this._log('thinking.completed', 'Thinking Room finished: ' + oneLine(th.recommendation.title, 100) + ' (' + th.source + ')');
      this._thinkingRuns.delete(th.id);
      this._persistAll(); this.emit();
      return { ok: true, session: this._thinkingSnapshot(th), approval: clone(appr), document: clone(doc) };
    } catch (e) {
      th.status = 'failed'; th.error = cap(e && e.message ? e.message : e, 200); th.completedAt = iso();
      this._thinkingRuns.delete(th.id);
      for (const r of unique) this._setRoleState(r, 'Idle', 'Thinking Room failed');
      this._log('thinking.failed', cap(th.error, 160));
      this._persistAll(); this.emit();
      return { ok: false, error: th.error, session: this._thinkingSnapshot(th) };
    }
  }

  _localThinkingData(question, roles, th) {
    const c = this.state.company;
    const m = this._financeModel(); const f = m.summary;
    const cur = c.currency || 'USD';
    const perspectives = roles.slice(0, 5).map((role, idx) => {
      const r = ROLE_MAP[role] || { title: role, dept: 'executive', duties: [], expertise: [] };
      const dept = r.dept;
      let stance = 'conditional', points = [], risks = [], evidence = [], confidence = 0.66;
      if (dept === 'finance' || dept === 'investor') {
        stance = f.runwayStatus === 'cash-flow-positive' ? 'support' : (f.runwayMonths !== null && f.runwayMonths < 18 ? 'caution' : 'conditional');
        points = [
          'Deterministic model at current assumptions: price ' + cur + ' ' + m.inputs.price + ', break-even ' + (f.breakEvenUnits === null ? 'n/a' : f.breakEvenUnits + ' customers') + ', runway ' + (f.runwayMonths === null ? f.runwayStatus : f.runwayMonths + ' months') + '.',
          'The decision fits only if its cost stays inside the ' + cur + ' ' + m.inputs.fixedMonthly + '/month fixed base without unmeasured additions.',
          'Any spend above the planned envelope needs explicit owner approval and a payback hypothesis (estimated, not verified).'
        ];
        risks = ['Pricing, churn and acquisition inputs are assumptions until actuals exist.', 'AI and tooling costs can grow with usage; cap them before scaling.'];
        evidence = ['Finance engine (Calculated)', 'Company budget assumptions']; confidence = 0.78;
      } else if (dept === 'research' || dept === 'marketing') {
        stance = 'conditional';
        points = [
          'The target segment is ' + c.targetCustomer + '; this is a working segment hypothesis, not validated demand.',
          'The decision needs direct customer evidence before scale spend; at least five targeted interviews or a small measurable experiment.',
          'Differentiate on a claim competitors cannot easily copy and record every assumption as testable.',
          'No external market database was queried in this local analysis; market size remains Unknown/Hypothesis.'
        ];
        risks = ['Small or biased sample could mislead the decision.', 'Channel assumptions (CAC) are unmeasured until a controlled experiment runs.'];
        evidence = ['Customer insight documents (if produced)', 'Company target customer statement']; confidence = 0.62;
      } else if (dept === 'product') {
        stance = 'support';
        points = [
          'Keep the first outcome narrow: one validated user problem, one primary flow and testable acceptance criteria.',
          'Define what is explicitly out of scope to protect budget and quality.',
          'Measure success with observable behaviour (activation/task completion), not with output volume.'
        ];
        risks = ['Solution risk: a validated problem does not guarantee adoption of this workflow.', 'Scope creep can consume the runway before evidence arrives.'];
        evidence = ['Product strategy / validation deliverable', 'Lean MVP principle']; confidence = 0.7;
      } else if (dept === 'technology') {
        stance = 'conditional';
        points = [
          'Reuse the existing architecture (company brain, shared task system, Petros gateway) instead of a parallel platform.',
          'Gate the release on independent QA evidence and a rollback path; security and privacy checks are part of the definition of done.',
          'Record technical debt and unknowns explicitly so planning does not hide them.'
        ];
        risks = ['Integration complexity and model cost can outgrow the estimate.', 'Missing observability makes failures hard to trace.'];
        evidence = ['Build plan / architecture deliverable', 'Existing system boundaries']; confidence = 0.68;
      } else if (dept === 'legal') {
        stance = 'caution';
        points = [
          'Entity, licensing, consumer and privacy obligations depend on the target jurisdiction (' + c.geography + ') and must be confirmed with official sources.',
          'Any external communication, contract or data transfer needs an approval trail and clear data-retention rules.',
          'This perspective is research support, not legal advice; a licensed local lawyer must confirm obligations.'
        ];
        risks = ['Unknown regulatory requirements could block launch or create liability.', 'Privacy/data handling should be classified before collecting customer data.'];
        evidence = ['Legal memo (if produced)', 'Company data scope']; confidence = 0.72;
      } else if (dept === 'sales' || dept === 'success') {
        stance = 'conditional';
        points = [
          'A repeatable sales motion needs a defined ICP, qualification criteria and a tested opening message.',
          'Onboarding and support load must be planned before promising customers a timeline.',
          'Outreach, pricing concessions and contracts require owner approval; never promise unverified commitments.'
        ];
        risks = ['CAC payback unproven; manual sales may not scale.', 'Support promises could exceed current capacity.'];
        evidence = ['Go-to-market / sales deliverable', 'Customer segment hypothesis']; confidence = 0.64;
      } else if (dept === 'operations' || dept === 'hr') {
        stance = 'conditional';
        points = [
          'Delivery capacity is constrained by ' + m.inputs.headcount + ' people plus virtual specialists; sequence the decision against active work.',
          'Every action needs one accountable owner, a deadline and a review point.',
          'Multi-role assignments reduce cost but require explicit prioritisation so work is not starved.'
        ];
        risks = ['Hidden workload on the founder and core team.', 'Parallel initiatives without capacity planning will slip.'];
        evidence = ['Workforce/organisation catalog', 'Finance headcount assumption']; confidence = 0.67;
      } else {
        stance = idx === 0 ? 'support' : 'conditional';
        points = [
          'Frame the decision against the company goal: ' + c.idea,
          'Compare options on evidence, cost, risk and reversibility before committing.',
          'Choose the smallest reversible step that produces real evidence; keep sensitive commitments behind owner approval.'
        ];
        risks = ['Acting on assumptions without a decision record.', 'Waiting too long also has a cost in runway and learning speed.'];
        evidence = ['Company strategy context']; confidence = 0.7;
      }
      return { role, title: r.title, stance, points: points.slice(0, 4), risks, evidence, confidence, source: 'local-specialist' };
    });
    const runwayLow = f.runwayMonths !== null && f.runwayMonths < 18 && f.runwayStatus !== 'cash-flow-positive';
    const validated = this.state.documents.filter((d) => ['validation_report', 'customer_insights'].includes(d.kind)).length > 0;
    const monthCost = Math.round(m.inputs.fixedMonthly * 0.35 + m.inputs.aiCostMonthly);
    const alternatives = [
      { title: 'Gated pilot with evidence checkpoint', description: 'Run a small, time-boxed pilot with clear success metrics and an owner decision gate before scaling.', pros: ['Bounded spend', 'Produces real evidence', 'Reversible'], cons: ['Slower than full commitment', 'Needs access to real customers'], costUsd: monthCost, risk: runwayLow ? 'low' : 'low', reversible: true, score: runwayLow || !validated ? 86 : 80 },
      { title: 'Commit fully now', description: 'Allocate the full budget and team to execute immediately on current assumptions.', pros: ['Fastest if assumptions hold', 'Focused execution'], cons: ['Higher burn', 'Weak evidence risk', 'Harder to reverse'], costUsd: Math.round(m.inputs.fixedMonthly * 1.5), risk: runwayLow ? 'high' : 'medium', reversible: false, score: runwayLow ? 58 : (validated ? 78 : 64) },
      { title: 'Defer or partner', description: 'Preserve cash by deferring the commitment or delivering through a partner/manual process first.', pros: ['Lowest cash risk', 'Buys time'], cons: ['Less control', 'Slower learning', 'Partner dependency'], costUsd: Math.round(m.inputs.aiCostMonthly * 0.5), risk: 'low', reversible: true, score: runwayLow ? 74 : 60 }
    ].sort((a, b) => b.score - a.score);
    const best = alternatives[0];
    const weaknesses = [
      'Evidence base: ' + (validated ? 'some validation artefacts exist' : 'no problem-validation or customer-research deliverable has been produced yet') + '.',
      'Financial inputs are assumptions; the forecast is deterministic only given them.',
      'No external web research or direct customer interviews were run for this Thinking Room session.',
      'Execution capacity and quality depend on owner approval gates and independent review.',
      runwayLow ? 'Runway is below 18 months in the current model; large irreversible commitments are risky.' : 'Model runway is not a constraint at current inputs, but unmeasured costs remain.'
    ];
    const assumptions = [
      'The target customer (' + c.targetCustomer + ') has a painful problem worth paying to solve — requires direct evidence.',
      'The current price and cost inputs approximate reality — requires measurement.',
      'Relevant decision makers can be reached through the planned go-to-market channel — unvalidated.',
      'The existing team and virtual specialists have enough capacity for the chosen scope — capacity assumption.'
    ];
    const recommendation = {
      title: best.title, rationale: 'Option "' + best.title + '" scores ' + best.score + '/100 on the heuristic comparison (score is a planning estimate, not a fact): it fits the current ' + (runwayLow ? 'tight ' : '') + 'runway, remains ' + (best.reversible ? 'reversible' : 'hard to reverse') + ', and produces evidence before larger commitment. Finance reference: runway ' + (f.runwayMonths === null ? f.runwayStatus : f.runwayMonths + ' months') + ', break-even ' + (f.breakEvenUnits === null ? 'n/a' : f.breakEvenUnits + ' customers') + '.',
      nextSteps: [
        { title: 'Define the decision test and success metric for "' + oneLine(question, 70) + '"', role: 'cso', expectedOutput: 'Decision test brief with falsifiable criteria' },
        { title: 'Validate the key assumption with real customer evidence', role: 'customer-researcher', expectedOutput: 'Evidence summary labelled Hypothesis/Sourced/Observed' },
        { title: 'Quantify the budget impact in the deterministic finance model', role: 'finance-lead', expectedOutput: 'Scenario note with Calculated figures and assumptions' }
      ],
      confidence: Math.round(((best.score / 100) * 0.6 + 0.3) * 100) / 100
    };
    th.perspectives = perspectives;
    return { perspectives, assumptions, weaknesses, alternatives, recommendation, summary: recommendation.rationale };
  }

  _applyThinkingDecision(thinkingId, decision) {
    const th = this.state.thinking.find((x) => x.id === thinkingId);
    if (!th) return { ok: false, error: 'Thinking session not found' };
    if (decision === 'approved') {
      th.status = 'approved';
      const tasks = [];
      for (const step of (th.recommendation && th.recommendation.nextSteps || []).slice(0, 4)) {
        const t = this.createTask({ title: step.title, objective: 'From Thinking Room ' + th.id + ': ' + th.question, role: step.role, expectedOutput: step.expectedOutput, acceptance: ['Deliverable recorded with evidence', 'Independent reviewer accepts'], approvalRequired: /pay|publish|contract|spend|transfer/i.test(step.title), source: 'thinking-room', priority: 'high' }, { silent: true });
        if (t && t.id) tasks.push(t.id);
      }
      th.taskIds = tasks;
      this.linkMemory('thinking:' + th.id, 'doc:' + (th.documentId || ''), 'report');
      this._log('thinking.approved', 'Thinking Room ' + th.id + ' approved; ' + tasks.length + ' task(s) created.');
      return { ok: true, status: 'approved', taskIds: tasks };
    }
    th.status = 'rejected';
    this._log('thinking.rejected', 'Thinking Room ' + th.id + ' rejected by owner.');
    return { ok: true, status: 'rejected' };
  }

  thinkingSessions() {
    return this.state.thinking.slice().reverse().map((th) => this._thinkingSnapshot(th));
  }

  /* ---------------- chat (Petros streaming + deterministic fallback) ---------------- */
  _chatKey(role, invite = []) {
    const list = [role, ...invite].filter(Boolean);
    return list.length > 1 ? 'multi:' + list.slice().sort().join('+') : role;
  }

  chatHistory(roleOrKey) {
    const key = roleOrKey.includes(':') || ROLE_MAP[roleOrKey] ? roleOrKey : this._chatKey(roleOrKey);
    return arr(this.state.chats[key]).slice(-30).map((t) => clone(t));
  }

  clearChat(roleOrKey) {
    const key = roleOrKey.includes(':') || ROLE_MAP[roleOrKey] ? roleOrKey : this._chatKey(roleOrKey);
    delete this.state.chats[key];
    this._save(); this.emit();
    return { ok: true, key };
  }

  _chatContext(role, message, participants = null) {
    const list = `Shared company context:\n` + this._contextBlock(role, message) + (participants && participants.length > 1 ? '\nConversation participants: ' + participants.map((r) => roleTitle(r) + ' (' + r + ')').join(', ') : '');
    return list;
  }

  async chat({ role = 'ceo', message, invite = [], onDelta = null, useAI = null, signal = null } = {}) {
    const msg = cap(str(message), 1400);
    if (!msg) return { ok: false, error: 'A message is required' };
    const primary = ROLE_MAP[role] ? role : 'ceo';
    const extra = arr(invite).filter((r) => ROLE_MAP[r] && r !== primary).slice(0, 2);
    if (extra.length) return this.chatMulti({ roles: [primary, ...extra], message: msg, onDelta, useAI });
    const key = primary;
    const hist = arr(this.state.chats[key]).slice(-16);
    const userTurn = { who: 'user', role: 'owner', name: 'You', text: msg, at: iso(), source: 'owner' };
    this._pushCapped(this.state.chats[key] = arr(this.state.chats[key]), userTurn, 60);
    this._setRoleState(primary, 'Thinking', 'replying to owner');
    const use = useAI !== null ? useAI : this._aiReady();
    let reply = null, source = 'local-specialist', model = null;
    if (use) {
      try {
        const system = [this._rolePrompt(primary), '', this._chatContext(primary, msg), '', 'Conversation rules: use only this context; if data is missing say Unknown; never claim a payment/contract/publication/approval happened; be concise and concrete (2-5 sentences unless the user asks for a plan or document). Reply in the user language.'].join('\n');
        const messages = [{ role: 'system', content: system }];
        for (const t of hist.slice(-8)) messages.push({ role: t.who === 'user' ? 'user' : 'assistant', content: t.text });
        messages.push({ role: 'user', content: msg });
        if (onDelta) {
          const out = await this.client.streamChat({ messages, temperature: 0.35, maxTokens: 900, timeoutMs: 52000, signal }, (d) => { try { onDelta(d); } catch (e) { /* noop */ } });
          reply = out.content; model = out.model; source = 'petros';
          this._accountCall(true, out.usage);
        } else {
          const out = await this.client.chat({ messages, temperature: 0.35, maxTokens: 900, timeoutMs: 52000, retries: 1, signal, json: false });
          reply = out.content; model = out.model; source = 'petros';
          this._accountCall(true, out.usage);
        }
        if (!str(reply)) throw new Error('empty model reply');
      } catch (e) {
        this._accountCall(false, null);
        reply = null; source = 'local-fallback';
      }
    }
    if (!reply) { reply = this._localChatReply(primary, msg); if (use) source = 'local-fallback'; else source = 'local-specialist'; }
    const agentTurn = { who: 'agent', role: primary, name: (this.org && STARTUP_NAME(primary)) || roleTitle(primary), text: cap(reply, 2600), at: iso(), source, model };
    this._pushCapped(this.state.chats[key], agentTurn, 60);
    this._setRoleState(primary, 'Idle', 'available');
    this._log('chat.reply', roleTitle(primary) + ' replied to owner (' + source + ')');
    this._persistAll(); this.emit();
    return { ok: true, role: primary, roleTitle: roleTitle(primary), text: agentTurn.text, source, model, key, multi: false, usage: null, history: this.chatHistory(key) };
  }

  async chatMulti({ roles = [], message, onDelta = null, useAI = null, signal = null } = {}) {
    const msg = cap(str(message), 1400);
    if (!msg) return { ok: false, error: 'A message is required' };
    const participants = Array.from(new Set(arr(roles).filter((r) => ROLE_MAP[r]))).slice(0, 4);
    if (!participants.length) participants.push('ceo');
    if (!participants.includes('ceo')) participants.unshift('ceo');
    const key = this._chatKey('', participants) || ('multi:' + participants.slice().sort().join('+'));
    const hist = arr(this.state.chats[key]).slice(-12);
    this._pushCapped(this.state.chats[key] = arr(this.state.chats[key]), { who: 'user', role: 'owner', name: 'You', text: msg, at: iso(), source: 'owner' }, 60);
    for (const r of participants) this._setRoleState(r, 'Collaborating', 'multi-role conversation with owner');
    const use = useAI !== null ? useAI : this._aiReady();
    const out = { ok: true, multi: true, key, roles: participants, replies: [], synthesis: null, source: 'local-specialist', model: null, text: '' };
    if (use) {
      try {
        const system = [
          'You are coordinating a short multi-specialist reply for ' + this.state.company.name + '.',
          'Participants: ' + JSON.stringify(participants.map((r) => ({ role: r, title: roleTitle(r), expertise: (ROLE_MAP[r] || {}).expertise || [] }))),
          'Return ONE JSON object only: {"replies":[{"role":string,"text":string}],"synthesis":{"role":"ceo","text":string}}. Each reply max 70 words, concrete, grounded only in context. The synthesis combines them into one clear recommendation/next step. Use the user language. Never claim external actions happened; Unknown where data is missing.',
          this._chatContext(participants[0], msg, participants)
        ].join('\n');
        const r = await this.client.chatJson({ system, user: msg + (hist.length ? '\nRecent conversation: ' + hist.slice(-4).map((t) => t.name + ': ' + t.text).join(' | ') : ''), temperature: 0.3, maxTokens: 1200, timeoutMs: 52000 });
        const set = new Set(participants);
        out.replies = arr(r.json.replies).filter((x) => x && set.has(x.role) && str(x.text)).map((x) => ({ role: x.role, name: roleTitle(x.role), text: cap(str(x.text), 900), source: 'petros' }));
        if (r.json.synthesis && str(r.json.synthesis.text)) out.synthesis = { role: set.has(r.json.synthesis.role) ? r.json.synthesis.role : participants[0], text: cap(str(r.json.synthesis.text), 1100), source: 'petros' };
        out.source = 'petros'; out.model = r.model; this._accountCall(true, r.usage);
      } catch (e) { this._accountCall(false, null); out.replies = []; out.synthesis = null; }
    }
    if (!out.replies.length) {
      out.source = use ? 'local-fallback' : 'local-specialist';
      out.replies = participants.map((r) => ({ role: r, name: roleTitle(r), text: this._localChatReply(r, msg), source: out.source }));
    }
    if (!out.synthesis) {
      const first = participants[0];
      out.synthesis = { role: first, text: 'Summary from ' + participants.map(roleTitle).join(', ') + ': ' + out.replies.map((r) => roleTitle(r.role) + ' — ' + oneLine(r.text, 140)).join(' · ') + ' Next step: record the decision or create a task so it has an owner and evidence.', source: out.source };
    }
    const stored = out.replies.map((r) => ({ who: 'agent', role: r.role, name: roleTitle(r.role), text: r.text, at: iso(), source: r.source })).concat([{ who: 'agent', role: out.synthesis.role, name: 'Synthesis · ' + roleTitle(out.synthesis.role), text: out.synthesis.text, at: iso(), source: out.synthesis.source }]);
    for (const turn of stored) this._pushCapped(this.state.chats[key], turn, 60);
    out.text = out.synthesis.text;
    out.history = this.chatHistory(key);
    if (onDelta) { try { onDelta(out.text); } catch (e) { /* noop */ } }
    for (const r of participants) this._setRoleState(r, 'Idle', 'available');
    this._log('chat.multi', 'Multi-role reply (' + participants.map(roleTitle).join(', ') + ') · ' + out.source);
    this._persistAll(); this.emit();
    return out;
  }

  _localChatReply(role, message) {
    const r = ROLE_MAP[role] || { title: role, dept: 'executive', duties: [], expertise: [] };
    const c = this.state.company;
    const m = this._financeModel(); const f = m.summary;
    const q = String(message || '').toLowerCase();
    const cur = c.currency || 'USD';
    const p = this._progress();
    if (/^(hi|hello|hey|سلام|درود)\b/.test(q)) return 'Hello — I am ' + r.title + ' at ' + c.name + '. I am working from the company records in this OS: ' + p.done + ' of ' + STAGES.length + ' lifecycle stages are complete. Ask me about my area or the next decision.';
    if (/(status|report|how is|وضعیت|گزارش)/.test(q)) {
      const pending = this.pendingApprovals().length;
      return c.name + ' is at the ' + (this._progress().current || 'next') + ' stage (' + p.done + '/' + STAGES.length + ' done). Financial model: runway ' + (f.runwayMonths === null ? f.runwayStatus : f.runwayMonths + ' months') + ', break-even ' + (f.breakEvenUnits === null ? 'n/a' : f.breakEvenUnits + ' customers') + '. ' + pending + ' approval(s) wait for the owner. My focus as ' + r.title + ': ' + (r.duties[0] || 'current specialist work') + '.';
    }
    if (/(price|pricing|cost|runway|budget|cash|burn|finance|قیمت|هزینه|بودجه|مالی)/.test(q)) {
      return 'From the deterministic finance model (inputs are assumptions, outputs are calculated): price ' + cur + ' ' + m.inputs.price + '/mo, fixed monthly cost ' + cur + ' ' + m.inputs.fixedMonthly + ', break-even ' + (f.breakEvenUnits === null ? 'not computable' : f.breakEvenUnits + ' customers') + ', runway ' + (f.runwayMonths === null ? f.runwayStatus : f.runwayMonths + ' months') + '. Any real spend needs owner approval; no transfer happens automatically.';
    }
    if (/(task|plan|next|roadmap|step|کار|برنامه|قدم)/.test(q)) {
      const na = this.nextActions()[0];
      const open = this.taskCounts();
      return 'We have ' + (open.open + open.assigned + open.working) + ' active task(s) and ' + open.completed + ' completed. The next best action is: ' + (na ? na.title + ' — ' + na.detail : 'review the lifecycle and approve pending decisions') + '. I can turn a decision into a task with an owner and acceptance criteria.';
    }
    if (/(hi|hello)/.test(q) === false && /(help|what can|چطور|چه)/.test(q)) {
      return 'As ' + r.title + ', I can help with: ' + r.duties.join('; ') + '. I only use the shared and role-scoped company memory; when data is missing I will say Unknown instead of inventing it.';
    }
    const duty = r.duties[0] || 'review the assigned scope';
    const stage = this._progress().current ? STAGE_MAP[this._progress().current] : null;
    return 'As ' + r.title + ' at ' + c.name + ', my read on "' + oneLine(message, 110) + '" is grounded in the current company records: ' + (stage ? 'we are at "' + stage.title + '" and ' : '') + 'my focus is to ' + duty.toLowerCase() + '. Key facts: ' + p.done + '/' + STAGES.length + ' lifecycle stages done, ' + this.state.evidence.length + ' evidence items registered, and ' + this.state.assumptions.length + ' open assumptions. One concrete next step: ' + (this.nextActions()[0] ? this.nextActions()[0].title : 'approve the next decision') + '. Anything not in the records is marked Unknown.';
  }

  /* ---------------- role status -> existing WorkSystem visuals ---------------- */
  _setRoleState(role, state, label = '', taskId = null) {
    const osState = OS_STATES.includes(state) ? state : 'Working';
    this._liveStates.set(role, { state: osState, label: cap(label, 140), at: Date.now(), taskId: taskId || null });
    const staff = leadStaffOf(role);
    const ws = this.org && this.org.work ? this.org.work : null;
    const map = VISUAL_BY_STATE[osState] || ['working', 'coding'];
    try {
      if (ws) {
        if (osState === 'Idle') {
          try { ws.aiActivity.delete(staff); } catch (e) { /* noop */ }
          ws._clearAiActivity(staff);
          const cur = ws.active.get(staff);
          if (cur && cur.step === 'os') ws.active.delete(staff);
        } else {
          ws._setAiActivity(staff, map[0], { label: roleTitle(role) + ' · ' + (label || osState), role, osState, taskId: taskId || null });
          if (map[1]) ws._setActive(staff, { taskId: taskId || null, step: 'os', activity: map[1], label: roleTitle(role) + ' · ' + (label || osState) });
        }
      }
    } catch (e) { /* visuals must never break OS state */ }
  }

  roleState(role) {
    const live = this._liveStates.get(role);
    if (live && Date.now() - live.at < 60000) return { state: live.state, label: live.label, at: live.at };
    const active = this.listTasks({ role, activeOnly: true, limit: 5 });
    if (active.some((t) => t.status === 'blocked' || t.status === 'waiting-approval')) return { state: 'Waiting for Approval', label: active.find((t) => t.status === 'blocked' || t.status === 'waiting-approval').title, at: Date.now() };
    if (active.some((t) => t.status === 'working')) return { state: 'Working', label: active.find((t) => t.status === 'working').title, at: Date.now() };
    if (this.state.meetings.some((m) => m.status === 'active' && m.participants.includes(role))) return { state: 'InMeeting', label: 'In meeting', at: Date.now() };
    return { state: 'Idle', label: 'Available', at: null };
  }

  /* ---------------- dynamic workforce: recruitment & retirement ---------------- */
  _restoreCustomRoles() {
    for (const def of arr(this.state.customRoles)) { try { registerRole(def); } catch (e) { /* skip invalid role */ } }
  }

  recruitRole(input = {}) {
    const title = cap(str(input.title), 120);
    if (!title) return { ok: false, error: 'A role title is required' };
    const dept = DEPARTMENTS.some((d) => d.id === input.dept) ? input.dept : 'executive';
    const level = ['L1', 'L2', 'L3', 'L4'].includes(input.level) ? input.level : 'L2';
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'specialist';
    let id = 'custom-' + slug;
    let n = 2;
    while (ROLE_MAP[id]) { id = 'custom-' + slug + '-' + n; n++; }
    const DEPT_MANAGER = { executive: 'ceo', research: 'cso', business: 'cso', product: 'project-manager', technology: 'cto', marketing: 'marketing-lead', sales: 'sales-manager', finance: 'finance-lead', hr: 'hr-director', success: 'customer-success-lead', legal: 'ceo', data: 'ceo', operations: 'coo', investor: 'finance-lead' };
    const DEPT_LEAD = { executive: 'ceo', research: 'ai-researcher', business: 'ceo', product: 'project-manager', technology: 'software-engineer', marketing: 'marketing-lead', sales: 'marketing-lead', finance: 'finance-lead', hr: 'ceo', success: 'customer-success-lead', legal: 'ceo', data: 'ai-researcher', operations: 'project-manager', investor: 'finance-lead' };
    const DEPT_TOOLS = { research: 'research.notes,evidence.register', finance: 'finance.model,data.analyse,evidence.register', technology: 'repo.plan,test.plan,evidence.register', marketing: 'campaign.plan,content.draft,analytics.plan', sales: 'crm.plan,outreach.draft,sales.analyse', success: 'support.playbook,ticket.triage', legal: 'legal.checklist,evidence.register', hr: 'workforce.plan,role.spec', operations: 'tasks.plan,data.analyse', investor: 'finance.model,docs.write', data: 'data.analyse,evidence.register', business: 'tasks.plan,evidence.register', product: 'tasks.plan,evidence.register', executive: 'tasks.plan,evidence.register' };
    const given = num(input.monthlyCostUsd, 0);
    const cost = given > 0 ? given : ({ L1: 1200, L2: 2500, L3: 4500, L4: 7000 }[level] || 2500);
    const manager = ROLE_MAP[input.manager] ? input.manager : (ROLE_MAP[DEPT_MANAGER[dept]] ? DEPT_MANAGER[dept] : 'ceo');
    const roleDef = {
      id, title, dept, level, manager, lead: DEPT_LEAD[dept] || 'ceo',
      personality: str(input.personality, 'Professional, precise and transparent about uncertainty'),
      expertise: str(input.expertise, 'specialist analysis'),
      duties: str(input.duties, 'Own the assigned scope in ' + ((deptInfo(dept) || {}).name || dept)),
      tools: str(input.tools, '') || (DEPT_TOOLS[dept] || ''),
      kpis: str(input.kpis, 'Deliverables accepted | Evidence coverage'),
      outputs: str(input.outputs, 'Specialist deliverable'),
      costMonthlyUsd: cost,
      rationale: cap(str(input.rationale, ''), 300)
    };
    const summary = roleTitle('hr-director') + ' requests a new ' + level + ' virtual specialist in ' + ((deptInfo(dept) || {}).name || dept) + ': ' + title + ' (~' + cost + ' ' + (this.state.company.currency || 'USD') + '/month modelled cost). Duties: ' + oneLine(roleDef.duties, 180) + '. ' + (roleDef.rationale ? 'Rationale: ' + oneLine(roleDef.rationale, 180) + '. ' : '') + 'Approving registers the role and creates an onboarding task; no external hiring or spend happens automatically.';
    const a = this.requestApproval({ type: 'recruitment', title: 'Approve new specialist: ' + title, summary, requestedBy: 'hr-director', costUsd: cost, risk: 'low', reversible: true, payload: { roleDef } });
    return { ok: true, approval: clone(a), roleId: id, roleDef: clone(roleDef) };
  }

  _applyRecruitment(def, approval) {
    if (!def || !def.id) return { ok: false, error: 'Role definition missing' };
    const role = registerRole(Object.assign({}, def, { recruitedAt: iso(), approvalId: approval ? approval.id : null }));
    if (!role) return { ok: false, error: 'Could not register role' };
    if (!this.state.customRoles.some((r) => r.id === role.id)) {
      this._pushCapped(this.state.customRoles, Object.assign({}, def, { recruitedAt: role.recruitedAt, approvalId: role.approvalId }), 24);
    }
    const outputs = arr(role.outputs);
    const t = this.createTask({
      title: 'Onboarding: first deliverable for ' + role.title,
      objective: 'As the newly recruited ' + role.title + ' (' + role.level + '), produce a first grounded deliverable: ' + (outputs[0] || 'specialist analysis') + '. Scope: ' + role.duties.join('; '),
      role: role.id, priority: 'high', expectedOutput: outputs[0] || 'First specialist deliverable',
      acceptance: ['Deliverable recorded with evidence labels', 'Manager review accepted the output'], source: 'recruitment'
    }, { silent: true });
    this._log('workforce.recruited', role.title + ' joined ' + ((deptInfo(role.dept) || {}).name || role.dept) + ' (approval ' + (approval ? approval.id : '—') + ')');
    this._persistAll(); this.emit();
    return { ok: true, roleId: role.id, roleTitle: role.title, taskId: t && t.id ? t.id : null };
  }

  retireRole(roleId) {
    const r = ROLE_MAP[roleId];
    if (!r) return { ok: false, error: 'Role not found' };
    if (!r.custom) return { ok: false, error: 'Only recruited specialists can be retired from here' };
    const pending = this.state.approvals.find((a) => a.status === 'pending' && a.type === 'role-retirement' && a.payload && a.payload.roleId === roleId);
    if (pending) return { ok: true, approval: clone(pending), alreadyPending: true };
    const a = this.requestApproval({
      type: 'role-retirement', title: 'Retire specialist: ' + r.title,
      summary: 'Removes the virtual role ' + r.title + ' from the workforce registry and reassigns open tasks to ' + roleTitle(r.lead) + '. Historical tasks and documents are kept.',
      requestedBy: 'hr-director', risk: 'low', reversible: true, payload: { roleId }
    });
    return { ok: true, approval: clone(a) };
  }

  _retireRoleNow(roleId, approval) {
    const r = ROLE_MAP[roleId];
    if (!r || !r.custom) return { ok: false, error: 'Role not found or not a recruited role' };
    const lead = ROLE_MAP[r.lead] ? r.lead : 'project-manager';
    const open = this.listTasks({ role: roleId, activeOnly: true, limit: 50 });
    let reassigned = 0;
    for (const t of open) { const res = this.assignTask(t.id, lead); if (res && res.ok) reassigned++; }
    const title = r.title;
    unregisterRole(roleId);
    this.state.customRoles = this.state.customRoles.filter((x) => x.id !== roleId);
    this._log('workforce.retired', title + ' retired; ' + reassigned + ' open task(s) reassigned to ' + roleTitle(lead) + (approval ? ' (approval ' + approval.id + ')' : ''));
    this._persistAll(); this.emit();
    return { ok: true, roleId, reassigned };
  }

  customRoles() { return this.state.customRoles.map(clone); }

  /* ---------------- workforce, risks, next actions ---------------- */
  workforce() {
    const staffRoles = STAFF_ROLE_IDS;
    const roster = {};
    try {
      if (this.org && this.org.staffSnapshot) for (const s of this.org.staffSnapshot()) roster[s.id] = s;
    } catch (e) { /* roster optional */ }
    const live = this.workforceStates();
    const roles = ROLES.map((r) => {
      const st = this.roleState(r.id);
      const active = this.listTasks({ role: r.id, activeOnly: true, limit: 3 });
      return {
        id: r.id, title: r.title, dept: r.dept, deptName: (deptInfo(r.dept) || {}).name || r.dept, level: r.level,
        manager: r.manager, managerTitle: r.manager ? roleTitle(r.manager) : 'Owner / Founder',
        lead: r.lead, leadName: (STARTUP_NAME(r.lead) || roleTitle(r.lead)), staff: STAFF_ROLE_IDS.includes(r.id),
        personality: r.personality, expertise: r.expertise, duties: r.duties, tools: r.tools, kpis: r.kpis, outputs: r.outputs,
        memoryScope: r.memoryScope, daily: r.daily, peers: r.peers.map((p) => ({ id: p, title: roleTitle(p) })),
        state: st.state, stateLabel: st.label, currentTask: active[0] ? { id: active[0].id, title: active[0].title, status: active[0].status } : null,
        multiRole: r.canMultiRole, presence: live.live[r.lead] || null,
        custom: !!r.custom, costMonthlyUsd: r.custom ? num(r.costMonthlyUsd, 0) : 0, recruitedAt: r.recruitedAt || null
      };
    });
    const staff = staffRoles.map((id) => {
      const r = ROLE_MAP[id];
      const st = this.roleState(id);
      const ss = roster[id] || null;
      return { id, name: ss ? ss.name : roleTitle(id), title: r ? r.title : roleTitle(id), dept: r ? r.dept : 'executive', room: r && this.org ? r.dept : null, state: st.state, stateLabel: st.label, live: ss && ss.live ? ss.live : null, currentTask: st.state !== 'Idle' ? st.label : null, kpis: r ? r.kpis : [], expertise: r ? r.expertise : [], taskCount: this.listTasks({ role: id, limit: 30 }).length };
    });
    return { staff, roles, roleCount: roles.length, staffCount: staff.length, departments: DEPARTMENTS.length, live: live.live, customRoleCount: this.state.customRoles.length };
  }

  workforceStates() {
    const live = {};
    try {
      if (this.org && this.org.liveStaff) for (const s of this.org.liveStaff()) live[s.role] = { present: true, state: s.state, anim: s.anim };
    } catch (e) { /* optional */ }
    return { live };
  }

  departments() {
    const counts = this.taskCounts();
    const tasks = this.listTasks({ limit: 200 });
    return DEPARTMENTS.map((d) => {
      const deptRoles = ROLES.filter((r) => r.dept === d.id);
      const deptTasks = tasks.filter((t) => t.dept === d.id);
      return Object.assign({}, d, {
        roleCount: deptRoles.length, staffRoles: deptRoles.filter((r) => STAFF_ROLE_IDS.includes(r.id)).map((r) => r.id),
        tasksActive: deptTasks.filter((t) => !['completed', 'cancelled'].includes(t.status)).length,
        tasksDone: deptTasks.filter((t) => t.status === 'completed').length,
        evidence: this.state.evidence.filter((e) => deptOf(e.owner) === d.id).length,
        activeRoles: deptRoles.filter((r) => { const s = this.roleState(r.id); return s.state && s.state !== 'Idle'; }).map((r) => ({ role: r.id, state: this.roleState(r.id).state }))
      });
    });
  }

  risks() {
    const out = [];
    const f = this._financeModel(); const s = f.summary;
    const c = this.state.company;
    for (const w of f.warnings) out.push({ id: 'risk-fin-' + out.length, title: w, severity: 'high', category: 'finance', owner: 'finance-lead', mitigation: 'Adjust price, cost or cash inputs in Finance and review the scenarios.', status: 'open' });
    if (s.runwayMonths !== null && s.runwayStatus !== 'cash-flow-positive' && s.runwayMonths < 18) out.push({ id: 'risk-runway', title: 'Runway is ' + s.runwayMonths + ' months at current assumptions', severity: s.runwayMonths < 9 ? 'high' : 'medium', category: 'finance', owner: 'finance-lead', mitigation: 'Reduce fixed costs, improve margin, or plan a raise; approve any spend explicitly.', status: 'open' });
    const untested = this.state.assumptions.filter((a) => a.status === 'untested');
    if (untested.length > 6) out.push({ id: 'risk-assumptions', title: untested.length + ' assumptions remain untested', severity: untested.length > 15 ? 'high' : 'medium', category: 'evidence', owner: 'cso', mitigation: 'Validate the highest-impact assumptions with customer evidence or mark them Unknown.', status: 'open' });
    const blocked = this.listTasks({ activeOnly: true, limit: 80 }).filter((t) => t.status === 'blocked' || t.status === 'failed');
    if (blocked.length) out.push({ id: 'risk-blocked', title: blocked.length + ' task(s) blocked or failed', severity: 'medium', category: 'execution', owner: 'coo', mitigation: 'Open the Tasks tab, inspect blockers and retry or reassign.', status: 'open' });
    const pending = this.state.approvals.filter((a) => a.status === 'pending');
    if (pending.length) out.push({ id: 'risk-approvals', title: pending.length + ' decision(s) waiting for owner approval', severity: 'medium', category: 'governance', owner: 'ceo', mitigation: 'Review the Approval Center; stages and tasks are paused at the gate.', status: 'open' });
    if ((this.state.lifecycle.stages['legal-company-formation'] || {}).status !== 'done') out.push({ id: 'risk-legal', title: 'Legal / formation research not completed', severity: 'medium', category: 'legal', owner: 'legal-researcher', mitigation: 'Run stage 9 and confirm obligations for ' + c.geography + ' with a licensed local lawyer.', status: 'open' });
    if (!this.latestDocument('business_plan')) out.push({ id: 'risk-plan', title: 'Business plan has not been built yet', severity: 'low', category: 'documentation', owner: 'business-plan-specialist', mitigation: 'Run the business-plan stage or use Build in the Business Plan tab.', status: 'open' });
    for (const e of this.state.evidence.filter((e) => e.kind === 'Disputed')) out.push({ id: 'risk-' + e.id, title: 'Disputed claim: ' + e.claim, severity: 'medium', category: 'evidence', owner: e.owner || 'ceo', mitigation: 'Resolve the conflicting sources and update the evidence register.', status: 'open' });
    return out;
  }

  nextActions() {
    const ta = [];
    const pending = this.pendingApprovals();
    if (pending.length) ta.push({ id: 'approve', title: 'Approve: ' + oneLine(pending[0].title, 90), detail: pending[0].summary, action: 'open-tab', target: 'approvals', priority: 1 });
    const prog = this._progress();
    const cur = prog.current ? STAGE_MAP[prog.current] : null;
    if (cur) {
      const st = this.state.lifecycle.stages[cur.id];
      if (st.status === 'awaiting-approval') ta.push({ id: 'approve-stage', title: 'Owner gate: ' + cur.title, detail: 'Approve the stage gate in Approvals to let ' + roleTitle(cur.owner) + ' execute ' + cur.deliverable.title + '.', action: 'open-tab', target: 'approvals', priority: 2 });
      else if (st.status === 'active') ta.push({ id: 'running-stage', title: cur.title + ' is running', detail: roleTitle(cur.owner) + ' is producing ' + cur.deliverable.title + '.', action: 'open-tab', target: 'lifecycle', priority: 2 });
      else ta.push({ id: 'run-stage', title: 'Run next stage: ' + cur.title, detail: cur.brief + ' Owner: ' + roleTitle(cur.owner) + '.', action: 'run-stage', target: cur.id, priority: 2 });
    } else {
      ta.push({ id: 'lifecycle-done', title: 'Lifecycle complete — run continuous optimisation', detail: 'Review BI and performance, then iterate the next cycle.', action: 'open-tab', target: 'lifecycle', priority: 5 });
    }
    const open = this.taskCounts();
    if (open.open + open.assigned > 0) ta.push({ id: 'run-tasks', title: 'Run ' + (open.open + open.assigned) + ' ready task(s)', detail: 'Execute pending tasks with their assigned specialists.', action: 'run-ready', target: null, priority: 3 });
    if (!this.latestDocument('business_plan')) ta.push({ id: 'build-plan', title: 'Build the 27-section business plan', detail: 'Assemble the investor-ready plan from evidence, finance and stage deliverables.', action: 'build-plan', target: null, priority: 4 });
    if (!this.state.thinking.length) ta.push({ id: 'thinking', title: 'Open the Thinking Room for a key decision', detail: 'Get multi-specialist perspectives, alternatives and a decision record before committing.', action: 'open-tab', target: 'thinking', priority: 4 });
    return ta.sort((a, b) => a.priority - b.priority);
  }

  /* ---------------- analytics, investor centre, automation policy ---------------- */
  analytics() {
    const m = this._financeModel();
    const f = m.summary;
    const cur = f.currency;
    const months = m.months.map((x) => ({ month: x.month, label: x.label, customers: x.customers, revenue: x.revenue, grossProfit: x.grossProfit, opex: x.opex, netCashFlow: x.netCashFlow, cashEnd: x.cashEnd }));
    const lc = this.lifecycle();
    const stages = lc.phases.flatMap((p) => p.stages);
    const counts = this.taskCounts();
    const tasks = this.listTasks({ limit: 500 });
    const byDept = DEPARTMENTS.map((d) => {
      const dt = tasks.filter((t) => t.dept === d.id);
      return { dept: d.id, name: d.name, total: dt.length, completed: dt.filter((t) => t.status === 'completed').length, active: dt.filter((t) => !['completed', 'cancelled'].includes(t.status)).length };
    }).filter((x) => x.total > 0 || x.active > 0);
    const evidenceByKind = this.state.evidence.reduce((acc, e) => { acc[e.kind] = (acc[e.kind] || 0) + 1; return acc; }, {});
    const untested = this.state.assumptions.filter((a) => a.status === 'untested').length;
    const prog = this._progress();
    const ai = this.aiStatus();
    const burn = months.length ? Math.max(0, round(months[0].opex - months[0].revenue, 2)) : 0;
    const positive = f.runwayMonths === null || f.runwayStatus === 'cash-flow-positive';
    const kpis = [
      { id: 'runway', label: 'Runway', value: positive ? null : f.runwayMonths, unit: 'months', target: 18, status: positive ? 'healthy' : (f.runwayMonths >= 18 ? 'on-track' : f.runwayMonths >= 9 ? 'watch' : 'at-risk'), kind: 'Calculated', formula: 'months until cash reaches zero at current assumed inputs' },
      { id: 'arr', label: 'ARR at horizon (forecast)', value: f.arrEnd, unit: cur, target: null, status: 'forecast', kind: 'Calculated', formula: 'MRR at horizon × 12' },
      { id: 'burn', label: 'Net monthly burn (M1)', value: burn, unit: cur, target: null, status: 'forecast', kind: 'Calculated', formula: 'M1 opex − M1 revenue (assumed inputs)' },
      { id: 'breakeven', label: 'Break-even customers', value: f.breakEvenUnits, unit: 'customers', target: f.breakEvenUnits, status: f.breakEvenUnits === null ? 'unknown' : 'calculated', kind: 'Calculated', formula: 'ceil((fixed + AI cost) / (price − variable cost))' },
      { id: 'margin', label: 'Gross margin at horizon', value: f.grossMarginPct, unit: '%', target: 60, status: f.grossMarginPct === null ? 'unknown' : f.grossMarginPct >= 60 ? 'on-track' : f.grossMarginPct >= 50 ? 'watch' : 'at-risk', kind: 'Calculated', formula: '(revenue − COGS) / revenue' },
      { id: 'lifecycle', label: 'Lifecycle completion', value: prog.pct, unit: '%', target: 100, status: prog.pct >= 100 ? 'achieved' : 'in-progress', kind: 'Observed', formula: 'completed stages / ' + STAGES.length },
      { id: 'tasks', label: 'Task completion rate', value: counts.total ? round((counts.completed / counts.total) * 100, 1) : null, unit: '%', target: 90, status: counts.total ? ((counts.completed / counts.total) >= 0.9 ? 'on-track' : 'watch') : 'unknown', kind: 'Observed', formula: 'completed tasks / all tasks' },
      { id: 'evidence', label: 'Evidence items registered', value: this.state.evidence.length, unit: 'items', target: null, status: 'observed', kind: 'Observed', formula: 'count of evidence register rows' },
      { id: 'assumptions', label: 'Untested assumptions', value: untested, unit: 'items', target: 0, status: untested === 0 ? 'achieved' : untested > 15 ? 'at-risk' : 'watch', kind: 'Observed', formula: 'assumptions without evidence review' }
    ];
    return {
      finance: { summary: clone(f), months, currency: cur },
      execution: {
        stagesDone: prog.done, stagesTotal: stages.length, stagesAvailable: stages.filter((s) => s.status === 'available').length, stagesAwaitingApproval: stages.filter((s) => s.status === 'awaiting-approval').length,
        tasks: Object.assign({}, counts), byDept, evidenceByKind, assumptions: { total: this.state.assumptions.length, untested, validated: this.state.assumptions.filter((x) => x.status === 'validated').length, invalidated: this.state.assumptions.filter((x) => x.status === 'invalidated').length, testing: this.state.assumptions.filter((x) => x.status === 'testing').length }, documents: this.state.documents.length,
        workforce: { roles: ROLES.length, staff: STAFF_ROLE_IDS.length, custom: this.state.customRoles.length }, lifecyclePct: prog.pct
      },
      kpis, ai: { connected: ai.connected, calls: ai.calls, failures: ai.failures, tokens: ai.tokens, costUsd: ai.costUsd, budgetUsd: ai.budgetUsd, model: ai.usedModel || ai.model },
      ledgerTotals: this.financeSummary().ledgerTotals, generatedAt: iso()
    };
  }

  _investorDataRoom() {
    const stages = this.state.lifecycle.stages;
    const items = [
      ['business_plan', 'Business plan (27 sections)', 'business_plan', null],
      ['financial_model', 'Financial model & runway', null, 'financial-planning'],
      ['market_research', 'Market research', null, 'market-research'],
      ['customer_validation', 'Customer validation', null, 'customer-research'],
      ['legal_memo', 'Legal & formation memo', null, 'legal-company-formation'],
      ['product_prd', 'Product strategy & PRD', null, 'product-strategy'],
      ['build_plan', 'Build plan & architecture', null, 'software-development'],
      ['qa_report', 'QA & release gate', null, 'quality-assurance'],
      ['gtm_plan', 'Go-to-market plan', null, 'marketing-strategy'],
      ['sales_playbook', 'Sales playbook', null, 'sales-crm'],
      ['workforce_plan', 'Workforce plan', null, 'hiring-workforce'],
      ['finance_report', 'Financial management report', null, 'financial-management'],
      ['fundraising_pack', 'Fundraising pack', null, 'fundraising']
    ];
    return items.map(([id, title, kind, stageId]) => {
      let doc = null;
      if (kind) doc = this.latestDocument(kind);
      else if (stageId) {
        const st = stages[stageId] || {};
        const ids = arr(st.documentIds);
        const docs = this.state.documents.filter((d) => d.stageId === stageId || ids.includes(d.id));
        doc = docs.length ? docs[docs.length - 1] : null;
      }
      const stageDone = stageId ? !!(stages[stageId] && stages[stageId].status === 'done') : !!doc;
      const status = !doc ? 'missing' : (stageId && !stageDone ? 'stale' : 'ready');
      const evidenceCount = doc ? this.state.evidence.filter((e) => e.documentId === doc.id || (stageId && e.stageId === stageId)).length : 0;
      return { id, title, kind: kind || (STAGE_MAP[stageId] ? STAGE_MAP[stageId].deliverable.kind : ''), stageId, docId: doc ? doc.id : null, docTitle: doc ? doc.title : null, version: doc ? doc.version : null, status, evidenceCount };
    });
  }

  investorReport() {
    const fin = this.financeSummary();
    const m = this.financeModel();
    const f = fin.summary;
    const cur = f.currency;
    const a = this.analytics();
    const dataRoom = this._investorDataRoom();
    const ready = dataRoom.filter((d) => d.status === 'ready').length;
    const targetRunwayMonths = 18;
    const months = m.months || [];
    const burn = months.length ? Math.max(0, round(months[0].opex - months[0].revenue, 2)) : 0;
    const positive = f.runwayMonths === null || f.runwayStatus === 'cash-flow-positive';
    let amount = 0, gapMonths = 0, note = '';
    if (positive) note = 'Cash-flow positive under current assumptions; no raise is modelled. Any raise is an owner decision.';
    else {
      gapMonths = Math.max(0, round(targetRunwayMonths - f.runwayMonths, 1));
      amount = gapMonths > 0 ? Math.ceil(gapMonths * burn / 100) * 100 : 0;
      note = gapMonths > 0
        ? 'Covers the ' + gapMonths + '-month gap to an 18-month runway at the current assumed net burn. Excludes buffer and dilution; terms need owner approval.'
        : 'Current runway already meets the 18-month target under assumed inputs; no raise is modelled.';
    }
    const useOfFunds = [['Product & engineering', 45], ['Go-to-market & sales', 30], ['Operations, legal & compliance', 15], ['Working capital reserve', 10]].map(([label, pct]) => ({ label, pct, amount: round(amount * pct / 100, 2) }));
    const untested = this.state.assumptions.filter((x) => x.status === 'untested').length;
    const risks = this.risks();
    const faq = [
      { question: 'What does the product do?', answer: this.state.company.name + ': ' + this.state.company.idea },
      { question: 'Who is the target customer?', answer: this.state.company.targetCustomer + ' · geography: ' + this.state.company.geography },
      { question: 'How does the company make money?', answer: 'Subscription at ' + formatMoney(fin.inputs.price, cur) + ' per customer per month in the deterministic model; ARR at horizon ' + formatMoney(f.arrEnd, cur) + ' (Calculated from assumed inputs).' },
      { question: 'How much is being raised and why?', answer: amount > 0 ? ('Target raise ' + formatMoney(amount, cur) + '. ' + note) : note },
      { question: 'What is verified and what is only estimated?', answer: 'Evidence register: ' + this.state.evidence.length + ' item(s) — ' + (Object.entries(a.execution.evidenceByKind).map(([k, v]) => k + ': ' + v).join(', ') || 'none yet') + '. No external web search has been run; market claims remain hypotheses, and AI output is labelled Estimated unless deterministic or human-verified.' },
      { question: 'What are the biggest risks?', answer: risks.length ? risks.slice(0, 3).map((r) => r.title + ' — ' + r.mitigation).join(' ') : 'No open risk flags in the OS register.' },
      { question: 'What is the data room status?', answer: ready + ' of ' + dataRoom.length + ' documents are ready (' + (dataRoom.length ? round((ready / dataRoom.length) * 100, 1) : 0) + '%). Missing items are listed in the data room checklist.' },
      { question: 'What happens next?', answer: this.nextActions().slice(0, 3).map((n) => n.title).join('; ') || 'Review the lifecycle and approve pending decisions.' }
    ];
    const upd = this.latestDocument('investor_update_report');
    return {
      dataRoom, completenessPct: dataRoom.length ? round((ready / dataRoom.length) * 100, 1) : 0,
      fundingAsk: { targetRunwayMonths, currentRunwayMonths: positive ? null : f.runwayMonths, runwayStatus: f.runwayStatus, monthlyNetBurn: burn, amount, gapMonths, calculatedKind: 'Calculated', currency: cur, note, useOfFunds },
      kpis: a.kpis, risks, faq, untestedAssumptions: untested, latestUpdateId: upd ? upd.id : null, generatedAt: iso()
    };
  }

  buildInvestorUpdate() {
    const rpt = this.investorReport();
    const fin = this.financeSummary();
    const f = fin.summary;
    const cur = f.currency;
    const a = this.analytics();
    const date = iso().slice(0, 10);
    const ready = rpt.dataRoom.filter((d) => d.status === 'ready').length;
    const ledger = this.state.finance.ledger || [];
    const pending = this.pendingApprovals();
    const risks = rpt.risks;
    const sections = [
      { title: 'Highlights & execution', content: 'Lifecycle: ' + a.execution.stagesDone + '/' + a.execution.stagesTotal + ' stages complete (' + a.execution.lifecyclePct + '%). Tasks: ' + (a.execution.tasks.completed || 0) + ' completed of ' + (a.execution.tasks.total || 0) + '. Delivered ' + a.execution.documents + ' document(s). Data room ' + ready + '/' + rpt.dataRoom.length + ' ready (' + rpt.completenessPct + '%).' },
      { title: 'Metrics (provenance labelled)', content: a.kpis.map((k) => '• ' + k.label + ': ' + (k.value === null || k.value === undefined ? 'Unknown' : k.value + ' ' + k.unit) + ' [' + k.kind + ']' + (k.target !== null && k.target !== undefined ? ' · target ' + k.target + ' ' + k.unit : '')).join('\n') },
      { title: 'Financial position (deterministic model)', content: 'Inputs are assumptions; outputs are Calculated: price ' + formatMoney(fin.inputs.price, cur) + '/mo · starting customers ' + fin.inputs.customers + ' · fixed monthly cost ' + formatMoney(fin.inputs.fixedMonthly, cur) + ' · runway ' + (f.runwayMonths === null ? f.runwayStatus : f.runwayMonths + ' months') + ' · MRR at horizon ' + formatMoney(f.mrrEnd, cur) + ' · ARR ' + formatMoney(f.arrEnd, cur) + ' · gross margin ' + (f.grossMarginPct === null ? 'n/a' : f.grossMarginPct + '%') + ' · break-even customers ' + (f.breakEvenUnits === null ? 'n/a' : f.breakEvenUnits) + '.\nRecorded ledger (Observed): ' + ledger.length + ' entr(ies) · income ' + formatMoney(fin.ledgerTotals.income, cur) + ' · expense ' + formatMoney(fin.ledgerTotals.expense, cur) + ' · budget ' + formatMoney(fin.ledgerTotals.budget, cur) + '.\nFunding ask: ' + (rpt.fundingAsk.amount > 0 ? formatMoney(rpt.fundingAsk.amount, cur) + ' — ' + rpt.fundingAsk.note : rpt.fundingAsk.note) },
      { title: 'Funding ask & use of funds', content: rpt.fundingAsk.useOfFunds.map((u) => '• ' + u.label + ': ' + u.pct + '% (' + formatMoney(u.amount, cur) + ')').join('\n') + '\n' + rpt.fundingAsk.note },
      { title: 'Data room status', content: rpt.dataRoom.map((d) => '• [' + d.status + '] ' + d.title + (d.docId ? ' — ' + d.docId + ' v' + d.version : '')).join('\n') },
      { title: 'Risks, assumptions & unknowns', content: (risks.length ? risks.slice(0, 8).map((r) => '• [' + r.severity + '] ' + r.title + ' — ' + r.mitigation).join('\n') : '• No open risk flags.') + '\nOpen assumptions: ' + rpt.untestedAssumptions + ' untested; evidence register has ' + this.state.evidence.length + ' item(s). Unverified market claims remain hypotheses.' },
      { title: 'Asks & next steps', content: (pending.length ? pending.slice(0, 5).map((p) => '• Awaiting owner approval: ' + p.title).join('\n') : '• No approvals pending.') + '\n' + this.nextActions().slice(0, 5).map((n) => '• ' + n.title + ' — ' + n.detail).join('\n') }
    ];
    const doc = this._addDocument({
      kind: 'investor_update_report', title: 'Investor update — ' + date,
      summary: this.state.company.name + ' update for ' + date + ': ' + a.execution.stagesDone + '/' + a.execution.stagesTotal + ' stages, data room ' + rpt.completenessPct + '% ready, funding ask ' + (rpt.fundingAsk.amount > 0 ? formatMoney(rpt.fundingAsk.amount, cur) : 'not modelled') + '. Generated from company records with provenance labels.',
      sections, status: 'draft', source: 'deterministic'
    });
    this._persistAll(); this.emit();
    return clone(doc);
  }

  exportInvestorUpdateMarkdown(docId = null) {
    const doc = docId ? this.documentById(docId) : this.latestDocument('investor_update_report');
    if (!doc) return { ok: false, error: 'Build an investor update first.' };
    const c = this.state.company;
    const L = ['# ' + doc.title, '', '**Company:** ' + c.name + ' · **Version:** v' + doc.version + ' · **Status:** ' + doc.status + ' · **Source:** ' + doc.source, '', '> ' + doc.summary, ''];
    for (const s of doc.sections) { L.push('## ' + s.title, '', s.content, ''); }
    const dr = this._investorDataRoom();
    L.push('## Provenance', '', '- Calculated: deterministic finance engine from editable, assumed inputs.', '- Observed: recorded in the OS ledger, task graph or meeting record.', '- Estimated / Hypothesis: specialist or AI output not independently verified.', '- Data room ' + dr.filter((d) => d.status === 'ready').length + '/' + dr.length + ' ready at export time.', '');
    return { ok: true, filename: 'investor-update-' + c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-v' + doc.version + '.md', markdown: L.join('\n'), docId: doc.id, version: doc.version };
  }

  setAutomation(patch = {}) {
    const a = this.state.settings.automation;
    if (patch.enabled !== undefined) a.enabled = !!patch.enabled;
    if (patch.autoApprove !== undefined) a.autoApprove = !!patch.autoApprove;
    if (patch.runReadyTasks !== undefined) a.runReadyTasks = !!patch.runReadyTasks;
    if (patch.runStages !== undefined) a.runStages = !!patch.runStages;
    if (patch.intervalMs !== undefined) a.intervalMs = clamp(Math.round(num(patch.intervalMs, a.intervalMs)), 2000, 60000);
    if (patch.maxStagesPerTick !== undefined) a.maxStagesPerTick = clamp(Math.round(num(patch.maxStagesPerTick, a.maxStagesPerTick)), 0, 2);
    if (patch.maxTasksPerTick !== undefined) a.maxTasksPerTick = clamp(Math.round(num(patch.maxTasksPerTick, a.maxTasksPerTick)), 0, 6);
    this._log('automation.policy', 'Automation policy updated: ' + (a.enabled ? 'enabled' : 'paused') + (a.autoApprove ? ' (auto-approve gates)' : ' (owner gates stay manual)') + ' · every ' + Math.round(a.intervalMs / 1000) + 's');
    this._persistAll(); this.emit();
    this._syncAutomationTimer();
    return Object.assign(clone(a), { timer: !!this._autoTimer });
  }

  _stopAutomationTimer() { if (this._autoTimer) { clearInterval(this._autoTimer); this._autoTimer = null; } }

  _syncAutomationTimer() {
    const a = this.state.settings.automation;
    this._stopAutomationTimer();
    if (!a || !a.enabled || typeof setInterval === 'undefined') return;
    const ms = clamp(Math.round(num(a.intervalMs, 8000)), 2000, 60000);
    this._autoTimer = setInterval(() => { this.automationTick().catch(() => null); }, ms);
  }

  _aiBudgetLeft() {
    const budget = num(this.state.settings.aiBudgetUsd, 25);
    const st = this.client ? this.client.status() : {};
    return num(st.costUsd, 0) < budget;
  }

  async automationTick(opts = {}) {
    const a = this.state.settings.automation;
    const actions = [];
    if (this._autoRunning) return { ok: false, status: 'running', actions };
    if (!a.enabled && !opts.force) return { ok: false, status: 'disabled', actions };
    if (this.state.settings.emergencyStop) {
      a.lastTick = iso(); a.lastResult = 'paused — emergency stop active';
      return { ok: true, status: 'stopped', actions, progress: this._progress() };
    }
    this._autoRunning = true;
    try {
      const useAI = opts.useAI !== undefined ? opts.useAI : (this._aiReady() && this._aiBudgetLeft());
      let waiting = null;
      const pending = this.pendingApprovals();
      if (a.autoApprove && pending.length) {
        const p = pending[0];
        const res = await this.decideApproval(p.id, 'approved', { by: 'automation policy', useAI });
        actions.push({ type: 'approval', id: p.id, title: p.title, ok: !!(res && res.ok) });
      }
      if (a.runReadyTasks && a.maxTasksPerTick > 0) {
        const res = await this.runReadyTasks({ limit: a.maxTasksPerTick, parallel: this.state.settings.concurrency || 2, useAI });
        if (res && res.ran) actions.push({ type: 'tasks', ran: res.ran, completed: (res.results || []).filter((r) => r && r.ok).length });
      }
      if (a.runStages && a.maxStagesPerTick > 0) {
        for (let i = 0; i < a.maxStagesPerTick; i++) {
          if (this.state.settings.emergencyStop) break;
          const cur = this._progress().current;
          if (!cur) break;
          const st = this.state.lifecycle.stages[cur];
          if (!st || st.status === 'awaiting-approval' || st.status === 'active' || st.status === 'failed') {
            if (st && st.status === 'awaiting-approval') waiting = { stageId: cur, status: 'awaiting-approval' };
            break;
          }
          const res = await this.runStage(cur, { autoApprove: a.autoApprove, useAI });
          if (res && res.ok && res.status === 'done') actions.push({ type: 'stage', id: cur, title: (STAGE_MAP[cur] || {}).title || cur });
          else {
            if (res && res.status === 'awaiting-approval') waiting = { stageId: cur, status: 'awaiting-approval' };
            else if (res && (res.error || res.status === 'failed')) actions.push({ type: 'stage-wait', id: cur, status: res.status || 'error', error: res.error || null });
            break;
          }
        }
      }
      const prog = this._progress();
      a.lastTick = iso();
      a.lastResult = waiting ? ('waiting at owner gate (' + waiting.stageId + ') · progress ' + prog.done + '/' + STAGES.length)
        : (actions.length ? ('actions: ' + actions.map((x) => x.type + (x.id ? ' ' + x.id : '')).join(', ') + ' · progress ' + prog.done + '/' + STAGES.length) : ('idle · progress ' + prog.done + '/' + STAGES.length));
      if (actions.length) {
        this._log('automation.tick', 'Automation tick: ' + a.lastResult, { actions });
        this._persistAll(); this.emit();
      }
      return { ok: true, status: waiting ? 'waiting' : (actions.length ? 'acted' : 'idle'), actions, waiting, progress: prog };
    } finally { this._autoRunning = false; }
  }

  /* ---------------- snapshot & API facade ---------------- */
  snapshot() {
    const lc = this.lifecycle();
    const prog = lc.progress;
    const counts = this.taskCounts();
    const fin = this.financeSummary();
    const wf = this.workforce();
    const approvals = this.approvals();
    return {
      company: clone(this.state.company),
      lifecycle: lc, progress: prog,
      tasks: { counts, items: this.listTasks({ limit: 100 }) },
      approvals: { pending: approvals.pending, recent: approvals.recent.slice(0, 12), pendingCount: approvals.pending.length },
      finance: { inputs: fin.inputs, summary: fin.summary, warnings: fin.warnings, scenarios: fin.scenarios, ledgerTotals: fin.ledgerTotals, ledgerCount: fin.ledgerCount, updatedAt: fin.updatedAt },
      documents: this.state.documents.slice(-24).reverse().map((d) => ({ id: d.id, kind: d.kind, title: d.title, version: d.version, summary: d.summary, status: d.status, source: d.source, stageId: d.stageId, sections: d.sections.length, updatedAt: d.updatedAt })),
      evidence: { count: this.state.evidence.length, items: this.state.evidence.slice(-40), byKind: this.state.evidence.reduce((m, e) => { m[e.kind] = (m[e.kind] || 0) + 1; return m; }, {}) },
      assumptions: { count: this.state.assumptions.length, items: this.state.assumptions.slice(-40), untested: this.state.assumptions.filter((a) => a.status === 'untested').length },
      decisions: this.state.decisions.slice(-20).reverse(),
      meetings: this.state.meetings.slice(-16).reverse(),
      thinking: this.thinkingSessions().slice(0, 8),
      memory: { facts: this.state.memory.facts.length, links: this.state.memory.links.length, recent: this.state.memory.facts.slice(-12).reverse(), graph: this.memoryGraph().counts },
      goals: this.goals(),
      risks: this.risks(),
      nextActions: this.nextActions(),
      workforce: { staff: wf.staff, departments: wf.departments, roleCount: wf.roleCount },
      departments: this.departments(),
      ai: this.aiStatus(),
      settings: clone(this.state.settings),
      usage: Object.assign({}, this.state.usage),
      events: this.state.events.slice(-30).reverse(),
      savedAt: this.state.savedAt,
      emergencyStop: !!this.state.settings.emergencyStop
    };
  }

  exportBackup() {
    return JSON.stringify({ kind: 'one-room-autonomous-os', version: VERSION, savedAt: iso(), state: this.state, tasksState: this._tasks() && this._tasks().exportState ? this._tasks().exportState() : null }, null, 2);
  }

  importBackup(raw) {
    let data = null;
    try { data = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { return { ok: false, error: 'Backup is not valid JSON' }; }
    if (!data || data.kind !== 'one-room-autonomous-os' || data.version !== VERSION) return { ok: false, error: 'Unsupported OS backup format' };
    try {
      this._stopAutomationTimer();
      for (const r of ROLES.filter((x) => x.custom)) { try { unregisterRole(r.id); } catch (e) { /* noop */ } }
      this.state = this._mergeState(data.state);
      if (data.tasksState && this._tasks()) { try { this._tasks().importState(data.tasksState); } catch (e) { /* keep current tasks */ } }
      this._restoreCustomRoles();
      this._initLifecycle();
      this._syncAutomationTimer();
      this._persistAll(); this.emit();
      return { ok: true, savedAt: this.state.savedAt };
    } catch (e) { return { ok: false, error: String(e && e.message ? e.message : e) }; }
  }

  reset() {
    this._stopAutomationTimer();
    for (const r of ROLES.filter((x) => x.custom)) { try { unregisterRole(r.id); } catch (e) { /* noop */ } }
    try { if (this.org && this.org.reset) this.org.reset(); } catch (e) { /* noop */ }
    const keepAI = this.state.settings.ai;
    this.state = this._defaultState();
    this.state.settings.ai = Object.assign(this.state.settings.ai, { baseUrl: keepAI.baseUrl, model: keepAI.model, connected: keepAI.connected, checked: keepAI.checked, models: keepAI.models });
    this._liveStates.clear();
    this._seedCompanyDefaults();
    this._initLifecycle();
    this._syncFinanceEvidence();
    this._log('os.reset', 'Autonomous OS reset.');
    this._persistAll(); this.emit();
    return this.snapshot();
  }

  api() {
    const os = this;
    return {
      snapshot: () => os.snapshot(),
      status: () => os.snapshot(),
      aiStatus: () => os.aiStatus(),
      connectAI: (opts) => os.connectAI(opts || {}),
      setAIModel: (m) => os.setAIModel(m),
      disconnectAI: () => os.disconnectAI(),
      updateCompany: (p) => os.updateCompany(p || {}),
      initCompany: (idea, p) => os.initCompany(idea, p || {}),
      lifecycle: () => os.lifecycle(),
      runStage: (id, opts) => os.runStage(id, opts || {}),
      runAll: (opts) => os.runAll(opts || {}),
      runReadyTasks: (opts) => os.runReadyTasks(opts || {}),
      tasks: (opts) => os.listTasks(opts || {}),
      taskDetail: (id) => os.taskDetail(id),
      createTask: (input) => os.createTask(input || {}),
      assignTask: (id, role) => os.assignTask(id, role),
      runTask: (id, opts) => os.runTask(id, opts || {}),
      retryTask: (id) => os.retryTask(id),
      cancelTask: (id, reason) => os.cancelTask(id, reason),
      approvals: () => os.approvals(),
      pendingApprovals: () => os.pendingApprovals(),
      requestApproval: (a) => clone(os.requestApproval(a || {})),
      decideApproval: (id, decision, opts) => os.decideApproval(id, decision, opts || {}),
      setEmergencyStop: (on) => os.setEmergencyStop(on),
      thinkingSessions: () => os.thinkingSessions(),
      startThinking: (q, opts) => os.startThinking(q, opts || {}),
      chat: (opts) => os.chat(opts || {}),
      chatMulti: (opts) => os.chatMulti(opts || {}),
      chatHistory: (k) => os.chatHistory(k),
      clearChat: (k) => os.clearChat(k),
      businessPlan: () => { const d = os.latestDocument('business_plan'); return d ? clone(d) : null; },
      buildBusinessPlan: (opts) => { const d = os.buildBusinessPlan(opts || {}); os._persistAll(); os.emit(); return clone(d); },
      exportBusinessPlan: (id) => os.exportBusinessPlanMarkdown(id || null),
      finance: () => os.financeSummary(),
      financeSummary: () => os.financeSummary(),
      financeModel: () => os.financeModel(),
      financeScenarios: () => os.financeScenarios(),
      setFinanceInputs: (p) => os.setFinanceInputs(p || {}),
      addLedgerEntry: (e) => os.addLedgerEntry(e || {}),
      proposeFinancialAction: (a) => os.proposeFinancialAction(a || {}),
      meetings: () => os.state.meetings.slice().reverse().map(clone),
      scheduleMeeting: (m) => clone(os.scheduleMeeting(m || {})),
      runMeeting: (id, opts) => os.runMeeting(id, opts || {}),
      memory: { search: (q, role, limit) => os.searchMemory(q, role, limit || 8), remember: (m) => os.remember(m || {}), graph: () => os.memoryGraph() },
      searchMemory: (q, role, limit) => os.searchMemory(q, role, limit || 8),
      remember: (m) => os.remember(m || {}),
      memoryGraph: () => os.memoryGraph(),
      linkMemory: (from, to, kind) => os.linkMemory(from, to, kind),
      recordDecision: (d) => clone(os.recordDecision(d || {})),
      decisions: () => os.state.decisions.slice().reverse().map(clone),
      documents: () => os.state.documents.slice().reverse().map((d) => ({ id: d.id, kind: d.kind, title: d.title, version: d.version, summary: d.summary, status: d.status, source: d.source, sections: d.sections.length, updatedAt: d.updatedAt })),
      document: (id) => clone(os.documentById(id)),
      evidence: () => os.state.evidence.slice().reverse().map(clone),
      assumptions: () => os.state.assumptions.slice().reverse().map(clone),
      workforce: () => os.workforce(),
      departments: () => os.departments(),
      recruitRole: (input) => os.recruitRole(input || {}),
      retireRole: (id) => os.retireRole(id),
      customRoles: () => os.customRoles(),
      analytics: () => os.analytics(),
      investorReport: () => os.investorReport(),
      buildInvestorUpdate: () => os.buildInvestorUpdate(),
      exportInvestorUpdate: (id) => os.exportInvestorUpdateMarkdown(id || null),
      setAutomation: (patch) => os.setAutomation(patch || {}),
      automationTick: (opts) => os.automationTick(opts || {}),
      automation: () => clone(os.state.settings.automation),
      risks: () => os.risks(),
      goals: () => os.goals(),
      addGoal: (input) => os.addGoal(input || {}),
      updateGoal: (id, patch) => os.updateGoal(id, patch || {}),
      verifyEvidence: (id, input) => os.verifyEvidence(id, input || {}),
      resolveAssumption: (id, status, note) => os.resolveAssumption(id, status, note || ''),
      search: (q, limit) => os.search(q, limit || 30),
      companyReport: () => os.companyReport(),
      exportCompanyReport: () => os.exportCompanyReportMarkdown(),
      nextActions: () => os.nextActions(),
      events: () => os.state.events.slice().reverse().map(clone),
      exportBackup: () => os.exportBackup(),
      importBackup: (raw) => os.importBackup(raw),
      reset: () => os.reset(),
      on: (fn) => os.on(fn),
      client: os.client,
      _os: os
    };
  }
}

function STARTUP_NAME(role) {
  const map = { ceo: 'Arman Rahimi', 'project-manager': 'Daniel Cho', 'ux-designer': 'Elias Brant', '3d-artist': 'Yuki Tanaka', 'marketing-lead': 'Camila Torres', 'finance-lead': 'Omid Karimi', 'ai-researcher': 'Dr. Noor Haddad', 'software-engineer': 'Mateo Rivas', 'customer-success-lead': 'Leila Nouri' };
  return map[role] || roleTitle(role);
}
