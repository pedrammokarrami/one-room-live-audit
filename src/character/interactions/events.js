/* =========================================================
   EMPLOYEE INTERACTIONS — real requests between colleagues

   A consultation is a state, not a pose: the visitor walks to the host's
   workstation, opens a request with a topic drawn from the two people's
   professional relationship, the host visibly turns away from the screen and
   answers for a while, and the exchange is recorded as an event with both
   people, the topic and the outcome.

   The bus is deliberately tiny and local. It holds at most one open request
   per host, expires requests whose visitor has gone, and keeps a bounded log
   the AI report and the tests read.
   ========================================================= */

export class InteractionBus {
  constructor() {
    this.log = [];
    this.open = new Map();      // host char id -> request
    this.serial = 1;
    this.completed = 0;
  }

  /* The visitor asks the host for help. The host's behaviour sees the request
     and switches to a listening pose without leaving its seat. */
  request({ from, host, topic, kind = 'consult', time = 0, duration = 10, taskId = null, call = false }) {
    if (!from || !host) return null;
    const existing = this.open.get(host.id);
    if (existing && existing.until > time) return null;
    const req = {
      id: this.serial++,
      uid: 'IX-' + this.serial + '-' + Math.abs(hash36(host.id + ':' + from.id + ':' + time)),
      seq: this.serial,
      from: from.id,
      to: host.id,
      fromProfile: from.profile ? from.profile.id : null,
      toProfile: host.profile ? host.profile.id : null,
      topic: topic || (from.profile && from.profile.profession ? from.profile.profession + ' asks for input' : 'asks for input'),
      kind: call ? 'call' : kind, taskId: taskId || null, call: !!call, time, until: time + duration, status: 'requested',
      stages: { requested: time, accepted: null, arrived: null, meeting: null, answered: null, returned: null }
    };
    this.logEventDedupe({ type: 'consult.requested', uid: req.uid, from: req.from, to: req.to, taskId: req.taskId, topic: req.topic, at: +time.toFixed(1) });
    this.open.set(host.id, req);
    host.consultRequest = req;
    return req;
  }

  /* Host accepts the request (09B: requested -> accepted). */
  accept(reqOrHost, time = 0) {
    const req = reqOrHost && reqOrHost.id !== undefined ? reqOrHost : this.open.get(reqOrHost && reqOrHost.id);
    if (!req) return null;
    req.status = 'accepted';
    req.stages.accepted = time;
    this.logEventDedupe({ type: 'consult.accepted', uid: req.uid, from: req.from, to: req.to, taskId: req.taskId, at: +time.toFixed(1) });
    return req;
  }

  /* The host answers: keep the request open, mark it answered. */
  answer(host, time = 0) {
    const req = this.open.get(host.id);
    if (!req) return null;
    req.status = 'answered';
    req.answeredAt = time;
    req.stages.answered = time;
    this.logEventDedupe({ type: 'consult.answered', uid: req.uid, from: req.from, to: req.to, taskId: req.taskId, at: +time.toFixed(1) });
    return req;
  }

  finish(host, time = 0, outcome = 'resolved', detail = {}) {
    const req = this.open.get(host.id);
    if (!req) return null;
    req.status = outcome;
    req.endedAt = time;
    this.open.delete(host.id);
    host.consultRequest = null;
    this.completed++;
    const entry = {
      uid: req.uid, seq: req.seq,
      id: req.id, t: +time.toFixed(1), from: req.from, to: req.to,
      fromProfile: req.fromProfile, toProfile: req.toProfile,
      topic: req.topic, kind: req.kind, taskId: req.taskId, call: !!req.call,
      duration: +(time - req.time).toFixed(1), outcome, stages: req.stages,
      receipt: { minuted: true, once: true, at: +time.toFixed(1) },
      minutes: detail.minutes || null
    };
    // 09B: each consultation result is recorded exactly once, keyed by uid.
    if (!this.log.some((e) => e.uid === req.uid)) this.log.push(entry);
    this.logEventDedupe({ type: 'consult.finished', uid: req.uid, from: req.from, to: req.to, taskId: req.taskId, outcome, at: +time.toFixed(1) });
    if (this.log.length > 120) this.log.shift();
    return req;
  }

  /* Exactly-once event recording: a repeated uid is ignored. */
  logEventDedupe(ev) {
    if (!ev || !ev.uid) return null;
    this.dedupe = this.dedupe || new Set();
    if (this.dedupe.has(ev.uid + ':' + ev.type)) return null;
    this.dedupe.add(ev.uid + ':' + ev.type);
    this.timeline = this.timeline || [];
    this.timeline.push(ev);
    if (this.timeline.length > 240) this.timeline.shift();
    return ev;
  }

  /* Expire anything whose host stopped being available. */
  update(chars, time) {
    for (const [hostId, req] of this.open) {
      const host = chars.find(c => c.id === hostId);
      const visitor = chars.find(c => c.id === req.from);
      if (!host || !visitor) { this.open.delete(hostId); continue; }
      if (req.until <= time && req.status !== 'answered') {
        this.finish(host, time, 'expired');
      }
    }
  }

  snapshot() {
    return {
      open: this.open.size,
      completed: this.completed,
      events: this.log.slice(-24),
      timeline: (this.timeline || []).slice(-24),
      uniqueIds: new Set(this.log.map((e) => e.uid)).size
    };
  }
}

function hash36(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}
