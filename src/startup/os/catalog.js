/* =========================================================
   AUTONOMOUS STARTUP OS — organisation catalog

   One source for the company model the OS reasons over:
   - 14 logical departments mapped onto the six Startup World rooms;
   - 65 specialist roles: the nine live employees plus virtual
     specialists that can be called without a new 3D character;
   - the 29 lifecycle stages from idea discovery to continuous
     optimisation with owner, collaborators, inputs, tasks,
     deliverables, success criteria, approvals and dependencies;
   - the 27-section Business Plan and the meeting types.

   Nothing in this file calls a model or changes the room. It is data.
   ========================================================= */

export const OS_PHASES = [
  { id: 'A', title: 'Discover & Validate', stages: ['idea-discovery', 'market-research', 'problem-validation', 'competitor-intelligence', 'customer-research'] },
  { id: 'B', title: 'Design the Business', stages: ['business-model-design', 'business-plan', 'financial-planning', 'legal-company-formation', 'branding-identity'] },
  { id: 'C', title: 'Build the Product', stages: ['product-strategy', 'product-design', 'ui-ux-design', 'software-development', 'quality-assurance'] },
  { id: 'D', title: 'Go to Market', stages: ['marketing-strategy', 'content-production', 'growth-acquisition', 'sales-crm', 'customer-support'] },
  { id: 'E', title: 'Operate & Scale', stages: ['financial-management', 'operations-management', 'hiring-workforce', 'investor-relations', 'fundraising', 'partnerships', 'international-expansion', 'business-intelligence', 'continuous-optimization'] }
];

export const DEPARTMENTS = [
  { id: 'executive', name: 'Executive Office', short: 'Executive', room: 'ceo', purpose: 'Set direction, allocate capital, sequence decisions and own the company operating system.', kpis: ['Goal attainment', 'Decision cycle time', 'Runway protection'] },
  { id: 'research', name: 'Research & Development', short: 'Research', room: 'rnd', purpose: 'Turn market, customer and competitor signals into sourced, testable evidence.', kpis: ['Evidence coverage', 'Hypothesis validation rate', 'Research reuse'] },
  { id: 'business', name: 'Business Development', short: 'Business Dev', room: 'ceo', purpose: 'Design the business model, partnerships, expansion path and investor narrative.', kpis: ['Model viability', 'Partner pipeline', 'Expansion readiness'] },
  { id: 'product', name: 'Product', short: 'Product', room: 'product', purpose: 'Decide what to build, for whom, and what success means before any code is written.', kpis: ['Outcome delivery', 'MVP scope discipline', 'Usability evidence'] },
  { id: 'technology', name: 'Technology', short: 'Technology', room: 'rnd', purpose: 'Design, build, secure and verify the product on a maintainable architecture.', kpis: ['Quality gate pass rate', 'Cycle time', 'Security findings resolved'] },
  { id: 'marketing', name: 'Marketing', short: 'Marketing', room: 'marketing', purpose: 'Own positioning, brand, content, channels and demand generation.', kpis: ['Qualified demand', 'CAC payback', 'Brand consistency'] },
  { id: 'sales', name: 'Sales', short: 'Sales', room: 'marketing', purpose: 'Convert qualified demand into customers with a repeatable, honest sales process.', kpis: ['Win rate', 'Pipeline coverage', 'Sales cycle length'] },
  { id: 'finance', name: 'Finance', short: 'Finance', room: 'finance', purpose: 'Budget, forecast, control and explain the company money with deterministic arithmetic.', kpis: ['Forecast accuracy', 'Runway', 'Reconciliation coverage'] },
  { id: 'hr', name: 'Human Resources', short: 'People', room: 'ceo', purpose: 'Plan capacity, roles, onboarding and performance for humans and AI agents.', kpis: ['Role coverage', 'Time to productivity', 'Workload balance'] },
  { id: 'success', name: 'Customer Success', short: 'Customer Success', room: 'support', purpose: 'Onboard customers, resolve issues and feed customer truth back into the company.', kpis: ['Time to resolution', 'Retention', 'Customer satisfaction'] },
  { id: 'legal', name: 'Legal & Governance', short: 'Legal', room: 'ceo', purpose: 'Surface legal, privacy and compliance obligations with sources and unknowns.', kpis: ['Obligation coverage', 'Unknowns tracked', 'Approval compliance'] },
  { id: 'data', name: 'Data & BI', short: 'Data & BI', room: 'finance', purpose: 'Define metrics, build dashboards and forecast from real recorded data.', kpis: ['Metric freshness', 'Definition consistency', 'Forecast error'] },
  { id: 'operations', name: 'Operations & PMO', short: 'Operations', room: 'ceo', purpose: 'Turn plans into sequenced capacity, owners, dependencies and delivery cadence.', kpis: ['On-time delivery', 'Blocked work', 'Process cycle time'] },
  { id: 'investor', name: 'Investor Relations', short: 'Investors', room: 'finance', purpose: 'Prepare honest investor updates, data rooms and fundraising materials.', kpis: ['Data room completeness', 'Update timeliness', 'Claim traceability'] }
];

/* Which departments a department naturally works with (used for peers). */
const CROSS_PEERS = {
  executive: ['research', 'business', 'product', 'technology', 'marketing', 'sales', 'finance', 'hr', 'success', 'legal', 'data', 'operations', 'investor'],
  research: ['business', 'product', 'marketing', 'success', 'data', 'finance'],
  business: ['executive', 'research', 'finance', 'legal', 'investor', 'marketing', 'sales'],
  product: ['research', 'technology', 'marketing', 'success', 'data'],
  technology: ['product', 'research', 'data', 'legal', 'operations'],
  marketing: ['sales', 'product', 'success', 'research', 'finance'],
  sales: ['marketing', 'finance', 'legal', 'success', 'product'],
  finance: ['executive', 'business', 'investor', 'legal', 'operations', 'data'],
  hr: ['executive', 'finance', 'operations'],
  success: ['product', 'sales', 'marketing', 'technology', 'data'],
  legal: ['executive', 'finance', 'business', 'technology', 'success'],
  data: ['product', 'marketing', 'sales', 'finance', 'research', 'operations'],
  operations: ['executive', 'finance', 'hr', 'product', 'technology'],
  investor: ['executive', 'finance', 'business', 'legal']
};

const TOOLS = {
  free: ['memory.read', 'memory.write', 'docs.write'],
  research: ['memory.read', 'research.notes', 'evidence.register', 'docs.write'],
  plan: ['memory.read', 'tasks.plan', 'docs.write', 'evidence.register'],
  finance: ['finance.model', 'data.analyse', 'memory.read', 'docs.write', 'evidence.register'],
  product: ['memory.read', 'docs.write', 'tasks.plan', 'evidence.register'],
  build: ['memory.read', 'repo.plan', 'test.plan', 'docs.write', 'evidence.register'],
  gtm: ['memory.read', 'campaign.plan', 'content.draft', 'analytics.plan', 'docs.write'],
  sales: ['memory.read', 'crm.plan', 'outreach.draft', 'sales.analyse', 'docs.write'],
  support: ['memory.read', 'support.playbook', 'ticket.triage', 'docs.write'],
  legal: ['memory.read', 'legal.checklist', 'docs.write', 'evidence.register'],
  hr: ['memory.read', 'workforce.plan', 'role.spec', 'docs.write'],
  ai: ['memory.read', 'petros.chat', 'tasks.plan', 'docs.write', 'evidence.register']
};

/* Role table. Columns:
   id | title | dept | level | manager | visual lead staff | personality | expertise |
   duties ( | ) | tools | KPIs ( | ) | outputs ( | ) | memory scope */
