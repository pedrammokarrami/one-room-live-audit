/* =========================================================
   STARTUP WORLD — rooms, company identity and shared seed knowledge

   One company (Petros Labs) inside the same ONE ROOM shell. The six rooms are
   departments of the `startupworld` identity and reuse the existing room
   builders (ceo, lab, product, marketing, finance, support), so the building,
   lighting, furniture kit, navigation, seats and screens stay the ones ONE
   ROOM already validates. Nothing in the original four identities changes.
   ========================================================= */

export const STARTUP_WORLD_ROOMS = [
  {
    id: 'ceo', num: '01', name: 'CEO & Strategy Office', short: 'CEO Office', builder: 'ceo',
    accent: '#f2c987', screenKind: 'ceo', screenTitle: 'Startup Command', screenSub: 'CEO & STRATEGY OFFICE',
    tagline: 'Company command · strategic bets · board view · founder decisions',
    description: 'The quiet corner where the whole company is decided: a founder desk facing the room, an executive wall distilling every signal, and a private lounge for the conversations that never make it into a dashboard.',
    heroTitle: 'Startup Command Wall', heroDesc: 'Vision, priorities, runway and the live state of all six rooms. Engage it to move from the company overview to the board pack and the founder watchlist.',
    metrics: [['Rooms', '6'], ['World leads', '9'], ['Active tasks', 'live'], ['Runway', '24 months']]
  },
  {
    id: 'rnd', num: '02', name: 'AI & Software R&D Lab', short: 'R&D Lab', builder: 'lab',
    accent: '#52dfd1', screenKind: 'neural', screenTitle: 'AI & Software R&D', screenSub: 'FOUNDATION MODELS & PRODUCT ENGINEERING',
    tagline: 'Research benches · model field · robotics bay · software prototyping',
    description: 'A cold-lit laboratory where evaluation, software and embodied trials share one bench. The research wall watches model confidence while the engineering desk turns validated ideas into shippable prototypes.',
    heroTitle: 'Model Field', heroDesc: 'Confidence, latency and drift for the products in discovery. Engage it to advance the evaluation cycle and expose the next candidate.',
    metrics: [['Model confidence', '96.2%'], ['Eval suite', '184 tasks'], ['Latency', '8.2ms'], ['Align score', '0.94']],
    extra: { secondaryKind: 'research', secondaryTitle: 'Prototype Telemetry', secondarySub: 'PHOTONICS ARRAY' }
  },
  {
    id: 'product', num: '03', name: 'Product & Design Studio', short: 'Product Studio', builder: 'product',
    accent: '#79aaff', screenKind: 'design', screenTitle: 'Product Studio', screenSub: 'PRODUCT MANAGEMENT, UX & DESIGN',
    tagline: 'Product workstations · UX atelier · design wall · physical prototypes',
    description: 'Where product decisions become something a person can hold. Dual-monitor workstations sit beside a collaboration table, a living artboard wall and shelves of printed prototypes waiting for their first user test.',
    heroTitle: 'Design Wall', heroDesc: 'Artboards, product specs and usability signals on one wall. Engage it to move between the active product spec, the system view and engineering velocity.',
    metrics: [['Usability', '94.2'], ['Product bets', '2 in discovery'], ['Prototype', 'v4 ready'], ['Velocity', '+18%']],
    extra: { secondaryKind: 'code', secondaryTitle: 'Spec Console', secondarySub: 'PRODUCT BUILD PIPELINE' }
  },
  {
    id: 'marketing', num: '04', name: 'Marketing & Growth Studio', short: 'Growth Studio', builder: 'marketing',
    accent: '#ff839d', screenKind: 'growth', screenTitle: 'Growth Command', screenSub: 'MARKETING & GROWTH STUDIO',
    tagline: 'Market research · positioning · campaign studio · growth analytics',
    description: 'Part editorial studio, part war room. Content is produced under softboxes, growth curves climb the wall and every market signal is turned into positioning the rest of the company can act on.',
    heroTitle: 'Growth Wall', heroDesc: 'Pipeline, channels, market segments and conversion in one view. Engage it to switch between acquisition, positioning and the launch calendar.',
    metrics: [['Qualified pipeline', '48.9k'], ['Growth', '+18.6%'], ['Engagement', '6.8%'], ['Top channel', 'Organic']],
    extra: { secondaryKind: 'brand', secondaryTitle: 'Brand Studio', secondarySub: 'LAUNCH CAMPAIGN' }
  },
  {
    id: 'finance', num: '05', name: 'Finance & Business Office', short: 'Finance Office', builder: 'finance',
    accent: '#e7bf6a', screenKind: 'finance', screenTitle: 'Finance Command', screenSub: 'FINANCE & BUSINESS OPERATIONS',
    tagline: 'Budget planning · unit economics · runway · resource allocation',
    description: 'Discipline with a long view. A wide finance bench handles the close, a glass planning board maps capital allocation, and the operations wall keeps runway and throughput honest for every product decision.',
    heroTitle: 'Finance Wall', heroDesc: 'Cash flow, budget envelopes, runway and cost per product bet in real time. Engage it to move between the capital plan, monthly close and resource throughput.',
    metrics: [['MRR', '$214.8K'], ['Burn', '$86.4K'], ['Runway', '24 months'], ['Plan', 'On track']],
    extra: { secondaryKind: 'ops', secondaryTitle: 'Operations Grid', secondarySub: 'RESOURCE PLAN' }
  },
  {
    id: 'support', num: '06', name: 'Customer Success Center', short: 'Customer Success', builder: 'support',
    accent: '#66d6b1', screenKind: 'tickets', screenTitle: 'Customer Success', screenSub: 'ONBOARDING, SUPPORT & VOICE OF CUSTOMER',
    tagline: 'Support desks · onboarding playbooks · ticket wall · customer feedback',
    description: 'The calm centre of the company. Success leads work heads-up at a bank of desks under acoustic clouds while a live ticket wall and SLA ring keep every customer promise moving toward resolution.',
    heroTitle: 'Customer Wall', heroDesc: 'Open conversations, onboarding progress, escalations and product feedback in one view. Engage it to move the queue forward and watch the SLA ring respond.',
    metrics: [['First response', '1m 48s'], ['SLA health', '93.7%'], ['CSAT', '4.92 / 5'], ['Pilot accounts', '12']],
    extra: { secondaryKind: 'tickets', secondaryTitle: 'Escalation Board', secondarySub: 'PRIORITY CUSTOMER QUEUE' }
  }
];

