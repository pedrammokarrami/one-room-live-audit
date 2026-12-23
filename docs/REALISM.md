# AIGAMERIA Realism Engine — architecture, evidence and limits

This document covers the shared rendering upgrade made on the branch `feature/realism-engine`
(baseline: `audit-live-acceptance`, tip `393419c`; the pinned audited build documented in the previous
README was `42fdc72`). The baseline is untouched and can be recovered at any time; nothing was added to
`main`.

It is written to be read against the code, and it is deliberately candid about what browser
rendering can and cannot do compared with an offline path tracer.

---

## 1. What existed before (audit)

* **One entry point, one scene.** `index.html` → `src/main.js` boots a single `WebGLRenderer`, one
  `PerspectiveCamera`, and a persistent architectural shell (`src/architecture.js`) that is never
  rebuilt. Four identities (`startup`, `techlab`, `psychology`, `hq`) each rebuild only the layout
  (`src/departments.js`), the architecture preset (`src/materials.js`) and the light preset
  (`src/data.js`).
* **No duplicated renderers.** There was exactly one rendering path. The duplication that did exist was
  per-room *lighting and material settings*, which were hand-tuned numbers in `src/data.js` and
  scattered `MeshBasicMaterial({ map, toneMapped: false })` call sites for screens and LEDs.
* **Problems found in the audit** (visible in the baseline screenshots):
  1. Every floor texture was tiled `[2.1, 1.6]` over a 28 × 18 m floor: a 1024² map stretched across
     ~13 m, so the oak read as a blurred smear rather than planks.
  2. No roughness maps anywhere: all large planes were uniformly glossy, which is why the floor
     "looked like tinted plastic".
  3. Screens, LED strips and halos were unlit `MeshBasicMaterial` with `toneMapped: false`, so they
     ignored exposure, grading and the room, and read as neon decals.
  4. The environment was a single stock outdoor HDRI (Venice sunset) shared by all identities, and
     `scene.environmentIntensity` was 0.52–0.6, so glass and metal reflected an unrelated sky.
  5. There was no contact occlusion at all: furniture and people had no grounding.
  6. Mobile was a hard-coded branch (`IS_MOBILE`): area lights, cove lights and the composer were
     switched off inline, with a manual "lift the hemisphere" hack, and the choice was never reported
     to the user.
  7. Only one quality tier existed, no device detection, no way to choose.
  8. Depth-of-field-quality `?quality=` was read from `location.search`, which the FreeMilk preview
     server strips on the plain-files route (`/` redirects to `/index.html`); README documented it.

Nothing was replaced wholesale: the existing architecture (one persistent room, one layout rebuild per
transition, the asset/scene contract in `README.md`, the Recast navigation in `src/characters.js`) is
preserved. The upgrade is additive and profile driven.

---

## 2. The shared system

| Module | Role |
| --- | --- |
| `src/quality.js` | The single table of rendering budgets (`low` / `medium` / `high`) and the capability probe that picks one. Pure JS, no three.js import, unit-tested. |
| `src/realism.js` | `RealismEngine`: renderer configuration, room-matched interior light probe (PMREM), post chain, contact occlusion, shadow quality, frame statistics, adaptive step-down. |
| `src/materials.js` | `createMaterials(profile)` + `MATERIAL_LIBRARY` + `worldTileMaterial()` (metre-correct tiling). |
| `src/textures.js` | `setTextureQualityScale`, `setTextureRoughnessMaps`, `roughnessFromCanvas`, `microNormalTexture`, `glassDirtTexture`, `brushedTexture`, texture registry. |
| `src/architecture.js` | Physically scaled light rig, world-tiled surfaces, profile-driven light budget, shadow quality. |
| `src/data.js` | Retuned per-identity light presets (physical values, no magic numbers). |
| `src/main.js` | Boot, profile bootstrap, engine wiring, HUD report, `?still=1` capture mode, adaptive quality, tests API. |
| `tests/selftest.html` | 20 pure-logic checks (profiles, detection, pixel-ratio budget, material library, texture pipeline). |

