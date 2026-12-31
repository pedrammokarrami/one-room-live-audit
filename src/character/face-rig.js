import { EXPRESSION_SHAPES, VISEME_CYCLE } from '../metahuman/face.js';
import { textToVisemes } from '../metahuman/voice.js';

/* =========================================================
   METAHUMAN-STYLE FACIAL RIG (main room) — ticket a0ea733b

   The GLB cast carries the same 175 Rocketbox blendshapes as the MetaHuman
   slice (15 visemes, ARKit and FACS). Each character gets its own FaceRig
   that writes only its cloned model's morphTargetInfluences:

   - resting expression from the employee's authored personality;
   - activity expression from the live behaviour (listening / thinking / talking);
   - the full emotion preset set (happiness, sadness, anger, fear, surprise,
     confusion, disgust, pain, stress, fatigue, smiling, laughing, crying) as
     additive layers: context-derived (dialogue, smart-object interactions,
     brain needs, stress/energy traits) plus explicit API layers with
     weight, duration and fade;
   - brief micro-expressions (involuntary flashes of smiling, sadness,
     surprise, fear, disgust or anger);
   - continuous eyebrow, jaw and lip micro-movements;
   - deterministic blinking (double blinks, stress/fatigue rate) with cadence
     metrics;
   - saccadic eye tracking: fast acquisition saccades toward visible targets
     plus small voltage-free fixational saccades, with a reached-target metric;
   - viseme lip-sync tied to the timed speech timeline (synthetic fallback
     only while an explicit speech turn runs), never moving a silent mouth.

   No textures or morph data are created here. ========================================================= */

const MICRO_PRESETS = ['smiling', 'sadness', 'surprise', 'fear', 'disgust', 'anger'];
export const MICRO_EXPRESSIONS = MICRO_PRESETS;

function hash(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}

