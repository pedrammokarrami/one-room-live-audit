/* =========================================================
   ONE ROOM — business configuration data
   Everything that changes between identities/departments lives here.

   Lighting values are physical, not decorative: `sunIntensity` is the direct
   daylight term, `rectN`/`rectE` are the two glazing area sources (nits),
   `coveIntensity` is the artificial cove strip (candela) and `exposure` is the
   filmic exposure the whole room is graded at. The realism engine multiplies
   these by the active quality profile, so one preset drives all three tiers.
   ========================================================= */
import { STARTUP_WORLD_IDENTITY } from './startup/data.js';

const LIGHT = {
  startup: {
    exposure: 0.92, sunColor: '#ffe0bd', sunIntensity: 2.7, sunPos: [14, 9.5, -23], sunDir: [0.36, 0.28, -0.89],
    hemiSky: '#cbd9ef', hemiGround: '#5b4a3a', hemiIntensity: 0.32, ambientColor: '#fff0e0', ambient: 0.022,
    rectColor: '#ffe4c4', rectN: 6.4, rectE: 4.2, coveColor: '#ffd6b0', coveIntensity: 13.5, bounceColor: '#ffe3c8', bounceIntensity: 10,
    skyTop: '#6f92b5', skyHorizon: '#ffd8ae', skyBottom: '#69625a', skySun: '#fff0dc', skyCloud: '#f2e3d0', cloudAmt: 0.18,
    fogColor: '#cdbda9', fogDensity: 0.0018, cityLight: 0.12, cityTint: '#8e8a84', cityGlow: '#e8d2b8',
    envIntensity: 0.8, shaftColor: '#ffe4c6', shaftOpacity: 0.055, dustColor: '#ffe9d2', dustOpacity: 0.28
  },
  techlab: {
    exposure: 0.9, sunColor: '#e9f2ff', sunIntensity: 2.75, sunPos: [15, 11, -20], sunDir: [0.42, 0.34, -0.84],
    hemiSky: '#d3e2f4', hemiGround: '#2f353b', hemiIntensity: 0.34, ambientColor: '#e4efff', ambient: 0.022,
    rectColor: '#e0ecfa', rectN: 7.4, rectE: 5.2, coveColor: '#d7e6f5', coveIntensity: 13, bounceColor: '#d2e2f2', bounceIntensity: 8,
    skyTop: '#7f9fbd', skyHorizon: '#d9e4ea', skyBottom: '#4a535b', skySun: '#f4f9ff', skyCloud: '#e3edf4', cloudAmt: 0.16,
    fogColor: '#aebbc5', fogDensity: 0.002, cityLight: 0.1, cityTint: '#939fa8', cityGlow: '#dbe6ef',
    envIntensity: 0.85, shaftColor: '#dcecff', shaftOpacity: 0.04, dustColor: '#dcefff', dustOpacity: 0.2
  },
  psychology: {
    exposure: 0.93, sunColor: '#fff0d8', sunIntensity: 2.55, sunPos: [-10, 9, -21], sunDir: [-0.36, 0.3, -0.88],
    hemiSky: '#efeadd', hemiGround: '#6b5b49', hemiIntensity: 0.36, ambientColor: '#fff4e6', ambient: 0.024,
    rectColor: '#ffe8ce', rectN: 6.8, rectE: 4.6, coveColor: '#ffd9b4', coveIntensity: 14, bounceColor: '#ffe7cf', bounceIntensity: 10,
    skyTop: '#8aa4b8', skyHorizon: '#f7ddc0', skyBottom: '#746b60', skySun: '#fff1dc', skyCloud: '#f5e8d8', cloudAmt: 0.2,
    fogColor: '#cfc0ad', fogDensity: 0.0018, cityLight: 0.1, cityTint: '#9d978e', cityGlow: '#efd9bc',
    envIntensity: 0.85, shaftColor: '#ffeed6', shaftOpacity: 0.045, dustColor: '#fff2de', dustOpacity: 0.24
  },
  hq: {
    exposure: 0.94, sunColor: '#ffd0a0', sunIntensity: 2.35, sunPos: [12, 7.5, -24], sunDir: [0.34, 0.22, -0.9],
    hemiSky: '#53627c', hemiGround: '#2a211c', hemiIntensity: 0.3, ambientColor: '#ffd9b5', ambient: 0.022,
    rectColor: '#ffd8b0', rectN: 6.4, rectE: 4.4, coveColor: '#ffcb98', coveIntensity: 15, bounceColor: '#ffd8b0', bounceIntensity: 9,
    skyTop: '#33425c', skyHorizon: '#e39a68', skyBottom: '#2b2729', skySun: '#ffbe88', skyCloud: '#8f6f6c', cloudAmt: 0.14,
    fogColor: '#4c4148', fogDensity: 0.0026, cityLight: 0.35, cityTint: '#7f7a79', cityGlow: '#e2b88e',
    envIntensity: 0.82, shaftColor: '#ffc491', shaftOpacity: 0.04, dustColor: '#ffdcb6', dustOpacity: 0.22
  }
};