Nothing in the renderer, lighting or material code decides a budget on its own any more: it reads
`profile` (see `RealismEngine.profile`). If a feature is off, it is off in the profile table and the
HUD chip says so.

---

## 3. Quality profiles

| | LOW | MEDIUM | HIGH |
| --- | --- | --- | --- |
| Target | iPhone Safari, Android Chrome, WebView | desktop / strong tablet | desktop archviz |
| Pixel ratio cap | 1.0 (base 0.95) | 1.5 | 1.9 on desktop, **capped at 1.35 on a mobile GPU** |
| Shadow map | 1024² PCFSoft | 2048² PCFSoft | 4096² (2048² if the GPU cannot) |
| Shadow casters | 3 NPCs | 6 NPCs | 12 NPCs |
| Ambient occlusion | — | GTAO 10 samples | GTAO 16 samples |
| Bloom | — | 0.075 / radius 0.32 / threshold 2.2 | 0.055 / radius 0.28 / threshold 2.4 |
| Grade | — | contrast 1.035, saturation 1.03 | contrast 1.05, saturation 1.04 |
| SMAA | — | yes | yes |
| Interior IBL | 128² | 256² | 256² |
| Area lights | — | on | on |
| Cove fixtures | 2 | 2 | 4 (+2 floor bounce) |
| Glass refraction | — | — | vitrine panes only |
| Texture authoring scale | 0.5 | 0.8 | 1.0 |
| Anisotropy | 4 | 8 | 16 |
| NPC shadows | 13, 4 casters | 22, 10 casters | 30, 18 casters |

**Automatic detection** (`decideProfile` in `src/quality.js`): WebGL1 or a software rasteriser forces
LOW; any mobile GPU family (Apple / Adreno / Mali / PowerVR) or a coarse pointer selects LOW (the room
must stay usable in iPhone Safari); a desktop GPU with ≥ 8 cores and ≥ 8 GB selects HIGH; anything else
stays MEDIUM. **Manual override** always wins: `?quality=low|medium|high` (legacy `mobile` / `desktop` are
accepted) or the chip in the HUD, which steps LOW → MEDIUM → HIGH and is remembered in
`localStorage['aigemeria.quality']`. The chip shows the active profile, its feature list, why it was
chosen and whether it stepped down automatically.

**Adaptive fallback** steps the *whole* profile down one level if FPS holds below 24 for 2.5 s after the
intro, and says so in the HUD and a toast. It no longer silently disables SSAO.

---

## 4. Physically based lighting and exposure

* **Colour management:** `outputColorSpace = SRGBColorSpace`, `ACESFilmicToneMapping`; exposure is per
  identity and stated in `src/data.js`.
* **Lights (physical units, r163+ semantics):** one directional sun (`sunIntensity` 1.9–2.3) that aims
  along the identity's `sunDir` from 58 m out so the shadow frustum stays stable (±16.5 × ±12.5, near 4,
  far 92); a hemisphere sky/ground term; a deliberately tiny flat ambient (0.03) so the environment
  probe does the ambient work; two `RectAreaLight` window sources (nits); cove fixtures at 4.2 m (not
  tucked under the soffit — at 1 m below the baffles an inverse-square point light clipped them to white);
  and on HIGH two low floor-bounce fills.
* **Interior light probe (indirect approximation).** `RealismEngine.buildInteriorProbe` paints a six-face
  room box from the identity's own palette — dark floor and walls, an inset bright glazing *band* on the
  north and east walls with mullion bars, cove strips — and converts it with `PMREMGenerator`. The
  product is the room's own reflection, which is what a stock outdoor HDRI can never be. Cached per
  identity, disposed on teardown; the HDRI is still used for the sky beyond the glass (with a
  `RoomEnvironment` fallback).
* **Contact occlusion.** `buildLayoutContactShadows` measures each un-merged piece near the floor and
  places an instanced soft decal (one draw call, de-duplicated on a 1.1 m grid, max 150, 38 decals in
  `startup/all`). `updateNpcContactShadows` grounds every visible person, one instanced call.
