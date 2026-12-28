/* =========================================================
   ROOM AUDIO — QA 11C (procedural fallback, no external recordings)

   Every sound here is generated with WebAudio: filtered noise for the room
   tone, short envelopes for footsteps, door, typing, phone and coffee. No
   music and no third-party audio file is bundled; the plan's requirement for
   licensed non-musical recordings is therefore reported as BLOCKED for the
   recorded-sound part, while the spatial/event/duck/persistence mechanics are
   implemented and testable. Master stays below clipping (compressor + 0.7 gain).
   ========================================================= */

export class RoomAudio {
  constructor(opts = {}) {
    this.storageKey = opts.storageKey || 'oneRoom.audio.v1';
    this.ctx = null;
    this.nodes = {};
    this.identity = 'startup';
    this.roomId = 'all';
    this.muted = false;
    this.volume = 0.8;
    this.ducked = false;
    this.peak = 0;
    this.events = 0;
    this.accents = 0;
    this.spatialEvents = 0;
    this.lastSpatial = null;
    this.listener = { x: 0, y: 1.6, z: 0, fx: 0, fy: 0, fz: -1 };
    this.reverbBuffers = new Map();
    this.load();
  }

  load() {
    try {
      if (typeof localStorage === 'undefined') return;
      const data = JSON.parse(localStorage.getItem(this.storageKey) || '{}');
      if (typeof data.muted === 'boolean') this.muted = data.muted;
      if (typeof data.volume === 'number') this.volume = Math.max(0, Math.min(1, data.volume));
    } catch (e) { /* default settings */ }
  }

