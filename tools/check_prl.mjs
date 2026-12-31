// PRL dealer formulas, the shared 45% customer step, and the AX650 install schedule.
import { readFileSync } from 'node:fs';
import { data, priceWindow, installUnit, totals, dealerToCustomer, quoteLine, compactWindowLine } from '../js/core.js';
import { prlQuote, prlQuoteMessage } from '../js/prl.js';
import { HELD_PRL } from '../js/held-configs.js';

const load = (p) => JSON.parse(readFileSync(p, 'utf8'));
data.rates = load('data/rates.json');
data.variableRates = load('data/variable-rates.json');
data.options = load('data/options.json');
data.install = load('data/install.json');
data.promos = load('data/promos.json');
data.ax650 = load('data/milgard-ax650.json');
data.prl = load('data/prl.json');

const errs = [];
const check = (ok, msg) => { if (!ok) errs.push(msg); };
const near = (actual, expected, msg) => check(Math.abs(Number(actual) - expected) < 0.02, `${msg}: ${actual} != ${expected}`);
const money = (n) => Math.round(Number(n) * 100) / 100;

function line(extra = {}) {
  return {
    brand: 'prl', series: 'max', type: 'multislide', panels: 3, color: 'bronze-anodized',
    w: 144, h: 96, qty: 1, unitsPerLine: 1, glass: 'sb70', rolling: 'bottom',
    thermal: false, nailOn: false, narrowInterlock: false, narrowStile: false,
    finish: 'bronze', layout: 'standard',
    screen: false, bifoldThermal: false, label: 'Family room',
    install: { type: 'prl', surcharges: [] },
    ...extra,
  };
}

const sq = (w, h) => w * h / 144;
const aRaw = 1451.53 * 3 + 30.81 * sq(144, 96) - 1236.96;
const a = line();
const aq = prlQuote(data.prl, a);
near(aq.raw, aRaw, '3-panel 144x96 formula');
check(aq.cost === 6075, '3-panel 144x96 dealer ' + aq.cost);
const ap = priceWindow(a);
near(ap.unit, money(6075 / (1 - data.rates.grossMargin)), '3-panel customer');
near(dealerToCustomer(6075), 6075 / 0.55, 'dealerToCustomer is dealer / 0.55');
check(installUnit(a.install, a) === 2000, '3-panel install ' + installUnit(a.install, a));

const bRaw = (1451.53 * 4 + 30.81 * sq(192, 96) - 1236.96) * 1.21 + 455;
const b = line({ panels: 4, w: 192, thermal: true, nailOn: true });
const bq = prlQuote(data.prl, b);
near(bq.raw, bRaw, 'thermal then nail-on');
check(bq.cost === Math.round(bRaw), '4-panel thermal nail-on dealer ' + bq.cost);
check(Math.abs(bRaw - ((1451.53 * 4 + 30.81 * sq(192, 96) - 1236.96 + 455) * 1.21)) > 1, 'nail-on is not inside the thermal multiplier');

const inter = prlQuote(data.prl, line({ narrowInterlock: true }));
near(inter.raw, aRaw + 360, 'narrow interlock is a flat $360');
check(inter.cost === aq.cost + 360, 'narrow interlock dealer is base plus 360');
const thermalOnly = prlQuote(data.prl, line({ thermal: true }));
const thermalInter = prlQuote(data.prl, line({ thermal: true, narrowInterlock: true }));
near(thermalInter.raw, thermalOnly.raw + 360, 'narrow interlock is outside the thermal multiplier');
check(quoteLine(line({ ...a, unit: ap.unit, narrowInterlock: true })).details.includes('1 in. narrow interlock'), 'quote names the narrow interlock');
const bp = priceWindow(b);
near(bp.unit, money(bq.cost / 0.55), '4-panel customer');
check(installUnit(b.install, b) === 2500, '4-panel install');

