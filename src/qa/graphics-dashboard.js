/* =========================================================
   GRAPHICS CAPABILITY DASHBOARD (graphics-dashboard.html only)
   Builds every number on the page from the registry module.
   No hard-coded counts or scores.
   ========================================================= */

import {
  CATEGORIES, STATUSES, FEATURES, byStatus, byCategory, qualityScore, prioritizedWork, categoryName
} from './graphics-registry.js';

const BENCH_KEY = 'oneRoom.graphics.benchmarks.v1';
const filter = { status: 'ALL', priority: 'ALL', q: '' };

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function badge(status) { return '<span class="badge ' + esc(status) + '">' + esc(status.replace('_', ' ')) + '</span>'; }
function el(id) { return document.getElementById(id); }

/* ---------------- scores ---------------- */
function scoreTone(v) { return v >= 75 ? 'var(--lab-pass)' : v >= 50 ? 'var(--lab-partial)' : 'var(--lab-fail)'; }

function renderScores(benchRows) {
  const q = qualityScore();
  const c = q.counts;
  const measured = FEATURES.filter((f) => f.status === 'PASS' || f.status === 'PARTIAL').length;
  const testedRows = benchRows.length;
  const testedDesktops = benchRows.filter((b) => b.renderW >= 1280).length;
  /* Performance score is really "measured evidence coverage": how many
     capability records carry evidence, and whether real benchmarks were run. */
  const perf = Math.round(((measured / Math.max(1, q.applicable)) * 60 + (testedRows ? 25 : 0) + (testedDesktops ? 15 : 0)) * 10) / 10;
  const stability = testedRows ? Math.round((benchRows.filter((b) => b.errors === 0).length / benchRows.length) * 1000) / 10 : 0;
  const rows = [
    { label: 'Visual quality score', value: q.score + '%', sub: q.formula + ' · ' + q.applicable + ' applicable of ' + q.total + ' records. Weighted by evidence status, not a photorealism claim.', tone: q.score },
    { label: 'Performance score', value: testedRows ? perf + '%' : 'unmeasured', sub: testedRows ? 'Measured-evidence coverage: ' + measured + ' evidenced capabilities + ' + testedRows + ' benchmark runs in this browser.' : 'No benchmark rows recorded in this browser yet. Open the lab and run the 4s benchmark.', tone: perf },
    { label: 'Stability score', value: testedRows ? stability + '%' : 'unmeasured', sub: testedRows ? 'Share of recorded benchmark runs with zero runtime errors (' + testedRows + ' runs).' : 'No runs recorded yet.', tone: stability }
  ];
  el('dashScores').innerHTML = rows.map((r) =>
    '<div class="dash-score"><span>' + esc(r.label) + '</span><b style="color:' + scoreTone(r.tone) + '">' + esc(r.value) + '</b><small>' + esc(r.sub) + '</small></div>'
  ).join('');
}

function renderCounts() {
  const c = byStatus();
  const defs = [
    ['PASS', c.PASS, 'is-PASS'], ['PARTIAL', c.PARTIAL, 'is-PARTIAL'], ['FAIL', c.FAIL, 'is-FAIL'],
    ['MISSING', c.MISSING, 'is-MISSING'], ['NOT APPLICABLE', c.NOT_APPLICABLE, 'is-NA']
  ];
  el('dashCounts').innerHTML = defs.map(([label, n, cls]) =>
    '<div class="dash-count ' + cls + '"><span>' + esc(label) + '</span><b>' + n + '</b></div>'
  ).join('') + '<div class="dash-count"><span>TOTAL RECORDS</span><b>' + FEATURES.length + '</b></div>';
}

