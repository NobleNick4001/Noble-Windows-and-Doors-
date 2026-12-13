// PRL Max multi-slide and PRL bifold.
// data/prl.json holds dealer amounts. Customer price is applied in core.js with
// dealerToCustomer(), the same dealer / (1 - grossMargin) method Andersen and
// Milgard use. This module does not apply that margin and does not price labor.
import { ax650PanelInstall } from './ax650.js';

const EPS = 1e-6;
export const PRL_BRAND = 'prl';
export const PRL_QUOTE_LABEL = 'Get a PRL quote';

export function isPrlLine(line) {
  return !!(line && line.brand === PRL_BRAND);
}

export function prlBook(book) {
  return book && book.pricesAre === 'dealer' && book.products?.multislide && book.products?.bifold ? book : null;
}

export function prlProduct(book, line) {
  const cat = prlBook(book);
  const id = line?.type === 'bifold' || line?.series === 'bifold' ? 'bifold' : 'multislide';
  return cat?.products?.[id] || null;
}

function inRange(n, min, max) {
  return n >= Number(min) - EPS && n <= Number(max) + EPS;
}

function panelsOf(line) {
  const n = Number(line?.panels);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

function sizeOf(line) {
  const w = typeof line?.w === 'number' ? line.w : parseFloat(line?.w);
  const h = typeof line?.h === 'number' ? line.h : parseFloat(line?.h);
  return {
    w: Number.isFinite(w) ? w : NaN,
    h: Number.isFinite(h) ? h : NaN,
  };
}

// Dealer amount from the sheet's Calculator formulas.
// Multi-slide: (per panel × panels + per sq ft × sq ft + constant) × thermal × glass,
// then the nail-on screen, the 1 in. narrow interlock, and the 1 in. narrow stile.
// Those adders sit outside the multipliers. The $360 interlock is Q314601 minus
// Q314602. The stile is $3.30 per linear foot of vertical stile (2 per panel).
// Bifold: (per panel × panels + per sq ft × sq ft) × bottom-rolling when that option is on.
// The published lookup rounds that result to the nearest dollar. raw is the unrounded formula.
export function prlDealerAmount(book, line) {
  const spec = prlProduct(book, line);
  const panels = panelsOf(line);
  const { w, h } = sizeOf(line);
  if (!spec || !panels || !(w > 0) || !(h > 0)) return null;
  const sqft = w * h / 144;
  let raw = spec.perPanel * panels + spec.perSqFt * sqft + (Number(spec.constant) || 0);
  if (spec.id === 'multislide') {
    if (line?.thermal) raw *= Number(spec.thermalFactor) || 1;
    if (line?.glass === 'ea') raw *= Number(book?.glass?.ea?.factor) || 1;
    if (line?.nailOn) raw += Number(spec.nailOnScreen) || 0;
    if (line?.narrowInterlock) raw += Number(spec.narrowInterlock) || 0;
    if (line?.narrowStile) raw += narrowStileAdd(spec, panels, h);
  } else if (line?.rolling === 'bottom') {
    raw *= Number(spec.bottomRollingFactor) || 1;
  }
  if (!Number.isFinite(raw)) return null;
  return { raw, cost: Math.round(raw), sqft };
}

// Each panel is its own frame: a left stile and a right stile, both the full height.
// The narrow interlock is a separate meeting profile and is not included here.
function narrowStileAdd(spec, panels, h) {
  const rate = Number(spec?.narrowStilePerFoot) || 0;
  const each = Number(spec?.stilesPerPanel) || 0;
  if (!(rate > 0) || !(each > 0) || !(panels > 0) || !(h > 0)) return 0;
  return rate * each * panels * h / 12;
}

// Opening width floor is minPerPanel × panel count. Bifold keeps a single minimum.
function widthLimits(spec, panels) {
  const max = Number(spec?.width?.max);
  const per = Number(spec?.width?.minPerPanel);
  const count = Number.isInteger(panels) && panels > 0 ? panels : Number(spec?.panels?.min) || 0;
  const min = per > 0 && count > 0 ? per * count : Number(spec?.width?.min);
  return { min, max };
}

function quoteReasons(book, line, spec) {
  const reasons = [];
  const panels = panelsOf(line);
  if (line?.finish === 'other') reasons.push('Finishes other than bronze anodized');
  if (line?.layout === 'pocket') reasons.push('Pocket units');
  if (line?.layout === 'corner') reasons.push('90-degree corner units');
  if (panels > (spec?.panels?.max || 5)) reasons.push('6 or more panels');
  if (spec?.id === 'bifold' && line?.screen) reasons.push('Bifold screens');
  if (spec?.id === 'bifold' && line?.bifoldThermal) reasons.push('Thermal bifolds');
  if (spec?.id === 'bifold' && line?.glass === 'ea') reasons.push('Energy Advantage glass on a bifold');
  if (spec?.id === 'multislide' && line?.glass === 'ea' && !(book?.glass?.ea?.products || []).includes('multislide')) {
    reasons.push('Energy Advantage glass');
  }
  return reasons;
}

function rangeErrors(spec, panels, w, h, skipPanels) {
  const errors = [];
  if (!spec) return ['This PRL door is not offered.'];
  const name = spec.name;
  if (!skipPanels && (panels < spec.panels.min || panels > spec.panels.max)) {
    errors.push(`${name} is quoted for ${spec.panels.min} to ${spec.panels.max} panels.`);
  }
  const width = widthLimits(spec, panels);
  if (!inRange(w, width.min, width.max)) {
    const per = Number(spec.width?.minPerPanel);
    const counted = per > 0 ? ` for ${panels} panels` : '';
    errors.push(`${name} width must be ${width.min} to ${width.max} in${counted}.`);
  }
  if (!inRange(h, spec.height.min, spec.height.max)) {
    errors.push(`${name} height must be ${spec.height.min} to ${spec.height.max} in.`);
  }
  if (errors.length) errors.push('Outside the quoted range. This opening is not quoted.');
  return errors;
}

export function prlLimits(book, line) {
  const spec = prlProduct(book, line);
  if (!spec) return null;
  const panels = panelsOf(line) || spec.panels.min;
  const width = widthLimits(spec, panels);
  const per = Number(spec.width?.minPerPanel);
  const widthWords = per > 0
    ? `${per} in per panel (${width.min} in at ${panels} panels) to ${width.max} in`
    : `${width.min} to ${width.max} in`;
  return {
    wmin: width.min,
    wmax: width.max,
    hmin: spec.height.min,
    hmax: spec.height.max,
    hintW: `${width.min}–${width.max} in`,
    hintH: `${spec.height.min}–${spec.height.max} in`,
    text: `${spec.name}: ${spec.panels.min} to ${spec.panels.max} panels, ${widthWords} wide, ${spec.height.min} to ${spec.height.max} in tall.`,
  };
}

export function prlDescription(book, line) {
  const spec = prlProduct(book, line);
  const panels = panelsOf(line);
  const glassName = line?.glass === 'ea'
    ? (prlBook(book)?.glass?.ea?.name || 'Energy Advantage')
    : (prlBook(book)?.glass?.sb70?.name || 'Solarban 70');
  const hang = spec?.id === 'bifold'
    ? (line?.rolling === 'bottom' ? 'Bottom-rolling' : 'Top-hung')
    : 'Bottom-rolling';
  const details = ['Bronze anodized', hang, glassName];
  if (line?.thermal) details.push('Max Thermal');
  if (line?.nailOn) details.push('Nail-on screen');
  if (line?.narrowInterlock) details.push('1 in. narrow interlock');
  if (line?.narrowStile) details.push('1 in. narrow stile');
  const even = spec?.id === 'bifold' && panels % 2 === 0 && panels >= spec.panels.min && panels <= spec.panels.max;
  return {
    title: `PRL ${spec?.id === 'bifold' ? 'bifold' : 'Max multi-slide'}${panels ? `, ${panels}-panel` : ''}`,
    details,
    glass: glassName,
    note: even ? 'Even panel count, stacking one way: no man door and no exterior key.' : '',
  };
}

// Install uses the AX650 customer schedule (flat + per panel). No margin is added.
export function prlInstall(axCat, line) {
  return ax650PanelInstall(axCat, panelsOf(line));
}

export function prlQuoteMessage(q) {
  if (!q?.quoteRequired) return '';
  const why = (q.quoteReasons || []).filter(Boolean);
  if (!why.length) return PRL_QUOTE_LABEL;
  return `${PRL_QUOTE_LABEL}. Not priced: ${why.join('; ')}.`;
}

export function prlQuote(book, line) {
  const cat = prlBook(book);
  const spec = prlProduct(cat, line);
  const limits = prlLimits(cat, line);
  const empty = {
    errors: [], notes: [], cost: null, raw: null, unsized: true,
    quoteRequired: false, quoteReasons: [], limits,
  };
  if (!cat || !spec) return { ...empty, unsized: false, errors: ['PRL prices did not load.'] };
  const reasons = quoteReasons(cat, line, spec);
  const panels = panelsOf(line);
  const { w, h } = sizeOf(line);
  if (!(w > 0) || !(h > 0)) {
    return { ...empty, quoteRequired: reasons.length > 0, quoteReasons: reasons };
  }
  const tooManyPanels = panels > spec.panels.max;
  const errors = rangeErrors(spec, panels, w, h, tooManyPanels);
  if (reasons.length) {
    return { ...empty, unsized: false, quoteRequired: true, quoteReasons: reasons, errors };
  }
  if (errors.length) return { ...empty, unsized: false, errors };
  const amount = prlDealerAmount(cat, line);
  if (!amount) return { ...empty, unsized: false, errors: ['This opening is not quoted.'] };
  const described = prlDescription(cat, line);
  return {
    errors: [],
    notes: described.note ? [described.note] : [],
    cost: amount.cost,
    raw: amount.raw,
    sqft: amount.sqft,
    unsized: false,
    quoteRequired: false,
    quoteReasons: [],
    limits,
  };
}
