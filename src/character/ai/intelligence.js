/* =========================================================
   MISSION 05 — NPC IDENTITY, SPECIALIZED INTELLIGENCE & AUTONOMY

   Two pure-data layers sit between the roster (who a person is) and the
   utility engine in brain.js (what they choose to do):

   - ARCHETYPES: ten personality archetypes. An archetype is not a label:
     its kind biases, duration scale, walking scale, answer length and help
     seeking rule are read by the brain at every decision, so an
     independent researcher spends the shift in deep work while a
     confident team leader walks the floor checking progress.

   - PROFESSION_RULES: one decision-rule table per profession: which task
     kinds and individual tasks it prefers, how much it consults, how long
     its work blocks run, what counts as success, what its known failure
     modes are, what it asks for help with and what it hands off.

   Both tables are deterministic constants. The only randomness in the
   workforce is the brain's seeded noise (mulberry32); every decision is
   repeatable for the same seed.
   ========================================================= */

const k = (o) => Object.assign({
  focus: 1, review: 1, consult: 1, visit: 1, break: 1, inspect: 1
}, o);

export const ARCHETYPES = {
  'independent-researcher': {
    id: 'independent-researcher', label: 'Independent researcher',
    summary: 'Works alone in long deep blocks and consults only when a result needs a second pair of eyes.',
    kindBias: k({ focus: 1.24, review: 1.05, consult: 0.72, visit: 0.74, break: 0.9, inspect: 0.95 }),
    durationScale: 1.1, walkScale: 0.95, answerScale: 0.85, helpSeeking: 'trusted-peer'
  },
  'analytical-problem-solver': {
    id: 'analytical-problem-solver', label: 'Analytical problem solver',
    summary: 'Takes work apart methodically, reviews evidence and inspects results before calling anything done.',
    kindBias: k({ focus: 1.12, review: 1.2, consult: 0.9, visit: 0.85, break: 0.95, inspect: 1.1 }),
    durationScale: 1.04, walkScale: 0.98, answerScale: 1.0, helpSeeking: 'evidence-first'
  },
  'detail-oriented-perfectionist': {
    id: 'detail-oriented-perfectionist', label: 'Detail-oriented perfectionist',
    summary: 'Spends longer on every block, checks its own work twice and treats an inspection as part of the job.',
    kindBias: k({ focus: 1.16, review: 1.26, consult: 0.82, visit: 0.76, break: 0.82, inspect: 1.22 }),
    durationScale: 1.12, walkScale: 0.96, answerScale: 1.05, helpSeeking: 'same-discipline'
  },
  'creative-innovator': {
    id: 'creative-innovator', label: 'Creative innovator',
    summary: 'Moves between the studio and the floor, brings work for feedback and turns reviews into new directions.',
    kindBias: k({ focus: 1.0, review: 1.16, consult: 1.16, visit: 1.28, break: 1.05, inspect: 0.96 }),
    durationScale: 0.98, walkScale: 1.03, answerScale: 1.0, helpSeeking: 'cross-discipline'
  },
  'quiet-specialist': {
    id: 'quiet-specialist', label: 'Quiet specialist',
    summary: 'Keeps a narrow, precise lane: deep work, few conversations and short, exact answers when asked.',
    kindBias: k({ focus: 1.2, review: 1.08, consult: 0.68, visit: 0.68, break: 0.9, inspect: 1.04 }),
    durationScale: 1.06, walkScale: 0.95, answerScale: 0.78, helpSeeking: 'trusted-peer'
  },
  'curious-experimentalist': {
    id: 'curious-experimentalist', label: 'Curious experimentalist',
    summary: 'Probes the room and its instruments: inspects stations, visits other teams and discusses findings.',
    kindBias: k({ focus: 0.96, review: 1.1, consult: 1.12, visit: 1.2, break: 0.98, inspect: 1.26 }),
    durationScale: 0.96, walkScale: 1.02, answerScale: 0.95, helpSeeking: 'cross-discipline'
  },
  'fast-paced-executor': {
    id: 'fast-paced-executor', label: 'Fast-paced executor',
    summary: 'Runs short, frequent work blocks, keeps breaks brief and hands work on instead of polishing it alone.',
    kindBias: k({ focus: 1.18, review: 0.94, consult: 1.0, visit: 0.9, break: 0.8, inspect: 1.0 }),
    durationScale: 0.84, walkScale: 1.05, answerScale: 0.9, helpSeeking: 'immediate-colleague'
  },
  'confident-team-leader': {
    id: 'confident-team-leader', label: 'Confident team leader',
    summary: 'Walks the floor, checks progress with the team, takes meetings and speaks for longer when consulted.',
    kindBias: k({ focus: 0.94, review: 1.04, consult: 1.42, visit: 1.3, break: 0.98, inspect: 0.94 }),
    durationScale: 0.98, walkScale: 1.04, answerScale: 1.18, helpSeeking: 'leadership-peer'
  },
  'friendly-collaborator': {
    id: 'friendly-collaborator', label: 'Friendly collaborator',
    summary: 'Answers colleagues first, brings design questions to the team and prefers working with someone over alone.',
    kindBias: k({ focus: 0.98, review: 1.08, consult: 1.36, visit: 1.24, break: 1.0, inspect: 0.98 }),
    durationScale: 1.0, walkScale: 1.0, answerScale: 1.12, helpSeeking: 'any-colleague'
  },
  'strategic-thinker': {
    id: 'strategic-thinker', label: 'Strategic thinker',
    summary: 'Looks at the whole release: longer planning blocks, checks stations and visits the teams it gates.',
    kindBias: k({ focus: 1.1, review: 1.22, consult: 1.02, visit: 1.14, break: 0.92, inspect: 1.08 }),
    durationScale: 1.08, walkScale: 0.99, answerScale: 1.06, helpSeeking: 'same-discipline'
  }
};

