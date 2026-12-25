/* =========================================================
   STARTUP BLUEPRINT — one-time AIGAMERIA analysis stored as JSON

   The room calls this endpoint once on first entry. It sends one
   comprehensive prompt to the configured AIGAMERIA chat API, parses the JSON
   blueprint, and stores it on disk (data/startup-blueprint.json). The browser
   also keeps a copy in localStorage; later visits load the saved blueprint and
   never call the model again unless the visitor explicitly asks to re-analyse.

   The key stays on the server (process.env.AIGAMERIA_API_KEY); responses and
   logs never contain it.
   ========================================================= */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_BODY = 512 * 1024;

export const ALLOWED_BUILDERS = ['ceo', 'lab', 'product', 'marketing', 'finance', 'support', 'sales', 'hr', 'meeting', 'strategy'];
export const ALLOWED_MODELS = [
  'Business_Male_01', 'Business_Male_02', 'Business_Male_03', 'Business_Male_04', 'Business_Male_05', 'Business_Male_06',
  'Business_Female_01', 'Business_Female_02', 'Business_Female_03', 'Business_Female_04'
];
const SCREEN_KINDS = ['ceo', 'neural', 'research', 'design', 'growth', 'brand', 'finance', 'ops', 'tickets', 'support', 'strategy', 'people', 'code', 'wellbeing'];
const ACCESS_SECTIONS = ['vision', 'mission', 'businessPlan', 'products', 'customers', 'market', 'budget', 'resources', 'priorities', 'decisions', 'documents'];

function extractJson(text) {
  const s = String(text === undefined || text === null ? '' : text).trim();
  if (!s) return null;
  try { return JSON.parse(s); } catch (e) { /* try fence */ }
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(s);
  if (fence) { try { return JSON.parse(fence[1].trim()); } catch (e) { /* try braces */ } }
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

function readBody(req, limit = MAX_BODY) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0, tooLarge = false;
    req.on('data', (chunk) => { size += chunk.length; if (size > limit) { tooLarge = true; return; } chunks.push(chunk); });
    req.on('end', () => {
      if (tooLarge) reject(Object.assign(new Error('Body is larger than ' + limit + ' bytes'), { status: 413, code: 'too-large' }));
      else resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', reject);
  });
}

function iso() { return new Date().toISOString(); }

const BLUEPRINT_SCHEMA = `{
  "meta": { "title": string, "industry": string, "summary": string },
  "company": { "name": string, "tagline": string, "stage": string, "headquarters": string, "northStar": string, "vision": string, "mission": string },
  "businessModel": { "valueProposition": string, "customerSegments": string[], "revenueStreams": string[], "pricing": string, "costStructure": string[], "channels": string[], "keyPartners": string[], "keyActivities": string[], "keyResources": string[], "moat": string, "unitEconomics": string[] },
  "businessPlan": { "executiveSummary": string, "marketOpportunity": string, "productStrategy": string, "goToMarket": string, "operationsPlan": string, "financialPlan": string, "teamPlan": string, "arrCurrent": string, "arrTarget": string, "growthTarget": string, "runwayMonths": number, "monthlyBurn": number, "newProductEnvelope": number, "milestones": string[], "risks": string[] },
  "executiveStructure": { "decisionRights": string[], "meetingCadence": string[], "reportingLines": [{ "role": string, "reportsTo": string }] },
  "marketing": { "positioning": string, "segments": string[], "channels": string[], "campaigns": string[], "brandVoice": string, "metrics": string[] },
  "sales": { "motion": string, "pipelineStages": string[], "pricingTiers": string[], "objections": string[], "metrics": string[] },
  "branding": { "identity": string, "visualDirection": string, "assets": string[], "guidelines": string[] },
  "product": { "vision": string, "products": [{ "name": string, "status": string, "summary": string, "owner": string }], "roadmap": string[], "metrics": string[] },
  "technology": { "architecture": string[], "tools": string[], "security": string[], "aiCapabilities": string[] },
  "finance": { "revenueModel": string, "budgetLines": string[], "controls": string[], "kpis": string[] },
  "operations": { "workflows": string[], "cadence": string[], "tools": string[], "sla": string[] },
  "kpis": [{ "name": string, "target": string, "owner": string, "cadence": string }],
  "risks": [{ "risk": string, "impact": string, "mitigation": string, "owner": string }],
  "documents": [{ "title": string, "owner": string, "summary": string }],
  "rooms": [{ "id": string, "num": string, "name": string, "short": string, "builder": string, "accent": string, "tagline": string, "description": string, "screenKind": string, "screenTitle": string, "screenSub": string, "heroTitle": string, "heroDesc": string, "metrics": [[string, string]], "equipment": string[], "tools": string[], "objects": string[], "aiCapabilities": string[], "workflows": string[] }],
  "staff": [{ "id": string, "name": string, "profession": string, "title": string, "startupTitle": string, "startupRoom": string, "seniority": string, "pronouns": string, "expertise": string[], "responsibilities": string[], "goals": string[], "knowledge": string[], "personality": { "curiosity": number, "focus": number, "sociability": number, "pace": number, "diligence": number, "precision": number, "creativity": number, "empathy": number, "stress": number }, "persona": { "model": string, "height": number, "build": number, "skin": string, "hair": string, "suit": string, "shirt": string, "accent": string, "accessories": string[] }, "behaviour": { "workAnim": string, "idleAnim": string, "gesture": string, "focusSeconds": [number, number], "walkSpeed": number, "consultRange": number }, "schedule": [{ "label": string, "weight": number, "kinds": string[] }], "relationships": [{ "id": string, "kind": string, "topic": string, "strength": number }], "voice": { "gender": string, "pitch": number, "rate": number, "style": string }, "systemPrompt": string, "access": string[] }],
  "workflows": [{ "id": string, "title": string, "goal": string, "stages": [{ "key": string, "title": string, "role": string, "reviewer": string, "kind": string, "acceptance": string[], "dependsOn": string[], "briefDialogue": [string, string], "peerDialogue": [string, string] }] }],
  "tasks": [{ "id": string, "title": string, "objective": string, "assignee": string, "room": string, "priority": string, "acceptance": string[], "steps": string[] }],
  "processes": [{ "id": string, "name": string, "owner": string, "trigger": string, "steps": string[], "output": string }],
  "equipment": [{ "room": string, "items": string[] }],
  "capabilities": { "active": string[], "future": string[] },
  "futureRequirements": [{ "capability": string, "why": string, "when": string, "owner": string }]
}`;

