import { h, fmt, data, settings, brandById, typeName, colorById, priceWindow, installUnit, addonUnit, addonNames, installLabel, installType, defaultInstall, estimates, toast, store, uid, totals, quoteTotalRows, lineAddonDefs, isAutoAddon, addonName, setLineAddon, fittedIncludes, isCustomLine, needsFrameWarning, FRAME_TYPE_WARNING, captureView, restoreView, seriesColorIds, sizeLimitText, isIntegralType, ARCH_OVER, FLUSH_FIN_NOTE, rowAmountText, chooseAndersenFrame, chooseAndersenInstall, syncAndersenFlushAddon, compactWindowLine } from '../core.js';
import { parseInches, inchField } from '../ax650.js';
import { renderMilgard, roomLabelProps, doorInstallEditor } from './milgard-ui.js';
import { renderPrl } from './prl-ui.js';
import { brandTabs, fillQuote, pickRow } from './quote-shell.js';
import { frameSVG } from '../frames.js';
import { drawingEl } from '../drawings.js';
import { icon as uiIcon } from '../icons.js';

const calc = Object.assign({ brand: 'milgard', series: 'V250', type: 'hslider', color: 'ww', w: '', h: '', qty: 1, unitsPerLine: 1, label: '', options: null, addons: [], supplierPrice: '', customDescription: '', details: false, install: null }, store.get('nwd.calc', {}));
const persist = () => store.set('nwd.calc', calc);
export function openBrand(id) { calc.brand = id; persist(); }

function knownOptionIds() {
  const ids = new Set([...(data.options.glass || []), ...(data.options.frame || [])].map((o) => o.id));
  (data.obscureGlass?.patterns || []).forEach((p) => ids.add(p.id));
  return ids;
}
function defaultOptions() {
  return [...data.options.glass, ...data.options.frame].filter((o) => o.defaultOn).map((o) => o.id);
}
function normalize() {
  const b = brandById(calc.brand) || data.rates.brands[0]; calc.brand = b.id;
  if (!calc.install) calc.install = defaultInstall();
  if (!Array.isArray(calc.install.surcharges)) calc.install.surcharges = [];
  const known = knownOptionIds();
  if (!calc.options) calc.options = defaultOptions();
  else calc.options = calc.options.filter((id) => known.has(id));
  if (!Array.isArray(calc.addons)) calc.addons = [];
  if (!(Number(calc.unitsPerLine) > 0)) calc.unitsPerLine = 1;
  if (isIntegralType(calc) || ARCH_OVER[calc.type]) calc.unitsPerLine = 1;
  if (!b.series.length) return b;
  if (calc.brand === 'milgard' && calc.series === 'AX650') return b;
  let s = b.series.find((x) => x.id === calc.series); if (!s) { s = b.series[0]; calc.series = s.id; }
  const archOver = calc.brand === 'andersen' && s.id === '100' && ARCH_OVER[calc.type];
  if (calc.type !== 'custom_supplier' && !archOver && !s.types.includes(calc.type)) calc.type = s.types[0];
  const colors = seriesColorIds(calc.brand, calc.series, calc.type);
  if (!colors.includes(calc.color)) calc.color = colors[0] || s.colors[0];
  const defs = lineAddonDefs(calc);
  if (defs) calc.addons = calc.addons.filter((id) => defs[id]);
  if (calc.brand === 'andersen') syncAndersenFlushAddon(calc);
  return b;
}

export function icon(type, color = 'white', cls = 'tyicon') {
  const d = h('span', { class: cls }); d.innerHTML = frameSVG(type, color, 1.0, { size: 90, glassOpacity: 0.5 }); return d;
}
export const frameKeyFor = (colorId) => colorById(colorId)?.frame || 'white';

function obscureIds() { return new Set((data.obscureGlass?.patterns || []).map((p) => p.id)); }
export function applyObscurePattern(patternId) {
  if (!calc.options) calc.options = defaultOptions();
  const ids = obscureIds();
  calc.options = calc.options.filter((id) => !ids.has(id));
  if (!calc.options.includes('obscure')) calc.options.push('obscure');
  calc.options.push(patternId);
  persist();
}
export function currentObscurePattern() {
  const ids = obscureIds();
  return (calc.options || []).find((id) => ids.has(id)) || null;
}
export function applyFrameType(frameId) {
  if (!calc.install) calc.install = defaultInstall();
  const ft = (data.frameTypes?.types || []).find((t) => t.id === frameId);
  if (!ft) return;
  calc.install.frameType = ft.id;
  if (ft.installType) calc.install.type = ft.installType;
  persist();
}
export function currentFrameType() { return calc.install?.frameType || null; }

