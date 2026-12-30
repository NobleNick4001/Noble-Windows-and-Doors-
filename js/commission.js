// Monthly sales commission. Constants live in data/commission.json.
// Dealer cost is not stored on the estimate. The client recomputes it from the
// same price books the quote already uses, then applies the commission rule.
import {
  data, totals, priceWindow, isPrlLine, isCustomLine,
  clearMarginProfile, setMarginProfile, marginProfile, RETAIL_MARGIN,
} from './core.js';
import { prlQuote } from './prl.js';
import { phoenixParts } from '../supabase/functions/hubspot-sync/followup.js';
import {
  currentMonth, formatPhoenix, monthKey,
} from '../supabase/functions/_shared/assistant.js';

export const DEFAULT_COMMISSION_RULES = Object.freeze({
  baseRate: 0.08,
  benchmarkMargin: 0.40,
  excessShare: 0.50,
  marginCap: 0.55,
  weeklyDraw: 1500,
});

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

let activeRules = { ...DEFAULT_COMMISSION_RULES };

export function commissionRules() {
  return { ...activeRules };
}

export function setCommissionRules(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const num = (value, fallback) => {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  };
  const capRaw = src.marginCap;
  const cap = capRaw == null || capRaw === '' ? null : num(capRaw, DEFAULT_COMMISSION_RULES.marginCap);
  activeRules = {
    baseRate: num(src.baseRate, DEFAULT_COMMISSION_RULES.baseRate),
    benchmarkMargin: num(src.benchmarkMargin, DEFAULT_COMMISSION_RULES.benchmarkMargin),
    excessShare: num(src.excessShare, DEFAULT_COMMISSION_RULES.excessShare),
    marginCap: cap != null && cap > 0 && cap < 1 ? cap : null,
    weeklyDraw: num(src.weeklyDraw, DEFAULT_COMMISSION_RULES.weeklyDraw),
  };
  return commissionRules();
}

export function priceAtMargin(materialCost, margin) {
  const cost = Number(materialCost) || 0;
  const m = Number(margin);
  if (!(cost > 0) || !(m > 0 && m < 1)) return 0;
  return r2(cost / (1 - m));
}

export function computeCommission({ materialCost = 0, labor = 0, materialSold = 0, rules } = {}) {
  const cfg = rules ? { ...DEFAULT_COMMISSION_RULES, ...rules } : commissionRules();
  const cost = r2(materialCost);
  const laborAmt = r2(labor);
  const sold = r2(materialSold);
  const materialAt40 = priceAtMargin(cost, cfg.benchmarkMargin);
  const cap = cfg.marginCap;
  const materialAtCap = cap != null ? priceAtMargin(cost, cap) : null;
  const soldForSplit = materialAtCap == null ? sold : Math.min(sold, materialAtCap);
  const excess = Math.max(0, r2(soldForSplit - materialAt40));
  const baseSale = r2(materialAt40 + laborAmt);
  const baseline = r2(cfg.baseRate * baseSale);
  const split = r2(cfg.excessShare * excess);
  const commission = r2(baseline + split);
  return {
    materialAt40,
    materialAtCap,
    labor: laborAmt,
    baseSale,
    materialSold: sold,
    excess,
    baseline,
    split,
    commission,
    belowBenchmark: sold + 0.009 < materialAt40,
    splitCapped: materialAtCap != null && sold > materialAtCap + 0.009,
  };
}

function retailKeep() {
  const g = Number(data.rates?.grossMargin);
  const margin = Number.isFinite(g) && g > 0 && g < 1 ? g : RETAIL_MARGIN;
  return 1 - margin;
}

function withRetailPrices(fn) {
  const saved = marginProfile();
  const hadProfile = !!(saved.enforced || saved.email || saved.floor != null);
  clearMarginProfile();
  try {
    return fn();
  } finally {
    if (hadProfile) setMarginProfile(saved);
    else clearMarginProfile();
  }
}

export function dealerCostOfLine(line) {
  if (!line || line.pricePending || line.unavailable || line.quoteRequired || line.unpriced) return 0;
  const qty = Number(line.qty) || 0;
  if (!(qty > 0)) return 0;
  if (isPrlLine(line)) {
    const q = prlQuote(data.prl, line);
    if (!q || q.cost == null) return 0;
    return r2(Number(q.cost) * qty);
  }
  return withRetailPrices(() => {
    const priced = priceWindow(line);
    if (priced && !priced.blocked && priced.unit != null) {
      return r2(Number(priced.unit) * qty * retailKeep());
    }
    const stored = Number(line.unit);
    if (Number.isFinite(stored) && stored > 0) return r2(stored * qty * retailKeep());
    if (isCustomLine(line)) {
      const custom = Number(line.supplierPrice);
      if (Number.isFinite(custom) && custom > 0) return r2(custom * qty * retailKeep());
    }
    return 0;
  });
}

export function dealerCostOfEstimate(estimate) {
  return r2((estimate?.lines || []).reduce((sum, line) => sum + dealerCostOfLine(line), 0));
}

