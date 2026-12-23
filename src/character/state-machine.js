/* =========================================================
   AIGAMERIA CHARACTER ENGINE — state machine primitives

   A tiny hierarchical state machine shared by every behaviour: enter / update /
   exit hooks, a per-state clock, and a `next` transition query. Kept in its own
   module so behaviours (which import it) and the runtime (which owns the
   characters) do not import each other in a cycle.
   ========================================================= */

export class StateMachine {
  constructor(rt, ch, states, initial) {
    this.rt = rt; this.ch = ch; this.states = states;
    this.currentName = null; this.current = null; this.time = 0;
    this.go(initial, true);
  }
  go(name, force = false) {
    if (!force && name === this.currentName) return;
    const s = this.states[name];
    if (!s) return;
    if (this.current && this.current.exit) this.current.exit(this.rt, this.ch);
    this.currentName = name; this.current = s; this.time = 0;
    if (s.enter) s.enter(this.rt, this.ch);
  }
  update(dt) {
    const s = this.current;
    if (!s) return;
    this.time += dt;
    if (s.update) s.update(this.rt, this.ch, dt, this.time);
    if (s.next) {
      const n = s.next(this.rt, this.ch, this.time);
      if (n) this.go(n, true);
    }
  }
}

/* Facing convention: the model's forward is +Z and the game yaw faces -Z, so a
   person looking at (tx, tz) takes this yaw. */
export function faceYawTo(x, z, tx, tz) { return Math.atan2(-(tx - x), -(tz - z)); }

export function angleTo(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
