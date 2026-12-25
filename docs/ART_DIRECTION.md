# ONE ROOM — Art Direction (Path B: Architectural Diorama / Editorial Film Set)

## Style sentence

A lit architectural model of a working company: matte tactile surfaces in warm ivory, oak, walnut, blackened steel and brass; limited colour with one accent per room; a strong low sun with long soft shadows; warm practical pools against cool shade; an editorial 42° camera and a quiet HUD.

This is deliberately **stylized**, not a failed photoreal attempt. Materials are satin-matte, geometry is clean primitive-built, and the colour script carries the identity.

## Palette

Global material palette (see `src/materials.js`):

| Role | Colour | Notes |
|---|---|---|
| Warm ivory / paper | `#f1ebdf`, `#e3d8c7`, `#d8d1c4` | plaster, paper, cream textiles |
| Oak | `#d2ac7e` / `#b3875a` / `#87613d` | floors and light timber |
| Walnut | `#7a5236` / `#593a26` / `#332015` | casework, feature walls |
| Brass / bronze | `#c39a56`, `#4a382a` | satin hardware, lamps, frames |
| Blackened steel / graphite | `#14161a`, `#272a30` | frames, monitors, hardware |
| Sage | `#8c9a86`, plaster sage `#a9b19e` | textile + wall accents |
| Teal | `#2f6668` | textile accent |
| Coral | `#b36550` | warm accent |
| Cobalt | `#2f4f86` | cool accent |

Studio glass palette: cool dusty-blue sky `#7f9fbd`–`#6f92b5` into a warm horizon `#ffd8ae`, matte silhouette skyline, no window-grid texture.

## Six rooms — accent, mood and light

| Room | Accent | Material story | Light temperature |
|---|---|---|---|
| CEO & Strategy | brass / amber `#f2c987` | dark walnut, travertine, oxblood leather, cream wool | 2700–3000 K warm, deep pool on the desk |
| AI & Software R&D | cyan `#52dfd1` | concrete, graphite, brushed aluminium, glass | 4000 K neutral LED + cool fill |
| Product & Design | cobalt `#79aaff` | light oak, matte white, felt, cork | 3500 K + north daylight |
| Marketing & Growth | coral `#ff839d` | walnut, coral, blackened steel, cream | 3200 K soft studio light |
| Finance | brass `#e7bf6a` | dark walnut, brass, stone, olive leather | 3000 K precise linear + cove |
| Customer Success | teal `#66d6b1` | light oak, teal felt, linen, plants | 3000 K warm + daylight |

Each room keeps its own accent from `src/startup/data.js`; the HUD accent follows the active room.

## Lighting rules

- One directional sun, low enough for long readable shadows: Startup World uses `sunPos [14, 9.5, -23]`, `sunIntensity 2.7`, `sunColor #ffe0bd`.
- Hemisphere + ambient kept small (`0.32` / `0.022`): contrast comes from direction, not flat fill.
- Glazing area lights on MEDIUM/HIGH; on LOW the interior fill budget stands in for them.
- Warm practical coves at 4.2 m and warm floor-bounce spots pointing up; no low point lights near the floor (the cause of the earlier white floor hotspot).
- Exposure authored per identity (`0.90–0.94`) and only ever stopped down by the highlight guard (`guardExposure`, target p99 0.88).
- Sky: simple graphic gradient, sun disc and thin haze; cloud amount ≤ 0.2; skyline is flat matte blocks.
- Post chain: `RenderPass → GTAO (med/high) → Bloom (med/high) → OutputPass → Grade → SMAA`. The grade is display-referred, with contrast, saturation, lift, split toning (cool shade / warm light), vignette and 24 fps grain, all profile-driven in `src/quality.js`.

## Material rules

- Satin-matte, never mirror: floors roughness 0.78–0.88, timber 0.58–0.72, plaster 0.9–0.95, metals 0.2–0.66, clearcoat ≤ 0.55.
- Low environment response: `envMapIntensity` 0.28–0.55 on large surfaces, 0.65–1.15 on metals and glass.
- No tint or `minRoughness` override on PBR floor scans (`PBR_TARGETS` in `src/pbr.js`); floor detail comes from the map itself.
- Textiles share one palette (above), roughness 0.95, leather 0.55–0.66.

## Camera and framing

- Default lens 42° (38–46° reference range); dialogue 36°.
- Default overview camera is a three-quarter shoulder view (`yaw 0.55`, `pitch 0.24`, `dist 5.6`), aiming slightly ahead of the visitor — never a centred back view.
- Startup World room focus (`focusStartupRoom`) frames the room from its corridor doorway, 1.72 m eye height, aimed at the room's focal centre.
- Startup World pods are placed at their real room centres from `src/startup/building.js` (`roomCenter`), matching the QA room views.
- Mobile HUD: chapter card sits below the identity nav, the HQ pill sits above it on the right; no overlap at 393×852.

## Set dressing and animation tone

- Fewer, chosen objects: every prop has a use; each room has one focal wall and one accent colour.
- Motion is calm and weighted: relaxed idle breathing, slower turns, no exaggerated random gestures.
- Characters are lit with a warm key and soft fill; outfits stay within the palette.

## Do / Don't

**Do**
- Keep all six rooms inside the palette table above.
- Use light and shadow to separate the focal zone from the background.
- Keep screen and board emissives bright enough to read, dim enough not to bloom the room.
- Keep UI glass, editorial serif titles, small sans body, one accent per room.

**Don't**
- Don't add random clutter to fill floor space.
- Don't raise global exposure to brighten people; add local fill/rim or adjust materials.
- Don't add bloom to compensate for a dark room; fix light and grade first.
- Don't tint or clamp the floor to kill highlights; choose roughness / IBL.
- Don't change API/Blueprint logic for a visual shortcut.
