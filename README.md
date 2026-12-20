# ONE ROOM — Infinite Business Worlds

A photorealistic, interactive 3D workspace that lives in **one persistent architectural room** and transforms into four enterprises and ten startup departments — without ever swapping scenes.

Built with **HTML5, CSS3, vanilla JavaScript and Three.js r164** (ES modules via import map). No build step, no bundler, no server required: open `index.html` from any static host.

---

## Run it

- In FreeMilk, tap **Run** in the chat toolbar (or **Publish** in Project Details for a public link).
- On any static host, serve this folder as-is (`index.html` is the entry point).
- URL overrides: `?quality=mobile` forces the lightweight tier (no composer / SSAO / area lights, pixel ratio 0.95); `?quality=desktop` forces SSAO + bloom + SMAA and a higher pixel ratio. Without the parameter, coarse pointers or widths under 900 px select the mobile tier.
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
- **Transformation** — selecting an identity or department starts a cinematic camera move and a veil sweep. The old layout sinks into the floor, the room's materials, glazing frames, LEDs, light colours, exposure, environment intensity, fog, sky, city lights, sun shafts and dust are retuned, and the new layout rises into place in the same geometry. The character receives a new outfit palette.
- **People** — one controllable third-person character plus NPCs driven by a real GLB asset:
  - `assets/models/avatar.glb` — a rigged, realistic human avatar (Ready Player Me sample from the three.js examples). Every person in the room is a skeleton-cloned instance of this avatar.
  - `assets/models/rig_source.glb` — the three.js Soldier example. It is **not loaded at runtime** any more; it is kept as an optional reference rig.
  - Seven skeletal clips — `Idle`, `Walk`, `Run`, `Type`, `Talk`, `Listen`, `Present` — are authored procedurally at load on the avatar's own bind skeleton and played through `AnimationMixer` per character. (Earlier `SkeletonUtils.retargetClip` against Mixamo failed badly on this avatar; the clips are now generated directly, so there is no cross-rig retargeting.)
  - Activities: typing at a workstation, walking a route, talking, listening, presenting. Outfits are recoloured per identity and per suit index; every character has a full skeleton per skinned mesh and the main character wears a matching suit.
  - Ground movement, collisions with furniture / walls, and keyboard (WASD / arrows, Shift to run) or touch joystick control, plus drag-to-look and pinch/wheel zoom.
- **Furniture & props** — every object is procedural PBR geometry built from reusable builders: desks, drawer pedestals, monitors, laptops, keyboards, task and conference chairs, lounge chairs, sofas, meeting tables (round and rectangular), coffee/side tables, credenzas, bookshelves with instanced books, plants with instanced leaves, floor lamps, globe and linear pendants, rugs, whiteboards, display walls, interactive vitrines, robot arms, server racks, oscilloscopes, ring lights, camera rigs, photo backdrops, product plinths, safes, decanters, coffee stations and acoustic ceiling clouds. Static meshes are merged per material into <= 41 batches per layout (683 meshes in Startup All) and per-layout geometry, bone textures and prop textures are disposed on every teardown.
- **Screens** — 15 distinct live CanvasTexture dashboard renderers (strategy matrix, design artboards, code console, neural field, growth charts, CRM, ticket queue, finance, operations, people, wellbeing, meeting, executive overview, brand system and library). A `ScreenManager` redraws up to 3 active screens at 5 Hz, so walls and monitors feel alive.
- **Rendering** — PBR metallic/roughness materials with procedural colour/normal maps, HDR environment via PMREM, ACES filmic tone mapping, 2048² PCF soft shadows (1024² on mobile), two `RectAreaLight` window sources, sun + hemisphere + cove/fill lights, screen-space ambient occlusion (desktop), Unreal bloom, SMAA, additive sun shafts and drifting dust rendered as an overlay pass.
  - **Mobile tier** (`?quality=mobile`, or coarse pointer / width < 900): pixel ratio 0.95, direct renderer (no composer), `RectAreaLight`s and cove/entry lights hidden, lifted hemisphere/ambient fill, `renderer.debug.checkShaderErrors = false` to avoid a WebKit null-info-log frame drop, no SSAO/SMAA. `?quality=desktop` forces the full pipeline (SSAO, bloom, SMAA, pixel ratio up to 1.55).
  - If sustained FPS drops below 23 for a few seconds on the desktop pipeline, an adaptive fallback disables SSAO and lowers resolution.

