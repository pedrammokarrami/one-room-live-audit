# Performance measurements — quality profiles

## 0A. Phase 1 findings (27 Dec 2026, live preview, iPhone LOW)

**Where the 419 draw calls go.** `ONE_ROOM.performance` now reports the frame
split by pass (`passDrawCalls`) and the shadow-map share (`shadowDrawCalls`):

| Bucket | Draw calls | Triangles |
| --- | --- | --- |
| Shadow map (inside RenderPass) | 106 | 148,768 |
| Scene (RenderPass minus shadow) | 300 | 208,868 |
| OutputPass + Grade ShaderPass | 2 | 2 |
| SMAAPass | 3 | 3 |
| Overlay (shafts/dust, after realism.render) | 8 | — |
| **Frame total** | **419** | **357,657** |

So the shadow pass is a quarter of the draw calls and 42 % of the triangles;
the scene itself is 300 calls for 15 people and 42 merged static batches.

**Where the 28 s boot went.** Resource timing on the same preview showed
**67.5 MB transferred**, dominated by the 34 Rocketbox animation FBX files
(2–6 MB each; e.g. `m_sit_chair_idle_neutral_01.max.fbx` 5.9 MB). The static
server sent them uncompressed. `tools/serve.mjs` now gzips compressible static
files (cached per mtime) and sends `Content-Encoding: gzip` + `Vary`.

| Boot (script start → ready) | Before | After gzip |
| --- | --- | --- |
| Transfer | 67.5 MB | **15.5 MB** |
| `characters` | 28.3 s | **14.8 s** |
| `ready` | 28.7 s | **15.1 s** |
| Navigation → script start (`t0`) | 4.1 s | 2.6 s |
| Total (navigation → ready) | ~32.8 s | **~17.7 s** |

The remaining 14.8 s is still the FBX download + parse of 34 clips. The next
step is to bake the clips into one compact binary/GLB (glTF-Transform or a
build script) instead of 34 FBX files.

**Follow-up (same pass).** Clip loading now fetches 8 files at a time and
caches the adapted keyframe tracks in IndexedDB (`oneRoomAssets` → `clips`)
after the first successful load. Measured on the same preview:

| Boot (script start → ready) | First visit | Repeat visit (IDB cache) |
| --- | --- | --- |
| Transfer | 15.9 MB | **3.6 MB** |
| `characters` | 12.7 s | **5.6 s** |
| `ready` | 13.1 s | **6.0 s** |
| Total incl. navigation (`t0` 3.6–3.9 s) | ~17 s | **~9.6 s** |

Any IndexedDB failure falls back to the network path; the cache record is
versioned (`clips-v1:glb:mobile`).

**Compact clip pack (ticket ec823052).** The GLB cast now boots from one
gzipped clip pack (`assets/anim-pack/rocketbox-clips.v1.pack`, built by
`tools/build-clip-pack.mjs` in the `Animation clip pack` workflow) instead of
downloading and parsing the 32 Rocketbox animation FBX files (83.3 MB
committed). The pack is 19.19 MiB (20.12 MB) decoded, **7.19 MiB (7.54 MB)
gzipped** — the first-boot clip transfer is 7.54 MB (under the 10 MB target),
measured as the resource timing entry of the pack request. The loader decodes it with
`DecompressionStream('gzip')`, rebuilds the 34 `AnimationClip`s (same names,
durations, track types and `Bip01.position` root motion as the FBX path),
writes the adapted tracks to IndexedDB under the bumped key
`clips-v2:glb:mobile` (v1 records are refreshed; the FBX fallback path keeps
`clips-v1:fbx:fbx`), and falls back to the FBX path unchanged when the pack is
missing or fails validation (`cast.clipSource` reports `pack`, `cache` or
`fbx`; `cast.clipPackError` holds the reason for a fallback). The FBX sources
stay in the repository as that fallback, stored gzip-compressed in place inside
their `*.max.fbx` files (83.3 MB → about 15.5 MB; the publish host rejects
`.gz` files, so the loader sniffs the gzip magic; `tools/compress-anim-fbx.mjs`
and `.github/workflows/compress-anim.yml` do the conversion and verify the round
trip byte for byte), which brings the published site from 105.2 MB (over the
100 MB limit with the pack added) back well under the limit.