export const STARTUP_WORLD_IDENTITY = {
  id: 'startupworld', index: 'V', roman: 'V', navLabel: 'Startup World', name: 'Unified Startup World',
  chapterKicker: 'UNIFIED STARTUP WORLD',
  tagline: 'One company. Six rooms. One shared brain.',
  overline: 'THE PETROS STARTUP WORLD', deptWord: 'rooms', allTitle: 'The Whole Startup World',
  allSub: 'Six rooms, one shared company brain and one autonomous team. The complete startup.',
  accent: '#f2c987', accentSoft: '#ffe4c4', accentRgb: '242,201,135', arch: 'startupworld',
  lighting: {
    // Stylized diorama daylight: a stronger, lower sun for long shadows, calmer
    // fill and IBL, warm practicals and a simple graphic sky.
    exposure: 0.92, sunColor: '#ffe0bd', sunIntensity: 2.7, sunPos: [14, 9.5, -23], sunDir: [0.36, 0.28, -0.89],
    hemiSky: '#cbd9ef', hemiGround: '#5b4a3a', hemiIntensity: 0.32, ambientColor: '#fff0e0', ambient: 0.022,
    rectColor: '#ffe4c4', rectN: 6.4, rectE: 4.2, coveColor: '#ffd6b0', coveIntensity: 13.5, bounceColor: '#ffe3c8', bounceIntensity: 10,
    skyTop: '#6f92b5', skyHorizon: '#ffd8ae', skyBottom: '#69625a', skySun: '#fff0dc', skyCloud: '#f2e3d0', cloudAmt: 0.18,
    fogColor: '#cdbda9', fogDensity: 0.0018, cityLight: 0.12, cityTint: '#8e8a84', cityGlow: '#e8d2b8',
    envIntensity: 0.8, shaftColor: '#ffe4c6', shaftOpacity: 0.055, dustColor: '#ffe9d2', dustOpacity: 0.28
  },
  suitColors: ['#243c63', '#333842', '#5a382a', '#3f4e5a', '#2e2f36'],
  shirtColors: ['#f2ede4', '#e9dfd2', '#f5f1ea', '#e8ddd0', '#f1ece4'],
  depts: STARTUP_WORLD_ROOMS.map((r) => ({
    id: r.id, num: r.num, name: r.name, short: r.short, builder: r.builder, accent: r.accent,
    tagline: r.tagline, description: r.description, screenKind: r.screenKind, screenTitle: r.screenTitle,
    screenSub: r.screenSub, heroTitle: r.heroTitle, heroDesc: r.heroDesc, metrics: r.metrics,
    extra: r.extra || {}
  }))
};

