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
- **WebGL 1 devices:** three r163+ requires WebGL 2. `main.js` now probes
  `getContext('webgl2')` before creating the renderer and reports "ONE ROOM needs WebGL 2…"
  in the fatal panel; `decideProfile()` no longer claims WebGL1 works (record `PLT-02`
  moved FAIL → PARTIAL; not verified on a real WebGL1-only device).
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
| PARTIAL | 30 |
| FAIL | 0 |
| MISSING | 36 |
| NOT_APPLICABLE | 3 |
| **Total** | **159** (156 applicable) |

Honest coverage index: `(PASS + 0.5 × PARTIAL) / (total − N/A) × 100` = **67.3 %**.
This is a capability-coverage score backed by the audit evidence, **not** a visual-fidelity or
photorealism score. Performance/stability scores on the dashboard are computed only from recorded
benchmark rows in that browser (86.2 % / 100 % with 16 runs in the last check; "unmeasured" when
empty).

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
| Post Processing | 11 | 6 | 1 | 0 | 4 | 0 |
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
| Cross-platform Rendering | 5 | 1 | 3 | 0 | 0 | 1 |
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
  rain, post chain **off**), MEDIUM (pr 1.25, 2048², 4, 128², 130, 900, post **on**), HIGH (pr 1.5,
  4096², 4, 160², 170, 1400, post **on** with stronger bloom).
- **Render resolution selector**: Viewport, 1920×1080, 2560×1440, 3840×2160 (internal target, canvas
  CSS-scaled; `renderer.setPixelRatio(1)` for fixed targets).
- **HUD**: live FPS, EMA frame time, draw calls (whole frame, all passes), triangles, textures/
  geometries, render target and pixel ratio, mode, GPU string; HUD toggle (`H`); **POST on/off**
  button (`aria-pressed`); errors banner; result line after benchmark.
- **API**: `window.GRAPHICS_LAB` → `ready`, `whenReady()`, `info()`, `stats()`, `snapshot()`,
  `setMode/setPreset/setQuality/setCamera/setResolution/setHud/setPost/postEnabled`,
  `benchmark({durationMs, warmupMs})`, `records()`, `clearRecords()`, `errors`, `lastBenchmark`.

### Cinematic post chain (second pass, lab only)

- `EffectComposer` → `RenderPass` → `UnrealBloomPass` (half-resolution internal blur, strength
  0.38–0.52, threshold 0.95–1.35) → `OutputPass` (ACES + sRGB) → `LabGradeShader` ShaderPass
  (split-tone grade, contrast 1.06, saturation 1.09, lift, gamma, vignette 0.2, 24 fps film grain
  0.022, 4-tap unsharp mask 0.35) → `SMAAPass`.
- Auto-off on LOW (matching the room profile), auto-on MEDIUM/HIGH, overridable from the HUD button
  or `GRAPHICS_LAB.setPost(true|false|null)`; `?post=0|1` query override.
- `renderer.info.autoReset = false` with a reset per frame, so HUD/benchmark draw calls are the
  whole-frame sum (27 → 56–58 calls with post at MEDIUM, +1 with rain).
- Terrain in the valley now uses a seeded 256² grain/strata detail map + bump map (repeat 52)
  multiplying the linear vertex colours, which removes the flat vertex-colour slab look.
- **WebGL 2 gate:** `src/main.js init()` probes `canvas.getContext('webgl2')` before creating the
  renderer and throws a readable "ONE ROOM needs WebGL 2…" message into the fatal panel;
  `src/quality.js` reason text updated. Untested on a real WebGL1-only device (record `PLT-02` is
  PARTIAL, not PASS).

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
`jsHeapMB` unavailable (`n/a`). GPU timer queries unavailable. Errors: 0 in every run. Rows below
are from the second pass (post chain + detail map, commit after `125562f`) and are stored in the
preview's localStorage; `graphics-dashboard.html` showed 16 runs at the last check.

Short runs are burst measurements (0.65–1.1 s sample). The `sustained` rows are 6–8 s samples after
2–2.5 s warm-up and are the numbers to trust for sustained load.

