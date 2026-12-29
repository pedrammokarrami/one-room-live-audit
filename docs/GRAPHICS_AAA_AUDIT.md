# ONE ROOM — AAA Graphics Audit, Capability Registry and Benchmark Lab

Date: 2026-12-29 · Branch: `feature/mission-06-autonomous-workforce`

This document is the deliverable for the graphics audit/upgrade request. It records what the
project actually has, what was added in this pass, the real measurements taken on the preview
device, and what is still missing. Nothing here is a photoreal/AAA claim.

- Registry source of truth: `src/qa/graphics-registry.js` (34 categories, 159 records).
- Dashboard: `graphics-dashboard.html` (derives every number from the registry + stored runs).
- Benchmark lab: `graphics-lab.html` (opt-in; `src/qa/graphics-lab.js`,
  `src/qa/graphics-lab-scene.js`, `graphics.css`).
- Automated spec: `tests/e2e/graphics-lab.spec.js`.

---

## 1. Phase 1 — Full project audit (findings)

### Engine and rendering pipeline

| Item | Finding | Source |
| --- | --- | --- |
| Engine | Three.js **r164.1**, WebGLRenderer, WebGL2; vendored `vendor/three/three.module.min.js`; addons vendored under `vendor/three/addons/` via import map | `index.html`, `vendor/three/` |
| Colour / tone mapping | `outputColorSpace = SRGBColorSpace`, `ACESFilmicToneMapping`, exposure driven by time-of-day | `src/realism.js` `configureRenderer()` |
| Shadows | `PCFSoftShadowMap`, 1024 / 2048 / 4096 by profile with per-profile radius, bias, normalBias, NPC caster caps | `src/quality.js`, `src/realism.js` |
| Post chain | `EffectComposer`: RenderPass → optional GTAO (10/16 samples + denoise) → UnrealBloomPass (threshold 2.2–2.4, strength 0.055–0.075) → OutputPass → GradeShader (split-tone, contrast, saturation, lift, gamma, vignette, grain) → SMAAPass. LOW renders directly with MSAA. | `src/realism.js` |
| Environment | `assets/hdr/venice_sunset_1k.hdr` (Poly Haven CC0) via RGBELoader + PMREM at boot; room-matched interior probe captured per identity (PMREM from palette scene), cached (max 4) | `src/main.js loadEnvironment()`, `src/realism.js captureRoomProbe()` |
| Fog / sky | `FogExp2` per identity; procedural sky dome + city skyline + sun shafts/dust overlay pass drawn after realism | `src/main.js`, `src/architecture.js` |
| Materials | `MeshStandardMaterial` / `MeshPhysicalMaterial` library (`src/materials.js`, `src/props.js`); procedural CanvasTexture albedo/normal/roughness (`src/textures.js`); three Poly Haven CC0 PBR sets fetched at runtime from the official files API with procedural fallback (`src/pbr.js`); glass `transmission` only on HIGH | `src/materials.js`, `src/pbr.js`, `src/textures.js` |
| Geometry | 100 % procedural furniture/prop kit; static layouts merged (683 meshes → 41 batches at Startup All, 264 → 34 HQ All); contact-occlusion decals as InstancedMesh | `src/furniture.js`, `src/departments.js`, `src/realism.js` |
| Characters | Microsoft Rocketbox Business GLBs (MIT), 9 rigged cast models + LOD1–3 hero chain (`business-female-02`), 175 face blendshapes, SkeletonUtils cloning, KTX2 + meshopt mobile tier, 34 Rocketbox animation clips (FBX, ~60 MB) cached in IndexedDB after first load | `assets/metahuman/`, `src/character/rocketbox.js`, `src/character/face-rig.js` |
| Animation | `AnimationMixer` retargeter, layered state clips, IK foot/hand contact, heel-toe planting, weighted start/stop/turn, seat transitions, look-at and dialogue turn-taking | `src/character/runtime.js`, `src/character/locomotion.js`, tests `motion-*.spec.js` |
| Physics / nav | Rapier 0.21 (CDN) + Recast Navigation 0.44 (CDN) with navmesh pipeline (`tests/pipeline/navmesh.pipeline.spec.js`) | `src/character/physics.js`, `navigation.js` |
| Audio | Procedural WebAudio ambience per identity + department accents; HRTF `PannerNode`, raycast occlusion low-pass, identity reverb; starts after Enter only | `src/audio.js`, `tests/e2e/audio-spatial.spec.js` |
| VFX | Additive sun shafts + dust overlay (8 draw calls measured at LOW); no other particle systems in the room | `src/main.js`, `docs/PERFORMANCE.md` |
| QA | Playwright e2e suite (sharded CI), 12-frame matrix baseline JSON + 6 screenshots, benchmark recorder (`ONE_ROOM.qa.startBenchmark`), texture report, pass breakdown counters | `tests/e2e/`, `.github/workflows/ci.yml`, `docs/PERFORMANCE.md` |