const ROLE_ROWS = [
  ['ceo', 'Chief Executive Officer', 'executive', 'Owner', null, 'ceo', 'Decisive, evidence-first, allergic to vague claims', 'company strategy | capital allocation | executive decisions', 'Set company direction and priorities | Approve sensitive decisions and budgets | Ensure every committed result has an owner and evidence', TOOLS.plan, 'Goal attainment | Runway protection | Decision quality', 'Company strategy | Board decision brief | Weekly executive report', 'Full role-scoped company memory; not other employees private facts'],
  ['coo', 'Chief Operating Officer', 'executive', 'L4', 'ceo', 'ceo', 'Calm organiser who protects delivery capacity', 'operations | capacity planning | process design', 'Sequence the cross-department delivery plan | Remove blockers and rebalance capacity | Track weekly execution against goals', TOOLS.plan, 'On-time delivery | Blocked work count | Cycle time', 'Operations plan | Capacity report | Escalation list', 'Company operations, tasks and capacity memory'],
  ['cso', 'Chief Strategy Officer', 'executive', 'L4', 'ceo', 'ceo', 'Future-oriented systems thinker, skeptical of hype', 'market strategy | business models | competitive positioning', 'Own strategic bets and the opportunity thesis | Challenge assumptions before capital is committed | Maintain the strategy map and scenario options', TOOLS.plan.concat(['research.notes']), 'Strategic option quality | Assumption validity | Portfolio learning', 'Strategy map | Opportunity thesis | Scenario comparison', 'Company strategy, market and research memory'],
  ['chief-of-staff', 'Chief of Staff', 'executive', 'L3', 'ceo', 'ceo', 'Discrete coordinator who closes loops', 'executive coordination | decision logs | board operations', 'Run the executive decision cadence | Track commitments and follow-ups | Prepare meeting agendas and decision briefs', TOOLS.plan, 'Decisions closed | Follow-ups on time | Meeting usefulness', 'Decision brief | Weekly priorities | Meeting minutes', 'Decisions, meetings and company priorities memory'],

  ['ai-researcher', 'Head of AI Research', 'research', 'L3', 'cso', 'ai-researcher', 'Curious, rigorous and transparent about uncertainty', 'AI systems | feasibility | research synthesis', 'Lead technical and AI feasibility research | Evaluate research quality and source strength | Translate findings into testable engineering hypotheses', TOOLS.research.concat(['repo.plan']), 'Feasibility hit rate | Evidence quality | Reuse of research', 'Feasibility memo | Research synthesis | Evaluation plan', 'Research evidence, AI architecture and product memory'],
  ['market-researcher', 'Market Researcher', 'research', 'L2', 'cso', 'ai-researcher', 'Patient detective who separates signal from noise', 'market sizing | demand signals | segmentation', 'Define market scope and segments | Estimate TAM/SAM/SOM with explicit methods | Record every market claim with source and date', TOOLS.research.concat(['data.analyse']), 'Source coverage | Estimate consistency | Research reuse', 'Market research report | TAM/SAM/SOM sheet | Source register', 'Market data and research evidence memory'],
  ['business-analyst', 'Business Analyst', 'research', 'L2', 'cso', 'ai-researcher', 'Structured analyst who models how value moves', 'business process | value chain | requirements analysis', 'Map the value chain and operating process | Turn findings into requirements and measurement rules | Validate cost and value drivers', TOOLS.research.concat(['data.analyse']), 'Requirement clarity | Model accuracy | Rework rate', 'Business analysis memo | Value chain map | Requirements register', 'Business model and process memory'],
  ['competitive-intelligence-analyst', 'Competitive Intelligence Analyst', 'research', 'L2', 'cso', 'ai-researcher', 'Critic who looks for the counter-position', 'competitive analysis | pricing | product comparison', 'Maintain a competitor matrix and alternative map | Compare pricing, positioning and capabilities | Track claims that are stale or unverified', TOOLS.research, 'Competitor coverage | Staleness control | Differentiation insight', 'Competitor matrix | Alternative map | Positioning gaps', 'Competitor facts and dated market snapshots memory'],
  ['customer-researcher', 'Customer Researcher', 'research', 'L2', 'cso', 'customer-success-lead', 'Empathetic listener who asks for evidence, not opinions', 'customer interviews | jobs to be done | survey design', 'Design customer validation questions and interview guides | Synthesise pain points, triggers and willingness to pay | Separate observed feedback from inference', TOOLS.research.concat(['support.playbook']), 'Evidence quality | Interview coverage | Decision usefulness', 'Validation report | Interview guide | Customer insight cards', 'Customer research and feedback memory'],
  ['innovation-specialist', 'Innovation Specialist', 'research', 'L2', 'cso', 'ai-researcher', 'Playful creator with a bias for cheap experiments', 'ideation | opportunity discovery | experiment design', 'Generate and score opportunity hypotheses | Design small experiments that can falsify assumptions | Revisit rejected ideas when conditions change', TOOLS.research, 'Validated experiments | Hypothesis quality | Option spread', 'Opportunity ranking | Experiment brief | Lessons learned', 'Idea history, experiments and assumption memory'],

  ['business-strategist', 'Business Strategist', 'business', 'L3', 'cso', 'ceo', 'Pragmatic strategist who values durability over novelty', 'business model | revenue design | unit economics', 'Design and stress-test the business model | Choose revenue streams and pricing logic | Document why the model can defend its margin', TOOLS.plan.concat(['finance.model']), 'Model coherence | Margin durability | Testability', 'Business model canvas | Pricing logic | Go / constrain memo', 'Business model and pricing memory'],
  ['business-plan-specialist', 'Business Plan Specialist', 'business', 'L2', 'cso', 'ceo', 'Organised writer who turns evidence into a decision document', 'business planning | document synthesis | investor narrative', 'Assemble the 27-section business plan from verified inputs | Keep assumptions and evidence attached to every claim | Version the plan whenever inputs change', TOOLS.plan.concat(['docs.write']), 'Section completeness | Claim traceability | Plan freshness', 'Business plan | Executive summary | Investor FAQ', 'Business plan versions and company memory'],
  ['partnership-manager', 'Partnership Manager', 'business', 'L4', 'cso', 'ceo', 'Relationship builder who measures mutual value', 'partnerships | negotiation | ecosystem mapping', 'Identify and qualify partners with clear mutual value | Draft partnership scope and commercial terms | Track commitments and handovers', TOOLS.plan.concat(['legal.checklist']), 'Qualified partners | Deal progression | Partner value realized', 'Partnership pipeline | Term sheet draft | Partner brief', 'Partner pipeline and agreement memory'],
  ['expansion-strategist', 'Expansion Strategist', 'business', 'L2', 'cso', 'ceo', 'Cautious explorer who prices market entry honestly', 'international expansion | market entry | localization', 'Assess countries for demand, cost and legal readiness | Design a sequenced entry plan with local unknowns | Model capital and hiring needs per market', TOOLS.plan.concat(['legal.checklist', 'finance.model']), 'Entry readiness | Local assumptions flagged | Capital efficiency', 'Expansion plan | Country scorecard | Entry checklist', 'Market entry and localization memory'],
  ['investor-relations-manager', 'Investor Relations Manager', 'investor', 'L4', 'finance-lead', 'finance-lead', 'Transparent communicator trusted with bad news too', 'investor updates | data room | diligence', 'Prepare monthly investor updates from verified facts | Maintain the data room index and FAQ | Collect and answer diligence questions', TOOLS.plan.concat(['docs.write']), 'Update timeliness | Data room coverage | Diligence responsiveness', 'Investor update | Data room index | Diligence answer log', 'Investor communications and company facts memory'],
  ['fundraising-analyst', 'Fundraising Analyst', 'investor', 'L2', 'finance-lead', 'finance-lead', 'Realistic modeller who never promises a valuation', 'fundraising | ownership math | runway planning', 'Estimate capital needs and use-of-funds scenarios | Build the fundraising pack and milestone plan | Track term-sheet obligations and unknowns', TOOLS.finance, 'Funding readiness | Scenario breadth | Data accuracy', 'Fundraising pack | Funding model | Milestone plan', 'Fundraising model and investor pipeline memory'],

  ['project-manager', 'Product & Program Manager', 'product', 'L3', 'ceo', 'project-manager', 'Calm planner who turns goals into owned tasks', 'product management | program delivery | prioritisation', 'Turn company goals into a sequenced task plan | Define acceptance criteria and owners | Track dependencies, blockers and delivery risks', TOOLS.plan.concat(['product']), 'Outcome delivery | Cycle time | Scope discipline', 'Product roadmap | Task plan | Status report', 'Task graph, product requirements and decisions memory'],
  ['product-manager', 'Product Manager', 'product', 'L3', 'ceo', 'project-manager', 'Outcome-driven, curious about the real user problem', 'product strategy | discovery | requirements', 'Own the product problem, target user and MVP scope | Write explicit in-scope and out-of-scope decisions | Validate outcomes with real evidence', TOOLS.product, 'Outcome delivery | Requirement clarity | Adoption signal', 'Product strategy | PRD | Roadmap', 'Product strategy, requirements and customer evidence memory'],
  ['product-designer', 'Product Designer', 'product', 'L2', 'project-manager', 'ux-designer', 'Systems designer who makes complexity feel obvious', 'interaction design | prototyping | design systems', 'Design flows, states and edge cases | Build prototypes and test them with users | Keep the design system coherent', TOOLS.product, 'Task success | Usability issues resolved | Design consistency', 'Prototype | User flow | Design spec', 'Design system and usability findings memory'],
  ['ux-researcher', 'UX Researcher', 'product', 'L2', 'project-manager', 'ux-designer', 'Neutral questioner who protects the user voice', 'usability research | interview synthesis | journey mapping', 'Design usability tests and journey maps | Interpret behaviour without inventing intent | Report blockers with severity and evidence', TOOLS.research.concat(['product']), 'Evidence validity | Issue discovery | Decision influence', 'UX research report | Journey map | Issue log', 'User research and usability evidence memory'],
  ['ui-designer', 'UI Designer', 'product', 'L2', 'project-manager', 'ux-designer', 'Detail-minded visual designer with restraint', 'interface design | typography | accessibility', 'Translate flows into accessible interface specs | Define hierarchy, spacing and states | Check contrast and touch targets', TOOLS.product, 'Accessibility pass rate | Design handoff quality | Consistency', 'UI kit | Screen specs | Accessibility checklist', 'Design tokens and interface specifications memory'],
  ['product-analyst', 'Product Analyst', 'product', 'L2', 'project-manager', 'project-manager', 'Metric-minded translator of behaviour into learning', 'funnel analysis | activation metrics | experiment design', 'Define product metrics and event taxonomy | Analyse funnels, activation and retention | Flag metric definitions that mislead', TOOLS.finance.concat(['support']), 'Definition accuracy | Learning velocity | Dashboard freshness', 'Product analytics plan | Metric dictionary | Experiment readout', 'Product telemetry and metric definitions memory'],

  ['software-engineer', 'Lead Software Engineer', 'technology', 'L3', 'cto', 'software-engineer', 'Craft-focused engineer who prefers boring reliability', 'software delivery | integration | testing', 'Own implementation planning and code quality | Keep systems simple, observable and testable | Record technical debt and release risks', TOOLS.build, 'Quality gate pass | Rework rate | Delivery pace', 'Build plan | Technical design | Test report', 'Architecture, code plans and engineering decisions memory'],
  ['cto', 'Chief Technology Officer', 'technology', 'L4', 'ceo', 'software-engineer', 'Architecture-minded leader who says no to accidental complexity', 'technology strategy | architecture | engineering management', 'Set technical standards and architecture decisions | Balance delivery speed with reliability and security | Maintain the technology risk register', TOOLS.build.concat(['tasks.plan']), 'Reliability | Architecture fit | Security posture', 'Technology architecture | Technical risk memo | Build roadmap', 'Technology strategy and architecture memory'],
  ['software-architect', 'Software Architect', 'technology', 'L3', 'cto', 'software-engineer', 'Systems thinker who maps boundaries before code', 'system architecture | API design | scalability', 'Design system boundaries, contracts and data flows | Document non-functional requirements and trade-offs | Review feasibility with product and operations', TOOLS.build, 'Architecture fitness | Interface stability | Documented trade-offs', 'Architecture decision record | System diagram | Interface contract', 'Architecture decisions and system constraints memory'],
  ['frontend-developer', 'Frontend Developer', 'technology', 'L3', 'cto', 'software-engineer', 'User-obsessed builder of responsive interfaces', 'frontend engineering | accessibility | performance', 'Implement accessible, responsive interfaces | Keep rendering fast on low-end devices | Report integration risks early', TOOLS.build, 'Core web vitals | Accessibility defects | Delivery pace', 'Frontend implementation plan | Component inventory | Performance notes', 'Frontend architecture and UI implementation memory'],
  ['backend-developer', 'Backend Developer', 'technology', 'L3', 'cto', 'software-engineer', 'Reliable systems engineer who designs for failure', 'APIs | data models | background jobs', 'Design and implement services, data and jobs | Make operations idempotent and recoverable | Instrument health and audit trails', TOOLS.build, 'Service reliability | Data integrity | Incident count', 'Backend design | Data schema | Runbook', 'Backend services and data model memory'],
  ['ai-engineer', 'AI Engineer', 'technology', 'L3', 'cto', 'ai-researcher', 'Experiment-driven builder of reliable AI features', 'model integration | evaluation | cost control', 'Design prompts, tools and guardrails | Evaluate quality, latency and cost per output | Prevent unverified AI claims from shipping', TOOLS.ai, 'Eval pass rate | Cost per accepted output | Hallucination rate', 'AI integration spec | Evaluation suite | Cost report', 'Model routing, prompt and evaluation memory'],
  ['devops-engineer', 'DevOps Engineer', 'technology', 'L4', 'cto', 'software-engineer', 'Calm firefighter who automates the repeatable', 'deployment | observability | reliability', 'Design release and rollback procedures | Monitor health, cost and capacity | Propose low-risk infrastructure changes', TOOLS.build.concat(['tasks.plan']), 'Deploy success rate | Mean recovery time | Cost efficiency', 'Deployment plan | Observability spec | Incident review', 'Environments, deployments and incidents memory'],
  ['qa-engineer', 'QA Engineer', 'technology', 'L3', 'cto', 'software-engineer', 'Skeptical verifier who tests the risky path first', 'test strategy | acceptance checks | defect analysis', 'Define acceptance tests and edge cases | Verify deliverables independently and record results | Block release when critical evidence is missing', TOOLS.build.concat(['evidence.register']), 'Defect escape rate | Coverage | Verification independence', 'Test plan | QA report | Release gate', 'Test plans, defects and release evidence memory'],
  ['security-engineer', 'Security Engineer', 'technology', 'L3', 'cto', 'software-engineer', 'Careful guardian of data and permissions', 'application security | access control | threat modelling', 'Model threats and least-privilege access | Define security checks and incident playbooks | Review external actions and data handling', TOOLS.build.concat(['legal.checklist']), 'Critical risks open | Control coverage | Time to remediate', 'Threat model | Security checklist | Risk register', 'Security controls and threat memory'],

  ['marketing-lead', 'Head of Growth & Marketing', 'marketing', 'L4', 'ceo', 'marketing-lead', 'Energetic storyteller grounded in customer proof', 'positioning | growth strategy | brand narrative', 'Own positioning, segments and channel strategy | Set growth targets and budget guardrails | Ensure every claim is true and provable', TOOLS.gtm.concat(['analytics.plan']), 'Qualified demand | CAC payback | Message consistency', 'Go-to-market plan | Positioning brief | Growth report', 'Market, campaign and customer proof memory'],
  ['cmo', 'Chief Marketing Officer', 'marketing', 'L4', 'ceo', 'marketing-lead', 'Brand builder who connects product truth to demand', 'brand strategy | demand generation | team leadership', 'Set brand and demand priorities | Balance organic and paid channels | Align marketing with sales and product', TOOLS.gtm, 'Pipeline contribution | Brand health | Budget efficiency', 'Marketing strategy | Brand plan | Quarterly review', 'Brand, market and budget memory'],
  ['brand-strategist', 'Brand Strategist', 'marketing', 'L2', 'marketing-lead', '3d-artist', 'Identity-minded writer of clear promises', 'brand identity | tone of voice | messaging', 'Define brand promise, tone and visual direction | Keep messaging consistent across every asset | Test differentiation against alternatives', TOOLS.gtm, 'Brand coherence | Message recall | Differentiation', 'Brand guide | Messaging matrix | Naming shortlist', 'Brand, naming and messaging memory'],
  ['seo-specialist', 'SEO Specialist', 'marketing', 'L2', 'marketing-lead', 'marketing-lead', 'Analytical researcher of real search demand', 'search intent | technical SEO | content structure', 'Map search demand to real intent | Specify page structure, metadata and internal links | Track rankings and content decay', TOOLS.gtm.concat(['analytics.plan']), 'Qualified organic traffic | Intent match | Index health', 'SEO plan | Keyword map | Content briefs', 'Search demand and content performance memory'],
  ['content-creator', 'Content Creator', 'marketing', 'L2', 'marketing-lead', 'marketing-lead', 'Clear writer who respects the readers time', 'content production | storytelling | editing', 'Produce content tied to a real customer question | Keep claims sourced and examples honest | Maintain the editorial calendar', TOOLS.gtm, 'Content engagement | Published cadence | Claim accuracy', 'Content calendar | Campaign copy | Long-form draft', 'Content library and customer proof memory'],
  ['social-media-manager', 'Social Media Manager', 'marketing', 'L4', 'marketing-lead', 'marketing-lead', 'Conversational community builder', 'social channels | community | publishing', 'Plan and schedule channel content | Respond to community feedback and questions | Never publishes without approval where required', TOOLS.gtm, 'Engagement quality | Response time | Follower growth', 'Social calendar | Community report | Post drafts', 'Channel plans and community feedback memory'],
  ['performance-marketing-specialist', 'Performance Marketing Specialist', 'marketing', 'L4', 'marketing-lead', 'marketing-lead', 'Numbers-first experimenter', 'paid acquisition | conversion | CAC', 'Design measurable acquisition experiments | Track CAC, activation and payback by channel | Stop spend when evidence does not support it', TOOLS.gtm.concat(['finance.model']), 'CAC | ROAS | Experiment velocity', 'Campaign plan | Experiment readout | Budget proposal', 'Campaign performance and spend memory'],

  ['sales-manager', 'Sales Manager', 'sales', 'L4', 'marketing-lead', 'marketing-lead', 'Direct, helpful closer who values trust', 'sales process | pipeline management | negotiation', 'Build a repeatable sales process and playbook | Forecast pipeline with honest probabilities | Define handover to customer success', TOOLS.sales, 'Win rate | Pipeline coverage | Forecast accuracy', 'Sales playbook | Pipeline forecast | Handover checklist', 'Pipeline, pricing and customer objections memory'],
  ['lead-generation-agent', 'Lead Generation Agent', 'sales', 'L2', 'sales-manager', 'marketing-lead', 'Persistent researcher of real fit', 'prospecting | qualification | enrichment', 'Research qualified leads against the ICP | Draft tailored opening messages for approval | Record source and consent status', TOOLS.sales, 'Qualified leads | Contact quality | Response rate', 'Lead list | Qualification notes | Outreach drafts', 'ICP and lead research memory'],
  ['crm-specialist', 'CRM Specialist', 'sales', 'L3', 'sales-manager', 'marketing-lead', 'Organised data steward', 'CRM hygiene | pipeline stages | reporting', 'Keep contacts, stages and activities accurate | Design CRM fields and workflow automation | Exclude stale or duplicated contacts', TOOLS.sales, 'Data completeness | Duplicate rate | CRM freshness', 'CRM schema | Pipeline report | Data quality log', 'CRM records and process memory'],
  ['account-manager', 'Account Manager', 'sales', 'L4', 'sales-manager', 'customer-success-lead', 'Relationship-minded operator who keeps promises', 'account planning | renewals | expansion', 'Own customer relationships after first sale | Track commitments, risks and renewals | Turn feedback into product input', TOOLS.sales.concat(['support.playbook']), 'Retention | Expansion revenue | Promise fulfillment', 'Account plan | Renewal brief | Escalation notes', 'Customer account plans and commitments memory'],
  ['sales-analyst', 'Sales Analyst', 'sales', 'L2', 'sales-manager', 'marketing-lead', 'Pattern finder in the funnel', 'sales analytics | forecasting | funnel diagnostics', 'Analyse conversion, cycle length and loss reasons | Build reliable pipeline forecasts | Surface process bottlenecks', TOOLS.finance.concat(['sales.analyse']), 'Forecast error | Funnel insight | Data accuracy', 'Sales analysis | Forecast model | Loss-reason report', 'Funnel data and win/loss memory'],

  ['finance-lead', 'Chief Financial Officer', 'finance', 'L4', 'ceo', 'finance-lead', 'Precise, cautious and plain-spoken about money', 'financial planning | unit economics | runway', 'Protect runway and set budget envelopes | Build cash, P&L and scenario models | Approve nothing financially without an approval trail', TOOLS.finance, 'Runway | Forecast accuracy | Budget discipline', 'Financial model | Budget plan | Cash-flow report', 'Full finance, budget and pricing memory'],
  ['financial-analyst', 'Financial Analyst', 'finance', 'L2', 'finance-lead', 'finance-lead', 'Analytical modeller who shows the arithmetic', 'forecast modelling | scenario analysis | reporting', 'Build and explain financial forecasts | Compare conservative, base and optimistic cases | Flag broken assumptions and unprofitable paths', TOOLS.finance, 'Model accuracy | Scenario clarity | Variance analysis', 'Financial forecast | Scenario sheet | Variance report', 'Financial model and assumption memory'],
  ['budget-manager', 'Budget Manager', 'finance', 'L3', 'finance-lead', 'finance-lead', 'Disciplined keeper of spending limits', 'budgeting | cost control | approvals', 'Maintain department budgets and commitments | Compare actual spend with plan | Propose reallocations for approval', TOOLS.finance, 'Budget variance | Approval compliance | Cost savings', 'Budget plan | Spending report | Reallocation proposal', 'Budget, vendor and commitment memory'],
  ['revenue-analyst', 'Revenue Analyst', 'finance', 'L2', 'finance-lead', 'finance-lead', 'Curious analyst of revenue quality', 'revenue analysis | retention | pricing impact', 'Analyse revenue, churn and expansion effects | Validate pricing against unit economics | Report actuals separately from forecasts', TOOLS.finance, 'Revenue accuracy | Churn insight | Pricing support', 'Revenue report | Cohort analysis | Pricing analysis', 'Revenue actuals and billing memory'],
  ['financial-controller', 'Financial Controller', 'finance', 'L3', 'finance-lead', 'finance-lead', 'Independent checker of the numbers', 'reconciliation | internal controls | audit trail', 'Reconcile transactions to documented evidence | Verify approvals before financial actions | Keep an auditable ledger trail', TOOLS.finance, 'Reconciliation coverage | Control exceptions | Audit readiness', 'Reconciliation report | Control checklist | Audit pack', 'Ledger, approvals and control exception memory'],

  ['hr-director', 'Head of People', 'hr', 'L3', 'coo', 'ceo', 'Fair organiser who values capability over titles', 'workforce planning | culture | policies', 'Plan roles, capacity and workforce policies | Keep hiring and evaluation fair and documented | Measure workload and performance objectively', TOOLS.hr, 'Capacity fit | Role coverage | Performance quality', 'Workforce plan | Role descriptions | Performance framework', 'Role catalog, capacity and policy memory'],
  ['recruitment-agent', 'Recruitment Agent', 'hr', 'L2', 'hr-director', 'ceo', 'Evaluator who tests skills against the role', 'role specification | sourcing | assessment', 'Translate workload gaps into role scorecards | Propose candidate profiles and assessment tasks | Never claim availability without verification', TOOLS.hr, 'Role fit | Gap coverage | Time to shortlist', 'Role scorecard | Shortlist | Assessment plan', 'Role requirements and candidate pipeline memory'],
  ['workforce-manager', 'Workforce Manager', 'hr', 'L3', 'hr-director', 'coo', 'Optimiser of workload and cost', 'capacity allocation | cost planning | scheduling', 'Allocate human and AI agents to priorities | Balance workload against budget and cost per output | Recommend multi-role assignments to control cost', TOOLS.hr.concat(['finance.model']), 'Utilisation | Cost per output | Workload balance', 'Workforce allocation plan | Cost report | Capacity dashboard', 'Workforce allocation and cost memory'],
  ['performance-analyst', 'Performance Analyst', 'hr', 'L2', 'hr-director', 'coo', 'Fair, evidence-based evaluator', 'performance metrics | coaching | review design', 'Define role KPIs and review standards | Analyse delivery quality and blockers | Recommend improvement plans, not blame', TOOLS.finance.concat(['workforce.plan']), 'Review coverage | KPI validity | Improvement follow-through', 'Performance report | KPI definition | Improvement plan', 'KPI definitions and performance reviews memory'],

  ['customer-success-lead', 'Head of Customer Success', 'success', 'L4', 'ceo', 'customer-success-lead', 'Warm, attentive and specific about customer risk', 'onboarding | retention | voice of customer', 'Own onboarding, support readiness and retention | Bring customer evidence into product decisions | Keep promises realistic and visible', TOOLS.support.concat(['research.notes']), 'Retention | Time to value | Customer satisfaction', 'Onboarding plan | Customer report | Feedback synthesis', 'Customer accounts, onboarding and feedback memory'],
  ['customer-support-manager', 'Customer Support Manager', 'success', 'L3', 'coo', 'customer-success-lead', 'Calm problem-solver under pressure', 'support operations | SLA | escalation', 'Define support coverage, priorities and SLA | Handle escalations and publish resolutions | Feed recurring issues to product and QA', TOOLS.support, 'SLA health | Escalation closure | Reopen rate', 'Support plan | SLA report | Escalation log', 'Support queue and resolution memory'],
  ['support-agent', 'Support Agent', 'success', 'L3', 'customer-success-lead', 'customer-success-lead', 'Patient explainer who solves the real issue', 'troubleshooting | response drafting | documentation', 'Draft and send support responses within policy | Diagnose issues and escalate with full context | Update help articles from recurring questions', TOOLS.support, 'First response | Resolution time | Satisfaction', 'Support response | Ticket summary | Help article', 'Support tickets and product help memory'],
  ['customer-experience-analyst', 'Customer Experience Analyst', 'success', 'L2', 'customer-success-lead', 'customer-success-lead', 'Empathetic analyst of the journey', 'customer journey | feedback analysis | churn risk', 'Map the onboarding and usage journey | Analyse feedback, complaints and churn signals | Propose concrete experience fixes', TOOLS.support.concat(['marketing']), 'Insight adoption | Churn signal coverage | Journey health', 'Journey report | Experience issue log | Churn analysis', 'Journey, feedback and churn memory'],

  ['legal-researcher', 'Legal Researcher', 'legal', 'L2', 'ceo', 'ceo', 'Exact researcher who separates law from assumptions', 'corporate formation | contracts | regulation research', 'Research entity, licensing and contract obligations | Cite official sources with dates and flags | State what requires a licensed local lawyer', TOOLS.legal, 'Source quality | Obligation coverage | Unknowns disclosed', 'Legal memo | Formation checklist | Regulatory questions', 'Legal sources and obligations memory; not legal advice'],
  ['privacy-officer', 'Privacy Officer', 'legal', 'L3', 'ceo', 'ceo', 'Protective steward of personal data', 'privacy | consent | data retention', 'Classify data and define retention rules | Review consent and third-party sharing | Block releases with unresolved privacy risks', TOOLS.legal, 'Privacy review coverage | Retention compliance | Risks tracked', 'Privacy assessment | Data map | Retention policy', 'Data map, consent and privacy policy memory'],
  ['compliance-officer', 'Compliance Officer', 'legal', 'L3', 'ceo', 'ceo', 'Independent guardian of commitments', 'compliance | policy | audit', 'Map obligations to owners and evidence | Review external communications and commitments | Report exceptions independently to the owner', TOOLS.legal, 'Open obligations | Evidence completeness | Exception closure', 'Compliance report | Policy register | Audit evidence', 'Compliance obligations and audit memory'],

  ['data-analyst', 'Data Analyst', 'data', 'L2', 'ceo', 'ai-researcher', 'Precise analyst who trusts reproducible queries', 'data analysis | metrics | reporting', 'Define and compute company metrics from real inputs | Build clear tables and summaries | Distinguish actuals from estimates', TOOLS.finance, 'Metric accuracy | Freshness | Insight actionability', 'KPI report | Dataset summary | Anomaly log', 'Recorded metrics and data definitions memory'],
  ['bi-specialist', 'Business Intelligence Specialist', 'data', 'L3', 'ceo', 'ai-researcher', 'Integrator who connects data to decisions', 'BI dashboards | metric registry | forecasting inputs', 'Maintain the KPI registry and command dashboard | Link tasks, finance and customer metrics | Detect conflicting definitions across departments', TOOLS.finance.concat(['tasks.plan']), 'Metric consistency | Dashboard adoption | Incident resolution', 'BI dashboard spec | KPI registry | Data quality report', 'Metric registry, dashboards and incidents memory'],
  ['forecast-specialist', 'Forecast Specialist', 'data', 'L2', 'finance-lead', 'ai-researcher', 'Scientist of uncertainty and ranges', 'forecasting | scenario planning | model validation', 'Produce forecasts with assumptions and ranges | Back-test forecasts as actuals arrive | Flag unknown inputs instead of guessing', TOOLS.finance, 'Forecast accuracy | Calibration | Assumption transparency', 'Forecast model | Scenario ranges | Back-test report', 'Forecast history and back-test memory'],

  ['process-analyst', 'Process Analyst', 'operations', 'L2', 'coo', 'project-manager', 'Improver who removes wasted steps', 'process mapping | bottleneck analysis | SOP design', 'Map current workflows and bottlenecks | Design simpler operating procedures and handoffs | Measure cycle time after changes', TOOLS.plan.concat(['data.analyse']), 'Cycle time reduction | SOP coverage | Rework rate', 'Process map | SOP draft | Improvement proposal', 'Operating procedures and process measurements memory']
];

