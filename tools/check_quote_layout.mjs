// Client quote wording: glass package, frame, and selected options. No network.
import { readFileSync } from 'node:fs';
import { data, settings, quoteLine, glassPackageName, lineFeatures, typeName } from '../js/core.js';
import { customerLineTitle } from '../js/line-features.js';
import { ELEVATION_BOX, elevationModel } from '../js/pdf.js';

const read = (name) => JSON.parse(readFileSync(new URL('../data/' + name, import.meta.url), 'utf8'));
data.rates = read('rates.json');
data.options = read('options.json');
data.frameTypes = read('frame-types.json');
const obscure = read('obscure-glass.json');
data.obscureGlass = obscure;
data.obscureGlass.patterns = obscure.sections.flatMap((s) => s.patterns || []);
settings.rateSet = 'p75';

const fail = (msg) => { console.error('FAIL', msg); process.exitCode = 1; };
const eq = (actual, expected, msg) => { if (actual !== expected) fail(`${msg}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`); };
const has = (list, needle, msg) => { if (!list.includes(needle)) fail(msg + ' — missing ' + needle); };

eq(glassPackageName({ brand: 'milgard' }), 'SunCoat Max Low-E glass', 'Milgard glass');
eq(glassPackageName({ brand: 'andersen' }), 'Dual-Pane Low-E SmartSun', 'Andersen glass');
eq(glassPackageName({ brand: 'iwc' }), 'Xtreme Low-E', 'IWC glass');
eq(glassPackageName({ brand: 'iwc_window' }), 'Xtreme Low-E', 'IWC window brand');

const kitchen = quoteLine({
  label: 'Kitchen', brand: 'milgard', series: 'V300', type: 'hslider', color: 'ww',
  w: 45, h: 37.75, qty: 1, unit: 500,
  install: { frameType: 'zbar' }, options: ['screen'], addons: [],
});
eq(kitchen.title, 'Milgard V300 Horizontal Slider', 'milgard title');
eq(typeName('hslider'), 'Horizontal Slider', 'stored style name');
eq(typeName('hslider', 'code'), 'XO', 'slider code');
eq(typeName('xox', 'code'), 'XOX', 'three-lite code');
eq(typeName('vslider', 'code'), 'SH', 'single hung code');
eq(typeName('dshung', 'code'), 'DSH', 'double single hung code');
eq(typeName('twin_vslider', 'code'), 'DSH', 'andersen twin hung code');
eq(typeName('picture', 'code'), 'PW', 'picture code');
eq(typeName('casement', 'code'), 'CS', 'casement code');
eq(typeName('dcasement', 'code'), 'DCS', 'double casement code');
eq(typeName('twin_casement', 'code'), 'DCS', 'twin casement code');
eq(typeName('awning', 'code'), 'AWN', 'awning code');
eq(typeName('arch_xo', 'code'), 'ARCH/XO', 'arch slider code');
eq(typeName('arch_xox', 'code'), 'ARCH/XOX', 'arch xox code');
eq(typeName('arch_sh', 'code'), 'ARCH/SH', 'arch hung code');
eq(typeName('arch_hr', 'code'), 'HR/SH', 'half-round code');
eq(typeName('specialty_arch', 'code'), 'ARCH', 'equal-leg arch code');
eq(typeName('arch', 'code'), 'ARCH', 'older arch alias');
eq(typeName('archtop', 'code'), 'ARCH', 'equal-leg arch top code');
eq(typeName('arch_over_xo', 'code'), 'ARCH+XO', 'arch over xo code');
eq(typeName('arch_over_xox', 'code'), 'ARCH+XOX', 'arch over xox code');
eq(typeName('hvb', 'code'), 'PW/AWN', 'half vent code');
eq(typeName('2panel', 'code'), '2-Panel Sliding Door (OX/XO)', 'door names stay words');
eq(typeName('custom_supplier', 'code'), 'Custom unit (enter supplier price)', 'custom unit stays words');
eq(typeName('hslider', 'hint'), '', 'standard codes have no subtitle');
eq(typeName('arch_over_xo', 'hint'), 'Arch over XO', 'arch-over needs a subtitle');
eq(typeName('arch_hr', 'hint'), 'Half-round', 'half-round needs a subtitle');
eq(kitchen.location, 'Kitchen', 'location');
eq(kitchen.size, '45″ × 37¾″', 'size');
has(kitchen.details, 'White / White', 'color');
has(kitchen.details, 'Z-bar', 'z-bar');
has(kitchen.details, 'SunCoat Max Low-E glass', 'milgard glass line');
has(kitchen.details, 'Screen', 'screen');
if (kitchen.details.some((d) => /tempered|obscure|grid/i.test(d))) fail('unselected glass options were invented');

