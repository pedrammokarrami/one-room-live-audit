import { test, expect } from '@playwright/test';
import http from 'node:http';
import { createAiProxy, chooseModel, redact, MODEL_PREFERENCES, DEFAULT_NVIDIA_BASE_URL } from '../../tools/ai-proxy.mjs';

/* Server-side NVIDIA proxy tests against a local NVIDIA stub.

   These run in Node (no browser, no network, no secret): a local HTTP server
   plays the NVIDIA OpenAI-compatible API, and the proxy is pointed at it. They
   cover model discovery and fallback, retries, timeouts, rate limiting, budget,
   redaction and request validation. They are stub tests of the proxy's real
   HTTP code — the live NVIDIA connection is covered separately. */

async function startStub(handler) {
  const calls = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      let json = null;
      try { json = body ? JSON.parse(body) : null; } catch (e) { json = null; }
      const entry = { method: req.method, url: req.url, headers: req.headers, body: json };
      calls.push(entry);
      handler(entry, res, calls.length);
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  return {
    url: 'http://127.0.0.1:' + port + '/v1', port, calls,
    close: () => new Promise(r => { if (server.closeAllConnections) server.closeAllConnections(); server.close(r); })
  };
}

function json(res, status, body, headers = {}) {
  res.writeHead(status, Object.assign({ 'content-type': 'application/json' }, headers));
  res.end(JSON.stringify(body));
}

const KEY = 'test-secret-key-0123456789';

test('model preference: the best available model in the account list is chosen, with a fallback order', () => {
  expect(DEFAULT_NVIDIA_BASE_URL).toBe('https://integrate.api.nvidia.com/v1');
  expect(chooseModel(['a', MODEL_PREFERENCES[2], MODEL_PREFERENCES[0]], null)).toBe(MODEL_PREFERENCES[0]);
  expect(chooseModel(['a', MODEL_PREFERENCES[3]], null)).toBe(MODEL_PREFERENCES[3]);
  expect(chooseModel(['some/other-model'], null)).toBe('some/other-model');
  expect(chooseModel(['requested/model', 'other'], 'requested/model')).toBe('requested/model');
  expect(chooseModel([], null)).toBeNull();
  const r = redact('failed with key ' + KEY + ' and header Bearer abcdefghijklmnop', KEY);
  expect(r).not.toContain(KEY);
  expect(r).not.toContain('nvapi-');
});