function legacyOptionCheck(line, o, onChange, idp) {
  return h('label', { class: 'check' }, h('input', { type: 'checkbox', id: idp + o.id, checked: (line.options || []).includes(o.id) ? 'checked' : null, onchange: (e) => {
    line.options = e.target.checked ? [...(line.options || []), o.id] : (line.options || []).filter((x) => x !== o.id);
    if (o.id === 'obscure' && !e.target.checked) {
      const ids = new Set((data.obscureGlass?.patterns || []).map((p) => p.id));
      line.options = line.options.filter((id) => !ids.has(id));
    }
    onChange();
  } }), h('span', {}, o.name));
}
export function upgradeEditor(line, onChange, idp = 'opt-') {
  if (line.type === 'custom_supplier' || (isCustomLine(line) && !lineAddonDefs(line))) {
    return h('p', { class: 'fine' }, 'Custom unit: the supplier price is the material price. Glass and grid upcharges are not added.');
  }
  const defs = lineAddonDefs(line);
  if (!defs) {
    return h('div', { class: 'cols2' },
      h('div', {}, h('b', {}, 'Glass'), data.options.glass.map((o) => legacyOptionCheck(line, o, onChange, idp))),
      h('div', {}, h('b', {}, 'Frame / extras'), data.options.frame.map((o) => legacyOptionCheck(line, o, onChange, idp))));
  }
  const autoOn = Object.entries(defs).filter(([, d]) => isAutoAddon(d) && d.auto === `frameType:${line.install?.frameType}`);
  const entries = Object.entries(defs).filter(([, d]) => !isAutoAddon(d) && d.type !== 'flushFin');
  if (!entries.length) return h('p', { class: 'fine' }, fittedIncludes(line) || 'No extra glass upcharges on this series.');
  const GL = ['tempered', 'tempered_lower', 'laminated', 'obscure'];
  const glass = entries.filter(([id]) => GL.includes(id));
  const extra = entries.filter(([id]) => !GL.includes(id));
  const mk = ([id, def]) => {
    const on = (line.addons || []).includes(id) || (line.options || []).includes(id) || (id === 'grids' && (line.options || []).includes('grids-colonial'));
    return h('label', { class: 'check' }, h('input', { type: 'checkbox', id: idp + id, checked: on ? 'checked' : null, onchange: (e) => { setLineAddon(line, id, e.target.checked); onChange(); } }), h('span', {}, upgradeLabel(id, def)));
  };
  return h('div', {},
    h('div', { class: 'cols2' }, h('div', {}, h('b', {}, 'Glass'), glass.map(mk)), h('div', {}, h('b', {}, 'Upgrades'), extra.map(mk))),
    autoOn.length ? h('p', { class: 'fine', id: idp + '-auto-addons' }, 'Added for the frame type: ' + autoOn.map(([id, d]) => upgradeLabel(id, d)).join(', ') + '.') : null,
    fittedIncludes(line) ? h('p', { class: 'fine' }, fittedIncludes(line)) : null);
}
export function customPriceFields(line, onChange, idp = 'in') {
  if (line.type !== 'custom_supplier' && !isCustomLine(line)) return null;
  return h('div', { class: 'custom-price' },
    h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Unit description'), h('input', { type: 'text', id: idp + '-custom-desc', value: line.customDescription || '', placeholder: 'e.g. V400 Tuscany composite slider', oninput: (e) => { line.customDescription = e.target.value; onChange(); } })),
    h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Supplier price ($ per unit)'), h('input', { type: 'text', inputmode: 'decimal', id: idp + '-supplier', value: line.supplierPrice ?? '', placeholder: 'customer price from the supplier', oninput: (e) => { line.supplierPrice = e.target.value.replace(/[^0-9.]/g, ''); onChange(); } })),
    h('p', { class: 'fine' }, 'Used as the customer material price. Promo codes do not discount this line unless the code says so.'));
}
function mathText(p, w, h) {
  if (p.mode === 'custom') return 'Supplier price, used as entered.';
  if (p.mode !== 'variable' || !p.detail) {
    return `(${w} + ${h}) = ${p.wh}" × $${p.rate.toFixed(4)}/in = ${fmt(p.unitBase)}` + (p.optionsEach ? ` + glass ${fmt(p.optionsEach)}` : '');
  }
  const d = p.detail, t = d.typeDef;
  const bits = [];
  if (t.base) bits.push(fmt(t.base));
  if (t.perUI) bits.push(`$${t.perUI} × ${d.ui}"`);
  if (t.perSqFt) bits.push(`$${t.perSqFt} × ${(d.sqft).toFixed(2)} sq ft`);
  let s = bits.join(' + ') || '$0';
  if (d.flush) s = `(${s}) × ${d.flushFactor} + ${fmt(d.flushAdder)}`;
  if (d.scaledPerUI) s = `(${s} + $${d.scaledPerUI}/UI × ${d.ui}")`;
  if (d.ratio !== 1) s = `(${s}) × ${d.ratio}`;
  if (d.colorAdder) s += ` + color ${fmt(d.colorAdder)}`;
  else if (d.adjust) s += ` ${d.adjust < 0 ? '−' : '+'} ${fmt(Math.abs(d.adjust))}`;
  if (d.extra) s += ` + add-ons ${fmt(d.extra)}`;
  if (d.units !== 1) s += ` × ${d.units} units`;
  if (d.roundedUp) s += ', rounded up';
  return `${s} = ${fmt(p.unit)}`;
}

