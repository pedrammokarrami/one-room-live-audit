/* =========================================================
   CHARACTER VALIDATION & PERFORMANCE DASHBOARD (character-dashboard.html)
   Reads the reports the room saved (localStorage `character.validation.v1`
   and `character.perf.v1`); no hard-coded pass/fail numbers.
   ========================================================= */
import { scalabilityProfiles, PERF_BUDGETS } from '../character/perf-budget.js';

const VAL_KEY = 'character.validation.v1';
const PERF_KEY = 'character.perf.v1';
const errors = [];

const $ = (id) => document.getElementById(id);
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function reportError(e) {
  const msg = String((e && (e.stack || e.message)) || e);
  if (errors.length < 20) errors.push(msg);
  const el = $('cdErrors');
  if (el) { el.textContent = 'Errors: ' + errors.slice(0, 3).join(' | '); el.classList.remove('is-hidden'); }
}
window.addEventListener('error', (ev) => reportError(ev.error || ev.message));
window.addEventListener('unhandledrejection', (ev) => reportError(ev.reason));

function load(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (e) { return null; }
}
function fmt(v, unit) {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'number') return (Number.isInteger(v) ? String(v) : v.toFixed(3)) + (unit ? ' ' + unit : '');
  if (typeof v === 'object') return esc(JSON.stringify(v));
  return esc(String(v));
}

let validation = load(VAL_KEY);
let perf = load(PERF_KEY);

function renderValidation() {
  const host = $('cdChecks');
  const sum = $('cdValidationSummary');
  const meta = $('cdValidationMeta');
  const ev = $('cdEvidence');
  if (!validation || !Array.isArray(validation.checks) || !validation.checks.length) {
    if (meta) meta.textContent = 'no run yet';
    if (sum) sum.innerHTML = '<p class="dash-note">No validation run saved in this browser yet. Open the room, tap the info button (Controls and information) and press <b>Character validation</b>; the suite runs all 20 checks, saves the report here and opens this page. API: <code>ONE_ROOM.runCharacterValidation()</code>.</p>';
    if (ev) ev.innerHTML = '';
    if (host) host.innerHTML = '';
    return;
  }
  const checks = validation.checks;
  const pass = checks.filter((c) => c.pass).length;
  const fail = checks.length - pass;
  if (meta) meta.textContent = checks.length + ' checks · ' + pass + ' PASS · ' + fail + ' FAIL · profile ' + validation.profile + ' · run ' + (validation.savedAt || validation.finishedAt || validation.startedAt || '—');
  if (sum) {
    sum.innerHTML =
      '<div class="dash-score"><span>Validation</span><b style="color:' + (fail === 0 ? 'var(--lab-pass)' : 'var(--lab-fail)') + '">' + pass + '/' + checks.length + '</b><small>' +
      esc(validation.layout ? (validation.layout.identity + ' / ' + validation.layout.dept) : 'layout not recorded') + ' · simulated at ' + esc(String(validation.injected && validation.injected.simulatedAt || '—')) + ' s · profile ' + esc(validation.profile) + '</small></div>' +
      '<div class="dash-score"><span>Performance budget</span><b style="color:' + (validation.budget && validation.budget.withinBudget ? 'var(--lab-pass)' : 'var(--lab-fail)') + '">' +
      (validation.budget ? validation.budget.passed + '/' + validation.budget.measured : '—') + '</b><small>measured character metrics within the ' + esc(validation.profile) + ' profile budget</small></div>';
  }
  if (ev) {
    const files = Array.isArray(validation.evidenceFiles) ? validation.evidenceFiles : [];
    ev.innerHTML = files.length
      ? '<p class="dash-note"><b>Recorded evidence files:</b> ' + files.map((f) => '<code>' + esc(f) + '</code>').join(' · ') + '</p>'
      : '<p class="dash-note">Evidence metrics are recorded per check below. Screenshot files from the Playwright run are attached as CI artifacts when the suite runs in CI.</p>';
  }
  const head = '<tr><th>ID</th><th>Check</th><th>Status</th><th>Criterion</th><th>Measured</th><th>Detail</th></tr>';
  const rows = checks.map((c) =>
    '<tr class="val-row" data-check="' + esc(c.id) + '" data-key="' + esc(c.key) + '" data-status="' + (c.pass ? 'PASS' : 'FAIL') + '">' +
    '<td class="num">' + esc(c.id) + '</td><td><b>' + esc(c.label) + '</b></td>' +
    '<td><span class="badge ' + (c.pass ? 'PASS' : 'FAIL') + '">' + (c.pass ? 'PASS' : 'FAIL') + '</span></td>' +
    '<td>' + esc(c.criterion) + '</td><td>' + fmt(c.measured) + '</td><td>' + esc(c.detail) + '</td></tr>').join('');
  if (host) host.innerHTML = '<table class="dash-table"><thead>' + head + '</thead><tbody>' + rows + '</tbody></table>';
}