test('health, model discovery and a real chat request through the proxy, without the key in any response', async () => {
  const stub = await startStub((entry, res) => {
    if (entry.url === '/v1/models') return json(res, 200, { data: [{ id: 'other/model' }, { id: 'nvidia/llama-3.3-nemotron-super-49b-v1.5' }, { id: 'meta/llama-3.3-70b-instruct' }] });
    if (entry.url === '/v1/chat/completions') return json(res, 200, {
      choices: [{ message: { role: 'assistant', content: '{"answer":"ok"}', tool_calls: [{ id: 't1', type: 'function', function: { name: 'test.run', arguments: '{}' } }] }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 }
    });
    return json(res, 404, { error: 'not found' });
  });
  try {
    const proxy = createAiProxy({ apiKey: KEY, baseUrl: stub.url, retryBaseMs: 5, maxRetryAfterMs: 20 });
    const h = proxy.health();
    expect(h.body.configured).toBe(true);
    expect(h.body.keySource).toBe('env');
    expect(JSON.stringify(h.body)).not.toContain(KEY);
    expect(h.body.limits.timeoutMs).toBeGreaterThan(1000);
    expect(h.body.limits.budget).toBeGreaterThan(0);

    const models = await proxy.models();
    expect(models.status).toBe(200);
    expect(models.body.model).toBe('nvidia/llama-3.3-nemotron-super-49b-v1.5');
    expect(models.body.models).toContain('meta/llama-3.3-70b-instruct');
    expect(models.body.preferred).toEqual(MODEL_PREFERENCES);
    expect(JSON.stringify(models.body)).not.toContain(KEY);
    expect(stub.calls[0].headers.authorization).toBe('Bearer ' + KEY);

    const chat = await proxy.chat({ messages: [{ role: 'user', content: 'hello' }], max_tokens: 64 }, '');
    expect(chat.status).toBe(200);
    expect(chat.body.ok).toBe(true);
    expect(chat.body.model).toBe('nvidia/llama-3.3-nemotron-super-49b-v1.5');
    expect(chat.body.content).toBe('{"answer":"ok"}');
    expect(chat.body.toolCalls).toEqual([{ id: 't1', name: 'test.run', arguments: '{}' }]);
    expect(chat.body.usage.total_tokens).toBe(18);
    expect(JSON.stringify(chat.body)).not.toContain(KEY);
    expect(stub.calls[1].body.model).toBe('nvidia/llama-3.3-nemotron-super-49b-v1.5');
  } finally { await stub.close(); }
});

test('retries transient failures, falls back to another model when one is unavailable, and degrades tool parameters', async () => {
  let transientLeft = 2;
  const stub = await startStub((entry, res) => {
    if (entry.url === '/v1/models') return json(res, 200, { data: [{ id: MODEL_PREFERENCES[0] }, { id: MODEL_PREFERENCES[1] }] });
    if (entry.url === '/v1/chat/completions') {
      if (/retry-me/.test(JSON.stringify(entry.body))) {
        if (transientLeft > 0) {
          const n = transientLeft--;
          return n === 2 ? json(res, 503, { error: 'temporarily unavailable' }, { 'retry-after': '0' })
            : json(res, 429, { error: 'too many requests' }, { 'retry-after': '0' });
        }
        return json(res, 200, { choices: [{ message: { content: 'done after retries' }, finish_reason: 'stop' }], usage: { total_tokens: 5 } });
      }
      if (/missing-model/.test(entry.body.model || '')) return json(res, 404, { error: 'model not found' });
      if (Array.isArray(entry.body.tools) && entry.body.tools.length) return json(res, 400, { error: 'tools are not supported by this model' });
      return json(res, 200, { choices: [{ message: { content: 'done' }, finish_reason: 'stop' }], usage: { total_tokens: 5 } });
    }
    return json(res, 404, { error: 'not found' });
  });
  try {
    const proxy = createAiProxy({ apiKey: KEY, baseUrl: stub.url, retryBaseMs: 5, maxRetryAfterMs: 20, retries: 2 });
    const ok = await proxy.chat({ messages: [{ role: 'user', content: 'retry-me please' }] }, '');
    expect(ok.status).toBe(200);
    expect(ok.body.content).toBe('done after retries');
    expect(ok.body.attempts).toBe(3);
    expect(proxy.state.failures).toBe(0);

    // A requested model the account does not have: switch to the next preferred one.
    const model = await proxy.chat({ model: 'vendor/missing-model', messages: [{ role: 'user', content: 'hello' }] }, '');
    expect(model.status).toBe(200);
    expect(model.body.model).not.toBe('vendor/missing-model');
    expect(model.body.model).toBe(MODEL_PREFERENCES[0]);
    expect(model.body.degraded.some(d => /^model:/.test(d))).toBe(true);
    expect(model.body.attempts).toBe(2);

    // A model that rejects `tools`: retry once without them.
    const degraded = await proxy.chat({ messages: [{ role: 'user', content: 'hello' }], tools: [{ type: 'function', function: { name: 'test.run', parameters: {} } }] }, '');
    expect(degraded.status).toBe(200);
    expect(degraded.body.degraded).toContain('tools');
    expect(degraded.body.attempts).toBe(2);
  } finally { await stub.close(); }
});

test('timeouts, auth errors, redaction, invalid requests and missing key are handled with real error codes', async () => {
  const stub = await startStub((entry, res) => {
    if (entry.url === '/v1/models') return json(res, 200, { data: [{ id: MODEL_PREFERENCES[0] }] });
    if (entry.url === '/v1/chat/completions') {
      if (/hang/.test(JSON.stringify(entry.body))) return; // never answer
      if (/auth/.test(JSON.stringify(entry.body))) return json(res, 401, { error: 'invalid api key ' + KEY });
      return json(res, 500, { error: 'boom with ' + KEY });
    }
    return json(res, 404, { error: 'not found' });
  });
  try {
    const proxy = createAiProxy({ apiKey: KEY, baseUrl: stub.url, timeoutMs: 60, retries: 1, retryBaseMs: 5, maxRetryAfterMs: 20 });
    const timeout = await proxy.chat({ messages: [{ role: 'user', content: 'hang please' }] }, '');
    expect(timeout.status).toBe(502);
    expect(timeout.body.code).toBe('timeout');
    expect(timeout.body.error).toContain('timed out');
    expect(timeout.body.attempts).toBe(2);

    const auth = await proxy.chat({ messages: [{ role: 'user', content: 'auth please' }] }, '');
    expect(auth.status).toBe(502);
    expect(auth.body.code).toBe('auth');
    expect(auth.body.error).not.toContain(KEY);
    expect(auth.body.error).toContain('redacted');
    expect(JSON.stringify(proxy.logs())).not.toContain(KEY);

    const upstream = await proxy.chat({ messages: [{ role: 'user', content: 'fail please' }] }, '');
    expect(upstream.status).toBe(502);
    expect(upstream.body.code).toBe('upstream');
    expect(upstream.body.error).not.toContain(KEY);

    const bad = await proxy.chat({ messages: 'not an array' }, '');
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('bad-request');

    const noKey = createAiProxy({ apiKey: '', baseUrl: stub.url, allowClientKey: false });
    const nk = await noKey.chat({ messages: [{ role: 'user', content: 'hi' }] }, '');
    expect(nk.status).toBe(503);
    expect(nk.body.code).toBe('no-key');
    expect((await noKey.models()).status).toBe(503);
    expect(noKey.health().body.configured).toBe(false);

    // A runtime-injected key header is accepted only when no env key is set and never stored.
    const clientKey = createAiProxy({ apiKey: '', baseUrl: stub.url });
    const h = clientKey.health('runtime-key-1234567890');
    expect(h.body.configured).toBe(true);
    expect(h.body.keySource).toBe('request');
    expect(JSON.stringify(h.body)).not.toContain('runtime-key-1234567890');
  } finally { await stub.close(); }
});

test('local rate limit, request budget and the HTTP endpoints enforce limits and redact output', async () => {
  const stub = await startStub((entry, res) => {
    if (entry.url === '/v1/models') return json(res, 200, { data: [{ id: MODEL_PREFERENCES[0] }] });
    if (entry.url === '/v1/chat/completions') return json(res, 200, { choices: [{ message: { content: 'ok ' + KEY }, finish_reason: 'stop' }], usage: { total_tokens: 3 } });
    return json(res, 404, { error: 'not found' });
  });
  let server;
  try {
    const proxy = createAiProxy({ apiKey: KEY, baseUrl: stub.url, rateLimitPerMin: 2, maxCalls: 3, retryBaseMs: 5 });
    const first = await proxy.chat({ messages: [{ role: 'user', content: '1' }] }, '');
    expect(first.status).toBe(200);
    // The upstream echoing the key must not leak it to the client.
    expect(JSON.stringify(first.body)).not.toContain(KEY);
    const second = await proxy.chat({ messages: [{ role: 'user', content: '2' }] }, '');
    expect(second.status).toBe(200);
    const limited = await proxy.chat({ messages: [{ role: 'user', content: '3' }] }, '');
    expect(limited.status).toBe(429);
    expect(limited.body.code).toBe('rate-limit');
    // Budget is separate from the per-minute window.
    const budgetProxy = createAiProxy({ apiKey: KEY, baseUrl: stub.url, rateLimitPerMin: 100, maxCalls: 1, retryBaseMs: 5 });
    expect((await budgetProxy.chat({ messages: [{ role: 'user', content: '1' }] }, '')).status).toBe(200);
    const over = await budgetProxy.chat({ messages: [{ role: 'user', content: '2' }] }, '');
    expect(over.status).toBe(429);
    expect(over.body.code).toBe('budget');
    expect(budgetProxy.health().body.limits.used).toBe(1);
    expect(budgetProxy.health().body.limits.remaining).toBe(0);

    // The HTTP wrapper: JSON in, redacted JSON out, oversized body rejected.
    const httpProxy = createAiProxy({ apiKey: KEY, baseUrl: stub.url, rateLimitPerMin: 50, maxCalls: 10, retryBaseMs: 5 });
    server = http.createServer((req, res) => httpProxy.handle(req, res));
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    const health = await fetch(base + '/api/ai/health').then(r => r.json());
    expect(health.ok).toBe(true);
    expect(health.configured).toBe(true);
    expect(JSON.stringify(health)).not.toContain(KEY);
    const chat = await fetch(base + '/api/ai/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'user', content: 'via http' }] }) }).then(r => r.json());
    expect(chat.ok).toBe(true);
    expect(JSON.stringify(chat)).not.toContain(KEY);
    const big = await fetch(base + '/api/ai/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'user', content: 'x'.repeat(200 * 1024) }] }) });
    expect([400, 413]).toContain(big.status);
    const unknown = await fetch(base + '/api/ai/nope');
    expect(unknown.status).toBe(404);
  } finally {
    if (server) await new Promise(r => server.close(r));
    await stub.close();
  }
});
