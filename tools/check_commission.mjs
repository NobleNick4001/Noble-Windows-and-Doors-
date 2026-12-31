// Monthly commission math, Phoenix dates, privacy, and cache. Run: node tools/check_commission.mjs
import { readFileSync } from 'node:fs';
import { data, settings, clearMarginProfile, setMarginProfile, priceWindow, totals } from '../js/core.js';
import {
  DEFAULT_COMMISSION_RULES, commissionRules, computeCommission, dealerCostOfLine, estimateCommission,
  setCommissionRules, weeksSoFar, wonDateKey, commissionSnapshot, phoenixDateKey,
} from '../js/commission.js';
import { currentMonth, monthFromKey } from '../supabase/functions/_shared/assistant.js';

const fail = (msg) => { console.error('FAIL', msg); process.exitCode = 1; };
const eq = (actual, expected, msg) => {
  if (actual !== expected) fail(msg + ' — ' + JSON.stringify(actual) + ' !== ' + JSON.stringify(expected));
};
const near = (actual, expected, msg) => {
  if (Math.abs(Number(actual) - Number(expected)) > 0.001) fail(`${msg}: got ${actual}, expected ${expected}`);
};
const has = (text, needle, msg) => {
  if (!String(text).includes(needle)) fail(msg + ' — missing ' + needle);
};
const lacks = (text, needle, msg) => {
  if (String(text).includes(needle)) fail(msg + ' — found ' + needle);
};
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const readJson = (name) => JSON.parse(read('../data/' + name));

const fileRules = readJson('commission.json');
near(fileRules.baseRate, 0.08, 'config base rate is 8%');
near(fileRules.benchmarkMargin, 0.40, 'config benchmark margin is 40%');
near(fileRules.excessShare, 0.50, 'config excess share is 50%');
near(fileRules.marginCap, 0.55, 'config margin cap is 55%');
near(fileRules.weeklyDraw, 1500, 'config weekly draw is $1,500');
setCommissionRules(fileRules);
near(commissionRules().marginCap, 0.55, 'loaded rules keep the 55% cap');
near(DEFAULT_COMMISSION_RULES.baseRate, 0.08, 'default base rate matches the brief');

const brief = computeCommission({ materialCost: 6000, labor: 3000, materialSold: 12000, rules: { ...fileRules, marginCap: null } });
near(brief.materialAt40, 10000, 'material_cost $6,000 gives material_at_40 $10,000');
near(brief.baseSale, 13000, 'labor $3,000 makes base_sale $13,000');
near(brief.baseline, 1040, 'baseline is 8% of $13,000');
near(brief.excess, 2000, 'material sold $12,000 is $2,000 over the benchmark');
near(brief.split, 1000, 'the salesman gets 50% of the $2,000 excess');
near(brief.commission, 2040, 'the brief example pays $2,040');

const nickSold = computeCommission({ materialCost: 6000, labor: 0, materialSold: 12000, rules: { ...fileRules, marginCap: null } });
near(nickSold.materialAt40, 10000, 'Nick benchmark is $10,000');
near(nickSold.commission, 1800, 'benchmark $10,000 sold $12,000 pays $1,800');
const nickFlat = computeCommission({ materialCost: 6000, labor: 0, materialSold: 10000, rules: { ...fileRules, marginCap: null } });
near(nickFlat.commission, 800, 'sold $10,000 pays $800');
near(nickFlat.excess, 0, 'sold at the benchmark has no excess');

const under = computeCommission({ materialCost: 6000, labor: 3000, materialSold: 9000, rules: { ...fileRules, marginCap: null } });
near(under.excess, 0, 'sold under the benchmark has excess 0');
near(under.commission, 1040, 'under the benchmark still pays 8% of base_sale');
eq(under.belowBenchmark, true, 'sold under the benchmark raises the warning flag');

const capped = computeCommission({ materialCost: 6000, labor: 0, materialSold: 14000, rules: fileRules });
near(capped.materialAt40, 10000, 'capped case still uses the $10,000 benchmark');
near(capped.materialAtCap, 13333.33, 'the 55% price of $6,000 dealer cost is $13,333.33');
near(capped.excess, 3333.33, 'sold at $14,000 caps the excess at $3,333.33');
eq(capped.splitCapped, true, 'sold above 55% is marked capped');
const uncappedHigh = computeCommission({ materialCost: 6000, labor: 0, materialSold: 14000, rules: { ...fileRules, marginCap: null } });
near(uncappedHigh.excess, 4000, 'with no cap, sold $14,000 keeps the full $4,000 excess');

data.rates = readJson('rates.json');
data.variableRates = readJson('variable-rates.json');
data.options = readJson('options.json');
data.install = readJson('install.json');
data.promos = readJson('promos.json');
data.frameTypes = readJson('frame-types.json');
data.milgardOnelink = readJson('milgard-onelink.json');
data.obscureGlass = { patterns: [] };
data.prehung = readJson('prehung-doors.json');
data.ax650 = readJson('milgard-ax650.json');
data.prl = readJson('prl.json');
settings.rateSet = 'p75';
settings.roundToDollar = false;
clearMarginProfile();

