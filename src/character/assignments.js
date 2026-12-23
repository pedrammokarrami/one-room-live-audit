/* =========================================================
   WORKSTATION & ROOM ASSIGNMENTS

   Department membership is authored in the roster; this module turns it into
   a place in whatever layout is currently standing. A department's primary
   workstation (the desk its builder registers as `employeeDept`) is offered to
   the employee whose profession owns that department; every other person gets a
   deterministic supporting profile.

   After seats are reserved, `planWorkplace` gives the employee the live points
   their tasks need: the workstation approach, a review stance, a break seat and
   a floor landmark. Nothing here invents a coordinate: every point comes back
   from the navigation mesh.
   ========================================================= */
import { EMPLOYEE_MAP, employeeForDepartment, supportProfile } from './roster.js';

/* Landmarks used for "walk the floor" tasks. Each is a real place in the room;
   the navigation mesh decides whether the person can stand there. */
const PLAZA_POINTS = [
  { x: -10.4, z: 3.45 }, { x: -5.2, z: 3.55 }, { x: 0.0, z: 3.6 }, { x: 5.2, z: 3.55 }, { x: 10.4, z: 3.45 },
  { x: -7.2, z: 6.9 }, { x: 7.2, z: 6.9 }, { x: 0.0, z: 6.4 }
];
const LOUNGE_KINDS = new Set(['armchair', 'sofa', 'conference', 'meeting']);

function hash(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h;
}

/* Attach a profile to every character spec. Employee departments come first;
   the rest of the cast is staffed from the supporting pool. */
export function assignWorkforce(specs, identityId) {
  const used = new Set();
  const out = [];
  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    let profile = null;
    if (spec.employee && EMPLOYEE_MAP[spec.employee]) profile = EMPLOYEE_MAP[spec.employee];
    if (!profile && spec.employeeDept) {
      const emp = employeeForDepartment(identityId, spec.employeeDept, used);
      if (emp) { used.add(emp.id); profile = emp; }
    }
    if (!profile) profile = supportProfile((spec.seed || i + 1) * 17 + i);
    const persona = profile.persona || {};
    out.push(Object.assign({}, spec, {
      profile,
      employee: profile.support ? undefined : profile.id,
      archetype: profile.archetype || null,
      persona,
      height: persona.height || spec.height || 1.78,
      employeeDept: spec.employeeDept || null
    }));
  }
  return out;
}

/* Live points for one employee, after their seat is known. */
export function planWorkplace(rt, ch) {
  if (!ch || !ch.seat) { if (ch) ch.workplace = null; return null; }
  const seat = ch.seat;
  const appr = seat.approach;
  const key = (ch.profile ? ch.profile.id : 'x') + ':' + seat.id;
  const h = hash(key);
  // Review stance: a step back from the approach so the desk stays in view.
  const stand = rt.nav.nearestPoint(appr.x + (seat.x - appr.x) * 0.12, appr.z + (seat.z - appr.z) * 0.12);
  const station = stand.success ? { x: stand.point.x, z: stand.point.z } : { x: appr.x, z: appr.z };
  // A floor landmark, different per person so nobody tours in lockstep.
  let plaza = null;
  for (let k = 0; k < PLAZA_POINTS.length; k++) {
    const p = PLAZA_POINTS[(h + k) % PLAZA_POINTS.length];
    const n = rt.nav.nearestPoint(p.x, p.z);
    if (n.success && Math.hypot(n.point.x - seat.x, n.point.z - seat.z) > 1.6) { plaza = { x: n.point.x, z: n.point.z }; break; }
  }
  if (!plaza) plaza = { x: appr.x, z: appr.z };
  // A break seat: a real chair of a lounge kind whose approach is free.
  const lounges = rt.seats.filter(s => LOUNGE_KINDS.has(s.kind) && s !== seat);
  const order = lounges.slice().sort((a, b) => Math.hypot(a.x - seat.x, a.z - seat.z) - Math.hypot(b.x - seat.x, b.z - seat.z));
  ch.workplace = {
    seat,
    desk: { x: appr.x, z: appr.z },
    station,
    plaza,
    lounge: order.length ? { x: order[0].approach.x, z: order[0].approach.z, seat: order[0].id } : plaza,
    dept: ch.profile ? (ch.profile.dept && ch.profile.dept.startup) : null
  };
  return ch.workplace;
}

/* A walkable point 1.0–1.8 m from a seated host where a visitor can stand,
   clear of other bodies and of the host's own seat. */
export function consultPoint(rt, host, visitor) {
  const offsets = [[1.25, 0.1], [-1.25, 0.1], [0.1, 1.3], [0.1, -1.35], [1.0, 1.0], [-1.0, 1.0], [1.0, -1.0], [-1.0, -1.0]];
  let best = null, bestScore = -Infinity;
  for (const [dx, dz] of offsets) {
    const n = rt.nav.nearestPoint(host.x + dx, host.z + dz);
    if (!n.success) continue;
    const p = { x: n.point.x, z: n.point.z };
    const dHost = Math.hypot(p.x - host.x, p.z - host.z);
    if (dHost < 0.95 || dHost > 2.1) continue;
    if (host.seat && Math.hypot(p.x - host.seat.x, p.z - host.seat.z) < 0.75) continue;
    let clear = true;
    for (const o of rt.list) {
      if (o === visitor || o === host) continue;
      if (Math.hypot(p.x - o.x, p.z - o.z) < 0.75) { clear = false; break; }
    }
    if (!clear) continue;
    const score = 2.0 - Math.abs(dHost - 1.35);
    if (score > bestScore) { bestScore = score; best = p; }
  }
  if (best) return best;
  const n = rt.nav.nearestPoint(host.x + 1.3, host.z);
  return n.success ? { x: n.point.x, z: n.point.z } : { x: host.x + 1.3, z: host.z };
}