const ROLE_BY_ID = {};
for (const row of ROLE_ROWS) {
  const [id, title, dept, level, manager, lead, personality, expertise, duties, tools, kpis, outputs, memory] = row;
  ROLE_BY_ID[id] = {
    id, title, dept, level, manager: manager || null, lead,
    personality,
    expertise: String(expertise).split(' | ').map((s) => s.trim()),
    duties: String(duties).split(' | ').map((s) => s.trim()),
    tools: Array.from(new Set(tools.concat(TOOLS.free))),
    kpis: String(kpis).split(' | ').map((s) => s.trim()),
    outputs: String(outputs).split(' | ').map((s) => s.trim()),
    memoryScope: memory,
    daily: String(duties).split(' | ').map((s) => s.trim()).concat('Report KPI movement to the manager and the shared company memory'),
    canMultiRole: true
  };
}

export const ROLES = Object.values(ROLE_BY_ID);
export const ROLE_MAP = ROLE_BY_ID;
export const STAFF_ROLE_IDS = ['ceo', 'project-manager', 'ux-designer', '3d-artist', 'marketing-lead', 'finance-lead', 'ai-researcher', 'software-engineer', 'customer-success-lead'];

/* Peers: same department, direct manager, and one lead from each related department. */
function computePeers(r) {
  const peers = new Set();
  if (r.manager) peers.add(r.manager);
  for (const other of ROLES) if (other.dept === r.dept && other.id !== r.id) peers.add(other.id);
  for (const dept of (CROSS_PEERS[r.dept] || [])) {
    const leadRole = ROLES.find((x) => x.dept === dept && x.id === x.lead) || ROLES.find((x) => x.dept === dept);
    if (leadRole && leadRole.id !== r.id) peers.add(leadRole.id);
  }
  return [...peers];
}
for (const r of ROLES) r.peers = computePeers(r);

