/* =========================================================
   PEOPLE PANEL — a scrollable roster of everyone in the room

   The top-bar People button opens this sheet for any identity: every NPC in
   the active layout appears with a portrait drawn from their persona colours,
   their name and their job. Tapping a person shows their details, and a skill
   can be added to them (or an added one removed). The panel never invents
   people: it asks the room for the live cast through `getNpcs()`.
   ========================================================= */

const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeHex = (v, fallback) => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v).toLowerCase() : fallback);
const clamp01 = (v, fallback = 0.5) => { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : fallback; };
const hashInt = (s) => { let h = 2166136261 >>> 0; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h; };
const TRAITS = [
  ['curiosity', 'Curiosity'], ['focus', 'Focus'], ['sociability', 'Sociability'], ['diligence', 'Diligence'],
  ['precision', 'Precision'], ['creativity', 'Creativity'], ['empathy', 'Empathy']
];

/* A deterministic flat portrait from the person's authored persona (skin, hair,
   suit, accent, model and accessories). No external image is needed and every
   cast member looks like their own 3D avatar. */
export function portraitSvg(person) {
  const p = person || {};
  const persona = p.persona || {};
  const key = String(p.id || p.name || 'npc') + ':' + String(persona.model || '');
  const h = hashInt(key);
  const skin = safeHex(persona.skin, '#c99a76');
  const hair = safeHex(persona.hair, '#2a2018');
  const suit = safeHex(persona.suit, '#2f3a48');
  const accent = safeHex(persona.accent, '#f2c987');
  const model = String(persona.model || '');
  const female = /Female/i.test(model) || /\b(she|her|female|woman)\b/i.test(String(p.pronouns || ''));
  const accessories = Array.isArray(persona.accessories) ? persona.accessories : [];
  const glasses = accessories.includes('glasses');
  const headset = accessories.includes('headset');
  const hairStyle = female ? (h % 3) : (h % 2);
  const skinShade = shade(skin, -0.16);
  const hairShine = shade(hair, 0.22);
  const suitShade = shade(suit, 0.16);
  const bgA = shade(accent, -0.42), bgB = '#0d1016';
  const hairPath = female
    ? (hairStyle === 0
      ? `<path d="M24 44c-2-17 6-28 24-28s26 11 24 28c-2-8-6-15-12-18-7 4-18 5-27 2-4 4-7 9-9 16z" fill="${hair}"/>`
      : hairStyle === 1
        ? `<path d="M23 46c-1-19 7-30 25-30s26 11 25 30c-1-6-4-12-7-15-8 3-17 3-24 0-5-2-9-1-12 3-3 4-5 7-7 12z" fill="${hair}"/><path d="M20 46c-2 10-1 19 2 26h9c-4-8-5-17-4-25zM67 46c2 10 1 19-2 26h-9c4-8 5-17 4-25z" fill="${hair}"/>`
        : `<path d="M25 43c0-16 8-26 23-26s23 10 23 26c-2-6-5-11-9-14-7 4-19 4-28 1-4 3-7 8-9 13z" fill="${hair}"/><circle cx="69" cy="30" r="7" fill="${hair}"/>`)
    : (hairStyle === 0
      ? `<path d="M24 42c1-16 9-26 24-26s23 10 24 26c-3-9-8-14-13-16-7 2-16 2-22 0-5 2-10 7-13 16z" fill="${hair}"/>`
      : `<path d="M25 43c0-17 8-27 23-27 9 0 16 4 20 11-6-3-12-4-18-3-8 2-15 7-21 16-1 2-3 3-4 3z" fill="${hair}"/>`);
  const glassesSvg = glasses
    ? `<g fill="none" stroke="#101318" stroke-width="2" opacity="0.85"><rect x="30" y="43" width="14" height="9" rx="3"/><rect x="52" y="43" width="14" height="9" rx="3"/><path d="M44 47h8"/></g>`
    : '';
  const headsetSvg = headset
    ? `<g fill="none" stroke="${accent}" stroke-width="2.2"><path d="M25 46c0-16 9-26 23-26s23 10 23 26"/><rect x="21" y="43" width="7" height="13" rx="3" fill="${accent}" stroke="none"/><path d="M28 55c2 5 7 7 12 7"/></g>`
    : '';
  return `<svg viewBox="0 0 96 96" width="96" height="96" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="pg-${h}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="${bgA}"/><stop offset="1" stop-color="${bgB}"/>
      </linearGradient>
    </defs>
    <rect width="96" height="96" rx="22" fill="url(#pg-${h})"/>
    <circle cx="48" cy="40" r="30" fill="${accent}" opacity="0.12"/>
    <path d="M12 96c2-19 16-30 36-30s34 11 36 30z" fill="${suit}"/>
    <path d="M38 64l10 14 10-14c-3-1-6-2-10-2s-7 1-10 2z" fill="${suitShade}"/>
    <rect x="42" y="54" width="12" height="13" rx="5" fill="${skinShade}"/>
    <ellipse cx="48" cy="42" rx="20" ry="23" fill="${skin}"/>
    <path d="M28 46c0 12 8 21 20 21 6 0 11-2 15-6-4 2-8 3-13 1-8-3-11-9-11-16z" fill="${skinShade}" opacity="0.35"/>
    ${hairPath}
    <ellipse cx="40" cy="43" rx="2.6" ry="2" fill="#1a1410"/>
    <ellipse cx="56" cy="43" rx="2.6" ry="2" fill="#1a1410"/>
    <path d="M35 38c3-2 7-2 10-1M51 37c3-1 7-1 10 1" stroke="${hairShine}" stroke-width="2" stroke-linecap="round" fill="none"/>
    <path d="M43 54c3 2 7 2 10 0" stroke="${shade(skin, -0.4)}" stroke-width="2" stroke-linecap="round" fill="none"/>
    <path d="M32 66c5 5 11 7 16 7s11-2 16-7" stroke="${accent}" stroke-width="1.6" opacity="0.55" fill="none"/>
    ${glassesSvg}${headsetSvg}
  </svg>`;
}

