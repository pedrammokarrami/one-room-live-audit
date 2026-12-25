/* =========================================================
   NVIDIA AI PROXY — server side, key from the environment

   The browser page never holds an NVIDIA credential. This tiny Node module
   proxies the OpenAI-compatible NVIDIA API (`https://integrate.api.nvidia.com/v1`)
   so the page can ask for a model list or a chat completion through the same
   origin, while the key stays in `process.env.AIGAMERIA_API_KEY` (or a legacy NVIDIA key) on the server.

   It implements real request handling: model discovery and a controlled
   fallback order, a per-minute rate limit, a total request budget, request
   timeouts, retries with backoff for transient failures (429/5xx/network),
   graceful degradation when a model does not accept tool or JSON-mode
   parameters, and redaction of anything that looks like a key from every
   response and log line.

   A host that cannot set an environment variable may inject its own key at
   runtime through the `x-nvidia-key` request header; it is used for that one
   request and never stored or logged.
   ========================================================= */

export const DEFAULT_AIGAMERIA_BASE_URL = 'https://aigameria.com/v1';
/* Kept exported for existing diagnostics/tests; the server now defaults to AIGAMERIA. */
export const DEFAULT_NVIDIA_BASE_URL = 'https://integrate.api.nvidia.com/v1';

/* Best first: a reasoning model with reliable structured output and tool
   calling, then strong instruction models, then coding and general chat
   models. The first one present in the account's /v1/models list is used.
   The list was checked against the live NVIDIA account on this mission (the
   account exposes 33 models; none of the older Llama entries below). */
export const MODEL_PREFERENCES = [
  'nvidia/nemotron-3.5-lightning-30b-a3b',
  'nvidia/nemotron-3-ultra-550b-a55b',
  'moonshotai/kimi-k3.1-pro',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
  'nvidia/nemotron-3.5-super-vl-120b-a12b',
  'qwen/qwen4-35b-a3b',
  'minimaxai/minimax-m3.1-flash',
  'nvidia/nemotron-3.5-decision-8b',
  'z-ai/glm-5.3-flash',
  'google/gemma-3-12b-it',
  'google/gemma-3-4b-it',
  'poolside/laguna-xs-2.1',
  'stepfun-ai/step-5-preview',
  'nvidia/llama-3.3-nemotron-super-49b-v1.5',
  'nvidia/llama-3.1-nemotron-ultra-253b-v1',
  'deepseek-ai/deepseek-r1',
  'meta/llama-3.3-70b-instruct',
  'qwen/qwen2.5-coder-32b-instruct',
  'nvidia/llama-3.1-nemotron-70b-instruct',
  'mistralai/mistral-large-2-instruct',
  'meta/llama-3.1-70b-instruct'
];

const MAX_BODY = 128 * 1024;
const MODEL_CACHE_MS = 10 * 60 * 1000;

const sleep = (ms) => new Promise(res => setTimeout(res, ms));
const num = (a, b, d) => {
  const v = Number(a !== undefined && a !== null && a !== '' ? a : b);
  return Number.isFinite(v) ? v : d;
};

/* Never let a credential reach a response, a log or an error message. */
export function redact(value, key = '') {
  let s = String(value === undefined || value === null ? '' : value);
  if (key) s = s.split(String(key)).join('[redacted]');
  s = s.replace(/nvapi-[A-Za-z0-9_\-]+/g, 'nvapi-[redacted]');
  s = s.replace(/\bpk_(?:live|test)_[A-Za-z0-9_\-]+/g, 'pk_live_[redacted]');
  s = s.replace(/\bsk-[A-Za-z0-9_\-]{12,}/g, 'sk-[redacted]');
  s = s.replace(/Bearer\s+[A-Za-z0-9._\-]{12,}/g, 'Bearer [redacted]');
  return s;
}

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

/* Pick the model to use: an explicitly requested model when available,
   otherwise the first available model in the preference order. */
export function chooseModel(models, requested = null, preferences = MODEL_PREFERENCES) {
  const list = Array.isArray(models) ? models : [];
  if (requested && list.includes(requested)) return requested;
  for (const id of (Array.isArray(preferences) && preferences.length ? preferences : MODEL_PREFERENCES)) if (list.includes(id)) return id;
  return list.length ? list[0] : null;
}

