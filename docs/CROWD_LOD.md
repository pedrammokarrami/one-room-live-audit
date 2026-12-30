# Crowd LOD, simulation budgets, density and character variation (ticket ee59505c)

The population system is scaled with three LOD tiers, per-profile simulation budgets, spawn/despawn density control and a deterministic per-person variation layer. The pure decision logic lives in `src/character/crowd-lod.js` and `src/character/variation.js`; the far-tier silhouette renderer is `src/character/crowd-proxy.js`.

## LOD tiers

| Tier | When | Animation | AI / behaviour | Facial | Physics | Rendering |
| --- | --- | --- | --- | --- | --- | --- |
| `near` | Forced (player, dialogue, interaction, reaction, seat transitions, planted foot contact, pending dialogue), or player distance ≤ 8 m, camera distance ≤ 6 m, or on-screen within 9 m | Mixer every step (`lodDiv 1`) | State machine every step | Full | Reaction physics + secondary motion | Full skinned model, shadows |
| `medium` | Everything else inside 15 m of the player / 12 m of the camera | Mixer every 2nd step (`lodDiv 2`) | State machine every 2nd step | Reduced update rate | Reaction physics | Full model |
| `far` | Player distance > 15 m **and** camera distance > 12 m | Mixer frozen (phase preserved), `lodDiv 3` | State machine every 3rd step; brain ticks throttled (`brainFarInterval` per profile) | ~15 Hz facial (blinks, gaze, emotions) | Off (a reaction forces the body back to near) | Full model hidden, one instanced silhouette instance (`CrowdProxy`, ~1.8k tris for the whole far crowd) |

Tier thresholds mirror the room's previous near/far rules so framing does not jump. The far-tier proxy is one `InstancedMesh` (capacity covers the largest profile cast) with a merged vertex-coloured low-poly body; the full model returns on the same frame a character leaves the far tier.

## Simulation budgets

`CROWD_BUDGETS` (LOW / MEDIUM / HIGH) defines for each quality profile: `maxNpc`, `nearLimit`, `mediumLimit`, `proxyCapacity`, `maxAnimationUpdates`, `maxAiUpdates`, `maxFacialUpdates`, `maxBrainsPerTick`, `brainFarInterval`, `density`. `evaluateCrowd()` enforces `nearLimit` and `mediumLimit`: surplus bodies are demoted a tier by priority (forced interactions, employees, on-screen and closer bodies first). The runtime caps animation presentations per flush and state-machine updates per fixed step at the profile ceilings; skipped bodies keep their accumulated time (never a lost tick) and are served next flush. Counters (`animationUpdates`, `animationSkipped`, `aiUpdates`, `aiSkipped`, `facialUpdates`, `brainTicks`, `brainSkipped`, `proxyCount`, tier counts) are reported by `ONE_ROOM.crowdReport()` and in the Character Lab crowd view.

## Density: spawn and despawn

`ONE_ROOM.setCrowdDensity(fraction)` (0.15–1) thins or restores the cast deterministically: employees are kept first, then the remaining bodies by priority / id. Despawned bodies lose their Rapier actor and Detour agent, release seats, stop simulating and hide their group; they stay in the character list and reports with `spawned: false`. Raising the density re-adds actor and agent, places the body on the NavMesh at its last spot, returns it to a safe behaviour state and restores rendering — no teleport of visible characters, no lost state.

## Character variation

`variationFor()` builds a deterministic descriptor and signature from profile id, seed and character id, salting until the signature is unused in the layout:

- **Body**: height, build, torso and arm proportions (clamped and applied through the cast's persona path).
- **Head / outfit**: hair, skin and suit shading, accent colour and an accessory set (glasses, headset, headphones, wristband, pen, swatch, camera) that avoids duplicates for people sharing a profile.
- **Face**: resting expression from the neutral/listening/friendly/curious/thinking/concerned/serious pool, plus micro-expression and blink phase/gap offsets.
- **Gaits**: loop phase offset, tiny per-person cadence (±0.8%) and loop rate in `LocomotionController.play()` / `setSpeed()`.
- **Idle style**: breathing/weight-shift rate, phase and sway in `_applyIdlePosture`.
- **Gestures**: style label, rate and amplitude for Present/Talk/Interact/Wave/Point loops.
- **Voice**: authored profile voice when present, otherwise a generated pitch/rate/style/gender profile (`char.voice`).

The signature covers all of the above; `ONE_ROOM.variationReport()` lists every NPC's signature and the distinct count for each aspect, gait/idle phase spreads and voice count. Anti-synchronised loop scheduling comes from the per-person gait phase, idle phase, facial micro phase and voice timing.

## Runtime API

- `ONE_ROOM.setCrowdDensity(d)` — thickness control (returns density, active, despawned, changed).
- `ONE_ROOM.crowdReport()` — profile, density, tier counts, tier specs, budgets, proxy count/triangles, counters, variation summary, per-character rows.
- `ONE_ROOM.variationReport()` — per-NPC variation rows and uniqueness/spread summary.
- `snapshot.chars[]` carries `crowdTier`, `spawned`, `proxy` and the variation hash.
- `runtime.crowdBudget` follows quality profile changes through `applyProfile`.

## Character Lab

`character-lab.html` has a **Crowd LOD & variation** section (tier table with per-profile near/medium budgets, simulated 16-body line counters, far-proxy count) and a **Variation per model** table (height/build, hair/suit shades, resting face, gait/idle phase, voice per model). Automated checks run at boot as audit row `RIG-20`: `CROWD-01` tiers and budgets, `CROWD-02` tier budget caps and demotion, `CROWD-03` deterministic density plan keeping employees, `CROWD-04` unique variation signatures and anti-synchronised phases on a 16-person synthetic crowd. API: `crowdTest()`, `crowdTiers()`, `crowdBudgets()`, `crowdSim(count, profile)`, `variation()`.

`tests/e2e/crowd-lod.spec.js` verifies the same system in the room: budget report, variation uniqueness/phase/voice spread across the live cast, a distant NPC becoming a far-tier hidden model with an instanced proxy and zero mixer updates, returning to near with its full model, density 0.5 despawn keeping employees and density 1 restoring every actor/agent, counters and zero runtime errors.

## Limits

- The far proxy is a static silhouette (no pose), so gestures are not visible at far distance — by design it is only used beyond 15 m from the player and 12 m from the camera.
- Facial on the far tier runs at ~15 Hz; lip-sync detail at that distance is not readable anyway.
- Variation changes never alter authored employee identities, models, roles, voices (when authored) or the cast count; they only add per-person variation within clamped ranges.