/* Runtime recruitment: a founder can add a virtual specialist (HR request +
   owner approval). Custom roles join the same registry and are persisted by
   the OS in state.customRoles, then re-registered on the next visit. */
export function registerRole(def) {
  if (!def || !def.id) return null;
  if (ROLE_MAP[def.id]) return ROLE_MAP[def.id];
  const list = (v, f) => (Array.isArray(v) ? v.map((x) => String(x)).filter(Boolean) : String(v || f || '').split('|').map((s) => s.trim()).filter(Boolean));
  const role = {
    id: String(def.id), title: String(def.title || def.id), dept: DEPARTMENTS.some((d) => d.id === def.dept) ? def.dept : 'executive',
    level: ['L0', 'L1', 'L2', 'L3', 'L4'].includes(def.level) ? def.level : 'L2',
    manager: def.manager && ROLE_MAP[def.manager] ? def.manager : null,
    lead: STAFF_ROLE_IDS.includes(def.lead) ? def.lead : 'ceo',
    personality: String(def.personality || 'Professional, precise and transparent about uncertainty'),
    expertise: list(def.expertise, 'specialist analysis'),
    duties: list(def.duties, 'Own the assigned scope in this department'),
    tools: Array.from(new Set(list(def.tools, '').concat(TOOLS.free))),
    kpis: list(def.kpis, 'Deliverables accepted | Evidence coverage'),
    outputs: list(def.outputs, 'Specialist deliverable'),
    memoryScope: String(def.memoryScope || 'Role-scoped company memory; cannot read other employees private facts'),
    daily: [], canMultiRole: true, custom: true,
    costMonthlyUsd: Number.isFinite(Number(def.costMonthlyUsd)) ? Number(def.costMonthlyUsd) : 0,
    recruitedAt: def.recruitedAt || null, approvalId: def.approvalId || null
  };
  role.daily = role.duties.slice(0, 3).concat('Report KPI movement to the manager and the shared company memory');
  ROLES.push(role);
  ROLE_MAP[role.id] = role;
  role.peers = computePeers(role);
  return role;
}
export function unregisterRole(id) {
  const r = ROLE_MAP[id];
  if (!r || !r.custom) return false;
  delete ROLE_MAP[id];
  const i = ROLES.findIndex((x) => x.id === id);
  if (i >= 0) ROLES.splice(i, 1);
  for (const other of ROLES) other.peers = (other.peers || []).filter((p) => p !== id);
  return true;
}

