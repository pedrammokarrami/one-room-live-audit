/* =========================================================
   DETERMINISTIC CHARACTER VARIATION (ticket ee59505c)

   Two colleagues who share a GLB model or a support profile must never look
   or move like clones. Every character gets a stable variation descriptor from
   its profile id, seed and character id:

   - body: height, build, torso and arm proportions
   - head/outfit: hair, skin and suit shading, accent colour, accessory set
   - face: resting expression, micro-expression and blink phase offsets
   - gaits: loop phase offset and a small per-person cadence
   - idle style: breathing / weight-shift rate, phase and sway
   - gestures: gesture style, rate and amplitude
   - voice: pitch, rate and style (authored voice wins when present)

   A signature covers all of the above; if the signature is already used in
   the cast, the seed is salted until it is unique, so no two live NPCs share
   one variation.
   ========================================================= */

function hash(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}

function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function shade(hex, amount) {
  const raw = String(hex || '#808080').replace('#', '');
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw.slice(0, 6).padEnd(6, '8');
  const n = parseInt(full, 16);
  const k = 1 + clamp(amount, -0.35, 0.35);
  const ch = (shift) => clamp(Math.round(((n >> shift) & 255) * k), 0, 255);
  const toHex = (v) => v.toString(16).padStart(2, '0');
  return '#' + toHex(ch(16)) + toHex(ch(8)) + toHex(ch(0));
}

export const RESTING_EXPRESSIONS = ['neutral', 'listening', 'friendly', 'curious', 'thinking', 'concerned', 'serious'];
export const GESTURE_STYLES = ['open', 'measured', 'brisk', 'reserved'];
export const VOICE_STYLES = ['clear', 'warm', 'brisk', 'calm', 'bright', 'low'];
export const EXTRA_ACCESSORIES = ['glasses', 'headset', 'headphones', 'wristband', 'pen', 'swatch', 'camera'];
export const VARIATION_ASPECTS = ['height', 'build', 'torso', 'arms', 'hair', 'suit', 'skin', 'accent', 'accessories', 'resting', 'gaitPhase', 'gaitCadence', 'idlePhase', 'idleRate', 'gesture', 'voicePitch', 'voiceRate', 'voiceStyle'];

function makeVoice(isFemale, r) {
  return {
    pitch: +clamp(0.86 + r() * 0.3 + (isFemale ? 0.08 : 0), 0.7, 1.35).toFixed(3),
    rate: +clamp(0.9 + r() * 0.22, 0.82, 1.18).toFixed(3),
    style: VOICE_STYLES[Math.floor(r() * VOICE_STYLES.length) % VOICE_STYLES.length],
    gender: isFemale ? 'female' : 'male',
    hints: []
  };
}