function seededRandom(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smooth(u) { const t = Math.max(0, Math.min(1, u)); return t * t * (3 - 2 * t); }

/* One resting expression per person from their authored personality. */
export function personalityExpression(profile, seed = 1) {
  const p = (profile && profile.personality) || {};
  const id = String((profile && profile.id) || 'player') + ':' + seed;
  const h = hash(id);
  if ((p.creativity ?? 0.5) >= 0.88) return 'curious';
  if ((p.empathy ?? 0.5) >= 0.66 || (p.sociability ?? 0.5) >= 0.72) return 'friendly';
  if ((p.precision ?? 0.5) >= 0.88 || (p.focus ?? 0.5) >= 0.88) return 'serious';
  if ((p.stress ?? 0.35) >= 0.4) return 'concerned';
  if ((p.diligence ?? 0.5) >= 0.88) return 'thinking';
  const pool = ['neutral', 'listening', 'friendly', 'curious'];
  return pool[h % pool.length];
}

export class FaceRig {
  constructor(model, opts = {}) {
    this.profileId = (opts.profile && opts.profile.id) || (opts.isPlayer ? 'player' : 'npc');
    this.seed = opts.seed || 1;
    this.isPlayer = !!opts.isPlayer;
    this.personality = (opts.profile && opts.profile.personality) || null;
    this.baseExpression = opts.isPlayer ? 'neutral' : personalityExpression(opts.profile, this.seed);
    this.expression = this.baseExpression;
    this.entries = [];
    this.values = {};
    this.time = 0;
    this.phase = (hash(this.profileId + ':' + this.seed) % 1000) / 1000 * Math.PI * 2;
    this.rng = seededRandom(hash(this.profileId + ':face:' + this.seed));
    this.blinkAt = 1.4 + (hash(this.profileId) % 120) / 100;
    this.blinkStart = -1;
    this.blinkGap = 2.3 + ((hash(this.profileId + ':b') % 180) / 100);
    this.blinkLog = [];
    this.blinkCount = 0;
    this.lastBlinkDuration = 0;
    this.gazeTarget = null;
    this.gaze = { x: 0, y: 0, targetYaw: 0, targetPitch: 0, saccadeX: 0, saccadeY: 0, source: 'drift', error: null, reached: false, events: 0 };
    this.gazeX = 0; this.gazeY = 0;
    this.saccade = { x: 0, y: 0, nextAt: 0.6, targetKey: null, events: 0 };
    // Emotion / micro-expression layers (ticket a0ea733b).
    this.emotionLayers = [];
    this.micro = { name: null, start: -1, duration: 0, weight: 0 };
    this.microAuto = true;
    this.microAt = 2.4 + (hash(this.profileId + ':m') % 380) / 100;
    this.microGap = 4.6 + ((hash(this.profileId + ':mg') % 320) / 100);
    this.microMotion = { brow: 0, jaw: 0, lip: 0 };
    this.presetExpression = null;
    this._lastContext = [];
    this.speaking = false;
    this.viseme = null;
    if (model) {
      model.traverse((o) => {
        if (!o.isSkinnedMesh) return;
        const dict = o.morphTargetDictionary;
        const infl = o.morphTargetInfluences;
        if (!dict || !infl || !infl.length) return;
        this.entries.push({ mesh: o, dict, infl });
      });
    }
    this.hasMorphs = this.entries.length > 0;
  }

  _shape(name, targets, scale = 1) {
    const shape = EXPRESSION_SHAPES[name] || EXPRESSION_SHAPES.neutral;
    for (const k of Object.keys(shape)) {
      const v = shape[k] * scale;
      if (v > 0) targets[k] = Math.max(targets[k] || 0, v);
    }
  }

  /* Add an emotion preset shape on top of the current targets (additive with
     clamp, so layered emotions blend like FACS action units). */
  _addShape(name, targets, weight) {
    if (!(weight > 0.002)) return;
    const shape = EXPRESSION_SHAPES[name];
    if (!shape) return;
    for (const k of Object.keys(shape)) {
      const v = (targets[k] || 0) + shape[k] * weight;
      targets[k] = v > 1 ? 1 : v;
    }
  }

  /* ---------------- expression / emotion API ---------------- */

  /* Set (or refresh) an additive emotion layer. `duration` (seconds) auto
     fades it back out; `id` lets a caller replace the same layer. */
  setEmotion(name, weight = 0.85, opts = {}) {
    if (!EXPRESSION_SHAPES[name]) return false;
    const id = opts.id || ('emotion:' + name);
    const w = Math.max(0, Math.min(1, Number.isFinite(weight) ? weight : 0.85));
    const duration = Number.isFinite(opts.duration) ? Math.max(0.05, opts.duration) : 0;
    let layer = this.emotionLayers.find((l) => l.id === id);
    if (!layer) { layer = { id, name, weight: 0, target: 0, until: 0, source: opts.source || 'api' }; this.emotionLayers.push(layer); }
    layer.name = name;
    layer.target = w;
    layer.until = duration > 0 ? this.time + duration : Infinity;
    layer.source = opts.source || layer.source || 'api';
    return true;
  }

  clearEmotion(id) {
    if (id === undefined) { this.emotionLayers.length = 0; return true; }
    const i = this.emotionLayers.findIndex((l) => l.id === id);
    if (i >= 0) this.emotionLayers.splice(i, 1);
    return i >= 0;
  }

  /* Force one preset expression (Character Lab tester / QA); clears the
     activity expression while set. */
  setPreset(name, weight = 1) {
    if (!EXPRESSION_SHAPES[name]) return false;
    this.presetExpression = { name, weight: Math.max(0, Math.min(1, weight)) };
    return true;
  }

  clearPreset() { this.presetExpression = null; }

  triggerMicro(name, opts = {}) {
    const n = name || MICRO_PRESETS[Math.floor(this.rng() * MICRO_PRESETS.length) % MICRO_PRESETS.length];
    if (!EXPRESSION_SHAPES[n]) return false;
    this.micro = { name: n, start: this.time, duration: Math.max(0.15, opts.duration || (0.28 + this.rng() * 0.24)), weight: Math.max(0.1, Math.min(1, opts.weight || 0.42)) };
    return true;
  }

  blinkMetrics() {
    const log = this.blinkLog.slice();
    const intervals = [];
    for (let i = 1; i < log.length; i++) intervals.push(+(log[i] - log[i - 1]).toFixed(3));
    // Cadence is the gap between separate blinks: an authored double blink is
    // one blink gesture (second lid close ~0.27 s later), not a 4 blinks/second
    // rate, so those gaps are reported separately and kept out of the mean.
    const doubles = intervals.filter((v) => v < 1).length;
    const primary = intervals.filter((v) => v >= 1);
    const mean = primary.length ? +(primary.reduce((a, b) => a + b, 0) / primary.length).toFixed(3) : null;
    return {
      count: this.blinkCount, recent: log.length, intervals, doubles,
      meanInterval: mean, lastAt: log.length ? +log[log.length - 1].toFixed(2) : null,
      lastDuration: +this.lastBlinkDuration.toFixed(3),
      ratePerMin: mean ? +(60 / mean).toFixed(1) : null
    };
  }

  /* Context-driven additive emotion layers: dialogue tone, smart-object
     interactions, brain needs (energy/stress) and authored personality. */
  _contextLayers(ch, anim) {
    const out = [];
    if (!ch) return out;
    const si = ch.smartInteraction;
    if (si) {
      if (si.kind === 'hug') out.push(['happiness', 0.62]);
      else if (si.kind === 'handshake' || si.kind === 'wave') out.push(['smiling', 0.42]);
      else if (si.kind === 'laughing') out.push(['laughing', 0.6]);
      else if (si.kind === 'phone') out.push(['stress', 0.16]);
      else if (si.kind === 'leanWall') out.push(['fatigue', 0.2]);
      else if (si.kind === 'pickUp' || si.kind === 'putDown') out.push(['stress', 0.12]);
    }
    if (anim === 'Talk' || anim === 'Present' || (ch.dialogueActive && ch.talking)) {
      out.push(['smiling', (this.baseExpression === 'friendly' || this.baseExpression === 'curious') ? 0.28 : 0.14]);
    }
    if (anim === 'Listen' || ch.responding || (ch.dialogueActive && !ch.talking)) {
      out.push(['smiling', this.baseExpression === 'friendly' ? 0.2 : 0.1]);
    }
    const needs = ch.brain && ch.brain.needs;
    if (needs) {
      if (needs.energy < 0.2) out.push(['fatigue', 0.5]);
      else if (needs.energy < 0.36) out.push(['fatigue', 0.28]);
      if (needs.stress > 0.7) out.push(['stress', 0.5]);
      else if (needs.stress > 0.52) out.push(['stress', 0.28]);
    }
    const p = this.personality;
    if (p) {
      if ((p.stress ?? 0) >= 0.5) out.push(['stress', 0.24]);
      if ((p.energy ?? 1) < 0.36) out.push(['fatigue', 0.22]);
    }
    return out;
  }

  /* live expression for the current behaviour, without losing the person's
     own resting character when they are simply walking or sitting. */
  _resolve(ch, anim, state) {
    if (this.presetExpression) return this.presetExpression.name;
    if (ch && ch.isPlayer) return 'neutral';
    if (anim === 'Listen') return 'listening';
    if (ch && ch.responding) return 'listening';
    if (state === 'consult' || state === 'consulting') return 'listening';
    if (anim === 'Talk' || anim === 'Present') return this.baseExpression === 'serious' ? 'focused' : this.baseExpression;
    if (anim === 'SitType' || anim === 'Type' || state === 'atStation') {
      return this.baseExpression === 'friendly' ? 'thinking' : this.baseExpression;
    }
    if (ch && ch.brain && ch.brain.needs) {
      const n = ch.brain.needs;
      if (n.energy < 0.22) return 'concerned';
      if (n.focus > 0.78 && (ch.profile && ch.profile.personality && (ch.profile.personality.precision || 0) > 0.82)) return 'serious';
    }
    return this.baseExpression;
  }

  update(dt, ch) {
    if (!this.hasMorphs) return;
    // Face time follows simulation time, not the render frame count. Split a
    // long fixed interval (low frame rate) into bounded substeps so blinking,
    // eye drift and visemes keep their cadence at 20-60 fps.
    let remaining = Math.max(0, Number.isFinite(dt) ? dt : 0);
    if (remaining > 0.5) remaining = 0.5;
    if (remaining <= 0) return;
    while (remaining > 1e-6) {
      const step = Math.min(0.1, remaining);
      this._step(step, ch);
      remaining -= step;
    }
  }

  _step(step, ch) {
    this.time += step;
    const anim = ch && ch.anim ? ch.anim.current : '';
    const state = ch && ch.sm ? ch.sm.currentName : '';
    const expr = this._resolve(ch, anim, state);
    this.expression = expr;
    const targets = {};
    const talking = !!(ch && ch.talking);
    if (this.presetExpression) this._shape(this.presetExpression.name, targets, this.presetExpression.weight * 0.9);
    else this._shape(expr === 'focused' ? 'serious' : expr, targets, talking ? 0.42 : 0.58);

    // Additive emotion layers (explicit API layers + context-derived layers).
    // Explicit layers fade in quickly and out slower; expired layers fade out.
    for (let i = this.emotionLayers.length - 1; i >= 0; i--) {
      const l = this.emotionLayers[i];
      if (this.time > l.until) l.target = 0;
      const k = 1 - Math.exp(-step * (l.target > l.weight ? 9 : 3.6));
      l.weight += (l.target - l.weight) * k;
      if (l.target === 0 && l.weight < 0.004) { this.emotionLayers.splice(i, 1); continue; }
      this._addShape(l.name, targets, l.weight * (l.source === 'context' ? 1 : 0.92));
    }
    if (!this.presetExpression) {
      const ctx = this._contextLayers(ch, anim);
      this._lastContext = ctx;
      for (const [name, w] of ctx) this._addShape(name, targets, w);
    } else {
      this._lastContext = [];
    }

    // Micro-expressions: brief involuntary flashes on their own cadence, or
    // triggered explicitly. They stack over dialogue and movement.
    if (this.microAuto && !this.presetExpression && this.time >= this.microAt) {
      this.triggerMicro();
      this.microAt = this.time + this.microGap + this.rng() * 3.2;
    }
    if (this.micro.name) {
      const e = this.time - this.micro.start;
      if (e >= 0 && e < this.micro.duration) {
        const half = this.micro.duration / 2;
        const env = e < half ? smooth(e / half) : smooth(1 - (e - half) / half);
        this._addShape(this.micro.name, targets, this.micro.weight * env * 0.62);
        this.micro.weightNow = +(this.micro.weight * env).toFixed(3);
      } else {
        this.micro.name = null; this.micro.weightNow = 0;
      }
    }

    // Continuous eyebrow / jaw / lip micro-movements (deterministic, small).
    const pm = this.phase;
    const brow = Math.max(0, Math.sin(this.time * 1.7 + pm) * 0.016 + Math.sin(this.time * 0.63 + pm * 1.4) * 0.01);
    const browAsymL = Math.max(0, Math.sin(this.time * 1.1 + pm * 0.7) * 0.012);
    const browAsymR = Math.max(0, Math.sin(this.time * 1.23 + pm * 1.9) * 0.012);
    const jaw = 0.01 + Math.max(0, Math.sin(this.time * 2.1 + pm * 2.1) * 0.008);
    const lip = 0.012 + Math.max(0, Math.sin(this.time * 1.37 + pm * 0.5) * 0.014);
    this.microMotion = { brow: +((brow + browAsymL + browAsymR) * 0.5).toFixed(4), jaw: +jaw.toFixed(4), lip: +lip.toFixed(4) };
    targets.AU_01_InnerBrowRaiser = Math.min(1, (targets.AU_01_InnerBrowRaiser || 0) + brow);
    targets.AU_02_L_OuterBrowRaiser = Math.min(1, (targets.AU_02_L_OuterBrowRaiser || 0) + browAsymL);
    targets.AU_02_R_OuterBrowRaiser = Math.min(1, (targets.AU_02_R_OuterBrowRaiser || 0) + browAsymR);
    targets.AU_26_JawDrop = Math.min(1, (targets.AU_26_JawDrop || 0) + jaw);
    targets.AU_24_LipPressor = Math.min(1, (targets.AU_24_LipPressor || 0) + lip);
    targets.AU_23_LipTightener = Math.min(1, (targets.AU_23_LipTightener || 0) + lip * 0.55);

    // Blink: a little slower for calm people, a little quicker for stressed
    // ones; an occasional double blink. Cadence is recorded for QA.
    const stressBias = this._hasStress(targets);
    if (this.time >= this.blinkAt && this.blinkStart < 0) {
      this.blinkStart = this.time;
      const gapScale = stressBias ? 0.72 : 1;
      this.blinkAt = this.time + (this.blinkGap + this.rng() * 2.6) * gapScale;
      this.blinkLog.push(this.time);
      if (this.blinkLog.length > 16) this.blinkLog.shift();
      this.blinkCount++;
      this.lastBlinkDuration = 0.18;
      if (this.rng() < 0.16) this.blinkAt = this.time + 0.26;
    }
    if (this.blinkStart >= 0) {
      const bt = this.time - this.blinkStart;
      if (bt >= 0.2) this.blinkStart = -1;
      else {
        const v = bt < 0.065 ? bt / 0.065 : 1 - (bt - 0.065) / 0.135;
        const k = Math.max(0, Math.min(1, v));
        targets.AK_09_EyeBlinkLeft = Math.max(targets.AK_09_EyeBlinkLeft || 0, k);
        targets.AK_10_EyeBlinkRight = Math.max(targets.AK_10_EyeBlinkRight || 0, k);
      }
    }

    // Saccadic eye tracking: a visible runtime target is acquired with a fast
    // saccade, then held with small fixational saccades; without a target the
    // deterministic drift keeps the same tiny saccades.
    const gazeTarget = ch && ch.gazeTarget && ch.gazeTarget.visible ? ch.gazeTarget : null;
    const targetKey = gazeTarget ? (gazeTarget.targetKey || gazeTarget.target || 'target') : null;
    if (gazeTarget) {
      if (this.saccade.targetKey !== targetKey) {
        this.saccade.targetKey = targetKey;
        this.saccade.x = (this.rng() - 0.5) * 0.03;
        this.saccade.y = (this.rng() - 0.5) * 0.02;
        this.saccade.nextAt = this.time + 0.45 + this.rng() * 0.6;
        this.saccade.events++;
      } else if (this.time >= this.saccade.nextAt) {
        const mag = 0.018 + this.rng() * 0.05;
        const ang = this.rng() * Math.PI * 2;
        this.saccade.x = Math.cos(ang) * mag;
        this.saccade.y = Math.sin(ang) * mag * 0.6;
        this.saccade.nextAt = this.time + 0.35 + this.rng() * 1.15;
        this.saccade.events++;
      }
    } else {
      if (this.saccade.targetKey !== null) { this.saccade.targetKey = null; this.saccade.nextAt = this.time + 0.35; }
      if (this.time >= this.saccade.nextAt) {
        const mag = 0.01 + this.rng() * 0.028;
        const ang = this.rng() * Math.PI * 2;
        this.saccade.x = Math.cos(ang) * mag;
        this.saccade.y = Math.sin(ang) * mag * 0.5;
        this.saccade.nextAt = this.time + 0.65 + this.rng() * 1.5;
        this.saccade.events++;
      }
    }
    const driftYaw = Math.sin(this.time * 0.47 + this.phase) * 0.12;
    const driftPitch = Math.sin(this.time * 0.29 + this.phase) * 0.06;
    const baseYaw = gazeTarget ? Math.max(-0.8, Math.min(0.8, gazeTarget.yaw || 0)) : driftYaw;
    const basePitch = gazeTarget ? Math.max(-0.5, Math.min(0.5, gazeTarget.pitch || 0)) : driftPitch;
    const wantYaw = baseYaw + this.saccade.x;
    const wantPitch = basePitch + this.saccade.y;
    const kEye = 1 - Math.exp(-step * 28);
    this.gazeX += (wantYaw - this.gazeX) * kEye;
    this.gazeY += (wantPitch - this.gazeY) * kEye;
    const gaze = this.gazeX;
    const eyePitch = this.gazeY;
    if (gaze > 0.015) {
      const g = Math.min(0.62, gaze * 0.55);
      targets.AK_15_EyeLookOutLeft = Math.max(targets.AK_15_EyeLookOutLeft || 0, g);
      targets.AK_14_EyeLookInRight = Math.max(targets.AK_14_EyeLookInRight || 0, g);
    } else if (gaze < -0.015) {
      const g = Math.min(0.62, -gaze * 0.55);
      targets.AK_13_EyeLookInLeft = Math.max(targets.AK_13_EyeLookInLeft || 0, g);
      targets.AK_16_EyeLookOutRight = Math.max(targets.AK_16_EyeLookOutRight || 0, g);
    }
    if (eyePitch > 0.01) {
      const p = Math.min(0.5, eyePitch * 0.5);
      targets.AK_17_EyeLookUpLeft = Math.max(targets.AK_17_EyeLookUpLeft || 0, p);
      targets.AK_18_EyeLookUpRight = Math.max(targets.AK_18_EyeLookUpRight || 0, p);
    } else if (eyePitch < -0.01) {
      const p = Math.min(0.5, -eyePitch * 0.5);
      targets.AK_11_EyeLookDownLeft = Math.max(targets.AK_11_EyeLookDownLeft || 0, p);
      targets.AK_12_EyeLookDownRight = Math.max(targets.AK_12_EyeLookDownRight || 0, p);
    }
    const gazeErr = gazeTarget ? Math.hypot(this.gazeX - baseYaw, this.gazeY - basePitch) : null;
    this.gaze = {
      x: +this.gazeX.toFixed(3), y: +this.gazeY.toFixed(3),
      targetYaw: +baseYaw.toFixed(3), targetPitch: +basePitch.toFixed(3),
      saccadeX: +this.saccade.x.toFixed(3), saccadeY: +this.saccade.y.toFixed(3),
      source: gazeTarget ? 'target' : 'drift',
      error: gazeErr === null ? null : +gazeErr.toFixed(3),
      reached: gazeErr !== null ? gazeErr < 0.16 : false,
      events: this.saccade.events
    };

    // Speaking: when a timed viseme sequence exists (from textToVisemes), drive
    // the exact mouth shape for the elapsed time of the utterance (QA 07C); the
    // synthetic cycle is only the fallback for clip-driven Talk/Present. A
    // silent mouth never moves: AK_25_JawOpen is clamped when not talking.
    this.speaking = talking;
    this.viseme = null;
    const timeline = ch && ch.speechTimeline;
    if (talking && timeline && timeline.segments && timeline.segments.length) {
      const elapsed = ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - timeline.startedAt) / 1000 - (timeline.delay || 0);
      if (elapsed >= 0 && elapsed <= timeline.duration + 0.18) {
        let seg = null;
        for (const s of timeline.segments) { if (elapsed >= s.start && elapsed < s.end) { seg = s; break; } }
        if (!seg) seg = timeline.segments[timeline.segments.length - 1];
        if (seg && seg.viseme && VISEME_CYCLE.includes(seg.viseme)) {
          this.viseme = seg.viseme;
          targets[seg.viseme] = Math.max(targets[seg.viseme] || 0, 0.68);
          const bilabial = /_01_PP|_02_FF|_04_DD/.test(seg.viseme);
          const open = bilabial ? 0.025 : (/_(10_aa|11_E|12_I|13_O|14_U)/.test(seg.viseme) ? 0.24 : 0.09);
          targets.AK_25_JawOpen = Math.max(targets.AK_25_JawOpen || 0, open);
        }
      }
    } else if (talking) {
      const phrase = 0.5 + 0.5 * Math.sin(this.time * 8.3 + this.phase);
      const idx = 1 + (Math.floor(this.time * 7.5 + this.phase) % (VISEME_CYCLE.length - 1));
      this.viseme = VISEME_CYCLE[idx];
      targets[VISEME_CYCLE[idx]] = 0.22 + 0.28 * phrase;
      targets.AK_25_JawOpen = Math.max(targets.AK_25_JawOpen || 0, 0.06 + 0.11 * phrase);
    }
    if (!talking && targets.AK_25_JawOpen > 0.012) targets.AK_25_JawOpen = 0.012;

    // Gaze: while in conversation the eyes settle toward the visitor side
    // instead of wandering; the head bone still carries its own motion.
    if (ch && ch.dialogueActive) {
      targets.AK_15_EyeLookOutLeft = Math.max(targets.AK_15_EyeLookOutLeft || 0, 0.06);
      targets.AK_09_EyeBlinkLeft = Math.max(targets.AK_09_EyeBlinkLeft || 0, 0.02);
    }

    const k = 1 - Math.exp(-step * 12);
    const keys = new Set([...Object.keys(this.values), ...Object.keys(targets)]);
    for (const name of keys) {
      const target = targets[name] || 0;
      const cur = (this.values[name] || 0) + (target - (this.values[name] || 0)) * k;
      if (cur > 0.003 || target > 0.003) this.values[name] = cur;
      else delete this.values[name];
    }
    this._write();
  }

  _hasStress(targets) {
    return (targets.AU_04_BrowLowerer || 0) > 0.25 || (targets.AU_24_LipPressor || 0) > 0.2;
  }

  _write() {
    const prev = this._prevKeys || new Set();
    for (const entry of this.entries) {
      const dict = entry.dict;
      for (const name of Object.keys(this.values)) {
        const idx = dict[name];
        if (idx !== undefined) entry.infl[idx] = this.values[name];
      }
      for (const name of prev) {
        if (name in this.values) continue;
        const idx = dict[name];
        if (idx !== undefined) entry.infl[idx] = 0;
      }
    }
    this._prevKeys = new Set(Object.keys(this.values));
  }

  summary() {
    const layers = {};
    for (const l of this.emotionLayers) if (l.weight > 0.01) layers[l.name] = +Math.max(layers[l.name] || 0, l.weight).toFixed(3);
    if (!this.presetExpression) {
      // context layers are computed at step time; expose the last applied set
      for (const [name, w] of this._lastContext || []) layers[name] = +Math.max(layers[name] || 0, w).toFixed(3);
    }
    return {
      base: this.baseExpression, expression: this.expression,
      preset: this.presetExpression ? this.presetExpression.name : null,
      morphs: this.hasMorphs, active: Object.keys(this.values).length,
      speaking: !!this.speaking, viseme: this.viseme || null,
      emotion: layers,
      micro: this.micro && this.micro.name ? { name: this.micro.name, weight: +(this.micro.weightNow || 0).toFixed(3) } : null,
      microMotion: Object.assign({}, this.microMotion),
      gaze: Object.assign({}, this.gaze),
      blink: this.blinkMetrics()
    };
  }
}

/* Attach a timed viseme timeline to a character before it speaks. `delay` is
   the measured gap between the request and the first utterance start; the
   face rig uses it to align the first mouth shape with the voice. */
export function attachSpeechTimeline(ch, text, { rate = 1, delay = 0 } = {}) {
  if (!ch) return null;
  const tl = textToVisemes(text || '', { rate });
  const timeline = {
    text: String(text || '').slice(0, 600),
    segments: tl.segments,
    duration: tl.duration,
    lang: tl.lang,
    startedAt: (typeof performance !== 'undefined' ? performance.now() : Date.now()),
    delay: Math.max(0, delay || 0)
  };
  ch.speechTimeline = timeline;
  ch.talking = true;
  if (ch.face) ch.face.speaking = true;
  return timeline;
}

export function clearSpeechTimeline(ch) {
  if (!ch) return;
  ch.speechTimeline = null;
  ch.talking = false;
  if (ch.face) ch.face.speaking = false;
}