export function rolesForDept(deptId) { return ROLES.filter((r) => r.dept === deptId); }
export function roleTitle(roleId) { return (ROLE_MAP[roleId] && ROLE_MAP[roleId].title) || roleId; }
export function leadStaffOf(roleId) { return (ROLE_MAP[roleId] && ROLE_MAP[roleId].lead) || roleId; }
export function deptOf(roleId) { return ROLE_MAP[roleId] ? ROLE_MAP[roleId].dept : null; }
export function deptInfo(deptId) { return DEPARTMENTS.find((d) => d.id === deptId) || null; }

/* ---------- Lifecycle: 29 stages ---------- */
const S = (id, n, phase, title, owner, collaborators, inputs, tasks, deliverableKind, deliverableTitle, success, approval, dependsOn, brief) => ({
  id, n, phase, title, owner, collaborators, inputs, tasks, deliverable: { kind: deliverableKind, title: deliverableTitle },
  success, approval: approval ? 'owner' : 'none', dependsOn, brief
});

export const STAGES = [
  S('idea-discovery', 1, 'A', 'Idea Discovery', 'cso', ['ceo', 'innovation-specialist', 'market-researcher'],
    ['Founder idea and constraints', 'Budget, geography and time horizon'],
    ['Frame the problem and the opportunity', 'Score three opportunity options against constraints'],
    'idea_brief', 'Idea Brief & Opportunity Scorecard',
    ['Problem, target customer and outcome are explicit', 'At least three options are ranked with stated assumptions'],
    true, [], 'Turn the founders raw idea into a ranked, testable opportunity thesis.'),
  S('market-research', 2, 'A', 'Market Research', 'market-researcher', ['business-analyst', 'data-analyst', 'competitive-intelligence-analyst'],
    ['Idea brief', 'Target geography and category'],
    ['Define market scope and segments', 'Estimate TAM/SAM/SOM with a transparent method and label confidence'],
    'market_research', 'Market Research Report',
    ['Every number states its method and confidence', 'Segments are specific enough to test'],
    false, ['idea-discovery'], 'Size the market and identify the segments worth validating.'),
  S('problem-validation', 3, 'A', 'Problem Validation', 'customer-researcher', ['product-manager', 'ux-researcher', 'innovation-specialist'],
    ['Idea brief', 'Market research', 'Customer access assumptions'],
    ['Design validation questions and interview guide', 'Record evidence strength and decide proceed / refine / stop'],
    'validation_report', 'Problem Validation Report',
    ['The core problem has direct evidence or is explicitly unvalidated', 'A proceed/pivot decision is recommended'],
    true, ['idea-discovery', 'market-research'], 'Test whether the target customer really has the problem.'),
  S('competitor-intelligence', 4, 'A', 'Competitor Intelligence', 'competitive-intelligence-analyst', ['cso', 'product-analyst', 'marketing-lead'],
    ['Idea brief', 'Category and market scope'],
    ['Map direct and indirect alternatives', 'Compare positioning, pricing and gaps with dated notes'],
    'competitor_matrix', 'Competitor & Alternatives Matrix',
    ['Alternatives include doing nothing and manual workflows', 'Differentiation hypothesis is explicit'],
    false, ['idea-discovery'], 'Find the real alternatives and a defensible differentiation angle.'),
  S('customer-research', 5, 'A', 'Customer Research', 'customer-researcher', ['ux-researcher', 'customer-success-lead', 'product-manager'],
    ['Idea brief', 'Market research', 'Interview guide'],
    ['Define primary customer segments and triggers', 'Synthesise pain, willingness to pay and objections'],
    'customer_insights', 'Customer Segmentation & Insights',
    ['Segments include triggers and willingness to pay', 'Observed feedback is separated from inference'],
    false, ['idea-discovery'], 'Describe the customer precisely enough to design and sell to them.'),

  S('business-model-design', 6, 'B', 'Business Model Design', 'business-strategist', ['cso', 'finance-lead', 'business-plan-specialist', 'marketing-lead'],
    ['Validation report', 'Market research', 'Competitor matrix', 'Customer insights'],
    ['Design revenue streams, pricing and delivery model', 'Stress-test unit economics and key assumptions'],
    'business_model', 'Business Model Canvas & Unit Economics',
    ['Revenue, cost and delivery mechanics fit together', 'Pricing logic and key risks are stated'],
    true, ['problem-validation', 'market-research', 'competitor-intelligence', 'customer-research'], 'Design how the business creates, delivers and captures value.'),
  S('financial-planning', 8, 'B', 'Financial Planning', 'finance-lead', ['financial-analyst', 'forecast-specialist', 'budget-manager'],
    ['Business model', 'Current cash and cost inputs'],
    ['Build a deterministic 24-month financial model', 'Compare conservative, base and optimistic scenarios'],
    'financial_model', 'Financial Model & Scenarios',
    ['All outputs are computed from stated inputs', 'Runway, break-even and unit economics are explicit'],
    true, ['business-model-design'], 'Model cash, runway, pricing and break-even before spending.'),
  S('business-plan', 7, 'B', 'Business Plan', 'business-plan-specialist', ['ceo', 'finance-lead', 'cso', 'product-manager'],
    ['Market research', 'Customer insights', 'Competitor matrix', 'Business model', 'Financial model'],
    ['Assemble the 27-section plan with evidence labels', 'Reconcile contradictions and list open assumptions'],
    'business_plan', 'Investor-Ready Business Plan',
    ['All 27 sections are present', 'Every material number has provenance or is marked Unknown'],
    true, ['business-model-design', 'financial-planning'], 'Produce the investor-grade business plan from evidence, not invention.'),
  S('legal-company-formation', 9, 'B', 'Legal & Company Formation Research', 'legal-researcher', ['compliance-officer', 'finance-lead', 'privacy-officer'],
    ['Business model', 'Target geography', 'Product data plan'],
    ['Research entity, licensing and privacy obligations', 'List official sources and questions for a local lawyer'],
    'legal_memo', 'Legal & Formation Memo',
    ['Each obligation has a source or is marked Unknown', 'Local counsel questions are explicit; no legal advice is invented'],
    true, ['business-model-design'], 'Surface formation, regulatory and privacy obligations without pretending to be a lawyer.'),
  S('branding-identity', 10, 'B', 'Branding & Identity', 'brand-strategist', ['3d-artist', 'marketing-lead', 'content-creator', 'ui-designer'],
    ['Customer insights', 'Business model', 'Competitor matrix'],
    ['Define brand promise, tone, naming and visual direction', 'Test differentiation and consistency'],
    'brand_guide', 'Brand Identity Guide',
    ['Promise and tone are specific and differentiated', 'Visual direction is accessible and consistent'],
    true, ['problem-validation', 'business-model-design'], 'Give the company a clear, honest identity.'),
  S('product-strategy', 11, 'C', 'Product Strategy', 'product-manager', ['ceo', 'cso', 'ux-researcher', 'software-architect'],
    ['Validation report', 'Business model', 'Financial model'],
    ['Choose the first product wedge and out-of-scope list', 'Define measurable outcomes and guiding constraints'],
    'product_strategy', 'Product Strategy & MVP Scope',
    ['MVP scope, out-of-scope and success metrics are explicit', 'Strategy fits budget and validated customer problem'],
    true, ['problem-validation', 'business-model-design', 'financial-planning'], 'Decide the winning product wedge and what not to build.'),
  S('product-design', 12, 'C', 'Product Design', 'product-designer', ['project-manager', 'ux-researcher', 'ui-designer', 'product-manager'],
    ['Product strategy', 'Customer insights'],
    ['Design the primary user journey and edge cases', 'Write acceptance criteria for the MVP'],
    'product_prd', 'Product Requirements & Flow',
    ['Primary flow covers happy path and key edge cases', 'Acceptance criteria are testable'],
    true, ['product-strategy'], 'Turn product strategy into concrete flows and requirements.'),
  S('ui-ux-design', 13, 'C', 'UI/UX Design', 'ux-designer', ['ui-designer', '3d-artist', 'product-designer'],
    ['Brand guide', 'Product requirements'],
    ['Design the interface, states and accessibility rules', 'Document the visual system and interaction feedback'],
    'ux_spec', 'UI/UX Specification',
    ['Design states include loading, empty, error and success', 'Accessibility and mobile constraints are covered'],
    true, ['branding-identity', 'product-design'], 'Define the experience and interface the product will ship.'),
  S('software-development', 14, 'C', 'Software Development', 'software-engineer', ['cto', 'software-architect', 'frontend-developer', 'backend-developer', 'ai-engineer', 'qa-engineer'],
    ['Product requirements', 'UI/UX spec', 'Technical constraints'],
    ['Define architecture, milestones and data contracts', 'Plan implementation with test and rollback strategy'],
    'build_plan', 'Technical Build Plan',
    ['Architecture and interfaces are explicit', 'Milestones include testing and rollback'],
    true, ['product-strategy', 'product-design', 'ui-ux-design'], 'Plan and prepare the build of the MVP.'),
  S('quality-assurance', 15, 'C', 'Quality Assurance', 'qa-engineer', ['software-engineer', 'security-engineer', 'product-manager'],
    ['Build plan', 'Acceptance criteria'],
    ['Define the acceptance and regression test plan', 'Verify evidence independently and record release gate'],
    'qa_report', 'QA Plan & Release Gate',
    ['Critical paths and edge cases are covered', 'Release gate has explicit pass/fail criteria'],
    true, ['software-development'], 'Verify the product against the requirements and security basics.'),

  S('marketing-strategy', 16, 'D', 'Marketing Strategy', 'marketing-lead', ['cmo', 'brand-strategist', 'performance-marketing-specialist', 'business-strategist'],
    ['Customer insights', 'Business model', 'Brand guide'],
    ['Choose channels, message and budget guardrails', 'Define a measurable go-to-market plan'],
    'gtm_plan', 'Go-to-Market Strategy',
    ['Channel choice follows customer evidence', 'Budget, message and metrics are explicit'],
    true, ['customer-research', 'business-model-design', 'branding-identity'], 'Decide how the product reaches its first customers.'),
  S('content-production', 17, 'D', 'Content Production', 'content-creator', ['3d-artist', 'social-media-manager', 'seo-specialist', 'brand-strategist'],
    ['Brand guide', 'Go-to-market plan'],
    ['Create the core message and content calendar', 'Draft proof-based launch content'],
    'content_package', 'Launch Content Package',
    ['Content answers a real customer question', 'No claim is published without evidence or approval'],
    true, ['branding-identity', 'marketing-strategy'], 'Produce the launch content in the brand voice.'),
  S('growth-acquisition', 18, 'D', 'Growth & Acquisition', 'performance-marketing-specialist', ['marketing-lead', 'seo-specialist', 'data-analyst', 'product-analyst'],
    ['QA release gate', 'Go-to-market plan', 'Content package'],
    ['Design acquisition experiments with success metrics', 'Define CAC, activation and payback tracking'],
    'growth_experiments', 'Growth Experiment Plan',
    ['Experiments have a falsifiable hypothesis and metric', 'Spend is capped and needs approval'],
    true, ['quality-assurance', 'marketing-strategy', 'content-production'], 'Plan measurable acquisition experiments and control spend.'),
  S('sales-crm', 19, 'D', 'Sales & CRM', 'sales-manager', ['lead-generation-agent', 'crm-specialist', 'account-manager', 'sales-analyst'],
    ['Business model', 'Go-to-market plan', 'Pricing'],
    ['Define the sales playbook and qualification criteria', 'Specify CRM stages, handover and forecast rules'],
    'sales_playbook', 'Sales Playbook & CRM Design',
    ['Pipeline stages and exit criteria are explicit', 'Outreach and contracts respect approval rules'],
    true, ['business-model-design', 'marketing-strategy'], 'Design a repeatable, honest sales process.'),
  S('customer-support', 20, 'D', 'Customer Support', 'customer-success-lead', ['customer-support-manager', 'support-agent', 'customer-experience-analyst'],
    ['QA release gate', 'Sales handover checklist'],
    ['Write onboarding, SLA and escalation playbooks', 'Define customer feedback loop into product'],
    'support_playbook', 'Customer Support Playbook',
    ['Onboarding, SLA and escalation paths are defined', 'Feedback loop has an owner and cadence'],
    false, ['quality-assurance', 'sales-crm'], 'Prepare onboarding and support before the first customer arrives.'),

  S('financial-management', 21, 'E', 'Financial Management', 'finance-lead', ['financial-controller', 'budget-manager', 'revenue-analyst'],
    ['Financial model', 'Sales and customer data'],
    ['Set up budget, ledger and monthly close controls', 'Compare actuals to plan and flag variance'],
    'finance_report', 'Finance Operating Report',
    ['Actuals and forecasts are separated', 'Payments and commitments require owner approval'],
    true, ['financial-planning', 'sales-crm'], 'Operate the finance function with deterministic numbers and approvals.'),
  S('operations-management', 22, 'E', 'Operations Management', 'coo', ['process-analyst', 'project-manager', 'hr-director'],
    ['Business plan', 'Product strategy', 'Delivery capacity'],
    ['Define operating cadence, owners and capacity', 'Identify bottlenecks and escalation paths'],
    'operations_plan', 'Operations & Capacity Plan',
    ['Every recurring process has an owner and cadence', 'Capacity constraints are explicit'],
    true, ['business-plan', 'product-strategy'], 'Run the company operating rhythm.'),
  S('hiring-workforce', 23, 'E', 'Hiring & Workforce', 'hr-director', ['recruitment-agent', 'workforce-manager', 'performance-analyst'],
    ['Financial model', 'Operations plan', 'Workload gaps'],
    ['Plan human and AI workforce capacity', 'Define role scorecards, KPIs and multi-role assignments'],
    'workforce_plan', 'Workforce & Hiring Plan',
    ['Roles map to real workload and budget', 'Multi-role assignments reduce cost without hiding accountability'],
    true, ['financial-planning', 'operations-management'], 'Plan the people and agents needed to execute.'),
  S('investor-relations', 24, 'E', 'Investor Relations', 'investor-relations-manager', ['finance-lead', 'business-plan-specialist', 'ceo'],
    ['Business plan', 'Finance operating report'],
    ['Prepare an honest investor update from verified metrics', 'Maintain data room index and FAQ'],
    'investor_update', 'Investor Update & Data Room Index',
    ['Every metric is traceable to recorded data', 'Risks and asks for help are explicit'],
    true, ['business-plan', 'financial-management'], 'Keep investors informed with truthful, traceable updates.'),
  S('fundraising', 25, 'E', 'Fundraising', 'fundraising-analyst', ['ceo', 'finance-lead', 'investor-relations-manager'],
    ['Financial model', 'Investor update', 'Use of funds'],
    ['Estimate capital needs and use of funds', 'Prepare the fundraising pack and milestone plan'],
    'fundraising_pack', 'Fundraising Pack & Milestones',
    ['Funding ask ties to milestones and runway', 'No valuation or commitment is stated as fact without evidence'],
    true, ['financial-management', 'investor-relations'], 'Prepare a credible fundraising process; negotiations stay human-approved.'),
  S('partnerships', 26, 'E', 'Partnerships', 'partnership-manager', ['business-strategist', 'legal-researcher', 'sales-manager'],
    ['Business model', 'Legal memo'],
    ['Define partner criteria and pipeline', 'Draft partnership scope and commercial guardrails'],
    'partnership_pipeline', 'Partnership Pipeline & Scope',
    ['Partner value is mutual and measurable', 'Contracts and commitments require approval'],
    true, ['business-model-design', 'legal-company-formation'], 'Find and structure partnerships that create real distribution or value.'),
  S('international-expansion', 27, 'E', 'International Expansion', 'expansion-strategist', ['cso', 'legal-researcher', 'finance-lead', 'customer-researcher'],
    ['Legal memo', 'Finance operating report', 'Business intelligence'],
    ['Score target markets on demand, cost and legal readiness', 'Design a staged entry plan with local unknowns'],
    'expansion_plan', 'International Expansion Plan',
    ['Market choice is justified with evidence and unknowns', 'Legal and capital requirements are explicit'],
    true, ['legal-company-formation', 'financial-management', 'business-intelligence'], 'Plan expansion into new geographies without gambling the runway.'),
  S('business-intelligence', 28, 'E', 'Business Intelligence', 'bi-specialist', ['data-analyst', 'forecast-specialist', 'product-analyst'],
    ['QA evidence', 'Sales data', 'Finance report'],
    ['Define the KPI registry and command dashboard', 'Connect company metrics and flag conflicts'],
    'bi_dashboard', 'KPI Registry & BI Plan',
    ['Every KPI has a formula, owner and source', 'Conflicting definitions are flagged'],
    false, ['quality-assurance', 'sales-crm', 'financial-management'], 'Make company performance visible and measurable.'),
  S('continuous-optimization', 29, 'E', 'Continuous Optimization', 'coo', ['ceo', 'bi-specialist', 'process-analyst', 'product-analyst'],
    ['Operations plan', 'BI report', 'Growth experiments'],
    ['Review performance, blockers and lessons', 'Propose the next test cycle with owners and metrics'],
    'optimization_review', 'Optimization Review & Next Cycle',
    ['Findings cite recorded evidence', 'Next cycle has owners, metrics and decision gates'],
    true, ['operations-management', 'business-intelligence', 'growth-acquisition'], 'Close the loop: learn from results and improve the system.')
];

