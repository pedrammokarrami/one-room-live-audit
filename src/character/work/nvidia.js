/* =========================================================
   NVIDIA CLIENT — the page's provider-independent bridge to the Nvidia proxy

   The page never holds an API key. It talks to the same-origin endpoints
   `/api/ai/health`, `/api/ai/models` and `/api/ai/chat` served by the host
   (tools/serve.mjs), which reads `NVIDIA_API_KEY` from its environment and
   forwards to NVIDIA's OpenAI-compatible API.

   A host that has no environment configuration may inject a key for the
   session with `connect({ apiKey })`; it lives in memory only, is sent as the
   `x-nvidia-key` header and is never written to storage, source or reports.

   Requests have a timeout, are retried on transient failures (429/5xx/network)
   with backoff, and support structured JSON output and OpenAI-style tool
   calls. Every call is counted (`info.calls/failures/retries`) and an error
   message never contains a credential.
   ========================================================= */

const KEY_PATTERN = /(?:nvapi-|pk_(?:live|test)_|sk-)[A-Za-z0-9_\-]+/g;

export function sanitizeAiError(message, key = '') {
  let s = String(message === undefined || message === null ? '' : message);
  if (key) s = s.split(String(key)).join('[redacted]');
  s = s.replace(KEY_PATTERN, '[redacted]');
  return s.replace(/Bearer\s+[A-Za-z0-9._\-]{12,}/g, 'Bearer [redacted]');
}

const sleep = (ms) => new Promise(res => setTimeout(res, ms));

/* Parse JSON out of a model reply that may wrap it in prose or a code fence. */
export function extractJson(text) {
  const s = String(text === undefined || text === null ? '' : text).trim();
  if (!s) return null;
  try { return JSON.parse(s); } catch (e) { /* fall through */ }
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(s);
  if (fence) { try { return JSON.parse(fence[1].trim()); } catch (e) { /* fall through */ } }
  const firstObj = s.indexOf('{'), firstArr = s.indexOf('[');
  const starts = [firstObj, firstArr].filter(i => i >= 0);
  if (!starts.length) return null;
  const start = Math.min.apply(null, starts);
  const open = s[start], close = open === '{' ? '}' : ']';
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') { inStr = true; continue; }
    if (c === open) depth++;
    else if (c === close) {
      depth--;
      if (depth === 0) {
        const candidate = s.slice(start, i + 1);
        try { return JSON.parse(candidate); } catch (e) { return null; }
      }
    }
  }
  return null;
}

export class NvidiaClient {
  constructor(opts = {}) {
    this.apiKey = null; // runtime-injected, memory only
    this.model = null; // optional model override requested by the host
    this.timeoutMs = opts.timeoutMs || 130000;
    this.retries = opts.retries !== undefined ? opts.retries : 2;
    this.retryBaseMs = opts.retryBaseMs !== undefined ? opts.retryBaseMs : 300;
    this.fetchImpl = opts.fetch || ((...args) => fetch(...args));
    this.onChange = typeof opts.onChange === 'function' ? opts.onChange : null;
    this.info = {
      provider: 'aigameria',
      configured: false,
      keySource: 'none',
      available: false,
      model: null,
      preferred: [],
      models: [],
      limits: null,
      calls: 0,
      failures: 0,
      retries: 0,
      tokens: 0,
      lastError: null,
      lastLatencyMs: null,
      lastAttempts: null,
      degradedCalls: 0,
      usedModel: null,
      checkedAt: null
    };
  }

  _headers(extra = {}) {
    const h = Object.assign({ accept: 'application/json' }, extra);
    if (this.apiKey) { h['x-aigameria-key'] = this.apiKey; h['x-nvidia-key'] = this.apiKey; }
    return h;
  }

  _emit() { if (this.onChange) { try { this.onChange(this.status()); } catch (e) { /* noop */ } } }

  status() {
    return Object.assign({}, this.info, {
      models: this.info.models.slice(0, 40),
      preferred: this.info.preferred.slice(0, 12),
      limits: this.info.limits ? Object.assign({}, this.info.limits) : null
    });
  }

