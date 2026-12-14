import { h, fmt, data, settings, estimates, toast, uid, totals, priceWindow, installUnit, addonUnit, installLabel, addonNames, defaultInstall, typeName, colorById, quoteTotalRows, captureView, restoreView, linePriceText, PRICE_PENDING_LABEL, rowAmountText, isAx650Line } from '../core.js';
import { isMilgardDoorLine, milgardQuote, DOOR_CONFIG, doorColorChoices, doorColorLabel, A250_WINDOW_COLORS, A250_WINDOW_STYLES, a250GlassOptions, styleLimits } from '../milgard.js';
import { ax650Quote, ax650Description, ax650Groups, ax650Model, ax650Install, parseInches, inchField, AX650_SERIES } from '../ax650.js';
import { drawingEl } from '../drawings.js';
import { icon } from '../icons.js';
import { milgardColorHeld, milgardStyleOffered, milgardUpgradesHeld } from '../held-configs.js';

const WINDOW_SERIES = [['V250', 'V250'], ['V300', 'V300'], ['V400', 'V400'], ['A250', 'A250 aluminum']];
const DOOR_SERIES = [['V300', 'V300'], ['V400', 'V400'], ['A250', 'A250 aluminum'], [AX650_SERIES, 'AX650']];
// Equal-leg arch top (archtop) is not offered. Its placeholder rate is $0.
// Styles and colors with no real price are listed in js/held-configs.js.
const WINDOW_STYLE_IDS = ['hslider', 'xox', 'vslider', 'dshung', 'picture', 'casement', 'dcasement', 'awning', 'arch_xo', 'arch_xox', 'arch_sh', 'arch_hr'];
const DOOR_STYLES = [['2panel', '2-panel XO'], ['3panel', '3-panel'], ['4panel', '4-panel OXXO']];
const COLORS = [['ww', 'White'], ['adobe', 'Adobe'], ['bronze', 'Bronze'], ['bw', 'Black ext'], ['bb', 'Black/Black']];
const GRIDS = [['none', 'None'], ['flat', 'Flat'], ['sculptured', 'Sculptured'], ['perimeter', 'Perimeter']];
const OBSCURE = [['none', 'Clear'], ['p516', 'P516'], ['satin', 'Satin Etch']];
const FRAMES = [['zbar', 'Z-bar'], ['nailfin', 'Nail fin'], ['block', 'Block']];
const FRAME_LABOR = { zbar: 'standard', nailfin: 'stucco-fin', block: 'block' };
const A250_NOTE = 'A250 aluminum: Clear Anodized and Bronze Anodized are the same price. Priced per inch of width + height from Milgard A250 quotes. No grids or PureView.';
// Window styles and colors for a series (A250 windows have their own short lists).
const windowStyles = (series) => {
  const ids = series === 'A250' ? WINDOW_STYLE_IDS.filter((id) => A250_WINDOW_STYLES.includes(id)) : WINDOW_STYLE_IDS;
  return ids.map((id) => [id, typeName(id, 'code'), typeName(id, 'hint')]);
};
const windowColors = (series) => series === 'A250' ? A250_WINDOW_COLORS : COLORS;
const ax650On = (calc) => calc.product === 'door' && calc.series === AX650_SERIES;
const ax650Styles = () => (data.ax650?.models || []).map((m) => [m.id, m.name]);
const ax650Colors = () => (data.ax650?.colors || []).map((c) => [c.id, c.name]);
const stylesFor = (calc) => calc.product === 'door' ? (ax650On(calc) ? ax650Styles() : DOOR_STYLES) : windowStyles(calc.series);
// Clear upgrades an A250 window style has no price for.
function trimA250(obj) {
  if (obj.series !== 'A250' || DOOR_CONFIG[obj.type]) return;
  const g = a250GlassOptions(data.milgardOnelink, obj.type);
  obj.grids = 'none';
  obj.pureview = false;
  if (!g.obscure) obj.obscure = 'none';
  if (!g.tempered && !g.obscure) obj.tempered = false;
}

const decimal = (raw) => {
  const cleaned = String(raw ?? '').replace(/[^0-9.]/g, '');
  const i = cleaned.indexOf('.');
  return i < 0 ? cleaned : cleaned.slice(0, i + 1) + cleaned.slice(i + 1).replace(/\./g, '');
};