| Mode / preset | Quality | Post | Internal render | FPS avg | p50 ms | p95 ms | Draw calls | Triangles |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| benchmark / daylight | LOW | off | 1280×800 @1.0 | 59.9 | 17 | 20 | 39 | 89,540 |
| benchmark / daylight | MEDIUM | on | 1280×800 @1.25 | 52.0 | 19 | 23 | 57 | 89,558 |
| benchmark / daylight | HIGH | on | 1280×800 @1.5 | 32.7 | 31 | 34 | 57 | 89,558 |
| benchmark / daylight | MEDIUM | off | 1280×800 @1.25 | 60.0 | 17 | 17 | 39 | 89,558 |
| benchmark / daylight | MEDIUM | on | 1920×1080 | 40.3 | 25 | 27 | 57 | 89,558 |
| benchmark / daylight | MEDIUM | on | 2560×1440 | 25.9 | 38 | 44 | 57 | 89,558 |
| benchmark / daylight | MEDIUM | on | 3840×2160 | 11.8 | 84 | 89 | 57 | 89,558 |
| benchmark / sunset | MEDIUM | on | 1280×800 @1.25 | 52.6 | 18 | 24 | 57 | 89,558 |
| benchmark / night | MEDIUM | on | 1280×800 @1.25 | 53.1 | 18 | 23 | 56 | 89,558 |
| benchmark / rain | MEDIUM | on | 1280×800 @1.25 | 51.7 | 19 | 24 | 58 | 89,600 |
| benchmark / fog | MEDIUM | on | 1280×800 @1.25 | 51.4 | 19 | 24 | 57 | 89,600 |
| benchmark / overcast | MEDIUM | on | 1280×800 @1.25 | 53.4 | 18 | 23 | 57 | 89,600 |
| gallery / indoor | LOW | off | 1280×800 @1.0 | 59.7 | 17 | 20 | 61 | 38,100 |
| gallery / indoor | MEDIUM | on | 1280×800 @1.25 | 29.8 | 33 | 34 | 79 | 38,200 |
| **sustained** benchmark / daylight | LOW | off | 1280×800 @1.0 | **59.8** | 17 | 19 | 39 | 89,540 |
| **sustained** benchmark / daylight | MEDIUM | on | 1280×800 @1.25 | **36.0** | 27 | 34 | 57 | 89,558 |

Sustained detail: LOW 359 frames, p99 20 ms, max 39 ms; MEDIUM 288 frames, p99 34 ms, max 35 ms
(no long spikes — a steady lower plateau, not hitching).

For reference, the first pass (no post chain, no terrain detail map) measured: LOW 60.0 / MEDIUM
60.0 / HIGH 57.9 at 1280×800; 1080p 59.9 / 1440p 31.7 / 4K 15.0 at MEDIUM; gallery MEDIUM 46.5.
The post chain costs roughly 8 FPS in burst runs at MEDIUM and pulls the sustained MEDIUM frame
rate down to ≈36 FPS on this GPU; disabling POST restores the ~60 FPS direct path.

Interpretation (targets are targets, not assumptions):

- **LOW holds the 60 FPS target sustained (59.8 avg, p95 19 ms) at 1280×800** with post off.
- MEDIUM with the full post chain holds ~52 FPS in short bursts but **≈36 FPS sustained** at
  1280×800 on this Apple GPU — below the 60 FPS desktop target. POST can be turned off for the
  direct 60 FPS path (observed 60.0 burst / post-off).
- HIGH with post is 32.7 FPS at 1280×800 (pr 1.5). 1080p MEDIUM with post is 40.3 FPS; 1440p 25.9;
  4K 11.8 — higher resolutions do **not** meet 60 FPS here (fill-rate bound; identical draw calls/
  triangles across resolutions).
- Gallery: LOW 59.7 FPS; MEDIUM with post + transmission glass 29.8 FPS (transmission re-renders the
  scene; post adds 38 draw calls).
- All six valley lighting presets are within 51–53 FPS at MEDIUM with post; rain adds 1 draw call.
- No memory growth test beyond these runs; JS heap is not exposed in this WebKit context.
- No real desktop-GPU / Android / Windows measurements; phone lab numbers were not taken — the
  phone numbers in `docs/PERFORMANCE.md` belong to the main room, not this lab.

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
| After — valley + aircraft + smoke trail with cinematic post chain (daylight, medium) | `/scratchpad/screenshots/lab-with-cinematic-post-chain-bloom-grade-vignette-sharpen-s.jpg` |
| Dashboard with first 11 benchmark rows | `/scratchpad/screenshots/graphics-capability-dashboard-with-real-benchmark-rows.jpg` |
| Dashboard after post-FX pass with 16 runs (67.3 %, 0 FAIL) | `/scratchpad/screenshots/graphics-capability-dashboard-after-post-fx-pass-and-sustain.jpg` |