* **Bloom** is only ever a controlled highlight pass: threshold ≥ 2.2, strength ≤ 0.08. Earlier values
  (threshold 0.88, strength 0.22) bloomed the whole window over the floor and were the "white band".
* **Glass:** clearcoat dielectric with IOR 1.52 and a dirt map on the clearcoat so reflections break up;
  vitrine panes use real `transmission` on HIGH only, documented below.

---

## 5. Material library (`MATERIAL_LIBRARY` in `src/materials.js`)

| Preset | Source | Maps | Notes |
| --- | --- | --- | --- |
| architectural glass | procedural | dirt (clearcoat roughness) | IOR 1.52; refraction only where the profile affords it |
| brushed aluminium | procedural brushed roughness | roughness, normal | streak roughness stands in for the anisotropy term r164 does not expose |
| stainless steel | procedural brushed roughness | roughness, normal | |
| natural wood | procedural albedo | albedo, normal, derived roughness | wood has a real roughness map now |
| concrete / marble / stone | procedural albedo | albedo, normal, derived roughness | |
| fabric | procedural weave | normal, roughness | |
| leather | procedural grain | normal, roughness | |
| ceramic | procedural glaze | micro normal | |
| painted surface | procedural micro-normal | micro normal | orange-peel at 1.4 cm |
| plastic | procedural micro-normal | micro normal | |
| carpet & flooring | procedural wool | albedo, normal, roughness | used by the rug builder |
| display screen | live canvas | emissive | `screenPanel()`: dark glass base + emissive map |

**Roughness maps are modulators, not absolutes.** three.js multiplies `roughnessMap.g × material.roughness`,
so the derived map is authored in 0.55–1.0 and the material keeps the physical roughness. Authoring the
absolute value squared the roughness and turned satin oak into a mirror (this caused the grazing-angle
white wash that took several iterations to identify).

**Tiling:** `worldTileMaterial(base, worldW, worldH, metresPerTile)` re-tiles the floor to 2.4 m, walls to
2.2 m, ceiling to 3.0 m. `Texture.clone()` shares the GPU source in r152+, so six tiled materials cost
**no extra VRAM** (the registry reports 117.5 MB total at HIGH and 97.4 MB at LOW).

---

## 6. Per-room completion status (all 34 layouts)

Every layout was rebuilt and switched to in the browser (LOW profile), with zero runtime errors
(`ONE_ROOM.errors`), on the mid-transition systems of `src/departments.js` and `src/characters.js`.

| Identity | Layouts | Status |
| --- | --- | --- |
| Startup Office (`startup`) | `all` + 10 departments | **Done** — 11/11, 0 errors |
| Technology R&D (`techlab`) | `all` + 6 groups | **Done** — 7/7, 0 errors |
| Psychology (`psychology`) | `all` + 4 areas | **Done** — 5/5, 0 errors |
| Business HQ (`hq`) | `all` + 10 divisions | **Done** — 11/11, 0 errors |

Per-layout numbers (draw calls / people / interactions, LOW): see `docs/PERFORMANCE.md` §3. Draw batches
stay at 41 (Startup All, 683 meshes merged) and 34 (HQ All, 264 meshes), i.e. unchanged from the
baseline merge budget.

**Verification gap that remains:** the visual "after" evidence covers Startup `all`, HQ `ceo`, Techlab `ai`
and Psychology `therapy` at the baseline camera, plus Startup `all` and `hq` `ceo` at HIGH. The other 30
layouts were verified by build + switch + error count + draw calls, not by screenshot.

---

## 7. Measurements (this device)

Full detail in `docs/PERFORMANCE.md`. Summary — iPhone (WebKit, FreeMilk in-app browser), 393 × 852:

