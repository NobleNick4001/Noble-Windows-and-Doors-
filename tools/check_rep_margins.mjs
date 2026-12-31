import { readFileSync } from 'node:fs';
// Rep starting margin and discount floor. Run: node tools/check_rep_margins.mjs
import { data, settings, priceWindow, totals, dealerToCustomer, scaleFromRetail, setMarginProfile, clearMarginProfile, validateMarginPercents, FLOOR_MESSAGE } from '../js/core.js';

const fail = (msg) => { console.error('FAIL', msg); process.exitCode = 1; };
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const eq = (actual, expected, msg) => {
  if (Math.abs(actual - expected) > 0.001) fail(`${msg}: got ${actual}, expected ${expected}`);
};

clearMarginProfile();
eq(dealerToCustomer(1000), 1000 / 0.55, 'no profile stays at cost/0.55');

setMarginProfile({ start: 0.65, floor: 0.40, enforced: true, email: 'new@noblewandd.com' });
eq(dealerToCustomer(1000), 1000 / 0.35, '65% start is cost/0.35');
eq(scaleFromRetail(1000 / 0.55), 1000 / 0.35, 'a 45% retail price scales to cost/0.35');

data.rates = {
  grossMargin: 0.45,
  brands: [{ id: 'milgard', rates: { 'V250|ww|arch': { p75: 10, max: 10, estimated: false, n: 5 } }, derivedColors: {} }],
};
settings.rateSet = 'p75';
settings.roundToDollar = false;
const priced = priceWindow({ brand: 'milgard', series: 'V250', color: 'ww', type: 'arch', w: 50, h: 50, qty: 1, options: [] });
const cost = 10 * 100 * 0.60;
eq(priced.unit, r2(cost / 0.35), 'fallback price at 65% is cost/0.35');

const quote = (percent) => totals({
  lines: [{ unit: priced.unit, qty: 1, pricingMode: 'fallback', type: 'arch', brand: 'milgard', install: { override: 0 } }],
  extras: [], promoCode: '', percentDiscount: percent, stuccoRepair: { on: false, qty: null },
});
const floor = r2(priced.unit * 0.35 / 0.60);
const mild = quote(10);
eq(mild.taxable, r2(priced.unit * 0.9), '10% off a 65% price stays above the floor');
if (mild.floorHit) fail('a 10% discount should not hit the floor');

const stopped = quote(80);
eq(stopped.taxable, floor, 'floor holds the price at cost/0.60');
if (!stopped.floorHit) fail('floor was not enforced');
if (stopped.floorMessage !== FLOOR_MESSAGE) fail('floor message missing');
if (/margin/i.test(stopped.floorMessage)) fail('floor message must not say margin');
if (stopped.taxable + 0.001 < floor) fail('discount went below the floor');

data.promos = { codes: [{ code: 'NOBLE10', label: '10% off windows', type: 'percent', percent: 10, appliesToLabor: false }] };
setMarginProfile({ start: 0.45, floor: 0.40, enforced: true });
const retail = dealerToCustomer(1000);
const promoHit = totals({
  lines: [{ unit: retail, qty: 1, pricingMode: 'fallback', type: 'arch', brand: 'milgard', install: { override: 0 } }],
  extras: [], promoCode: 'NOBLE10', percentDiscount: 0, stuccoRepair: { on: false, qty: null },
});
const promoFloor = r2(r2(retail) * 0.55 / 0.60);
eq(promoHit.taxable, promoFloor, 'promo code stops at the floor');
if (!promoHit.floorHit) fail('promo did not hit the floor');

clearMarginProfile();
eq(dealerToCustomer(1000), 1000 / 0.55, 'clearing the profile restores cost/0.55');
if (validateMarginPercents('65', '40')) fail('65/40 should be valid');
if (validateMarginPercents('45', '40')) fail('45/40 should be valid');
if (!validateMarginPercents('30', '40')) fail('start below floor should be rejected');
if (!validateMarginPercents('65', '39')) fail('floor under 40 should be rejected');

if (process.exitCode) console.error('rep margin check failed');
else console.log('rep margin check ok', { at65: 1000 / 0.35, floor, promoFloor });

const swCache = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
if (!swCache.includes("const CACHE = 'nwd-sales-v105-quote-layout'")) {
  console.error('FAIL service worker cache should be nwd-sales-v105-quote-layout');
  process.exitCode = 1;
}