function ensure(calc) {
  if (calc.product !== 'window' && calc.product !== 'door') calc.product = DOOR_CONFIG[calc.type] ? 'door' : 'window';
  if (!calc.grids) calc.grids = 'none';
  if (!calc.obscure) calc.obscure = 'none';
  if (!calc.frame) calc.frame = 'zbar';
  if (!calc.install) calc.install = defaultInstall();
  if (!Array.isArray(calc.install.surcharges)) calc.install.surcharges = [];
  if (!Array.isArray(calc.doorAddons)) calc.doorAddons = [];
  if (calc.headerFeet == null) calc.headerFeet = '';
  if (calc.writeInDesc == null) calc.writeInDesc = '';
  if (calc.writeInAmt == null) calc.writeInAmt = '';
  const series = (calc.product === 'door' ? DOOR_SERIES : WINDOW_SERIES).map((x) => x[0]);
  if (!series.includes(calc.series)) calc.series = series[0];
  const styles = stylesFor(calc).map((x) => x[0]).filter((id) => milgardStyleOffered(calc.product, calc.series, id));
  if (!styles.includes(calc.type)) calc.type = styles[0];
  if (ax650On(calc)) {
    const styles = ax650Styles().map((x) => x[0]);
    if (!styles.includes(calc.type)) calc.type = styles[0] || 'stack3';
    const colors = ax650Colors();
    if (!colors.some((c) => c[0] === calc.color)) calc.color = colors[0]?.[0] || 'ww';
    calc.pocket = false;
    calc.pureview = false;
    calc.grids = 'none';
    calc.obscure = 'none';
    calc.tempered = false;
  } else if (calc.product === 'door') {
    const choices = doorColorChoices(calc.series);
    if (!choices.some((c) => c[0] === calc.color)) calc.color = choices[0][0];
    calc.pocket = false;
  } else {
    const choices = windowColors(calc.series).filter(([id]) => !milgardColorHeld(calc.series, calc.type, id));
    if (!choices.some((c) => c[0] === calc.color)) calc.color = choices[0][0];
    trimA250(calc);
    if (milgardUpgradesHeld(calc.type)) {
      calc.grids = 'none';
      calc.obscure = 'none';
      calc.tempered = false;
      calc.pureview = false;
    }
  }
  if (calc.product === 'window' && calc.install.type !== 'custom') {
    calc.install.type = FRAME_LABOR[calc.frame] || 'standard';
    calc.install.frameType = calc.frame;
  }
  if (calc.type === 'arch_xo' || calc.type === 'arch_xox') {
    if (calc.shape !== 'eyebrow') calc.shape = 'arch';
  }
}

export function installFromCalc(calc) {
  if (ax650On(calc)) {
    return { type: 'ax650', pending: false, surcharges: [], headerFeet: '', writeIn: null, override: null, custom: null, frameType: null };
  }
  if (calc.product === 'door') {
    return {
      type: 'door', surcharges: [...calc.doorAddons], headerFeet: calc.headerFeet,
      writeIn: { description: calc.writeInDesc || '', amount: calc.writeInAmt || '' },
      override: null, custom: null, frameType: null,
    };
  }
  return {
    type: calc.install?.type || 'standard',
    surcharges: [...(calc.install?.surcharges || [])],
    override: calc.install?.override ?? null,
    custom: calc.install?.custom ?? null,
    frameType: calc.install?.type === 'custom' ? (calc.frame || null) : (calc.frame || 'zbar'),
    headerFeet: '', writeIn: null,
  };
}

function draftLine(calc) {
  const door = calc.product === 'door';
  const ax = ax650On(calc);
  const w = ax ? parseInches(calc.w) : parseFloat(calc.w);
  const h = ax ? parseInches(calc.h) : parseFloat(calc.h);
  return {
    brand: 'milgard', series: calc.series, type: calc.type, color: door ? (calc.color || 'ww') : calc.color,
    w, h, qty: Math.max(1, parseInt(calc.qty, 10) || 1),
    unitsPerLine: 1, grids: door ? 'none' : calc.grids, obscure: door ? 'none' : calc.obscure,
    tempered: door ? false : !!calc.tempered, pureview: ax ? false : !!calc.pureview,
    pocket: false,
    frame: door ? '' : calc.frame, install: installFromCalc(calc),
    shape: (!door && (calc.type === 'arch_xo' || calc.type === 'arch_xox') && calc.shape === 'eyebrow') ? 'eyebrow' : '',
  };
}

function optionIds(calc) {
  if (calc.product === 'door') return calc.pureview ? ['pureview'] : [];
  const ids = [];
  if (calc.tempered) ids.push('tempered');
  if (calc.obscure === 'p516') ids.push('obscure', 'milgard-p516');
  if (calc.obscure === 'satin') ids.push('obscure', 'milgard-satin');
  if (calc.grids === 'flat') ids.push('grids-colonial');
  if (calc.pureview) ids.push('pureview');
  return ids;
}
function addonIds(calc) {
  if (calc.product === 'door') return calc.pureview ? ['pureview'] : [];
  const ids = [];
  if (calc.tempered) ids.push('tempered');
  if (calc.obscure && calc.obscure !== 'none') ids.push('obscure');
  if (calc.grids === 'flat') ids.push('grids');
  if (calc.pureview) ids.push('pureview');
  return ids;
}

function seg(label, items, current, onPick) {
  return h('div', {},
    h('div', { class: 'lbl' }, label),
    h('div', { class: 'chips' }, items.map(([id, name, hint]) => {
      const full = typeName(id);
      const tip = name !== full && full !== id ? full : '';
      return h('button', {
        type: 'button', class: 'chip pick' + (id === current ? ' on' : ''), id: 'pick-' + label.toLowerCase().replace(/\s+/g, '-') + '-' + id,
        title: tip || null,
        'aria-label': hint ? `${name}, ${hint}` : (tip ? `${name}, ${tip}` : null),
        onclick: () => onPick(id),
      }, name, hint ? h('small', { class: 'style-hint' }, hint) : null);
    })));
}