### Existing measurements (from `docs/PERFORMANCE.md`)

- iPhone Safari inside the in-app browser, 393×852 viewport: LOW 58 FPS, MEDIUM 27 FPS, HIGH 19 FPS in the main room.
- Frame at LOW split: 419 draw calls / 357,657 triangles = shadow 106 calls/148,768 tris + scene 300 calls/208,868 tris + post/overlay 13 passes.
- Texture memory at LOW: 125 textures / **136.2 MB** — largest maps are 768² CanvasTextures (3.02 MB each).
- Boot: 15.9 MB first visit transfer, 3.6 MB repeat visit with IndexedDB clip cache; FFX clip payload is ~60 MB (34 files) and remains the largest asset debt.

### Missing capabilities found (complete list in the registry, counts below)

- No real-time GI, no planar reflections/refraction, no static shadow caching, no CSM.
- No DOF, motion blur, lens flare, sharpening, TAA.
- No volumetric fog/clouds in the room; the new lab has 2.5D fBm clouds and analytic water only (no planar reflection).
- No scanned GLB furniture/terrain (pending roadmap item `da04aa75`), no cloth/hair simulation, no destruction/ragdoll, no facial SSS.
- No texture streaming; no clip-pack compaction (pending `9d4a96d4`).
- **FAIL — WebGL 1 fallback:** `decideProfile()` still reports `low` with reason "WebGL1 only", but three r163+ requires WebGL 2. A WebGL1-only device gets a blank canvas instead of an explicit "WebGL 2 required" gate (record `PLT-02`).
- Accessibility: reduced-motion only partially covered; no effect/photosensitivity toggle.

### Device / environment limitations of this audit

- No shell, no desktop browser cluster, no real Android/Windows GPU: all live checks were done in
  this chat's shared in-app browser on the preview (`one-room-efek--preview.freemilk.app`),
  reported by the page as **Apple GPU**, WebGL2.
- Viewport used for live runs: **1280×800 CSS px** (desktop browser view), quality LOW/MEDIUM/HIGH;
  other resolutions were exercised as internal render targets (1920×1080, 2560×1440, 3840×2160).
- `performance.memory` and GPU timer queries are unavailable in this WebKit context → JS heap is
  reported as `n/a` (never 0), GPU time is not reported.
- Benchmark durations on the preview were short (0.9–1.5 s + 0.3–0.8 s warm-up) because the browse
  eval call has a 10 s limit; this is **not** the 30 s+ benchmark protocol from `docs/PERFORMANCE.md`.
  Numbers below are therefore indicative, single-run, not thermal-controlled.

---

## 2. Phase 2 — Graphics capability registry

`src/qa/graphics-registry.js` contains **159 feature records** in **34 categories**. Every record has:
id, category, name, current implementation, status, feasibility, dependencies, performance cost,
priority (`P0`–`P3`), plan, acceptance criteria, test evidence, screenshot evidence.

Current derived status counts (from the module; the dashboard prints the same):

| Status | Count |
| --- | --- |
| PASS | 90 |
| PARTIAL | 28 |
| FAIL | 1 |
| MISSING | 37 |
| NOT_APPLICABLE | 3 |
| **Total** | **159** (156 applicable) |

Honest coverage index: `(PASS + 0.5 × PARTIAL) / (total − N/A) × 100` = **66.7 %**.
This is a capability-coverage score backed by the audit evidence, **not** a visual-fidelity or
photorealism score. Performance/stability scores on the dashboard are computed only from recorded
benchmark rows in that browser (currently 85.4 % / 100 % with 13 runs; "unmeasured" when empty).