/* Fresh copy of the company's shared memory seed. Every NPC reads these slices
   through StartupOrg.contextFor(role); no NPC keeps a private copy. */
export function defaultSharedState() {
  return {
    company: { name: 'Petros Labs', stage: 'Seed to Series A', founded: 2024, headquarters: 'One Room — Startup World', northStar: 'Weekly active teams running real work with Petros' },
    vision: 'Make every small team feel like a company with a world-class AI workforce.',
    mission: 'Ship trustworthy AI products that turn scattered company knowledge into coordinated, measurable action.',
    businessPlan: {
      year: 2027, focus: 'Land two paid pilots for the Atlas workflow suite while protecting the core Desk product.',
      arrTarget: '$3.2M', arrCurrent: '$1.86M', growthTarget: '22% QoQ', runwayMonths: 24,
      bets: [
        { id: 'bet-1', title: 'Atlas Copilot for product discovery', status: 'validate', owner: 'project-manager' },
        { id: 'bet-2', title: 'One Room virtual workplace', status: 'expand', owner: 'ux-designer' },
        { id: 'bet-3', title: 'Customer success automation', status: 'pilot', owner: 'customer-success-lead' }
      ]
    },
    products: [
      { id: 'petros-desk', name: 'Petros Desk', status: 'live', owner: 'customer-success-lead', customers: 42, arr: '$1.24M', summary: 'Customer operations workspace with shared inbox, SLAs and onboarding playbooks.' },
      { id: 'atlas', name: 'Atlas Copilot', status: 'beta', owner: 'project-manager', customers: 8, arr: '$0.48M', summary: 'An AI copilot that turns team knowledge into tasks, decisions and verified work.' },
      { id: 'pulse', name: 'Pulse Analytics', status: 'design', owner: 'data-scientist', customers: 3, arr: '$0.14M', summary: 'Retention and product telemetry with weekly executive briefings.' }
    ],
    customers: {
      segments: ['Series A SaaS teams (20–120 people)', 'Product studios and agencies', 'Customer operations teams'],
      designPartners: ['Northwind Labs', 'Kite & Harbor', 'Vela Health', 'Monument Studio'],
      pipeline: { qualified: 48900, trials: 64, paidPilots: 12, winRate: 0.34, nps: 61 },
      topRequests: ['one shared company memory across tools', 'auditable AI decisions', 'faster onboarding for new teams']
    },
    market: {
      category: 'AI-native work management for small companies',
      competitors: ['Notion AI', 'ClickUp Brain', 'Linear + agents'],
      differentiation: 'A shared organization brain with memory, autonomous specialists and real task/evidence execution.',
      risks: ['enterprise trust and data permissions', 'price pressure from bundled suites', 'model cost volatility']
    },
    budget: {
      currency: 'USD', monthlyBurn: 86400, runwayMonths: 24, arr: 1860000,
      newProductEnvelope: 150000, monthlyDepartmentBudgets: { ceo: 8000, rnd: 52000, product: 16000, marketing: 18000, finance: 7000, support: 14000 },
      note: 'Any new product decision above $150k needs CEO approval; pilots should be funded from the new-product envelope.'
    },
    resources: {
      headcount: 9, openRoles: 2, cloudCreditsMonthly: 6500, designPartnersAvailable: 4,
      sprintCapacityWeeks: 6, constraint: 'Focus on one new product bet per quarter; R&D has capacity for a 6-week feasibility and prototype.'
    },
    priorities: [
      { id: 'P-1', rank: 1, title: 'Validate and scope one new product bet with all six rooms', owner: 'ceo', status: 'active' },
      { id: 'P-2', rank: 2, title: 'Raise qualified pipeline for paid pilots', owner: 'marketing-lead', status: 'active' },
      { id: 'P-3', rank: 3, title: 'Protect gross margin and keep runway above 18 months', owner: 'finance-lead', status: 'active' },
      { id: 'P-4', rank: 4, title: 'Turn pilot feedback into onboarding playbooks', owner: 'customer-success-lead', status: 'active' }
    ],
    decisions: [
      { id: 'D-1', title: 'Use one shared organisation brain with role-scoped access', owner: 'ceo', status: 'approved', rationale: 'Every specialist reads the same facts; personal memory stays private.', at: '2026-12-01' },
      { id: 'D-2', title: 'Keep successful product bets inside a $150k discovery envelope', owner: 'ceo', status: 'approved', rationale: 'Protects 24 months of runway while two pilots are validated.', at: '2026-12-10' }
    ],
    documents: [
      { id: 'DOC-1', title: 'Petros operating principles', owner: 'ceo', tags: ['company', 'principles'], summary: 'Write decisions down, attach evidence, name one owner, and tell the customer the truth quickly.' },
      { id: 'DOC-2', title: 'Atlas pilot success criteria', owner: 'project-manager', tags: ['product', 'atlas', 'pilot'], summary: 'A pilot succeeds when a team closes three real tasks per week through the shared brain with zero unverified claims.' },
      { id: 'DOC-3', title: 'Customer onboarding playbook v2', owner: 'customer-success-lead', tags: ['customer', 'onboarding'], summary: 'Onboarding runs in five days: import knowledge, invite the team, configure one workflow, run a live task, review outcomes.' },
      { id: 'DOC-4', title: 'Budget guardrails', owner: 'finance-lead', tags: ['finance', 'budget'], summary: 'New product discovery is capped at $150k and must state monthly run-rate impact before approval.' }
    ],
    knowledge: []
  };
}

