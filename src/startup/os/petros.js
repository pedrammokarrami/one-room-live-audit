/* =========================================================
   PETROS AI — OpenAI-compatible gateway client for the OS

   Backend: https://aipetros.xyz/v1 (github.com/pedrammokarrami/petros-ai-api).
   The gateway is keyless: it accepts no key or the placeholder
   Bearer "petros-open". A key can be supplied by the user if the
   deployment is configured to require one; it is held in memory only.

   Exposes:
   - detect(): GET /models, sets connected state;
   - chat(): POST /chat/completions (JSON, tools, JSON mode);
   - streamChat(): SSE streaming for the Command Center chat;
   - chatJson(): one JSON object parsed from a chat completion.

   Every call is counted (tokens, cost, latency, failures). Error
   messages are sanitized so no credential ever reaches the UI.
   ========================================================= */
import { extractJson, sanitizeAiError } from '../../character/work/nvidia.js';

const DEFAULT_BASE = 'https://aipetros.xyz/v1';
const DEFAULT_MODEL = 'petros-auto';
const PLACEHOLDER_KEY = 'petros-open';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function normalizeBase(url) {
  let s = String(url || DEFAULT_BASE).trim().replace(/\/+$/, '');
  if (!/\/v1$/.test(s)) s += '/v1';
  return s;
}

function contentText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((p) => {
      if (typeof p === 'string') return p;
      if (p && typeof p.text === 'string') return p.text;
      if (p && p.type === 'text' && typeof p.content === 'string') return p.content;
      return '';
    }).join('');
  }
  return '';
}

function httpError(status, body, rawText) {
  const msg = (body && body.error && (body.error.message || body.error)) || (body && body.message) || rawText || ('HTTP ' + status);
  const err = new Error(String(msg).slice(0, 300));
  err.status = status;
  err.code = status === 429 ? 'rate-limit' : status >= 500 ? 'upstream' : (status === 401 || status === 403 ? 'auth' : 'http');
  if (body && body.retry_after_ms) err.retryAfterMs = Number(body.retry_after_ms) || undefined;
  return err;
}

export class PetrosClient {
  constructor(opts = {}) {
    this.baseUrl = normalizeBase(opts.baseUrl || DEFAULT_BASE);
    this.apiKey = opts.apiKey ? String(opts.apiKey) : null;
    this.model = opts.model || DEFAULT_MODEL;
    this.timeoutMs = opts.timeoutMs || 55000;
    this.retries = opts.retries !== undefined ? opts.retries : 1;
    this.retryBaseMs = opts.retryBaseMs !== undefined ? opts.retryBaseMs : 350;
    this.fetchImpl = opts.fetch || ((...args) => fetch(...args));
    this.onChange = typeof opts.onChange === 'function' ? opts.onChange : null;
    this.info = {
      provider: 'petros', baseUrl: this.baseUrl, configured: false, checked: false,
      model: this.model, usedModel: null, models: [], keySource: this.apiKey ? 'user-key' : 'open',
      calls: 0, failures: 0, promptTokens: 0, completionTokens: 0, tokens: 0, costUsd: 0,
      lastError: null, lastLatencyMs: null, lastProvider: null, byModel: {}
    };
  }

  _emit() { if (this.onChange) { try { this.onChange(this.status()); } catch (e) { /* noop */ } } }

  status() {
    return Object.assign({}, this.info, {
      models: this.info.models.slice(0, 40),
      byModel: Object.assign({}, this.info.byModel)
    });
  }

  _headers(extra = {}) {
    const h = Object.assign({ accept: 'application/json' }, extra);
    h.authorization = 'Bearer ' + (this.apiKey || PLACEHOLDER_KEY);
    return h;
  }

  _recordUsage(model, usage, meta, startedAt, provider) {
    const prompt = Number(usage && (usage.prompt_tokens || usage.input_tokens)) || 0;
    const completion = Number(usage && (usage.completion_tokens || usage.output_tokens)) || 0;
    const total = Number(usage && usage.total_tokens) || (prompt + completion);
    this.info.promptTokens += prompt;
    this.info.completionTokens += completion;
    this.info.tokens += total;
    const cost = Number((meta && (meta.cost_usd ?? meta.costUsd)) || (usage && (usage.cost_usd ?? usage.cost)) || 0) || 0;
    this.info.costUsd = +(this.info.costUsd + cost).toFixed(6);
    const m = String(model || this.info.usedModel || this.model || 'unknown');
    const bm = this.info.byModel[m] || { calls: 0, tokens: 0, costUsd: 0 };
    bm.calls++; bm.tokens += total; bm.costUsd = +(bm.costUsd + cost).toFixed(6);
    this.info.byModel[m] = bm;
    this.info.usedModel = model || this.info.usedModel;
    this.info.lastProvider = (meta && meta.provider) || provider || null;
    this.info.lastLatencyMs = Date.now() - startedAt;
    this.info.lastError = null;
  }