  /* Fetch with a timeout; returns { ok, status, json } or throws a coded error. */
  async _request(path, { method = 'GET', body = null, signal = null, timeoutMs = this.timeoutMs } = {}) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timer = null;
    let onAbort = null;
    if (controller) {
      timer = setTimeout(() => controller.abort(), timeoutMs);
      if (signal) {
        onAbort = () => controller.abort();
        if (signal.aborted) controller.abort();
        else if (signal.addEventListener) signal.addEventListener('abort', onAbort, { once: true });
      }
    }
    try {
      const res = await this.fetchImpl(path, {
        method,
        headers: this._headers(body ? { 'content-type': 'application/json' } : {}),
        body: body ? JSON.stringify(body) : undefined,
        signal: controller ? controller.signal : (signal || undefined)
      });
      let json = null;
      try { json = await res.json(); } catch (e) { json = null; }
      if (res.ok && json && json.ok) return { ok: true, status: res.status, json };
      const err = Object.assign(new Error(sanitizeAiError((json && json.error) || ('AI endpoint returned HTTP ' + res.status), this.apiKey)), {
        status: res.status,
        code: (json && json.code) || (res.status === 429 ? 'rate-limit' : res.status >= 500 ? 'upstream' : 'http'),
        retryAfterMs: json && json.retryAfterMs
      });
      throw err;
    } catch (e) {
      if (e && e.name === 'AbortError') {
        if (signal && signal.aborted) throw Object.assign(new Error('AI request cancelled'), { code: 'cancelled' });
        throw Object.assign(new Error('AI request timed out after ' + timeoutMs + 'ms'), { code: 'timeout' });
      }
      throw e;
    } finally {
      if (timer) clearTimeout(timer);
      if (signal && onAbort && signal.removeEventListener) signal.removeEventListener('abort', onAbort);
    }
  }

  /* Read the proxy's health: is a key configured (server env or injected)? */
  async detect() {
    this.info.checkedAt = Date.now();
    try {
      const r = await this._request('/api/ai/health', { timeoutMs: Math.min(this.timeoutMs, 8000) });
      const h = r.json;
      this.info.provider = h.provider || this.info.provider || 'aigameria';
      this.info.configured = !!h.configured;
      this.info.keySource = h.keySource || 'none';
      this.info.model = h.model || null;
      this.info.preferred = Array.isArray(h.preferred) ? h.preferred.slice() : [];
      this.info.models = Array.isArray(h.models) ? h.models.slice() : this.info.models;
      this.info.limits = h.limits ? Object.assign({}, h.limits) : null;
      this.info.available = !!h.configured;
      if (h.lastError) this.info.lastError = sanitizeAiError(h.lastError, this.apiKey);
      this._emit();
      return this.status();
    } catch (e) {
      this.info.configured = false;
      this.info.available = false;
      this.info.keySource = 'none';
      this.info.lastError = sanitizeAiError(e && e.message ? e.message : e, this.apiKey);
      this._emit();
      return this.status();
    }
  }

  /* Inject a key for this session (memory only) and check the connection. */
  async connect(opts = {}) {
    if (opts.apiKey !== undefined) this.apiKey = opts.apiKey ? String(opts.apiKey) : null;
    if (opts.model !== undefined) this.model = opts.model ? String(opts.model) : null;
    if (opts.timeoutMs) this.timeoutMs = opts.timeoutMs;
    if (opts.retries !== undefined) this.retries = opts.retries;
    if (opts.retryBaseMs !== undefined) this.retryBaseMs = opts.retryBaseMs;
    const status = await this.detect();
    if (status.configured) {
      try { await this.listModels(); } catch (e) { /* reported through info.lastError */ }
    }
    return this.status();
  }

  /* Stop using an injected key; falls back to the server's environment key. */
  disconnect() {
    this.apiKey = null;
    return this.detect();
  }

  async listModels() {
    let lastErr = null;
    for (let attempt = 0; attempt <= this.retries; attempt++) {
      try {
        const r = await this._request('/api/ai/models');
        const b = r.json;
        if (b.provider) this.info.provider = b.provider;
        this.info.configured = true;
        this.info.available = true;
        this.info.keySource = b.keySource || (this.apiKey ? 'request' : 'env');
        this.info.models = Array.isArray(b.models) ? b.models.slice() : [];
        this.info.model = b.model || b.selected || this.info.model;
        this.info.usedModel = b.selected || b.model || this.info.usedModel;
        this.info.preferred = Array.isArray(b.preferred) ? b.preferred.slice() : this.info.preferred;
        this.info.lastError = null;
        this._emit();
        return b;
      } catch (e) {
        lastErr = e;
        const transient = e && (e.code === 'upstream' || e.code === 'timeout' || e.code === 'rate-limit' || !e.status);
        if (attempt < this.retries && transient) { this.info.retries++; await sleep(Math.min(2000, this.retryBaseMs * Math.pow(2, attempt))); continue; }
        break;
      }
    }
    this.info.lastError = sanitizeAiError(lastErr && lastErr.message ? lastErr.message : lastErr, this.apiKey);
    this._emit();
    throw lastErr || new Error('Model discovery failed');
  }

  /* One chat completion through the proxy, with client-side retry on transient
     errors. Returns the structured body plus `content`/`toolCalls`. */
  async chat(request, opts = {}) {
    const body = Object.assign({}, request);
    if (opts.signal) { /* handled per request below */ }
    const maxRetries = opts.retries !== undefined ? opts.retries : this.retries;
    let lastErr = null;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      this.info.calls++;
      try {
        const r = await this._request('/api/ai/chat', { method: 'POST', body, signal: opts.signal || null, timeoutMs: opts.timeoutMs || this.timeoutMs });
        const b = r.json;
        if (b.provider) this.info.provider = b.provider;
        this.info.configured = true;
        this.info.available = true;
        this.info.usedModel = b.model || null;
        this.info.model = b.model || this.info.model;
        this.info.lastLatencyMs = b.latencyMs ?? null;
        this.info.lastAttempts = b.attempts ?? null;
        this.info.lastError = null;
        if (b.usage && Number.isFinite(Number(b.usage.total_tokens))) this.info.tokens += Number(b.usage.total_tokens);
        if (Array.isArray(b.degraded) && b.degraded.length) this.info.degradedCalls++;
        this._emit();
        return b;
      } catch (e) {
        lastErr = e;
        const transient = e && (e.code === 'rate-limit' || e.code === 'timeout' || e.code === 'upstream' || !e.status);
        if (e && e.code === 'cancelled') break;
        if (attempt < maxRetries && transient) {
          this.info.retries++;
          const wait = e.retryAfterMs ? Math.min(4000, e.retryAfterMs) : Math.min(2000, this.retryBaseMs * Math.pow(2, attempt));
          await sleep(wait);
          continue;
        }
        break;
      }
    }
    this.info.failures++;
    this.info.lastError = sanitizeAiError(lastErr && lastErr.message ? lastErr.message : lastErr, this.apiKey);
    this._emit();
    throw lastErr || new Error('AI request failed');
  }

  /* Ask for a JSON object: instructs the model, degrades cleanly if the model
     has no JSON mode, parses a reply that may wrap the JSON in a code fence. */
  async completeJson({ system, user, schemaHint = '', temperature = 0.2, maxTokens = 1200, tools = null, signal = null, timeoutMs = null, retries = undefined, chatTemplateKwargs = null } = {}) {
    const sys = [system, schemaHint ? ('Reply with a single JSON object matching this shape:\n' + schemaHint) : 'Reply with a single JSON object and nothing else.'].filter(Boolean).join('\n\n');
    const request = {
      messages: [{ role: 'system', content: sys }, { role: 'user', content: String(user === undefined ? '' : user) }],
      temperature,
      max_tokens: maxTokens,
      response_format: { type: 'json_object' }
    };
    if (this.model) request.model = this.model;
    if (chatTemplateKwargs && typeof chatTemplateKwargs === 'object') request.chat_template_kwargs = chatTemplateKwargs;
    if (Array.isArray(tools) && tools.length) {
      request.tools = tools.map(t => ({ type: 'function', function: { name: t.name, description: t.description || '', parameters: t.parameters || { type: 'object', properties: {} } } }));
      request.tool_choice = 'auto';
    }
    const res = await this.chat(request, { signal, timeoutMs: timeoutMs || undefined, retries });
    const parsed = extractJson(res.content);
    return {
      json: parsed,
      raw: res.content,
      toolCalls: res.toolCalls || [],
      model: res.model,
      usage: res.usage,
      latencyMs: res.latencyMs,
      attempts: res.attempts,
      degraded: res.degraded || []
    };
  }
}