function decimalText(raw) {
  const cleaned = String(raw ?? '').replace(/[^0-9.]/g, '');
  const i = cleaned.indexOf('.');
  return i < 0 ? cleaned : cleaned.slice(0, i + 1) + cleaned.slice(i + 1).replace(/\./g, '');
}
export function stepper(label, value, onChange, { step = 1, min = 0, unit = '', id, pattern, inches = false } = {}) {
  // Width and height. AX650 accepts "35 1/2", and the decimal keypad has no space or slash,
  // so those fields stay on the text keyboard. Every other inch field uses the decimal keypad.
  const measurement = unit === 'in' || inches === true;
  const input = h('input', {
    type: 'text',
    inputmode: inches ? 'text' : 'decimal',
    pattern: inches ? null : (measurement ? '[0-9]*' : (pattern || null)),
    enterkeyhint: measurement ? 'next' : null,
    id, value: value ?? '', placeholder: '0', 'aria-label': label,
    oninput: (e) => {
      const cleaned = inches ? inchField(e.target.value) : decimalText(e.target.value);
      if (e.target.value !== cleaned) e.target.value = cleaned;
      onChange(cleaned);
    } });
  const bump = (d) => {
    const current = inches ? parseInches(input.value) : parseFloat(input.value);
    const v = Math.max(min, (Number.isFinite(current) ? current : 0) + d);
    input.value = Math.round(v * 1000) / 1000;
    onChange(String(input.value));
  };
  return h('label', { class: 'field stepper' }, h('span', { class: 'lbl' }, label, unit && h('em', {}, ' ' + unit)),
    h('div', { class: 'row nowrap' }, h('button', { type: 'button', class: 'btn sq', 'aria-label': 'Decrease ' + label, onclick: () => bump(-step) }, uiIcon('minus')), input, h('button', { type: 'button', class: 'btn sq', 'aria-label': 'Increase ' + label, onclick: () => bump(step) }, uiIcon('plus'))));
}

function upgradeLabel(id, def) {
  const name = addonName(id, def);
  if (id === 'tempered' && /keeps/i.test(name)) return 'Tempered glass';
  return name;
}

function toggleChip(id, label, on, flip) {
  return h('button', {
    type: 'button', class: 'chip pick' + (on ? ' on' : ''), id,
    onclick: (e) => {
      const next = !e.currentTarget.classList.contains('on');
      e.currentTarget.classList.toggle('on', next);
      flip(next);
    },
  }, label);
}

// Same upgrades as the estimate editor, drawn as the Milgard pick chips.
function upgradeBoxes(line, onChange, idp = 'opt-') {
  if (line.type === 'custom_supplier' || (isCustomLine(line) && !lineAddonDefs(line))) {
    return h('p', { class: 'fine' }, 'Custom unit: the supplier price is the material price. Glass and grid upcharges are not added.');
  }
  const defs = lineAddonDefs(line);
  if (!defs) {
    const glass = data.options.glass.map((o) => toggleChip(idp + o.id, o.name, (line.options || []).includes(o.id), (next) => {
      line.options = next ? [...(line.options || []), o.id] : (line.options || []).filter((x) => x !== o.id);
      if (o.id === 'obscure' && !next) {
        const ids = new Set((data.obscureGlass?.patterns || []).map((p) => p.id));
        line.options = line.options.filter((id) => !ids.has(id));
      }
      onChange();
    }));
    const extra = data.options.frame.map((o) => toggleChip(idp + o.id, o.name, (line.options || []).includes(o.id), (next) => {
      line.options = next ? [...(line.options || []), o.id] : (line.options || []).filter((x) => x !== o.id);
      onChange();
    }));
    return h('div', {}, h('div', { class: 'lbl' }, 'Glass'), h('div', { class: 'chips' }, glass), h('div', { class: 'lbl' }, 'Upgrades'), h('div', { class: 'chips' }, extra));
  }
  const autoOn = Object.entries(defs).filter(([, d]) => isAutoAddon(d) && d.auto === `frameType:${line.install?.frameType}`);
  const entries = Object.entries(defs).filter(([, d]) => !isAutoAddon(d) && d.type !== 'flushFin');
  if (!entries.length) return h('p', { class: 'fine' }, fittedIncludes(line) || 'No extra glass upcharges on this series.');
  const GL = ['tempered', 'tempered_lower', 'laminated', 'obscure'];
  const group = (items) => h('div', { class: 'chips' }, items.map(([id, def]) => {
    const on = (line.addons || []).includes(id) || (line.options || []).includes(id) || (id === 'grids' && (line.options || []).includes('grids-colonial'));
    return toggleChip(idp + id, upgradeLabel(id, def), on, (next) => { setLineAddon(line, id, next); onChange(); });
  }));
  const glass = entries.filter(([id]) => GL.includes(id));
  const extra = entries.filter(([id]) => !GL.includes(id));
  return h('div', {},
    glass.length ? h('div', { class: 'lbl' }, 'Glass') : null,
    glass.length ? group(glass) : null,
    extra.length ? h('div', { class: 'lbl' }, 'Upgrades') : null,
    extra.length ? group(extra) : null,
    autoOn.length ? h('p', { class: 'fine', id: idp + '-auto-addons' }, 'Added for the frame type: ' + autoOn.map(([id, d]) => upgradeLabel(id, d)).join(', ') + '.') : null,
    fittedIncludes(line) ? h('p', { class: 'fine' }, fittedIncludes(line)) : null);
}

