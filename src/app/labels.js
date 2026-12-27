/* Small pure label helpers shared by the HUD, the people panel and the live
   boards (Phase 1 modularisation; no scene, DOM or runtime state). */
import { STARTUP_WORLD_ROOMS } from '../startup/data.js';

export function liveBoardRoomName(id) {
  if (!id) return '';
  const r = STARTUP_WORLD_ROOMS.find((x) => x.id === id);
  return r ? r.name : String(id);
}

export function liveClockString(d = new Date()) {
  try { return d.toLocaleTimeString([], { hour12: false }); } catch (e) { return ''; }
}

export function npcStatusLabel(ch) {
  if (!ch) return null;
  if (ch.intent && ch.intent.label) return String(ch.intent.label).replace(/[_-]+/g, ' ');
  const raw = ch.sm && ch.sm.currentName ? String(ch.sm.currentName) : '';
  if (!raw) return 'In the room';
  return raw.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}