function shade(hex, amt) {
  const h = safeHex(hex, '#888888').slice(1);
  const n = parseInt(h, 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const v = amt >= 0 ? c + (255 - c) * amt : c * (1 + amt);
    return Math.max(0, Math.min(255, Math.round(v)));
  });
  return '#' + ch.map((c) => c.toString(16).padStart(2, '0')).join('');
}

function listBlock(title, items) {
  const arr = Array.isArray(items) ? items.filter(Boolean) : [];
  if (!arr.length) return '';
  return `<section class="people-section"><h3>${esc(title)}</h3><ul class="people-bullets">${arr.slice(0, 8).map((x) => `<li>${esc(x)}</li>`).join('')}</ul></section>`;
}

export class PeoplePanel {
  constructor(opts = {}) {
    this.opts = opts;
    this.openState = false;
    this.selectedId = null;
    this.notice = '';
    this.photos = new Map();
    this.photoQueue = [];
    this.photoQueued = new Set();
    this.photoBusy = false;
    this.photoTimer = null;
    this.el = {
      btn: document.getElementById('peopleBtn'),
      panel: document.getElementById('peoplePanel'),
      close: document.getElementById('peopleClose'),
      title: document.getElementById('peopleTitle'),
      intro: document.getElementById('peopleIntro'),
      body: document.getElementById('peopleBody')
    };
    if (!this.el.btn || !this.el.panel || !this.el.body) return;
    this.el.btn.addEventListener('click', () => (this.openState ? this.close() : this.open()));
    if (this.el.close) this.el.close.addEventListener('click', () => this.close());
    this.el.panel.addEventListener('click', (ev) => { if (ev.target === this.el.panel) this.close(); });
    this.el.body.addEventListener('click', (ev) => this._onClick(ev));
    this.el.body.addEventListener('submit', (ev) => this._onSubmit(ev));
    document.addEventListener('keydown', (ev) => {
      if (ev.code === 'Escape' && this.openState) { ev.stopPropagation(); this.close(); }
    }, true);
  }

  isOpen() { return !!this.openState; }

  _people() {
    try {
      const list = this.opts.getNpcs ? this.opts.getNpcs() : [];
      if (!Array.isArray(list)) return [];
      for (const p of list) {
        if (!p || !p.id) continue;
        if (!p.photo) {
          const cached = this.photos.get(p.id) || (this.opts.getCachedPhoto ? this.opts.getCachedPhoto(p.id) : null);
          if (cached) { p.photo = cached; this.photos.set(p.id, cached); }
        }
      }
      return list;
    } catch (e) { return []; }
  }

