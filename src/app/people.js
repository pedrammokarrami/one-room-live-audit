/* People panel data: live cast rows, room labels, skills and live portraits.
   Built as a factory over lazy getters so it can live outside main.js while
   still reading the runtime, scene and portrait studio state it needs. */
import { getIdentity } from '../data.js';
import { STARTUP_WORLD_ROOMS } from '../startup/data.js';
import { PortraitStudio } from '../character/portrait.js';
import { addCustomSkill, removeCustomSkill, customSkills } from '../character/skills.js';
import { npcStatusLabel } from './labels.js';

export function createPeople(ctx) {
  const runtime = () => ctx.getRuntime();
  const state = () => ctx.getState();
  const activeLayout = () => ctx.getActiveLayout();
  const characters = () => ctx.getCharacters();
  const startupOrg = () => ctx.getStartupOrg();

  function npcRoomLabel(ch, p) {
    if (p && p.startupRoom) {
      const room = STARTUP_WORLD_ROOMS.find((r) => r.id === p.startupRoom);
      if (room) return room.name;
    }
    const st = state();
    const ident = getIdentity(st.identityId);
    const deptId = (ch && ch.spec && ch.spec.employeeDept) || (p && p.dept && p.dept[st.identityId]) || null;
    if (ident && deptId) {
      const dept = (ident.depts || []).find((d) => d.id === deptId);
      if (dept) return dept.name;
    }
    const layout = activeLayout();
    if (layout && layout.dept && layout.dept.name) return layout.dept.name;
    return ident ? ident.name : 'This room';
  }

  function npcCharacterByProfile(profileId) {
    const rt = runtime();
    if (!rt || !Array.isArray(rt.list)) return null;
    return rt.list.find((c) => c && c.profile && c.profile.id === profileId) || null;
  }

  function cachedNpcPhoto(profileId) {
    const ch = npcCharacterByProfile(profileId);
    const studio = ctx.getPortraitStudio();
    if (!ch || !studio) return null;
    return studio.cached(ch);
  }

  function renderNpcPhoto(profileId) {
    const chars = characters();
    if (!chars || !chars.clips) return null;
    const ch = npcCharacterByProfile(profileId);
    if (!ch) return null;
    if (!ctx.getPortraitStudio()) ctx.setPortraitStudio(new PortraitStudio());
    return ctx.getPortraitStudio().photoFor(ch, chars.clips);
  }

  function renderNpcLiveFrame(profileId) {
    const chars = characters();
    if (!chars || !chars.clips) return null;
    const ch = npcCharacterByProfile(profileId);
    if (!ch) return null;
    if (!ctx.getPortraitStudio()) ctx.setPortraitStudio(new PortraitStudio());
    return ctx.getPortraitStudio().liveFrameFor(ch, chars.clips);
  }

  function npcPeopleList() {
    const rt = runtime();
    if (!rt || !Array.isArray(rt.list)) return [];
    const out = [];
    const seen = new Set();
    for (const ch of rt.list) {
      if (!ch || ch.isPlayer || !ch.profile) continue;
      const p = ch.profile;
      const id = String(p.id || ch.id);
      if (seen.has(id)) continue;
      seen.add(id);
      const persona = Object.assign({}, p.persona || {}, ch.persona || {});
      out.push({
        id, charId: ch.id,
        name: p.name || 'Specialist',
        job: p.startupTitle || p.title || p.profession || 'Specialist',
        profession: p.profession || p.title || '',
        title: p.startupTitle || p.title || p.profession || '',
        room: npcRoomLabel(ch, p),
        level: p.support ? 'Supporting cast' : (p.seniority ? 'Core team · ' + p.seniority : 'Core team'),
        status: npcStatusLabel(ch),
        skills: Array.isArray(p.expertise) ? p.expertise.slice() : [],
        customSkills: customSkills(id),
        goals: Array.isArray(p.goals) ? p.goals.slice(0, 6) : [],
        knowledge: Array.isArray(p.knowledge) ? p.knowledge.slice(0, 6) : [],
        responsibilities: Array.isArray(p.responsibilities) ? p.responsibilities.slice(0, 6) : [],
        personality: p.personality || {},
        persona,
        model: persona.model || null,
        voice: p.voice && (p.voice.style || p.voice.gender) ? String(p.voice.style || p.voice.gender) : null
      });
    }
    out.sort((a, b) => a.name.localeCompare(b.name));
    return out;
  }

  function addNpcSkill(profileId, rawSkill) {
    const rt = runtime();
    if (!rt || !Array.isArray(rt.list)) return { ok: false, error: 'The room is not ready yet.', skills: [] };
    const ch = rt.list.find((c) => c.profile && c.profile.id === profileId);
    if (!ch) return { ok: false, error: 'This person is no longer in the room.', skills: [] };
    const res = addCustomSkill(ch.profile, rawSkill);
    if (res.ok) {
      const org = startupOrg();
      try { if (org) org.logEvent('npc.skill_added', { role: profileId, skill: res.skill }); } catch (e) { /* log only */ }
    }
    return res;
  }

  function removeNpcSkill(profileId, rawSkill) {
    const rt = runtime();
    if (!rt || !Array.isArray(rt.list)) return { ok: false, error: 'The room is not ready yet.', skills: [] };
    const ch = rt.list.find((c) => c.profile && c.profile.id === profileId);
    if (!ch) return { ok: false, error: 'This person is no longer in the room.', skills: [] };
    const res = removeCustomSkill(ch.profile, rawSkill);
    if (res.ok) {
      const org = startupOrg();
      try { if (org) org.logEvent('npc.skill_removed', { role: profileId, skill: res.skill }); } catch (e) { /* log only */ }
    }
    return res;
  }

  return { npcRoomLabel, npcCharacterByProfile, cachedNpcPhoto, renderNpcPhoto, renderNpcLiveFrame, npcPeopleList, addNpcSkill, removeNpcSkill };
}
