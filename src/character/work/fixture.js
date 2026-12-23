/* =========================================================
   CONTROLLED TEST REPOSITORY — isolated execution

   The real tools an employee uses need something real to act on. This is the
   controlled repository the Mission 06 workflow works in: a tiny CommonJS
   pricing library with a genuine rounding defect, and its test suite. Both are
   executed for real inside an isolated Web Worker built from a Blob, so the
   test results, the patch and the diff are produced by actual execution —
   never typed in as a mock response.

   The Worker is terminated on cancel, every request has a timeout and an id,
   and the whole repository lives inside the worker: the page never evaluates
   fixture code in its own realm. If a Worker cannot be created the executor
   falls back to a same-thread sandbox and says so (`isolated: false`).
   ========================================================= */

export const FIXTURE = {
  'package.json': JSON.stringify({ name: 'petros-pricing', version: '1.4.0', private: true, scripts: { test: 'node test/run.js' } }, null, 2) + '\n',
  'README.md': [
    '# petros-pricing',
    '',
    'Invoice arithmetic for the quoting service.',
    '',
    '- `roundMoney(v)` rounds to whole cents.',
    '- `applyDiscount(amount, percent)` returns the discounted amount, rounded to cents.',
    '- `invoiceTotal(items, taxPercent)` totals invoice lines after line discounts, then adds tax.',
    '',
    'Run the tests with `node test/run.js`.'
  ].join('\n') + '\n',
  'src/pricing.js': [
    '// Petros pricing — invoice arithmetic used by the quoting service.',
    "const CENTS = 100;",
    '',
    'function roundMoney(v) { return Math.round(v * CENTS) / CENTS; }',
    '',
    'function applyDiscount(amount, percent) {',
    "  if (!Number.isFinite(amount)) throw new TypeError('amount must be a number');",
    "  if (!Number.isFinite(percent) || percent < 0 || percent > 100) throw new RangeError('discount percent out of range');",
    '  const discount = Math.round(amount * percent / 100);',
    '  return roundMoney(amount - discount);',
    '}',
    '',
    'function invoiceTotal(items, taxPercent = 0) {',
    "  if (!Array.isArray(items)) throw new TypeError('items must be an array');",
    '  let subtotal = 0;',
    '  for (const item of items) {',
    '    subtotal += applyDiscount(item.price * item.qty, item.discount || 0);',
    '  }',
    '  const tax = subtotal * taxPercent / 100;',
    '  return roundMoney(subtotal + tax);',
    '}',
    '',
    'module.exports = { roundMoney, applyDiscount, invoiceTotal };'
  ].join('\n') + '\n',
  'test/pricing.test.js': [
    '// The pricing test suite. Each case throws with the actual value on failure.',
    'module.exports = {',
    '  run(t, lib) {',
    "    t('applyDiscount rounds the discounted price to cents', () => {",
    '      const got = lib.applyDiscount(2.5, 15);',
    "      if (got !== 2.13) throw new Error('applyDiscount(2.5, 15): expected 2.13, got ' + got);",
    '    });',
    "    t('applyDiscount keeps whole-cent amounts exact', () => {",
    '      const got = lib.applyDiscount(19.99, 15);',
    "      if (got !== 16.99) throw new Error('applyDiscount(19.99, 15): expected 16.99, got ' + got);",
    '    });',
    "    t('applyDiscount rejects a percent outside 0..100', () => {",
    "      let threw = false; try { lib.applyDiscount(10, 150); } catch (e) { threw = e instanceof RangeError; }",
    "      if (!threw) throw new Error('applyDiscount(10, 150) did not throw RangeError');",
    '    });',
    "    t('invoiceTotal applies a line discount before tax', () => {",
    '      const got = lib.invoiceTotal([{ price: 2.5, qty: 1, discount: 15 }], 0);',
    "      if (got !== 2.13) throw new Error('invoiceTotal discounted line: expected 2.13, got ' + got);",
    '    });',
    "    t('invoiceTotal adds tax after line discounts', () => {",
    '      const got = lib.invoiceTotal([{ price: 10, qty: 2, discount: 0 }], 8.25);',
    "      if (got !== 21.65) throw new Error('invoiceTotal with tax: expected 21.65, got ' + got);",
    '    });',
    "    t('roundMoney rounds half a cent up', () => {",
    '      const got = lib.roundMoney(0.005);',
    "      if (got !== 0.01) throw new Error('roundMoney(0.005): expected 0.01, got ' + got);",
    '    });',
    '  }',
    '};'
  ].join('\n') + '\n'
};

