/* =========================================================
   ROOM OUTPUT TABLE & SCREEN DATA BINDING — QA 05B / 05C / 10A

   One record per Startup World room binds the room's screen and the HQ panel
   to the room's real output table row. Before any data is recorded the screen
   shows «هنوز ثبت نشده» and never a fabricated number. Recording is gated by
   the role's ROLE_ACCESS slice, so an unauthorised role (for example Growth
   reading Finance's budget) receives a restricted view and no content.
   ========================================================= */

import { ROLE_ACCESS } from './data.js';

export const NOT_RECORDED = 'هنوز ثبت نشده';
export const RESTRICTED_LABEL = 'محدود';

/* Room -> the shared-memory section that authorises reading its output. */
export const ROOM_SECTION = {
  ceo: 'decisions', rnd: 'resources', product: 'products',
  marketing: 'market', finance: 'budget', support: 'customers'
};

/* Screen kind -> room id (screens are created from these kinds). */
const SCREEN_ROOM = {
  ceo: 'ceo', neural: 'rnd', research: 'rnd', design: 'product', growth: 'marketing',
  brand: 'marketing', finance: 'finance', ops: 'finance', tickets: 'support', support: 'support'
};

/* Output table (05B) with owner, reviewer, equipment and the 15 room details. */
export const ROOM_OUTPUT_TABLE = {
  ceo: {
    room: 'مدیریت', colorK: 2800, employee: 'آرمان', equipment: ['دیوار تصمیم', 'میز گردو', 'تبلت'],
    input: 'گزارش‌ها', output: 'تصمیم مستدل و مسئول', reviewer: 'مالک انسانی',
    details: ['دیوار تصمیم', 'میز گردوی مدیرعامل', 'تبلت گزارش', 'صندلی مدیرعامل', 'نشیمن جلسه خصوصی', 'سرویس قهوه', 'پوشه بسته هیئت‌مدیره', 'لیوان شیشه‌ای', 'چراغ رومیزی ۲۸۰۰K', 'دفتر ثبت تصمیم‌ها', 'تقویم دیواری', 'گیاه دفتر', 'قالیچه', 'سینی قلم برنجی', 'قاب چاپ استراتژی']
  },
  rnd: {
    room: 'تحقیق', colorK: 4000, employee: 'نور، ماتئو', equipment: ['ایستگاه ارزیابی', 'رک', 'میز تست'],
    input: 'نیاز', output: 'نتایج آزمایش', reviewer: 'ماتئو؛ نمونه قابل اجرا و تست / نور',
    details: ['ایستگاه ارزیابی', 'دیوار میدان مدل', 'میز تست', 'رک تجهیزات', 'اسیلوسکوپ', 'ایستگاه توسعه', 'هدفون آزمون', 'دفتر آزمایشگاه', 'صندلی چرخان', 'مسیر کابل', 'حصیر ESD', 'فیکسچر کالیبراسیون', 'کیت سنسور', 'وایت‌برد', 'گیاه آزمایشگاه']
  },
  product: {
    room: 'محصول', colorK: 3500, employee: 'دانیل، الیاس، یوکی', equipment: ['برد برنامه', 'تبلت', 'نمونه رنگ'],
    input: 'شواهد', output: 'PRD', reviewer: 'آرمان؛ مسیر کاربر / لیلا؛ بسته برند / الیاس',
    details: ['برد برنامه', 'میز آتلیه UX', 'میز همکاری', 'دو مانیتور', 'تبلت طراحی', 'جعبه نمونه رنگ', 'قفسه نمونه‌های چاپی', 'کارت‌های مسیر کاربر', 'یادداشت‌های چسبان', 'کتاب‌های طراحی', 'چراغ ایستاده', 'صندلی‌های کار', 'نمونه متریال', 'ماژیک وایت‌برد', 'گیاه استودیو']
  },
  marketing: {
    room: 'رشد', colorK: 3200, employee: 'کامیلا', equipment: ['دوربین', 'سافت‌باکس', 'دیوار قیف فروش'],
    input: 'منابع بازار', output: 'مقایسه رقبا و برنامه کمپین', reviewer: 'دانیل',
    details: ['دوربین روی سه‌پایه', 'سافت‌باکس', 'دیوار قیف فروش', 'رینگ‌لایت', 'میز محتوا', 'پس‌زمینه برند', 'پایه‌های نمایش محصول', 'تقویم کمپین', 'جعبه‌های نمونه', 'میکروفون', 'لپ‌تاپ', 'مانیتور تدوین', 'سوآچ‌های چاپ', 'ایستگاه قهوه', 'گیاه استودیو']
  },
  finance: {
    room: 'مالی', colorK: 3000, employee: 'امید', equipment: ['دو مانیتور', 'ماشین حساب', 'کمد قفل‌دار'],
    input: 'قیمت و ظرفیت', output: 'مدل هزینه CSV و سقف', reviewer: 'آرمان',
    details: ['دو مانیتور', 'ماشین حساب', 'کمد قفل‌دار', 'پوشه CSV', 'قفسه دفاتر', 'سینی حسابرسی', 'چراغ رومیزی ۳۰۰۰K', 'برد مدل هزینه', 'چاپگر', 'کاغذخردکن', 'سینی اسناد محرمانه', 'گاوصندوق', 'نمایشگر بودجه', 'صندلی کار', 'گیاه دفتر']
  },
  support: {
    room: 'پشتیبانی', colorK: 3000, employee: 'لیلا', equipment: ['هدست', 'کیوسک', 'دیوار تیکت'],
    input: 'بازخورد', output: 'راهنمای شروع و تیکت اولویت‌دار', reviewer: 'دانیل',
    details: ['ایستگاه هدست', 'کیوسک', 'دیوار تیکت', 'نمایشگر حلقه SLA', 'میز آنبوردینگ', 'پوشه پرسش‌های متداول', 'برد صف اولویت', 'تلفن', 'کنسول چت', 'جعبه بازخورد مشتری', 'قفسه پلی‌بوک', 'چراغ رومیزی ۳۰۰۰K', 'صندلی راحتی', 'سینی پذیرایی', 'گیاه']
  }
};

