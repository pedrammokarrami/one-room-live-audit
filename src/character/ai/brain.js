/* =========================================================
   NPC BRAIN — local, utility-based autonomous decision making

   One brain per person. A brain owns identity, profession, personality,
   expertise, knowledge, goals, currentTask, workSchedule, behaviourProfile,
   decisionEngine, memory, relationships and performanceState (the fields the
   mission asks for), and it decides what its body should do next.

   Decisions are made at decision points — arriving at the workstation, finishing
   a task, standing up — not every frame, and they are pure local arithmetic:
   the room stays fully alive with no network. An optional asynchronous planner
   (`setPlanner`) can revise goals at a slow cadence when one is supplied; the
   brain never waits for it and never calls it per frame.
   ========================================================= */
import { tasksFor, taskEffect } from '../tasks/library.js';
import {
  UTILITY_GOALS, ROUTINE_GOALS, routineFor, preferencesFor, emotionFor, awarenessFor,
  scoreGoals, chooseGoal, routineIntent
} from './utility.js';

const clamp01 = (v) => v < 0 ? 0 : v > 1 ? 1 : v;
const TAU = Math.PI * 2;

/* Deterministic RNG (mulberry32): the same employee makes the same decisions
   for the same seed, which keeps the tests reproducible. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  const next = function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.getState = () => a >>> 0;
  next.setState = (state) => { a = state >>> 0; };
  return next;
}

export function hashString(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}

/* Optional higher-level planner. A page can supply one (an LLM endpoint,
   a local model, anything that resolves a promise); without one the brain
   runs entirely on the local utility engine. */
let PLANNER = null;
let PLANNER_CALLS = 0;
export function setPlanner(fn) { PLANNER = typeof fn === 'function' ? fn : null; }
export function plannerInfo() { return { configured: !!PLANNER, calls: PLANNER_CALLS }; }

export class NpcBrain {
  constructor(profile, char, opts = {}) {
    this.profile = profile;
    this.charId = char.id;
    this.seed = opts.seed ?? hashString(profile.id + ':' + char.id);
    this.rng = mulberry32(this.seed);
    // Deterministic utility AI layer (ticket 2ec66f69): its own RNG stream so
    // existing task-selection randomness (and reproducible tests) stay intact.
    this.utilityRng = mulberry32((this.seed ^ 0x9e3779b9) >>> 0);
    this.personality = profile.personality || {};
    this.preferences = preferencesFor(profile);
    this.utility = {
      occupation: profile.profession || 'Staff',
      goal: 'work', scores: [], lastThinkAt: -1e9,
      thinkEvery: 1.1 + this.utilityRng() * 0.9,
      planChanges: 0, interrupts: 0, goalSince: 0, goalHistory: [],
      routineReadyAt: 0, cooldowns: {},
      emotion: { label: 'calm', intensity: 0.3 },
      awareness: { playerNear: false, obstacleNear: false, dangerNear: false, alerted: false, colleagueNearId: null },
      routine: { phase: 'morning', label: 'Morning focus', hour: 9 },
      lastSituation: null, lastReason: null
    };
    this.needs = {
      focus: 0.72 + this.rng() * 0.22,
      energy: 0.78 + this.rng() * 0.18,
      social: 0.18 + this.rng() * 0.42
    };
    this.schedule = profile.schedule || [];
    this.scheduleCycle = this.schedule.reduce((n, s) => n + (s.weight || 1), 0) || 1;
    this.phaseIndex = 0;
    this.tasksDone = 0;
    this.taskIndex = 0;
    this.currentTask = null;
    this.intentSerial = 0;
    this.intent = null;
    this.interruptedIntent = null;
    this.finishedIntentSerials = new Set();
    this.memory = [];
    this.decisions = 0;
    this.decisionLog = [];
    this.cooldowns = {};
    this.performance = Object.assign({ quality: 0.85, tasks: 0, streak: 0, lastResult: null }, profile.performance || {});
    this.relationships = new Map((profile.relationships || []).map(r => [r.id, { id: r.id, kind: r.kind, topic: r.topic, strength: r.strength ?? 0.5, interactions: 0 }]));
    this.llm = { calls: 0, lastPlan: null, plannedAt: -1e9 };
    this.createdAt = 0;
    this.lastThink = -1e9;
    this.consultHost = null;
    this.serving = null;
  }