const SYSTEM_PROMPT = [
  'You are the founding strategist and company architect for AIGAMERIA Petros Labs.',
  'You design complete, investable, operating startups. Your output is the single authoritative blueprint that drives an interactive 3D startup office, its rooms, its AI employees and all of its business workflows.',
  'Analyse the entire venture from first principles: business plan, business model, executive structure, product, technology, marketing, sales, branding, finance, operations, staffing, rooms, equipment, workflows, tasks, KPIs, risks and AI capabilities.',
  'Be concrete, numeric where possible, internally consistent and actionable. Do not produce placeholder text or generic filler.',
  'Return ONE valid JSON object only. No markdown fences, no commentary, no reasoning outside the JSON.'
].join(' ');

function userPrompt(previous) {
  const prev = previous && typeof previous === 'object'
    ? JSON.stringify({
      company: previous.company, businessModel: previous.businessModel, businessPlan: previous.businessPlan,
      rooms: previous.rooms, staff: previous.staff, workflows: previous.workflows, tasks: previous.tasks
    }).slice(0, 24000)
    : '';
  return [
    'Design the complete startup blueprint for AIGAMERIA Petros Labs: an AI-native company that builds and sells an AI workforce / virtual workplace product for small and mid-sized companies.',
    '',
    'The blueprint MUST include every top-level section of this schema (fill every field, use arrays as specified):',
    BLUEPRINT_SCHEMA,
    '',
    'Hard constraints for the live 3D room runtime:',
    '- rooms: 6 to 10 rooms. Every room must have a unique lowercase id, a name, short label, tagline, description, hero title/description, 4 metrics and equipment/tools/objects lists.',
    '- Allowed room builders (pick the closest one for each room): ' + ALLOWED_BUILDERS.join(', ') + '.',
    '- Allowed screen kinds: ' + SCREEN_KINDS.join(', ') + '.',
    '- staff: 8 to 14 specialists, unique lowercase slug ids, at most 4 per room, and every room has at least one specialist. Every staff.startupRoom must equal a room id. Set role ids in workflows and tasks to these exact staff ids.',
    '- staff.persona.model must be one of: ' + ALLOWED_MODELS.join(', ') + '. Give every specialist a different model where possible.',
    '- staff.behaviour.workAnim/idleAnim must be one of SitType, SitIdle, Type, Idle; gesture one of Present, Interact, Talk, Listen; work blocks are short (30-90 s) with realistic variation.',
    '- staff.access must use only these shared-memory sections: ' + ACCESS_SECTIONS.join(', ') + '.',
    '- workflows: 1 to 3 real end-to-end operating workflows. Each workflow has 4 to 10 ordered stages with a staff role, a different reviewer, acceptance criteria, dependencies, and two-person brief/peer dialogues using staff room-mates or collaborators.',
    '- tasks: 8 to 20 concrete initial tasks assigned to valid staff ids, with acceptance criteria and steps.',
    '- capabilities.active lists AI capabilities that should work now; capabilities.future and futureRequirements list capabilities that are not active yet but can be switched on later.',
    '- All human-readable text must be in English. Every room, equipment item and workflow must serve this specific company, not a generic template.',
    '',
    prev ? 'A previous blueprint exists; improve and revise it with the same schema, keeping what is still valid:\n' + prev : 'There is no previous blueprint. Create the initial version.',
    '',
    'Return the JSON object now.'
  ].join('\n');
}

