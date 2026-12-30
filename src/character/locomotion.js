import * as THREE from 'three';

/* =========================================================
   AIGAMERIA CHARACTER ENGINE — unified locomotion controller
   (ticket 7f4a5d66, building on the locomotion mocap clip pack ebfcba90)

   One AnimationMixer per character. Locomotion is a single state set
   selected from the body's real velocity and heading against its facing:

     forward blend space   Idle → Walk → Jog → Run → Sprint
     directional gaits     WalkBack · StrafeLeft · StrafeRight
     crouched              CrouchIdle · CrouchWalk
     transitions           StartWalk · Accel · StopWalk · Decel · Turn
     reactions / air       Stumble · JumpStart → JumpAir → JumpLand
     seated / gestures     Sit · StandUp · SitIdle · SitType · Type · Talk …

   Forward gaits form a 1D blend space: the active loop runs at the speed
   the body is actually moving (stride warping: timeScale = speed / cadence,
   clamped per gait), and inside a boundary window the neighbouring gait
   runs as a secondary action with a complementary weight, phase-matched to
   the primary, so the pose blends instead of popping. Every gait keeps the
   authored root on the capsule (root motion stays with physics) and the
   runtime's foot plant solve covers all ground gaits.
   ========================================================= */

const WALK_CLIP_SPEED = 2.08;   // m/s the authored Walk cadence covers
const RUN_CLIP_SPEED = 3.45;    // m/s the authored Run cadence covers

/* Cadence relations for the locomotion pack clips, relative to the measured
   Walk / Run cadences of the same rig and model scale. */
const GAIT_RATIO = {
  Jog: 0.78,            // × runClipSpeed (≈2.2 m/s on the base rig)
  Sprint: 1.32,         // × runClipSpeed (≈3.8 m/s)
  WalkBack: 0.80,       // × walkClipSpeed (time-reversed walk is slower)
  StrafeLeft: 0.85,     // × walkClipSpeed (leg chain yawed ±90°)
  StrafeRight: 0.85,
  CrouchWalk: 0.55      // × walkClipSpeed
};

/* Forward blend space order and each state's stride-warp clamp. */
export const FORWARD_GAITS = ['Walk', 'Jog', 'Run', 'Sprint'];
export const DIRECTIONAL_GAITS = ['WalkBack', 'StrafeLeft', 'StrafeRight'];
export const GROUND_GAITS = ['Walk', 'Jog', 'Run', 'Sprint', 'WalkBack', 'StrafeLeft', 'StrafeRight', 'CrouchWalk'];
export const TRANSITION_CLIPS = ['StartWalk', 'StopWalk', 'Accel', 'Decel', 'Turn', 'Stumble', 'JumpStart', 'JumpLand'];

export const LOCOMOTION_STATES = {
  Idle: { loop: true, kind: 'idle' },
  Walk: { loop: true, kind: 'forward', cadence: true, warp: [0.5, 1.6] },
  Jog: { loop: true, kind: 'forward', cadence: true, warp: [0.55, 1.5] },
  Run: { loop: true, kind: 'forward', cadence: true, warp: [0.4, 1.45] },
  Sprint: { loop: true, kind: 'forward', cadence: true, warp: [0.55, 1.35] },
  WalkBack: { loop: true, kind: 'back', cadence: true, warp: [0.5, 1.5] },
  StrafeLeft: { loop: true, kind: 'strafe', cadence: true, warp: [0.5, 1.5] },
  StrafeRight: { loop: true, kind: 'strafe', cadence: true, warp: [0.5, 1.5] },
  CrouchIdle: { loop: true, kind: 'idle' },
  CrouchWalk: { loop: true, kind: 'crouch', cadence: true, warp: [0.45, 1.5] },
  StartWalk: { loop: false, kind: 'transition' },
  StopWalk: { loop: false, kind: 'transition' },
  Accel: { loop: false, kind: 'transition' },
  Decel: { loop: false, kind: 'transition' },
  Turn: { loop: false, kind: 'transition' },
  Stumble: { loop: false, kind: 'reaction' },
  JumpStart: { loop: false, kind: 'jump' },
  JumpAir: { loop: true, kind: 'jump' },
  JumpLand: { loop: false, kind: 'jump' }
};

/* Clips this controller can play directly. Legacy one-shots and loops keep
   their previous names; the locomotion states join them. */