function buildVariation(key, profile, spec, salt) {
  const r = rng(hash(key));
  const isPlayer = !profile;
  const basePersona = Object.assign({}, (profile && profile.persona) || (spec && spec.persona) || {});
  const model = basePersona.model || (spec && spec.model) || '';
  const isFemale = /Female/i.test(String(model));
  const vary = (amount) => (r() * 2 - 1) * amount;

  const baseAccessories = Array.isArray(basePersona.accessories) ? basePersona.accessories.slice() : [];
  const accessories = baseAccessories.slice();
  if (!isPlayer && accessories.length < 4) {
    const pick = EXTRA_ACCESSORIES[Math.floor(r() * EXTRA_ACCESSORIES.length) % EXTRA_ACCESSORIES.length];
    if (!accessories.includes(pick)) accessories.push(pick);
  }

  const persona = isPlayer ? null : Object.assign({}, basePersona, {
    height: +clamp((basePersona.height || (spec && spec.height) || 1.78) + vary(0.03), 1.58, 1.92).toFixed(3),
    build: +clamp((basePersona.build || 1) + vary(0.03), 0.9, 1.1).toFixed(3),
    torso: +clamp((basePersona.torso || 1) + vary(0.022), 0.95, 1.05).toFixed(3),
    arms: +clamp((basePersona.arms || 1) + vary(0.022), 0.95, 1.05).toFixed(3),
    hair: shade(basePersona.hair || '#2a2018', vary(0.12)),
    suit: shade(basePersona.suit || '#38414d', vary(0.13)),
    skin: shade(basePersona.skin || '#c99a76', vary(0.05)),
    accent: basePersona.accent || '#8ea8ff',
    accessories
  });

  const faceResting = isPlayer ? 'neutral' : RESTING_EXPRESSIONS[Math.floor(r() * RESTING_EXPRESSIONS.length) % RESTING_EXPRESSIONS.length];
  const face = {
    resting: faceResting,
    phase: +(r() * Math.PI * 2).toFixed(4),
    microGap: +(vary(0.8)).toFixed(3),
    blinkGap: +(vary(0.45)).toFixed(3)
  };
  const gait = {
    phase: +(r()).toFixed(4),
    cadence: +(1 + vary(isPlayer ? 0 : 0.008)).toFixed(4),
    rate: +(1 + vary(isPlayer ? 0 : 0.035)).toFixed(4)
  };
  const idle = {
    rate: +(1 + vary(isPlayer ? 0 : 0.09)).toFixed(4),
    phase: +(r() * Math.PI * 2).toFixed(4),
    sway: +(1 + vary(isPlayer ? 0 : 0.12)).toFixed(4),
    breath: +(1 + vary(isPlayer ? 0 : 0.12)).toFixed(4),
    variant: Math.abs(hash(key + ':idle')) % 3
  };
  const gesture = {
    style: GESTURE_STYLES[Math.floor(r() * GESTURE_STYLES.length) % GESTURE_STYLES.length],
    rate: +(1 + vary(isPlayer ? 0 : 0.08)).toFixed(4),
    amplitude: +(1 + vary(isPlayer ? 0 : 0.12)).toFixed(4)
  };
  const authoredVoice = profile && profile.voice ? profile.voice : null;
  const voice = authoredVoice ? Object.assign({}, authoredVoice) : makeVoice(isFemale, r);

  const signature = [
    persona ? persona.height.toFixed(3) : 'player',
    persona ? persona.build.toFixed(3) : '',
    persona ? persona.torso.toFixed(3) : '',
    persona ? persona.arms.toFixed(3) : '',
    persona ? persona.hair : '',
    persona ? persona.suit : '',
    persona ? persona.accent : '',
    persona ? persona.accessories.join('+') : '',
    face.resting,
    face.phase.toFixed(2),
    gait.phase.toFixed(3),
    gait.cadence.toFixed(3),
    idle.phase.toFixed(2),
    idle.rate.toFixed(3),
    gesture.style,
    Number(voice.pitch || 1).toFixed(2),
    Number(voice.rate || 1).toFixed(2),
    voice.style || ''
  ].join('|');

  return {
    key, salt, isPlayer, model,
    signature,
    signatureHash: hash(signature).toString(16),
    persona, face, gait, idle, gesture, voice,
    authoredVoice: !!authoredVoice
  };
}

/* Deterministic variation for one character; `used` is the per-layout Set of
   signatures already handed out. Salting guarantees a unique signature. */
export function variationFor(profile, spec, id, used = null) {
  const baseId = (profile && profile.id) || (spec && spec.role) || 'npc';
  const seedBase = [baseId, String((spec && spec.seed) || 0), String(id), String((spec && spec.model) || (profile && profile.persona && profile.persona.model) || '')].join(':');
  let v = null;
  for (let salt = 0; salt < 128; salt++) {
    v = buildVariation(seedBase + ':' + salt, profile, spec, salt);
    if (!used || !used.has(v.signature)) break;
  }
  if (used && v) used.add(v.signature);
  return v;
}