  /* The work-schedule phase the employee is in: a weighted cycle of named
     phases, each with the kinds of task that belong to it. */
  phase() {
    if (!this.schedule.length) return { label: 'Work', kinds: ['focus', 'review', 'consult'] };
    let n = this.tasksDone % this.scheduleCycle;
    for (const s of this.schedule) {
      n -= (s.weight || 1);
      if (n < 0) return s;
    }
    return this.schedule[0];
  }

  /* Needs drift between decisions: focus drains with work, energy recovers a
     little while standing, social pressure builds. Persona changes the rate. */
  tick(dt, ctx = {}) {
    if (!(dt > 0)) return;
    const p = this.personality;
    const working = !!(this.currentTask && this.currentTask.place === 'desk');
    this.needs.focus = clamp01(this.needs.focus - dt * (working ? 0.0042 : 0.0015) * (0.7 + (p.diligence ?? 0.6) * 0.6));
    this.needs.energy = clamp01(this.needs.energy + dt * (working ? -0.0020 : 0.005) * (1.1 - (p.stress ?? 0.4) * 0.5));
    const social = (p.sociability ?? 0.5);
    this.needs.social = clamp01(this.needs.social + dt * (0.0016 + social * 0.0028) * (this.currentTask && this.currentTask.kind === 'consult' ? -1.4 : 1));
    // An interrupted employee (a colleague asking for help) is doing social work.
    if (this.serving) {
      this.needs.social = clamp01(this.needs.social - dt * 0.012);
      this.needs.focus = clamp01(this.needs.focus - dt * 0.002);
    }
    if (ctx.time !== undefined) this.lastThink = ctx.time;
  }

  /* One think tick of the local utility AI: refresh routine, awareness and
     emotional state, score every goal and pick one with hysteresis. Returns
     the utility state; the runtime reads awareness/emotion to start situational
     reactions and the lab displays the scores. */
  thinkUtility(ctx = {}) {
    const time = ctx.time ?? 0;
    const hour = Number.isFinite(ctx.hour) ? ctx.hour : 9;
    const routine = routineFor(hour, this.profile);
    const awareness = awarenessFor({
      time, selfId: this.charId, self: ctx.self, player: ctx.player, hazard: ctx.hazard,
      obstacles: ctx.obstacles, people: ctx.people, leader: ctx.leader,
      alerted: !!(this.utility.awareness && this.utility.awareness.alerted)
    });
    const emotion = emotionFor(this, { working: !!(this.currentTask && this.currentTask.place === 'desk'), awareness });
    const noise = {};
    for (const g of UTILITY_GOALS) noise[g] = 0.9 + this.utilityRng() * 0.2;
    const scored = scoreGoals({
      profile: this.profile, personality: this.personality, needs: this.needs,
      preferences: this.preferences, emotion, awareness, routine,
      relationships: this.relationships, memory: this.memory, cooldowns: this.utility.cooldowns,
      time, host: ctx.host || null, hasSeat: ctx.hasSeat, noise
    });
    const pick = chooseGoal(scored, {
      previousGoal: this.utility.goal, goalAge: time - this.utility.goalSince,
      hysteresis: 0.86, maxAge: 18
    });
    const prev = this.utility.goal;
    this.utility.routine = routine;
    this.utility.awareness = awareness;
    this.utility.emotion = emotion;
    this.utility.scores = scored;
    this.utility.lastThinkAt = time;
    if (pick.goal && pick.goal.goal !== prev) {
      if (prev) this.utility.planChanges++;
      this.utility.goal = pick.goal.goal;
      this.utility.goalSince = time;
      this.utility.lastReason = prev ? 'rescore' : 'initial';
      this.utility.goalHistory.push({ t: +time.toFixed(1), goal: pick.goal.goal, score: pick.goal.score });
      if (this.utility.goalHistory.length > 16) this.utility.goalHistory.shift();
    }
    return this.utility;
  }

