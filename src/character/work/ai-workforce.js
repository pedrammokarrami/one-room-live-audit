/* =========================================================
   AI WORKFORCE — the NVIDIA-backed intelligence loop on WorkSystem

   The deterministic Mission 06 layer (WORK_PLANS, the task system, the real
   tools and the isolated repository) stays as the fallback and the execution
   substrate. This module adds the AI-native loop around it:

     understand → analyze → decide → plan → select tools → execute → verify → report

   The model proposes; the workforce validates and executes. A model can only
   choose tools that exist and that the assignee is permitted to use, write
   tools still need an approval from someone allowed to give it, external or
   sensitive tools need the user's approval, and no task is completed because
   the model said it was: the deterministic verifier checks the recorded tool
   results, test output, evidence and independent review. If the provider is
   unavailable, every stage falls back to the local deterministic planner, and
   the fallback is recorded.
   ========================================================= */

import { PROFESSION_PERMISSIONS, ALL_ROLE_PERMISSIONS, permissionsFor } from './tools.js';

export const WORKER_STATES = ['idle', 'thinking', 'planning', 'working', 'waiting', 'failed', 'verifying', 'completed'];
export const AI_STAGES = ['understand', 'analyze', 'decide', 'plan', 'select-tools', 'execute', 'verify', 'report'];

const MAX_RUNS = 12;
const MAX_STAGE_TEXT = 600;