function quoteText(l) {
  const qty = Number(l.qty) || 1;
  if (l.brand !== 'milgard') return `${qty}× ${l.series || ''} ${typeName(l.type, 'code')} ${l.w}×${l.h}`;
  if (isAx650Line(l)) {
    const d = ax650Description(data.ax650, l);
    return `${qty}× AX650 ${d.style} ${d.size} · ${d.color} · ${d.glass}`;
  }
  const door = isMilgardDoorLine(l);
  const style = door
    ? ({ '2panel': '2-panel', '3panel': '3-panel', '4panel': '4-panel OXXO' }[l.type] + ' patio door')
    : typeName(l.type, 'code');
  const extra = [];
  if (door) {
    const name = doorColorLabel(l.series, l.color);
    if (name && (l.series === 'A250' || l.color !== 'ww')) extra.push(name);
  } else if (l.color && l.color !== 'ww') extra.push(colorById(l.color)?.name || l.color);
  if (l.grids && l.grids !== 'none') extra.push(l.grids + ' grids');
  if (l.obscure && l.obscure !== 'none') extra.push(l.obscure === 'satin' ? 'Satin Etch' : 'P516');
  if (l.tempered) extra.push('tempered');
  if (l.pureview) extra.push('PureView');
  if (!door && l.shape === 'eyebrow') extra.push('eyebrow');
  if (!door && l.frame === 'zbar') extra.push('Z-bar');
  if (!door && l.frame === 'block') extra.push('block');
  return `${qty}× ${l.series} ${style} ${l.w}×${l.h}${extra.length ? ' · ' + extra.join(', ') : ''}`;
}

function focusRoom() {
  requestAnimationFrame(() => {
    const el = document.getElementById('in-label');
    if (!el) return;
    try { el.focus({ preventScroll: true }); } catch { el.focus(); }
    el.scrollIntoView({ block: 'center' });
  });
}

// Keep the last room filled. Focus selects it so the next keystrokes replace it.
// Blur with an empty field, or with no typing, puts the previous room back.
export function roomLabelProps(get, set) {
  return {
    onfocus(e) {
      const el = e.target;
      el.dataset.roomPrev = el.value;
      el.dataset.roomEdited = '';
      setTimeout(() => {
        if (document.activeElement !== el || el.dataset.roomEdited === '1') return;
        try { el.setSelectionRange(0, el.value.length); } catch { /* ignore */ }
      }, 10);
    },
    onmouseup(e) {
      if (e.target.dataset.roomEdited === '1') return;
      e.preventDefault();
    },
    oninput(e) {
      e.target.dataset.roomEdited = '1';
      set(e.target.value);
    },
    onblur(e) {
      const el = e.target;
      const prev = el.dataset.roomPrev ?? '';
      const edited = el.dataset.roomEdited === '1';
      const now = String(el.value || '').trim();
      const next = !edited || !now ? prev : now;
      el.value = next;
      el.dataset.roomEdited = '';
      set(next);
    },
  };
}