| Profile | FPS | Frame avg | p50 | p95 | Pixel ratio |
| --- | --- | --- | --- | --- | --- |
| LOW | **58** | 17.8 ms | 17 | 33 | 1.0 |
| MEDIUM | **27** | 24.8 ms | 21 | 42 | 1.35 |
| HIGH | **19** | 36.0 ms | 34 | 65 | 1.35 (capped) |

Baseline measurements from the previous audit were 38–50 FPS at 0.95 pixel ratio and 17 FPS with
`?quality=desktop`, so LOW is in line with the old mobile tier and MEDIUM/HIGH are opt-in.

Load marks (ms from navigation): materials 720–942, architecture 749–997, environment 2088–2816,
characters 3328–5795, layout 4537–6529, ready 4544–6530.

---

## 8. Evidence

Preview (private, published by FreeMilk):

```
https://one-room-efek--preview.freemilk.app/index.html
```

Screenshot pairs at the **identical** camera (position `(2.2, 1.72, 7.4)`, look `(-1.0, 1.35, -6.0)`,
FOV 60) — baseline (old renderer) against after (HIGH):

| Room | Baseline (before) | After |
| --- | --- | --- |
| `startup` / `all` | `/scratchpad/screenshots/baseline-startup-all-entrance-view.jpg` | `/scratchpad/screenshots/after-startup-all-baseline-camera-high.jpg` |
| `hq` / `ceo` | `/scratchpad/screenshots/baseline-hq-ceo-entrance-view.jpg` | `/scratchpad/screenshots/after-hq-ceo-high-baseline-camera.jpg` |
| `techlab` / `ai` | `/scratchpad/screenshots/baseline-techlab-ai-entrance-view.jpg` | *(not captured after — gap)* |
| `psychology` / `therapy` | `/scratchpad/screenshots/baseline-psychology-therapy-entrance-view.jpg` | *(not captured after — gap)* |

Additional LOW-profile evidence (eye-level at `(0, 2.1, 7.6)` → `(0, 1.45, -6.5)`, FOV 62):
`/scratchpad/screenshots/after-startup-all-low-daylight-balance.jpg` and
`/scratchpad/screenshots/v13-pod-rugs-removed-from-overview.jpg`.

Selftest: `tests/selftest.html` — **20 / 20 checks passed** (profiles distinct, rank-ordered shadow maps,
AO off on LOW, bloom thresholds, mobile → LOW, strong desktop → HIGH, unknown desktop → MEDIUM, software
rasteriser → LOW, WebGL1 → LOW, manual override reported, legacy aliases, pixel-ratio budget, profile
descriptions, material library coverage, texture scale/toggle/tiling/cache).

> Screenshots are referenced by their scratchpad paths; the baseline set was captured before any edit on the
> `audit-live-acceptance` build, the after set after the changes on this branch.

---

## 9. Honest limitations (no Engine 5 parity claimed)

* **No ray-traced global illumination.** Indirect light is an image-based approximation: a room-shaped probe
  (one PMREM bake per identity) plus hemisphere/ambient and two bounce point lights. It cannot produce
  colour bleeding from a red chair onto a floor, nor correct indirect occlusion behind furniture (only GTAO's
  screen-space approximation, MEDIUM/HIGH).
* **No screen-space reflections and no planar floor reflector.** Reflections are environment-based only;
  a second scene pass for a planar reflector was judged too expensive against the mobile budget and is
  documented as a deliberate omission. This is why the dark floor still shows a broad window sheen at grazing
  incidence rather than a mirror image of the room.
* **Glass refraction is HIGH-only and partial.** `transmission` costs an extra opaque scene pass; it is
  enabled only for vitrine panes on HIGH, and the large architectural glazing uses clearcoat IBL glass.
* **Shadows are shadow-mapped, not ray traced.** PCFSoft with a 4096² (HIGH) / 2048² (MEDIUM) / 1024²
  (LOW) map and a fixed 33 × 25 m frustum; no contact-hardening and no translucent shadows. On HIGH the
  shadow-map edge is visible on a sunlit floor near the outer frustum.
