/* =========================================================
   IDENTITY REVIEW DESK — three-judge blind match QA sheet

   Self-contained module wired from main.js through ONE_ROOM.
   Flow: build 10 cases (same-model colleagues first, then any
   remaining cast), show one target per case as a 1.2 m live
   framing render on the left and shuffled anonymous People
   portrait cards on the right; three judges each answer all
   10 cases (no answers revealed during the round); the final
   summary scores every judge against the 8/10 threshold and
   the last round is saved in localStorage.
   ========================================================= */

const CASES = 10;
const THRESHOLD = 8;
const STORAGE_KEY = 'oneRoom.reviewDesk.v1';
const CANDIDATE_CAP = 6;

const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hashStr = (s) => { let h = 2166136261 >>> 0; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h; };
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle(list, rng) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = out[i]; out[i] = out[j]; out[j] = t;
  }
  return out;
}

export class ReviewDesk {
  constructor(opts = {}) {
    this.opts = opts;
    this.openState = false;
    this.session = null;
    this.photos = new Map();
    this.live = new Map();
    this.jobQueue = [];
    this.jobQueued = new Set();
    this.jobBusy = false;
    this.jobTimer = null;
    this.saved = this._loadSaved();
    if (this.saved) this.session = this.saved;
    this.el = null;
    this._keyHandler = (ev) => { if (ev.code === 'Escape' && this.openState) { ev.stopPropagation(); this.close(); } };
    document.addEventListener('keydown', this._keyHandler, true);
  }

  isOpen() { return !!this.openState; }

