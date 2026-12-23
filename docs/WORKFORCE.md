# Petros Workforce — ten employees, ten professions, ten brains

Branch `feature/character-ai` · builds on the Rocketbox cast and the AIGAMERIA
character engine.

The room is staffed by ten named employees. Each has a professional identity, a
Rocketbox model of their own, a palette and worn equipment, a personality, an
expertise, goals, a work schedule, a workstation, relationships with colleagues
and a local utility brain. Supporting analysts and assistants fill the rest of
the layouts from the same profile shape, so **every NPC in the room has a brain**;
the ten employees are the ones with profession-specific task libraries and
assigned departments.

## 1. The ten employees

| Employee | Profession | Startup workstation | Technology R&D group | Rocketbox model | Worn equipment |
| --- | --- | --- | --- | --- | --- |
| Dr. Noor Haddad | AI Researcher | R&D Lab | AI Research | Business_Female_02 | research tablet, glasses, badge |
| Mateo Rivas | Software Engineer | Product Development | Prototyping Studio | Business_Male_03 | over-ear headphones, badge, wrist device |
| Ingrid Solberg | Robotics Engineer | Meeting & Conference | AI Research | Business_Female_04 | tool pouch, glasses, badge |
| Yuki Tanabe | 3D Artist | Marketing & Growth | Prototyping Studio | Business_Female_01 | research tablet, badge |
| Dmitri Volkov | Cybersecurity Expert | CEO & Founder Office | Data Observatory | Business_Male_05 | support headset, badge, wrist device |
| Amara Okafor | Data Scientist | Finance & Operations | Data Observatory | Business_Female_03 | research tablet, glasses, badge |
| Lucas Ferreira | Hardware Engineer | Sales & Business Development | Prototyping Studio | Business_Male_01 | tool pouch, badge, wrist device |
| Daniel Cho | Project Manager | Think Tank & Strategy | Venture Incubation | Business_Male_02 | research tablet, badge |
| Elias Brandt | UX Designer | Human Resources & Talent | Human Factors | Business_Male_04 | research tablet, glasses, badge |
| Tomas Novak | QA Engineer | Customer Support | Demo & Validation | Business_Male_06 | test clipboard, support headset, badge |

Department membership per identity is authored in `src/character/roster.js`
(`dept: { startup, techlab, psychology, hq }`). In the Startup overview all ten
pods are staffed by their employee; in the Technology R&D Lab the six groups
carry them two or three at a time on their real benches.

## 2. Architecture

```
src/character/
├── roster.js                  ten employee profiles + supporting-staff generator
├── assignments.js             department membership -> live workstation, review stance,
│                              break point, floor landmark, consultation host
├── ai/brain.js                NpcBrain: needs, schedule, utility engine, memory,
│                              relationships, performance, optional slow planner
├── tasks/library.js           generic + profession-specific task libraries
├── behaviors/employee.js      the HSM that performs an intent (seated + stage variants)
├── interactions/events.js     consultation requests, answers, bounded event log
├── appearance.js              procedural face, eyes on the rig's eye bones, worn
│                              accessories, body proportions
├── state-machine.js           shared StateMachine / facing helpers
├── runtime.js                 attaches a profile + brain to every NPC, feeds the
│                              behaviour the room's live facts, records the report
├── rocketbox.js               cast; now takes persona model, palette, build, equipment
└── characters.js              fallback cast with the same persona palettes
```

### Identity and appearance

The roster is data. `assignWorkforce()` gives every character spec a profile:
an employee when the spec is a department's primary workstation (tagged as
`employeeDept` by the layout builders), otherwise a deterministic supporting
person. The profile's `persona` selects one of the ten Rocketbox Business
models, a suit / shirt / hair / skin palette, a build scale, small torso and arm
bone-length changes, and a set of accessories.