**Self-hosted engine (same pass).** three.js r164.1 and every `three/addons`
module the room imports now load from `vendor/three/` (minified core,
`three.module.min.js`) through the import map, so the room no longer needs a
CDN for the renderer. The published site is at the 100 MB preview limit
(99.1 MB committed): the unused reference rig `assets/models/rig_source.glb`
(2.16 MB) was removed to make room. Still on CDN: Rapier, Recast and the
Basis transcoder (their WASM payloads would push the site over the limit
until the animation FBX payload (about 60 MB of the assets) is compacted).

**CI sharding.** The e2e suite (about 135 minutes in one job) now runs as two
Playwright shards (`--shard=1/2` and `--shard=2/2`) in parallel matrix jobs;
the NavMesh pipeline step runs on shard 1 and each shard uploads its own
`playwright-results-<n>` artifact. Measured on commit `0f5a0b9`: shard 1
39m 33s, shard 2 53m 45s (wall time about 54 minutes, both green).

**Phase 1 status.**
- Done: per-pass draw-call report, gzip static serving, IndexedDB clip cache,
  self-hosted three.js + addons, CI sharding, first `main.js` extractions
  (`app/util.js`, `qa/room-views.js`, `qa/motion-scenarios.js`, `app/labels.js`,
  `app/people.js` — people panel, portraits and skill helpers,
  `app/dialogue-camera.js` — dialogue camera clearance).
- Visual baseline: the frame-matrix test writes
  `12-frame-matrix-baseline.json` (viewport, profile, UI item list, noon
  meanRgb/white fraction) next to its six screenshots in the Playwright
  artifact.
- Blocked on the 100 MB publish limit: self-hosting Rapier/Recast/Basis WASM
  until the animation FBX payload (~60 MB) is compacted.
- Pending: splitting the dialogue/camera/tour blocks out of `main.js`
  (needs the global-state refactor), visual-regression baselines, and a clip
  compaction pipeline (FBX → compact pack) for the boot budget.

**Texture memory (LOW, live).** `ONE_ROOM.qa.textureReport(14)` lists the
largest maps: every one of the top entries is a **768 × 768 CanvasTexture**
(3.02 MB each, albedo + normal pairs; 576 × 768 = 2.26 MB next). 125 textures
total 136.2 MB, i.e. the procedural material library — not the GLB cast — is
the memory budget. Halving LOW's `texture.scale` (0.75 → 0.5, 512 px) would
remove roughly 55 % of that, but it changes the look, so it needs a visual
before/after decision (Phase 2), not a silent change.

## 0. Petros QA 01C instrumentation (this pass)

Pass counting now spans the whole frame rather than the last render call:
`renderer.info.autoReset` is off and `RealismEngine.render()` resets `info` at the
start of each frame, renders the composer (or the single pass), and records
`lastFrame = { passes, passNames, drawCalls, triangles }`. `ONE_ROOM.performance`
reports `renderPasses`, `passNames`, `lastFramePasses`, `drawCalls`, `triangles`,
`textures` and `textureMB` (textures are de-duplicated by uuid so tiled/cloned
materials do not double-count). `ONE_ROOM.qa.startBenchmark({ warmup, duration })`
measures a fixed run after warm-up (default 30 s + 120 s) and stores avg FPS,
avg/p50/p95/max frame time, average triangles/draw calls, pass count, texture MB,
profile id, device info and `profileStable` in `ONE_ROOM.qa.benchmark()`.
Numbers for the three physical-device rows remain to be recorded on the target
devices (see `docs/QA_REPORT_36_TASKS.md`, row 12A); no unmeasured figure is
written here.

## 1. Method

