/* =========================================================
   AUTONOMOUS STARTUP OS — Global Startup Command Center UI

   One glass surface over the existing 3D room. It never replaces
   the ONE ROOM HUD or the Startup World HQ; it adds an OS pill
   and a full-screen command sheet with the company operating
   system: Command (with automation policy), Lifecycle, Thinking
   Room, Chat, Tasks, Business Plan, Finance, Memory, Meetings,
   Approvals, Workforce (recruitment), Analytics, Investor Centre
   and Settings.

   All data comes from AutonomousOS; all AI calls go through the
   Petros gateway client. When the gateway is offline every action
   still works with deterministic specialists.
   ========================================================= */
import { DEPARTMENTS, ROLES, ROLE_MAP, STAGES, STAGE_MAP, BUSINESS_PLAN_SECTIONS, MEETING_TYPES, roleTitle, STAFF_ROLE_IDS, defaultParticipantsFor } from './catalog.js';
import { formatMoney, formatNumber } from './finance.js';

const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $id = (id) => document.getElementById(id);
const shortTime = (s) => { try { const d = new Date(s); return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } };
const shortDate = (s) => { try { const d = new Date(s); return d.toLocaleDateString([], { month: 'short', day: 'numeric' }); } catch (e) { return ''; } };
const capText = (s, n) => { s = String(s === undefined || s === null ? '' : s); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const pct = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? '—' : Math.round(Number(v)) + '%');

const TABS = [
  ['command', 'Command'], ['lifecycle', 'Lifecycle'], ['thinking', 'Thinking Room'], ['chat', 'Chat'],
  ['tasks', 'Tasks'], ['plan', 'Business Plan'], ['finance', 'Finance'], ['memory', 'Memory'],
  ['meetings', 'Meetings'], ['approvals', 'Approvals'], ['workforce', 'Workforce'], ['analytics', 'Analytics'],
  ['investor', 'Investor'], ['settings', 'Settings']
];

const STATUS_CLASS = { done: 'ok', completed: 'ok', approved: 'ok', ready: 'ok', connected: 'ok', active: 'live', working: 'live', running: 'live', pending: 'warn', 'awaiting-approval': 'warn', 'waiting-approval': 'warn', blocked: 'bad', failed: 'bad', rejected: 'bad', locked: 'dim', available: 'info', draft: 'info', 'needs-evidence': 'warn' };
const GOAL_METRICS = ['manual', 'validated stages', 'business plan completeness', 'customers', 'runway months', 'task completion rate', 'evidence coverage'];
const badge = (status, label) => `<span class="os-badge ${STATUS_CLASS[status] || 'dim'}">${esc(label || String(status || '').replace(/_/g, ' '))}</span>`;
const postureBadge = (stance) => `<span class="os-badge ${stance === 'support' ? 'ok' : stance === 'caution' ? 'warn' : 'info'}">${esc(stance)}</span>`;

export class OSCommandCenterUI {
  constructor(os, opts = {}) {
    this.os = os;
    this.api = os.api();
    this.opts = opts;
    this.tab = 'command';
    this.panelOpen = false;
    this.busy = null;
    this.notice = null;
    this.noAI = false;
    this.autoApprove = true;
    this._aiTried = false;
    this._openTask = null;
    this._openDoc = null;
    this._openMeeting = null;
    this._openThinking = null;
    this._memoryQuery = '';
    this._searchQuery = '';
    this._searchResults = null;
    this._chatRole = 'ceo';
    this._chatInvite = '';
    this._chatPending = null;
    this._lastAIStatus = null;
    this._build();
    this._off = os.on(() => { if (this.busy) return; if (this.panelOpen && !this._editing() && !this._chatPending) this._refresh(); else this._refreshPill(); });
    this._timer = setInterval(() => this.poll(), 1200);
    this.poll();
  }

