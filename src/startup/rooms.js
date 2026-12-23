import { STARTUP_ROOM_ROLES } from './roster.js';

/* =========================================================
   STARTUP WORLD CAST OVERLAY

   The six rooms reuse the existing ONE ROOM builders (ceo, lab, product,
   marketing, finance, support), so architecture, furniture, screens, colliders
   and registered seats stay exactly the validated ones. This overlay only
   attaches the dedicated Startup World lead profiles to the desks those
   builders already created: the first desk worker in a room becomes its lead
   (in desk order), the remaining desks stay staffed by the supporting cast.

   No new room geometry is fabricated here and no existing identity is touched.
   ========================================================= */

function deskWorkers(ctx) {
  const specs = (ctx && ctx.characterSpecs) || [];
  return specs.filter((s) => s && s.role === 'worker' && s.activity === 'type');
}

function assignLead(spec, role, index) {
  if (!spec) return false;
  spec.worldRole = role;
  spec.seed = 300 + index;
  // Clear the old department tag so assignWorkforce resolves the Startup
  // World profile instead of the four-identity employee roster.
  delete spec.employeeDept;
  return true;
}

/* Focus room: every lead of this room gets a real desk (all six rooms have at
   least as many desks as leads: ceo 1, rnd 2, product 3, marketing 2,
   finance 2, support 3+). */
export function applyStartupWorldFocusCast(ctx, dept) {
  if (!ctx || !dept) return { assigned: [], missing: [] };
  const leads = STARTUP_ROOM_ROLES[dept.id] || [];
  const desks = deskWorkers(ctx);
  const assigned = [], missing = [];
  leads.forEach((role, i) => {
    if (assignLead(desks[i], role, i)) assigned.push(role);
    else missing.push(role);
  });
  return { assigned, missing };
}

/* Overview pod: the pod's desk belongs to the room's first lead, so the
   six-room overview always has each room's lead at its own workstation. */
export function applyStartupWorldPodCast(ctx, dept) {
  if (!ctx || !dept) return null;
  const leads = STARTUP_ROOM_ROLES[dept.id] || [];
  if (!leads.length) return null;
  const desks = deskWorkers(ctx);
  const target = desks[0] || ((ctx.characterSpecs || [])[0] || null);
  assignLead(target, leads[0], 0);
  return leads[0];
}

export function startupRoomCast(deptId) {
  return (STARTUP_ROOM_ROLES[deptId] || []).slice();
}
