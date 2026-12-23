/* =========================================================
   STARTUP WORLD — in-room HQ surface

   One overlay that works on phone and desktop:
   - Overview: shared vision, priorities, live company report, six-room cards.
   - Team: every Startup World specialist with room, voice style, status,
     private-memory count and independent model.
   - Work: the six-room product decision workflow with live progress, a task
     assignment form and the real shared TaskSystem list + event feed.
   - Chat: talk to any specialist; replies come from the organisation brain
     (NVIDIA when configured, deterministic local fallback otherwise); each
     NPC answers in its own voice profile with optional speech output.

   It never replaces the ONE ROOM HUD; it only adds a pill in Startup World.
   ========================================================= */
import { STARTUP_WORLD_ROOMS } from './data.js';
import { STARTUP_STAFF, STARTUP_STAFF_MAP } from './roster.js';
import { LIVE_SCENARIOS } from './scenarios.js';

const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $id = (id) => document.getElementById(id);
const fmtIso = (s) => { try { const d = new Date(s); return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }); } catch (e) { return ''; } };
const pillClass = (st) => ['completed', 'done', 'accepted', 'approved', 'approved for discovery'].includes(st) ? 'ok' : (['failed', 'blocked', 'cancelled', 'error'].includes(st) ? 'bad' : (['working', 'running', 'submitted', 'reviewing', 'verifying'].includes(st) ? 'active' : 'idle'));
const statusLabel = (st) => String(st || 'idle').replace(/_/g, ' ');

export class StartupWorldUI {
  constructor(org, opts = {}) {
    this.org = org;
    this.opts = opts;
    this.tab = 'overview';
    this.selectedRole = opts.defaultRole || 'ceo';
    this.ttsOn = opts.tts !== false;
    this.panelOpen = false;
    this.chatPending = false;
    this.pendingRole = null;
    this.ideaDraft = '';
    this.taskDraft = { role: 'marketing-lead', title: '', brief: '', run: true };
    this.taskResultHtml = '';
    this.scenarioRunning = false;
    this._lastActiveStage = null;
    this._wasInWorld = false;
    this._autoOpened = false;
    this._lastIdentity = null;
    this._build();
    this._timer = setInterval(() => this.poll(), 450);
    this.poll();
  }