  _placeholder(p, cls) {
    const initials = String(p.name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
    return `<span class="${cls}" aria-hidden="true">${esc(initials)}</span>`;
  }

  _photoHtml(p, cls) {
    if (p.photo) return `<img src="${esc(p.photo)}" alt="" draggable="false" />`;
    return this._placeholder(p, cls);
  }

  _queuePhotos(people) {
    if (!this.opts.renderPhoto) return;
    for (const p of people) {
      if (!p || !p.id || p.photo || this.photos.has(p.id) || this.photoQueued.has(p.id)) continue;
      this.photoQueue.push(p.id);
      this.photoQueued.add(p.id);
    }
    this._pumpPhotos();
  }

  _pumpPhotos() {
    if (this.photoBusy || !this.openState || !this.photoQueue.length) return;
    const id = this.photoQueue.shift();
    if (this.photos.has(id)) { this.photoQueued.delete(id); this._pumpPhotos(); return; }
    this.photoBusy = true;
    this.photoTimer = setTimeout(() => {
      this.photoTimer = null;
      let url = null;
      try { url = this.opts.renderPhoto ? this.opts.renderPhoto(id) : null; } catch (e) { url = null; }
      this.photoBusy = false;
      this.photoQueued.delete(id);
      if (url) { this.photos.set(id, url); this._applyPhoto(id, url); }
      if (this.openState) this._pumpPhotos();
      else { this.photoQueue = []; }
    }, 0);
  }

  _applyPhoto(id, url) {
    if (!this.el.body || !url) return;
    const nodes = this.el.body.querySelectorAll('[data-photo-id]');
    for (const el of nodes) {
      if (el.getAttribute('data-photo-id') !== id) continue;
      el.innerHTML = `<img src="${esc(url)}" alt="" draggable="false" />`;
    }
  }

  open() {
    if (!this.el.body) return;
    this.openState = true;
    this.selectedId = null;
    this.notice = '';
    this.el.panel.classList.remove('is-hidden');
    this.el.btn.classList.add('is-on');
    this.el.btn.setAttribute('aria-expanded', 'true');
    if (this.opts.onOpen) { try { this.opts.onOpen(); } catch (e) { /* noop */ } }
    this._renderList();
    if (this.el.close && this.el.close.focus) { try { this.el.close.focus({ preventScroll: true }); } catch (e) { /* noop */ } }
  }

  close() {
    if (!this.el.panel) return;
    this.openState = false;
    this.selectedId = null;
    this.photoQueue = [];
    this.photoQueued.clear();
    clearTimeout(this.photoTimer); this.photoTimer = null; this.photoBusy = false;
    this.el.panel.classList.add('is-hidden');
    this.el.btn.classList.remove('is-on');
    this.el.btn.setAttribute('aria-expanded', 'false');
    if (this.opts.onClose) { try { this.opts.onClose(); } catch (e) { /* noop */ } }
  }

  _renderList() {
    const people = this._people();
    this.el.title.textContent = 'People in this room';
    this.el.intro.textContent = people.length
      ? `${people.length} ${people.length === 1 ? 'person is' : 'people are'} here right now. Tap someone to see their details and skills.`
      : 'Nobody is standing in this room right now.';
    if (!people.length) {
      this.el.body.innerHTML = '<div class="people-empty">Enter the room and choose an enterprise to meet the team.</div>';
      return;
    }
    this.el.body.innerHTML = `<div class="people-list" role="list">${people.map((p) => {
      const skills = Array.isArray(p.skills) ? p.skills.length : 0;
      return `<button type="button" class="people-row" role="listitem" data-people-open="${esc(p.id)}" aria-label="${esc(p.name)} — ${esc(p.job)}">
        <span class="people-thumb" data-photo-id="${esc(p.id)}">${this._photoHtml(p, 'people-initials')}</span>
        <span class="people-meta">
          <span class="people-name">${esc(p.name)}</span>
          <span class="people-job">${esc(p.job)}</span>
          <span class="people-sub">${esc(p.room || 'This room')} · ${skills} ${skills === 1 ? 'skill' : 'skills'}</span>
        </span>
        <span class="people-arrow" aria-hidden="true">›</span>
      </button>`;
    }).join('')}</div>`;
    this._queuePhotos(people);
  }

  _find(id) { return this._people().find((p) => p.id === id) || null; }

  _renderDetail(id) {
    const p = this._find(id);
    if (!p) { this.selectedId = null; this._renderList(); return; }
    const skills = Array.isArray(p.skills) ? p.skills : [];
    const own = new Set((p.customSkills || []).map((s) => String(s).toLowerCase()));
    const persona = p.persona || {};
    const traits = TRAITS.map(([key, label]) => {
      const v = p.personality && p.personality[key];
      if (!Number.isFinite(Number(v))) return null;
      const pct = Math.round(clamp01(v) * 100);
      return `<div class="people-trait"><span>${esc(label)}</span><i><b style="width:${pct}%"></b></i><em>${pct}%</em></div>`;
    }).filter(Boolean).join('');
    const notice = this.notice ? `<div class="people-notice" role="status">${esc(this.notice)}</div>` : '';
    const total = this._people().length;
    this.el.title.textContent = 'People in this room';
    this.el.intro.textContent = total ? `${total} ${total === 1 ? 'person' : 'people'} in this room.` : '';
    this.el.body.innerHTML = `
      <div class="people-detail">
        <button type="button" class="people-back" data-people-back="1">← All people</button>
        <div class="people-hero">
          <span class="people-photo-lg" role="img" aria-label="Portrait of ${esc(p.name)}" data-photo-id="${esc(p.id)}">${this._photoHtml(p, 'people-initials-lg')}</span>
          <div class="people-hero-meta">
            <div class="people-detail-name">${esc(p.name)}</div>
            <div class="people-detail-job">${esc(p.job)}</div>
            <div class="people-chips">
              ${p.room ? `<span class="people-chip">${esc(p.room)}</span>` : ''}
              ${p.level ? `<span class="people-chip">${esc(p.level)}</span>` : ''}
              ${p.status ? `<span class="people-chip is-live">${esc(p.status)}</span>` : ''}
            </div>
          </div>
        </div>
        ${notice}
        <section class="people-section">
          <div class="people-section-head"><h3>Skills</h3><span class="people-count">${skills.length}</span></div>
          <div class="people-skills">${skills.length ? skills.map((s) => {
            const added = own.has(String(s).toLowerCase());
            return `<span class="people-skill${added ? ' is-added' : ''}">${esc(s)}${added ? `<button type="button" class="people-skill-remove" data-people-remove="${esc(s)}" aria-label="Remove ${esc(s)}" title="Remove added skill">×</button>` : ''}</span>`;
          }).join('') : '<span class="people-muted">No skills recorded yet.</span>'}</div>
          <form class="people-skill-form" data-people-form="skill" autocomplete="off">
            <input id="peopleSkillInput" name="skill" type="text" maxlength="48" placeholder="Add a skill…" aria-label="New skill for ${esc(p.name)}" />
            <button type="submit">Add skill</button>
          </form>
          <p class="people-hint">Added skills are saved on this device and used by their AI answers and tasks.</p>
        </section>
        <section class="people-section">
          <h3>Details</h3>
          <dl class="people-facts">
            ${p.profession ? `<div><dt>Profession</dt><dd>${esc(p.profession)}</dd></div>` : ''}
            ${p.title ? `<div><dt>Title</dt><dd>${esc(p.title)}</dd></div>` : ''}
            ${p.model ? `<div><dt>Avatar model</dt><dd>${esc(p.model)}</dd></div>` : ''}
            ${p.voice ? `<div><dt>Voice</dt><dd>${esc(p.voice)}</dd></div>` : ''}
            ${persona.height ? `<div><dt>Height</dt><dd>${Number(persona.height).toFixed(2)} m</dd></div>` : ''}
          </dl>
        </section>
        ${traits ? `<section class="people-section"><h3>Personality</h3><div class="people-traits">${traits}</div></section>` : ''}
        ${listBlock('Goals', p.goals)}
        ${listBlock('Responsibilities', p.responsibilities)}
        ${listBlock('Working knowledge', p.knowledge)}
      </div>`;
    this._queuePhotos([p]);
  }

  _show(id) {
    this.selectedId = id;
    this.notice = '';
    this._renderDetail(id);
    if (this.el.body && this.el.body.scrollTo) this.el.body.scrollTop = 0;
  }

  _onClick(ev) {
    const openBtn = ev.target.closest && ev.target.closest('[data-people-open]');
    if (openBtn) { this._show(openBtn.getAttribute('data-people-open')); return; }
    if (ev.target.closest && ev.target.closest('[data-people-back]')) { this.selectedId = null; this.notice = ''; this._renderList(); return; }
    const removeBtn = ev.target.closest && ev.target.closest('[data-people-remove]');
    if (removeBtn && this.selectedId) {
      const skill = removeBtn.getAttribute('data-people-remove');
      const res = this.opts.onRemoveSkill ? this.opts.onRemoveSkill(this.selectedId, skill) : { ok: false, error: 'Not available.' };
      this.notice = res && res.ok ? 'Removed "' + skill + '".' : ((res && res.error) || 'Could not remove that skill.');
      this._renderDetail(this.selectedId);
      return;
    }
  }

  _onSubmit(ev) {
    const form = ev.target.closest && ev.target.closest('form[data-people-form="skill"]');
    if (!form) return;
    ev.preventDefault();
    if (!this.selectedId) return;
    const input = form.querySelector('input[name="skill"]');
    const value = input ? input.value : '';
    const res = this.opts.onAddSkill ? this.opts.onAddSkill(this.selectedId, value) : { ok: false, error: 'Not available.' };
    this.notice = res && res.ok ? 'Added "' + res.skill + '" to their skills.' : ((res && res.error) || 'Could not add that skill.');
    this._renderDetail(this.selectedId);
    if (res && res.ok) {
      const again = this.el.body.querySelector('input[name="skill"]');
      if (again && again.focus) { try { again.focus({ preventScroll: true }); } catch (e) { /* noop */ } }
    }
  }
}
