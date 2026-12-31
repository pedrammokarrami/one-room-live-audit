export class UI {
  constructor(callbacks = {}) {
    this.cb = callbacks;
    this.el = {};
    this.identity = null; this.deptId = 'all';
    this.joystick = { x: 0, y: 0, active: false };
    this.captured = false;
    this.veilTimer = null; this.toastTimer = null; this.promptSpec = null;
    this.inspectorSpec = null; this._inspectorTimer = null;
    this.coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    this.mobile = false;
    this._cache();
    this._bind();
    this._setupJoystick();
    this._onResize();
  }

  _cache() {
    const ids = ['hud', 'gate', 'enterBtn', 'loadBar', 'loadStatus', 'gateCopy', 'identityNav', 'brandSub', 'cinematicBtn', 'helpBtn', 'debugBtn', 'debugOverlay', 'debugStats', 'qualityBtn', 'qualityLabel', 'chapter', 'chapterIndex', 'chapterKicker', 'chapterTitle', 'chapterSub', 'inspector', 'inspectorClose', 'inspectorKicker', 'inspectorTitle', 'inspectorDesc', 'inspectorMetrics', 'inspectorStatus', 'engageBtn', 'inspectCloseBtn', 'interactPrompt', 'interactBtn', 'promptKey', 'promptLabel', 'promptVerb', 'toast', 'dockOverline', 'dockCount', 'dockHint', 'deptList', 'moveHint', 'joystick', 'joystickKnob', 'lookTip', 'crosshair', 'veil', 'veilKicker', 'veilTitle', 'veilSub', 'veilBar', 'helpPanel', 'helpClose', 'helpDone', 'fatalError',
      'sceneBtn', 'sceneClock', 'studioPanel', 'studioClose', 'timeRange', 'timeClock', 'timeQuick', 'volumeRange', 'audioState', 'muteBtn', 'presetName', 'presetSave', 'shareLink', 'presetList', 'bulletTimeBtn', 'eyeAdaptBtn', 'helpTourBtn', 'helpReviewBtn', 'helpCharacterLabBtn', 'helpValidationBtn',
      'tourHud', 'tourKicker', 'tourTitle', 'tourSub', 'tourPrev', 'tourNext', 'tourExit', 'tourDots'];
    for (const id of ids) this.el[id] = document.getElementById(id);
  }

  _bind() {
    const e = this.el;
    e.enterBtn.addEventListener('click', () => { if (this.cb.onEnter) this.cb.onEnter(); });
    e.cinematicBtn.addEventListener('click', () => { if (this.cb.onCinematic) this.cb.onCinematic(); });
    if (e.qualityBtn) e.qualityBtn.addEventListener('click', () => { if (this.cb.onQualityCycle) this.cb.onQualityCycle(); });
    if (e.debugBtn) e.debugBtn.addEventListener('click', () => { if (this.cb.onDebug) this.cb.onDebug(); });
    e.helpBtn.addEventListener('click', () => this.openHelp());
    e.helpClose.addEventListener('click', () => this.closeHelp());
    e.helpDone.addEventListener('click', () => this.closeHelp());
    e.helpPanel.addEventListener('click', (ev) => { if (ev.target === e.helpPanel) this.closeHelp(); });
    if (e.helpTourBtn) e.helpTourBtn.addEventListener('click', () => { this.closeHelp(); if (this.cb.onTour) this.cb.onTour(); });
    if (e.helpReviewBtn) e.helpReviewBtn.addEventListener('click', () => { this.closeHelp(); if (this.cb.onReviewDesk) this.cb.onReviewDesk(); });
    if (e.helpCharacterLabBtn) e.helpCharacterLabBtn.addEventListener('click', () => { this.closeHelp(); if (this.cb.onCharacterLab) this.cb.onCharacterLab(); });
    if (e.helpValidationBtn) e.helpValidationBtn.addEventListener('click', () => { this.closeHelp(); if (this.cb.onValidation) this.cb.onValidation(); });
    if (e.sceneBtn) e.sceneBtn.addEventListener('click', () => this.toggleStudio());
    if (e.studioClose) e.studioClose.addEventListener('click', () => this.closeStudio());
    if (e.bulletTimeBtn) e.bulletTimeBtn.addEventListener('click', () => { if (this.cb.onBulletTime) this.cb.onBulletTime(); });
    if (e.eyeAdaptBtn) e.eyeAdaptBtn.addEventListener('click', () => { if (this.cb.onEyeAdapt) this.cb.onEyeAdapt(); });
    if (e.timeRange) e.timeRange.addEventListener('input', () => { if (this.cb.onTimeChange) this.cb.onTimeChange(parseFloat(e.timeRange.value)); });
    if (e.timeQuick) e.timeQuick.addEventListener('click', (ev) => {
      const b = ev.target && ev.target.closest ? ev.target.closest('button[data-hour]') : null;
      if (b && this.cb.onTimeChange) this.cb.onTimeChange(parseFloat(b.dataset.hour));
    });
    if (e.volumeRange) e.volumeRange.addEventListener('input', () => { if (this.cb.onVolume) this.cb.onVolume(parseFloat(e.volumeRange.value)); });
    if (e.muteBtn) e.muteBtn.addEventListener('click', () => { if (this.cb.onMuteToggle) this.cb.onMuteToggle(); });
    if (e.presetSave) e.presetSave.addEventListener('click', () => { if (this.cb.onPresetSave) this.cb.onPresetSave(e.presetName ? e.presetName.value : ''); });
    if (e.presetName) e.presetName.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && this.cb.onPresetSave) { ev.preventDefault(); this.cb.onPresetSave(e.presetName.value); } });
    if (e.shareLink) e.shareLink.addEventListener('click', () => { if (this.cb.onShare) this.cb.onShare(); });
    if (e.presetList) e.presetList.addEventListener('click', (ev) => {
      const b = ev.target && ev.target.closest ? ev.target.closest('button[data-act]') : null;
      if (!b) return;
      const id = b.dataset.id;
      if (b.dataset.act === 'load' && this.cb.onPresetLoad) this.cb.onPresetLoad(id);
      else if (b.dataset.act === 'rename' && this.cb.onPresetRename) this.cb.onPresetRename(id);
      else if (b.dataset.act === 'delete' && this.cb.onPresetDelete) this.cb.onPresetDelete(id);
    });
    if (e.tourPrev) e.tourPrev.addEventListener('click', () => { if (this.cb.onTourPrev) this.cb.onTourPrev(); });
    if (e.tourNext) e.tourNext.addEventListener('click', () => { if (this.cb.onTourNext) this.cb.onTourNext(); });
    if (e.tourExit) e.tourExit.addEventListener('click', () => { if (this.cb.onTourExit) this.cb.onTourExit(); });
    e.inspectorClose.addEventListener('click', () => this.closeInspector(true));
    e.inspectCloseBtn.addEventListener('click', () => this.closeInspector(true));
    e.engageBtn.addEventListener('click', () => { if (this.cb.onEngage && this.inspectorSpec) this.cb.onEngage(this.inspectorSpec); });
    e.interactBtn.addEventListener('click', () => { if (this.cb.onInteract) this.cb.onInteract(); });
    window.addEventListener('resize', () => this._onResize());
    window.addEventListener('orientationchange', () => setTimeout(() => this._onResize(), 250));
  }

  _onResize() {
    const m = this.coarse || window.innerWidth < 900;
    this.mobile = m;
    document.body.classList.toggle('mobile', m);
    if (this.promptSpec) this.setPrompt(this.promptSpec);
    this._syncTopbarMetrics();
    this._syncDockEdges();
  }

  /* The Command Center pill floats under the top bar; on a phone the top bar can
     change height (wrapped controls, font scaling), so its offset is measured
     from the real bar instead of a fixed number and can never cover the
     identity rail. */
  _syncTopbarMetrics() {
    try {
      const tb = document.querySelector('.topbar');
      if (!tb) return;
      const bottom = Math.round(tb.getBoundingClientRect().bottom);
      if (bottom > 0) document.documentElement.style.setProperty('--hud-topbar-bottom', bottom + 'px');
    } catch (e) { /* noop */ }
  }

  /* Edge fades on the department strip tell the visitor there is more to the
     right or left instead of letting a button be cut in half. */
  _syncDockEdges() {
    const list = this.el && this.el.deptList;
    if (!list) return;
    const overflow = list.scrollWidth - list.clientWidth > 3;
    const left = overflow && list.scrollLeft > 3;
    const right = overflow && list.scrollLeft < list.scrollWidth - list.clientWidth - 3;
    list.classList.toggle('is-overflow-left', left);
    list.classList.toggle('is-overflow-right', right);
  }

  _revealDock(active, smooth) {
    const list = this.el && this.el.deptList;
    if (!list || !active) return;
    const lr = list.getBoundingClientRect(), ar = active.getBoundingClientRect();
    const pad = 14;
    let delta = 0;
    if (ar.right > lr.right - 8) delta = ar.right - lr.right + pad;
    else if (ar.left < lr.left + 8) delta = ar.left - lr.left - pad;
    if (delta && list.scrollTo) {
      try { list.scrollTo({ left: Math.max(0, list.scrollLeft + delta), behavior: smooth ? 'smooth' : 'auto' }); }
      catch (e) { list.scrollLeft = Math.max(0, list.scrollLeft + delta); }
    }
    this._syncDockEdges();
  }

  /* ---------- Gate & loading ---------- */
  setLoading(progress, label) {
    const p = Math.max(0, Math.min(1, progress));
    if (this.el.loadBar) this.el.loadBar.style.width = Math.round(p * 100) + '%';
    if (label && this.el.loadStatus) this.el.loadStatus.textContent = label;
  }
  setReady() {
    this.setLoading(1, 'The room is ready');
    this.el.enterBtn.disabled = false;
    this.el.enterBtn.classList.add('is-ready');
  }
  setGateStatus(text) { if (this.el.loadStatus) this.el.loadStatus.textContent = text; }
  hideGate() {
    this.el.gate.classList.add('is-out');
    this.el.hud.classList.remove('is-hidden');
    setTimeout(() => { this.el.gate.style.display = 'none'; }, 1350);
    setTimeout(() => { const mh = this.el.moveHint; if (mh) mh.classList.add('is-faded'); const lt = this.el.lookTip; if (lt) lt.classList.add('is-faded'); }, 11000);
  }
  showFatal(message) {
    const f = this.el.fatalError; if (!f) return;
    f.textContent = message; f.classList.remove('is-hidden');
  }

  /* ---------- Navigation ---------- */
  /* The quality chip always states the profile that is actually rendering,
     including the reason it was chosen and what that profile includes. */
  setQuality(report) {
    if (!report || !this.el.qualityBtn) return;
    const btn = this.el.qualityBtn;
    this.qualityReport = report;
    btn.dataset.profile = report.id;
    if (this.el.qualityLabel) this.el.qualityLabel.textContent = report.label;
    btn.title = report.label + ' quality — ' + report.detail +
      '\n' + report.reason +
      (report.degraded ? '\nReduced automatically to hold frame rate.' : '') +
      '\nTap to change';
    btn.setAttribute('aria-label', 'Rendering quality: ' + report.label + '. Tap to change.');
  }

  setDebug(on) {
    const e = this.el;
    if (e.debugOverlay) e.debugOverlay.classList.toggle('is-hidden', !on);
    if (e.debugStats) e.debugStats.classList.toggle('is-hidden', !on);
    if (e.debugBtn) e.debugBtn.classList.toggle('is-on', !!on);
    this.debugOn = !!on;
  }

  setupIdentityNav(identities) {
    const nav = this.el.identityNav; nav.innerHTML = '';
    identities.forEach(id => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'identity-btn'; b.dataset.id = id.id;
      b.setAttribute('aria-label', 'Switch to ' + id.name);
      b.innerHTML = `<span class="id-roman">${id.roman}</span><span class="id-name">${id.navLabel}</span>`;
      b.addEventListener('click', () => { if (this.cb.onIdentity) this.cb.onIdentity(id.id); });
      nav.appendChild(b);
    });
    this._syncTopbarMetrics();
  }

  _applyTheme(identity) {
    const r = document.documentElement.style;
    r.setProperty('--accent', identity.accent);
    r.setProperty('--accent-soft', identity.accentSoft);
    r.setProperty('--accent-rgb', identity.accentRgb);
    document.querySelector('meta[name="theme-color"]').setAttribute('content', '#0b0c10');
  }

  setIdentity(identity, deptId = 'all') {
    this.identity = identity; this.deptId = deptId || 'all';
    this._applyTheme(identity);
    const nav = this.el.identityNav;
    Array.from(nav.children).forEach(b => b.classList.toggle('is-active', b.dataset.id === identity.id));
    this.el.brandSub.textContent = identity.overline;
    this.el.dockOverline.textContent = identity.overline;
    this.el.dockCount.textContent = `${identity.depts.length} ${identity.deptWord}`;
    this.el.dockHint.textContent = 'Select a destination to transform the room';
    this._buildDock(identity, this.deptId);
    this.setChapter(identity, this.deptId === 'all' ? null : identity.depts.find(d => d.id === this.deptId));
    this._syncTopbarMetrics();
  }

  _buildDock(identity, activeId) {
    const list = this.el.deptList; list.innerHTML = '';
    const add = (id, num, name, title) => {
      const b = document.createElement('button'); b.type = 'button';
      b.className = 'dept-btn' + (id === 'all' ? ' is-all' : '') + (id === activeId ? ' is-active' : '');
      b.dataset.id = id; b.title = title || name;
      b.innerHTML = `<span class="dept-num">${num}</span><span class="dept-name">${name}</span>`;
      b.addEventListener('click', () => {
        if (id === 'all') { if (this.cb.onDepartment) this.cb.onDepartment('all'); }
        else if (this.cb.onDepartment) this.cb.onDepartment(id);
      });
      list.appendChild(b);
    };
    add('all', '00', 'All', identity.allTitle + ' — see every ' + identity.deptWord.replace(/s$/, ''));
    identity.depts.forEach(d => add(d.id, d.num, d.short, `${d.name} — ${d.tagline}`));
    if (!this._dockScrollBound) {
      this._dockScrollBound = true;
      list.addEventListener('scroll', () => this._syncDockEdges(), { passive: true });
    }
    this._revealDock(list.querySelector('.is-active'), false);
  }

  setActiveDepartment(deptId) {
    this.deptId = deptId || 'all';
    const list = this.el.deptList;
    Array.from(list.children).forEach(b => b.classList.toggle('is-active', b.dataset.id === this.deptId));
    const identity = this.identity;
    const dept = this.deptId === 'all' ? null : identity.depts.find(d => d.id === this.deptId);
    this.setChapter(identity, dept);
    this._revealDock(list.querySelector('.is-active'), true);
  }

  setChapter(identity, dept) {
    const e = this.el;
    if (!dept) {
      e.chapterIndex.textContent = identity.roman;
      e.chapterKicker.textContent = identity.chapterKicker;
      e.chapterTitle.textContent = identity.allTitle;
      e.chapterSub.textContent = identity.allSub;
    } else {
      e.chapterIndex.textContent = dept.num;
      e.chapterKicker.textContent = identity.name.toUpperCase();
      e.chapterTitle.textContent = dept.name;
      e.chapterSub.textContent = dept.tagline;
    }
    // Restart the editorial reveal: the title card is readable for a few
    // seconds, then fades so the room hero framing stays unobstructed.
    if (e.chapter) {
      e.chapter.classList.remove('is-reveal');
      void e.chapter.offsetWidth;
      e.chapter.classList.add('is-reveal');
    }
  }

  setNavBusy(busy) {
    this.el.identityNav.style.pointerEvents = busy ? 'none' : '';
    this.el.deptList.style.pointerEvents = busy ? 'none' : '';
    this.el.cinematicBtn.disabled = !!busy;
  }

  /* ---------- Scene controls: time, ambience, presets ---------- */
  setBulletTime(on) {
    this.bulletOn = !!on;
    if (this.el.bulletTimeBtn) {
      this.el.bulletTimeBtn.classList.toggle('is-on', this.bulletOn);
      this.el.bulletTimeBtn.setAttribute('aria-pressed', this.bulletOn ? 'true' : 'false');
    }
  }
  setEyeAdapt(on) {
    this.eyeOn = !!on;
    if (this.el.eyeAdaptBtn) {
      this.el.eyeAdaptBtn.classList.toggle('is-on', this.eyeOn);
      this.el.eyeAdaptBtn.setAttribute('aria-pressed', this.eyeOn ? 'true' : 'false');
    }
  }
  toggleStudio() { this.setStudioOpen(!this.studioOpen); }
  setStudioOpen(open) {
    this.studioOpen = !!open;
    if (this.el.studioPanel) this.el.studioPanel.classList.toggle('is-hidden', !this.studioOpen);
    if (this.el.sceneBtn) { this.el.sceneBtn.classList.toggle('is-on', this.studioOpen); this.el.sceneBtn.setAttribute('aria-expanded', this.studioOpen ? 'true' : 'false'); }
  }
  closeStudio() { this.setStudioOpen(false); }
  setTimeUI(hour) {
    const h = ((Number(hour) % 24) + 24) % 24;
    const hh = Math.floor(h), mm = Math.round((h - hh) * 60);
    const label = String(hh).padStart(2, '0') + ':' + String(mm === 60 ? 0 : mm).padStart(2, '0');
    if (this.el.sceneClock) this.el.sceneClock.textContent = label;
    if (this.el.timeClock) this.el.timeClock.textContent = label + this._timeWord(h);
    if (this.el.timeRange) this.el.timeRange.value = String(h.toFixed(2));
  }
  _timeWord(h) {
    if (h < 5) return ' · Night';
    if (h < 8) return ' · Morning';
    if (h < 11) return ' · Morning';
    if (h < 15) return ' · Noon';
    if (h < 18.5) return ' · Golden hour';
    if (h < 20.5) return ' · Dusk';
    return ' · Night';
  }
  setAudioUI(snap) {
    if (!snap) return;
    const pct = Math.round((snap.volume || 0) * 100);
    if (this.el.audioState) this.el.audioState.textContent = snap.muted ? 'Muted' : ('On · ' + pct + '%');
    if (this.el.volumeRange) this.el.volumeRange.value = String(snap.volume || 0);
    if (this.el.muteBtn) { this.el.muteBtn.textContent = snap.muted ? 'Unmute ambience' : 'Mute ambience'; this.el.muteBtn.classList.toggle('is-on', !!snap.muted); }
  }
  setPresetList(list) {
    const box = this.el.presetList; if (!box) return;
    box.innerHTML = '';
    if (!list || !list.length) {
      const d = document.createElement('div'); d.className = 'preset-empty'; d.textContent = 'No saved rooms yet.'; box.appendChild(d); return;
    }
    list.forEach((p) => {
      const row = document.createElement('div'); row.className = 'preset-row';
      const name = document.createElement('span'); name.textContent = p.name; row.appendChild(name);
      const mk = (act, text) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.act = act; b.dataset.id = p.id; b.textContent = text; row.appendChild(b); };
      mk('load', 'Load'); mk('rename', 'Rename'); mk('delete', 'Del');
      box.appendChild(row);
    });
  }

  /* ---------- Guided tour HUD ---------- */
  setTourOpen(open) {
    this.tourOpen = !!open;
    if (this.el.tourHud) this.el.tourHud.classList.toggle('is-hidden', !this.tourOpen);
    document.body.classList.toggle('is-tour', this.tourOpen);
    if (this.el.cinematicBtn) {
      this.el.cinematicBtn.classList.toggle('is-on', this.tourOpen);
      const sp = this.el.cinematicBtn.querySelector('span'); if (sp) sp.textContent = this.tourOpen ? 'Exit Tour' : 'Cinematic';
    }
  }
  setTourStop(stop, index, total) {
    if (!stop) return;
    if (this.el.tourKicker) this.el.tourKicker.textContent = stop.kicker || 'GUIDED TOUR';
    if (this.el.tourTitle) this.el.tourTitle.textContent = stop.title || '';
    if (this.el.tourSub) this.el.tourSub.textContent = stop.sub || '';
    const dots = this.el.tourDots;
    if (dots) {
      if (dots.children.length !== total) {
        dots.innerHTML = '';
        for (let i = 0; i < total; i++) { const d = document.createElement('span'); d.className = 'tour-dot'; dots.appendChild(d); }
      }
      Array.from(dots.children).forEach((d, i) => {
        d.classList.toggle('is-active', i === index);
        d.classList.toggle('is-done', i < index);
      });
    }
  }

  /* ---------- Prompt / inspector / toast ---------- */
  setPrompt(spec) {
    this.promptSpec = spec || null;
    const wrap = this.el.interactPrompt;
    if (!spec) { wrap.classList.add('is-hidden'); return; }
    this.el.promptVerb.textContent = spec.verb || (this.mobile ? 'Tap to' : 'Inspect');
    this.el.promptLabel.textContent = spec.label || spec.title || '';
    this.el.promptKey.textContent = this.mobile ? '●' : 'E';
    wrap.classList.remove('is-hidden');
  }

  showInspector(spec, status) {
    this.inspectorSpec = spec;
    const e = this.el;
    e.inspectorKicker.textContent = (spec.kicker || 'OBJECT IN FOCUS').toUpperCase();
    e.inspectorTitle.textContent = spec.title || 'Inspection';
    e.inspectorDesc.textContent = spec.description || '';
    e.engageBtn.textContent = spec.actionLabel || 'Engage';
    const m = e.inspectorMetrics; m.innerHTML = '';
    (spec.metrics || []).forEach(met => {
      let label, value, meter;
      if (Array.isArray(met)) { label = met[0]; value = met[1]; meter = met[2]; }
      else { label = met.label; value = met.value; meter = met.meter; }
      const row = document.createElement('div'); row.className = 'metric-row';
      const l = document.createElement('span'); l.className = 'metric-label'; l.textContent = label;
      row.appendChild(l);
      if (typeof meter === 'number') {
        const mt = document.createElement('span'); mt.className = 'metric-meter'; const i = document.createElement('i'); i.style.setProperty('--v', Math.round(meter * 100) + '%'); mt.appendChild(i); row.appendChild(mt);
      }
      const v = document.createElement('span'); v.className = 'metric-value'; v.textContent = value; row.appendChild(v);
      m.appendChild(row);
    });
    e.inspectorStatus.textContent = status || '';
    e.inspector.classList.remove('is-hidden'); e.inspector.setAttribute('aria-hidden', 'false');
    document.body.classList.add('is-inspecting');
    if (this.cb.onInspectorOpen) this.cb.onInspectorOpen();
  }
  setInspectorStatus(text) { this.el.inspectorStatus.textContent = text || ''; }
  closeInspector(userInitiated) {
    this.el.inspector.classList.add('is-hidden'); this.el.inspector.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('is-inspecting');
    this.inspectorSpec = null;
    if (userInitiated && this.cb.onInspectorClose) this.cb.onInspectorClose();
  }
  isInspectorOpen() { return !this.el.inspector.classList.contains('is-hidden'); }

  toast(message, ms = 3200) {
    const t = this.el.toast; if (!t) return;
    t.innerHTML = message;
    t.classList.add('is-show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => t.classList.remove('is-show'), ms);
  }

  /* ---------- Veil ---------- */
  showVeil({ kicker = 'TRANSFORMATION', title = 'Reconfiguring', sub = 'The room is changing', duration = 1800 } = {}) {
    const e = this.el;
    e.veilKicker.textContent = kicker; e.veilTitle.textContent = title; e.veilSub.textContent = sub;
    e.veilBar.style.width = '0%';
    // restart the CSS sweep animation
    e.veil.classList.remove('is-active');
    void e.veil.offsetWidth;
    e.veil.classList.add('is-active');
    const start = performance.now();
    clearInterval(this.veilTimer);
    this.veilTimer = setInterval(() => {
      const p = Math.min(1, (performance.now() - start) / duration);
      e.veilBar.style.width = Math.round(p * 100) + '%';
      if (p >= 1) clearInterval(this.veilTimer);
    }, 60);
  }
  hideVeil() {
    clearInterval(this.veilTimer);
    this.el.veil.classList.remove('is-active');
  }

  /* ---------- Help ---------- */
  openHelp() { this.el.helpPanel.classList.remove('is-hidden'); if (this.cb.onHelpOpen) this.cb.onHelpOpen(); }
  closeHelp() { this.el.helpPanel.classList.add('is-hidden'); if (this.cb.onHelpClose) this.cb.onHelpClose(); }
  isHelpOpen() { return !this.el.helpPanel.classList.contains('is-hidden'); }

  /* ---------- Pointer capture / crosshair ---------- */
  setCaptured(captured) {
    this.captured = captured;
    this.el.crosshair.style.display = captured ? 'block' : 'none';
  }

  /* ---------- Touch joystick ---------- */
  _setupJoystick() {
    const joy = this.el.joystick, knob = this.el.joystickKnob; if (!joy) return;
    let pid = null, cx = 0, cy = 0, radius = 34;
    const setFromEvent = (ev) => {
      let dx = ev.clientX - cx, dy = ev.clientY - cy;
      const len = Math.hypot(dx, dy);
      if (len > radius) { dx = dx / len * radius; dy = dy / len * radius; }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.joystick.x = dx / radius; this.joystick.y = dy / radius; this.joystick.active = true;
    };
    joy.addEventListener('pointerdown', (ev) => {
      ev.preventDefault(); pid = ev.pointerId;
      try { joy.setPointerCapture(pid); } catch (e) { /* noop */ }
      const r = joy.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2; radius = r.width * 0.34;
      setFromEvent(ev);
    });
    joy.addEventListener('pointermove', (ev) => { if (pid !== null && ev.pointerId === pid) { ev.preventDefault(); setFromEvent(ev); } });
    const end = (ev) => {
      if (pid !== null && (!ev || ev.pointerId === pid)) {
        pid = null; this.joystick.x = 0; this.joystick.y = 0; this.joystick.active = false;
        knob.style.transform = 'translate(0px, 0px)';
      }
    };
    joy.addEventListener('pointerup', end); joy.addEventListener('pointercancel', end); joy.addEventListener('lostpointercapture', end);
  }
}
