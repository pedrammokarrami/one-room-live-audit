/* QA 09C — client sync with offline queue and conflict surfacing.
   Local mode is the default: events stay in localStorage (separate from the
   server store). When a stable authorized Node host is configured, events are
   pushed with unique IDs; the server assigns monotonic seq numbers; a 409
   conflict is surfaced for the owner to resolve and never silently overwritten. */

export class SyncClient {
  constructor(opts = {}) {
    this.baseUrl = opts.baseUrl || '';
    this.token = opts.token || '';
    this.projectId = opts.projectId || 'petros-labs';
    this.role = opts.role || 'owner';
    this.storageKey = opts.storageKey || 'oneRoom.sync.v1';
    this.version = 1;
    this.events = [];
    this.queue = [];
    this.lastConflict = null;
    this.load();
  }
  load() {
    try {
      if (typeof localStorage === 'undefined') return;
      const data = JSON.parse(localStorage.getItem(this.storageKey) || '{}');
      if (Array.isArray(data.events)) this.events = data.events;
      if (Array.isArray(data.queue)) this.queue = data.queue;
      if (Number.isFinite(data.version)) this.version = data.version;
    } catch (e) { /* fresh */ }
  }
  save() {
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(this.storageKey, JSON.stringify({ version: this.version, events: this.events, queue: this.queue })); } catch (e) { /* private mode */ }
  }
  localEvent(type, data = {}) {
    const id = 'EV-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    const ev = Object.assign({ id, type, projectId: this.projectId, role: this.role, at: new Date().toISOString() }, data);
    this.events.push(ev); this.queue.push(ev); this.save();
    return ev;
  }
  async push() {
    if (!this.baseUrl) { this.save(); return { ok: true, local: true, queued: this.queue.length }; }
    try {
      const res = await fetch(this.baseUrl.replace(/\/$/, '') + '/api/sync/push', {
        method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, this.token ? { authorization: 'Bearer ' + this.token } : {}),
        body: JSON.stringify({ projectId: this.projectId, role: this.role, baseVersion: this.version, events: this.queue })
      });
      if (res.status === 409) {
        const body = await res.json();
        this.lastConflict = { serverVersion: body.serverVersion, clientVersion: this.version, serverEvents: body.events || [] };
        return { ok: false, conflict: true, conflictInfo: this.lastConflict };
      }
      const body = await res.json();
      if (!body.ok) return { ok: false, error: body.error || 'sync failed' };
      this.version = body.version; this.queue = []; this.lastConflict = null; this.save();
      return body;
    } catch (e) {
      this.save();
      return { ok: false, offline: true, error: String(e && e.message ? e.message : e), queued: this.queue.length };
    }
  }
  async pull(since = 0) {
    if (!this.baseUrl) return { ok: true, local: true, events: this.events.slice(since) };
    try {
      const res = await fetch(this.baseUrl.replace(/\/$/, '') + '/api/sync/pull?role=' + encodeURIComponent(this.role) + '&since=' + since, { headers: this.token ? { authorization: 'Bearer ' + this.token } : {} });
      const body = await res.json();
      if (!body.ok) return { ok: false, error: body.error };
      const ids = new Set(this.events.map((e) => e.id));
      for (const ev of body.events || []) if (!ids.has(ev.id)) { this.events.push(ev); ids.add(ev.id); }
      this.version = body.version; this.save();
      return body;
    } catch (e) { return { ok: false, offline: true, error: String(e && e.message ? e.message : e) }; }
  }
  resolveConflict(choice = 'server') {
    if (!this.lastConflict) return { ok: false, error: 'no conflict' };
    if (choice === 'server') {
      this.version = this.lastConflict.serverVersion;
      this.queue = [];
      this.lastConflict = null; this.save();
      return { ok: true, resolved: 'server' };
    }
    // keep local: rebase local queued events onto the server version
    this.version = this.lastConflict.serverVersion;
    this.lastConflict = null; this.save();
    return { ok: true, resolved: 'local-rebased' };
  }
  snapshot() {
    return { baseUrl: this.baseUrl || null, projectId: this.projectId, role: this.role, version: this.version, events: this.events.length, queued: this.queue.length, conflict: this.lastConflict, mode: this.baseUrl ? 'server' : 'local' };
  }
}