const WORKER_SOURCE = `
'use strict';
// The controlled repository lives only inside this worker realm.
const FILES = __FILES__;
let repo = {};
let commits = [];
function reset() { repo = Object.assign({}, FILES); commits = []; }
function load(path) {
  if (!(path in repo)) throw new Error('No such file: ' + path);
  const module = { exports: {} };
  const fn = new Function('module', 'exports', repo[path]);
  fn(module, module.exports);
  return module.exports;
}
function hash(text) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return ('00000000' + h.toString(16)).slice(-8);
}
function patch(req) {
  const before = repo[req.path];
  if (before === undefined) throw new Error('No such file: ' + req.path);
  if (!before.includes(req.find)) throw new Error('Patch context not found in ' + req.path);
  const after = before.replace(req.find, req.replace);
  if (after === before) throw new Error('Patch made no change to ' + req.path);
  repo[req.path] = after;
  const a = before.split('\\n'), b = after.split('\\n');
  // A real unified diff: one hunk covering the differing lines (prefix/suffix trimmed).
  let pre = 0; while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0; while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const ctx = 2;
  const from = Math.max(0, pre - ctx), toA = Math.min(a.length, a.length - suf + ctx), toB = Math.min(b.length, b.length - suf + ctx);
  const removed = a.slice(from, toA), added = b.slice(from, toB);
  const beforeLines = Math.max(1, toA - from), afterLines = Math.max(0, toB - from);
  const unified = ['--- a/' + req.path, '+++ b/' + req.path, '@@ -' + (from + 1) + ',' + beforeLines + ' +' + (from + 1) + ',' + afterLines + ' @@']
    .concat(removed.map(l => '-' + l)).concat(added.map(l => '+' + l)).join('\\n');
  return {
    path: req.path, before, after, unified,
    removed: removed.length, added: added.length,
    beforeHash: hash(before), afterHash: hash(after)
  };
}
function runTests() {
  const lib = load('src/pricing.js');
  const mod = load('test/pricing.test.js');
  const results = [];
  const t = (name, fn) => {
    const started = Date.now();
    try { fn(); results.push({ name, pass: true, ms: Date.now() - started }); }
    catch (e) { results.push({ name, pass: false, error: String(e && e.message ? e.message : e), ms: Date.now() - started }); }
  };
  try { mod.run(t, lib); } catch (e) { results.push({ name: 'suite', pass: false, error: String(e && e.message ? e.message : e) }); }
  const failed = results.filter(r => !r.pass);
  return {
    total: results.length, passed: results.length - failed.length, failed: failed.length,
    pass: failed.length === 0, results, suite: hash(repo['src/pricing.js'] + repo['test/pricing.test.js'])
  };
}
function gitCommit(req) {
  const files = Object.keys(repo).sort().map(p => ({ path: p, hash: hash(repo[p]) }));
  const tree = hash(files.map(f => f.path + ':' + f.hash).join('\\n'));
  const parent = commits.length ? commits[commits.length - 1].hash : null;
  const message = String(req.message || 'change');
  const commit = {
    hash: hash(tree + '|' + (parent || '') + '|' + message + '|' + commits.length),
    message, parent, files, at: req.time || 0
  };
  commits.push(commit);
  return { commit, count: commits.length };
}
self.onmessage = (ev) => {
  const msg = ev.data || {};
  try {
    let result;
    if (msg.op === 'reset') { reset(); result = { files: Object.keys(repo).sort() }; }
    else if (msg.op === 'list') result = Object.keys(repo).sort();
    else if (msg.op === 'read') result = repo[msg.path];
    else if (msg.op === 'patch') result = patch(msg);
    else if (msg.op === 'test') result = runTests();
    else if (msg.op === 'gitCommit') result = gitCommit(msg);
    else throw new Error('Unknown op: ' + msg.op);
    self.postMessage({ id: msg.id, ok: true, result });
  } catch (e) {
    self.postMessage({ id: msg.id, ok: false, error: String(e && e.message ? e.message : e) });
  }
};
`;