export function laborOfEstimate(estimate) {
  const t = totals(estimate);
  const laborOff = Number(t.promo?.laborAmount) || 0;
  return r2((Number(t.labor) || 0) - laborOff + (Number(t.wall) || 0) + (Number(t.extras) || 0));
}

export function materialSoldOfEstimate(estimate) {
  return r2(totals(estimate).taxable);
}

export function saleTotalOfEstimate(estimate) {
  return r2(totals(estimate).total);
}

export function estimateCommission(estimate, rules) {
  const materialCost = dealerCostOfEstimate(estimate);
  const labor = laborOfEstimate(estimate);
  const materialSold = materialSoldOfEstimate(estimate);
  const priced = computeCommission({ materialCost, labor, materialSold, rules });
  return {
    ...priced,
    saleTotal: saleTotalOfEstimate(estimate),
    customer: estimate?.customer?.name || estimate?.customer_name || 'Customer',
  };
}

export function phoenixDateKey(value) {
  if (!value) return '';
  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const p = phoenixParts(value);
  if (!Number.isFinite(p.year)) return '';
  return `${p.year}-${String(p.month + 1).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

export function monthDateKeys(month) {
  const start = phoenixDateKey(month.start);
  const end = phoenixDateKey(new Date(month.end.getTime() - 1));
  return { start, end };
}

export function inPhoenixMonth(dateKey, month) {
  if (!dateKey) return false;
  const { start, end } = monthDateKeys(month);
  return dateKey >= start && dateKey <= end;
}

export function wonDateKey(estimate) {
  const wonOn = estimate?.wonOn || estimate?.won_on;
  if (wonOn) return phoenixDateKey(wonOn);
  return phoenixDateKey(estimate?.depositPaidAt || estimate?.deposit_paid_at || estimate?.wonAt || estimate?.won_at);
}

export function presentedDateKey(estimate) {
  return phoenixDateKey(estimate?.presentedAt || estimate?.presented_at);
}

export function isWonJob(estimate) {
  if (!estimate || estimate.deletedAt || estimate.deleted_at) return false;
  if (estimate.status === 'lost' || estimate.lostAt || estimate.lost_at) return false;
  return estimate.status === 'won' || !!(estimate.wonAt || estimate.won_at || estimate.depositPaidAt || estimate.deposit_paid_at || estimate.wonOn || estimate.won_on);
}

export function isOpenJob(estimate) {
  if (!estimate || estimate.deletedAt || estimate.deleted_at) return false;
  if (isWonJob(estimate)) return false;
  if (estimate.status === 'lost' || estimate.lostAt || estimate.lost_at) return false;
  return estimate.status === 'presented' || estimate.status === 'signed';
}

export function weeksSoFar(month, now = new Date()) {
  if (!month?.start) return 0;
  const current = currentMonth(now);
  const asOf = monthKey(month) === monthKey(current) ? now : new Date(month.end.getTime() - 1);
  if (asOf.getTime() < month.start.getTime()) return 0;
  const day = phoenixParts(asOf).day;
  return Math.max(0, Math.ceil(day / 7));
}

export function drawForMonth(month, now = new Date(), rules) {
  const cfg = rules ? { ...commissionRules(), ...rules } : commissionRules();
  const weeks = weeksSoFar(month, now);
  const weekly = r2(cfg.weeklyDraw);
  return { weeks, weekly, paid: r2(weeks * weekly) };
}

function jobRow(estimate, { projected = false, rules } = {}) {
  const priced = estimateCommission(estimate, rules);
  const whenKey = projected ? presentedDateKey(estimate) : wonDateKey(estimate);
  return {
    id: estimate.id || estimate.remoteId,
    ownerId: estimate.ownerId || estimate.owner_id || '',
    customer: priced.customer,
    saleTotal: priced.saleTotal,
    commission: priced.commission,
    projected,
    belowBenchmark: priced.belowBenchmark,
    splitCapped: priced.splitCapped,
    when: whenKey,
    whenLabel: formatJobDate(whenKey),
  };
}

export function commissionSnapshot({ estimates = [], ownerId = null, month, now = new Date(), rules } = {}) {
  const mine = (estimates || []).filter((row) => {
    if (!row || row.deletedAt || row.deleted_at) return false;
    if (!ownerId) return true;
    const owner = row.ownerId || row.owner_id;
    return owner === ownerId;
  });
  const won = mine.filter((row) => isWonJob(row) && inPhoenixMonth(wonDateKey(row), month))
    .map((row) => jobRow(row, { projected: false, rules }));
  const open = mine.filter((row) => isOpenJob(row) && inPhoenixMonth(presentedDateKey(row), month))
    .map((row) => jobRow(row, { projected: true, rules }));
  const earned = r2(won.reduce((sum, row) => sum + row.commission, 0));
  const projected = r2(open.reduce((sum, row) => sum + row.commission, 0));
  const draw = drawForMonth(month, now, rules);
  return {
    won,
    open,
    earned,
    projected,
    combined: r2(earned + projected),
    draw,
    minusDraws: r2(earned - draw.paid),
  };
}

export function formatJobDate(dateKey) {
  if (!dateKey) return '';
  return formatPhoenix(dateKey + 'T19:00:00.000Z', { month: 'short', day: 'numeric', year: 'numeric' });
}
