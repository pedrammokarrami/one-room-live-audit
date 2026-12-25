import { EXPRESSION_SHAPES, VISEME_CYCLE } from '../metahuman/face.js';
import { textToVisemes } from '../metahuman/voice.js';

/* =========================================================
   METAHUMAN-STYLE FACIAL RIG (main room)

   The GLB cast carries the same 175 Rocketbox blendshapes as the MetaHuman
   slice (visemes, ARKit and FACS). Each NPC gets its own lightweight face rig:
   - a resting expression derived from the employee's personality profile;
   - activity expression (listening / thinking / talking) from the live state;
   - deterministic blinking and small, binocular eye movement;
   - mouth movement only while an explicit speech turn is active.

   No textures or morph data are created here: the rig only writes the cloned
   character's own morphTargetInfluences, so ten characters never share a face.
   ========================================================= */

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
    this.gazeTarget = null;
    this.gaze = { x: 0, y: 0 };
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

  /* live expression for the current behaviour, without losing the person's
     own resting character when they are simply walking or sitting. */
  _resolve(ch, anim, state) {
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
    this._shape(expr === 'focused' ? 'serious' : expr, targets, talking ? 0.42 : 0.58);

    // Blink: a little slower for calm people, a little quicker for stressed ones.
    if (this.time >= this.blinkAt && this.blinkStart < 0) {
      this.blinkStart = this.time;
      this.blinkAt = this.time + this.blinkGap + this.rng() * 2.6;
      if (this.rng() < 0.16) this.blinkAt = this.time + 0.28;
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

    // Both eyes share one local gaze direction. Visible targets from the runtime
    // take priority; otherwise the deterministic micro-glance is deliberately
    // small and symmetric.
    const drift = Math.sin(this.time * 0.47 + this.phase) * 0.16;
    const gaze = ch && ch.gazeTarget && ch.gazeTarget.visible
      ? Math.max(-0.8, Math.min(0.8, ch.gazeTarget.yaw * 0.3))
      : drift;
    if (gaze > 0.015) {
      targets.AK_15_EyeLookOutLeft = Math.max(targets.AK_15_EyeLookOutLeft || 0, gaze * 0.22);
      targets.AK_14_EyeLookInRight = Math.max(targets.AK_14_EyeLookInRight || 0, gaze * 0.22);
    } else if (gaze < -0.015) {
      targets.AK_13_EyeLookInLeft = Math.max(targets.AK_13_EyeLookInLeft || 0, -gaze * 0.22);
      targets.AK_16_EyeLookOutRight = Math.max(targets.AK_16_EyeLookOutRight || 0, -gaze * 0.22);
    }
    const eyePitch = ch && ch.gazeTarget && ch.gazeTarget.visible ? ch.gazeTarget.pitch : Math.sin(this.time * 0.29 + this.phase) * 0.08;
    if (eyePitch > 0.01) {
      targets.AK_17_EyeLookUpLeft = Math.max(targets.AK_17_EyeLookUpLeft || 0, eyePitch * 0.2);
      targets.AK_18_EyeLookUpRight = Math.max(targets.AK_18_EyeLookUpRight || 0, eyePitch * 0.2);
    } else if (eyePitch < -0.01) {
      targets.AK_11_EyeLookDownLeft = Math.max(targets.AK_11_EyeLookDownLeft || 0, -eyePitch * 0.2);
      targets.AK_12_EyeLookDownRight = Math.max(targets.AK_12_EyeLookDownRight || 0, -eyePitch * 0.2);
    }

    // Speaking: when a timed viseme sequence exists (from textToVisemes), drive
    // the exact mouth shape for the elapsed time of the utterance (QA 07C); the
    // synthetic cycle is only the fallback for clip-driven Talk/Present.
    const timeline = ch && ch.speechTimeline;
    if (talking && timeline && timeline.segments && timeline.segments.length) {
      const elapsed = ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - timeline.startedAt) / 1000 - (timeline.delay || 0);
      if (elapsed >= 0 && elapsed <= timeline.duration + 0.18) {
        let seg = null;
        for (const s of timeline.segments) { if (elapsed >= s.start && elapsed < s.end) { seg = s; break; } }
        if (!seg) seg = timeline.segments[timeline.segments.length - 1];
        if (seg && seg.viseme && VISEME_CYCLE.includes(seg.viseme)) {
          targets[seg.viseme] = Math.max(targets[seg.viseme] || 0, 0.62);
          const open = /_10_aa|_11_E|_12_I|_13_O|_14_U/.test(seg.viseme) ? 0.2 : 0.08;
          targets.AK_25_JawOpen = Math.max(targets.AK_25_JawOpen || 0, open);
        }
      }
    } else if (talking) {
      const phrase = 0.5 + 0.5 * Math.sin(this.time * 8.3 + this.phase);
      const idx = 1 + (Math.floor(this.time * 7.5 + this.phase) % (VISEME_CYCLE.length - 1));
      targets[VISEME_CYCLE[idx]] = 0.22 + 0.28 * phrase;
      targets.AK_25_JawOpen = Math.max(targets.AK_25_JawOpen || 0, 0.06 + 0.11 * phrase);
    }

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
    return {
      base: this.baseExpression, expression: this.expression,
      morphs: this.hasMorphs, active: Object.keys(this.values).length,
      speaking: !!this.speaking, viseme: this.viseme || null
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