function dept(o) {
  return Object.assign({
    accent: null, style: 'dark', screenKind: 'strategy', screenTitle: 'Workspace OS', screenSub: 'LIVE OPERATIONS',
    heroTitle: 'Command Surface', heroDesc: 'A living surface that responds to the room and the people inside it.',
    metrics: [['Status', 'Online'], ['Signal', 'Nominal']], extra: {}
  }, o);
}

const STARTUP_DEPTS = [
  dept({
    id: 'strategy', num: '01', name: 'Think Tank & Strategy', short: 'Think Tank', builder: 'strategy',
    tagline: 'Founder workspace · brainstorming lounge · strategy wall · interactive idea boards',
    description: 'A warm, contemplative suite where long-range thinking takes shape. The strategy wall tracks bets, the founder desk holds the plan, and a lounge circle lets the team pressure-test ideas away from the noise.',
    screenKind: 'strategy', screenTitle: 'Strategy Room', screenSub: 'THINK TANK & STRATEGY', accent: '#f09a63',
    heroTitle: 'Strategy Wall', heroDesc: 'A living canvas of opportunity bets, roadmap phases and open decisions. Engage it to cycle between the matrix, the roadmap and the thesis for this quarter.',
    metrics: [['Open bets', '4 active'], ['Thesis confidence', '92%'], ['Ideas captured', '148'], ['Board alignment', 'On track']]
  }),
  dept({
    id: 'product', num: '02', name: 'Product Development', short: 'Product', builder: 'product',
    tagline: 'Design workstations · developers · UI/UX ateliers · prototypes · collaboration',
    description: 'Where ideas become interfaces. Dual-monitor workstations sit beside a broad collaboration table, a design wall of live artboards, and shelves of physical prototypes waiting for their first user test.',
    screenKind: 'design', screenTitle: 'Product Studio', screenSub: 'DESIGN & ENGINEERING', accent: '#79aaff',
    heroTitle: 'Design Wall', heroDesc: 'Artboards, design tokens and usability signals share one wall. Engage it to move from the active layout to the system view and engineering velocity.',
    metrics: [['Usability', '94.2'], ['Sprint', '6 / 8 shipped'], ['Prototype', 'v4 ready'], ['Velocity', '+18%']],
    extra: { secondaryKind: 'code', secondaryTitle: 'Engine Console', secondarySub: 'BUILD PIPELINE' }
  }),
  dept({
    id: 'lab', num: '03', name: 'R&D Lab', short: 'R&D Lab', builder: 'lab',
    tagline: 'Research workstations · AI displays · robotics · experimental prototypes',
    description: 'A controlled field of experiment. The research wall watches model confidence in real time, a robotics bay waits for its next trial, and a glass vitrine holds the photonics prototype that may change the roadmap.',
    screenKind: 'neural', screenTitle: 'AI Research', screenSub: 'R&D LABORATORY', accent: '#46d9d0',
    heroTitle: 'Research Wall', heroDesc: 'Live confidence, experiments and drift signals from the model garden. Engage it to advance the experiment cycle and expose the next candidate.',
    metrics: [['Model confidence', '96.2%'], ['Experiments', '4 running'], ['Latency', '8.2ms'], ['Next review', '14:30']],
    extra: { secondaryKind: 'research', secondaryTitle: 'Prototype Telemetry', secondarySub: 'PHOTONICS ARRAY' }
  }),
  dept({
    id: 'marketing', num: '04', name: 'Marketing & Growth', short: 'Marketing', builder: 'marketing',
    tagline: 'Campaign studio · growth analytics · content creation · brand strategy',
    description: 'Part editorial studio, part war room. Content is shot under softboxes in the corner, growth curves climb across the wall, and a moodboard of the brand keeps every asset unmistakably ours.',
    screenKind: 'growth', screenTitle: 'Growth Command', screenSub: 'MARKETING & GROWTH', accent: '#ff839d',
    heroTitle: 'Growth Wall', heroDesc: 'Pipeline, channels and conversion in one cinematic view. Engage it to switch between acquisition, brand engagement and the campaign calendar.',
    metrics: [['Qualified pipeline', '48.9k'], ['Growth', '+18.6%'], ['Engagement', '6.8%'], ['Top channel', 'Organic']],
    extra: { secondaryKind: 'brand', secondaryTitle: 'Brand Studio', secondarySub: 'CAMPAIGN 04' }
  }),
  dept({
    id: 'sales', num: '05', name: 'Sales & Business Development', short: 'Sales', builder: 'sales',
    tagline: 'Workstations · CRM command · partnership lounge · client meeting space',
    description: 'Momentum, made visible. A CRM wall shows every deal in motion while a round client table and a pair of lounge chairs make the close feel like a conversation rather than a pitch.',
    screenKind: 'crm', screenTitle: 'Revenue Command', screenSub: 'SALES & PARTNERSHIPS', accent: '#e5b15e',
    heroTitle: 'CRM Wall', heroDesc: 'The full revenue picture: pipeline by stage, deals in play and the forecast against plan. Engage it to reveal the next best actions for the week.',
    metrics: [['Pipeline', '$1.42M'], ['Win rate', '34%'], ['Avg. cycle', '26 days'], ['Forecast', '108% of plan']],
    extra: { secondaryKind: 'crm', secondaryTitle: 'Deal Desk', secondarySub: 'ENTERPRISE PIPELINE' }
  }),
  dept({
    id: 'support', num: '06', name: 'Customer Support', short: 'Support', builder: 'support',
    tagline: 'Support agents · ticket dashboards · SLA screens · communication desks',
    description: 'The calm centre of the company. Agents work heads-up at a bank of desks under acoustic clouds, while a live ticket wall and SLA ring keep every customer conversation moving toward resolution.',
    screenKind: 'tickets', screenTitle: 'Support Operations', screenSub: 'CUSTOMER CARE', accent: '#66d6b1',
    heroTitle: 'Ticket Wall', heroDesc: 'Every open conversation, priority and promise in one view. Engage it to move the queue forward and watch the SLA ring respond.',
    metrics: [['First response', '1m 48s'], ['SLA health', '93.7%'], ['CSAT', '4.92 / 5'], ['Agents online', '4']],
    extra: { secondaryKind: 'tickets', secondaryTitle: 'Escalation Board', secondarySub: 'PRIORITY QUEUE' }
  }),
  dept({
    id: 'finance', num: '07', name: 'Finance & Operations', short: 'Finance', builder: 'finance',
    tagline: 'Planning displays · accounting workspace · operations dashboard · resource planning',
    description: 'Discipline with a long view. A wide finance bench handles the ledger, a glass planning board maps capital allocation, and the operations wall keeps the whole machine honest about runway and throughput.',
    screenKind: 'finance', screenTitle: 'Finance Command', screenSub: 'FINANCE & OPERATIONS', accent: '#e7bf6a',
    heroTitle: 'Finance Wall', heroDesc: 'Cash flow, allocation and runway in real time. Engage it to toggle between the capital plan, monthly close and operational throughput.',
    metrics: [['MRR', '$214.8K'], ['Burn', '$86.4K'], ['Runway', '23 months'], ['Plan', 'On track']],
    extra: { secondaryKind: 'ops', secondaryTitle: 'Operations Grid', secondarySub: 'RESOURCE PLAN' }
  }),
  dept({
    id: 'hr', num: '08', name: 'Human Resources & Talent', short: 'People', builder: 'hr',
    tagline: 'Recruitment · interview lounge · employee management · team development',
    description: 'A room built for people to feel considered. A living green wall softens the space, an interview lounge invites candour, and the talent wall shows every candidate and every team’s pulse without reducing anyone to a number.',
    screenKind: 'people', screenTitle: 'People & Talent', screenSub: 'HUMAN RESOURCES', accent: '#d8a6a2',
    heroTitle: 'Talent Wall', heroDesc: 'Candidates in motion alongside the signals that matter: belonging, growth and clarity. Engage it to move to the culture and development view.',
    metrics: [['Headcount', '48'], ['Open roles', '6'], ['Offer accept', '86%'], ['Engagement', '8.2 / 10']],
    extra: { secondaryKind: 'wellbeing', secondaryTitle: 'Wellbeing Studio', secondarySub: 'TEAM PULSE' }
  }),
  dept({
    id: 'meeting', num: '09', name: 'Meeting & Conference', short: 'Meeting', builder: 'meeting',
    tagline: 'Executive table · video conference wall · collaboration · presentation',
    description: 'The room’s shared stage. A long executive table seats eight under linear pendants, a video wall connects remote colleagues at full scale, and a presenter’s mark sits ready for the next all-hands.',
    screenKind: 'meeting', screenTitle: 'Conference Hub', screenSub: 'MEETING & CONFERENCE', accent: '#8ea8ff',
    heroTitle: 'Conference Wall', heroDesc: 'Remote participants, the agenda and the live speaker in one frame. Engage it to advance the agenda and switch the active speaker.',
    metrics: [['Seats', '8'], ['Remote feed', '4K · 24ms'], ['Agenda', '5 items'], ['Next', 'Board review']]
  }),
  dept({
    id: 'ceo', num: '10', name: 'CEO & Founder Office', short: 'CEO Office', builder: 'ceo',
    tagline: 'Premium founder workstation · executive dashboard · business overview · private decision space',
    description: 'A quiet corner with a wide view. The founder’s desk faces the room, an executive wall distils the entire company into a handful of signals, and a private lounge holds the conversations that never make it into a dashboard.',
    screenKind: 'ceo', screenTitle: 'Executive Overview', screenSub: 'CEO & FOUNDER OFFICE', accent: '#f2c987',
    heroTitle: 'Executive Wall', heroDesc: 'Revenue, growth and confidence in one deliberate view. Engage it to move from the company overview to the board pack and the founder’s watchlist.',
    metrics: [['ARR', '$1.86M'], ['Growth', '23% QoQ'], ['Runway', '24 months'], ['Board confidence', '91']]
  })
];