## Project layout

```
index.html            UI shell, import map, gate, HUD, inspector, veil, help
styles.css            editorial glass UI, responsive phone layout, animations
src/main.js           boot, render pipeline, player/camera, transitions, input, test API
src/data.js           identities, departments, copy, lighting presets, outfits
src/architecture.js   persistent room shell, sky shader, city skyline, lights, atmosphere
src/textures.js       seeded procedural colour + normal textures (wood, stone, fabric, rugs, art, skyline)
src/materials.js      PBR material library and per-identity architecture presets
src/screens.js        15 live dashboard renderers + ScreenManager
src/furniture.js      reusable furniture builders + kit primitives
src/props.js          equipment, laboratory, studio and decor objects
src/departments.js    focus layouts and pod layouts for every builder + All overview
src/characters.js     GLB load, procedural skeletal clips, outfit palettes, NPC/system animation
src/ui.js             DOM interface controller, joystick
assets/               local GLB + HDR assets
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
```

## Assets & credits

- **Three.js r164** — MIT, loaded from jsDelivr.
- **avatar.glb** — `readyplayer.me.glb` from the official three.js examples (`examples/models/gltf`), a Ready Player Me sample avatar. Check Ready Player Me's terms before commercial redistribution.
- **rig_source.glb** — `Soldier.glb` from the official three.js examples (Mixamo). Kept as an optional reference rig; it is not loaded at runtime. Mixamo content is subject to Adobe's Mixamo terms.
- **venice_sunset_1k.hdr** — HDRI from the official three.js examples (originally Poly Haven, CC0). A generated `RoomEnvironment` is used as fallback if the HDR fails.
- Every texture, screen, board and piece of furniture in the room is generated at runtime by this project's own code.

## Verification status (read honestly)

Live browser verification was run against this branch (`audit-live-acceptance`) in the FreeMilk in-app browser on an iPhone (WebKit), using raw.githack pinned commit URLs because the FreeMilk preview publish tool was not offered in that chat session. The branch is public at `https://github.com/pedrammokarrami/one-room-live-audit`; the audited build is commit `42fdc72` (pinned preview: `https://raw.githack.com/pedrammokarrami/one-room-live-audit/42fdc72213216daf1f9bbf776627d8a042f29904/index.html`).

- Verified live: all four identities and all of their departments plus `All` (Startup 10, Tech R&D 6, Psychology 4, HQ 10) with real cinematic transitions, 0 runtime errors, 38–50 FPS on the mobile tier, working prompts / `E` / inspector / Engage cycling / Escape, working cinematic tour and exit, WASD + Shift + collision, joystick + touch-look + prompt-tap on a 393 × 852 phone viewport, and `?quality=desktop` (SSAO + SMAA + 1.55 pixel ratio) at 17 FPS on the phone GPU.
- Fixed during the audit: a crash on the Finance department (`mats` undeclared), a WebKit null-info-log frame drop on shader first use, layout interactions never being registered (no prompts or inspections), memory leaks on every transformation (per-layout geometry, per-NPC skeleton bone textures, uncached rack / oscilloscope / backdrop textures), a framing issue in the CEO office, and the joystick covering the mobile inspector.
- Not verified on real iPad or Android hardware; iPad (1024 × 768) and Android (412 × 915) were only covered by the responsive CSS and desktop / phone viewport checks. No video recording was captured; evidence is numeric traces plus screenshots in the audit report.

Known deliberate limits: characters stand rather than sit (no reliable seated clip was available in the open assets); one avatar mesh is re-coloured and re-scaled for the whole cast rather than loading several character GLBs; procedural people/room are not scanned assets. Everything else listed above is implemented in code.
