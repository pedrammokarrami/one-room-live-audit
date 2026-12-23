/* =========================================================
   PETROS WORKFORCE — ten employees, ten professions

   Every person in the lab is cast from this roster. An employee is not a
   repainted clone: the profile carries a Rocketbox model of its own, a
   palette, a build, a set of worn accessories, a personality, an expertise,
   a goal set, a work schedule, a behaviour profile, relationships and the
   department (per identity) its workstation belongs to.

   The roster is pure data. The brain (src/character/ai/brain.js) turns it
   into decisions; the behaviour machine (src/character/behaviors/employee.js)
   turns decisions into movement and animation. Supporting staff — the
   analysts, associates and assistants who fill the rest of the room — are
   generated from the same shape by `supportProfile(seed)`.
   ========================================================= */

const p = (o) => Object.assign({
  curiosity: 0.6, focus: 0.6, sociability: 0.5, pace: 0.6, diligence: 0.7,
  precision: 0.7, creativity: 0.5, empathy: 0.5, stress: 0.35
}, o);

/* Department per identity. The startup overview houses all ten in ten pods;
   the Technology R&D Lab spreads them across its six groups by profession. */
const D = (startup, techlab, psychology, hq) => ({ startup, techlab, psychology, hq });

export const EMPLOYEES = [
  {
    id: 'ai-researcher', name: 'Dr. Noor Haddad', profession: 'AI Researcher', callsign: 'NOOR',
    title: 'Principal AI Researcher', pronouns: 'she/her',
    dept: D('lab', 'ai', 'assessment', 'ventures'),
    persona: {
      model: 'Business_Female_02', height: 1.69, build: 0.97, torso: 1.0, arms: 0.98,
      skin: '#c99a76', hair: '#241a14', suit: '#2c3a46', shirt: '#dfe9ee', accent: '#52dfd1',
      accessories: ['tablet', 'glasses', 'badge'],
      hairStyle: 'bun', faceWidth: 0.97, faceDepth: 0.99, posture: 'upright'
    },
    archetype: 'independent-researcher',
    seniority: 'Principal', experience: 11,
    communication: { style: 'precise', pace: 'measured', candor: 0.78, formality: 0.42, channel: 'written-first', note: 'writes the finding down before asking for a review' },
    workPreferences: { mode: 'deep-focus', collaboration: 0.36, autonomy: 0.84, peak: 'morning', environment: 'quiet-lab' },
    skills: [
      { name: 'representation learning', level: 5 }, { name: 'evaluation design', level: 5 },
      { name: 'alignment', level: 4 }, { name: 'inference efficiency', level: 4 }
    ],
    responsibilities: ['own the evaluation harness', 'mentor the two research associates', 'report the alignment score to the lab'],
    behavioralPreferences: { interruption: 'pause-and-answer', helpSeeking: 'trusted-peer', breakStyle: 'short-walk', handoff: 'written report' },
    personality: p({ curiosity: 0.96, focus: 0.9, sociability: 0.38, pace: 0.52, diligence: 0.92, precision: 0.9, creativity: 0.72, empathy: 0.58 }),
    expertise: ['representation learning', 'evaluation design', 'alignment', 'inference efficiency'],
    knowledge: [
      'the model garden runs 184 evaluation tasks against a 0.94 alignment score',
      'experiment 118 is the current photonics-adjacent trial and cycle times are down 22%',
      'the 8.2 ms inference budget is the constraint every architecture decision is measured against'
    ],
    goals: ['raise evaluation coverage without slowing the release cadence', 'publish the drift paper', 'mentor the two research associates'],
    schedule: [
      { label: 'Morning experiments', weight: 3, kinds: ['focus', 'review'] },
      { label: 'Midday collaboration', weight: 2, kinds: ['consult', 'review', 'visit'] },
      { label: 'Afternoon analysis', weight: 3, kinds: ['focus'] },
      { label: 'Wrap-up', weight: 1, kinds: ['consult', 'break'] }
    ],
    behaviour: { workAnim: 'SitType', idleAnim: 'SitIdle', gesture: 'Present', focusSeconds: [42, 78], walkSpeed: 1.18, consultRange: 3.2 },
    relationships: [
      { id: 'software-engineer', kind: 'peer', topic: 'asks for an inference-path review', strength: 0.8 },
      { id: 'data-scientist', kind: 'peer', topic: 'shares the new evaluation corpus', strength: 0.7 },
      { id: 'robotics-engineer', kind: 'collaborator', topic: 'aligns the embodied trial schedule', strength: 0.6 }
    ],
    performance: { quality: 0.94, deliverables: 2, note: 'two experiments in review' }
  },
  {
    id: 'software-engineer', name: 'Mateo Rivas', profession: 'Software Engineer', callsign: 'MATEO',
    title: 'Staff Software Engineer', pronouns: 'he/him',
    dept: D('product', 'prototype', 'assessment', 'ops'),
    persona: {
      model: 'Business_Male_03', height: 1.81, build: 1.02, torso: 1.02, arms: 1.0,
      skin: '#a9764f', hair: '#3a2a1b', suit: '#28324a', shirt: '#e7edf4', accent: '#79aaff',
      accessories: ['headphones', 'badge', 'wristband'],
      hairStyle: 'short-crop', faceWidth: 1.02, faceDepth: 1.01, posture: 'forward'
    },
    archetype: 'analytical-problem-solver',
    seniority: 'Staff', experience: 8,
    communication: { style: 'direct', pace: 'steady', candor: 0.72, formality: 0.3, channel: 'pull-request', note: 'puts the failing trace next to the question' },
    workPreferences: { mode: 'pair-and-debug', collaboration: 0.58, autonomy: 0.5, peak: 'afternoon', environment: 'build-bench' },
    skills: [
      { name: 'TypeScript', level: 5 }, { name: 'real-time rendering pipelines', level: 4 },
      { name: 'test automation', level: 4 }, { name: 'API design', level: 4 }
    ],
    responsibilities: ['ship the deterministic replay harness', 'keep the atlas build green', 'triage input regressions with QA'],
    behavioralPreferences: { interruption: 'finish-thought-then-answer', helpSeeking: 'evidence-first', breakStyle: 'coffee-run', handoff: 'pull request' },
    personality: p({ curiosity: 0.72, focus: 0.88, sociability: 0.6, pace: 0.78, diligence: 0.86, precision: 0.84, creativity: 0.58, empathy: 0.5 }),
    expertise: ['TypeScript', 'real-time rendering pipelines', 'test automation', 'API design'],
    knowledge: [
      'the engine console is green on the atlas branch and the flaky physics test is finally quarantined',
      'the render pipeline runs at 60 Hz with a 2.3 ms frame budget on the lab machines',
      'the QA harness replays the ten worst crash traces every merge'
    ],
    goals: ['ship the deterministic replay harness', 'cut p95 frame time below 9 ms', 'pay down the input-latency backlog'],
    schedule: [
      { label: 'Deep work', weight: 4, kinds: ['focus'] },
      { label: 'Pairing', weight: 2, kinds: ['consult'] },
      { label: 'Review & test', weight: 2, kinds: ['review'] },
      { label: 'Reset', weight: 1, kinds: ['break', 'visit'] }
    ],
    behaviour: { workAnim: 'SitType', idleAnim: 'SitIdle', gesture: 'Interact', focusSeconds: [55, 95], walkSpeed: 1.24, consultRange: 3.0 },
    relationships: [
      { id: 'qa-engineer', kind: 'collaborator', topic: 'triages the reported input regression', strength: 0.9 },
      { id: 'ai-researcher', kind: 'peer', topic: 'asks for an inference-path review', strength: 0.8 },
      { id: 'ux-designer', kind: 'peer', topic: 'checks interaction latency against the design spec', strength: 0.6 }
    ],
    performance: { quality: 0.88, deliverables: 1, note: 'atlas branch shipped' }
  },
  {
    id: 'robotics-engineer', name: 'Ingrid Solberg', profession: 'Robotics Engineer', callsign: 'INGRID',
    title: 'Robotics & Controls Engineer', pronouns: 'she/her',
    dept: D('meeting', 'ai', 'group', 'ventures'),
    persona: {
      model: 'Business_Female_04', height: 1.74, build: 1.03, torso: 0.99, arms: 1.01,
      skin: '#e2b48d', hair: '#8d7a62', suit: '#3c4650', shirt: '#dfe6e8', accent: '#f0a05a',
      accessories: ['toolPouch', 'glasses', 'badge'],
      hairStyle: 'braid', faceWidth: 0.98, faceDepth: 1.0, posture: 'upright'
    },
    archetype: 'detail-oriented-perfectionist',
    seniority: 'Senior', experience: 9,
    communication: { style: 'exact', pace: 'deliberate', candor: 0.66, formality: 0.48, channel: 'bench-notes', note: 'writes the tolerance before touching the actuator' },
    workPreferences: { mode: 'measure-twice', collaboration: 0.44, autonomy: 0.72, peak: 'morning', environment: 'robot-bay' },
    skills: [
      { name: 'motion control', level: 5 }, { name: 'sensor fusion', level: 4 },
      { name: 'safety envelopes', level: 5 }, { name: 'actuator maintenance', level: 4 }
    ],
    responsibilities: ['keep the bay arm inside its safety envelope', 'own the calibration log', 'qualify every gripper before the demo'],
    behavioralPreferences: { interruption: 'mark-the-place-first', helpSeeking: 'same-discipline', breakStyle: 'walk-the-bay', handoff: 'calibration note' },
    personality: p({ curiosity: 0.82, focus: 0.84, sociability: 0.48, pace: 0.62, diligence: 0.9, precision: 0.93, creativity: 0.62, empathy: 0.56 }),
    expertise: ['motion control', 'sensor fusion', 'safety envelopes', 'actuator maintenance'],
    knowledge: [
      'the bay arm holds 0.18 mm repeatability after the last calibration',
      'the shoulder actuator runs four degrees warm at the end of a demo cycle',
      'the safety envelope stops the arm 40 cm from a person at full speed'
    ],
    goals: ['qualify the new gripper for the demo', 'halve the calibration downtime', 'write the maintenance schedule the lab actually follows'],
    schedule: [
      { label: 'Bay inspection', weight: 3, kinds: ['review', 'focus'] },
      { label: 'Trial runs', weight: 3, kinds: ['focus'] },
      { label: 'Integration', weight: 2, kinds: ['consult'] },
      { label: 'Maintenance log', weight: 1, kinds: ['break', 'review', 'visit'] }
    ],
    behaviour: { workAnim: 'SitType', idleAnim: 'SitIdle', gesture: 'Interact', focusSeconds: [38, 70], walkSpeed: 1.2, consultRange: 3.2 },
    relationships: [
      { id: 'software-engineer', kind: 'collaborator', topic: 'requests the controller integration', strength: 0.9 },
      { id: 'hardware-engineer', kind: 'peer', topic: 'reviews the actuator tolerance stack', strength: 0.8 },
      { id: 'ai-researcher', kind: 'collaborator', topic: 'aligns the embodied trial schedule', strength: 0.6 }
    ],
    performance: { quality: 0.9, deliverables: 1, note: 'bay arm requalified' }
  },
  {
    id: '3d-artist', name: 'Yuki Tanabe', profession: '3D Artist', callsign: 'YUKI',
    title: 'Senior 3D Artist', pronouns: 'she/her',
    dept: D('marketing', 'prototype', 'assessment', 'marketing'),
    persona: {
      model: 'Business_Female_01', height: 1.66, build: 0.96, torso: 0.98, arms: 0.97,
      skin: '#d3a17c', hair: '#1d1712', suit: '#5a3340', shirt: '#f0e6e8', accent: '#ff839d',
      accessories: ['tablet', 'badge'],
      hairStyle: 'side-part', faceWidth: 0.96, faceDepth: 0.99, posture: 'relaxed'
    },
    archetype: 'creative-innovator',
    seniority: 'Senior', experience: 7,
    communication: { style: 'visual', pace: 'quick', candor: 0.58, formality: 0.24, channel: 'show-and-tell', note: 'brings the render to the conversation instead of describing it' },
    workPreferences: { mode: 'iterate-in-studio', collaboration: 0.6, autonomy: 0.46, peak: 'afternoon', environment: 'look-dev-studio' },
    skills: [
      { name: 'hard-surface modelling', level: 5 }, { name: 'PBR look development', level: 5 },
      { name: 'lighting', level: 4 }, { name: 'asset optimisation', level: 4 }
    ],
    responsibilities: ['deliver the campaign hero asset', 'keep the brand palette on every render', 'hand the visual system to UX'],
    behavioralPreferences: { interruption: 'answer-with-a-sketch', helpSeeking: 'cross-discipline', breakStyle: 'studio-reset', handoff: 'visual handoff' },
    personality: p({ curiosity: 0.84, focus: 0.8, sociability: 0.56, pace: 0.7, diligence: 0.8, precision: 0.86, creativity: 0.95, empathy: 0.66 }),
    expertise: ['hard-surface modelling', 'PBR look development', 'lighting', 'asset optimisation'],
    knowledge: [
      'the campaign hero asset renders at 12.4k triangles after the decimation pass',
      'the brand palette is locked and the studio light rig is the reference for every render',
      'the prototype studio wants the robot chassis retextured before Friday'
    ],
    goals: ['finish the campaign hero asset', 'raise the texture budget without losing the look', 'hand the design system to the UX lead'],
    schedule: [
      { label: 'Blockout', weight: 3, kinds: ['focus'] },
      { label: 'Reference & look dev', weight: 2, kinds: ['review', 'focus'] },
      { label: 'Review with the team', weight: 2, kinds: ['consult'] },
      { label: 'Studio reset', weight: 1, kinds: ['break', 'visit'] }
    ],
    behaviour: { workAnim: 'SitType', idleAnim: 'SitIdle', gesture: 'Present', focusSeconds: [48, 85], walkSpeed: 1.16, consultRange: 3.4 },
    relationships: [
      { id: 'ux-designer', kind: 'collaborator', topic: 'reviews the visual system', strength: 0.85 },
      { id: 'hardware-engineer', kind: 'peer', topic: 'measures the chassis for the asset', strength: 0.6 },
      { id: 'project-manager', kind: 'manager', topic: 'reports the campaign asset progress', strength: 0.7 }
    ],
    performance: { quality: 0.92, deliverables: 3, note: 'hero asset in look-dev' }
  },
  {
    id: 'cybersecurity-expert', name: 'Dmitri Volkov', profession: 'Cybersecurity Expert', callsign: 'DMITRI',
    title: 'Head of Security Engineering', pronouns: 'he/him',
    dept: D('ceo', 'data', 'lounge', 'board'),
    persona: {
      model: 'Business_Male_05', height: 1.84, build: 1.04, torso: 1.01, arms: 1.02,
      skin: '#7d5238', hair: '#1d1712', suit: '#1c222c', shirt: '#dfe3e8', accent: '#ff5c7a',
      accessories: ['headset', 'badge', 'wristband'],
      hairStyle: 'buzz', faceWidth: 1.03, faceDepth: 1.02, posture: 'guarded'
    },
    archetype: 'quiet-specialist',
    seniority: 'Head', experience: 13,
    communication: { style: 'guarded', pace: 'slow', candor: 0.5, formality: 0.62, channel: 'encrypted-thread', note: 'states the risk once, then waits for the evidence' },
    workPreferences: { mode: 'sealed-focus', collaboration: 0.3, autonomy: 0.82, peak: 'early-morning', environment: 'secured-desk' },
    skills: [
      { name: 'threat modelling', level: 5 }, { name: 'zero-trust architecture', level: 5 },
      { name: 'incident response', level: 4 }, { name: 'supply-chain assurance', level: 4 }
    ],
    responsibilities: ['close the supply-chain findings', 'hold the incident desk response time', 'sign every model checkpoint before it reaches inference'],
    behavioralPreferences: { interruption: 'single-line-answer', helpSeeking: 'trusted-peer', breakStyle: 'patrol', handoff: 'security finding' },
    personality: p({ curiosity: 0.74, focus: 0.9, sociability: 0.3, pace: 0.58, diligence: 0.94, precision: 0.96, creativity: 0.4, empathy: 0.44 }),
    expertise: ['threat modelling', 'zero-trust architecture', 'incident response', 'supply-chain assurance'],
    knowledge: [
      'the lab network is segmented and the telemetry cluster is the only route out',
      'two dormant access keys were revoked at the last audit',
      'every model checkpoint is signed before it reaches the inference cluster'
    ],
    goals: ['close the supply-chain findings', 'cut incident response time below ten minutes', 'get every team through the security review'],
    schedule: [
      { label: 'Threat review', weight: 3, kinds: ['focus', 'review'] },
      { label: 'Audits', weight: 2, kinds: ['consult', 'focus'] },
      { label: 'Incident desk', weight: 2, kinds: ['focus'] },
      { label: 'Patrol', weight: 2, kinds: ['break', 'review', 'visit'] }
    ],
    behaviour: { workAnim: 'SitType', idleAnim: 'SitIdle', gesture: 'Interact', focusSeconds: [60, 100], walkSpeed: 1.22, consultRange: 4.0 },
    relationships: [
      { id: 'data-scientist', kind: 'collaborator', topic: 'reviews the telemetry access policy', strength: 0.8 },
      { id: 'project-manager', kind: 'manager', topic: 'reports the audit findings', strength: 0.7 },
      { id: 'software-engineer', kind: 'peer', topic: 'walks the signing pipeline', strength: 0.6 }
    ],
    performance: { quality: 0.95, deliverables: 1, note: 'audit closed except two findings' }
  },
  {
    id: 'data-scientist', name: 'Amara Okafor', profession: 'Data Scientist', callsign: 'AMARA',
    title: 'Senior Data Scientist', pronouns: 'she/her',
    dept: D('finance', 'data', 'assessment', 'finance'),
    persona: {
      model: 'Business_Female_03', height: 1.72, build: 1.0, torso: 1.0, arms: 0.99,
      skin: '#a9764f', hair: '#5a4632', suit: '#3f4a3c', shirt: '#eef1e8', accent: '#5ad8e6',
      accessories: ['tablet', 'glasses', 'badge'],
      hairStyle: 'long-back', faceWidth: 0.97, faceDepth: 1.0, posture: 'focused'
    },
    archetype: 'curious-experimentalist',
    seniority: 'Senior', experience: 6,
    communication: { style: 'inquisitive', pace: 'brisk', candor: 0.62, formality: 0.28, channel: 'dashboard-comment', note: 'asks the question the chart avoids' },
    workPreferences: { mode: 'test-and-check', collaboration: 0.52, autonomy: 0.56, peak: 'midday', environment: 'data-lab' },
    skills: [
      { name: 'causal inference', level: 4 }, { name: 'forecasting', level: 4 },
      { name: 'experiment design', level: 5 }, { name: 'cost telemetry', level: 4 }
    ],
    responsibilities: ['publish the forecasting model', 'give every team a self-serve metric', 'watch the utilisation and cost telemetry'],
    behavioralPreferences: { interruption: 'answer-with-the-metric', helpSeeking: 'cross-discipline', breakStyle: 'dashboard-walk', handoff: 'validated forecast' },
    personality: p({ curiosity: 0.88, focus: 0.86, sociability: 0.52, pace: 0.6, diligence: 0.88, precision: 0.94, creativity: 0.54, empathy: 0.6 }),
    expertise: ['causal inference', 'forecasting', 'experiment design', 'cost telemetry'],
    knowledge: [
      'GPU utilisation sits at 78% and the cost per thousand tokens is $0.41',
      'the forecast is 108% of plan on the current pipeline',
      'the telemetry cluster keeps 90 days of raw events and the rest is rolled up'
    ],
    goals: ['explain the utilisation spike without new hardware', 'publish the forecasting model', 'give every team a self-serve metric'],
    schedule: [
      { label: 'Model work', weight: 4, kinds: ['focus'] },
      { label: 'Data review', weight: 2, kinds: ['review'] },
      { label: 'Stakeholder sync', weight: 2, kinds: ['consult'] },
      { label: 'Dashboard hygiene', weight: 1, kinds: ['break', 'visit'] }
    ],
    behaviour: { workAnim: 'SitType', idleAnim: 'SitIdle', gesture: 'Present', focusSeconds: [50, 90], walkSpeed: 1.18, consultRange: 3.4 },
    relationships: [
      { id: 'ai-researcher', kind: 'peer', topic: 'shares the new evaluation corpus', strength: 0.7 },
      { id: 'cybersecurity-expert', kind: 'collaborator', topic: 'reviews the telemetry access policy', strength: 0.8 },
      { id: 'project-manager', kind: 'manager', topic: 'reports the capacity forecast', strength: 0.7 }
    ],
    performance: { quality: 0.91, deliverables: 2, note: 'forecast model in validation' }
  },
  {
    id: 'hardware-engineer', name: 'Lucas Ferreira', profession: 'Hardware Engineer', callsign: 'LUCAS',
    title: 'Hardware Engineer', pronouns: 'he/him',
    dept: D('sales', 'prototype', 'group', 'ops'),
    persona: {
      model: 'Business_Male_01', height: 1.76, build: 1.05, torso: 0.98, arms: 1.02,
      skin: '#c99a76', hair: '#3a2a1b', suit: '#4a3a2c', shirt: '#eadfd2', accent: '#e7bf6a',
      accessories: ['toolPouch', 'badge', 'wristband'],
      hairStyle: 'swept', faceWidth: 1.02, faceDepth: 1.0, posture: 'open'
    },
    archetype: 'fast-paced-executor',
    seniority: 'Staff', experience: 5,
    communication: { style: 'terse', pace: 'fast', candor: 0.75, formality: 0.22, channel: 'bench-call', note: 'says what failed and what he needs next' },
    workPreferences: { mode: 'rapid-prototype', collaboration: 0.5, autonomy: 0.58, peak: 'morning', environment: 'prototype-bench' },
    skills: [
      { name: 'board bring-up', level: 4 }, { name: 'power integrity', level: 4 },
      { name: 'mechanical tolerances', level: 4 }, { name: 'design for assembly', level: 4 }
    ],
    responsibilities: ['get the demo board through thermal soak', 'cut assembly time', 'hand the failed board to QA with its tolerance stack'],
    behavioralPreferences: { interruption: 'drop-and-answer', helpSeeking: 'immediate-colleague', breakStyle: 'parts-run', handoff: 'failed board' },
    personality: p({ curiosity: 0.78, focus: 0.82, sociability: 0.54, pace: 0.68, diligence: 0.86, precision: 0.9, creativity: 0.62, empathy: 0.5 }),
    expertise: ['board bring-up', 'power integrity', 'mechanical tolerances', 'design for assembly'],
    knowledge: [
      'the demo board runs 0.05 mm tolerance and the third prototype is the one that passes',
      'the bench supply is current-limited to 3 A after the last failure',
      'the prototype studio print queue has three parts waiting'
    ],
    goals: ['get the demo board through thermal soak', 'cut assembly time by a third', 'close the connector reliability finding'],
    schedule: [
      { label: 'Bench work', weight: 3, kinds: ['focus'] },
      { label: 'Prototype review', weight: 2, kinds: ['review'] },
      { label: 'Integration', weight: 2, kinds: ['consult'] },
      { label: 'Parts & tools', weight: 1, kinds: ['break', 'visit'] }
    ],
    behaviour: { workAnim: 'SitType', idleAnim: 'SitIdle', gesture: 'Interact', focusSeconds: [40, 72], walkSpeed: 1.2, consultRange: 3.2 },
    relationships: [
      { id: 'robotics-engineer', kind: 'peer', topic: 'reviews the actuator tolerance stack', strength: 0.8 },
      { id: '3d-artist', kind: 'peer', topic: 'measures the chassis for the asset', strength: 0.6 },
      { id: 'qa-engineer', kind: 'collaborator', topic: 'hands over the failed board for triage', strength: 0.7 }
    ],
    performance: { quality: 0.87, deliverables: 2, note: 'third board at thermal soak' }
  },
  {
    id: 'project-manager', name: 'Daniel Cho', profession: 'Project Manager', callsign: 'DANIEL',
    title: 'Technical Program Manager', pronouns: 'he/him',
    dept: D('strategy', 'venture', 'group', 'strategy'),
    persona: {
      model: 'Business_Male_02', height: 1.78, build: 1.01, torso: 1.01, arms: 1.0,
      skin: '#d3a17c', hair: '#241a14', suit: '#22314d', shirt: '#eef1f6', accent: '#8ea8ff',
      accessories: ['tablet', 'badge'],
      hairStyle: 'ponytail', faceWidth: 1.01, faceDepth: 1.01, posture: 'upright'
    },
    archetype: 'confident-team-leader',
    seniority: 'Lead', experience: 12,
    communication: { style: 'decisive', pace: 'brisk', candor: 0.8, formality: 0.44, channel: 'stand-up', note: 'asks for the decision and the date it lands' },
    workPreferences: { mode: 'floor-first', collaboration: 0.82, autonomy: 0.6, peak: 'midday', environment: 'meeting-loop' },
    skills: [
      { name: 'roadmap planning', level: 5 }, { name: 'risk management', level: 5 },
      { name: 'cross-team delivery', level: 4 }, { name: 'decision records', level: 4 }
    ],
    responsibilities: ['land the quarter on plan', 'turn the roadmap into a decision log', 'unblock the prototype studio'],
    behavioralPreferences: { interruption: 'turn-and-answer', helpSeeking: 'leadership-peer', breakStyle: 'floor-sweep', handoff: 'decision record' },
    personality: p({ curiosity: 0.66, focus: 0.8, sociability: 0.86, pace: 0.74, diligence: 0.88, precision: 0.8, creativity: 0.58, empathy: 0.82 }),
    expertise: ['roadmap planning', 'risk management', 'cross-team delivery', 'decision records'],
    knowledge: [
      'the quarter has four open bets and two of them need a decision this week',
      'the validation review is at 16:00 and the red-team notes are still open',
      'every team is one hire short of its plan'
    ],
    goals: ['land the quarter on plan', 'turn the roadmap into a decision log', 'unblock the prototype studio'],
    schedule: [
      { label: 'Progress sweep', weight: 3, kinds: ['consult', 'review', 'visit'] },
      { label: 'Planning', weight: 2, kinds: ['focus'] },
      { label: 'Team visits', weight: 3, kinds: ['consult', 'visit'] },
      { label: 'Admin', weight: 1, kinds: ['break', 'focus'] }
    ],
    behaviour: { workAnim: 'SitType', idleAnim: 'SitIdle', gesture: 'Present', focusSeconds: [30, 55], walkSpeed: 1.26, consultRange: 4.5 },
    relationships: [
      { id: 'ai-researcher', kind: 'report', topic: 'checks experiment progress', strength: 0.8 },
      { id: 'software-engineer', kind: 'report', topic: 'checks the atlas release', strength: 0.8 },
      { id: 'qa-engineer', kind: 'report', topic: 'reviews the open bug list', strength: 0.7 },
      { id: 'ux-designer', kind: 'report', topic: 'checks the design review', strength: 0.7 }
    ],
    performance: { quality: 0.85, deliverables: 4, note: 'two decisions open this week' }
  },
  {
    id: 'ux-designer', name: 'Elias Brandt', profession: 'UX Designer', callsign: 'ELIAS',
    title: 'Product Designer', pronouns: 'he/him',
    dept: D('hr', 'human', 'therapy', 'people'),
    persona: {
      model: 'Business_Male_04', height: 1.73, build: 0.98, torso: 0.99, arms: 1.0,
      skin: '#e2b48d', hair: '#8d7a62', suit: '#4b3a52', shirt: '#f1e9f0', accent: '#d8a6a2',
      accessories: ['tablet', 'badge', 'glasses'],
      hairStyle: 'wavy', faceWidth: 0.98, faceDepth: 1.02, posture: 'open'
    },
    archetype: 'friendly-collaborator',
    seniority: 'Senior', experience: 8,
    communication: { style: 'warm', pace: 'measured', candor: 0.6, formality: 0.2, channel: 'whiteboard', note: 'asks what the person saw before showing the design' },
    workPreferences: { mode: 'research-with-people', collaboration: 0.8, autonomy: 0.46, peak: 'afternoon', environment: 'studio-and-floor' },
    skills: [
      { name: 'interaction design', level: 5 }, { name: 'usability research', level: 4 },
      { name: 'design systems', level: 4 }, { name: 'accessibility', level: 4 }
    ],
    responsibilities: ['ship the onboarding redesign', 'run research with design partners', 'keep the system accessible by default'],
    behavioralPreferences: { interruption: 'welcome-the-question', helpSeeking: 'any-colleague', breakStyle: 'reflection-walk', handoff: 'design tokens' },
    personality: p({ curiosity: 0.86, focus: 0.72, sociability: 0.78, pace: 0.64, diligence: 0.8, precision: 0.78, creativity: 0.9, empathy: 0.9 }),
    expertise: ['interaction design', 'usability research', 'design systems', 'accessibility'],
    knowledge: [
      'usability sits at 94.2 and the last five sessions found the same onboarding snag',
      'the design tokens are shared with the marketing studio',
      'the lab interface is calibrated for a 44 pt touch target at arm’s length'
    ],
    goals: ['ship the onboarding redesign', 'run research with design partners', 'make the system accessible by default'],
    schedule: [
      { label: 'Studio time', weight: 3, kinds: ['focus', 'review'] },
      { label: 'Research sessions', weight: 2, kinds: ['consult', 'visit'] },
      { label: 'Design review', weight: 2, kinds: ['consult', 'review'] },
      { label: 'Reflection', weight: 1, kinds: ['break', 'visit'] }
    ],
    behaviour: { workAnim: 'SitType', idleAnim: 'SitIdle', gesture: 'Present', focusSeconds: [34, 62], walkSpeed: 1.16, consultRange: 4.2 },
    relationships: [
      { id: '3d-artist', kind: 'collaborator', topic: 'reviews the visual system', strength: 0.85 },
      { id: 'software-engineer', kind: 'peer', topic: 'checks interaction latency against the design spec', strength: 0.6 },
      { id: 'project-manager', kind: 'manager', topic: 'checks the design review', strength: 0.7 }
    ],
    performance: { quality: 0.89, deliverables: 2, note: 'onboarding study running' }
  },
  {
    id: 'qa-engineer', name: 'Tomas Novak', profession: 'QA Engineer', callsign: 'TOMAS',
    title: 'Quality Engineer', pronouns: 'he/him',
    dept: D('support', 'demo', 'lounge', 'support'),
    persona: {
      model: 'Business_Male_06', height: 1.8, build: 1.0, torso: 1.02, arms: 0.99,
      skin: '#a9764f', hair: '#5a4632', suit: '#333b42', shirt: '#e3e8e6', accent: '#66d6b1',
      accessories: ['clipboard', 'headset', 'badge'],
      hairStyle: 'undercut', faceWidth: 1.03, faceDepth: 0.99, posture: 'focused'
    },
    archetype: 'strategic-thinker',
    seniority: 'Staff', experience: 6,
    communication: { style: 'methodical', pace: 'steady', candor: 0.7, formality: 0.34, channel: 'bug-report', note: 'leads with the reproduction, then the release risk' },
    workPreferences: { mode: 'gate-and-verify', collaboration: 0.56, autonomy: 0.58, peak: 'morning', environment: 'test-lab' },
    skills: [
      { name: 'test strategy', level: 5 }, { name: 'reproduction discipline', level: 4 },
      { name: 'release gating', level: 4 }, { name: 'accessibility QA', level: 4 }
    ],
    responsibilities: ['close the release gate gaps', 'get reproduction below ten minutes', 'report defects to the owning engineer'],
    behavioralPreferences: { interruption: 'finish-the-trace-first', helpSeeking: 'same-discipline', breakStyle: 'queue-watch', handoff: 'reproduced defect' },
    personality: p({ curiosity: 0.7, focus: 0.88, sociability: 0.62, pace: 0.72, diligence: 0.95, precision: 0.95, creativity: 0.4, empathy: 0.64 }),
    expertise: ['test strategy', 'reproduction discipline', 'release gating', 'accessibility QA'],
    knowledge: [
      'the input regression reproduces once every eleven runs on the slow profile',
      'SLA health is 93.7% and the queue is one agent short this afternoon',
      'every crash trace is replayed before a release train leaves'
    ],
    goals: ['get reproduction below ten minutes', 'cover every seat kind with an automated check', 'close the release gate gaps'],
    schedule: [
      { label: 'Test runs', weight: 4, kinds: ['focus'] },
      { label: 'Triage', weight: 2, kinds: ['review', 'consult'] },
      { label: 'Bug reports', weight: 2, kinds: ['consult'] },
      { label: 'Regression watch', weight: 1, kinds: ['break', 'visit'] }
    ],
    behaviour: { workAnim: 'SitType', idleAnim: 'SitIdle', gesture: 'Interact', focusSeconds: [45, 80], walkSpeed: 1.22, consultRange: 3.6 },
    relationships: [
      { id: 'software-engineer', kind: 'collaborator', topic: 'triages the reported input regression', strength: 0.9 },
      { id: 'hardware-engineer', kind: 'collaborator', topic: 'hands over the failed board for triage', strength: 0.7 },
      { id: 'project-manager', kind: 'manager', topic: 'reviews the open bug list', strength: 0.7 }
    ],
    performance: { quality: 0.9, deliverables: 5, note: 'release gate at 93% coverage' }
  }
];