export function createStartupBrain(options = {}) {
  const ai = options.ai || null;
  const env = options.env || process.env;
  const filePath = options.filePath || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'startup-blueprint.json');
  const now = options.now || (() => Date.now());
  const state = { reading: false, analyzing: false, lastAnalysisAt: null, lastError: null, lastModel: null };

  function readFileBlueprint() {
    try {
      if (!fs.existsSync(filePath)) return null;
      const raw = fs.readFileSync(filePath, 'utf8');
      const data = JSON.parse(raw);
      if (!data || typeof data !== 'object') return null;
      if (data.blueprint && typeof data.blueprint === 'object') return { blueprint: data.blueprint, meta: data.meta || data.blueprint.meta || null, savedAt: data.savedAt || null };
      return { blueprint: data, meta: data.meta || null, savedAt: data.savedAt || null };
    } catch (e) { return null; }
  }

  function writeFileBlueprint(blueprint, meta = {}) {
    const savedAt = meta.savedAt || iso();
    const record = {
      kind: 'one-room-startup-blueprint', version: 1, savedAt,
      meta: Object.assign({ provider: 'aigameria', generatedAt: savedAt }, meta),
      blueprint
    };
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      const tmp = filePath + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(record, null, 2), 'utf8');
      fs.renameSync(tmp, filePath);
      return { ok: true, savedAt, file: filePath };
    } catch (e) {
      return { ok: false, error: String(e && e.message ? e.message : e), savedAt };
    }
  }

  function validateBlueprint(bp) {
    if (!bp || typeof bp !== 'object' || Array.isArray(bp)) return { ok: false, error: 'Model reply is not a JSON object' };
    if (!Array.isArray(bp.rooms) || !bp.rooms.length) return { ok: false, error: 'Blueprint has no rooms array' };
    if (!Array.isArray(bp.staff) || !bp.staff.length) return { ok: false, error: 'Blueprint has no staff array' };
    return { ok: true };
  }

  async function analyze(body = {}) {
    const force = !!body.force;
    if (!force) {
      const existing = readFileBlueprint();
      if (existing) return { status: 200, body: { ok: true, cached: true, source: 'saved', savedAt: existing.savedAt, meta: existing.meta, blueprint: existing.blueprint } };
    }
    if (!ai) return { status: 503, body: { ok: false, code: 'no-proxy', error: 'AI proxy is not available on this server.' } };
    const health = ai.health().body;
    if (!health.configured) return { status: 503, body: { ok: false, code: 'no-key', configured: false, error: 'AIGAMERIA_API_KEY is not configured on the server.' } };
    if (state.analyzing) return { status: 409, body: { ok: false, code: 'busy', error: 'Startup analysis is already running.' } };
    state.analyzing = true;
    const started = now();
    try {
      const previous = body.previous && typeof body.previous === 'object' ? body.previous : (body.force ? (readFileBlueprint() || {}).blueprint || null : null);
      const res = await ai.chat({
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userPrompt(previous) }
        ],
        temperature: 0.35,
        max_tokens: 8000
      }, '');
      if (!res || res.status !== 200 || !res.body || !res.body.content) {
        const err = res && res.body ? res.body.error || 'AI request failed' : 'AI request failed';
        state.lastError = err; state.lastAnalysisAt = iso();
        return { status: (res && res.status) || 502, body: { ok: false, code: (res && res.body && res.body.code) || 'upstream', error: err, model: res && res.body ? res.body.model : null } };
      }
      const parsedRaw = extractJson(res.body.content);
      const parsed = parsedRaw && parsedRaw.blueprint && typeof parsedRaw.blueprint === 'object' ? parsedRaw.blueprint : parsedRaw;
      const valid = validateBlueprint(parsed);
      if (!valid.ok) {
        state.lastError = valid.error; state.lastAnalysisAt = iso();
        return { status: 502, body: { ok: false, code: 'invalid-json', error: valid.error, rawPreview: String(res.body.content || '').slice(0, 800), model: res.body.model || null } };
      }
      const generatedAt = iso();
      parsed.meta = Object.assign({ version: 1, title: 'Startup Blueprint', industry: 'AI-native startup' }, parsed.meta || {}, {
        version: 1, schemaVersion: 1, generatedAt, provider: 'aigameria', model: res.body.model || null,
        promptVersion: 'startup-blueprint-v1'
      });
      const meta = Object.assign({}, parsed.meta, { latencyMs: res.body.latencyMs ?? Math.round(now() - started), usage: res.body.usage || null });
      const saved = writeFileBlueprint(parsed, meta);
      state.lastAnalysisAt = generatedAt; state.lastModel = res.body.model || null; state.lastError = null;
      return {
        status: 200,
        body: {
          ok: true, cached: false, source: 'aigameria', model: res.body.model || null,
          latencyMs: meta.latencyMs, usage: res.body.usage || null,
          savedAt: saved.savedAt, persisted: !!saved.ok, persistedError: saved.ok ? null : saved.error,
          blueprint: parsed, meta
        }
      };
    } catch (e) {
      const err = String(e && e.message ? e.message : e);
      state.lastError = err; state.lastAnalysisAt = iso();
      return { status: 502, body: { ok: false, code: 'upstream', error: err } };
    } finally {
      state.analyzing = false;
    }
  }

  function handle(req, res, urlObject) {
    const url = urlObject || new URL(req.url, 'http://localhost');
    const send = (r) => {
      if (res.writableEnded) return;
      try {
        res.writeHead(r.status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        res.end(JSON.stringify(r.body));
      } catch (e) { /* the client may have disconnected while the analysis ran */ }
    };
    let job;
    if (req.method === 'GET' && url.pathname === '/api/startup/blueprint') {
      const existing = readFileBlueprint();
      if (existing) job = Promise.resolve({ status: 200, body: { ok: true, exists: true, source: 'saved', savedAt: existing.savedAt, meta: existing.meta, blueprint: existing.blueprint } });
      else job = Promise.resolve({ status: 200, body: { ok: true, exists: false, source: 'none', blueprint: null } });
    } else if (req.method === 'POST' && url.pathname === '/api/startup/analyze') {
      job = readBody(req).then((text) => {
        let body = {};
        try { body = JSON.parse(text || '{}'); } catch (e) { return { status: 400, body: { ok: false, code: 'bad-request', error: 'Invalid JSON body.' } }; }
        return analyze(body);
      });
    } else if (req.method === 'POST' && url.pathname === '/api/startup/blueprint') {
      job = readBody(req).then((text) => {
        let body = {};
        try { body = JSON.parse(text || '{}'); } catch (e) { return { status: 400, body: { ok: false, code: 'bad-request', error: 'Invalid JSON body.' } }; }
        const bp = body && body.blueprint && typeof body.blueprint === 'object' ? body.blueprint : body;
        const valid = validateBlueprint(bp);
        if (!valid.ok) return { status: 400, body: { ok: false, code: 'bad-blueprint', error: valid.error } };
        const saved = writeFileBlueprint(bp, { provider: (bp.meta && bp.meta.provider) || 'client', model: (bp.meta && bp.meta.model) || null, savedAt: iso() });
        if (!saved.ok) return { status: 500, body: { ok: false, code: 'persist-failed', error: saved.error } };
        return { status: 200, body: { ok: true, savedAt: saved.savedAt } };
      });
    } else if (req.method === 'GET' && url.pathname === '/api/startup/status') {
      const existing = readFileBlueprint();
      job = Promise.resolve({ status: 200, body: { ok: true, configured: !!(ai && ai.health().body.configured), provider: 'aigameria', exists: !!existing, savedAt: existing ? existing.savedAt : null, analyzing: state.analyzing, lastAnalysisAt: state.lastAnalysisAt, lastError: state.lastError, lastModel: state.lastModel } });
    } else job = Promise.resolve({ status: 404, body: { ok: false, code: 'not-found', error: 'Unknown startup endpoint.' } });
    return Promise.resolve(job).then(send).catch((e) => send({ status: (e && e.status) || 500, body: { ok: false, code: (e && e.code) || 'server', error: String(e && e.message ? e.message : e) } }));
  }

  return { filePath, analyze, handle, read: readFileBlueprint, save: writeFileBlueprint, state, prompt: { system: SYSTEM_PROMPT, user: userPrompt } };
}