/* Which slices of the shared company memory each role is allowed to read. */
export const ROLE_ACCESS = {
  ceo: ['vision', 'mission', 'businessPlan', 'products', 'customers', 'market', 'budget', 'resources', 'priorities', 'decisions', 'documents'],
  'project-manager': ['vision', 'mission', 'businessPlan', 'products', 'customers', 'market', 'resources', 'priorities', 'decisions', 'documents'],
  'finance-lead': ['vision', 'mission', 'businessPlan', 'products', 'customers', 'market', 'budget', 'resources', 'priorities', 'decisions', 'documents'],
  'marketing-lead': ['vision', 'mission', 'products', 'customers', 'market', 'priorities', 'decisions', 'documents'],
  'ai-researcher': ['vision', 'mission', 'products', 'businessPlan', 'resources', 'priorities', 'decisions', 'documents'],
  'software-engineer': ['vision', 'mission', 'products', 'resources', 'priorities', 'decisions', 'documents'],
  'ux-designer': ['vision', 'mission', 'products', 'customers', 'priorities', 'decisions', 'documents'],
  '3d-artist': ['vision', 'mission', 'products', 'priorities', 'decisions', 'documents'],
  'customer-success-lead': ['vision', 'mission', 'products', 'customers', 'priorities', 'decisions', 'documents']
};

export { STARTUP_WORLD_ROOMS as STARTUP_ROOMS };