* **No GPU timer.** Frame-time statistics come from `requestAnimationFrame` deltas, which on iOS include
  compositing and can under-report; `performance.memory` is unavailable in Safari, so heap is `null`.
* **Draw calls and triangles reported by `renderer.info` are from the last render call.** With the composer
  active that is the final full-screen pass (1 draw call, 2 triangles); the meaningful budget is the number
  of merged layout batches (41 for Startup All).
* **Textures remain procedural canvas maps, not authored PBR scans.** They are authored at 0.5× / 0.8× / 1×
  resolution per profile, but a real scanned normal/roughness set would read considerably better. Canvas
  authoring costs 0.7–0.9 s at boot; KTX2/Basis compression was not added because no local KTX2 loader is
  vendored and the project loads three.js from the CDN.
* **Contact occlusion is a decal, not a bake.** It is a soft grounded darkening under pieces, not true
  ambient occlusion.
* **Not verified on Android Chrome, desktop Chrome/Edge/Safari or an iPad.** All measurements above come
  from one iPhone in WebKit. Android and desktop were verified only by the capability probe logic in the
  selftest, not by running the app there.
* **`?quality=` / `?still=` do not survive the preview server's `/` → `/index.html` redirect.** Use the HUD
  chip, `ONE_ROOM.setQuality()`, or put the query on `/index.html?...` directly.
* **MEDIUM and HIGH do not hold 30 FPS on an iPhone.** They are desktop profiles; a phone selects LOW
  automatically and the chip tells the user when they force a higher one (MEDIUM 27 FPS, HIGH 19 FPS).

---

## 10. Dependencies, licences and provenance

| Asset | Source | Licence | Notes |
| --- | --- | --- | --- |
| three.js r164 (core + addons: `GTAOPass`, `UnrealBloomPass`, `OutputPass`, `SMAAPass`, `ShaderPass`, `RGBELoader`, `PMREMGenerator`, `RoomEnvironment`) | jsDelivr CDN | MIT | Loaded through the import map in `index.html`. No new dependency added; `GTAOPass` and `ShaderPass` are addons already inside the same version. **No `postprocessing` or `@react-three/drei` exists in this project** — it is plain three.js, so the audit found nothing to integrate there. |
| `assets/models/avatar.glb` | Ready Player Me sample (three.js examples) | Check Ready Player Me terms before commercial redistribution | unchanged |
| `assets/models/rig_source.glb` | three.js `Soldier.glb` (Mixamo) | Adobe Mixamo terms | unchanged, reference only |
| `assets/hdr/venice_sunset_1k.hdr` | three.js examples (Poly Haven, CC0) | CC0 | used for the sky/sky reflections only |
| Every texture, screen canvas, material and piece of furniture | this project | — | still generated at runtime by `src/textures.js`, `src/screens.js`, `src/furniture.js`, `src/props.js`. **No third-party GLB/model/asset collection was downloaded.** |

**Explicitly not added:** new libraries, asset packs, KTX2 textures, React Three Fiber or Drei (neither is
in the project, and replacing the existing architecture was not justified by the audit).

---

## 11. How to reproduce

1. `tests/selftest.html` — pure-logic checks (no WebGL).
2. Open the preview with `?still=1`: e.g. `index.html?still=1&identity=startup&dept=all&x=2.2&y=1.72&z=7.4&lx=-1&ly=1.35&lz=-6&fov=60`
   — deterministic framing for before/after, no gate, no HUD, character hidden by default (`character=1` shows it).
3. `ONE_ROOM.setQuality('low'|'medium'|'high')`, `ONE_ROOM.performance`, `ONE_ROOM.quality`,
   `ONE_ROOM.exposure` / `ONE_ROOM.recalibrate()` (opt-in measured exposure: renders the frame to a 64 px
   target and stops the exposure down so the 99th percentile luminance lands near 0.84; only ever applied on
   demand, never per frame).
4. Rollback: `git checkout audit-live-acceptance` (baseline commit `42fdc72`) or `git restore` on this branch.