const TECH_DEPTS = [
  dept({
    id: 'ai', num: '01', name: 'AI Research', short: 'AI Research', builder: 'lab',
    tagline: 'Foundation models · evaluation · alignment · inference research',
    description: 'A calm, cold-lit laboratory for model research. Live confidence, latency and drift read-outs sit beside the experiment bench, while the robotics bay stands ready for embodied trials.',
    screenKind: 'neural', screenTitle: 'AI Research', screenSub: 'FOUNDATION MODELS', accent: '#52dfd1',
    heroTitle: 'Model Field', heroDesc: 'A living map of the research model: confidence, experiments and inference latency. Engage it to advance the evaluation cycle.',
    metrics: [['Model confidence', '96.2%'], ['Eval suite', '184 tasks'], ['Latency', '8.2ms'], ['Align score', '0.94']]
  }),
  dept({
    id: 'prototype', num: '02', name: 'Prototyping Studio', short: 'Prototyping', builder: 'product',
    tagline: 'Hardware + software prototypes · CAD · simulation · fabrication',
    description: 'A studio built for the moment an idea becomes tangible. Design screens glow with CAD and simulation output while shelves of printed parts document every iteration.',
    screenKind: 'design', screenTitle: 'Prototype Studio', screenSub: 'DESIGN & FABRICATION', accent: '#5ad8e6',
    heroTitle: 'CAD Wall', heroDesc: 'Parametric models, tolerances and simulation results. Engage it to step through the design review and the fabrication queue.',
    metrics: [['Iterations', '14'], ['Print queue', '3 parts'], ['Tolerance', '±0.05mm'], ['Cycle time', '−22%']]
  }),
  dept({
    id: 'data', num: '03', name: 'Data Observatory', short: 'Data', builder: 'finance',
    tagline: 'Telemetry · model economics · capacity planning · observability',
    description: 'Instrumentation for an intelligent company. Long benches of analysts watch compute cost, throughput and capacity on a wall that moves from capital to cluster in a single glance.',
    screenKind: 'finance', screenTitle: 'Data Observatory', screenSub: 'TELEMETRY & ECONOMICS', accent: '#5ad8e6',
    heroTitle: 'Telemetry Wall', heroDesc: 'Compute spend, throughput and capacity in one view. Engage it to move from cost allocation to cluster health and forecast.',
    metrics: [['GPU util', '78%'], ['Cost / 1k', '$0.41'], ['P95 latency', '82ms'], ['Capacity', 'On plan']]
  }),
  dept({
    id: 'demo', num: '04', name: 'Demo & Validation', short: 'Demo Lab', builder: 'meeting',
    tagline: 'Live demos · customer validation · red-team reviews · design partners',
    description: 'Where prototypes meet the real world. A large validation table and video wall host design-partner reviews, red-team sessions and recorded demos with the people who will use the breakthrough.',
    screenKind: 'meeting', screenTitle: 'Validation Room', screenSub: 'DEMO & RESEARCH REVIEW', accent: '#5ad8e6',
    heroTitle: 'Review Wall', heroDesc: 'Partner panels, demo feeds and the validation agenda. Engage it to advance to the next review block.',
    metrics: [['Partners', '12'], ['Sessions', '5 today'], ['Signal', 'Strong'], ['Next', 'Red-team 16:00']]
  }),
  dept({
    id: 'human', num: '05', name: 'Human Factors', short: 'Human Factors', builder: 'hr',
    tagline: 'Ergonomics · trust research · team science · participatory design',
    description: 'A softer lab inside the technology enterprise. A living moss wall, an interview lounge and a talent wall track how people experience the systems being built down the hall.',
    screenKind: 'people', screenTitle: 'Human Factors', screenSub: 'PEOPLE & TRUST RESEARCH', accent: '#55d8c4',
    heroTitle: 'Trust Wall', heroDesc: 'Belonging, clarity and trust signals from the teams and design partners. Engage it to move to the study schedule.',
    metrics: [['Trust index', '8.4 / 10'], ['Studies live', '5'], ['Participants', '68'], ['Clarity', '81%']]
  }),
  dept({
    id: 'venture', num: '06', name: 'Venture Incubation', short: 'Ventures', builder: 'strategy',
    tagline: 'New bets · technical diligence · venture design · incubation',
    description: 'A think tank for technologies not yet ready for a roadmap. Behind the glass, founders and researchers shape the thesis, the team and the first experiment for each new venture.',
    screenKind: 'strategy', screenTitle: 'Venture Studio', screenSub: 'INCUBATION & STRATEGY', accent: '#55d8c4',
    heroTitle: 'Venture Wall', heroDesc: 'Opportunity matrix, validation phases and the current thesis. Engage it to rotate the venture review.',
    metrics: [['Ventures', '5'], ['Incubating', '2'], ['Thesis', 'Stage 2'], ['Next gate', 'Proof of value']]
  })
];