const line = {
  brand: 'milgard', series: 'V250', type: 'hslider', color: 'ww', w: 36, h: 48, qty: 2,
  options: [], addons: [], install: { type: 'standard', surcharges: [], override: null, custom: null, frameType: 'zbar' },
};
const retail = priceWindow(line);
const dealer = dealerCostOfLine(line);
near(dealer, Math.round(retail.unit * 2 * 0.55 * 100) / 100, 'dealer cost is the 45% customer material times 0.55');
setMarginProfile({ start: 0.65, floor: 0.40, enforced: true, email: 'rep@noblewandd.com' });
near(dealerCostOfLine(line), dealer, 'a 65% starting margin does not change dealer cost');
clearMarginProfile();

const job = {
  id: 'job-1',
  ownerId: 'eric',
  status: 'won',
  customer: { name: 'Sample Won' },
  lines: [{ ...line, unit: retail.unit, qty: 2 }],
  extras: [],
  wallMods: [{ id: 'w1', title: 'Wall Modification', amount: 850 }],
  stuccoRepair: { on: true, qty: 1 },
  promoCode: '',
  percentDiscount: 0,
  wonOn: '2026-12-15',
  presentedAt: '2026-12-02T18:00:00.000Z',
};
const priced = estimateCommission(job, fileRules);
const t = totals(job);
near(priced.materialSold, t.taxable, 'material sold is the pre-tax material after discounts');
near(priced.labor, t.labor + t.wall, 'labor is installation plus stucco and wall modification');
if (priced.saleTotal <= priced.materialSold) fail('sale total still includes labor, shipping, and tax');
eq(priced.saleTotal, t.total, 'the job sale total is the estimate total');

eq(wonDateKey({ wonOn: '2026-12-15', wonAt: '2026-12-16T06:30:00.000Z' }), '2026-12-15', 'won_on is the Phoenix won date');
eq(wonDateKey({ wonAt: '2026-12-16T06:30:00.000Z' }), '2026-12-15', '11:30 PM Phoenix on Dec 15 stays Dec 15, not the UTC date');
eq(phoenixDateKey('2026-12-01'), '2026-12-01', 'a date-only value is not sliced through UTC');

const december = monthFromKey('2026-12');
eq(weeksSoFar(december, new Date('2026-12-30T20:00:00.000Z')), 5, 'Dec 30 Phoenix is week 5 of the month');
eq(weeksSoFar(december, new Date('2026-12-01T20:00:00.000Z')), 1, 'Dec 1 is the first draw week');
const november = monthFromKey('2026-11');
eq(weeksSoFar(november, new Date('2026-12-30T20:00:00.000Z')), 5, 'a past month counts every week of that month');

const snap = commissionSnapshot({
  estimates: [
    job,
    { ...job, id: 'other', ownerId: 'george', customer: { name: 'Other Rep' } },
    {
      id: 'open-1', ownerId: 'eric', status: 'presented', customer: { name: 'Open Job' },
      lines: job.lines, extras: [], wallMods: [], stuccoRepair: { on: false }, promoCode: '', percentDiscount: 0,
      presentedAt: '2026-12-10T18:00:00.000Z',
    },
  ],
  ownerId: 'eric',
  month: december,
  now: new Date('2026-12-30T20:00:00.000Z'),
  rules: fileRules,
});
eq(snap.won.length, 1, 'a rep snapshot keeps only that rep won jobs');
eq(snap.won[0].customer, 'Sample Won', 'the other rep job is not in Eric snapshot');
eq(snap.open.length, 1, 'open presented jobs this month are projected');
eq(snap.open[0].projected, true, 'open jobs are marked projected');
near(snap.draw.paid, 7500, 'five weeks of draw is $7,500');
near(snap.minusDraws, snap.earned - 7500, 'commission minus draws uses earned commission');

const sales = read('../js/pages/sales.js');
has(sales, 'Commission', 'the Sales page has a Commission snapshot');
has(sales, 'Draw paid this month', 'the draw is an informational line');
has(sales, 'Commission minus draws', 'commission minus draws is shown');
has(sales, 'Above 55% – split capped', 'jobs above 55% show the cap note');
has(sales, "id: 'commission-rep'", 'admin can pick a rep');
has(sales, 'loadCommissionPeople', 'the rep picker loads people only through the admin helper');
lacks(sales, 'materialCost', 'the Sales page does not show material cost');
lacks(sales, 'margin', 'the Sales page does not show margin');
has(sales, 'e.ownerId === uid', 'a sales user keeps only their own estimates');

const cloud = read('../js/cloud.js');
has(cloud, 'export async function loadCommissionPeople()', 'commission people load is a named helper');
has(cloud, 'if (!isAdmin()) return { people: [] };', 'a sales user cannot load the rep list');
has(cloud, 'won_on, deposit_paid_at', 'won date columns already on the estimate row are read');

const sw = read('../sw.js');
has(sw, "const CACHE = 'nwd-sales-v105-quote-layout'", 'service worker cache was bumped');
has(sw, 'js/commission.js', 'commission.js is cached');
has(sw, 'data/commission.json', 'commission.json is cached');

if (process.exitCode) console.error('commission check failed');
else console.log('commission check ok', { brief: brief.commission, nick: nickSold.commission, capExcess: capped.excess, dealer });