export const EMPLOYEE_MAP = Object.fromEntries(EMPLOYEES.map(e => [e.id, e]));

export function employeeForDepartment(identityId, deptId, used = new Set()) {
  for (const e of EMPLOYEES) {
    if (used.has(e.id)) continue;
    if (e.dept[identityId] === deptId) return e;
  }
  return null;
}

/* ---------------------------------------------------------
   SUPPORTING STAFF
   The rest of each layout is staffed by associates, analysts and assistants
   generated from the same profile shape. They get their own brain, but their
   expertise is narrower and their task library is the generic one.
   --------------------------------------------------------- */
const SUPPORT = [
  { id: 'research-associate', name: 'Lena Vogt', profession: 'Research Associate', title: 'Research Associate', model: 'Business_Female_01', skin: '#d3a17c', hair: '#3a2a1b', suit: '#3a444c', accent: '#52dfd1', expertise: ['data curation', 'experiment setup'] },
  { id: 'product-analyst', name: 'Ravi Menon', profession: 'Product Analyst', title: 'Product Analyst', model: 'Business_Male_02', skin: '#7d5238', hair: '#1d1712', suit: '#2e3a4e', accent: '#79aaff', expertise: ['funnel analysis', 'sprint reporting'] },
  { id: 'studio-assistant', name: 'Chloé Bernard', profession: 'Studio Assistant', title: 'Studio Assistant', model: 'Business_Female_02', skin: '#e2b48d', hair: '#5a4632', suit: '#4c3a44', accent: '#ff839d', expertise: ['asset prep', 'studio lighting'] },
  { id: 'support-specialist', name: 'Omar Haddad', profession: 'Support Specialist', title: 'Customer Support Specialist', model: 'Business_Male_04', skin: '#c99a76', hair: '#241a14', suit: '#34413f', accent: '#66d6b1', expertise: ['ticket triage', 'SLA recovery'] },
  { id: 'finance-analyst', name: 'Hanna Kowalski', profession: 'Finance Analyst', title: 'Finance Analyst', model: 'Business_Female_03', skin: '#d3a17c', hair: '#8d7a62', suit: '#3e3a30', accent: '#e7bf6a', expertise: ['close process', 'cost modelling'] },
  { id: 'talent-partner', name: 'Kenji Mori', profession: 'Talent Partner', title: 'Talent Partner', model: 'Business_Male_01', skin: '#a9764f', hair: '#1d1712', suit: '#47423c', accent: '#d8a6a2', expertise: ['interviewing', 'people analytics'] },
  { id: 'ops-coordinator', name: 'Sara Lindqvist', profession: 'Operations Coordinator', title: 'Operations Coordinator', model: 'Business_Female_04', skin: '#e2b48d', hair: '#3a2a1b', suit: '#3c4148', accent: '#8ea8ff', expertise: ['scheduling', 'facilities'] },
  { id: 'engineering-intern', name: 'Diego Alvarez', profession: 'Engineering Intern', title: 'Engineering Intern', model: 'Business_Male_06', skin: '#c99a76', hair: '#5a4632', suit: '#2d3640', accent: '#5ad8e6', expertise: ['test fixtures', 'documentation'] }
];

