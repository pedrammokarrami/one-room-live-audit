/* =========================================================
   STARTUP BLUEPRINT — dynamic, API-driven startup configuration

   The one-time AIGAMERIA analysis is stored as JSON and becomes the single
   source for rooms, staff, roles, behaviour, workflows, tasks, equipment and
   AI capabilities. This module normalises that JSON into the exact shape the
   existing character/runtime/UI modules consume and applies it to the live
   exported startup tables, without hardcoding a second copy of the startup.
   ========================================================= */
import { defaultSharedState, ROLE_ACCESS, STARTUP_WORLD_ROOMS, STARTUP_WORLD_IDENTITY } from './data.js';
import { STARTUP_STAFF, STARTUP_STAFF_MAP, STARTUP_ROOM_ROLES, STARTUP_ROOM_STAFF, STARTUP_ROLE_TO_ROOM } from './roster.js';
import { registerRolePermissions } from '../character/work/tools.js';
import { applyCustomSkills } from '../character/skills.js';

export const BLUEPRINT_VERSION = 1;
export const BLUEPRINT_STORAGE_KEY = 'oneRoom.startup.blueprint.v1';
export const BLUEPRINT_ATTEMPT_KEY = 'oneRoom.startup.blueprint.attempt.v1';

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const str = (v, max = 800) => { const s = String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').trim(); return s.length > max ? s.slice(0, max - 1) + '…' : s; };
const list = (v) => (Array.isArray(v) ? v : (v === undefined || v === null || v === '' ? [] : [v]));
const strList = (v, max = 24, len = 300) => list(v).map((x) => str(typeof x === 'object' && x ? (x.text || x.title || x.name || JSON.stringify(x)) : x, len)).filter(Boolean).slice(0, max);
const num = (v, fallback) => { const n = Number(v); return Number.isFinite(n) ? n : fallback; };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const slug = (v, fallback = 'item') => {
  let s = String(v === undefined || v === null ? '' : v).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  return s || fallback;
};
const hex = (v, fallback) => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v).toLowerCase() : fallback);

const SEED_ROOMS = clone(STARTUP_WORLD_ROOMS);
const SEED_STAFF = clone(STARTUP_STAFF);
const SEED_SHARED = defaultSharedState();
const SEED_ACCESS = clone(ROLE_ACCESS);
const SEED_MEM = {};

export const ALLOWED_MODELS = [
  'Business_Male_01', 'Business_Male_02', 'Business_Male_03', 'Business_Male_04', 'Business_Male_05', 'Business_Male_06',
  'Business_Female_01', 'Business_Female_02', 'Business_Female_03', 'Business_Female_04'
];
export const ACCESS_SECTIONS = ['vision', 'mission', 'businessPlan', 'products', 'customers', 'market', 'budget', 'resources', 'priorities', 'decisions', 'documents'];
const ACCESSORY_LIST = ['badge', 'glasses', 'tablet', 'clipboard', 'notebook', 'camera', 'calculator', 'headset', 'swatch', 'mug', 'wrench', 'wristband', 'pen', 'toolbelt'];
const GESTURES = ['Present', 'Interact', 'Talk', 'Listen'];
const WORK_ANIMS = ['SitType', 'SitIdle', 'Type', 'Idle'];
const IDLE_ANIMS = ['SitIdle', 'Idle', 'SitType'];
const SCHEDULE_KINDS = ['focus', 'review', 'consult', 'break', 'visit'];
const SCREEN_KINDS = ['ceo', 'neural', 'research', 'design', 'growth', 'brand', 'finance', 'ops', 'tickets', 'support', 'strategy', 'people', 'code', 'wellbeing'];

const BUILDER_CATALOG = {
  ceo: { label: 'Executive Office', screenKind: 'ceo', screenTitle: 'Startup Command', screenSub: 'EXECUTIVE OFFICE', heroTitle: 'Command Wall', heroDesc: 'Vision, priorities, runway and live state. Engage it to review the board pack.', accent: '#f2c987', metrics: [['Runway', '24 months'], ['Priorities', '4 active'], ['Rooms', '6'], ['Decisions', 'live']], extra: { secondaryKind: 'strategy', secondaryTitle: 'Board Pack', secondarySub: 'DECISIONS & RISKS' } },
  lab: { label: 'R&D Lab', screenKind: 'neural', screenTitle: 'AI & Software R&D', screenSub: 'FOUNDATION MODELS & PRODUCT ENGINEERING', heroTitle: 'Model Field', heroDesc: 'Confidence, latency and drift. Engage it to advance the evaluation cycle.', accent: '#52dfd1', metrics: [['Model confidence', '96.2%'], ['Eval suite', '184 tasks'], ['Latency', '8.2ms'], ['Align score', '0.94']], extra: { secondaryKind: 'research', secondaryTitle: 'Prototype Telemetry', secondarySub: 'PHOTONICS ARRAY' } },
  product: { label: 'Product Studio', screenKind: 'design', screenTitle: 'Product Studio', screenSub: 'PRODUCT MANAGEMENT, UX & DESIGN', heroTitle: 'Design Wall', heroDesc: 'Artboards, product specs and usability signals on one wall.', accent: '#79aaff', metrics: [['Usability', '94.2'], ['Product bets', '2 in discovery'], ['Prototype', 'v4 ready'], ['Velocity', '+18%']], extra: { secondaryKind: 'code', secondaryTitle: 'Spec Console', secondarySub: 'PRODUCT BUILD PIPELINE' } },
  marketing: { label: 'Growth Studio', screenKind: 'growth', screenTitle: 'Growth Command', screenSub: 'MARKETING & GROWTH STUDIO', heroTitle: 'Growth Wall', heroDesc: 'Pipeline, channels, market segments and conversion in one view.', accent: '#ff839d', metrics: [['Qualified pipeline', '48.9k'], ['Growth', '+18.6%'], ['Engagement', '6.8%'], ['Top channel', 'Organic']], extra: { secondaryKind: 'brand', secondaryTitle: 'Brand Studio', secondarySub: 'LAUNCH CAMPAIGN' } },
  finance: { label: 'Finance Office', screenKind: 'finance', screenTitle: 'Finance Command', screenSub: 'FINANCE & BUSINESS OPERATIONS', heroTitle: 'Finance Wall', heroDesc: 'Cash flow, budget envelopes, runway and cost per product bet in real time.', accent: '#e7bf6a', metrics: [['MRR', '$214.8K'], ['Burn', '$86.4K'], ['Runway', '24 months'], ['Plan', 'On track']], extra: { secondaryKind: 'ops', secondaryTitle: 'Operations Grid', secondarySub: 'RESOURCE PLAN' } },
  support: { label: 'Customer Success', screenKind: 'tickets', screenTitle: 'Customer Success', screenSub: 'ONBOARDING, SUPPORT & VOICE OF CUSTOMER', heroTitle: 'Customer Wall', heroDesc: 'Open conversations, onboarding progress, escalations and product feedback.', accent: '#66d6b1', metrics: [['First response', '1m 48s'], ['SLA health', '93.7%'], ['CSAT', '4.92 / 5'], ['Pilot accounts', '12']], extra: { secondaryKind: 'tickets', secondaryTitle: 'Escalation Board', secondarySub: 'PRIORITY CUSTOMER QUEUE' } },
  sales: { label: 'Sales Office', screenKind: 'growth', screenTitle: 'Revenue Command', screenSub: 'SALES & BUSINESS DEVELOPMENT', heroTitle: 'Revenue Wall', heroDesc: 'Pipeline, deal desk and forecast in one view.', accent: '#e6906c', metrics: [['Pipeline', 'live'], ['Win rate', '34%'], ['Cycle', '21 days'], ['Forecast', 'on track']], extra: { secondaryKind: 'growth', secondaryTitle: 'Deal Desk', secondarySub: 'ENTERPRISE PIPELINE' } },
  hr: { label: 'People & Talent', screenKind: 'people', screenTitle: 'Talent Wall', screenSub: 'PEOPLE & CULTURE', heroTitle: 'Talent Wall', heroDesc: 'Candidate pipeline, team pulse and culture signals.', accent: '#d3a889', metrics: [['Open roles', '2'], ['Team pulse', '86%'], ['Interviews', '6 today'], ['Offers', '2']], extra: { secondaryKind: 'people', secondaryTitle: 'Wellbeing Studio', secondarySub: 'TEAM PULSE' } },
  meeting: { label: 'Conference Room', screenKind: 'strategy', screenTitle: 'Conference Wall', screenSub: 'MEETING & PRESENTATION', heroTitle: 'Conference Wall', heroDesc: 'Agenda, active speaker and shared meeting notes.', accent: '#cfb48a', metrics: [['Agenda items', '4'], ['Attendees', '6'], ['Decisions', '2'], ['Follow-ups', '3']], extra: { secondaryKind: 'strategy', secondaryTitle: 'Notes Board', secondarySub: 'MEETING OUTPUT' } },
  strategy: { label: 'Strategy Studio', screenKind: 'strategy', screenTitle: 'Strategy Wall', screenSub: 'STRATEGY & PLANNING', heroTitle: 'Opportunity Map', heroDesc: 'Roadmap, opportunity matrix and thesis in sync.', accent: '#e8b77a', metrics: [['Bets', '3'], ['Signals', '148'], ['Confidence', 'high'], ['Review', 'weekly']], extra: { secondaryKind: 'strategy', secondaryTitle: 'Idea Boards', secondarySub: 'OPEN BETS & SIGNALS' } }
};