function renderPerf() {
  const host = $('cdPerf');
  const meta = $('cdPerfMeta');
  const rows = perf && Array.isArray(perf.rows) ? perf.rows : [];
  if (!rows.length) {
    if (meta) meta.textContent = 'no sweep yet';
    if (host) host.innerHTML = '<p class="dash-note">No performance sweep saved in this browser yet. Run <code>ONE_ROOM.runPerfProfileSweep()</code> in the room (or the validation run in CI) to measure LOW, MEDIUM and HIGH against their character budgets.</p>';
    return;
  }
  if (meta) meta.textContent = rows.length + ' profiles measured · last ' + (perf.at || '—');
  const head = '<tr><th>Metric</th>' + rows.map((r) => '<th>' + esc(r.profile.toUpperCase()) + ' measured / budget</th>').join('') + '</tr>';
  const metricKeys = rows[0].rows ? rows[0].rows.map((r) => r.key) : [];
  const labelOf = (key) => (rows[0].rows.find((r) => r.key === key) || {}).label || key;
  const unitOf = (key) => (rows[0].rows.find((r) => r.key === key) || {}).unit || '';
  const body = metricKeys.map((key) => {
    const cells = rows.map((r) => {
      const row = (r.rows || []).find((x) => x.key === key);
      if (!row || !row.measured) return '<td>—</td>';
      const ok = row.pass !== false;
      return '<td style="color:' + (ok ? 'var(--lab-pass)' : 'var(--lab-fail)') + '">' + fmt(row.value, row.unit) + ' / ' + fmt(row.budget, row.unit) + '</td>';
    }).join('');
    return '<tr><td><b>' + esc(labelOf(key)) + '</b>' + (unitOf(key) ? ' <small>(' + esc(unitOf(key)) + ')</small>' : '') + '</td>' + cells + '</tr>';
  }).join('');
  const summary = '<tr class="perf-profile-summary">' + rows.map((r) => '<td><span class="badge ' + (r.withinBudget ? 'PASS' : 'FAIL') + '">' + (r.withinBudget ? 'WITHIN BUDGET' : 'OVER BUDGET') + '</span> ' + r.passed + '/' + r.measuredRows + '</td>').join('') + '</tr>';
  const profileHead = '<tr><th>Profile results</th>' + rows.map((r) => '<td data-profile="' + esc(r.profile) + '"><b>' + esc(r.profile.toUpperCase()) + '</b> · ' + esc(r.withinBudget ? 'within budget' : ('failed: ' + (r.failed || []).join(', '))) + '</td>').join('') + '</tr>';
  host.innerHTML = '<div class="perf-profiles">' + rows.map((r) => '<span class="perf-profile" data-profile="' + esc(r.profile) + '" data-status="' + (r.withinBudget ? 'PASS' : 'FAIL') + '"></span>').join('') + '</div>' +
    '<table class="dash-table"><thead>' + head + '</thead><tbody>' + body + summary + '</tbody></table>' + '<table class="dash-table"><thead><tr><th>Profile</th><th>Result</th><th>Skinned triangles</th><th>Characters</th><th>Draw calls</th><th>FPS</th></tr></thead><tbody>' +
    rows.map((r) => '<tr><td><b>' + esc(r.profile.toUpperCase()) + '</b></td><td>' + esc((r.failed || []).length ? ('failed: ' + r.failed.join(', ')) : 'within budget') + '</td><td class="num">' + fmt(r.skinnedTriangles) + '</td><td class="num">' + fmt(r.measured && r.measured.characters) + '</td><td class="num">' + fmt(r.measured && r.measured.drawCalls) + '</td><td class="num">' + fmt(r.fps) + '</td></tr>').join('') +
    '</tbody></table>';
}

