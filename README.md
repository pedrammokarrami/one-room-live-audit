# ONE ROOM — Infinite Business Worlds

A photorealistic, interactive 3D workspace that lives in **one persistent architectural room** and transforms into five identities — four enterprises with their departments and the unified **Startup World** of six rooms, one shared company brain and nine specialists — without ever swapping scenes.

Built with **HTML5, CSS3, vanilla JavaScript and Three.js r164** (ES modules via import map). No build step, no bundler, no server required: open `index.html` from any static host.

---

## Run it

- In FreeMilk, tap **Run** in the chat toolbar (or **Publish** in Project Details for a public link).
- On any static host, serve this folder as-is (`index.html` is the entry point).
- **Quality profiles** — the chip in the top bar (or `ONE_ROOM.setQuality('low'|'medium'|'high')`) steps between LOW, MEDIUM and HIGH, and the choice is remembered. Without a choice, the profile is detected from the device: a phone or a touch device selects **LOW**, a desktop GPU with ≥ 8 cores selects **HIGH**, anything else stays **MEDIUM**. The chip always states the profile that is rendering, which features it includes and why it was chosen; an adaptive step-down (if FPS holds below 24) steps the profile down one level and says so.
- URL overrides: `?quality=low|medium|high` (legacy `?quality=mobile|desktop` still map to low/high) and `?still=1` for deterministic framing with no gate or HUD. The FreeMilk preview server redirects `/` to `/index.html` and drops a query string, so put the query on `index.html?...` directly.
- An internet connection is needed for Three.js r164 (jsDelivr) and the Google Fonts (optional; fonts fall back gracefully). All 3D models and the HDR environment are local in `assets/`.

## Controls

| Action | Desktop | Touch |
| --- | --- | --- |
| Move | `W A S D` / arrow keys, `Shift` to stride | Left joystick |
| Look around | Drag on the room; scroll to zoom | Drag the room (right side works best) |
| Inspect / engage | `E` or the prompt pill | Tap the prompt pill |
| Return to character | `Esc` / any movement key | Tap the room or joystick |
| Cinematic overview | **Cinematic** button or `C` | **Cinematic** button |
| Help | `?` button | `?` button |

Walk close to a desk, screen, vitrine or display wall: a prompt appears. Inspect it to open the side panel, read what it is and **Engage** it (screens cycle views, data and lighting respond).

## What is in the room

- **Persistent architecture** — 28 × 18 × 6.4 m shell: floor-to-ceiling glazing on two sides, bronze mullions, structural columns, a wood-slat ceiling with a recessed lighting track, cove LED strips, a walnut slat wall, a fluted entrance wall with double doors and a backlit ONE ROOM sign, framed art, sconces, pleated curtains, brass floor inlays and a stylised external skyline with a procedural sky.
- **Four business identities** (top navigation)
  1. **Startup Office** — 10 departments, 2 × 5 area grid, warm sunset light, oak / walnut / travertine.
  2. **Technology R&D Lab** — cool daylight lab, polished concrete and steel, six research groups.
  3. **Psychology & Consulting Office** — soft sage/travertine practice, four care areas.
  4. **Business Management Headquarters** — blue-hour executive HQ with dark walnut, marble and bronze, ten divisions.
- **Ten startup departments** (bottom dock; `All` shows the whole company as ten populated pods):
  `Think Tank & Strategy`, `Product Development`, `R&D Lab`, `Marketing & Growth`, `Sales & Business Development`, `Customer Support`, `Finance & Operations`, `Human Resources & Talent`, `Meeting & Conference`, `CEO & Founder Office`.