const BUILDER_ALIASES = [
  [/rnd|lab|research|engineering|tech/i, 'lab'],
  [/product|design|ux/i, 'product'],
  [/market|growth|content|brand/i, 'marketing'],
  [/sales|revenue|bd/i, 'sales'],
  [/finance|account|money/i, 'finance'],
  [/support|success|service/i, 'support'],
  [/people|talent|hr|recruit/i, 'hr'],
  [/meeting|conference|board/i, 'meeting'],
  [/strategy|executive|ceo|founder|office/i, 'ceo']
];

function resolveBuilder(rawBuilder, roomName, used, idx) {
  const direct = slug(rawBuilder, '');
  if (direct && BUILDER_CATALOG[direct]) return direct;
  const text = String(rawBuilder || '') + ' ' + String(roomName || '');
  for (const [re, key] of BUILDER_ALIASES) if (re.test(text)) return key;
  const order = ['ceo', 'lab', 'product', 'marketing', 'finance', 'support', 'sales', 'hr', 'meeting', 'strategy'];
  for (const key of order) if (!used.has(key)) return key;
  return order[idx % order.length];
}

function normalizeMetrics(raw, fallback) {
  const arr = Array.isArray(raw) ? raw.filter(Array.isArray).slice(0, 4).map((x) => [str(x[0], 48), str(x[1], 48)]) : [];
  if (arr.length >= 4) return arr.slice(0, 4);
  const pool = arr.concat(fallback || [['Status', 'live'], ['Focus', 'active'], ['Quality', 'monitored'], ['Cadence', 'daily']]);
  while (pool.length < 4) pool.push(['Metric', '—']);
  return pool.slice(0, 4);
}

function defaultBlueprint() {
  const rooms = SEED_ROOMS.map((r) => ({
    id: r.id, num: r.num, name: r.name, short: r.short, builder: r.builder, accent: r.accent,
    tagline: r.tagline, description: r.description, screenKind: r.screenKind, screenTitle: r.screenTitle,
    screenSub: r.screenSub, heroTitle: r.heroTitle, heroDesc: r.heroDesc, metrics: normalizeMetrics(r.metrics, []),
    extra: clone(r.extra || {}), equipment: [], tools: [], objects: [], aiCapabilities: [], workflows: []
  }));
  const staff = SEED_STAFF.map((p, i) => ({
    id: p.id, name: p.name, profession: p.profession, title: p.startupTitle || p.title,
    startupTitle: p.startupTitle || p.title, startupRoom: p.startupRoom, seniority: p.seniority || 'lead',
    pronouns: p.pronouns || 'they/them', expertise: clone(p.expertise || []), responsibilities: clone(p.staffResponsibility || []),
    goals: clone(p.goals || []), knowledge: clone(p.knowledge || []), personality: clone(p.personality || {}),
    persona: clone(p.persona || {}), behaviour: clone(p.behaviour || {}), schedule: clone(p.schedule || []),
    relationships: clone(p.relationships || []), voice: clone(p.voice || {}), systemPrompt: p.systemPrompt || '',
    access: clone(SEED_ACCESS[p.id] || ['vision', 'mission', 'priorities', 'products', 'documents']),
    signature: clone(p.signature || null)
  }));
  const shared = clone(SEED_SHARED);
  return normalizeBlueprint({
    meta: { generatedAt: null, provider: 'local-default', model: null, promptVersion: 'startup-blueprint-fallback-v1' },
    company: shared.company, vision: shared.vision, mission: shared.mission,
    businessModel: { valueProposition: shared.mission, customerSegments: shared.customers.segments, revenueStreams: ['SaaS subscription'], channels: ['direct', 'design partners'] },
    businessPlan: shared.businessPlan, executiveStructure: { decisionRights: ['CEO approves new product bets', 'Finance validates budget'], meetingCadence: ['weekly leadership review'], reportingLines: [] },
    marketing: { positioning: 'AI-native work management', segments: shared.customers.segments, channels: ['organic', 'partners'], campaigns: [], brandVoice: 'clear, calm, credible', metrics: [] },
    sales: { motion: 'design-partner pilots', pipelineStages: ['qualified', 'trial', 'paid pilot', 'customer'], pricingTiers: [], objections: [], metrics: [] },
    branding: { identity: 'Petros Labs', visualDirection: 'brass, walnut, glass, calm editorial', assets: [], guidelines: [] },
    product: { vision: shared.vision, products: shared.products, roadmap: [], metrics: [] },
    technology: { architecture: ['browser workspace', 'shared task graph', 'AI provider bridge'], tools: [], security: [], aiCapabilities: [] },
    finance: { revenueModel: 'subscription', budgetLines: [], controls: [], kpis: [] },
    operations: { workflows: [], cadence: ['daily standup', 'weekly review'], tools: [], sla: [] },
    kpis: [], risks: [], documents: shared.documents,
    rooms, staff, workflows: [], tasks: [], processes: [], equipment: [], capabilities: { active: [], future: [] }, futureRequirements: [],
    shared: shared
  }, { fallback: true });
}