export function renderMilgard(root, { calc, persist, rerender }) {
  const view = captureView();
  ensure(calc);
  const wrap = h('div', { class: 'page calc calc-milgard' });
  wrap.append(h('h1', {}, 'Price Calculator'));
  wrap.append(h('div', { class: 'tabs seg' }, ...data.rates.brands.map((b) => h('button', {
    type: 'button', class: 'seg-btn' + (b.id === 'milgard' ? ' on' : ''),
    onclick: () => { calc.brand = b.id; persist(); rerender(); },
  }, b.name, b.status !== 'active' && h('small', {}, ' soon'))), h('button', {
    type: 'button', class: 'seg-btn', id: 'tab-prehung', onclick: () => { location.hash = '#/doors'; },
  }, 'Prehung Doors')));

  const priceEl = h('div', { class: 'big', id: 'price-window' }, '—');
  const unitEl = h('div', { class: 'sub', id: 'price-unit' }, 'per unit');
  const notesEl = h('div', { id: 'price-notes' });
  const errEl = h('div', { class: 'size-err', id: 'size-err' });
  const wHint = h('div', { class: 'fine', id: 'size-w-hint' });
  const hHint = h('div', { class: 'fine', id: 'size-h-hint' });
  const addBtn = h('button', { type: 'button', class: 'btn primary xl', id: 'btn-add' }, icon('plus'), 'Add');
  const quoteEl = h('div', { id: 'quote-body' });
  const doorLaborEl = h('div', { class: 'labor-box on', id: 'door-labor-box' });

  const setKind = (kind) => {
    calc.product = kind;
    if (kind === 'door' && !DOOR_SERIES.some((s) => s[0] === calc.series)) calc.series = 'V300';
    if (kind === 'window' && !WINDOW_SERIES.some((s) => s[0] === calc.series)) calc.series = 'V250';
    const styles = stylesFor(calc).map((s) => s[0]);
    if (!styles.includes(calc.type)) calc.type = styles[0];
    persist(); rerender();
  };

  const ax = ax650On(calc);
  const left = h('div', { class: 'card' });
  left.append(h('h3', {}, '1 · Product'));
  const axDaylight = ax && ax650Model(data.ax650, calc.type)?.width?.daylight;
  left.append(h('p', { class: 'fine' }, ax
    ? (axDaylight
      ? 'Pocket width is the opening (daylight). Height is the net frame. Glass is tempered SunCoat Max Low-E glass. No screen.'
      : 'AX650 sizes are the net frame. Glass is tempered SunCoat Max Low-E glass. No screen.')
    : 'SunCoat Max Low-E glass is included. V300 and V400 windows include a high-heat glazing bead. V300 and V400 include Full Lifetime and accidental glass breakage. Windows include a standard fiberglass screen. Doors include an upgraded fiberglass screen. Door sizes are the net frame, not the rough opening.'));
  left.append(seg('Product', [['window', 'Window'], ['door', 'Patio door']], calc.product, setKind));
  left.append(seg('Series', calc.product === 'door' ? DOOR_SERIES : WINDOW_SERIES, calc.series, (id) => { calc.series = id; persist(); rerender(); }));
  if (ax) {
    const groups = ax650Groups(data.ax650);
    const current = ax650Model(data.ax650, calc.type);
    const kind = current?.kind || groups[0]?.kind;
    const panels = groups.find((g) => g.kind === kind)?.models || [];
    left.append(h('div', { class: 'lbl' }, 'Type'));
    left.append(h('div', { class: 'labor-boxes', id: 'ax650-types' }, groups.map((g) => h('button', {
      type: 'button', class: 'labor-box' + (g.kind === kind ? ' on' : ''), id: 'type-' + g.kind,
      onclick: () => {
        const next = g.models.find((m) => m.panels === current?.panels) || g.models[0];
        calc.type = next.id;
        calc.pocket = false;
        persist(); rerender();
      },
    }, g.name))));
    left.append(h('div', { class: 'lbl' }, 'Panels'));
    left.append(h('div', { class: 'labor-boxes', id: 'ax650-models' }, panels.map((m) => h('button', {
      type: 'button', class: 'labor-box' + (m.id === calc.type ? ' on' : ''), id: 'model-' + m.id,
      onclick: () => { calc.type = m.id; calc.pocket = false; persist(); rerender(); },
    }, String(m.panels)))));
  } else left.append(seg('Style', stylesFor(calc).filter(([id]) => milgardStyleOffered(calc.product, calc.series, id)), calc.type, (id) => { calc.type = id; persist(); rerender(); }));
  if (calc.product === 'window' && (calc.type === 'arch_xo' || calc.type === 'arch_xox')) {
    left.append(seg('Head', [['arch', 'Arch'], ['eyebrow', 'Eyebrow']], calc.shape === 'eyebrow' ? 'eyebrow' : 'arch', (id) => { calc.shape = id; persist(); rerender(); }));
    left.append(h('p', { class: 'fine', id: 'arch-head-note' }, 'Arch and eyebrow are the same price. Arch uses a semicircle: the leg, and the bottom window, are the height minus half the width. An eyebrow rise is one eighth of the width.'));
  }
  const a250Win = calc.product === 'window' && calc.series === 'A250';
  const glass = a250Win ? a250GlassOptions(data.milgardOnelink, calc.type) : { tempered: true, obscure: true };
  if (a250Win) left.append(h('p', { class: 'fine', id: 'a250-note' }, A250_NOTE));
  const roomMsg = h('p', { class: 'warn', id: 'room-required', hidden: String(calc.label || '').trim() ? true : null }, 'Enter a location (e.g. Kitchen)');
  const setRoom = (v) => { calc.label = v; persist(); update(); };
  const roomField = h('label', { class: 'field room-label' }, h('span', { class: 'lbl' }, 'Room / location'), h('input', {
    type: 'text', id: 'in-label', value: calc.label || '', placeholder: 'e.g. Kitchen',
    autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off', spellcheck: 'false',
    ...roomLabelProps(() => calc.label || '', setRoom),
  }), roomMsg);

  // AX650 parses mixed fractions such as 35 1/2. inputmode=decimal has no space or slash,
  // so that keypad would block fraction entry. Decimals (36.5) still price. Other sizes use the decimal keypad.
  const sizeAttrs = ax
    ? { type: 'text', inputmode: 'text', enterkeyhint: 'next', placeholder: '0', autocomplete: 'off' }
    : { type: 'text', inputmode: 'decimal', pattern: '[0-9]*', enterkeyhint: 'next', placeholder: '0', autocomplete: 'off' };
  const onSize = (assign) => (e) => {
    const cleaned = ax ? inchField(e.target.value) : decimal(e.target.value);
    if (e.target.value !== cleaned) e.target.value = cleaned;
    assign(cleaned);
    persist();
    update();
  };
  const wInput = h('input', { ...sizeAttrs, id: 'in-w', value: calc.w ?? '', oninput: onSize((v) => { calc.w = v; }) });
  const hInput = h('input', { ...sizeAttrs, id: 'in-h', value: calc.h ?? '', oninput: onSize((v) => { calc.h = v; }) });
  const daylight = axDaylight;
  const widthName = daylight ? 'Opening (daylight) width (in)' : (calc.product === 'door' ? 'Net frame width (in)' : 'Width (in)');
  left.append(h('div', { class: 'room-size' },
    roomField,
    h('div', { class: 'grid2' },
      h('label', { class: 'field' }, h('span', { class: 'lbl', id: 'width-label' }, widthName), wInput, wHint),
      h('label', { class: 'field' }, h('span', { class: 'lbl' }, calc.product === 'door' ? 'Net frame height (in)' : 'Height (in)'), hInput, hHint))));
  left.append(errEl);

  if (ax) {
    left.append(seg('Color', ax650Colors(), calc.color, (id) => { calc.color = id; persist(); rerender(); }));
    left.append(h('p', { class: 'fine', id: 'ax650-glass' }, 'Glass: tempered SunCoat Max Low-E glass. No screen.'));
  } else if (calc.product === 'door') {
    left.append(seg('Color', doorColorChoices(calc.series), calc.color, (id) => { calc.color = id; persist(); rerender(); }));
  }
  if (calc.product === 'window') {
    const holdUp = milgardUpgradesHeld(calc.type);
    left.append(seg('Color', windowColors(calc.series).filter(([id]) => !milgardColorHeld(calc.series, calc.type, id)), calc.color, (id) => { calc.color = id; persist(); rerender(); }));
    if (!a250Win && !holdUp) left.append(seg('Grids', GRIDS, calc.grids, (id) => { calc.grids = id; persist(); rerender(); }));
    if (glass.obscure && !holdUp) left.append(seg('Obscure glass', OBSCURE, calc.obscure, (id) => { calc.obscure = id; persist(); rerender(); }));
    left.append(seg('Frame', FRAMES, calc.frame, (id) => {
      calc.frame = id;
      calc.install.type = FRAME_LABOR[id];
      calc.install.frameType = id;
      persist(); rerender();
    }));
  }

  const toggles = h('div', {});
  if (calc.product === 'window' && glass.tempered && !milgardUpgradesHeld(calc.type)) {
    toggles.append(h('label', { class: 'check' }, h('input', {
      type: 'checkbox', id: 'opt-tempered', checked: calc.tempered ? 'checked' : null,
      onchange: (e) => { calc.tempered = e.target.checked; persist(); update(); },
    }), h('span', {}, 'Tempered glass')));
  }
  const showPV = !ax && !(calc.product === 'window' && calc.type === 'picture') && calc.series !== 'A250' && !milgardUpgradesHeld(calc.type);
  if (showPV) {
    toggles.append(h('label', { class: 'check' }, h('input', {
      type: 'checkbox', id: 'opt-pureview', checked: calc.pureview ? 'checked' : null,
      onchange: (e) => { calc.pureview = e.target.checked; persist(); update(); },
    }), h('span', {}, 'PureView screen')));
  }
  if (toggles.childNodes.length) left.append(h('div', { class: 'lbl' }, 'Upgrades'), toggles);
  left.append(h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Qty'), h('input', {
    type: 'text', inputmode: 'numeric', id: 'in-q', value: calc.qty || 1,
    oninput: (e) => { calc.qty = e.target.value.replace(/[^0-9]/g, ''); persist(); update(); },
  })));

  left.append(h('h3', {}, 'Installation'));
  if (ax) {
    left.append(h('div', { class: 'labor-boxes' }, h('div', { class: 'labor-box on', id: 'ax650-install' }, 'Installation')));
  } else if (calc.product === 'window') left.append(windowLabor(calc, persist, rerender, update));
  else left.append(doorLabor(calc, persist, rerender, update, doorLaborEl));

  const drawHost = h('div', { id: 'calc-drawing' });
  const right = h('div', { class: 'col sticky' },
    h('div', { class: 'card price price-dock' }, h('h3', {}, '2 · Price'), drawHost, priceEl, unitEl, notesEl, addBtn),
    h('div', { class: 'card' }, h('h3', {}, '3 · Quote'), quoteEl));
  wrap.append(h('div', { class: 'two' }, left, right));
  root.replaceChildren(wrap);

  addBtn.onclick = () => addLine();
  update();
  restoreView(view);

  function limitsNow() {
    if (ax) return ax650Quote(data.ax650, { type: calc.type }).limits;
    const D = data.milgardOnelink;
    if (!D) return null;
    if (calc.product === 'door') return D.doorLimits[calc.series + '_' + DOOR_CONFIG[calc.type]] || null;
    return styleLimits(D, calc.series, calc.type);
  }

  function update() {
    const L = limitsNow();
    const bounded = !!(L && (L.wmin != null || L.wmax != null || L.hmin != null || L.hmax != null || L.hintW || L.hintH));
    wHint.textContent = bounded ? (L.hintW || (L.wmin != null ? `Allowed ${L.wmin}–${L.wmax}"` : '')) : '';
    hHint.textContent = bounded ? (L.hintH || (L.hmin != null ? `Allowed ${L.hmin}–${L.hmax}"${L.curve ? ' (max shrinks on wide units)' : ''}` : '')) : '';
    const line = draftLine(calc);
    const q = ax ? ax650Quote(data.ax650, line) : milgardQuote(data.milgardOnelink, line);
    const sized = line.w > 0 && line.h > 0;
    const unavailable = !!q?.unavailable;
    const errors = !unavailable && sized && q ? q.errors : [];
    errEl.textContent = errors.join(' ');
    const locationOk = String(calc.label || '').trim().length > 0;
    roomMsg.hidden = locationOk;
    const pending = !!q?.pricePending;
    addBtn.disabled = unavailable || pending || !sized || errors.length > 0 || !locationOk;
    addBtn.title = unavailable ? 'Not available' : (pending ? 'Price pending' : (locationOk ? '' : 'Enter a location (e.g. Kitchen)'));
    const qty = line.qty;
    priceEl.classList.remove('pending');
    if (unavailable) {
      priceEl.textContent = 'Not available';
      priceEl.classList.add('pending');
      unitEl.textContent = 'this combination cannot be added';
    } else if (!sized || !q || errors.length) {
      priceEl.textContent = '—';
      unitEl.textContent = 'per unit';
    } else if (q.pricePending) {
      priceEl.textContent = PRICE_PENDING_LABEL;
      priceEl.classList.add('pending');
      unitEl.textContent = 'not a real OneLink price';
    } else {
      const each = Math.round(q.material * 100) / 100;
      priceEl.textContent = fmt(each * qty);
      unitEl.textContent = qty > 1 ? `${qty} × ${fmt(each)}` : 'per unit';
    }
    const noteNodes = [];
    if (q?.provisional && sized && !errors.length && !unavailable) noteNodes.push(h('div', { class: 'provisional-flag', id: 'provisional-flag' }, 'Provisional price'));
    for (const n of (ax ? [] : q?.notes) || []) {
      if (unavailable && n === 'Not available') continue;
      noteNodes.push(h('div', { class: 'note' }, n));
    }
    notesEl.replaceChildren(...noteNodes);
    drawHost.replaceChildren(...(sized ? [drawingEl(line, 'calc-drawing', { boxW: 240, boxH: 200 })] : []));
    if (calc.product === 'door' && !ax) {
      const base = data.install.doors.panels[calc.type] || 0;
      const tall = line.h > data.install.doors.tallOverInches;
      const who = calc.type === '2panel' ? '2-panel' : calc.type === '3panel' ? '3-panel' : '4-panel';
      doorLaborEl.textContent = `${who} slider install${tall ? ', over 7 ft' : ''}`;
    }
    drawQuote();
  }

  function drawQuote() {
    const e = estimates.current();
    const t = totals(e);
    quoteEl.replaceChildren();
    if (!e.lines.length) {
      quoteEl.append(h('p', { class: 'muted' }, 'No lines yet'));
      return;
    }
    e.lines.forEach((l, i) => {
      quoteEl.append(h('div', { class: 'line qdraw' },
        drawingEl(l, 'qdraw-art', { boxW: 108, boxH: 92 }),
        h('span', { class: 'qdraw-txt' }, quoteText(l), l.provisional ? h('div', { class: 'provisional-flag' }, 'Provisional price') : null),
        h('span', { class: 'row nowrap' }, h('b', { class: l.pricePending || l.unavailable ? 'pending-price' : '' }, linePriceText(l)),
          h('button', { type: 'button', class: 'x', 'aria-label': 'Remove line', onclick: () => { e.lines.splice(i, 1); estimates.persist(); update(); } }, icon('x')))));
    });
    for (const row of quoteTotalRows(t)) {
      quoteEl.append(h('div', {
        class: 'line' + (row.strong ? ' strong' : '') + (row.discount ? ' discount' : ''),
        id: row.id === 'materialsSub' ? 'materials-subtotal' : row.id === 'install' ? 'quote-install' : row.id === 'tax' ? 'quote-tax' : row.id === 'shipping' ? 'quote-shipping' : null,
      }, h('span', {}, row.label), h('b', { id: row.id === 'install' ? 'quote-install-amt' : null }, rowAmountText(row))));
      if (row.note) quoteEl.append(h('p', { class: row.noteId ? 'note' : 'fine', id: row.noteId || 'install-tbd-note' }, row.note));
    }
    quoteEl.append(h('div', { class: 'line strong' }, h('span', {}, 'Total'), h('b', { id: 'quote-total' }, fmt(t.total))));
    quoteEl.append(h('a', { class: 'btn', href: '#/estimate', id: 'btn-open-est' }, 'Open estimate'));
  }

  function addLine() {
    const location = String(calc.label || '').trim();
    const line = draftLine(calc);
    const q = ax ? ax650Quote(data.ax650, line) : milgardQuote(data.milgardOnelink, line);
    if (!location || !q || q.unavailable || q.pricePending || q.errors.length || !(line.w > 0) || !(line.h > 0)) return;
    const p = priceWindow(line);
    if (!p || p.blocked || p.pricePending || !(p.unit > 0)) return;
    const e = estimates.current();
    const inst = installFromCalc(calc);
    e.lines.push({
      id: uid(), label: location,
      brand: 'milgard', series: calc.series, type: calc.type, color: line.color,
      w: line.w, h: line.h, qty: line.qty, unitsPerLine: 1,
      options: ax ? [] : optionIds(calc), addons: ax ? [] : addonIds(calc),
      grids: line.grids, obscure: line.obscure, tempered: line.tempered, pureview: line.pureview,
        pocket: false, frame: line.frame,
      shape: line.shape || '',
      supplierPrice: null, customDescription: '',
      unitBase: p.unit, optionsEach: 0, unit: p.unit, rate: p.rate, rateSet: settings.rateSet,
      estimated: false, pricingMode: ax ? 'ax650' : 'onelink', pricePending: !!p.pricePending, provisional: !!p.provisional, unavailable: false,
      install: inst, installUnit: installUnit(inst, line),
    });
    estimates.persist();
    calc.w = '';
    calc.h = '';
    persist();
    toast(`${location} added · ${fmt(p.unit * line.qty)}`);
    rerender();
    focusRoom();
  }
}