/* ---------------- benchmarks ---------------- */
function loadBench() {
  try {
    const raw = localStorage.getItem(BENCH_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (e) { return []; }
}

function renderBench(benchRows) {
  const box = el('dashBench');
  const meta = el('dashBenchMeta');
  const note = el('dashBenchNote');
  if (!benchRows.length) {
    box.innerHTML = '<p class="dash-note">No benchmark rows in this browser. Open the <a href="graphics-lab.html">Graphics Benchmark Lab</a>, press <b>Run 4s benchmark</b>, and rows will appear here (last 16, stored in localStorage).</p>';
    note.textContent = '';
    return;
  }
  meta.textContent = benchRows.length + ' runs · last ' + (benchRows[benchRows.length - 1].at || '-');
  const head = '<tr><th>When</th><th>Mode</th><th>Preset</th><th>Quality</th><th>Render</th><th>FPS avg</th><th>p50</th><th>p95</th><th>Draw calls</th><th>Triangles</th><th>Textures</th><th>Heap MB</th><th>Errors</th></tr>';
  const rows = benchRows.slice().reverse().map((b) =>
    '<tr>' +
    '<td>' + esc((b.at || '').replace('T', ' ').slice(0, 19)) + '</td>' +
    '<td><b>' + esc(b.mode) + '</b></td>' +
    '<td>' + esc(b.preset) + '</td>' +
    '<td>' + esc(b.quality) + '</td>' +
    '<td class="num">' + esc(b.renderW + '×' + b.renderH) + '</td>' +
    '<td class="num">' + (b.fpsAvg != null ? Number(b.fpsAvg).toFixed(1) : 'n/a') + '</td>' +
    '<td class="num">' + (b.frameMsP50 != null ? Number(b.frameMsP50).toFixed(1) : 'n/a') + '</td>' +
    '<td class="num">' + (b.frameMsP95 != null ? Number(b.frameMsP95).toFixed(1) : 'n/a') + '</td>' +
    '<td class="num">' + (b.drawCalls != null ? b.drawCalls : 'n/a') + '</td>' +
    '<td class="num">' + (b.triangles != null ? Math.round(b.triangles / 100) / 10 + 'k' : 'n/a') + '</td>' +
    '<td class="num">' + (b.textures != null ? b.textures : 'n/a') + '</td>' +
    '<td class="num">' + (b.jsHeapMB != null ? Number(b.jsHeapMB).toFixed(1) : 'n/a') + '</td>' +
    '<td>' + (b.errors === 0 ? '<span class="badge PASS">0</span>' : '<span class="badge FAIL">' + esc(b.errors) + '</span>') + '</td>' +
    '</tr>'
  ).join('');
  box.innerHTML = '<table class="dash-table">' + head + rows + '</table>';
  note.innerHTML = '<b>Notes:</b> these are single-browser runs from this device; "n/a" means the browser did not expose that API (for example JS heap outside Chromium, or a GPU timer). GPU time, real 4K panel refresh and desktop-class hardware were not available in this environment — those cells stay empty rather than estimated.';
}

/* ---------------- categories ---------------- */
function renderCategories() {
  const cats = byCategory();
  el('dashCats').innerHTML = cats.map((c) => {
    const n = Math.max(1, c.total);
    const seg = (cls, v) => v ? '<i class="dash-bar-' + cls + '" style="width:' + (v / n * 100).toFixed(1) + '%"></i>' : '';
    const small = [];
    if (c.counts.PASS) small.push(c.counts.PASS + ' pass');
    if (c.counts.PARTIAL) small.push(c.counts.PARTIAL + ' partial');
    if (c.counts.FAIL) small.push(c.counts.FAIL + ' fail');
    if (c.counts.MISSING) small.push(c.counts.MISSING + ' missing');
    if (c.counts.NOT_APPLICABLE) small.push(c.counts.NOT_APPLICABLE + ' n/a');
    return '<div class="dash-cat"><div class="dash-cat-head"><b>' + esc(c.name) + '</b><span>' + c.total + '</span></div>' +
      '<div class="dash-cat-bar">' + seg('pass', c.counts.PASS) + seg('partial', c.counts.PARTIAL) + seg('fail', c.counts.FAIL) + seg('missing', c.counts.MISSING) + seg('na', c.counts.NOT_APPLICABLE) + '</div>' +
      '<div class="dash-cat-small">' + (small.join(' · ') || 'empty') + '</div></div>';
  }).join('');
}

/* ---------------- registry table ---------------- */
function matchesFilter(f) {
  if (filter.status !== 'ALL' && f.status !== filter.status) return false;
  if (filter.priority !== 'ALL' && f.priority !== filter.priority) return false;
  if (filter.q) {
    const hay = (f.id + ' ' + f.name + ' ' + f.current + ' ' + f.plan + ' ' + f.acceptance + ' ' + f.testEvidence + ' ' + f.categoryName).toLowerCase();
    if (!hay.includes(filter.q)) return false;
  }
  return true;
}

function renderFilters() {
  const sb = el('dashStatusFilter');
  sb.innerHTML = '';
  for (const s of ['ALL', ...STATUSES]) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'lab-chip' + (filter.status === s ? ' is-active' : '');
    b.textContent = s === 'ALL' ? 'All' : s.replace('_', ' ');
    b.addEventListener('click', () => { filter.status = s; renderFilters(); renderTable(); });
    sb.appendChild(b);
  }
  const pb = el('dashPriorityFilter');
  pb.innerHTML = '';
  for (const p of ['ALL', 'P0', 'P1', 'P2', 'P3']) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'lab-chip' + (filter.priority === p ? ' is-active' : '');
    b.textContent = p === 'ALL' ? 'All priorities' : p;
    b.addEventListener('click', () => { filter.priority = p; renderFilters(); renderTable(); });
    pb.appendChild(b);
  }
}