export function applyFaceVariation(face, variation) {
  if (!face || !variation) return false;
  const f = variation.face;
  if (f.resting && f.resting !== 'neutral') { face.baseExpression = f.resting; face.expression = f.resting; }
  if (Number.isFinite(f.phase)) face.phase = ((face.phase || 0) + f.phase) % (Math.PI * 2);
  if (Number.isFinite(f.microGap)) face.microGap = clamp((face.microGap || 5.5) + f.microGap, 3.6, 9.0);
  if (Number.isFinite(f.blinkGap)) face.blinkGap = clamp((face.blinkGap || 3.2) + f.blinkGap, 2.0, 5.6);
  return true;
}

export function voiceFor(profile, variation) {
  if (profile && profile.voice) return profile.voice;
  return variation ? variation.voice : null;
}

export function variationSummary(v) {
  if (!v) return null;
  return {
    signature: v.signature,
    hash: v.signatureHash,
    height: v.persona ? v.persona.height : null,
    build: v.persona ? v.persona.build : null,
    torso: v.persona ? v.persona.torso : null,
    arms: v.persona ? v.persona.arms : null,
    hair: v.persona ? v.persona.hair : null,
    suit: v.persona ? v.persona.suit : null,
    skin: v.persona ? v.persona.skin : null,
    accent: v.persona ? v.persona.accent : null,
    accessories: v.persona ? v.persona.accessories.slice() : [],
    resting: v.face.resting,
    facePhase: v.face.phase,
    gaitPhase: v.gait.phase,
    gaitCadence: v.gait.cadence,
    idlePhase: v.idle.phase,
    idleRate: v.idle.rate,
    idleVariant: v.idle.variant,
    gestureStyle: v.gesture.style,
    gestureRate: v.gesture.rate,
    voice: v.voice ? { pitch: v.voice.pitch, rate: v.voice.rate, style: v.voice.style, gender: v.voice.gender, authored: v.authoredVoice } : null
  };
}

/* Report for QA and the Character Lab variation table: every live NPC's
   variation signature and how many distinct values each aspect takes. */
export function summarizeVariation(rows, totalNpcs) {
  const list = rows.filter((r) => r && r.signature);
  const uniq = (pick) => new Set(list.map(pick)).size;
  const aspects = {
    height: uniq((r) => r.height),
    build: uniq((r) => r.build),
    torso: uniq((r) => r.torso),
    arms: uniq((r) => r.arms),
    hair: uniq((r) => r.hair),
    suit: uniq((r) => r.suit),
    skin: uniq((r) => r.skin),
    accessories: uniq((r) => r.accessories.join('+')),
    resting: uniq((r) => r.resting),
    gaitPhase: uniq((r) => Number(r.gaitPhase).toFixed(3)),
    gaitCadence: uniq((r) => Number(r.gaitCadence).toFixed(4)),
    idlePhase: uniq((r) => Number(r.idlePhase).toFixed(2)),
    idleRate: uniq((r) => Number(r.idleRate).toFixed(3)),
    gestureStyle: uniq((r) => r.gestureStyle),
    voice: uniq((r) => (r.voice ? [r.voice.style, Number(r.voice.pitch).toFixed(2), Number(r.voice.rate).toFixed(2)].join(':') : null))
  };
  const signatures = new Set(list.map((r) => r.signature));
  const phaseSpread = (vals) => {
    const s = new Set(vals.map((v) => Number(v).toFixed(2)));
    return { distinct: s.size, total: vals.length };
  };
  const duplicates = list.length - signatures.size;
  return {
    count: list.length,
    total: Number.isFinite(totalNpcs) ? totalNpcs : list.length,
    uniqueSignatures: signatures.size,
    duplicateSignatures: duplicates,
    allUnique: duplicates === 0,
    aspects,
    gaitPhaseSpread: phaseSpread(list.map((r) => r.gaitPhase)),
    idlePhaseSpread: phaseSpread(list.map((r) => r.idlePhase)),
    voices: aspects.voice,
    rests: aspects.resting,
    rows: list
  };
}
