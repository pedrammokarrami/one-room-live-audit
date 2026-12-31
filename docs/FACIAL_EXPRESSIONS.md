# Facial expression and micro-animation system (ticket a0ea733b)

The cast's 175 Rocketbox blendshapes (15 visemes `AA_VI_00..14`, ARKit `AK_01..52`, FACS `AU_*`, `SR_*`, `HB_*`) are driven by `FaceRig` in `src/character/face-rig.js`, with the preset library in `src/metahuman/face.js`.

## Emotion presets (13)

`EMOTION_PRESETS` = `happiness`, `sadness`, `anger`, `fear`, `surprise`, `confusion`, `disgust`, `pain`, `stress`, `fatigue`, `smiling`, `laughing`, `crying` (the legacy `friendly`, `happy`, `excited`, `curious`, `thinking`, `concerned`, `serious`, `sad`, `listening`, `neutral` presets remain for the base/activity expression and the MetaHuman slice).

Every preset is an ARKit + FACS action-unit map (smile/cheek/squint, inner-brow + frown + lip depressor, brow-down + nose sneer + lip press, eye-wide + lip stretch + jaw drop, asymmetric brows + pucker for confusion, eye squeeze + chin raiser for pain, lid droop + lips part for fatigue, wide smile + cheek raise + jaw drop for laughing, brow inner-up + frown + eye squeeze for crying). Silent jaw opening uses `AU_26_JawDrop`; `AK_25_JawOpen` is reserved for speech so a silent listener's mouth never moves.

## Layers and blending

`FaceRig` composes the face as additive layers over the base/activity expression:

1. **Base / activity** — the person's authored resting expression (`personalityExpression`) and the live behaviour (listening, thinking, talking); scaled down while speaking so visemes read cleanly.
2. **Context emotions** — derived each step from the state, without storing anything:
   - smart-object interactions: hug → happiness; handshake/wave → smiling; phone/pickup → light stress; wall lean → fatigue;
   - dialogue/listening/talking → friendly smiling layer; seated/focused work → base thinking/serious;
   - `brain.needs`: low energy → fatigue, high stress → stress; authored `stress`/`energy` traits add a small baseline.
3. **Explicit layers** — `face.setEmotion(name, weight, { duration, id })`, `face.clearEmotion(id)`, runtime `setEmotion(ch, name, weight, opts)` / `ONE_ROOM.setExpression(ch, name, weight, opts)`. Layers fade in quickly (9/s), fade out slowly (3.6/s) and expire after `duration`; they blend additively with clamping, so an emotion layer, a timed viseme and micro-movements can be active together.
4. **Micro-expressions** — brief involuntary flashes (`smiling`, `sadness`, `surprise`, `fear`, `disgust`, `anger`) every ~4.6–8 s per character (deterministic seed), 0.28–0.52 s with a smooth envelope, or `face.triggerMicro(name, opts)`.
5. **Micro-movements** — continuous small eyebrow (`AU_01`, `AU_02_L/R`), jaw (`AU_26_JawDrop`) and lip (`AU_24_LipPressor`, `AU_23_LipTightener`) motion, deterministic per character (`microMotion` readout).
6. **Blinking** — automatic every 2.3–4.9 s (shorter under stress), 0.18 s blink curve, occasional double blink; cadence is logged (`face.blinkMetrics()`: count, mean interval, rate/min, last at/duration). The mean interval is taken over separate blinks (gaps ≥ 1 s); the short gap of an authored double blink is reported in `doubles` and kept out of the cadence mean and rate, so a short sample that contains a double blink does not read as a 4 blinks/second rate.
7. **Saccadic gaze** — visible runtime targets (`ch.gazeTarget` from `_selectAttention`: visitor, partner, peer, screen, keyboard, front) are acquired with a fast saccade (28/s eye response + small acquisition offset) and held with fixational saccades every 0.35–1.5 s; without a target the eyes keep a small deterministic drift and saccades. `face.gaze` exposes source (`target`/`drift`), target yaw/pitch, saccade offset, error (rad) and `reached` (< 0.16 rad).
8. **Viseme lip-sync** — while `ch.talking` is true and a timed `speechTimeline` exists (`attachSpeechTimeline`), the active segment's viseme morph is driven at 0.68 with jaw opening by vowel (bilabials closed at 0.025) for the elapsed utterance time; the synthetic cycle is only the fallback for clip-driven Talk/Present. When not talking, foreground visemes decay and `AK_25_JawOpen` is clamped ≤ 0.012.

`FaceRig.summary()` (also in `snapshot.chars[].face` and `ONE_ROOM.faceReport()`) exposes base, expression, preset, active morph count, speaking/viseme, emotion layer map, current micro-expression, micro-motion peaks, gaze state, blink metrics.

## Character Lab

`character-lab.html` now has a **Facial expressions & micro-animation** section listing the 13 presets with shape/mapped-morph counts, peak influence and active morphs, a Show button per preset (`CHARACTER_LAB.showExpression(name)` / `clearExpression()`), and API access (`expressions()`, `expressionTest()`, `face()`). The lab drives the live `FaceRig` on the selected model (morphs visibly change) and runs six automated checks at boot, reported as audit row `RIG-18` and `CHARACTER_LAB.expressionTest()`:

- `FACE-01` Emotion presets resolve — all 13 presets map to real model morphs and reach peak influence ≥ 0.12.
- `FACE-02` Automatic blink cadence — 2–14 blinks in 16 s, mean interval 1.2–9 s, blink duration 0.08–0.35 s.
- `FACE-03` Saccadic gaze reaches target — yaw ±0.55 / pitch ±0.16 targets drive the matching eye-look morphs and `reached` with error ≤ 0.16 rad.
- `FACE-04` Micro-expressions and micro-movements — auto flash fires, brow/jaw/lip micro-motion peaks nonzero and bounded.
- `FACE-05` Viseme lip-sync and silent mouth — 5 timed visemes match the utterance, jaw opens; after speech the silent-mouth keys (> 0.02) are empty.
- `FACE-06` Additive emotions over dialogue and movement — viseme + smile active together during a timed utterance, temporary emotion layer expires cleanly.

`tests/e2e/facial-room.spec.js` verifies the same system inside the real room: `faceReport()` for every character, additive happiness over the base expression with duration expiry, gaze acquisition on a seated worker's real screen (target/source/reached, head/shoulder clamps), viseme + explicit smiling together during an utterance, and a silent mouth afterwards.

## Limits

- Expressions are blendshape action-unit maps, not a neural face model; speech lip-sync follows a text-derived viseme timeline rather than analysed audio.
- Tears are not a fluid effect: `crying` drives eye squeeze, brow/frown and lower-lid shapes only.
- Micro-expressions are deterministic seeded flashes, not emotion-recognition driven; the brain's needs/state feed the context layers.