const cRaw = 1392.99 * 4 + 25.99 * sq(144, 96);
const c = line({ series: 'bifold', type: 'bifold', panels: 4, rolling: 'top' });
const cq = prlQuote(data.prl, c);
near(cq.raw, cRaw, 'bifold formula');
check(cq.cost === 8067, 'bifold 4-panel 144x96 dealer ' + cq.cost);
const cp = priceWindow(c);
near(cp.unit, money(8067 / 0.55), 'bifold customer');
check(installUnit(c.install, c) === 2500, 'bifold install');
const bottom = prlQuote(data.prl, line({ series: 'bifold', type: 'bifold', panels: 4, rolling: 'bottom' }));
near(bottom.raw, cRaw * 1.0555, 'bottom-rolling factor');
check(bottom.cost === Math.round(cRaw * 1.0555), 'bottom-rolling dealer ' + bottom.cost);

const eaRaw = aRaw * 1.03;
const ea = prlQuote(data.prl, line({ glass: 'ea' }));
near(ea.raw, eaRaw, 'Energy Advantage on multi-slide');
check(!ea.quoteRequired && ea.cost === Math.round(eaRaw), 'Energy Advantage is priced on multi-slide');

const tooNarrow = prlQuote(data.prl, line({ w: 71, h: 80 }));
check(!tooNarrow.quoteRequired && tooNarrow.errors.some((e) => /72 to 287.5 in for 3 panels/.test(e)) && tooNarrow.cost == null, 'under 24 in per panel is not quoted');
check(priceWindow(line({ w: 71, h: 80 })).unit == null, 'under 24 in per panel has no price');
check(installUnit(line({ w: 71, h: 80 }).install, line({ w: 71, h: 80 })) === 0, 'an unquoted opening adds no installation');
const small = prlQuote(data.prl, line({ w: 72, h: 80 }));
check(small.cost === 4350 && small.cost > 0, '3-panel 72x80 minimum dealer ' + small.cost);
const wider = prlQuote(data.prl, line({ w: 96, h: 80 }));
check(wider.cost > small.cost, 'a wider door costs more');
check(prlQuote(data.prl, line({ panels: 4, w: 96, h: 80 })).cost > 0, '4-panel 96 in minimum is quoted');
check(prlQuote(data.prl, line({ panels: 4, w: 95, h: 80 })).cost == null, '4-panel under 96 in is not quoted');
check(prlQuote(data.prl, line({ panels: 5, w: 120, h: 80 })).cost > 0, '5-panel 120 in minimum is quoted');
check(prlQuote(data.prl, line({ panels: 5, w: 119, h: 80 })).cost == null, '5-panel under 120 in is not quoted');

const two = prlQuote(data.prl, line({ panels: 2 }));
check(!two.quoteRequired && two.cost == null && two.errors.length > 0, '2 panels are outside the range');
const six = prlQuote(data.prl, line({ panels: 6, w: 200 }));
check(six.quoteRequired && six.cost == null && /Get a PRL quote/.test(prlQuoteMessage(six)), '6 panels say Get a PRL quote');
const sixNarrow = prlQuote(data.prl, line({ panels: 6, w: 100 }));
check(sixNarrow.quoteRequired && sixNarrow.errors.some((e) => /width/i.test(e)), '6 panels still flag a bad width');

for (const extra of [
  { finish: 'other' },
  { layout: 'pocket' },
  { layout: 'corner' },
  { series: 'bifold', type: 'bifold', rolling: 'top', screen: true },
  { series: 'bifold', type: 'bifold', rolling: 'top', bifoldThermal: true },
  { series: 'bifold', type: 'bifold', rolling: 'top', glass: 'ea' },
]) {
  const q = prlQuote(data.prl, line(extra));
  check(q.quoteRequired && q.cost == null && /Get a PRL quote/.test(prlQuoteMessage(q)), 'not priced ' + JSON.stringify(extra));
  check(priceWindow(line(extra)).unit == null, 'no customer price ' + JSON.stringify(extra));
}

