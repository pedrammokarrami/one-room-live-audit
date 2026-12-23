import { test, expect } from '@playwright/test';
import { boot } from './helpers.js';

/* Live NVIDIA acceptance — runs only when NVIDIA_API_KEY is configured on the
   server (environment variable) and the Playwright server (`tools/serve.mjs`)
   was started with it. In CI without the secret these tests skip and are
   reported as BLOCKED; they never fake an NVIDIA response. */

const HAS_KEY = !!process.env.NVIDIA_API_KEY;

test.describe.configure({ mode: 'serial' });

test('NVIDIA live: model discovery and a real chat completion through the server proxy', async ({ request }) => {
  test.skip(!HAS_KEY, 'NVIDIA_API_KEY is not set in this environment — live NVIDIA test is BLOCKED');
  test.setTimeout(120000);
  const health = await request.get('/api/ai/health');
  expect(health.ok()).toBe(true);
  const h = await health.json();
  expect(h.configured).toBe(true);
  expect(h.keySource).toBe('env');
  expect(JSON.stringify(h)).not.toContain('nvapi-');

  const modelsRes = await request.get('/api/ai/models');
  expect(modelsRes.ok()).toBe(true);
  const models = await modelsRes.json();
  expect(models.ok).toBe(true);
  expect(models.model).toBeTruthy();
  expect(Array.isArray(models.models)).toBe(true);
  expect(models.models.length).toBeGreaterThan(0);
  console.log('NVIDIA LIVE MODELS ' + JSON.stringify({ model: models.model, count: models.count, first: models.models.slice(0, 8) }));

  const chatRes = await request.post('/api/ai/chat', {
    data: { messages: [{ role: 'system', content: 'Reply with a single JSON object.' }, { role: 'user', content: 'Return {"status":"ok","sum":2+2} as JSON.' }], temperature: 0, max_tokens: 80 }
  });
  expect(chatRes.ok()).toBe(true);
  const chat = await chatRes.json();
  expect(chat.ok).toBe(true);
  expect(chat.model).toBeTruthy();
  expect(typeof chat.content).toBe('string');
  expect(chat.content.length).toBeGreaterThan(0);
  expect(chat.usage && chat.usage.total_tokens).toBeGreaterThan(0);
  expect(chat.attempts).toBeGreaterThanOrEqual(1);
  expect(JSON.stringify(chat)).not.toContain('nvapi-');
  console.log('NVIDIA LIVE CHAT ' + JSON.stringify({ model: chat.model, attempts: chat.attempts, latencyMs: chat.latencyMs, tokens: chat.usage && chat.usage.total_tokens, content: chat.content.slice(0, 160) }));
});

test('NVIDIA live: ONE_ROOM connects to NVIDIA and a real AI run executes the controlled repository', async ({ page }) => {
  test.skip(!HAS_KEY, 'NVIDIA_API_KEY is not set in this environment — live NVIDIA test is BLOCKED');
  test.setTimeout(900000);
  await boot(page, 'low');
  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    R.switchInstant('startup', 'all');
    R.work.reset();
    const ai = await R.work.connectAi();
    const res = await R.work.aiRun('Fix the pricing discount rounding defect in the controlled repository src/pricing.js and run its test suite.');
    const task = res.tasks[0] ? R.work.task(res.tasks[0].id) : null;
    return {
      ai: { configured: ai.configured, model: ai.model, keySource: ai.keySource },
      ok: res.ok, status: res.status, fallback: res.fallback, model: res.model,
      plan: res.plan ? res.plan.steps.map(s => s.tool) : [],
      verification: res.verification ? res.verification.pass : null,
      report: res.report ? { source: res.report.source, ok: res.report.ok } : null,
      taskStatus: task ? task.status : null,
      test: task ? ((task.toolCalls.filter(c => c.tool === 'test.run').pop() || {}).result || null) : null,
      errors: R.errors
    };
  });
  expect(r.errors).toEqual([]);
  expect(r.ai.configured).toBe(true);
  expect(r.ai.model).toBeTruthy();
  expect(r.ok, 'the live NVIDIA run must complete on real tool results').toBe(true);
  expect(r.status).toBe('completed');
  expect(r.verification).toBe(true);
  expect(r.taskStatus).toBe('completed');
  expect(r.plan).toContain('code.patch');
  expect(r.plan).toContain('test.run');
  expect(r.test && r.test.pass).toBe(true);
  console.log('NVIDIA LIVE WORKFORCE ' + JSON.stringify({ model: r.ai.model, plan: r.plan, verification: r.verification, report: r.report, taskStatus: r.taskStatus }));
});