  _build() {
    const host = $id('app') || document.body;
    const pill = document.createElement('button');
    pill.type = 'button'; pill.id = 'swPill'; pill.className = 'sw-hq-pill'; pill.hidden = true;
    pill.setAttribute('aria-label', 'Open Startup World HQ');
    pill.innerHTML = '<span class="sw-pill-dot" aria-hidden="true"></span><span class="sw-pill-text"><b>Startup HQ</b><i id="swPillSub">Petros Labs</i></span>';
    pill.addEventListener('click', () => (this.panelOpen ? this.closePanel() : this.openPanel()));
    host.appendChild(pill);

    const panel = document.createElement('aside');
    panel.id = 'swPanel'; panel.className = 'sw-panel'; panel.hidden = true;
    panel.setAttribute('aria-label', 'Startup World HQ');
    panel.innerHTML = `
      <header class="sw-head">
        <div class="sw-head-text">
          <div class="sw-kicker">PETROS LABS · STARTUP WORLD</div>
          <div class="sw-title" id="swTitle">Startup HQ</div>
        </div>
        <button type="button" class="sw-close" data-sw-action="close" aria-label="Close Startup HQ">×</button>
      </header>
      <div class="sw-rooms" id="swRooms" aria-label="Startup World rooms"></div>
      <nav class="sw-tabs" id="swTabs" aria-label="HQ sections">
        <button type="button" data-sw-tab="overview">Overview</button>
        <button type="button" data-sw-tab="team">Team</button>
        <button type="button" data-sw-tab="work">Work</button>
        <button type="button" data-sw-tab="chat">Chat</button>
      </nav>
      <div class="sw-ai" id="swAi"></div>
      <div class="sw-body" id="swBody"></div>`;
    host.appendChild(panel);
    this.pill = pill; this.panel = panel;
    this.roomsEl = panel.querySelector('#swRooms'); this.aiEl = panel.querySelector('#swAi'); this.bodyEl = panel.querySelector('#swBody'); this.tabsEl = panel.querySelector('#swTabs');

    panel.addEventListener('click', (ev) => this._onClick(ev));
    panel.addEventListener('submit', (ev) => this._onSubmit(ev));
    panel.addEventListener('change', (ev) => this._onChange(ev));
    panel.addEventListener('input', (ev) => this._onInput(ev));
    panel.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && this.panelOpen) { ev.stopPropagation(); this.closePanel(); } });
  }

  _state() { try { return this.opts.getState ? this.opts.getState() : { entered: true, identity: 'startupworld', dept: 'all', transitioning: false }; } catch (e) { return { entered: true, identity: 'startupworld', dept: 'all', transitioning: false }; } }

  poll() {
    const st = this._state();
    const inWorld = !!(st.entered && st.identity === 'startupworld' && !st.transitioning);
    if (st.identity !== this._lastIdentity) {
      this._lastIdentity = st.identity;
      if (st.identity !== 'startupworld') { this._autoOpened = false; if (this.panelOpen) this.closePanel(); }
    }
    if (inWorld && !this._wasInWorld && !this._autoOpened && this.opts.autoOpen !== false) {
      this._autoOpened = true;
      this.openPanel();
    }
    this._wasInWorld = inWorld;
    this.pill.hidden = !inWorld || this.opts.showPill === false;
    if (!inWorld || this.opts.showPill === false) return;
    let snap; try { snap = this.org.snapshot(); } catch (e) { return; }
    const sub = $id('swPillSub');
    if (sub) {
      const wf = snap.workflow;
      if (wf && wf.status === 'running') {
        const log = Array.isArray(wf.stageLog) ? wf.stageLog : [];
        const done = log.length ? log.filter((x) => x.status === 'done').length : 0;
        sub.textContent = (wf.live ? 'Live startup scenario… ' : 'Decision flow running… ') + done + '/' + (log.length || 7);
      }
      else if (snap.tasks.open) sub.textContent = snap.tasks.open + ' open task' + (snap.tasks.open === 1 ? '' : 's') + ' · ' + snap.staff.length + ' specialists';
      else sub.textContent = snap.staff.length + ' specialists · 6 rooms';
    }
    if (!this.panelOpen) return;
    this._renderChrome(snap);
    if (this.tab === 'chat') { this._refreshChatHeader(snap); return; }
    if (this._editing()) return; // keep forms still while the visitor is typing in them
    this._renderBody(snap);
  }

  _editing() {
    const a = document.activeElement;
    if (!a || !this.panel || !this.panel.contains(a)) return false;
    return a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT';
  }

  openPanel() {
    this.panelOpen = true; this.panel.hidden = false; this.pill.classList.add('is-open');
    this.poll(); this.render();
  }
  closePanel() { this.panelOpen = false; this.panel.hidden = true; this.pill.classList.remove('is-open'); }
  setTab(tab) { if (!['overview', 'team', 'work', 'chat'].includes(tab)) return; this.tab = tab; this.chatPending = false; this.render(); }
  selectRole(role) { if (!STARTUP_STAFF_MAP[role]) return; this.selectedRole = role; this.setTab('chat'); }

  render() {
    if (!this.panelOpen) return;
    let snap; try { snap = this.org.snapshot(); } catch (e) { return; }
    this._renderChrome(snap);
    this._renderBody(snap);
  }

  _renderChrome(snap) {
    const st = this._state();
    const activeRoom = st.identity === 'startupworld' ? st.dept : null;
    this.roomsEl.innerHTML = STARTUP_WORLD_ROOMS.map((r) => `<button type="button" class="sw-room-chip${r.id === activeRoom ? ' is-active' : ''}" data-sw-action="room" data-room="${esc(r.id)}" title="${esc(r.tagline)}">${esc(r.short)}</button>`).join('');
    this.tabsEl.querySelectorAll('button').forEach((b) => b.classList.toggle('is-active', b.dataset.swTab === this.tab));
    const ai = snap.ai || {};
    const cls = ai.configured ? 'ok' : (ai.checked ? 'local' : 'idle');
    this.aiEl.className = 'sw-ai ' + cls;
    this.aiEl.innerHTML = `<span class="sw-ai-dot" aria-hidden="true"></span><span class="sw-ai-text">${esc(ai.label || 'Checking AI provider…')}${ai.configured ? '' : ' — all workflows run with the deterministic local specialists.'}${ai.error && !ai.configured ? ' (' + esc(String(ai.error).slice(0, 90)) + ')' : ''}</span>${ai.configured ? '' : '<button type="button" class="sw-link" data-sw-action="retry-ai">Retry</button>'}`;
  }

  _renderBody(snap) {
    this.tabsEl.querySelectorAll('button').forEach((b) => b.classList.toggle('is-active', b.dataset.swTab === this.tab));
    let html = '';
    if (this.tab === 'overview') html = this._overviewHtml(snap);
    else if (this.tab === 'team') html = this._teamHtml(snap);
    else if (this.tab === 'work') html = this._workHtml(snap);
    else html = this._chatHtml(snap);
    this.bodyEl.innerHTML = html;
    if (this.tab === 'work') {
      const active = this.bodyEl.querySelector('.sw-stage.is-active');
      const key = active ? active.dataset.stageKey || 'active' : null;
      if (active && key !== this._lastActiveStage) {
        this._lastActiveStage = key;
        try { active.scrollIntoView({ block: 'nearest' }); } catch (e) { /* noop */ }
      }
      if (!active) this._lastActiveStage = null;
    }
    if (this.tab === 'chat') this._scrollChat();
  }

  /* ---------------- Overview ---------------- */
  _overviewHtml(snap) {
    const report = snap.latestReport;
    const reportHtml = report
      ? `<div class="sw-report"><div class="sw-report-head"><b>${esc(report.title)}</b><span class="sw-pill ${report.source === 'nvidia' ? 'ok' : 'local'}">${esc(report.source === 'nvidia' ? 'NVIDIA' : 'local fallback')}</span></div><pre>${esc(report.text)}</pre></div>`
      : '<div class="sw-empty">No CEO report yet. Ask Arman for a live company status report grounded in the shared task system.</div>';
    const roomCards = snap.rooms.map((r) => {
      const leads = r.leads.map((l) => `<span class="sw-lead${l.present ? ' is-present' : ''}" title="${esc(l.title)}">${esc(l.name)}${l.present ? ' · in room' : ''}</span>`).join('');
      return `<article class="sw-room-card">
        <div class="sw-room-card-head"><b>${esc(r.name)}</b><span class="sw-pill ${r.present.length ? 'ok' : 'idle'}">${r.present.length ? 'active' : 'away'}</span></div>
        <p>${esc(r.tagline)}</p>
        <div class="sw-leads">${leads || '<span class="sw-muted">Supporting cast only</span>'}</div>
        <button type="button" class="sw-btn small" data-sw-action="room" data-room="${esc(r.id)}">Enter room</button>
      </article>`;
    }).join('');
    const prio = snap.priorities.map((p) => `<li><span class="sw-num">${esc(p.id)}</span> ${esc(p.title)} <em>${esc(p.owner)}</em></li>`).join('');
    return `
      <section class="sw-section">
        <div class="sw-section-head"><h3>Company briefing</h3><button type="button" class="sw-btn primary small" data-sw-action="company-report">${report ? 'Refresh CEO report' : 'Ask CEO for report'}</button></div>
        <p class="sw-quote">${esc(snap.vision)}</p>
        <p class="sw-muted">${esc(snap.mission)}</p>
        ${reportHtml}
      </section>
      <section class="sw-section">
        <h3>Shared priorities</h3>
        <ul class="sw-list">${prio}</ul>
        <div class="sw-inline-stats">
          <span><b>${snap.tasks.total}</b> shared tasks</span><span><b>${snap.tasks.completed}</b> completed</span><span><b>${snap.tasks.open}</b> open</span><span><b>${snap.knowledge.count}</b> findings</span>
        </div>
      </section>
      <section class="sw-section">
        <h3>Six rooms, one building</h3>
        <div class="sw-room-grid">${roomCards}</div>
      </section>
      <section class="sw-section sw-muted">
        <h3>How the shared memory works</h3>
        <p>Every specialist reads the same company facts through a role-scoped slice: the CEO sees everything, Finance sees the budget, Growth sees market and customers, R&amp;D sees products and resources. Personal chat memory stays private to each NPC and never becomes shared company data.</p>
      </section>`;
  }

  /* ---------------- Team ---------------- */
  _teamHtml(snap) {
    const cards = snap.staff.map((p) => {
      const task = p.currentTask ? `<div class="sw-task-mini"><span class="sw-pill ${pillClass(p.currentTask.status)}">${esc(statusLabel(p.currentTask.status))}</span> ${esc(p.currentTask.title)}</div>` : '<div class="sw-muted">No open task — ready for the next brief.</div>';
      return `<article class="sw-team-card">
        <div class="sw-team-head"><div><b>${esc(p.name)}</b><span class="sw-model">${esc(p.persona && p.persona.model ? p.persona.model : '')}</span></div><span class="sw-pill ${p.present ? 'ok' : 'idle'}">${p.present ? 'in room' : 'not in this room'}</span></div>
        <div class="sw-team-title">${esc(p.title)} · ${esc(p.roomName)}</div>
        <p>${esc(p.expertise.slice(0, 3).join(' · '))}</p>
        <div class="sw-team-meta"><span>Voice: ${esc(p.voice.style)}</span><span>Private memory: ${p.memory.facts} facts / ${p.memory.turns} turns</span></div>
        ${task}
        <div class="sw-card-actions">
          <button type="button" class="sw-btn small primary" data-sw-action="chat" data-role="${esc(p.id)}">Talk</button>
          <button type="button" class="sw-btn small" data-sw-action="task-for" data-role="${esc(p.id)}">Give task</button>
        </div>
      </article>`;
    }).join('');
    return `<section class="sw-section"><div class="sw-section-head"><h3>${snap.staff.length} specialists · 6 rooms</h3><span class="sw-pill ${snap.ai.configured ? 'ok' : 'local'}">${snap.ai.configured ? 'NVIDIA prompts + local fallback' : 'local deterministic fallback'}</span></div><div class="sw-team-grid">${cards}</div></section>`;
  }

  /* ---------------- Work ---------------- */
  _workflowHtml(snap) {
    const wf = snap.workflow;
    if (!wf) {
      return `<div class="sw-empty">No product decision in progress. Start the Pet website scenario or a custom idea below: the CEO commissions it, the Product Manager breaks it into room tasks, and every stage is a real TaskSystem task with evidence and an independent reviewer.</div>`;
    }
    const steps = (wf.completedSteps || []);
    const log = Array.isArray(wf.stageLog) ? wf.stageLog : [];
    const doneCount = log.length ? log.filter((s) => s.status === 'done').length : steps.filter((s) => !s.startsWith('dialogue:') && s !== 'brief' && s !== 'plan').length;
    const totalMain = log.length || 7;
    const pct = wf.status === 'completed' ? 100 : Math.min(100, Math.round((doneCount / totalMain) * 100));
    const latest = wf.reportId ? ((this.org.reports || []).find((r) => r.id === wf.reportId) || null) : null;
    const stageHtml = log.length ? `<ol class="sw-timeline">${log.map((s, i) => {
      const staff = STARTUP_STAFF_MAP[s.role];
      const room = STARTUP_WORLD_ROOMS.find((r) => r.id === s.room);
      const cls = s.status === 'done' ? 'ok' : s.status === 'failed' ? 'bad' : s.status === 'active' ? 'active' : 'idle';
      return `<li class="sw-stage ${esc(s.status)}${wf.activeStage === s.key ? ' is-active' : ''}" data-stage-key="${esc(s.key)}">
        <span class="sw-stage-num">${String(i + 1).padStart(2, '0')}</span>
        <div class="sw-stage-main">
          <b>${esc(s.title)}</b>
          <span>${esc(staff ? staff.name : (s.role || 'Leader'))}${staff ? ' · ' + esc(staff.startupTitle) : ''}${room ? ' · ' + esc(room.short) : ''}${s.taskId ? ' · ' + esc(s.taskId) : ''}${s.source ? ' · ' + esc(s.source) : ''}</span>
          ${s.summary ? `<p>${esc(s.summary)}</p>` : ''}
          ${s.detail ? `<em>${esc(s.detail)}</em>` : ''}
        </div>
        <span class="sw-pill ${cls}">${esc(statusLabel(s.status))}</span>
      </li>`;
    }).join('')}</ol>` : `<div class="sw-steps">${['research', 'spec', 'feasibility', 'development', 'finance', 'cs', 'report'].map((k) => `<span class="sw-step ${steps.includes(k) ? 'done' : (wf.status === 'running' ? 'pending' : 'todo')}">${esc(k)}</span>`).join('')}</div>`;
    const activeStage = wf.activeStage ? log.find((s) => s.key === wf.activeStage) : null;
    return `<div class="sw-workflow">
      <div class="sw-wf-head"><div><b>${esc(wf.title)}</b><span class="sw-muted">${esc(wf.id)}${wf.domain ? ' · ' + esc(wf.domain) : ''} · ${esc(statusLabel(wf.status))}</span></div><span class="sw-pill ${pillClass(wf.status)}">${esc(statusLabel(wf.status))}</span></div>
      <div class="sw-progress"><i style="width:${pct}%"></i></div>
      ${activeStage ? `<div class="sw-live-now"><span class="sw-live-dot" aria-hidden="true"></span><b>LIVE</b> ${esc(activeStage.title)} — ${esc(activeStage.detail || 'in progress')}</div>` : ''}
      ${stageHtml}
      <div class="sw-wf-meta"><span>${doneCount}/${totalMain} stages</span><span>${(wf.dialogues || []).length} cross-room dialogues</span><span>${esc(wf.reportSource ? (wf.reportSource === 'nvidia' ? 'NVIDIA' : 'local fallback') : '')}</span>${wf.live ? '<span>live scenario</span>' : ''}</div>
      ${wf.error ? `<div class="sw-error">${esc(wf.error)}</div>` : ''}
      ${latest ? `<div class="sw-report"><div class="sw-report-head"><b>${esc(latest.title)}</b><span class="sw-pill ${latest.source === 'nvidia' ? 'ok' : 'local'}">${esc(latest.source === 'nvidia' ? 'NVIDIA' : 'local fallback')}</span></div><pre>${esc(latest.text)}</pre></div>` : ''}
      ${['interrupted', 'failed'].includes(wf.status) ? '<button type="button" class="sw-btn primary small" data-sw-action="resume-workflow">Resume workflow from the saved tasks</button>' : ''}
    </div>`;
  }
  _workHtml(snap) {
    const staffOpts = STARTUP_STAFF.map((p) => `<option value="${esc(p.id)}"${this.taskDraft.role === p.id ? ' selected' : ''}>${esc(p.name)} — ${esc(p.startupTitle)}</option>`).join('');
    const tasks = snap.tasks.recent.slice().reverse().map((t) => {
      const who = STARTUP_STAFF_MAP[t.assignee];
      return `<div class="sw-task-row"><span class="sw-pill ${pillClass(t.status)}">${esc(statusLabel(t.status))}</span><div class="sw-task-main"><b>${esc(t.id)} · ${esc(t.title)}</b><span>${esc(who ? who.name : t.assignee || 'unassigned')} · ${t.deliverables} deliverables · ${t.evidence} evidence${t.parent ? ' · subtask of ' + esc(t.parent) : ''}</span></div></div>`;
    }).join('') || '<div class="sw-empty">No tasks yet in the shared TaskSystem.</div>';
    const events = (snap.events || []).slice(0, 8).map((e) => `<li><span class="sw-ev-type">${esc(e.type)}</span> ${esc(this._eventLine(e))}</li>`).join('') || '<li class="sw-muted">No events yet.</li>';
    const scenario = LIVE_SCENARIOS[0];
    const running = !!(snap.workflowRunning || this.scenarioRunning);
    return `
      <section class="sw-section sw-scenario-card">
        <div class="sw-section-head"><h3>Live startup scenario</h3><span class="sw-pill ${running ? 'active' : 'idle'}">${running ? 'live' : 'ready'}</span></div>
        <b>${esc(scenario.title)}</b>
        <p>${esc(scenario.brief)}</p>
        <div class="sw-scenario-facts"><span>Idea → launch decision</span><span>6 rooms · 9 specialists</span><span>Real tasks + evidence</span></div>
        <button type="button" class="sw-btn primary" data-sw-action="run-scenario"${running ? ' disabled' : ''}>${running ? 'Live scenario running…' : 'Run live scenario — from zero to launch'}</button>
      </section>
      <section class="sw-section">
        <div class="sw-section-head"><h3>Product decision flow</h3></div>
        ${this._workflowHtml(snap)}
        <form class="sw-form sw-idea-form" data-sw-form="idea" autocomplete="off">
          <label for="swIdeaInput">New product decision brief</label>
          <input id="swIdeaInput" name="idea" type="text" maxlength="240" placeholder="e.g. Launch an AI onboarding concierge for paid pilots" value="${esc(this.ideaDraft)}">
          <button type="submit" class="sw-btn primary">Run six-room decision flow</button>
        </form>
      </section>
      <section class="sw-section">
        <h3>Give a task to a specialist</h3>
        <form class="sw-form sw-task-form" data-sw-form="task" autocomplete="off">
          <div class="sw-form-row"><label for="swTaskRole">Specialist</label><select id="swTaskRole" name="role">${staffOpts}</select></div>
          <div class="sw-form-row"><label for="swTaskTitle">Title</label><input id="swTaskTitle" name="title" type="text" maxlength="120" placeholder="e.g. Draft the pricing page positioning" value="${esc(this.taskDraft.title)}"></div>
          <div class="sw-form-row"><label for="swTaskBrief">Brief</label><input id="swTaskBrief" name="brief" type="text" maxlength="420" placeholder="What outcome do you need?" value="${esc(this.taskDraft.brief)}"></div>
          <label class="sw-check"><input type="checkbox" name="run"${this.taskDraft.run ? ' checked' : ''}> Execute now and report back</label>
          <button type="submit" class="sw-btn primary">Assign task</button>
        </form>
        <div id="swTaskResult">${this.taskResultHtml}</div>
      </section>
      <section class="sw-section">
        <div class="sw-section-head"><h3>Shared task board</h3><span class="sw-muted">${snap.tasks.total} tasks · ${snap.tasks.completed} completed · ${snap.tasks.open} open</span></div>
        <div class="sw-tasks">${tasks}</div>
      </section>
      <section class="sw-section">
        <h3>Live organisation events</h3>
        <ul class="sw-events">${events}</ul>
      </section>`;
  }
  _eventLine(e) {
    if (e.type === 'task.transferred') return `${e.title || e.taskId}: ${e.from || '?'} → ${e.to}${e.note ? ' (' + e.note + ')' : ''}`;
    if (e.type === 'task.completed') return `${e.name || e.role || ''} completed ${e.taskId || ''}${e.title ? ' · ' + e.title : ''}`;
    if (e.type === 'task.assigned') return `${e.name || e.role || ''} ← ${e.title || e.taskId || ''}${e.by ? ' (by ' + e.by + ')' : ''}`;
    if (e.type === 'dialogue.completed') return `${(e.participants || []).join(' ↔ ')} · ${e.topic}${e.inRoom ? ' (in room)' : ''}`;
    if (e.type === 'report.created') return `${e.kind || 'report'} ${e.reportId || ''} (${e.source || 'local'})`;
    if (e.type === 'npc.chat') return `${e.name || e.role} replied (${e.source || 'local'})`;
    if (e.type === 'workflow.started' || e.type === 'workflow.completed' || e.type === 'workflow.failed' || e.type === 'workflow.resumed' || e.type === 'workflow.planned') return `${e.workflowId || ''} ${e.title || ''} ${e.error ? '· ' + e.error : ''}`.trim();
    if (e.type === 'decision.recorded') return `${e.decisionId || ''} ${e.title || ''}`.trim();
    if (e.type === 'knowledge.published') return `${e.knowledgeId || ''} ${e.title || ''}`;
    if (e.type === 'task.started') return `${e.name || e.role || ''} started ${e.taskId || ''}${e.title ? ' · ' + e.title : ''}`;
    if (e.type === 'scenario.stage') return `${e.title || e.stage}: ${e.status}${e.role ? ' · ' + e.role : ''}${e.source ? ' (' + e.source + ')' : ''}${e.error ? ' · ' + e.error : ''}`;
    return e.detail || e.title || e.taskId || '';
  }

  /* ---------------- Chat ---------------- */
  _chatHtml(snap) {
    const p = STARTUP_STAFF_MAP[this.selectedRole] || STARTUP_STAFF[0];
    const hist = this.org.chatHistory(p.id);
    const msgs = hist.map((t) => `<div class="sw-msg ${t.who === 'user' ? 'user' : 'npc'}"><span class="sw-msg-who">${t.who === 'user' ? 'You' : esc(p.name.split(' ')[0])}</span>${esc(t.text)}</div>`).join('');
    const pending = this.chatPending && this.pendingRole === p.id ? `<div class="sw-msg npc thinking"><span class="sw-msg-who">${esc(p.name.split(' ')[0])}</span>Thinking${snap.ai.configured ? ' with NVIDIA…' : ' with the local specialist…'}</div>` : '';
    const room = STARTUP_WORLD_ROOMS.find((r) => r.id === p.startupRoom) || {};
    const mem = this.org.memSummary(p.id);
    const quick = p.id === 'ceo' ? ['Give me the company status report', 'What is your current priority?', 'Ask marketing to research paid pilot demand'] : ['What are you working on?', 'What do you remember about me?'];
    return `
      <div class="sw-chat-head">
        <div class="sw-chat-avatar" aria-hidden="true">${esc(p.name.split(' ').map((x) => x[0]).slice(0, 2).join(''))}</div>
        <div class="sw-chat-who"><b>${esc(p.name)}</b><span>${esc(p.startupTitle)} · ${esc(room.short || p.startupRoom)}</span><span class="sw-voice">Voice: ${esc(p.voice.style)}${this.ttsOn ? ' · speech on' : ' · speech off'}</span></div>
        <button type="button" class="sw-btn small" data-sw-action="team" title="Choose another specialist">Team</button>
      </div>
      <div class="sw-chat-context"><span class="sw-pill local">Private memory: ${mem.facts.length} fact${mem.facts.length === 1 ? '' : 's'}</span><span>Reads shared: ${esc(this.org.allowedSections(p.id).join(', '))}</span></div>
      <div class="sw-chat-log" id="swChatLog" aria-live="polite">${msgs || '<div class="sw-empty">Say hello to ' + esc(p.name.split(' ')[0]) + '. This conversation is private to ' + esc(p.name.split(' ')[0]) + '; shared company facts come from the organisation brain.</div>'}${pending}</div>
      <div class="sw-quick">${quick.map((q) => `<button type="button" data-sw-action="quick" data-text="${esc(q)}">${esc(q)}</button>`).join('')}</div>
      <form class="sw-form sw-chat-form" data-sw-form="chat" autocomplete="off">
        <input id="swChatInput" name="message" type="text" maxlength="800" placeholder="Message ${esc(p.name.split(' ')[0])}…" aria-label="Message ${esc(p.name)}"${this.chatPending ? ' disabled' : ''}>
        <button type="submit" class="sw-btn primary"${this.chatPending ? ' disabled' : ''}>Send</button>
      </form>
      <div class="sw-chat-foot"><label class="sw-check"><input type="checkbox" id="swTtsToggle"${this.ttsOn ? ' checked' : ''}> Speak replies aloud</label><span class="sw-muted">${esc((snap.voice && snap.voice.note) || '')}</span></div>`;
  }
  _refreshChatHeader(snap) {
    // Only the header/context can change while a chat is open; leave the input
    // and transcript alone so typing is never interrupted.
    const log = $id('swChatLog');
    if (log && this.chatPending && !log.querySelector('.thinking')) {
      const p = STARTUP_STAFF_MAP[this.selectedRole] || STARTUP_STAFF[0];
      const el = document.createElement('div'); el.className = 'sw-msg npc thinking';
      el.innerHTML = `<span class="sw-msg-who">${esc(p.name.split(' ')[0])}</span>Thinking…`;
      log.appendChild(el); this._scrollChat();
    }
  }
  _scrollChat() { const log = $id('swChatLog'); if (log) log.scrollTop = log.scrollHeight; }

  /* ---------------- event handling ---------------- */
  _onClick(ev) {
    const tabBtn = ev.target.closest('[data-sw-tab]');
    if (tabBtn) { this.setTab(tabBtn.dataset.swTab); return; }
    const btn = ev.target.closest('[data-sw-action]');
    if (!btn) return;
    const action = btn.dataset.swAction;
    if (action === 'close') { this.closePanel(); return; }
    if (action === 'room') { const room = btn.dataset.room; if (this.opts.onSwitchRoom) this.opts.onSwitchRoom(room); return; }
    if (action === 'chat') { this.selectRole(btn.dataset.role); return; }
    if (action === 'team') { this.setTab('team'); return; }
    if (action === 'task-for') { this.taskDraft.role = btn.dataset.role || this.taskDraft.role; this.selectedRole = this.taskDraft.role; this.tab = 'work'; this.render(); const el = $id('swTaskTitle'); if (el) el.focus(); return; }
    if (action === 'company-report') { this._runCompanyReport(btn); return; }
    if (action === 'retry-ai') { btn.disabled = true; btn.textContent = 'Checking…'; this.org.initAI().then(() => this.render()); return; }
    if (action === 'resume-workflow') { btn.disabled = true; btn.textContent = 'Resuming…'; this.org.resumeWorkflow({ fast: false }).then(() => this.render()); return; }
    if (action === 'run-scenario') {
      if (this.scenarioRunning) return;
      this.scenarioRunning = true; this.tab = 'work'; this.render();
      const p = this.org.runLiveScenario(null, {
        pauseMs: 1000,
        onStage: (st) => {
          if (st && st.status === 'active' && st.room && this.opts.onSwitchRoom) {
            try { this.opts.onSwitchRoom(st.room); } catch (e) { /* room switching must not stop the scenario */ }
          }
        }
      });
      Promise.resolve(p).catch(() => null).then(() => { this.scenarioRunning = false; if (this.tab === 'work') this.render(); });
      return;
    }
    if (action === 'quick') { const text = btn.dataset.text; if (text) this._sendChat(text); return; }
  }

  _onInput(ev) {
    const t = ev.target;
    if (!t) return;
    if (t.id === 'swIdeaInput') this.ideaDraft = t.value;
    else if (t.id === 'swTaskTitle') this.taskDraft.title = t.value;
    else if (t.id === 'swTaskBrief') this.taskDraft.brief = t.value;
  }

  _onChange(ev) {
    const t = ev.target;
    if (!t) return;
    if (t.id === 'swTtsToggle') { this.ttsOn = !!t.checked; this.render(); return; }
    if (t.id === 'swTaskRole') { this.taskDraft.role = t.value; return; }
    if (t.name === 'run') { this.taskDraft.run = !!t.checked; return; }
  }

  async _onSubmit(ev) {
    const form = ev.target.closest('form[data-sw-form]');
    if (!form) return;
    ev.preventDefault();
    if (form.dataset.swForm === 'idea') {
      const input = form.querySelector('input[name="idea"]'); const idea = (input ? input.value : this.ideaDraft || '').trim();
      if (!idea) { if (input) input.focus(); return; }
      this.ideaDraft = '';
      const btn = form.querySelector('button[type="submit"]'); if (btn) { btn.disabled = true; btn.textContent = 'Starting…'; }
      this.org.runProductDecision({ title: idea.length > 64 ? idea.slice(0, 64) + '…' : idea, brief: idea }, { fast: false }).catch(() => null);
      this.poll(); this.render();
      return;
    }
    if (form.dataset.swForm === 'task') {
      const role = form.querySelector('[name="role"]').value;
      const title = form.querySelector('[name="title"]').value.trim();
      const brief = form.querySelector('[name="brief"]').value.trim();
      const run = form.querySelector('[name="run"]').checked;
      this.taskDraft = { role, title, brief, run };
      if (!title && !brief) { const el = form.querySelector('[name="title"]'); if (el) el.focus(); return; }
      const btn = form.querySelector('button[type="submit"]'); if (btn) { btn.disabled = true; btn.textContent = run ? 'Assigning & running…' : 'Assigning…'; }
      const res = await this.org.assignTask(role, { title: title || brief, brief: brief || title }, { run, requestedBy: 'visitor via HQ', fast: true });
      this.taskDraft.title = ''; this.taskDraft.brief = '';
      this.taskResultHtml = res.ok
        ? `<div class="sw-result ok"><b>${esc(res.name)}</b> · task ${esc(res.task.id)} · <span class="sw-pill ${pillClass(res.task.status)}">${esc(statusLabel(res.task.status))}</span>\n<pre>${esc(capText(res.text, 520))}</pre></div>`
        : `<div class="sw-result bad">${esc(res.error || 'The task could not be assigned.')}</div>`;
      this.render();
      return;
    }
    if (form.dataset.swForm === 'chat') {
      const input = form.querySelector('input[name="message"]'); const text = (input ? input.value : '').trim();
      if (text) this._sendChat(text);
    }
  }

  async _runCompanyReport(btn) {
    if (btn) { btn.disabled = true; btn.textContent = 'Asking Arman…'; }
    const res = await this.org.chat('ceo', 'Give me the company status report', { silent: true });
    this.render();
    if (res && res.ok && this.ttsOn) { this.org.speak('ceo', res.text).catch(() => null); }
  }

  async _sendChat(text) {
    const msg = String(text || '').trim(); if (!msg || this.chatPending) return;
    const role = this.selectedRole;
    this.chatPending = true; this.pendingRole = role;
    // Show the visitor's message immediately, then wait for the real reply.
    const p = this.org.chat(role, msg);
    this.render();
    let res = null;
    try { res = await p; } catch (e) { res = { ok: false, error: String(e && e.message ? e.message : e) }; }
    this.chatPending = false; this.pendingRole = null;
    if (this.tab === 'chat') this.render(); else this.poll();
    if (res && res.ok && this.ttsOn) { this.org.speak(role, res.text).catch(() => null); }
    if (res && !res.ok) {
      const log = $id('swChatLog'); if (log) { const el = document.createElement('div'); el.className = 'sw-msg npc'; el.textContent = 'Something went wrong: ' + res.error; log.appendChild(el); this._scrollChat(); }
    }
  }
}

function capText(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

export { STARTUP_STAFF };
