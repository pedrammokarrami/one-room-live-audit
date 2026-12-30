/* =========================================================
   LOCAL UTILITY AI — routines, emotions, awareness and goal scoring
   (ticket 2ec66f69)

   Deterministic arithmetic only: no network, no generative inference. Every
   NPC scores a small set of goals each think tick from its own personality,
   needs, daily routine, occupation/activity preferences, relationships,
   emotional state, situational awareness, memory and cooldowns. The highest
   score wins with a hysteresis band so people do not flip-flop between goals.

   Goals:
     routine    work, inspect, talk, walk, shop, eat, rest, sit
     reaction   alert, shelter, follow, greet   (executed by a situation state)

   Everything here is pure (no three.js, no runtime import) so the room, the
   brain and the Character Lab all run the same scoring code.
   ========================================================= */

export const UTILITY_GOALS = ['work', 'inspect', 'talk', 'walk', 'shop', 'eat', 'rest', 'sit', 'follow', 'alert', 'shelter', 'greet'];
export const ROUTINE_GOALS = ['work', 'inspect', 'talk', 'walk', 'shop', 'eat', 'rest', 'sit'];
export const REACTION_GOALS = ['follow', 'alert', 'shelter', 'greet'];

export const ROUTINE_PHASES = [
  { id: 'morning', label: 'Morning focus', start: 9, end: 11.5, weights: { work: 1.35, inspect: 0.9, talk: 0.8, walk: 0.6, shop: 0.4, eat: 0.45, rest: 0.5, sit: 0.55 } },
  { id: 'lunch', label: 'Lunch break', start: 11.5, end: 13, weights: { work: 0.55, inspect: 0.5, talk: 1.1, walk: 0.9, shop: 1.25, eat: 2.6, rest: 1.1, sit: 1.0 } },
  { id: 'afternoon', label: 'Afternoon focus', start: 13, end: 15.5, weights: { work: 1.35, inspect: 0.95, talk: 0.85, walk: 0.55, shop: 0.4, eat: 0.5, rest: 0.5, sit: 0.6 } },
  { id: 'break', label: 'Afternoon break', start: 15.5, end: 16.25, weights: { work: 0.8, inspect: 0.6, talk: 1.2, walk: 1.0, shop: 1.0, eat: 1.1, rest: 1.35, sit: 1.1 } },
  { id: 'wrap', label: 'Wrap-up', start: 16.25, end: 18, weights: { work: 1.1, inspect: 0.9, talk: 0.95, walk: 0.6, shop: 0.45, eat: 0.4, rest: 0.75, sit: 0.7 } }
];
const NIGHT_WEIGHTS = { work: 0.8, inspect: 0.5, talk: 0.5, walk: 0.6, shop: 0.3, eat: 0.6, rest: 1.25, sit: 1.05 };

