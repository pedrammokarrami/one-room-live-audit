import * as THREE from 'three';

/* =========================================================
   AIGAMERIA CHARACTER ENGINE — locomotion / animation controller

   One AnimationMixer per character, playing the skeleton's own
   keyframed clips through AnimationAction cross-fades. Walk and Run
   advance at the speed the body is actually moving, so the stride and
   the ground speed agree (no foot skating); turns are turned at a
   limited rate by the body's facing, never by snapping the clip.
   ========================================================= */

const WALK_CLIP_SPEED = 2.08;   // m/s the authored Walk cadence covers
const RUN_CLIP_SPEED = 3.45;    // m/s the authored Run cadence covers
const ONE_SHOT_CLIPS = ['Sit', 'StandUp', 'StartWalk', 'StopWalk', 'Turn', 'Interact'];
// The Rocketbox Sit / StandUp clips include a long settle after the body is
// already down (or up), the Interact clip is a 22 s presentation and the
// walk clips have no short start/stop gesture: the one-shots are timed over
// the part that moves (the same spans the old procedural clips covered).
const ONE_SHOT_MAX = { Sit: 1.4, StandUp: 1.4, Interact: 2.4, StartWalk: 0.5, StopWalk: 0.5, Turn: 0.9 };
const LOOP_CLIPS = ['Idle', 'Walk', 'Run', 'Type', 'SitType', 'Talk', 'Listen', 'Present', 'SitIdle'];
// Seated clips exist in a variant per seat height (see SEAT_VARIANTS in
// src/characters.js) or per seat kind (the Rocketbox 'Table' clips for the
// desk seats): the character's `sitSuffix` selects it.
const SEAT_CLIPS = ['Sit', 'SitIdle', 'StandUp', 'SitType'];

export class LocomotionController {
  constructor(char) {
    this.char = char;
    this.current = null;
    this.oneShot = false;
    this.speed = 0;
    this.turnInPlace = 0;
  }

  clip(name) {
    const a = this.char.actions;
    const g = this.char.clipSet || '';
    const logical = name === 'Turn' ? (this.char.turnDirection === 'right' ? 'TurnRight' : 'TurnLeft') : name;
    const seat = SEAT_CLIPS.includes(name) ? (this.char.sitSuffix || '') : '';
    const tries = seat
      ? [logical + seat + g, logical + seat, logical + g, logical]
      : [logical + g, logical, name + g, name];
    for (const k of tries) if (a[k]) return a[k];
    return a['Idle' + g] || a.IdleM || a.IdleF || a.Idle || Object.values(a)[0] || null;
  }

  play(name, fade = 0.25) {
    if (this.current === name) return;
    const next = this.clip(name);
    if (!next) return;
    const prev = this.current ? this.clip(this.current) : null;
    const oneShot = ONE_SHOT_CLIPS.includes(name);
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
      // Every person starts a loop at their own phase and a slightly different
      // cadence: a crowd no longer breathes, glances and types in lockstep.
      // When changing directly between Walk and Run, carry the normalised gait
      // phase instead of rolling a new random start, so the new gait begins on
      // the same support foot.
      const clip = next.getClip ? next.getClip() : null;
      const id = this.char.id || (this.char.seed || 1);
      const dur = clip && clip.duration ? clip.duration : 2;
      const gaitSwap = (name === 'Walk' || name === 'Run') &&
        (this.current === 'Walk' || this.current === 'Run') && prev;
      if (gaitSwap) {
        const prevClip = prev.getClip ? prev.getClip() : null;
        const prevDur = prevClip && prevClip.duration ? prevClip.duration : dur;
        const phase = ((prev.time || 0) / prevDur) % 1;
        next.time = phase * dur;
      } else {
        next.time = (((id * 0.371 + (this.char.seed || 1) * 0.193 + name.length * 0.117) % 1) * dur);
      }
      const rate = name === 'Walk' || name === 'Run' || name === 'Type' || name === 'SitType'
        ? 1
        : 0.93 + (((id * 7 + this.char.seed * 3 + name.length) % 9) * 0.0175);
      next.setEffectiveTimeScale(rate);
      next.fadeIn(fade).play();
    }
    if (prev && prev !== next) prev.fadeOut(fade);
    this.current = name;
    this.oneShot = oneShot;
    // One-shot clips are timed by the controller itself, so their completion
    // is known even when the mixer is not advanced (fast-forward, tests).
    if (oneShot) {
      const clip = next.getClip ? next.getClip() : null;
      this.oneShotTime = 0;
      this.oneShotDuration = clip ? Math.min(clip.duration, ONE_SHOT_MAX[name] || clip.duration) : 1.0;
    }
    if (name === 'Walk' || name === 'Run') this.setSpeed(this.speed);
  }

  tickOneShot(dt) {
    if (this.oneShot) this.oneShotTime = (this.oneShotTime || 0) + dt;
  }

  /* The clip advances at the speed the character is actually moving. */
  setSpeed(speed) {
    this.speed = speed;
    const act = this.current ? this.clip(this.current) : null;
    if (!act) return;
    if (this.current === 'Walk') {
      act.setEffectiveTimeScale(THREE.MathUtils.clamp(speed / (this.char.walkClipSpeed || WALK_CLIP_SPEED), 0.35, 1.35));
    } else if (this.current === 'Run') {
      act.setEffectiveTimeScale(THREE.MathUtils.clamp(speed / (this.char.runClipSpeed || RUN_CLIP_SPEED), 0.55, 1.45));
    }
  }

  /* True while a one-shot clip (Sit / StandUp) is still playing. */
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
    if (this.char.mixer) { try { this.char.mixer.stopAllAction(); } catch (e) { /* noop */ } }
  }
}
