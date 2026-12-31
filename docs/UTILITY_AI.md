# Utility AI routines and situational reactions (ticket 2ec66f69)

Local, deterministic utility scoring drives every NPC's goals; no network or generative inference is used for ordinary movement or reactions. The pure scoring engine is `src/character/ai/utility.js`, the brain integration is in `src/character/ai/brain.js`, and the reaction state machine is `src/character/behaviors/situation.js`.

## What each NPC carries

- **Identity and occupation**: `profile.id`, `profile.profession` (stored as `utility.occupation`), authored expertise/goals/relationships.
- **Personality and preferences**: `preferencesFor(profile)` turns the authored personality (diligence, focus, precision, curiosity, sociability, pace, creativity, stress) and profession into a stable activity preference profile over `work`, `inspect`, `talk`, `walk`, `shop`, `eat`, `rest`, `sit`.
- **Daily routine**: `routineFor(hour, profile)` maps a room-clock hour to a phase and goal weights: `morning` (09:00–11:30 focus), `lunch` (11:30–13:00, high `eat`), `afternoon` (13:00–15:30), `break` (15:30–16:15, rest/walk/shop), `wrap` (16:25–18:00), plus evening/early. The room clock starts at 09:00 and advances 20 room seconds per simulated second; `ONE_ROOM.setRoomClockHour(h)` jumps it for QA.
- **Needs and emotion**: existing `needs.focus/energy/social` drift (energy now drains slightly while working). `emotionFor(brain, ctx)` derives `calm`, `focused`, `curious`, `social`, `tired`, `stressed`, `cautious`, `uneasy` or `alert` (with intensity) from needs, personality and awareness.
- **Awareness**: `awarenessFor()` reports the visitor distance/nearby flag, dynamic obstacles, hazard distance/nearby, nearest colleague id/distance, active leader and whether the NPC was already alerted.
- **Memory and cooldowns**: recent routine goals are damped, recent memory of the same routine goal reduces its score, `noteSituation()` records interrupts/plan changes and obstacle/danger memory.

## Goal scoring and selection

`scoreGoals(ctx)` scores 12 goals — 8 routine (`work`, `inspect`, `talk`, `walk`, `shop`, `eat`, `rest`, `sit`) and 4 reactions (`alert`, `shelter`, `follow`, `greet`) — as a product of preference base, need factor, routine weight, emotion factor, relationship/follow pull, availability (host for talk, hazard for alert/shelter, visitor proximity for greet, leader for follow), memory damping, cooldown and a deterministic per-NPC noise factor from a separate RNG stream (so existing task randomness and reproducible tests are unchanged). Results are sorted; every factor is kept for the Character Lab table.

`chooseGoal(scored, { previousGoal, goalAge, hysteresis: 0.86, maxAge: 18 })` keeps the current goal while it stays within 86% of the best score, so NPCs do not flip-flop between goals. `thinkUtility(ctx)` runs on a staggered per-NPC think tick (`1.1–2.0 s`) from the runtime (`_updateUtilitySituations`), stores `goal`, `goalHistory`, `planChanges`, `emotion`, `awareness`, `routine` and `scores`.

`NpcBrain.chooseActivity` (called by the existing employee/stage behaviours at decision points) first scores work tasks as before; a routine goal wins only when its utility score beats the best task and the work goal, and then returns a routine intent (`routineIntent`) mapped onto the existing behaviour places (`lounge`, `plaza`, `station`, `colleague`) with routine-appropriate animations and need effects. Routine intents go through the same walkTo → perform → returnHome path, so seating, foot planting, dialogue and the work system stay intact.

## Situational reactions and interrupts

`runtime.triggerSituation(ch, kind, opts)` starts a short-lived `makeSituationBehavior` state machine and stores the per-character behaviour state machine in `ch.situationBase`:

- **`shelter`** (danger): picks a nav-valid point far from the hazard (`_shelterPoint`), stands up from the chair with the authored `StandUp` clip and seat glide if seated, jogs there, waits facing the hazard until it clears (or 26 s), then walks back.
- **`alert`** (danger + nearby colleague): walks to the nearest colleague within 9 m, points/talks for 1.4 s, marks the colleague `alerted` (who then seeks shelter if the hazard is still active), then shelters or returns. An alert triggered by hand with no hazard in the room (`ONE_ROOM.situation('alert', { char, colleagueId })`) runs to completion and marks the colleague alerted; one triggered by a live hazard is abandoned when that hazard clears.
- **`follow`** (group activity): `runtime.startGroupActivity('follow', { leaderId, radius, duration, maxFollowers })` starts up to `maxFollowers` nearby NPCs following the leader (the player or an NPC) at 1.5 m behind, updating the nav goal every 0.45 s until the duration ends, then walking back.
- **`greet`** (player proximity): when the visitor comes near a free **standing** NPC (not seated, not mid sit/stand), the NPC pauses **in place**, turns to the visitor, waves/smiles briefly and resumes its own behaviour from where it stands — it does not walk to the visitor or back to a home point, so a passer-by acknowledges the visitor and carries on with its route.
- **`obstacle`**: path-blocked recoveries are recorded as obstacle interrupts/plan changes automatically (`_postStep` / `recovered`); `triggerSituation(ch, 'obstacle', ...)` (and `ONE_ROOM.situation('obstacle', ...)`) plays a visible step-aside pause at the blocking point.

The situation machine never teleports: seating uses `StandUp` + `seatEntryVia` glide, walks use the navmesh and physics controller, and `_finishSituation` restores the saved behaviour machine in a safe entry state (`commute` / `toSeat` / `patrol` / `approach` / `idle`), so a seated employee walks back, sits on the same seat and resumes `atStation`. Dialogue requests during a situation are deferred until it finishes; smart interactions are cancelled cleanly. Reactions force the character to the near LOD tier.

## Runtime and lab API

- `ONE_ROOM.utilityReport()` — clock hour, routine phase, hazard, group activity, active situations, goal/emotion histograms, plan-change/interrupt totals, situation log and per-NPC rows (occupation, goal + label, top 6 scores, preferences, emotion, awareness, routine, last situation, plan changes, interrupts, current state).
- `ONE_ROOM.setRoomClockHour(h)`, `roomClockHour()`, `setHazard({ x, z, radius, label, duration })`, `clearHazard()`, `groupActivity('follow', opts)`, `situation(kind, opts)` (explicit shelter/alert/follow/greet/obstacle for QA).
- `snapshot.chars[]` carries `utility: { goal, emotion, routine, planChanges, interrupts }` and `situation`.
- `brain.summary()` includes the utility goal, emotion, awareness, routine, top scores, preferences, plan changes, interrupts and recent goal history; `ONE_ROOM.workforce` therefore exposes it per employee.

## Character Lab

`character-lab.html` has a **Utility AI & routines** section listing all ten employee brains with occupation, routine phase, emotion, chosen goal, top scores, awareness and plan/interrupt totals. API: `utilityTest()`, `utilitySim(opts)` (hour, energy, social, focus, hazard, playerNear, follow, host, obstacle), `utilityGoals()`, `utilityRoutines()`, `utility()`. Automated checks run at boot as audit row `RIG-21`:

- `UTIL-01` deterministic local scoring — identical replay for the ten brains, sorted scores, distinct preference profiles, work top in the morning.
- `UTIL-02` routine phases drive goals — morning vs lunch phase and eat selected at lunch by all ten with a clear score increase.
- `UTIL-03` emotions, needs and awareness steer the goal — low energy → tired + rest/eat/sit, high social → talk, hazard → alert/shelter, visitor near → greet.
- `UTIL-04` awareness, hysteresis and routine intents — hazard/player/colleague/leader awareness, follow availability, hysteresis keeping a close goal and switching an expired one, routine intents for eat/talk/rest.

`tests/e2e/utility-ai.spec.js` verifies the live room: report completeness, routine phase switch (same NPC's eat score rises at lunch), tired/social/hazard scoring and awareness, a seated employee standing up on hazard, interrupting and returning to the same seat, obstacle step-aside, alert propagation to a colleague, follow group activity ending cleanly, and a visitor greeting triggered by proximity — all with zero runtime errors.

## Limits

- Utility AI is local arithmetic on authored data; the optional LLM planner (`setPlanner`) still only supplies goals at a slow cadence and never gates ordinary movement.
- Hazards are registered by the app/QA (`setHazard`); there is no physics fire/smoke simulation. The "shop" and "eat" routines use the existing lounge/plaza points rather than dedicated vending or kitchen geometry.
- Routine intents reuse existing animation clips (`Idle`, `Interact`, `Talk`) rather than a dedicated eating/shopping mocap set.