function andersenInstallNote(line, inst, idp) {
  if (line?.brand !== 'andersen' || line.type === 'patio_door_2p') return null;
  const frame = inst?.frameType || '';
  const picked = !!inst?.installPicked;
  const flush = (line.addons || []).includes('flush_fin_trim');
  let text = 'Pick a frame type. Retrofit / Z-bar sets Jump Frame labor and adds flush fin on shapes that have one. Nail fin sets Nail Fin labor at the base price. Block frame sets Block labor and is treated as setback, with no flush-fin charge.';
  if (frame === 'zbar') {
    text = flush
      ? 'Retrofit / Z-bar sets Jump Frame labor and includes flush fin + interior trim in the window price.'
      : 'Retrofit / Z-bar sets Jump Frame labor. This shape has no flush-fin upcharge.';
  } else if (frame === 'nailfin') {
    text = 'Nail fin sets Nail Fin RnR Stucco labor. The window price stays the nail-fin base. No flush-fin charge.';
  } else if (frame === 'block') {
    text = 'Block frame sets Block labor. It is treated as setback / no flange, so there is no flush-fin charge.';
  }
  if (picked) text += ' Labor was switched by hand and stays until the frame type changes.';
  return h('p', { class: 'fine', id: idp + '-flush-link' }, text);
}

// Reusable install editor (calculator + estimate line editing). inst is mutated; onChange called after.
export function installEditor(inst, onChange, idp = 'inst', line = null) {
  const t = installType(inst.type);
  const frames = data.frameTypes?.types || [];
  const priceLabel = (x) => x.name;
  const frameWarn = line && needsFrameWarning({ brand: line.brand, series: line.series, install: inst, frameType: line.frameType })
    ? h('p', { class: 'warn frame-warn', id: idp + '-frame-warn' }, FRAME_TYPE_WARNING)
    : null;
  return h('div', { class: 'install-ed' },
    frames.length ? h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Frame type'),
      h('select', { id: idp + '-frame', onchange: (e) => {
        const id = e.target.value;
        if (line?.brand === 'andersen') chooseAndersenFrame(line, id);
        else {
          inst.frameType = id || null;
          const ft = frames.find((f) => f.id === id);
          if (ft?.installType) inst.type = ft.installType;
        }
        onChange(true);
      } }, h('option', { value: '', selected: !inst.frameType ? 'selected' : null }, 'Not set'), frames.map((f) => h('option', { value: f.id, selected: f.id === inst.frameType ? 'selected' : null }, f.name))),
      frameWarn) : frameWarn,
    h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Install type'),
      h('select', { id: idp + '-type', onchange: (e) => {
        if (line?.brand === 'andersen') chooseAndersenInstall(line, e.target.value);
        else {
          inst.type = e.target.value;
          const match = frames.find((f) => f.installType === inst.type);
          inst.frameType = match ? match.id : null;
        }
        onChange(true);
      } }, data.install.types.map((x) => h('option', { value: x.id, selected: x.id === inst.type ? 'selected' : null }, priceLabel(x))))),
    andersenInstallNote(line, inst, idp),
    t.custom && h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Custom install price ($ per window)'), h('input', { type: 'text', inputmode: 'decimal', id: idp + '-custom', value: inst.custom ?? '', oninput: (e) => { inst.custom = e.target.value.replace(/[^0-9.]/g, ''); onChange(); } })),
    h('div', { class: 'checks' }, data.install.surcharges.map((s) => h('label', { class: 'check' }, h('input', { type: 'checkbox', id: idp + '-sur-' + s.id, checked: (inst.surcharges || []).includes(s.id) ? 'checked' : null, onchange: (e) => { const cur = inst.surcharges || []; inst.surcharges = e.target.checked ? [...cur, s.id] : cur.filter((x) => x !== s.id); onChange(true); } }), h('span', {}, s.name)))),
    h('p', { class: 'fine' }, 'Add-ons are charged per window, times this line’s quantity. Promo codes do not apply.'),
    h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Override install price ($ per window, optional)'), h('input', { type: 'text', inputmode: 'decimal', id: idp + '-override', value: inst.override ?? '', placeholder: 'leave blank to use the price above', oninput: (e) => { const v = e.target.value.replace(/[^0-9.]/g, ''); inst.override = v === '' ? null : v; onChange(); } })));
}