const ONE_SHOT_CLIPS = ['Sit', 'StandUp', 'StartWalk', 'StopWalk', 'Turn', 'Interact', 'Accel', 'Decel', 'Stumble', 'JumpStart', 'JumpLand'];
const ONE_SHOT_MAX = {
  Sit: 1.4, StandUp: 1.4, Interact: 2.4, StartWalk: 0.5, StopWalk: 0.5, Turn: 0.9,
  Accel: 0.5, Decel: 0.6, Stumble: 0.75, JumpStart: 0.32, JumpLand: 0.55
};
// Seated clips exist in a variant per seat height (see SEAT_VARIANTS in
// src/characters.js) or per seat kind (the Rocketbox 'Table' clips for the
// desk seats): the character's `sitSuffix` selects it.
const SEAT_CLIPS = ['Sit', 'SitIdle', 'StandUp', 'SitType'];

/* When the locomotion pack is absent (the FBX fallback cast has only the 34
   Rocketbox clips) locomotion states degrade to the closest existing clip
   instead of falling back to Idle. */
const STATE_FALLBACK = {
  Jog: 'Run', Sprint: 'Run', WalkBack: 'Walk', StrafeLeft: 'Walk', StrafeRight: 'Walk',
  CrouchIdle: 'Idle', CrouchWalk: 'Walk', JumpStart: 'Idle', JumpAir: 'Idle', JumpLand: 'Idle',
  Accel: 'Walk', Decel: 'Walk', Stumble: 'Idle'
};

const BLEND_WINDOW = 0.15;      // ±15% speed around a gait boundary blends
const GAIT_HYSTERESIS = 0.04;   // ±4% speed keeps the current gait

const smooth01 = (u) => { const t = Math.max(0, Math.min(1, u)); return t * t * (3 - 2 * t); };

export function isGroundGait(name) { return GROUND_GAITS.includes(name); }
export function isForwardGait(name) { return FORWARD_GAITS.includes(name); }
export function isTransitionClip(name) { return TRANSITION_CLIPS.includes(name); }

export class LocomotionController {
  constructor(char) {
    this.char = char;
    this.current = null;
    this.oneShot = false;
    this.speed = 0;
    this.turnInPlace = 0;
    this.blend = { name: null, action: null, weight: 0, normalized: 0 };
  }

  /* ---------------- state catalog ---------------- */

  /* Cadence (ground speed the authored cycle covers) for a gait state, in
     this character's own scale. Walk / Run come from the measured clips of
     the rig; the locomotion pack clips are related to them by GAIT_RATIO. */
  cadenceFor(name) {
    const c = this.char || {};
    const w = c.walkClipSpeed || (c.walkSourceSpeed ? c.walkSourceSpeed * (c.strideScale || 1) : 0) || WALK_CLIP_SPEED;
    const r = c.runClipSpeed || (c.runSourceSpeed ? c.runSourceSpeed * (c.strideScale || 1) : 0) || RUN_CLIP_SPEED;
    if (name === 'Walk') return w;
    if (name === 'Run') return r;
    if (name === 'Jog') return r * GAIT_RATIO.Jog;
    if (name === 'Sprint') return r * GAIT_RATIO.Sprint;
    if (name === 'WalkBack') return w * GAIT_RATIO.WalkBack;
    if (name === 'StrafeLeft' || name === 'StrafeRight') return w * GAIT_RATIO.StrafeLeft;
    if (name === 'CrouchWalk') return w * GAIT_RATIO.CrouchWalk;
    return w;
  }

  /* Speed boundaries of the forward blend space:
     Walk | Jog | Run | Sprint (metres per second, this character's scale). */
  forwardBoundaries() {
    const w = this.cadenceFor('Walk');
    const r = this.cadenceFor('Run');
    const b0 = w * 1.45;
    const b1 = Math.max(r * 0.95, b0 + 0.15);
    // Run → Sprint sits below the player's own sprint speed (3.45 m/s) even
    // with the +4% hysteresis band, so a sprinting player always reaches Sprint.
    const b2 = Math.max(r * 1.12, b1 + 0.15);
    return [b0, b1, b2];
  }

