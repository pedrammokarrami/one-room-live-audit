/* =========================================================
   NPC SKILLS — persistent skills the visitor adds to one person

   Every skill added from the People panel is stored in localStorage keyed by
   the profile id, then merged into that profile's live `expertise` list. The
   profile objects are the ones the brain, the startup prompts, the task
   system and the UI already read, so a new skill reaches all of them at once
   and survives reloads and layout changes.
   ========================================================= */

export const SKILLS_STORAGE_KEY = 'oneRoom.npcSkills.v1';
const MAX_SKILLS = 24;
const MAX_SKILL_LEN = 48;

const storageOrNull = () => {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; }
};

const clean = (raw) => String(raw === undefined || raw === null ? '' : raw)
  .replace(/[\u0000-\u001f<>]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, MAX_SKILL_LEN);

const sameSkill = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

function readStore(storage = storageOrNull()) {
  if (!storage) return {};
  try {
    const raw = storage.getItem(SKILLS_STORAGE_KEY);
    if (!raw) return {};
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
    const out = {};
    for (const id of Object.keys(data)) {
      const list = Array.isArray(data[id]) ? data[id].map(clean).filter(Boolean) : [];
      const unique = [];
      for (const s of list) if (!unique.some((x) => sameSkill(x, s))) unique.push(s);
      if (unique.length) out[id] = unique.slice(0, MAX_SKILLS);
    }
    return out;
  } catch (e) { return {}; }
}

function writeStore(store, storage = storageOrNull()) {
  if (!storage) return false;
  try { storage.setItem(SKILLS_STORAGE_KEY, JSON.stringify(store)); return true; } catch (e) { return false; }
}

/* Every skill the visitor has added to this profile, in the order added. */
export function customSkills(profileId, storage = storageOrNull()) {
  if (!profileId) return [];
  const store = readStore(storage);
  return Array.isArray(store[profileId]) ? store[profileId].slice() : [];
}

export function isCustomSkill(profileId, skill, storage = storageOrNull()) {
  return customSkills(profileId, storage).some((s) => sameSkill(s, skill));
}

/* Merge stored custom skills into a profile's live expertise. Duplicates are
   ignored and the array is copied before any change so support profiles that
   share a base list never contaminate each other. */
export function applyCustomSkills(profile, storage = storageOrNull()) {
  if (!profile || !profile.id) return profile;
  const add = customSkills(profile.id, storage);
  if (!add.length) return profile;
  const current = Array.isArray(profile.expertise) ? profile.expertise : [];
  const missing = add.filter((s) => !current.some((x) => sameSkill(x, s)));
  if (!missing.length) return profile;
  profile.expertise = current.concat(missing);
  return profile;
}

export function applyStoredSkills(profiles = [], storage = storageOrNull()) {
  for (const p of profiles) applyCustomSkills(p, storage);
  return profiles;
}

/* Add one skill. Returns { ok, skill, skills, error } and never throws into
   the panel. */
export function addCustomSkill(profile, raw, storage = storageOrNull()) {
  if (!profile || !profile.id) return { ok: false, error: 'This person has no profile.', skills: [] };
  const skill = clean(raw);
  if (!skill) return { ok: false, error: 'Type a skill first.', skills: profile.expertise || [] };
  const current = Array.isArray(profile.expertise) ? profile.expertise : [];
  if (current.some((x) => sameSkill(x, skill))) return { ok: false, error: skill + ' is already one of their skills.', skills: current.slice() };
  const store = readStore(storage);
  const own = store[profile.id] || [];
  if (own.length >= MAX_SKILLS) return { ok: false, error: 'This person already has ' + MAX_SKILLS + ' added skills.', skills: current.slice() };
  store[profile.id] = own.concat([skill]);
  const saved = writeStore(store, storage);
  const next = current.slice(); next.push(skill);
  profile.expertise = next; // live profile used by prompts, tasks and UI
  return { ok: true, skill, skills: next.slice(), persisted: saved };
}

/* Remove a skill only if the visitor added it; authored skills stay. */
export function removeCustomSkill(profile, skill, storage = storageOrNull()) {
  if (!profile || !profile.id) return { ok: false, error: 'This person has no profile.', skills: [] };
  const target = clean(skill);
  const store = readStore(storage);
  const own = store[profile.id] || [];
  if (!own.some((s) => sameSkill(s, target))) return { ok: false, error: 'Only added skills can be removed.', skills: (profile.expertise || []).slice() };
  store[profile.id] = own.filter((s) => !sameSkill(s, target));
  if (!store[profile.id].length) delete store[profile.id];
  const saved = writeStore(store, storage);
  profile.expertise = (Array.isArray(profile.expertise) ? profile.expertise : []).filter((s) => !sameSkill(s, target));
  return { ok: true, skill: target, skills: profile.expertise.slice(), persisted: saved };
}