const supportBase = {
  curiosity: 0.6, focus: 0.62, sociability: 0.55, pace: 0.6, diligence: 0.68,
  precision: 0.62, creativity: 0.46, empathy: 0.55, stress: 0.38
};

function supportSchedule(index) {
  const cycles = [
    [{ label: 'Desk work', weight: 3, kinds: ['focus'] }, { label: 'Hand-off', weight: 2, kinds: ['consult'] }, { label: 'Review', weight: 1, kinds: ['review'] }],
    [{ label: 'Review', weight: 2, kinds: ['review'] }, { label: 'Desk work', weight: 3, kinds: ['focus'] }, { label: 'Break', weight: 1, kinds: ['break'] }],
    [{ label: 'Support', weight: 3, kinds: ['focus', 'consult'] }, { label: 'Admin', weight: 1, kinds: ['break'] }]
  ];
  return cycles[index % cycles.length];
}

export const HAIRSTYLES = ['short-crop', 'bun', 'side-part', 'wavy', 'swept', 'ponytail', 'buzz', 'braid', 'long-back', 'undercut'];
export const POSTURES = ['upright', 'forward', 'focused', 'relaxed', 'guarded', 'open'];
const ARCHETYPE_IDS = [
  'independent-researcher', 'analytical-problem-solver', 'detail-oriented-perfectionist',
  'creative-innovator', 'quiet-specialist', 'curious-experimentalist',
  'fast-paced-executor', 'confident-team-leader', 'friendly-collaborator', 'strategic-thinker'
];

