import { clamp } from './util.js';

/* =========================================================
   FACE CONTROLLER — 175 Rocketbox blendshapes driven by:
   - viseme lip sync (AA_VI_00..14, text-driven timeline)
   - ARKit expression presets (AK_01..52)
   - automatic blinking and gaze (saccades + pointer follow)
   Only the active LOD instance's morph influences are written; on a LOD
   switch the current pose is copied to the new instance.
   ========================================================= */

export const VISEME_CYCLE = [
  'AA_VI_00_Sil', 'AA_VI_01_PP', 'AA_VI_02_FF', 'AA_VI_03_TH', 'AA_VI_04_DD', 'AA_VI_05_KK',
  'AA_VI_06_CH', 'AA_VI_07_SS', 'AA_VI_08_nn', 'AA_VI_09_RR', 'AA_VI_10_aa', 'AA_VI_11_E',
  'AA_VI_12_I', 'AA_VI_13_O', 'AA_VI_14_U'
];

export const EXPRESSIONS = ['neutral', 'friendly', 'happy', 'excited', 'curious', 'thinking', 'concerned', 'serious', 'sad', 'listening'];

const VOWEL_OPEN = { AA_VI_10_aa: 0.30, AA_VI_11_E: 0.17, AA_VI_12_I: 0.11, AA_VI_13_O: 0.26, AA_VI_14_U: 0.16 };
const SMILE = (t, k) => {
  t.AK_44_MouthSmileLeft = Math.max(t.AK_44_MouthSmileLeft || 0, k);
  t.AK_45_MouthSmileRight = Math.max(t.AK_45_MouthSmileRight || 0, k);
};
const BROW_UP = (t, k) => {
  t.AK_04_BrowOuterUpLeft = Math.max(t.AK_04_BrowOuterUpLeft || 0, k);
  t.AK_05_BrowOuterUpRight = Math.max(t.AK_05_BrowOuterUpRight || 0, k);
};
const BROW_DOWN = (t, k) => {
  t.AK_01_BrowDownLeft = Math.max(t.AK_01_BrowDownLeft || 0, k);
  t.AK_02_BrowDownRight = Math.max(t.AK_02_BrowDownRight || 0, k);
};
const FROWN = (t, k) => {
  t.AK_30_MouthFrownLeft = Math.max(t.AK_30_MouthFrownLeft || 0, k);
  t.AK_31_MouthFrownRight = Math.max(t.AK_31_MouthFrownRight || 0, k);
};
const SQUINT = (t, k) => {
  t.AK_19_EyeSquintLeft = Math.max(t.AK_19_EyeSquintLeft || 0, k);
  t.AK_20_EyeSquintRight = Math.max(t.AK_20_EyeSquintRight || 0, k);
};
const CHEEK = (t, k) => {
  t.AK_07_CheekSquintLeft = Math.max(t.AK_07_CheekSquintLeft || 0, k);
  t.AK_08_CheekSquintRight = Math.max(t.AK_08_CheekSquintRight || 0, k);
};

function expressionShape(name) {
  const t = {};
  switch (name) {
    case 'friendly': SMILE(t, 0.36); CHEEK(t, 0.14); SQUINT(t, 0.1); break;
    case 'happy': SMILE(t, 0.7); CHEEK(t, 0.36); SQUINT(t, 0.24); t.AK_48_MouthUpperUpLeft = 0.1; t.AK_49_MouthUpperUpRight = 0.1; break;
    case 'excited': SMILE(t, 0.72); CHEEK(t, 0.4); SQUINT(t, 0.22); BROW_UP(t, 0.34); t.AK_25_JawOpen = 0.12; break;
    case 'curious': BROW_UP(t, 0.56); t.AK_03_BrowInnerUp = 0.3; t.AK_21_EyeWideLeft = 0.18; t.AK_22_EyeWideRight = 0.18; SMILE(t, 0.1); break;
    case 'thinking': BROW_DOWN(t, 0.3); t.AK_03_BrowInnerUp = 0.16; t.AK_36_MouthPressLeft = 0.2; t.AK_37_MouthPressRight = 0.2; t.AK_38_MouthPucker = 0.12; SQUINT(t, 0.16); break;
    case 'concerned': t.AK_03_BrowInnerUp = 0.64; BROW_DOWN(t, 0.18); FROWN(t, 0.4); t.AK_36_MouthPressLeft = 0.1; t.AK_37_MouthPressRight = 0.1; break;
    case 'serious': BROW_DOWN(t, 0.5); t.AK_36_MouthPressLeft = 0.22; t.AK_37_MouthPressRight = 0.22; FROWN(t, 0.16); SQUINT(t, 0.2); break;
    case 'sad': t.AK_03_BrowInnerUp = 0.7; FROWN(t, 0.55); BROW_DOWN(t, 0.2); SMILE(t, 0); break;
    case 'listening': BROW_UP(t, 0.14); t.AK_03_BrowInnerUp = 0.14; SMILE(t, 0.18); t.AK_21_EyeWideLeft = 0.08; t.AK_22_EyeWideRight = 0.08; break;
    default: break;
  }
  return t;
}