| Category | Records | PASS | PARTIAL | FAIL | MISSING | N/A |
| --- | --- | --- | --- | --- | --- | --- |
| Lighting & Illumination | 7 | 5 | 1 | 0 | 1 | 0 |
| Dynamic Lighting | 4 | 2 | 1 | 0 | 1 | 0 |
| Global Illumination | 4 | 1 | 2 | 0 | 1 | 0 |
| Shadow Rendering | 6 | 4 | 0 | 0 | 2 | 0 |
| Physically Based Materials | 6 | 5 | 1 | 0 | 0 | 0 |
| Advanced Shaders | 6 | 4 | 2 | 0 | 0 | 0 |
| Texture Quality | 6 | 3 | 1 | 0 | 2 | 0 |
| Reflections & Refractions | 5 | 2 | 1 | 0 | 2 | 0 |
| Post Processing | 11 | 6 | 0 | 0 | 5 | 0 |
| Atmospheric Effects | 3 | 1 | 1 | 0 | 1 | 0 |
| Sky & Weather | 4 | 1 | 2 | 0 | 1 | 0 |
| Water Rendering | 3 | 0 | 1 | 0 | 2 | 0 |
| Terrain & Environment | 4 | 2 | 1 | 0 | 1 | 0 |
| Vegetation & Foliage | 2 | 1 | 0 | 0 | 1 | 0 |
| Particle Systems | 4 | 3 | 0 | 0 | 1 | 0 |
| Fire, Smoke & Explosions | 3 | 1 | 0 | 0 | 1 | 1 |
| High-detail Geometry | 5 | 3 | 1 | 0 | 1 | 0 |
| LOD & HLOD | 4 | 2 | 0 | 0 | 2 | 0 |
| Character Rendering | 5 | 3 | 0 | 0 | 2 | 0 |
| Animation Systems | 5 | 3 | 1 | 0 | 1 | 0 |
| Cloth & Hair Simulation | 2 | 0 | 0 | 0 | 2 | 0 |
| Physics & Destruction | 4 | 2 | 0 | 0 | 1 | 1 |
| Camera & Cinematography | 5 | 4 | 0 | 0 | 1 | 0 |
| Audio & Spatial Sound | 3 | 2 | 0 | 0 | 1 | 0 |
| Environmental Interaction | 4 | 3 | 0 | 0 | 1 | 0 |
| Game HUD & UI | 5 | 4 | 1 | 0 | 0 | 0 |
| Rendering Architecture | 5 | 5 | 0 | 0 | 0 | 0 |
| GPU Optimization | 6 | 5 | 1 | 0 | 0 | 0 |
| CPU Optimization | 4 | 2 | 2 | 0 | 0 | 0 |
| Memory Management | 5 | 3 | 2 | 0 | 0 | 0 |
| Asset Streaming | 5 | 3 | 0 | 0 | 2 | 0 |
| Cross-platform Rendering | 5 | 1 | 2 | 1 | 0 | 1 |
| Accessibility | 3 | 1 | 2 | 0 | 0 | 0 |
| Automated Visual QA | 6 | 3 | 2 | 0 | 1 | 0 |

---

## 3. Phase 3–4 — What was implemented in this pass

All additions are opt-in QA pages; `index.html` and `src/main.js` were **not** modified, so the
product's boot cost and runtime are unchanged.

### Graphics benchmark lab (`graphics-lab.html` + `src/qa/graphics-lab*.js`)

- Built on the same vendored three r164.1 WebGLRenderer, ACES tone mapping, SRGB output, PCFSoft
  shadows, MSAA (`antialias: true`).
- **Benchmark world** (`BenchmarkWorld`): procedural glacial valley terrain (1500 m plane, 150×150
  segments, value-noise heightfield, linear-space vertex colours for shore/alpine/rock/snow), a
  1700 m water plane (96²/128²/160² segments by profile), aircraft, smoke trail, rain, blob shadow.
- **Sky/cloud shader** (`ShaderMaterial` GLSL ES 3.00): gradient sky, sun disc + two glow lobes,
  4-octave (3 on LOW) fBm cloud layer with wind scroll, horizon haze; includes `tonemapping_fragment`
  and `colorspace_fragment` so it integrates with ACES and sRGB.
- **Water shader**: four analytic sine waves displaced in vertex stage with analytic normals,
  Schlick fresnel, sky-colour reflection approximation, dual-lobe sun specular, exp² fog. No planar
  reflection / refraction (recorded as PARTIAL / MISSING).
- **Aircraft** (`buildAircraft`): procedural smooth mesh (capsule fuselage, sphere nose, cone tail,
  swept extruded wings, extruded vertical fin, stabilisers, two ring livery stripes, engine nacelles
  + pylons + nozzles, winglets, glass canopy). `MeshPhysicalMaterial` hull with clearcoat 1.0;
  canopy uses `transmission` on HIGH, transparent physical below. Flies along world +X (yaw π/2)
  with terrain-following roll from the actual rendered mesh height. **It is a benchmark fixture,
  not a production aircraft asset.**