const tempered = quoteLine({
  label: 'Master', brand: 'milgard', series: 'V300', type: 'vslider', color: 'bw',
  w: 36, h: 60, qty: 1, unit: 10, install: { frameType: 'nailfin' }, addons: ['tempered'], options: ['tempered'],
});
has(tempered.details, 'Nailing fin', 'nailing fin');
has(tempered.details, 'Tempered (safety) glass', 'tempered');
has(tempered.details, 'Black / White', 'two-tone color stays');

const bath = quoteLine({
  label: 'Bath', brand: 'milgard', series: 'V300', type: 'casement', color: 'ww',
  w: 24, h: 36, qty: 1, unit: 10, install: { frameType: 'block' },
  addons: ['obscure'], options: ['obscure', 'milgard-p516'],
});
has(bath.details, 'Block frame', 'block frame');
has(bath.details, 'Obscured glass (P516)', 'obscure pattern');

const andersen = quoteLine({
  label: 'Den', brand: 'andersen', series: '100', type: 'casement', color: 'ww',
  w: 30, h: 48, qty: 2, unit: 400, options: ['grids-colonial'],
});
eq(andersen.title, 'Andersen 100 Series Casement', 'andersen title');
eq(andersen.price, 800, 'qty times unit');
has(andersen.details, 'Dual-Pane Low-E SmartSun', 'andersen glass');
has(andersen.details, 'Grids (flat colonial)', 'grids');

