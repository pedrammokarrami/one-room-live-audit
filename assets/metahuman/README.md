# Hero assets — MetaHuman NPC slice

`business-female-02.glb` and its LODs (`business-female-02_lod1.glb`, `_lod2.glb`, `_lod3.glb`) come from:

- **Microsoft Rocketbox Avatar Library** — https://github.com/microsoft/Microsoft-Rocketbox — Copyright (c) Microsoft, **MIT licence** (licence text in `LICENSE-ROCKETBOX.md`), source commit `0943055db6ec570bcef9f2c8b41c9e5467c808f9`. Citation: Gonzalez-Franco et al., *The Rocketbox library and the utility of freely available rigged avatars*, Frontiers in Virtual Reality 2020, doi:10.3389/frvir.2020.561558.
- **GLB conversion** — `codepawl/rocketbox-avatars-glb` on Hugging Face — https://huggingface.co/datasets/codepawl/rocketbox-avatars-glb — MIT. The converter kept the Bip01 skeleton and face blendshapes, rebuilt the materials as PBR (colour + normal maps, hair/eyelashes alpha cutout), and produced WebP (hero) and KTX2/Basis (LOD) tiers with meshopt compression. It is not made or endorsed by Microsoft.

Changes made by this project at runtime (the files themselves are unmodified):

- glasses material switched to alpha blending so the eyes show through the lenses (its map is the RGBA `f015_glasses_opacity_color` texture);
- roughness/environment response tuned for the studio light rig;
- hero motion clips are the project's existing Rocketbox FBX files in `../rocketbox/anim/` (MIT), adapted in `src/metahuman/hero.js` to the GLB armature (the armature's root quaternion is kept for every clip; root Y translation is converted from centimetres).

The `.glb` files are binary and were downloaded once with `download_file`; do not edit them by hand.