- **Smoke trail**: pooled `Points` (90/130/170 by profile), per-point size/alpha attributes, soft
  circular falloff, ring buffer, no per-frame allocation; emitted from the nozzle world position.
- **Rain**: pooled `Points` field with shader-side vertical wrap; visible only in the Rain preset
  (smoke disabled in Rain).
- **Projected blob shadow** under the aircraft along the sun direction (covers the water surface
  where the shadow map does not receive).
- **Lighting presets** (7): Daylight, Sunset, Night, Rain, Fog, Overcast (benchmark valley) and
  Indoor (switches to the material gallery). Presets drive sun direction/colour/intensity, hemi
  light, sky uniforms, water uniforms, fog colour/density, exposure, environment intensity, rain.
- **Cameras**: Hero, Cinematic orbit (slow orbit around the aircraft), Low over water, Wide valley;
  gallery: Studio.
- **Quality tiers** (lab-local): LOW (pr 1.0, 1024² shadow, 3 fBm octaves, 96² water, 90 smoke, 500
  rain), MEDIUM (pr 1.25, 2048², 4, 128², 130, 900), HIGH (pr 1.5, 4096², 4, 160², 170, 1400).
- **Render resolution selector**: Viewport, 1920×1080, 2560×1440, 3840×2160 (internal target, canvas
  CSS-scaled; `renderer.setPixelRatio(1)` for fixed targets).
- **HUD**: live FPS, EMA frame time, draw calls, triangles, textures/geometries, render target and
  pixel ratio, mode, GPU string; HUD toggle (`H`); errors banner; result line after benchmark.
- **API**: `window.GRAPHICS_LAB` → `ready`, `whenReady()`, `info()`, `stats()`, `snapshot()`,
  `setMode/setPreset/setQuality/setCamera/setResolution/setHud`, `benchmark({durationMs, warmupMs})`,
  `records()`, `clearRecords()`, `errors`, `lastBenchmark`.

### Material gallery (`MaterialGallery`, Indoor preset)

10 labelled PBR spheres: Metal (metalness 1.0 / 0.18), Glass (transmission 1.0, ior 1.5), Rubber
(procedural speckle map, rough 0.92), Plastic (clearcoat 0.5), Wood (procedural grain), Stone
(procedural blotch), Concrete (procedural speckle), Water (clearcoat 1.0, rough 0.04), Fabric (sheen
1.0 + procedural weave), Skin (procedural colour + pore bump, sheen 0.35 — **no SSS**). Studio key
(512² PCFSoft shadow), rim light, hemisphere + `RoomEnvironment` PMREM IBL. DOM labels project to
sphere tops each frame. Shadow receiving is off on floor/pedestal to keep the gallery at an
acceptable frame rate (gallery shadows remain cast onto nothing; noted as a limitation).

### Dashboard (`graphics-dashboard.html` + `src/qa/graphics-dashboard.js`)

Derives from `graphics-registry.js`: status counts, category grid with stacked status bars, quality
index with formula, evidence-coverage performance score and stability score computed from recorded
benchmark rows in `localStorage` (`oneRoom.graphics.benchmarks.v1`, last 16), full filterable
registry table (status/priority/search), benchmark table and prioritized open work. Exposes
`window.GRAPHICS_DASHBOARD` (`data()`, `refresh()`, `setFilter()`).

### Lighting tests

All 7 presets render without runtime errors and were captured (see §5): Daylight, Sunset, Night,
Rain, Fog, Overcast (valley) and Indoor (gallery). Recorded frames have no `undefined`/`NaN` in the
HUD and `GRAPHICS_LAB.errors` is empty.

### Automated spec

`tests/e2e/graphics-lab.spec.js` (Playwright): boots the lab at LOW, checks engine/preset/gallery
metadata, applies all presets, checks rain preset and Indoor→gallery switch, runs a short benchmark
and asserts finite FPS/frame times, draw calls > 0, triangles > 5000, zero errors; switches internal
resolution to 1920×1080 and checks `renderW/renderH`; checks dashboard counts equal registry totals,
status filter equals registry count, benchmark rows are recorded. (Not run here — no shell; it will
run in the sharded CI suite.)

---

## 4. Phase 5–7 — Measurements (real, single-device)

Device: in-app preview browser, **Apple GPU**, WebGL2, desktop viewport 1280×800 CSS px.
`jsHeapMB` unavailable (`n/a`). Errors: 0 in every run. All rows below are also stored in the
preview's localStorage and shown on `graphics-dashboard.html` (13 runs).