/* Pick the colleague this employee should consult: a relationship first, then
   any employee who is seated and free, within the profession's consult range. */
export function chooseConsultHost(rt, ch) {
  if (!ch || !ch.profile) return null;
  const brain = ch.brain;
  const maxD = (ch.profile.behaviour && ch.profile.behaviour.consultRange) || 3.4;
  const rels = brain ? brain.relationships : new Map();
  let best = null, bestScore = -Infinity;
  for (const other of rt.list) {
    if (other === ch || other.isPlayer || !other.profile) continue;
    if (!other.brain) continue;
    if (other.consultRequest) continue;
    if (other.sm && !['atStation', 'seated', 'atStage', 'observe'].includes(other.sm.currentName)) continue;
    if (other.consultingWith) continue;
    const d = Math.hypot(other.x - ch.x, other.z - ch.z);
    if (d > Math.max(maxD, 7.5)) continue;
    let score = 1 - d / 12;
    const rel = rels.get(other.profile.id);
    if (rel) score += 0.8 + rel.strength * 0.6;
    if (other.profile.support) score -= 0.35;
    if (brain && brain.memory.some(m => m.host === other.profile.id)) score -= 0.2;
    if (score > bestScore) { bestScore = score; best = other; }
  }
  return best;
}

/* Pick a colleague to ask when a task is blocked. The choice follows the
   employee's own relationships and their behavioural help-seeking preference
   ('trusted-peer', 'same-discipline', 'cross-discipline', 'any-colleague').
   Only a free, seated/working colleague is a valid host. */
export function chooseHelpHost(rt, ch, exclude = null) {
  if (!rt || !ch || !ch.profile) return null;
  const brain = ch.brain;
  const rels = brain ? brain.relationships : new Map();
  const pref = ch.profile.behavioralPreferences && ch.profile.behavioralPreferences.helpSeeking;
  const ownDept = ch.spec && ch.spec.employeeDept;
  let best = null, bestScore = -Infinity;
  for (const other of rt.list) {
    if (other === ch || other === exclude || other.isPlayer || !other.profile || !other.brain) continue;
    if (other.consultRequest || other.responding || other.consultingWith) continue;
    if (other.sm && !['atStation', 'seated', 'atStage', 'observe'].includes(other.sm.currentName)) continue;
    const d = Math.hypot(other.x - ch.x, other.z - ch.z);
    if (d > 22) continue;
    let score = 2.0 - d / 14;
    const rel = rels.get(other.profile.id);
    if (rel) score += 1.2 + rel.strength * 0.6;
    else if (pref === 'trusted-peer') score -= 0.75;
    if (pref === 'same-discipline') {
      if (other.profile.id === ch.profile.id) score += 0.4;
      if (other.profile.profession === ch.profile.profession) score += 0.5;
    } else if (pref === 'cross-discipline') {
      if (other.spec && ownDept && other.spec.employeeDept && other.spec.employeeDept !== ownDept) score += 0.5;
    }
    if (other.profile.support) score -= 0.25;
    if (score > bestScore) { bestScore = score; best = other; }
  }
  return best;
}

/* A walkable point by another employee's workstation: the "visit another
   department" intent is a real trip to a colleague's desk, not a lap of the
   aisle. Returns null when the room has no other staffed desk. */
export function chooseVisitPoint(rt, ch) {
  const candidates = [];
  for (const other of rt.list) {
    if (other === ch || other.isPlayer) continue;
    if (!other.workplace || !other.workplace.desk) continue;
    const d = Math.hypot(other.workplace.desk.x - ch.x, other.workplace.desk.z - ch.z);
    if (d < 2.2) continue;
    candidates.push(other);
  }
  if (!candidates.length) return null;
  // Prefer a different department, then rotate deterministically per visit.
  const own = ch.spec && ch.spec.employeeDept;
  const rank = (o) => (o.spec && o.spec.employeeDept && o.spec.employeeDept !== own ? 1 : 0) + (o.profile && !o.profile.support ? 0.4 : 0);
  candidates.sort((a, b) => rank(b) - rank(a));
  const pick = candidates[(ch.visitIndex = ((ch.visitIndex || 0) + 1)) % Math.min(4, candidates.length)];
  const desk = pick.workplace.desk;
  for (const [dx, dz] of [[0.0, 0.0], [0.7, 0.0], [-0.7, 0.0], [0.0, 0.7], [0.0, -0.7]]) {
    const n = rt.nav.nearestPoint(desk.x + dx, desk.z + dz);
    if (!n.success) continue;
    const p = { x: n.point.x, z: n.point.z };
    if (Math.hypot(p.x - ch.x, p.z - ch.z) < 2.0) continue;
    let clear = true;
    for (const o of rt.list) {
      if (o === ch || o === pick) continue;
      if (Math.hypot(p.x - o.x, p.z - o.z) < 0.65) { clear = false; break; }
    }
    if (clear) return { point: p, department: pick.spec ? pick.spec.employeeDept : null, host: pick };
  }
  return null;
}

export function describeAssignment(ch) {
  if (!ch || !ch.profile) return null;
  const p = ch.profile;
  const seat = ch.seat;
  return {
    name: p.name,
    profession: p.profession,
    employee: !p.support,
    department: ch.spec.employeeDept || (p.dept ? p.dept.startup : null),
    workstation: seat ? { seat: seat.id, kind: seat.kind, x: +seat.x.toFixed(2), z: +seat.z.toFixed(2), facing: +seat.ry.toFixed(2) } : null,
    desk: ch.workplace ? { x: +ch.workplace.desk.x.toFixed(2), z: +ch.workplace.desk.z.toFixed(2) } : null,
    persona: p.persona || null
  };
}