CI's `graphics-lab.spec.js` also writes `graphics-lab-gallery.png` and
`graphics-capability-dashboard.png` into the Playwright artifact.

---

## 6. Phase 8 — Remaining missing features (prioritized)

Open records in the registry (66 items: 30 PARTIAL, 36 MISSING; 3 N/A; FAIL is 0). Highest priority:

1. `STR-03` — **Animation clip pack compaction** (pending roadmap item `9d4a96d4`): 34 FBX clips
   (~60 MB) → compact pack. Blocked on a build script/Node step outside the phone environment.
2. `TER-03` / `GEO-03` — **Scanned CC0 furniture/terrain GLBs** (pending roadmap item `da04aa75`):
   needs asset selection + gltfpack build step + size budget; also requires the art-direction
   decision (photoreal scanned vs stylised) that the research plan flags as still open.
3. `GEO-04` — benchmark aircraft is procedural only; a real aircraft asset does not exist in the repo.
4. `GI-01` — interior probe GI is static approximation; `GI-02` real-time GI not feasible on target.
5. `SHD-05/06` — CSM and static shadow-map caching missing.
6. `QA-05` — pixel-diff visual regression gate; `QA-06` performance budget assertion in CI.
7. `TEX-04` — texture streaming/KTX2 build pipeline; `MEM-02` LOW texture memory 136.2 MB.
8. `REF-03/04/05` — planar reflections/refraction missing (water is analytic only).
9. `POST-07/08/09/11` — DOF, motion blur, lens flare and TAA missing (`POST-10` sharpening is
   PARTIAL: lab only, not ported to the room).
10. `ACC-01/03` — full reduced-motion coverage and a single reduce-effects/photosensitivity toggle.
11. `ANI-03/04`, `CHR-04/05`, `CLO-01/02` — layered upper/lower body blending, motion matching,
    skin SSS, cloth/hair simulation.
12. `PLT-02` — WebGL 2 message gate added (PARTIAL); confirm on a real WebGL1-only device or pin a
    legacy three build if WebGL1 support is required.

---

## 7. AAA visual quality assessment (honest)

- **Main room:** a well-instrumented WebGL2 archviz scene with PBR materials, HDR IBL + room probe,
  GTAO, bloom, SMAA, filmic grade, contact decals, light shafts, rigged characters with IK contact,
  spatial audio and physics. It is ahead of a typical WebGL demo, but it is **not AAA/photoreal**:
  procedural textures/meshes, no scanned assets, no ray-traced GI, no reflections beyond IBL/probe.
- **Benchmark lab:** a functional technical fixture with custom sky/cloud/water shaders, sun
  shadows, a clearcoat aircraft, smoke and rain particles, a bloom/grade/vignette/sharpen/SMAA post
  chain, a grain/strata terrain detail map and measured telemetry. Its terrain is still visibly
  procedural/low-poly and its aircraft is a smooth primitive assembly. It does **not** reach AAA
  visual quality and is not intended to pass as game art.
- Coherence: the lab and room share the vendored three r164.1 renderer, ACES/sRGB pipeline and
  matching grade/SSAA structure, so lighting behaviour transfers, but art assets do not transfer.
- The 67.3 % registry index measures **evidence-backed capability coverage**, not image fidelity.
  Reaching a photoreal/AAA look on this stack and target hardware requires scanned/decimated assets
  with proper texture budgets, baked lighting/reflection probes, better geometry density, and
  dedicated art direction — not more post effects.

---

## 8. How to verify

1. Open `graphics-lab.html` (or tap Run on the preview). Use the chips to switch scene, light,
   quality, camera, render target and the POST toggle; press **Run 4s benchmark**; open **Material
   gallery** (Indoor).
2. Open `graphics-dashboard.html` in the same browser: counts come from the registry, benchmark rows
   from localStorage.
3. CI: `npx playwright test tests/e2e/graphics-lab.spec.js` (runs in the existing sharded e2e job;
   the spec now also checks the POST toggle and registry counts).