function defaultRecord() {
  return { status: 'empty', text: NOT_RECORDED, value: null, updatedAt: null, by: null };
}

export class RoomOutputStore {
  constructor(opts = {}) {
    this.storageKey = opts.storageKey || 'oneRoom.roomOutputs.v1';
    this.records = {};
    for (const room of Object.keys(ROOM_OUTPUT_TABLE)) this.records[room] = defaultRecord();
    this.listeners = new Set();
    this.load();
  }

  on(fn) { if (typeof fn === 'function') this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) { try { fn(this); } catch (e) { /* listener must not break the room */ } } }

  load() {
    try {
      if (typeof localStorage === 'undefined') return;
      const raw = localStorage.getItem(this.storageKey);
      if (!raw) return;
      const data = JSON.parse(raw);
      for (const room of Object.keys(this.records)) {
        if (data && data[room] && data[room].status === 'recorded' && typeof data[room].text === 'string') {
          this.records[room] = Object.assign(defaultRecord(), data[room]);
        }
      }
    } catch (e) { /* corrupted store: keep placeholders */ }
  }

  save() {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(this.storageKey, JSON.stringify(this.records));
    } catch (e) { /* quota: state stays in memory */ }
  }

  canView(roomId, role = null) {
    if (!role) return true;
    if (role === 'visitor' || role === 'owner') return true;
    const section = ROOM_SECTION[roomId];
    return !!(section && (ROLE_ACCESS[role] || []).includes(section));
  }

  get(roomId, role = null) {
    const rec = this.records[roomId] || defaultRecord();
    if (!this.canView(roomId, role)) {
      return { room: roomId, visible: false, restricted: true, status: 'restricted', text: RESTRICTED_LABEL, value: null, updatedAt: rec.updatedAt, by: rec.by };
    }
    return Object.assign({ room: roomId, visible: true, restricted: false }, rec);
  }

  all(role = null) {
    return Object.keys(this.records).map((roomId) => this.get(roomId, role));
  }

  /* Record an authorised room output. An unauthorised or unknown role is
     rejected and changes nothing. */
  set(roomId, data = {}, role = 'owner') {
    if (!this.records[roomId]) return { ok: false, error: 'unknown room ' + roomId };
    if (!this.canView(roomId, role)) return { ok: false, error: 'role ' + role + ' is not authorised to write ' + roomId, code: 'forbidden' };
    if (role !== 'owner' && role !== 'visitor' && !ROLE_ACCESS[role]) return { ok: false, error: 'unknown role ' + role, code: 'forbidden' };
    const text = String(data.text !== undefined ? data.text : (data.value !== undefined ? data.value : '')).trim();
    if (!text) return { ok: false, error: 'no output text' };
    this.records[roomId] = {
      status: 'recorded', text: text.slice(0, 400), value: data.value !== undefined ? data.value : text,
      updatedAt: Date.now(), by: role, label: data.label || null
    };
    this.save(); this.emit();
    return { ok: true, record: this.get(roomId, null) };
  }

  clear(roomId, role = 'owner') {
    if (!this.records[roomId]) return { ok: false, error: 'unknown room' };
    if (!this.canView(roomId, role)) return { ok: false, error: 'forbidden', code: 'forbidden' };
    this.records[roomId] = defaultRecord();
    this.save(); this.emit();
    return { ok: true };
  }

  /* Screen text for a screen kind: placeholder until real data exists. */
  screenStatus(spec = {}) {
    if (!spec.world && !spec.roomId) return { roomId: null, recorded: false, text: NOT_RECORDED };
    const roomId = spec.roomId || SCREEN_ROOM[spec.kind] || null;
    if (!roomId || !this.records[roomId]) return { roomId: null, recorded: false, text: NOT_RECORDED };
    const rec = this.records[roomId];
    return { roomId, recorded: rec.status === 'recorded', text: rec.status === 'recorded' ? rec.text : NOT_RECORDED };
  }

  ensureRooms(rooms = []) {
    let added = 0;
    for (const room of rooms) {
      if (!room || !room.id) continue;
      if (!this.records[room.id]) { this.records[room.id] = defaultRecord(); added++; }
      if (!ROOM_OUTPUT_TABLE[room.id]) {
        ROOM_OUTPUT_TABLE[room.id] = {
          room: room.short || room.name || room.id, colorK: 3000, employee: '',
          equipment: (room.equipment || []).slice(0, 8), input: 'shared input', output: room.tagline || 'room output', reviewer: 'owner',
          details: (room.equipment || room.objects || []).slice(0, 15)
        };
      }
      if (!ROOM_SECTION[room.id]) ROOM_SECTION[room.id] = 'documents';
    }
    return added;
  }

  /* 05B details list for a room. */
  details(roomId) { return (ROOM_OUTPUT_TABLE[roomId] || { details: [] }).details.slice(); }

  snapshot(role = null) {
    return {
      records: this.all(role),
      table: Object.fromEntries(Object.entries(ROOM_OUTPUT_TABLE).map(([id, row]) => [id, { room: row.room, colorK: row.colorK, employee: row.employee, input: row.input, output: row.output, reviewer: row.reviewer, equipment: row.equipment.slice(), details: row.details.slice() }])),
      sections: Object.assign({}, ROOM_SECTION)
    };
  }
}

export const roomOutputs = new RoomOutputStore();
