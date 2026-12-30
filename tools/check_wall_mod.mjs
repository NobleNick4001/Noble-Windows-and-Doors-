// Wall modification is its own labor line. 11 linear feet is $9,350.
// Run: node tools/check_wall_mod.mjs
import { readFileSync } from 'node:fs';
import { data, settings, summaryLines, totals } from '../js/core.js';
import { makeWallMod, wallModAmount, wallModRate, wallModText } from '../js/wall-mod.js';

data.install = JSON.parse(readFileSync(new URL('../data/install.json', import.meta.url), 'utf8'));
data.promos = { codes: [] };
data.options = { glass: [], frame: [] };
settings.taxPct = 0;

const fail = (msg) => { console.error('FAIL', msg); process.exitCode = 1; };
const eq = (actual, expected, msg) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) fail(msg + ' — ' + JSON.stringify(actual));
};
const has = (text, needle, msg) => {
  if (!String(text).includes(needle)) fail(msg + ' — missing ' + needle);
};

eq(wallModRate(data.install), 850, 'the rate is $850 per linear foot');
eq(wallModAmount('structural', 11, 0, 850), 9350, '11 linear feet is $9,350');
eq(wallModAmount('structural', 11.2, 0, 850), 9350, 'feet snap to the nearest half foot');
const structural = makeWallMod({ kind: 'structural', feet: 11, rate: 850, id: 'w1' });
eq(structural.amount, 9350, 'a structural line totals $9,350');
eq(structural.title, 'Wall Modification – 11 ln ft', 'the structural title includes the length');
has(structural.description, "approx. 11' wide", 'the description uses the length');
has(structural.description, 'Does not include door or door installation', 'the description leaves the door out');
const manual = makeWallMod({ kind: 'nonstructural', price: 400, id: 'w2' });
eq(manual.title, 'Wall Modification – Non-Structural', 'the non-structural title is fixed');
eq(manual.amount, 400, 'a non-structural line uses the typed price');
eq(makeWallMod({ kind: 'structural', feet: 0, rate: 850 }), null, 'zero feet does not add a line');

const door = { brand: 'prl', type: 'multislide', qty: 1, unit: 1000, install: { type: 'prl', surcharges: [] } };
const job = { lines: [door], extras: [], wallMods: [structural], promoCode: '', stuccoRepair: { on: false }, percentDiscount: 0 };
const t = totals(job);
eq(t.wall, 9350, 'the wall total is separate from the door');
eq(t.labor < 9350, true, 'wall modification is not folded into Installation');
const rows = summaryLines(t, { includeMaterials: false });
eq(rows.some((row) => row.id === 'wall-w1' && row.amount === 9350), true, 'the customer total has its own wall line');
eq(rows.find((row) => row.id === 'install').amount === t.labor, true, 'installation stays the door labor only');
if (t.tax > 0 && t.taxable === 1000) { /* wall labor is not taxed; materials are the door */ }
else if (Math.abs(t.tax - 91) > 0.02) fail('tax stays on the door materials — ' + t.tax);

const page = readFileSync(new URL('../js/pages/prl-ui.js', import.meta.url), 'utf8');
has(page, 'Wall modification', 'the multi-slide and bifold builder has the section');
has(page, 'wall-mod-structural', 'structural is a choice');
has(page, 'wall-mod-nonstructural', 'non-structural is a choice');
has(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), "const CACHE = 'nwd-sales-v103-five-year-warranty'", 'service worker cache was bumped');
has(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), 'js/wall-mod.js', 'the wall module is cached');

if (process.exitCode) console.error('wall mod check failed');
else console.log('wall mod check ok');