function windowLabor(calc, persist, rerender, update) {
  const box = h('div', { class: 'labor-boxes', id: 'win-labor' });
  for (const t of data.install.types) {
    const on = calc.install.type === t.id;
    box.append(h('button', {
      type: 'button', class: 'labor-box' + (on ? ' on' : ''), id: 'labor-' + t.id,
      onclick: () => {
        calc.install.type = t.id;
        if (t.id === 'standard') calc.frame = calc.install.frameType = 'zbar';
        else if (t.id === 'stucco-fin') calc.frame = calc.install.frameType = 'nailfin';
        else if (t.id === 'block') calc.frame = calc.install.frameType = 'block';
        persist(); rerender();
      },
    }, t.name, t.custom ? h('small', {}, 'type a price') : null));
  }
  const custom = calc.install.type === 'custom'
    ? h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Custom labor price (each)'), h('input', {
      type: 'text', inputmode: 'decimal', id: 'labor-custom', value: calc.install.custom ?? '', placeholder: '$',
      oninput: (e) => { calc.install.custom = decimal(e.target.value); persist(); update(); },
    }))
    : null;
  const adds = h('div', { class: 'labor-boxes' });
  for (const s of data.install.surcharges) {
    const on = (calc.install.surcharges || []).includes(s.id);
    adds.append(h('button', {
      type: 'button', class: 'chip pick labor-add' + (on ? ' on' : ''), id: 'addon-' + s.id,
      onclick: () => {
        const cur = new Set(calc.install.surcharges || []);
        if (cur.has(s.id)) cur.delete(s.id); else cur.add(s.id);
        calc.install.surcharges = [...cur];
        persist(); rerender();
      },
    }, s.name));
  }
  return h('div', {}, box, custom, h('div', { class: 'lbl' }, 'Add-ons'), adds);
}