function workerUrl() {
  const src = WORKER_SOURCE.replace('__FILES__', JSON.stringify(FIXTURE));
  return URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
}

/* Same-thread fallback sandbox, used only when a Worker cannot be created:
   fixture code is still executed by `new Function`, never by the page's own
   lexical scope. */
class LocalSandbox {
  constructor() {
    this.repo = Object.assign({}, FIXTURE);
    this.commits = [];
    this.isolated = false;
  }
  _load(path) {
    if (!(path in this.repo)) throw new Error('No such file: ' + path);
    const module = { exports: {} };
    const fn = new Function('module', 'exports', this.repo[path]);
    fn(module, module.exports);
    return module.exports;
  }
  _hash(text) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return ('00000000' + h.toString(16)).slice(-8);
  }
  reset() { this.repo = Object.assign({}, FIXTURE); this.commits = []; return { files: Object.keys(this.repo).sort() }; }
  list() { return Object.keys(this.repo).sort(); }
  read(path) { return this.repo[path]; }
  patch(req) {
    const before = this.repo[req.path];
    if (before === undefined) throw new Error('No such file: ' + req.path);
    if (!before.includes(req.find)) throw new Error('Patch context not found in ' + req.path);
    const after = before.replace(req.find, req.replace);
    if (after === before) throw new Error('Patch made no change to ' + req.path);
    this.repo[req.path] = after;
    const a = before.split('\n'), b = after.split('\n');
    let pre = 0; while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
    let suf = 0; while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
    const ctx = 2;
    const from = Math.max(0, pre - ctx), toA = Math.min(a.length, a.length - suf + ctx), toB = Math.min(b.length, b.length - suf + ctx);
    const removed = a.slice(from, toA), added = b.slice(from, toB);
    const unified = ['--- a/' + req.path, '+++ b/' + req.path, '@@ -' + (from + 1) + ',1 +' + (from + 1) + ',1 @@']
      .concat(removed.map(l => '-' + l)).concat(added.map(l => '+' + l)).join('\n');
    return { path: req.path, before, after, unified, removed: removed.length, added: added.length, beforeHash: this._hash(before), afterHash: this._hash(after) };
  }
  test() {
    const lib = this._load('src/pricing.js');
    const mod = this._load('test/pricing.test.js');
    const results = [];
    const t = (name, fn) => {
      const started = Date.now();
      try { fn(); results.push({ name, pass: true, ms: Date.now() - started }); }
      catch (e) { results.push({ name, pass: false, error: String(e && e.message ? e.message : e), ms: Date.now() - started }); }
    };
    try { mod.run(t, lib); } catch (e) { results.push({ name: 'suite', pass: false, error: String(e && e.message ? e.message : e) }); }
    const failed = results.filter(r => !r.pass);
    return { total: results.length, passed: results.length - failed.length, failed: failed.length, pass: failed.length === 0, results, suite: this._hash(this.repo['src/pricing.js'] + this.repo['test/pricing.test.js']) };
  }
  gitCommit(req) {
    const files = Object.keys(this.repo).sort().map(p => ({ path: p, hash: this._hash(this.repo[p]) }));
    const tree = this._hash(files.map(f => f.path + ':' + f.hash).join('\n'));
    const parent = this.commits.length ? this.commits[this.commits.length - 1].hash : null;
    const message = String(req.message || 'change');
    const commit = { hash: this._hash(tree + '|' + (parent || '') + '|' + message + '|' + this.commits.length), message, parent, files, at: req.time || 0 };
    this.commits.push(commit);
    return { commit, count: this.commits.length };
  }
}