  _build() {
    const host = $id('app') || document.body;
    const pill = document.createElement('button');
    pill.type = 'button'; pill.id = 'osPill'; pill.className = 'os-pill'; pill.hidden = true;
    pill.setAttribute('aria-label', 'Open Global Startup Command Center');
    pill.innerHTML = '<span class="os-pill-orb" aria-hidden="true"></span><span class="os-pill-text"><b>Command Center</b><i id="osPillSub">Autonomous Startup OS</i></span>';
    pill.addEventListener('click', () => (this.panelOpen ? this.closePanel() : this.openPanel()));
    host.appendChild(pill);

    const panel = document.createElement('aside');
    panel.id = 'osPanel'; panel.className = 'os-panel'; panel.hidden = true;
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-label', 'Global Startup Command Center');
    panel.innerHTML = `
      <div class="os-sheet">
        <header class="os-head">
          <div class="os-brand">
            <div class="os-brand-orb" aria-hidden="true"></div>
            <div class="os-brand-text">
              <div class="os-kicker">GLOBAL STARTUP COMMAND CENTER</div>
              <div class="os-title" id="osTitle">Autonomous Startup OS</div>
              <div class="os-sub" id="osSub">Loading company…</div>
            </div>
          </div>
          <div class="os-head-right">
            <button type="button" class="os-ai-chip" id="osAiChip" data-os-action="ai-check" title="Petros AI gateway status">Petros AI</button>
            <button type="button" class="os-close" data-os-action="close" aria-label="Close Command Center">×</button>
          </div>
        </header>
        <nav class="os-tabs" id="osTabs" aria-label="Command Center sections">${TABS.map(([id, label]) => `<button type="button" data-os-tab="${id}">${esc(label)}</button>`).join('')}</nav>
        <div class="os-notice" id="osNotice" hidden></div>
        <div class="os-body" id="osBody"></div>
      </div>`;
    host.appendChild(panel);
    this.pill = pill; this.panel = panel;
    this.titleEl = panel.querySelector('#osTitle'); this.subEl = panel.querySelector('#osSub');
    this.tabsEl = panel.querySelector('#osTabs'); this.bodyEl = panel.querySelector('#osBody');
    this.noticeEl = panel.querySelector('#osNotice'); this.aiChip = panel.querySelector('#osAiChip');

    panel.addEventListener('click', (ev) => this._onClick(ev));
    panel.addEventListener('submit', (ev) => this._onSubmit(ev));
    panel.addEventListener('change', (ev) => this._onChange(ev));
    panel.addEventListener('input', (ev) => this._onInput(ev));
    panel.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && this.panelOpen) { ev.stopPropagation(); this.closePanel(); } });
  }

  _state() { try { return this.opts.getState ? this.opts.getState() : { entered: true }; } catch (e) { return { entered: true }; } }

  poll() {
    const st = this._state();
    const show = !!(st.entered && !st.transitioning);
    if (this.pill) {
      this.pill.hidden = !show || this.opts.showPill === false;
      this.pill.classList.toggle('is-world', st.identity === 'startupworld');
    }
    if (!show && this.panelOpen) this.closePanel();
    if (!show) return;
    this._refreshPill();
    if (!this.panelOpen) return;
    const ta = document.activeElement;
    const editing = ta && this.panel.contains(ta) && ['INPUT', 'TEXTAREA', 'SELECT'].includes(ta.tagName);
    if (!editing && !this._chatPending && !this.busy) this._refresh();
  }

  _refreshPill() {
    if (!this.pill || this.pill.hidden) return;
    const sub = $id('osPillSub');
    if (!sub) return;
    try {
      const snap = this.os.snapshot();
      const na = snap.nextActions[0];
      sub.textContent = this.busy || (na ? capText(na.title, 42) : (snap.progress.done + '/' + STAGES.length + ' stages'));
    } catch (e) { /* noop */ }
  }

  openPanel() {
    this.panelOpen = true; this.panel.hidden = false; this.pill.classList.add('is-open');
    this.render();
    if (!this._aiTried) {
      this._aiTried = true;
      const ai = this.os.aiStatus();
      if (!ai.checked) this.os.connectAI({ timeoutMs: 8000 }).then(() => { if (this.panelOpen) this._refresh(); }).catch(() => null);
    }
  }
  closePanel() { this.panelOpen = false; this.panel.hidden = true; this.pill.classList.remove('is-open'); }
  setTab(tab) { if (!TABS.some(([id]) => id === tab)) return; this.tab = tab; this._openTask = null; this._openDoc = null; this._openMeeting = null; this.render(); }

  _editing() {
    const a = document.activeElement;
    if (!a || !this.panel.contains(a)) return false;
    return ['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName);
  }

  render() {
    if (!this.panelOpen) return;
    let snap;
    try { snap = this.os.snapshot(); } catch (e) { this._notice('Could not read OS state: ' + (e && e.message ? e.message : e), 'bad'); return; }
    this._renderChrome(snap);
    this._renderNotice();
    this._renderBody(snap);
  }

  _refresh() { if (!this.panelOpen) return; this.render(); }

  _renderChrome(snap) {
    const c = snap.company;
    this.titleEl.textContent = c.name || 'Autonomous Startup OS';
    this.subEl.textContent = [c.sector, c.stage, c.geography].filter(Boolean).join(' · ') + ' · ' + snap.progress.done + '/' + STAGES.length + ' stages · ' + snap.progress.pct + '%';
    this.tabsEl.querySelectorAll('button').forEach((b) => b.classList.toggle('is-active', b.dataset.osTab === this.tab));
    const ai = snap.ai || {};
    const cls = ai.connected ? 'connected' : (ai.checked ? 'offline' : 'idle');
    if (this.aiChip) {
      this.aiChip.className = 'os-ai-chip ' + cls;
      this.aiChip.innerHTML = `<span class="os-orb-dot"></span>${ai.connected ? 'Petros AI · ' + esc(capText(ai.usedModel || ai.model || 'petros-auto', 22)) : (ai.checked ? 'Local specialists' : 'Check Petros AI')}`;
      this.aiChip.title = ai.connected ? ('Connected to ' + ai.baseUrl) : (ai.lastError || 'Petros API not connected — deterministic local specialists are active.');
    }
    const activeTabBtn = this.tabsEl.querySelector('button.is-active');
    if (activeTabBtn && this.tabsEl.scrollWidth > this.tabsEl.clientWidth) {
      try { activeTabBtn.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) { /* noop */ }
    }
  }

  _notice(text, kind = 'info') { this.notice = { text: capText(text, 320), kind }; this._renderNotice(); }
  _renderNotice() {
    if (!this.noticeEl) return;
    if (!this.notice || !this.notice.text) { this.noticeEl.hidden = true; this.noticeEl.innerHTML = ''; return; }
    this.noticeEl.hidden = false;
    this.noticeEl.className = 'os-notice ' + (this.notice.kind || 'info');
    this.noticeEl.innerHTML = `<span>${esc(this.notice.text)}</span><button type="button" class="os-notice-x" data-os-action="dismiss-notice" aria-label="Dismiss">×</button>`;
  }

  _renderBody(snap) {
    const body = this.bodyEl;
    if (this.busy) {
      body.innerHTML = `<div class="os-working"><span class="os-spinner" aria-hidden="true"></span><span>${esc(this.busy)}</span></div>` + body.innerHTML;
      return;
    }
    switch (this.tab) {
      case 'command': body.innerHTML = this._commandHtml(snap); break;
      case 'lifecycle': body.innerHTML = this._lifecycleHtml(snap); break;
      case 'thinking': body.innerHTML = this._thinkingHtml(snap); break;
      case 'chat': body.innerHTML = this._chatHtml(snap); this._scrollChat(); break;
      case 'tasks': body.innerHTML = this._tasksHtml(snap); break;
      case 'plan': body.innerHTML = this._planHtml(snap); break;
      case 'finance': body.innerHTML = this._financeHtml(snap); break;
      case 'memory': body.innerHTML = this._memoryHtml(snap); break;
      case 'meetings': body.innerHTML = this._meetingsHtml(snap); break;
      case 'approvals': body.innerHTML = this._approvalsHtml(snap); break;
      case 'workforce': body.innerHTML = this._workforceHtml(snap); break;
      case 'analytics': body.innerHTML = this._analyticsHtml(snap); break;
      case 'investor': body.innerHTML = this._investorHtml(snap); break;
      case 'settings': body.innerHTML = this._settingsHtml(snap); break;
      default: body.innerHTML = '';
    }
  }

  /* ===================== COMMAND ===================== */
  _searchResultsHtml(res) {
    if (!res) return '';
    if (!res.total) return `<p class="os-muted">No matches for “${esc(res.query)}”.</p>`;
    const groups = {};
    for (const r of res.results) (groups[r.group] = groups[r.group] || []).push(r);
    return `<p class="os-dim">${res.total} match(es) for “${esc(res.query)}” — showing ${res.results.length}.</p>
      <div class="os-search-groups">${Object.entries(groups).map(([g, list]) => `<div class="os-search-group"><span class="os-tag">${esc(g)} · ${list.length}</span><div class="os-search-list">${list.map((r) => `<button type="button" class="os-search-hit" data-os-action="search-jump" data-kind="${esc(r.group)}" data-id="${esc(r.id)}"><b>${esc(r.title)}</b><span>${esc(capText(r.snippet, 110))}</span>${r.status ? badge(r.status) : ''}</button>`).join('')}</div></div>`).join('')}</div>`;
  }

  _commandHtml(snap) {
    const f = snap.finance.summary; const c = snap.company;
    const na = snap.nextActions || [];
    const auto = snap.settings.automation || {};
    const kpis = [
      ['Cash', formatMoney(f.startCash, f.currency), 'Assumption input'],
      ['Runway', f.runwayMonths === null ? 'Positive cash flow' : formatNumber(f.runwayMonths, 1) + ' mo', 'Deterministic model'],
      ['ARR horizon', formatMoney(f.arrEnd, f.currency), 'Forecast · Calculated'],
      ['Break-even', f.breakEvenUnits === null ? 'n/a' : formatNumber(f.breakEvenUnits, 0) + ' customers', 'Calculated'],
      ['Active tasks', String((snap.tasks.counts.open || 0) + (snap.tasks.counts.assigned || 0) + (snap.tasks.counts.working || 0)), 'Shared task system'],
      ['Pending approvals', String(snap.approvals.pendingCount), 'Owner gates'],
      ['Deliverables', String(snap.documents.length), 'Documents on record'],
      ['Evidence', String(snap.evidence.count) + ' items', snap.assumptions.untested + ' untested assumptions']
    ];
    const pending = snap.approvals.pending.slice(0, 3);
    const staff = snap.workforce.staff || [];
    const active = staff.filter((s) => s.state !== 'Idle');
    const goals = snap.goals || [];
    return `
      <section class="os-card os-search-card">
        <div class="os-card-kicker">GLOBAL SEARCH</div>
        <form data-os-form="global-search" class="os-form os-form-inline" autocomplete="off">
          <label>Search the whole company — tasks, documents, evidence, assumptions, meetings, decisions, memory, roles and stages
            <input name="q" type="search" maxlength="200" value="${esc(this._searchQuery)}" placeholder="e.g. pricing, runway, customer evidence">
          </label>
          <button type="submit" class="os-btn primary">Search</button>
        </form>
        ${this._searchResults ? this._searchResultsHtml(this._searchResults) : ''}
      </section>

      <div class="os-grid os-grid-2">
        <section class="os-card os-hero">
          <div class="os-card-kicker">COMPANY STATUS</div>
          <h3>${esc(c.name)}</h3>
          <p class="os-lead">${esc(c.idea)}</p>
          <div class="os-progress"><div class="os-progress-bar"><i style="width:${snap.progress.pct}%"></i></div><span>${snap.progress.done}/${STAGES.length} lifecycle stages · ${snap.progress.pct}%</span></div>
          ${na[0] ? `<div class="os-next"><div class="os-card-kicker">NEXT BEST ACTION</div><b>${esc(na[0].title)}</b><p>${esc(na[0].detail || '')}</p>
            ${na[0].action === 'run-stage' ? `<button type="button" class="os-btn primary" data-os-action="run-stage" data-stage="${esc(na[0].target)}">Run stage</button>` : `<button type="button" class="os-btn primary" data-os-action="open-tab" data-tab="${esc(na[0].target || 'lifecycle')}">Open ${esc(na[0].target || 'lifecycle')}</button>`}
          </div>` : ''}
          <div class="os-actions">
            <button type="button" class="os-btn primary" data-os-action="run-next" ${this.busy ? 'disabled' : ''}>Run next stage</button>
            <button type="button" class="os-btn" data-os-action="autopilot" ${this.busy ? 'disabled' : ''}>Autopilot all stages</button>
            <button type="button" class="os-btn" data-os-action="stop" title="Pause new stages and tasks">${snap.emergencyStop ? 'Release emergency stop' : 'Emergency stop'}</button>
            <label class="os-check"><input type="checkbox" id="osUseAI" ${this.noAI ? '' : 'checked'} ${snap.ai.connected ? '' : 'disabled'}> Use Petros AI <span class="os-dim">(${snap.ai.connected ? 'connected' : 'local fallback'})</span></label>
            <label class="os-check"><input type="checkbox" id="osAutoApprove" ${this.autoApprove ? 'checked' : ''}> Auto-approve gates in autopilot</label>
          </div>
        </section>

        <section class="os-card">
          <div class="os-card-kicker">OWNER DECISIONS</div>
          <h3>Waiting for you</h3>
          ${pending.length ? pending.map((a) => `<div class="os-approval-mini"><div><b>${esc(a.title)}</b><p>${esc(capText(a.summary, 180))}</p><span class="os-dim">${esc(a.requestedBy)} · risk ${esc(a.risk)} · ${a.costUsd ? formatMoney(a.costUsd, c.currency) : 'no direct cost'}</span></div><div class="os-row-actions"><button type="button" class="os-btn ok" data-os-action="approve" data-id="${esc(a.id)}">Approve</button><button type="button" class="os-btn" data-os-action="reject" data-id="${esc(a.id)}">Reject</button></div></div>`).join('') : '<p class="os-muted">No decision is waiting. Stage gates and sensitive actions appear here.</p>'}
          ${snap.approvals.pendingCount > 3 ? `<button type="button" class="os-link" data-os-action="open-tab" data-tab="approvals">View all ${snap.approvals.pendingCount} approvals →</button>` : ''}
          ${snap.nextActions.slice(1, 4).map((a) => `<div class="os-next-line"><b>${esc(a.title)}</b><span>${esc(capText(a.detail, 160))}</span></div>`).join('')}
        </section>
      </div>

      <div class="os-kpis">${kpis.map(([label, value, note]) => `<div class="os-kpi"><span>${esc(label)}</span><b>${esc(value)}</b><i>${esc(note)}</i></div>`).join('')}</div>

      <section class="os-card">
        <div class="os-card-head"><h3>Goals & OKRs</h3><button type="button" class="os-link" data-os-action="open-tab" data-tab="analytics">Edit in Analytics →</button></div>
        <div class="os-goals-mini">${goals.slice(0, 4).map((g) => `<div class="os-goal-row"><div><b>${esc(g.title)}</b><span class="os-dim">${g.positive ? 'cash-flow positive' : (g.current === null ? 'Unknown' : formatNumber(g.current, 1)) + ' / ' + formatNumber(g.target, 1)} · ${esc(g.status)} · ${esc(g.kind)}</span></div><div class="os-bar"><i style="width:${g.pct}%"></i></div><span class="os-goal-pct">${g.pct}%</span></div>`).join('') || '<p class="os-muted">No goals set yet. Add one in Analytics.</p>'}</div>
      </section>

      <div class="os-grid os-grid-2">
        <section class="os-card">
          <div class="os-card-head"><h3>AI workforce now</h3><span class="os-dim">${snap.workforce.roleCount} roles · ${snap.ai.connected ? 'Petros AI connected' : 'local deterministic specialists'}</span></div>
          <div class="os-staff-strip">${staff.map((s) => `<div class="os-staff ${s.state !== 'Idle' ? 'busy' : ''}"><span class="os-staff-dot"></span><b>${esc(s.name.split(' ')[0])}</b><i>${esc(s.state)}</i><em>${esc(capText(s.stateLabel || s.title, 36))}</em></div>`).join('')}</div>
          <p class="os-dim">${active.length ? active.length + ' live employee(s) showing an OS state in the room.' : 'Everyone is idle. Run a stage or give a task to start real work.'}</p>
          <div class="os-row-actions"><button type="button" class="os-btn" data-os-action="open-tab" data-tab="chat">Chat with the company</button><button type="button" class="os-btn" data-os-action="open-tab" data-tab="thinking">Open Thinking Room</button><button type="button" class="os-btn" data-os-action="open-tab" data-tab="workforce">Workforce directory</button></div>
        </section>

        <section class="os-card">
          <div class="os-card-head"><h3>Risks & governance</h3>${snap.emergencyStop ? badge('bad', 'Emergency stop active') : badge('ok', 'Operating normally')}</div>
          ${snap.risks.length ? snap.risks.slice(0, 5).map((r) => `<div class="os-risk ${esc(r.severity)}"><b>${esc(r.title)}</b><span>${esc(capText(r.mitigation, 160))}</span></div>`).join('') : '<p class="os-muted">No open risks detected.</p>'}
          <div class="os-evidence-strip">${Object.entries(snap.evidence.byKind || {}).map(([k, v]) => `<span class="os-tag">${esc(k)} · ${v}</span>`).join('')}</div>
        </section>
      </div>

      <section class="os-card">
        <div class="os-card-head"><h3>Automation policy</h3>${badge(auto.enabled ? 'active' : 'dim', auto.enabled ? 'Autonomous tick on' : 'Manual mode')}</div>
        <p class="os-muted">When enabled, the OS runs one bounded tick on a timer while this page is open: it can auto-approve owner gates (only if you allow it), run ready tasks and advance the next lifecycle stage. Emergency stop pauses every tick; no payment, contract or external message is ever sent automatically.</p>
        <form data-os-form="automation" class="os-form os-form-grid" autocomplete="off">
          <label class="os-check"><input type="checkbox" name="enabled" ${auto.enabled ? 'checked' : ''}> Enable autonomous tick</label>
          <label class="os-check"><input type="checkbox" name="autoApprove" ${auto.autoApprove ? 'checked' : ''}> Auto-approve owner gates</label>
          <label class="os-check"><input type="checkbox" name="runStages" ${auto.runStages !== false ? 'checked' : ''}> Advance lifecycle stages</label>
          <label class="os-check"><input type="checkbox" name="runReadyTasks" ${auto.runReadyTasks !== false ? 'checked' : ''}> Run ready tasks</label>
          <label>Interval<select name="intervalMs">${[4000, 8000, 15000, 30000].map((ms) => `<option value="${ms}" ${Number(auto.intervalMs) === ms ? 'selected' : ''}>${ms / 1000}s</option>`).join('')}</select></label>
          <label>Max stages / tick<select name="maxStagesPerTick">${[0, 1, 2].map((n) => `<option value="${n}" ${Number(auto.maxStagesPerTick) === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
          <label>Max tasks / tick<select name="maxTasksPerTick">${[0, 1, 3, 6].map((n) => `<option value="${n}" ${Number(auto.maxTasksPerTick) === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
          <div class="os-span os-row-actions"><button type="submit" class="os-btn primary">Save policy</button><button type="button" class="os-btn" data-os-action="auto-tick" ${this.busy ? 'disabled' : ''}>Run one tick now</button></div>
        </form>
        <p class="os-dim">${auto.lastTick ? 'Last tick ' + esc(shortTime(auto.lastTick)) + ' · ' + esc(auto.lastResult || '') : 'No automation tick has run yet.'}</p>
      </section>

      <section class="os-card">
        <div class="os-card-head"><h3>Activity</h3><span class="os-dim">${snap.events.length} recent event(s)</span></div>
        <div class="os-feed">${snap.events.slice(0, 10).map((e) => `<div class="os-feed-row"><span class="os-feed-time">${esc(shortTime(e.iso))}</span><span class="os-feed-type">${esc(e.type)}</span><span>${esc(e.text)}</span></div>`).join('') || '<p class="os-muted">No OS activity yet.</p>'}</div>
      </section>`;
  }

  /* ===================== LIFECYCLE ===================== */
  _lifecycleHtml(snap) {
    const lc = snap.lifecycle;
    const job = this._jobLines(snap);
    return `
      <div class="os-grid os-grid-2">
        <section class="os-card">
          <div class="os-card-kicker">STARTUP LIFECYCLE · 29 STAGES</div>
          <h3>${esc(STAGES.length)} stages · ${snap.progress.done} done</h3>
          <p class="os-muted">Every stage has an accountable owner, collaborators, inputs, tasks, a deliverable, success criteria, a dependency list and an owner gate where required.</p>
          <div class="os-progress"><div class="os-progress-bar"><i style="width:${snap.progress.pct}%"></i></div><span>${snap.progress.pct}% complete</span></div>
          <div class="os-actions">
            <button type="button" class="os-btn primary" data-os-action="run-next" ${this.busy ? 'disabled' : ''}>Run next stage</button>
            <button type="button" class="os-btn" data-os-action="autopilot" ${this.busy ? 'disabled' : ''}>Autopilot all</button>
            <button type="button" class="os-btn" data-os-action="stop">${snap.emergencyStop ? 'Release stop' : 'Emergency stop'}</button>
            <label class="os-check"><input type="checkbox" id="osUseAI2" ${this.noAI ? '' : 'checked'} ${snap.ai.connected ? '' : 'disabled'}> Use Petros AI</label>
          </div>
          <p class="os-dim">${snap.ai.connected ? 'Petros AI is connected: specialists produce grounded drafts, then deterministic verification and review run. AI outputs are labelled Estimated/Hypothesis, never Verified by default.' : 'Petros AI is not connected: deterministic local specialists produce every deliverable. Open Settings to test the Petros gateway.'}</p>
        </section>
        <section class="os-card">
          <div class="os-card-kicker">CURRENT JOB</div>
          ${job.length ? job.map((j) => `<div class="os-next-line"><b>${esc(j.label)}</b><span>${esc(j.detail)}</span></div>`).join('') : '<p class="os-muted">No stage has been started. Run the first stage to initialise the lifecycle.</p>'}
          <div class="os-fin-grid">${[['Stages done', snap.progress.done], ['Tasks completed', snap.tasks.counts.completed || 0], ['Blocked tasks', (snap.tasks.counts.blocked || 0) + (snap.tasks.counts.waitingApproval || 0)], ['Approvals pending', snap.approvals.pendingCount]].map(([l, v]) => `<div><span>${esc(l)}</span><b>${esc(String(v))}</b></div>`).join('')}</div>
        </section>
      </div>
      ${lc.phases.map((ph) => `
        <section class="os-phase">
          <div class="os-phase-head"><span class="os-phase-id">${esc(ph.id)}</span><h3>${esc(ph.title)}</h3><span class="os-dim">${ph.stages.filter((s) => s.status === 'done').length}/${ph.stages.length}</span></div>
          <div class="os-stage-grid">${ph.stages.map((s) => `
            <article class="os-stage ${esc(s.status)}">
              <header><span class="os-stage-n">${String(s.n).padStart(2, '0')}</span><h4>${esc(s.title)}</h4>${badge(s.status)}</header>
              <p class="os-stage-brief">${esc(s.brief)}</p>
              <div class="os-stage-meta"><span>Owner: <b>${esc(s.ownerTitle)}</b></span><span>Gate: ${s.approval === 'owner' ? 'Owner approval' : 'No gate'}</span><span>Depends on: ${s.dependsOn.length ? s.dependsOn.map((d) => STAGE_MAP[d] ? STAGE_MAP[d].n : d).join(', ') : '—'}</span></div>
              <details class="os-details"><summary>Scope, tasks & deliverable</summary>
                <p><b>Inputs:</b> ${esc(s.inputs.join(' · '))}</p>
                <p><b>Tasks:</b> ${s.tasks.map((t) => esc(t)).join(' | ')}</p>
                <p><b>Deliverable:</b> ${esc(s.deliverable.title)}</p>
                <p><b>Success:</b> ${esc(s.success.join(' · '))}</p>
                <p><b>Collaborators:</b> ${esc(s.collaborators.map(roleTitle).join(', '))}</p>
                ${s.taskIds.length ? `<p><b>Tasks:</b> ${s.taskIds.map((id) => `<button type="button" class="os-link" data-os-action="open-task" data-id="${esc(id)}">${esc(id)}</button>`).join(' ')}</p>` : ''}
                ${s.documentIds.length ? `<p><b>Documents:</b> ${s.documentIds.map((id) => `<button type="button" class="os-link" data-os-action="view-doc" data-id="${esc(id)}">${esc(id)}</button>`).join(' ')}</p>` : ''}
              </details>
              <footer class="os-stage-actions">
                ${s.status === 'available' || s.status === 'failed' || s.status === 'blocked' ? `<button type="button" class="os-btn small primary" data-os-action="run-stage" data-stage="${esc(s.id)}" ${this.busy ? 'disabled' : ''}>Run stage</button>` : ''}
                ${s.status === 'awaiting-approval' ? `<button type="button" class="os-btn small" data-os-action="open-tab" data-tab="approvals">Owner gate in Approvals</button>` : ''}
                ${s.status === 'done' && s.documentIds[0] ? `<button type="button" class="os-btn small" data-os-action="view-doc" data-id="${esc(s.documentIds[s.documentIds.length - 1])}">View deliverable</button>` : ''}
                ${s.status === 'locked' ? `<span class="os-dim">Waiting on ${s.dependsOn.map((d) => STAGE_MAP[d] ? STAGE_MAP[d].title : d).join(', ')}</span>` : ''}
              </footer>
            </article>`).join('')}</div>
        </section>`).join('')}`;
  }

  _jobLines(snap) {
    const out = [];
    if (this.busy) out.push({ label: 'Working', detail: this.busy });
    const cur = snap.lifecycle.current;
    if (cur && STAGE_MAP[cur]) {
      const s = STAGE_MAP[cur];
      const stages = (snap.lifecycle.phases || []).flatMap((p) => p.stages || []);
      const st = stages.find((x) => x.id === cur);
      if (st) out.push({ label: s.n + '. ' + s.title, detail: 'Owner ' + roleTitle(s.owner) + ' · ' + st.status + ' · deliverable: ' + s.deliverable.title });
    }
    const staff = snap.workforce.staff.filter((s) => s.state !== 'Idle');
    if (staff.length) out.push({ label: staff.length + ' employee(s) active', detail: staff.map((s) => s.name.split(' ')[0] + ': ' + s.state).join(' · ') });
    return out;
  }

  /* ===================== THINKING ROOM ===================== */
  _thinkingHtml(snap) {
    const sessions = snap.thinking || [];
    const sel = this._openThinking ? sessions.find((s) => s.id === this._openThinking) || sessions[0] : sessions[0];
    return `
      <section class="os-card os-thinking-hero">
        <div class="os-card-kicker">AI THINKING ROOM</div>
        <h3>Think before you commit.</h3>
        <p class="os-muted">A question goes to the relevant specialists. Each gives a grounded perspective; the room surfaces assumptions, weaknesses, alternatives with cost and risk, and one recommendation for your decision. Private chain-of-thought is not shown — only sources, evidence and reasons.</p>
        <form data-os-form="thinking" class="os-form" autocomplete="off">
          <label for="osThinkingQ">Question or decision</label>
          <textarea id="osThinkingQ" name="question" rows="3" maxlength="600" placeholder="e.g. Should we raise prices 20% next quarter, or keep $49 and focus on activation first?"></textarea>
          <label for="osThinkingCtx">Extra context (optional)</label>
          <input id="osThinkingCtx" name="context" type="text" maxlength="600" placeholder="Constraints, deadline, budget cap…">
          <div class="os-actions"><button type="submit" class="os-btn primary" ${this.busy ? 'disabled' : ''}>Analyse with specialists</button><span class="os-dim">${snap.ai.connected ? 'Petros AI connected · grounded JSON decision record' : 'Local deterministic specialists (Petros AI offline)'}</span></div>
        </form>
      </section>
      ${sessions.length ? `
        <div class="os-session-list">${sessions.map((s) => `<button type="button" class="os-chip ${sel && s.id === sel.id ? 'is-active' : ''}" data-os-action="select-thinking" data-id="${esc(s.id)}">${esc(capText(s.question, 46))} · ${esc(s.status)}</button>`).join('')}</div>
        ${sel ? this._thinkingDetailHtml(sel) : ''}` : '<p class="os-muted">No Thinking Room session yet.</p>'}`;
  }

  _thinkingDetailHtml(th) {
    const appr = (this.os.state.approvals || []).find((a) => a.thinkingId === th.id);
    return `
      <section class="os-card">
        <div class="os-card-head"><div><div class="os-card-kicker">${esc(th.id)} · ${esc(th.source || 'local')} ${th.model ? '· ' + esc(th.model) : ''}</div><h3>${esc(th.question)}</h3></div>${badge(th.status)}</div>
        <div class="os-perspectives">${(th.perspectives || []).map((p) => `<article class="os-persp"><header><b>${esc(roleTitle(p.role))}</b>${postureBadge(p.stance)}<span class="os-dim">confidence ${Math.round((p.confidence || 0) * 100)}%</span></header><ul>${(p.points || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>${p.risks && p.risks.length ? `<p class="os-risk-line"><b>Risks:</b> ${esc(p.risks.join(' · '))}</p>` : ''}${p.evidence && p.evidence.length ? `<p class="os-dim">Evidence: ${esc(p.evidence.join(' · '))}</p>` : ''}</article>`).join('')}</div>
      </section>
      <div class="os-grid os-grid-2">
        <section class="os-card"><div class="os-card-kicker">ASSUMPTIONS & WEAKNESSES</div><h3>What could make this wrong</h3>
          <p class="os-subhead">Assumptions to test</p><ul class="os-list">${(th.assumptions || []).map((x) => `<li>☐ ${esc(x)}</li>`).join('') || '<li>None listed.</li>'}</ul>
          <p class="os-subhead">Weaknesses & unknowns</p><ul class="os-list">${(th.weaknesses || []).map((x) => `<li>• ${esc(x)}</li>`).join('') || '<li>None listed.</li>'}</ul>
        </section>
        <section class="os-card"><div class="os-card-kicker">ALTERNATIVES</div><h3>Options compared</h3>
          ${(th.alternatives || []).map((a, i) => `<div class="os-alt ${i === 0 ? 'best' : ''}"><header><b>${esc(a.title)}</b><span class="os-badge ${a.risk === 'high' ? 'bad' : a.risk === 'medium' ? 'warn' : 'ok'}">risk ${esc(a.risk)}</span><span class="os-score">${esc(String(a.score))}/100</span></header><p>${esc(a.description)}</p><div class="os-pros-cons"><span>+ ${esc((a.pros || []).join(' · '))}</span><span>− ${esc((a.cons || []).join(' · '))}</span></div><div class="os-alt-meta">Estimated cost: ${a.costUsd === null || a.costUsd === undefined ? 'unknown' : formatMoney(a.costUsd, this.os.state.company.currency || 'USD')} · ${a.reversible ? 'reversible' : 'hard to reverse'}</div></div>`).join('') || '<p class="os-muted">No alternatives.</p>'}
        </section>
      </div>
      ${th.recommendation ? `<section class="os-card os-reco"><div class="os-card-kicker">RECOMMENDATION · CONFIDENCE ${Math.round((th.recommendation.confidence || 0) * 100)}%</div><h3>${esc(th.recommendation.title)}</h3><p>${esc(th.recommendation.rationale)}</p>
        <p class="os-subhead">Next steps if approved</p><ol class="os-list">${(th.recommendation.nextSteps || []).map((s) => `<li><b>${esc(roleTitle(s.role))}</b> — ${esc(s.title)} → ${esc(s.expectedOutput)}</li>`).join('')}</ol>
        ${appr && appr.status === 'pending' ? `<div class="os-row-actions"><button type="button" class="os-btn ok" data-os-action="approve" data-id="${esc(appr.id)}">Approve & create tasks</button><button type="button" class="os-btn" data-os-action="reject" data-id="${esc(appr.id)}">Reject</button></div>` : `<p class="os-dim">Decision: ${esc(th.status)}${appr ? ' · ' + esc(appr.id) : ''}</p>`}
        <div class="os-row-actions"><button type="button" class="os-btn" data-os-action="board-review" data-id="${esc(th.id)}" ${this.busy ? 'disabled' : ''}>Take to Board Review</button><span class="os-dim">Independent directors vote with reasons and conditions before you decide.</span></div>
      </section>` : ''}`;
  }

  /* ===================== CHAT ===================== */
  _chatKey() {
    const role = ROLE_MAP[this._chatRole] ? this._chatRole : 'ceo';
    const inv = this._chatInvite && ROLE_MAP[this._chatInvite] && this._chatInvite !== role ? this._chatInvite : '';
    return inv ? 'multi:' + [role, inv].sort().join('+') : role;
  }

  _chatHtml(snap) {
    const role = ROLE_MAP[this._chatRole] ? this._chatRole : 'ceo';
    const hist = this.os.chatHistory(this._chatKey());
    const r = ROLE_MAP[role];
    const ai = snap.ai;
    const depts = DEPARTMENTS.map((d) => ({ d, roles: ROLES.filter((x) => x.dept === d.id) })).filter((x) => x.roles.length);
    const msgHtml = (t) => `<div class="os-msg ${t.who === 'user' ? 'user' : 'agent'}"><div class="os-msg-head"><b>${esc(t.name || roleTitle(t.role))}</b><span>${esc(shortTime(t.at))}${t.source ? ' · ' + esc(t.source) : ''}${t.model ? ' · ' + esc(t.model) : ''}</span></div><div class="os-msg-text">${esc(t.text)}</div></div>`;
    const pending = this._chatPending ? `<div class="os-msg agent pending"><div class="os-msg-head"><b>${esc(this._chatPending.name)}</b><span>${this._chatPending.invite ? 'multi-role · ' : ''}${this._chatPending.started ? (ai.connected ? 'streaming from Petros AI…' : 'thinking…') : 'thinking…'}</span></div><div class="os-msg-text" id="osChatPendingText">${esc(this._chatPending.text || '')}</div></div>` : '';
    return `
      <section class="os-card os-chat-card">
        <div class="os-chat-head">
          <div><div class="os-card-kicker">AI CHAT CENTER · ${ai.connected ? 'PETROS AI' : 'LOCAL SPECIALISTS'}</div><h3>Talk to your company</h3></div>
          <div class="os-chat-selectors">
            <label>Specialist<select id="osChatRole">${ROLES.map((x) => `<option value="${esc(x.id)}" ${x.id === role ? 'selected' : ''}>${esc(x.title)} · ${esc((DEPARTMENTS.find((d) => d.id === x.dept) || {}).short || x.dept)}</option>`).join('')}</select></label>
            <label>Invite (optional)<select id="osChatInvite"><option value="">— no invite —</option>${ROLES.filter((x) => x.id !== role).map((x) => `<option value="${esc(x.id)}" ${x.id === this._chatInvite ? 'selected' : ''}>${esc(x.title)}</option>`).join('')}</select></label>
            <button type="button" class="os-btn small" data-os-action="clear-chat">Clear chat</button>
          </div>
        </div>
        <div class="os-chat-context">${esc(r.title)} · ${esc(r.personality)} · reads: ${esc(r.memoryScope)}${this._chatInvite ? ' · invited: ' + esc(roleTitle(this._chatInvite)) : ''}</div>
        <div class="os-chat-log" id="osChatLog">${hist.length ? hist.map(msgHtml).join('') : `<div class="os-empty">Ask ${esc(roleTitle(role))} anything about the company. Answers use the company context, finance model, memory and evidence. Unverified claims are labelled; no payments or external commitments happen without your approval.</div>`}${pending}</div>
        <div class="os-quick">${['What is the company status?', 'What should we do next?', 'Explain the financial model', 'What are the biggest risks?'].map((q) => `<button type="button" class="os-chip" data-os-action="chat-quick" data-text="${esc(q)}">${esc(q)}</button>`).join('')}</div>
        <form data-os-form="chat" class="os-chat-form" autocomplete="off">
          <input id="osChatInput" name="message" type="text" maxlength="1400" placeholder="Message ${esc(roleTitle(role))}${this._chatInvite ? ' + ' + esc(roleTitle(this._chatInvite)) : ''}…" ${this._chatPending ? 'disabled' : ''}>
          <button type="submit" class="os-btn primary" ${this._chatPending ? 'disabled' : ''}>${this._chatPending ? 'Working…' : 'Send'}</button>
        </form>
        <p class="os-dim">${ai.connected ? 'Petros gateway: ' + esc(ai.baseUrl) + ' · model ' + esc(ai.model) + '. Responses are AI output: verify important facts; evidence labels are applied by the OS.' : 'Petros AI is offline: deterministic local specialists answer from company records. Open Settings → Connect to use the Petros gateway.'}</p>
      </section>`;
  }

  _scrollChat() { const log = $id('osChatLog'); if (log) log.scrollTop = log.scrollHeight; }

  async _sendChat(text) {
    const msg = String(text || '').trim();
    if (!msg || this._chatPending) return;
    const role = ROLE_MAP[this._chatRole] ? this._chatRole : 'ceo';
    const invite = this._chatInvite && ROLE_MAP[this._chatInvite] && this._chatInvite !== role ? this._chatInvite : '';
    const log = $id('osChatLog');
    if (log) {
      const el = document.createElement('div'); el.className = 'os-msg user';
      el.innerHTML = `<div class="os-msg-head"><b>You</b><span>${esc(shortTime(new Date().toISOString()))}</span></div><div class="os-msg-text">${esc(msg)}</div>`;
      log.appendChild(el);
    }
    this._chatPending = { role, invite, name: invite ? roleTitle(role) + ' + ' + roleTitle(invite) : roleTitle(role), text: '', started: false };
    this.render();
    const pendingEl = $id('osChatPendingText');
    const appendDelta = (d) => {
      if (!d) return;
      this._chatPending.started = true;
      this._chatPending.text = capText((this._chatPending.text || '') + d, 6000);
      const el = $id('osChatPendingText');
      if (el) { el.textContent = this._chatPending.text; this._scrollChat(); }
    };
    try {
      const res = await this.os.chat({ role, message: msg, invite: invite ? [invite] : [], onDelta: invite ? null : appendDelta, useAI: this.noAI ? false : undefined });
      this._chatPending = null;
      if (!res || !res.ok) this._notice('Chat failed: ' + ((res && res.error) || 'unknown error'), 'bad');
      else if (invite) { this._chatPending = { role, invite, name: roleTitle(role) + ' + ' + roleTitle(invite), text: res.text || '', started: true }; }
    } catch (e) {
      this._chatPending = null;
      this._notice('Chat error: ' + String(e && e.message ? e.message : e), 'bad');
    }
    this._chatPending = null;
    this.render();
  }

  /* ===================== TASKS ===================== */
  _tasksHtml(snap) {
    const items = snap.tasks.items;
    const counts = snap.tasks.counts;
    const q = this._openTask ? this.os.taskDetail(this._openTask) : null;
    const roleOpts = ['<option value="ceo">CEO — Arman Rahimi</option>'].concat(ROLES.filter((r) => r.id !== 'ceo').map((r) => `<option value="${esc(r.id)}">${esc(r.title)} · ${esc((DEPARTMENTS.find((d) => d.id === r.dept) || {}).short || r.dept)}</option>`)).join('');
    return `
      <div class="os-grid os-grid-2">
        <section class="os-card">
          <div class="os-card-kicker">TASK ORCHESTRATION</div>
          <h3>Shared company task graph</h3>
          <div class="os-task-stats">${[['Active', (counts.open || 0) + (counts.assigned || 0) + (counts.working || 0)], ['Completed', counts.completed || 0], ['Blocked', (counts.blocked || 0) + (counts.waitingApproval || 0)], ['Total', counts.total || 0]].map(([l, v]) => `<div><span>${esc(l)}</span><b>${esc(String(v))}</b></div>`).join('')}</div>
          <div class="os-actions"><button type="button" class="os-btn primary" data-os-action="run-ready" ${this.busy ? 'disabled' : ''}>Run ready tasks</button><button type="button" class="os-btn" data-os-action="open-tab" data-tab="approvals">Approvals</button></div>
          <p class="os-dim">Tasks live in the shared TaskSystem (one store for the whole company). Dependencies must be complete before a task runs; write or sensitive work can require your approval; completion needs evidence and an independent review.</p>
        </section>
        <section class="os-card">
          <div class="os-card-kicker">CREATE A TASK</div>
          <form data-os-form="task" class="os-form os-form-grid" autocomplete="off">
            <label>Title<input name="title" type="text" maxlength="160" placeholder="e.g. Interview five target customers" required></label>
            <label>Specialist<select name="role">${roleOpts}</select></label>
            <label>Priority<select name="priority"><option value="medium">Medium</option><option value="high">High</option><option value="low">Low</option><option value="critical">Critical</option></select></label>
            <label>Deadline<input name="deadline" type="date"></label>
            <label>Depends on (comma-separated task IDs)<input name="dependsOn" type="text" placeholder="T-12, T-14"></label>
            <label>Expected output<input name="expectedOutput" type="text" maxlength="240" placeholder="e.g. Evidence-backed interview summary"></label>
            <label class="os-span">Acceptance criteria (one per line)<textarea name="acceptance" rows="2" placeholder="Deliverable recorded with evidence&#10;Independent reviewer accepts"></textarea></label>
            <label class="os-check os-span"><input type="checkbox" name="approvalRequired"> Owner approval required before execution</label>
            <div class="os-span"><button type="submit" class="os-btn primary">Create task</button></div>
          </form>
        </section>
      </div>
      ${q ? `<section class="os-card os-task-detail"><div class="os-card-head"><div><div class="os-card-kicker">${esc(q.id)} · ${esc(q.roleTitle)} · ${esc(q.dept)}</div><h3>${esc(q.title)}</h3></div><div>${badge(q.status)}<button type="button" class="os-btn small" data-os-action="close-task">Close</button></div></div>
        <p>${esc(q.objective)}</p>
        <div class="os-detail-grid"><div><span>Priority</span><b>${esc(q.priority)}</b></div><div><span>Stage</span><b>${esc(q.stageId || '—')}</b></div><div><span>Depends on</span><b>${q.dependsOn.length ? esc(q.dependsOn.join(', ')) : '—'}</b></div><div><span>Acceptance</span><b>${esc(q.acceptance.join(' · '))}</b></div><div><span>Expected output</span><b>${esc(q.expectedOutput || '—')}</b></div><div><span>Review</span><b>${q.review ? esc((q.review.reviewer || '') + ' · ' + (q.review.accepted ? 'accepted' : 'rejected')) : 'pending'}</b></div></div>
        ${q.blockers.length ? `<p class="os-risk-line"><b>Blockers:</b> ${esc(q.blockers.map((b) => b.note).join(' · '))}</p>` : ''}
        ${q.deliverables.length ? `<p class="os-subhead">Deliverables</p>${q.deliverables.map((d) => `<div class="os-mini-doc"><b>${esc(d.kind)} v${esc(String(d.version || 1))}</b><span>${esc(capText(d.summary, 400))}</span><i>${esc(d.source || '')} · ${esc(d.owner || '')}</i></div>`).join('')}` : ''}
        <div class="os-row-actions">
          ${['open', 'assigned', 'failed'].includes(q.status) ? `<button type="button" class="os-btn primary small" data-os-action="run-task" data-id="${esc(q.id)}" ${this.busy ? 'disabled' : ''}>Run task</button>` : ''}
          ${['failed', 'blocked', 'cancelled'].includes(q.status) ? `<button type="button" class="os-btn small" data-os-action="retry-task" data-id="${esc(q.id)}">Retry</button>` : ''}
          ${['open', 'assigned', 'blocked', 'working', 'failed'].includes(q.status) ? `<button type="button" class="os-btn small" data-os-action="cancel-task" data-id="${esc(q.id)}">Cancel</button>` : ''}
        </div></section>` : ''}
      <section class="os-card"><div class="os-card-head"><h3>All tasks</h3><span class="os-dim">${items.length} shown · newest first</span></div>
        <div class="os-table-wrap"><table class="os-table"><thead><tr><th>ID</th><th>Task</th><th>Owner</th><th>Status</th><th>Stage</th><th>Evidence</th><th></th></tr></thead><tbody>
        ${items.map((t) => `<tr class="${['completed', 'cancelled'].includes(t.status) ? 'dim' : ''}"><td>${esc(t.id)}</td><td><b>${esc(t.title)}</b>${t.approvalRequired ? ' <span class="os-tag warn">approval</span>' : ''}</td><td>${esc(t.roleTitle)}</td><td>${badge(t.status)}</td><td>${esc(t.stageId || '—')}</td><td>${t.evidenceCount}</td><td><button type="button" class="os-link" data-os-action="open-task" data-id="${esc(t.id)}">Open</button></td></tr>`).join('') || '<tr><td colspan="7" class="os-muted">No tasks yet. Create one or run a lifecycle stage.</td></tr>'}
        </tbody></table></div></section>`;
  }

  /* ===================== BUSINESS PLAN ===================== */
  _planHtml(snap) {
    const doc = this._openDoc ? this.os.documentById(this._openDoc) : this.os.latestDocument('business_plan');
    const planDocs = snap.documents.filter((d) => d.kind === 'business_plan');
    const otherDocs = snap.documents.filter((d) => d.kind !== 'business_plan');
    const counts = snap.evidence.byKind || {};
    return `
      <section class="os-card">
        <div class="os-card-head"><div><div class="os-card-kicker">BUSINESS PLAN STUDIO · 27 SECTIONS</div><h3>${doc ? esc(doc.title) + ' v' + esc(String(doc.version)) : 'No business plan yet'}</h3></div>
          <div class="os-row-actions"><button type="button" class="os-btn primary" data-os-action="build-plan" ${this.busy ? 'disabled' : ''}>${doc ? 'Rebuild plan' : 'Build business plan'}</button>${doc ? `<button type="button" class="os-btn" data-os-action="export-plan" data-id="${esc(doc.id)}">Download Markdown</button><button type="button" class="os-btn" data-os-action="download-doc" data-id="${esc(doc.id)}">Download JSON</button>` : ''}</div></div>
        <p class="os-muted">The plan is assembled from the company records (stage deliverables, deterministic finance model, evidence register, assumptions). Every number and market claim carries provenance; no claim is marked Verified without evidence.</p>
        <div class="os-evidence-strip">${Object.entries(counts).map(([k, v]) => `<span class="os-tag">${esc(k)} · ${v}</span>`).join('') || '<span class="os-tag">No evidence registered yet</span>'}</div>
      </section>
      ${doc ? `
        <div class="os-grid os-grid-2">
          <section class="os-card"><div class="os-card-kicker">SECTIONS</div><div class="os-plan-nav">${doc.sections.map((s, i) => `<div class="os-plan-row">${badge(s.status)}<b>${esc((i + 1) + '. ' + s.title)}</b><span class="os-dim">${esc(roleTitle(s.owner))}</span></div>`).join('')}</div></section>
          <section class="os-card os-doc-view"><div class="os-card-kicker">DOCUMENT</div>
            ${doc.sections.map((s, i) => `<article class="os-doc-section"><h4>${esc((i + 1) + '. ' + s.title)} ${badge(s.status)}</h4><pre>${esc(s.content)}</pre>${s.evidenceIds && s.evidenceIds.length ? `<span class="os-dim">Evidence: ${esc(s.evidenceIds.join(', '))}</span>` : ''}</article>`).join('')}
          </section>
        </div>` : ''}
      <div class="os-grid os-grid-2">
        <section class="os-card"><div class="os-card-head"><h3>Evidence register</h3><span class="os-dim">${snap.evidence.count} items · ${snap.assumptions.untested} untested assumptions</span></div>
          <div class="os-table-wrap"><table class="os-table"><thead><tr><th>Claim</th><th>Value</th><th>Kind</th><th>Source</th></tr></thead><tbody>${snap.evidence.items.slice().reverse().slice(0, 24).map((e) => `<tr><td>${esc(e.claim)}</td><td>${esc(e.value === null || e.value === undefined ? 'Unknown' : String(e.value) + (e.unit ? ' ' + e.unit : ''))}</td><td><span class="os-tag ${esc(String(e.kind).toLowerCase())}">${esc(e.kind)}</span>${e.verifiedBy === 'owner' ? ' <span class="os-tag">owner</span>' : ''}</td><td>${esc(capText(e.source || '', 46))}</td></tr>`).join('') || '<tr><td colspan="4" class="os-muted">No evidence yet.</td></tr>'}</tbody></table></div>
          ${snap.evidence.items.length ? `<details class="os-details os-verify"><summary>Verify evidence (owner)</summary>
            <form data-os-form="verify-evidence" class="os-form os-form-grid" autocomplete="off">
              <label class="os-span">Evidence<select name="id">${snap.evidence.items.slice().reverse().slice(0, 40).map((e) => `<option value="${esc(e.id)}">${esc(e.id)} · ${esc(capText(e.claim, 60))} (${esc(e.kind)})</option>`).join('')}</select></label>
              <label>New label<select name="kind">${['Verified', 'Sourced', 'Observed', 'Disputed', 'Unknown'].map((k) => `<option value="${k}">${k}</option>`).join('')}</select></label>
              <label>Source (required for Sourced)<input name="source" type="text" maxlength="200" placeholder="Official report, URL or person + date"></label>
              <label class="os-span">Note<input name="note" type="text" maxlength="220" placeholder="What did you check?"></label>
              <div class="os-span"><button type="submit" class="os-btn primary">Save verification</button><span class="os-dim">Owner verification is stored as a human assertion with an audit log entry; it never changes the underlying value.</span></div>
            </form></details>` : ''}
        </section>
        <section class="os-card"><div class="os-card-head"><h3>Assumptions</h3><span class="os-dim">${snap.assumptions.untested} untested · resolved items become Observed evidence</span></div>
          <ul class="os-list">${snap.assumptions.items.slice().reverse().slice(0, 18).map((a) => `<li><span class="os-tag">${esc(a.status)}</span> ${esc(a.statement)} <span class="os-dim">· ${esc(a.confidence)}${a.reviewedBy === 'owner' ? ' · owner reviewed' : ''}</span>${a.status !== 'validated' ? ` <button type="button" class="os-link" data-os-action="resolve-assumption" data-id="${esc(a.id)}" data-status="validated" ${this.busy ? 'disabled' : ''}>Validate</button>` : ''}${a.status !== 'invalidated' ? ` <button type="button" class="os-link" data-os-action="resolve-assumption" data-id="${esc(a.id)}" data-status="invalidated" ${this.busy ? 'disabled' : ''}>Invalidate</button>` : ''}</li>`).join('') || '<li class="os-muted">No assumptions registered.</li>'}</ul>
        </section>
      </div>
      <section class="os-card"><div class="os-card-head"><h3>Documents & deliverables</h3><span class="os-dim">${snap.documents.length} recent</span></div>
        <div class="os-doc-list">${otherDocs.map((d) => `<div class="os-doc-row"><div><b>${esc(d.title)}</b><span class="os-dim">${esc(d.kind)} · v${esc(String(d.version))} · ${esc(d.status)} · ${esc(d.source || '')} · ${esc(shortDate(d.updatedAt))}</span><p>${esc(capText(d.summary, 220))}</p></div><div class="os-row-actions"><button type="button" class="os-btn small" data-os-action="view-doc" data-id="${esc(d.id)}">Open</button><button type="button" class="os-btn small" data-os-action="download-doc" data-id="${esc(d.id)}">JSON</button></div></div>`).join('') || '<p class="os-muted">No documents yet. Run a lifecycle stage to produce the first deliverable.</p>'}</div>
        ${planDocs.length > 1 ? `<p class="os-dim">Plan versions: ${planDocs.map((d) => `<button type="button" class="os-link" data-os-action="view-doc" data-id="${esc(d.id)}">v${esc(String(d.version))}</button>`).join(' · ')}</p>` : ''}
      </section>
      ${doc && doc.kind !== 'business_plan' ? `<section class="os-card os-doc-view"><div class="os-card-head"><h3>${esc(doc.title)}</h3><button type="button" class="os-btn small" data-os-action="view-plan">Back to business plan</button></div>${doc.sections.map((s, i) => `<article class="os-doc-section"><h4>${esc(s.title)}</h4><pre>${esc(s.content)}</pre></article>`).join('')}</section>` : ''}`;
  }

  /* ===================== FINANCE ===================== */
  _financeHtml(snap) {
    const i = snap.finance.inputs; const s = snap.finance.summary; const cur = s.currency || 'USD';
    const sc = snap.finance.scenarios || {};
    const ledger = this.os.state.finance.ledger || [];
    const inputField = (name, label, step = '1', min = '0') => `<label>${esc(label)}<input name="${name}" type="number" step="${step}" min="${min}" value="${esc(String(i[name]))}"></label>`;
    return `
      <div class="os-grid os-grid-2">
        <section class="os-card"><div class="os-card-kicker">DETERMINISTIC FINANCE ENGINE</div><h3>Inputs & assumptions</h3>
          <form data-os-form="finance" class="os-form os-form-grid" autocomplete="off">
            ${inputField('price', 'Monthly price (' + cur + ')', '0.01')}${inputField('customers', 'Starting customers', '1')}${inputField('newCustomersPerMonth', 'New customers / month (M1)', '0.1')}${inputField('growthRatePct', 'Monthly growth in new customers (%)', '0.1', '-50')}${inputField('churnRatePct', 'Monthly churn (%)', '0.1')}${inputField('cogsPerCustomer', 'Variable cost / customer (' + cur + ')', '0.01')}${inputField('cacPerCustomer', 'CAC / customer (' + cur + ')', '1')}${inputField('fixedMonthly', 'Fixed monthly cost (' + cur + ')', '1')}${inputField('aiCostMonthly', 'AI & compute monthly (' + cur + ')', '1')}${inputField('cash', 'Starting cash (' + cur + ')', '1')}${inputField('headcount', 'Headcount', '1')}${inputField('months', 'Horizon (months)', '1', '6')}
            <div class="os-span"><button type="submit" class="os-btn primary">Save & recompute</button> <span class="os-dim">All outputs are calculated locally from these inputs; they are forecasts, not actuals.</span></div>
          </form></section>
        <section class="os-card"><div class="os-card-kicker">BASE CASE · CALCULATED</div><h3>${formatMoney(s.mrrEnd, cur)} MRR at M${esc(String(i.months))}</h3>
          <div class="os-fin-grid">${[['ARR horizon', formatMoney(s.arrEnd, cur)], ['Runway', s.runwayMonths === null ? s.runwayStatus : formatNumber(s.runwayMonths, 1) + ' mo'], ['Break-even', s.breakEvenUnits === null ? 'n/a' : formatNumber(s.breakEvenUnits, 0) + ' customers'], ['Gross margin', s.grossMarginPct === null ? 'n/a' : s.grossMarginPct + '%'], ['CAC payback', s.paybackMonths === null ? 'n/a' : s.paybackMonths + ' mo'], ['LTV / CAC', s.ltvCacRatio === null ? 'n/a' : s.ltvCacRatio], ['Ending cash', formatMoney(s.endingCash, cur)], ['Break-even month', s.breakEvenMonth === null ? 'beyond horizon' : 'M' + s.breakEvenMonth]].map(([l, v]) => `<div><span>${esc(l)}</span><b>${esc(String(v))}</b></div>`).join('')}</div>
          ${snap.finance.warnings.length ? `<p class="os-risk-line"><b>Model warnings:</b> ${esc(snap.finance.warnings.join(' · '))}</p>` : ''}
          <p class="os-dim">Provenance: ${esc(snap.finance.provenance && snap.finance.provenance.method || 'deterministic')} · inputs are assumptions; AI cannot change these calculations.</p>
        </section>
      </div>
      <section class="os-card"><div class="os-card-head"><h3>Scenarios</h3><span class="os-dim">same engine, adjusted assumptions</span></div>
        <div class="os-scenarios">${Object.entries(sc).map(([k, v]) => `<div class="os-scenario ${k}"><div class="os-card-kicker">${esc(k.toUpperCase())}</div><b>${formatMoney(v.arrEnd, cur)} ARR</b><span>Runway: ${v.runwayMonths === null ? v.runwayStatus : formatNumber(v.runwayMonths, 1) + ' months'}</span><span>Break-even: ${v.breakEvenUnits === null ? 'n/a' : formatNumber(v.breakEvenUnits, 0) + ' customers'}</span><span>Ending cash: ${formatMoney(v.endingCash, cur)}</span><span class="os-dim">price ${esc(String(v.currency ? '' : ''))}${formatMoney(v.mrrEnd, cur)} MRR · margin ${v.grossMarginPct === null ? 'n/a' : v.grossMarginPct + '%'}</span></div>`).join('')}</div>
      </section>
      <section class="os-card"><div class="os-card-head"><h3>Monthly projection</h3><span class="os-dim">${cur} · deterministic</span></div>
        <div class="os-table-wrap"><table class="os-table os-table-num"><thead><tr><th>Month</th><th>Customers</th><th>Revenue</th><th>Gross profit</th><th>Opex</th><th>Net cash flow</th><th>Cash end</th></tr></thead><tbody>
        ${(this.os.financeModel().months || []).filter((m) => m.month <= 12 || m.month % 3 === 0).map((m) => `<tr><td>${esc(m.label)}</td><td>${formatNumber(m.customers, 1)}</td><td>${formatMoney(m.revenue, cur)}</td><td>${formatMoney(m.grossProfit, cur)}</td><td>${formatMoney(m.opex, cur)}</td><td>${formatMoney(m.netCashFlow, cur)}</td><td>${formatMoney(m.cashEnd, cur)}</td></tr>`).join('')}
        </tbody></table></div>
      </section>
      <div class="os-grid os-grid-2">
        <section class="os-card"><div class="os-card-kicker">LEDGER</div><h3>Recorded transactions & budgets</h3>
          <form data-os-form="ledger" class="os-form os-form-inline" autocomplete="off">
            <label>Type<select name="type"><option value="expense">Expense</option><option value="revenue">Revenue</option><option value="budget">Budget</option></select></label>
            <label>Label<input name="label" type="text" maxlength="120" placeholder="e.g. Cloud invoice"></label>
            <label>Amount<input name="amount" type="number" step="0.01" min="0"></label>
            <button type="submit" class="os-btn">Add entry</button>
          </form>
          <div class="os-table-wrap"><table class="os-table"><thead><tr><th>ID</th><th>Type</th><th>Label</th><th>Amount</th><th>Status</th><th>Date</th></tr></thead><tbody>${ledger.slice(-12).reverse().map((e) => `<tr><td>${esc(e.id)}</td><td>${esc(e.type)}</td><td>${esc(e.label)}</td><td>${formatMoney(e.amount, e.currency || cur)}</td><td>${esc(e.status)}</td><td>${esc(shortDate(e.at))}</td></tr>`).join('') || '<tr><td colspan="6" class="os-muted">No ledger entries yet. Actuals and budgets you record stay separate from forecasts.</td></tr>'}</tbody></table></div>
          <p class="os-dim">Ledger totals: income ${formatMoney(snap.finance.ledgerTotals.income, cur)} · expense ${formatMoney(snap.finance.ledgerTotals.expense, cur)} · budget ${formatMoney(snap.finance.ledgerTotals.budget, cur)}</p>
        </section>
        <section class="os-card"><div class="os-card-kicker">APPROVAL-GATED SPEND</div><h3>Propose a financial action</h3>
          <p class="os-muted">The CFO can propose, but no payment, transfer or financial commitment happens without your approval. Approving records the commitment in the ledger; it does not move money.</p>
          <form data-os-form="spend" class="os-form" autocomplete="off">
            <label>Label<input name="label" type="text" maxlength="140" placeholder="e.g. 3-month research data subscription"></label>
            <label>Amount (${esc(cur)})<input name="amount" type="number" step="0.01" min="0"></label>
            <label>Rationale<input name="rationale" type="text" maxlength="300" placeholder="Why is this needed now?"></label>
            <button type="submit" class="os-btn primary">Request owner approval</button>
          </form>
        </section>
      </div>`;
  }

  /* ===================== MEMORY ===================== */
  _memoryHtml(snap) {
    const graph = this.os.memoryGraph();
    const results = this._memoryQuery ? this.os.searchMemory(this._memoryQuery, null, 10) : [];
    const facts = snap.memory.recent || [];
    return `
      <div class="os-grid os-grid-2">
        <section class="os-card"><div class="os-card-kicker">ORGANISATIONAL MEMORY</div><h3>Remember what matters</h3>
          <form data-os-form="memory-search" class="os-form os-form-inline" autocomplete="off">
            <label>Search memory<input name="q" type="text" maxlength="200" value="${esc(this._memoryQuery)}" placeholder="e.g. pricing, customer segment, runway"></label>
            <button type="submit" class="os-btn">Search</button>
          </form>
          ${results.length ? `<div class="os-memory-results">${results.map((r) => `<div class="os-memory-row"><span class="os-tag">${esc(r.kind)}</span><span>${esc(r.text)}</span></div>`).join('')}</div>` : (this._memoryQuery ? '<p class="os-muted">No matching memory.</p>' : '')}
          <form data-os-form="remember" class="os-form" autocomplete="off">
            <label>Add a company fact (owner-observed)</label>
            <div class="os-form-inline"><input name="text" type="text" maxlength="500" placeholder="e.g. Two design partners confirmed pilot interest on 2027-01-12"><button type="submit" class="os-btn">Remember</button></div>
          </form>
          <p class="os-dim">Company memory holds ${snap.memory.facts} facts and ${snap.memory.links} links. Role-scoped access: employees read only the shared sections and their own private memory; role-scoped search filters out unrelated scopes. Facts are labelled; only Observed/Verified entries should be treated as truth.</p>
        </section>
        <section class="os-card"><div class="os-card-kicker">KNOWLEDGE GRAPH</div><h3>${graph.counts.nodes} nodes · ${graph.counts.edges} edges</h3>
          <div class="os-evidence-strip">${Object.entries(graph.nodes.reduce((m, n) => { m[n.type] = (m[n.type] || 0) + 1; return m; }, {})).map(([k, v]) => `<span class="os-tag">${esc(k)} · ${v}</span>`).join('')}</div>
          <div class="os-graph-list">${graph.edges.slice(-14).reverse().map((e) => `<div class="os-memory-row"><span class="os-tag">${esc(e.kind)}</span><span>${esc(e.from)} → ${esc(e.to)}</span></div>`).join('')}</div>
          <h4 class="os-subhead">Recent facts</h4>
          <ul class="os-list">${facts.slice(0, 10).map((f) => `<li><span class="os-tag">${esc(f.type || 'fact')}</span> ${esc(f.text)} <span class="os-dim">· ${esc(f.source || '')} · ${esc(shortDate(f.at))}</span></li>`).join('') || '<li class="os-muted">No facts remembered yet.</li>'}</ul>
        </section>
      </div>
      <div class="os-grid os-grid-2">
        <section class="os-card"><div class="os-card-head"><h3>Decisions</h3><span class="os-dim">${snap.decisions.length} recent</span></div>
          ${snap.decisions.map((d) => `<div class="os-decision"><header><b>${esc(d.id)} · ${esc(d.title)}</b>${badge(d.status === 'approved' ? 'ok' : d.status === 'rejected' ? 'bad' : 'pending', d.status)}</header><p>${esc(capText(d.rationale, 260))}</p><span class="os-dim">${esc(d.owner || '')} · ${esc(d.source || '')} · ${esc(shortDate(d.at))}</span></div>`).join('') || '<p class="os-muted">No decisions recorded yet.</p>'}
        </section>
        <section class="os-card"><div class="os-card-head"><h3>Shared knowledge</h3><span class="os-dim">${(this.os.org && this.os.org.tasks && this.os.org.tasks.knowledge.items.length) || 0} findings</span></div>
          <ul class="os-list">${(((this.os.org && this.os.org.tasks && this.os.org.tasks.knowledge.items) || []).slice(-10).reverse()).map((k) => `<li><b>${esc(k.id)} · ${esc(k.title)}</b> — ${esc(capText(k.summary, 200))}</li>`).join('') || '<li class="os-muted">No shared findings published yet.</li>'}</ul>
        </section>
      </div>`;
  }

  /* ===================== MEETINGS ===================== */
  _meetingsHtml(snap) {
    const ms = snap.meetings || [];
    const sel = this._openMeeting ? ms.find((m) => m.id === this._openMeeting) || ms[0] : ms[0];
    const roleChecks = ['ceo', 'coo', 'cso', 'finance-lead', 'product-manager', 'software-engineer', 'marketing-lead', 'legal-researcher', 'customer-success-lead', 'hr-director'].filter((r) => ROLE_MAP[r]);
    return `
      <div class="os-grid os-grid-2">
        <section class="os-card"><div class="os-card-kicker">MEETING ROOMS</div><h3>Schedule a company meeting</h3>
          <p class="os-muted">Meetings run inside the OS: participants contribute grounded specialist input, decisions and action items are recorded, and action items become shared tasks. Live employees show the InMeeting state in the room; no 3D movement is required for the company to work.</p>
          <form data-os-form="meeting" class="os-form" autocomplete="off">
            <label>Type<select name="type">${MEETING_TYPES.map((t) => `<option value="${esc(t.id)}">${esc(t.title)} — ${esc(t.purpose)}</option>`).join('')}</select></label>
            <label>Topic<input name="topic" type="text" maxlength="180" placeholder="e.g. Review pilot pricing and support readiness" required></label>
            <label>Participants</label>
            <div class="os-checks">${roleChecks.map((r) => `<label class="os-check"><input type="checkbox" name="participants" value="${esc(r)}"> ${esc(roleTitle(r))}</label>`).join('')}</div>
            <label>Agenda (one item per line, optional)<textarea name="agenda" rows="2" maxlength="500"></textarea></label>
            <div class="os-actions"><button type="submit" class="os-btn primary">Schedule meeting</button><span class="os-dim">${snap.ai.connected ? 'Petros AI connected' : 'Local deterministic facilitator'}</span></div>
          </form>
        </section>
        <section class="os-card"><div class="os-card-kicker">MEETING HISTORY</div><h3>${ms.length} meeting(s)</h3>
          <div class="os-doc-list">${ms.map((m) => `<div class="os-doc-row"><div><b>${esc(m.title)}</b><span class="os-dim">${esc(m.status)} · ${esc(m.participants.map(roleTitle).join(', '))}${m.inRoom ? ' · live in room' : ''} · ${esc(shortDate(m.createdAt))}</span><p>${esc(capText(m.purpose || '', 140))}</p></div><div class="os-row-actions">${m.status === 'scheduled' ? `<button type="button" class="os-btn small primary" data-os-action="run-meeting" data-id="${esc(m.id)}" ${this.busy ? 'disabled' : ''}>Run</button>` : ''}<button type="button" class="os-btn small" data-os-action="view-meeting" data-id="${esc(m.id)}">Open</button></div></div>`).join('') || '<p class="os-muted">No meetings scheduled yet.</p>'}</div>
        </section>
      </div>
      ${sel ? `<section class="os-card"><div class="os-card-head"><div><div class="os-card-kicker">${esc(sel.id)} · ${esc(sel.typeTitle)} · ${esc(sel.status)}</div><h3>${esc(sel.title)}</h3></div>${badge(sel.status)}</div>
        <div class="os-detail-grid"><div><span>Participants</span><b>${esc(sel.participants.map(roleTitle).join(', '))}</b></div><div><span>Source</span><b>${esc(sel.source || 'not run')}${sel.model ? ' · ' + esc(sel.model) : ''}</b></div><div><span>In room</span><b>${sel.inRoom ? 'yes — live employees shown in meeting state' : 'virtual room'}</b></div><div><span>Action tasks</span><b>${(sel.taskIds || []).join(', ') || '—'}</b></div></div>
        ${sel.minutes && sel.minutes.length ? `<p class="os-subhead">Minutes</p>${sel.minutes.map((l) => `<div class="os-minutes-row"><b>${esc(roleTitle(l.role))}</b><span>${esc(l.text)}</span></div>`).join('')}` : ''}
        ${sel.verdict ? `<p class="os-subhead">Board verdict: <span class="os-badge ${sel.verdict === 'approved' ? 'ok' : sel.verdict === 'rejected' ? 'bad' : 'warn'}">${esc(sel.verdict)}</span></p>` : ''}
        ${sel.votes && sel.votes.length ? `<div class="os-votes">${sel.votes.map((v) => `<article class="os-vote ${esc(v.vote)}"><header><b>${esc(roleTitle(v.role))}</b><span class="os-badge ${v.vote === 'approve' ? 'ok' : v.vote === 'reject' ? 'bad' : 'warn'}">${esc(v.vote)}</span></header><p>${esc(v.rationale)}</p>${v.conditions && v.conditions.length ? `<ul class="os-list">${v.conditions.map((c) => `<li>☐ ${esc(c)}</li>`).join('')}</ul>` : ''}</article>`).join('')}</div>` : ''}
        ${sel.decisions && sel.decisions.length ? `<p class="os-subhead">Decisions (proposed)</p><ul class="os-list">${sel.decisions.map((d) => `<li><b>${esc(d.title)}</b> — ${esc(d.rationale)}</li>`).join('')}</ul>` : ''}
        ${sel.actionItems && sel.actionItems.length ? `<p class="os-subhead">Action items</p><ul class="os-list">${sel.actionItems.map((a) => `<li><b>${esc(roleTitle(a.owner))}</b>: ${esc(a.title)} → ${esc(a.expectedOutput || '')}</li>`).join('')}</ul>` : ''}
      </section>` : ''}`;
  }

  /* ===================== APPROVALS ===================== */
  _approvalsHtml(snap) {
    const pending = snap.approvals.pending;
    const recent = snap.approvals.recent;
    return `
      <section class="os-card"><div class="os-card-kicker">HUMAN APPROVAL & GOVERNANCE</div><h3>Nothing sensitive happens without you</h3>
        <p class="os-muted">Stages with an owner gate, tasks that need approval, Thinking Room decisions and any financial action wait here. Approving reveals what will happen, why, who owns it, cost and reversibility. No payment, contract, publication or external message is sent automatically.</p>
        <div class="os-row-actions"><button type="button" class="os-btn ${snap.emergencyStop ? 'ok' : ''}" data-os-action="stop">${snap.emergencyStop ? 'Release emergency stop' : 'Engage emergency stop'}</button><span class="os-dim">${snap.emergencyStop ? 'New stages and tasks are paused.' : 'Emergency stop pauses new stages and tasks immediately.'}</span></div>
      </section>
      <section class="os-card"><div class="os-card-head"><h3>Pending decisions</h3><span class="os-dim">${pending.length} waiting</span></div>
        ${pending.length ? pending.map((a) => `<article class="os-approval"><header><div><span class="os-tag">${esc(a.type)}</span><b>${esc(a.title)}</b></div><span class="os-badge ${a.risk === 'high' ? 'bad' : a.risk === 'medium' ? 'warn' : 'ok'}">${esc(a.risk)} risk</span></header>
          <p>${esc(a.summary)}</p>
          <div class="os-approval-meta"><span>Requested by <b>${esc(roleTitle(a.requestedBy))}</b></span><span>Cost <b>${a.costUsd ? formatMoney(a.costUsd, snap.company.currency || 'USD') : 'none'}</b></span><span>Reversible <b>${a.reversible ? 'yes' : 'no'}</b></span><span>Requested <b>${esc(shortTime(a.createdAt))}</b></span></div>
          <div class="os-row-actions"><button type="button" class="os-btn ok" data-os-action="approve" data-id="${esc(a.id)}" ${this.busy ? 'disabled' : ''}>Approve</button><button type="button" class="os-btn" data-os-action="reject" data-id="${esc(a.id)}" ${this.busy ? 'disabled' : ''}>Reject</button></div>
        </article>`).join('') : '<p class="os-muted">No pending approvals. Run a gated stage or request a financial action to see a gate here.</p>'}
      </section>
      <section class="os-card"><div class="os-card-head"><h3>Decision history</h3><span class="os-dim">${recent.length} recent</span></div>
        <div class="os-table-wrap"><table class="os-table"><thead><tr><th>ID</th><th>Type</th><th>Title</th><th>Result</th><th>By</th><th>When</th></tr></thead><tbody>${recent.map((a) => `<tr><td>${esc(a.id)}</td><td>${esc(a.type)}</td><td>${esc(a.title)}</td><td>${badge(a.status === 'approved' ? 'ok' : 'bad', a.status)}</td><td>${esc(a.decidedBy || '')}</td><td>${esc(shortDate(a.decidedAt))}</td></tr>`).join('') || '<tr><td colspan="6" class="os-muted">No decided approvals yet.</td></tr>'}</tbody></table></div>
      </section>`;
  }

  /* ===================== ANALYTICS ===================== */
  _lineChart(series, labels) {
    const W = 560, H = 150, padX = 10, padY = 14;
    const all = series.reduce((acc, s) => acc.concat(s.values || []), []);
    const max = Math.max(1, ...all);
    const min = Math.min(0, ...all);
    const n = Math.max(1, (series[0] && series[0].values ? series[0].values.length : 1) - 1);
    const r1 = (v) => Math.round(v * 10) / 10;
    const x = (i) => padX + (i / n) * (W - padX * 2);
    const y = (v) => H - padY - ((v - min) / Math.max(1e-9, max - min)) * (H - padY * 2);
    const paths = series.map((s, si) => {
      const d = (s.values || []).map((v, i) => (i ? 'L' : 'M') + r1(x(i)) + ' ' + r1(y(v))).join(' ');
      return `<path class="os-chart-line ${si === 0 ? 'is-primary' : 'is-secondary'}" d="${d}" fill="none" stroke-width="2" />`;
    }).join('');
    const grid = [0.25, 0.5, 0.75].map((t) => `<line class="os-chart-grid" x1="${padX}" x2="${W - padX}" y1="${r1(padY + t * (H - padY * 2))}" y2="${r1(padY + t * (H - padY * 2))}" />`).join('');
    const legend = series.map((s, si) => `<span class="os-chart-key ${si === 0 ? 'is-primary' : 'is-secondary'}"><i></i>${esc(s.label)}</span>`).join('');
    const ls = labels || [];
    return `<div class="os-chart-wrap"><svg class="os-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(series.map((s) => s.label).join(' and ') + ' over ' + ls.length + ' months')}">${grid}${paths}</svg><div class="os-chart-axis"><span>${esc(ls[0] || '')}</span><span>${esc(ls[ls.length - 1] || '')}</span></div><div class="os-chart-legend">${legend}</div></div>`;
  }

  _analyticsHtml() {
    let a;
    try { a = this.os.analytics(); } catch (e) { return `<section class="os-card"><h3>Analytics unavailable</h3><p>${esc(String(e && e.message ? e.message : e))}</p></section>`; }
    const months = a.finance.months || [];
    const labels = months.map((m) => m.label);
    const chart = this._lineChart([
      { label: 'Cash balance', values: months.map((m) => m.cashEnd) },
      { label: 'Revenue', values: months.map((m) => m.revenue) }
    ], labels);
    const evTotal = Object.values(a.execution.evidenceByKind || {}).reduce((s, v) => s + v, 0) || 1;
    const kpiClass = (s) => (s === 'on-track' || s === 'achieved' || s === 'healthy' ? 'ok' : (s === 'at-risk' ? 'bad' : (s === 'watch' ? 'warn' : 'dim')));
    const fmtVal = (k) => (k.value === null || k.value === undefined ? 'Unknown' : (k.unit === 'USD' ? formatMoney(k.value, 'USD') : formatNumber(k.value, 1) + (k.unit ? ' ' + k.unit : '')));
    return `
      <div class="os-grid os-grid-2">
        <section class="os-card">
          <div class="os-card-kicker">COMPANY ANALYTICS · DETERMINISTIC + RECORDED DATA</div>
          <h3>Financial trajectory</h3>
          ${chart}
          <p class="os-dim">Forecast horizon ${months.length} months · currency ${esc(a.finance.currency)}. Calculated from the editable finance inputs (assumptions), not actuals.</p>
        </section>
        <section class="os-card">
          <div class="os-card-kicker">KPI REGISTER</div>
          <h3>Performance signals with provenance</h3>
          <div class="os-kpi-table">
            ${a.kpis.map((k) => `<div class="os-kpi-row"><div><b>${esc(k.label)}</b><span class="os-dim">${esc(k.formula)}</span></div><div class="os-kpi-val"><strong>${esc(fmtVal(k))}</strong>${k.target !== null && k.target !== undefined ? `<span class="os-dim">target ${esc(String(k.target))} ${esc(k.unit)}</span>` : ''}</div><div class="os-kpi-tags"><span class="os-badge ${kpiClass(k.status)}">${esc(k.status)}</span><span class="os-tag ${esc(String(k.kind).toLowerCase())}">${esc(k.kind)}</span></div></div>`).join('')}
          </div>
        </section>
      </div>
      <div class="os-grid os-grid-2">
        <section class="os-card">
          <div class="os-card-kicker">EXECUTION ANALYTICS</div>
          <h3>${a.execution.stagesDone}/${a.execution.stagesTotal} stages · ${a.execution.tasks.completed || 0}/${a.execution.tasks.total || 0} tasks completed</h3>
          <div class="os-fin-grid">${[['Stages available', a.execution.stagesAvailable], ['Awaiting approval', a.execution.stagesAwaitingApproval], ['Active tasks', (a.execution.tasks.open || 0) + (a.execution.tasks.assigned || 0) + (a.execution.tasks.working || 0)], ['Blocked / waiting', (a.execution.tasks.blocked || 0) + (a.execution.tasks.waitingApproval || 0)], ['Documents', a.execution.documents], ['Roles', a.execution.workforce.roles + ' (' + a.execution.workforce.custom + ' recruited)']].map(([l, v]) => `<div><span>${esc(l)}</span><b>${esc(String(v))}</b></div>`).join('')}</div>
          ${a.execution.byDept.length ? `<div class="os-table-wrap"><table class="os-table"><thead><tr><th>Department</th><th>Tasks</th><th>Completed</th><th>Active</th><th>Rate</th></tr></thead><tbody>${a.execution.byDept.map((d) => `<tr><td>${esc(d.name)}</td><td>${d.total}</td><td>${d.completed}</td><td>${d.active}</td><td>${d.total ? Math.round(d.completed / d.total * 100) : 0}%</td></tr>`).join('')}</tbody></table></div>` : '<p class="os-muted">No tasks recorded yet. Run a lifecycle stage to generate execution data.</p>'}
        </section>
        <section class="os-card">
          <div class="os-card-kicker">EVIDENCE & AI USAGE</div>
          <h3>How much is verified?</h3>
          <div class="os-evidence-bars">${Object.entries(a.execution.evidenceByKind || {}).map(([k, v]) => `<div class="os-evidence-bar"><span class="os-tag ${esc(k.toLowerCase())}">${esc(k)}</span><div class="os-bar"><i style="width:${Math.max(4, Math.round(v / evTotal * 100))}%"></i></div><b>${v}</b></div>`).join('') || '<p class="os-muted">No evidence registered yet.</p>'}</div>
          <p class="os-dim">Untested assumptions: ${a.execution.assumptions.untested} of ${a.execution.assumptions.total} · validated ${a.execution.assumptions.validated} · invalidated ${a.execution.assumptions.invalidated} · testing ${a.execution.assumptions.testing}. Ledger actuals: income ${formatMoney(a.ledgerTotals.income, a.finance.currency)} · expense ${formatMoney(a.ledgerTotals.expense, a.finance.currency)}.</p>
          <div class="os-fin-grid">${[['Petros AI', a.ai.connected ? 'connected' : 'local fallback'], ['Model', a.ai.model || 'petros-auto'], ['Calls', a.ai.calls], ['Failures', a.ai.failures], ['Tokens', formatNumber(a.ai.tokens || 0, 0)], ['AI cost', formatMoney(a.ai.costUsd || 0, 'USD')]].map(([l, v]) => `<div><span>${esc(l)}</span><b>${esc(String(v))}</b></div>`).join('')}</div>
        </section>
      </div>
      ${(() => {
        const goals = this.os.goals();
        const achieved = goals.filter((g) => g.status === 'achieved').length;
        return `<section class="os-card">
          <div class="os-card-head"><div><div class="os-card-kicker">GOALS & OKRs</div><h3>${goals.length} goal(s) · ${achieved} achieved</h3></div><div class="os-row-actions"><button type="button" class="os-btn" data-os-action="export-company-report">Download operating report (Markdown)</button></div></div>
          <p class="os-muted">Tracked goals compute their current value from the OS records (Observed/Calculated); manual goals are owner-entered. No AI estimate is used as a goal value.</p>
          <div class="os-goal-list">${goals.map((g) => `<details class="os-goal-item">
            <summary>
              <div class="os-goal-main"><b>${esc(g.title)}</b><span class="os-dim">${g.positive ? 'cash-flow positive' : (g.current === null ? 'Unknown' : formatNumber(g.current, 1)) + ' / ' + formatNumber(g.target, 1)} · ${esc(g.kind)} · ${esc(g.source)}</span></div>
              <div class="os-bar"><i style="width:${g.pct}%"></i></div>
              <span class="os-goal-pct">${g.pct}%</span>
              <span class="os-badge ${g.status === 'achieved' ? 'ok' : g.status === 'on-track' ? 'info' : g.status === 'paused' ? 'dim' : 'warn'}">${esc(g.status)}</span>
            </summary>
            <form data-os-form="goal-edit" class="os-form os-form-grid" autocomplete="off">
              <input type="hidden" name="id" value="${esc(g.id)}">
              <label class="os-span">Title<input name="title" type="text" maxlength="160" value="${esc(g.title)}"></label>
              <label>Metric<select name="metric">${GOAL_METRICS.map((m) => `<option value="${esc(m)}" ${g.metric === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></label>
              <label>Target<input name="target" type="number" step="0.1" min="0" value="${esc(String(g.target))}"></label>
              <label>Current (manual goals)<input name="current" type="number" step="0.1" min="0" value="${g.metric === 'manual' ? esc(String(g.current === null ? 0 : g.current)) : ''}" placeholder="${g.auto ? 'auto-calculated' : ''}"></label>
              <div class="os-span"><button type="submit" class="os-btn small primary">Save goal</button><span class="os-dim">${esc(g.id)} · owner ${esc(roleTitle(g.owner))} · ${esc(g.period || 'quarter')}</span></div>
            </form>
          </details>`).join('') || '<p class="os-muted">No goals set yet.</p>'}</div>
          <details class="os-details"><summary>Add a goal</summary>
            <form data-os-form="goal-add" class="os-form os-form-grid" autocomplete="off">
              <label class="os-span">Title<input name="title" type="text" maxlength="160" placeholder="e.g. Sign five paid pilot clinics" required></label>
              <label>Metric<select name="metric">${GOAL_METRICS.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join('')}</select></label>
              <label>Target<input name="target" type="number" step="0.1" min="0" placeholder="5"></label>
              <label>Current (manual)<input name="current" type="number" step="0.1" min="0" placeholder="0"></label>
              <label>Owner<select name="owner">${['ceo', 'coo', 'cso', 'finance-lead', 'marketing-lead', 'customer-success-lead', 'project-manager'].filter((r) => ROLE_MAP[r]).map((r) => `<option value="${esc(r)}">${esc(roleTitle(r))}</option>`).join('')}</select></label>
              <label>Period<select name="period">${['month', 'quarter', 'year'].map((p) => `<option value="${p}" ${p === 'quarter' ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
              <div class="os-span"><button type="submit" class="os-btn primary">Add goal</button></div>
            </form>
          </details>
        </section>`;
      })()}`;
  }

  /* ===================== INVESTOR CENTRE ===================== */
  _investorHtml() {
    let r;
    try { r = this.os.investorReport(); } catch (e) { return `<section class="os-card"><h3>Investor Centre unavailable</h3><p>${esc(String(e && e.message ? e.message : e))}</p></section>`; }
    const cur = r.fundingAsk.currency;
    const upd = r.latestUpdateId ? this.os.documentById(r.latestUpdateId) : null;
    const stClass = (s) => (s === 'ready' ? 'ok' : s === 'stale' ? 'warn' : 'bad');
    const readyCount = r.dataRoom.filter((d) => d.status === 'ready').length;
    return `
      <div class="os-grid os-grid-2">
        <section class="os-card">
          <div class="os-card-kicker">INVESTOR CENTRE · DATA ROOM</div>
          <h3>${esc(String(r.completenessPct))}% complete</h3>
          <div class="os-progress"><div class="os-progress-bar"><i style="width:${Math.round(r.completenessPct)}%"></i></div><span>${readyCount}/${r.dataRoom.length} documents ready</span></div>
          <p class="os-muted">Every item points to an existing document with its version and evidence count. Missing items name the lifecycle stage that produces them.</p>
          <div class="os-table-wrap"><table class="os-table"><thead><tr><th>Item</th><th>Status</th><th>Document</th><th>Evidence</th></tr></thead><tbody>
            ${r.dataRoom.map((d) => `<tr><td><b>${esc(d.title)}</b></td><td><span class="os-badge ${stClass(d.status)}">${esc(d.status)}</span></td><td>${d.docId ? `<button type="button" class="os-link" data-os-action="view-doc" data-id="${esc(d.docId)}">${esc(d.docId)} v${esc(String(d.version))}</button>` : `<span class="os-dim">${esc(d.stageId || d.kind)}</span>`}</td><td>${d.evidenceCount}</td></tr>`).join('')}
          </tbody></table></div>
        </section>
        <section class="os-card">
          <div class="os-card-kicker">FUNDING ASK · CALCULATED</div>
          <h3>${r.fundingAsk.amount > 0 ? formatMoney(r.fundingAsk.amount, cur) : 'No raise modelled'}</h3>
          <div class="os-fin-grid">${[['Target runway', r.fundingAsk.targetRunwayMonths + ' months'], ['Current runway', r.fundingAsk.currentRunwayMonths === null ? r.fundingAsk.runwayStatus : formatNumber(r.fundingAsk.currentRunwayMonths, 1) + ' months'], ['Net monthly burn', formatMoney(r.fundingAsk.monthlyNetBurn, cur)], ['Gap', r.fundingAsk.gapMonths + ' months']].map(([l, v]) => `<div><span>${esc(l)}</span><b>${esc(String(v))}</b></div>`).join('')}</div>
          <p class="os-muted">${esc(r.fundingAsk.note)}</p>
          <p class="os-subhead">Use of funds</p>
          ${r.fundingAsk.useOfFunds.map((u) => `<div class="os-evidence-bar"><span>${esc(u.label)} · ${u.pct}%</span><div class="os-bar"><i style="width:${u.pct}%"></i></div><b>${formatMoney(u.amount, cur)}</b></div>`).join('')}
          <p class="os-dim">Derived from the deterministic finance model (Calculated, inputs assumed). Any raise, term sheet or spend requires owner approval.</p>
        </section>
      </div>
      <div class="os-grid os-grid-2">
        <section class="os-card">
          <div class="os-card-kicker">INVESTOR UPDATE</div>
          <h3>${upd ? esc(upd.title) + ' v' + esc(String(upd.version)) : 'No investor update generated yet'}</h3>
          <p class="os-muted">Builds a grounded update from verified metrics: lifecycle progress, KPI register with provenance, deterministic finance, ledger actuals, risks, open assumptions and asks. AI never writes the numbers.</p>
          <div class="os-actions"><button type="button" class="os-btn primary" data-os-action="investor-update" ${this.busy ? 'disabled' : ''}>${upd ? 'Rebuild investor update' : 'Build investor update'}</button>${upd ? `<button type="button" class="os-btn" data-os-action="export-investor-update" data-id="${esc(upd.id)}">Download Markdown</button><button type="button" class="os-btn" data-os-action="view-doc" data-id="${esc(upd.id)}">Open</button>` : ''}</div>
          ${upd ? `<p class="os-dim">${esc(upd.id)} · v${esc(String(upd.version))} · ${esc(upd.status)} · ${esc(shortDate(upd.updatedAt))}</p><p>${esc(capText(upd.summary, 300))}</p>` : ''}
        </section>
        <section class="os-card">
          <div class="os-card-kicker">KPI SNAPSHOT</div>
          <h3>Metrics shared with investors</h3>
          <div class="os-kpi-table">${r.kpis.map((k) => `<div class="os-kpi-row"><div><b>${esc(k.label)}</b><span class="os-dim">${esc(k.kind)}</span></div><div class="os-kpi-val"><strong>${esc(k.value === null || k.value === undefined ? 'Unknown' : (k.unit === 'USD' ? formatMoney(k.value, 'USD') : formatNumber(k.value, 1) + (k.unit ? ' ' + k.unit : '')))}</strong></div></div>`).join('')}</div>
          <p class="os-dim">${r.untestedAssumptions} untested assumption(s) remain · ${r.risks.length} open risk flag(s).</p>
        </section>
      </div>
      <section class="os-card">
        <div class="os-card-head"><h3>Investor FAQ</h3><span class="os-dim">generated from company records · no invented claims</span></div>
        <div class="os-faq">${r.faq.map((q) => `<details class="os-faq-item"><summary>${esc(q.question)}</summary><p>${esc(q.answer)}</p></details>`).join('')}</div>
      </section>`;
  }

  /* ===================== WORKFORCE ===================== */
  _workforceHtml(snap) {
    const wf = this.os.workforce();
    const departments = this.os.departments();
    const customRoles = this.os.customRoles();
    return `
      <section class="os-card"><div class="os-card-kicker">COMPANY ORGANIZATION</div><h3>${departments.length} departments · ${wf.roleCount} specialist roles · ${wf.staffCount} live 3D employees</h3>
        <p class="os-muted">Every role has a personality, expertise, duties, access level, manager, peers, tools, memory scope, daily focus, KPIs and outputs. Live 3D employees (${wf.staff.map((s) => s.name.split(' ')[0]).join(', ')}) represent the roles visually; virtual specialists are callable without adding more 3D characters, keeping runtime cost low.</p>
        <div class="os-staff-strip">${wf.staff.map((s) => `<div class="os-staff ${s.state !== 'Idle' ? 'busy' : ''}"><span class="os-staff-dot"></span><b>${esc(s.name)}</b><i>${esc(s.state)}</i><em>${esc(capText(s.stateLabel || s.title, 44))}</em></div>`).join('')}</div>
      </section>
      <div class="os-grid os-grid-2">
        <section class="os-card">
          <div class="os-card-kicker">DYNAMIC WORKFORCE · RECRUIT A SPECIALIST</div>
          <h3>Add a virtual specialist</h3>
          <p class="os-muted">Recruitment is an HR request that waits for your approval. Approving registers the role in the same registry (chat, tasks, meetings and Thinking Room can use it immediately) and opens an onboarding task. Cost is a modelled estimate; no external hiring or payment happens.</p>
          <form data-os-form="recruit" class="os-form os-form-grid" autocomplete="off">
            <label class="os-span">Role title<input name="title" type="text" maxlength="120" placeholder="e.g. Pricing Analyst" required></label>
            <label>Department<select name="dept">${DEPARTMENTS.map((d) => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('')}</select></label>
            <label>Level<select name="level">${['L1', 'L2', 'L3', 'L4'].map((l) => `<option value="${l}" ${l === 'L2' ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
            <label>Modelled monthly cost (${esc(snap.company.currency || 'USD')}, optional)<input name="monthlyCostUsd" type="number" min="0" step="1" placeholder="2500"></label>
            <label class="os-span">Expertise (comma or | separated)<input name="expertise" type="text" maxlength="240" placeholder="pricing experiments, willingness to pay"></label>
            <label class="os-span">Duties ( | separated)<input name="duties" type="text" maxlength="300" placeholder="Design pricing tests | Analyse willingness to pay"></label>
            <label class="os-span">Rationale<input name="rationale" type="text" maxlength="300" placeholder="Why does the company need this role now?"></label>
            <div class="os-span os-row-actions"><button type="submit" class="os-btn primary" ${this.busy ? 'disabled' : ''}>Request recruitment</button><span class="os-dim">Waits in Approvals · HR request</span></div>
          </form>
        </section>
        <section class="os-card">
          <div class="os-card-kicker">RECRUITED SPECIALISTS</div>
          <h3>${customRoles.length} custom role(s)</h3>
          ${customRoles.length ? customRoles.map((r) => `<div class="os-doc-row"><div><b>${esc(r.title)}</b><span class="os-dim">${esc(r.level)} · ${esc((DEPARTMENTS.find((d) => d.id === r.dept) || {}).name || r.dept)} · ${esc(formatMoney(r.costMonthlyUsd || 0, snap.company.currency || 'USD'))}/mo modelled · ${esc(shortDate(r.recruitedAt))}</span><p>${esc(capText(r.duties, 200))}</p></div><div class="os-row-actions"><button type="button" class="os-btn small" data-os-action="retire-role" data-id="${esc(r.id)}" ${this.busy ? 'disabled' : ''}>Retire</button></div></div>`).join('') : '<p class="os-muted">No recruited specialists yet. New roles appear here after approval and can be retired the same way.</p>'}
        </section>
      </div>
      <div class="os-dept-grid">${departments.map((d) => `
        <section class="os-card os-dept">
          <div class="os-card-head"><div><div class="os-card-kicker">${esc(d.id.toUpperCase())} · ROOM ${esc(String(d.room).toUpperCase())}</div><h3>${esc(d.name)}</h3></div><span class="os-dim">${d.roleCount} roles · ${d.tasksActive} active · ${d.tasksDone} done</span></div>
          <p class="os-muted">${esc(d.purpose)}</p>
          <div class="os-evidence-strip">${d.kpis.map((k) => `<span class="os-tag">${esc(k)}</span>`).join('')}</div>
          <div class="os-role-list">${wf.roles.filter((r) => r.dept === d.id).map((r) => `
            <details class="os-role"><summary><span class="os-role-state ${esc(r.state.replace(/\s+/g, '-'))}"></span><b>${esc(r.title)}</b><span class="os-dim">${r.staff ? 'live 3D' : (r.custom ? 'recruited virtual' : 'virtual')} · ${esc(r.level)} · ${esc(r.state)}</span></summary>
              <div class="os-role-body">
                <p><b>Personality:</b> ${esc(r.personality)}</p>
                <p><b>Expertise:</b> ${esc(r.expertise.join(', '))}</p>
                <p><b>Duties:</b> ${esc(r.duties.join('; '))}</p>
                <p><b>Daily focus:</b> ${esc(r.daily.join('; '))}</p>
                <p><b>Manager:</b> ${esc(r.managerTitle)} · <b>Access:</b> ${esc(r.level)}</p>
                <p><b>Peers:</b> ${esc(r.peers.map((p) => p.title).join(', ') || '—')}</p>
                <p><b>Tools:</b> ${esc(r.tools.join(', '))}</p>
                <p><b>Memory:</b> ${esc(r.memoryScope)}</p>
                <div class="os-detail-grid"><div><span>KPIs</span><b>${esc(r.kpis.join(' · '))}</b></div><div><span>Outputs</span><b>${esc(r.outputs.join(' · '))}</b></div><div><span>Visual lead</span><b>${esc(r.leadName)}</b></div><div><span>Current</span><b>${esc(r.currentTask ? r.currentTask.id + ' ' + r.currentTask.title : r.stateLabel)}</b></div></div>
                ${r.custom ? `<p class="os-dim">Recruited ${esc(shortDate(r.recruitedAt))} · modelled cost ${esc(formatMoney(r.costMonthlyUsd, snap.company.currency || 'USD'))}/month · <button type="button" class="os-link" data-os-action="retire-role" data-id="${esc(r.id)}">Retire role</button></p>` : ''}
              </div>
            </details>`).join('')}</div>
        </section>`).join('')}</div>`;
  }

  /* ===================== SETTINGS ===================== */
  _settingsHtml(snap) {
    const ai = snap.ai; const c = snap.company;
    const models = (ai.models || []).slice();
    if (!models.includes('petros-auto')) models.unshift('petros-auto');
    return `
      <div class="os-grid os-grid-2">
        <section class="os-card"><div class="os-card-kicker">AI BACKEND · PETROS API</div><h3>Petros OpenAI-compatible gateway</h3>
          <p class="os-muted">All model calls in the OS go through the Petros AI API (github.com/pedrammokarrami/petros-ai-api): <code>${esc(ai.baseUrl)}</code>. It is keyless by default (placeholder Bearer petros-open); the gateway is OpenAI-compatible with /models and /chat/completions (SSE streaming supported). If it is unreachable the OS runs every specialist deterministically.</p>
          <div class="os-ai-status">${badge(ai.connected ? 'connected' : (ai.checked ? 'pending' : 'dim'), ai.connected ? 'Connected' : (ai.checked ? 'Offline — local fallback' : 'Not checked'))}<span>${esc(ai.connected ? ('using ' + (ai.usedModel || 'petros-auto') + ' · provider ' + (ai.lastProvider || 'petros')) : (ai.lastError || 'Open the panel or press Connect to test'))}</span></div>
          <div class="os-fin-grid">${[['Calls', ai.calls || 0], ['Failures', ai.failures || 0], ['Tokens', formatNumber(ai.tokens || 0, 0)], ['Cost (USD)', formatNumber(ai.costUsd || 0, 4)], ['Last latency', ai.lastLatencyMs ? ai.lastLatencyMs + ' ms' : '—'], ['Budget', '$' + ai.budgetUsd]].map(([l, v]) => `<div><span>${esc(l)}</span><b>${esc(String(v))}</b></div>`).join('')}</div>
          <form data-os-form="ai" class="os-form" autocomplete="off">
            <label>Petros API base URL<input name="baseUrl" type="text" value="${esc(ai.baseUrl)}"></label>
            <label>Model<select name="model">${models.map((m) => `<option value="${esc(m)}" ${m === ai.model ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></label>
            <label>Optional API key (kept in memory only; keyless gateway needs none)<input name="apiKey" type="password" placeholder="leave empty for keyless petros-open"></label>
            <div class="os-actions"><button type="submit" class="os-btn primary">Connect & test</button><button type="button" class="os-btn" data-os-action="ai-disconnect">Disconnect / local only</button></div>
          </form>
          ${Object.keys(ai.byModel || {}).length ? `<p class="os-dim">By model: ${Object.entries(ai.byModel).map(([m, v]) => esc(m) + ' — ' + v.calls + ' call(s), ' + v.tokens + ' tokens').join(' · ')}</p>` : ''}
        </section>
        <section class="os-card"><div class="os-card-kicker">COMPANY PROFILE</div><h3>What are we building?</h3>
          <form data-os-form="company" class="os-form" autocomplete="off">
            <label>Company name<input name="name" type="text" maxlength="120" value="${esc(c.name)}"></label>
            <label>Idea / problem & solution<input name="idea" type="text" maxlength="900" value="${esc(c.idea)}"></label>
            <label>Mission<input name="mission" type="text" maxlength="500" value="${esc(c.mission)}"></label>
            <label>Target customer<input name="targetCustomer" type="text" maxlength="240" value="${esc(c.targetCustomer)}"></label>
            <div class="os-form-grid"><label>Sector<input name="sector" type="text" value="${esc(c.sector)}"></label><label>Geography<input name="geography" type="text" value="${esc(c.geography)}"></label><label>Stage<select name="stage">${['idea', 'validation', 'mvp', 'launch', 'growth', 'scale'].map((x) => `<option value="${x}" ${c.stage === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label><label>Currency<input name="currency" type="text" maxlength="8" value="${esc(c.currency)}"></label></div>
            <div class="os-actions"><button type="submit" class="os-btn primary">Save company profile</button></div>
          </form>
          <p class="os-dim">The company profile feeds every specialist prompt and the deterministic finance model. Changing it does not erase history; documents created earlier keep their version and date.</p>
        </section>
      </div>
      <div class="os-grid os-grid-2">
        <section class="os-card"><div class="os-card-kicker">DATA & BACKUP</div><h3>Persistence & export</h3>
          <p class="os-muted">OS state is stored in this browser (localStorage key <code>${esc(this.os.storageKey || 'oneRoom.startup.os.v1')}</code>) together with the shared TaskSystem. Export a backup to move it; import validates the format. Nothing is sent to a server except model calls to the Petros gateway.</p>
          <div class="os-actions"><button type="button" class="os-btn" data-os-action="export-backup">Download OS backup (JSON)</button><label class="os-btn file-btn">Import backup<input type="file" id="osImportFile" accept="application/json" hidden></label><button type="button" class="os-btn danger" data-os-action="reset-os">Reset OS</button></div>
        </section>
        <section class="os-card"><div class="os-card-kicker">PROVENANCE & SAFETY POLICY</div><h3>How claims are treated</h3>
          <ul class="os-list">
            <li><b>Calculated</b> — produced by the deterministic finance engine or fixed formula; inputs are shown.</li>
            <li><b>Observed / Verified</b> — recorded by the OS or a human; never assigned automatically to model output.</li>
            <li><b>Sourced</b> — must carry a source name and date; the OS currently has no web-search tool, so local research stays Hypothesis.</li>
            <li><b>Estimated / Hypothesis / Unknown</b> — AI and local specialist assumptions; must be validated before being treated as fact.</li>
            <li>AI outputs are downgraded to Estimated/Hypothesis unless deterministic or human verification exists.</li>
            <li>Sensitive actions (spend, contracts, publishing, external messages) always require owner approval.</li>
          </ul>
        </section>
      </div>`;
  }

  /* ===================== EVENTS ===================== */
  _busy(text) { this.busy = text; if (this.panelOpen) this.render(); }
  _unbusy() { this.busy = null; if (this.panelOpen) this.render(); }

  async _onClick(ev) {
    const tabBtn = ev.target.closest('[data-os-tab]');
    if (tabBtn) { this.setTab(tabBtn.dataset.osTab); return; }
    const btn = ev.target.closest('[data-os-action]');
    if (!btn) return;
    const action = btn.dataset.osAction;
    try {
      if (action === 'close') { this.panelOpen = false; this.panel.hidden = true; return; }
      if (action === 'dismiss-notice') { this.notice = null; this._renderNotice(); return; }
      if (action === 'open-tab') { this.setTab(btn.dataset.tab || 'command'); return; }
      if (action === 'ai-check') { this._aiTried = true; this._busy('Checking Petros API…'); const st = await this.os.connectAI({ timeoutMs: 8000 }); this._unbusy(); this._notice(st.connected ? ('Petros AI connected · ' + (st.usedModel || st.model || 'petros-auto')) : ('Petros API unavailable: ' + (st.lastError || 'network error') + ' — local specialists remain active.'), st.connected ? 'ok' : 'warn'); return; }
      if (action === 'ai-disconnect') { this.os.disconnectAI(); this._notice('Petros AI disconnected. Local deterministic specialists are active.'); this.render(); return; }
      if (action === 'run-next') { await this._runNext(); return; }
      if (action === 'run-stage') { await this._runStage(btn.dataset.stage); return; }
      if (action === 'autopilot') { await this._autopilot(); return; }
      if (action === 'stop') { const st = this.os.setEmergencyStop(!this.os.state.settings.emergencyStop); this._notice(st.emergencyStop ? 'Emergency stop engaged: no new stages or tasks start until released.' : 'Emergency stop released.'); this.render(); return; }
      if (action === 'run-ready') { this._busy('Running ready tasks…'); const res = await this.os.runReadyTasks({ useAI: this.noAI ? false : undefined }); this._unbusy(); this._notice('Ran ' + res.ran + ' task(s); ' + res.results.filter((r) => r && r.ok).length + ' completed.', res.ok ? 'ok' : 'warn'); return; }
      if (action === 'open-task') { this._openTask = this._openTask === btn.dataset.id ? null : btn.dataset.id; this.tab = 'tasks'; this.render(); return; }
      if (action === 'close-task') { this._openTask = null; this.render(); return; }
      if (action === 'run-task') { this._busy('Running ' + btn.dataset.id + '…'); const res = await this.os.runTask(btn.dataset.id, { useAI: this.noAI ? false : undefined }); this._unbusy(); this._notice(res.ok ? (res.taskId + ' completed by ' + (res.roleTitle || res.role) + ' (' + res.source + ')') : ('Task ' + btn.dataset.id + ': ' + (res.error || res.status)), res.ok ? 'ok' : 'warn'); return; }
      if (action === 'retry-task') { this.os.retryTask(btn.dataset.id); this._notice('Task ' + btn.dataset.id + ' reset for retry.'); await this._runTask(btn.dataset.id); return; }
      if (action === 'cancel-task') { this.os.cancelTask(btn.dataset.id, 'cancelled by owner'); this._notice('Task ' + btn.dataset.id + ' cancelled.'); this.render(); return; }
      if (action === 'approve' || action === 'reject') { await this._decide(btn.dataset.id, action === 'approve' ? 'approved' : 'rejected'); return; }
      if (action === 'build-plan') { this._busy('Building 27-section business plan…'); const doc = this.os.buildBusinessPlan(); this._openDoc = doc.id; this._unbusy(); this._notice('Business plan built (' + doc.sections.length + ' sections, ' + doc.sections.filter((s) => s.status === 'ready').length + ' evidence-backed).', 'ok'); return; }
      if (action === 'export-plan') { const ex = this.os.exportBusinessPlanMarkdown(btn.dataset.id || null); if (ex.ok) { this._download(ex.filename, ex.markdown, 'text/markdown'); this._notice('Business plan Markdown downloaded (' + ex.filename + ').', 'ok'); } else this._notice(ex.error || 'Build a plan first.', 'warn'); return; }
      if (action === 'download-doc') { this._downloadDoc(btn.dataset.id); return; }
      if (action === 'view-doc') { this._openDoc = btn.dataset.id; this.tab = 'plan'; this.render(); return; }
      if (action === 'view-plan') { this._openDoc = null; this.render(); return; }
      if (action === 'select-thinking') { this._openThinking = btn.dataset.id; this.render(); return; }
      if (action === 'chat-quick') { const text = btn.dataset.text; await this._sendChat(text); return; }
      if (action === 'clear-chat') { this.os.clearChat(this._chatKey()); this._notice('Chat history cleared.'); this.render(); return; }
      if (action === 'run-meeting') { this._busy('Running meeting ' + btn.dataset.id + '…'); const res = await this.os.runMeeting(btn.dataset.id, { useAI: this.noAI ? false : undefined }); this._unbusy(); this._openMeeting = btn.dataset.id; this._notice(res.ok ? ('Meeting finished: ' + (res.meeting.decisions || []).length + ' decision(s), ' + (res.meeting.actionItems || []).length + ' action task(s).') : ('Meeting failed: ' + (res.error || 'error')), res.ok ? 'ok' : 'warn'); return; }
      if (action === 'view-meeting') { this._openMeeting = btn.dataset.id; this.render(); return; }
      if (action === 'auto-tick') {
        this._busy('Running one automation tick…');
        const res = await this.os.automationTick({ force: true, useAI: this.noAI ? false : undefined });
        this._unbusy();
        const msg = res.status === 'stopped' ? 'Automation paused: emergency stop is active.'
          : res.status === 'running' ? 'An automation tick is already running.'
            : (res.actions && res.actions.length ? 'Automation tick acted: ' + res.actions.map((x) => x.type).join(', ') + ' · progress ' + (res.progress ? res.progress.done : '?') + '/' + STAGES.length + '.'
              : (res.waiting ? 'Automation is waiting at the owner gate: ' + ((STAGE_MAP[res.waiting.stageId] || {}).title || res.waiting.stageId) + '.' : 'Automation tick found nothing ready to run.'));
        this._notice(msg, res.status === 'stopped' ? 'warn' : 'ok');
        return;
      }
      if (action === 'investor-update') {
        this._busy('Building investor update…');
        try {
          const doc = this.os.buildInvestorUpdate();
          this._unbusy();
          this._notice('Investor update built: ' + doc.id + ' v' + doc.version + ' (' + doc.sections.length + ' sections, provenance labelled).', 'ok');
        } catch (e) { this._unbusy(); throw e; }
        return;
      }
      if (action === 'export-investor-update') {
        const ex = this.os.exportInvestorUpdate(btn.dataset.id || null);
        if (ex.ok) { this._download(ex.filename, ex.markdown, 'text/markdown'); this._notice('Investor update Markdown downloaded (' + ex.filename + ').', 'ok'); }
        else this._notice(ex.error || 'Build an investor update first.', 'warn');
        return;
      }
      if (action === 'board-review') { await this._runBoardReview(btn.dataset.id); return; }
      if (action === 'retire-role') {
        const res = this.os.retireRole(btn.dataset.id);
        this._notice(res.ok ? 'Retirement request ' + res.approval.id + ' created — approve it in Approvals to retire ' + roleTitle(btn.dataset.id) + '.' : ('Retire failed: ' + (res.error || 'unknown')), res.ok ? 'ok' : 'warn');
        this.render(); return;
      }
      if (action === 'search-jump') {
        const kind = btn.dataset.kind; const id = btn.dataset.id;
        if (kind === 'documents') { this._openDoc = id; this.tab = 'plan'; }
        else if (kind === 'tasks') { this._openTask = id; this.tab = 'tasks'; }
        else if (kind === 'meetings') { this._openMeeting = id; this.tab = 'meetings'; }
        else if (kind === 'thinking') { this._openThinking = id; this.tab = 'thinking'; }
        else if (kind === 'roles') { this.tab = 'workforce'; }
        else if (kind === 'stages') { this.tab = 'lifecycle'; }
        else if (kind === 'evidence' || kind === 'assumptions') { this.tab = 'plan'; }
        else { this.tab = 'memory'; }
        this.render(); return;
      }
      if (action === 'resolve-assumption') {
        const res = this.os.resolveAssumption(btn.dataset.id, btn.dataset.status || 'validated', '');
        this._notice(res.ok ? 'Assumption marked ' + res.assumption.status + (res.evidence ? ' · Observed evidence ' + res.evidence.id + ' recorded.' : '.') : ('Assumption: ' + (res.error || 'failed')), res.ok ? 'ok' : 'warn');
        this.render(); return;
      }
      if (action === 'export-company-report') {
        const ex = this.os.exportCompanyReport();
        if (ex.ok) { this._download(ex.filename, ex.markdown, 'text/markdown'); this._notice('Operating report downloaded (' + ex.filename + ').', 'ok'); }
        else this._notice('Report failed: ' + (ex.error || 'unknown'), 'warn');
        return;
      }
      if (action === 'export-backup') { this._download('one-room-os-backup-' + new Date().toISOString().slice(0, 10) + '.json', this.os.exportBackup(), 'application/json'); this._notice('OS backup downloaded.', 'ok'); return; }
      if (action === 'reset-os') {
        if (typeof window !== 'undefined' && window.confirm && !window.confirm('Reset the Autonomous OS and the shared Startup World task history? This clears company memory, evidence, tasks and deliverables stored in this browser.')) return;
        this._busy('Resetting OS…'); this.os.reset(); this._unbusy(); this._notice('OS reset. Company profile seeded from the room. Reconnect Petros AI if needed.'); return;
      }
    } catch (e) {
      this.busy = null;
      this._notice('Action failed: ' + String(e && e.message ? e.message : e), 'bad');
    }
  }

  _useAI() {
    const el = $id('osUseAI') || $id('osUseAI2');
    return el ? !!el.checked : !this.noAI;
  }

  async _runNext() {
    const snap = this.os.snapshot();
    const cur = snap.lifecycle.current;
    if (!cur) { this._notice('Lifecycle is complete. Run continuous optimisation from the Lifecycle tab.', 'warn'); return; }
    await this._runStage(cur);
  }

  async _runStage(stageId) {
    if (!stageId) return;
    const useAI = this._useAI() && this.os.aiStatus().connected;
    this._busy('Running stage: ' + ((STAGE_MAP[stageId] || {}).title || stageId) + (useAI ? ' with Petros AI…' : '…'));
    try {
      const res = await this.os.runStage(stageId, { useAI });
      this._unbusy();
      if (res.ok && res.status === 'done') this._notice('Stage complete: ' + ((STAGE_MAP[stageId] || {}).title || stageId) + (res.document ? ' → ' + res.document.title + ' (v' + res.document.version + ')' : ''), 'ok');
      else if (res.ok && res.status === 'awaiting-approval') this._notice('Owner gate: ' + ((STAGE_MAP[stageId] || {}).title || stageId) + ' is waiting in Approvals.', 'warn');
      else if (res.ok && res.status === 'done' && res.cached) this._notice('Stage already complete.', 'info');
      else this._notice('Stage ' + stageId + ': ' + (res.error || res.status || 'not started'), 'warn');
    } catch (e) { this._unbusy(); this._notice('Stage failed: ' + String(e && e.message ? e.message : e), 'bad'); }
  }

  async _autopilot() {
    const useAI = this._useAI() && this.os.aiStatus().connected;
    const auto = $id('osAutoApprove') ? !!$id('osAutoApprove').checked : this.autoApprove;
    this._busy(auto ? 'Autopilot: gated by owner approval policy — running lifecycle…' : 'Autopilot: running until the next owner gate…');
    try {
      const res = await this.os.runAll({ autoApprove: auto, useAI });
      this._unbusy();
      if (res.waiting && res.waiting.length) this._notice('Autopilot paused at owner gate: ' + ((STAGE_MAP[res.waiting[0].stageId] || {}).title || res.waiting[0].stageId) + '. ' + res.completed.length + ' stage(s) completed. Approve in Approvals to continue.', 'warn');
      else if (res.failed && res.failed.length) this._notice('Autopilot stopped: ' + res.completed.length + ' completed, ' + res.failed.length + ' failed (' + (res.failed[0].error || '') + ').', 'warn');
      else this._notice('Autopilot finished: ' + res.completed.length + ' stage(s) completed. Lifecycle ' + res.progress.done + '/' + STAGES.length + '.', 'ok');
    } catch (e) { this._unbusy(); this._notice('Autopilot failed: ' + String(e && e.message ? e.message : e), 'bad'); }
  }

  async _runTask(id) {
    this._busy('Running ' + id + '…');
    const res = await this.os.runTask(id, { useAI: this._useAI() && this.os.aiStatus().connected });
    this._unbusy();
    this._notice(res.ok ? (id + ' completed (' + res.source + ')') : (id + ': ' + (res.error || res.status)), res.ok ? 'ok' : 'warn');
  }

  async _runBoardReview(thinkingId) {
    const th = this.os.thinkingSessions().find((s) => s.id === thinkingId);
    const topic = capText(th && th.recommendation ? th.recommendation.title : (th ? th.question : 'Proposal for board review'), 160);
    const sch = this.os.scheduleMeeting({ type: 'board-review', topic });
    if (!sch || !sch.ok) { this._notice('Could not schedule board review: ' + ((sch && sch.error) || 'unknown'), 'warn'); return; }
    const id = sch.meeting.id;
    this._busy('Board review: directors are voting…');
    try {
      const res = await this.os.runMeeting(id, { useAI: this.noAI ? false : undefined });
      this._unbusy();
      this.tab = 'meetings'; this._openMeeting = id;
      this._notice(res.ok ? ('Board verdict: ' + (res.meeting.verdict || 'recorded') + ' · ' + (res.meeting.votes || []).length + ' vote(s), ' + (res.meeting.actionItems || []).length + ' action(s). The decision stays with you.') : ('Board review failed: ' + (res.error || 'error')), res.ok ? 'ok' : 'warn');
      this.render();
    } catch (e) { this._unbusy(); this._notice('Board review failed: ' + String(e && e.message ? e.message : e), 'bad'); }
  }

  async _decide(id, decision) {
    this._busy(decision + ' ' + id + '…');
    try {
      const res = await this.os.decideApproval(id, decision, { by: 'owner' });
      this._unbusy();
      if (!res.ok) { this._notice(res.error || 'Approval failed', 'bad'); return; }
      const a = res.approval;
      if (a.type === 'recruitment') {
        if (decision === 'approved') { this.tab = 'workforce'; this._notice('Recruited: ' + ((res.result && res.result.roleTitle) || a.title) + (res.result && res.result.taskId ? ' — onboarding task ' + res.result.taskId + ' created. The role is now available in Chat, Tasks and Meetings.' : '.'), 'ok'); }
        else this._notice('Recruitment rejected: ' + a.title, 'info');
      } else if (a.type === 'role-retirement') {
        if (decision === 'approved') { this.tab = 'workforce'; this._notice('Role retired' + (res.result && res.result.reassigned ? ' · ' + res.result.reassigned + ' open task(s) reassigned.' : '.'), 'ok'); }
        else this._notice('Retirement rejected: ' + a.title, 'info');
      } else if (decision === 'approved') this._notice('Approved: ' + a.title + (res.result && res.result.status === 'done' ? ' — stage complete.' : '.') , 'ok');
      else this._notice('Rejected: ' + a.title, 'info');
      if (a.stageId) this.tab = 'lifecycle'; else if (a.thinkingId) this.tab = 'thinking';
      this.render();
    } catch (e) { this._unbusy(); this._notice('Approval failed: ' + String(e && e.message ? e.message : e), 'bad'); }
  }

  _download(filename, text, mime = 'application/json') {
    try {
      const blob = new Blob([text], { type: mime });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    } catch (e) { this._notice('Download unavailable in this browser.', 'warn'); }
  }

  _downloadDoc(id) {
    const doc = this.os.documentById(id);
    if (!doc) { this._notice('Document not found.', 'warn'); return; }
    const md = '# ' + doc.title + ' (v' + doc.version + ')\n\n' + doc.summary + '\n\n' + doc.sections.map((s) => '## ' + s.title + '\n\n' + s.content).join('\n\n');
    this._download(doc.kind + '-' + doc.id + '-v' + doc.version + '.md', md, 'text/markdown');
    this._notice('Document downloaded as Markdown.', 'ok');
  }

  /* ===================== INPUT / CHANGE / SUBMIT ===================== */
  _onInput(ev) {
    const t = ev.target;
    if (!t) return;
    if (t.id === 'osChatInput') { /* keep */ }
  }

  _onChange(ev) {
    const t = ev.target;
    if (!t) return;
    if (t.id === 'osChatRole') { this._chatRole = t.value; if (this._chatInvite === this._chatRole) this._chatInvite = ''; this.render(); return; }
    if (t.id === 'osChatInvite') { this._chatInvite = t.value; this.render(); return; }
    if (t.id === 'osUseAI' || t.id === 'osUseAI2') { this.noAI = !t.checked; return; }
    if (t.id === 'osAutoApprove') { this.autoApprove = !!t.checked; return; }
    if (t.id === 'osImportFile') {
      const file = t.files && t.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => { try { const res = this.os.importBackup(String(reader.result || '')); this._notice(res.ok ? 'OS backup imported.' : ('Import failed: ' + res.error), res.ok ? 'ok' : 'bad'); this.render(); } catch (e) { this._notice('Import failed: ' + String(e && e.message ? e.message : e), 'bad'); } };
      reader.readAsText(file);
    }
  }

  async _onSubmit(ev) {
    const form = ev.target.closest('form[data-os-form]');
    if (!form) return;
    ev.preventDefault();
    const kind = form.dataset.osForm;
    const data = new FormData(form);
    try {
      if (kind === 'thinking') {
        const q = String(data.get('question') || '').trim();
        if (!q) { this._notice('Enter a decision question first.', 'warn'); return; }
        const useAI = this.noAI ? false : this.os.aiStatus().connected;
        this._busy(useAI ? 'Thinking Room: consulting specialists through Petros AI…' : 'Thinking Room: consulting local specialists…');
        const res = await this.os.startThinking(q, { context: String(data.get('context') || ''), useAI });
        this._unbusy();
        if (res && res.ok) { this._openThinking = res.session.id; this._notice('Thinking Room finished: ' + res.session.recommendation.title + '. Decision waits in Approvals.', 'ok'); }
        else this._notice('Thinking Room failed: ' + ((res && res.error) || 'unknown error'), 'bad');
        return;
      }
      if (kind === 'chat') {
        const input = form.querySelector('[name="message"]');
        const msg = input ? String(input.value || '').trim() : '';
        if (msg) { input.value = ''; await this._sendChat(msg); }
        return;
      }
      if (kind === 'task') {
        const acceptance = String(data.get('acceptance') || '').split(/\n|;/).map((s) => s.trim()).filter(Boolean);
        const deps = String(data.get('dependsOn') || '').split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
        const t = this.os.createTask({
          title: String(data.get('title') || ''), role: String(data.get('role') || 'project-manager'), priority: String(data.get('priority') || 'medium'),
          deadline: String(data.get('deadline') || '') || null, dependsOn: deps, expectedOutput: String(data.get('expectedOutput') || ''),
          acceptance, approvalRequired: !!data.get('approvalRequired'), source: 'owner'
        });
        if (t && t.ok) { this._openTask = t.id; this._notice('Task ' + t.id + ' created for ' + t.roleTitle + (deps.length ? ' (depends on ' + deps.join(', ') + ')' : '') + '.', 'ok'); form.reset(); }
        else this._notice('Task failed: ' + ((t && t.error) || 'unknown'), 'bad');
        this.render(); return;
      }
      if (kind === 'finance') {
        const patch = {};
        for (const key of ['price', 'customers', 'newCustomersPerMonth', 'growthRatePct', 'churnRatePct', 'cogsPerCustomer', 'cacPerCustomer', 'fixedMonthly', 'aiCostMonthly', 'cash', 'headcount', 'months']) patch[key] = Number(data.get(key));
        const f = this.os.setFinanceInputs(patch);
        this._notice('Finance model recomputed: runway ' + (f.summary.runwayMonths === null ? f.summary.runwayStatus : f.summary.runwayMonths + ' months') + ', break-even ' + (f.summary.breakEvenUnits === null ? 'n/a' : f.summary.breakEvenUnits + ' customers') + '.', 'ok');
        return;
      }
      if (kind === 'ledger') {
        const res = this.os.addLedgerEntry({ type: String(data.get('type') || 'expense'), label: String(data.get('label') || ''), amount: Number(data.get('amount')) });
        this._notice(res.ok ? 'Ledger entry ' + res.entry.id + ' recorded.' : ('Ledger: ' + res.error), res.ok ? 'ok' : 'warn');
        this.render(); return;
      }
      if (kind === 'spend') {
        const res = await this.os.proposeFinancialAction({ label: String(data.get('label') || ''), amount: Number(data.get('amount')), rationale: String(data.get('rationale') || '') });
        if (res.ok) { this._notice('Approval request ' + res.approval.id + ' created — review it in Approvals. No money moves automatically.', 'ok'); }
        else this._notice('Proposal failed: ' + (res.error || 'unknown'), 'warn');
        this.render(); return;
      }
      if (kind === 'memory-search') { this._memoryQuery = String(data.get('q') || '').trim(); this.render(); return; }
      if (kind === 'remember') {
        const text = String(data.get('text') || '').trim();
        if (!text) return;
        const r = this.os.remember({ text, type: 'fact', source: 'owner', scope: 'company', confidence: 'Observed' });
        this._notice(r.ok ? 'Remembered in company memory.' : (r.error || 'Failed'), r.ok ? 'ok' : 'warn');
        form.reset(); this.render(); return;
      }
      if (kind === 'meeting') {
        const participants = data.getAll('participants').filter(Boolean);
        const agenda = String(data.get('agenda') || '').split('\n').map((s) => s.trim()).filter(Boolean);
        const res = this.os.scheduleMeeting({ type: String(data.get('type') || 'daily-standup'), topic: String(data.get('topic') || ''), participants, agenda });
        if (res.ok) { this._openMeeting = res.meeting.id; this._notice('Meeting ' + res.meeting.id + ' scheduled with ' + res.meeting.participants.map(roleTitle).join(', ') + '.', 'ok'); form.reset(); }
        else this._notice('Meeting failed: ' + (res.error || 'unknown'), 'warn');
        this.render(); return;
      }
      if (kind === 'automation') {
        const a = this.os.setAutomation({
          enabled: !!data.get('enabled'), autoApprove: !!data.get('autoApprove'), runStages: !!data.get('runStages'), runReadyTasks: !!data.get('runReadyTasks'),
          intervalMs: Number(data.get('intervalMs')), maxStagesPerTick: Number(data.get('maxStagesPerTick')), maxTasksPerTick: Number(data.get('maxTasksPerTick'))
        });
        this._notice('Automation policy saved: ' + (a.enabled ? 'enabled every ' + Math.round(a.intervalMs / 1000) + 's' : 'paused') + (a.autoApprove ? ' · auto-approve gates on' : ' · owner gates stay manual') + '.', 'ok');
        this.render(); return;
      }
      if (kind === 'recruit') {
        const res = this.os.recruitRole({
          title: String(data.get('title') || ''), dept: String(data.get('dept') || 'executive'), level: String(data.get('level') || 'L2'),
          monthlyCostUsd: Number(data.get('monthlyCostUsd') || 0), expertise: String(data.get('expertise') || ''), duties: String(data.get('duties') || ''), rationale: String(data.get('rationale') || '')
        });
        if (res.ok) { this._notice('Recruitment request ' + res.approval.id + ' for "' + res.roleDef.title + '" created — approve it in Approvals to register the role.', 'ok'); form.reset(); }
        else this._notice('Recruitment failed: ' + (res.error || 'unknown'), 'warn');
        this.render(); return;
      }
      if (kind === 'global-search') {
        this._searchQuery = String(data.get('q') || '').trim();
        this._searchResults = this._searchQuery ? this.os.search(this._searchQuery, 30) : null;
        this.render(); return;
      }
      if (kind === 'verify-evidence') {
        const res = this.os.verifyEvidence(String(data.get('id') || ''), { kind: String(data.get('kind') || 'Verified'), source: String(data.get('source') || ''), note: String(data.get('note') || '') });
        this._notice(res.ok ? 'Evidence ' + res.evidence.id + ' marked ' + res.evidence.kind + ' by owner.' : ('Verification failed: ' + (res.error || 'unknown')), res.ok ? 'ok' : 'warn');
        this.render(); return;
      }
      if (kind === 'goal-add') {
        const res = this.os.addGoal({ title: String(data.get('title') || ''), metric: String(data.get('metric') || 'manual'), target: Number(data.get('target') || 0), current: Number(data.get('current') || 0), owner: String(data.get('owner') || 'ceo'), period: String(data.get('period') || 'quarter') });
        this._notice(res.ok ? 'Goal created: ' + res.goal.title + ' (target ' + res.goal.target + ').' : ('Goal failed: ' + (res.error || 'unknown')), res.ok ? 'ok' : 'warn');
        if (res.ok) form.reset();
        this.render(); return;
      }
      if (kind === 'goal-edit') {
        const patch = { title: String(data.get('title') || ''), metric: String(data.get('metric') || 'manual'), target: Number(data.get('target') || 0) };
        const cur = data.get('current');
        if (cur !== null && String(cur) !== '') patch.current = Number(cur);
        const res = this.os.updateGoal(String(data.get('id') || ''), patch);
        this._notice(res.ok ? 'Goal saved: ' + res.goal.title + ' (' + res.goal.pct + '%, ' + res.goal.status + ').' : ('Goal failed: ' + (res.error || 'unknown')), res.ok ? 'ok' : 'warn');
        this.render(); return;
      }
      if (kind === 'ai') {        const baseUrl = String(data.get('baseUrl') || '').trim();
        const model = String(data.get('model') || 'petros-auto');
        const apiKey = String(data.get('apiKey') || '');
        this._busy('Connecting to Petros API…');
        const st = await this.os.connectAI({ baseUrl, model, apiKey: apiKey || undefined, timeoutMs: 9000 });
        this._unbusy();
        this._notice(st.connected ? ('Connected to Petros API · ' + (st.usedModel || st.model) + ' — ' + (st.models || []).length + ' model(s) available.') : ('Petros API unavailable: ' + (st.lastError || 'error') + '. Local deterministic specialists remain active.'), st.connected ? 'ok' : 'warn');
        return;
      }
      if (kind === 'company') {
        const c = this.os.updateCompany({ name: String(data.get('name') || ''), idea: String(data.get('idea') || ''), mission: String(data.get('mission') || ''), targetCustomer: String(data.get('targetCustomer') || ''), sector: String(data.get('sector') || ''), geography: String(data.get('geography') || ''), stage: String(data.get('stage') || ''), currency: String(data.get('currency') || 'USD') });
        this._notice('Company profile saved: ' + c.name + '.', 'ok');
        this.render(); return;
      }
    } catch (e) {
      this.busy = null;
      this._notice('Form error: ' + String(e && e.message ? e.message : e), 'bad');
    }
  }
}

export { STAGES, roleTitle };