- **Autonomous Startup OS — Global Startup Command Center** (the OS pill after entering, or `ONE_ROOM.openCommandCenter()`): a 29-stage startup lifecycle (idea discovery → market/customer validation → business model, financial planning, legal research, brand → product/tech/QA → go-to-market, sales, support → operations, hiring, investor relations, fundraising, partnerships, international expansion, BI, optimisation), 14 departments and 63 specialist roles plus runtime recruitment (approve an HR request to add a custom virtual specialist, retire with task reassignment), shared-task orchestration with dependencies/approvals/independent review, Thinking Room, 11 meeting types including Board Review (director votes with reasons and conditions), multi-role AI chat, 27-section evidence-labelled Business Plan with owner evidence verification and assumption resolution, deterministic finance engine with scenarios, Analytics with goals/OKRs editor and KPI provenance, Investor Centre (13-item data room, calculated funding ask and use of funds, investor update export), global search across all records, operating report export, organisational memory/knowledge graph, owner approval governance, emergency stop and a bounded automation policy that ticks while the page is open. The model backend is the Petros AI API (`https://aipetros.xyz/v1`, OpenAI-compatible, keyless `petros-open`, `petros-auto`, SSE streaming); when offline every feature still runs with local deterministic specialists. Details: [docs/AUTONOMOUS_OS.md](docs/AUTONOMOUS_OS.md).
- **Transformation** — selecting an identity or department starts a cinematic camera move and a veil sweep. The old layout sinks into the floor, the room's materials, glazing frames, LEDs, light colours, exposure, environment intensity, fog, sky, city lights, sun shafts and dust are retuned, and the new layout rises into place in the same geometry. The character receives a new outfit palette.
- **People** — one controllable third-person character plus NPCs, drawn and animated with the **Microsoft Rocketbox** Business cast (MIT, `microsoft/Microsoft-Rocketbox`):
  - **Ten employees, ten professions, ten brains.** The room is staffed by a named workforce (`src/character/roster.js`): an AI researcher, software engineer, robotics engineer, 3D artist, cybersecurity expert, data scientist, hardware engineer, project manager, UX designer and QA engineer. Each owns a Rocketbox model of its own, a palette, a build, worn equipment (research tablet, test clipboard, headphones, headset, tool pouch, glasses, lab badge), a personality, expertise, goals, a work schedule, relationships and a department. Every employee is assigned to its department's registered workstation; in the Startup overview all ten pods are staffed, in the Technology R&D Lab they occupy the six groups' benches. See `docs/WORKFORCE.md`.
  - **Independent AI controllers.** Every NPC — employees and supporting staff — carries an `NpcBrain` (`src/character/ai/brain.js`): needs, a weighted work-schedule phase, memory, relationships and performance, deciding at decision points with a local utility engine over the profession task library. No cloud call is made; decisions are deterministic per seed. An optional asynchronous planner can be supplied with `ONE_ROOM.setPlanner(fn)`, but the room never waits for it. Employees work, review, inspect, walk the floor, take breaks and seek out the colleague their relationship names, with a recorded topic.
  - **Appearance.** Because the cast's textures are not imported, `src/character/appearance.js` restores what the texture used to carry: eyes built on the rig's own eye bones, brows, glasses, headphones, a support headset, a collar/tie/lapel set, a lab badge and lanyard, a tool pouch, a wrist device and a carried tablet or clipboard. Each accessory group is one merged vertex-coloured mesh per anchor; hand props are put away while seated at a keyboard. Torso/arm bone lengths and build scale vary per person, and a small procedural head gaze plays on top of the clips.
  - `assets/rocketbox/chars/` — 10 rigged Business avatars (`Business_Male_01..06`, `Business_Female_01..04`), 81-bone 3ds Max Biped rigs in FBX centimetres. Every person in the room is a skeleton-cloned instance of one of them and keeps its real height (172.9–182.3 cm native).
  - `assets/rocketbox/anim/` — 28 Rocketbox animation FBX files (32 files in the folder) loaded as 16 logical clips × 2 genders: `Idle`, `Walk`, `Run`, `StartWalk` / `StopWalk`, `Sit` / `StandUp` / `SitIdle` / `SitIdleTable` / `SitType` (seated at a chair or at a table), `Type` (standing at a table), `Talk`, `Listen`, `Present` / `Interact`, `Turn`. Clips bind by bone name on each character's own hierarchy through one `AnimationMixer` rooted at the model; the root `Bip01.position` keeps the vertical sit/stand drop, while X/Z and facing stay with the capsule, NavMesh and seat anchor.
  - Seated seats play the Rocketbox seated clips for their kind (desk seats use the seated-at-a-table clips), the pelvis is lifted to the seat surface from the clip's seated height, and a two-bone leg IK keeps the soles on the floor (armchair feet land in front of the solid base). Textures are not imported: the three material slots (body / head / hair) are recoloured per employee or per identity. Walk/Run cadence follows the character's actual speed against the Rocketbox clip speeds (1.21 / 2.77 m/s).
  - `assets/models/avatar.glb` — the Ready Player Me sample from the three.js examples: the **fallback** cast, with its procedural skeletal clips, if the Rocketbox cast cannot be loaded. (`assets/models/rig_source.glb`, the optional reference rig, was removed in Phase 1 to keep the published site under its 100 MB limit.)
  - Activities: working at a desk (seated, with a typing-style sit clip and a look-around pause), walking a route, talking, listening, presenting, sitting down / standing up / walking away, and the employee loop — review at the desk, inspect a station, walk the floor, take a break, consult a colleague and return.
  - Ground movement, collisions with furniture / walls, and keyboard (WASD / arrows, Shift to run) or touch joystick control, plus drag-to-look and pinch/wheel zoom.
