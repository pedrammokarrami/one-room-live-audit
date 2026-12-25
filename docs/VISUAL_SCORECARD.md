# ONE ROOM — Visual Scorecard (Path B, honest status)

User baseline scores: graphics 3, character animation 2, room decoration 2, materials 2, lighting 3, art direction 1 (out of 10).

This pass implements **Path B — Architectural Diorama / Editorial Film Set** only. It is not a 10/10 claim; independent review decides the score.

## What changed in this pass

| Area | Change | Files |
|---|---|---|
| Render / grade | Grade pass moved after `OutputPass` (no pre-ACES clamp); upgraded to display-referred editorial grade with split toning, vignette, 24 fps grain | `src/realism.js` |
| LOW profile v2 | LOW now enables film grade, SMAA, roughness maps, texture scale 0.75, anisotropy 8, 3 coves + 1 bounce, 6 shadow casters | `src/quality.js` |
| Materials | Matte tactile palette across floors, timbers, plaster, metals, coatings, textiles, plants; removed PBR floor tint and roughness floor; floor envMapIntensity reduced | `src/materials.js`, `src/pbr.js` |
| Lighting / sky | Stronger lower sun, calmer fill/IBL, warm practicals, lower fog and cloud amount; skyline simplified to matte silhouettes (removed window-grid texture, crowns, spires, beacons) | `src/startup/data.js`, `src/data.js`, `src/architecture.js` |
| Room layout | Startup World overview pods now sit at their real room centres from the building plan, matching `QA_ROOM_VIEWS` and focus camera | `src/departments.js` |
| Camera | Three-quarter default camera and look-ahead target; 42° lens everywhere; Startup World room focus frames each room from its corridor doorway at 1.72 m | `src/main.js` |
| HUD | Mobile chapter card and HQ pill moved to non-overlapping positions below the identity nav | `styles.css`, `startup.css` |
| Art bible | Written style, palette, per-room accent/mood/light, camera, material and do/don't rules | `docs/ART_DIRECTION.md` |
| Room architecture | Open-front editorial film-set shell for Startup World: dropped ceilings (north 4.8 m, south 3.7 m, corridor open to full height as a clerestory), full-height room dividers at building-plan boundaries with wall colliders, 2.45 m open fronts with fascia bands, brass shadow line, room name plates, and linear LED strips; Startup World overview camera re-framed along the corridor so room fronts and signs stay in view | `src/startup/interior.js`, `src/departments.js`, `src/main.js` |
| Exposure on profile change | Re-run the highlight exposure guard after every profile change / adaptive step-down, fixing the floor blow-out that returned when quality dropped | `src/main.js` |
| HUD direction | Title card reveals on entry/room change then fades after ~6 s; compact mobile identity nav; room focus updates the title card to the focused room | `src/ui.js`, `src/main.js`, `styles.css` |

## Evidence status

- Preview build validated with `publish_preview` (server app Docker build passed, private preview updated).
- Runtime smoke check on the preview at 393×852:
  - `ONE_ROOM.state.ready === true`, `ONE_ROOM.errors === []` before and after room focus and profile switch.
  - HIGH pass chain: `RenderPass → GTAOPass → UnrealBloomPass → OutputPass → ShaderPass → SMAAPass`, features `grade:true`, `smaa:true`, `textureScale:1`, `coveLights:4`.
  - LOW pass chain: `RenderPass → OutputPass → ShaderPass → SMAAPass`, features `grade:true`, `smaa:true`, `textureScale:0.75`, `roughnessMaps` enabled, `coveLights:3`, `anisotropy:8`.
  - `focusStartupRoom('product')` returned true on Startup World; room-focus orbit resolved to doorway framing (`dist 4.17`, `pitch 0.13`, `yaw 0.257`), `camera.fov 50` on the portrait viewport, then `focusStartupRoom('all')` returned to the default three-quarter orbit (`yaw 0.55`, `pitch 0.24`, `dist 5.6`).
- A first product-room screenshot was captured before widening the doorway camera; it showed the tighter framing and HUD crowding, which led to the final camera/HUD adjustments above.
- After the film-set shell pass: preview runtime check returned `errors: []`, no navigation warnings, `focusStartupRoom('product')` true with doorway orbit (`dist 4.17`, `pitch 0.13`, `yaw 0.257`), `camera.fov 50` on the portrait viewport, and the title card revealed as "Product & Design Studio".
- Overview and focused-room screenshots during this pass showed the floor exposure was fixed after re-running `guardExposure()` on profile changes; architecture presence was verified visually but a full before/after matrix across LOW/MEDIUM/HIGH and all six rooms is still pending.
- Qualitative visual scoring (room-by-room before/after screenshots, LOW/HIGH, mobile/desktop) has **not** been re-measured by an independent reviewer in this pass; no PASS is claimed for any 10/10 criterion.

## Remaining gaps to a styled 10/10

1. **Room interiors are open-front sets, not fully enclosed corridors with hinged doors**: dropped ceilings, room dividers, fascias, signage and LEDs exist, but there are no corridor-side walls/doors or reception furniture yet.
2. **Decoration density/hero props** are still the existing kit; per-room set-dressing kits and curated prop stories are not added.
3. **Character animation** (Path B scope) is not upgraded in this pass: Rocketbox clips, procedural typing, no hand IK/foot-lock; remains the weakest dimension.
4. **PBR assets** remain runtime Poly Haven + Canvas; no local 16-set library.
5. **Screenshots / FPS matrix** on device in LOW/MEDIUM/HIGH are not captured in this pass.
6. **Cinematic shots / transitions** are limited to default + room focus framing; no shot director or DOF.