// Quoting page: frame and labor are the same clickable boxes as Milgard. The estimate editor keeps the selects.
function builderInstall(calc, persist, rerender, update) {
  if (calc.type === 'patio_door_2p') {
    return doorInstallEditor(calc, (full) => { persist(); full ? rerender() : update(); }, 'calc-door');
  }
  const frames = data.frameTypes?.types || [];
  const pickFrame = (id) => {
    if (calc.brand === 'andersen') chooseAndersenFrame(calc, id);
    else {
      calc.install.frameType = id || null;
      const ft = frames.find((f) => f.id === id);
      if (ft?.installType) calc.install.type = ft.installType;
    }
    persist();
    rerender();
  };
  const pickLabor = (id) => {
    if (calc.brand === 'andersen') chooseAndersenInstall(calc, id);
    else {
      calc.install.type = id;
      const match = frames.find((f) => f.installType === id);
      calc.install.frameType = match ? match.id : null;
    }
    persist();
    rerender();
  };
  const frameBoxes = frames.length ? h('div', {},
    h('div', { class: 'lbl' }, 'Frame'),
    h('div', { class: 'labor-boxes', id: 'frame-types' }, frames.map((f) => h('button', {
      type: 'button', class: 'labor-box' + (calc.install.frameType === f.id ? ' on' : ''), id: 'frame-' + f.id,
      onclick: () => pickFrame(f.id),
    }, f.name)))) : null;
  const laborBoxes = h('div', { class: 'labor-boxes', id: 'win-labor' }, data.install.types.map((t) => h('button', {
    type: 'button', class: 'labor-box' + (calc.install.type === t.id ? ' on' : ''), id: 'labor-' + t.id,
    onclick: () => pickLabor(t.id),
  }, t.name, t.custom ? h('small', {}, 'type a price') : null)));
  const custom = calc.install.type === 'custom'
    ? h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Custom labor price (each)'), h('input', {
      type: 'text', inputmode: 'decimal', id: 'labor-custom', value: calc.install.custom ?? '', placeholder: '$',
      oninput: (e) => { calc.install.custom = decimalText(e.target.value); persist(); update(); },
    }))
    : null;
  const adds = h('div', { class: 'labor-boxes' }, data.install.surcharges.map((s) => {
    const on = (calc.install.surcharges || []).includes(s.id);
    return h('button', {
      type: 'button', class: 'chip pick labor-add' + (on ? ' on' : ''), id: 'addon-' + s.id,
      onclick: () => {
        const cur = new Set(calc.install.surcharges || []);
        if (cur.has(s.id)) cur.delete(s.id); else cur.add(s.id);
        calc.install.surcharges = [...cur];
        persist();
        rerender();
      },
    }, s.name);
  }));
  const frameWarn = needsFrameWarning({ brand: calc.brand, series: calc.series, install: calc.install })
    ? h('p', { class: 'warn frame-warn', id: 'frame-warn' }, FRAME_TYPE_WARNING) : null;
  return h('div', {},
    frameBoxes,
    laborBoxes,
    custom,
    andersenInstallNote(calc, calc.install, 'calc-inst'),
    frameWarn,
    h('div', { class: 'lbl' }, 'Add-ons'),
    adds,
    h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Override install price ($ per window, optional)'), h('input', {
      type: 'text', inputmode: 'decimal', id: 'calc-inst-override', value: calc.install.override ?? '', placeholder: 'leave blank to use the price above',
      oninput: (e) => { const v = e.target.value.replace(/[^0-9.]/g, ''); calc.install.override = v === '' ? null : v; persist(); update(); },
    })));
}

