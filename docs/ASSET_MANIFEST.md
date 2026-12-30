# Asset licence manifest — QA 02A / 02B

Source of truth in code: `src/qa/asset-manifest.js` (`ASSET_MANIFEST`, `validateAssetManifest`).
Run `node tools/check-assets.mjs` on a Node host to validate the records, compute real byte
sizes + SHA-256 hashes for every local file and write `assets/ASSET_MANIFEST.json`.
A record with an empty/unknown licence is rejected (proof in `ONE_ROOM.qa.proveMissingLicenceRejected()`
and in the script).

## Bundled assets

| Path pattern | Author / source | Licence | Raw redistribution | Attribution | Destination |
|---|---|---|---|---|---|
| `assets/metahuman/mobile/business-{male-01..06,female-01..04}.glb` | Microsoft Rocketbox → CodePawl PBR GLB conversion (`codepawl/rocketbox-avatars-glb`) | MIT | Yes | Microsoft Rocketbox (MIT); CodePawl conversion (MIT) | published |
| `assets/metahuman/business-female-02*.glb` (4 LODs) | same | MIT | Yes | same | published |
| `assets/rocketbox/anim/*.max.fbx` (32 files, stored gzip-compressed in place) | Microsoft Rocketbox (`microsoft/Microsoft-Rocketbox`) | MIT | Yes | Microsoft Rocketbox (MIT) | published (fallback path) |
| `assets/anim-pack/rocketbox-clips.v1.pack` (compact clip pack, gzip stream in the .pack file) | Microsoft Rocketbox (`microsoft/Microsoft-Rocketbox`) | MIT | Yes | Microsoft Rocketbox (MIT) | published (preferred clip source) |
| `assets/anim-pack/locomotion-clips.v1.pack` + `locomotion-clips.v1.manifest.json` (26 locomotion clips = 13 logical × M/F; 7 captured, 6 derived/combined; built from the glTF mirror pinned to `J-Ponzo/gltf-universal-animation-library@e24c23cf`) | Quaternius Universal Animation Library (standard free pack) / ONE ROOM Bip01 retarget + derived blends | CC0 | Yes | Quaternius Universal Animation Library (CC0 1.0), optional credit | published (merged on the GLB path; ticket ebfcba90) |
| `assets/hdr/venice_sunset_1k.hdr` | Poly Haven (via three.js examples) | CC0 | Yes | Optional credit: Poly Haven | published |
| `assets/models/furniture/product-desk.glb` (+ `product-desk.manifest.json`) | Ulan Cabanilla / Poly Haven (`metal_office_desk`, 1k glTF → gltfpack meshopt) | CC0 | Yes | Ulan Cabanilla / Poly Haven (CC0) | published — Product desk pilot (ticket da04aa75) |
| `assets/models/furniture/product-chair.glb` (+ `product-chair.manifest.json`) | James Ray Cock / Poly Haven (`dining_chair_02`, 1k glTF → gltfpack meshopt `-si 0.55`) | CC0 | Yes | James Ray Cock / Poly Haven (CC0) | published — Product task chair pilot (ticket f0e35a42) |
| `assets/models/furniture/product-monitor-stand.glb` (+ `product-monitor-stand.manifest.json`) | Rico Cilliers / Poly Haven (`katana_stand_01`, 1k glTF → gltfpack meshopt) | CC0 | Yes | Rico Cilliers / Poly Haven (CC0) | published — Product monitor stand pilot (ticket 5662894e) |
| `assets/models/avatar.glb` | Ready Player Me sample (via three.js examples) | Ready Player Me sample terms | Yes | Ready Player Me via three.js | published |
| `assets/models/rig_source.glb` | Mixamo / Adobe (via three.js examples) | Adobe Mixamo terms | **No** (reference only, not loaded) | Mixamo / Adobe terms | published (review flagged) — removed in Phase 1 to stay under the 100 MB site limit |

## Poly Haven CC0 texture sets verified against the official API metadata (02B)

| Poly Haven id | Real dimensions | Authors | Licence | Maps used | Destination / tile size |
|---|---|---|---|---|---|
| `herringbone_parquet` | 3400 × 3400 mm | Jenelle van Heerden (processing), Sergej Majboroda (photography) | CC0 | Diffuse (sRGB), nor_gl (linear), arm (linear: R AO, G roughness, B metalness) | Product floor, 3.4 m tile, loaded at runtime from `https://api.polyhaven.com/files/herringbone_parquet` |
| `american_walnut_veneer` | 1000 × 1000 mm | Jenelle van Heerden | CC0 | same channel mapping | Walnut desk, 1.0 m tile, runtime loader |
| `concrete_floor_01` | 2000 × 2000 mm | Rob Tuytel | CC0 | same channel mapping | Concrete floor, 2.0 m tile, runtime loader |

Textures are **not** bundled into the published package: `src/pbr.js` reads the 1k JPG URLs from
the official `files` response (`Diffuse`, `nor_gl`, `arm`) with a client header
`X-Petros-Client: one-room-armish-pbr/1.0`, downscales to the active profile budget
(512 px LOW, 1024 px MEDIUM/HIGH), uploads albedo as sRGB and normal/ARM as linear, and leaves the
procedural material untouched if the API, CORS or an image fails (recorded in `ONE_ROOM.pbr`).
No URL is guessed.