function normalizeRoom(raw, idx, usedBuilders) {
  const r = raw && typeof raw === 'object' ? raw : {};
  let id = slug(r.id || r.key || r.name, 'room-' + (idx + 1));
  let n = 2; let unique = id;
  while (usedBuilders.ids.has(unique)) unique = id + '-' + (n++);
  id = unique; usedBuilders.ids.add(id);
  const builder = resolveBuilder(r.builder, r.name, usedBuilders.builders, idx);
  usedBuilders.builders.add(builder);
  const cat = BUILDER_CATALOG[builder] || BUILDER_CATALOG.support;
  const name = str(r.name || r.title || cat.label, 120);
  const short = str(r.short || r.shortName || name.split(/[&:—·–-]/)[0].trim(), 32);
  const screenKind = SCREEN_KINDS.includes(r.screenKind) ? r.screenKind : (SCREEN_KINDS.includes(r.screen && r.screen.kind) ? r.screen.kind : cat.screenKind);
  const rawExtra = r.extra && typeof r.extra === 'object' ? r.extra : {};
  return {
    id, num: str(r.num || String(idx + 1).padStart(2, '0'), 6), name, short, builder,
    accent: hex(r.accent || (r.screen && r.screen.accent), cat.accent),
    tagline: str(r.tagline || r.subtitle || cat.label + ' within the startup', 220),
    description: str(r.description || r.purpose || r.tagline || cat.heroDesc || '', 600),
    screenKind,
    screenTitle: str(r.screenTitle || (r.screen && r.screen.title) || cat.screenTitle, 80),
    screenSub: str(r.screenSub || (r.screen && r.screen.subtitle) || cat.screenSub, 100),
    heroTitle: str(r.heroTitle || cat.heroTitle, 80),
    heroDesc: str(r.heroDesc || r.description || cat.heroDesc, 400),
    metrics: normalizeMetrics(r.metrics || (r.screen && r.screen.metrics), cat.metrics),
    extra: Object.assign({}, clone(cat.extra || {}), rawExtra),
    equipment: strList(r.equipment || r.objects || r.tools || r.furniture, 30, 120),
    tools: strList(r.tools, 24, 100),
    objects: strList(r.objects, 24, 100),
    aiCapabilities: strList(r.aiCapabilities || r.ai, 20, 160),
    workflows: strList(r.workflows || r.processes, 20, 120)
  };
}

function pickTemplate(bpStaff, idx, roomId, usedModels) {
  const byId = SEED_STAFF.find((p) => p.id === bpStaff.id) || null;
  const sameRoom = SEED_STAFF.find((p) => p.startupRoom === roomId) || null;
  return byId || sameRoom || SEED_STAFF[idx % SEED_STAFF.length] || {};
}

function normalizePersona(rawPersona, template, idx, roomId, usedModels) {
  const p = rawPersona && typeof rawPersona === 'object' ? rawPersona : {};
  const t = template.persona || SEED_STAFF[idx % SEED_STAFF.length].persona || {};
  let model = String(p.model || t.model || '').trim();
  if (!ALLOWED_MODELS.includes(model) || usedModels.has(model)) {
    const free = ALLOWED_MODELS.find((m) => !usedModels.has(m));
    model = free || (ALLOWED_MODELS.includes(model) ? model : ALLOWED_MODELS[idx % ALLOWED_MODELS.length]);
  }
  usedModels.add(model);
  return {
    model,
    height: clamp(num(p.height, num(t.height, 1.76)), 1.5, 2.0),
    build: clamp(num(p.build, num(t.build, 1.0)), 0.85, 1.15),
    torso: clamp(num(p.torso, num(t.torso, 1.0)), 0.9, 1.1),
    arms: clamp(num(p.arms, num(t.arms, 1.0)), 0.9, 1.1),
    skin: hex(p.skin, hex(t.skin, '#c99a76')),
    hair: hex(p.hair, hex(t.hair, '#2a2018')),
    suit: hex(p.suit, hex(t.suit, '#2f3a48')),
    shirt: hex(p.shirt, hex(t.shirt, '#f2eee8')),
    accent: hex(p.accent, hex(t.accent, '#f2c987')),
    accessories: (strList(p.accessories, 8, 24).filter((x) => ACCESSORY_LIST.includes(x))).concat(
      (!p.accessories && Array.isArray(t.accessories)) ? t.accessories.filter((x) => ACCESSORY_LIST.includes(x)) : []
    ).slice(0, 5)
  };
}

function normalizePersonality(raw, template) {
  const t = template.personality || {};
  const r = raw && typeof raw === 'object' ? raw : {};
  const keys = ['curiosity', 'focus', 'sociability', 'pace', 'diligence', 'precision', 'creativity', 'empathy', 'stress'];
  const defaults = { curiosity: 0.75, focus: 0.8, sociability: 0.6, pace: 0.7, diligence: 0.82, precision: 0.8, creativity: 0.72, empathy: 0.68, stress: 0.3 };
  const out = {};
  for (const k of keys) out[k] = clamp(num(r[k], num(t[k], defaults[k])), 0, 1);
  return out;
}

function normalizeBehavior(raw, template, idx) {
  const t = template.behaviour || {};
  const r = raw && typeof raw === 'object' ? raw : {};
  const focusRaw = Array.isArray(r.focusSeconds) && r.focusSeconds.length >= 2 ? r.focusSeconds : (Array.isArray(t.focusSeconds) ? t.focusSeconds : [34, 60]);
  return {
    workAnim: WORK_ANIMS.includes(r.workAnim) ? r.workAnim : (WORK_ANIMS.includes(t.workAnim) ? t.workAnim : (idx % 3 === 0 ? 'SitIdle' : 'SitType')),
    idleAnim: IDLE_ANIMS.includes(r.idleAnim) ? r.idleAnim : (IDLE_ANIMS.includes(t.idleAnim) ? t.idleAnim : 'SitIdle'),
    gesture: GESTURES.includes(r.gesture) ? r.gesture : (GESTURES.includes(t.gesture) ? t.gesture : ['Present', 'Interact', 'Talk'][idx % 3]),
    focusSeconds: [clamp(num(focusRaw[0], 36), 12, 180), clamp(num(focusRaw[1], 62), 20, 240)],
    walkSpeed: clamp(num(r.walkSpeed, num(t.walkSpeed, 1.18)), 0.95, 1.55),
    consultRange: clamp(num(r.consultRange, num(t.consultRange, 3.4)), 2.0, 7.0)
  };
}