  /* A situational interrupt (danger, obstacle, player proximity, group
     activity) is recorded as an interrupt and a plan change. */
  noteSituation(kind, data = {}) {
    this.utility.interrupts++;
    this.utility.lastSituation = {
      kind, at: +(data.time ?? 0).toFixed(2),
      x: Number.isFinite(data.x) ? +data.x.toFixed(2) : null,
      z: Number.isFinite(data.z) ? +data.z.toFixed(2) : null,
      reason: data.reason || null
    };
    if (data.planChange !== false) this.utility.planChanges++;
    this.memory.push({ kind: 'situation', taskId: 'situation:' + kind, label: 'Situation: ' + kind, at: data.time ?? 0, outcome: 'interrupted' });
    if (this.memory.length > 12) this.memory.shift();
    return this.utility.lastSituation;
  }

  /* ---------- utility scoring ---------- */
  scoreTask(task, ctx) {
    const p = this.personality, n = this.needs;
    let s = task.weight ?? 1;
    switch (task.kind) {
      case 'focus':
        s *= 0.55 + (p.focus ?? 0.6) * 0.6 + n.focus * 0.65;
        break;
      case 'review':
        s *= 0.7 + (p.precision ?? 0.6) * 0.35 + (1 - n.focus) * 0.3;
        break;
      case 'consult':
        s *= 0.5 + (p.sociability ?? 0.5) * 0.85 + n.social * 1.0;
        // A colleague is free: someone who has not consulted in a while will
        // take the opening, so questions between teams actually happen.
        if (ctx.host) {
          const since = (ctx.time ?? 0) - (this.lastConsultAt ?? -1e9);
          s *= 1 + Math.min(2.4, (since + 60) / 60);
        }
        break;
      case 'break':
        s *= 0.3 + (1 - n.energy) * 1.15 + (p.pace ?? 0.6) * 0.2;
        break;
      case 'visit':
        s *= 0.5 + (p.curiosity ?? 0.6) * 0.6 + (1 - n.focus) * 0.25;
        // Wanderlust: the longer since the last walk, the more a person wants
        // to see the rest of the company rather than stay in one pod.
        s *= 1 + Math.min(1.2, ((ctx.time ?? 0) - (this.lastVisitAt ?? 0)) / 90);
        break;
      case 'inspect':
        s *= 0.65 + (p.precision ?? 0.6) * 0.5;
        break;
      default: break;
    }
    const phase = ctx.phase || this.phase();
    if (phase && phase.kinds) s *= phase.kinds.includes(task.kind) ? 1.5 : 0.7;
    // A colleague task is only possible when a colleague is actually available.
    if (task.place === 'colleague' && !ctx.host) s = 0;
    // Relationship pull: employees gravitate to the people they work with.
    if (ctx.host && this.relationships.has(ctx.host.profile && ctx.host.profile.id)) {
      const rel = this.relationships.get(ctx.host.profile.id);
      s *= 1 + rel.strength * 0.45;
    }
    // A workstation task needs the employee's own seat; without one, it is invalid.
    if (task.place === 'desk' && !ctx.hasSeat) s = 0;
    // Cooldown and repetition damping keep a shift from looping one action.
    const cool = this.cooldowns[task.id] || 0;
    if (ctx.time !== undefined && cool > ctx.time) s = 0;
    if (this.currentTask && this.currentTask.id === task.id) s *= 0.6;
    if (this.memory.length && this.memory[this.memory.length - 1].taskId === task.id) s *= 0.55;
    // Utility noise keeps identical people from moving in lockstep.
    s *= 0.88 + this.rng() * 0.24;
    return s;
  }