Because the Rocketbox FBX is authored in centimetres and its textures are not
imported, the characters previously read as blank mannequins in recoloured
suits. `appearance.js` adds, in the rig's own frames:

- **Eyes on the rig's eye bones** (`Bip01_REye` / `Bip01_LEye`): a shallow white
  eye, iris, pupil and catchlight, sitting just proud of the sculpted lids. The
  model's sockets, lids, nose and lips are already modelled; only the eyeballs
  were missing with the texture.
- **Brows**, glasses, over-ear headphones, a support headset.
- **A lab badge and lanyard**, a shirt collar, an open shirt front, a tie and
  lapels, a belt line, a tool pouch and a wrist device.
- **A carried research tablet or test clipboard** in the left hand, hidden while
  its owner is seated at a keyboard.
- **Head micro-motion** on top of the clips (a slow glance while working or
  listening), so the face is not frozen.

Every accessory group is merged into one vertex-coloured mesh per anchor (head,
each eye, chest, hip, hand, forearm), so a person costs a handful of extra draw
calls rather than one per prop.

### The brain

`NpcBrain` owns the fields the mission asks for:

- `profile` — identity, profession, title, expertise, knowledge, goals, persona.
- `personality` — nine traits (curiosity, focus, sociability, pace, diligence,
  precision, creativity, empathy, stress).
- `needs` — focus, energy and social pressure, drifting with time and work and
  changed by completed tasks.
- `schedule` — a weighted cycle of named phases (for example *Morning
  experiments → Midday collaboration → Afternoon analysis → Wrap-up*), each
  listing the task kinds that belong to it.
- `memory` — the last twelve completed tasks and who they involved.
- `relationships` — typed, weighted colleague links with a real topic each.
- `performance` — quality, completed tasks, streak, last result.
- `decisionLog` — the last forty decisions with utility scores, for the report
  and the tests.

Decisions happen at **decision points** — sitting down, finishing a work block,
standing up — never per frame. `chooseActivity(ctx)` scores every task in the
profession's library and returns the winner:

```
utility = base weight
        × personality fit        (focus tasks for a focused person, consultations
                                  for a sociable one, breaks for a tired one)
        × schedule phase         (tasks in the current phase are worth 1.5×)
        × context                (a colleague task needs an available colleague;
                                  a desk task needs the employee's own seat)
        × relationship pull      (a colleague they work with is preferred)
        × need pressure
        × cooldown / repetition damping
        × deterministic noise    (so identical roles do not move in lockstep)
```

The room stays fully functional offline: the brain is local arithmetic and
never waits on a network. `setPlanner(fn)` accepts an optional asynchronous
higher-level planner; when one is supplied it is called at most once every two
minutes per employee, and a failure leaves local behaviour untouched. No planner
is configured in this build (`workforce.offline === true`).

### Behaviours

`makeEmployeeBehavior()` preserves the states the seating, anchoring and
animation contracts depend on — `commute`, `atStation` (seated, `SitType`,
`interaction: workstation`), `observe` (`SitIdle`), `sitDown`, `standUp` — and
adds the autonomous loop around them:

```
commute -> turnToSeat -> sitDown -> atStation (work block)
        -> observe (choose next activity)
             ├─ another work block -> atStation
             └─ standUp -> walkTo -> perform -> returnHome -> commute
```

`perform` runs the chosen task where it belongs: a QA engineer inspects the test
result, a PM talks to a colleague, a robotics engineer works the bay, a designer
studies the artboards, a data scientist presents the metric definitions. A
seatless employee (the presenter on the meeting stage) uses the same brain with
`makeStageEmployeeBehavior()` — a standing loop, no invented chair.

A `visit` intent is a real trip to another team's workstation, not a lap of the
aisle: `chooseVisitPoint()` picks another staffed desk (preferring a different
department) and a clear NavMesh point beside it. The project manager's team
visits therefore land in other departments, as do the floor walks the other
professions take in their collaboration phase.