const PSYCH_DEPTS = [
  dept({
    id: 'lounge', num: '01', name: 'Client Lounge & Intake', short: 'Client Lounge', builder: 'strategy', style: 'light',
    tagline: 'Arrival · intake · reflective space · first conversations',
    description: 'A generous, light-filled lounge where clients arrive and stay a while. Warm timber, an intake desk and a strategy wall of care plans make the first conversation feel unhurried.',
    screenKind: 'wellbeing', screenTitle: 'Client Journey', screenSub: 'INTAKE & CARE PLANS', accent: '#d9aa72',
    heroTitle: 'Care Wall', heroDesc: 'A calm overview of the week’s client journeys, intake notes and wellbeing check-ins. Engage it to move to the next reflection.',
    metrics: [['Sessions today', '8'], ['New intakes', '3'], ['Waitlist', '2 days'], ['Continuity', '94%']]
  }),
  dept({
    id: 'therapy', num: '02', name: 'Therapy Suite', short: 'Therapy', builder: 'hr', style: 'light',
    tagline: 'Confidential listening · two-chair room · quiet garden wall',
    description: 'A confidential, softly lit room organised around two comfortable chairs and a low table. A living moss wall and a single lamp create the conditions for attention.',
    screenKind: 'wellbeing', screenTitle: 'Room Rhythm', screenSub: 'THERAPY SUITE', accent: '#d9aa72',
    heroTitle: 'Room Floor', heroDesc: 'A breathing visual of the suite’s schedule and calm index, with no client data on display. Engage it to move between the room view and the reflection prompt.',
    metrics: [['Calm index', '8.4 / 10'], ['Sessions', '6 today'], ['Room temp', '21.5°C'], ['Noise', '34 dB']]
  }),
  dept({
    id: 'assessment', num: '03', name: 'Assessment Studio', short: 'Assessment', builder: 'product', style: 'light',
    tagline: 'Psychometrics · attentive review · clinician workstations · client feedback',
    description: 'A bright, orderly studio for psychometric review and careful note-making. Screens show assessment frameworks and outcome trajectories in plainer language than clinical jargon.',
    screenKind: 'design', screenTitle: 'Assessment Studio', screenSub: 'OUTCOMES & REFLECTION', accent: '#d9aa72',
    heroTitle: 'Assessment Wall', heroDesc: 'Outcome measures, frameworks and review notes arranged as a living casebook. Engage it to move through the assessment layers.',
    metrics: [['Assessments', '12 this week'], ['Review time', '48h avg'], ['Outcomes', 'Improving'], ['Feedback', '92% helpful']]
  }),
  dept({
    id: 'group', num: '04', name: 'Group Practice', short: 'Group Practice', builder: 'meeting', style: 'light',
    tagline: 'Circles · workshops · supervision · team reflection',
    description: 'The room’s shared circle. A large table, warm linear light and a video wall allow group sessions, peer supervision and workshops to connect with colleagues elsewhere.',
    screenKind: 'meeting', screenTitle: 'Group Room', screenSub: 'CIRCLES & SUPERVISION', accent: '#d9aa72',
    heroTitle: 'Circle Wall', heroDesc: 'Session agenda, remote participants and the group’s shared agreements. Engage it to move to the closing round.',
    metrics: [['Seats', '8'], ['Groups', '4 active'], ['Facilitators', '3'], ['Next circle', '17:00']]
  })
];