/* One isolated executor per execution: spawns a Worker from a Blob, sends one
   request with an id and a timeout, and terminates the Worker when cancelled or
   when the timeout elapses. */
export class IsolatedExecutor {
  constructor() {
    this.worker = null;
    this.url = null;
    this.isolated = true;
    this.seq = 1;
    this.primed = false;
  }
  _spawn() {
    if (this.worker) return;
    try {
      if (typeof Worker === 'undefined' || typeof Blob === 'undefined') throw new Error('Worker unavailable');
      this.url = workerUrl();
      this.worker = new Worker(this.url);
    } catch (e) {
      this.worker = null;
      this.url = null;
      this.sandbox = this.sandbox || new LocalSandbox();
      this.isolated = false;
    }
  }
  _send(op, payload = {}, timeoutMs = 4000, signal) {
    const id = this.seq++;
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (fn, value) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (this.worker) this.worker.removeEventListener('message', onMsg);
        if (signal && signal.removeEventListener) signal.removeEventListener('abort', onAbort);
        fn(value);
      };
      const onMsg = (ev) => {
        const m = ev.data || {};
        if (m.id !== id) return;
        if (m.ok) finish(resolve, { ok: true, result: m.result, isolated: this.isolated });
        else finish(reject, new Error(m.error || 'tool execution failed'));
      };
      const onAbort = () => finish(reject, Object.assign(new Error('execution cancelled'), { code: 'cancelled' }));
      const timer = setTimeout(() => finish(reject, Object.assign(new Error('execution timed out'), { code: 'timeout' })), timeoutMs);
      if (signal) {
        if (signal.aborted) { onAbort(); return; }
        if (signal.addEventListener) signal.addEventListener('abort', onAbort, { once: true });
      }
      if (this.worker) {
        this.worker.addEventListener('message', onMsg);
        this.worker.postMessage(Object.assign({ id, op }, payload));
        if (op === 'reset') op = 'reset';
      } else {
        try {
          this._spawn();
          if (this.worker) {
            this.worker.addEventListener('message', onMsg);
            this.worker.postMessage(Object.assign({ id, op }, payload));
          } else {
            const s = this.sandbox;
            let result;
            if (op === 'reset') result = s.reset();
            else if (op === 'list') result = s.list();
            else if (op === 'read') result = s.read(payload.path);
            else if (op === 'patch') result = s.patch(payload);
            else if (op === 'test') result = s.test();
            else if (op === 'gitCommit') result = s.gitCommit(payload);
            else throw new Error('Unknown op: ' + op);
            finish(resolve, { ok: true, result, isolated: false });
          }
        } catch (e) { finish(reject, e); }
      }
    });
  }
  reset(timeoutMs = 4000) { return this._send('reset', {}, timeoutMs).then(r => { this.primed = true; return r.result; }); }
  list(timeoutMs = 4000) { return this._send('list', {}, timeoutMs).then(r => ({ files: r.result, isolated: r.isolated })); }
  read(path, timeoutMs = 4000) { return this._send('read', { path }, timeoutMs).then(r => ({ text: r.result, isolated: r.isolated })); }
  patch(req, timeoutMs = 4000, signal) { return this._send('patch', req, timeoutMs, signal); }
  test(timeoutMs = 6000, signal) { return this._send('test', {}, timeoutMs, signal); }
  gitCommit(message, time = 0, timeoutMs = 4000) { return this._send('gitCommit', { message, time }, timeoutMs); }
  dispose() {
    if (this.worker) { try { this.worker.terminate(); } catch (e) { /* noop */ } }
    if (this.url) { try { URL.revokeObjectURL(this.url); } catch (e) { /* noop */ } }
    this.worker = null; this.url = null;
  }
}