function normalizeSchedule(raw, template, idx) {
  const r = Array.isArray(raw) ? raw : null;
  const src = r && r.length ? r : (Array.isArray(template.schedule) ? template.schedule : []);
  const out = src.map((s, i) => {
    if (!s || typeof s !== 'object') return null;
    const kinds = strList(s.kinds, 4, 20).filter((k) => SCHEDULE_KINDS.includes(k));
    return { label: str(s.label || s.title || 'Work block', 80), weight: clamp(num(s.weight, 1), 0.2, 5), kinds: kinds.length ? kinds : ['focus'] };
  }).filter(Boolean).slice(0, 8);
  if (out.length) return out;
  return [
    { label: 'Focus work', weight: 3, kinds: ['focus'] },
    { label: 'Reviews and hand-offs', weight: 2, kinds: ['review', 'consult'] },
    { label: 'Floor walk', weight: 1, kinds: ['break', 'visit'] }
  ];
}

function normalizeVoice(raw, template, name, idx) {
  const t = template.voice || {};
  const r = raw && typeof raw === 'object' ? raw : {};
  const guessFemale = /\b(she|her|female|woman)\b/i.test(String(raw && raw.pronouns || '') + ' ' + String(template.pronouns || ''));
  const gender = ['male', 'female'].includes(String(r.gender || '').toLowerCase()) ? String(r.gender).toLowerCase() : (t.gender || (guessFemale ? 'female' : (idx % 2 ? 'male' : 'female')));
  const hints = strList(r.hints || template.voice && template.voice.hints, 8, 40);
  return Object.assign({
    lang: 'en-US', pitch: gender === 'female' ? 1.05 : 0.92, rate: 1.0, gender, hints, style: 'clear and direct'
  }, t, r, { gender, hints });
}

function buildStaffProfile(raw, idx, rooms, usedModels, usedStaffIds, staffPool) {
  const r = raw && typeof raw === 'object' ? raw : {};
  let id = slug(r.id || r.role || r.name, 'specialist-' + (idx + 1));
  let n = 2; let unique = id;
  while (usedStaffIds.has(unique)) unique = id + '-' + (n++);
  id = unique; usedStaffIds.add(id);
  const rawRoom = slug(r.startupRoom || r.roomId || r.room, '');
  const room = rooms.find((x) => x.id === rawRoom) || rooms.find((x) => x.name.toLowerCase() === String(r.room || r.startupRoom || '').toLowerCase()) || rooms[idx % rooms.length];
  const template = pickTemplate({ id, startupRoom: room ? room.id : '' }, idx, room ? room.id : '', usedModels);
  const name = str(r.name || template.name || ('Specialist ' + (idx + 1)), 80);
  const parts = name.split(/\s+/);
  const startupTitle = str(r.startupTitle || r.title || r.profession || template.startupTitle || template.title || 'Specialist', 90);
  const persona = normalizePersona(r.persona, template, idx, room ? room.id : '', usedModels);
  const behavior = normalizeBehavior(r.behaviour || r.behavior, template, idx);
  const accessRaw = strList(r.access, ACCESS_SECTIONS.length, 24).filter((x) => ACCESS_SECTIONS.includes(x));
  const access = accessRaw.length ? accessRaw : clone(SEED_ACCESS[id] || SEED_ACCESS[template.id] || ['vision', 'mission', 'businessPlan', 'priorities', 'products', 'documents']);
  const goals = strList(r.goals, 4, 240);
  const expertise = strList(r.expertise || r.skills, 8, 80);
  const responsibilities = strList(r.responsibilities || r.duties, 8, 240);
  const knowledge = strList(r.knowledge || r.notes, 8, 260);
  const systemPrompt = str(r.systemPrompt || r.prompt || [
    'You are ' + name + ', ' + startupTitle + ' at the company.',
    expertise.length ? 'Expertise: ' + expertise.join(', ') + '.' : '',
    responsibilities.length ? 'Responsibilities: ' + responsibilities.join('; ') + '.' : '',
    goals.length ? 'Current goals: ' + goals.join('; ') + '.' : '',
    'Use only the shared organisation context and your private memory; never fabricate numbers, customers or decisions. Keep chat replies to at most 3 sentences and make deliverables concrete and decision-ready.'
  ].filter(Boolean).join(' '), 1200);
  const accessors = persona.accessories;
  const sigRaw = r.signature && typeof r.signature === 'object' ? r.signature : {};
  const staff = {
    id, name, profession: str(r.profession || r.title || startupTitle, 90), callsign: str(r.callsign || (parts[0] || 'TEAM').toUpperCase(), 20),
    title: startupTitle, pronouns: str(r.pronouns || template.pronouns || 'they/them', 24), world: true,
    startupRoom: room ? room.id : (rooms[0] && rooms[0].id) || 'all', startupTitle,
    seniority: str(r.seniority || 'specialist', 40), dept: Object.assign({}, clone(template.dept || {}), { startup: room ? room.id : null, techlab: null, psychology: null, hq: null }),
    persona, personality: normalizePersonality(r.personality, template), expertise, responsibilities,
    knowledge: knowledge.length ? knowledge : goals, goals: goals.length ? goals : ['deliver ' + startupTitle.toLowerCase() + ' outcomes with evidence'],
    schedule: normalizeSchedule(r.schedule, template, idx), behaviour: behavior,
    relationships: [], performance: Object.assign({ quality: 0.86, deliverables: 0, note: '' }, r.performance || {}),
    voice: normalizeVoice(r.voice, template, name, idx), systemPrompt,
    access, signature: { prop: str(sigRaw.prop || (accessors.includes('tablet') ? 'tablet' : accessors.includes('camera') ? 'camera' : 'badge'), 24), gesture: str(sigRaw.gesture || behavior.gesture, 24) }
  };
  const rels = Array.isArray(r.relationships) ? r.relationships : [];
  staff.relationships = rels.map((rel) => ({
    id: slug(rel && (rel.id || rel.role || rel.with), ''),
    kind: str(rel && (rel.kind || rel.type) || 'collaborator', 40),
    topic: str(rel && (rel.topic || rel.note) || 'checks work progress', 160),
    strength: clamp(num(rel && rel.strength, 0.7), 0.1, 1)
  })).filter((rel) => rel.id && rel.id !== id);
  staffPool.push(staff);
  return staff;
}