check(prlQuote(data.prl, line({ w: 143, h: 80 })).cost != null, '3-panel 143 in is still quoted');
check(prlQuote(data.prl, line({ w: 287.5, h: 120 })).cost != null, 'multi-slide maximum is quoted');
check(prlQuote(data.prl, line({ w: 287.6, h: 96 })).cost == null, 'multi-slide over 287.5 is not quoted');
check(prlQuote(data.prl, line({ series: 'bifold', type: 'bifold', rolling: 'top', w: 95.5, h: 80 })).cost != null, 'bifold minimum is quoted');
check(prlQuote(data.prl, line({ series: 'bifold', type: 'bifold', rolling: 'top', w: 168, h: 119 })).cost != null, 'bifold maximum is quoted');
check(prlQuote(data.prl, line({ series: 'bifold', type: 'bifold', rolling: 'top', h: 119.1 })).cost == null, 'bifold over 119 is not quoted');

const saved = { ...a, unit: ap.unit };
const spoken = JSON.stringify(quoteLine(saved)) + JSON.stringify(compactWindowLine(saved));
check(!/margin|dealer|\bcost\b/i.test(spoken), 'quote lines do not say cost or margin');
check(quoteLine(saved).title.startsWith('PRL '), 'quote title names PRL');

// Jason Alvarado dealer quotes, Jun 3–Dec 9 2026. maxPct is |app dealer − quote| / quote.
// Revisions: Q303709 orig stays because the revision changed the height. Q311180's
// 5-panel bottom-rolling price is the same-size pair that sets the 5.55% factor.
// Q312623 is a slider plus storefront, so the app does not price that opening.
const jason = [
  ['Q300345 Kirch', { w: 143, h: 95.5 }, 6081.83, 0.017],
  ['Q303709 Kogen 95.5', { panels: 5, w: 287.5, h: 95.5 }, 12052.31, 0.017],
  ['Q303709 Kogen 120', { panels: 5, w: 287.5, h: 120 }, 13309.09, 0.017],
  ['Q308608', { panels: 4, w: 192, h: 80 }, 7728.87, 0.017],
  ['Q308817 Schaeufele', { w: 175.5, h: 95.5 }, 6701.59, 0.017],
  ['Q308819 Michieli', { w: 159.5, h: 95 }, 6391.72, 0.017],
  ['Q312484 Schaeufele', { w: 173, h: 95 }, 6649.77, 0.017],
  ['Q312498 Crowley', { w: 168, h: 84 }, 6084.48, 0.017],
  ['Q312489 Crowley', { w: 144, h: 80 }, 5611.09, 0.017],
  ['Q312494 Crowley thermal', { w: 168, h: 84, thermal: true }, 7341.54, 0.02],
  ['Q312491 Crowley thermal', { w: 144, h: 80, thermal: true }, 6847.78, 0.02],
  ['Q303952 Adamson bifold', { series: 'bifold', type: 'bifold', panels: 3, w: 95.5, h: 95.5, rolling: 'top' }, 5948.67, 0.03],
  ['Q305850 Adamson bifold', { series: 'bifold', type: 'bifold', panels: 3, w: 95.5, h: 95.5, rolling: 'top' }, 5998.67, 0.03],
  ['Q311188 Hoolehan bifold', { series: 'bifold', type: 'bifold', panels: 5, w: 143, h: 119, rolling: 'top' }, 10053.19, 0.02],
  ['Q311180 Hoolehan bottom', { series: 'bifold', type: 'bifold', panels: 5, w: 143, h: 119, rolling: 'bottom' }, 10611.25, 0.01],
  ['Q311180 Hoolehan 4-panel bottom', { series: 'bifold', type: 'bifold', panels: 4, w: 143, h: 119, rolling: 'bottom' }, 9398, 0.035],
  ['Q312496 Crowley bifold', { series: 'bifold', type: 'bifold', panels: 4, w: 168, h: 84, rolling: 'top' }, 8047.25, 0.02],
  ['Q312492 Crowley bifold', { series: 'bifold', type: 'bifold', panels: 4, w: 144, h: 80, rolling: 'top' }, 7479.55, 0.03],
];
for (const [name, extra, jasonDealer, maxPct] of jason) {
  const got = prlQuote(data.prl, line(extra));
  const gap = got.cost == null ? Infinity : Math.abs(got.cost - jasonDealer) / jasonDealer;
  check(got.cost != null && gap <= maxPct, `${name} dealer ${got.cost} vs Jason ${jasonDealer} (${(gap * 100).toFixed(2)}%)`);
}

