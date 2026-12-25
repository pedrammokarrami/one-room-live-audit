/* =========================================================
   LIVE BOARDS — every screen and whiteboard draws real room state

   The screens in ONE ROOM are not decorative mock-ups. Each frame is drawn
   from the live snapshot the room provides: the shared business plan, real
   tasks in the task graph, the workflow stage log, the team physically in the
   room, recorded room outputs, saved reports, knowledge items and events.
   When something has not been recorded yet the board says so instead of
   inventing a number.
   ========================================================= */

export const BOARD_W = 640;
export const BOARD_H = 360;

const S = (v, fb = '') => (v === undefined || v === null ? fb : String(v));
const arr = (v) => (Array.isArray(v) ? v : []);
const num = (v, fb = 0) => { const n = Number(v); return Number.isFinite(n) ? n : fb; };
const clamp01 = (v) => Math.max(0, Math.min(1, num(v, 0)));
const clean = (v, n = 34) => { const s = S(v).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const upper = (v, n) => clean(v, n).toUpperCase();

function hexA(hex, a) {
  let h = String(hex || '#f2c987').replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  if (!Number.isFinite(n)) return `rgba(242,201,135,${a})`;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function rr(ctx, x, y, w, h, r) {
  r = Math.min(r, Math.max(0, w / 2), Math.max(0, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function themeOf(spec) {
  const acc = /^#[0-9a-f]{6}$/i.test(String(spec.accent || '')) ? spec.accent : '#f2c987';
  const light = spec.kind === 'board' || spec.style === 'light';
  if (light) {
    return {
      dark: false, bg: '#f1eadf', bg2: '#e7ddcd', panel: '#faf6ee', panel2: '#e3d8c6', ink: '#241e18', dim: '#74685a',
      line: 'rgba(45,35,25,0.14)', green: '#2e8061', red: '#b85842', amber: '#a87522', acc, accSoft: hexA(acc, 0.2), accentText: '#7d4d1c'
    };
  }
  return {
    dark: true, bg: '#070c14', bg2: '#0c1522', panel: '#101924', panel2: '#172332', ink: '#eef3f9', dim: '#8b9db3',
    line: 'rgba(255,255,255,0.1)', green: '#52d3a3', red: '#ff7d6d', amber: '#f6bd62', acc, accSoft: hexA(acc, 0.18), accentText: acc
  };
}

function txt(ctx, value, x, y, size = 10, color = '#fff', weight = 500, align = 'left', maxW) {
  ctx.font = `${weight} ${size}px Manrope, "Helvetica Neue", Arial, sans-serif`;
  ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
  ctx.fillText(String(value), x, y, maxW);
}

function serif(ctx, value, x, y, size = 20, color = '#fff', weight = 500, align = 'left', maxW) {
  ctx.font = `${weight} ${size}px "Cormorant Garamond", Georgia, serif`;
  ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
  ctx.fillText(String(value), x, y, maxW);
}

function pill(ctx, label, x, y, bg, fg, size = 8) {
  ctx.font = `700 ${size}px Manrope, Arial, sans-serif`;
  const tw = Math.min(220, ctx.measureText(label).width + 14);
  rr(ctx, x, y, tw, size + 9, 8); ctx.fillStyle = bg; ctx.fill();
  txt(ctx, label, x + tw / 2, y + size + 1.5, size, fg, 700, 'center', tw - 6);
  return tw;
}

function panel(ctx, T, x, y, w, h, r = 10, fill) {
  rr(ctx, x, y, w, h, r); ctx.fillStyle = fill || T.panel; ctx.fill();
  rr(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r); ctx.strokeStyle = T.line; ctx.lineWidth = 1; ctx.stroke();
}

function bar(ctx, x, y, w, h, ratio, color, T) {
  rr(ctx, x, y, w, h, h / 2); ctx.fillStyle = T.panel2; ctx.fill();
  rr(ctx, x, y, Math.max(2, w * clamp01(ratio)), h, h / 2); ctx.fillStyle = color; ctx.fill();
}

function statusColor(T, status) {
  const s = String(status || '').toLowerCase();
  if (/done|complete|completed|pass|approved|accepted|live|ok/.test(s)) return T.green;
  if (/fail|blocked|error|cancelled|attention|urgent|critical/.test(s)) return T.red;
  if (/active|running|working|review|verifying|submitted|in.?progress|checking/.test(s)) return T.acc;
  return T.amber;
}

function drawEmpty(ctx, T, x, y, w, h, label) {
  panel(ctx, T, x, y, w, h);
  txt(ctx, label, x + w / 2, y + h / 2 + 3, 10, T.dim, 600, 'center', w - 24);
}

function drawList(ctx, T, x, y, w, h, title, rows, opts = {}) {
  panel(ctx, T, x, y, w, h);
  txt(ctx, upper(title, 32), x + 14, y + 20, 8.4, T.dim, 700, 'left', w - 28);
  const items = arr(rows).slice(0, opts.max || 6);
  if (!items.length) {
    txt(ctx, opts.empty || 'Nothing recorded yet', x + 14, y + 42, 9.5, T.dim, 600, 'left', w - 28);
    return;
  }
  const rowH = Math.min(opts.rowH || 30, Math.max(22, (h - 32) / items.length));
  items.forEach((row, i) => {
    const yy = y + 34 + i * rowH;
    const title = typeof row === 'string' ? row : clean(row.title || row.name || row.label || row.text || '', opts.titleChars || 30);
    const meta = typeof row === 'string' ? '' : clean(row.meta || row.detail || row.ownerName || row.owner || row.assigneeName || '', 22);
    const status = typeof row === 'string' ? '' : S(row.status || '');
    if (i > 0) { ctx.fillStyle = T.line; ctx.fillRect(x + 14, yy - 10, w - 28, 1); }
    ctx.beginPath(); ctx.arc(x + 19, yy - 3, 2.6, 0, Math.PI * 2);
    ctx.fillStyle = status ? statusColor(T, status) : T.acc; ctx.fill();
    txt(ctx, title || '—', x + 29, yy, opts.font || 9, T.ink, 600, 'left', w - (meta ? 108 : 44));
    if (meta) txt(ctx, meta, x + w - 14, yy, 7.6, T.dim, 600, 'right', 86);
    if (status) txt(ctx, upper(status, 14), x + w - 14, yy + 10, 6.4, statusColor(T, status), 700, 'right', 86);
  });
}

function drawHeader(ctx, T, live, spec, t) {
  ctx.fillStyle = T.panel; ctx.fillRect(0, 0, BOARD_W, 46);
  ctx.fillStyle = T.line; ctx.fillRect(0, 46, BOARD_W, 1);
  rr(ctx, 20, 15, 16, 16, 5); ctx.fillStyle = T.acc; ctx.fill();
  ctx.fillStyle = T.bg; ctx.fillRect(24, 19, 3, 8); ctx.fillRect(29.5, 19, 3, 8);
  txt(ctx, clean(spec.title || 'Live Board', 30), 45, 24, 13, T.ink, 700, 'left', 300);
  txt(ctx, upper(spec.subtitle || live.roomName || 'ONE ROOM LIVE', 36), 45, 37, 7.2, T.dim, 700, 'left', 300);
  const pulse = 0.55 + 0.45 * Math.sin(t * 2.2);
  ctx.beginPath(); ctx.arc(BOARD_W - 198, 22, 3.2, 0, Math.PI * 2); ctx.fillStyle = hexA(T.green, 0.45 + pulse * 0.55); ctx.fill();
  txt(ctx, 'LIVE', BOARD_W - 190, 25, 8, T.green, 700);
  txt(ctx, S(live.clock, '--:--:--'), BOARD_W - 126, 25, 8.2, T.dim, 700);
  txt(ctx, 'VIEW 0' + (((spec._variant || 0) + 1)), BOARD_W - 20, 25, 7.6, T.dim, 700, 'right');
}

function drawFooter(ctx, T, live, spec, t) {
  ctx.fillStyle = T.line; ctx.fillRect(20, BOARD_H - 24, BOARD_W - 40, 1);
  txt(ctx, 'ONE ROOM  /  ' + upper(live.roomName || live.deptName || spec.dept || 'LIVE WORKSPACE', 26), 20, BOARD_H - 10, 7.4, T.dim, 600, 'left', 360);
  const stamp = live.updatedAt ? ('LIVE DATA · ' + live.clock) : 'WAITING FOR ROOM DATA';
  txt(ctx, stamp, BOARD_W - 20, BOARD_H - 10, 7.4, T.dim, 600, 'right');
}

function metricCard(ctx, T, x, y, w, h, label, value, sub, color) {
  panel(ctx, T, x, y, w, h);
  txt(ctx, upper(label, 18), x + 12, y + 18, 7.6, T.dim, 700, 'left', w - 24);
  txt(ctx, clean(value, 14), x + 12, y + 44, 21, color || T.ink, 700, 'left', w - 24);
  if (sub) txt(ctx, clean(sub, 24), x + 12, y + 61, 7.4, T.dim, 600, 'left', w - 24);
}

function drawProgressRow(ctx, T, x, y, w, label, ratio, valueText, color) {
  txt(ctx, upper(label, 22), x, y, 7.6, T.dim, 700, 'left', w - 70);
  txt(ctx, valueText, x + w, y, 8.6, T.ink, 700, 'right');
  bar(ctx, x, y + 7, w, 4.5, ratio, color || T.acc, T);
}

/* ---------------- Whiteboards (light paper, marker notes) ---------------- */
function sticky(ctx, x, y, w, h, color, title, lines, T, rot = 0) {
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2); ctx.rotate(rot);
  ctx.fillStyle = color; ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.fillStyle = 'rgba(0,0,0,0.07)'; ctx.fillRect(-w / 2, h / 2 - 5, w, 5);
  txt(ctx, clean(title, 23), -w / 2 + 8, -h / 2 + 17, 8.2, '#2b231b', 700, 'left', w - 16);
  arr(lines).slice(0, 3).forEach((line, i) => txt(ctx, clean(line, 26), -w / 2 + 8, -h / 2 + 31 + i * 11, 7, '#4a3f33', 500, 'left', w - 16));
  ctx.restore();
}

function drawWhiteboard(ctx, T, live, spec, t, v) {
  const style = spec.boardStyle || 'ideas';
  const x = 24, y = 62;
  // marker line
  ctx.fillStyle = hexA(T.acc, 0.5); ctx.fillRect(x, y - 8, 132, 2.5);
  const tasks = arr(live.roomTasks && live.roomTasks.length ? live.roomTasks : live.tasks && live.tasks.recent);
  const priorities = arr(live.priorities);
  const staff = arr(live.staffNow && live.staffNow.length ? live.staffNow : live.staff);
  const stages = arr(live.workflow && live.workflow.stages);
  if (style === 'journey') {
    const cols = [
      ['BACKLOG', tasks.filter((k) => /new|queued|open|pending|assigned|planned/.test(String(k.status || '').toLowerCase())).slice(0, 2)],
      ['ACTIVE', tasks.filter((k) => /working|active|running|in.?progress|review|verifying/.test(String(k.status || '').toLowerCase())).slice(0, 2)],
      ['DONE', tasks.filter((k) => /complete|done|approved|accepted/.test(String(k.status || '').toLowerCase())).slice(0, 2)]
    ];
    cols.forEach(([label, items], i) => {
      const cx = x + 8 + i * 196, cw = 180;
      panel(ctx, T, cx, y, cw, 244, 8, 'rgba(255,255,255,0.35)');
      txt(ctx, label, cx + 10, y + 18, 8.6, T.acc, 700);
      txt(ctx, String(items.length), cx + cw - 10, y + 18, 8.6, T.dim, 700, 'right');
      if (!items.length) {
        txt(ctx, stages[i] ? clean(stages[i].title || stages[i].key, 22) : 'Nothing yet', cx + 10, y + 42, 8, T.dim, 500, 'left', cw - 20);
      } else {
        items.forEach((it, k) => {
          sticky(ctx, cx + 8 + (k % 2) * 4, y + 30 + k * 98, cw - 22, 88,
            ['#f4d779', '#add7bc', '#a9c6e8'][(i + k) % 3],
            S(it.title || it.name || it.label || 'Task'),
            [S(it.assigneeName || it.roomName || it.status || live.roomName || ''), S(it.detail || it.objective || '')],
            T, ((k + i) % 3 - 1) * 0.014);
        });
      }
    });
    txt(ctx, 'LIVE TASK FLOW · updated ' + S(live.clock, ''), x + 8, y + 260, 7.6, T.dim, 600);
    return;
  }
  if (style === 'numbers') {
    panel(ctx, T, x, y, 592, 78, 8, 'rgba(255,255,255,0.35)');
    const bp = live.business || {};
    const stats = [
      ['TASKS OPEN', S(live.tasks && live.tasks.open, '0')],
      ['COMPLETED', S(live.tasks && live.tasks.completed, '0')],
      ['RUNWAY', bp.runwayMonths ? bp.runwayMonths + ' mo' : '—'],
      ['ARR', bp.arrCurrent || '—']
    ];
    stats.forEach(([l, val], i) => {
      const bx = x + 16 + i * 146;
      txt(ctx, l, bx, y + 22, 7.4, T.dim, 700);
      txt(ctx, clean(val, 12), bx, y + 56, 20, i === 3 ? T.acc : T.ink, 700);
      if (i < 3) { ctx.fillStyle = T.line; ctx.fillRect(bx + 132, y + 10, 1, 54); }
    });
    panel(ctx, T, x, y + 90, 592, 154, 8, 'rgba(255,255,255,0.35)');
    txt(ctx, 'TASK STATUS', x + 14, y + 110, 8.4, T.dim, 700);
    const counts = (live.tasks && live.tasks.counts) || {};
    const entries = Object.keys(counts).map((k) => [k, num(counts[k])]).filter(([, n]) => n > 0).slice(0, 6);
    if (!entries.length) txt(ctx, 'No tasks in the shared task graph yet', x + 14, y + 140, 10, T.dim, 600);
    const total = Math.max(1, entries.reduce((s, [, n]) => s + n, 0));
    entries.forEach(([k, n], i) => {
      const yy = y + 132 + i * 27;
      txt(ctx, clean(k, 18).toUpperCase(), x + 14, yy, 8, T.ink, 700);
      bar(ctx, x + 118, yy - 8, 360, 6, n / total, statusColor(T, k), T);
      txt(ctx, String(n), x + 580, yy, 9, T.dim, 700, 'right');
    });
    txt(ctx, 'LIVE FROM THE SHARED TASK GRAPH', x + 14, y + 234, 7.4, T.dim, 600);
    return;
  }
  // ideas / general board: real priorities, staff goals and latest report
  const notes = [];
  priorities.slice(0, 3).forEach((p) => notes.push({ title: p.title, lines: ['Owner: ' + (p.owner || '—'), 'Status: ' + (p.status || '—')], color: '#f4d779' }));
  staff.slice(0, 3).forEach((p) => notes.push({ title: p.name, lines: [p.title || p.role || '', p.currentTask ? ('Task: ' + p.currentTask.title) : ('State: ' + (p.state || 'in room'))], color: '#add7bc' }));
  if (live.report) notes.push({ title: live.report.title || 'Latest report', lines: [clean(live.report.text, 40), 'by ' + (live.report.source || 'local')], color: '#a9c6e8' });
  if (!notes.length) {
    drawEmpty(ctx, T, x, y, 592, 244, 'No priorities, team or report recorded yet.');
    return;
  }
  notes.slice(0, 6).forEach((n, i) => {
    const col = i % 3, row = Math.floor(i / 3);
    sticky(ctx, x + 10 + col * 196, y + 4 + row * 122, 178, 108, n.color, n.title, n.lines, T, ((i % 3) - 1) * 0.015);
  });
  txt(ctx, 'LIVE BOARD · ' + S(live.clock, ''), x + 8, y + 260, 7.6, T.dim, 600);
}

/* ---------------- Dark displays ---------------- */
function drawOverviewBoard(ctx, T, live, spec, t, v) {
  const x = 24, y = 62;
  const bp = live.business || {};
  const tasks = live.tasks || {};
  const wf = live.workflow || {};
  metricCard(ctx, T, x, y, 186, 78, 'ARR', bp.arrCurrent || '—', 'target ' + (bp.arrTarget || '—'), T.ink);
  metricCard(ctx, T, x + 198, y, 186, 78, 'RUNWAY', bp.runwayMonths ? bp.runwayMonths + ' mo' : '—', 'burn ' + (bp.monthlyBurn ? '$' + Number(bp.monthlyBurn).toLocaleString('en-US') : '—'), T.acc);
  metricCard(ctx, T, x + 396, y, 196, 78, 'TASKS', String(tasks.completed || 0) + '/' + String(tasks.total || 0), String(tasks.open || 0) + ' open · ' + String(tasks.evidence || 0) + ' evidence', T.green);
  drawList(ctx, T, x, y + 90, 286, 152, 'Priorities', arr(live.priorities).map((p) => ({ title: p.title, owner: p.owner, status: p.status })), { empty: 'No priorities recorded yet', max: 4 });
  drawList(ctx, T, x + 298, y + 90, 294, 152, 'Workflow', arr(wf.stages).map((s) => ({ title: s.title || s.key, meta: s.roleName || s.role || '', status: s.status })), { empty: wf.title ? clean(wf.title, 30) : 'No workflow has been run yet', max: 4 });
}

function drawStrategyBoard(ctx, T, live, spec, t, v) {
  const x = 24, y = 62;
  const priorities = arr(live.priorities);
  const decisions = arr(live.decisions);
  drawList(ctx, T, x, y, 296, 242, 'Live priorities', priorities.map((p, i) => ({ title: (i + 1) + '. ' + p.title, owner: p.ownerName || p.owner, status: p.status })), { empty: 'No priorities recorded yet', max: 6 });
  drawList(ctx, T, x + 308, y, 284, 116, 'Decisions', decisions.map((d) => ({ title: d.title, meta: d.ownerName || d.owner, status: d.status })), { empty: 'No decisions recorded yet', max: 3, rowH: 26 });
  const wf = live.workflow || {};
  panel(ctx, T, x + 308, y + 126, 284, 116);
  txt(ctx, 'THESIS', x + 322, y + 146, 8.4, T.dim, 700);
  serif(ctx, clean(live.vision || live.mission || 'No vision recorded yet', 44), x + 322, y + 170, 16, T.ink, 500, 'left', 254);
  txt(ctx, wf.title ? ('Workflow: ' + clean(wf.title, 34)) : 'No workflow run yet', x + 322, y + 196, 8, T.dim, 600, 'left', 254);
  const stages = arr(wf.stages); const done = stages.filter((s) => /done|complete/i.test(String(s.status))).length;
  bar(ctx, x + 322, y + 212, 254, 6, stages.length ? done / stages.length : 0, T.acc, T);
  txt(ctx, stages.length ? (done + ' of ' + stages.length + ' stages complete') : '—', x + 322, y + 232, 7.8, T.dim, 600);
}

function drawDesignBoard(ctx, T, live, spec, t, v) {
  const x = 24, y = 62;
  const products = arr(live.products);
  panel(ctx, T, x, y, 400, 242);
  txt(ctx, 'PRODUCTS & ROADMAP', x + 14, y + 20, 8.4, T.dim, 700);
  if (!products.length) txt(ctx, 'No products recorded yet', x + 14, y + 50, 10, T.dim, 600);
  products.slice(0, 3).forEach((p, i) => {
    const by = y + 34 + i * 66;
    rr(ctx, x + 14, by, 372, 58, 8); ctx.fillStyle = T.panel2; ctx.fill();
    txt(ctx, clean(p.name, 26), x + 26, by + 20, 10.5, T.ink, 700, 'left', 220);
    pill(ctx, upper(p.status || 'planned', 12), x + 276, by + 10, hexA(statusColor(T, p.status), 0.18), statusColor(T, p.status), 7);
    txt(ctx, clean(p.summary || 'No summary', 58), x + 26, by + 38, 7.8, T.dim, 500, 'left', 340);
    txt(ctx, 'owner ' + clean(p.ownerName || p.owner || '—', 16), x + 26, by + 51, 7.2, T.dim, 600);
    if (p.arr || p.customers) txt(ctx, clean((p.customers ? p.customers + ' customers' : '') + (p.arr ? ' · ' + p.arr : ''), 24), x + 372, by + 51, 7.2, T.acc, 600, 'right');
  });
  const rx = 436, rw = 180;
  const tasks = live.tasks || {};
  panel(ctx, T, rx, y, rw, 116);
  txt(ctx, 'SHARED TASKS', rx + 14, y + 20, 8.4, T.dim, 700);
  serif(ctx, String(tasks.completed || 0), rx + 14, y + 56, 32, T.ink, 500);
  txt(ctx, 'of ' + String(tasks.total || 0) + ' complete', rx + 74, y + 54, 8, T.dim, 600);
  bar(ctx, rx + 14, y + 74, rw - 28, 6, tasks.total ? (tasks.completed || 0) / tasks.total : 0, T.green, T);
  txt(ctx, String(tasks.open || 0) + ' open · ' + String(tasks.deliverables || 0) + ' deliverables', rx + 14, y + 96, 7.6, T.dim, 600);
  drawList(ctx, T, rx, y + 126, rw, 116, 'Recent work', arr(tasks.recent).slice(-3).map((k) => ({ title: k.title, meta: k.assigneeName || '', status: k.status })), { empty: 'No tasks yet', max: 3, rowH: 26, titleChars: 20 });
}

function drawCodeBoard(ctx, T, live, spec, t, v) {
  const x = 24, y = 62;
  const tasks = live.tasks || {};
  const wf = live.workflow || {};
  drawList(ctx, T, x, y, 400, 242, 'Build queue', arr(tasks.recent).slice(-6).reverse().map((k) => ({ title: k.id + ' · ' + k.title, meta: k.assigneeName || '', status: k.status })), { empty: 'No tasks in the shared graph yet', max: 6 });
  const rx = 436, rw = 180;
  panel(ctx, T, rx, y, rw, 132);
  txt(ctx, 'DELIVERY', rx + 14, y + 20, 8.4, T.dim, 700);
  drawProgressRow(ctx, T, rx + 14, y + 42, rw - 28, 'Tasks complete', tasks.total ? tasks.completed / tasks.total : 0, String(tasks.completed || 0) + '/' + String(tasks.total || 0), T.green);
  const stages = arr(wf.stages); const done = stages.filter((s) => /done|complete/i.test(String(s.status))).length;
  drawProgressRow(ctx, T, rx + 14, y + 72, rw - 28, 'Workflow stages', stages.length ? done / stages.length : 0, String(done) + '/' + String(stages.length), T.acc);
  drawProgressRow(ctx, T, rx + 14, y + 102, rw - 28, 'Evidence logged', tasks.evidence ? Math.min(1, tasks.evidence / Math.max(1, tasks.total)) : 0, String(tasks.evidence || 0), T.amber);
  drawList(ctx, T, rx, y + 142, rw, 100, 'Team on floor', arr(live.staffNow).slice(0, 3).map((p) => ({ title: p.name, meta: p.state || '', status: /working|typing|focus/i.test(String(p.state)) ? 'working' : 'ready' })), { empty: 'No one in this room', max: 3, rowH: 26, titleChars: 18 });
}

function drawNeuralBoard(ctx, T, live, spec, t, v) {
  const x = 24, y = 62;
  const caps = live.capabilities || {};
  drawList(ctx, T, x, y, 316, 242, 'AI capabilities · active', arr(caps.active).map((c) => ({ title: typeof c === 'string' ? c : c.name || c.title })), { empty: 'No active AI capabilities recorded', max: 6 });
  const rx = 328, rw = 288;
  drawList(ctx, T, rx, y, rw, 116, 'Planned next', arr(caps.future).map((c) => ({ title: typeof c === 'string' ? c : c.name || c.title, status: 'planned' })), { empty: 'No future capabilities listed', max: 3, rowH: 26 });
  panel(ctx, T, rx, y + 126, rw, 116);
  txt(ctx, 'KNOWLEDGE & TEAM', rx + 14, y + 146, 8.4, T.dim, 700);
  const kn = live.knowledge || {};
  txt(ctx, String(kn.count || 0) + ' findings published', rx + 14, y + 170, 12, T.ink, 700);
  const staff = arr(live.staffNow); const active = staff.filter((p) => p.state && !/idle|seated/i.test(String(p.state))).length;
  txt(ctx, staff.length + ' specialist' + (staff.length === 1 ? '' : 's') + ' present · ' + active + ' active now', rx + 14, y + 190, 8.4, T.dim, 600);
  arr(kn.items).slice(-2).forEach((item, i) => txt(ctx, '· ' + clean(item.title || item.text || '', 42), rx + 14, y + 210 + i * 13, 7.8, T.acc, 500, 'left', rw - 28));
}

function drawGrowthBoard(ctx, T, live, spec, t, v) {
  const x = 24, y = 62;
  const cust = live.customers || {};
  const products = arr(live.products);
  drawList(ctx, T, x, y, 360, 116, 'Customer segments', arr(cust.segments).map((s) => ({ title: s })), { empty: 'No customer segments recorded', max: 3, rowH: 26 });
  drawList(ctx, T, x, y + 126, 360, 116, 'Top requests', arr(cust.topRequests).map((s) => ({ title: s })), { empty: 'No customer requests recorded', max: 3, rowH: 26 });
  const rx = 372, rw = 244;
  panel(ctx, T, rx, y, rw, 116);
  txt(ctx, 'PIPELINE', rx + 14, y + 20, 8.4, T.dim, 700);
  const byStatus = {};
  products.forEach((p) => { const k = String(p.status || 'planned'); byStatus[k] = (byStatus[k] || 0) + 1; });
  const keys = Object.keys(byStatus).slice(0, 4);
  if (!keys.length) txt(ctx, 'No products recorded yet', rx + 14, y + 48, 9.5, T.dim, 600);
  keys.forEach((k, i) => {
    const yy = y + 42 + i * 19;
    txt(ctx, clean(k, 16).toUpperCase(), rx + 14, yy, 7.6, T.ink, 700);
    bar(ctx, rx + 112, yy - 7, 78, 5, byStatus[k] / Math.max(1, products.length), T.acc, T);
    txt(ctx, String(byStatus[k]), rx + rw - 14, yy, 8, T.dim, 700, 'right');
  });
  drawList(ctx, T, rx, y + 126, rw, 116, 'Marketing channels', arr((live.blueprint && live.blueprint.marketing && live.blueprint.marketing.channels) || []).map((c) => ({ title: c })), { empty: 'No channels recorded yet', max: 3, rowH: 26 });
}

function drawBrandBoard(ctx, T, live, spec, t, v) {
  const x = 24, y = 62;
  panel(ctx, T, x, y, 360, 242);
  txt(ctx, 'BRAND / POSITIONING', x + 14, y + 20, 8.4, T.dim, 700);
  serif(ctx, clean(live.vision || live.companyName || 'Company vision not recorded', 46), x + 14, y + 52, 24, T.ink, 500, 'left', 330);
  txt(ctx, clean(live.tagline || live.mission || '', 72), x + 14, y + 78, 8.8, T.dim, 500, 'left', 330);
  const m = (live.blueprint && live.blueprint.marketing) || {};
  const rows = [];
  if (m.positioning) rows.push(['POSITIONING', m.positioning]);
  if (m.brandVoice) rows.push(['VOICE', m.brandVoice]);
  if (m.campaigns && m.campaigns.length) rows.push(['CAMPAIGN', m.campaigns[0]]);
  rows.slice(0, 3).forEach(([k, val], i) => {
    const yy = y + 108 + i * 38;
    ctx.fillStyle = hexA(T.acc, 0.18); ctx.fillRect(x + 14, yy - 10, 2.5, 26);
    txt(ctx, k, x + 26, yy, 7.4, T.acc, 700);
    txt(ctx, clean(val, 52), x + 26, yy + 12, 8.6, T.ink, 500, 'left', 318);
  });
  if (!rows.length) txt(ctx, 'No brand guidelines recorded yet', x + 14, y + 120, 9.5, T.dim, 600);
  const rx = 372, rw = 244;
  drawList(ctx, T, rx, y, rw, 116, 'Brand priorities', arr(live.priorities).slice(0, 3).map((p) => ({ title: p.title, status: p.status })), { empty: 'No priorities recorded', max: 3, rowH: 26, titleChars: 26 });
  drawList(ctx, T, rx, y + 126, rw, 116, 'Reports', arr(live.reports).map((r) => ({ title: r.title, meta: r.source || '', status: 'published' })), { empty: 'No report saved yet', max: 3, rowH: 26, titleChars: 24 });
}

function drawFinanceBoard(ctx, T, live, spec, t, v) {
  const x = 24, y = 62;
  const bp = live.business || {};
  metricCard(ctx, T, x, y, 186, 78, 'ARR NOW', bp.arrCurrent || '—', 'target ' + (bp.arrTarget || '—'), T.ink);
  metricCard(ctx, T, x + 198, y, 186, 78, 'MONTHLY BURN', bp.monthlyBurn ? '$' + Number(bp.monthlyBurn).toLocaleString('en-US') : '—', 'new product ' + (bp.newProductEnvelope ? '$' + Number(bp.newProductEnvelope).toLocaleString('en-US') : '—'), T.acc);
  metricCard(ctx, T, x + 396, y, 196, 78, 'RUNWAY', bp.runwayMonths ? bp.runwayMonths + ' mo' : '—', 'growth ' + (bp.growthTarget || '—'), T.amber);
  const rx = x, rw = 384;
  panel(ctx, T, rx, y + 90, rw, 152);
  txt(ctx, 'FINANCIAL PLAN', rx + 14, y + 110, 8.4, T.dim, 700);
  const plan = live.businessPlan || {};
  const lines = [];
  if (plan.financialPlan) lines.push(plan.financialPlan);
  if (plan.runwayMonths) lines.push('Runway target: ' + plan.runwayMonths + ' months');
  if (plan.milestones && plan.milestones.length) plan.milestones.slice(0, 2).forEach((m) => lines.push(m));
  if (!lines.length) txt(ctx, 'No financial plan recorded yet', rx + 14, y + 140, 9.5, T.dim, 600);
  lines.slice(0, 4).forEach((line, i) => txt(ctx, '· ' + clean(line, 62), rx + 14, y + 138 + i * 22, 8.4, T.ink, 500, 'left', rw - 28));
  const bx = x + 396, bw = 196;
  drawList(ctx, T, bx, y + 90, bw, 152, 'Budget lines', arr((live.blueprint && live.blueprint.finance && live.blueprint.finance.budgetLines) || []).map((l) => ({ title: l })), { empty: 'No budget lines recorded', max: 4, rowH: 26, titleChars: 24 });
}

function drawOpsBoard(ctx, T, live, spec, t, v) {
  const x = 24, y = 62;
  const wf = live.workflow || {};
  const stages = arr(wf.stages);
  panel(ctx, T, x, y, 592, 148);
  txt(ctx, 'OPERATIONS FLOW', x + 14, y + 20, 8.4, T.dim, 700);
  if (!stages.length) {
    txt(ctx, wf.title ? clean(wf.title, 52) : 'No workflow has been run yet', x + 14, y + 56, 10, T.dim, 600);
    txt(ctx, 'Start a workflow in Startup HQ to populate this board.', x + 14, y + 76, 8.2, T.dim, 500);
  } else {
    stages.slice(0, 4).forEach((s, i) => {
      const bx = x + 20 + i * 144, bw = 126, by = y + 40;
      rr(ctx, bx, by, bw, 84, 10); ctx.fillStyle = T.panel2; ctx.fill();
      const c = statusColor(T, s.status);
      rr(ctx, bx, by, bw, 4, 2); ctx.fillStyle = c; ctx.fill();
      txt(ctx, upper(s.title || s.key, 20), bx + 10, by + 26, 7.6, T.ink, 700, 'left', bw - 20);
      txt(ctx, upper(s.status || 'pending', 14), bx + 10, by + 46, 8.2, c, 700);
      txt(ctx, clean(s.roleName || s.role || '', 16), bx + 10, by + 62, 7, T.dim, 600);
      txt(ctx, clean(s.room || s.roomName || '', 16), bx + 10, by + 74, 7, T.dim, 600);
    });
    const done = stages.filter((s) => /done|complete/i.test(String(s.status))).length;
    txt(ctx, done + ' / ' + stages.length + ' stages complete' + (wf.running ? ' · workflow running' : ''), x + 20, y + 138, 7.6, T.dim, 600);
  }
  const yy = y + 158;
  const tasks = live.tasks || {};
  panel(ctx, T, x, yy, 592, 84);
  txt(ctx, 'RESOURCE LOAD', x + 14, yy + 20, 8.4, T.dim, 700);
  const bars = [
    ['TASKS OPEN', tasks.total ? (tasks.open || 0) / Math.max(1, tasks.total) : 0, String(tasks.open || 0), T.acc],
    ['COMPLETED', tasks.total ? (tasks.completed || 0) / Math.max(1, tasks.total) : 0, String(tasks.completed || 0), T.green],
    ['EVIDENCE', tasks.total ? Math.min(1, (tasks.evidence || 0) / Math.max(1, tasks.total)) : 0, String(tasks.evidence || 0), T.amber],
    ['TEAM PRESENT', live.activity && live.activity.npcs ? Math.min(1, (live.activity.working || 0) / Math.max(1, live.activity.npcs)) : 0, String((live.activity && live.activity.working) || 0) + '/' + String((live.activity && live.activity.npcs) || 0), T.acc]
  ];
  bars.forEach(([l, r, val, c], i) => {
    const bx = x + 14 + i * 146;
    txt(ctx, l, bx, yy + 42, 7.4, T.dim, 700);
    txt(ctx, val, bx + 118, yy + 43, 9.5, T.ink, 700, 'right');
    bar(ctx, bx, yy + 50, 118, 4.5, r, c, T);
  });
}

function drawTicketsBoard(ctx, T, live, spec, t, v) {
  const x = 24, y = 62;
  const tasks = live.tasks || {};
  const recent = arr(tasks.recent).slice().reverse();
  panel(ctx, T, x, y, 400, 242);
  txt(ctx, 'LIVE QUEUE · TASKS', x + 14, y + 20, 8.4, T.dim, 700);
  if (!recent.length) txt(ctx, 'No tasks in the queue yet', x + 14, y + 50, 10, T.dim, 600);
  recent.slice(0, 6).forEach((k, i) => {
    const yy = y + 34 + i * 33;
    if (i % 2 === 0) { rr(ctx, x + 8, yy - 4, 384, 30, 6); ctx.fillStyle = hexA(T.ink, T.dark ? 0.03 : 0.04); ctx.fill(); }
    txt(ctx, clean(k.id || '', 8), x + 16, yy + 14, 8, T.dim, 700);
    txt(ctx, clean(k.title, 38), x + 68, yy + 14, 8.8, T.ink, 600, 'left', 210);
    pill(ctx, upper(k.status || 'open', 12), x + 290, yy + 2, hexA(statusColor(T, k.status), 0.16), statusColor(T, k.status), 6.5);
    txt(ctx, clean(k.assigneeName || '', 12), x + 388, yy + 22, 7, T.dim, 600, 'right');
  });
  const rx = 412, rw = 204;
  panel(ctx, T, rx, y, rw, 118);
  txt(ctx, 'QUEUE HEALTH', rx + 14, y + 20, 8.4, T.dim, 700);
  serif(ctx, String(tasks.open || 0), rx + 14, y + 58, 32, T.ink, 500);
  txt(ctx, 'open tasks', rx + 54, y + 56, 8.2, T.dim, 600);
  txt(ctx, String(tasks.completed || 0) + ' completed', rx + 14, y + 80, 8.2, T.green, 700);
  bar(ctx, rx + 14, y + 92, rw - 28, 5, tasks.total ? (tasks.completed || 0) / tasks.total : 0, T.green, T);
  drawList(ctx, T, rx, y + 128, rw, 114, 'Team online', arr(live.staffNow).map((p) => ({ title: p.name, meta: clean(p.state || '', 12), status: /idle|seated/i.test(String(p.state)) ? 'ready' : 'working' })), { empty: 'No one on this floor', max: 3, rowH: 26, titleChars: 18 });
}

function drawPeopleBoard(ctx, T, live, spec, t, v) {
  const x = 24, y = 62;
  const staff = arr(live.staffNow && live.staffNow.length ? live.staffNow : live.staff);
  panel(ctx, T, x, y, 400, 242);
  txt(ctx, 'TEAM IN THIS ROOM', x + 14, y + 20, 8.4, T.dim, 700);
  if (!staff.length) txt(ctx, 'No team members present', x + 14, y + 50, 10, T.dim, 600);
  staff.slice(0, 6).forEach((p, i) => {
    const yy = y + 32 + i * 33;
    rr(ctx, x + 14, yy, 25, 25, 7); ctx.fillStyle = hexA(T.acc, 0.2); ctx.fill();
    txt(ctx, (S(p.name, '?')[0] || '?').toUpperCase(), x + 26.5, yy + 17, 10, T.acc, 700, 'center');
    txt(ctx, clean(p.name, 22), x + 48, yy + 11, 9.4, T.ink, 700, 'left', 160);
    txt(ctx, clean(p.title || p.role || '', 24), x + 48, yy + 23, 7.6, T.dim, 600, 'left', 190);
    const st = clean(p.currentTask ? p.currentTask.title : (p.state || 'in room'), 22);
    pill(ctx, upper(st, 20), x + 240, yy + 3, hexA(statusColor(T, p.state), 0.16), statusColor(T, p.state), 6.4);
  });
  const rx = 412, rw = 204;
  panel(ctx, T, rx, y, rw, 114);
  txt(ctx, 'HEADCOUNT', rx + 14, y + 20, 8.4, T.dim, 700);
  txt(ctx, String(staff.length), rx + 14, y + 58, 34, T.ink, 500);
  txt(ctx, 'in the room now', rx + 56, y + 56, 8.2, T.dim, 600);
  txt(ctx, String((live.activity && live.activity.working) || 0) + ' active', rx + 14, y + 82, 8.2, T.green, 700);
  drawList(ctx, T, rx, y + 124, rw, 118, 'Most recent events', arr(live.events).slice(0, 3).map((e) => ({ title: e.label || e.type, meta: e.roleName || '' })), { empty: 'No events yet', max: 3, rowH: 26, titleChars: 22 });
}

function drawMeetingBoard(ctx, T, live, spec, t, v) {
  const x = 24, y = 62;
  const wf = live.workflow || {};
  const stages = arr(wf.stages);
  drawList(ctx, T, x, y, 360, 242, 'Agenda · workflow stages', stages.map((s) => ({ title: s.title || s.key, meta: s.roleName || s.role || '', status: s.status })), { empty: wf.title ? clean(wf.title, 30) : 'No meeting workflow yet', max: 5 });
  const rx = 372, rw = 244;
  panel(ctx, T, rx, y, rw, 116);
  txt(ctx, 'DECISION', rx + 14, y + 20, 8.4, T.dim, 700);
  serif(ctx, clean(wf.title || 'No active decision flow', 34), rx + 14, y + 46, 16, T.ink, 500, 'left', rw - 28);
  txt(ctx, wf.running ? 'Running now' : (wf.status ? 'Status: ' + wf.status : 'Idle'), rx + 14, y + 68, 8, wf.running ? T.green : T.dim, 700);
  txt(ctx, stages.length ? stages.filter((s) => /done|complete/i.test(String(s.status))).length + ' of ' + stages.length + ' stages complete' : '', rx + 14, y + 90, 7.8, T.dim, 600, 'left', rw - 28);
  panel(ctx, T, rx, y + 126, rw, 116);
  txt(ctx, 'LATEST REPORT', rx + 14, y + 146, 8.4, T.dim, 700);
  if (live.report) {
    txt(ctx, clean(live.report.title, 30), rx + 14, y + 168, 9.6, T.ink, 700, 'left', rw - 28);
    txt(ctx, clean(live.report.text, 120), rx + 14, y + 184, 7.6, T.dim, 500, 'left', rw - 28);
    txt(ctx, clean((live.report.source || 'local') + ' · ' + (live.report.iso || '').slice(11, 19), 26), rx + 14, y + 218, 7.2, T.acc, 600);
  } else txt(ctx, 'No report saved yet', rx + 14, y + 168, 9, T.dim, 600);
}

function drawCeoBoard(ctx, T, live, spec, t, v) {
  const x = 24, y = 62;
  const bp = live.business || {};
  const tasks = live.tasks || {};
  metricCard(ctx, T, x, y, 186, 78, 'ARR', bp.arrCurrent || '—', 'target ' + (bp.arrTarget || '—'), T.ink);
  metricCard(ctx, T, x + 198, y, 186, 78, 'GROWTH', bp.growthTarget || '—', 'plan target', T.green);
  metricCard(ctx, T, x + 396, y, 196, 78, 'RUNWAY', bp.runwayMonths ? bp.runwayMonths + ' mo' : '—', 'burn ' + (bp.monthlyBurn ? '$' + Number(bp.monthlyBurn).toLocaleString('en-US') : '—'), T.acc);
  panel(ctx, T, x, y + 90, 396, 152);
  txt(ctx, 'EXECUTION', x + 14, y + 110, 8.4, T.dim, 700);
  drawProgressRow(ctx, T, x + 14, y + 132, 360, 'Tasks complete', tasks.total ? tasks.completed / tasks.total : 0, String(tasks.completed || 0) + '/' + String(tasks.total || 0), T.green);
  drawProgressRow(ctx, T, x + 14, y + 162, 360, 'Deliverables verified', tasks.total ? Math.min(1, (tasks.deliverables || 0) / Math.max(1, tasks.total)) : 0, String(tasks.deliverables || 0), T.acc);
  const ar = (() => { const a = Number(String(bp.arrCurrent || '').replace(/[^0-9.]/g, '')); const b = Number(String(bp.arrTarget || '').replace(/[^0-9.]/g, '')); return (a > 0 && b > 0) ? Math.min(1, a / b) : 0; })();
  drawProgressRow(ctx, T, x + 14, y + 192, 360, 'ARR progress', ar, bp.arrCurrent || '—', T.amber);
  drawList(ctx, T, x + 408, y + 90, 184, 152, 'Top priorities', arr(live.priorities).slice(0, 4).map((p) => ({ title: p.title, status: p.status })), { empty: 'No priorities recorded', max: 4, rowH: 28, titleChars: 22 });
}

function drawWellbeingBoard(ctx, T, live, spec, t, v) {
  const x = 24, y = 62;
  const act = live.activity || {};
  panel(ctx, T, x, y, 372, 242);
  txt(ctx, 'TEAM PULSE · LIVE', x + 14, y + 20, 8.4, T.dim, 700);
  for (let k = 0; k < 3; k++) {
    ctx.beginPath();
    for (let i = 0; i <= 68; i++) {
      const amp = 3 + Math.min(7, num([act.working, act.talking, act.moving][k]) * 1.6);
      const px = x + 16 + i * 5; const py = y + 76 + k * 26 + Math.sin(i * 0.16 + t * (0.6 + k * 0.15) + k * 1.7) * amp;
      i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
    }
    ctx.strokeStyle = hexA([T.acc, T.green, T.amber][k], 0.78); ctx.lineWidth = 1.8; ctx.stroke();
  }
  ['WORKING', 'TALKING', 'MOVING'].forEach((l, i) => txt(ctx, l + ' ' + num([act.working, act.talking, act.moving][i], 0), x + 16 + i * 118, y + 158, 7.6, T.dim, 700));
  serif(ctx, String(act.npcs || 0), x + 14, y + 206, 36, T.ink, 500);
  txt(ctx, 'people in this room', x + 72, y + 204, 9, T.dim, 600);
  pill(ctx, 'LIVE FLOOR', x + 270, y + 184, T.accSoft, T.accentText, 7);
  const rx = 408, rw = 208;
  drawList(ctx, T, rx, y, rw, 242, 'Who is here', arr(live.staffNow).slice(0, 5).map((p) => ({ title: p.name, meta: clean(p.state || '', 14) })), { empty: 'Empty floor', max: 5, rowH: 32, titleChars: 20 });
}

function drawLibraryBoard(ctx, T, live, spec, t, v) {
  const x = 24, y = 62;
  const docs = arr(live.documents);
  const kn = live.knowledge || {};
  drawList(ctx, T, x, y, 372, 242, 'Documents', docs.map((d) => ({ title: d.title, meta: d.ownerName || d.owner || '', status: 'stored' })), { empty: 'No shared documents recorded yet', max: 6 });
  const rx = 384, rw = 232;
  panel(ctx, T, rx, y, rw, 242);
  txt(ctx, 'SHARED KNOWLEDGE', rx + 14, y + 20, 8.4, T.dim, 700);
  serif(ctx, String(kn.count || 0), rx + 14, y + 58, 34, T.ink, 500);
  txt(ctx, arr(kn.items).length ? 'published findings' : 'no findings yet', rx + 64, y + 56, 8.2, T.dim, 600);
  arr(kn.items).slice(-5).forEach((item, i) => {
    const yy = y + 86 + i * 28;
    ctx.beginPath(); ctx.arc(rx + 20, yy - 3, 2.6, 0, Math.PI * 2); ctx.fillStyle = T.acc; ctx.fill();
    txt(ctx, clean(item.title || item.text || '', 32), rx + 30, yy, 8.6, T.ink, 600, 'left', rw - 44);
    txt(ctx, clean(item.authorName || item.author || '', 18), rx + 30, yy + 11, 7, T.dim, 600);
  });
  if (!arr(kn.items).length) txt(ctx, 'Publish a finding from a task to populate this wall.', rx + 14, y + 96, 8.2, T.dim, 500, 'left', rw - 28);
}

function drawDefaultBoard(ctx, T, live, spec, t, v) {
  drawSummary(ctx, T, live, t);
}

function drawSummary(ctx, T, live, t) {
  const x = 24, y = 62;
  txt(ctx, 'LIVE ROOM STATE', x, y, 8.4, T.dim, 700);
  drawList(ctx, T, x, y + 10, 592, 110, 'Workflow', arr(live.workflow && live.workflow.stages).map((s) => ({ title: s.title || s.key, status: s.status, meta: s.roleName || s.role || '' })), { empty: 'No workflow has been run yet', max: 3, rowH: 26 });
  drawList(ctx, T, x, y + 130, 592, 112, 'Recent tasks', arr(live.tasks && live.tasks.recent).slice().reverse().map((k) => ({ title: k.title, status: k.status, meta: k.assigneeName || '' })), { empty: 'No tasks yet', max: 3, rowH: 26 });
}

export function drawLiveBoard(ctx, item, live, time = 0) {
  const spec = item.spec || {};
  const T = themeOf(spec);
  const t = time || 0;
  const v = item.variant || 0;
  const W = BOARD_W, H = BOARD_H;
  ctx.clearRect(0, 0, W, H);
  if (!T.dark) {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#f6f0e6'); g.addColorStop(1, '#e9dfcf');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = hexA('#5a4a36', 0.06); ctx.lineWidth = 1;
    for (let x = 0; x < W; x += 24) { ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); ctx.stroke(); }
    for (let y = 0; y < H; y += 24) { ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); ctx.stroke(); }
  } else {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, T.bg); g.addColorStop(1, T.bg2);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = T.line; ctx.lineWidth = 1;
    for (let x = 0; x < W; x += 32) { ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); ctx.stroke(); }
    for (let y = 0; y < H; y += 32) { ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); ctx.stroke(); }
  }
  const L = live || {};
  drawHeader(ctx, T, L, spec, t);
  if (!L.ready) {
    drawEmpty(ctx, T, 24, 62, 592, 242, 'Connecting to the live room state…');
  } else {
    ctx.save();
    const kind = spec.kind === 'board' ? 'board' : spec.kind;
    const fn = ({
      board: drawWhiteboard,
      strategy: drawStrategyBoard, design: drawDesignBoard, code: drawCodeBoard,
      neural: drawNeuralBoard, research: drawNeuralBoard, growth: drawGrowthBoard,
      brand: drawBrandBoard, finance: drawFinanceBoard, ops: drawOpsBoard,
      tickets: drawTicketsBoard, support: drawTicketsBoard, people: drawPeopleBoard, hr: drawPeopleBoard,
      meeting: drawMeetingBoard, ceo: drawCeoBoard, wellbeing: drawWellbeingBoard, library: drawLibraryBoard
    })[kind] || drawDefaultBoard;
    const localSpec = Object.assign({}, spec, { _variant: v });
    fn(ctx, T, L, localSpec, t, v);
    ctx.restore();
  }
  drawFooter(ctx, T, L, spec, t);
  if (item.flash > 0.01) {
    ctx.fillStyle = `rgba(255,255,255,${item.flash * 0.12})`; ctx.fillRect(0, 0, W, H);
  }
  item.texture.needsUpdate = true;
}
