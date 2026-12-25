const MAX_FIXED_SAMPLES = 3600;
const MAX_FRAME_SAMPLES = 7200;
const MAX_COMMANDS = 3600;
const MAX_POSE_SAMPLES = 3600;

function round(value, scale = 1000) {
  return Number.isFinite(value) ? Math.round(value * scale) / scale : null;
}

function compactCharacter(ch) {
  const foot = ch.footContacts || {};
  const action = ch.anim && ch.anim.current ? ch.anim.clip(ch.anim.current) : null;
  const target = ch.gazeTarget || {};
  return [
    ch.id,
    round(ch.x, 100), round(ch.z, 100), round(ch.renderY || 0, 100), round(ch.yaw, 1000), round(ch.speed, 100),
    ch.sm ? ch.sm.currentName : 'player', round(ch.sm ? ch.sm.time : 0),
    ch.anim ? ch.anim.current : null, round(action && action.time ? action.time : 0),
    round(action && action.getEffectiveTimeScale ? action.getEffectiveTimeScale() : 1, 100),
    ch.lodDiv || 1, ch.seat ? ch.seat.id : null,
    foot.L && foot.L.locked ? 1 : 0, foot.R && foot.R.locked ? 1 : 0,
    ch.goal ? [round(ch.goal.x, 100), round(ch.goal.z, 100)] : null,
    [round(target.yaw || 0, 1000), round(target.pitch || 0, 1000), !!target.visible],
    ch.recovered ? 1 : 0, ch.recoverCount || 0
  ];
}

function point(bone) {
  if (!bone || !bone.matrixWorld) return null;
  const e = bone.matrixWorld.elements;
  return [round(e[12], 1000), round(e[13], 1000), round(e[14], 1000)];
}

export class MotionDiagnostics {
  constructor() {
    this.capture = null;
    this.lastCapture = null;
    this.rawFrames = [];
    this.frameCounter = 0;
    this.rawMaxMs = 0;
  }

  start(meta = {}) {
    // The raw-frame report describes this capture's window, not an earlier
    // boot stall before the user or test started recording.
    this.rawFrames = [];
    this.rawMaxMs = 0;
    this.capture = {
      version: 1,
      label: String(meta.label || 'motion capture').slice(0, 80),
      seed: Number.isFinite(meta.seed) ? meta.seed >>> 0 : null,
      scene: { identityId: meta.identityId || null, deptId: meta.deptId || null },
      layoutSignature: meta.layoutSignature || null,
      scenario: meta.scenario || null,
      camera: meta.camera || null,
      simulationTime: Number.isFinite(meta.simulationTime) ? round(meta.simulationTime) : 0,
      stepIndex: Number.isFinite(meta.stepIndex) ? meta.stepIndex : 0,
      fixedSteps: Number.isFinite(meta.fixedSteps) ? meta.fixedSteps : 0,
      brainAccum: Number.isFinite(meta.brainAccum) ? round(meta.brainAccum) : 0,
      accum: Number.isFinite(meta.accum) ? meta.accum : 0,
      startedAt: new Date().toISOString(),
      focusCharId: Number.isFinite(meta.focusCharId) ? meta.focusCharId : null,
      initial: meta.initial || null,
      initialInput: meta.initialInput || null,
      seats: meta.seats || [],
      interactions: meta.interactions || null,
      frames: [],
      poses: [],
      steps: [],
      commands: []
    };
    return { started: true, label: this.capture.label, focusCharId: this.capture.focusCharId, frameLimit: MAX_FRAME_SAMPLES, fixedSampleLimit: MAX_FIXED_SAMPLES, poseSampleLimit: MAX_POSE_SAMPLES };
  }

  stop() {
    if (!this.capture) return this.lastCapture;
    this.capture.endedAt = new Date().toISOString();
    this.lastCapture = this.capture;
    this.capture = null;
    return this.lastCapture;
  }

  recordFrame(rawDt, simTime, fixedSteps, backlog, input, frameDt = rawDt) {
    const ms = Math.max(0, Number(rawDt) || 0) * 1000;
    const dtMs = Math.max(0, Number(frameDt) || 0) * 1000;
    this.frameCounter++;
    this.rawMaxMs = Math.max(this.rawMaxMs, ms);
    this.rawFrames.push(ms);
    if (this.rawFrames.length > MAX_FRAME_SAMPLES) this.rawFrames.shift();
    if (!this.capture) return;
    const frames = this.capture.frames;
    frames.push({
      frame: this.frameCounter, simTime: round(simTime), rawDtMs: round(ms, 100), dtMs: round(dtMs, 100),
      fixedSteps, backlog: round(backlog),
      input: input ? {
        f: round(input.f, 1000), s: round(input.s, 1000), sprint: !!input.sprint,
        canMove: !!input.canMove, yaw: round(input.yaw, 1000)
      } : null
    });
    if (frames.length > MAX_FRAME_SAMPLES) frames.shift();
  }