  save() {
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(this.storageKey, JSON.stringify({ muted: this.muted, volume: this.volume })); } catch (e) { /* private mode */ }
  }

  start() {
    if (this.ctx || typeof window === 'undefined') return false;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      this.ctx = new AC();
      const ctx = this.ctx;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -12; comp.knee.value = 18; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.18;
      const master = ctx.createGain(); master.gain.value = this.muted ? 0 : this.volume * 0.7;
      master.connect(comp); comp.connect(ctx.destination);
      const ambient = ctx.createGain(); ambient.gain.value = 0.0;
      const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 520;
      ambient.connect(filter); filter.connect(master);
      // Procedural room tone: 3 s of pink-ish noise looping through a lowpass.
      const len = Math.floor(ctx.sampleRate * 3);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + white * 0.0990460; b1 = 0.96300 * b1 + white * 0.2965164; b2 = 0.57000 * b2 + white * 1.0526913;
        data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.18;
      }
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true; src.connect(ambient); src.start();
      // Second noise layer: server-air / HVAC / hush character per identity.
      const air = ctx.createGain(); air.gain.value = 0.0;
      const airFilter = ctx.createBiquadFilter(); airFilter.type = 'bandpass'; airFilter.frequency.value = 900; airFilter.Q.value = 0.7;
      air.connect(airFilter); airFilter.connect(master);
      const airSrc = ctx.createBufferSource(); airSrc.buffer = buf; airSrc.loop = true; airSrc.playbackRate.value = 1.37; airSrc.connect(air); airSrc.start();
      // Room reverb: an identity-specific impulse response feeds a convolver so
      // the bed and spatial one-shots sit in the same acoustic space.
      const reverb = ctx.createConvolver();
      const reverbGain = ctx.createGain(); reverbGain.gain.value = 0.2;
      reverb.connect(reverbGain); reverbGain.connect(master);
      filter.connect(reverb); airFilter.connect(reverb);
      this.nodes = { master, ambient, filter, air, airFilter, comp, noise: buf, src, airSrc, reverb, reverbGain };
      this._applyScene();
      this._fadeAmbient(this._ambientLevel(), 1.2);
      return true;
    } catch (e) { this.ctx = null; return false; }
  }

  /* ---------- spatial audio: HRTF panner + wall occlusion ---------- */
  _reverbSeconds(identityId) {
    const map = { startupworld: 1.25, startup: 1.1, techlab: 1.8, psychology: 0.85, hq: 1.45 };
    return map[identityId] || 1.1;
  }

  _impulse(identityId) {
    const key = identityId || 'startup';
    if (this.reverbBuffers.has(key)) return this.reverbBuffers.get(key);
    const ctx = this.ctx;
    if (!ctx) return null;
    const seconds = this._reverbSeconds(key);
    const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let seed = 1234567 + ch * 7919 + key.length * 131;
      for (let i = 0; i < len; i++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const noise = (seed / 4294967296) * 2 - 1;
        d[i] = noise * Math.pow(1 - i / len, 2.6) * 0.55;
      }
    }
    this.reverbBuffers.set(key, buf);
    return buf;
  }

  _applyScene() {
    if (!this.ctx || !this.nodes.filter) return;
    const p = this._sceneProfile();
    const t = this.ctx.currentTime;
    try {
      this.nodes.filter.frequency.setTargetAtTime(p.cut, t, 0.4);
      if (this.nodes.airFilter) this.nodes.airFilter.frequency.setTargetAtTime(p.air, t, 0.5);
      if (this.nodes.air) this.nodes.air.gain.setTargetAtTime(p.gain * 0.55, t, 0.5);
      if (this.nodes.reverb) {
        const buf = this._impulse(this.identity);
        if (buf && this.nodes.reverb.buffer !== buf) this.nodes.reverb.buffer = buf;
      }
    } catch (e) { /* noop */ }
  }

  /* Listener pose follows the camera (position + forward). */
  setListener(x, y, z, fx, fy, fz) {
    this.listener.x = x; this.listener.y = y; this.listener.z = z;
    const len = Math.hypot(fx, fy, fz) || 1;
    this.listener.fx = fx / len; this.listener.fy = fy / len; this.listener.fz = fz / len;
    if (!this.ctx || !this.ctx.listener) return;
    const l = this.ctx.listener; const t = this.ctx.currentTime;
    try {
      if (l.positionX) {
        l.positionX.setTargetAtTime(this.listener.x, t, 0.03);
        l.positionY.setTargetAtTime(this.listener.y, t, 0.03);
        l.positionZ.setTargetAtTime(this.listener.z, t, 0.03);
        l.forwardX.setTargetAtTime(this.listener.fx, t, 0.03);
        l.forwardY.setTargetAtTime(this.listener.fy, t, 0.03);
        l.forwardZ.setTargetAtTime(this.listener.fz, t, 0.03);
        l.upX.setValueAtTime(0, t); l.upY.setValueAtTime(1, t); l.upZ.setValueAtTime(0, t);
      } else if (l.setPosition) {
        l.setPosition(this.listener.x, this.listener.y, this.listener.z);
        l.setOrientation(this.listener.fx, this.listener.fy, this.listener.fz, 0, 1, 0);
      }
    } catch (e) { /* noop */ }
  }

  /* Spatial one-shot at a world position. `occluded` routes it through a
     low-pass filter (muffled behind a wall or tall furniture); HRTF panning and
     inverse-distance attenuation come from the PannerNode itself. */
  spatial(kind = 'phone', x = 0, y = 1.2, z = 0, opts = {}) {
    if (!this.ctx || this.muted) return false;
    try {
      const ctx = this.ctx;
      const panner = ctx.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = 1.4;
      panner.maxDistance = 16;
      panner.rolloffFactor = 1.1;
      if (panner.positionX) {
        panner.positionX.value = x; panner.positionY.value = y; panner.positionZ.value = z;
      } else if (panner.setPosition) panner.setPosition(x, y, z);
      const occluded = !!opts.occluded;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = occluded ? 850 : 12000;
      filter.Q.value = 0.7;
      filter.connect(panner);
      panner.connect(this.nodes.master);
      if (this.nodes.reverb) panner.connect(this.nodes.reverb);
      const t = ctx.currentTime;
      const bursts = [];
      if (kind === 'keyboard' || kind === 'type') {
        const n = 2 + Math.floor(Math.random() * 4);
        for (let i = 0; i < n; i++) bursts.push({ delay: i * 70, freq: 1400 + Math.random() * 500, dur: 0.025, gain: 0.09, type: 'square' });
      } else if (kind === 'phone') {
        bursts.push({ delay: 0, freq: 880, dur: 0.12, gain: 0.16, type: 'sine' });
        bursts.push({ delay: 0, freq: 1100, dur: 0.12, gain: 0.13, type: 'sine' });
      } else if (kind === 'coffee' || kind === 'espresso') {
        bursts.push({ delay: 0, freq: 320, dur: 0.2, gain: 0.13, type: 'sine' });
        bursts.push({ delay: 40, freq: 2100, dur: 0.4, gain: 0.07, type: 'sawtooth' });
      } else if (kind === 'murmur') {
        bursts.push({ delay: 0, freq: 180 + Math.random() * 60, dur: 0.5, gain: 0.12, type: 'triangle' });
      } else {
        bursts.push({ delay: 0, freq: 700 + Math.random() * 300, dur: 0.1, gain: 0.1, type: 'sine' });
      }
      for (const b of bursts) {
        const start = t + b.delay / 1000;
        const osc = ctx.createOscillator(); osc.type = b.type; osc.frequency.value = b.freq;
        const g = ctx.createGain(); g.gain.value = 0;
        osc.connect(g); g.connect(filter);
        g.gain.setValueAtTime(0, start);
        g.gain.linearRampToValueAtTime(b.gain, start + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, start + b.dur);
        osc.start(start); osc.stop(start + b.dur + 0.02);
        osc.onended = () => { try { osc.disconnect(); g.disconnect(); } catch (e) { /* noop */ } };
      }
      this.spatialEvents++;
      this.lastSpatial = {
        kind, x: +x.toFixed(2), y: +y.toFixed(2), z: +z.toFixed(2),
        occluded, filterHz: filter.frequency.value, panningModel: 'HRTF', at: Date.now()
      };
      return true;
    } catch (e) { return false; }
  }

  stop() {
    try { if (this.nodes.src) this.nodes.src.stop(); if (this.nodes.airSrc) this.nodes.airSrc.stop(); if (this.ctx) this.ctx.close(); } catch (e) { /* noop */ }
    this.ctx = null; this.nodes = {}; this.reverbBuffers.clear();
  }

  /* Scene = business identity + department. Each identity has its own bed:
     warm HVAC/city hum, cool lab server air, quiet practice room tone or low
     executive hush. Departments only colour the filter and gain. */
  setScene(identityId, roomId) {
    this.identity = identityId || 'startup';
    this.roomId = roomId || 'all';
    if (!this.ctx) return;
    this._applyScene();
    this._fadeAmbient(this._ambientLevel(), 0.5);
  }

  setIdentity(identityId) { this.setScene(identityId, this.roomId); }

  _sceneProfile() {
    const beds = {
      startupworld: { cut: 460, air: 520, gain: 0.13 },
      startup: { cut: 520, air: 180, gain: 0.14 },
      techlab: { cut: 900, air: 1500, gain: 0.17 },
      psychology: { cut: 380, air: 250, gain: 0.11 },
      hq: { cut: 260, air: 120, gain: 0.1 }
    };
    const base = beds[this.identity] || beds.startup;
    const roomFreq = { ceo: 420, rnd: 680, product: 540, marketing: 760, finance: 460, support: 600, all: 520 };
    const room = roomFreq[this.roomId];
    return {
      cut: room ? Math.round(base.cut * (room / 520)) : base.cut,
      air: base.air,
      gain: base.gain
    };
  }

  _ambientLevel() {
    const base = this._sceneProfile().gain;
    return this.ducked ? base * 0.5 : base;
  }

  setRoom(roomId) {
    this.roomId = roomId || 'all';
    if (!this.ctx || !this.nodes.filter) return;
    this._applyScene();
    this._fadeAmbient(this._ambientLevel(), 0.4);
  }

  _fadeAmbient(value, seconds = 0.25) {
    if (!this.ctx || !this.nodes.ambient) return;
    try { this.nodes.ambient.gain.cancelScheduledValues(this.ctx.currentTime); this.nodes.ambient.gain.setTargetAtTime(value, this.ctx.currentTime, Math.max(0.02, seconds / 3)); } catch (e) { /* noop */ }
  }

  duck(on) {
    this.ducked = !!on;
    if (!this.ctx) return;
    // -6 dB during dialogue, restored when the dialogue closes.
    this._fadeAmbient(this._ambientLevel(), 0.2);
  }

  setMuted(muted) {
    this.muted = !!muted;
    if (this.ctx && this.nodes.master) { try { this.nodes.master.gain.setTargetAtTime(this.muted ? 0 : this.volume * 0.7, this.ctx.currentTime, 0.05); } catch (e) { /* noop */ } }
    this.save();
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, Number(v) || 0));
    if (this.ctx && this.nodes.master) { try { this.nodes.master.gain.setTargetAtTime(this.muted ? 0 : this.volume * 0.7, this.ctx.currentTime, 0.05); } catch (e) { /* noop */ } }
    this.save();
  }

  _burst({ freq = 220, dur = 0.08, gain = 0.12, type = 'triangle', pan = 0 } = {}) {
    if (!this.ctx || this.muted) return;
    try {
      const ctx = this.ctx;
      const osc = ctx.createOscillator(); osc.type = type; osc.frequency.value = freq;
      const g = ctx.createGain(); g.gain.value = 0;
      const p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      if (p) { p.pan.value = Math.max(-1, Math.min(1, pan)); osc.connect(g); g.connect(p); p.connect(this.nodes.master); }
      else { osc.connect(g); g.connect(this.nodes.master); }
      const t = ctx.currentTime;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(gain, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.start(t); osc.stop(t + dur + 0.02);
      this.events++;
    } catch (e) { /* audio is optional */ }
  }

  footstep(speed = 1, pan = 0) { this._burst({ freq: 95 + Math.random() * 20, dur: 0.06, gain: Math.min(0.1, 0.05 + speed * 0.02), type: 'sine', pan }); }
  door(pan = 0) { this._burst({ freq: 140, dur: 0.22, gain: 0.08, type: 'sawtooth', pan }); }
  typing(pan = 0) { this._burst({ freq: 1400 + Math.random() * 500, dur: 0.025, gain: 0.03, type: 'square', pan }); }
  phone(pan = 0) { this._burst({ freq: 880, dur: 0.12, gain: 0.05, type: 'sine', pan }); this._burst({ freq: 1100, dur: 0.12, gain: 0.04, type: 'sine', pan: pan + 0.1 }); }
  coffee(pan = 0) { this._burst({ freq: 320, dur: 0.18, gain: 0.04, type: 'sine', pan }); this._burst({ freq: 2100, dur: 0.35, gain: 0.02, type: 'sawtooth', pan }); }
  accent(kind = 'typing', pan = 0, distance = 0) {
    if (!this.ctx || this.muted) return false;
    const falloff = Math.max(0.25, 1 - Math.max(0, distance) / 9);
    const g = (v) => v * falloff;
    if (kind === 'keyboard' || kind === 'type') {
      const n = 2 + Math.floor(Math.random() * 4);
      for (let i = 0; i < n; i++) setTimeout(() => this.typing(pan + (Math.random() - 0.5) * 0.2), i * 70);
    } else if (kind === 'phone') {
      this._burst({ freq: 880, dur: 0.12, gain: g(0.05), type: 'sine', pan });
      this._burst({ freq: 1100, dur: 0.12, gain: g(0.04), type: 'sine', pan: pan + 0.1 });
    } else if (kind === 'coffee' || kind === 'espresso') {
      this._burst({ freq: 320, dur: 0.2, gain: g(0.04), type: 'sine', pan });
      this._burst({ freq: 2100, dur: 0.4, gain: g(0.022), type: 'sawtooth', pan });
    } else if (kind === 'murmur') {
      this._burst({ freq: 180 + Math.random() * 60, dur: 0.5, gain: g(0.035), type: 'triangle', pan });
    } else {
      this._burst({ freq: 700 + Math.random() * 300, dur: 0.1, gain: g(0.03), type: 'sine', pan });
    }
    this.accents++;
    return true;
  }

  snapshot() {
    return {
      supported: !!(typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext)),
      running: !!this.ctx, identity: this.identity, room: this.roomId, scene: this._sceneProfile(),
      muted: this.muted, volume: this.volume,
      ducked: this.ducked, ambientDb: this.ducked ? -6 : 0, events: this.events, accents: this.accents,
      spatial: {
        supported: !!(this.ctx && this.ctx.createPanner),
        panningModel: 'HRTF',
        occlusion: 'low-pass behind walls / tall furniture',
        events: this.spatialEvents,
        last: this.lastSpatial ? Object.assign({}, this.lastSpatial) : null,
        listener: Object.assign({}, this.listener),
        reverb: {
          identity: this.identity,
          seconds: this._reverbSeconds(this.identity),
          convolver: !!(this.nodes && this.nodes.reverb)
        }
      },
      recordings: 'none — procedural WebAudio only (licensed recording set not bundled)',
      clipping: { compressor: true, masterGain: +(this.volume * 0.7).toFixed(2), peak: this.peak }
    };
  }
}

export const roomAudio = new RoomAudio();
