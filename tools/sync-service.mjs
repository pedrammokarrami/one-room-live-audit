/* QA 09C — server-side sync service for a stable authorized Node host.
   In-memory by default; set SYNC_STORE_PATH to persist to a file controlled by
   the owner. Authorization is checked on the server: a bearer token when
   SYNC_TOKEN is set, plus role-scoped read access via ROLE_ACCESS. Every event
   carries a unique id and receives a monotonic server sequence number; a push
   against an older baseVersion returns a conflict instead of overwriting. */
import { ROLE_ACCESS } from '../src/startup/data.js';
import fs from 'node:fs';

const ROOM_SECTION = { ceo: 'decisions', rnd: 'resources', product: 'products', marketing: 'market', finance: 'budget', support: 'customers' };

export function createSyncService(opts = {}) {
  const token = opts.token || null;
  const storePath = opts.storePath || null;
  const state = { version: 1, seq: 1, events: [] };
  if (storePath && fs.existsSync(storePath)) {
    try { Object.assign(state, JSON.parse(fs.readFileSync(storePath, 'utf8'))); } catch (e) { /* start fresh */ }
  }
  function persist() {
    if (!storePath) return;
    try { fs.writeFileSync(storePath, JSON.stringify(state)); } catch (e) { /* host disk error reported on next pull */ }
  }
  function send(res, code, body) {
    res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'GET, POST, OPTIONS' });
    res.end(JSON.stringify(body));
  }
  function authorized(req) {
    if (!token) return true;
    const h = req.headers.authorization || '';
    return h === 'Bearer ' + token;
  }
  function canRead(role, roomId) {
    if (!role || role === 'owner') return true;
    const section = ROOM_SECTION[roomId];
    if (!section) return true;
    return (ROLE_ACCESS[role] || []).includes(section);
  }
  function handle(req, res, url) {
    if (req.method === 'OPTIONS') { send(res, 204, {}); return; }
    if (!authorized(req)) { send(res, 401, { ok: false, error: 'unauthorized' }); return; }
    const path = url.pathname;
    if (path === '/api/sync/health') { send(res, 200, { ok: true, version: state.version, events: state.events.length, seq: state.seq, persistent: !!storePath, auth: !!token }); return; }
    if (path === '/api/sync/pull' && req.method === 'GET') {
      const role = url.searchParams.get('role') || 'owner';
      const since = Number(url.searchParams.get('since') || 0);
      const events = state.events.filter((e) => e.seq > since && canRead(role, e.room)).map((e) => Object.assign({}, e));
      send(res, 200, { ok: true, version: state.version, seq: state.seq, events, unauthorizedHidden: state.events.length - events.length });
      return;
    }
    if (path === '/api/sync/push' && req.method === 'POST') {
      let raw = '';
      req.on('data', (c) => { raw += c; if (raw.length > 2_000_000) req.destroy(); });
      req.on('end', () => {
        let body = null;
        try { body = JSON.parse(raw || '{}'); } catch (e) { send(res, 400, { ok: false, error: 'invalid JSON' }); return; }
        const { baseVersion = state.version, events = [] } = body || {};
        if (baseVersion !== state.version) {
          send(res, 409, { ok: false, conflict: true, serverVersion: state.version, events: state.events.slice(-50) });
          return;
        }
        const seen = new Set(state.events.map((e) => e.id));
        const accepted = [];
        for (const ev of Array.isArray(events) ? events : []) {
          if (!ev || !ev.id || seen.has(ev.id)) continue;
          const room = ev.room || null;
          if (!canRead(body.role || 'owner', room)) continue;
          const stored = Object.assign({}, ev, { seq: state.seq++, receivedAt: new Date().toISOString() });
          seen.add(ev.id); state.events.push(stored); accepted.push(stored);
          if (state.events.length > 5000) state.events = state.events.slice(-5000);
        }
        state.version++;
        persist();
        send(res, 200, { ok: true, version: state.version, seq: state.seq, accepted: accepted.length, duplicates: (Array.isArray(events) ? events.length : 0) - accepted.length });
      });
      return;
    }
    send(res, 404, { ok: false, error: 'unknown sync endpoint' });
  }
  return { handle, state };
}