function renderScalability() {
  const host = $('cdScalability');
  const meta = $('cdScaleMeta');
  const profiles = scalabilityProfiles();
  const head = '<tr><th>Profile</th><th>Pixel ratio</th><th>Shadow map / casters</th><th>AO / bloom</th><th>Max NPC</th><th>Near / medium budget</th><th>Anim / AI updates</th><th>Far brain interval</th><th>Facial (near/med/far)</th><th>Far proxy</th><th>Physics (near/med/far)</th></tr>';
  const rows = profiles.map((p) =>
    '<tr class="scale-row" data-profile="' + esc(p.id) + '">' +
    '<td><b>' + esc(p.label) + '</b></td>' +
    '<td class="num">' + fmt(p.pixelRatio) + '</td>' +
    '<td>' + fmt(p.shadowMap) + ' / ' + fmt(p.shadowCasters) + '</td>' +
    '<td>' + esc(p.ao) + ' / ' + (p.bloom ? esc(String(p.bloom)) : 'off') + '</td>' +
    '<td class="num">' + p.maxNpc + '</td>' +
    '<td class="num">' + p.nearLimit + ' / ' + p.mediumLimit + '</td>' +
    '<td class="num">' + p.maxAnimationUpdates + ' / ' + p.maxAiUpdates + '</td>' +
    '<td class="num">' + p.brainFarInterval + ' s</td>' +
    '<td>' + esc(p.facial.near + ' / ' + p.facial.medium + ' / ' + p.facial.far) + '</td>' +
    '<td>' + (p.farProxy ? 'instanced silhouette' : 'full model') + '</td>' +
    '<td>' + esc(p.physics.near + ' / ' + p.physics.medium + ' / ' + p.physics.far) + '</td></tr>').join('');
  if (host) host.innerHTML = '<table class="dash-table"><thead>' + head + '</thead><tbody>' + rows + '</tbody></table>';
  if (meta) meta.textContent = profiles.length + ' scalability profiles · budgets in ms: sim/anim/physics/crowd/AI/facial = ' +
    profiles.map((p) => p.id + ' ' + [p.budget.simMsP95, p.budget.animMsP95, p.budget.physicsMsP95, p.budget.crowdMsP95, p.budget.aiMsP95, p.budget.facialMsP95].join('/')).join(' · ');
}

function refresh() {
  validation = load(VAL_KEY);
  perf = load(PERF_KEY);
  renderValidation();
  renderPerf();
  renderScalability();
  const dot = $('cdDot'), status = $('cdStatus');
  const hasData = !!(validation && validation.checks && validation.checks.length);
  if (dot) dot.className = 'lab-dot ' + (hasData ? (validation.fail === 0 ? 'is-good' : 'is-mid') : 'is-mid');
  if (status) status.textContent = hasData ? (validation.fail === 0 ? 'ALL PASS' : validation.fail + ' FAIL') : 'NO RUN';
}

const btn = $('cdRefresh');
if (btn) btn.addEventListener('click', refresh);
refresh();

window.CHARACTER_DASHBOARD = {
  ready: true,
  errors,
  refresh: () => { refresh(); return true; },
  report: () => validation,
  perfReport: () => perf,
  checks: () => (validation && validation.checks ? validation.checks.slice() : []),
  profiles: () => scalabilityProfiles(),
  budgets: () => PERF_BUDGETS
};