### Workstations and rooms

`planWorkplace()` derives each employee's live points from the layout, not from
invented coordinates:

- **desk** — the registered seat the employee holds (a `deskTask` chair at their
  desk), with its approach point;
- **station** — a review stance on the NavMesh by that desk;
- **plaza** — a real landmark of the room, chosen per employee;
- **lounge** — a registered armchair / sofa / meeting seat's approach;
- **colleague** — a walkable point 0.95–2.1 m from a seated colleague, clear of
  other bodies.

The pod/focus builders tag their primary workstations with the department
(`employeeDept`); `assignWorkforce()` offers each department's desk to the
employee whose profession owns it, in order.

### Interactions

`InteractionBus` opens a request when an employee walks over to a colleague:
`{ from, to, topic, kind, time }`. The topic comes from the two people's
professional relationship or the task (*"reports the input regression"*,
*"requests the controller integration"*, *"reviews the telemetry access
policy"*). The host's own machine answers it while seated — the host turns away
from the screen, plays the seated idle, and the exchange is recorded with both
people, the topic, its duration and the outcome. The request expires if the
visitor never arrives, and the host returns to work.

## 3. Verification

Recorded in the live preview (WebKit, desktop viewport, LOW profile):

- **10 employees, 10 unique professions, 10 unique Rocketbox models**, 10 unique
  suit/accent palettes, every one with a non-empty accessory set; 15 NPCs, 15
  independent brains, 0 runtime errors.
- After a 13 s settle, 9 of the 10 employees are seated at their own
  `deskTask` seat (`atStation`, `SitType`, `interaction: workstation`, 0.00 m
  from the anchor); the tenth is the Robotics Engineer presenting on the
  meeting stage.
- A 230 s simulated shift produced 40 decisions, 29 completed tasks, 16 distinct
  task labels across 10 employees, 4 task kinds (deep focus, desk review,
  consultation, inspection) and two completed consultations:
  `project-manager -> software-engineer, "checks progress"` and
  `project-manager -> software-engineer, "checks progress"` (the PM's progress
  sweep, at 116.6 s and 162.9 s).
- A 150 s shift with the visit task in the schedule produced a real
  cross-department visit: `project-manager` (Think Tank & Strategy) walking to
  the R&D Lab bench, 0 interpenetrations and 0 interaction violations.
- `workforce.offline === true`, `planner.configured === false`, zero planner
  calls.

Automated tests (`tests/e2e/workforce.spec.js`) cover: the ten distinct
employees and appearances; every NPC's independent brain and profession task
library; the seated workstation assignment; divergent profession behaviour over
a shift; a real cooperative consultation with a recorded topic; and a
representative identity/department sweep that requires every NPC to have a brain
and the room to stay fault-free. CI status is reported in the final chat report.

## 4. Honest limitations

- The Rocketbox characters are low-poly and their textures are still not
  imported (the TGAs are megabytes each). Faces are modelled geometry plus
  procedural eyes and brows, not a scanned face; there is no facial rig, so
  expressions are head/eye motion rather than muscle deformation.
- Clothing is the cast's modelled suit geometry plus procedural collar, tie,
  lapels, badge and equipment; there is no cloth simulation or per-garment mesh.
- The eyes sit on the rig's eye bones and are shallow discs; they read as eyes at
  room distance and in close conversation, not as a hero-character face.
- Accessories add a few meshes per person (one merged mesh per anchor); on the
  LOW profile this is a small, measurable draw-call cost. The LOW cast budget
  was raised from 13 to 16 NPCs so all ten employees and the supporting walker,
  talker, listener and two sitters stay in the overview.
- The seat lift and foot IK are unchanged; the employee behaviour uses the same
  seat anchors, glides and `Sit`/`StandUp` one-shots as the desk worker, so the
  measured seating contract still holds.
- The optional planner is an interface, not a service integration; no LLM is
  called by this build.