function normalizeStaff(rawStaff, rooms) {
  const usedModels = new Set();
  const usedIds = new Set();
  const out = [];
  const raw = Array.isArray(rawStaff) ? rawStaff : [];
  const maxPerRoom = {};
  for (const item of raw) {
    if (out.length >= 14) break;
    const roomGuess = slug(item && (item.startupRoom || item.roomId || item.room), '');
    const estimatedRoom = rooms.find((r) => r.id === roomGuess) || rooms[out.length % rooms.length];
    if ((maxPerRoom[estimatedRoom.id] || 0) >= 4) continue;
    const profile = buildStaffProfile(item, out.length, rooms, usedModels, usedIds, out);
    const count = out.filter((p) => p.startupRoom === profile.startupRoom).length;
    if (count > 4) { out.pop(); continue; }
    maxPerRoom[profile.startupRoom] = (maxPerRoom[profile.startupRoom] || 0) + 1;
  }
  if (!out.length) {
    const seeds = SEED_STAFF.slice(0, Math.min(SEED_STAFF.length, Math.max(rooms.length, 8)));
    for (const s of seeds) {
      if (out.length >= 14) break;
      const room = rooms.find((r) => r.id === s.startupRoom) || rooms[out.length % rooms.length];
      buildStaffProfile(Object.assign({}, s, { startupRoom: room.id, access: SEED_ACCESS[s.id] || undefined }), out.length, rooms, usedModels, usedIds, out);
    }
  }
  // Every room needs at least one specialist; fill gaps from unused seed profiles.
  for (const room of rooms) {
    if (out.some((p) => p.startupRoom === room.id)) continue;
    if (out.length >= 14) break;
    const base = SEED_STAFF[out.length % SEED_STAFF.length];
    buildStaffProfile({
      id: room.id + '-lead', name: base.name, profession: base.profession, title: base.startupTitle,
      startupRoom: room.id, persona: base.persona, personality: base.personality, behaviour: base.behaviour,
      schedule: base.schedule, expertise: base.expertise, goals: base.goals, knowledge: base.knowledge,
      systemPrompt: base.systemPrompt, access: SEED_ACCESS[base.id], seniority: 'lead'
    }, out.length, rooms, usedModels, usedIds, out);
  }
  // Resolve relationships against the final ids.
  const ids = new Set(out.map((p) => p.id));
  for (const p of out) {
    p.relationships = (p.relationships || []).filter((rel) => ids.has(rel.id) && rel.id !== p.id).slice(0, 10);
    if (!p.relationships.length) {
      const peers = out.filter((o) => o.id !== p.id && o.startupRoom === p.startupRoom);
      const fallback = peers.length ? peers : out.filter((o) => o.id !== p.id).slice(0, 2);
      p.relationships = fallback.map((o) => ({ id: o.id, kind: 'collaborator', topic: 'coordinates work with ' + o.name, strength: 0.7 }));
    }
  }
  return out;
}

function normalizeShared(raw, blueprint) {
  const d = clone(SEED_SHARED);
  const r = raw && typeof raw === 'object' ? raw : {};
  const company = Object.assign({}, d.company, r.company || {});
  if (!company.name) company.name = 'Petros Labs';
  const bpRaw = r.businessPlan && typeof r.businessPlan === 'object' ? r.businessPlan : {};
  const businessPlan = Object.assign({}, d.businessPlan, bpRaw, {
    arrCurrent: str(bpRaw.arrCurrent || bpRaw.arrCurrent || '—', 32),
    arrTarget: str(bpRaw.arrTarget || '—', 32),
    growthTarget: str(bpRaw.growthTarget || '—', 32),
    runwayMonths: num(bpRaw.runwayMonths, d.businessPlan.runwayMonths),
    milestones: strList(bpRaw.milestones, 12, 220),
    risks: strList(bpRaw.risks, 12, 220)
  });
  const fin = r.finance && typeof r.finance === 'object' ? r.finance : {};
  const budget = Object.assign({}, d.budget, r.budget || {}, {
    monthlyBurn: num((r.budget && r.budget.monthlyBurn), num(bpRaw.monthlyBurn, num(fin.monthlyBurn, d.budget.monthlyBurn))),
    runwayMonths: num((r.budget && r.budget.runwayMonths), num(bpRaw.runwayMonths, num(fin.runwayMonths, d.budget.runwayMonths))),
    newProductEnvelope: num((r.budget && r.budget.newProductEnvelope), num(bpRaw.newProductEnvelope, num(fin.newProductEnvelope, d.budget.newProductEnvelope))),
    note: str((r.budget && r.budget.note) || fin.revenueModel || d.budget.note, 280)
  });
  const bm = r.businessModel && typeof r.businessModel === 'object' ? r.businessModel : {};
  const mkt = r.marketing && typeof r.marketing === 'object' ? r.marketing : {};
  const market = Object.assign({}, d.market, r.market || {}, {
    category: str((r.market && r.market.category) || bm.positioning || mkt.positioning || d.market.category, 180),
    competitors: strList((r.market && r.market.competitors) || bm.competitors, 12, 80).concat([]),
    differentiation: str((r.market && r.market.differentiation) || bm.valueProposition || bm.moat || d.market.differentiation, 300),
    risks: strList((r.market && r.market.risks) || bpRaw.risks || (Array.isArray(r.risks) ? r.risks.map((x) => x && (x.risk || x.title || x)) : []), 12, 180)
  });
  if (!market.competitors.length) market.competitors = d.market.competitors.slice(0, 6);
  const cust = r.customers && typeof r.customers === 'object' ? r.customers : {};
  const customers = Object.assign({}, d.customers, cust, {
    segments: strList(cust.segments || bm.customerSegments || mkt.segments, 10, 140),
    topRequests: strList(cust.topRequests || bpRaw.milestones, 10, 160)
  });
  if (!customers.segments.length) customers.segments = d.customers.segments.slice();
  if (!customers.topRequests.length) customers.topRequests = d.customers.topRequests.slice();
  const productsRaw = r.products || (r.product && (r.product.products || r.product.roadmap)) || [];
  const products = (Array.isArray(productsRaw) ? productsRaw : []).slice(0, 12).map((p, i) => {
    if (typeof p === 'string') return { id: 'product-' + (i + 1), name: p, status: 'planned', owner: '', customers: 0, arr: '—', summary: p };
    const o = p && typeof p === 'object' ? p : {};
    return { id: slug(o.id || o.name, 'product-' + (i + 1)), name: str(o.name || o.title || 'Product ' + (i + 1), 90), status: str(o.status || 'planned', 30), owner: slug(o.owner || '', ''), customers: num(o.customers, 0), arr: str(o.arr || '—', 24), summary: str(o.summary || o.description || '', 300) };
  });
  if (!products.length) products.push(...d.products.map((p) => clone(p)));
  const prioritiesRaw = r.priorities || bpRaw.milestones || [];
  const priorities = (Array.isArray(prioritiesRaw) ? prioritiesRaw : []).slice(0, 8).map((p, i) => {
    if (typeof p === 'string') return { id: 'P-' + (i + 1), rank: i + 1, title: p, owner: 'ceo', status: 'active' };
    const o = p && typeof p === 'object' ? p : {};
    return { id: str(o.id || ('P-' + (i + 1)), 12), rank: i + 1, title: str(o.title || o.name || 'Priority ' + (i + 1), 180), owner: slug(o.owner || '', 'ceo'), status: str(o.status || 'active', 30) };
  });
  if (!priorities.length) priorities.push(...d.priorities.map((p) => clone(p)));
  const decisionsRaw = r.decisions || (r.executiveStructure && r.executiveStructure.decisionRights) || [];
  const decisions = (Array.isArray(decisionsRaw) ? decisionsRaw : []).slice(0, 10).map((x, i) => {
    if (typeof x === 'string') return { id: 'D-' + (i + 1), title: x, owner: 'ceo', status: 'approved', rationale: x, at: new Date().toISOString().slice(0, 10) };
    const o = x && typeof x === 'object' ? x : {};
    return { id: str(o.id || ('D-' + (i + 1)), 12), title: str(o.title || o.name || 'Decision ' + (i + 1), 180), owner: slug(o.owner || '', 'ceo'), status: str(o.status || 'approved', 30), rationale: str(o.rationale || o.detail || '', 240), at: str(o.at || new Date().toISOString().slice(0, 10), 24) };
  });
  if (!decisions.length) decisions.push(...d.decisions.map((x) => clone(x)));
  const docsRaw = r.documents || [];
  const documents = (Array.isArray(docsRaw) ? docsRaw : []).slice(0, 16).map((x, i) => {
    if (typeof x === 'string') return { id: 'DOC-' + (i + 1), title: x, owner: 'ceo', tags: ['company'], summary: x };
    const o = x && typeof x === 'object' ? x : {};
    return { id: str(o.id || ('DOC-' + (i + 1)), 14), title: str(o.title || o.name || 'Document ' + (i + 1), 140), owner: slug(o.owner || '', 'ceo'), tags: strList(o.tags, 6, 30), summary: str(o.summary || o.description || '', 600) };
  });
  if (!documents.length) documents.push(...d.documents.map((x) => clone(x)));
  const vision = str(r.vision || (r.company && r.company.vision) || d.vision, 800);
  const mission = str(r.mission || (r.company && r.company.mission) || bm.valueProposition || d.mission, 800);
  const out = Object.assign({}, d, {
    company: Object.assign({}, company, { vision, mission }),
    vision, mission, businessPlan, budget, market, customers, products, priorities, decisions, documents,
    resources: Object.assign({}, d.resources, r.resources || {}, {
      headcount: Math.max(1, num((r.resources && r.resources.headcount), num((blueprint && blueprint.staff && blueprint.staff.length), d.resources.headcount))),
      constraint: str((r.resources && r.resources.constraint) || (bpRaw.risks && bpRaw.risks[0]) || d.resources.constraint, 300)
    }),
    businessModel: bm, marketing: mkt, sales: r.sales || {}, branding: r.branding || {}, product: r.product || {},
    technology: r.technology || {}, finance: fin, operations: r.operations || {}, executiveStructure: r.executiveStructure || {},
    kpis: Array.isArray(r.kpis) ? r.kpis.slice(0, 24) : [], risks: Array.isArray(r.risks) ? r.risks.slice(0, 20) : [],
    capabilityBlueprint: r.capabilities && typeof r.capabilities === 'object' ? r.capabilities : { active: [], future: [] },
    futureRequirements: Array.isArray(r.futureRequirements) ? r.futureRequirements.slice(0, 30) : []
  });
  return out;
}