export const EXPRESSION_SHAPES = Object.fromEntries(EXPRESSIONS.map((n) => [n, expressionShape(n)]));

export function expressionForMood(emotion = {}) {
  const v = emotion.valence ?? 0.2, a = emotion.arousal ?? 0.35;
  if (v > 0.5) return a > 0.55 ? 'excited' : 'happy';
  if (v > 0.18) return 'friendly';
  if (v < -0.28) return a > 0.55 ? 'concerned' : 'sad';
  if (v < -0.08) return 'serious';
  if (a > 0.62) return 'curious';
  return 'neutral';
}

export class FaceController {
  constructor(hero) {
    this.hero = hero;
    this.names = [];
    this.index = {};
    this.targets = null;
    this.current = null;
    this.expression = 'neutral';
    this.autoExpression = 'neutral';
    this.manualExpression = null;
    this.manualUntil = 0;
    this.listening = false;
    this.time = 0;
    this.nextBlinkAt = 1.6 + Math.random() * 2.2;
    this.blinkStart = -1;
    this.blinkQueue = [];
    this.gaze = { x: 0, y: 0, tx: 0, ty: 0, nextAt: 0 };
    this.pointer = { x: 0, y: 0, active: false };
    this.heldViseme = null;
    this.lip = { active: false, timeline: null, start: 0, cursor: 0, duration: 0, viseme: 'AA_VI_00_Sil', weight: 0, source: 'none' };
    this._lookups = [];
    this.attach();
  }

  attach() {
    const first = this.hero.instances[0];
    this.names = first.morphMaps[0] ? Object.keys(first.morphMaps[0]) : [];
    const N = 175;
    this.index = {};
    for (const n of this.names) this.index[n] = this.names.indexOf(n);
    this.targets = new Float32Array(N);
    this.current = new Float32Array(N);
    this._lookups = this.hero.instances.map((inst) => inst.meshes.map((mesh, m) => {
      const dict = inst.morphMaps[m] || {};
      return this.names.map((n) => (dict[n] === undefined ? -1 : dict[n]));
    }));
    this.hero.onLODSwitch(() => this.reapply());
    this.hero.onLODsReady(() => { this.refreshLookups(); this.reapply(); });
  }

  /* New LOD tiers can arrive after the face controller is created (LOD2/3
     stream in after the first frame); pick them up before re-applying morphs. */
  refreshLookups() {
    this._lookups = this.hero.instances.map((inst) => inst && inst.meshes.map((mesh, m) => {
      const dict = inst.morphMaps[m] || {};
      return this.names.map((n) => (dict[n] === undefined ? -1 : dict[n]));
    }));
  }

  reapply() {
    const inst = this.hero.activeInstance();
    if (!inst) return;
    const lookup = this._lookups[inst.def.id];
    if (!lookup) return;
    const cur = this.current;
    for (let m = 0; m < inst.meshes.length; m++) {
      const infl = inst.meshes[m].morphTargetInfluences;
      const map = lookup[m];
      if (!infl || !map) continue;
      for (let i = 0; i < map.length; i++) {
        const li = map[i];
        if (li >= 0) infl[li] = cur[i] > 0.002 ? cur[i] : 0;
      }
    }
  }

  _add(name, value) {
    const i = this.index[name];
    if (i === undefined || !(value > 0)) return;
    const t = this.targets;
    t[i] = Math.min(1, t[i] + value);
  }

  setMood(emotion) {
    const e = expressionForMood(emotion);
    if (this.listening && (e === 'neutral' || e === 'friendly')) this.autoExpression = 'listening';
    else this.autoExpression = e;
  }

  setListening(on) { this.listening = !!on; }

  setExpression(name, opts = {}) {
    if (!name || name === 'auto') { this.manualExpression = null; return this.expression; }
    if (!EXPRESSION_SHAPES[name]) return this.expression;
    this.manualExpression = name;
    const d = opts.duration || 0;
    this.manualUntil = d > 0 ? this.time + d : 0;
    return name;
  }

  /* Voice-driven viseme timeline, generated by voice.js from the reply text. */
  startLipSync(timeline, source = 'text') {
    const now = performance.now() / 1000;
    this.lip = { active: true, timeline, start: now, cursor: 0, duration: timeline.duration, viseme: 'AA_VI_00_Sil', weight: 0, source };
  }

  stopLipSync() {
    this.lip.active = false;
    this.lip.viseme = 'AA_VI_00_Sil';
  }

  holdViseme(name) {
    if (name && VISEME_CYCLE.includes(name)) this.heldViseme = name; else this.heldViseme = null;
  }

  setPointer(x, y, active) {
    this.pointer.x = clamp(x, -1, 1);
    this.pointer.y = clamp(y, -1, 1);
    this.pointer.active = !!active;
  }

  _applyExpression(name, scale) {
    const shape = EXPRESSION_SHAPES[name] || EXPRESSION_SHAPES.neutral;
    for (const k of Object.keys(shape)) this._add(k, shape[k] * scale);
  }