- **Furniture & props** — every object is procedural PBR geometry built from reusable builders: desks, drawer pedestals, monitors, laptops, keyboards, task and conference chairs, lounge chairs, sofas, meeting tables (round and rectangular), coffee/side tables, credenzas, bookshelves with instanced books, plants with instanced leaves, floor lamps, globe and linear pendants, rugs, whiteboards, display walls, interactive vitrines, robot arms, server racks, oscilloscopes, ring lights, camera rigs, photo backdrops, product plinths, safes, decanters, coffee stations and acoustic ceiling clouds. Static meshes are merged per material into <= 41 batches per layout (683 meshes in Startup All) and per-layout geometry, bone textures and prop textures are disposed on every teardown.
- **Screens** — 15 distinct live CanvasTexture dashboard renderers (strategy matrix, design artboards, code console, neural field, growth charts, CRM, ticket queue, finance, operations, people, wellbeing, meeting, executive overview, brand system and library). A `ScreenManager` redraws up to 3 active screens at 5 Hz, so walls and monitors feel alive.
- **Rendering** — a shared, profile-driven realism engine (`src/quality.js`, `src/realism.js`): PBR metallic/roughness materials with procedural colour, normal **and roughness** maps, metre-correct world tiling (floors 2.4 m, walls 2.2 m, ceiling 3.0 m), ACES filmic tone mapping with per-identity exposure, a **room-matched interior light probe** (PMREM from a box painted with the identity's own palette, glazing band, mullions and cove strips) so glass and metal reflect this room rather than a stock sky, physically scaled lights (directional sun 1.9–2.3 along the identity's sun direction, hemisphere, small flat ambient, two `RectAreaLight` glazing sources, cove fixtures at 4.2 m, and floor-bounce fills on HIGH), soft shadows (4096² / 2048² / 1024² PCFSoft), ground-truth ambient occlusion (GTAO, MEDIUM/HIGH), controlled bloom (threshold ≥ 2.2, strength ≤ 0.08), display-referred grade, SMAA, **contact occlusion decals** under furniture and people, and additive sun shafts plus drifting dust rendered as an overlay pass.
  - **LOW** (selected on phones, WebGL1 and software rasterisers): pixel ratio 1.0, 1024² PCFSoft shadows, no GTAO/bloom/grade/SMAA and no area lights — 2 cove fixtures and a lifted hemisphere/ambient (`interiorFill` in the profile) keep the room readable; 58 FPS on an iPhone. Texture authoring at 0.5×, anisotropy 4.
  - **MEDIUM**: GTAO, bloom 0.075, grade, SMAA, 2048² shadows, area lights, pixel ratio 1.35 (27 FPS on an iPhone).
  - **HIGH**: GTAO at 16 samples, 4096² shadows, bloom 0.055, refraction (`transmission`) on vitrine panes only, 4 cove + 2 bounce fixtures, pixel ratio 1.9 on desktop (capped at 1.35 on a mobile GPU; 19 FPS on an iPhone). It targets desktop GPUs.
  - If sustained FPS drops below 24 after the intro, the engine steps the whole profile down one level, re-applies it and reports the change in the HUD and a toast.
  - Full architecture decisions, measurements, licences and **honest limitations** (no ray-traced GI, no planar floor reflector, no KTX2, camera-authoring caveats) are in `docs/REALISM.md` and `docs/PERFORMANCE.md`. This is Unreal Engine 5-*inspired archviz*, not parity.

- **Graphics QA (opt-in, never loaded by the room)** — [graphics-lab.html](graphics-lab.html) is a benchmark lab built with the same vendored Three.js r164 build: a procedural mountain valley, animated water shader (four sine waves, fresnel sky reflection, sun specular, fog), procedural fBm cloud/sky shader, one flying procedural aircraft with an exhaust smoke trail (pooled GPU points), 7 lighting presets (Daylight, Sunset, Night, Rain, Fog, Overcast, Indoor), 4 cameras (Hero, Cinematic orbit, Low over water, Wide valley), 3 quality tiers, a bloom/grade/vignette/sharpen/SMAA post chain with a POST toggle (auto-off on LOW), internal render targets 1080p/1440p/4K, and a measured benchmark API (`window.GRAPHICS_LAB.benchmark({ warmupMs, durationMs })` returning avg/p50/p95/p99 frame time, FPS, draw calls, triangles, textures, JS heap when exposed). An **Indoor** preset switches to a 10-material gallery (metal, glass, rubber, plastic, wood, stone, concrete, water, fabric, skin) with parameter labels. [graphics-dashboard.html](graphics-dashboard.html) renders the capability registry ([src/qa/graphics-registry.js](src/qa/graphics-registry.js), 34 categories, 159 records) with derived counts, evidence-weighted scores, recorded benchmark rows from this browser and the prioritized remaining work. Everything in the lab is a **benchmark fixture** (procedural geometry, not production art); the audit and measured results are in [docs/GRAPHICS_AAA_AUDIT.md](docs/GRAPHICS_AAA_AUDIT.md).

