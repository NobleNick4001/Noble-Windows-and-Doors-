// After Add, width and height clear. Style, color, and the room stay.
// Run: node tools/check_clear_size.mjs
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const fail = (msg) => { console.error('FAIL', msg); process.exitCode = 1; };
const has = (text, needle, msg) => {
  if (!String(text).includes(needle)) fail(msg + ' — missing ' + needle);
};
const lacks = (text, needle, msg) => {
  if (String(text).includes(needle)) fail(msg + ' — found ' + needle);
};

function between(src, start, end) {
  const a = src.indexOf(start);
  if (a < 0) return '';
  const b = end ? src.indexOf(end, a + start.length) : -1;
  return src.slice(a, b < 0 ? src.length : b);
}

const calc = read('../js/pages/calculator.js');
const add = between(calc, 'function addToEstimate()', 'function miniEstimate');
const cleared = add.slice(add.lastIndexOf('estimates.persist()'));
has(cleared, "calc.w = ''", 'Andersen and IWC clear the width');
has(cleared, "calc.h = ''", 'Andersen and IWC clear the height');
has(cleared, "toast('Added to quote')", 'a successful add says Added to quote');
has(cleared, 'focusWidth()', 'focus returns to the width field');
has(calc, "getElementById('in-w')", 'width is the field that receives focus');
lacks(cleared, "calc.label = ''", 'the room stays filled');
lacks(cleared, 'calc.type =', 'the style stays selected');
lacks(cleared, 'calc.color =', 'the color stays selected');
lacks(cleared, 'calc.options =', 'the options stay selected');

const mil = between(read('../js/pages/milgard-ui.js'), 'function addLine()', 'function windowLabor');
has(mil, "calc.w = ''", 'Milgard, including A250, already clears the width');
has(mil, "calc.h = ''", 'Milgard, including A250, already clears the height');

const prl = between(read('../js/pages/prl-ui.js'), 'function addLine()', '');
has(prl, "calc.w = ''", 'PRL already clears the width');
has(prl, "calc.h = ''", 'PRL already clears the height');

const doors = between(read('../js/pages/prehung-ui.js'), 'function addDoor', 'export function prehungEstimateRow');
has(doors, "draft.widthId = ''", 'a door add clears the width');
has(doors, "toast('Added to quote')", 'a door add says Added to quote');
lacks(doors, 'sheet.style', 'a door add does not change the style');

has(read('../sw.js'), "const CACHE = 'nwd-sales-v101-five-year-warranty'", 'service worker cache was bumped');

if (process.exitCode) console.error('clear size check failed');
else console.log('clear size check ok');
