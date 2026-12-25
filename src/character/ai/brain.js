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
    this.personality = profile.personality || {};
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
    this.needs.energy = clamp01(this.needs.energy + dt * (working ? 0.0008 : 0.006) * (1.1 - (p.stress ?? 0.4) * 0.5));
    const social = (p.sociability ?? 0.5);
    this.needs.social = clamp01(this.needs.social + dt * (0.0016 + social * 0.0028) * (this.currentTask && this.currentTask.kind === 'consult' ? -1.4 : 1));
    // An interrupted employee (a colleague asking for help) is doing social work.
    if (this.serving) {
      this.needs.social = clamp01(this.needs.social - dt * 0.012);
      this.needs.focus = clamp01(this.needs.focus - dt * 0.002);
    }
    if (ctx.time !== undefined) this.lastThink = ctx.time;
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
      recent: this.decisionLog.slice(-5)
    };
  }
}

export { TAU as BRAIN_TAU };
