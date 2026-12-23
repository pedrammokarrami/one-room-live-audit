# NPC Behaviour Architecture — Mission 05

## 1. Layers

```
roster.js (identity + persona + archetype id)
  → intelligence.js (ARCHETYPES + PROFESSION_RULES + interactionKind)
  → ai/brain.js (utility scoring + needs + schedule + memory + blockers + persistence)
  → behaviors/employee.js (HSM execution: walk / sit / work / perform / help / recovery)
  → runtime.js (physics, NavMesh Crowd, animations, gaze, typing overlay, interactions)
  → storage.js (localStorage continuity)
```

The roster is pure data; the intelligence tables are pure deterministic
constants; the brain decides at decision points only; the HSM executes the
intent through the real physics/NavMesh/animation engine. There is no
per-frame AI decision loop.

## 2. Decision engine (`NpcBrain.chooseActivity`)

For every task in `tasksFor(profile)` (the profession's 5 tasks + 4 generic
tasks), the brain computes a utility and picks the highest:

```
utility = task.weight
        × task-kind personality fit        (focus, review, consult, break, visit, inspect)
        × schedule phase                   (1.5× for kinds in the phase, 0.7× otherwise)
        × profession rules                 (rules.kindBias[kind], rules.taskBias[task.id], consultBias)
        × archetype bias                   (archetype.kindBias[kind])
        × work preferences                 (autonomy on focus; collaboration on consult/visit)
        × context                          (colleague must exist for colleague tasks; desk needs own seat)
        × relationship pull                (preferred colleagues)
        × cooldown / repetition damping
        × seeded noise                     (mulberry32; deterministic for the same seed)
```

Then the chosen intent gets:

- `duration = clamp(base duration × rules.durationScale × archetype.durationScale)`
- `walkSpeed = clamp(rules.walkSpeed/profile.behaviour.walkSpeed × archetype.walkScale)`

and is logged in `decisionLog` with task, kind, host, score, duration and
walk speed. The brain never changes archetype at runtime: the same seed and
roster produce the same behaviour in every session.

## 3. Executable behaviour (`behaviors/employee.js`)

The HSM preserves all Mission 04 seating/animation states and adds the
Mission 05 paths:

```
commute → turnToSeat → sitDown → atStation (SitType / SitIdle, interaction: workstation)
                                     │  ├─ host answers a request → SitIdle, answerDuration, return
                                     │  └─ timer ends → observe (choose next activity)
observe ─┬─ desk task → atStation
         └─ other place → walkTo → perform → returnHome → commute
```

- `perform` on a colleague runs a real `InteractionBus.request` with the
  scenario kind from `interactionKind()`, the professional topic, both people
  and a duration; the host's own `atStation` answers (`events.answer`) and
  turns toward the visitor, then returns to work.
- `walkTo` timeout/stuck or a host that became busy records a blocker via
  `brain.blockTask()` and calls `requestHelp()`: `chooseHelpHost()` picks a
  real free colleague, sets a `help-request` intent and the normal walk/
  perform loop asks for help; the host answers and `finishIntent` resolves
  the blocker before completing the task. If no helper is available or the
  helper walk fails, `returnHome` recovers and the blocker remains recorded.
- `triggerBlock(reason)` is the handler attached to the character
  (`ch.blockHandler`) and called by `runtime.blockTask(nameOrId, reason)`; it
  runs the same `requestHelp()`/stand-up/walk/perform/resolve path.
- `finishIntent` resolves/records the hand-off, completes the task with the
  real ok/failed outcome, calls `events.finish(host, time, outcome)` and
  resets the intent. Interrupted work records `brain.interruptTask()`.
- The stage (seatless) employee uses the same brain and rules with the
  standing loop (`atStage / observe / walkTo / perform / returnHome`), plus
  the same blocker/help path.

No movement is unmotivated: every walk is either to the employee's own
workstation approach, to a colleague chosen by the brain, to a real break/
visit/station point from `planWorkplace()`, or back home. No teleport is used
in normal walking; seat approach, sit/stand glides, foot IK and seat anchors
are the Mission 04 ones.

## 4. Interaction scenarios (`InteractionBus`)

`events.request({from, host, topic, kind, time, duration})` opens at most one
request per host; `events.answer(host, time)` records the answer time;
`events.finish(host, time, outcome)` moves it to the bounded completed log
with `{id, t, from, to, fromProfile, toProfile, topic, kind, answered,
duration, outcome}`. Scenarios:

| Kind | Source | Example topic |
| --- | --- | --- |
| progress-check | manager's progress-sweep / team-visit | `checks progress` |
| review-request | design/code/visual/telemetry review | `reviews the visual system` |
| defect-report | QA regression / hardware hand-off | `reports the input regression` |
| help-request | blocked employee asking a colleague | profession `helpTopic` |
| consult | ordinary technical consultation | task `topic` |

`snapshot()` reports `open`, `completed`, `kinds`, `scenarios` and the last
48 events. No standing loops: a request is a walk to a real host, a seated
answer, a visible return and a recorded outcome.

## 5. Continuity and reporting

- Brain `progress` counts `planned`, `started`, `completed`, `failed`,
  `blocked`, `resolved`, `interruptions`, `handoffs`; `progressLog` keeps the
  last 32 status reports; `workforceReport().reports` aggregates them for the
  shift.
- `storage.js` persists the identity's brain state at meaningful events only;
  a new `NpcBrain` restores it from `one-room.npc.v1:<profileId>` on reload or
  layout recreation. The roster profile (identity, appearance, personality,
  rules) is always authored data, never read from storage.
- `runtime.benchmark({iterations, seconds})` measures the real utility engine
  on every employee's own task library, then a real `simulate(seconds)` window
  (fixed steps, wall time, simulated-seconds-per-wall-second, AI decision
  time share). The Mission 05 test also measures live rAF frame rate, manual
  render draw calls/triangles, geometry/texture counts and `performance.memory`
  when the browser exposes it.

## 6. Animation

- The existing `LocomotionController`, `_applyGaze`, `_plantFeet` and seat
  glides are unchanged. Posture adds a small head pitch bias from the
  persona (`upright/forward/focused/relaxed/guarded`).
- `_applyTyping` is the only new animation layer: a small post-mixer
  wrist/forearm oscillation on the real Rocketbox hand/forearm bones while
  seated at the workstation on `SitType` and not answering. It is applied
  after the mixer has written the frame pose, with per-person amplitude and
  stroke rate; it never replaces an unrelated clip and is documented as a
  procedural stand-in for the missing finger rig.
