/* =========================================================
   AUTONOMOUS STARTUP OS — deterministic finance engine

   AI can explain finance, but it must never be the calculator.
   Every number shown to the founder is computed here from explicit
   inputs; outputs carry provenance (Assumption / Calculated).
   ========================================================= */

export const FINANCE_DEFAULTS = {
  currency: 'USD',
  price: 49,
  customers: 0,
  newCustomersPerMonth: 6,
  growthRatePct: 8,
  churnRatePct: 2,
  cogsPerCustomer: 4,
  cacPerCustomer: 120,
  fixedMonthly: 86400,
  aiCostMonthly: 1500,
  cash: 2073600,
  headcount: 9,
  months: 24
};

const n = (v, fallback = 0) => { const x = Number(v); return Number.isFinite(x) ? x : fallback; };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round = (v, d = 2) => { const p = Math.pow(10, d); return Math.round(v * p) / p; };

export function normaliseInputs(input = {}) {
  const src = Object.assign({}, FINANCE_DEFAULTS, input || {});
  return {
    currency: String(src.currency || 'USD').slice(0, 8),
    price: Math.max(0, n(src.price, FINANCE_DEFAULTS.price)),
    customers: Math.max(0, Math.round(n(src.customers, 0))),
    newCustomersPerMonth: Math.max(0, n(src.newCustomersPerMonth, FINANCE_DEFAULTS.newCustomersPerMonth)),
    growthRatePct: clamp(n(src.growthRatePct, FINANCE_DEFAULTS.growthRatePct), -50, 100),
    churnRatePct: clamp(n(src.churnRatePct, FINANCE_DEFAULTS.churnRatePct), 0, 100),
    cogsPerCustomer: Math.max(0, n(src.cogsPerCustomer, FINANCE_DEFAULTS.cogsPerCustomer)),
    cacPerCustomer: Math.max(0, n(src.cacPerCustomer, FINANCE_DEFAULTS.cacPerCustomer)),
    fixedMonthly: Math.max(0, n(src.fixedMonthly, FINANCE_DEFAULTS.fixedMonthly)),
    aiCostMonthly: Math.max(0, n(src.aiCostMonthly, FINANCE_DEFAULTS.aiCostMonthly)),
    cash: n(src.cash, FINANCE_DEFAULTS.cash),
    headcount: Math.max(0, Math.round(n(src.headcount, FINANCE_DEFAULTS.headcount))),
    months: clamp(Math.round(n(src.months, FINANCE_DEFAULTS.months)), 6, 60)
  };
}

export function validateInputs(input) {
  const i = normaliseInputs(input);
  const warnings = [];
  if (i.cash < 0) warnings.push('Cash balance is negative.');
  if (i.price <= i.cogsPerCustomer) warnings.push('Price is at or below cost per customer; gross margin cannot be positive.');
  if (i.churnRatePct >= 50) warnings.push('Monthly churn is 50% or higher; every customer is nearly gone in a month.');
  if (i.fixedMonthly + i.aiCostMonthly <= 0) warnings.push('Operating costs are zero; the runway result is not meaningful.');
  if (i.customers > 0 && i.price * i.customers < i.fixedMonthly && i.newCustomersPerMonth <= 0) warnings.push('Current revenue covers less than fixed costs and no new customers are assumed.');
  return warnings;
}