  /* The forward gait for a ground speed, keeping the current gait inside a
     small hysteresis band so a speed hovering on a boundary never flickers. */
  selectForward(speed, current = this.current) {
    const b = this.forwardBoundaries();
    let idx = speed <= b[0] ? 0 : (speed <= b[1] ? 1 : (speed <= b[2] ? 2 : 3));
    const cur = FORWARD_GAITS.indexOf(current);
    if (cur >= 0 && cur !== idx) {
      const lower = cur > 0 ? b[cur - 1] : 0;
      const upper = cur < FORWARD_GAITS.length - 1 ? b[cur] : Infinity;
      if (speed >= lower * (cur > 0 ? 1 - GAIT_HYSTERESIS : 0) && speed <= upper * (cur < FORWARD_GAITS.length - 1 ? 1 + GAIT_HYSTERESIS : Infinity)) idx = cur;
    }
    return FORWARD_GAITS[idx];
  }

  /* Blend-space query: { lower, upper, weight } inside a boundary window
     (weight 0 = pure lower gait, 1 = pure upper), else null. */
  speedBlend(speed) {
    const b = this.forwardBoundaries();
    for (let i = 0; i < b.length; i++) {
      const boundary = b[i];
      const lo = boundary * (1 - BLEND_WINDOW);
      const hi = boundary * (1 + BLEND_WINDOW);
      if (speed > lo && speed < hi) {
        return { lower: FORWARD_GAITS[i], upper: FORWARD_GAITS[i + 1], weight: smooth01((speed - lo) / Math.max(1e-5, hi - lo)) };
      }
    }
    return null;
  }

  /* Unified selection from velocity and heading:
       speed      planar speed (m/s)
       fwd/right  velocity in the body's own frame (forward, right), any scale
       crouch     crouched state requested
     Returns a logical locomotion state name. */
  resolve(speed, fwd = 1, right = 0, opts = {}) {
    const crouch = !!opts.crouch;
    if (crouch) return speed > 0.12 ? 'CrouchWalk' : 'CrouchIdle';
    if (!(speed > 0.12)) return 'Idle';
    const m = Math.hypot(fwd, right);
    if (m > 1e-5) { fwd /= m; right /= m; } else { fwd = 1; right = 0; }
    if (Math.abs(right) > Math.abs(fwd) * 1.05 && Math.abs(right) > 0.25) {
      return right > 0 ? 'StrafeRight' : 'StrafeLeft';
    }
    if (fwd < -0.25 && Math.abs(fwd) >= Math.abs(right)) return 'WalkBack';
    return this.selectForward(speed, opts.current || this.current);
  }

  /* ---------------- clip lookup ---------------- */

  candidateKeys(name) {
    const g = this.char.clipSet || '';
    const seat = SEAT_CLIPS.includes(name) ? (this.char.sitSuffix || '') : '';
    const logical = name === 'Turn' ? (this.char.turnDirection === 'right' ? 'TurnRight' : 'TurnLeft') : name;
    return seat
      ? [logical + seat + g, logical + seat, logical + g, logical]
      : [logical + g, logical, name + g, name];
  }

  available(name) {
    const a = (this.char && this.char.actions) || {};
    return this.candidateKeys(name).some((k) => !!a[k]);
  }

  /* Resolve a requested state to the state actually playable on this
     character: locomotion states degrade to their closest base clip when the
     locomotion pack is not loaded (FBX fallback). */
  resolveState(name) {
    if (!name) return name;
    if (!this.available(name)) {
      const fb = STATE_FALLBACK[name];
      if (fb && this.available(fb)) return fb;
      if (LOCOMOTION_STATES[name] && this.available('Idle')) return 'Idle';
    }
    return name;
  }

  clip(name) {
    const a = this.char.actions || {};
    const resolved = this.resolveState(name);
    for (const k of this.candidateKeys(resolved)) if (a[k]) return a[k];
    if (resolved !== name && !this.available(name)) {
      const fb = STATE_FALLBACK[name];
      if (fb) for (const k of this.candidateKeys(fb)) if (a[k]) return a[k];
    }
    return a['Idle' + (this.char.clipSet || '')] || a.IdleM || a.IdleF || a.Idle || Object.values(a)[0] || null;
  }

  /* ---------------- playback ---------------- */

