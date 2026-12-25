/* =========================================================
   BOARD PANEL — the live process check for a wall, monitor or whiteboard

   When a board is selected the camera zooms onto it and this sheet opens with
   the real process state behind that board: the live readout, the checklist
   computed from actual tasks, workflow, team and outputs, and the latest
   report. It refreshes itself while open and can re-run the check on demand.
   ========================================================= */
const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STATUS_LABEL = { pass: 'Passed', active: 'In progress', pending: 'Waiting', attention: 'Attention' };

export class BoardPanel {
  constructor(opts = {}) {
    this.opts = opts;
    this.openState = false;
    this.item = null;
    this.data = null;
    this.timer = null;
    this.lastSig = '';
    this.el = {
      panel: document.getElementById('boardPanel'),
      kicker: document.getElementById('boardKicker'),
      title: document.getElementById('boardTitle'),
      live: document.getElementById('boardLive'),
      body: document.getElementById('boardBody'),
      close: document.getElementById('boardClose'),
      next: document.getElementById('boardNext'),
      check: document.getElementById('boardCheck')
    };
    if (!this.el.panel) return;
    if (this.el.close) this.el.close.addEventListener('click', () => { if (this.opts.onClose) this.opts.onClose(); });
    if (this.el.next) this.el.next.addEventListener('click', () => {
      if (!this.item) return;
      if (this.opts.onNext) this.opts.onNext(this.item);
    });
    if (this.el.check) this.el.check.addEventListener('click', () => {
      if (!this.item) return;
      const btn = this.el.check;
      const old = btn.textContent;
      btn.disabled = true; btn.textContent = 'Checking…';
      const res = this.opts.onCheck ? this.opts.onCheck(this.item) : null;
      if (res) this.update(res);
      btn.disabled = false; btn.textContent = old || 'Check process';
    });
  }

  isOpen() { return !!this.openState; }

  open(item, data) {
    if (!this.el.panel || !item) return;
    this.item = item;
    this.openState = true;
    this.lastSig = '';
    this.el.panel.classList.remove('is-hidden');
    document.body.classList.add('is-board');
    this.update(data, true);
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => {
      if (!this.openState || !this.item) return;
      try {
        const next = this.opts.getData ? this.opts.getData(this.item) : null;
        if (next) this.update(next);
      } catch (e) { /* keep showing the last valid state */ }
    }, 900);
  }

  close() {
    if (!this.el.panel) return;
    this.openState = false;
    this.item = null;
    this.data = null;
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    this.el.panel.classList.add('is-hidden');
    document.body.classList.remove('is-board');
  }

  update(data, force = false) {
    if (!this.el.panel || !data || !this.openState) return;
    if (!force && data.sig && data.sig === this.lastSig) return;
    this.data = data;
    this.lastSig = data.sig || '';
    const scroll = this.el.body ? this.el.body.scrollTop : 0;
    if (this.el.kicker) this.el.kicker.textContent = data.kicker || 'LIVE BOARD';
    if (this.el.title) this.el.title.textContent = data.title || 'Live Board';
    if (this.el.live) this.el.live.textContent = '● LIVE · ' + (data.clock || '--:--:--');
    if (this.el.body) {
      this.el.body.innerHTML = this._html(data);
      this.el.body.scrollTop = scroll;
    }
  }

  _html(data) {
    const overallClass = data.overall === 'healthy' ? 'ok' : (data.overall === 'attention' ? 'bad' : 'mid');
    const overallLabel = data.overall === 'healthy' ? 'Process healthy' : (data.overall === 'attention' ? 'Needs attention' : 'In progress');
    const checks = Array.isArray(data.checks) ? data.checks : [];
    const readout = Array.isArray(data.readout) ? data.readout : [];
    const stages = Array.isArray(data.stages) ? data.stages : [];
    const tasks = Array.isArray(data.tasks) ? data.tasks : [];
    const report = data.report || null;
    const output = data.output || null;
    return `
      <div class="board-summary">
        <span class="board-badge ${overallClass}">${esc(overallLabel)}</span>
        <span class="board-summary-text">${esc(data.summary || '')}</span>
        <span class="board-checked">Checked ${esc(data.checkedClock || data.clock || '')}</span>
      </div>
      <div class="board-grid">
        <section class="board-section board-checks">
          <h3>Process check</h3>
          ${checks.length ? checks.map((c) => {
            const st = ['pass', 'active', 'pending', 'attention'].includes(c.status) ? c.status : 'pending';
            return `<div class="board-check-row">
              <span class="board-check-pill ${st}">${esc(STATUS_LABEL[st] || st)}</span>
              <span class="board-check-text"><b>${esc(c.label || '')}</b><i>${esc(c.detail || '')}</i></span>
            </div>`;
          }).join('') : '<p class="board-muted">No checks available yet.</p>'}
        </section>
        <section class="board-section board-readout">
          <h3>Live readout</h3>
          <dl class="board-facts">${readout.map((r) => `<div><dt>${esc(r.label || '')}</dt><dd>${esc(r.value || '—')}</dd></div>`).join('')}</dl>
        </section>
        ${stages.length ? `<section class="board-section">
          <h3>Workflow stages</h3>
          <div class="board-stages">${stages.slice(0, 8).map((s) => `<div class="board-stage-row"><span class="board-dot ${esc(s.status || 'pending')}"></span><span class="board-stage-title">${esc(s.title || s.key || '')}</span><span class="board-stage-meta">${esc(s.roleName || s.role || '')} · ${esc(s.status || '')}</span></div>`).join('')}</div>
        </section>` : ''}
        ${tasks.length ? `<section class="board-section">
          <h3>Recent tasks</h3>
          <div class="board-task-list">${tasks.slice(0, 5).map((t) => `<div class="board-task-row"><span>${esc(t.title || '')}</span><span class="board-task-meta">${esc(t.assigneeName || t.assignee || '')} · ${esc(t.status || '')}</span></div>`).join('')}</div>
        </section>` : ''}
        ${report ? `<section class="board-section">
          <h3>Latest report · ${esc(report.title || 'Report')}</h3>
          <p class="board-report">${esc(String(report.text || '').slice(0, 520))}</p>
          <p class="board-muted">${esc((report.source || 'local') + (report.iso ? ' · ' + String(report.iso).replace('T', ' ').slice(0, 19) : ''))}</p>
        </section>` : ''}
        ${output && output.text ? `<section class="board-section">
          <h3>Room output</h3>
          <p class="board-report">${esc(output.text)}</p>
          <p class="board-muted">${esc(output.status === 'recorded' ? ('Recorded by ' + (output.by || 'owner')) : 'Not recorded yet')}</p>
        </section>` : ''}
      </div>
      <p class="board-hint">This board is drawn live from the room: task graph, workflow stage log, present team and recorded outputs. Press Esc or Back to return to the room.</p>`;
  }
}