function doorLabor(calc, persist, rerender, update, doorLaborEl) {
  const adds = h('div', { class: 'labor-boxes', id: 'door-addons' });
  for (const s of data.install.doors.addons) {
    const on = calc.doorAddons.includes(s.id);
    adds.append(h('button', {
      type: 'button', class: 'chip pick labor-add' + (on ? ' on' : ''), id: 'door-addon-' + s.id,
      onclick: () => {
        const cur = new Set(calc.doorAddons);
        if (cur.has(s.id)) cur.delete(s.id); else cur.add(s.id);
        calc.doorAddons = [...cur];
        persist(); rerender();
      },
    }, s.name));
  }
  const feet = h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Header linear feet'), h('input', {
    type: 'text', inputmode: 'decimal', id: 'header-feet', value: calc.headerFeet ?? '', placeholder: '0',
    oninput: (e) => {
      const cleaned = decimal(e.target.value);
      if (e.target.value !== cleaned) e.target.value = cleaned;
      calc.headerFeet = cleaned;
      // Keep the input mounted. A full redraw on the first digit drops the rest of a decimal.
      if ((Number(cleaned) || 0) > 0 && !calc.doorAddons.includes('door-header')) {
        calc.doorAddons.push('door-header');
        document.getElementById('door-addon-door-header')?.classList.add('on');
      }
      persist();
      update();
    },
  }));
  const write = h('div', { class: 'grid2' },
    h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Write-in (optional)'), h('input', {
      type: 'text', id: 'write-desc', value: calc.writeInDesc || '', placeholder: 'Description',
      oninput: (e) => { calc.writeInDesc = e.target.value; persist(); update(); },
    })),
    h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Write-in price'), h('input', {
      type: 'text', inputmode: 'decimal', id: 'write-amt', value: calc.writeInAmt ?? '', placeholder: '$',
      oninput: (e) => { calc.writeInAmt = decimal(e.target.value); persist(); update(); },
    })));
  return h('div', {}, h('div', { class: 'labor-boxes' }, doorLaborEl), h('div', { class: 'lbl' }, 'Add-ons'), adds, feet, write);
}