export function archetypeFor(profile) {
  if (!profile) return null;
  if (profile.archetype && ARCHETYPES[profile.archetype]) return ARCHETYPES[profile.archetype];
  return null;
}

const r = (o) => Object.assign({
  kindBias: k(), taskBias: {}, consultBias: 1, durationScale: 1, responseScale: 1,
  walkSpeed: 1.2
}, o);

/* Each profession's own decision rules: what it prefers, what it treats as
   success, what blocks it and who it asks when it is blocked. */
export const PROFESSION_RULES = {
  'ai-researcher': r({
    kindBias: k({ focus: 1.12, review: 1.02, consult: 0.86, visit: 0.8, break: 0.98, inspect: 0.94 }),
    taskBias: { 'run-experiment': 1.16, 'research-wall': 1.06, 'discuss-findings': 0.92 },
    consultBias: 0.9, durationScale: 1.08, responseScale: 0.92, walkSpeed: 1.18,
    successCriteria: 'the experiment result is recorded with an evaluation score and the finding is in the notebook',
    failureModes: ['evaluation harness unavailable', 'colleague host busy when the question is ready'],
    helpTopic: 'asks for a peer review of an experiment blocker',
    handoff: 'hands the recorded findings to the data-scientist'
  }),
  'software-engineer': r({
    kindBias: k({ focus: 1.14, review: 1.08, consult: 1.04, visit: 0.86, break: 0.96, inspect: 0.98 }),
    taskBias: { 'write-code': 1.16, 'debug-build': 1.1, 'pair-programming': 1.08 },
    consultBias: 1.05, durationScale: 1.02, responseScale: 1.0, walkSpeed: 1.24,
    successCriteria: 'the diff is reviewed and the atlas build passes its replay harness',
    failureModes: ['replay harness regression', 'controller integration blocked on another team'],
    helpTopic: 'asks for a code review of the blocked diff',
    handoff: 'hands the failing build to the qa-engineer'
  }),
  'robotics-engineer': r({
    kindBias: k({ focus: 1.14, review: 1.08, consult: 0.96, visit: 0.82, break: 0.94, inspect: 1.16 }),
    taskBias: { 'test-motion': 1.14, 'inspect-robot': 1.12, 'integration-request': 0.98 },
    consultBias: 0.98, durationScale: 1.04, responseScale: 1.04, walkSpeed: 1.2,
    successCriteria: 'the bay arm holds its motion path inside the safety envelope and the gripper is calibrated',
    failureModes: ['actuator tolerance out of the safety envelope', 'controller integration not ready'],
    helpTopic: 'asks for the controller integration for the bay arm',
    handoff: 'hands the calibrated arm to the hardware-engineer for the tolerance stack'
  }),
  '3d-artist': r({
    kindBias: k({ focus: 1.12, review: 1.12, consult: 1.14, visit: 1.06, break: 0.98, inspect: 0.98 }),
    taskBias: { 'model-asset': 1.14, 'design-review': 1.12, 'look-dev': 1.04 },
    consultBias: 1.16, durationScale: 1.0, responseScale: 1.02, walkSpeed: 1.16,
    successCriteria: 'the campaign hero asset passes its reference check and the look-dev pass is on budget',
    failureModes: ['reference check fails', 'design spec changed under the asset'],
    helpTopic: 'asks for a design review of the blocked asset',
    handoff: 'hands the visual system to the ux-designer'
  }),
  'cybersecurity-expert': r({
    kindBias: k({ focus: 1.16, review: 1.12, consult: 0.78, visit: 0.82, break: 0.96, inspect: 1.06 }),
    taskBias: { 'threat-model': 1.16, 'audit-trail': 1.08, 'security-review': 0.88 },
    consultBias: 0.86, durationScale: 1.06, responseScale: 0.82, walkSpeed: 1.22,
    successCriteria: 'the access audit trail is clear and every telemetry route is signed',
    failureModes: ['unsigned checkpoint on the inference cluster', 'audit key revoked mid-review'],
    helpTopic: 'asks for the telemetry access policy review',
    handoff: 'hands the open audit finding to the data-scientist'
  }),
  'data-scientist': r({
    kindBias: k({ focus: 1.14, review: 1.08, consult: 0.96, visit: 0.84, break: 0.96, inspect: 1.04 }),
    taskBias: { 'model-forecast': 1.16, 'analyse-telemetry': 1.1, 'share-corpus': 1.0 },
    consultBias: 0.98, durationScale: 1.02, responseScale: 0.98, walkSpeed: 1.18,
    successCriteria: 'the capacity forecast validates against the telemetry and the metric definitions are shared',
    failureModes: ['telemetry cluster missing a window', 'evaluation corpus not shared yet'],
    helpTopic: 'asks for the evaluation corpus review',
    handoff: 'hands the validated forecast to the project-manager'
  }),
  'hardware-engineer': r({
    kindBias: k({ focus: 1.14, review: 1.06, consult: 0.98, visit: 0.86, break: 0.94, inspect: 1.12 }),
    taskBias: { 'bench-bringup': 1.16, 'thermal-soak': 1.08, 'integration-handover': 1.04 },
    consultBias: 0.98, durationScale: 0.96, responseScale: 0.94, walkSpeed: 1.2,
    successCriteria: 'the demo board survives thermal soak and the board reaches QA with its tolerance stack',
    failureModes: ['bench supply current-limited', 'connector reliability finding open'],
    helpTopic: 'asks for the tolerance stack review for the failed board',
    handoff: 'hands the failed board to the qa-engineer for triage'
  }),
  'project-manager': r({
    kindBias: k({ focus: 0.96, review: 1.02, consult: 1.42, visit: 1.26, break: 0.96, inspect: 0.94 }),
    taskBias: { 'progress-sweep': 1.28, 'team-visit': 1.16, 'plan-roadmap': 1.04 },
    consultBias: 1.46, durationScale: 0.96, responseScale: 1.16, walkSpeed: 1.26,
    successCriteria: 'the quarter plan has its decisions logged and each team reports progress',
    failureModes: ['reporting team unavailable for the progress check', 'open decision still unresolved'],
    helpTopic: 'asks for a progress check with the blocked team',
    handoff: 'hands the decision record to the project-manager peer'
  }),
  'ux-designer': r({
    kindBias: k({ focus: 1.04, review: 1.1, consult: 1.32, visit: 1.14, break: 0.98, inspect: 1.04 }),
    taskBias: { 'design-flow': 1.08, 'research-sync': 1.16, 'design-critique': 1.1 },
    consultBias: 1.34, durationScale: 1.0, responseScale: 1.12, walkSpeed: 1.16,
    successCriteria: 'the onboarding flow passes its research session and the design system stays accessible',
    failureModes: ['research participant not available', 'interaction latency outside the design spec'],
    helpTopic: 'asks for a design crit of the blocked flow',
    handoff: 'hands the design tokens to the 3d-artist'
  }),
  'qa-engineer': r({
    kindBias: k({ focus: 1.12, review: 1.14, consult: 1.08, visit: 0.94, break: 0.94, inspect: 1.1 }),
    taskBias: { 'run-suite': 1.16, 'reproduce-bug': 1.12, 'report-bug': 1.12 },
    consultBias: 1.1, durationScale: 0.98, responseScale: 1.02, walkSpeed: 1.22,
    successCriteria: 'the regression is reproduced and the defect is reported with a release-gate decision',
    failureModes: ['reproduce fails on the slow profile', 'defect owner unavailable for the report'],
    helpTopic: 'asks for a defect triage with the blocking engineer',
    handoff: 'hands the reproduced defect to the software-engineer'
  })
};

export function rulesFor(profile) {
  if (!profile) return null;
  if (profile.id && PROFESSION_RULES[profile.id]) return PROFESSION_RULES[profile.id];
  return null;
}

/* The kind of social event an employee's request is. The scenario depends on
   who is asking, the task and the professional topic: a manager's progress
   check, QA's defect report, a design or code review, or an ordinary
   technical consultation. A blocked employee asking for help uses
   'help-request'. */
export function interactionKind(profile, intent) {
  if (!intent) return 'consult';
  if (intent.helpRequest) return 'help-request';
  const id = intent.taskId || '';
  const topic = intent.topic || '';
  const pid = profile && profile.id;
  if (pid === 'project-manager' || /checks progress|progress/i.test(topic)) return 'progress-check';
  if (pid === 'qa-engineer' || /regression|defect|failed board|triage|bug/i.test(topic)) return 'defect-report';
  if (/review|visual system|design spec|artboards|code review|reference|tolerance/i.test(topic) ||
      id === 'design-review' || id === 'reference-review' || id === 'design-critique' || id === 'review-code' || id === 'tolerance-review') {
    return 'review-request';
  }
  return 'consult';
}
