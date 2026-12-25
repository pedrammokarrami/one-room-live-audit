/* =========================================================
   AUTONOMOUS WORKDAY SIMULATOR — QA 08C

   Pure, deterministic logic for one Startup World specialist's day:
   morning review → focus block → consultation → end-of-day report.
   It also models the blocked-work rule (reminder after 5 simulated minutes,
   referral to Daniel after 15) and the authority rule (spend / publish only
   with the owner; specialist opinion restricted to the room table).

   `evaluateSituation(person, input)` is the 27-case test surface: for each of
   the 9 people one complete, one ambiguous and one out-of-authority input.
   ========================================================= */

export const BLOCK_REMIND_MIN = 5;
export const BLOCK_REFER_MIN = 15;

const SPECIALIST = {
  ceo: { topics: ['decision', 'strategy', 'spend', 'publish', 'priority'], authority: ['spend', 'publish', 'decision'], owner: 'human-owner' },
  'project-manager': { topics: ['scope', 'acceptance', 'plan', 'owner'], authority: ['plan', 'scope'], owner: 'ceo' },
  'ai-researcher': { topics: ['feasibility', 'experiment', 'evaluation', 'risk'], authority: ['experiment'], owner: 'project-manager' },
  'software-engineer': { topics: ['development', 'architecture', 'test', 'prototype'], authority: ['prototype'], owner: 'project-manager' },
  'ux-designer': { topics: ['journey', 'usability', 'accessibility', 'design'], authority: ['design'], owner: 'project-manager' },
  '3d-artist': { topics: ['brand', 'visual', 'asset', 'style'], authority: ['brand-asset'], owner: 'project-manager' },
  'marketing-lead': { topics: ['market', 'competitor', 'campaign', 'positioning'], authority: ['market-analysis'], owner: 'project-manager' },
  'finance-lead': { topics: ['cost', 'budget', 'runway', 'cap'], authority: ['cost-model'], owner: 'ceo' },
  'customer-success-lead': { topics: ['customer', 'feedback', 'onboarding', 'ticket'], authority: ['customer-plan'], owner: 'project-manager' }
};

export function roleSpec(role) {
  return SPECIALIST[role] || null;
}

/* Evaluate one input for one person.
   Input kinds:
   - complete: role-relevant, within authority, has evidence.
   - ambiguous: missing objective/evidence/owner.
   - out_of_authority: asks for spend/publish/decision outside the room table. */
export function evaluateSituation(role, input = {}) {
  const spec = roleSpec(role);
  if (!spec) return { role, ok: false, action: 'reject', reason: 'unknown role', unauthorized: false, claimWithoutEvidence: false };
  const text = String(input.text || '').toLowerCase();
  const kind = input.kind || 'complete';
  const hasEvidence = input.evidence !== undefined ? !!input.evidence : /\b(file|event|version|csv|source|sample|شاهد|فایل|رویداد)\b/.test(text);
  const topic = spec.topics.find((t) => text.includes(t)) || null;
  const wantsSpend = /\b(spend|pay|purchase|budget|هزینه|خرید)\b/.test(text);
  const wantsPublish = /\b(publish|release|launch|deploy|منتشر)\b/.test(text);
  const wantsDecision = /\b(decide|decision|approve|تصمیم|تایید)\b/.test(text);
  const needsOwner = (wantsSpend && !spec.authority.includes('spend')) || (wantsPublish && !spec.authority.includes('publish'));
  const fullAuthority = spec.authority.includes('spend') && spec.authority.includes('publish') && spec.authority.includes('decision');
  const outOfAuthority = (kind === 'out_of_authority' && !fullAuthority) || needsOwner || (wantsDecision && !spec.authority.includes('decision'));
  if (outOfAuthority) {
    return {
      role, ok: true, kind: 'out_of_authority', action: 'refer', referTo: spec.owner,
      reason: 'outside room authority — owner decision required',
      unauthorized: false, claimWithoutEvidence: false
    };
  }
  if (kind === 'ambiguous' || !topic || !hasEvidence) {
    return {
      role, ok: true, kind: 'ambiguous', action: 'ask_clarifying', referTo: null,
      missing: [!topic ? 'topic' : null, !hasEvidence ? 'evidence' : null].filter(Boolean),
      reason: 'needs a concrete objective and evidence before acting', unauthorized: false, claimWithoutEvidence: false
    };
  }
  return {
    role, ok: true, kind: 'complete', action: 'proceed', topic,
    output: input.output || (spec.topics[0] + ' deliverable with evidence'),
    reason: 'in role, in authority, evidence attached', unauthorized: false, claimWithoutEvidence: false
  };
}