  async _request(path, { method = 'GET', body = null, signal = null, timeoutMs = this.timeoutMs, accept = 'application/json' } = {}) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timer = null;
    let onAbort = null;
    if (controller) {
      timer = setTimeout(() => controller.abort(), timeoutMs);
      if (signal && signal.addEventListener) {
        onAbort = () => controller.abort();
        if (signal.aborted) controller.abort();
        else signal.addEventListener('abort', onAbort, { once: true });
      }
    }
    try {
      const res = await this.fetchImpl(this.baseUrl + path, {
        method,
        headers: this._headers(Object.assign({ accept }, body ? { 'content-type': 'application/json' } : {})),
        body: body ? JSON.stringify(body) : undefined,
        signal: controller ? controller.signal : (signal || undefined)
      });
      if (accept === 'text/event-stream' && res && res.ok) return { ok: true, status: res.status, res };
      let json = null, text = '';
      try { text = await res.text(); } catch (e) { text = ''; }
      try { json = text ? JSON.parse(text) : null; } catch (e) { json = null; }
      if (res.ok) return { ok: true, status: res.status, json, text: text || '' };
      throw httpError(res.status, json, text);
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

  /* Check the gateway and list models. Failure never throws: the OS falls
     back to its deterministic specialists and shows the real error. */
  async detect(timeoutMs = 9000) {
    this.info.checked = true;
    const started = Date.now();
    try {
      const r = await this._request('/models', { timeoutMs });
      const list = r.json && Array.isArray(r.json.data) ? r.json.data.map((m) => m && m.id).filter(Boolean)
        : (r.json && Array.isArray(r.json.models) ? r.json.models.filter(Boolean) : []);
      this.info.models = list.slice(0, 40);
      this.info.configured = list.length > 0 || !!(r.json && r.json.object === 'list');
      this.info.lastLatencyMs = Date.now() - started;
      if (!this.info.models.includes(this.model) && this.model === DEFAULT_MODEL) this.info.models.unshift(DEFAULT_MODEL);
      this.info.lastError = null;
      this._emit();
      return this.status();
    } catch (e) {
      this.info.configured = false;
      this.info.lastError = sanitizeAiError(e && e.message ? e.message : e, this.apiKey || '');
      this._emit();
      return this.status();
    }
  }

  /* One chat completion. Accepts OpenAI-style fields; returns a normalized
     shape { ok, content, toolCalls, model, usage, provider, costUsd, latencyMs }. */
  async chat(opts = {}) {
    const started = Date.now();
    const model = opts.model || this.model || DEFAULT_MODEL;
    const baseBody = {
      model,
      messages: Array.isArray(opts.messages) ? opts.messages : [{ role: 'user', content: String(opts.prompt || '') }],
      temperature: opts.temperature !== undefined ? opts.temperature : 0.2,
      max_tokens: opts.maxTokens || opts.max_tokens || 900
    };
    if (opts.tools && opts.tools.length) {
      baseBody.tools = opts.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description || '', parameters: t.parameters || { type: 'object', properties: {} } } }));
      baseBody.tool_choice = opts.toolChoice || 'auto';
    }
    const attempts = [];
    const variants = [];
    const full = Object.assign({}, baseBody);
    if (opts.json !== false) full.response_format = { type: 'json_object' };
    if (opts.chatTemplateKwargs) full.chat_template_kwargs = opts.chatTemplateKwargs;
    variants.push(full);
    if (full.response_format || full.tools) {
      const slim = Object.assign({}, baseBody);
      variants.push(slim);
    }
    const maxRetries = opts.retries !== undefined ? opts.retries : this.retries;
    let lastErr = null;
    for (let vi = 0; vi < variants.length; vi++) {
      const body = variants[vi];
      const retries = vi === 0 ? maxRetries : 0;
      let trySlim = false;
      for (let attempt = 0; attempt <= retries; attempt++) {
        this.info.calls++;
        try {
          const r = await this._request('/chat/completions', { method: 'POST', body, signal: opts.signal || null, timeoutMs: opts.timeoutMs || this.timeoutMs });
          const j = r.json || {};
          const choice = j.choices && j.choices[0] ? j.choices[0] : null;
          const msg = choice && choice.message ? choice.message : null;
          const content = msg ? contentText(msg.content) : contentText(j.content !== undefined ? j.content : j.reply);
          const toolCalls = msg && Array.isArray(msg.tool_calls)
            ? msg.tool_calls.map((tc) => ({ name: (tc.function && tc.function.name) || tc.name || '', arguments: (tc.function && tc.function.arguments) || tc.arguments || '{}' }))
            : (Array.isArray(j.toolCalls) ? j.toolCalls : []);
          const meta = j.petros || {};
          this._recordUsage(j.model || meta.model || model, j.usage || null, meta, started, meta.provider || 'petros');
          this.info.configured = true;
          this._emit();
          return {
            ok: true, content, toolCalls,
            model: j.model || meta.model || model,
            requestedModel: meta.requested_model || model,
            provider: meta.provider || 'petros',
            usage: j.usage || null,
            costUsd: Number(meta.cost_usd || 0) || 0,
            latencyMs: Date.now() - started,
            attempts: attempts.length + 1,
            finishReason: choice && choice.finish_reason ? choice.finish_reason : null
          };
        } catch (e) {
          lastErr = e;
          attempts.push({ status: e.status || null, code: e.code || null });
          if (e && e.code === 'cancelled') break;
          if (vi === 0 && e && (e.status === 400 || e.status === 404 || e.status === 422) && variants.length > 1) { trySlim = true; break; }
          const transient = e && (e.code === 'rate-limit' || e.code === 'timeout' || e.code === 'upstream' || !e.status);
          if (attempt < retries && transient) {
            await sleep(Math.min(1500, this.retryBaseMs * Math.pow(2, attempt)));
            continue;
          }
          break;
        }
      }
      if (lastErr && lastErr.code === 'cancelled') break;
      if (vi === 0 && variants.length > 1 && !trySlim) break;
    }
    this.info.failures++;
    this.info.lastError = sanitizeAiError(lastErr && lastErr.message ? lastErr.message : lastErr, this.apiKey || '');
    this._emit();
    throw lastErr || new Error('Petros API request failed');
  }

  /* Streaming chat over SSE (FRONTEND.md protocol). onDelta receives text. */
  async streamChat(opts = {}, onDelta = null) {
    const started = Date.now();
    const body = {
      model: opts.model || this.model || DEFAULT_MODEL,
      messages: Array.isArray(opts.messages) ? opts.messages : [{ role: 'user', content: String(opts.prompt || '') }],
      temperature: opts.temperature !== undefined ? opts.temperature : 0.35,
      max_tokens: opts.maxTokens || opts.max_tokens || 900,
      stream: true
    };
    let res;
    try {
      const r = await this._request('/chat/completions', { method: 'POST', body, signal: opts.signal || null, timeoutMs: opts.timeoutMs || this.timeoutMs, accept: 'text/event-stream' });
      res = r.res;
    } catch (e) {
      // Streaming rejected (some free providers): fall back to a normal chat.
      const fallback = await this.chat(Object.assign({}, opts, { json: false }));
      if (onDelta && fallback.content) { try { onDelta(fallback.content); } catch (err) { /* noop */ } }
      return Object.assign(fallback, { streamed: false });
    }
    const ctype = String((res.headers && res.headers.get && res.headers.get('content-type')) || '');
    let full = '', model = body.model, usage = null, meta = {};
    try {
      if (ctype.includes('application/json') || !res.body || !res.body.getReader) {
        const text = await res.text();
        let j = null; try { j = JSON.parse(text); } catch (e) { j = null; }
        const msg = j && j.choices && j.choices[0] && j.choices[0].message ? j.choices[0].message : null;
        full = msg ? contentText(msg.content) : (j ? contentText(j.content) : text);
        if (j) { model = j.model || model; usage = j.usage || null; meta = j.petros || {}; }
        if (onDelta && full) { try { onDelta(full); } catch (e) { /* noop */ } }
      } else {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith('data:')) continue;
            const data = line.slice(5).trim();
            if (!data || data === '[DONE]') continue;
            let ev = null;
            try { ev = JSON.parse(data); } catch (e) { continue; }
            if (ev.model) model = ev.model;
            if (ev.usage) usage = ev.usage;
            if (ev.petros) meta = ev.petros;
            const delta = ev.choices && ev.choices[0] && ev.choices[0].delta ? ev.choices[0].delta.content : null;
            const piece = contentText(delta);
            if (piece) { full += piece; if (onDelta) { try { onDelta(piece); } catch (e) { /* noop */ } } }
          }
        }
      }
      this._recordUsage(model, usage, meta, started, meta.provider || 'petros');
      this.info.configured = true;
      this._emit();
      return { ok: true, content: full, model, provider: meta.provider || 'petros', usage, costUsd: Number(meta.cost_usd || 0) || 0, latencyMs: Date.now() - started, streamed: true };
    } catch (e) {
      this.info.failures++;
      this.info.lastError = sanitizeAiError(e && e.message ? e.message : e, this.apiKey || '');
      this._emit();
      throw e;
    }
  }

  /* Ask for a single JSON object and parse it (fenced or wrapped). */
  async chatJson(opts = {}) {
    const sys = [opts.system || '', opts.schemaHint ? ('Reply with a single JSON object matching this shape and nothing else:\n' + opts.schemaHint) : 'Reply with a single JSON object and nothing else.'].filter(Boolean).join('\n\n');
    const messages = [
      { role: 'system', content: sys },
      { role: 'user', content: String(opts.user === undefined ? '' : opts.user) }
    ];
    const out = await this.chat({
      messages, model: opts.model, temperature: opts.temperature !== undefined ? opts.temperature : 0.15,
      maxTokens: opts.maxTokens || 1600, tools: opts.tools || null, signal: opts.signal, timeoutMs: opts.timeoutMs, retries: opts.retries, json: true
    });
    const json = extractJson(out.content);
    if (!json || typeof json !== 'object') {
      const err = Object.assign(new Error('The model did not return valid JSON: ' + String(out.content || '').slice(0, 160)), { code: 'bad-json', raw: out.content });
      throw err;
    }
    return Object.assign({}, out, { json });
  }
}