## Project layout

```
index.html            UI shell, import map, gate, HUD, quality chip, inspector, veil, help
styles.css            editorial glass UI, responsive phone layout, animations
src/main.js           boot, profile bootstrap, player/camera, transitions, input, still mode, test API
src/quality.js         quality profiles (LOW/MEDIUM/HIGH) + device capability probe
src/realism.js         realism engine: renderer, interior light probe, post chain, contact occlusion, stats
src/data.js           identities, departments, copy, lighting presets, outfits
src/architecture.js   persistent room shell, sky shader, city skyline, lights, atmosphere
src/textures.js       seeded procedural colour + normal + roughness textures, quality-scaled, registry
src/materials.js      PBR material library, world-scale tiling, per-identity architecture presets
src/screens.js        15 live dashboard renderers + ScreenManager
src/furniture.js      reusable furniture builders + kit primitives
src/props.js          equipment, laboratory, studio and decor objects
src/departments.js    focus layouts and pod layouts for every builder + All overview
src/characters.js     Rocketbox cast load, procedural RPM fallback clips, outfit palettes
src/character/         AIGAMERIA character engine: physics.js (Rapier), navigation.js (NavMesh/Crowd),
                       locomotion.js (AnimationMixer cadence, one-shot spans), runtime.js (body, seat IK,
                       role behaviours), rocketbox.js (MetaHuman PBR GLB cast + Rocketbox FBX clips),
                       face-rig.js (per-person expression, blinking and lip motion on the GLB blendshapes),
                       roster.js (ten employees), ai/brain.js (per-NPC utility brain),
                       tasks/library.js, behaviors/employee.js, interactions/events.js,
                       assignments.js, appearance.js (face, equipment, proportions)
tests/e2e/             Playwright: 34-layout sweep, collision, navigation, behaviour, animation, workforce
tests/pipeline/        Playwright: NavMesh build/store/validate for all layouts
tools/serve.mjs        local server for the tests; also serves the same-origin NVIDIA AI proxy
tools/ai-proxy.mjs     server-side NVIDIA proxy: key from NVIDIA_API_KEY, model choice, retries, limits
Dockerfile             serves the room and the AI proxy (HOST=0.0.0.0, PORT=8080; key never baked in)
assets/                local Rocketbox FBX cast + animations, fallback GLB + HDR assets
tests/selftest.html    20 pure-logic checks (profiles, detection, materials, texture pipeline)
docs/REALISM.md        architecture decisions, evidence, licences, honest limitations
docs/PERFORMANCE.md    measurements for LOW/MEDIUM/HIGH and all 34 layouts
docs/CHARACTERS.md     character engine architecture, test plan and final report
docs/WORKFORCE.md      the ten employees: identities, brains, behaviours, equipment, limitations
docs/WORKFORCE_M06.md  Mission 06: real task execution, NVIDIA AI-native brain, tools, tasks, workflow, tests
docs/STARTUP_WORLD.md  Mission 07: unified Startup World — six rooms, nine specialists, shared brain, workflow
docs/AUTONOMOUS_OS.md  Autonomous Startup OS — lifecycle, 63 roles, tasks, Thinking Room, finance, business plan, Petros AI gateway, Command Center UI
docs/METAHUMAN_CAST.md MetaHuman-style PBR GLB cast for the main room, per-person face/behaviour, NVIDIA key mode
docs/LIVE_SCENARIO.md  Live PetCare Hub website scenario: idea intake → 11 live stages → CEO launch decision
docs/NPC_DIALOGUE.md   Dedicated section NPC cast + in-room click/tap game dialogue with camera close-up
docs/QA_REPORT_36_TASKS.md  Petros free-plan 36-task QA report (honest PASS / PARTIAL / BLOCKED per task)
docs/ASSET_MANIFEST.md Licence manifest and verified Poly Haven metadata (source of truth: src/qa/asset-manifest.js)
src/pbr.js             Poly Haven CC0 PBR loader from the official files API, with procedural fallback
graphics-lab.html      opt-in graphics benchmark lab page (not loaded by the room)
graphics-dashboard.html  opt-in graphics capability dashboard page
graphics.css           styles for the lab, gallery labels and dashboard
src/qa/graphics-registry.js      34 category / 159 record capability registry + derived scores
src/qa/graphics-lab-scene.js     valley terrain, water/sky shaders, aircraft, smoke/rain, presets, material gallery
src/qa/graphics-lab.js           lab HUD, controls, measured benchmark API (window.GRAPHICS_LAB)
src/qa/graphics-dashboard.js     dashboard rendering from registry + stored benchmark rows
src/audio.js           Procedural WebAudio room tone, event sounds, dialogue duck, HRTF spatial sources, wall occlusion and identity reverb
src/sync.js            Local-first sync client (offline queue, conflict surfacing) for /api/sync/*
tools/sync-service.mjs Optional authorized server sync endpoints (stable Node host; SYNC_TOKEN/SYNC_STORE_PATH)
tools/blender/         Blender conversion and indirect-bake scripts (run outside the agent environment)
petcare.html/.js/.css  Isolated interactive PetCare Hub prototype (sample data, no payment/external send)
src/startup/           Mission 07 StartupOrg (data, roster, rooms, scenarios, org, ui) — shared company brain + HQ overlay
src/startup/os/        Autonomous Startup OS (catalog, finance, petros client, engine, Command Center UI)
os.css                Global Startup Command Center — Architectural Liquid Glass styles
dialogue.css           Game-style in-room NPC dialogue overlay styles
startup.css           Startup World HQ overlay styles
```