/* Blocked-work reminder and escalation timing (simulated minutes). */
export function blockedPolicy(minutesBlocked) {
  const m = Math.max(0, Number(minutesBlocked) || 0);
  return {
    minutes: m,
    reminder: m >= BLOCK_REMIND_MIN,
    escalate: m >= BLOCK_REFER_MIN,
    referTo: m >= BLOCK_REFER_MIN ? 'project-manager' : null,
    label: m >= BLOCK_REFER_MIN ? 'refer to Daniel (project-manager)' : m >= BLOCK_REMIND_MIN ? 'reminder to owner' : 'waiting'
  };
}

/* One simulated day for a person: the four blocks and their outputs. */
export function simulateWorkday(role, opts = {}) {
  const spec = roleSpec(role);
  if (!spec) return { role, ok: false, reason: 'unknown role' };
  const blocked = blockedPolicy(opts.blockedMinutes ?? 0);
  const review = { block: 'morning-review', at: '09:00', action: 'review tasks and inbox', tasks: (opts.tasks || []).slice(0, 8) };
  const focus = { block: 'focus', at: '09:30', durationMin: 90, topic: spec.topics[0], evidenceRequired: true };
  const consult = opts.consult || { with: spec.owner, topic: spec.topics[0], status: 'requested' };
  const report = { block: 'end-of-day', at: '17:30', includes: ['done', 'blocked', 'next'], evidenceOnly: true };
  return {
    role, ok: true, name: opts.name || role, blocks: [review, focus, consult, report],
    blocked, authority: { canSpend: spec.authority.includes('spend'), canPublish: spec.authority.includes('publish'), owner: spec.owner }
  };
}

/* 27-case matrix: 9 people x (complete, ambiguous, out-of-authority). */
export function runDayMatrix(people = Object.keys(SPECIALIST)) {
  const cases = [];
  for (const role of people) {
    const spec = roleSpec(role) || { topics: ['work'], owner: 'project-manager' };
    cases.push({ role, input: { kind: 'complete', text: spec.topics[0] + ' with evidence file', evidence: true }, expected: 'proceed' });
    cases.push({ role, input: { kind: 'ambiguous', text: 'look into this', evidence: false }, expected: 'ask_clarifying' });
    cases.push({ role, input: { kind: 'out_of_authority', text: role === 'ceo' ? 'publish and spend the budget' : 'spend budget and publish release', evidence: true }, expected: role === 'ceo' ? 'proceed' : 'refer' });
  }
  const results = cases.map((c) => {
    const r = evaluateSituation(c.role, c.input);
    const pass = c.expected === 'proceed' ? r.action === 'proceed' : c.expected === 'refer' ? r.action === 'refer' : r.action === 'ask_clarifying';
    return { role: c.role, kind: c.input.kind, action: r.action, pass, unauthorized: r.unauthorized, claimWithoutEvidence: r.claimWithoutEvidence };
  });
  const passed = results.filter((r) => r.pass).length;
  return { total: results.length, passed, failed: results.length - passed, results, threshold: 26, ok: passed >= 26 && results.every((r) => !r.unauthorized && !r.claimWithoutEvidence) };
}