  /* Choose the next activity. `ctx` provides the room's live facts:
     time, host (an available colleague), hasSeat, resolve(task) for validity.
     Returns an intent object, or null when nothing scores. */
  chooseActivity(ctx = {}) {
    const phase = this.phase();
    const list = tasksFor(this.profile);
    let best = null, bestScore = 0;
    const host = ctx.host || null;
    for (const task of list) {
      if (ctx.resolve && !ctx.resolve(task)) continue;
      const s = this.scoreTask(task, Object.assign({}, ctx, { phase, host }));
      if (s > bestScore) { bestScore = s; best = task; }
    }
    if (!best || bestScore <= 0) {
      // No task wins: a routine goal can still be taken when one scores.
      best = null;
    }
    // Utility routine layer: at a decision point the routine goal chosen by
    // the utility AI (meal, rest, walk, shop, talk, sit, inspect) can win when
    // it outscores work (routine phase, needs, emotion, awareness, memory).
    const util = this.utility;
    if (util && util.goal && ROUTINE_GOALS.includes(util.goal) && util.goal !== 'work' && (ctx.time ?? 0) >= (util.routineReadyAt || 0)) {
      const entry = util.scores.find((s) => s.goal === util.goal);
      const workEntry = util.scores.find((s) => s.goal === 'work');
      const workScore = workEntry ? workEntry.score : 0;
      if (entry && entry.score > Math.max(0.01, workScore, bestScore) * 1.02) {
        const rIntent = routineIntent(util.goal, this, Object.assign({}, ctx, { phaseLabel: phase ? phase.label : 'Work' }));
        if (rIntent) {
          util.cooldowns[util.goal] = (ctx.time ?? 0) + 14 + this.utilityRng() * 10;
          util.routineReadyAt = (ctx.time ?? 0) + 6;
          this.currentTask = rIntent;
          this.decisions++;
          this.decisionLog.push({ t: +(ctx.time ?? 0).toFixed(1), task: rIntent.taskId, kind: rIntent.kind, host: rIntent.hostProfileId, score: +entry.score.toFixed(2), routine: true });
          if (this.decisionLog.length > 40) this.decisionLog.shift();
          this.intent = rIntent;
          if (ctx.time !== undefined) this.lastDecisionAt = ctx.time;
          return rIntent;
        }
      }
    }
    if (!best || bestScore <= 0) return null;
    const dur = best.duration || [30, 50];
    const span = Math.max(1, dur[1] - dur[0]);
    const duration = dur[0] + this.rng() * span;
    const intent = {
      serial: ++this.intentSerial,
      taskId: best.id,
      kind: best.kind,
      place: best.place,
      anim: best.anim,
      label: best.label,
      topic: best.topic || null,
      duration,
      hostId: best.place === 'colleague' && host ? host.id : null,
      hostProfileId: best.place === 'colleague' && host ? (host.profile && host.profile.id) : null,
      phase: phase ? phase.label : 'Work',
      chosenAt: ctx.time ?? 0,
      origin: 'utility-engine',
      allowedPlaces: [best.place],
      allowedPoses: [best.anim || 'Idle'],
      reservationOwner: this.profile ? this.profile.id : null,
      endReason: null
    };
    this.cooldowns[best.id] = (ctx.time ?? 0) + Math.max(4, duration * 0.5);
    this.currentTask = intent;
    this.decisions++;
    this.decisionLog.push({ t: +(ctx.time ?? 0).toFixed(1), task: best.id, kind: best.kind, host: intent.hostProfileId, score: +bestScore.toFixed(2) });
    if (this.decisionLog.length > 40) this.decisionLog.shift();
    this.intent = intent;
    if (ctx.time !== undefined) this.lastDecisionAt = ctx.time;
    return intent;
  }