* Device: iPhone, Safari/WebKit inside the FreeMilk in-app browser.
* Viewport: 393 × 852 CSS px (phone). Safari reports `devicePixelRatio = 2`; the profile caps the render
  pixel ratio (LOW 1.0, MEDIUM/HIGH 1.35 on a mobile GPU).
* Layout: `startup` / `all` (683 static meshes → 41 merged batches, 13 people, 22 interactions, 28
  colliders, 38 contact decals).
* Camera held in orbit at `(0, 2.1, 7.6)` (the same position for all three profiles) with the room
  rendered continuously; no transition running.
* Sample: `ONE_ROOM.performance` after 3 s at each profile, which reads a 180-frame ring buffer:
  `fps` (EMA), `frameTimeMs` (`avg`, `p50`, `p95`, `max`), `drawCalls` and `triangles` from
  `renderer.info` of the last render call, texture count and estimated texture memory from the scene.
* Load marks: `ONE_ROOM.timing` — `performance.now()` deltas from navigation for `materials`,
  `architecture`, `environment`, `characters`, `layout` and `ready`.

## 2. Results — three quality profiles

| Profile | FPS | Frame avg | p50 | p95 | Max | Pixel ratio | Shadow map | AO | Bloom | Textures | Texture MB |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **LOW** | **58** | 17.8 ms | 17 | 33 | 52 | 1.0 | 1024² PCFSoft | — | — | 112 | 117.5 |
| **MEDIUM** | **27** | 24.8 ms | 21 | 42 | 100 | 1.35 | 2048² PCFSoft | GTAO | 0.075 | 112 | 117.5 |
| **HIGH** | **19** | 36.0 ms | 34 | 65 | 100 | 1.35 (mobile cap) | 4096² PCFSoft | GTAO 16 | 0.055 | 112 | 117.5 |

Notes:

* **LOW holds 60 FPS** (58 measured, frame p50 17 ms = 60 Hz) on this iPhone.
* **MEDIUM and HIGH do not reach 30 FPS on an iPhone** — they are desktop profiles; a phone selects LOW
  automatically (see `decideProfile`). The HUD chip states the active profile and its features, so the
  user always knows what is rendering.