| Mode / preset | Quality | Internal render | FPS avg | p50 ms | p95 ms | Draw calls | Triangles |
| --- | --- | --- | --- | --- | --- | --- | --- |
| benchmark / daylight | LOW | 1280×800 @1.0 | 60.0 | 17 | 17 | 22 | 84,216 |
| benchmark / daylight | MEDIUM | 1280×800 @1.25 | 60.0 | 17 | 23 | 22 | 84,216 |
| benchmark / daylight | HIGH | 1280×800 @1.5 | 57.9 | 17 | 21 | 20 | 82,984 |
| benchmark / daylight | MEDIUM | 1920×1080 | 59.9 | 16 | 21 | 22 | 84,216 |
| benchmark / daylight | MEDIUM | 2560×1440 | 31.7 | 33 | 34 | 22 | 84,216 |
| benchmark / daylight | MEDIUM | 3840×2160 | 15.0 | 67 | 68 | 22 | 84,216 |
| benchmark / sunset | MEDIUM | 1280×800 @1.25 | 60.0 | 17 | 21 | 22 | 84,216 |
| benchmark / night | MEDIUM | 1280×800 @1.25 | 60.0 | 16 | 21 | 21 | 84,180 |
| benchmark / rain | MEDIUM | 1280×800 @1.25 | 60.0 | 17 | 21 | 23 | 84,216 |
| benchmark / fog | MEDIUM | 1280×800 @1.25 | 59.9 | 17 | 21 | 22 | 84,216 |
| benchmark / overcast | MEDIUM | 1280×800 @1.25 | 60.2 | 16 | 21 | 22 | 84,216 |
| gallery / indoor | LOW | 1280×800 @1.0 | 60.0 | 17 | 17 | 41 | 25,028 |
| gallery / indoor | MEDIUM | 1280×800 @1.25 | 46.5 | 22 | 25 | 41 | 25,028 |

Interpretation (targets are targets, not assumptions):

- At the 1280×800 viewport, the benchmark meets the 60 FPS desktop target at LOW and MEDIUM and is
  within 4 % at HIGH (57.9).
- **1920×1080 MEDIUM meets 60 FPS (59.9). 2560×1440 lands at 31.7 FPS and 3840×2160 at 15 FPS on
  this Apple GPU** — the higher resolutions do **not** meet the 60 FPS target here. Fill-rate-bound
  (draw calls/triangles identical across resolutions).
- The gallery at MEDIUM is 46.5 FPS (transmission glass costs a scene re-render); at LOW 60 FPS.
- All 6 valley lighting presets hold ≈60 FPS at MEDIUM; rain adds 1 draw call.
- No memory growth test was run beyond short runs; JS heap is not exposed by this browser.
- No real desktop-GPU / Android / Windows measurements; mobile lab measurements were not taken —
  the phone numbers in `docs/PERFORMANCE.md` belong to the main room, not this lab.
- The 4K row shows HUD "Render target 3840×2160"; canvas remains CSS-scaled to the window.

---

## 5. Screenshots (before/after and lighting tests)

Captured in the shared preview browser on 2026-12-29. They live in this chat's scratchpad (not
committed to the repository, to keep the published site under its 100 MB limit). The two "before"
frames are the first working lab build, before terrain/colour/camera tuning; the "after" frames are
the tuned build.

| Purpose | Path |
| --- | --- |
| Before — first working valley frame (low-poly, washed-out) | `/scratchpad/screenshots/graphics-benchmark-lab-mountain-valley-lake-aircraft-dayligh.jpg` |
| After — tuned valley hero frame | `/scratchpad/screenshots/graphics-benchmark-lab-daytime-hero-frame-with-aircraft-and-.jpg` |
| After — lake-floor correction intermediate | `/scratchpad/screenshots/benchmark-lab-glacial-valley-with-lake-and-aircraft.jpg` |
| Lighting — Sunset (low over water) | `/scratchpad/screenshots/lighting-test-sunset-low-over-water-camera.jpg` |
| Lighting — Night (wide valley) | `/scratchpad/screenshots/lighting-test-night-wide-valley-camera.jpg` |
| Lighting — Rain | `/scratchpad/screenshots/lighting-test-rain-preset-with-rain-particles.jpg` |
| Lighting — Fog | `/scratchpad/screenshots/lighting-test-fog-preset.jpg` |
| Lighting — Overcast (cinematic orbit) | `/scratchpad/screenshots/lighting-test-overcast-cinematic-orbit-camera-near-aircraft.jpg` |
| Aircraft diagnostic close-up (orbit) | `/scratchpad/screenshots/aircraft-close-up-in-orbit-camera-diagnostic.jpg` |
| Gallery — before tuning | `/scratchpad/screenshots/material-gallery-10-labelled-pbr-materials-under-indoor-stud.jpg` |
| Gallery — after tuning (LOW/MEDIUM check) | `/scratchpad/screenshots/material-gallery-10-labelled-pbr-materials-medium-indoor-aft.jpg` |
| Dashboard with 11 real benchmark rows | `/scratchpad/screenshots/graphics-capability-dashboard-with-real-benchmark-rows.jpg` |