const schokEa = prlQuote(data.prl, line({ panels: 4, w: 192, h: 84, glass: 'ea' }));
check(schokEa.cost === 8260, 'Q313740 Schok all-operable Energy Advantage dealer ' + schokEa.cost);
check(Math.abs(schokEa.cost - 7836.76) / 7836.76 < 0.06, 'Q313740 stays within 6% of Jason');

const newRiver = prlQuote(data.prl, line({ panels: 4, w: 191.5, h: 95.5, glass: 'ea', nailOn: true }));
check(newRiver.cost === 9192, 'Q312621 New River dealer ' + newRiver.cost);
check((newRiver.cost - 7991.65) / 7991.65 > 0.10, 'Q312621 stays above Jason because three panels are fixed');

check(data.prl.products.multislide.narrowInterlock === 360, 'interlock rate is the Chen difference');
check(data.prl.products.multislide.narrowStilePerFoot === 3.3, 'stile rate is $3.30 per foot');
check(7065 - 6705 === 360, 'Q314601 minus Q314602 is $360');
const chenPlain = prlQuote(data.prl, line({ w: 132, h: 120 }));
const chenStile = prlQuote(data.prl, line({ w: 132, h: 120, narrowStile: true }));
const chenBoth = prlQuote(data.prl, line({ w: 132, h: 120, narrowStile: true, narrowInterlock: true }));
check(chenPlain.cost === 6507, 'Chen standard assembly dealer ' + chenPlain.cost);
check(chenStile.cost === 6705, 'Q314602 narrow stile dealer ' + chenStile.cost);
check(chenBoth.cost === 7065, 'Q314601 stile plus interlock dealer ' + chenBoth.cost);
near(chenStile.raw - chenPlain.raw, 198, 'Chen stile upcharge is $198');
near(chenBoth.raw - chenStile.raw, 360, 'Chen interlock stays $360 on top of the stile');
const stileShort = prlQuote(data.prl, line({ w: 143, h: 95.5, narrowStile: true }));
const stileShortBase = prlQuote(data.prl, line({ w: 143, h: 95.5 }));
near(stileShort.raw - stileShortBase.raw, 3.3 * 2 * 3 * 95.5 / 12, 'stile upcharge follows height');
check(stileShort.raw - stileShortBase.raw < 198, 'a shorter door has a smaller stile upcharge than Chen');
check(!HELD_PRL.includes('narrow-stile') && !HELD_PRL.includes('narrow-interlock'), 'narrow stile and interlock are offered');
check(quoteLine(line({ ...a, unit: 1, narrowStile: true })).details.includes('1 in. narrow stile'), 'quote names the narrow stile');

const schokTwo = prlQuote(data.prl, line({ panels: 2, w: 118, h: 96 }));
check(schokTwo.cost == null, 'Q313754 2-panel 118 in. opening is not quoted');
const storefront = prlQuote(data.prl, line({ panels: 2, w: 95.75, h: 95.5 }));
check(storefront.cost == null, 'Q312623 slider plus storefront is not quoted as a 2-panel door');

const job = totals({ lines: [saved], extras: [], promoCode: '', percentDiscount: 0, stuccoRepair: { on: false } });
near(job.windows, ap.unit, 'product is the materials line');
near(job.install, 2000, 'installation is separate');
near(job.labor, 2000, 'installation total is that one price');

if (errs.length) {
  console.error(errs.join('\n'));
  process.exit(1);
}
console.log(`ok  PRL 3x144x96 dealer $${aq.cost} customer $${ap.unit} install $2000`);
console.log(`ok  PRL thermal+screen dealer $${bq.cost} customer $${bp.unit}`);
console.log(`ok  PRL bifold dealer $${cq.cost} customer $${cp.unit} bottom $${bottom.cost}`);

const swCache = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
if (!swCache.includes("const CACHE = 'nwd-sales-v105-quote-layout'")) {
  console.error('FAIL service worker cache should be nwd-sales-v105-quote-layout');
  process.exitCode = 1;
}