  /* Frame-addressable capture question: what was true on the frame the
     reviewer selected? The frame holds the raw clock and input; the nearest
     fixed-step and pose rows hold state, clip, speeds, contacts and decision
     facts. No live query is needed to reconstruct why the body moved. */
  inspectFrame(index, source = null) {
    const capture = source || this.capture || this.lastCapture;
    if (!capture || !capture.frames.length) return null;
    const i = Math.max(0, Math.min(capture.frames.length - 1, Math.round(Number(index) || 0)));
    const frame = capture.frames[i];
    let nearestStep = null, nearestPose = null;
    let bestStep = Infinity, bestPose = Infinity;
    for (const row of capture.steps || []) {
      const dt = Math.abs((row[0] || 0) - frame.simTime);
      if (dt < bestStep) { bestStep = dt; nearestStep = row; }
    }
    for (const pose of capture.poses || []) {
      const dt = Math.abs((pose.t || 0) - frame.simTime);
      if (dt < bestPose) { bestPose = dt; nearestPose = pose; }
    }
    const focus = capture.focusCharId;
    const compact = nearestStep ? nearestStep.slice(1).find(c => c[0] === focus) : null;
    return {
      frameIndex: i, frame: Object.assign({}, frame),
      nearestStep: nearestStep ? { t: nearestStep[0], deltaMs: round(bestStep * 1000, 100), focus: compact } : null,
      nearestPose: nearestPose ? Object.assign({}, nearestPose, { deltaMs: round(bestPose * 1000, 100) }) : null,
      capture: {
        label: capture.label, scenario: capture.scenario || null, seed: capture.seed,
        identityId: capture.scene && capture.scene.identityId,
        deptId: capture.scene && capture.scene.deptId,
        layoutSignature: capture.layoutSignature, focusCharId: focus
      }
    };
  }