4. The room runtime changed only by the WebGL 2 probe in `src/main.js init()` and the reason text in
   `src/quality.js`; layouts, materials, character tests and the OS layer are unchanged.

---

## 9. Scanned furniture pilot — Product desk (ticket da04aa75)

Asset: Poly Haven **Metal Office Desk** by Ulan Cabanilla, CC0 (official dimensions 2000 × 947 ×
788 mm, 6,898 triangles, 1k diffuse / normal / ARM maps). `tools/build-furniture-model.mjs` reads the
official files API, downloads the 1k glTF sources and runs `gltfpack -cc -kn -km` (meshoptimizer)
into `assets/models/furniture/product-desk.glb`: **1,418,572 bytes (1.35 MiB, 1.30 MiB gzip)**,
6,898 triangles, 9 meshes, 1 material, 3 embedded images, extensions `KHR_mesh_quantization`,
`EXT_meshopt_compression`, `KHR_texture_transform`. The `Scanned furniture model` workflow rebuilds
it on demand, validates the meshopt extension, triangle count and size budget and commits it when it
changes; `product-desk.manifest.json` records source, licence, SHA-256 and sizes.

Runtime (`src/app/furniture-models.js` + `K.desk({ scanned: 'productDesk' })`): the GLB is loaded once
before the first layout with three's `MeshoptDecoder` (bounded 6 s wait), then cloned per desk and
mapped onto the desk's own box — x ∈ [-w/2, w/2], y ∈ [0, h], z ∈ [-d/2, d/2] — so the 1.6 × 0.74 ×
0.75 m dev desks and the 1.5 × 0.62 × 0.74 m pod desk keep their exact procedural footprint. The
solid top/legs/drawers/modesty are skipped only when the scan is present; the collider, the
`workerAtDesk` approach point, the workstation keyboard/mouse/screen targets (keyboard centre stays at
h + 0.055 = 0.805 m) and every accessory (monitors, keyboard, mouse, lamp, mug, notebook) stay
untouched. Any load failure keeps the procedural desk, and `ONE_ROOM.furnitureModels` reports
`state`, `error`, triangles, draws, bytes and the clone count.

`mergeLayoutGeometry` (src/main.js) now converts gltfpack's quantized/interleaved integer vertex
attributes to plain Float32 before `applyMatrix4` + merge (`toFloatGeometry`), which also prevents the
same truncation for the upcoming chair and monitor-stand scans. All three Product dev desks (and the
Product pod desk) merge into one static batch per layout.

Verified live on the preview (LOW, startup/product): `furnitureModels.productDesk` = `ready`,
6,898 triangles, 9 meshes, 0 errors; 3 scanned desks present, merged batch bounding box Y 0 → 0.750 m
and 20,694 triangles (3 × 6,898); the three workstations report `deskTopY` 0.75 and keyboard centre
0.805 m; after simulation two workers reach `atStation` seated with unchanged clips; zero runtime
errors. `tests/e2e/scanned-furniture.spec.js` covers the fit, the unchanged targets, the seated
state and the 404 fallback to the procedural desk. TER-03 and GEO-03 move to PARTIAL; the Product
chair followed in §10 and the monitor stand stays procedural until ticket 5662894e.

## 10. Scanned chair pilot — Product task chairs (ticket f0e35a42)

Asset: Poly Haven **Dining Chair 02** by James Ray Cock, CC0 (modern tufted-leather chair, official
dimensions 434 × 576 × 973 mm, 22,013 triangles, 1k maps). The same builder packs it with
`gltfpack -cc -kn -km -si 0.55` into `assets/models/furniture/product-chair.glb`: **449,280 bytes
(439 KiB, 423 KiB gzip)**, 12,107 triangles, 1 mesh, 1 material, 3 embedded images, meshopt +
quantization extensions.

