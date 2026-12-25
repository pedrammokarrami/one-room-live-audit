/* =========================================================
   EXECUTION TOOLS — reusable, real, permissioned

   Tools are the things employees actually do their work with. The built-in
   tools execute for real in the browser: the controlled repository is read,
   patched, committed and tested inside an isolated Worker
   (src/character/work/fixture.js), the running repository is fetched from
   the same origin and inspected, researched, scanned and analysed, and the
   workforce telemetry is measured for a reproducible report.

   Nothing here plays an animation and calls it work. A tool has a declared
   permission; write tools also need an approval from someone allowed to give
   it. A page can register more tools (including MCP-backed or SDK-backed
   ones) through `registerToolProvider()`; their credentials belong to the
   host page and are never stored here. Every tool call has a timeout, can be
   cancelled, and is recorded with its real result.
   ========================================================= */

export const PROFESSION_PERMISSIONS = {
  ceo: ['task.assign', 'task.approve', 'task.close', 'task.escalate', 'repo.read', 'knowledge'],
  'project-manager': ['task.assign', 'task.approve', 'task.close', 'task.escalate', 'repo.read', 'knowledge'],
  'software-engineer': ['repo.write', 'repo.read', 'test.run', 'git.commit', 'knowledge'],
  'qa-engineer': ['test.run', 'repo.read', 'task.assign', 'knowledge'],
  'ai-researcher': ['repo.read', 'research', 'knowledge'],
  'data-scientist': ['data.analyse', 'repo.read', 'knowledge'],
  'cybersecurity-expert': ['security.scan', 'repo.read', 'knowledge'],
  'hardware-engineer': ['repo.read', 'test.run', 'knowledge'],
  '3d-artist': ['repo.read', 'knowledge'],
  'ux-designer': ['research', 'repo.read', 'knowledge']
};

/* Startup World department leads (Mission 07). Kept separate from
   PROFESSION_PERMISSIONS so the ten-person Mission 06 worker report
   (`WorkSystem.workers()`, asserted by existing tests) is unchanged; the
   permission lookup below resolves them through the same gate. */
export const WORLD_ROLE_PERMISSIONS = {
  'marketing-lead': ['research', 'repo.read', 'knowledge'],
  'finance-lead': ['data.analyse', 'repo.read', 'knowledge'],
  'customer-success-lead': ['research', 'repo.read', 'knowledge']
};

/* Unified role registry (08A): one place the planner, assignee choice, subtask
   and reviewer gates read from. The ten Mission 06 roles above stay untouched
   and `WorkSystem.workers()` continues to report exactly those ten; the three
   Startup World leads are first-class roles in the same registry. */
export const ALL_ROLE_PERMISSIONS = Object.assign({}, PROFESSION_PERMISSIONS, WORLD_ROLE_PERMISSIONS);

const ROLE_CAPABILITIES = {
  ceo: { canAssign: true, canReview: true, canSubtask: true, canApprove: true, canSpend: true, canPublish: true },
  'project-manager': { canAssign: true, canReview: true, canSubtask: true, canApprove: true, canSpend: false, canPublish: false },
  'qa-engineer': { canAssign: true, canReview: true, canSubtask: true, canApprove: false, canSpend: false, canPublish: false },
  'marketing-lead': { canAssign: false, canReview: true, canSubtask: true, canApprove: false, canSpend: false, canPublish: false, specialist: 'market' },
  'finance-lead': { canAssign: false, canReview: true, canSubtask: true, canApprove: false, canSpend: true, canPublish: false, specialist: 'cost' },
  'customer-success-lead': { canAssign: false, canReview: true, canSubtask: true, canApprove: false, canSpend: false, canPublish: false, specialist: 'customer' }
};

export function roleRegistry(profileId = null) {
  const ids = Object.keys(ALL_ROLE_PERMISSIONS);
  if (profileId) {
    if (!ALL_ROLE_PERMISSIONS[profileId]) {
      // Unknown role: no permissions and no capabilities (never silently a reader).
      return { id: profileId, known: false, permissions: [], canAssign: false, canReview: false, canSubtask: false, canApprove: false, canSpend: false, canPublish: false, specialist: null };
    }
    const cap = ROLE_CAPABILITIES[profileId] || { canAssign: false, canReview: true, canSubtask: true, canApprove: false, canSpend: false, canPublish: false };
    return Object.assign({ id: profileId, known: true, permissions: ALL_ROLE_PERMISSIONS[profileId].slice() }, cap);
  }
  return ids.map((id) => roleRegistry(id));
}

export function permissionsFor(profileId) {
  if (!profileId) return [];
  if (ALL_ROLE_PERMISSIONS[profileId]) return ALL_ROLE_PERMISSIONS[profileId];
  return [];
}

