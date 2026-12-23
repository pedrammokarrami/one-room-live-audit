import { detectLang } from './util.js';

/* =========================================================
   VOICE I/O + LIP-SYNC TIMELINE

   Speech output: browser SpeechSynthesis (no key, no network in this page).
   Speech input:  SpeechRecognition where the browser provides it; the text
                  field is always available as the reliable path.

   Lip sync: the reply text is converted into a timed viseme sequence for the
   Rocketbox 15-viseme set (AA_VI_00..14). It runs against the real utterance
   duration and is driven by the utterance's own start/end events. This is a
   text-driven viseme animation, not audio DSP on the rendered speech signal.
   ========================================================= */

export const V = {
  SIL: 'AA_VI_00_Sil', PP: 'AA_VI_01_PP', FF: 'AA_VI_02_FF', TH: 'AA_VI_03_TH', DD: 'AA_VI_04_DD',
  KK: 'AA_VI_05_KK', CH: 'AA_VI_06_CH', SS: 'AA_VI_07_SS', NN: 'AA_VI_08_nn', RR: 'AA_VI_09_RR',
  AA: 'AA_VI_10_aa', E: 'AA_VI_11_E', I: 'AA_VI_12_I', O: 'AA_VI_13_O', U: 'AA_VI_14_U'
};

const PHONE_MS = { [V.PP]: 62, [V.FF]: 70, [V.TH]: 74, [V.DD]: 55, [V.KK]: 58, [V.CH]: 78, [V.SS]: 84, [V.NN]: 55, [V.RR]: 62, [V.AA]: 108, [V.E]: 96, [V.I]: 86, [V.O]: 102, [V.U]: 94 };

const EN_DIGRAPHS = [
  ['tion', [V.CH, V.NN]], ['sion', [V.CH, V.NN]], ['tch', [V.CH]], ['igh', [V.I]],
  ['th', [V.TH]], ['sh', [V.CH]], ['ch', [V.CH]], ['ph', [V.FF]], ['wh', [V.U]], ['ck', [V.KK]], ['ng', [V.NN]],
  ['oo', [V.U]], ['ou', [V.O]], ['ow', [V.O]], ['ee', [V.I]], ['ea', [V.I]], ['ie', [V.I]], ['ai', [V.E]], ['ay', [V.E]],
  ['oa', [V.O]], ['oi', [V.O, V.I]], ['oy', [V.O, V.I]], ['er', [V.RR]], ['ir', [V.RR]], ['ur', [V.RR]], ['ar', [V.AA, V.RR]], ['or', [V.O, V.RR]],
  ['qu', [V.KK, V.U]]
];
const EN_LETTER = {
  a: [V.AA], e: [V.E], i: [V.I], y: [V.I], o: [V.O], u: [V.U],
  b: [V.PP], p: [V.PP], m: [V.PP], f: [V.FF], v: [V.FF], w: [V.U],
  t: [V.DD], d: [V.DD], n: [V.NN], l: [V.DD], k: [V.KK], c: [V.KK], g: [V.KK], q: [V.KK],
  j: [V.CH], x: [V.KK, V.SS], s: [V.SS], z: [V.SS], r: [V.RR], h: [V.AA]
};
const FA_LETTER = {
  'ا': [V.AA], 'آ': [V.AA], 'أ': [V.AA], 'إ': [V.E], 'و': [V.U], 'ؤ': [V.U], 'ی': [V.I], 'ي': [V.I], 'ى': [V.I], 'ه': [V.E], 'ة': [V.E],
  'ب': [V.PP], 'پ': [V.PP], 'م': [V.PP], 'ف': [V.FF], 'و': [V.U], 'ت': [V.DD], 'د': [V.DD], 'ن': [V.NN], 'ل': [V.DD], 'ط': [V.DD], 'ض': [V.DD],
  'ک': [V.KK], 'ك': [V.KK], 'گ': [V.KK], 'ق': [V.KK], 'خ': [V.KK], 'غ': [V.KK], 'ج': [V.CH], 'چ': [V.CH], 'ش': [V.CH], 'ژ': [V.CH],
  'س': [V.SS], 'ص': [V.SS], 'ث': [V.SS], 'ز': [V.SS], 'ذ': [V.SS], 'ظ': [V.SS], 'ر': [V.RR], 'ع': [V.AA], 'ح': [V.AA], 'ء': [V.SIL]
};
const NUMBER_WORDS = {
  '0': 'zero', '1': 'one', '2': 'two', '3': 'three', '4': 'four', '5': 'five', '6': 'six', '7': 'seven', '8': 'eight', '9': 'nine'
};

