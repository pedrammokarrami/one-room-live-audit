/* =========================================================
   AUTONOMOUS TASK LIBRARY

   A task is a unit of real work an employee can perform in the room:
   a place to be, an animation to perform, a duration, and the effect it has
   on the employee's needs and performance. The utility engine in
   src/character/ai/brain.js scores these; the behaviour machine in
   src/character/behaviors/employee.js executes the winner.

   `place` resolves at runtime against the real layout:
     desk        sit on the employee's own seat (their workstation)
     deskStand   stand at the workstation approach and inspect the work
     colleague   walk to a colleague's station and hold a conversation
     lounge      walk to a free lounge / break point
     plaza       walk a landmark of the room and observe
     station     stand by the department's review point
   ========================================================= */

const t = (o) => Object.assign({
  kind: 'focus', place: 'desk', anim: 'SitType', weight: 1, duration: [40, 70],
  cooldown: 6, needs: { focus: -0.18, energy: -0.06, social: 0.08 }, topic: null
}, o);

export const GENERIC_TASKS = [
  t({ id: 'focus', kind: 'focus', place: 'desk', anim: 'SitType', label: 'At the workstation', weight: 1.15, duration: [38, 66] }),
  t({ id: 'desk-review', kind: 'review', place: 'deskStand', anim: 'Present', label: 'Reviewing the work at the desk', weight: 0.62, duration: [6, 11], needs: { focus: -0.04, energy: 0.06, social: 0.02 } }),
  t({ id: 'stretch', kind: 'break', place: 'lounge', anim: 'Idle', label: 'Taking a short break', weight: 0.34, duration: [8, 15], needs: { focus: 0.06, energy: 0.28, social: 0.12 } }),
  t({ id: 'floor-walk', kind: 'visit', place: 'plaza', anim: 'Idle', label: 'Walking the floor', weight: 0.55, duration: [6, 10], needs: { focus: 0.08, energy: 0.04, social: 0.16 } })
];

/* Each profession's own tasks. Labels and topics are the employee's real
   responsibilities, not decoration: they are what the AI report and the
   interaction log show when the person is doing them. */