  _applyBlink(dt) {
    if (this.time >= this.nextBlinkAt && this.blinkStart < 0) {
      this.blinkStart = this.time;
      this.nextBlinkAt = this.time + 2.0 + Math.random() * 3.4;
      if (Math.random() < 0.22) this.blinkQueue.push(this.time + 0.28);
    }
    if (this.blinkQueue.length && this.time >= this.blinkQueue[0] && this.blinkStart < 0) {
      this.blinkQueue.shift();
      this.blinkStart = this.time;
    }
    let b = 0;
    if (this.blinkStart >= 0) {
      const t = this.time - this.blinkStart;
      if (t < 0.065) b = t / 0.065; else if (t < 0.2) b = 1 - (t - 0.065) / 0.135; else this.blinkStart = -1;
    }
    b = clamp(b);
    return b * (0.9 + Math.sin(this.time * 17) * 0.05);
  }

  _applyGaze(dt) {
    const g = this.gaze;
    const expr = this.manualExpression || this.autoExpression;
    if (this.time >= g.nextAt) {
      g.nextAt = this.time + 1.1 + Math.random() * 2.4;
      if (this.pointer.active) { g.tx = this.pointer.x * 0.55; g.ty = -this.pointer.y * 0.4; }
      else if (expr === 'thinking') { g.tx = -0.5; g.ty = 0.55; }
      else if (expr === 'concerned' || expr === 'sad') { g.tx = 0.15; g.ty = -0.3; }
      else { g.tx = (Math.random() - 0.5) * 0.32; g.ty = (Math.random() - 0.5) * 0.2; }
    }
    const k = 1 - Math.exp(-dt * 3.2);
    g.x += (g.tx - g.x) * k;
    g.y += (g.ty - g.y) * k;
    const h = g.x, v = g.y;
    if (h > 0.02) {
      this._add('AK_15_EyeLookOutLeft', h * 0.22); this._add('AK_14_EyeLookInRight', h * 0.22);
    } else if (h < -0.02) {
      this._add('AK_13_EyeLookInLeft', -h * 0.22); this._add('AK_16_EyeLookOutRight', -h * 0.22);
    }
    if (v > 0.02) {
      this._add('AK_17_EyeLookUpLeft', v * 0.2); this._add('AK_18_EyeLookUpRight', v * 0.2);
    } else if (v < -0.02) {
      this._add('AK_11_EyeLookDownLeft', -v * 0.2); this._add('AK_12_EyeLookDownRight', -v * 0.2);
    }
  }

  _applyLip() {
    const lip = this.lip;
    if (this.heldViseme) {
      this._add(this.heldViseme, 0.9);
      return;
    }
    if (!lip.active || !lip.timeline) return;
    const t = performance.now() / 1000 - lip.start;
    const segs = lip.timeline.segments;
    if (t >= lip.duration) { lip.active = false; lip.viseme = 'AA_VI_00_Sil'; return; }
    while (lip.cursor + 1 < segs.length && segs[lip.cursor].end <= t) lip.cursor++;
    while (lip.cursor > 0 && segs[lip.cursor].start > t) lip.cursor--;
    const seg = segs[lip.cursor];
    lip.viseme = seg && t >= seg.start && t < seg.end ? seg.viseme : 'AA_VI_00_Sil';
    if (lip.viseme !== 'AA_VI_00_Sil') {
      this._add(lip.viseme, 0.9);
      const open = VOWEL_OPEN[lip.viseme] || 0;
      if (open) this._add('AK_25_JawOpen', open * 0.35);
    }
  }

  update(dt) {
    if (!this.targets) return;
    this.time += dt;
    this.targets.fill(0);

    if (this.manualExpression && this.manualUntil > 0 && this.time > this.manualUntil) this.manualExpression = null;
    const expr = this.manualExpression || this.autoExpression || 'neutral';
    this.expression = expr;
    const lipNow = this.lip.active && !this.heldViseme;
    this._applyExpression(expr, lipNow ? 0.72 : 1);

    const blink = this._applyBlink(dt);
    if (blink > 0.001) {
      this._add('AK_09_EyeBlinkLeft', blink);
      this._add('AK_10_EyeBlinkRight', blink);
    }
    this._applyGaze(dt);
    this._applyLip();

    const k = 1 - Math.exp(-dt * 15);
    const cur = this.current, tg = this.targets;
    for (let i = 0; i < tg.length; i++) cur[i] += (tg[i] - cur[i]) * k;
    this.reapply();
  }

  snapshot() {
    const lip = this.lip;
    const t = performance.now() / 1000 - lip.start;
    const currentViseme = this.heldViseme || lip.viseme;
    let activeWeight = 0;
    if (currentViseme && this.index[currentViseme] !== undefined) activeWeight = this.current[this.index[currentViseme]];
    return {
      expression: this.expression, manualExpression: this.manualExpression, autoExpression: this.autoExpression,
      listening: this.listening, heldViseme: this.heldViseme,
      lipSync: { active: lip.active, source: this.heldViseme ? 'held' : lip.source, viseme: currentViseme, weight: +activeWeight.toFixed(2), elapsed: +Math.max(0, t).toFixed(2), duration: +(lip.duration || 0).toFixed(2), segments: lip.timeline ? lip.timeline.segments.length : 0 }
    };
  }
}
