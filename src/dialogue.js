/* =========================================================
   NPC DIALOGUE — game-style in-room conversation surface

   A bottom dialogue box with speaker identity, typewriter reply text, quick
   choices, free-form input and optional voice. It is only the surface: the
   camera framing, NPC turn-to-face, memory and LLM/local answers are driven by
   main.js and StartupOrg. Keyboard: Esc ends, Enter sends.
   ========================================================= */

const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $id = (id) => document.getElementById(id);
const reducedMotion = () => { try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; } };

export class NpcDialoguePanel {
  constructor(opts = {}) {
    this.opts = opts;
    this.active = false;
    this.typing = null;
    this.busy = false;
    this.voiceOn = true;
    this._build();
  }

  _build() {
    const host = $id('app') || document.body;
    const root = document.createElement('div');
    root.id = 'npcDialogue';
    root.className = 'dlg-overlay';
    root.hidden = true;
    root.innerHTML = `
      <div class="dlg-bar dlg-bar-top" aria-hidden="true"></div>
      <div class="dlg-vignette" aria-hidden="true"></div>
      <section class="dlg-panel" role="dialog" aria-modal="true" aria-label="Conversation">
        <header class="dlg-head">
          <div class="dlg-avatar" id="dlgAvatar" aria-hidden="true"></div>
          <div class="dlg-who">
            <span class="dlg-kicker" id="dlgKicker">PETROS LABS</span>
            <b id="dlgName">Colleague</b>
            <span id="dlgTitle"></span>
          </div>
          <div class="dlg-head-actions">
            <button type="button" class="dlg-icon" id="dlgVoice" aria-pressed="true" aria-label="Toggle voice">Voice on</button>
            <button type="button" class="dlg-close" id="dlgClose" aria-label="End conversation">End ×</button>
          </div>
        </header>
        <div class="dlg-log" id="dlgLog" aria-live="polite"></div>
        <div class="dlg-quick" id="dlgQuick"></div>
        <form class="dlg-form" id="dlgForm" autocomplete="off">
          <input id="dlgInput" type="text" maxlength="600" placeholder="Ask a question…" aria-label="Message">
          <button type="submit" id="dlgSend">Send</button>
        </form>
        <div class="dlg-foot"><span id="dlgStatus"></span><span class="dlg-hint">Tap a reply to skip · Esc to leave</span></div>
      </section>`;
    host.appendChild(root);
    this.root = root;
    this.panel = root.querySelector('.dlg-panel');
    this.nameEl = $id('dlgName');
    this.titleEl = $id('dlgTitle');
    this.kickerEl = $id('dlgKicker');
    this.avatarEl = $id('dlgAvatar');
    this.logEl = $id('dlgLog');
    this.quickEl = $id('dlgQuick');
    this.formEl = $id('dlgForm');
    this.inputEl = $id('dlgInput');
    this.sendEl = $id('dlgSend');
    this.statusEl = $id('dlgStatus');
    this.voiceEl = $id('dlgVoice');

    $id('dlgClose').addEventListener('click', () => { if (this.opts.onClose) this.opts.onClose(); });
    this.voiceEl.addEventListener('click', () => {
      this.voiceOn = !this.voiceOn;
      this.setVoiceOn(this.voiceOn);
      if (this.opts.onToggleVoice) this.opts.onToggleVoice(this.voiceOn);
    });
    this.formEl.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const text = this.inputEl.value.trim();
      if (!text || this.busy) return;
      this.inputEl.value = '';
      if (this.opts.onSend) this.opts.onSend(text);
    });
    this.logEl.addEventListener('click', (ev) => {
      const bubble = ev.target.closest('.dlg-bubble.npc.typing');
      if (bubble) this.finishTyping();
    });
    this.quickEl.addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-dlg-text]');
      if (!b || this.busy) return;
      if (this.opts.onSend) this.opts.onSend(b.dataset.dlgText || b.textContent);
    });
  }

  open(info = {}) {
    this.active = true;
    this.busy = false;
    this.root.hidden = false;
    document.body.classList.add('is-dialogue');
    this.nameEl.textContent = info.name || 'Colleague';
    this.titleEl.textContent = info.title || '';
    this.kickerEl.textContent = info.room ? ('PETROS LABS · ' + info.room) : 'ONE ROOM';
    const words = String(info.name || '?').split(/\s+/).filter((w) => !/^(dr|prof|mr|ms|mrs)\.?$/i.test(w));
    this.avatarEl.textContent = (words.length ? words : String(info.name || '?').split(/\s+/)).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
    this.logEl.innerHTML = '';
    this.quickEl.innerHTML = '';
    this.addQuick(info.quick || []);
    this.setVoiceOn(info.voiceOn !== false);
    this.statusEl.textContent = info.status || '';
    this.inputEl.value = '';
    this.inputEl.placeholder = 'Ask ' + String(info.name || 'them').split(' ')[0] + ' a question…';
    this.setBusy(false);
    this.setThinking(false);
    // Do not auto-focus on touch devices: the keyboard would cover the camera
    // close-up the moment the dialogue opens.
    try {
      if (!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches)) this.inputEl.focus({ preventScroll: true });
    } catch (e) { /* noop */ }
  }

  close() {
    this.active = false;
    this.finishTyping(true);
    this.root.hidden = true;
    document.body.classList.remove('is-dialogue');
    this.logEl.innerHTML = '';
    this.quickEl.innerHTML = '';
  }

  addQuick(list) {
    this.quickEl.innerHTML = (list || []).map((q) => `<button type="button" data-dlg-text="${esc(q)}">${esc(q)}</button>`).join('');
  }

  setVoiceOn(on) {
    this.voiceOn = !!on;
    this.voiceEl.textContent = this.voiceOn ? 'Voice on' : 'Voice off';
    this.voiceEl.setAttribute('aria-pressed', this.voiceOn ? 'true' : 'false');
    this.voiceEl.classList.toggle('is-off', !this.voiceOn);
  }

  setStatus(text) { this.statusEl.textContent = text || ''; }

  setBusy(on) {
    this.busy = !!on;
    this.inputEl.disabled = !!on;
    this.sendEl.disabled = !!on;
    this.quickEl.querySelectorAll('button').forEach((b) => { b.disabled = !!on; });
  }

  setThinking(on) {
    const existing = this.logEl.querySelector('.dlg-thinking');
    if (on) {
      if (existing) return;
      const el = document.createElement('div');
      el.className = 'dlg-bubble npc thinking dlg-thinking';
      el.innerHTML = `<span class="dlg-bubble-who">${esc(this.nameEl.textContent)}</span><span class="dlg-dots"><i></i><i></i><i></i></span>`;
      this.logEl.appendChild(el);
      this._scroll();
    } else if (existing) existing.remove();
  }

  addLine(who, text, meta = {}) {
    if (!this.active) return;
    this.finishTyping(true);
    const el = document.createElement('div');
    el.className = 'dlg-bubble ' + (who === 'user' ? 'user' : 'npc');
    const speaker = who === 'user' ? 'You' : (meta.speaker || this.nameEl.textContent);
    const src = meta.source ? `<span class="dlg-src ${meta.source === 'nvidia' ? 'is-ai' : ''}">${esc(meta.source === 'nvidia' ? 'NVIDIA' : meta.source)}</span>` : '';
    el.innerHTML = `<span class="dlg-bubble-who">${esc(speaker)}${src}</span><span class="dlg-bubble-text"></span>`;
    const textEl = el.querySelector('.dlg-bubble-text');
    this.logEl.appendChild(el);
    this._scroll();
    if (who === 'user' || reducedMotion() || String(text || '').length < 3) {
      textEl.textContent = String(text || '');
      return;
    }
    el.classList.add('typing');
    textEl.textContent = '';
    const full = String(text || '');
    const step = Math.max(1, Math.ceil(full.length / 110));
    let i = 0;
    this.typing = { el, textEl, full, step, timer: null };
    this.typing.timer = setInterval(() => {
      if (!this.typing) return;
      i = Math.min(full.length, i + this.typing.step);
      this.typing.textEl.textContent = full.slice(0, i);
      if (i >= full.length) this.finishTyping(false);
      else this._scroll();
    }, 16);
  }

  finishTyping(silent) {
    const t = this.typing;
    if (!t) return;
    clearInterval(t.timer);
    t.textEl.textContent = t.full;
    t.el.classList.remove('typing');
    this.typing = null;
    if (!silent) this._scroll();
  }

  _scroll() {
    try { this.logEl.scrollTop = this.logEl.scrollHeight; } catch (e) { /* noop */ }
  }
}
