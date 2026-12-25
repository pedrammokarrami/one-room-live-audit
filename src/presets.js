/* =========================================================
   ROOM PRESETS & SHAREABLE LINKS

   Named presets persist in localStorage; the current room state can also be
   encoded into the URL hash so opening a shared link restores identity,
   department, room focus, player position, camera orbit and time of day.
   ========================================================= */

export const PRESETS_KEY = 'oneRoom.presets.v1';
const MAX_PRESETS = 24;

function safeStorage() {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; }
}

export function loadPresets() {
  const ls = safeStorage();
  if (!ls) return [];
  try {
    const raw = JSON.parse(ls.getItem(PRESETS_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter((p) => p && typeof p === 'object' && p.identityId && p.name).slice(0, MAX_PRESETS);
  } catch (e) { return []; }
}

export function savePresets(list) {
  const ls = safeStorage();
  if (!ls) return false;
  try {
    ls.setItem(PRESETS_KEY, JSON.stringify((Array.isArray(list) ? list : []).slice(0, MAX_PRESETS)));
    return true;
  } catch (e) { return false; }
}

export function makePreset(name, roomState) {
  const clean = String(name || '').trim().slice(0, 40) || ('Room ' + new Date().toLocaleTimeString());
  return Object.assign({}, roomState, {
    id: 'pr-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e4).toString(36),
    name: clean,
    createdAt: Date.now()
  });
}

export function encodeRoomHash(roomState = {}) {
  const q = new URLSearchParams();
  if (roomState.identityId) q.set('i', String(roomState.identityId));
  if (roomState.deptId) q.set('d', String(roomState.deptId));
  if (roomState.roomFocus && roomState.roomFocus !== 'all') q.set('rf', String(roomState.roomFocus));
  if (Number.isFinite(+roomState.x)) q.set('x', (+roomState.x).toFixed(2));
  if (Number.isFinite(+roomState.z)) q.set('z', (+roomState.z).toFixed(2));
  if (Number.isFinite(+roomState.yaw)) q.set('y', (+roomState.yaw).toFixed(2));
  if (Number.isFinite(+roomState.orbitYaw)) q.set('oy', (+roomState.orbitYaw).toFixed(3));
  if (Number.isFinite(+roomState.orbitPitch)) q.set('op', (+roomState.orbitPitch).toFixed(3));
  if (Number.isFinite(+roomState.orbitDist)) q.set('od', (+roomState.orbitDist).toFixed(2));
  if (Number.isFinite(+roomState.timeHour)) q.set('t', (+roomState.timeHour).toFixed(2));
  return '#room=' + q.toString();
}

export function decodeRoomHash(hash) {
  const raw = String(hash || '').replace(/^#/, '');
  if (!raw) return null;
  const body = raw.startsWith('room=') ? raw.slice(5) : raw;
  const q = new URLSearchParams(body);
  if (!q.has('i')) return null;
  const num = (key, fallback) => (q.has(key) && Number.isFinite(+q.get(key)) ? +q.get(key) : fallback);
  return {
    identityId: q.get('i'),
    deptId: q.get('d') || 'all',
    roomFocus: q.get('rf') || 'all',
    x: num('x', 0), z: num('z', 2.75), yaw: num('y', 0),
    orbitYaw: q.has('oy') ? num('oy', 0.55) : undefined,
    orbitPitch: q.has('op') ? num('op', 0.24) : undefined,
    orbitDist: q.has('od') ? num('od', 5.6) : undefined,
    timeHour: num('t', 12)
  };
}