export function computeModel(rawInputs = {}) {
  const i = normaliseInputs(rawInputs);
  const months = [];
  let customers = i.customers;
  let cash = i.cash;
  let firstNegativeMonth = null;
  let breakEvenMonth = null;
  let totalRevenue = 0, totalCogs = 0, totalOpex = 0;
  const startCash = cash;
  for (let m = 1; m <= i.months; m++) {
    const newCustomers = i.newCustomersPerMonth * Math.pow(1 + i.growthRatePct / 100, m - 1);
    const churned = customers * (i.churnRatePct / 100);
    customers = Math.max(0, customers + newCustomers - churned);
    const revenue = customers * i.price;
    const cogs = customers * i.cogsPerCustomer;
    const grossProfit = revenue - cogs;
    const opex = i.fixedMonthly + i.aiCostMonthly;
    const operatingProfit = grossProfit - opex;
    const cashStart = cash;
    cash = cash + operatingProfit;
    if (breakEvenMonth === null && operatingProfit >= 0) breakEvenMonth = m;
    if (firstNegativeMonth === null && cash < 0) firstNegativeMonth = m;
    totalRevenue += revenue; totalCogs += cogs; totalOpex += opex;
    months.push({
      month: m,
      label: 'M' + m,
      newCustomers: round(newCustomers, 1),
      customers: round(customers, 1),
      revenue: round(revenue, 2),
      cogs: round(cogs, 2),
      grossProfit: round(grossProfit, 2),
      opex: round(opex, 2),
      operatingProfit: round(operatingProfit, 2),
      netCashFlow: round(operatingProfit, 2),
      cashStart: round(cashStart, 2),
      cashEnd: round(cash, 2)
    });
  }
  const last = months[months.length - 1];
  const marginPerCustomer = i.price - i.cogsPerCustomer;
  const mrrStart = i.customers * i.price;
  const mrrEnd = last ? last.customers * i.price : mrrStart;
  const grossMarginPct = last && last.revenue > 0 ? round((last.grossProfit / last.revenue) * 100, 1) : null;
  const breakEvenUnits = marginPerCustomer > 0 ? Math.ceil((i.fixedMonthly + i.aiCostMonthly) / marginPerCustomer) : null;
  const ltv = i.churnRatePct > 0 && marginPerCustomer > 0 ? round(marginPerCustomer / (i.churnRatePct / 100), 2) : null;
  const ltvCacRatio = ltv !== null && i.cacPerCustomer > 0 ? round(ltv / i.cacPerCustomer, 2) : null;
  const paybackMonths = i.cacPerCustomer > 0 && marginPerCustomer > 0 ? round(i.cacPerCustomer / marginPerCustomer, 1) : null;

  let runwayMonths = null;
  let runwayStatus = 'unknown';
  if (i.cash >= 0) {
    if (firstNegativeMonth !== null) {
      const prev = months[firstNegativeMonth - 2];
      const prevCash = prev ? prev.cashEnd : i.cash;
      const burn = firstNegativeMonth === 1 ? -months[0].netCashFlow : -months[firstNegativeMonth - 1].netCashFlow;
      runwayMonths = round((firstNegativeMonth - 1) + (burn > 0 ? Math.max(0, prevCash) / burn : 0), 1);
      runwayStatus = 'exhausted-in-horizon';
    } else if (last && last.netCashFlow >= 0) {
      runwayStatus = 'cash-flow-positive';
    } else if (last) {
      const burn = -last.netCashFlow;
      runwayMonths = round(i.months + (burn > 0 ? Math.max(0, last.cashEnd) / burn : 0), 1);
      runwayStatus = 'beyond-horizon';
    }
  } else {
    runwayMonths = 0; runwayStatus = 'negative-cash';
  }

  const assumptions = [
    { key: 'price', label: 'Monthly price per customer', value: i.price, unit: i.currency, kind: 'Assumption', note: 'Editable input; not a verified market price.' },
    { key: 'newCustomersPerMonth', label: 'New customers in month 1', value: i.newCustomersPerMonth, unit: 'customers', kind: 'Assumption', note: 'Growth starts here and compounds monthly.' },
    { key: 'growthRatePct', label: 'Monthly growth in new customers', value: i.growthRatePct, unit: '%', kind: 'Assumption', note: 'Compounds new customer acquisition each month.' },
    { key: 'churnRatePct', label: 'Monthly churn', value: i.churnRatePct, unit: '%', kind: 'Assumption', note: 'Applied to the active customer base.' },
    { key: 'fixedMonthly', label: 'Monthly fixed operating costs', value: i.fixedMonthly, unit: i.currency, kind: 'Assumption', note: 'Salaries, tools, rent and other fixed items.' },
    { key: 'aiCostMonthly', label: 'Monthly AI and compute cost', value: i.aiCostMonthly, unit: i.currency, kind: 'Assumption', note: 'Model + infrastructure usage.' },
    { key: 'cash', label: 'Starting cash', value: i.cash, unit: i.currency, kind: 'Assumption', note: 'Starting cash balance.' },
    { key: 'breakEvenUnits', label: 'Break-even customers', value: breakEvenUnits, unit: 'customers', kind: 'Calculated', note: 'ceil((fixed + AI cost) / (price - cost per customer))' },
    { key: 'runwayMonths', label: 'Runway', value: runwayMonths, unit: 'months', kind: 'Calculated', note: 'Months until cash reaches zero under this scenario.' },
    { key: 'grossMarginPct', label: 'Gross margin at horizon', value: grossMarginPct, unit: '%', kind: 'Calculated', note: '(revenue - COGS) / revenue.' }
  ];

  return {
    inputs: i,
    months,
    summary: {
      currency: i.currency,
      mrrStart: round(mrrStart, 2),
      mrrEnd: round(mrrEnd, 2),
      arrEnd: round(mrrEnd * 12, 2),
      grossMarginPct,
      breakEvenUnits,
      breakEvenMonth,
      runwayMonths,
      runwayStatus,
      ltv,
      cac: i.cacPerCustomer,
      ltvCacRatio,
      paybackMonths,
      totalRevenue: round(totalRevenue, 2),
      totalOpex: round(totalOpex + totalCogs, 2),
      endingCash: round(cash, 2),
      startCash: round(startCash, 2),
      horizonMonths: i.months
    },
    assumptions,
    warnings: validateInputs(i),
    provenance: { method: 'deterministic', formulaVersion: 'finance-v1', inputs: 'User-assumed unless imported from recorded data', outputs: 'Calculated by finance engine' }
  };
}