function focusRoom() {
  requestAnimationFrame(() => {
    const el = document.getElementById('in-label');
    if (!el) return;
    try { el.focus({ preventScroll: true }); } catch { el.focus(); }
    el.scrollIntoView({ block: 'center' });
  });
}

function focusWidth() {
  requestAnimationFrame(() => {
    const el = document.getElementById('in-w');
    if (!el) return;
    try { el.focus({ preventScroll: true }); } catch { el.focus(); }
    el.scrollIntoView({ block: 'center' });
  });
}

export function render(root) {
  const brand = normalize();
  function rerender() { render(root); }
  if (brand.id === 'milgard') {
    renderMilgard(root, { calc, persist, rerender });
    return;
  }
  if (brand.id === 'prl') {
    renderPrl(root, { calc, persist, rerender });
    return;
  }
  const view = captureView();
  const wrap = h('div', { class: 'page calc calc-milgard' });
  wrap.append(h('h1', {}, 'Price Calculator'));
  wrap.append(brandTabs({ active: calc.brand, onBrand: (id) => { calc.brand = id; persist(); rerender(); } }));

  if (brand.status !== 'active' || !brand.series.length) {
    wrap.append(h('div', { class: 'card soon' }, h('h2', {}, `${brand.name} rates coming soon`),
      h('p', {}, `The ${brand.name} rate table hasn't been loaded yet. When Nick has the quotes, the rates drop into `, h('code', {}, 'data/rates.json'), ' and this tab turns on automatically — no code changes needed.')));
    root.replaceChildren(wrap);
    restoreView(view);
    return;
  }
  const series = brand.series.find((s) => s.id === calc.series);
  const colors = seriesColorIds(calc.brand, calc.series, calc.type);
  const archOver = calc.brand === 'andersen' && series.id === '100' && ARCH_OVER[calc.type];
  const integral = isIntegralType(calc) || !!archOver;
  const typeIds = [...series.types];
  if (calc.brand === 'andersen' && series.id === '100') typeIds.push('arch_over_xo', 'arch_over_xox');
  typeIds.push('custom_supplier');
  const args = () => ({ brand: calc.brand, series: calc.series, color: calc.color, type: calc.type, w: parseFloat(calc.w), h: parseFloat(calc.h), qty: parseInt(calc.qty) || 1, unitsPerLine: integral ? 1 : (Number(calc.unitsPerLine) || 1), options: calc.options, addons: calc.addons, supplierPrice: calc.supplierPrice, customDescription: calc.customDescription, install: calc.install });

  const priceEl = h('div', { class: 'big', id: 'price-window' }, '—');
  const unitEl = h('div', { class: 'sub', id: 'price-unit' }, 'per unit');
  const notesEl = h('div', { id: 'price-notes' });
  const errEl = h('div', { class: 'size-err', id: 'size-err' });
  const addBtn = h('button', { type: 'button', class: 'btn primary xl', id: 'btn-add' }, uiIcon('plus'), 'Add');
  const quoteEl = h('div', { id: 'quote-body' });
  const drawHost = h('div', { id: 'calc-drawing' });

  const roomMsg = h('p', { class: 'warn', id: 'room-required', hidden: String(calc.label || '').trim() ? true : null }, 'Enter a location (e.g. Kitchen)');
  const setRoom = (v) => { calc.label = v; persist(); update(); };
  const onSize = (key) => (e) => {
    const cleaned = decimalText(e.target.value);
    if (e.target.value !== cleaned) e.target.value = cleaned;
    calc[key] = cleaned;
    persist();
    update();
  };
  const sizeAttrs = { type: 'text', inputmode: 'decimal', pattern: '[0-9]*', enterkeyhint: 'next', placeholder: '0', autocomplete: 'off' };
  const door = calc.type === 'patio_door_2p' || calc.series === '8900';
  const intro = calc.brand === 'andersen'
    ? 'Unit size, in inches, in 1/8 inch steps. Dual-Pane Low-E SmartSun is included.'
    : calc.brand === 'iwc'
      ? 'Xtreme Low-E is included. 8900 doors include the deluxe screen, tempered glass, stainless rollers, and a flush handle.'
      : `${brand.name}. Enter the size to see the price.`;

  const left = h('div', { class: 'card' });
  left.append(h('h3', {}, '1 · Product'));
  left.append(h('p', { class: 'fine' }, intro));
  left.append(pickRow('Series', brand.series.map((s) => [s.id, s.name]), calc.series, (id) => { calc.series = id; persist(); rerender(); }));
  left.append(pickRow(door ? 'Door' : 'Style', typeIds.map((t) => [t, typeName(t, 'code'), typeName(t, 'hint')]), calc.type, (id) => { calc.type = id; persist(); rerender(); }));
  if (archOver) left.append(h('p', { class: 'fine', id: 'arch-over-note' }, 'Arch over the slider is two lines: the equal-leg arch at this width (rise about one quarter of the width) and the slider at this width and height. No mull charge. Andersen has no eyebrow.'));
  else if (integral) left.append(h('p', { class: 'fine', id: 'twin-note' }, 'This is one factory twin. Enter the overall width and height. The price is for that combined unit, not two single windows. Quantity is how many twins.'));
  left.append(h('div', { class: 'room-size' },
    h('label', { class: 'field room-label' }, h('span', { class: 'lbl' }, 'Room / location'), h('input', {
      type: 'text', id: 'in-label', value: calc.label || '', placeholder: 'e.g. Kitchen',
      autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off', spellcheck: 'false',
      ...roomLabelProps(() => calc.label || '', setRoom),
    }), roomMsg),
    h('div', { class: 'grid2' },
      h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Width (in)'), h('input', { ...sizeAttrs, id: 'in-w', value: calc.w ?? '', oninput: onSize('w') })),
      h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Height (in)'), h('input', { ...sizeAttrs, id: 'in-h', value: calc.h ?? '', oninput: onSize('h') })))));
  left.append(h('p', { class: 'fine', id: 'size-limit' }, sizeLimitText(args())));
  left.append(errEl);
  left.append(h('p', { class: 'verify-iq', id: 'verify-iq', hidden: true }, 'Verify this size in iQ'));
  if (!integral) {
    left.append(h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Units in this line'), h('input', {
      type: 'text', inputmode: 'numeric', pattern: '[0-9]*', id: 'in-units', value: calc.unitsPerLine || 1,
      oninput: (e) => { calc.unitsPerLine = e.target.value.replace(/[^0-9]/g, ''); persist(); update(); },
    })));
    left.append(h('p', { class: 'fine' }, calc.brand === 'andersen' && (calc.type === 'vslider' || calc.type === 'casement')
      ? 'A factory mull is this many separate units, each priced at this size. A factory twin is its own type and is priced once at the overall width.'
      : 'A factory mull is this many units, each priced at this size. There is no separate mull charge.'));
  }
  const customFields = customPriceFields(calc, () => { persist(); update(); });
  if (customFields) left.append(customFields);
  left.append(pickRow('Color', colors.map((c) => [c, colorById(c)?.name || c]), calc.color, (id) => { calc.color = id; persist(); rerender(); }));
  left.append(upgradeBoxes(calc, () => { persist(); update(); }, 'opt-'));
  left.append(h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Qty'), h('input', {
    type: 'text', inputmode: 'numeric', pattern: '[0-9]*', id: 'in-q', value: calc.qty || 1,
    oninput: (e) => { calc.qty = e.target.value.replace(/[^0-9]/g, ''); persist(); update(); },
  })));
  left.append(h('h3', {}, 'Installation'));
  left.append(builderInstall(calc, persist, rerender, () => update()));

  const right = h('div', { class: 'col sticky' },
    h('div', { class: 'card price price-dock' }, h('h3', {}, '2 · Price'), drawHost, priceEl, unitEl, notesEl, addBtn),
    h('div', { class: 'card' }, h('h3', {}, '3 · Quote'), quoteEl));
  wrap.append(h('div', { class: 'two' }, left, right));
  root.replaceChildren(wrap);
  addBtn.onclick = () => addToEstimate();
  update();
  restoreView(view);

  function update() {
    const locationOk = String(calc.label || '').trim().length > 0;
    roomMsg.hidden = locationOk;
    const p = priceWindow(args());
    const blocked = !!(p && p.blocked);
    errEl.textContent = blocked ? p.errors.join(' ') : '';
    const verifyEl = document.getElementById('verify-iq');
    if (verifyEl) verifyEl.hidden = !(p && p.verifyIq && !blocked);
    const sized = parseFloat(calc.w) > 0 && parseFloat(calc.h) > 0;
    const width = parseFloat(calc.w), height = parseFloat(calc.h);
    const rangeWarn = sized && !blocked && calc.brand !== 'andersen' && calc.series !== '8900' && (width < 12 || height < 12 || width > 144 || height > 144);
    const doorWidth = calc.series === '8900' && width > 0 && (width < 59 || width > 192);
    const notes = [];
    if (p && p.combo && !blocked) notes.push(h('p', { class: 'fine', id: 'combo-note' }, p.note));
    if ((calc.addons || []).includes('flush_fin_trim')) notes.push(h('p', { class: 'note flush-fin-note', id: 'flush-fin-note' }, FLUSH_FIN_NOTE));
    if (rangeWarn) notes.push(h('p', { class: 'warn' }, 'Check the size — it is outside the usual range (12"–144").'));
    if (doorWidth) notes.push(h('p', { class: 'warn' }, '8900 doors are quoted for widths of about 59"–192".'));
    notesEl.replaceChildren(...notes);
    priceEl.classList.remove('pending');
    const qty = parseInt(calc.qty, 10) || 1;
    if (p && p.combo && !blocked && sized) {
      const sum = p.parts.reduce((s, part) => s + part.unit, 0);
      priceEl.textContent = fmt(sum * qty);
      unitEl.textContent = p.parts.map((part) => `${part.label} ${fmt(part.unit)}`).join(' · ');
      drawHost.replaceChildren(h('div', { class: 'calc-drawing-row' }, ...p.parts.map((part) => drawingEl(part.line, 'calc-drawing', { boxW: 200, boxH: 170 }))));
      addBtn.disabled = !locationOk;
      addBtn.title = locationOk ? '' : 'Enter a location (e.g. Kitchen)';
      addBtn.replaceChildren(uiIcon('plus'), document.createTextNode('Add both lines'));
    } else if (!p || blocked || !sized || p.unit == null) {
      const needsPrice = calc.type === 'custom_supplier' || isCustomLine(calc);
      priceEl.textContent = '—';
      unitEl.textContent = blocked ? 'Outside the limit' : (needsPrice && sized ? 'Enter the supplier price' : 'Enter width and height');
      drawHost.replaceChildren(...(sized ? [drawingEl(args(), 'calc-drawing', { boxW: 240, boxH: 200 })] : []));
      addBtn.disabled = true;
      addBtn.title = blocked ? 'Size is outside the Andersen 100 limit' : '';
      addBtn.replaceChildren(uiIcon('plus'), document.createTextNode('Add'));
    } else {
      priceEl.textContent = fmt(p.unit * qty);
      unitEl.textContent = qty > 1 ? `${qty} × ${fmt(p.unit)}` : (door ? 'this door' : 'this window');
      drawHost.replaceChildren(drawingEl(args(), 'calc-drawing', { boxW: 240, boxH: 200 }));
      addBtn.disabled = !locationOk;
      addBtn.title = locationOk ? '' : 'Enter a location (e.g. Kitchen)';
      addBtn.replaceChildren(uiIcon('plus'), document.createTextNode('Add'));
    }
    drawQuote();
  }

  function drawQuote() {
    fillQuote(quoteEl, {
      describe(l) {
        const c = compactWindowLine(l);
        return {
          text: c.title,
          detail: c.detail,
          flag: l.provisional ? h('div', { class: 'provisional-flag' }, 'Provisional price') : null,
          pending: !!(l.pricePending || l.unavailable || l.unpriced || l.quoteRequired),
        };
      },
      onRemove(i) {
        const e = estimates.current();
        e.lines.splice(i, 1);
        estimates.persist();
        update();
      },
    });
  }

  function addToEstimate() {
    const location = String(calc.label || '').trim();
    const a = args(); const p = priceWindow(a);
    if (!location || !p || p.blocked || p.unit == null) return;
    const e = estimates.current();
    const push = (fields) => e.lines.push({
      id: uid(), label: location, brand: calc.brand, series: calc.series, color: calc.color,
      qty: a.qty, unitsPerLine: 1, options: [...(calc.options || [])], addons: [...(calc.addons || [])],
      supplierPrice: null, rate: null, rateSet: settings.rateSet, estimated: false, pricingMode: 'variable',
      pricePending: false, provisional: false, verifyIq: !!fields.verifyIq, unavailable: false,
      install: JSON.parse(JSON.stringify(calc.install)),
      ...fields,
    });
    if (p.combo) {
      for (const part of p.parts) {
        const partLine = { ...part.line, qty: a.qty, install: calc.install };
        push({
          type: part.line.type, w: part.line.w, h: part.line.h,
          customDescription: part.line.customDescription || '',
          unitBase: part.unitBase, optionsEach: part.optionsEach, unit: part.unit,
          verifyIq: !!part.verifyIq,
          installUnit: installUnit(calc.install, partLine),
        });
      }
    } else {
      push({
        type: calc.type, w: a.w || 0, h: a.h || 0, unitsPerLine: a.unitsPerLine,
        supplierPrice: calc.type === 'custom_supplier' || isCustomLine(calc) ? calc.supplierPrice : null,
        customDescription: calc.customDescription || '',
        unitBase: p.unitBase, optionsEach: p.optionsEach, unit: p.unit, rate: p.rate, estimated: p.estimated, pricingMode: p.mode,
        verifyIq: !!p.verifyIq,
        installUnit: installUnit(calc.install),
      });
    }
    estimates.persist();
    calc.w = '';
    calc.h = '';
    persist();
    toast('Added to quote');
    rerender();
    focusWidth();
  }
}