* The mobile-GPU cap (1.35 rather than HIGH's 1.9) was the largest single cost saving: it removes ~50 % of
  the rendered pixels. Without it, HIGH measured **12 FPS** on this phone at 1.9 pixel ratio.
* `drawCalls` reports the *final* render call; with the composer active that is the last full-screen pass
  (MEDIUM/HIGH show 1), so it is not a scene-draw metric. On LOW (direct render) it reports the real
  scene draw calls: **6** (architecture shell 1, city 1, overlay, merged layout batches, contact occlusion,
  people), with the layout's merged batches remaining ≤ 41 per layout as in the baseline.
* `triangles` is affected by the same caveat (12 = the last pass); the mesh budget is the merged batch
  count, unchanged from the baseline (683 → 41 batches for Startup All, 264 → 34 for HQ All).
* Texture memory is identical for all three profiles (117.5 MB, 112 textures) because re-tiling shares the
  GPU texture source (`Texture.clone()` shares `source` in three r152+) and LOW halves the *authored*
  resolution rather than sampling a larger map.

## 3. Per-room measurements (LOW profile, all 34 layouts)

Draw calls / people / interactions after switching to each layout. Every switch reported **zero runtime
errors** (`ONE_ROOM.errors`).

### Startup Office (11 layouts)

| Layout | Draw calls | People | Interactions |
| --- | --- | --- | --- |
| `all` | 6 | 13 | 22 |
| `strategy` | 6 | 4 | 4 |
| `product` | 6 | 6 | 9 |
| `lab` | 6 | 5 | 4 |
| `marketing` | 6 | 5 | 4 |
| `sales` | 6 | 5 | 5 |
| `support` | 6 | 6 | 8 |
| `finance` | 6 | 5 | 6 |
| `hr` | 6 | 4 | 4 |
| `meeting` | 6 | 4 | 1 |
| `ceo` | 6 | 4 | 3 |

### Technology R&D Lab (7 layouts)

| Layout | Draw calls | People | Interactions |
| --- | --- | --- | --- |
| `all` | 6 | 9 | 13 |
| `ai` | 1 | 5 | 4 |
| `prototype` | 1 | 6 | 9 |
| `data` | 1 | 5 | 6 |
| `demo` | 1 | 4 | 1 |
| `human` | 6 | 4 | 4 |
| `venture` | 6 | 4 | 4 |

### Psychology & Consulting (5 layouts)

| Layout | Draw calls | People | Interactions |
| --- | --- | --- | --- |
| `all` | 1 | 7 | 8 |
| `lounge` | 1 | 4 | 4 |
| `therapy` | 1 | 4 | 4 |
| `assessment` | 1 | 6 | 9 |
| `group` | 1 | 4 | 1 |

### Business HQ (11 layouts)

| Layout | Draw calls | People | Interactions |
| --- | --- | --- | --- |
| `all` | 6 | 13 | 22 |
| `strategy` | 1 | 4 | 4 |
| `finance` | 1 | 5 | 6 |
| `ops` | 1 | 6 | 9 |
| `sales` | 1 | 5 | 5 |
| `marketing` | 1 | 5 | 4 |
| `people` | 6 | 4 | 4 |
| `support` | 6 | 6 | 8 |
| `board` | 6 | 4 | 1 |
| `ceo` | 6 | 4 | 3 |
| `ventures` | 6 | 5 | 4 |

(The "1" draw calls are the composer's final pass, not the scene; the "6" rows were measured before the
composer was built for that switch. The scene budget is the ≤ 41 merged batches per layout either way.)

## 4. Load time

Measured marks (`ONE_ROOM.timing.marks`, milliseconds from navigation):

| Stage | Range measured |
| --- | --- |
| `materials` (texture authoring + material library) | 720 – 942 ms |
| `architecture` (persistent shell + light rig) | 749 – 997 ms |
| `environment` (HDRI load + PMREM) | 2088 – 2816 ms |
| `characters` (avatar GLB + procedural clips) | 3328 – 5795 ms |
| `layout` (first layout + contact occlusion + merge) | 4537 – 6529 ms |
| `ready` | 4544 – 6530 ms |

The largest cost is the avatar GLB and its procedural animation clips (pre-existing); the added realism work
(texture authoring with roughness maps, the interior probe bake, contact occlusion) sits inside the
`materials`, `architecture` and `environment` marks and added roughly 0.4–0.7 s to boot on this phone.

## 5. Long-session stability

* 34 layout switches in one session with no runtime errors and no memory-growth failure; per-layout
  geometry, contact-occlusion decals, people contact shadows, interior probe textures and stale
  material caches are disposed on every teardown (`removeActiveLayout`, `clearLayoutContactShadows`,
  `disposeNpcContactShadows`, `disposeComposer`, `RealismEngine.dispose`).
* The interior probe cache is bounded to one PMREM texture per identity (4 maximum).
* The tiled-material cache (`worldTileMaterial`) is bounded by (material × tile count), 6 here.

## 6. Baseline comparison

| | Baseline (before) | After |
| --- | --- | --- |
| Mobile tier | hard-coded branch, 0.95 pixel ratio, no area/cove lights, no AO | LOW profile: 1.0 pixel ratio, 2 cove fixtures, contact occlusion, interior IBL, 58 FPS |
| Desktop tier | `?quality=desktop` → SSAO + SMAA + 1.55 pixel ratio, 17 FPS on this phone | MEDIUM: GTAO, bloom 0.075, SMAA, 1.35 pixel ratio, 27 FPS; HIGH: GTAO 16 samples, 4096² shadows, refraction on vitrines, 19 FPS on this phone |
| Reported profile | none (silently switched off) | HUD chip + `ONE_ROOM.quality` + `ONE_ROOM.performance` |
| Draw batches | 41 per layout | 41 per layout (unchanged) |