export function scenarioInputs(input, kind) {
  const i = normaliseInputs(input);
  const round1 = (v) => Math.max(0, round(v, 3));
  if (kind === 'conservative') {
    return normaliseInputs(Object.assign({}, i, {
      newCustomersPerMonth: round1(i.newCustomersPerMonth * 0.65),
      growthRatePct: i.growthRatePct * 0.7,
      churnRatePct: clamp(i.churnRatePct * 1.35, 0, 100),
      price: round1(i.price * 0.92),
      fixedMonthly: round1(i.fixedMonthly * 1.05)
    }));
  }
  if (kind === 'optimistic') {
    return normaliseInputs(Object.assign({}, i, {
      newCustomersPerMonth: round1(i.newCustomersPerMonth * 1.4),
      growthRatePct: i.growthRatePct * 1.25,
      churnRatePct: clamp(i.churnRatePct * 0.75, 0, 100),
      price: round1(i.price * 1.05)
    }));
  }
  return i;
}

export function computeScenarios(input) {
  const kinds = ['conservative', 'base', 'optimistic'];
  const out = {};
  for (const k of kinds) {
    const model = computeModel(scenarioInputs(input, k));
    out[k] = { label: k[0].toUpperCase() + k.slice(1), inputs: model.inputs, summary: model.summary, months: model.months };
  }
  return out;
}

export function formatMoney(v, currency = 'USD') {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—';
  const nv = Number(v);
  const abs = Math.abs(nv);
  const cur = String(currency || 'USD').toUpperCase();
  const sym = cur === 'USD' ? '$' : (cur === 'EUR' ? '€' : (cur === 'GBP' ? '£' : cur + ' '));
  if (abs >= 1e9) return sym + (nv / 1e9).toFixed(2) + 'B';
  if (abs >= 1e6) return sym + (nv / 1e6).toFixed(2) + 'M';
  if (abs >= 1e4) return sym + Math.round(nv / 1e3) + 'k';
  return sym + Math.round(nv).toLocaleString('en-US');
}

export function formatNumber(v, d = 1) {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—';
  return Number(v).toLocaleString('en-US', { maximumFractionDigits: d });
}