  compareCaptures(a, b) {
    if (!a || !b) return { comparable: false, reason: 'missing-capture' };
    if (a.layoutSignature !== b.layoutSignature) return { comparable: false, reason: 'layout-mismatch' };
    const as = a.steps || [], bs = b.steps || [];
    const n = Math.min(as.length, bs.length);
    let maxPosition = 0, maxYaw = 0, mismatchedStates = 0, firstDivergence = null;
    for (let i = 0; i < n; i++) {
      const timeDelta = Math.abs((as[i][0] || 0) - (bs[i][0] || 0));
      const rowA = new Map(as[i].slice(1).map(c => [c[0], c]));
      const rowB = new Map(bs[i].slice(1).map(c => [c[0], c]));
      for (const [id, ca] of rowA) {
        const cb = rowB.get(id);
        if (!cb) continue;
        const dist = Math.hypot(ca[1] - cb[1], ca[2] - cb[2]);
        const dyaw = Math.abs(((ca[4] - cb[4] + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI);
        if (ca[6] !== cb[6] || ca[7] !== cb[7]) mismatchedStates++;
        if (dist > maxPosition) maxPosition = dist;
        if (dyaw > maxYaw) maxYaw = dyaw;
        if (!firstDivergence && (dist > 0.02 || dyaw > 0.05 || timeDelta > 0.02)) {
          firstDivergence = { step: i, timeA: as[i][0], timeB: bs[i][0], charId: id, distance: round(dist), yaw: round(dyaw), stateA: ca[6], stateB: cb[6] };
        }
      }
    }
    return {
      comparable: true,
      stepsCompared: n, maxPositionDelta: round(maxPosition), maxYawDelta: round(maxYaw),
      stateMismatches: mismatchedStates, firstDivergence,
      sameCommandCount: (a.commands || []).length === (b.commands || []).length
    };
  }

  recordStep(time, chars) {
    if (!this.capture) return;
    const steps = this.capture.steps;
    steps.push([round(time), ...chars.map(compactCharacter)]);
    if (steps.length > MAX_FIXED_SAMPLES) steps.shift();
  }

  recordCommand(seconds, input) {
    if (!this.capture || this.capture.commands.length >= MAX_COMMANDS) return;
    this.capture.commands.push({
      seconds: round(seconds),
      input: input ? { f: round(input.f, 1000), s: round(input.s, 1000), sprint: !!input.sprint, canMove: !!input.canMove, yaw: round(input.yaw) } : null
    });
  }

  recordPose(time, ch) {
    if (!this.capture || !ch || (this.capture.focusCharId !== null && ch.id !== this.capture.focusCharId)) return;
    const b = ch.bones || {};
    const poses = this.capture.poses;
    poses.push({
      t: round(time), id: ch.id, state: ch.sm ? ch.sm.currentName : 'player',
      anim: ch.anim ? ch.anim.current : null,
      hips: point(b.Hips || b.Bip01_Pelvis),
      head: point(b.Head || b.Bip01_Head),
      kneeL: point(b.Bip01_L_Calf || b.LeftLeg), kneeR: point(b.Bip01_R_Calf || b.RightLeg),
      ankleL: point(b.LeftFoot || b.Bip01_L_Foot), ankleR: point(b.RightFoot || b.Bip01_R_Foot),
      toeL: point(b.LeftToe_End || b.Bip01_L_Toe0), toeR: point(b.RightToe_End || b.Bip01_R_Toe0),
      wristL: point(b.LeftHand || b.Bip01_L_Hand), wristR: point(b.RightHand || b.Bip01_R_Hand),
      targetL: ch.handTargets && ch.handTargets.left ? [round(ch.handTargets.left.x, 1000), round(ch.handTargets.left.y, 1000), round(ch.handTargets.left.z, 1000)] : null,
      targetR: ch.handTargets && ch.handTargets.right ? [round(ch.handTargets.right.x, 1000), round(ch.handTargets.right.y, 1000), round(ch.handTargets.right.z, 1000)] : null,
      gaze: ch.gazeTarget ? {
        yaw: round(ch.gazeTarget.yaw, 1000), pitch: round(ch.gazeTarget.pitch, 1000),
        headYaw: round(ch.gazeTarget.headYaw, 1000), visible: !!ch.gazeTarget.visible,
        targetKey: ch.gazeTarget.targetKey || null,
        world: ch.gazeTarget.world ? [round(ch.gazeTarget.world.x, 100), round(ch.gazeTarget.world.y, 100), round(ch.gazeTarget.world.z, 100)] : null
      } : null,
      seat: ch.seat ? { id: ch.seat.id, phase: ch.seat.phase || null, y: round(ch.seat.y, 1000) } : null,
      feet: {
        L: ch.footContacts && ch.footContacts.L ? { mode: ch.footContacts.L.mode, target: [round(ch.footContacts.L.target.x, 1000), round(ch.footContacts.L.target.y, 1000), round(ch.footContacts.L.target.z, 1000)], slip: round(ch.footContacts.L.lastSlip || 0, 10000) } : null,
        R: ch.footContacts && ch.footContacts.R ? { mode: ch.footContacts.R.mode, target: [round(ch.footContacts.R.target.x, 1000), round(ch.footContacts.R.target.y, 1000), round(ch.footContacts.R.target.z, 1000)], slip: round(ch.footContacts.R.lastSlip || 0, 10000) } : null
      },
      decision: ch.brain && ch.brain.decisionLog && ch.brain.decisionLog.length ? Object.assign({}, ch.brain.decisionLog[ch.brain.decisionLog.length - 1]) : null
    });
    if (poses.length > MAX_POSE_SAMPLES) poses.shift();
  }

  report() {
    const sorted = this.rawFrames.slice().sort((a, b) => a - b);
    const at = (p) => sorted.length ? round(sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))], 100) : 0;
    return {
      capturing: !!this.capture,
      label: this.capture ? this.capture.label : (this.lastCapture && this.lastCapture.label) || null,
      rawFrames: sorted.length,
      rawFrameMs: { p50: at(0.5), p95: at(0.95), max: round(this.rawMaxMs, 100) },
      capturedFrames: this.capture ? this.capture.frames.length : (this.lastCapture ? this.lastCapture.frames.length : 0),
      capturedPoses: this.capture ? this.capture.poses.length : (this.lastCapture ? this.lastCapture.poses.length : 0),
      capturedSteps: this.capture ? this.capture.steps.length : (this.lastCapture ? this.lastCapture.steps.length : 0),
      replayCommands: this.capture ? this.capture.commands.length : (this.lastCapture ? this.lastCapture.commands.length : 0)
    };
  }

  snapshot() {
    return this.capture || this.lastCapture || null;
  }
}