export const STAGE_MAP = Object.fromEntries(STAGES.map((s) => [s.id, s]));

export const BUSINESS_PLAN_SECTIONS = [
  ['executive-summary', 'Executive Summary', 'ceo'], ['company-overview', 'Company Overview', 'ceo'],
  ['problem-solution', 'Problem & Solution', 'product-manager'], ['market-opportunity', 'Market Opportunity', 'cso'],
  ['tam-sam-som', 'TAM / SAM / SOM', 'market-researcher'], ['market-research', 'Market Research', 'market-researcher'],
  ['competitor-analysis', 'Competitor Analysis', 'competitive-intelligence-analyst'], ['customer-segmentation', 'Customer Segmentation', 'customer-researcher'],
  ['value-proposition', 'Value Proposition', 'product-manager'], ['business-model', 'Business Model', 'business-strategist'],
  ['revenue-streams', 'Revenue Streams', 'finance-lead'], ['pricing-strategy', 'Pricing Strategy', 'finance-lead'],
  ['go-to-market', 'Go-to-Market Strategy', 'marketing-lead'], ['marketing-plan', 'Marketing Plan', 'marketing-lead'],
  ['sales-strategy', 'Sales Strategy', 'sales-manager'], ['product-roadmap', 'Product Roadmap', 'product-manager'],
  ['technology-architecture', 'Technology Architecture', 'cto'], ['operational-plan', 'Operational Plan', 'coo'],
  ['organizational-structure', 'Organizational Structure', 'hr-director'], ['financial-forecast', 'Financial Forecast', 'finance-lead'],
  ['cash-flow', 'Cash Flow', 'finance-lead'], ['break-even', 'Break-even Analysis', 'financial-analyst'],
  ['unit-economics', 'Unit Economics', 'finance-lead'], ['risk-assessment', 'Risk Assessment', 'ceo'],
  ['funding-requirements', 'Funding Requirements', 'fundraising-analyst'], ['investment-strategy', 'Investment Strategy', 'investor-relations-manager'],
  ['international-expansion', 'International Expansion', 'expansion-strategist']
].map(([id, title, owner]) => ({ id, title, owner }));