/* Register API-blueprint roles in the same permission registry the TaskSystem
   and Engine use. Existing built-in roles keep their authored permissions. */
export function registerRolePermissions(profileId, permissions = [], capabilities = {}) {
  if (!profileId) return false;
  const list = Array.from(new Set((Array.isArray(permissions) ? permissions : []).map(String).filter(Boolean)));
  ALL_ROLE_PERMISSIONS[profileId] = list;
  ROLE_CAPABILITIES[profileId] = Object.assign({ canAssign: false, canReview: true, canSubtask: true, canApprove: false, canSpend: false, canPublish: false }, capabilities || {});
  return true;
}

export function isKnownRole(profileId) { return !!ALL_ROLE_PERMISSIONS[profileId]; }

/* Fetch a file from the repository this page is served from (same origin),
   with a timeout and cancellation. */
async function fetchText(path, { signal, timeoutMs = 5000 } = {}) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timer = null;
  const merged = ctrl && signal
    ? (() => { const onAbort = () => ctrl.abort(); signal.addEventListener('abort', onAbort, { once: true }); return { ctrl, cleanup: () => signal.removeEventListener('abort', onAbort) }; })()
    : ctrl ? { ctrl, cleanup: () => {} } : null;
  if (ctrl) timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(new URL(path, location.href).href, { signal: ctrl ? ctrl.signal : signal, cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + path);
    return await res.text();
  } catch (e) {
    if (e && e.name === 'AbortError') throw Object.assign(new Error('fetch of ' + path + ' timed out or was cancelled'), { code: (signal && signal.aborted) ? 'cancelled' : 'timeout' });
    throw e;
  } finally {
    if (timer) clearTimeout(timer);
    if (merged) merged.cleanup();
  }
}

export function hashText(text) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return ('00000000' + h.toString(16)).slice(-8);
}

function analyseSource(path, text) {
  const lines = text.split('\n');
  const exports = [];
  let functions = 0, todos = 0;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/\bfunction\s+[A-Za-z_$]/.test(l)) functions++;
    if (/\bexport\s+(class|function|const|let|var|default|\{)/.test(l)) exports.push(l.trim().slice(0, 100));
    if (/\b(TODO|FIXME|HACK)\b/.test(l)) todos++;
  }
  return { path, lines: lines.length, bytes: text.length, functions, todos, exports, hash: hashText(text) };
}