  /* A canceled task is not successful work. Keep its intent for a later
     decision point; transient dialogue pauses do not call this method at all. */
  interruptTask(intent, ctx = {}) {
    const task = intent || this.currentTask;
    if (!task) return null;
    this.interruptedIntent = Object.assign({}, task, {
      interruptedAt: ctx.time ?? 0, interruptReason: ctx.reason || 'interrupted',
      endReason: 'cancelled', outcome: 'cancelled', remaining: ctx.remaining ?? task.remaining ?? null
    });
    if (!intent || !this.currentTask || this.currentTask.serial === task.serial) this.currentTask = null;
    this.workingAt = false;
    this.intent = this.interruptedIntent;
    this.performance.lastResult = 'Interrupted: ' + (task.label || task.taskId || 'task');
    return this.interruptedIntent;
  }

  /* A failed task is not completed and not resumable: it is recorded with its
     reason and leaves the temporary reservation released. */
  failTask(intent, ctx = {}) {
    const task = intent || this.currentTask;
    if (!task) return null;
    const failed = Object.assign({}, task, {
      failedAt: ctx.time ?? 0, failReason: ctx.reason || 'failed', endReason: 'failed', outcome: 'failed'
    });
    if (!intent || !this.currentTask || this.currentTask.serial === task.serial) this.currentTask = null;
    if (this.interruptedIntent && this.interruptedIntent.serial === task.serial) this.interruptedIntent = null;
    this.finishedIntentSerials.add(task.serial);
    if (this.finishedIntentSerials.size > 120) this.finishedIntentSerials.delete(this.finishedIntentSerials.values().next().value);
    this.workingAt = false;
    this.intent = null;
    this.performance.lastResult = 'Failed: ' + (task.label || task.taskId || 'task');
    this.memory.push({ taskId: task.taskId, label: task.label, at: ctx.time ?? 0, kind: task.kind, outcome: 'failed', reason: failed.failReason });
    if (this.memory.length > 12) this.memory.shift();
    return failed;
  }

  takeInterruptedTask(ctx = {}) {
    const task = this.interruptedIntent;
    if (!task) return null;
    if (ctx.resolve && !ctx.resolve(task)) { this.interruptedIntent = null; return null; }
    this.interruptedIntent = null;
    const resumed = Object.assign({}, task, {
      resumedAt: ctx.time ?? 0, endReason: null, outcome: null,
      allowedPlaces: task.allowedPlaces || [task.place],
      reservationOwner: task.reservationOwner || (this.profile ? this.profile.id : null)
    });
    this.currentTask = resumed;
    this.intent = resumed;
    return resumed;
  }

  /* Called when the body reaches the task's place, and again when it finishes. */
  beginTask(intent) {
    if (!intent) return;
    this.currentTask = intent;
    this.workingAt = true;
  }

  completeTask(intent, ctx = {}) {
    const task = intent || this.currentTask;
    if (!task) return false;
    if (task.serial !== undefined && this.finishedIntentSerials.has(task.serial)) return false;
    if (task.serial !== undefined) {
      this.finishedIntentSerials.add(task.serial);
      if (this.finishedIntentSerials.size > 120) this.finishedIntentSerials.delete(this.finishedIntentSerials.values().next().value);
    }
    const eff = taskEffect(task);
    this.needs.focus = clamp01(this.needs.focus + (eff.focus || 0));
    this.needs.energy = clamp01(this.needs.energy + (eff.energy || 0));
    this.needs.social = clamp01(this.needs.social + (eff.social || 0));
    this.performance.tasks++;
    this.tasksDone++;
    const quality = 0.82 + (this.personality.diligence ?? 0.6) * 0.12 + (this.personality.precision ?? 0.6) * 0.08;
    this.performance.quality = +(this.performance.quality * 0.85 + Math.min(1, quality) * 0.15).toFixed(3);
    this.performance.streak = task.kind === 'break' ? 0 : this.performance.streak + 1;
    this.performance.lastResult = task.label;
    this.performance.note = task.label;
    this.memory.push({ taskId: task.taskId, label: task.label, at: ctx.time ?? 0, kind: task.kind, host: task.hostProfileId || null });
    if (this.memory.length > 12) this.memory.shift();
    if (task.hostProfileId && this.relationships.has(task.hostProfileId)) {
      const rel = this.relationships.get(task.hostProfileId);
      rel.interactions++;
      rel.strength = Math.min(1, rel.strength + 0.03);
    }
    if (task.kind === 'visit') this.lastVisitAt = ctx.time ?? 0;
    if (task.kind === 'consult') this.lastConsultAt = ctx.time ?? 0;
    this.workingAt = false;
    this.intent = null;
    this.currentTask = null;
    this.interruptedIntent = null;
    const done = Object.assign({}, task, { endReason: 'completed', outcome: 'completed', completedAt: ctx.time ?? 0 });
    this.lastCompleted = done;
    return true;
  }