function phonesForWord(word) {
  const out = [];
  let i = 0;
  while (i < word.length) {
    const rest = word.slice(i);
    const fa = FA_LETTER[word[i]];
    if (fa && /[\u0600-\u06FF]/.test(word[i])) { out.push(...fa); i++; continue; }
    const digraph = EN_DIGRAPHS.find(([g]) => rest.startsWith(g));
    if (digraph) { out.push(...digraph[1]); i += digraph[0].length; continue; }
    const ch = word[i];
    if (EN_LETTER[ch]) out.push(...EN_LETTER[ch]);
    i++;
  }
  return out;
}

/* Convert text into a viseme timeline. Returns { segments, duration, lang, wordCount }. */
export function textToVisemes(text, opts = {}) {
  const lang = detectLang(text);
  const speed = opts.rate || 1.0;
  const raw = String(text || '').replace(/[’']/g, '').replace(/[\u200c\u200f\u200e]/g, '');
  const segments = [];
  let t = 0;
  let wordCount = 0;
  const tokens = raw.match(/[A-Za-z\u0600-\u06FF]+|\d|[.,!?;:،؛؟]+/g) || [];
  for (let ti = 0; ti < tokens.length; ti++) {
    const tok = tokens[ti];
    if (/^[.,!?;:،؛؟]+$/.test(tok)) {
      t += (/[.!?؟]/.test(tok) ? 330 : 190) / 1000;
      continue;
    }
    const word = /\d/.test(tok) ? (NUMBER_WORDS[tok] || '') : tok;
    if (!word) continue;
    wordCount++;
    const phones = phonesForWord(word.toLowerCase());
    for (let p = 0; p < phones.length; p++) {
      const v = phones[p];
      const ms = (PHONE_MS[v] || 70) / speed * (p === phones.length - 1 ? 1.06 : 1);
      const dur = ms / 1000;
      segments.push({ start: +t.toFixed(3), end: +(t + dur).toFixed(3), viseme: v });
      t += dur;
    }
    t += (58 + Math.min(60, word.length * 7)) / 1000 / speed;
  }
  if (!segments.length) {
    segments.push({ start: 0, end: 0.12, viseme: V.SIL });
    t = 0.12;
  }
  return { segments, duration: +(t + 0.12).toFixed(3), lang, wordCount, synthetic: true };
}

export function estimateSpeechMs(text, opts = {}) {
  return Math.round(textToVisemes(text, opts).duration * 1000);
}

const PREFERRED_EN = [/samantha/i, /google us english/i, /microsoft aria/i, /microsoft jenny/i, /microsoft zira/i, /karen/i, /moira/i, /serena/i, /female/i];
const PREFERRED_FA = [/persian/i, /farsi/i, /far/i, /saman/i];

export class VoiceIO {
  constructor() {
    this.synth = (typeof window !== 'undefined' && 'speechSynthesis' in window) ? window.speechSynthesis : null;
    this.Recognition = (typeof window !== 'undefined') ? (window.SpeechRecognition || window.webkitSpeechRecognition || null) : null;
    this.voices = [];
    this.currentUtterance = null;
    this.token = 0;
    this.lastError = null;
    this.listenActive = false;
    if (this.synth) {
      try { this.synth.addEventListener('voiceschanged', () => this.refreshVoices()); } catch (e) { /* older engines */ }
    }
  }

  refreshVoices() {
    if (!this.synth) { this.voices = []; return; }
    try { this.voices = this.synth.getVoices() || []; } catch (e) { this.voices = []; }
  }

  async init() {
    if (!this.synth) return;
    this.refreshVoices();
    if (this.voices.length) return;
    await new Promise((resolve) => {
      let done = false;
      const finish = () => { if (!done) { done = true; this.refreshVoices(); resolve(); } };
      try { this.synth.addEventListener('voiceschanged', finish, { once: true }); } catch (e) { /* noop */ }
      setTimeout(finish, 900);
    });
  }

  pickVoice(lang) {
    if (!this.voices.length) return null;
    const base = String(lang || 'en-US').slice(0, 2).toLowerCase();
    let pool = this.voices.filter((v) => String(v.lang || '').toLowerCase().startsWith(base));
    if (!pool.length && base !== 'en') pool = this.voices.filter((v) => String(v.lang || '').toLowerCase().startsWith('en'));
    if (!pool.length) return null;
    const prefs = base === 'fa' ? PREFERRED_FA : PREFERRED_EN;
    for (const re of prefs) {
      const hit = pool.find((v) => re.test(v.name || ''));
      if (hit) return hit;
    }
    return pool.find((v) => v.localService) || pool[0];
  }

  capabilities() {
    const en = this.pickVoice('en-US');
    const fa = this.pickVoice('fa-IR');
    return {
      speechSynthesis: !!this.synth,
      speechRecognition: !!this.Recognition,
      voices: this.voices.length,
      voiceEn: en ? en.name : null,
      voiceFa: fa ? fa.name : null,
      mediaRecorder: typeof MediaRecorder !== 'undefined',
      ttsNote: this.synth ? (en ? 'ready' : 'default-voice') : 'unavailable'
    };
  }

  /* Speak text; resolves { spoken, started, reason, ms } when the utterance ends or errors. */
  speak(text, hooks = {}) {
    const synth = this.synth;
    if (!synth || !text) return Promise.resolve({ spoken: false, started: false, reason: 'unsupported', ms: 0 });
    const token = ++this.token;
    const lang = hooks.lang || detectLang(text);
    const rate = hooks.rate || 1.0;
    if (synth.speaking || synth.pending) { try { synth.cancel(); } catch (e) { /* noop */ } }
    return new Promise((resolve) => {
      let settled = false, started = false, watchdog = null;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        if (watchdog) clearTimeout(watchdog);
        if (this.currentUtterance === utt) this.currentUtterance = null;
        resolve(result);
      };
      let utt;
      try { utt = new SpeechSynthesisUtterance(text); }
      catch (e) { finish({ spoken: false, started: false, reason: 'utterance-failed', ms: 0 }); return; }
      utt.lang = lang;
      utt.rate = rate;
      utt.pitch = 1.04;
      utt.volume = 1;
      const voice = this.pickVoice(lang);
      if (voice) utt.voice = voice;
      this.currentUtterance = utt;
      const startedAt = performance.now();
      utt.onstart = () => { if (token !== this.token) return; started = true; if (hooks.onStart) hooks.onStart(); };
      utt.onboundary = (ev) => { if (token === this.token && hooks.onBoundary) hooks.onBoundary(ev.charIndex || 0); };
      utt.onend = () => {
        if (token !== this.token) { finish({ spoken: false, started, reason: 'superseded', ms: performance.now() - startedAt }); return; }
        if (hooks.onEnd) hooks.onEnd();
        finish({ spoken: true, started, reason: 'ended', ms: performance.now() - startedAt });
      };
      utt.onerror = (ev) => {
        const reason = (ev && ev.error) || 'error';
        if (token !== this.token) { finish({ spoken: started, started, reason: 'superseded', ms: performance.now() - startedAt }); return; }
        if (reason !== 'interrupted' && reason !== 'canceled') this.lastError = reason;
        if (hooks.onEnd) hooks.onEnd();
        finish({ spoken: started, started, reason, ms: performance.now() - startedAt });
      };
      const est = estimateSpeechMs(text, { rate });
      watchdog = setTimeout(() => {
        if (settled) return;
        if (hooks.onEnd) hooks.onEnd();
        finish({ spoken: started, started, reason: started ? 'timeout' : 'no-start', ms: performance.now() - startedAt });
      }, Math.max(5000, est * 1.7 + 3500));
      try { synth.speak(utt); }
      catch (e) { this.lastError = String(e && e.message ? e.message : e); finish({ spoken: false, started: false, reason: 'speak-threw', ms: 0 }); }
    });
  }

  cancel() {
    this.token++;
    try { if (this.synth) this.synth.cancel(); } catch (e) { /* noop */ }
  }

  /* One-shot speech recognition. Resolves { transcript, confidence } or rejects. */
  listen(opts = {}) {
    const Ctor = this.Recognition;
    if (!Ctor) return Promise.reject(new Error('Speech recognition is not available in this browser'));
    return new Promise((resolve, reject) => {
      let rec;
      try { rec = new Ctor(); } catch (e) { reject(e); return; }
      const timeoutMs = opts.timeoutMs || 9000;
      let done = false;
      this.listenActive = true;
      const cleanup = () => { this.listenActive = false; clearTimeout(timer); try { rec.onresult = rec.onerror = rec.onend = null; } catch (e) { /* noop */ } };
      const timer = setTimeout(() => {
        if (done) return;
        done = true; try { rec.stop(); } catch (e) { /* noop */ } cleanup();
        reject(new Error('No speech detected'));
      }, timeoutMs);
      rec.lang = opts.lang || 'en-US';
      rec.interimResults = false;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      rec.onresult = (ev) => {
        if (done) return;
        done = true;
        const res = ev.results && ev.results[0] && ev.results[0][0];
        const transcript = res ? res.transcript : '';
        cleanup();
        if (transcript) resolve({ transcript, confidence: res.confidence || 0 }); else reject(new Error('Empty transcript'));
      };
      rec.onerror = (ev) => {
        if (done) return;
        done = true; cleanup();
        reject(new Error('Speech recognition: ' + ((ev && ev.error) || 'error')));
      };
      rec.onend = () => {
        if (done) return;
        done = true; cleanup();
        reject(new Error('No speech detected'));
      };
      try { rec.start(); } catch (e) { done = true; cleanup(); reject(e); }
    });
  }
}
