/* PetCare Hub — isolated interactive prototype (QA 10B).
   Sample data only, no payment, no external send. Bookings live in localStorage.
   Duplicate booking on the same provider + slot is prevented atomically. */
(function () {
  'use strict';
  const KEY = 'petcare.bookings.v1';
  const LABEL = 'آزمایشی';
  const SERVICES = { vet: 'دامپزشک', groomer: 'آرایشگر', sitter: 'پرستار حیوان' };
  const PROVIDERS = [
    { id: 'p-noor', name: 'کلینیک دامپزشکی نور', service: 'vet', area: 'ونک', rating: 4.9, price: '۴۵۰٬۰۰۰ تومان', slots: ['شنبه ۱۰:۰۰', 'شنبه ۱۲:۳۰', 'یکشنبه ۰۹:۳۰'] },
    { id: 'p-mehr', name: 'کلینیک مهر', service: 'vet', area: 'سعادت‌آباد', rating: 4.7, price: '۴۲۰٬۰۰۰ تومان', slots: ['شنبه ۱۱:۰۰', 'یکشنبه ۱۶:۰۰'] },
    { id: 'p-happy', name: 'آرایشگاه پت شاد', service: 'groomer', area: 'ونک', rating: 4.8, price: '۳۲۰٬۰۰۰ تومان', slots: ['شنبه ۰۹:۰۰', 'شنبه ۱۵:۰۰', 'دوشنبه ۱۰:۳۰'] },
    { id: 'p-care', name: 'پرستار پت‌کر', service: 'sitter', area: 'ونک', rating: 4.6, price: '۲۸۰٬۰۰۰ تومان / روز', slots: ['شنبه ۰۸:۰۰', 'یکشنبه ۰۸:۰۰'] }
  ];
  let bookings = load();
  let lastSearch = { service: 'vet', area: 'ونک' };

  function load() {
    try { const raw = localStorage.getItem(KEY); const arr = raw ? JSON.parse(raw) : []; return Array.isArray(arr) ? arr : []; } catch (e) { return []; }
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(bookings)); } catch (e) { /* memory only */ } }
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (id) => document.getElementById(id);
  function toast(msg) { const el = $('pcToast'); if (!el) return; el.textContent = msg; el.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove('show'), 2400); }

  function providerById(id) { return PROVIDERS.find((p) => p.id === id) || null; }
  function isSlotBooked(providerId, slot) { return bookings.some((b) => b.providerId === providerId && b.slot === slot && b.status === 'confirmed'); }

  function search(service, area) {
    lastSearch = { service: service || 'vet', area: String(area || '').trim() };
    const list = PROVIDERS.filter((p) => p.service === lastSearch.service);
    renderProviders(list);
    return { ok: true, service: lastSearch.service, area: lastSearch.area, count: list.length };
  }

  function book(input) {
    const providerId = input && input.providerId;
    const slot = input && input.slot;
    const provider = providerById(providerId);
    if (!provider) return { ok: false, error: 'ارائه‌دهنده پیدا نشد' };
    if (!provider.slots.includes(slot)) return { ok: false, error: 'زمان انتخاب‌شده معتبر نیست' };
    if (isSlotBooked(providerId, slot)) return { ok: false, error: 'این زمان قبلاً رزرو شده است (منع رزرو تکراری)', code: 'duplicate' };
    const owner = String((input && input.ownerName) || 'کاربر آزمایشی').trim().slice(0, 60);
    const pet = String((input && input.petName) || 'پت آزمایشی').trim().slice(0, 60);
    const booking = {
      id: 'BK-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
      providerId, providerName: provider.name, service: provider.service, serviceLabel: SERVICES[provider.service],
      area: provider.area, slot, ownerName: owner, petName: pet, priceLabel: provider.price,
      status: 'confirmed', label: LABEL, createdAt: new Date().toISOString(), payment: 'none'
    };
    bookings.push(booking); save(); renderBookings(); renderProviders(PROVIDERS.filter((p) => p.service === lastSearch.service));
    toast('رزرو ثبت شد — ' + provider.name + ' · ' + slot);
    return { ok: true, booking };
  }

  function cancel(id) {
    const b = bookings.find((x) => x.id === id && x.status === 'confirmed');
    if (!b) return { ok: false, error: 'رزرو فعالی با این شناسه نیست' };
    b.status = 'cancelled'; b.cancelledAt = new Date().toISOString();
    save(); renderBookings(); renderProviders(PROVIDERS.filter((p) => p.service === lastSearch.service));
    toast('رزرو لغو شد — ' + b.providerName + ' · ' + b.slot);
    return { ok: true, booking: b };
  }

  function renderProviders(list) {
    const host = $('pcProviders'); if (!host) return;
    host.innerHTML = list.map((p) => {
      const slots = p.slots.map((slot) => {
        const taken = isSlotBooked(p.id, slot);
        return `<button type="button" class="pc-slot${taken ? ' booked' : ''}" data-provider="${esc(p.id)}" data-slot="${esc(slot)}"${taken ? ' disabled' : ''}>${esc(slot)}${taken ? ' · رزرو شده' : ''}</button>`;
      }).join('');
      return `<article class="pc-provider">
        <b>${esc(p.name)}</b>
        <span>${esc(SERVICES[p.service])} · ${esc(p.area)} · امتیاز ${p.rating}</span>
        <span>${esc(p.price)} · داده نمونه</span>
        <div class="pc-slots" role="group" aria-label="زمان‌های ${esc(p.name)}">${slots}</div>
      </article>`;
    }).join('') || '<div class="pc-empty">ارائه‌دهنده نمونه‌ای برای این خدمت نیست.</div>';
  }

  function renderBookings() {
    const host = $('pcBookings'); if (!host) return;
    const active = bookings.filter((b) => b.status === 'confirmed');
    host.innerHTML = bookings.length ? bookings.slice().reverse().map((b) => `<div class="pc-booking" data-booking="${esc(b.id)}">
        <div><b>${esc(b.providerName)}</b> · ${esc(b.serviceLabel)} · ${esc(b.slot)}<br><span class="pc-empty">${esc(b.ownerName)} / ${esc(b.petName)} · ${esc(b.priceLabel)} · ${esc(b.label)} · بدون پرداخت</span></div>
        ${b.status === 'confirmed' ? `<button type="button" class="pc-btn small danger" data-cancel="${esc(b.id)}">لغو رزرو</button>` : `<span class="pc-badge">لغو شده</span>`}
      </div>`).join('') : '<div class="pc-empty">هنوز رزروی ثبت نشده است.</div>';
    void active;
  }

  function bind() {
    const btn = $('pcSearch'); if (!btn) return;
    btn.addEventListener('click', () => {
      const svc = ($('pcService') || {}).value || 'vet';
      const area = ($('pcArea') || {}).value || '';
      search(svc, area);
    });
    document.addEventListener('click', (ev) => {
      const slot = ev.target.closest && ev.target.closest('[data-provider][data-slot]');
      if (slot && !slot.disabled) {
        const res = book({ providerId: slot.dataset.provider, slot: slot.dataset.slot });
        if (!res.ok) toast(res.error);
        return;
      }
      const cancelBtn = ev.target.closest && ev.target.closest('[data-cancel]');
      if (cancelBtn) {
        const res = cancel(cancelBtn.dataset.cancel);
        if (!res.ok) toast(res.error);
      }
    });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { bind(); renderProviders(PROVIDERS.filter((p) => p.service === 'vet')); renderBookings(); });
    else { bind(); renderProviders(PROVIDERS.filter((p) => p.service === 'vet')); renderBookings(); }
  }

  window.PETCARE = {
    label: LABEL, services: SERVICES,
    search, book, cancel,
    reset() { bookings = []; save(); renderBookings(); renderProviders(PROVIDERS.filter((p) => p.service === lastSearch.service)); return { ok: true }; },
    bookings: () => bookings.map((b) => Object.assign({}, b)),
    state() { return { label: LABEL, bookings: bookings.map((b) => Object.assign({}, b)), lastSearch, payment: 'none', externalSend: false, providers: PROVIDERS.length }; }
  };
})();