  play(name, fade = 0.25, opts = null) {
    const state = this.resolveState(name);
    if (this.current === state && !(opts && opts.restart)) return;
    const next = this.clip(state);
    if (!next) return;
    const prev = this.current ? this.clip(this.current) : null;
    const oneShot = !!(opts && opts.oneShot) || ONE_SHOT_CLIPS.includes(state);
    const gaitState = LOCOMOTION_STATES[state];
    this._clearBlend();
    next.reset();
    next.enabled = true;
    next.setEffectiveWeight(1);
    if (oneShot) {
      next.setLoop(THREE.LoopOnce, 1);
      next.clampWhenFinished = true;
      next.setEffectiveTimeScale(1);
      next.fadeIn(fade).play();
    } else {
      next.setLoop(THREE.LoopRepeat, Infinity);
      next.clampWhenFinished = false;
      const clip = next.getClip ? next.getClip() : null;
      const id = this.char.id || (this.char.seed || 1);
      const dur = clip && clip.duration ? clip.duration : 2;
      // Ground gaits carry the normalised gait phase across a gait change, so
      // the new cycle begins on the same support foot; every other loop keeps
      // a per-person phase and cadence so a crowd does not move in lockstep.
      const prevState = this.current;
      const gaitSwap = gaitState && gaitState.kind !== 'idle' && prev && prevState &&
        LOCOMOTION_STATES[prevState] && LOCOMOTION_STATES[prevState].cadence;
      if (gaitSwap) {
        const prevClip = prev.getClip ? prev.getClip() : null;
        const prevDur = prevClip && prevClip.duration ? prevClip.duration : dur;
        const phase = ((prev.time || 0) / prevDur) % 1;
        next.time = (((phase % 1) + 1) % 1) * dur;
      } else {
        // Per-person variation (ticket ee59505c) replaces the id-based loop
        // phase with a unique phase offset so same-model colleagues never step
        // in lockstep; without variation the original deterministic phase holds.
        const gv = this.char && this.char.variation && this.char.variation.gait;
        const basePhase = gv && Number.isFinite(gv.phase)
          ? gv.phase
          : (id * 0.371 + (this.char.seed || 1) * 0.193 + state.length * 0.117) % 1;
        next.time = (((basePhase % 1) + 1) % 1) * dur;
      }
      const isGait = !!(gaitState && gaitState.cadence);
      const gv = this.char && this.char.variation ? this.char.variation : null;
      const gestureK = gv && gv.gesture && ['Present', 'Interact', 'Wave', 'Point', 'Talk'].includes(state) ? (gv.gesture.rate || 1) : 1;
      const rate = isGait || state === 'Type' || state === 'SitType'
        ? 1
        : (gv && gv.gait ? (gv.gait.rate || 1) : 0.93 + (((id * 7 + (this.char.seed || 1) * 3 + state.length) % 9) * 0.0175)) * gestureK;
      next.setEffectiveTimeScale(rate);
      next.fadeIn(fade).play();
    }
    if (prev && prev !== next) prev.fadeOut(fade);
    this.current = state;
    this.oneShot = oneShot;
    // One-shot clips are timed by the controller itself, so their completion
    // is known even when the mixer is not advanced (fast-forward, tests).
    if (oneShot) {
      const clip = next.getClip ? next.getClip() : null;
      this.oneShotTime = 0;
      const maxDur = (opts && opts.duration) || ONE_SHOT_MAX[state] || (clip ? clip.duration : 1.0);
      this.oneShotDuration = clip ? Math.min(clip.duration, maxDur) : maxDur;
    }
    if (LOCOMOTION_STATES[state] && LOCOMOTION_STATES[state].cadence) this.setSpeed(this.speed);
  }

  tickOneShot(dt) {
    if (this.oneShot) this.oneShotTime = (this.oneShotTime || 0) + dt;
  }

  /* Stride warping: the active gait advances at the speed the character is
     actually moving, clamped to the gait's warp range. Forward gaits also
     update the two-state blend around gait boundaries. */
  setSpeed(speed) {
    this.speed = Number.isFinite(speed) ? Math.max(0, speed) : 0;
    const act = this.current ? this.clip(this.current) : null;
    if (act) {
      const st = LOCOMOTION_STATES[this.current];
      if (st && st.cadence) {
        const gv = this.char && this.char.variation && this.char.variation.gait;
        const cad = this.cadenceFor(this.current) * (gv && Number.isFinite(gv.cadence) ? gv.cadence : 1);
        const warp = st.warp || [0.5, 1.6];
        act.setEffectiveTimeScale(THREE.MathUtils.clamp(this.speed / Math.max(0.1, cad), warp[0], warp[1]));
      }
    }
    this._updateSpeedBlend();
    return act && act.getEffectiveTimeScale ? act.getEffectiveTimeScale() : 1;
  }

  _clearBlend() {
    const b = this.blend;
    if (b && b.action) {
      try { b.action.setEffectiveWeight(0); b.action.stop(); } catch (e) { /* noop */ }
    }
    if (b) { b.name = null; b.action = null; b.weight = 0; b.normalized = 0; }
  }