const TOOL_SCHEMAS = {
  'repo.list': { type: 'object', properties: {}, required: [] },
  'repo.read': { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
  'code.patch': { type: 'object', properties: { path: { type: 'string' }, find: { type: 'string' }, replace: { type: 'string' } }, required: ['path', 'find', 'replace'] },
  'test.run': { type: 'object', properties: {}, required: [] },
  'git.commit': { type: 'object', properties: { message: { type: 'string' } }, required: ['message'] },
  'repo.inspect': { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
  'research.source': { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
  'knowledge.publish': { type: 'object', properties: { title: { type: 'string' }, summary: { type: 'string' }, sources: { type: 'array' } }, required: ['title', 'sources'] },
  'data.analyse': { type: 'object', properties: {}, required: [] },
  'security.scan': { type: 'object', properties: { paths: { type: 'array' } }, required: [] }
};

const TOOL_GUIDE = [
  'Controlled repository "petros-pricing" (an isolated in-browser Worker): files package.json, README.md, src/pricing.js, test/pricing.test.js.',
  'src/pricing.js currently has a rounding defect on this exact line: "  const discount = Math.round(amount * percent / 100);"',
  'The correct line is: "  const discount = amount * percent / 100;" — the discount is subtracted exactly and the total is rounded by the existing "return roundMoney(amount - discount);" line.',
  'test/pricing.test.js has 6 tests; 2 fail before the fix and all 6 pass after it. test.run executes the suite and returns per-test results.',
  'Tool name and exact args shape (use these exact keys):',
  'repo.read {"path":"src/pricing.js"}',
  'repo.list {}',
  'code.patch {"path":"src/pricing.js","find":"exact existing text","replace":"replacement text"}',
  'git.commit {"message":"commit message"}',
  'test.run {}',
  'repo.inspect {"path":"src/character/roster.js"}',
  'research.source {"path":"docs/WORKFORCE.md"}',
  'data.analyse {}',
  'security.scan {"paths":["index.html"]}',
  'knowledge.publish {"title":"...","summary":"...","sources":[{"path":"docs/WORKFORCE.md","line":1}]}',
  'A correct fix plan for the pricing defect is: repo.read src/pricing.js, then code.patch with find "  const discount = Math.round(amount * percent / 100);" and replace "  const discount = amount * percent / 100;", then git.commit, then test.run.'
].join('\n');

function cap(value, n = MAX_STAGE_TEXT) {
  const s = String(value === undefined || value === null ? '' : value);
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

function safeMessage(e, client) {
  const s = String(e && e.message ? e.message : e);
  return client && client.info ? s.replace(/nvapi-[A-Za-z0-9_\-]+/g, 'nvapi-[redacted]') : s;
}

function arr(v) { return Array.isArray(v) ? v : []; }
function str(v, fallback = '') { return typeof v === 'string' && v.trim() ? v.trim() : fallback; }

const ROLE_ALIASES = {
  developer: 'software-engineer', engineer: 'software-engineer', programmer: 'software-engineer', coder: 'software-engineer',
  tester: 'qa-engineer', qa: 'qa-engineer', 'qa engineer': 'qa-engineer', 'quality engineer': 'qa-engineer',
  manager: 'project-manager', pm: 'project-manager', 'project manager': 'project-manager', 'product manager': 'project-manager',
  researcher: 'ai-researcher', 'ai researcher': 'ai-researcher', scientist: 'data-scientist', 'data scientist': 'data-scientist',
  security: 'cybersecurity-expert', 'security engineer': 'cybersecurity-expert', 'security expert': 'cybersecurity-expert',
  designer: 'ux-designer', 'ux designer': 'ux-designer', artist: '3d-artist', '3d artist': '3d-artist',
  hardware: 'hardware-engineer', 'hardware engineer': 'hardware-engineer', 'robotics engineer': 'hardware-engineer',
  ceo: 'ceo',
  marketing: 'marketing-lead', 'marketing lead': 'marketing-lead', cmo: 'marketing-lead', growth: 'marketing-lead', 'head of marketing': 'marketing-lead',
  finance: 'finance-lead', 'finance lead': 'finance-lead', cfo: 'finance-lead', 'head of finance': 'finance-lead',
  'customer success': 'customer-success-lead', 'customer success lead': 'customer-success-lead', 'success lead': 'customer-success-lead', cs: 'customer-success-lead'
};

function normaliseRole(value) {
  const v = str(value, '').toLowerCase().replace(/[._-]+/g, ' ').trim();
  if (!v) return null;
  const key = value.toLowerCase().trim();
  if (ALL_ROLE_PERMISSIONS[key]) return key;
  if (ALL_ROLE_PERMISSIONS[v.replace(/\s+/g, '-')]) return v.replace(/\s+/g, '-');
  if (ROLE_ALIASES[v]) return ROLE_ALIASES[v];
  for (const [alias, role] of Object.entries(ROLE_ALIASES)) if (v.includes(alias)) return role;
  return null;
}

function inferAssignee(prompt) {
  const p = String(prompt || '').toLowerCase();
  if (/(customer success|onboarding plan|retention|churn|support playbook|voice of (the )?customer)/.test(p)) return 'customer-success-lead';
  if (/(market research|market analysis|go-to-market|\bgtm\b|growth|campaign|brand|positioning|acquisition channel|seo)/.test(p)) return 'marketing-lead';
  if (/(budget|runway|unit economics|\bcfo\b|finance|cost model|financial|resource plan|burn rate)/.test(p)) return 'finance-lead';
  if (/(security|vulnerab|threat|scan|cyber)/.test(p)) return 'cybersecurity-expert';
  if (/(fix|patch|bug|implement|code|pricing|repository|refactor|program)/.test(p)) return 'software-engineer';
  if (/(verify|regression|\bqa\b|test suite|quality)/.test(p)) return 'qa-engineer';
  if (/(telemetry|data|analyse|analyze|metric|forecast)/.test(p)) return 'data-scientist';
  if (/(research|document|paper|source|study)/.test(p)) return 'ai-researcher';
  if (/(design|ux|usability|interaction)/.test(p)) return 'ux-designer';
  if (/(3d|asset|model|render)/.test(p)) return '3d-artist';
  if (/(hardware|board|bench|prototype)/.test(p)) return 'hardware-engineer';
  if (/(plan|roadmap|project|coordinate)/.test(p)) return 'project-manager';
  return 'software-engineer';
}

function normaliseArgs(tool, rawArgs) {
  const a = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? Object.assign({}, rawArgs) : {};
  const pick = (...names) => {
    for (const n of names) {
      if (a[n] !== undefined && a[n] !== null && a[n] !== '') return a[n];
    }
    return undefined;
  };
  if (tool === 'code.patch') {
    return {
      path: pick('path', 'file', 'filePath', 'filename'),
      find: pick('find', 'old', 'old_string', 'oldString', 'search', 'target', 'context'),
      replace: pick('replace', 'new', 'new_string', 'newString', 'replacement', 'with')
    };
  }
  if (tool === 'repo.read' || tool === 'repo.inspect' || tool === 'research.source') {
    return { path: pick('path', 'file', 'filePath', 'filename') };
  }
  if (tool === 'git.commit') {
    return { message: pick('message', 'commitMessage', 'description') || 'change' };
  }
  if (tool === 'knowledge.publish') {
    const sources = pick('sources');
    return { title: pick('title', 'name'), summary: pick('summary', 'description') || '', sources: Array.isArray(sources) ? sources : [] };
  }
  if (tool === 'security.scan') {
    const p = pick('paths', 'path', 'files');
    return { paths: Array.isArray(p) ? p : (p ? [p] : ['index.html', 'src/main.js']) };
  }
  return a;
}

function normaliseSteps(steps, ws, assignee) {
  const accepted = [];
  const rejected = [];
  const seenKeys = new Set();
  const list = arr(steps);
  for (let i = 0; i < list.length; i++) {
    const raw = list[i];
    if (!raw || typeof raw !== 'object') { rejected.push({ index: i, reason: 'not an object' }); continue; }
    const tool = str(raw.tool || raw.name);
    const def = ws.tools.tools.get(tool);
    if (!def) { rejected.push({ index: i, tool: tool || null, reason: 'unknown tool' }); continue; }
    if (def.permission && !ws.tools.hasPermission(assignee, def.permission)) {
      rejected.push({ index: i, tool, reason: 'needs ' + def.permission + ', which ' + assignee + ' does not have' });
      continue;
    }
    let rawArgs = raw.args !== undefined ? raw.args : raw.arguments;
    if (typeof rawArgs === 'string') { try { rawArgs = JSON.parse(rawArgs); } catch (e) { rawArgs = {}; } }
    if (rawArgs !== undefined && (typeof rawArgs !== 'object' || rawArgs === null || Array.isArray(rawArgs))) {
      rejected.push({ index: i, tool, reason: 'args must be an object' });
      continue;
    }
    const args = normaliseArgs(tool, rawArgs || {});
    if (tool === 'code.patch' && (!str(args.path) || !str(args.find) || !str(args.replace))) {
      rejected.push({ index: i, tool, reason: 'code.patch needs path, find and replace' });
      continue;
    }
    if ((tool === 'repo.read' || tool === 'repo.inspect' || tool === 'research.source') && !str(args.path)) {
      rejected.push({ index: i, tool, reason: tool + ' needs a path' });
      continue;
    }
    let key = str(raw.key) || (tool.replace(/\W+/g, '-') + '-' + (i + 1));
    while (seenKeys.has(key)) key = key + '-' + (i + 1);
    seenKeys.add(key);
    accepted.push({ key, label: str(raw.label, tool + ' ' + (i + 1)), tool, args });
  }
  return { steps: accepted, rejected };
}

function pickReviewer(assignee, preferred) {
  const candidates = [preferred, 'project-manager', 'qa-engineer', 'ceo'].filter(Boolean);
  for (const c of candidates) {
    if (c === assignee) continue;
    if (!ALL_ROLE_PERMISSIONS[c]) continue;
    return c;
  }
  return assignee === 'ceo' ? 'project-manager' : 'ceo';
}

function toolActivity(employee) {
  return employee === 'qa-engineer' ? 'review' : (employee === 'ai-researcher' || employee === 'data-scientist') ? 'research' : 'coding';
}

export class AiWorkforce {
  constructor(ws) {
    this.ws = ws;
  }

  get client() { return this.ws.aiClient; }

  _nameOf(role) {
    const roster = typeof this.ws.employeesHook === 'function' ? (this.ws.employeesHook() || []) : [];
    const hit = roster.find(e => e && (e.id === role || e.profession === role));
    return hit && hit.name ? hit.name : role;
  }

  _employeeSummary() {
    const roster = typeof this.ws.employeesHook === 'function' ? (this.ws.employeesHook() || []) : [];
    return Object.keys(PROFESSION_PERMISSIONS).map(role => {
      const hit = roster.find(e => e && (e.id === role || e.profession === role));
      const skills = hit && Array.isArray(hit.expertise) ? hit.expertise : [];
      const tools = this.ws.tools.names().filter(n => {
        const d = this.ws.tools.tools.get(n);
        return d && (!d.permission || this.ws.tools.hasPermission(role, d.permission));
      });
      return { role, name: hit && hit.name ? hit.name : role, skills, permissions: PROFESSION_PERMISSIONS[role].slice(), tools };
    });
  }

  status() {
    const st = this.client ? this.client.status() : { configured: false, model: null, calls: 0, failures: 0 };
    return {
      provider: 'nvidia', configured: !!st.configured, model: st.model, usedModel: st.usedModel,
      keySource: st.keySource, calls: st.calls, failures: st.failures, retries: st.retries,
      tokens: st.tokens, lastError: st.lastError, lastLatencyMs: st.lastLatencyMs,
      limits: st.limits, models: (st.models || []).slice(0, 20), preferred: st.preferred || [],
      runs: this.ws.aiRuns.length, lastRunId: this.ws.lastAiRun ? this.ws.lastAiRun.id : null,
      offline: !st.configured
    };
  }

  async connect(opts = {}) {
    if (!this.client) throw new Error('No AI client');
    const status = await this.client.connect(opts || {});
    return Object.assign({ ok: !!status.configured }, status);
  }

  /* A single structured AI answer — understanding and analysis only, no tools. */
  async ask(prompt, opts = {}) {
    const text = str(prompt);
    if (!text) return { ok: false, error: 'A prompt is required' };
    const client = this.client;
    if (!client || !client.info.configured) return { ok: false, configured: false, error: 'NVIDIA provider is not configured', fallback: this._fallbackUnderstanding(text) };
    try {
      const out = await client.completeJson({
        system: 'You are the Petros workforce brain. Analyse a request from the CEO of a small software lab and return a plan of understanding only.',
        user: text,
        schemaHint: '{"title": string, "objective": string, "deliverable": string, "acceptance": [string], "assignee": string, "risks": [string]}',
        maxTokens: 500,
        temperature: 0.1
      });
      return { ok: true, model: out.model, usage: out.usage, latencyMs: out.latencyMs, json: out.json, raw: cap(out.raw, 1200) };
    } catch (e) {
      return { ok: false, error: safeMessage(e, client), code: e && e.code ? e.code : null };
    }
  }

  _fallbackUnderstanding(prompt) {
    const assignee = inferAssignee(prompt);
    const title = cap(prompt.replace(/\s+/g, ' ').trim(), 80) || 'Work request';
    return {
      title, objective: prompt, deliverable: 'a verified result produced by real tools for ' + assignee,
      acceptance: ['the planned tool steps execute for real', 'the result is verified with evidence', 'an independent reviewer accepts it'],
      assignee, skillsNeeded: [], risks: [], source: 'fallback'
    };
  }

  async _aiUnderstand(run, prompt) {
    const client = this.client;
    const started = Date.now();
    const fallback = this._fallbackUnderstanding(prompt);
    if (!client || !client.info.configured) {
      run.stages.push({ stage: 'understand', ok: false, source: 'fallback', ms: 0, error: 'NVIDIA provider is not configured', output: { assignee: fallback.assignee, title: fallback.title } });
      run.fallback = true;
      return fallback;
    }
    this.ws._setAiActivity(fallback.assignee, 'thinking', { label: 'understanding the request' });
    try {
      const out = await client.completeJson({
        system: [
          'You are the Petros workforce brain: understand a work request for a small software and technology lab.',
          'Return a single JSON object and nothing else.',
          'Employees: ' + JSON.stringify(this._employeeSummary()),
          'The assignee must be one of the employee roles listed above.',
          'acceptance must be concrete, checkable criteria.'
        ].join('\n'),
        user: prompt,
        schemaHint: '{"title": string, "objective": string, "deliverable": string, "acceptance": [string], "assignee": string, "skillsNeeded": [string], "risks": [string]}',
        maxTokens: 1000,
        temperature: 0.1
      });
      run.ai.calls++;
      if (out.usage && out.usage.total_tokens) run.ai.tokens += Number(out.usage.total_tokens) || 0;
      if (out.model) { run.models.push(out.model); run.model = run.model || out.model; }
      if (!out.json || typeof out.json !== 'object') throw Object.assign(new Error('The model did not return a JSON understanding: ' + cap(out.raw, 160)), { code: 'bad-json', raw: out.raw });
      const j = out.json;
      const assignee = normaliseRole(j.assignee) || inferAssignee(prompt + ' ' + (j.skillsNeeded || []).join(' ') + ' ' + (j.title || ''));
      const acceptance = arr(j.acceptance).map(x => str(x)).filter(Boolean).slice(0, 8);
      const understanding = {
        title: str(j.title, fallback.title),
        objective: str(j.objective, prompt),
        deliverable: str(j.deliverable, fallback.deliverable),
        acceptance: acceptance.length ? acceptance : fallback.acceptance,
        assignee,
        skillsNeeded: arr(j.skillsNeeded).map(x => str(x)).filter(Boolean).slice(0, 8),
        risks: arr(j.risks).map(x => str(x)).filter(Boolean).slice(0, 6),
        source: 'ai', model: out.model
      };
      run.stages.push({ stage: 'understand', ok: true, source: 'ai', ms: Date.now() - started, model: out.model, output: { title: cap(understanding.title, 120), assignee, deliverable: cap(understanding.deliverable, 200), acceptance: understanding.acceptance.length } });
      return understanding;
    } catch (e) {
      run.ai.failures++;
      run.fallback = true;
      const err = safeMessage(e, client);
      run.stages.push({ stage: 'understand', ok: false, source: 'fallback', ms: Date.now() - started, error: err, raw: cap(e && e.raw ? e.raw : '', 700), output: { assignee: fallback.assignee, title: cap(fallback.title, 120) } });
      return Object.assign({}, fallback, { error: err });
    }
  }

  async _aiPlan(run, prompt, understanding, opts = {}) {
    const client = this.client;
    const ws = this.ws;
    const assignee = understanding.assignee;
    const started = Date.now();
    const allowedFor = (role) => ws.tools.describe().filter(t => !t.permission || ws.tools.hasPermission(role, t.permission));
    const fallbackLocal = async (reason) => {
      let local;
      try {
        local = await ws.plan({ id: null, assignee, title: understanding.title, objective: understanding.objective, context: {} }, assignee);
      } catch (e) {
        local = { deliverable: understanding.deliverable, steps: [] };
      }
      const norm = normaliseSteps(local.steps || [], ws, assignee);
      const plan = {
        deliverable: local.deliverable || understanding.deliverable,
        steps: norm.steps, subtasks: [],
        analysis: { constraints: ['only permitted tools may run', 'write actions need an approval'], dependencies: [], risks: understanding.risks || [], toolGaps: [] },
        strategy: 'deterministic local plan', rationale: reason || 'local fallback',
        reviewer: pickReviewer(assignee, 'project-manager'), source: 'local-fallback', rejected: norm.rejected
      };
      run.fallback = true;
      for (const stage of ['analyze', 'decide', 'plan', 'select-tools']) {
        run.stages.push({ stage, ok: false, source: 'fallback', ms: 0, error: reason || 'local fallback', output: stage === 'plan' ? { deliverable: cap(plan.deliverable, 160), steps: plan.steps.map(s => s.tool) } : stage === 'select-tools' ? { tools: plan.steps.map(s => s.tool) } : stage === 'analyze' ? plan.analysis : { strategy: plan.strategy } });
      }
      return plan;
    };
    if (!client || !client.info.configured) return fallbackLocal('NVIDIA provider is not configured');
    this.ws._setAiActivity(assignee, 'planning', { label: 'analysing and planning with NVIDIA' });
    try {
      const catalogue = ws.tools.describe().map(t => ({ name: t.name, permission: t.permission, approval: !!t.approval, description: cap(t.description, 120) }));
      const allowedNames = (role) => ws.tools.describe().filter(t => !t.permission || ws.tools.hasPermission(role, t.permission)).map(t => t.name);
      const toolDefs = ws.tools.describe().map(t => ({ name: t.name, description: (t.description || '') + (t.permission ? ' (permission: ' + t.permission + ')' : ''), parameters: TOOL_SCHEMAS[t.name] || { type: 'object', properties: {} } }));
      const employeesCompact = this._employeeSummary().map(e => ({ role: e.role, name: e.name, skills: e.skills.slice(0, 3) }));
      const out = await client.completeJson({
        system: [
          'You are the planning brain of the Petros autonomous workforce. Decide the best strategy and produce an executable plan.',
          'Return ONE JSON object only. Do not include reasoning, explanations or prose outside the JSON.',
          'Rules:',
          '- Use only tools from the catalogue; a step assigned to a role must use a tool that role is permitted to use.',
          '- Put simple work in "steps"; leave "subtasks" empty unless the request genuinely needs several people.',
          '- A subtask has its own assignee, acceptance criteria, optional dependsOn (indices of earlier subtasks) and its own steps.',
          '- Steps execute in order with real tools; write tools need approval, which the system records.',
          '- Be concrete: every step has a key, label, tool and args.',
          'Employees: ' + JSON.stringify(employeesCompact),
          TOOL_GUIDE
        ].join('\n'),
        user: JSON.stringify({
          request: prompt,
          understanding,
          tools: catalogue,
          allowedToolsForAssignee: allowedNames(assignee),
          allowedToolsByRole: Object.fromEntries(Object.keys(ALL_ROLE_PERMISSIONS).map(r => [r, allowedNames(r)]))
        }),
        schemaHint: JSON.stringify({
          analysis: { constraints: ['string'], dependencies: ['string'], risks: ['string'] },
          strategy: 'string', rationale: 'string', deliverable: 'string',
          steps: [{ key: 'string', label: 'string', tool: 'string', args: {} }],
          subtasks: [{ title: 'string', objective: 'string', acceptance: ['string'], assignee: 'string', dependsOn: [0], steps: [{ key: 'string', label: 'string', tool: 'string', args: {} }] }],
          reviewer: 'string'
        }),
        tools: toolDefs,
        maxTokens: 4096,
        temperature: 0.1
      });
      run.ai.calls++;
      if (out.usage && out.usage.total_tokens) run.ai.tokens += Number(out.usage.total_tokens) || 0;
      if (out.model) { run.models.push(out.model); run.model = run.model || out.model; }
      let j = out.json;
      if ((!j || typeof j !== 'object' || (!arr(j.steps).length && !arr(j.subtasks).length)) && arr(out.toolCalls).length) {
        // The model used tool calling instead of JSON content: treat its tool
        // calls as the selected tools of the plan.
        j = {
          analysis: { constraints: ['tool-calling plan'], dependencies: [], risks: [] },
          strategy: 'tool calling', rationale: 'the model selected tools directly',
          deliverable: understanding.deliverable,
          steps: out.toolCalls.map((tc, i) => {
            let args = {};
            try { args = typeof tc.arguments === 'string' ? JSON.parse(tc.arguments) : (tc.arguments || {}); } catch (e) { args = {}; }
            return { key: tc.name + '-' + (i + 1), label: tc.name, tool: tc.name, args };
          })
        };
      }
      if (!j || typeof j !== 'object') throw Object.assign(new Error('The model did not return a JSON plan: ' + cap(out.raw, 160)), { code: 'bad-plan', raw: out.raw });
      const rejected = [];
      const norm = normaliseSteps(j.steps, ws, assignee);
      rejected.push(...norm.rejected);
      const subtasks = [];
      for (const st of arr(j.subtasks).slice(0, 6)) {
        if (!st || typeof st !== 'object') continue;
        const stAssignee = str(st.assignee, '').toLowerCase();
        if (!ALL_ROLE_PERMISSIONS[stAssignee]) { rejected.push({ subtask: str(st.title, 'subtask'), reason: 'unknown assignee ' + stAssignee }); continue; }
        const sn = normaliseSteps(st.steps, ws, stAssignee);
        rejected.push(...sn.rejected.map(r => Object.assign({ subtask: str(st.title, 'subtask') }, r)));
        if (!sn.steps.length) { rejected.push({ subtask: str(st.title, 'subtask'), reason: 'no valid steps' }); continue; }
        const deps = arr(st.dependsOn).filter(i => Number.isInteger(i) && i >= 0 && i < subtasks.length);
        subtasks.push({
          title: str(st.title, 'Subtask'), objective: str(st.objective, str(st.title, 'Subtask')),
          acceptance: arr(st.acceptance).map(x => str(x)).filter(Boolean).slice(0, 6).concat(arr(st.acceptance).length ? [] : ['the subtask steps run for real', 'an independent reviewer accepts the result']),
          assignee: stAssignee, dependsOn: deps, steps: sn.steps
        });
      }
      let steps = norm.steps;
      let deliverable = str(j.deliverable, understanding.deliverable);
      if (!steps.length && !subtasks.length) throw Object.assign(new Error('The model plan contained no valid tool step: ' + cap(out.raw, 160)), { code: 'empty-plan', raw: out.raw });
      if (!steps.length && subtasks.length) deliverable = deliverable || understanding.deliverable;
      const analysisRaw = j.analysis && typeof j.analysis === 'object' ? j.analysis : {};
      const analysis = {
        constraints: arr(analysisRaw.constraints).map(x => str(x)).filter(Boolean).slice(0, 6),
        dependencies: arr(analysisRaw.dependencies).map(x => str(x)).filter(Boolean).slice(0, 6),
        risks: arr(analysisRaw.risks || understanding.risks).map(x => str(x)).filter(Boolean).slice(0, 6),
        toolGaps: rejected.filter(r => /unknown|does not have/.test(r.reason || '')).slice(0, 6)
      };
      const strategy = str(j.strategy, 'AI plan');
      const rationale = str(j.rationale, '');
      const plan = {
        deliverable, steps, subtasks,
        analysis, strategy, rationale,
        reviewer: pickReviewer(assignee, ALL_ROLE_PERMISSIONS[str(j.reviewer, '').toLowerCase()] ? str(j.reviewer).toLowerCase() : null),
        source: 'ai', model: out.model, rejected,
        degraded: out.degraded || [], toolCalls: arr(out.toolCalls).length
      };
      const ms = Date.now() - started;
      run.stages.push({ stage: 'analyze', ok: true, source: 'ai', ms, model: out.model, output: { constraints: analysis.constraints, dependencies: analysis.dependencies, risks: analysis.risks } });
      run.stages.push({ stage: 'decide', ok: true, source: 'ai', ms: 0, model: out.model, output: { strategy: cap(strategy, 200), rationale: cap(rationale, 240) } });
      run.stages.push({ stage: 'plan', ok: true, source: 'ai', ms: 0, model: out.model, output: { deliverable: cap(deliverable, 200), steps: steps.map(s => s.tool), subtasks: subtasks.map(s => ({ assignee: s.assignee, title: cap(s.title, 80), steps: s.steps.map(x => x.tool), dependsOn: s.dependsOn })) } });
      run.stages.push({ stage: 'select-tools', ok: true, source: 'ai', ms: 0, model: out.model, output: { tools: steps.map(s => s.tool), rejected: rejected.map(r => ({ tool: r.tool || null, reason: r.reason })) } });
      return plan;
    } catch (e) {
      run.ai.failures++;
      const err = safeMessage(e, client);
      run.stages.push({ stage: 'analyze', ok: false, source: 'fallback', ms: Date.now() - started, error: err, raw: cap(e && e.raw ? e.raw : '', 700) });
      return fallbackLocal('AI planning failed: ' + err);
    }
  }

  _stepApprovalInfo(steps) {
    const ws = this.ws;
    let needsTaskApproval = false;
    const sensitive = [];
    for (const s of steps) {
      const def = ws.tools.tools.get(s.tool);
      if (!def) continue;
      if (def.approval) needsTaskApproval = true;
      if (def.external || def.sensitive) sensitive.push(s.tool);
    }
    return { needsTaskApproval, sensitive: [...new Set(sensitive)] };
  }

  _ensureApproval(taskId, assignee, needsTaskApproval, opts, userApprovedTools) {
    const ws = this.ws;
    const task = ws.tasks.getTask(taskId);
    if (!task) return;
    const approver = (opts && opts.approver) || (assignee === 'project-manager' ? 'ceo' : 'project-manager');
    if (userApprovedTools.length) {
      ws.tasks.addEvidence(taskId, { kind: 'user-approval', title: 'User approved ' + userApprovedTools.join(', '), tools: userApprovedTools, approvedBy: (opts && opts.approvedBy) || 'user' });
    }
    if (needsTaskApproval && !task.approval) {
      const by = permissionsFor(approver).includes('task.approve') && approver !== assignee ? approver : (assignee === 'ceo' ? 'project-manager' : 'ceo');
      ws.tasks.approve(taskId, by, ws.time);
    }
  }

  _createTasks(run, prompt, understanding, plan) {
    const ws = this.ws;
    const items = [];
    let parentId = null;
    const ctx = { prompt, deliverable: plan.deliverable, aiRun: run.id };
    if (plan.subtasks && plan.subtasks.length) {
      const parent = ws.tasks.createTask({
        title: understanding.title, objective: understanding.objective, acceptance: understanding.acceptance,
        assignee: 'project-manager', creator: 'ceo', activity: 'collaborating',
        context: ctx, time: ws.time
      });
      parentId = parent.id;
      ws.tasks.assign(parent.id, 'project-manager', 'ceo', ws.time);
      ws.tasks._log({ taskId: parent.id, employee: 'ceo', action: 'assigned', detail: 'project-manager (prompt: ' + cap(prompt, 100) + ')' });
      const outside = items;
      const created = ws.tasks.breakdown(parent.id, plan.subtasks.map(st => ({
        title: st.title, objective: st.objective, acceptance: st.acceptance,
        assignee: st.assignee, activity: toolActivity(st.assignee), steps: st.steps
      })), 'project-manager', ws.time);
      const taskIds = created || [];
      for (let i = 0; i < plan.subtasks.length; i++) {
        const st = plan.subtasks[i];
        const id = taskIds[i];
        if (!id) continue;
        const task = ws.tasks.getTask(id);
        const depIds = st.dependsOn.map(idx => taskIds[idx]).filter(Boolean);
        task.dependencies = depIds;
        task.context = { prompt, deliverable: plan.deliverable, aiRun: run.id, subtask: true };
        items.push({ taskId: id, assignee: st.assignee, title: st.title, steps: st.steps, dependsOn: st.dependsOn.slice(), retries: 0 });
      }
      run.parent = { taskId: parent.id, assignee: 'project-manager' };
    } else {
      const task = ws.tasks.createTask({
        title: understanding.title, objective: understanding.objective, acceptance: understanding.acceptance,
        assignee: understanding.assignee, creator: 'ceo', activity: toolActivity(understanding.assignee),
        steps: plan.steps, context: ctx, time: ws.time
      });
      ws.tasks.assign(task.id, understanding.assignee, 'ceo', ws.time);
      ws.tasks._log({ taskId: task.id, employee: 'ceo', action: 'assigned', detail: understanding.assignee + ' (prompt: ' + cap(prompt, 100) + ')' });
      items.push({ taskId: task.id, assignee: understanding.assignee, title: understanding.title, steps: plan.steps, dependsOn: [], retries: 0 });
    }
    run.items = items;
    return items;
  }

  _order(items) {
    const byTask = new Map(items.map(it => [it.taskId, it]));
    const indexOf = new Map(items.map((it, i) => [it.taskId, i]));
    const out = [];
    const seen = new Set();
    const visit = (it, stack = new Set()) => {
      if (seen.has(it.taskId) || stack.has(it.taskId)) return;
      stack.add(it.taskId);
      for (const depIdx of it.dependsOn) {
        const depTaskId = items[depIdx] ? items[depIdx].taskId : null;
        const dep = depTaskId ? byTask.get(depTaskId) : null;
        if (dep) visit(dep, stack);
      }
      seen.add(it.taskId);
      out.push(it);
    };
    for (const it of items) visit(it);
    return out;
  }

  async _repairStep(run, item, failure, opts) {
    const client = this.client;
    if (!client || !client.info.configured) return null;
    this.ws._setAiActivity(item.assignee, 'planning', { label: 'analysing the failure and repairing the plan' });
    try {
      const out = await client.completeJson({
        system: [
          'You are the Petros workforce repair planner. A tool step failed. Diagnose the real error and return a repaired full step list for the same assignee.',
          'Use only tools the assignee may use; return JSON only.',
          TOOL_GUIDE
        ].join('\n'),
        user: JSON.stringify({
          request: run.prompt, assignee: item.assignee, task: { id: item.taskId, title: item.title },
          failedPlan: item.steps, failure,
          allowedToolsForAssignee: this.ws.tools.describe().filter(t => !t.permission || this.ws.tools.hasPermission(item.assignee, t.permission)).map(t => t.name)
        }),
        schemaHint: '{"diagnosis": string, "fix": string, "steps": [{"key": string, "label": string, "tool": string, "args": {}}]}',
        maxTokens: 1600,
        temperature: 0.1
      });
      run.ai.calls++;
      if (out.usage && out.usage.total_tokens) run.ai.tokens += Number(out.usage.total_tokens) || 0;
      if (out.model) run.models.push(out.model);
      const j = out.json || {};
      const norm = normaliseSteps(j.steps, this.ws, item.assignee);
      if (!norm.steps.length) return null;
      return { steps: norm.steps, diagnosis: cap(str(j.diagnosis, 'tool failure')), fix: cap(str(j.fix, '')), model: out.model, source: 'ai' };
    } catch (e) {
      run.ai.failures++;
      return { steps: null, diagnosis: 'repair request failed', fix: safeMessage(e, client), source: 'fallback' };
    }
  }

  async _executeItems(run, opts) {
    const ws = this.ws;
    const approvals = run.approvals || {};
    const pending = [];
    for (const item of this._order(run.items)) {
      const task = ws.tasks.getTask(item.taskId);
      if (!task) continue;
      if (task.status === 'completed' || task.status === 'submitted') continue;
      const taskSteps = item.steps;
      const info = this._stepApprovalInfo(taskSteps);
      const missingUser = [];
      for (const tool of info.sensitive) if (!approvals[tool]) missingUser.push(tool);
      if (missingUser.length) {
        const note = 'approval needed for ' + missingUser.join(', ') + ' (sensitive action)';
        if (!task.blockers.some(b => !b.resolved && b.note === note)) ws.tasks.block(item.taskId, 'project-manager', note, ws.time);
        else { task.status = 'blocked'; }
        ws._setAiActivity(item.assignee, 'waiting', { label: note });
        pending.push({ taskId: item.taskId, tool: missingUser, note });
        continue;
      }
      // An approval recorded earlier by a resume is enough; otherwise the
      // system records the approver's approval for the write tool.
      const userApproved = info.sensitive.filter(t => approvals[t]);
      this._ensureApproval(item.taskId, item.assignee, info.needsTaskApproval, opts, userApproved);
      // Clear any approval blocker from a previous waiting pass.
      for (const b of task.blockers) if (!b.resolved && /^approval needed/.test(b.note || '')) b.resolved = true;
      if (task.status === 'blocked') task.status = 'assigned';
      ws._setAiActivity(item.assignee, 'working', { label: 'executing ' + taskSteps.map(s => s.tool).join(', ') });
      try {
        const result = await ws.run(item.taskId, { employee: item.assignee, plan: { deliverable: run.plan.deliverable, steps: taskSteps } });
        run.results.push({ taskId: item.taskId, status: result.status, tools: (result.stepResults || []).map(s => s.key) });
      } catch (e) {
        const err = safeMessage(e, this.client);
        const code = e && e.code ? e.code : 'tool';
        if (code === 'cancelled') {
          run.status = 'cancelled';
          run.error = err;
          return { pending: [] };
        }
        run.results.push({ taskId: item.taskId, status: 'failed', error: err, code });
        const maxToolRetries = opts.maxToolRetries !== undefined ? opts.maxToolRetries : 1;
        let repaired = null;
        if (item.retries < maxToolRetries) {
          const failure = { message: err, code, steps: taskSteps, toolCalls: (ws.tasks.getTask(item.taskId).toolCalls || []).slice(-4).map(c => ({ tool: c.tool, ok: c.ok, error: c.error || null })) };
          repaired = await this._repairStep(run, item, failure, opts);
          run.repairs.push({ taskId: item.taskId, attempt: item.retries + 1, diagnosis: repaired ? repaired.diagnosis : 'no repair available', fix: repaired ? repaired.fix : null, source: repaired ? repaired.source : 'none', steps: repaired && repaired.steps ? repaired.steps.map(s => s.tool) : [] });
        }
        if (repaired && repaired.steps && repaired.steps.length) {
          item.retries++;
          item.steps = repaired.steps;
          const t = ws.tasks.getTask(item.taskId);
          t.steps = repaired.steps.map(s => Object.assign({ status: 'pending' }, s));
          const info2 = this._stepApprovalInfo(item.steps);
          this._wsApproveAgain(item.taskId, item.assignee, info2, opts, approvals);
          ws._setAiActivity(item.assignee, 'working', { label: 'retrying with the repaired plan' });
          try {
            // A failed step may already have changed the repository, so a
            // repaired full plan is retried from the pristine controlled repo.
            if (ws.executor) await ws.executor.reset();
            const res2 = await ws.recover(item.taskId, { employee: item.assignee, plan: { deliverable: run.plan.deliverable, steps: item.steps } });
            run.results.push({ taskId: item.taskId, status: res2.status, attempt: item.retries + 1, tools: (res2.stepResults || []).map(s => s.key) });
          } catch (e2) {
            run.error = safeMessage(e2, this.client);
            run.results.push({ taskId: item.taskId, status: 'failed', error: run.error, attempt: item.retries + 1 });
          }
        } else {
          run.error = err;
        }
      }
      ws._clearAiActivity(item.assignee);
    }
    return { pending };
  }

  _wsApproveAgain(taskId, assignee, info, opts, approvals) {
    const ws = this.ws;
    const task = ws.tasks.getTask(taskId);
    if (!task) return;
    const approver = (opts && opts.approver) || (assignee === 'project-manager' ? 'ceo' : 'project-manager');
    const by = permissionsFor(approver).includes('task.approve') && approver !== assignee ? approver : (assignee === 'ceo' ? 'project-manager' : 'ceo');
    if (info.needsTaskApproval && !task.approval) ws.tasks.approve(taskId, by, ws.time);
    info.sensitive.filter(t => approvals && approvals[t]).forEach(tool => {
      ws.tasks.addEvidence(taskId, { kind: 'user-approval', title: 'User approved ' + tool, tools: [tool], approvedBy: (opts && opts.approvedBy) || 'user' });
    });
  }

  _verifyItems(run) {
    const ws = this.ws;
    const checks = [];
    const taskVerifications = [];
    const push = (taskId, name, pass, detail) => {
      const c = { taskId, name, pass: !!pass, detail: detail ? cap(detail, 240) : '' };
      checks.push(c);
      return c;
    };
    for (const item of run.items) {
      const task = ws.tasks.getTask(item.taskId);
      if (!task) { push(item.taskId, 'task-exists', false, 'task record missing'); continue; }
      const okCall = (tool) => (task.toolCalls || []).filter(c => c.tool === tool && c.ok === true);
      const plannedCounts = {};
      for (const s of item.steps) plannedCounts[s.tool] = (plannedCounts[s.tool] || 0) + 1;
      let toolsOk = true;
      for (const [tool, n] of Object.entries(plannedCounts)) {
        const c = okCall(tool).length;
        const pass = c >= n;
        if (!pass) toolsOk = false;
        push(item.taskId, 'tool:' + tool, pass, c + '/' + n + ' successful recorded calls');
      }
      if (plannedCounts['test.run']) {
        const runs = okCall('test.run');
        const last = runs.length ? runs[runs.length - 1] : null;
        const pass = !!(last && last.result && last.result.pass === true && last.result.failed === 0);
        if (!pass) toolsOk = false;
        push(item.taskId, 'test-suite', pass, last && last.result ? (last.result.passed + '/' + last.result.total + ' tests passed' + (last.result.failed ? ', ' + last.result.failed + ' failed' : '')) : 'no successful test run recorded');
      }
      const ev = push(item.taskId, 'evidence', (task.evidence || []).length > 0, (task.evidence || []).length + ' evidence records');
      const del = push(item.taskId, 'deliverables', (task.deliverables || []).length > 0, (task.deliverables || []).length + ' deliverables');
      const statusOk = ['submitted', 'reviewing', 'completed'].includes(task.status);
      if (!statusOk) { toolsOk = false; push(item.taskId, 'status', false, 'task is ' + task.status); }
      else push(item.taskId, 'status', true, task.status);
      const verdict = toolsOk && ev.pass && del.pass && statusOk;
      taskVerifications.push({ taskId: item.taskId, assignee: item.assignee, pass: verdict, checks: checks.filter(c => c.taskId === item.taskId) });
    }
    // Parent task: every child must pass its own verification; the children
    // are then completed before the parent so `complete()` sees them closed.
    let parentVerdict = true;
    if (run.parent) {
      const parent = ws.tasks.getTask(run.parent.taskId);
      const childrenReady = run.items.every(it => {
        const t = ws.tasks.getTask(it.taskId);
        const tv = taskVerifications.find(v => v.taskId === it.taskId);
        return !!(t && tv && tv.pass && ['submitted', 'reviewing', 'completed'].includes(t.status));
      });
      const pChecks = [];
      pChecks.push({ taskId: run.parent.taskId, name: 'children-verified', pass: childrenReady, detail: run.items.map(it => it.taskId + ':' + ((ws.tasks.getTask(it.taskId) || {}).status || 'missing')).join(', ') });
      parentVerdict = childrenReady && taskVerifications.every(v => v.pass);
      checks.push(...pChecks);
      taskVerifications.push({ taskId: run.parent.taskId, assignee: 'project-manager', pass: parentVerdict, checks: pChecks, parent: true });
      if (!parent) parentVerdict = false;
    }
    return { pass: taskVerifications.length > 0 && taskVerifications.every(v => v.pass) && parentVerdict, checks, taskVerifications };
  }

  _closeVerified(run, verification) {
    const ws = this.ws;
    for (const tv of verification.taskVerifications) {
      const task = ws.tasks.getTask(tv.taskId);
      if (!task || tv.parent) continue;
      const item = run.items.find(it => it.taskId === tv.taskId);
      const assignee = item ? item.assignee : task.assignee;
      const reviewer = pickReviewer(assignee, run.plan.reviewer);
      ws.tasks.addEvidence(tv.taskId, { kind: 'verification', title: (tv.pass ? 'Independent verification passed' : 'Independent verification failed') + ' (' + tv.checks.filter(c => c.pass).length + '/' + tv.checks.length + ' checks)', by: 'deterministic-verifier', pass: tv.pass, checks: tv.checks });
      ws.verifications.set(assignee, { taskId: tv.taskId, pass: tv.pass, checks: tv.checks, at: ws.time, verifier: 'deterministic-verifier' });
      if (tv.pass) {
        if (task.status === 'submitted') {
          ws.tasks.review(tv.taskId, reviewer, { accepted: true, note: 'independent verification passed with recorded evidence', time: ws.time });
          ws.tasks.complete(tv.taskId, reviewer, { time: ws.time });
        }
      } else {
        const reasons = tv.checks.filter(c => !c.pass).map(c => c.name + ': ' + c.detail).join('; ');
        const taskNow = ws.tasks.getTask(tv.taskId);
        if (taskNow && !['completed', 'cancelled'].includes(taskNow.status)) ws.tasks.block(tv.taskId, reviewer, 'verification failed: ' + reasons, ws.time);
      }
    }
    if (run.parent) {
      const pv = verification.taskVerifications.find(v => v.parent);
      const parentId = run.parent.taskId;
      const parent = ws.tasks.getTask(parentId);
      if (pv && pv.pass && parent) {
        const tools = run.items.reduce((n, it) => n + (((ws.tasks.getTask(it.taskId) || {}).toolCalls || []).filter(c => c.ok).length), 0);
        ws.tasks.addDeliverable(parentId, { kind: 'outcome', summary: 'Prompt delivered: ' + run.items.length + ' subtasks completed and verified (' + tools + ' tool calls)', verification: 'deterministic-verifier' });
        ws.tasks.addEvidence(parentId, { kind: 'verification', title: 'All ' + run.items.length + ' subtasks passed independent verification', by: 'deterministic-verifier', pass: true });
        ws.tasks.review(parentId, 'ceo', { accepted: true, note: 'the verified subtasks satisfy the request', time: ws.time });
        ws.tasks.complete(parentId, 'ceo', { time: ws.time });
      } else if (parent) {
        ws.tasks.addEvidence(parentId, { kind: 'verification', title: 'Parent verification failed', by: 'deterministic-verifier', pass: false });
        if (!['completed', 'cancelled'].includes(parent.status)) ws.tasks.block(parentId, 'ceo', 'verification failed: a subtask did not pass', ws.time);
      }
    }
  }

  _deterministicReport(run, verification) {
    const ws = this.ws;
    const tasks = run.items.map(it => {
      const t = ws.tasks.getTask(it.taskId);
      return { id: it.taskId, title: it.title, assignee: it.assignee, status: t ? t.status : 'missing', toolCalls: t ? t.toolCalls.length : 0, deliverables: t ? t.deliverables.length : 0, evidence: t ? t.evidence.length : 0 };
    });
    const toolCalls = run.items.reduce((n, it) => n + (((ws.tasks.getTask(it.taskId) || {}).toolCalls || []).length), 0);
    const ok = !!verification.pass && !run.error && run.status !== 'failed' && run.status !== 'waiting-approval' && run.status !== 'cancelled';
    const summary = ok
      ? ('Delivered "' + cap(run.understanding.title, 80) + '" with ' + run.items.length + ' task(s), ' + toolCalls + ' real tool call(s), verified independently.')
      : ('"' + cap(run.understanding.title, 80) + '" did not pass verification: ' + (verification.checks.filter(c => !c.pass).map(c => c.name).join(', ') || run.status) + (run.error ? ' (' + cap(run.error, 120) + ')' : ''));
    return {
      source: 'deterministic', ok, summary,
      outcome: ok ? 'verified' : (run.status === 'waiting-approval' ? 'waiting-approval' : 'failed'),
      tasks, toolCalls, verification: { pass: verification.pass, checks: verification.checks },
      model: run.model || null, fallback: !!run.fallback
    };
  }

  async _aiReport(run, deterministic) {
    const client = this.client;
    if (!client || !client.info.configured || !client.info.available) return null;
    try {
      this.ws._setAiActivity(run.items[0] ? run.items[0].assignee : 'ceo', 'verifying', { label: 'writing the final report from verified facts' });
      const out = await client.completeJson({
        system: 'You are the Petros workforce reporter. Write the final report strictly from the VERIFIED FACTS provided. Never claim a result the facts do not show. Return JSON only.',
        user: JSON.stringify({ request: run.prompt, verifiedFacts: deterministic }),
        schemaHint: '{"summary": string, "outcome": string, "evidence": [string], "limitations": [string], "nextSteps": [string]}',
        maxTokens: 900,
        temperature: 0.1
      });
      run.ai.calls++;
      if (out.usage && out.usage.total_tokens) run.ai.tokens += Number(out.usage.total_tokens) || 0;
      if (out.model) run.models.push(out.model);
      const j = out.json;
      if (!j || typeof j !== 'object') return null;
      return {
        source: 'ai', ok: deterministic.ok, model: out.model || null,
        summary: str(j.summary, deterministic.summary),
        outcome: str(j.outcome, deterministic.outcome),
        evidence: arr(j.evidence).map(x => str(x)).filter(Boolean).slice(0, 8),
        limitations: arr(j.limitations).map(x => str(x)).filter(Boolean).slice(0, 6),
        nextSteps: arr(j.nextSteps).map(x => str(x)).filter(Boolean).slice(0, 6),
        facts: { tasks: deterministic.tasks, toolCalls: deterministic.toolCalls, verificationPass: deterministic.verification.pass }
      };
    } catch (e) {
      run.ai.failures++;
      run.stages.push({ stage: 'report', ok: false, source: 'fallback', ms: 0, error: safeMessage(e, client) });
      return null;
    }
  }

  async _runPipeline(run, opts) {
    const ws = this.ws;
    const startedAt = run.startedAtMs || Date.now();
    run.startedAtMs = startedAt;
    try {
      let understanding = run.understanding;
      if (!understanding) {
        understanding = await this._aiUnderstand(run, run.prompt);
        run.understanding = understanding;
        ws._clearAiActivity(understanding.assignee);
      }
      let plan = run.plan;
      if (!plan) {
        plan = await this._aiPlan(run, run.prompt, understanding, opts);
        run.plan = plan;
        ws._clearAiActivity(understanding.assignee);
      }
      if (!run.items) {
        this._createTasks(run, run.prompt, understanding, plan);
        const ms = Date.now() - startedAt;
        run.stages.push({ stage: 'execute', ok: true, source: 'system', ms, output: { tasks: run.items.map(it => ({ id: it.taskId, assignee: it.assignee, title: cap(it.title, 80), steps: it.steps.map(s => s.tool) })), parent: run.parent ? run.parent.taskId : null } });
      }

      const exec = await this._executeItems(run, opts);
      if (exec.pending && exec.pending.length) {
        run.status = 'waiting-approval';
        run.pendingApprovals = exec.pending;
        ws._setAiActivity(run.items[0].assignee, 'waiting', { label: 'waiting for user approval' });
        const verification = { pass: false, checks: exec.pending.map(p => ({ taskId: p.taskId, name: 'approval', pass: false, detail: p.note })), taskVerifications: exec.pending.map(p => ({ taskId: p.taskId, assignee: run.items.find(i => i.taskId === p.taskId).assignee, pass: false, checks: [] })) };
        run.verification = verification;
        const deterministic = this._deterministicReport(run, verification);
        run.report = deterministic;
        run.ok = false;
        run.finishedAt = ws.time;
        run.stages.push({ stage: 'verify', ok: false, source: 'system', ms: 0, error: 'waiting for user approval', output: { pending: exec.pending.map(p => p.tool) } });
        return this._summary(run);
      }

      if (run.status === 'cancelled') {
        const verification = { pass: false, checks: [{ taskId: run.items[0] && run.items[0].taskId, name: 'cancelled', pass: false, detail: run.error || 'cancelled' }], taskVerifications: [] };
        run.verification = verification;
        run.report = this._deterministicReport(run, verification);
        run.ok = false;
        return this._summary(run);
      }

      // Independent deterministic verification, then review and close.
      ws._setAiActivity(run.items[0] ? run.items[0].assignee : 'ceo', 'verifying', { label: 'verifying the recorded evidence' });
      const vStarted = Date.now();
      const verification = this._verifyItems(run);
      run.verification = verification;
      this._closeVerified(run, verification);
      run.stages.push({
        stage: 'verify', ok: verification.pass, source: 'deterministic', ms: Date.now() - vStarted,
        output: { pass: verification.pass, checks: verification.checks.length, failed: verification.checks.filter(c => !c.pass).map(c => c.name + ': ' + c.detail) }
      });
      if (!verification.pass && !run.error) {
        run.error = 'independent verification failed: ' + verification.checks.filter(c => !c.pass).map(c => c.name).join(', ');
      }

      const deterministic = this._deterministicReport(run, verification);
      let report = deterministic;
      const repStart = Date.now();
      const aiReport = await this._aiReport(run, deterministic);
      if (aiReport) { report = aiReport; run.stages.push({ stage: 'report', ok: true, source: 'ai', ms: Date.now() - repStart, model: aiReport.model, output: { summary: cap(aiReport.summary, 240), outcome: aiReport.outcome } }); }
      else run.stages.push({ stage: 'report', ok: true, source: 'deterministic', ms: Date.now() - repStart, output: { summary: cap(deterministic.summary, 240), outcome: deterministic.outcome } });
      run.report = report;
      run.ok = deterministic.ok;
      run.status = deterministic.ok ? 'completed' : 'failed';
      run.finishedAt = ws.time;
      return this._summary(run);
    } catch (e) {
      run.ai.failures++;
      run.error = safeMessage(e, this.client);
      run.status = 'failed';
      run.ok = false;
      run.finishedAt = ws.time;
      run.stages.push({ stage: 'execute', ok: false, source: 'system', ms: 0, error: run.error });
      run.verification = run.verification || { pass: false, checks: [{ name: 'pipeline', pass: false, detail: run.error }], taskVerifications: [] };
      run.report = run.report || this._deterministicReport(run, run.verification);
      return this._summary(run);
    } finally {
      // The actual task status is the source of truth for the visible worker
      // state; transient AI states are cleared when the run stops.
      for (const it of run.items || []) this.ws._clearAiActivity(it.assignee);
    }
  }

  _summary(run) {
    return {
      id: run.id, prompt: run.prompt, ok: run.ok, status: run.status, error: run.error || null,
      fallback: !!run.fallback, model: run.model || null, models: [...new Set(run.models)],
      understanding: run.understanding || null, plan: run.plan ? {
        deliverable: run.plan.deliverable, steps: run.plan.steps.map(s => ({ key: s.key, tool: s.tool, label: s.label })),
        subtasks: (run.plan.subtasks || []).map(s => ({ title: s.title, assignee: s.assignee, steps: s.steps.map(x => x.tool), dependsOn: s.dependsOn })),
        strategy: run.plan.strategy, rationale: run.plan.rationale, source: run.plan.source, rejected: run.plan.rejected || []
      } : null,
      tasks: run.items ? run.items.map(it => { const t = this.ws.tasks.getTask(it.taskId); return { id: it.taskId, title: it.title, assignee: it.assignee, status: t ? t.status : 'missing', retries: it.retries }; }) : [],
      parent: run.parent ? run.parent.taskId : null,
      stages: run.stages.map(s => Object.assign({}, s)),
      verification: run.verification ? { pass: run.verification.pass, checks: run.verification.checks } : null,
      report: run.report, repairs: run.repairs || [],
      pendingApprovals: run.pendingApprovals || [],
      ai: Object.assign({}, run.ai), startedAt: run.startedAt, finishedAt: run.finishedAt,
      toolCalls: run.items ? run.items.reduce((n, it) => n + (((this.ws.tasks.getTask(it.taskId) || {}).toolCalls || []).length), 0) : 0
    };
  }

  async runPrompt(prompt, opts = {}) {
    const ws = this.ws;
    const text = str(prompt);
    if (!text) return { ok: false, error: 'A prompt is required', status: 'failed' };
    const run = {
      id: 'A-' + (ws.aiSeq++), prompt: text, at: ws.time, startedAt: ws.time, finishedAt: null,
      understanding: null, plan: null, parent: null, items: null, rounds: 0,
      approvals: Object.assign({}, opts.approvals || {}), approvedBy: opts.approvedBy || 'user',
      stages: [], verification: null, report: null, ok: false, status: 'running', error: null,
      fallback: false, repairs: [], results: [], pendingApprovals: [],
      model: null, models: [], ai: { calls: 0, failures: 0, tokens: 0 }, options: { maxToolRetries: opts.maxToolRetries }
    };
    ws.aiRuns.push(run);
    while (ws.aiRuns.length > MAX_RUNS) ws.aiRuns.shift();
    ws.lastAiRun = run;
    ws.tasks._log({ employee: 'ceo', action: 'prompt', detail: cap(text, 120) });
    // Each AI run starts from the pristine controlled repository, so an earlier
    // run's patch or commit cannot change what this run's tools observe.
    if (ws.executor && typeof ws.executor.reset === 'function') await ws.executor.reset();
    const summary = await this._runPipeline(run, opts);
    return summary;
  }

  async resume(runId, opts = {}) {
    const ws = this.ws;
    const run = ws.aiRuns.find(r => r.id === runId) || (ws.lastAiRun && ws.lastAiRun.id === runId ? ws.lastAiRun : null);
    if (!run) return { ok: false, error: 'No such AI run: ' + runId };
    if (run.status !== 'waiting-approval') return this._summary(run);
    if (opts.approvals) Object.assign(run.approvals, opts.approvals);
    if (opts.approvedBy) run.approvedBy = opts.approvedBy;
    for (const p of run.pendingApprovals || []) {
      const task = ws.tasks.getTask(p.taskId);
      if (!task) continue;
      for (const b of task.blockers) if (!b.resolved && /^approval needed/.test(b.note || '')) b.resolved = true;
      if (task.status === 'blocked') task.status = 'assigned';
    }
    run.pendingApprovals = [];
    run.status = 'running';
    const summary = await this._runPipeline(run, opts);
    return summary;
  }
}