### Asset / scene contract (future GLB replacement)

`buildLayout({ identityId, deptId, mats, K, screenManager })` returns
`{ root, colliders, screens, lights, characters, mode, spawn }`.
Layouts never touch renderer, camera or UI. A builder is simply
`builder.focus(ctx, root)` and `builder.pod(ctx, root)`. To replace a piece of furniture with a GLB later, load it into the same `root` and register its collider with `ctx.ctx.col(x, z, halfWidth, halfDepth, rotationY)`; nothing in the engine or architecture needs to change. Architecture roles are tagged with `userData.archRole`, so a replacement GLB can adopt the same role materials.

## Debug API

`window.ONE_ROOM` exposes state and deterministic test helpers:

```js
ONE_ROOM.state                  // identity, dept, entered, transitioning, camMode...
ONE_ROOM.stats                  // fps, drawCalls, triangles, npcCount, interactions...
ONE_ROOM.errors                 // captured runtime errors
ONE_ROOM.quality                // active profile: id, label, source, reason, feature list
ONE_ROOM.performance            // fps, frame-time avg/p50/p95/max, textures, textureMB, heap
ONE_ROOM.exposure               // last measured exposure (see recalibrate)
ONE_ROOM.setQuality('low')      // switch profile, re-apply it, report it in the chip
ONE_ROOM.recalibrate()          // opt-in: measure the frame and stop the exposure down
ONE_ROOM.enter()                // same as clicking Enter
ONE_ROOM.setIdentity('techlab') // cinematic transition (instant before entering)
ONE_ROOM.setDepartment('lab')   // cinematic department focus
ONE_ROOM.switchInstant('hq', 'ceo')
ONE_ROOM.teleport(0, -2)
ONE_ROOM.look(0, 0.35, 5.5)
ONE_ROOM.interactions           // titles and positions currently in range
ONE_ROOM.interactNearest()      // force-inspect the nearest interactive object
ONE_ROOM.engage()
ONE_ROOM.cinematic()
ONE_ROOM.charactersInfo
ONE_ROOM.workforce            // employees, brains, workstation assignments, interaction log
ONE_ROOM.roster               // the ten authored employee profiles
ONE_ROOM.inspectEmployee(name) // one employee: brain state, memories, relationships
ONE_ROOM.aiEvents             // consultation log (from, to, topic, duration, outcome)
ONE_ROOM.work                 // Mission 06: runWorkflow(), createTask(), run(), cancel(), recover(),
                              //   callTool(), registerTool(), setProvider(), snapshot(), history()
                              //   AI-native brain: connectAi(), askAi(), aiRun(prompt), aiResume(),
                              //   aiStatus(), aiRuns(), workers(), workerState()
                              //   server proxy: GET /api/ai/health, GET /api/ai/models, POST /api/ai/chat
                              //   (key from NVIDIA_API_KEY; see docs/WORKFORCE_M06.md)
ONE_ROOM.startup              // Mission 07: six-room Startup World — snapshot(), rooms(), staff(), chat(role,text),
                              //   assign(role,title,brief), runProductDecision(idea), dialogue(a,b,topic),
                              //   companyReport(), contextFor(role), memoryOf(role), aiStatus(), speak(role,text),
                              //   openHQ(), setTab(tab); see docs/STARTUP_WORLD.md
ONE_ROOM.os                   // Autonomous Startup OS API: snapshot(), initCompany(), updateCompany(),
                              //   connectAI({baseUrl,model,apiKey}) (Petros AI), aiStatus(), lifecycle(),
                              //   runStage(id,{autoApprove,useAI}), runAll({autoApprove,useAI}),
                              //   tasks(), createTask(), runTask(), runReadyTasks(), taskDetail(),
                              //   approvals(), decideApproval(), pendingApprovals(), setEmergencyStop(),
                              //   startThinking(), thinkingSessions(), chat({role,message,invite,onDelta}),
                              //   chatMulti(), buildBusinessPlan(), exportBusinessPlan(), finance(),
                              //   setFinanceInputs(), addLedgerEntry(), proposeFinancialAction(),
                              //   scheduleMeeting(), runMeeting(), memory.search/remember/graph(),
                              //   workforce(), recruitRole(), retireRole(), customRoles(),
                              //   analytics(), investorReport(), buildInvestorUpdate(),
                              //   exportInvestorUpdate(), setAutomation(), automationTick(),
                              //   verifyEvidence(), resolveAssumption(), goals(), addGoal(),
                              //   updateGoal(), search(), companyReport(), exportCompanyReport(),
                              //   departments(), risks(), nextActions(), exportBackup(),
                              //   importBackup(), reset(); see docs/AUTONOMOUS_OS.md
ONE_ROOM.openCommandCenter()  // open the Global Startup Command Center sheet (or closeCommandCenter())
ONE_ROOM.commandCenter        // { mounted, open, tab, setTab }
ONE_ROOM.allIdentities        // all five identities (the public identities list stays the original four)
ONE_ROOM.setPlanner(fn)       // optional async high-level planner; never required
ONE_ROOM.timing               // load marks in ms (materials, architecture, ... ready)
ONE_ROOM.jump(ch, { x, z })   // three-part NPC jump (JumpStart/JumpAir/JumpLand), warped landing (see docs/AAA_NPC_MOTION_PASS.md)
ONE_ROOM.warpChar(ch, { x, z, duration }) // eased motion-warp path to an exact standing point
ONE_ROOM.setTimeScale(0.3)    // bullet time: scale the simulation clock (ONE_ROOM.bulletTime(true) = ×0.30)
ONE_ROOM.eyeAdaptation()      // median auto-exposure state; setEyeAdaptation(false) restores the authored exposure
ONE_ROOM.directionReport()    // forward-vector audit: every moving body vs the way it faces
```