export const PROFESSION_TASKS = {
  'ai-researcher': [
    t({ id: 'run-experiment', label: 'Running experiment 118', weight: 1.5, duration: [50, 92], needs: { focus: -0.24, energy: -0.08, social: 0.05 } }),
    t({ id: 'analyse-results', label: 'Analysing evaluation results', weight: 1.05, duration: [32, 55], anim: 'SitIdle', needs: { focus: -0.12, energy: 0.02, social: 0.06 } }),
    t({ id: 'record-findings', label: 'Recording findings in the lab notebook', weight: 0.8, duration: [24, 40] }),
    t({ id: 'research-wall', kind: 'review', place: 'station', anim: 'Present', label: 'Reading the model-confidence wall', weight: 0.7, duration: [7, 12] }),
    t({ id: 'discuss-findings', kind: 'consult', place: 'colleague', anim: 'Talk', label: 'Discussing findings', weight: 0.85, duration: [8, 14], topic: 'compares evaluation results' })
  ],
  'software-engineer': [
    t({ id: 'write-code', label: 'Writing the replay harness', weight: 1.55, duration: [55, 96], needs: { focus: -0.26, energy: -0.09, social: 0.04 } }),
    t({ id: 'debug-build', label: 'Debugging the atlas build', weight: 1.1, duration: [30, 52] }),
    t({ id: 'review-code', kind: 'review', place: 'deskStand', anim: 'Present', label: 'Reviewing the diff on screen', weight: 0.72, duration: [7, 12] }),
    t({ id: 'pair-programming', kind: 'consult', place: 'colleague', anim: 'Talk', label: 'Pairing on the controller', weight: 0.9, duration: [9, 15], topic: 'asks for a code review' }),
    t({ id: 'coffee', kind: 'break', place: 'lounge', anim: 'Idle', label: 'Refilling coffee', weight: 0.38, duration: [7, 12], needs: { focus: 0.08, energy: 0.3, social: 0.14 } })
  ],
  'robotics-engineer': [
    t({ id: 'test-motion', label: 'Testing the bay arm motion path', weight: 1.45, duration: [38, 70], needs: { focus: -0.2, energy: -0.1, social: 0.04 } }),
    t({ id: 'inspect-robot', kind: 'inspect', place: 'station', anim: 'Interact', label: 'Inspecting the robot arm', weight: 0.95, duration: [8, 14] }),
    t({ id: 'calibrate', label: 'Calibrating the gripper', weight: 0.9, duration: [28, 46] }),
    t({ id: 'integration-request', kind: 'consult', place: 'colleague', anim: 'Talk', label: 'Requesting a software integration', weight: 0.85, duration: [8, 14], topic: 'requests the controller integration' }),
    t({ id: 'maintenance-log', kind: 'review', place: 'deskStand', anim: 'Present', label: 'Updating the maintenance log', weight: 0.55, duration: [6, 10] })
  ],
  '3d-artist': [
    t({ id: 'model-asset', label: 'Modelling the campaign hero asset', weight: 1.5, duration: [48, 88], needs: { focus: -0.24, energy: -0.07, social: 0.04 } }),
    t({ id: 'look-dev', label: 'Running look-dev passes', weight: 1.0, duration: [28, 50], anim: 'SitIdle' }),
    t({ id: 'reference-review', kind: 'review', place: 'deskStand', anim: 'Present', label: 'Checking the asset against the reference', weight: 0.78, duration: [7, 12] }),
    t({ id: 'design-review', kind: 'consult', place: 'colleague', anim: 'Talk', label: 'Reviewing the visual system', weight: 0.82, duration: [8, 14], topic: 'reviews the visual system' }),
    t({ id: 'studio-reset', kind: 'break', place: 'lounge', anim: 'Idle', label: 'Resetting the studio', weight: 0.32, duration: [7, 12] })
  ],
  'cybersecurity-expert': [
    t({ id: 'threat-model', label: 'Threat-modelling the inference cluster', weight: 1.5, duration: [60, 104], needs: { focus: -0.25, energy: -0.08, social: 0.03 } }),
    t({ id: 'audit-trail', label: 'Reviewing the access audit trail', weight: 0.95, duration: [30, 54], anim: 'SitIdle' }),
    t({ id: 'incident-desk', label: 'Clearing the incident desk', weight: 0.9, duration: [26, 44] }),
    t({ id: 'security-review', kind: 'consult', place: 'colleague', anim: 'Talk', label: 'Walking a team through the security review', weight: 0.8, duration: [9, 15], topic: 'reviews the telemetry access policy' }),
    t({ id: 'patrol', kind: 'visit', place: 'plaza', anim: 'Idle', label: 'Patrolling the floor', weight: 0.5, duration: [7, 11] })
  ],
  'data-scientist': [
    t({ id: 'model-forecast', label: 'Fitting the capacity forecast', weight: 1.5, duration: [50, 92], needs: { focus: -0.24, energy: -0.07, social: 0.05 } }),
    t({ id: 'analyse-telemetry', label: 'Analysing GPU telemetry', weight: 1.0, duration: [30, 52], anim: 'SitIdle' }),
    t({ id: 'metric-review', kind: 'review', place: 'deskStand', anim: 'Present', label: 'Reviewing the metric definitions', weight: 0.66, duration: [6, 11] }),
    t({ id: 'share-corpus', kind: 'consult', place: 'colleague', anim: 'Talk', label: 'Sharing the evaluation corpus', weight: 0.78, duration: [8, 13], topic: 'shares the new evaluation corpus' }),
    t({ id: 'dashboard-hygiene', kind: 'break', place: 'lounge', anim: 'Idle', label: 'Tidying the dashboards', weight: 0.3, duration: [6, 10] })
  ],
  'hardware-engineer': [
    t({ id: 'bench-bringup', label: 'Bringing up the demo board', weight: 1.5, duration: [42, 76], needs: { focus: -0.22, energy: -0.09, social: 0.04 } }),
    t({ id: 'thermal-soak', label: 'Running the thermal soak', weight: 0.92, duration: [26, 44], anim: 'SitIdle' }),
    t({ id: 'tolerance-review', kind: 'review', place: 'deskStand', anim: 'Interact', label: 'Checking the tolerance stack', weight: 0.72, duration: [7, 12] }),
    t({ id: 'integration-handover', kind: 'consult', place: 'colleague', anim: 'Talk', label: 'Handing the board to QA', weight: 0.8, duration: [8, 13], topic: 'hands over the failed board for triage' }),
    t({ id: 'parts-run', kind: 'break', place: 'lounge', anim: 'Idle', label: 'Collecting parts from the studio', weight: 0.34, duration: [7, 12] })
  ],
  'project-manager': [
    t({ id: 'progress-sweep', kind: 'consult', place: 'colleague', anim: 'Talk', label: 'Checking progress with a team', weight: 1.5, duration: [8, 13], topic: 'checks progress', needs: { focus: -0.05, energy: -0.04, social: -0.22 } }),
    t({ id: 'plan-roadmap', label: 'Updating the quarter roadmap', weight: 1.1, duration: [30, 55] }),
    t({ id: 'decision-log', label: 'Writing the decision record', weight: 0.8, duration: [24, 40], anim: 'SitIdle' }),
    t({ id: 'roadmap-review', kind: 'review', place: 'station', anim: 'Present', label: 'Reviewing the strategy wall', weight: 0.75, duration: [7, 12] }),
    t({ id: 'team-visit', kind: 'visit', place: 'plaza', anim: 'Idle', label: 'Visiting the floor', weight: 0.9, duration: [6, 10] })
  ],
  'ux-designer': [
    t({ id: 'design-flow', label: 'Designing the onboarding flow', weight: 1.45, duration: [36, 66], needs: { focus: -0.22, energy: -0.06, social: 0.06 } }),
    t({ id: 'usability-notes', label: 'Synthesising the usability session', weight: 0.95, duration: [26, 44], anim: 'SitIdle' }),
    t({ id: 'design-critique', kind: 'review', place: 'deskStand', anim: 'Present', label: 'Reviewing the artboards', weight: 0.8, duration: [7, 12] }),
    t({ id: 'research-sync', kind: 'consult', place: 'colleague', anim: 'Talk', label: 'Running a research sync', weight: 0.9, duration: [9, 14], topic: 'checks interaction latency against the design spec' }),
    t({ id: 'reflection', kind: 'break', place: 'lounge', anim: 'Idle', label: 'Taking a reflection break', weight: 0.4, duration: [8, 13], needs: { focus: 0.1, energy: 0.3, social: 0.1 } })
  ],
  'qa-engineer': [
    t({ id: 'run-suite', label: 'Running the regression suite', weight: 1.5, duration: [44, 82], needs: { focus: -0.24, energy: -0.08, social: 0.04 } }),
    t({ id: 'reproduce-bug', label: 'Reproducing the input regression', weight: 1.0, duration: [28, 50] }),
    t({ id: 'inspect-result', kind: 'review', place: 'deskStand', anim: 'Interact', label: 'Inspecting the test results', weight: 0.76, duration: [6, 11] }),
    t({ id: 'report-bug', kind: 'consult', place: 'colleague', anim: 'Talk', label: 'Reporting the bug to engineering', weight: 1.05, duration: [8, 14], topic: 'reports the input regression' }),
    t({ id: 'regression-watch', kind: 'break', place: 'lounge', anim: 'Idle', label: 'Watching the queue', weight: 0.3, duration: [6, 10] })
  ]
};

export function tasksFor(profile) {
  if (!profile) return GENERIC_TASKS;
  const own = PROFESSION_TASKS[profile.id] || [];
  return own.concat(GENERIC_TASKS);
}

/* The task's own effect on the employee, applied when it completes. */
export function taskEffect(task) {
  return task.needs || { focus: -0.12, energy: -0.04, social: 0.05 };
}