function syncFlags(line) {
  const dropA = new Set(['tempered', 'obscure', 'grids', 'pureview']);
  const dropO = new Set(['tempered', 'obscure', 'grids-colonial', 'pureview', 'milgard-p516', 'milgard-satin']);
  line.addons = (line.addons || []).filter((id) => !dropA.has(id));
  line.options = (line.options || []).filter((id) => !dropO.has(id));
  if (line.tempered) { line.addons.push('tempered'); line.options.push('tempered'); }
  if (line.obscure === 'p516') { line.addons.push('obscure'); line.options.push('obscure', 'milgard-p516'); }
  if (line.obscure === 'satin') { line.addons.push('obscure'); line.options.push('obscure', 'milgard-satin'); }
  if (line.grids === 'flat') { line.addons.push('grids'); line.options.push('grids-colonial'); }
  if (line.pureview) { line.addons.push('pureview'); line.options.push('pureview'); }
}

export function ax650LineEditor(line, onChange, idp = 'ax-') {
  const groups = ax650Groups(data.ax650);
  const current = ax650Model(data.ax650, line.type);
  const kind = current?.kind || groups[0]?.kind;
  const panels = groups.find((g) => g.kind === kind)?.models || [];
  const colors = data.ax650?.colors || [];
  line.pocket = false;
  return h('div', {},
    h('div', { class: 'lbl' }, 'Type'),
    h('div', { class: 'labor-boxes', id: idp + 'types' }, groups.map((g) => h('button', {
      type: 'button', class: 'labor-box' + (g.kind === kind ? ' on' : ''), id: idp + 'type-' + g.kind,
      onclick: () => {
        const next = g.models.find((m) => m.panels === current?.panels) || g.models[0];
        line.type = next.id;
        line.pocket = false;
        onChange();
      },
    }, g.name))),
    h('div', { class: 'lbl' }, 'Panels'),
    h('div', { class: 'labor-boxes', id: idp + 'models' }, panels.map((m) => h('button', {
      type: 'button', class: 'labor-box' + (line.type === m.id ? ' on' : ''), id: idp + 'model-' + m.id,
      onclick: () => { line.type = m.id; line.pocket = false; onChange(); },
    }, String(m.panels)))),
    h('div', { class: 'chips', id: idp + 'colors' }, colors.map((c) => h('button', {
      type: 'button', class: 'chip pick' + (line.color === c.id ? ' on' : ''), id: idp + 'color-' + c.id,
      onclick: () => { line.color = c.id; onChange(); },
    }, c.name))),
    current?.width?.daylight ? h('p', { class: 'fine', id: idp + 'daylight' }, 'Width is the opening (daylight) width.') : null,
    h('p', { class: 'fine', id: idp + 'glass' }, 'Glass: tempered SunCoat Max Low-E glass. No screen.'));
}