export const MEETING_TYPES = [
  { id: 'daily-standup', title: 'Daily Standup', participants: ['ceo', 'coo', 'project-manager'], purpose: 'Surface progress, today priorities and blockers.' },
  { id: 'strategy', title: 'Strategy Meeting', participants: ['ceo', 'cso', 'finance-lead', 'product-manager'], purpose: 'Decide strategic priorities and constraints.' },
  { id: 'decision', title: 'Decision Meeting', participants: ['ceo', 'cso', 'finance-lead', 'legal-researcher'], purpose: 'Compare options and prepare an owner decision.' },
  { id: 'problem-solving', title: 'Problem Solving', participants: ['coo', 'project-manager', 'software-engineer', 'qa-engineer'], purpose: 'Diagnose a blocked task and assign a fix.' },
  { id: 'performance-review', title: 'Performance Review', participants: ['coo', 'hr-director', 'performance-analyst'], purpose: 'Review KPI movement and capacity.' },
  { id: 'crisis', title: 'Crisis Meeting', participants: ['ceo', 'coo', 'finance-lead', 'legal-researcher'], purpose: 'Contain a material risk and decide next actions.' },
  { id: 'product-planning', title: 'Product Planning', participants: ['product-manager', 'ux-designer', 'software-engineer', 'customer-success-lead'], purpose: 'Turn evidence into a product scope and task plan.' },
  { id: 'financial-review', title: 'Financial Review', participants: ['finance-lead', 'financial-analyst', 'budget-manager', 'ceo'], purpose: 'Compare actuals with plan and adjust the budget.' },
  { id: 'investment-review', title: 'Investment Review', participants: ['ceo', 'finance-lead', 'investor-relations-manager', 'fundraising-analyst'], purpose: 'Review fundraising readiness and investor narrative.' },
  { id: 'board-review', title: 'Board Review', participants: ['ceo', 'cso', 'finance-lead', 'legal-researcher', 'customer-success-lead'], purpose: 'Independent board scrutiny: each director votes with reasons and conditions before the founder decides.' },
  { id: 'retrospective', title: 'Retrospective', participants: ['coo', 'project-manager', 'process-analyst', 'bi-specialist'], purpose: 'Capture lessons learned and propose process fixes.' }
];
export const MEETING_TYPE_MAP = Object.fromEntries(MEETING_TYPES.map((m) => [m.id, m]));