const HQ_DEPTS = [
  dept({
    id: 'strategy', num: '01', name: 'Global Strategy', short: 'Strategy', builder: 'strategy', accent: '#9db0ff', style: 'dark',
    tagline: 'Market thesis · portfolio bets · roadmap · board alignment',
    description: 'The enterprise’s long lens. A wall of strategic bets and a founder-grade lounge let leadership test the thesis before it becomes capital.',
    screenKind: 'strategy', screenTitle: 'Global Strategy', screenSub: 'PORTFOLIO & THESIS', accent: '#9db0ff',
    heroTitle: 'Thesis Wall', heroDesc: 'Strategic bets, portfolio phases and the board thesis. Engage it to move from the matrix to the investment roadmap.',
    metrics: [['Portfolio bets', '7'], ['Thesis confidence', '91%'], ['Board alignment', 'Strong'], ['Next review', 'Q3']]
  }),
  dept({
    id: 'finance', num: '02', name: 'Finance & Capital', short: 'Finance', builder: 'finance', accent: '#f0c875',
    tagline: 'Capital allocation · cash flow · planning · investor reporting',
    description: 'A dark, precise finance floor. Long benches handle the close; the wall keeps cash, runway and allocation in constant view.',
    screenKind: 'finance', screenTitle: 'Capital Command', screenSub: 'FINANCE & CAPITAL', accent: '#f0c875',
    heroTitle: 'Capital Wall', heroDesc: 'Cash flow, allocation and runway. Engage it to inspect the capital plan and investor reporting view.',
    metrics: [['MRR', '$3.42M'], ['Burn', '$1.18M'], ['Runway', '31 months'], ['Forecast', '105% of plan']]
  }),
  dept({
    id: 'ops', num: '03', name: 'Operations Command', short: 'Operations', builder: 'product', accent: '#9db0ff', style: 'dark',
    tagline: 'Operating cadence · process design · delivery metrics · continuous improvement',
    description: 'Where strategy becomes rhythm. A long operations bench sits beneath a wall of delivery metrics and process artboards, with a planning table for the weekly cadence.',
    screenKind: 'design', screenTitle: 'Operations Command', screenSub: 'DELIVERY & CADENCE', accent: '#9db0ff',
    heroTitle: 'Cadence Wall', heroDesc: 'Operating metrics, process flows and the improvement backlog. Engage it to move to the delivery dashboard.',
    metrics: [['On-time', '93%'], ['Cycle time', '−14%'], ['Actions', '18 open'], ['Cadence', 'Weekly']]
  }),
  dept({
    id: 'sales', num: '04', name: 'Commercial & Sales', short: 'Commercial', builder: 'sales', accent: '#e8b96a',
    tagline: 'Enterprise pipeline · partnerships · strategic accounts · client meetings',
    description: 'A revenue room with a point of view. The CRM wall shows every strategic account, while a round client table and partnership lounge make the close feel considered.',
    screenKind: 'crm', screenTitle: 'Commercial Command', screenSub: 'ENTERPRISE REVENUE', accent: '#e8b96a',
    heroTitle: 'Revenue Wall', heroDesc: 'Pipeline by stage, strategic accounts and the quarter’s forecast. Engage it to surface the next actions.',
    metrics: [['Pipeline', '$8.6M'], ['Win rate', '38%'], ['Avg. cycle', '41 days'], ['Forecast', '104% of plan']]
  }),
  dept({
    id: 'marketing', num: '05', name: 'Marketing Command', short: 'Marketing', builder: 'marketing', accent: '#ff8fa8',
    tagline: 'Brand strategy · content studio · growth analytics · market position',
    description: 'A studio for the enterprise voice. Content is produced in the corner, brand systems line the wall, and a growth wall keeps creative work accountable to the market.',
    screenKind: 'growth', screenTitle: 'Market Command', screenSub: 'BRAND & GROWTH', accent: '#ff8fa8',
    heroTitle: 'Market Wall', heroDesc: 'Pipeline, brand engagement and channel performance. Engage it to move from growth to brand governance.',
    metrics: [['Qualified demand', '96.4k'], ['Growth', '+16.2%'], ['Engagement', '7.4%'], ['Brand health', 'Strong']]
  }),
  dept({
    id: 'people', num: '06', name: 'People & Culture', short: 'People', builder: 'hr', accent: '#e2b4ae', style: 'dark',
    tagline: 'Executive talent · succession · culture · leadership development',
    description: 'A considered space for the people side of the enterprise. A green wall and interview lounge sit beside a talent wall tracking leadership, succession and culture.',
    screenKind: 'people', screenTitle: 'People & Culture', screenSub: 'TALENT & LEADERSHIP', accent: '#e2b4ae',
    heroTitle: 'Talent Wall', heroDesc: 'Leadership pipeline, succession and culture signals. Engage it to move to the development view.',
    metrics: [['Headcount', '412'], ['Open roles', '24'], ['Succession', 'Ready'], ['Engagement', '8.1 / 10']]
  }),
  dept({
    id: 'support', num: '07', name: 'Client Experience', short: 'Client Exp.', builder: 'support', accent: '#71d8b5', style: 'dark',
    tagline: 'Service operations · escalation · voice of client · quality',
    description: 'The enterprise’s listening post. A bank of service desks under acoustic clouds works alongside a live ticket wall and SLA screens tuned to the most important accounts.',
    screenKind: 'tickets', screenTitle: 'Client Experience', screenSub: 'SERVICE OPERATIONS', accent: '#71d8b5',
    heroTitle: 'Service Wall', heroDesc: 'Open conversations, escalations and SLA health across every region. Engage it to move the priority queue.',
    metrics: [['First response', '2m 10s'], ['SLA health', '95.1%'], ['CSAT', '4.8 / 5'], ['Escalations', '2 open']]
  }),
  dept({
    id: 'board', num: '08', name: 'Boardroom', short: 'Boardroom', builder: 'meeting', accent: '#a3b4ff', style: 'dark',
    tagline: 'Board sessions · investor updates · executive alignment · presentations',
    description: 'The room’s most formal stage. A long executive table, linear pendants and a video wall connect the board and remote directors for the decisions that shape the year.',
    screenKind: 'meeting', screenTitle: 'Boardroom', screenSub: 'EXECUTIVE SESSIONS', accent: '#a3b4ff',
    heroTitle: 'Board Wall', heroDesc: 'Remote directors, the board agenda and the live speaker. Engage it to advance the session.',
    metrics: [['Seats', '8'], ['Remote directors', '4'], ['Agenda', '6 items'], ['Quorum', 'Confirmed']]
  }),
  dept({
    id: 'ceo', num: '09', name: 'CEO Office', short: 'CEO Office', builder: 'ceo', accent: '#f2c987', style: 'dark',
    tagline: 'Executive overview · private decisions · stakeholder room · founder lounge',
    description: 'A private, materials-rich office. The executive wall distills the company; the lounge holds the conversations that need a closed door and a long view.',
    screenKind: 'ceo', screenTitle: 'Executive Overview', screenSub: 'CEO OFFICE', accent: '#f2c987',
    heroTitle: 'Executive Wall', heroDesc: 'Revenue, growth, runway and board confidence. Engage it to move from the company overview to the watchlist.',
    metrics: [['ARR', '$14.2M'], ['Growth', '21% QoQ'], ['Runway', '31 months'], ['Board confidence', '93']]
  }),
  dept({
    id: 'ventures', num: '10', name: 'R&D Venturing', short: 'Ventures', builder: 'lab', accent: '#9db0ff', style: 'dark',
    tagline: 'Applied research · incubation · emerging technology · venture tests',
    description: 'Where the next enterprise is prototyped. A research bench, robotics bay and glass vitrine hold technologies still far from the core P&L, watched over by a live research wall.',
    screenKind: 'neural', screenTitle: 'Applied Research', screenSub: 'R&D VENTURING', accent: '#9db0ff',
    heroTitle: 'Research Wall', heroDesc: 'Model confidence, experiment telemetry and the next venture candidate. Engage it to advance the experiment cycle.',
    metrics: [['Ventures', '4'], ['Experiments', '7 live'], ['Signal', 'Promising'], ['Next gate', 'Pilot']]
  })
];