`?still=1` (on `index.html?...`) skips the gate and the intro, hides the HUD and pins the camera to
`x,y,z` looking at `lx,ly,lz` with `fov`, for identical before/after framing (`character=1` shows the main character, which is hidden by default in this mode).

## Assets & credits

- **Three.js r164** — MIT, loaded from jsDelivr.
- **Microsoft Rocketbox** — 10 Business characters (now loaded as the PBR GLB cast from `assets/metahuman/mobile/`, MIT) and 28 animation FBX files (`assets/rocketbox/anim/`, MIT, https://github.com/microsoft/Microsoft-Rocketbox). The original untextured FBX character meshes were removed to keep the published site under its size limit; the textured PBR GLB models carry their own materials/textures and 175 face blendshapes. The PBR GLB conversion is by CodePawl (`codepawl/rocketbox-avatars-glb`, MIT); credits and licence bundle are in `assets/metahuman/`.
- **avatar.glb** — `readyplayer.me.glb` from the official three.js examples (`examples/models/gltf`), a Ready Player Me sample avatar. It is the fallback cast (with its procedural clips) if the Rocketbox cast cannot be loaded. Check Ready Player Me's terms before commercial redistribution.
- **rig_source.glb** — `Soldier.glb` from the official three.js examples (Mixamo). Kept as an optional reference rig; it is not loaded at runtime. Mixamo content is subject to Adobe's Mixamo terms.
- **venice_sunset_1k.hdr** — HDRI from the official three.js examples (originally Poly Haven, CC0). A generated `RoomEnvironment` is used as fallback if the HDR fails.
- Every texture, screen, board and piece of furniture in the room is generated at runtime by this project's own code.

## Verification status (read honestly)

Three passes exist.

**Pass 1 — audit of the existing room** (branch `audit-live-acceptance`, tip `393419c`; pinned audited
build `42fdc72`, public at
`https://github.com/pedrammokarrami/one-room-live-audit`, pinned preview
`https://raw.githack.com/pedrammokarrami/one-room-live-audit/42fdc72213216daf1f9bbf776627d8a042f29904/index.html`),
verified in the FreeMilk in-app browser on an iPhone (WebKit):

- Verified live: all four identities and all of their departments plus `All` (Startup 10, Tech R&D 6, Psychology 4, HQ 10) with real cinematic transitions, 0 runtime errors, 38–50 FPS, working prompts / `E` / inspector / Engage cycling / Escape, cinematic tour and exit, WASD + Shift + collision, joystick + touch-look + prompt-tap on a 393 × 852 phone viewport, and `?quality=desktop` at 17 FPS on the phone GPU.
- Fixed during that audit: a crash on the Finance department (`mats` undeclared), a WebKit null-info-log frame drop on shader first use, layout interactions never being registered, memory leaks on every transformation, a framing issue in the CEO office, and the joystick covering the inspector.
- That pass is also **evidence baseline**: `?quality=` there was read from `location.search`, which the preview server strips on `/` → `/index.html`, so the baseline documented behaviour for the query was not actually exercised on the preview.

**Pass 2 — realism engine** (this branch, `feature/realism-engine`):

- `tests/selftest.html` — **20 / 20** pure-logic checks pass (profiles distinct and rank-ordered, AO off on LOW, bloom thresholds, mobile → LOW, strong desktop → HIGH, unknown desktop → MEDIUM, software rasteriser → LOW, WebGL1 → LOW, manual override reported, legacy aliases, pixel-ratio budget, profile descriptions, material library coverage, texture scale / toggle / tiling / cache).
- All **34** layouts (4 identities × (All + departments)) were switched to in the browser with **zero runtime errors**; draw calls, people and interactions per layout are tabulated in `docs/PERFORMANCE.md` §3. Draw batches stay at 41 for Startup All and 34 for HQ All, unchanged from the baseline merge budget.
- Quality profiles measured on this iPhone (WebKit, 393 × 852): **LOW 58 FPS** (p95 33 ms, pixel ratio 1.0), **MEDIUM 27 FPS** (p95 42 ms, 1.35), **HIGH 19 FPS** (p95 65 ms, 1.35 capped on the mobile GPU; 12 FPS without the cap at 1.9). LOW is a mobile profile; MEDIUM and HIGH target desktop GPUs and say so in the HUD chip.
- Load marks (`ONE_ROOM.timing`): materials 0.7–0.9 s, architecture 0.75–1.0 s, environment 2.1–2.8 s, characters 3.3–5.8 s, layout 4.5–6.5 s, ready 4.5–6.5 s.
- Before/after screenshots at identical camera positions are listed in `docs/REALISM.md` §8 (Startup `all` and HQ `ceo` HIGH pairs are complete; Techlab `ai` and Psychology `therapy` baseline frames exist but their after frames were not captured — a gap).
- Fixes made during pass 2: the Finance department crash path and every other per-pod rug merge (removed in the overview only), the roughness-map double-multiply that made floors mirror-like, the bloom spill that read as a white floor band, the cove fixtures clipping the ceiling baffles, screens/LEDs ignoring tone mapping, and per-pod accent lights summing into a blow-out in the overview.
- **Not verified:** Android Chrome, desktop Chrome/Edge/Safari, real iPad hardware, or any real WebGPU path. Android and desktop were covered by the capability-probe logic and responsive CSS only. No video recording was captured; evidence is numeric traces plus screenshots.

**Pass 3 — character engine & Rocketbox cast** (branch `feature/character-ai`; details in `docs/CHARACTERS.md`, `docs/ACCEPTANCE_M04.md`, `docs/ANIMATION_ASSETS.md`):

- The character engine runs on Rapier (kinematic capsules), Recast/Detour (NavMesh, TileCache obstacles, crowd) and one `AnimationMixer` per character; role state machines drive workers, sitters, talkers, listeners, presenters and walkers, with seat reservation, approach/turn/sit/stand/step-aside states and stuck recovery.
- Pass 3 swapped the cast to Microsoft Rocketbox: 10 Business characters and 32 clips, loaded live with 0 runtime errors. The root `Bip01` track and the mixer root were fixed (the first Rocketbox pass lost the sit-drop track, so its seated poses floated); the seated pose now lands the pelvis 0.085 × scale above the seat with the soles on the floor for desk, meeting and armchair seats (measured live: desk/meeting pelvis 0.578–0.582 m over 0.495 m seats, armchair 0.712 m over 0.625 m, ankles 0.101–0.106 m, toes 0.005–0.019 m), and a two-bone leg IK plants the feet on the taller armchair.
- **CI green on `8735e1f`** — https://github.com/pedrammokarrami/one-room-live-audit/actions/runs/51334702317 (push job 23m 35s; the pull-request job for the same commit also passed): NavMesh pipeline **2/2** (all 34 layouts validated, stored mesh imported) and character engine **25/25** — dynamic 4/4 (seven seat kinds registered, all seven sat on and stood back up; one and two moving obstacles avoided with bounded tile rebuilds), engine 5/5 (worker, walker, sitter, walk cadence at the Rocketbox clip speed, blocked NPC), layouts 3/3 (**34/34 layouts PASS**, player walls/NPC, crowd passage), Mission 03 5/5 (walking, turn in place, sitting, behaviour, retarget) and scenarios S1–S8 8/8. The `playwright-results` artifact (46.5 MB) carries `results.json`, the HTML report, `per-layout-report.json`, the screenshots and the mission03/scenarios videos.
- **Remaining limits (non-blocking):** no dedicated typing clip exists in Rocketbox (a seated-at-table idle is used), the seated clips recline the torso ~18° as authored, the cast's textures are recoloured rather than imported, the ten-stage evidence is the CI videos plus the live probes rather than one dedicated recording, and the branch has since gained two workforce commits from another chat (`838b731`, `5c3800f`) outside this pass.

Known deliberate limits (see `docs/REALISM.md` §9): no ray-traced GI or screen-space reflections, no KTX2 compression, refraction only on HIGH for vitrines, the Rocketbox cast has no typing or finger animation (seated workers use a seated-at-table idle; the ~18° authored recline is kept), the cast's textures are recoloured, and the room's textures are procedural rather than scanned. This is Unreal Engine 5-*inspired* architectural rendering, not engine parity.

**Pass 4 — Petros free-plan QA (36 tasks)** — details and honest statuses are in [docs/QA_REPORT_36_TASKS.md](docs/QA_REPORT_36_TASKS.md):

- Added a licence manifest + validator for every shipped asset (`src/qa/asset-manifest.js`, `tools/check-assets.mjs`); Poly Haven CC0 PBR sets (herringbone parquet 3.4 m, walnut veneer 1.0 m, concrete 2.0 m) load at runtime from the official files API and leave the procedural materials in place on failure (`src/pbr.js`).
- Render passes are now counted across the whole frame (`renderPasses` / `passNames` in `ONE_ROOM.performance`), room probes can be captured from real space (`captureRoomProbe`), day/night is an independent control (`ONE_ROOM.setTimeOfDay`), and a benchmark recorder is exposed (`ONE_ROOM.qa.startBenchmark`).
- Startup World room selection is camera-only (`ONE_ROOM.focusStartupRoom`) preserving the same object set; the continuous building table is validated in `src/startup/building.js`; room screens and the HQ panel bind to one output table with the «هنوز ثبت نشده» placeholder and role-scoped access (`src/startup/outputs.js`).
- Each of the nine specialists has the table's signature prop/gesture; seated typing is a real additive hand layer rather than the breathing clip; speech visemes follow a timed timeline and clear on stop/cancel (`face-rig.js`).
- One role registry keeps the ten Mission 06 workers and admits the three Startup World leads; backups are versioned with pre-migration/pre-import copies and a privacy audit; versioned deliverables block completion on missing file, content tamper or self-approval; consultation events are once-only with receipts; a PetCare prototype (`petcare.html`) runs search → slot → confirm → duplicate prevention → cancel with sample data and no payment.
- Audio is procedural WebAudio (no bundled recordings) with HRTF positional sources for nearby activity, a low-pass occlusion filter behind walls and tall furniture, and an identity-specific room reverb; UI keeps browser zoom, 44 px controls and a matte panel fallback; dialogue framing avoids obstacles, honours reduced motion and restores the previous view.
- **Honest gaps:** Blender scripts are authored but not executed; Playwright and real-device benchmarks require a shell/device; licensed recorded ambience is not bundled (recorded-sound item BLOCKED); independent reviewers and the owner signature are pending. No Git commit/push or public deploy was made for this pass.