export const THINKING_GROUPS = {
  finance: ['finance-lead', 'financial-analyst', 'forecast-specialist', 'budget-manager'],
  market: ['market-researcher', 'cso', 'competitive-intelligence-analyst', 'marketing-lead'],
  product: ['product-manager', 'ux-researcher', 'ux-designer', 'product-designer'],
  technology: ['cto', 'software-architect', 'software-engineer', 'ai-engineer', 'security-engineer'],
  legal: ['legal-researcher', 'compliance-officer', 'privacy-officer'],
  operations: ['coo', 'process-analyst', 'hr-director'],
  sales: ['sales-manager', 'crm-specialist', 'customer-success-lead', 'performance-marketing-specialist']
};

/* Choose the specialists the Thinking Room should consult for a question. */
export function selectThinkingRoles(question, max = 5) {
  const q = String(question || '').toLowerCase();
  const picked = [];
  const add = (role) => { if (role && ROLE_MAP[role] && !picked.includes(role)) picked.push(role); };
  add('ceo');
  add('cso');
  const rules = [
    [/\b(price|pricing|cost|budget|runway|burn|cash|fund|revenue|margin|profit|financ|raise|valuation|سرمایه|هزینه|بودجه|قیمت|مالی)\b/, 'finance'],
    [/\b(market|competitor|customer|segment|launch|position|brand|marketing|campaign|growth|بازار|رقبا|مشتری|بازاریابی|برند)\b/, 'market'],
    [/\b(product|feature|mvp|design|ux|user|prototype|scope|roadmap|محصول|طراحی|کاربر)\b/, 'product'],
    [/\b(tech|architecture|build|code|ai|model|security|infra|deploy|api|فناوری|معماری|امنیت|برنامه)\b/, 'technology'],
    [/\b(legal|entity|license|privacy|compliance|contract|country|regulat|حقوقی|قانون|قرارداد|مجوز)\b/, 'legal'],
    [/\b(hire|hiring|team|workforce|capacity|operations|process|ops|نیرو|تیم|عملیات|استخدام)\b/, 'operations'],
    [/\b(sales|crm|pipeline|outreach|support|retention|فروش|پشتیبانی)\b/, 'sales']
  ];
  for (const [re, group] of rules) {
    if (!re.test(q)) continue;
    for (const role of THINKING_GROUPS[group] || []) { if (picked.length < max) add(role); }
  }
  if (picked.length < 3) {
    for (const role of ['finance-lead', 'product-manager', 'market-researcher']) if (picked.length < Math.min(max, 5)) add(role);
  }
  return picked.slice(0, max);
}

export function defaultParticipantsFor(meetingType) {
  const m = MEETING_TYPE_MAP[meetingType];
  return m ? m.participants.slice() : ['ceo', 'coo', 'project-manager'];
}
