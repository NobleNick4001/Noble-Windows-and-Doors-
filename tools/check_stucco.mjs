// Stucco repair is named without paint, and the customer window line says it is included.
// Run: node tools/check_stucco.mjs
import { readFileSync } from 'node:fs';
import { data, settings, compactWindowLine, quoteLine, lineIncludesStuccoRepair, stuccoState, summaryLines, totals, STUCCO_INCLUDED } from '../js/core.js';

const read = (name) => JSON.parse(readFileSync(new URL('../data/' + name, import.meta.url), 'utf8'));
data.install = read('install.json');
data.rates = read('rates.json');
data.options = read('options.json');
data.promos = { codes: [] };
settings.taxPct = 0;

const fail = (msg) => { console.error('FAIL', msg); process.exitCode = 1; };
const eq = (actual, expected, msg) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) fail(msg + ' — ' + JSON.stringify(actual));
};
const has = (text, needle, msg) => {
  if (!String(text).includes(needle)) fail(msg + ' — missing ' + needle);
};
const lacks = (text, needle, msg) => {
  if (String(text).includes(needle)) fail(msg + ' — found ' + needle);
};

eq(data.install.stuccoRepair.name, 'Stucco repair', 'the estimate option is named Stucco repair');
eq(data.install.stuccoRepair.price, 650, 'the stucco price stays 650');
eq(data.install.surcharges.find((row) => row.id === 'stucco-repair').name, 'Stucco repair', 'the builder add-on is named Stucco repair');
eq(data.install.surcharges.find((row) => row.id === 'stucco-repair').amount, 650, 'the builder add-on stays 650');
eq(data.install.doors.addons.find((row) => row.id === 'door-stucco').name, 'Stucco Repair', 'the door stucco add-on is unchanged');

const kitchen = { id: 'w1', brand: 'andersen', series: '100', type: 'hslider', color: 'ww', w: 36, h: 48, qty: 1, unit: 500, label: 'Kitchen', options: [], addons: [], install: { type: 'standard', surcharges: [] } };
const bath = { ...kitchen, id: 'w2', label: 'Bath' };
const covered = { lines: [kitchen, bath], extras: [], promoCode: '', stuccoRepair: { on: true, qty: null } };
eq(stuccoState(covered).name, 'Stucco repair', 'the priced name has no paint');
eq(stuccoState(covered).qty, 2, 'quantity follows the window count');
eq(lineIncludesStuccoRepair(covered, kitchen), true, 'the first window includes stucco repair');
eq(lineIncludesStuccoRepair(covered, bath), true, 'the second window includes stucco repair');
eq(lineIncludesStuccoRepair({ ...covered, stuccoRepair: { on: true, qty: 1 } }, bath), false, 'a short quantity does not cover a later window');
eq(compactWindowLine(kitchen, { estimate: covered }).detail.includes(STUCCO_INCLUDED), true, 'the presentation line says it is included');
eq(quoteLine(kitchen, { estimate: covered, ascii: true }).details.includes(STUCCO_INCLUDED), true, 'the PDF line says it is included');
eq(quoteLine(bath, { estimate: { ...covered, stuccoRepair: { on: false } } }).details.includes(STUCCO_INCLUDED), false, 'a quote without stucco does not claim it');

const priced = totals(covered);
const rows = summaryLines(priced, { includeMaterials: false });
eq(rows.some((row) => /stucco/i.test(row.label)), false, 'the customer total has no separate stucco price');
eq(rows.find((row) => row.id === 'install').label, 'Installation', 'installation stays one combined price');
if (priced.labor < 650) fail('stucco still rolls into Installation');

const contract = readFileSync(new URL('../js/pages/contract.js', import.meta.url), 'utf8');
has(contract, 'Includes stucco repair for', 'the agreement names stucco repair');
lacks(contract, 'and paint', 'the agreement does not add paint to stucco repair');
lacks(contract, 'Does not include paint.', 'the agreement no longer talks about paint in this sentence');
has(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), "const CACHE = 'nwd-sales-v101-five-year-warranty'", 'service worker cache was bumped');

if (process.exitCode) console.error('stucco check failed');
else console.log('stucco check ok');