export function milgardLineEditor(line, onChange, idp = 'mg-') {
  const change = () => { syncFlags(line); onChange(); };
  if (isMilgardDoorLine(line)) {
    const colors = h('div', { class: 'chips', id: idp + 'door-colors' }, doorColorChoices(line.series).map(([id, name]) => h('button', {
      type: 'button', class: 'chip pick' + (line.color === id ? ' on' : ''), id: idp + 'color-' + id,
      onclick: () => { line.color = id; change(); },
    }, name)));
    const extra = line.series === 'A250'
      ? h('p', { class: 'fine' }, 'A250 includes the standard fiberglass screen. Bronze Anodized and Clear Anodized are the same price.')
      : h('label', { class: 'check' }, h('input', {
        type: 'checkbox', id: idp + 'pureview', checked: line.pureview ? 'checked' : null,
        onchange: (e) => { line.pureview = e.target.checked; change(); },
      }), h('span', {}, 'PureView screen'));
    return h('div', {}, colors, extra);
  }
  const a250 = line.series === 'A250';
  const holdUp = milgardUpgradesHeld(line.type);
  if (holdUp) {
    line.grids = 'none';
    line.obscure = 'none';
    line.tempered = false;
    line.pureview = false;
  }
  if (a250) {
    const before = [line.grids, line.obscure, line.tempered, line.pureview].join('|');
    trimA250(line);
    // A style change can leave an upgrade A250 has no price for. Drop it and reprice once.
    if ([line.grids, line.obscure, line.tempered, line.pureview].join('|') !== before) { syncFlags(line); queueMicrotask(onChange); }
  }
  const glass = a250 ? a250GlassOptions(data.milgardOnelink, line.type) : { tempered: true, obscure: true };
  const color = (id, label) => h('button', {
    type: 'button', class: 'chip pick' + (line.color === id ? ' on' : ''),
    onclick: () => { line.color = id; change(); },
  }, label);
  const flag = (key, id, label) => h('label', { class: 'check' }, h('input', {
    type: 'checkbox', id: idp + id, checked: line[key] ? 'checked' : null,
    onchange: (e) => { line[key] = e.target.checked; change(); },
  }), h('span', {}, label));
  return h('div', {},
    h('div', { class: 'chips' }, windowColors(line.series).filter(([id]) => !milgardColorHeld(line.series, line.type, id)).map(([id, name]) => color(id, name))),
    a250 || holdUp ? null : h('div', { class: 'chips' }, GRIDS.map(([id, name]) => h('button', {
      type: 'button', class: 'chip pick' + ((line.grids || 'none') === id ? ' on' : ''),
      onclick: () => { line.grids = id; change(); },
    }, name + ' grids'))),
    glass.obscure && !holdUp ? h('div', { class: 'chips' }, OBSCURE.map(([id, name]) => h('button', {
      type: 'button', class: 'chip pick' + ((line.obscure || 'none') === id ? ' on' : ''),
      onclick: () => { line.obscure = id; change(); },
    }, name))) : null,
    glass.tempered && !holdUp ? flag('tempered', 'tempered', 'Tempered glass') : null,
    a250 ? h('p', { class: 'fine' }, A250_NOTE) : null,
    line.type === 'picture' || a250 || holdUp ? null : flag('pureview', 'pureview', 'PureView screen'));
}

export function doorInstallEditor(line, onChange, idp = 'door-') {
  line.install ||= { type: 'door', surcharges: [], headerFeet: '', writeIn: { description: '', amount: '' } };
  const inst = line.install;
  inst.surcharges ||= [];
  inst.writeIn ||= { description: '', amount: '' };
  const adds = data.install.doors.addons.map((s) => {
    const on = inst.surcharges.includes(s.id);
    return h('button', {
      type: 'button', class: 'chip pick labor-add' + (on ? ' on' : ''), id: idp + s.id,
      onclick: () => {
        const cur = new Set(inst.surcharges);
        if (cur.has(s.id)) cur.delete(s.id); else cur.add(s.id);
        inst.surcharges = [...cur];
        onChange(true);
      },
    }, s.name);
  });
  return h('div', { class: 'install-ed' },
    h('p', { class: 'fine', id: idp + '-labor' }, installLabel(inst, line)),
    h('div', { class: 'labor-boxes' }, adds),
    h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Header linear feet'), h('input', {
      type: 'text', inputmode: 'decimal', id: idp + 'header-feet', value: inst.headerFeet ?? '',
      oninput: (e) => {
        const cleaned = decimal(e.target.value);
        if (e.target.value !== cleaned) e.target.value = cleaned;
        inst.headerFeet = cleaned;
        if ((Number(cleaned) || 0) > 0 && !inst.surcharges.includes('door-header')) {
          inst.surcharges.push('door-header');
          document.getElementById(idp + 'door-header')?.classList.add('on');
        }
        onChange(false);
      },
    })),
    h('div', { class: 'grid2' },
      h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Write-in'), h('input', {
        type: 'text', id: idp + 'write-desc', value: inst.writeIn.description || '', placeholder: 'Description',
        oninput: (e) => { inst.writeIn.description = e.target.value; onChange(false); },
      })),
      h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Write-in price'), h('input', {
        type: 'text', inputmode: 'decimal', id: idp + 'write-amt', value: inst.writeIn.amount ?? '', placeholder: '$',
        oninput: (e) => { inst.writeIn.amount = decimal(e.target.value); onChange(false); },
      }))));
}
