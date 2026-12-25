/* =========================================================
   LIVE STARTUP SCENARIO — website idea for Pet

   A built-in end-to-end scenario that the real StartupOrg drives through all
   six rooms: idea intake at the CEO, PM planning and task transfers, market
   research, website UX design, brand/assets, product spec, technical
   feasibility, development plan, finance and customer readiness, ending with
   the CEO's written decision report. Every stage is a real TaskSystem task
   with a deliverable, evidence and an independent reviewer; the live stage log
   and room switches make the whole process visible in the room.
   ========================================================= */

export const LIVE_SCENARIOS = [
  {
    id: 'petcare-website',
    title: 'PetCare Hub — pet care booking website',
    short: 'Pet website',
    domain: 'website',
    brief: 'Launch a new website for pet owners: find trusted vets, groomers and pet sitters, compare services, book appointments and keep pet health records. Take the idea from zero to a launch decision across all six rooms with real tasks, evidence and a CEO report.',
    audience: 'pet owners (primary) and independent vets, groomers and pet sitters (supply side)',
    promise: 'Trusted local pet-care providers, transparent prices and a three-step booking flow.',
    risks: ['provider verification and trust', 'two-sided marketplace cold start', 'booking, cancellation and payment handling', 'privacy of pet health records']
  }
];

export function getScenario(id) {
  if (id && typeof id === 'object') return id;
  return LIVE_SCENARIOS.find((s) => s.id === id) || LIVE_SCENARIOS[0];
}

/* The default six-room workflow is extended for a website scenario with the
   two specialists that only a website/product launch needs: the UX design lead
   and the brand/3D lead. Existing callers that pass no domain keep the exact
   original six stages. */
export function withScenarioStages(baseStages, domain) {
  if (domain !== 'website') return baseStages;
  const design = {
    key: 'design', role: 'ux-designer', kind: 'design_review', title: 'Website UX & journey design review',
    reviewer: 'project-manager', dependsOn: ['research'], activity: 'focus',
    acceptance: ['the primary pet-owner journey from search to booking is concrete and mobile-first', 'usability risks, accessibility and measurable design criteria are stated'],
    briefDialogue: ['project-manager', 'ux-designer']
  };
  const brand = {
    key: 'brand', role: '3d-artist', kind: 'brand_review', title: 'Brand, visual identity & asset plan',
    reviewer: 'project-manager', dependsOn: ['design'], activity: 'focus',
    acceptance: ['brand fit, visual direction and trust cues for pet owners are defined', 'asset production cost and a lightweight web asset plan are stated'],
    briefDialogue: ['project-manager', '3d-artist']
  };
  const out = [];
  for (const st of baseStages) {
    out.push(st);
    if (st.key === 'research') out.push(design, brand);
  }
  return out.map((st) => {
    if (st.key === 'spec') return Object.assign({}, st, { dependsOn: ['research', 'design', 'brand'] });
    if (st.key === 'feasibility') return Object.assign({}, st, { dependsOn: ['spec', 'design', 'brand'] });
    if (st.key === 'development') return Object.assign({}, st, { dependsOn: ['feasibility', 'design', 'brand'] });
    if (st.key === 'finance') return Object.assign({}, st, { dependsOn: ['spec', 'development'] });
    if (st.key === 'cs') return Object.assign({}, st, { dependsOn: ['spec', 'design'] });
    return st;
  });
}

/* Full visible stage list for the live scenario timeline. The optional
   roleRoom/chief/coordinator hooks let an API-generated blueprint supply its
   own staff ids and rooms; the static defaults stay exactly as before. */
export function scenarioTimeline(stageDefs, roleRoom = null, chiefRole = 'ceo', coordinatorRole = 'project-manager') {
  const chief = chiefRole || 'ceo', coordinator = coordinatorRole || 'project-manager';
  const roomFor = (role) => (typeof roleRoom === 'function' && roleRoom(role)) || (
    role === 'ai-researcher' || role === 'software-engineer' ? 'rnd'
      : role === 'marketing-lead' ? 'marketing'
        : role === 'finance-lead' ? 'finance'
          : role === 'customer-success-lead' ? 'support'
            : role === 'project-manager' || role === 'ux-designer' || role === '3d-artist' ? 'product' : 'ceo'
  );
  const list = [
    { key: 'intake', title: 'Idea intake & opportunity brief', role: chief, room: roomFor(chief) },
    { key: 'plan', title: 'PM breaks the brief into room tasks & transfers', role: coordinator, room: roomFor(coordinator) }
  ];
  for (const st of stageDefs || []) {
    list.push({ key: st.key, title: st.title, role: st.role, room: roomFor(st.role) });
  }
  list.push({ key: 'report', title: 'Final decision pack & launch gate', role: chief, room: roomFor(chief) });
  return list;
}