  /* ---------------- persistence ---------------- */
  _loadSaved() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || !Array.isArray(data.cases) || !Array.isArray(data.judges)) return null;
      if (data.cases.length !== CASES || data.judges.length !== 3) return null;
      return data;
    } catch (e) { return null; }
  }
  _save() {
    if (!this.session) return false;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.session)); return true; } catch (e) { return false; }
  }

  /* ---------------- session ---------------- */
  _cast() {
    try {
      const list = this.opts.getCast ? this.opts.getCast() : [];
      if (!Array.isArray(list)) return [];
      return list.filter((p) => p && p.id).map((p) => ({ id: String(p.id), name: String(p.name || p.id), job: String(p.job || p.profession || ''), model: p.model ? String(p.model) : null }));
    } catch (e) { return []; }
  }

  _buildSession(seed) {
    const cast = this._cast();
    const castMap = {};
    for (const p of cast) castMap[p.id] = { id: p.id, name: p.name, job: p.job, model: p.model };
    if (cast.length < 2) return { seed, cast: castMap, cases: [], judges: [0, 1, 2].map((n) => ({ index: n, answers: new Array(CASES).fill(null), cursor: 0, complete: false })), activeJudge: 0, selection: null, summary: false, startedAt: new Date().toISOString(), savedAt: null };
    const rng = mulberry32(seed);
    const byModel = new Map();
    for (const p of cast) {
      const key = p.model || 'unknown';
      if (!byModel.has(key)) byModel.set(key, []);
      byModel.get(key).push(p);
    }
    const sameModel = [];
    for (const list of byModel.values()) if (list.length >= 2) for (const p of list) sameModel.push(p.id);
    const pool = sameModel.length >= 2 ? sameModel : cast.map((p) => p.id);
    const targets = [];
    let cursor = 0;
    let order = shuffle(pool, rng);
    while (targets.length < CASES && order.length) {
      if (cursor >= order.length) { order = shuffle(pool, rng); cursor = 0; }
      targets.push(order[cursor++]);
    }
    const cases = targets.map((targetId, i) => {
      const others = cast.map((p) => p.id).filter((id) => id !== targetId);
      const picked = shuffle(others, mulberry32(hashStr(targetId + ':' + i + ':' + seed))).slice(0, Math.max(1, Math.min(CANDIDATE_CAP - 1, others.length)));
      const candidates = shuffle([targetId].concat(picked), mulberry32(hashStr('c' + targetId + ':' + i + ':' + seed)));
      return { targetId, candidates, sameModel: sameModel.includes(targetId) };
    });
    return {
      seed, cast: castMap, cases,
      judges: [0, 1, 2].map((n) => ({ index: n, answers: new Array(CASES).fill(null), cursor: 0, complete: false })),
      activeJudge: 0, selection: null, summary: false, startedAt: new Date().toISOString(), savedAt: null
    };
  }

  _newRound() {
    const seed = (Date.now() & 0x7fffffff) ^ (Math.random() * 0x7fffffff | 0);
    this.session = this._buildSession(seed);
    this.photos.clear(); this.live.clear();
    this.jobQueue = []; this.jobQueued.clear();
  }

  _currentJudge() { return this.session ? this.session.judges[this.session.activeJudge] : null; }
  _currentCase() {
    const j = this._currentJudge();
    if (!j || j.complete || j.cursor >= this.session.cases.length) return null;
    return this.session.cases[j.cursor];
  }

  _scores() {
    const total = this.session.cases.length || CASES;
    return this.session.judges.map((j) => {
      const score = j.answers.filter((a) => a && a.correct).length;
      return { index: j.index, judge: j.index + 1, score, total, pass: score >= THRESHOLD, complete: j.complete };
    });
  }

  /* ---------------- DOM ---------------- */
  _ensureDom() {
    if (this.el) return this.el;
    const panel = document.createElement('div');
    panel.id = 'reviewDesk';
    panel.className = 'rd-panel is-hidden';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', 'Identity review desk');
    panel.innerHTML = `
      <div class="rd-sheet" role="document">
        <header class="rd-top">
          <div class="rd-head-text">
            <div class="rd-kicker">QA · IDENTITY REVIEW DESK</div>
            <div class="rd-title">Three-judge blind match</div>
          </div>
          <div class="rd-judges" role="tablist" aria-label="Judge step switch">
            ${[1, 2, 3].map((n) => `<button type="button" class="rd-judge" role="tab" data-rd-judge="${n - 1}" aria-selected="false">Judge ${n}</button>`).join('')}
          </div>
          <button type="button" class="rd-close" data-rd-close aria-label="Close review desk">×</button>
        </header>
        <div class="rd-body" id="rdBody"></div>
        <footer class="rd-foot">
          <div class="rd-progress" id="rdProgress" aria-live="polite"></div>
          <button type="button" class="rd-next" id="rdNext" data-rd-next disabled>Next</button>
        </footer>
      </div>`;
    const host = document.getElementById('app') || document.body;
    host.appendChild(panel);
    panel.addEventListener('click', (ev) => this._onClick(ev));
    this.el = {
      panel,
      body: panel.querySelector('#rdBody'),
      progress: panel.querySelector('#rdProgress'),
      next: panel.querySelector('#rdNext'),
      judges: Array.from(panel.querySelectorAll('[data-rd-judge]'))
    };
    return this.el;
  }

  open() {
    this._ensureDom();
    if (!this.session) this._newRound();
    this.openState = true;
    this.el.panel.classList.remove('is-hidden');
    if (this.opts.onOpen) { try { this.opts.onOpen(); } catch (e) { /* noop */ } }
    this._render();
  }

  close() {
    if (!this.el) return;
    this.openState = false;
    this.el.panel.classList.add('is-hidden');
    this.jobQueue = []; this.jobQueued.clear(); clearTimeout(this.jobTimer); this.jobTimer = null; this.jobBusy = false;
    if (this.opts.onClose) { try { this.opts.onClose(); } catch (e) { /* noop */ } }
  }

  /* ---------------- rendering ---------------- */
  _photoHtml(id, name) {
    const url = this.photos.get(id) || (this.opts.getCachedPhoto ? this.opts.getCachedPhoto(id) : null);
    if (url) { this.photos.set(id, url); return `<img src="${esc(url)}" alt="" draggable="false" />`; }
    return `<span class="rd-ph">${esc(String(name || '?').trim().slice(0, 1) || '?')}</span>`;
  }

  _liveHtml(id, name) {
    const url = this.live.get(id);
    if (url) return `<img src="${esc(url)}" alt="Live avatar of ${esc(name)}" draggable="false" />`;
    return `<span class="rd-ph rd-ph-lg">${esc(String(name || '?').trim().slice(0, 1) || '?')}</span>`;
  }

  _queueImages(ids, liveId) {
    for (const id of ids) {
      if (this.photos.has(id) || this.jobQueued.has('photo:' + id)) continue;
      const cached = this.opts.getCachedPhoto ? this.opts.getCachedPhoto(id) : null;
      if (cached) { this.photos.set(id, cached); continue; }
      this.jobQueue.push({ kind: 'photo', id }); this.jobQueued.add('photo:' + id);
    }
    if (liveId && !this.live.has(liveId) && !this.jobQueued.has('live:' + liveId)) {
      this.jobQueue.push({ kind: 'live', id: liveId }); this.jobQueued.add('live:' + liveId);
    }
    this._pumpImages();
  }

  _pumpImages() {
    if (this.jobBusy || !this.openState || !this.jobQueue.length) return;
    const job = this.jobQueue.shift();
    this.jobBusy = true;
    this.jobTimer = setTimeout(() => {
      this.jobTimer = null;
      let url = null;
      try {
        if (job.kind === 'photo') url = this.opts.renderPhoto ? this.opts.renderPhoto(job.id) : null;
        else url = this.opts.renderLive ? this.opts.renderLive(job.id) : null;
      } catch (e) { url = null; }
      this.jobBusy = false;
      this.jobQueued.delete(job.kind + ':' + job.id);
      if (url) {
        if (job.kind === 'photo') this.photos.set(job.id, url); else this.live.set(job.id, url);
        const attr = job.kind === 'photo' ? 'data-rd-img-photo' : 'data-rd-img-live';
        if (this.el && this.el.body) {
          for (const node of this.el.body.querySelectorAll('[' + attr + ']')) {
            if (node.getAttribute(attr) !== job.id) continue;
            node.innerHTML = `<img src="${esc(url)}" alt="${job.kind === 'live' ? 'Live avatar' : ''}" draggable="false" />`;
          }
        }
      }
      if (this.openState) this._pumpImages();
    }, 0);
  }

  _renderChrome() {
    const e = this.el;
    const s = this.session;
    e.judges.forEach((btn, i) => {
      const j = s.judges[i];
      const done = j && j.complete;
      btn.classList.toggle('is-active', s.activeJudge === i && !s.summary);
      btn.classList.toggle('is-done', !!done);
      btn.setAttribute('aria-selected', (s.activeJudge === i && !s.summary) ? 'true' : 'false');
      btn.textContent = 'Judge ' + (i + 1) + (done ? ' ✓' : '');
    });
  }

  _render() {
    if (!this.openState || !this.el) return;
    const e = this.el;
    const s = this.session;
    this._renderChrome();
    if (!s || !s.cases.length) {
      e.body.innerHTML = `<div class="rd-empty"><h3>Not enough cast in this room</h3><p>The blind match needs at least two people from the current room. Switch to Startup World → All or open a department with colleagues and try again.</p><button type="button" class="rd-new" data-rd-new>Try again</button></div>`;
      e.progress.textContent = 'No cases';
      e.next.disabled = true; e.next.textContent = 'Next';
      e.next.dataset.mode = 'none';
      return;
    }
    if (s.summary) { this._renderSummary(); return; }
    const judge = this._currentJudge();
    if (judge.complete) { this._renderJudgeDone(judge); return; }
    const caseIndex = judge.cursor;
    const c = s.cases[caseIndex];
    const cast = s.cast || {};
    const target = cast[c.targetId] || { id: c.targetId, name: c.targetId, job: '' };
    const cards = c.candidates.map((id) => {
      const p = cast[id] || { id, name: id };
      return `<button type="button" class="rd-card-btn${s.selection === id ? ' is-selected' : ''}" data-rd-card="${esc(id)}" aria-pressed="${s.selection === id ? 'true' : 'false'}" aria-label="Portrait option ${esc(p.name)}">
        <span class="rd-card-img" data-rd-img-photo="${esc(id)}">${this._photoHtml(id, p.name)}</span>
      </button>`;
    }).join('');
    e.body.innerHTML = `
      <div class="rd-grid">
        <section class="rd-left" aria-label="Live avatar target">
          <div class="rd-live-frame" data-rd-img-live="${esc(target.id)}">${this._liveHtml(target.id, target.name)}</div>
          <div class="rd-live-meta">
            <span class="rd-live-kicker">LIVE AVATAR · 1.2 m FRAMING</span>
            <b>${esc(target.name)}</b>
            <span>${esc(target.job || 'Specialist')}${c.sameModel ? ' · same-model pair' : ''}</span>
          </div>
          <p class="rd-hint">Which People portrait card belongs to this live avatar? Pick one card and press Next. Answers stay hidden until all three judges finish.</p>
        </section>
        <section class="rd-right" aria-label="People portrait cards">
          <div class="rd-cards" role="group" aria-label="Shuffled People portraits">${cards}</div>
        </section>
      </div>`;
    e.progress.textContent = 'Case ' + (caseIndex + 1) + '/' + CASES + ' · Judge ' + (judge.index + 1) + ' · ' + judge.answers.filter(Boolean).length + '/' + CASES + ' answered';
    e.next.disabled = !s.selection;
    e.next.textContent = caseIndex === CASES - 1 ? 'Finish judge ' + (judge.index + 1) : 'Next';
    e.next.dataset.mode = 'answer';
    this._queueImages(c.candidates, target.id);
  }

  _renderJudgeDone(judge) {
    const e = this.el;
    const nextJudge = this.session.judges.find((j) => !j.complete);
    e.body.innerHTML = `<div class="rd-empty">
      <h3>Judge ${judge.index + 1} finished all ${CASES} cases</h3>
      <p>Hand the device to the next judge. Scores stay hidden until all three judges finish.</p>
      <button type="button" class="rd-new" data-rd-judge-next="${nextJudge ? nextJudge.index : 0}">${nextJudge ? 'Continue with Judge ' + (nextJudge.index + 1) : 'See final summary'}</button>
    </div>`;
    e.progress.textContent = 'Judge ' + (judge.index + 1) + ' complete · ' + CASES + '/' + CASES + ' answered';
    e.next.disabled = false;
    e.next.textContent = nextJudge ? 'Continue with Judge ' + (nextJudge.index + 1) : 'See final summary';
    e.next.dataset.mode = 'judge';
  }

  _renderSummary() {
    const e = this.el;
    const s = this.session;
    const cast = s.cast || {};
    const scores = this._scores();
    const allPass = scores.every((x) => x.pass);
    const avg = scores.reduce((a, x) => a + x.score, 0) / Math.max(1, scores.length);
    const judgeRows = scores.map((x) => `<div class="rd-score-row" data-rd-result="${x.judge}" data-rd-score="${x.score}" data-rd-pass="${x.pass ? '1' : '0'}">
        <span class="rd-score-name">Judge ${x.judge}</span>
        <span class="rd-score-val">${x.score}/${x.total}</span>
        <span class="rd-badge ${x.pass ? 'is-pass' : 'is-fail'}">${x.pass ? 'PASS' : 'FAIL'}</span>
      </div>`).join('');
    const caseRows = s.cases.map((c, i) => {
      const target = cast[c.targetId] || { name: c.targetId };
      const cells = s.judges.map((j) => {
        const a = j.answers[i];
        if (!a) return '<td>—</td>';
        const chosen = cast[a.chosen] ? cast[a.chosen].name : a.chosen;
        return `<td class="${a.correct ? 'rd-ok' : 'rd-bad'}">${a.correct ? '✓' : '✗'} ${esc(chosen)}</td>`;
      }).join('');
      return `<tr><td>${i + 1}</td><td>${esc(target.name)}</td>${cells}</tr>`;
    }).join('');
    const savedNote = s.savedAt ? `<p class="rd-saved">Saved ${esc(String(s.savedAt).replace('T', ' ').slice(0, 19))}</p>` : '';
    e.body.innerHTML = `
      <div class="rd-summary">
        <div class="rd-summary-head">
          <div>
            <div class="rd-kicker">FINAL SUMMARY · THRESHOLD ${THRESHOLD}/${CASES}</div>
            <h3>${allPass ? 'Identity is distinguishable' : 'Identity match is below threshold'}</h3>
            <p class="rd-hint">Average ${avg.toFixed(1)}/${CASES}. A judge passes at ${THRESHOLD}/10 or better; the round passes when every judge passes.</p>
          </div>
          <span class="rd-badge rd-badge-lg ${allPass ? 'is-pass' : 'is-fail'}">${allPass ? 'PASS' : 'FAIL'}</span>
        </div>
        <div class="rd-scores">${judgeRows}</div>
        ${savedNote}
        <div class="rd-table-wrap">
          <table class="rd-table">
            <thead><tr><th>#</th><th>Live target</th><th>Judge 1</th><th>Judge 2</th><th>Judge 3</th></tr></thead>
            <tbody>${caseRows}</tbody>
          </table>
        </div>
        <div class="rd-summary-actions">
          <button type="button" class="rd-new" data-rd-new>New round</button>
          <button type="button" class="rd-new" data-rd-close>Close</button>
        </div>
      </div>`;
    e.progress.textContent = 'Round complete · average ' + avg.toFixed(1) + '/' + CASES;
    e.next.disabled = false;
    e.next.textContent = 'New round';
    e.next.dataset.mode = 'summary';
  }

  /* ---------------- interactions ---------------- */
  _onClick(ev) {
    const t = ev.target;
    if (!t || !t.closest) return;
    if (t.closest('[data-rd-close]')) { this.close(); return; }
    const judgeBtn = t.closest('[data-rd-judge]');
    if (judgeBtn) {
      const idx = Number(judgeBtn.getAttribute('data-rd-judge'));
      if (Number.isFinite(idx) && this.session && !this.session.summary) {
        this.session.activeJudge = Math.max(0, Math.min(2, idx));
        this.session.selection = null;
        this._render();
      }
      return;
    }
    const nextJudge = t.closest('[data-rd-judge-next]');
    if (nextJudge && this.session) {
      const idx = Number(nextJudge.getAttribute('data-rd-judge-next'));
      this.session.activeJudge = Math.max(0, Math.min(2, idx));
      this.session.selection = null;
      this._render(); return;
    }
    if (t.closest('[data-rd-new]')) { this._newRound(); this._render(); return; }
    const card = t.closest('[data-rd-card]');
    if (card) { this._selectCard(card.getAttribute('data-rd-card')); return; }
    if (t.closest('[data-rd-next]')) { this._next(); return; }
  }

  _selectCard(id) {
    if (!this.session || this.session.summary) return;
    const judge = this._currentJudge();
    if (!judge || judge.complete) return;
    this.session.selection = id;
    if (this.el && this.el.body) {
      for (const btn of this.el.body.querySelectorAll('[data-rd-card]')) {
        const on = btn.getAttribute('data-rd-card') === id;
        btn.classList.toggle('is-selected', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    }
    if (this.el && this.el.next) this.el.next.disabled = false;
  }

  _next() {
    if (!this.session) return;
    const s = this.session;
    if (s.summary) { this._newRound(); this._render(); return; }
    const judge = this._currentJudge();
    if (!judge) return;
    if (judge.complete) {
      const next = s.judges.find((j) => !j.complete);
      if (next) { s.activeJudge = next.index; s.selection = null; this._render(); }
      else { this._finishRound(); }
      return;
    }
    if (!s.selection) return;
    const c = s.cases[judge.cursor];
    const chosen = s.selection;
    const cast = s.cast || {};
    judge.answers[judge.cursor] = {
      target: c.targetId, chosen,
      targetName: cast[c.targetId] ? cast[c.targetId].name : c.targetId,
      chosenName: cast[chosen] ? cast[chosen].name : chosen,
      correct: chosen === c.targetId
    };
    judge.cursor++;
    s.selection = null;
    if (judge.cursor >= s.cases.length) {
      judge.complete = true;
      const next = s.judges.find((j) => !j.complete);
      if (next) { s.activeJudge = next.index; this._render(); }
      else this._finishRound();
      return;
    }
    this._render();
  }

  _finishRound() {
    const s = this.session;
    s.summary = true;
    s.savedAt = new Date().toISOString();
    this._save();
    this._render();
  }

  snapshot() {
    const s = this.session;
    if (!s) return { open: this.openState, threshold: THRESHOLD, cases: 0, judges: [], summary: false };
    const scores = this._scores();
    return {
      open: !!this.openState, threshold: THRESHOLD, cases: s.cases.length,
      activeJudge: s.activeJudge + 1, summary: !!s.summary, savedAt: s.savedAt || null,
      selection: s.selection || null,
      judges: s.judges.map((j, i) => ({ judge: i + 1, answered: j.answers.filter(Boolean).length, cursor: j.cursor, complete: j.complete, score: j.complete ? scores[i].score : j.answers.filter((a) => a && a.correct).length, pass: j.complete ? scores[i].pass : null })),
      cases: s.cases.map((c) => ({ targetId: c.targetId, sameModel: !!c.sameModel, candidates: c.candidates.slice() }))
    };
  }

  dispose() {
    document.removeEventListener('keydown', this._keyHandler, true);
    if (this.el && this.el.panel && this.el.panel.parentNode) this.el.panel.parentNode.removeChild(this.el.panel);
    this.el = null;
  }
}