Runtime seat fit (`fitMode: 'seat'` in `src/app/furniture-models.js`): the loader scans the model's
vertices, finds the seat surface (highest vertex in the front half near the centre line, with the
front told apart by the shorter half along Z because the backrest makes the other half taller) and
the seat centre; the measured fit is `seatTop` 0.455 m above the floor, `scale` 1.091, `frontSign`
+1, `seatCentre` (0.001, 0.09) and the resulting `worldSeatHeight` **0.495 m** — exactly the
registered `deskTask` cushion top the seated clips are authored for. `K.officeChair` skips its star
base / gas lift / shell / back / arm primitives when the scan is present and keeps the seat
registration (family `task-chair`, y 0.495, halfWidth 0.265, cushionTop 0.495, depth 0.51) and the
collider untouched; the procedural chair stays as the fallback when the model is missing. All four
Product desk workers (three dev desks in focus, the Product pod desk) opt in.

Verified live on the preview (LOW, startup/product): chair model `ready`, 12,107 triangles, 449 KB,
0 errors; 3 chair groups loaded and merged into one static batch with Y 0 → 1.062 m and 36,321
triangles (3 × 12,107); the three `deskTask` seats report y/cushionTop 0.495 and family
`task-chair` unchanged; a simulated worker settles at `atStation` with pelvis Y 0.580 m, feet
0.100 / 0.105 m (the same contact numbers as the procedural chair run) and zero runtime errors.
`tests/e2e/scanned-furniture.spec.js` also checks the chair fit, merged batch and the 404 fallback
for both models.

## 11. Scanned monitor stand and pilot close-out (ticket 5662894e)

Asset: Poly Haven **Katana Stand 01** by Rico Cilliers, CC0 (a scanned painted-wood display stand:
curved base with two slotted uprights; official dimensions 296 × 53 × 182 mm, 3,780 triangles, 1k
maps). There is no monitor-stand scan on Poly Haven or ambientCG, so this CC0 display stand is used
as the Product monitor stand — its base and uprights read as a wooden screen stand and it sits
behind the screen plane. The builder packs it with `gltfpack -cc -kn -km` into
`assets/models/furniture/product-monitor-stand.glb`: **475,700 bytes (465 KiB, 445 KiB gzip)**,
3,780 triangles, 1 mesh, 1 material, 3 embedded images, meshopt + quantization extensions.

Runtime (`fitMode: 'height'` in `src/app/furniture-models.js`, `K.screenPlane({ scannedStand })`):
the scanned stand is scaled uniformly to the monitor stand span (base on the desk top, top meeting
the screen bottom; width capped at 0.44 m so the dual-monitor stands 0.67 m apart stay separate) and
replaces the primitive neck + base plate. Every monitor on a scanned desk opts in through
`K.desk({ scanned: 'productDesk' })` (three dual-monitor dev desks in focus, the pod desk). A thin
prop guard change: the loader now only rejects degenerate bounding boxes (any axis ≤ 1 cm or a
diagonal ≤ 5 cm) because the stand scan is 5 cm deep.

Clean-up and budgets: with the scans loaded the Product path builds no primitive desk body
(top / pad / apron / legs / drawers / modesty), no primitive chair (star base, gas lift, shell,
back, arms) and no primitive monitor stand (neck, base plate); those builders stay only as the
fallback when a model is missing or fails (covered by the 404 test). They share the cached material
library with the other departments, so no material became unused or was left orphaned — there are no
removed-material entries to report. The three scanned materials merge into one static batch each:
in the Product focus room the scanned batches are desk Y 0–0.750 m / 20,694 tris, chair Y 0–1.062 m
/ 36,321 tris and monitor stand Y 0.750–1.021 m / 22,680 tris (6 stands). Published site verified
with `publish_preview` after the change (under the 100 MB limit; scanned assets total ~2.25 MiB).

Verified live on the preview (LOW profile, startup/product): all three models `ready` (desk 6,898,
chair 12,107, stand 3,780 triangles; zero errors), 3/3 desk groups, 3/3 chair groups and 6/6 monitor
stand groups loaded, 3 `deskTask` seats at 0.495 m with unchanged task-chair geometry, three
workstations with keyboard centre 0.805 m, two workers settled at `atStation` seated with the same
contact numbers (pelvis 0.580 m, feet 0.100 / 0.105 m), zero runtime errors, 207 draw calls /
278,869 triangles / 4 render passes in the Product focus room. The shared desktop browser reported
~37 FPS while throttled in the background (a real-device LOW run stays the place for device FPS);
the draw-call/triangle budget is unchanged by the pilot — three merged scanned batches replace the
primitive batches (Product focus: 207 draw calls, 278,869 triangles, 4 render passes, 0 errors).