export function supportProfile(seed = 1) {
  const s = Math.abs(seed);
  const base = SUPPORT[s % SUPPORT.length];
  const n = (a, b, k = 0) => a + ((s * (k + 7) * 9301 + 49297) % 1000) / 1000 * (b - a);
  const suffix = ((s * 2654435761) >>> 0) % 100000;
  return {
    id: base.id + '-' + suffix,
    support: true,
    name: base.name,
    profession: base.profession,
    title: base.title,
    callsign: base.name.split(' ')[0].toUpperCase(),
    dept: { startup: null, techlab: null, psychology: null, hq: null },
    persona: {
      model: base.model, height: n(1.66, 1.84, 1), build: n(0.96, 1.05, 2), torso: n(0.98, 1.03, 3), arms: n(0.98, 1.02, 4),
      skin: base.skin, hair: base.hair, suit: base.suit, accent: base.accent,
      accessories: ['badge', ...(s % 3 === 0 ? ['glasses'] : s % 3 === 1 ? ['headset'] : [])],
      hairStyle: HAIRSTYLES[(s + 3) % HAIRSTYLES.length],
      faceWidth: n(0.97, 1.03, 12), faceDepth: n(0.98, 1.02, 13),
      posture: POSTURES[s % POSTURES.length]
    },
    archetype: ARCHETYPE_IDS[(s + 2) % ARCHETYPE_IDS.length],
    seniority: s % 3 === 0 ? 'Associate' : 'Specialist',
    experience: Math.round(n(2, 8, 14) * 10) / 10,
    communication: {
      style: 'collegial', pace: 'steady', candor: 0.55, formality: 0.3,
      channel: 'desk-handoff', note: 'keeps the hand-off note short and factual'
    },
    workPreferences: {
      mode: 'support-the-queue', collaboration: n(0.45, 0.75, 15), autonomy: n(0.4, 0.65, 16),
      peak: s % 2 === 0 ? 'morning' : 'afternoon', environment: 'shared-desk'
    },
    skills: base.expertise.map((name, i) => ({ name, level: i === 0 ? 4 : 3 })),
    responsibilities: ['finish the day’s queue', 'keep the hand-offs clean', 'flag blockers to the owning employee'],
    behavioralPreferences: { interruption: 'pause-the-queue', helpSeeking: 'any-colleague', breakStyle: 'admin-break', handoff: 'desk hand-off' },
    personality: Object.assign({}, supportBase, {
      curiosity: n(0.45, 0.78, 5), focus: n(0.5, 0.8, 6), sociability: n(0.35, 0.8, 7),
      diligence: n(0.55, 0.85, 8), precision: n(0.5, 0.82, 9)
    }),
    expertise: base.expertise,
    knowledge: ['knows the day’s queue', 'keeps the shared workspace in order'],
    goals: ['finish the day’s queue', 'keep the hand-offs clean'],
    schedule: supportSchedule(seed),
    behaviour: { workAnim: 'SitType', idleAnim: 'SitIdle', gesture: 'Interact', focusSeconds: [30, 60], walkSpeed: n(1.12, 1.26, 10), consultRange: 3.0 },
    relationships: [],
    performance: { quality: n(0.76, 0.92, 11), deliverables: 0, note: 'supporting the team' }
  };
}

