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
      this.nodes = { master, ambient, filter, air, airFilter, comp, noise: buf, src, airSrc };
      this._applyScene();
      this._fadeAmbient(this._ambientLevel(), 1.2);
      return true;
    } catch (e) { this.ctx = null; return false; }
  }

  stop() {
    try { if (this.nodes.src) this.nodes.src.stop(); if (this.nodes.airSrc) this.nodes.airSrc.stop(); if (this.ctx) this.ctx.close(); } catch (e) { /* noop */ }
    this.ctx = null; this.nodes = {};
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

  _applyScene() {
    if (!this.ctx || !this.nodes.filter) return;
    const p = this._sceneProfile();
    const t = this.ctx.currentTime;
    try {
      this.nodes.filter.frequency.setTargetAtTime(p.cut, t, 0.4);
      if (this.nodes.airFilter) this.nodes.airFilter.frequency.setTargetAtTime(p.air, t, 0.5);
      if (this.nodes.air) this.nodes.air.gain.setTargetAtTime(p.gain * 0.55, t, 0.5);
    } catch (e) { /* noop */ }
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
      recordings: 'none — procedural WebAudio only (licensed recording set not bundled)',
      clipping: { compressor: true, masterGain: +(this.volume * 0.7).toFixed(2), peak: this.peak }
    };
  }
}

export const roomAudio = new RoomAudio();