const includes = (list, needle, msg) => { if (!list.includes(needle)) fail(msg + ' — missing ' + needle); };
const omits = (list, needle, msg) => { if (list.includes(needle)) fail(msg + ' — unexpected ' + needle); };
const v300 = lineFeatures({ brand: 'milgard', series: 'V300', type: 'hslider', options: [] });
includes(v300, 'Full Lifetime Warranty', 'V300 warranty');
includes(v300, 'Accidental glass breakage coverage', 'V300 glass breakage');
includes(v300, 'High-heat glazing bead', 'V300 window bead');
includes(v300, 'SunCoat Max Low-E glass', 'V300 glass');
includes(v300, 'Argon gas fill', 'V300 argon');
includes(v300, 'Screen included', 'V300 screen even with no option');
const v400 = lineFeatures({ brand: 'milgard', series: 'V400', type: 'picture', options: [] });
includes(v400, 'Full Lifetime Warranty', 'V400 warranty');
includes(v400, 'Accidental glass breakage coverage', 'V400 glass breakage');
includes(v400, 'High-heat glazing bead', 'V400 window bead');
includes(v400, 'SunCoat Max Low-E glass', 'V400 glass');
const v400door = lineFeatures({ brand: 'milgard', series: 'V400', type: '2panel', options: [] });
includes(v400door, 'Full Lifetime Warranty', 'V400 door warranty');
includes(v400door, 'Screen included', 'V400 door screen');
omits(v400door, 'High-heat glazing bead', 'bead is windows only');
const v250 = lineFeatures({ brand: 'milgard', series: 'V250', type: 'picture', options: [] });
includes(v250, 'Screen included', 'picture windows still list the screen');
includes(v250, 'SunCoat Max Low-E glass', 'V250 glass');
omits(v250, 'Full Lifetime Warranty', 'V250 has no lifetime warranty');
omits(v250, 'High-heat glazing bead', 'V250 has no glazing bead');
const door = lineFeatures({ brand: 'milgard', series: 'V300', type: '2panel', options: [] });
includes(door, 'Screen included', 'Milgard sliding door screen');
includes(door, 'Full Lifetime Warranty', 'V300 door warranty');
omits(door, 'High-heat glazing bead', 'V300 door has no glazing bead');
const a250 = lineFeatures({ brand: 'milgard', series: 'A250', type: 'hslider', options: [] });
includes(a250, 'Screen included', 'A250 screen');
includes(a250, 'SunCoat Max Low-E glass', 'A250 glass');
omits(a250, 'Full Lifetime Warranty', 'A250 has no lifetime warranty');
omits(a250, 'High-heat glazing bead', 'A250 has no glazing bead');
const ax = lineFeatures({ brand: 'milgard', series: 'AX650', type: 'stack2', options: ['screen'] });
includes(ax, 'SunCoat Max Low-E glass', 'AX650 glass');
includes(ax, 'Tempered glass', 'AX650 tempered');
omits(ax, 'Screen included', 'AX650 has no screen');
omits(ax, 'Argon gas fill', 'AX650 argon was not confirmed');
const andersenPic = lineFeatures({ brand: 'andersen', series: '100', type: 'picture', options: [] });
includes(andersenPic, 'Screen included', 'Andersen screen is not optional');
includes(andersenPic, 'Dual-Pane Low-E SmartSun glass', 'Andersen glass feature');
includes(andersenPic, 'Argon gas fill', 'Andersen argon');
includes(andersenPic, 'Transferable 20-year glass and 10-year parts limited warranty', 'Andersen 20/10 warranty');
const patio = lineFeatures({ brand: 'andersen', series: '100', type: 'patio_door_2p', options: [] });
includes(patio, 'Screen included', 'Andersen sliding door screen');
includes(patio, 'Tempered glass', 'Andersen door tempered glass');
includes(patio, 'Argon gas fill', 'Andersen door argon');
includes(patio, 'Transferable 20-year glass and 10-year parts limited warranty', 'Andersen door warranty');
const iwcPic = lineFeatures({ brand: 'iwc', series: '8200', type: 'picture', options: [] });
omits(iwcPic, 'Screen included', 'IWC picture does not include a screen');
includes(iwcPic, 'Argon gas fill', 'IWC window argon');
includes(iwcPic, 'Lifetime limited warranty for the original single-family homeowner (not transferable)', 'IWC window warranty');
includes(lineFeatures({ brand: 'iwc', series: '8200', type: 'hslider' }), 'Screen included', 'IWC slider screen');
const iwcDoor = lineFeatures({ brand: 'iwc', series: '8900', type: '2panel' });
includes(iwcDoor, 'Deluxe screen included', 'IWC door screen');
includes(iwcDoor, 'Argon gas fill', 'IWC door argon');
includes(iwcDoor, 'Lifetime limited warranty for the original single-family homeowner (not transferable)', 'IWC door warranty');
omits(iwcDoor, 'glass breakage', 'IWC glass breakage is 5400 only');
const prl = lineFeatures({ brand: 'prl', series: 'max', type: 'multislide', glass: 'sb70' });
includes(prl, 'Solarban 70 glass', 'PRL glass');
omits(prl, 'Nail-on screen', 'PRL screen is optional');
includes(lineFeatures({ brand: 'prl', series: 'max', type: 'multislide', nailOn: true }), 'Nail-on screen', 'PRL nail-on screen');
omits(lineFeatures({ brand: 'prehung', type: '1-panel' }), 'Screen included', 'prehung has no confirmed features');
omits(lineFeatures({ brand: 'milgard', type: 'custom_supplier' }), 'Screen included', 'custom units do not inherit a screen');
eq(customerLineTitle({ brand: 'milgard', series: 'V300', type: 'hslider' }), 'Milgard V300 Horizontal Slider', 'customer title keeps the style name');
eq(customerLineTitle({ brand: 'andersen', series: '100', type: 'casement' }), 'Andersen 100 Series Casement', 'andersen title');
if (customerLineTitle({ brand: 'milgard', series: 'V300', type: 'hslider' }).includes('hslider')) fail('style code leaked');

const pdf = readFileSync(new URL('../js/pdf.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../css/styles.css', import.meta.url), 'utf8');
const est = readFileSync(new URL('../js/pages/estimate.js', import.meta.url), 'utf8');
for (const needle of ['QUOTE', 'Quote #', 'Sales rep', 'Description', 'ROC #364772 / #364771', '(623) 810-3460', 'summaryLines(t)', 'drawElevation', 'ELEVATION_BOX']) {
  if (!pdf.includes(needle)) fail('pdf missing ' + needle);
}
if (pdf.includes('includeMaterials: false')) fail('emailed pdf should keep the window subtotal in the totals');
for (const needle of ['ESTIMATE', 'sh-compact', 'btn-present-back', 'safe-top', 'includeMaterials: false', 'compactWindowList']) {
  if (!est.includes(needle)) fail('present view missing ' + needle);
}
if (est.includes('quote-lines') || est.includes("class: 'sheet quote'") || est.includes('drawElevation')) fail('present view should stay the compact sheet, without elevations');
for (const needle of ['.present-top', '.safe-top', 'padding-top:calc(.45rem + env(safe-area-inset-top))', 'env(safe-area-inset-top)) .75rem']) {
  if (!css.includes(needle)) fail('safe area css missing ' + needle);
}
const auth = readFileSync(new URL('../js/pages/auth.js', import.meta.url), 'utf8');
const contract = readFileSync(new URL('../js/pages/contract.js', import.meta.url), 'utf8');
if (!auth.includes('safe-top')) fail('login needs the safe-area class');
if (!contract.includes('safe-top') || !contract.includes('btn-contract-back')) fail('contract back button needs the safe-area class');

