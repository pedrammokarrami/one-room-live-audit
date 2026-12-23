# MetaHuman cast assets

These are the MetaHuman-style PBR avatars of ONE ROOM.

## Mobile tier (main-room cast; KTX2 512 px textures, ~25 % triangles, 175 blendshapes)

- `mobile/business-female-01.glb` … `mobile/business-female-04.glb`
- `mobile/business-male-01.glb` … `mobile/business-male-06.glb`

These ten files are the live cast of the main ONE ROOM (every NPC and the
player): each keeps the 80-bone Bip01 skeleton and 175 face blendshapes, and
uses the existing Rocketbox FBX motion clips in `../rocketbox/anim/`.

## Web tier (single hero slice)

- `business-female-02.glb` plus its LODs (`business-female-02_lod1.glb`, `_lod2.glb`, `_lod3.glb`) used by `metahuman.html`

All files come from:

- **Microsoft Rocketbox Avatar Library** — https://github.com/microsoft/Microsoft-Rocketbox — Copyright (c) Microsoft, **MIT licence** (licence text in `LICENSE-ROCKETBOX.md`; dataset licence bundle in `LICENSES.md`), source commit `0943055db6ec570bcef9f2c8b41c9e5467c808f9`. Citation: Gonzalez-Franco et al., *The Rocketbox library and the utility of freely available rigged avatars*, Frontiers in Virtual Reality 2020, doi:10.3389/frvir.2020.561558.
- **GLB conversion** — `codepawl/rocketbox-avatars-glb` on Hugging Face — https://huggingface.co/datasets/codepawl/rocketbox-avatars-glb — MIT. The converter kept the Bip01 skeleton and the 175 face blendshapes, rebuilt the materials as PBR (colour + normal maps, hair/eyelashes alpha cutout), and produced WebP `objects` and KTX2 `mobile` tiers with meshopt compression. It is not made or endorsed by Microsoft.

Changes made by this project at runtime (the files themselves are unmodified):

- glasses material switched to alpha blending so the eyes show through the lenses (its map is the RGBA `f015_glasses_opacity_color` texture);
- roughness/environment response tuned for the room light rig;
- motion clips are the project's existing Rocketbox FBX files in `../rocketbox/anim/` (MIT), adapted to the GLB armature in `src/character/rocketbox.js` (the armature's root quaternion is kept for every clip; root Y translation is converted from centimetres);
- per-person face expressions/blinks are written to the cloned morph target influences by `src/character/face-rig.js`; the GLB files are not edited.

The `.glb` files are binary and were downloaded once with `download_file`; do not edit them by hand.