export const IDENTITIES = [
  {
    id: 'startup', index: 'I', roman: 'I', navLabel: 'Startup', name: 'Startup Office', chapterKicker: 'STARTUP OFFICE',
    tagline: 'Where ambition takes a desk.', overline: 'THE STARTUP ORGANIZATION', deptWord: 'departments', allTitle: 'The Whole Company',
    allSub: 'Ten teams. One address. The complete startup organisation.',
    accent: '#ee9a63', accentSoft: '#ffd9bd', accentRgb: '238,154,99', arch: 'startup', lighting: LIGHT.startup,
    suitColors: ['#243c63', '#333842', '#5a382a', '#3f4e5a', '#2e2f36'], shirtColors: ['#f2ede4', '#e9dfd2', '#f5f1ea', '#e8ddd0', '#f1ece4'],
    depts: STARTUP_DEPTS
  },
  {
    id: 'techlab', index: 'II', roman: 'II', navLabel: 'Tech R&D', name: 'Technology R&D Lab', chapterKicker: 'TECHNOLOGY R&D LAB',
    tagline: 'Prototype the impossible.', overline: 'THE RESEARCH ENTERPRISE', deptWord: 'research groups', allTitle: 'The Whole Lab',
    allSub: 'Six groups. One experiment. The complete research enterprise.',
    accent: '#4edccb', accentSoft: '#c4fff8', accentRgb: '78,220,203', arch: 'techlab', lighting: LIGHT.techlab,
    suitColors: ['#262d35', '#3a4a50', '#1d2832', '#4b3e36', '#2d3d46'], shirtColors: ['#dbe6ea', '#c8d6dc', '#e2eaee', '#d4dedf', '#cfdde4'],
    depts: TECH_DEPTS
  },
  {
    id: 'psychology', index: 'III', roman: 'III', navLabel: 'Psychology', name: 'Psychology & Consulting Office', chapterKicker: 'PSYCHOLOGY & CONSULTING',
    tagline: 'Clarity for human complexity.', overline: 'THE PRACTICE', deptWord: 'practice areas', allTitle: 'The Whole Practice',
    allSub: 'Four spaces for listening, assessment and shared reflection.',
    accent: '#d9aa72', accentSoft: '#f5dfc0', accentRgb: '217,170,114', arch: 'psychology', lighting: LIGHT.psychology,
    suitColors: ['#8a6a4c', '#4e6052', '#3f444a', '#7a5a4b', '#5c6859'], shirtColors: ['#f0e7d8', '#ede4d4', '#f5eee2', '#eadfce', '#eee6d9'],
    depts: PSYCH_DEPTS
  },
  {
    id: 'hq', index: 'IV', roman: 'IV', navLabel: 'Business HQ', name: 'Business Management Headquarters', chapterKicker: 'BUSINESS MANAGEMENT HQ',
    tagline: 'Decisions that move markets.', overline: 'THE ENTERPRISE', deptWord: 'divisions', allTitle: 'The Whole Enterprise',
    allSub: 'Ten divisions. One leadership team. The complete headquarters.',
    accent: '#8aa6ff', accentSoft: '#d5dfff', accentRgb: '138,166,255', arch: 'hq', lighting: LIGHT.hq,
    suitColors: ['#1d222b', '#30353d', '#46413b', '#1c2635', '#2b2c31'], shirtColors: ['#ece8e0', '#e6e0d6', '#f0ece5', '#e3ddd3', '#e9e4dc'],
    depts: HQ_DEPTS
  },
  /* Mission 07 — the unified Startup World: six rooms of the same Petros Labs
     company in the same ONE ROOM shell. Appended last so the original four
     identities keep their order, defaults and layouts. */
  STARTUP_WORLD_IDENTITY
];

export const IDENTITY_MAP = Object.fromEntries(IDENTITIES.map(i => [i.id, i]));

export function getIdentity(id) { return IDENTITY_MAP[id] || IDENTITY_MAP.startup; }
export function getDept(identity, deptId) { return identity.depts.find(d => d.id === deptId) || identity.depts[0]; }

export const ORDER = ['startup', 'techlab', 'psychology', 'hq', 'startupworld'];