/* A stable, unique signature of everything that makes a person look like
   themselves: model, hairstyle, facial proportions, palette, build, posture
   and worn accessories. Two people with the same signature would be clones. */
export function appearanceSignature(persona) {
  if (!persona) return '';
  const f = (v, d = 1) => (Number.isFinite(v) ? v : d).toFixed(2);
  return [
    persona.model || '', persona.hairStyle || 'short-crop', f(persona.faceWidth), f(persona.faceDepth),
    persona.skin || '', persona.hair || '', persona.suit || '', persona.shirt || '', persona.accent || '',
    f(persona.build), f(persona.torso), f(persona.arms), persona.posture || 'upright',
    (Array.isArray(persona.accessories) ? persona.accessories : []).slice().sort().join(',')
  ].join('|');
}

/* Resolve the profile a character spec should carry. Employee specs carry
   `employee`; every other spec gets a deterministic supporting profile. */
export function profileForSpec(spec, seed = 1) {
  if (spec && spec.employee && EMPLOYEE_MAP[spec.employee]) return EMPLOYEE_MAP[spec.employee];
  return supportProfile((spec && spec.seed) || seed);
}

export function departmentFor(profile, identityId) {
  if (!profile || !profile.dept) return null;
  return profile.dept[identityId] || null;
}

export function isEmployee(profile) {
  return !!(profile && !profile.support && EMPLOYEE_MAP[profile.id]);
}

export const ACCESSORY_LABELS = {
  tablet: 'research tablet', clipboard: 'test clipboard', glasses: 'glasses',
  headphones: 'over-ear headphones', headset: 'support headset', badge: 'lab badge',
  wristband: 'wrist band', toolPouch: 'tool pouch'
};