  /* Two-state speed blend space between adjacent forward gaits. The primary
     action keeps weight 1; the neighbouring gait runs as a secondary action
     whose weight w2 gives the normalised blend fractions 1/(1+w2) and
     w2/(1+w2) (three's mixer normalises cumulative weights). */
  _updateSpeedBlend() {
    const blend = this.blend || (this.blend = { name: null, action: null, weight: 0, normalized: 0 });
    let secName = null, w2 = 0;
    if (!this.oneShot && isForwardGait(this.current)) {
      const q = this.speedBlend(this.speed);
      if (q) {
        if (this.current === q.lower) { secName = q.upper; w2 = q.weight / Math.max(0.05, 1 - q.weight); }
        else if (this.current === q.upper) { secName = q.lower; w2 = (1 - q.weight) / Math.max(0.05, q.weight); }
      }
    }
    if (!secName || w2 < 0.02) {
      if (blend.action) {
        try { blend.action.setEffectiveWeight(0); blend.action.stop(); } catch (e) { /* noop */ }
      }
      blend.name = null; blend.action = null; blend.weight = 0; blend.normalized = 0;
      return;
    }
    const prim = this.clip(this.current);
    let act = blend.action;
    if (blend.name !== secName || !act) {
      if (act) { try { act.setEffectiveWeight(0); act.stop(); } catch (e) { /* noop */ } }
      act = this.clip(secName);
      if (!act || act === prim) { blend.name = null; blend.action = null; blend.weight = 0; blend.normalized = 0; return; }
      act.reset();
      act.enabled = true;
      act.setLoop(THREE.LoopRepeat, Infinity);
      act.clampWhenFinished = false;
      act.setEffectiveWeight(0);
      act.play();
      const primClip = prim && prim.getClip ? prim.getClip() : null;
      const secClip = act.getClip ? act.getClip() : null;
      if (primClip && secClip && primClip.duration > 0 && secClip.duration > 0) {
        const ph = ((((prim.time || 0) / primClip.duration) % 1) + 1) % 1;
        act.time = ph * secClip.duration;
      }
      blend.name = secName;
      blend.action = act;
    }
    const st = LOCOMOTION_STATES[secName] || {};
    const warp = st.warp || [0.5, 1.6];
    const cad = this.cadenceFor(secName);
    act.setEffectiveTimeScale(THREE.MathUtils.clamp(this.speed / Math.max(0.1, cad), warp[0], warp[1]));
    w2 = Math.min(1, w2);
    act.setEffectiveWeight(w2);
    blend.weight = w2;
    blend.normalized = w2 / (1 + w2);
  }

  /* Live blend readout for tests and the motion overlay. */
  blendInfo() {
    const b = this.blend;
    return {
      primary: this.current,
      secondary: b && b.action && b.name ? b.name : null,
      weight: b && b.action && b.name ? +b.weight.toFixed(4) : 0,
      secondaryFraction: b && b.action && b.name ? +b.normalized.toFixed(4) : 0
    };
  }

  /* True while a one-shot clip (Sit / StandUp / transitions / stumble) is
     still playing. */
  busy() {
    if (!this.oneShot || !this.current) return false;
    return (this.oneShotTime || 0) < ((this.oneShotDuration || 1) - 0.001);
  }

  finishedOneShot() {
    return this.oneShot && !this.busy();
  }

  update(dt) {
    // oneShotTime is advanced once per fixed simulation step by the runtime, so
    // clip completion is independent of render sampling; this only advances
    // the mixer.
    if (this.char.mixer) this.char.mixer.update(dt);
  }

  /* Normalised progress through the clip that is actually playing. */
  phase() {
    if (!this.current) return 0;
    const act = this.clip(this.current);
    const clip = act && act.getClip ? act.getClip() : null;
    if (!act || !clip || !(clip.duration > 0)) return 0;
    return (((act.time || 0) / clip.duration) % 1 + 1) % 1;
  }

  /* Real clip name (for the debug/capture overlay) against the logical state. */
  clipName(logical = this.current) {
    const act = logical ? this.clip(logical) : null;
    const clip = act && act.getClip ? act.getClip() : null;
    return clip ? clip.name : null;
  }

  dispose() {
    this._clearBlend();
    if (this.char.mixer) { try { this.char.mixer.stopAllAction(); } catch (e) { /* noop */ } }
  }
}