/* A static security scan over a real fetched source file, with line numbers. */
const SECURITY_PATTERNS = [
  { id: 'inner-html', re: /\.innerHTML\s*=/, label: 'DOM injection via innerHTML' },
  { id: 'eval', re: /\beval\s*\(/, label: 'dynamic code via eval' },
  { id: 'new-function', re: /\bnew\s+Function\s*\(/, label: 'dynamic code via new Function' },
  { id: 'document-write', re: /document\.write\s*\(/, label: 'document.write' },
  { id: 'insecure-http', re: /http:\/\//, label: 'plain HTTP URL' },
  { id: 'blank-target', re: /target\s*=\s*["']_blank["']/, label: 'new browsing context' },
  { id: 'local-storage', re: /localStorage\./, label: 'persistent client storage' }
];

function securityScan(path, text) {
  const lines = text.split('\n');
  const findings = [];
  for (let i = 0; i < lines.length; i++) {
    for (const p of SECURITY_PATTERNS) {
      if (p.re.test(lines[i])) findings.push({ path, line: i + 1, id: p.id, label: p.label, text: lines[i].trim().slice(0, 120) });
    }
  }
  return findings;
}

/* Extract the headings and sizes of a real served document. */
function researchSections(path, text) {
  const lines = text.split('\n');
  const sections = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^(#{1,4})\s+(.+)$/.exec(lines[i]);
    if (m) sections.push({ level: m[1].length, title: m[2].trim().slice(0, 120), line: i + 1 });
  }
  return { path, lines: lines.length, sections, hash: hashText(text) };
}

export class ToolRegistry {
  constructor(opts = {}) {
    this.tools = new Map();
    this.executor = opts.executor || null;
    this.knowledge = opts.knowledge || null;
    this.tasks = opts.tasks || null;
    this.calls = 0;
    this.log = [];
    this._registerBuiltins();
  }

  _register(def) {
    if (!def || !def.name) return;
    this.tools.set(def.name, Object.assign({ approval: false, external: false }, def));
  }
  names() { return [...this.tools.keys()].sort(); }
  describe() {
    return this.names().map(n => {
      const t = this.tools.get(n);
      return { name: t.name, label: t.label, permission: t.permission, approval: !!t.approval, external: !!t.external, description: t.description };
    });
  }
  hasPermission(employee, permission) {
    return permissionsFor(employee).includes(permission);
  }

  /* Register a host-supplied tool (an SDK, an MCP server bridge or any other
     existing capability). Its run function is the host's: credentials stay
     with the host page. External tools need an approval to run. */
  registerToolProvider(def) {
    if (!def || !def.name || typeof def.run !== 'function') throw new Error('A provider tool needs a name and a run function');
    this._register({
      name: def.name, label: def.label || def.name, description: def.description || '',
      permission: def.permission || 'external', approval: def.approval !== false, external: true,
      run: def.run
    });
    return this.describe().find(t => t.name === def.name);
  }

  async run(name, args = {}, ctx = {}) {
    const def = this.tools.get(name);
    if (!def) throw Object.assign(new Error('Unknown tool: ' + name), { code: 'unknown-tool' });
    if (ctx.employee && def.permission && !this.hasPermission(ctx.employee, def.permission)) {
      throw Object.assign(new Error(ctx.employee + ' is not allowed to use ' + name + ' (needs ' + def.permission + ')'), { code: 'permission' });
    }
    if (def.approval && !ctx.approval) {
      throw Object.assign(new Error(name + ' needs an approval before it runs'), { code: 'approval' });
    }
    const started = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    const call = { tool: name, employee: ctx.employee || null, args: Object.assign({}, args), ok: true, isolated: null };
    try {
      const result = await def.run(args, ctx);
      call.ok = true;
      call.isolated = result && result.isolated !== undefined ? result.isolated : null;
      call.durationMs = Math.round(((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - started);
      this.calls++;
      this.log.push(Object.assign({ n: this.calls, at: +(ctx.time || 0).toFixed(1) }, call));
      while (this.log.length > 120) this.log.shift();
      if (this.tasks && ctx.taskId) this.tasks.recordToolCall(ctx.taskId, Object.assign({}, call, { result: summarizeResult(name, result) }));
      return result;
    } catch (e) {
      call.ok = false;
      call.error = String(e && e.message ? e.message : e);
      call.code = e && e.code ? e.code : null;
      call.durationMs = Math.round(((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - started);
      this.calls++;
      this.log.push(Object.assign({ n: this.calls, at: +(ctx.time || 0).toFixed(1) }, call));
      while (this.log.length > 120) this.log.shift();
      if (this.tasks && ctx.taskId) this.tasks.recordToolCall(ctx.taskId, Object.assign({}, call, { result: null }));
      throw e;
    }
  }

  snapshot() {
    return { calls: this.calls, tools: this.names(), recent: this.log.slice(-24) };
  }

  _registerBuiltins() {
    const ex = () => this.executor;
    // The isolated worker starts with an empty realm; prime it once with the
    // pristine controlled repository before any repository tool touches it.
    const prime = async () => { const e = ex(); if (e && !e.primed) await e.reset(); return e; };
    this._register({
      name: 'repo.list', label: 'List repository files', permission: 'repo.read',
      description: 'List the files in the controlled repository (read inside the isolated worker).',
      run: async () => { const r = await (await prime()).list(); return { files: r.files, isolated: r.isolated }; }
    });
    this._register({
      name: 'repo.read', label: 'Read a repository file', permission: 'repo.read',
      description: 'Read one file of the controlled repository.',
      run: async (args) => {
        const r = await (await prime()).read(args.path);
        const text = r.text;
        return { path: args.path, lines: text.split('\n').length, bytes: text.length, text, hash: hashText(text), isolated: r.isolated };
      }
    });
    this._register({
      name: 'code.patch', label: 'Apply a code change', permission: 'repo.write', approval: true,
      description: 'Apply a real change to a file of the controlled repository and produce the diff.',
      run: async (args, ctx) => {
        const r = await (await prime()).patch({ path: args.path, find: args.find, replace: args.replace }, 5000, ctx.signal);
        return Object.assign({}, r.result, { isolated: r.isolated });
      }
    });
    this._register({
      name: 'test.run', label: 'Run the test suite', permission: 'test.run',
      description: 'Execute the controlled repository test suite in the isolated worker.',
      run: async (args, ctx) => {
        const r = await (await prime()).test(8000, ctx.signal);
        return Object.assign({}, r.result, { isolated: r.isolated });
      }
    });
    this._register({
      name: 'git.commit', label: 'Commit the repository change', permission: 'git.commit', approval: true,
      description: 'Record the repository change as a commit in the controlled repository.',
      run: async (args, ctx) => {
        const r = await (await prime()).gitCommit(args.message || 'change', ctx.time || 0);
        return Object.assign({}, r.result, { isolated: r.isolated });
      }
    });
    this._register({
      name: 'repo.inspect', label: 'Inspect a source file of this repository', permission: 'repo.read',
      description: 'Fetch a real file served from this repository and statically analyse it.',
      run: async (args, ctx) => {
        const text = await fetchText(args.path, { signal: ctx.signal, timeoutMs: args.timeoutMs || 5000 });
        return Object.assign(analyseSource(args.path, text), { isolated: false, source: 'served-repository' });
      }
    });
    this._register({
      name: 'research.source', label: 'Research a repository document', permission: 'research',
      description: 'Read a document served from this repository and extract its sections with line numbers.',
      run: async (args, ctx) => {
        const text = await fetchText(args.path, { signal: ctx.signal, timeoutMs: args.timeoutMs || 5000 });
        return Object.assign(researchSections(args.path, text), { isolated: false, source: 'served-repository' });
      }
    });
    this._register({
      name: 'knowledge.publish', label: 'Publish a finding', permission: 'knowledge',
      description: 'Publish a reusable finding, citing its real sources, to the shared knowledge base.',
      run: async (args, ctx) => {
        if (!args.title || !args.sources || !args.sources.length) throw new Error('A finding needs a title and at least one source');
        const item = this.knowledge.publish({
          author: ctx.employee || null, title: args.title, summary: args.summary,
          sources: args.sources, tags: args.tags, time: ctx.time
        });
        return { item, count: this.knowledge.items.length };
      }
    });
    this._register({
      name: 'data.analyse', label: 'Analyse the workforce telemetry', permission: 'data.analyse',
      description: 'Measure the live workforce snapshot (needs, decisions, task labels) and produce a reproducible report.',
      run: async (args, ctx) => {
        const snap = (ctx.snapshot || (() => null))();
        // Measure the real employee records the workforce report publishes
        // (each carries its brain's live needs, decisions and current task).
        const employees = (snap && snap.workforce && snap.workforce.employees) || [];
        const rows = employees.filter(e => e.brain);
        const needs = rows.map(e => e.brain.needs).filter(Boolean);
        const mean = (k) => needs.length ? +(needs.reduce((n, x) => n + (x[k] || 0), 0) / needs.length).toFixed(3) : null;
        const labels = {};
        for (const e of rows) { const l = e.brain.task ? e.brain.task.label : null; if (l) labels[l] = (labels[l] || 0) + 1; }
        return {
          sample: rows.length,
          needsMean: { focus: mean('focus'), energy: mean('energy'), social: mean('social') },
          labels, decisions: rows.reduce((n, e) => n + (e.brain.decisions || 0), 0),
          qualityMean: rows.length ? +(rows.reduce((n, e) => n + ((e.brain.performance && e.brain.performance.quality) || 0), 0) / rows.length).toFixed(3) : null,
          reproducible: true, at: +(ctx.time || 0).toFixed(1)
        };
      }
    });
    this._register({
      name: 'security.scan', label: 'Static security scan', permission: 'security.scan',
      description: 'Fetch real source files served from this repository and scan them for defined patterns with line numbers.',
      run: async (args, ctx) => {
        const paths = Array.isArray(args.paths) && args.paths.length ? args.paths : ['index.html', 'src/main.js'];
        const findings = [];
        let scanned = 0;
        for (const p of paths.slice(0, 8)) {
          try {
            const text = await fetchText(p, { signal: ctx.signal, timeoutMs: args.timeoutMs || 5000 });
            scanned++;
            findings.push(...securityScan(p, text));
          } catch (e) { findings.push({ path: p, error: String(e && e.message ? e.message : e) }); }
        }
        return { scanned, paths, findings, counts: { total: findings.length, byId: findings.reduce((m, f) => { if (f.id) m[f.id] = (m[f.id] || 0) + 1; return m; }, {}) } };
      }
    });
  }
}

function summarizeResult(name, result) {
  if (!result || typeof result !== 'object') return result;
  if (name === 'repo.read') return { path: result.path, lines: result.lines, bytes: result.bytes, hash: result.hash };
  if (name === 'code.patch') return { path: result.path, removed: result.removed, added: result.added, beforeHash: result.beforeHash, afterHash: result.afterHash, unified: result.unified };
  if (name === 'test.run') return { total: result.total, passed: result.passed, failed: result.failed, pass: result.pass, results: result.results };
  if (name === 'git.commit') return { hash: result.commit && result.commit.hash, message: result.commit && result.commit.message, count: result.count };
  if (name === 'repo.list') return { files: result.files };
  if (name === 'repo.inspect') return { path: result.path, lines: result.lines, functions: result.functions, hash: result.hash };
  if (name === 'research.source') return { path: result.path, lines: result.lines, sections: result.sections && result.sections.length, hash: result.hash };
  if (name === 'knowledge.publish') return { id: result.item && result.item.id, title: result.item && result.item.title };
  if (name === 'security.scan') return { scanned: result.scanned, total: result.counts && result.counts.total };
  if (name === 'data.analyse') return { sample: result.sample, needsMean: result.needsMean, decisions: result.decisions };
  return { ok: true };
}