function renderTable() {
  const list = FEATURES.filter(matchesFilter);
  el('dashRegCount').textContent = list.length + ' of ' + FEATURES.length + ' records';
  const head = '<tr><th>ID</th><th>Category</th><th>Feature</th><th>Status</th><th>Prio</th><th>Current implementation</th><th>Acceptance</th><th>Evidence</th></tr>';
  const rows = list.map((f) =>
    '<tr>' +
    '<td class="num">' + esc(f.id) + '</td>' +
    '<td>' + esc(f.categoryName) + '</td>' +
    '<td><b>' + esc(f.name) + '</b></td>' +
    '<td>' + badge(f.status) + '</td>' +
    '<td><span class="badge prio">' + esc(f.priority) + '</span></td>' +
    '<td>' + esc(f.current) + '</td>' +
    '<td>' + esc(f.acceptance) + '</td>' +
    '<td>' + esc(f.testEvidence) + (f.screenshotEvidence && f.screenshotEvidence !== 'none' ? '<br><small>' + esc(f.screenshotEvidence) + '</small>' : '') + '</td>' +
    '</tr>'
  ).join('');
  el('dashTable').innerHTML = '<table class="dash-table"><thead>' + head + '</thead><tbody>' + rows + '</tbody></table>';
  if (!list.length) el('dashTable').innerHTML = '<p class="dash-note">No records match the filter.</p>';
}

function renderNext() {
  const list = prioritizedWork().slice(0, 14);
  const head = '<tr><th>Prio</th><th>ID</th><th>Feature</th><th>Status</th><th>Next step (plan)</th></tr>';
  const rows = list.map((f) =>
    '<tr><td><span class="badge prio">' + esc(f.priority) + '</span></td>' +
    '<td class="num">' + esc(f.id) + '</td><td><b>' + esc(f.name) + '</b></td>' +
    '<td>' + badge(f.status) + '</td><td>' + esc(f.plan) + '</td></tr>'
  ).join('');
  el('dashNext').innerHTML = '<table class="dash-table"><thead>' + head + '</thead><tbody>' + rows + '</tbody></table>';
}

/* ---------------- boot ---------------- */
window.GRAPHICS_DASHBOARD = {
  ready: false,
  refresh() {
    const bench = loadBench();
    renderScores(bench);
    renderCounts();
    renderBench(bench);
    renderCategories();
    renderTable();
    renderNext();
    return true;
  },
  data() {
    const bench = loadBench();
    return {
      categories: CATEGORIES.length, records: FEATURES.length, counts: byStatus(),
      quality: qualityScore(), benchmarks: bench,
      next: prioritizedWork().slice(0, 14).map((f) => f.id)
    };
  },
  setFilter: (patch) => { Object.assign(filter, patch || {}); renderFilters(); renderTable(); return true; }
};

function init() {
  const search = el('dashSearch');
  if (search) search.addEventListener('input', () => { filter.q = search.value.trim().toLowerCase(); renderTable(); });
  renderFilters();
  window.GRAPHICS_DASHBOARD.refresh();
  window.GRAPHICS_DASHBOARD.ready = true;
  document.body.classList.add('dash-ready');
}
init();

export { FEATURES, CATEGORIES, STATUSES, categoryName };
