/* =========================================================
   NPC CONTINUITY STORAGE — local-first, versioned, no network

   The workforce must be the same people after a reload: their completed
   work, what they remember, the colleagues they have worked with, the
   blockers they hit and their progress reports. This module is the only
   place that touches localStorage. It is synchronous, small and fault
   tolerant: a browser with storage disabled, a full quota or a corrupted
   entry never breaks the simulation — the brain simply starts fresh.

   Key layout (no other prefix is used):
     one-room.npc.v1:<profileId>   one employee/support brain state
     one-room.npc.v1:registry      the identity registry export

   Every record carries `v: 1` and the profile id. Loading validates both
   and drops anything malformed or from another schema version. Nothing
   here stores secrets, nothing calls the network, and a fresh browser
   context starts with an empty store.
   ========================================================= */

const VERSION = 1;
const KEY = 'one-room.npc.v' + VERSION + ':';
const REGISTRY_KEY = KEY + 'registry';
const MAX_RECORD_CHARS = 12000;

function store() {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch (e) {
    return null;
  }
}

function safeParse(raw) {
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}

export function loadNpcState(id) {
  if (!id) return null;
  const s = store();
  if (!s) return null;
  try {
    const data = safeParse(s.getItem(KEY + id));
    if (!data || data.v !== VERSION || data.id !== id) return null;
    return data;
  } catch (e) {
    return null;
  }
}

export function saveNpcState(id, state, now = Date.now()) {
  if (!id || !state) return false;
  const s = store();
  if (!s) return false;
  try {
    const record = Object.assign({}, state, { id, v: VERSION, savedAt: now });
    const raw = JSON.stringify(record);
    if (raw.length > MAX_RECORD_CHARS) return false;
    s.setItem(KEY + id, raw);
    return true;
  } catch (e) {
    return false;
  }
}

export function clearNpcState(id) {
  const s = store();
  if (!s || !id) return false;
  try { s.removeItem(KEY + id); return true; } catch (e) { return false; }
}

export function listNpcStates() {
  const s = store();
  if (!s) return [];
  const out = [];
  try {
    for (let i = 0; i < s.length; i++) {
      const key = s.key(i);
      if (!key || !key.startsWith(KEY) || key === REGISTRY_KEY) continue;
      const data = safeParse(s.getItem(key));
      if (data && data.v === VERSION && data.id) out.push({ id: data.id, savedAt: data.savedAt || 0, tasksDone: data.tasksDone || 0 });
    }
  } catch (e) { /* storage is optional */ }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

export function saveRegistry(entries, now = Date.now()) {
  const s = store();
  if (!s) return false;
  try {
    s.setItem(REGISTRY_KEY, JSON.stringify({ v: VERSION, savedAt: now, identities: entries || [] }));
    return true;
  } catch (e) {
    return false;
  }
}

export function loadRegistry() {
  const s = store();
  if (!s) return null;
  try {
    const data = safeParse(s.getItem(REGISTRY_KEY));
    if (!data || data.v !== VERSION || !Array.isArray(data.identities)) return null;
    return data;
  } catch (e) {
    return null;
  }
}

export function storageVersion() { return VERSION; }
export function storageKey(id) { return KEY + id; }