export const GOAL_LABELS = {
  work: 'Work at the workstation',
  inspect: 'Inspect the workspace',
  talk: 'Check in with a colleague',
  walk: 'Walk the floor',
  shop: 'Check supplies',
  eat: 'Eat / take lunch',
  rest: 'Rest',
  sit: 'Sit down for a moment',
  follow: 'Follow a colleague',
  alert: 'Alert others',
  shelter: 'Seek shelter',
  greet: 'Greet the visitor'
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const clamp01 = (v) => clamp(v, 0, 1);

/* A routine phase for a room-clock hour (0–24). */
export function routineFor(hour, profile = null) {
  const h = ((Number.isFinite(hour) ? hour : 9) % 24 + 24) % 24;
  for (const phase of ROUTINE_PHASES) {
    if (h >= phase.start && h < phase.end) return { phase: phase.id, label: phase.label, hour: +h.toFixed(2), weights: Object.assign({}, phase.weights) };
  }
  const night = h < 9 || h >= 18;
  return { phase: night ? 'evening' : 'early', label: night ? 'Evening' : 'Early start', hour: +h.toFixed(2), weights: Object.assign({}, NIGHT_WEIGHTS) };
}

/* Activity preferences from personality + occupation/profession. */
export function preferencesFor(profile) {
  const p = (profile && profile.personality) || {};
  const role = String((profile && profile.id) || '') + ' ' + String((profile && profile.profession) || '');
  const pref = {
    work: 0.85 + (p.diligence ?? 0.6) * 0.45 + (p.focus ?? 0.6) * 0.3,
    inspect: 0.45 + (p.precision ?? 0.6) * 0.55 + (p.curiosity ?? 0.6) * 0.15,
    talk: 0.4 + (p.sociability ?? 0.5) * 0.9 + (p.empathy ?? 0.5) * 0.2,
    walk: 0.35 + (p.curiosity ?? 0.6) * 0.45 + (p.pace ?? 0.6) * 0.35,
    shop: 0.25 + (p.creativity ?? 0.5) * 0.45 + (p.curiosity ?? 0.6) * 0.25,
    eat: 0.3 + (p.pace ?? 0.6) * 0.1 + (p.stress ?? 0.35) * 0.15,
    rest: 0.28 + (1 - (p.pace ?? 0.6)) * 0.35 + (p.stress ?? 0.35) * 0.3,
    sit: 0.3 + (1 - (p.pace ?? 0.6)) * 0.4
  };
  if (/support|assistant|analyst|coordinator|partner|intern/.test(role)) { pref.talk += 0.15; pref.walk += 0.15; pref.shop += 0.1; }
  if (/engineer|researcher|scientist|security|qa/.test(role)) { pref.work += 0.12; pref.inspect += 0.12; pref.talk -= 0.05; }
  if (/manager|lead|ceo|cfo|chief|director|head/.test(role)) { pref.talk += 0.18; pref.walk += 0.08; }
  if (/designer|artist|marketing|brand|content/.test(role)) { pref.shop += 0.15; pref.inspect += 0.08; pref.walk += 0.08; }
  for (const k of Object.keys(pref)) pref[k] = +clamp(pref[k], 0.15, 1.6).toFixed(3);
  return pref;
}

/* Emotional state derived from needs, personality and awareness. */
export function emotionFor(brain, ctx = {}) {
  const n = (brain && brain.needs) || { focus: 0.6, energy: 0.7, social: 0.4 };
  const p = (brain && brain.personality) || {};
  const a = ctx.awareness || {};
  if (a.dangerNear) {
    const d = Number.isFinite(a.dangerDist) ? a.dangerDist : 8;
    return { label: d < 4.5 ? 'alert' : 'uneasy', intensity: +clamp(0.9 - d * 0.04, 0.45, 0.95).toFixed(2) };
  }
  if (n.energy < 0.3) return { label: 'tired', intensity: +clamp((0.3 - n.energy) / 0.3, 0.2, 1).toFixed(2) };
  if ((p.stress ?? 0.35) > 0.55 && n.focus < 0.35) return { label: 'stressed', intensity: +clamp((0.55 - n.focus) + 0.2, 0.2, 0.9).toFixed(2) };
  if (n.social > 0.72) return { label: 'social', intensity: +clamp((n.social - 0.5) * 2, 0.2, 0.9).toFixed(2) };
  if (a.obstacleNear) return { label: 'cautious', intensity: 0.45 };
  if (ctx.working || n.focus > 0.72) return { label: 'focused', intensity: +clamp(n.focus, 0.3, 0.95).toFixed(2) };
  if ((p.curiosity ?? 0.5) > 0.75 && !ctx.working) return { label: 'curious', intensity: 0.5 };
  if (n.social > 0.5) return { label: 'social', intensity: +clamp((n.social - 0.3) * 1.2, 0.2, 0.7).toFixed(2) };
  return { label: 'calm', intensity: 0.3 };
}

/* Situational awareness snapshot for one think tick. */
export function awarenessFor(input = {}) {
  const self = input.self || null;
  const a = {
    time: input.time ?? 0,
    playerNear: false, playerDist: null,
    obstacleNear: false, obstacleDist: null,
    dangerNear: false, dangerDist: null,
    colleagueNearId: null, colleagueDist: null,
    leaderId: input.leaderId ?? null, leaderDist: null,
    alerted: !!input.alerted
  };
  if (!self) return a;
  if (input.player) {
    a.playerDist = +Math.hypot(input.player.x - self.x, input.player.z - self.z).toFixed(2);
    a.playerNear = a.playerDist <= 1.15;
  }
  if (input.hazard && Number.isFinite(input.hazard.x)) {
    const hd = Math.hypot(input.hazard.x - self.x, input.hazard.z - self.z);
    a.dangerDist = +hd.toFixed(2);
    a.dangerNear = hd <= (Number.isFinite(input.hazard.radius) ? input.hazard.radius : 2.5) + 2.5;
  }
  if (Array.isArray(input.obstacles) && input.obstacles.length) {
    let best = Infinity;
    for (const o of input.obstacles) {
      const d = Math.hypot(o.x - self.x, o.z - self.z);
      if (d < best) best = d;
    }
    if (Number.isFinite(best)) {
      a.obstacleDist = +best.toFixed(2);
      a.obstacleNear = best <= 1.05;
    }
  }
  if (Array.isArray(input.people)) {
    let best = Infinity, id = null;
    for (const o of input.people) {
      if (!o || o.id === input.selfId) continue;
      const d = Math.hypot(o.x - self.x, o.z - self.z);
      if (d < best) { best = d; id = o.id; }
    }
    if (id !== null) { a.colleagueNearId = id; a.colleagueDist = +best.toFixed(2); }
  }
  if (input.leader && Number.isFinite(input.leader.x)) {
    a.leaderId = input.leader.id ?? a.leaderId;
    a.leaderDist = +Math.hypot(input.leader.x - self.x, input.leader.z - self.z).toFixed(2);
  }
  return a;
}

/* Score every goal for one NPC. ctx:
   { profile, personality, needs, preferences, emotion, awareness, routine,
     relationships, memory, cooldowns, time, host (available colleague), hasSeat,
     noise: { goal: factor } } -> sorted [{ goal, label, score, factors }] */
export function scoreGoals(ctx = {}) {
  const p = ctx.personality || {};
  const n = ctx.needs || { focus: 0.6, energy: 0.7, social: 0.4 };
  const pref = ctx.preferences || {};
  const emo = ctx.emotion || { label: 'calm', intensity: 0.3 };
  const A = ctx.awareness || {};
  const routine = ctx.routine || { weights: {} };
  const weights = routine.weights || {};
  const time = ctx.time ?? 0;
  const noise = ctx.noise || {};
  const rels = ctx.relationships;
  const relWith = (id) => {
    if (!id || !rels) return 0;
    if (typeof rels.get === 'function') { const r = rels.get(id); return r ? (r.strength ?? 0) : 0; }
    const r = Array.isArray(rels) ? rels.find((x) => x && x.id === id) : null;
    return r ? (r.strength ?? 0) : 0;
  };
  const recentRoutine = (ctx.memory || []).slice(-3).filter((m) => m && typeof m.taskId === 'string' && m.taskId.indexOf('routine:') === 0).length;
  const lastMemoryTask = ctx.memory && ctx.memory.length ? ctx.memory[ctx.memory.length - 1].taskId : null;
  const out = [];
  for (const goal of UTILITY_GOALS) {
    const base = goal === 'work' ? (pref.work ?? 1)
      : (goal === 'shelter' || goal === 'alert') ? 1.4
        : goal === 'greet' ? 4.2
          : goal === 'follow' ? 0.9
            : (pref[goal] ?? 0.4);
    let need = 1, routineK = 1, emoK = 1, awareK = 1, relK = 1, memK = 1, avail = 1;
    switch (goal) {
      case 'work':
        need = 0.55 + n.focus * 0.8 + (p.diligence ?? 0.6) * 0.2;
        break;
      case 'inspect':
        need = 0.45 + (p.precision ?? 0.6) * 0.45 + (p.curiosity ?? 0.6) * 0.25;
        break;
      case 'talk':
        need = 0.35 + n.social * 1.25 + (1 - n.focus) * 0.2;
        avail = ctx.host ? 1.15 : 0.35;
        if (ctx.host && ctx.host.profile) relK = 1 + relWith(ctx.host.profile.id) * 0.6;
        break;
      case 'walk':
        need = 0.4 + (1 - n.focus) * 0.45 + (p.curiosity ?? 0.6) * 0.3;
        break;
      case 'shop':
        need = 0.35 + (p.curiosity ?? 0.6) * 0.5 + (p.creativity ?? 0.5) * 0.35;
        break;
      case 'eat':
        need = 0.35 + (1 - n.energy) * 1.15 + (1 - n.social) * 0.1;
        break;
      case 'rest':
        need = 0.35 + (1 - n.energy) * 1.25 + (p.stress ?? 0.35) * 0.4;
        break;
      case 'sit':
        need = 0.5 + (1 - n.energy) * 0.6 + (1 - (p.pace ?? 0.6)) * 0.3;
        break;
      case 'greet':
        need = 0.6 + (p.sociability ?? 0.5) * 0.5;
        avail = A.playerNear ? 1 : 0.04;
        break;
      case 'alert':
        need = 0.75 + (p.sociability ?? 0.5) * 0.5 + (1 - (p.stress ?? 0.35)) * 0.2;
        avail = A.dangerNear ? (A.colleagueNearId ? 1 : 0.25) : 0.04;
        break;
      case 'shelter':
        need = 0.8 + (p.stress ?? 0.35) * 0.6 + (1 - (p.curiosity ?? 0.6)) * 0.15;
        avail = A.dangerNear ? 1 : 0.04;
        break;
      case 'follow':
        need = 0.65 + (p.sociability ?? 0.5) * 0.5;
        avail = A.leaderId ? 1 : 0.04;
        if (A.leaderId) relK = 1 + relWith(A.leaderId) * 0.5;
        break;
      default: break;
    }
    if (ROUTINE_GOALS.includes(goal)) {
      routineK = weights[goal] ?? 0.8;
      emoK = 1;
      if (emo.label === 'tired') emoK = ['rest', 'eat', 'sit'].includes(goal) ? 3.2 : (goal === 'work' ? 0.25 : 0.7);
      else if (emo.label === 'stressed') emoK = ['rest', 'walk'].includes(goal) ? 1.3 : (goal === 'work' ? 0.8 : 1);
      else if (emo.label === 'social') emoK = goal === 'talk' ? 2.0 : 1;
      else if (emo.label === 'focused') emoK = goal === 'work' ? 1.35 : 1;
      else if (emo.label === 'curious') emoK = ['walk', 'shop', 'inspect'].includes(goal) ? 1.35 : 1;
      else if (emo.label === 'alert' || emo.label === 'uneasy') emoK = goal === 'work' ? 0.75 : 1;
      if (recentRoutine > 0) memK = goal === 'work' ? 1.12 : Math.pow(0.72, recentRoutine);
    } else {
      emoK = 1;
      if ((emo.label === 'alert' || emo.label === 'uneasy') && (goal === 'shelter' || goal === 'alert')) emoK = 1.4;
      if (emo.label === 'calm' && goal === 'follow') emoK = 1.05;
    }
    if (lastMemoryTask === 'routine:' + goal) memK *= 0.55;
    const cool = (ctx.cooldowns && ctx.cooldowns[goal]) || 0;
    if (cool > time) memK *= 0.05;
    const factorNoise = noise[goal] ?? 1;
    const raw = base * need * routineK * emoK * awareK * relK * avail;
    const score = clamp(raw * memK * factorNoise, 0, 12);
    out.push({
      goal, label: GOAL_LABELS[goal] || goal,
      score: +(Math.max(0, score)).toFixed(4),
      factors: {
        base: +base.toFixed(3), need: +need.toFixed(3), routine: +routineK.toFixed(3),
        emotion: +emoK.toFixed(3), relationship: +relK.toFixed(3), availability: +avail.toFixed(3),
        memory: +memK.toFixed(3), noise: +factorNoise.toFixed(3)
      }
    });
  }
  out.sort((a, b) => b.score - a.score || UTILITY_GOALS.indexOf(a.goal) - UTILITY_GOALS.indexOf(b.goal));
  return out;
}

/* Pick with a hysteresis band around the previous goal. */
export function chooseGoal(scored, opts = {}) {
  const best = scored && scored.length ? scored[0] : null;
  if (!best) return { goal: null, changed: false };
  const prev = opts.previousGoal || null;
  const age = opts.goalAge ?? 0;
  const maxAge = opts.maxAge ?? 18;
  if (prev && prev !== best.goal && age < maxAge) {
    const prevEntry = scored.find((s) => s.goal === prev);
    if (prevEntry && prevEntry.score > 0 && prevEntry.score >= best.score * (opts.hysteresis ?? 0.86)) {
      return { goal: prevEntry, changed: false };
    }
  }
  return { goal: best, changed: best.goal !== prev };
}

/* Routine intent executed by the existing behaviour states (walkTo → perform →
   returnHome). Places stay within the ones the room already knows. */
export function routineIntent(goal, brain, ctx = {}) {
  const host = ctx.host || null;
  const configs = {
    inspect: { place: 'station', anim: 'Interact', label: 'Inspecting the workspace', duration: [5, 8], needs: { focus: 0.04, energy: 0.02, social: 0.02 } },
    walk: { place: 'plaza', anim: 'Idle', label: 'Walking the floor to clear my head', duration: [6, 10], needs: { focus: 0.08, energy: 0.05, social: 0.08 } },
    shop: { place: 'plaza', anim: 'Interact', label: 'Checking supplies at the studio', duration: [5, 9], needs: { focus: 0.04, energy: 0.1, social: 0.04 } },
    sit: { place: 'lounge', anim: 'Idle', label: 'Sitting down for a moment', duration: [6, 10], needs: { energy: 0.14, focus: 0.04, social: 0.02 } },
    eat: { place: 'lounge', anim: 'Idle', label: 'Taking a lunch break', duration: [8, 14], needs: { energy: 0.3, focus: 0.08, social: 0.06 } },
    talk: { place: host ? 'colleague' : 'plaza', anim: 'Talk', label: 'Checking in with a colleague', duration: [6, 10], needs: { social: -0.25, focus: 0.02, energy: 0.04 }, topic: 'catches up between tasks' },
    rest: { place: 'lounge', anim: 'Idle', label: 'Resting for a moment', duration: [7, 12], needs: { energy: 0.26, focus: 0.08, social: 0.02 } }
  };
  const cfg = configs[goal];
  if (!cfg) return null;
  const dur = cfg.duration;
  const span = Math.max(1, dur[1] - dur[0]);
  const rng = brain && brain.utilityRng ? brain.utilityRng() : 0.5;
  const duration = dur[0] + rng * span;
  const place = cfg.place;
  const phase = ctx.phaseLabel || (brain && brain.phase ? (brain.phase() || {}).label : 'Work');
  return {
    serial: ++brain.intentSerial,
    taskId: 'routine:' + goal,
    kind: goal,
    place,
    anim: cfg.anim,
    label: cfg.label,
    topic: cfg.topic || null,
    duration,
    hostId: place === 'colleague' && host ? host.id : null,
    hostProfileId: place === 'colleague' && host && host.profile ? host.profile.id : null,
    phase,
    chosenAt: ctx.time ?? 0,
    origin: 'utility-engine',
    routine: true,
    needs: cfg.needs,
    allowedPlaces: [place],
    allowedPoses: [cfg.anim || 'Idle'],
    reservationOwner: brain && brain.profile ? brain.profile.id : null,
    endReason: null
  };
}

export function describeScores(scored, limit = 4) {
  return (scored || []).slice(0, limit).map((s) => ({ goal: s.goal, label: s.label, score: s.score, factors: s.factors }));
}