function readBody(req, limit = MAX_BODY) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) { tooLarge = true; return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) reject(Object.assign(new Error('Request body is larger than ' + limit + ' bytes'), { code: 'too-large', status: 413 }));
      else resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', (e) => reject(e));
  });
}

export function createAiProxy(options = {}) {
  const env = options.env || process.env;
  const provider = String(options.provider || env.AI_PROVIDER || 'aigameria').toLowerCase();
  const providerLabel = provider === 'nvidia' ? 'NVIDIA' : (provider === 'aigameria' ? 'AIGAMERIA' : provider);
  const keyEnvName = provider === 'nvidia' ? 'NVIDIA_API_KEY' : 'AIGAMERIA_API_KEY';
  const defaultBase = provider === 'nvidia' ? (env.NVIDIA_API_BASE_URL || DEFAULT_NVIDIA_BASE_URL) : (env.AIGAMERIA_BASE_URL || DEFAULT_AIGAMERIA_BASE_URL);
  const baseUrl = String(options.baseUrl || defaultBase).replace(/\/+$/, '');
  const configuredModel = String(options.model || env.AIGAMERIA_MODEL || env.AI_MODEL || '').trim() || null;
  // AIGAMERIA exposes its upstream NVIDIA models plus its own auto-router
  // (`petros-auto`). Keep the deterministic model order first and use the
  // auto-router only when none of the preferred models is listed.
  const preferences = provider === 'aigameria' ? MODEL_PREFERENCES.concat(['petros-auto']) : MODEL_PREFERENCES;
  const fetchImpl = options.fetch || ((...args) => fetch(...args));
  const timeoutMs = num(options.timeoutMs, env.AI_TIMEOUT_MS, 120000);
  const maxAttempts = Math.max(1, num(options.retries, env.AI_RETRIES, 3) + 1);
  const rateLimitPerMin = Math.max(1, num(options.rateLimitPerMin, env.AI_RATE_LIMIT_PER_MIN, 30));
  const maxCalls = Math.max(1, num(options.maxCalls, env.AI_BUDGET_CALLS, 200));
  const allowClientKey = options.allowClientKey !== undefined ? !!options.allowClientKey : true;
  const retryBaseMs = options.retryBaseMs !== undefined ? num(options.retryBaseMs, 500, 500) : 500;
  const maxRetryAfterMs = options.maxRetryAfterMs !== undefined ? num(options.maxRetryAfterMs, 5000, 5000) : 5000;
  const now = options.now || (() => Date.now());
  const logger = options.logger || null;

  const state = {
    calls: 0, failures: 0, lastError: null, budgetUsed: 0,
    rate: [], modelsCache: null, model: null, logs: []
  };

  function envKey() {
    if (options.apiKey !== undefined) return String(options.apiKey || '');
    if (provider === 'nvidia') return String(env.NVIDIA_API_KEY || env.AIGAMERIA_API_KEY || '');
    return String(env.AIGAMERIA_API_KEY || env.NVIDIA_API_KEY || '');
  }
  function keyFor(headerKey) {
    const k = envKey();
    if (k) return { key: k, source: 'env' };
    if (allowClientKey && headerKey) return { key: String(headerKey).trim(), source: 'request' };
    return { key: '', source: 'none' };
  }
  function logEvent(entry) {
    const e = Object.assign({ at: now() }, entry);
    state.logs.push(e);
    while (state.logs.length > 30) state.logs.shift();
    if (logger) { try { logger(JSON.stringify(e)); } catch (err) { /* noop */ } }
  }

  function limitsError() {
    const t = now();
    state.rate = state.rate.filter(x => x > t - 60000);
    if (state.rate.length >= rateLimitPerMin) {
      const wait = Math.max(1000, state.rate[0] + 60000 - t);
      return { status: 429, body: { ok: false, provider, code: 'rate-limit', error: 'Local rate limit reached (' + rateLimitPerMin + ' requests/min)', retryAfterMs: wait } };
    }
    if (state.budgetUsed >= maxCalls) {
      return { status: 429, body: { ok: false, provider, code: 'budget', error: 'Request budget reached (' + maxCalls + ' requests)', budget: maxCalls } };
    }
    return null;
  }

  async function upstream(path, init = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetchImpl(baseUrl + path, Object.assign({}, init, { signal: controller.signal }));
    } finally {
      clearTimeout(timer);
    }
  }

  function retryAfterMs(res, attempt) {
    const header = res && res.headers && res.headers.get ? res.headers.get('retry-after') : null;
    const seconds = Number(header);
    if (Number.isFinite(seconds) && seconds > 0) return Math.min(maxRetryAfterMs, seconds * 1000);
    return Math.min(maxRetryAfterMs, retryBaseMs * Math.pow(2, attempt));
  }

  async function listModels(key) {
    const started = now();
    let lastErr = null;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const res = await upstream('/models', { headers: { authorization: 'Bearer ' + key, accept: 'application/json' } });
        if (!res.ok) {
          const text = await safeText(res);
          lastErr = Object.assign(new Error(providerLabel + ' models request failed with HTTP ' + res.status + (text ? ': ' + text.slice(0, 200) : '')), { status: res.status });
          if ((res.status === 429 || res.status >= 500) && attempt < maxAttempts - 1) { await sleep(retryAfterMs(res, attempt)); continue; }
          throw lastErr;
        }
        const json = await res.json();
        const data = Array.isArray(json && json.data) ? json.data : [];
        const models = data.map(m => (typeof m === 'string' ? m : m && m.id)).filter(Boolean);
        const details = data.filter(m => m && typeof m === 'object').slice(0, 200).map(m => ({
          id: m.id,
          owned_by: m.owned_by || null,
          context_window: m.context_window || (m.metadata && m.metadata.context_window) || null,
          created: m.created || null
        }));
        state.modelsCache = { at: now(), models, details };
        if (!state.model) state.model = chooseModel(models, null, preferences);
        state.lastError = null;
        logEvent({ event: 'models', ok: true, count: models.length, latencyMs: now() - started, attempts: attempt + 1 });
        return state.modelsCache;
      } catch (e) {
        if (e && e.name === 'AbortError') lastErr = Object.assign(new Error(providerLabel + ' models request timed out after ' + timeoutMs + 'ms'), { code: 'timeout' });
        else lastErr = e;
        if (attempt < maxAttempts - 1 && (!e.status || e.status === 429 || e.status >= 500)) { await sleep(Math.min(maxRetryAfterMs, retryBaseMs * Math.pow(2, attempt))); continue; }
        break;
      }
    }
    state.failures++;
    state.lastError = redact(lastErr && lastErr.message ? lastErr.message : lastErr, key);
    logEvent({ event: 'models', ok: false, error: state.lastError });
    throw lastErr || new Error(providerLabel + ' models request failed');
  }

  async function safeText(res) {
    try { return await res.text(); } catch (e) { return ''; }
  }

  function health(headerKey) {
    const { key, source } = keyFor(headerKey);
    return {
      status: 200,
      body: {
        ok: true, provider, configured: !!key, keySource: source, baseUrl,
        model: state.model, preferred: MODEL_PREFERENCES,
        models: state.modelsCache ? state.modelsCache.models : [],
        limits: {
          rateLimitPerMin, budget: maxCalls, used: state.budgetUsed,
          remaining: Math.max(0, maxCalls - state.budgetUsed),
          timeoutMs, maxAttempts, clientKeyAccepted: allowClientKey
        },
        calls: state.calls, failures: state.failures,
        lastError: state.lastError ? redact(state.lastError, key) : null,
        modelsAt: state.modelsCache ? state.modelsCache.at : null
      }
    };
  }

  async function models(headerKey) {
    const { key, source } = keyFor(headerKey);
    if (!key) return { status: 503, body: { ok: false, provider, configured: false, code: 'no-key', error: keyEnvName + ' is not configured on the server.' } };
    const started = now();
    try {
      const cache = state.modelsCache && now() - state.modelsCache.at < MODEL_CACHE_MS ? state.modelsCache : await listModels(key);
      return {
        status: 200,
        body: {
          ok: true, provider, configured: true, keySource: source,
          model: chooseModel(cache.models, null, preferences), selected: chooseModel(cache.models, null, preferences),
          models: cache.models, details: cache.details, preferred: MODEL_PREFERENCES,
          source: 'nvidia/v1/models', count: cache.models.length, latencyMs: now() - started
        }
      };
    } catch (e) {
      return { status: 502, body: { ok: false, provider, code: (e && e.code) || 'upstream', error: redact(e && e.message ? e.message : e, key) } };
    }
  }

  function cleanMessages(messages) {
    if (!Array.isArray(messages) || !messages.length || messages.length > 40) throw Object.assign(new Error('messages must be a non-empty array of at most 40 items'), { status: 400, code: 'bad-request' });
    return messages.map((m, i) => {
      if (!m || typeof m !== 'object') throw Object.assign(new Error('message ' + i + ' must be an object'), { status: 400, code: 'bad-request' });
      const role = ['system', 'user', 'assistant', 'tool'].includes(m.role) ? m.role : 'user';
      const content = typeof m.content === 'string' ? m.content : JSON.stringify(m.content === undefined ? '' : m.content);
      if (content.length > 60000) throw Object.assign(new Error('message ' + i + ' is too long'), { status: 400, code: 'bad-request' });
      return { role, content };
    });
  }

  function cleanTools(tools) {
    if (!Array.isArray(tools) || !tools.length) return null;
    const out = [];
    for (const t of tools.slice(0, 24)) {
      if (!t || typeof t !== 'object') continue;
      const fn = t.type === 'function' ? t.function : t;
      if (!fn || typeof fn.name !== 'string' || !fn.name) continue;
      out.push({
        type: 'function',
        function: {
          name: fn.name,
          description: String(fn.description || '').slice(0, 400),
          parameters: fn.parameters && typeof fn.parameters === 'object' ? fn.parameters : { type: 'object', properties: {} }
        }
      });
    }
    return out.length ? out : null;
  }

  async function chat(body, headerKey) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { status: 400, body: { ok: false, provider, code: 'bad-request', error: 'A JSON object body is required.' } };
    let messages;
    try { messages = cleanMessages(body.messages); } catch (e) { return { status: e.status || 400, body: { ok: false, provider, code: e.code || 'bad-request', error: e.message } }; }
    const { key, source } = keyFor(headerKey);
    if (!key) return { status: 503, body: { ok: false, provider, configured: false, code: 'no-key', error: keyEnvName + ' is not configured on the server.' } };
    const limited = limitsError();
    if (limited) { logEvent({ event: 'chat', ok: false, code: limited.body.code }); return limited; }

    const wanted = typeof body.model === 'string' && body.model.trim() ? body.model.trim() : null;
    const tools = cleanTools(body.tools);
    const payload = {
      messages,
      temperature: clamp(num(body.temperature, 0.2, 0.2), 0, 1.5),
      max_tokens: Math.round(clamp(num(body.max_tokens, 1200, 1200), 16, 8192)),
      stream: false
    };
    if (body.top_p !== undefined) payload.top_p = clamp(num(body.top_p, 0.9, 0.9), 0, 1);
    if (body.response_format && typeof body.response_format === 'object') payload.response_format = body.response_format;
    // Optional reasoning controls (passed through only when the caller provides them).
    for (const k of ['chat_template_kwargs', 'reasoning_effort', 'thinking', 'enable_thinking']) {
      if (body[k] !== undefined && body[k] !== null) payload[k] = body[k];
    }
    if (tools) { payload.tools = tools; payload.tool_choice = typeof body.tool_choice === 'string' ? body.tool_choice : 'auto'; }

    state.budgetUsed++;
    state.calls++;
    state.rate.push(now());
    const started = now();
    const degraded = [];
    let attempts = 0;
    let lastErr = null;
    let discovery = null;

    if (!wanted && !state.model && !configuredModel) {
      // First use: discover the account's model list so the best available
      // model is chosen, never a blind guess.
      try {
        await listModels(key);
      } catch (e) {
        discovery = redact(e && e.message ? e.message : e, key);
      }
    }
    const chosenModel = wanted || state.model || configuredModel || preferences[0] || null;
    if (chosenModel) payload.model = chosenModel; else delete payload.model;

    let modelSwitches = 0;
    const triedModels = new Set(payload.model ? [payload.model] : []);
    const switchModel = () => {
      if (modelSwitches >= 2) return false;
      const available = state.modelsCache ? state.modelsCache.models : [];
      if (!available.length) {
        // No model list from the gateway: prefer omitting the model field over
        // guessing a name the gateway may not know.
        if (payload.model) {
          delete payload.model; modelSwitches++;
          degraded.push('model-omitted');
          return true;
        }
        return false;
      }
      const next = preferences.concat(available).find(id => !triedModels.has(id) && available.includes(id));
      if (next) {
        triedModels.add(next); modelSwitches++;
        payload.model = next;
        state.model = next;
        degraded.push('model:' + next);
        return true;
      }
      if (payload.model) {
        // A gateway that ignores/omits model names: retry once without it.
        delete payload.model; modelSwitches++;
        degraded.push('model-omitted');
        return true;
      }
      return false;
    };
    while (attempts < maxAttempts) {
      attempts++;
      try {
        const res = await upstream('/chat/completions', {
          method: 'POST',
          headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify(payload)
        });
        if (res.ok) {
          const json = await res.json();
          const choice = json && Array.isArray(json.choices) ? json.choices[0] : null;
          const msg = choice && choice.message ? choice.message : {};
          const rawContent = typeof msg.content === 'string' ? msg.content : (msg.content == null ? '' : JSON.stringify(msg.content));
          const reasoning = typeof msg.reasoning_content === 'string' ? msg.reasoning_content : '';
          const contentFromReasoning = !rawContent && !!reasoning;
          const content = redact(contentFromReasoning ? reasoning : rawContent, key);
          const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls.map(tc => ({
            id: tc.id || null,
            name: tc.function && tc.function.name ? tc.function.name : (tc.name || null),
            arguments: tc.function && tc.function.arguments !== undefined ? redact(tc.function.arguments, key) : (tc.arguments !== undefined ? redact(tc.arguments, key) : null)
          })).filter(tc => tc.name) : [];
          // A reasoning model that spent its whole budget thinking and returned
          // no answer and no tool call is a model problem: try the next model.
          if (!content && !toolCalls.length && modelSwitches < 2) {
            if (switchModel()) {
              degraded.push('empty-content:' + (payload.model || 'omitted'));
              continue;
            }
          }
          const usage = json && json.usage ? {
            prompt_tokens: json.usage.prompt_tokens ?? null,
            completion_tokens: json.usage.completion_tokens ?? null,
            total_tokens: json.usage.total_tokens ?? null
          } : null;
          const latencyMs = now() - started;
          if (!content && !toolCalls.length) {
            state.failures++;
            state.lastError = 'The model returned an empty reply';
            logEvent({ event: 'chat', ok: false, model: payload.model || null, attempts, latencyMs, error: state.lastError });
            return { status: 502, body: { ok: false, provider, code: 'empty-reply', error: state.lastError, attempts, model: payload.model || null, upstreamStatus: 200 } };
          }
          logEvent({ event: 'chat', ok: true, model: payload.model || null, attempts, latencyMs, tokens: usage && usage.total_tokens, degraded: degraded.slice() });
          state.lastError = null;
          return {
            status: 200,
            body: {
              ok: true, provider, model: payload.model || null, requestedModel: wanted,
              keySource: source, content, toolCalls, contentFromReasoning,
              finishReason: choice ? choice.finish_reason || null : null,
              usage, latencyMs, attempts, degraded: degraded.slice(),
              discoveryError: discovery
            }
          };
        }
        const status = res.status;
        const text = redact(await safeText(res), key).slice(0, 1200);
        lastErr = { status, text };
        const lower = text.toLowerCase();
        // A model the account cannot use: switch down the preference order.
        const modelProblem = status === 404 || (status === 400 && /(model|engine).*(not found|not available|unavailable|does not exist|not supported|unknown)/.test(lower)) || /model .*not found|unknown model|invalid model/.test(lower);
        if (modelProblem && modelSwitches < 2 && switchModel()) {
          continue;
        }
        // A model without tool support or without JSON mode: remove just the
        // unsupported parameter and retry, keeping the other one.
        if (status === 400 && (payload.tools || payload.response_format)) {
          if (payload.tools && /(tool|function)/.test(lower)) {
            degraded.push('tools'); delete payload.tools; delete payload.tool_choice;
            if (attempts < maxAttempts) continue;
          } else if (payload.response_format && /(response_format|json)/.test(lower)) {
            degraded.push('json-mode'); delete payload.response_format;
            if (attempts < maxAttempts) continue;
          }
        }
        if (status === 429 || status >= 500 || status === 408) {
          if (attempts < maxAttempts) { await sleep(retryAfterMs(res, attempts - 1)); continue; }
        }
        // A transient gateway failure (502/503/504) that outlasted the retry
        // budget: if another listed model is available, give it one chance.
        if ((status === 502 || status === 503 || status === 504) && modelSwitches < 1 && switchModel()) {
          if (attempts >= maxAttempts) attempts = maxAttempts - 1;
          continue;
        }
        break;
      } catch (e) {
        const timedOut = e && e.name === 'AbortError';
        lastErr = { status: 0, text: timedOut ? providerLabel + ' request timed out after ' + timeoutMs + 'ms' : redact(e && e.message ? e.message : e, key) };
        if (attempts < maxAttempts) { await sleep(Math.min(maxRetryAfterMs, retryBaseMs * Math.pow(2, attempts - 1))); continue; }
        break;
      }
    }

    state.failures++;
    state.lastError = redact(lastErr ? (lastErr.text || 'HTTP ' + lastErr.status) : providerLabel + ' request failed', key);
    logEvent({ event: 'chat', ok: false, model: payload.model || null, attempts, error: state.lastError });
    const rawStatus = lastErr && lastErr.status ? lastErr.status : 0;
    const code = rawStatus === 401 || rawStatus === 403 ? 'auth' : rawStatus === 404 ? 'model' : rawStatus === 429 ? 'rate-limit' : rawStatus === 408 || rawStatus === 0 ? 'timeout' : 'upstream';
    return {
      status: rawStatus === 400 ? 400 : 502,
      body: { ok: false, provider, code, error: state.lastError, attempts, model: payload.model || null, upstreamStatus: rawStatus }
    };
  }

  function handle(req, res, urlObject) {
    const url = urlObject || new URL(req.url, 'http://localhost');
    const send = (r) => {
      if (res.writableEnded) return;
      res.writeHead(r.status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(r.body));
    };
    const headerKey = req.headers && (req.headers['x-aigameria-key'] || req.headers['x-nvidia-key']) ? String(req.headers['x-aigameria-key'] || req.headers['x-nvidia-key']) : '';
    let job;
    if (req.method === 'GET' && url.pathname === '/api/ai/health') job = Promise.resolve(health(headerKey));
    else if (req.method === 'GET' && url.pathname === '/api/ai/models') job = models(headerKey);
    else if (req.method === 'GET' && url.pathname === '/api/ai/log') job = Promise.resolve({ status: 200, body: { ok: true, calls: state.calls, failures: state.failures, logs: state.logs.slice(-20) } });
    else if (req.method === 'POST' && url.pathname === '/api/ai/chat') {
      job = readBody(req).then((text) => {
        let body;
        try { body = JSON.parse(text || '{}'); } catch (e) { return { status: 400, body: { ok: false, provider, code: 'bad-request', error: 'Invalid JSON body.' } }; }
        return chat(body, headerKey);
      });
    } else job = Promise.resolve({ status: 404, body: { ok: false, code: 'not-found', error: 'Unknown AI endpoint.' } });
    return Promise.resolve(job)
      .then(send)
      .catch((e) => send({ status: (e && e.status) || 500, body: { ok: false, provider, code: (e && e.code) || 'server', error: redact(e && e.message ? e.message : e, envKey()) } }));
  }

  return {
    baseUrl, timeoutMs, maxAttempts, rateLimitPerMin, maxCalls, allowClientKey,
    state,
    health, models, chat, handle,
    logs: () => state.logs.slice()
  };
}