  remember(kind, data) {
    this.memory.push(Object.assign({ kind, at: data && data.time }, data));
    if (this.memory.length > 12) this.memory.shift();
  }

  relationshipSnapshot() {
    return [...this.relationships.values()].map(r => ({ id: r.id, kind: r.kind, topic: r.topic, strength: +r.strength.toFixed(2), interactions: r.interactions }));
  }

  /* Optional slow planner. At most once every two minutes of room time, and
     only when the page supplied one; a failure leaves local behaviour intact. */
  async requestPlan(ctx = {}) {
    if (!PLANNER) return null;
    const now = ctx.time ?? 0;
    if (now - this.llm.plannedAt < 120) return null;
    this.llm.plannedAt = now;
    this.llm.calls++; PLANNER_CALLS++;
    try {
      const plan = await PLANNER({ profile: this.profile, needs: this.needs, performance: this.performance, room: ctx.room || {}, time: now });
      if (plan && Array.isArray(plan.goals)) { this.profile.goals = plan.goals; this.llm.lastPlan = plan; }
      return plan;
    } catch (e) {
      this.llm.lastPlan = { error: String(e && e.message ? e.message : e) };
      return null;
    }
  }

  summary() {
    const task = this.currentTask;
    return {
      id: this.profile.id,
      name: this.profile.name,
      profession: this.profile.profession,
      support: !!this.profile.support,
      employee: !this.profile.support,
      phase: this.phase() ? this.phase().label : 'Work',
      needs: { focus: +this.needs.focus.toFixed(2), energy: +this.needs.energy.toFixed(2), social: +this.needs.social.toFixed(2) },
      task: task ? { id: task.taskId, label: task.label, kind: task.kind, place: task.place, host: task.hostProfileId || null, phase: task.phase } : null,
      last: this.memory.length ? this.memory[this.memory.length - 1].label : null,
      decisions: this.decisions,
      tasksDone: this.tasksDone,
      performance: { quality: +(this.performance.quality || 0).toFixed(3), tasks: this.performance.tasks, note: this.performance.note || '' },
      relationships: this.relationshipSnapshot(),
      llm: { calls: this.llm.calls, planned: !!this.llm.lastPlan },
      utility: {
        goal: this.utility.goal, occupation: this.utility.occupation,
        emotion: this.utility.emotion, awareness: this.utility.awareness,
        routine: { phase: this.utility.routine.phase, label: this.utility.routine.label, hour: this.utility.routine.hour },
        planChanges: this.utility.planChanges, interrupts: this.utility.interrupts,
        lastSituation: this.utility.lastSituation || null,
        top: this.utility.scores.slice(0, 3).map((s) => ({ goal: s.goal, score: s.score })),
        preferences: this.preferences,
        history: this.utility.goalHistory.slice(-4)
      },
      recent: this.decisionLog.slice(-5)
    };
  }
}

export { TAU as BRAIN_TAU };