function normalizeWorkflows(raw, staff, rooms) {
  const listRaw = Array.isArray(raw) ? raw : [];
  const staffIds = new Set(staff.map((p) => p.id));
  const roomIds = new Set(rooms.map((r) => r.id));
  const matchStaff = (v) => {
    if (v && typeof v === 'object') v = v.id || v.role || v.name;
    const s = slug(v, '');
    if (!s) return null;
    if (staffIds.has(s)) return s;
    const low = String(v || '').toLowerCase();
    const hit = staff.find((p) => p.id === s || p.name.toLowerCase() === low || p.startupTitle.toLowerCase() === low || p.profession.toLowerCase() === low);
    return hit ? hit.id : null;
  };
  const defaultReviewer = (role) => {
    if (staffIds.has('ceo') && role !== 'ceo') return 'ceo';
    if (staffIds.has('project-manager') && role !== 'project-manager') return 'project-manager';
    const other = staff.find((p) => p.id !== role);
    return other ? other.id : role;
  };
  const out = [];
  listRaw.slice(0, 4).forEach((w, wi) => {
    if (!w || typeof w !== 'object') return;
    const stagesRaw = Array.isArray(w.stages) ? w.stages : [];
    const keys = new Set();
    const stages = [];
    stagesRaw.slice(0, 12).forEach((s, si) => {
      if (!s || typeof s !== 'object') return;
      let key = slug(s.key || s.id || s.title, 'stage-' + (si + 1));
      let n = 2; let unique = key;
      while (keys.has(unique)) unique = key + '-' + (n++);
      key = unique; keys.add(key);
      const role = matchStaff(s.role || s.owner || s.assignee) || staff[si % staff.length].id;
      const reviewer = matchStaff(s.reviewer || s.review) || defaultReviewer(role);
      const briefRaw = Array.isArray(s.briefDialogue) ? s.briefDialogue : null;
      const peerRaw = Array.isArray(s.peerDialogue) ? s.peerDialogue : null;
      const pair = (pairRaw, fallbackRole) => {
        if (!pairRaw) return null;
        const a = matchStaff(pairRaw[0]) || role; const b = matchStaff(pairRaw[1]) || fallbackRole;
        return a && b && a !== b ? [a, b] : null;
      };
      const stage = {
        key, title: str(s.title || s.name || 'Stage ' + (si + 1), 140), role,
        reviewer, kind: slug(s.kind || s.type || 'analysis', 'analysis'),
        acceptance: strList(s.acceptance || s.criteria, 6, 220),
        dependsOn: strList(s.dependsOn || s.depends, 6, 40).map((x) => slug(x, '')).filter((x) => keys.has(x)),
        briefDialogue: pair(briefRaw, defaultReviewer(role)),
        peerDialogue: pair(peerRaw, defaultReviewer(role)),
        activity: str(s.activity || '', 40) || null
      };
      if (!stage.acceptance.length) stage.acceptance = ['A concrete deliverable is produced and recorded with evidence', 'An independent reviewer accepts the evidence'];
      stages.push(stage);
    });
    if (!stages.length) return;
    out.push({
      id: str(w.id || ('workflow-' + (wi + 1)), 40), title: str(w.title || w.name || 'Operating workflow', 140),
      goal: str(w.goal || w.objective || w.description || '', 320), stages,
      room: roomIds.has(slug(w.room, '')) ? slug(w.room, '') : (staff.find((p) => p.id === stages[0].role) || {}).startupRoom || ''
    });
  });
  return out;
}

