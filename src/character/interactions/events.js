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
    // Cumulative counts and the last completed event per kind are kept
    // beyond the bounded rolling log, so a long shift does not lose which
    // professional scenarios happened (the log itself stays bounded).
    this.counts = {};
    this.lastByKind = {};
  }

  /* The visitor asks the host for help. The host's behaviour sees the request
     and switches to a listening pose without leaving its seat. */
  request({ from, host, topic, kind = 'consult', time = 0, duration = 10 }) {
    if (!from || !host) return null;
    const existing = this.open.get(host.id);
    if (existing && existing.until > time) return null;
    const req = {
      id: this.serial++,
      from: from.id,
      to: host.id,
      fromProfile: from.profile ? from.profile.id : null,
      toProfile: host.profile ? host.profile.id : null,
      topic: topic || (from.profile && from.profile.profession ? from.profile.profession + ' asks for input' : 'asks for input'),
      kind, time, until: time + duration, status: 'open'
    };
    this.open.set(host.id, req);
    host.consultRequest = req;
    return req;
  }

  /* The host answers: keep the request open, mark it answered. The time
     between the request and the answer is the response time recorded on
     the finished event. */
  answer(host, time = 0) {
    const req = this.open.get(host.id);
    if (!req) return null;
    req.status = 'answered';
    req.answeredAt = time;
    return req;
  }

  finish(host, time = 0, outcome = 'resolved') {
    const req = this.open.get(host.id);
    if (!req) return null;
    req.status = outcome;
    req.endedAt = time;
    this.open.delete(host.id);
    host.consultRequest = null;
    this.completed++;
    const entry = {
      id: req.id, t: +time.toFixed(1), from: req.from, to: req.to,
      fromProfile: req.fromProfile, toProfile: req.toProfile,
      topic: req.topic, kind: req.kind,
      answered: req.answeredAt !== undefined ? +(req.answeredAt - req.time).toFixed(1) : null,
      duration: +(time - req.time).toFixed(1), outcome
    };
    this.log.push(entry);
    if (this.log.length > 120) this.log.shift();
    this.counts[entry.kind] = (this.counts[entry.kind] || 0) + 1;
    this.lastByKind[entry.kind] = entry;
    return req;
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
      kinds: Object.assign({}, this.counts),
      scenarios: Object.keys(this.counts).length,
      lastByKind: Object.assign({}, this.lastByKind),
      events: this.log.slice(-48)
    };
  }
}