const big = elevationModel({ w: 72, h: 48, type: 'picture' });
const half = elevationModel({ w: 36, h: 24, type: 'picture' });
const tall = elevationModel({ w: 24, h: 36, type: 'vslider' });
eq(big.dw, half.dw, 'same shape shares the fixed box, ignoring inches');
eq(big.dh, half.dh, 'same shape shares the fixed height');
if (big.dw > ELEVATION_BOX.w + 0.01 || big.dh > ELEVATION_BOX.h + 0.01) fail('drawing left the fixed box');
if (Math.abs(big.dw / big.dh - 72 / 48) > 0.02) fail('72x48 should keep its aspect');
if (Math.abs(tall.dw / tall.dh - 24 / 36) > 0.02) fail('24x36 should keep its aspect');
if (!(big.dw / tall.dw < 2.5)) fail('a 72-inch window must not be scaled against a 24-inch window');
if (!(big.frameRatio < half.frameRatio * 0.7)) fail('a smaller unit needs a thicker frame in the same box');

const hung = elevationModel({ w: 36, h: 60, type: 'vslider' });
if (hung.panes.length !== 2) fail('single hung should be two sashes');
if (Math.abs(hung.panes[0].h - hung.panes[1].h) > 0.05) fail('single hung sashes should be equal');
if (hung.panes[1].op !== 'slide-up') fail('lower sash should be the slider');

const slider = elevationModel({ w: 60, h: 36, type: 'hslider' });
if (slider.panes.length !== 2 || Math.abs(slider.panes[0].w - slider.panes[1].w) > 0.05) fail('slider panels should split evenly');

const xox = elevationModel({ w: 72, h: 48, type: 'xox' });
if (xox.panes.length !== 3) fail('xox should be three panels');
if (Math.abs(xox.panes[0].w - xox.panes[1].w) > 0.05 || Math.abs(xox.panes[1].w - xox.panes[2].w) > 0.05) fail('xox panels should be equal');
if (xox.panes[0].op !== 'slide-right' || xox.panes[2].op !== 'slide-left' || xox.panes[1].op) fail('xox outers operate toward the fixed center');

const hvb = elevationModel({ w: 48, h: 60, type: 'hvb' });
if (hvb.panes.length !== 2) fail('half vent should be a picture over a vent');
if (Math.abs(hvb.panes[0].h / hvb.panes[1].h - 2) > 0.05) fail('picture should be twice the vent');
if (hvb.panes[1].op !== 'awning') fail('lower vent should swing as an awning');

const bathElev = elevationModel({ w: 24, h: 36, type: 'casement', options: ['obscure'], addons: ['obscure'] });
if (!bathElev.flags.obscure || bathElev.panes[0].op !== 'casement') fail('casement obscure flag');
const grid = elevationModel({ w: 36, h: 48, type: 'picture', options: ['grids-colonial'] });
const prairie = elevationModel({ w: 36, h: 48, type: 'picture', options: ['grids-prairie'] });
eq(grid.flags.grid, 'colonial', 'colonial grids');
eq(prairie.flags.grid, 'prairie', 'prairie grids');
if (elevationModel({ w: 30, h: 40, type: 'picture' }).flags.grid) fail('grids must not be invented');

if (process.exitCode) console.error('quote layout check failed');
else console.log('quote layout check ok');

const swCache = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
if (!swCache.includes("const CACHE = 'nwd-sales-v105-quote-layout'")) {
  console.error('FAIL service worker cache should be nwd-sales-v105-quote-layout');
  process.exitCode = 1;
}