function normalizeTasks(raw, staff, rooms) {
  const listRaw = Array.isArray(raw) ? raw : [];
  const staffIds = new Set(staff.map((p) => p.id));
  const roomIds = new Set(rooms.map((r) => r.id));
  const matchStaff = (v) => {
    const s = slug(v && (v.id || v.role || v.assignee || v), '');
    if (staffIds.has(s)) return s;
    const low = String(v && (v.name || v.role || v) || '').toLowerCase();
    const hit = staff.find((p) => p.name.toLowerCase() === low || p.startupTitle.toLowerCase() === low || p.id === s);
    return hit ? hit.id : (staff[0] ? staff[0].id : null);
  };
  return listRaw.slice(0, 30).map((t, i) => {
    const o = t && typeof t === 'object' ? t : { title: String(t || '') };
    const roomRaw = slug(o.room || o.roomId, '');
    const assignee = matchStaff(o.assignee || o.role || o.owner);
    const p = staff.find((x) => x.id === assignee) || staff[i % staff.length];
    const room = roomIds.has(roomRaw) ? roomRaw : (p ? p.startupRoom : rooms[0].id);
    return {
      id: slug(o.id || 'task-' + (i + 1), 'task-' + (i + 1)), title: str(o.title || o.name || 'Startup task ' + (i + 1), 140),
      objective: str(o.objective || o.brief || o.description || '', 360), assignee: p ? p.id : assignee,
      room, priority: str(o.priority || ['high', 'medium', 'low'][i % 3], 20),
      acceptance: strList(o.acceptance || o.criteria, 5, 200), steps: strList(o.steps, 8, 160)
    };
  }).filter((t) => t.title);
}

function normalizeBlueprint(raw, opts = {}) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const usedBuilders = { ids: new Set(), builders: new Set() };
  let roomsRaw = Array.isArray(r.rooms) ? r.rooms.slice() : (Array.isArray(r.departments) ? r.departments.slice() : []);
  if (!roomsRaw.length) roomsRaw = SEED_ROOMS.map((x) => clone(x));
  let rooms = roomsRaw.slice(0, 10).map((room, i) => normalizeRoom(room, i, usedBuilders));
  if (rooms.length === 5) {
    const fallback = SEED_ROOMS.find((x) => !usedBuilders.ids.has(x.id)) || SEED_ROOMS[0];
    const extra = normalizeRoom(Object.assign({}, fallback, { id: fallback.id + '-ops' }), rooms.length, usedBuilders);
    rooms.push(extra);
  }
  if (!rooms.length) rooms = SEED_ROOMS.map((room, i) => normalizeRoom(room, i, usedBuilders));
  const staff = normalizeStaff(r.staff || r.npcs || r.characters || r.team, rooms);
  const workflows = normalizeWorkflows(r.workflows || r.workflow || [], staff, rooms);
  const tasks = normalizeTasks(r.tasks || r.backlog, staff, rooms);
  const processesRaw = Array.isArray(r.processes) ? r.processes : [];
  const processes = processesRaw.slice(0, 20).map((p, i) => {
    const o = p && typeof p === 'object' ? p : { name: String(p || '') };
    return { id: slug(o.id || 'process-' + (i + 1), 'process-' + (i + 1)), name: str(o.name || o.title || 'Process ' + (i + 1), 140), owner: slug(o.owner || '', ''), trigger: str(o.trigger || '', 180), steps: strList(o.steps, 12, 160), output: str(o.output || '', 220) };
  });
  const equipmentRaw = Array.isArray(r.equipment) ? r.equipment : rooms.map((room) => ({ room: room.id, items: room.equipment }));
  const equipment = equipmentRaw.slice(0, 20).map((e) => {
    if (Array.isArray(e)) return { room: rooms[0].id, items: strList(e, 30, 120) };
    const o = e && typeof e === 'object' ? e : {};
    const room = rooms.find((x) => x.id === slug(o.room || o.roomId || '', '') || x.name.toLowerCase() === String(o.room || '').toLowerCase());
    return { room: room ? room.id : '', items: strList(o.items || o.equipment || o.tools, 30, 120) };
  }).filter((e) => e.items.length);
  const capsRaw = r.capabilities && typeof r.capabilities === 'object' ? r.capabilities : {};
  const futureFromCaps = strList(capsRaw.future, 30, 160);
  const futureRequirements = list(r.futureRequirements).slice(0, 30).map((x, i) => {
    if (typeof x === 'string') return { capability: str(x, 160), why: '', when: 'future', owner: '' };
    const o = x && typeof x === 'object' ? x : {};
    return { capability: str(o.capability || o.name || 'Future capability ' + (i + 1), 160), why: str(o.why || o.reason || '', 260), when: str(o.when || o.phase || 'future', 80), owner: slug(o.owner || '', '') };
  });
  if (!futureRequirements.length) futureRequirements.push(...futureFromCaps.map((x) => ({ capability: x, why: '', when: 'future', owner: '' })));
  const metaRaw = r.meta && typeof r.meta === 'object' ? r.meta : {};
  const blueprint = {
    version: BLUEPRINT_VERSION,
    meta: Object.assign({
      title: str(metaRaw.title || 'Startup Blueprint', 140), industry: str(metaRaw.industry || 'AI-native startup', 120),
      summary: str(metaRaw.summary || r.vision || '', 400), generatedAt: metaRaw.generatedAt || null,
      provider: metaRaw.provider || (opts.fallback ? 'local-default' : 'aigameria'), model: metaRaw.model || null,
      promptVersion: metaRaw.promptVersion || 'startup-blueprint-v1'
    }, metaRaw),
    company: Object.assign({}, clone(SEED_SHARED.company), r.company || {}),
    vision: str(r.vision || (r.company && r.company.vision) || SEED_SHARED.vision, 800),
    mission: str(r.mission || (r.company && r.company.mission) || SEED_SHARED.mission, 800),
    businessPlan: Object.assign({}, clone(SEED_SHARED.businessPlan), r.businessPlan || {}),
    businessModel: r.businessModel && typeof r.businessModel === 'object' ? clone(r.businessModel) : {},
    executiveStructure: r.executiveStructure && typeof r.executiveStructure === 'object' ? clone(r.executiveStructure) : {},
    marketing: r.marketing && typeof r.marketing === 'object' ? clone(r.marketing) : {},
    sales: r.sales && typeof r.sales === 'object' ? clone(r.sales) : {},
    branding: r.branding && typeof r.branding === 'object' ? clone(r.branding) : {},
    product: r.product && typeof r.product === 'object' ? clone(r.product) : {},
    technology: r.technology && typeof r.technology === 'object' ? clone(r.technology) : {},
    finance: r.finance && typeof r.finance === 'object' ? clone(r.finance) : {},
    operations: r.operations && typeof r.operations === 'object' ? clone(r.operations) : {},
    kpis: Array.isArray(r.kpis) ? clone(r.kpis).slice(0, 24) : [],
    risks: Array.isArray(r.risks) ? clone(r.risks).slice(0, 24) : [],
    documents: Array.isArray(r.documents) ? clone(r.documents).slice(0, 24) : [],
    rooms, staff, workflows, tasks, processes, equipment,
    capabilities: { active: strList(capsRaw.active || capsRaw.activeCapabilities, 30, 160), future: futureFromCaps },
    futureRequirements
  };
  blueprint.shared = normalizeShared(r.shared && typeof r.shared === 'object' ? Object.assign({}, r, r.shared) : r, blueprint);
  return blueprint;
}

/* Apply the blueprint to the live startup tables used by the room, NPC cast,
   StartupOrg, UI and layouts. Existing exports are mutated in place so every
   module holding a reference sees the API-driven startup immediately. */