CI's `graphics-lab.spec.js` also writes `graphics-lab-gallery.png` and
`graphics-capability-dashboard.png` into the Playwright artifact.

---

## 6. Phase 8 — Remaining missing features (prioritized)

Open records in the registry (66 items: 28 PARTIAL, 1 FAIL, 37 MISSING; 3 N/A). Highest priority:

1. `STR-03` — **Animation clip pack compaction** (pending roadmap item `9d4a96d4`): 34 FBX clips
   (~60 MB) → compact pack. Blocked on a build script/Node step outside the phone environment.
2. `TER-03` / `GEO-03` — **Scanned CC0 furniture/terrain GLBs** (pending roadmap item `da04aa75`):
   needs asset selection + gltfpack build step + size budget; also requires the art-direction
   decision (photoreal scanned vs stylised) that the research plan flags as still open.
3. `GEO-04` — benchmark aircraft is procedural only; a real aircraft asset does not exist in the repo.
4. `GI-01` — interior probe GI is static approximation; `GI-02` real-time GI not feasible on target.
5. `SHD-05/06` — CSM and static shadow-map caching missing.
6. `QA-05` — pixel-diff visual regression gate; `QA-06` performance budget assertion in CI.
7. `PLT-02` — WebGL1 devices get a blank canvas (three r164 requires WebGL2); needs an explicit gate.
8. `TEX-04` — texture streaming/KTX2 build pipeline; `MEM-02` LOW texture memory 136.2 MB.
9. `REF-03/04/05` — planar reflections/refraction missing (water is analytic only).
10. `POST-07..11` — DOF, motion blur, lens flare, sharpening, TAA all missing.
11. `ACC-01/03` — full reduced-motion coverage and a single reduce-effects/photosensitivity toggle.
12. `ANI-03/04`, `CHR-04/05`, `CLO-01/02` — layered upper/lower body blending, motion matching,
    skin SSS, cloth/hair simulation.

---

## 7. AAA visual quality assessment (honest)

- **Main room:** a well-instrumented WebGL2 archviz scene with PBR materials, HDR IBL + room probe,
  GTAO, bloom, SMAA, filmic grade, contact decals, light shafts, rigged characters with IK contact,
  spatial audio and physics. It is ahead of a typical WebGL demo, but it is **not AAA/photoreal**:
  procedural textures/meshes, no scanned assets, no ray-traced GI, no reflections beyond IBL/probe.
- **Benchmark lab:** a functional technical fixture with custom sky/cloud/water shaders, sun
  shadows, a clearcoat aircraft, smoke and rain particles and measured telemetry. Its terrain is
  visibly low-poly vertex-coloured geometry and its aircraft is a smooth primitive assembly. It does
  **not** reach AAA visual quality and is not intended to pass as game art.
- Coherence: the lab and room share the vendored three r164.1 renderer and tone mapping, so lighting
  behaviour transfers, but art assets do not transfer.
- The 66.7 % registry index measures **evidence-backed capability coverage**, not image fidelity.
  Reaching a photoreal/AAA look on this stack and target hardware requires scanned/decimated assets
  with proper texture budgets, baked lighting/reflection probes, better geometry density, and
  dedicated art direction — not more post effects.

---

## 8. How to verify

1. Open `graphics-lab.html` (or tap Run on the preview). Use the chips to switch scene, light,
   quality, camera, render target; press **Run 4s benchmark**; open **Material gallery** (Indoor).
2. Open `graphics-dashboard.html` in the same browser: counts come from the registry, benchmark rows
   from localStorage.
3. CI: `npx playwright test tests/e2e/graphics-lab.spec.js` (runs in the existing sharded e2e job).
4. `index.html` is untouched by the new QA pages; `ONE_ROOM` runtime and its tests are unchanged.
