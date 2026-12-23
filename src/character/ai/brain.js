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
import { archetypeFor, rulesFor } from './intelligence.js';
import { appearanceSignature } from '../roster.js';
import { loadNpcState, saveNpcState } from '../storage.js';

const clamp01 = (v) => v < 0 ? 0 : v > 1 ? 1 : v;
const TAU = Math.PI * 2;

/* Deterministic RNG (mulberry32): the same employee makes the same decisions
   for the same seed, which keeps the tests reproducible. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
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
    this.archetype = archetypeFor(profile);
    this.rules = rulesFor(profile);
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
    this.memory = [];
    this.decisions = 0;
    this.decisionLog = [];
    this.cooldowns = {};
    this.performance = Object.assign({ quality: 0.85, tasks: 0, failed: 0, streak: 0, lastResult: null }, profile.performance || {});
    this.relationships = new Map((profile.relationships || []).map(r => [r.id, { id: r.id, kind: r.kind, topic: r.topic, strength: r.strength ?? 0.5, interactions: 0 }]));
    this.llm = { calls: 0, lastPlan: null, plannedAt: -1e9 };
    this.createdAt = 0;
    this.lastThink = -1e9;
    this.consultHost = null;
    this.serving = null;
    // Mission 05: continuity, blockers, hand-offs, progress reporting and
    // the timing of the decision engine itself.
    this.restored = false;
    this.blockers = [];
    this.handoffs = [];
    this.progressLog = [];
    this.progress = {
      planned: 0, started: 0, completed: 0, failed: 0,
      blocked: 0, resolved: 0, interruptions: 0, handoffs: 0
    };
    this.blockerSerial = 0;
    this.decisionMs = 0;
    this.decisionSamples = 0;
    this._restore();
  }

  /* Reload the important state this person wrote in this browser: finished
     work, memories, colleague relationships, blockers and progress. The
     profile itself (identity, persona, personality, rules) is authored in
     the roster and never read from storage, so an edited roster always wins
     over an old record. A malformed or foreign record is ignored. */
  _restore() {
    const saved = loadNpcState(this.profile.id);
    if (!saved) return;
    if (saved.profession && saved.profession !== this.profile.profession) return;
    if (saved.name && saved.name !== this.profile.name) return;
    this.restored = true;
    if (Array.isArray(saved.memory)) this.memory = saved.memory.slice(-12);
    if (Array.isArray(saved.blockers)) this.blockers = saved.blockers.slice(-8);
    if (Array.isArray(saved.handoffs)) this.handoffs = saved.handoffs.slice(-16);
    if (Array.isArray(saved.progressLog)) this.progressLog = saved.progressLog.slice(-32);
    if (saved.progress) {
      for (const key of Object.keys(this.progress)) {
        if (Number.isFinite(saved.progress[key])) this.progress[key] = saved.progress[key];
      }
    }
    if (Number.isFinite(saved.tasksDone)) this.tasksDone = saved.tasksDone;
    if (Number.isFinite(saved.decisions)) this.decisions = saved.decisions;
    if (Number.isFinite(saved.intentSerial)) this.intentSerial = saved.intentSerial;
    if (Number.isFinite(saved.lastVisitAt)) this.lastVisitAt = saved.lastVisitAt;
    if (Number.isFinite(saved.blockerSerial)) this.blockerSerial = saved.blockerSerial;
    if (saved.needs) {
      for (const key of ['focus', 'energy', 'social']) {
        if (Number.isFinite(saved.needs[key])) this.needs[key] = clamp01(saved.needs[key]);
      }
    }
    if (saved.performance) {
      this.performance.quality = Number.isFinite(saved.performance.quality) ? saved.performance.quality : this.performance.quality;
      this.performance.tasks = Number.isFinite(saved.performance.tasks) ? saved.performance.tasks : this.performance.tasks;
      this.performance.streak = Number.isFinite(saved.performance.streak) ? saved.performance.streak : this.performance.streak;
      if (saved.performance.lastResult) this.performance.lastResult = saved.performance.lastResult;
      if (saved.performance.note) this.performance.note = saved.performance.note;
    }
    if (Array.isArray(saved.relationships)) {
      for (const r of saved.relationships) {
        if (!r || !r.id) continue;
        if (this.relationships.has(r.id)) {
          const rel = this.relationships.get(r.id);
          rel.interactions = Number.isFinite(r.interactions) ? r.interactions : rel.interactions;
          rel.strength = Number.isFinite(r.strength) ? clamp01(r.strength) : rel.strength;
        } else {
          this.relationships.set(r.id, {
            id: r.id, kind: r.kind || 'peer', topic: r.topic || '', strength: clamp01(r.strength ?? 0.5),
            interactions: Number.isFinite(r.interactions) ? r.interactions : 0
          });
        }
      }
    }
  }

  /* Write this person's state to the local store (no network). Called at
     meaningful events — a completed task, a blocker, a hand-off, an
     interruption — never per frame. */
  persist() {
    if (!this.profile || !this.profile.id) return false;
    return saveNpcState(this.profile.id, {
      name: this.profile.name,
      profession: this.profile.profession,
      archetype: this.profile.archetype || null,
      personaSignature: appearanceSignature(this.profile.persona),
      tasksDone: this.tasksDone,
      decisions: this.decisions,
      intentSerial: this.intentSerial,
      lastVisitAt: this.lastVisitAt ?? 0,
      blockerSerial: this.blockerSerial,
      needs: { focus: this.needs.focus, energy: this.needs.energy, social: this.needs.social },
      performance: {
        quality: this.performance.quality, tasks: this.performance.tasks,
        streak: this.performance.streak, lastResult: this.performance.lastResult,
        note: this.performance.note
      },
      memory: this.memory.slice(-12),
      relationships: this.relationshipSnapshot(),
      blockers: this.blockers.slice(-8),
      handoffs: this.handoffs.slice(-16),
      progressLog: this.progressLog.slice(-32),
      progress: Object.assign({}, this.progress)
    });
  }

  /* A progress report: the room's live log and the acceptance tests read
     these, and the important ones are stored for after a reload. */
  reportProgress(status, data = {}) {
    const entry = {
      t: +(data.time ?? 0).toFixed(1), profile: this.profile.id, name: this.profile.name,
      profession: this.profile.profession, status, taskId: data.taskId || null,
      label: data.label || null, kind: data.kind || null, note: data.note || null
    };
    this.progressLog.push(entry);
    if (this.progressLog.length > 32) this.progressLog.shift();
    return entry;
  }

  successNote() {
    return (this.rules && this.rules.successCriteria) || 'task completed';
  }

  failureNote(task, reason) {
    const modes = (this.rules && this.rules.failureModes) || [];
    const mode = reason || modes[0] || 'task interrupted';
    return mode + (task && task.label ? ': ' + task.label : '');
  }

  /* How long this person answers a colleague before returning to work. */
  responseDuration(base = 7.5) {
    const ruleScale = this.rules ? (this.rules.responseScale ?? 1) : 1;
    const archScale = this.archetype ? (this.archetype.answerScale ?? 1) : 1;
    return Math.max(4, Math.min(14, base * ruleScale * archScale));
  }

  /* A blocker keeps the person from finishing a task. It is recorded with
     the task and reason, reported as progress, remembered, and stored so
     that the same blocker is still known after a reload. */
  blockTask(intent, reason, ctx = {}) {
    const task = intent || this.currentTask;
    if (!task) return null;
    const blocker = {
      id: ++this.blockerSerial, taskId: task.taskId || task.id || null,
      label: task.label || null, reason: reason || 'blocked',
      at: +(ctx.time ?? 0).toFixed(1), resolved: false, by: null
    };
    this.blockers.push(blocker);
    if (this.blockers.length > 8) this.blockers.shift();
    this.progress.blocked++;
    this.reportProgress('blocked', {
      time: ctx.time ?? 0, taskId: blocker.taskId, label: blocker.label,
      kind: task.kind, note: this.failureNote(task, reason)
    });
    this.remember('blocker', { time: ctx.time ?? 0, taskId: blocker.taskId, reason: blocker.reason });
    this.persist();
    return blocker;
  }

  /* The colleague answered and the blocked task can continue: the blocker
     is resolved, the exchange is remembered and reported. */
  resolveBlocker(byProfileId, ctx = {}) {
    let blocker = null;
    for (let i = this.blockers.length - 1; i >= 0; i--) {
      if (!this.blockers[i].resolved) { blocker = this.blockers[i]; break; }
    }
    if (!blocker) return null;
    blocker.resolved = true;
    blocker.by = byProfileId || null;
    blocker.resolvedAt = +(ctx.time ?? 0).toFixed(1);
    this.progress.resolved++;
    this.reportProgress('resumed', {
      time: ctx.time ?? 0, taskId: blocker.taskId, label: blocker.label,
      note: 'resolved with ' + (byProfileId || 'a colleague') + '; continuing the task'
    });
    this.remember('help-received', { time: ctx.time ?? 0, taskId: blocker.taskId, by: byProfileId || null });
    this.persist();
    return blocker;
  }

  /* A task interruption (a colleague's request answered while working, or
     a blocked walk) is visible in the shift report and the stored memory. */
  interruptTask(reason, ctx = {}) {
    const task = this.currentTask || this.intent;
    this.progress.interruptions++;
    this.reportProgress('interrupted', {
      time: ctx.time ?? 0, taskId: task ? (task.taskId || task.id) : null,
      label: task ? task.label : null, kind: task ? task.kind : null,
      note: reason || 'interrupted by a colleague'
    });
    this.remember('interrupted', { time: ctx.time ?? 0, taskId: task ? (task.taskId || task.id) : null, reason: reason || 'interrupted' });
    this.persist();
    return true;
  }

  /* Work handed from this employee to the colleague they just spoke with
     (a defect report, a tolerance stack, a design critique): recorded as a
     hand-off event and progress report, not a silent conversation end. */
  handoffTask(intent, host, ctx = {}) {
    const task = intent || this.currentTask;
    if (!task || !host || !host.profile) return null;
    const entry = {
      from: this.profile.id, to: host.profile.id, at: +(ctx.time ?? 0).toFixed(1),
      taskId: task.taskId || task.id || null, label: task.label || null,
      note: (this.rules && this.rules.handoff) || 'hands the work to the colleague'
    };
    this.handoffs.push(entry);
    if (this.handoffs.length > 16) this.handoffs.shift();
    this.progress.handoffs++;
    this.reportProgress('handoff', {
      time: ctx.time ?? 0, taskId: entry.taskId, label: entry.label, kind: task.kind,
      note: entry.note + ' (' + host.profile.name + ')'
    });
    this.persist();
    return entry;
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
    // Mission 05: the profession's own decision rules, the personality
    // archetype and the person's work preferences all weigh the task. A
    // perfectionist reviews and inspects, a team leader consults, a quiet
    // specialist stays in deep work — the same person, every session.
    const rules = this.rules, arch = this.archetype, wp = this.profile.workPreferences;
    if (rules) {
      if (rules.kindBias && rules.kindBias[task.kind] !== undefined) s *= rules.kindBias[task.kind];
      if (rules.taskBias && rules.taskBias[task.id] !== undefined) s *= rules.taskBias[task.id];
      if (task.kind === 'consult') s *= rules.consultBias ?? 1;
    }
    if (arch) {
      if (arch.kindBias && arch.kindBias[task.kind] !== undefined) s *= arch.kindBias[task.kind];
      if (task.kind === 'consult' && arch.helpSeeking === 'any-colleague') s *= 1.08;
    }
    if (wp) {
      if (task.kind === 'focus') s *= 0.92 + (wp.autonomy ?? 0.5) * 0.24;
      if (task.kind === 'consult' || task.kind === 'visit') s *= 0.88 + (wp.collaboration ?? 0.5) * 0.32;
    }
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
    const clock = (typeof performance !== 'undefined' && performance.now) ? () => performance.now() : () => Date.now();
    const t0 = clock();
    const phase = this.phase();
    const list = tasksFor(this.profile);
    let best = null, bestScore = 0;
    const host = ctx.host || null;
    for (const task of list) {
      if (ctx.resolve && !ctx.resolve(task)) continue;
      const s = this.scoreTask(task, Object.assign({}, ctx, { phase, host }));
      if (s > bestScore) { bestScore = s; best = task; }
    }
    if (!best) best = list[0];
    const dur = best.duration || [30, 50];
    const span = Math.max(1, dur[1] - dur[0]);
    const scale = (this.rules ? (this.rules.durationScale ?? 1) : 1) * (this.archetype ? (this.archetype.durationScale ?? 1) : 1);
    const duration = Math.max(5, (dur[0] + this.rng() * span) * scale);
    const baseWalk = (this.profile.behaviour && this.profile.behaviour.walkSpeed) || (this.rules && this.rules.walkSpeed) || 1.2;
    const walkSpeed = Math.max(0.9, Math.min(1.7, baseWalk * (this.archetype ? (this.archetype.walkScale ?? 1) : 1)));
    const intent = {
      serial: ++this.intentSerial,
      taskId: best.id,
      kind: best.kind,
      place: best.place,
      anim: best.anim,
      label: best.label,
      topic: best.topic || null,
      duration,
      walkSpeed,
      hostId: best.place === 'colleague' && host ? host.id : null,
      hostProfileId: best.place === 'colleague' && host ? (host.profile && host.profile.id) : null,
      phase: phase ? phase.label : 'Work',
      chosenAt: ctx.time ?? 0
    };
    this.cooldowns[best.id] = (ctx.time ?? 0) + Math.max(4, duration * 0.5);
    this.currentTask = intent;
    this.decisions++;
    this.progress.planned++;
    const ms = Math.max(0, clock() - t0);
    this.decisionMs += ms; this.decisionSamples++;
    this.decisionLog.push({
      t: +(ctx.time ?? 0).toFixed(1), task: best.id, kind: best.kind, host: intent.hostProfileId,
      score: +bestScore.toFixed(2), dur: +duration.toFixed(1), walk: +walkSpeed.toFixed(2),
      archetype: this.archetype ? this.archetype.id : null
    });
    if (this.decisionLog.length > 40) this.decisionLog.shift();
    this.intent = intent;
    if (ctx.time !== undefined) this.lastDecisionAt = ctx.time;
    // Save an occasional decision so a reload remembers who is on which
    // shift plan even before the first task completes.
    if (this.decisions % 6 === 0) this.persist();
    return intent;
  }

  /* Called when the body reaches the task's place, and again when it finishes. */
  beginTask(intent) {
    if (!intent) return;
    this.currentTask = intent;
    this.workingAt = true;
    this.progress.started++;
  }

  completeTask(intent, ctx = {}) {
    const task = intent || this.currentTask;
    if (!task) return;
    const ok = ctx.ok !== false;
    const eff = taskEffect(task);
    this.needs.focus = clamp01(this.needs.focus + (eff.focus || 0));
    this.needs.energy = clamp01(this.needs.energy + (eff.energy || 0));
    this.needs.social = clamp01(this.needs.social + (eff.social || 0));
    if (ok) {
      this.performance.tasks++;
      this.tasksDone++;
      const quality = 0.82 + (this.personality.diligence ?? 0.6) * 0.12 + (this.personality.precision ?? 0.6) * 0.08;
      this.performance.quality = +(this.performance.quality * 0.85 + Math.min(1, quality) * 0.15).toFixed(3);
      this.performance.streak = task.kind === 'break' ? 0 : this.performance.streak + 1;
      this.performance.lastResult = task.label;
      this.performance.note = task.label;
      this.progress.completed++;
    } else {
      this.performance.failed = (this.performance.failed || 0) + 1;
      this.performance.streak = 0;
      this.performance.lastResult = task.label + ' (failed)';
      this.performance.note = task.label + ' (failed)';
      this.performance.quality = +(this.performance.quality * 0.95).toFixed(3);
      this.progress.failed++;
    }
    this.memory.push({
      taskId: task.taskId, label: task.label, at: ctx.time ?? 0, kind: task.kind,
      host: task.hostProfileId || null, ok
    });
    if (this.memory.length > 12) this.memory.shift();
    if (task.hostProfileId && this.relationships.has(task.hostProfileId)) {
      const rel = this.relationships.get(task.hostProfileId);
      rel.interactions++;
      rel.strength = Math.min(1, rel.strength + (ok ? 0.03 : 0.01));
    }
    if (task.kind === 'visit' && ok) this.lastVisitAt = ctx.time ?? 0;
    this.reportProgress(ok ? 'completed' : 'failed', {
      time: ctx.time ?? 0, taskId: task.taskId, label: task.label, kind: task.kind,
      note: ok ? this.successNote() : this.failureNote(task, ctx.reason)
    });
    this.workingAt = false;
    this.intent = null;
    this.currentTask = null;
    this.persist();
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

  /* The tasks this person's profession can actually perform, for the
     acceptance report and the identity registry export. */
  librarySummary() {
    return tasksFor(this.profile).map(t => ({
      id: t.id, kind: t.kind, place: t.place, anim: t.anim,
      label: t.label, weight: t.weight ?? 1, duration: t.duration || null
    }));
  }

  /* Deterministic benchmark of the real utility engine: every task in this
     person's library is scored for the given number of decisions with the
     brain's own seeded noise (the RNG state is restored afterwards). Returns
     the measured wall time and milliseconds per decision — no mock scoring
     function is involved. */
  benchmarkScoring(iterations = 200) {
    const list = tasksFor(this.profile);
    if (!list.length) return null;
    const clock = (typeof performance !== 'undefined' && performance.now) ? () => performance.now() : () => Date.now();
    const savedRng = this.rng;
    this.rng = mulberry32((this.seed ^ 0x9e3779b9) >>> 0);
    const ctxBase = { time: 0, host: null, hasSeat: true, phase: this.phase() };
    let calls = 0;
    const t0 = clock();
    for (let i = 0; i < iterations; i++) {
      for (const task of list) {
        this.scoreTask(task, Object.assign({}, ctxBase, { time: i }));
        calls++;
      }
    }
    const totalMs = Math.max(0, clock() - t0);
    this.rng = savedRng;
    return {
      iterations, tasks: list.length, calls,
      totalMs: +totalMs.toFixed(3),
      msPerDecision: +(totalMs / Math.max(1, iterations)).toFixed(4)
    };
  }

  summary() {
    const task = this.currentTask;
    const openBlockers = this.blockers.filter(b => !b.resolved).length;
    return {
      id: this.profile.id,
      name: this.profile.name,
      profession: this.profile.profession,
      support: !!this.profile.support,
      employee: !this.profile.support,
      archetype: this.profile.archetype || (this.archetype ? this.archetype.id : null),
      seniority: this.profile.seniority || null,
      communication: this.profile.communication ? this.profile.communication.style : null,
      restored: !!this.restored,
      phase: this.phase() ? this.phase().label : 'Work',
      needs: { focus: +this.needs.focus.toFixed(2), energy: +this.needs.energy.toFixed(2), social: +this.needs.social.toFixed(2) },
      task: task ? { id: task.taskId, label: task.label, kind: task.kind, place: task.place, host: task.hostProfileId || null, phase: task.phase, duration: +(task.duration || 0).toFixed(1), walkSpeed: +(task.walkSpeed || 0).toFixed(2) } : null,
      last: this.memory.length ? this.memory[this.memory.length - 1].label : null,
      decisions: this.decisions,
      tasksDone: this.tasksDone,
      performance: { quality: +(this.performance.quality || 0).toFixed(3), tasks: this.performance.tasks, failed: this.performance.failed || 0, streak: this.performance.streak, note: this.performance.note || '' },
      progress: {
        planned: this.progress.planned, started: this.progress.started,
        completed: this.progress.completed, failed: this.progress.failed,
        blocked: this.progress.blocked, resolved: this.progress.resolved,
        interruptions: this.progress.interruptions, handoffs: this.progress.handoffs,
        openBlockers
      },
      blockers: this.blockers.slice(-3),
      handoffs: this.handoffs.slice(-3),
      decisionMs: this.decisionSamples ? +(this.decisionMs / this.decisionSamples).toFixed(4) : 0,
      relationships: this.relationshipSnapshot(),
      llm: { calls: this.llm.calls, planned: !!this.llm.lastPlan },
      recent: this.decisionLog.slice(-5)
    };
  }
}

export { TAU as BRAIN_TAU };