export function applyBlueprintToWorld(blueprint) {
  const bp = normalizeBlueprint(blueprint);
  const rooms = bp.rooms.map((r) => ({
    id: r.id, num: r.num, name: r.name, short: r.short, builder: r.builder, accent: r.accent,
    tagline: r.tagline, description: r.description, screenKind: r.screenKind, screenTitle: r.screenTitle,
    screenSub: r.screenSub, heroTitle: r.heroTitle, heroDesc: r.heroDesc, metrics: r.metrics, extra: r.extra,
    equipment: r.equipment, tools: r.tools, objects: r.objects, aiCapabilities: r.aiCapabilities, workflows: r.workflows
  }));
  STARTUP_WORLD_ROOMS.splice(0, STARTUP_WORLD_ROOMS.length, ...rooms);
  const depts = rooms.map((r) => ({
    id: r.id, num: r.num, name: r.name, short: r.short, builder: r.builder, accent: r.accent,
    tagline: r.tagline, description: r.description, screenKind: r.screenKind, screenTitle: r.screenTitle,
    screenSub: r.screenSub, heroTitle: r.heroTitle, heroDesc: r.heroDesc, metrics: r.metrics, extra: r.extra
  }));
  if (Array.isArray(STARTUP_WORLD_IDENTITY.depts)) STARTUP_WORLD_IDENTITY.depts.splice(0, STARTUP_WORLD_IDENTITY.depts.length, ...depts);
  else STARTUP_WORLD_IDENTITY.depts = depts;
  STARTUP_WORLD_IDENTITY.tagline = 'One company. ' + rooms.length + ' rooms. One shared brain.';
  STARTUP_WORLD_IDENTITY.allSub = rooms.length + ' rooms, one shared company brain and one autonomous team. The complete startup.';
  if (bp.company && bp.company.name) STARTUP_WORLD_IDENTITY.companyName = bp.company.name;

  const staff = bp.staff.map((p) => applyCustomSkills(clone(p)));
  STARTUP_STAFF.splice(0, STARTUP_STAFF.length, ...staff);
  for (const key of Object.keys(STARTUP_STAFF_MAP)) delete STARTUP_STAFF_MAP[key];
  for (const p of STARTUP_STAFF) STARTUP_STAFF_MAP[p.id] = p;
  for (const key of Object.keys(STARTUP_ROOM_ROLES)) delete STARTUP_ROOM_ROLES[key];
  for (const key of Object.keys(STARTUP_ROOM_STAFF)) delete STARTUP_ROOM_STAFF[key];
  for (const key of Object.keys(STARTUP_ROLE_TO_ROOM)) delete STARTUP_ROLE_TO_ROOM[key];
  for (const p of STARTUP_STAFF) {
    if (!STARTUP_ROOM_ROLES[p.startupRoom]) STARTUP_ROOM_ROLES[p.startupRoom] = [];
    STARTUP_ROOM_ROLES[p.startupRoom].push(p.id);
    STARTUP_ROOM_STAFF[p.startupRoom] = STARTUP_ROOM_STAFF[p.startupRoom] || [];
    STARTUP_ROOM_STAFF[p.startupRoom].push(p);
    STARTUP_ROLE_TO_ROOM[p.id] = p.startupRoom;
  }
  for (const room of STARTUP_WORLD_ROOMS) {
    if (!STARTUP_ROOM_ROLES[room.id]) STARTUP_ROOM_ROLES[room.id] = [];
    if (!STARTUP_ROOM_STAFF[room.id]) STARTUP_ROOM_STAFF[room.id] = [];
  }
  for (const key of Object.keys(ROLE_ACCESS)) delete ROLE_ACCESS[key];
  for (const p of STARTUP_STAFF) ROLE_ACCESS[p.id] = (Array.isArray(p.access) && p.access.length ? p.access : ['vision', 'mission', 'businessPlan', 'priorities', 'products', 'documents']).slice();
  // Register the dynamic roles with the shared TaskSystem permission registry.
  const chief = STARTUP_STAFF.find((p) => /ceo|founder|chief executive|owner/i.test((p.startupTitle || '') + ' ' + (p.profession || ''))) || STARTUP_STAFF[0];
  const coordinator = STARTUP_STAFF.find((p) => /product manager|project manager|program manager|operations lead|chief of staff/i.test((p.startupTitle || '') + ' ' + (p.profession || ''))) || STARTUP_STAFF.find((p) => p !== chief) || chief;
  for (const p of STARTUP_STAFF) {
    const title = (p.startupTitle || '') + ' ' + (p.profession || '');
    const isChief = p === chief; const isCoord = p === coordinator;
    const perms = ['repo.read', 'knowledge'];
    if (isChief || isCoord) perms.push('task.assign', 'task.approve', 'task.close', 'task.escalate');
    if (/engineer|developer|software|technical/i.test(title)) perms.push('repo.write', 'test.run', 'git.commit');
    if (/research|data|ai|scien/i.test(title)) perms.push('research', 'data.analyse');
    if (/market|growth|brand|content|design|ux|support|success|customer/i.test(title)) perms.push('research');
    if (/finance|account|cfo|budget/i.test(title)) perms.push('data.analyse');
    registerRolePermissions(p.id, perms, {
      canAssign: isChief || isCoord, canReview: true, canSubtask: true,
      canApprove: isChief || isCoord, canSpend: isChief || /finance|account|cfo/i.test(title), canPublish: isChief
    });
  }
  return bp;
}

export function sharedStateForBlueprint(blueprint) {
  const bp = blueprint && blueprint.shared ? blueprint : normalizeBlueprint(blueprint);
  return normalizeShared(bp, bp);
}

export function readStoredBlueprint(storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  if (!storage) return null;
  try {
    const raw = storage.getItem(BLUEPRINT_STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return null;
    const bp = data.blueprint || data;
    if (!bp || typeof bp !== 'object') return null;
    return { blueprint: bp, savedAt: data.savedAt || null, source: data.source || 'local-storage' };
  } catch (e) { return null; }
}

export function writeStoredBlueprint(blueprint, meta = {}, storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  if (!storage) return false;
  try {
    storage.setItem(BLUEPRINT_STORAGE_KEY, JSON.stringify({
      savedAt: meta.savedAt || new Date().toISOString(), source: meta.source || 'aigameria',
      model: meta.model || null, blueprint
    }));
    return true;
  } catch (e) { return false; }
}

export function markBlueprintAttempt(info = {}, storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  if (!storage) return false;
  try {
    storage.setItem(BLUEPRINT_ATTEMPT_KEY, JSON.stringify(Object.assign({ at: new Date().toISOString() }, info)));
    return true;
  } catch (e) { return false; }
}

export function blueprintAttempted(storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  if (!storage) return false;
  try { return !!storage.getItem(BLUEPRINT_ATTEMPT_KEY); } catch (e) { return false; }
}

export { defaultBlueprint, normalizeBlueprint, normalizeShared, BUILDER_CATALOG };
