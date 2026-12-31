// Shared quoting chrome: brand tabs, chip rows, and the line-item quote.
// Milgard is the layout. Andersen, IWC, PRL, and prehung doors use the same shell.
import { h, fmt, data, estimates, totals, quoteTotalRows, rowAmountText, linePriceText, compactWindowLine, typeName } from '../core.js';
import { drawingEl } from '../drawings.js';
import { icon } from '../icons.js';

export function brandTabs({ active, onBrand, id } = {}) {
  return h('div', { class: 'tabs seg', id: id || null }, ...data.rates.brands.map((b) => h('button', {
    type: 'button', class: 'seg-btn' + (b.id === active ? ' on' : ''),
    onclick: () => onBrand(b.id),
  }, b.name, b.status !== 'active' && h('small', {}, ' soon'))), h('button', {
    type: 'button', class: 'seg-btn' + (active === 'prehung' ? ' on' : ''), id: 'tab-prehung',
    onclick: () => { if (active !== 'prehung') location.hash = '#/doors'; },
  }, 'Prehung Doors'));
}

export function pickRow(label, items, current, onPick) {
  const slug = String(label || 'pick').toLowerCase().replace(/\s+/g, '-');
  return h('div', {},
    h('div', { class: 'lbl' }, label),
    h('div', { class: 'chips' }, items.map(([id, name, hint]) => {
      const full = typeName(id);
      const tip = name !== full && full !== id ? full : '';
      return h('button', {
        type: 'button', class: 'chip pick' + (id === current ? ' on' : ''), id: 'pick-' + slug + '-' + id,
        title: tip || null,
        'aria-label': hint ? `${name}, ${hint}` : (tip ? `${name}, ${tip}` : null),
        onclick: () => onPick(id),
      }, name, hint ? h('small', { class: 'style-hint' }, hint) : null);
    })));
}

// The quote card: each window or door, then one Installation price, tax, shipping, and the total.
export function fillQuote(quoteEl, { describe, onRemove, tail } = {}) {
  const e = estimates.current();
  const t = totals(e);
  quoteEl.replaceChildren();
  if (!e.lines.length) {
    quoteEl.append(h('p', { class: 'muted' }, 'No lines yet'));
    return;
  }
  e.lines.forEach((l, i) => {
    const c = compactWindowLine(l);
    const desc = describe ? describe(l) : { text: c.title, detail: c.detail };
    const extra = tail ? tail(l, i) : null;
    const row = h('div', { class: 'line qdraw' + (extra ? ' door-line' : '') },
      drawingEl(l, 'qdraw-art', { boxW: 108, boxH: 92 }),
      h('span', { class: 'qdraw-txt' },
        desc.text || '',
        desc.detail ? h('div', { class: 'fine' }, desc.detail) : null,
        desc.flag || null),
      h('span', { class: 'row nowrap' },
        h('b', { class: desc.pending ? 'pending-price' : '' }, linePriceText(l)),
        h('button', {
          type: 'button', class: 'x', 'aria-label': 'Remove line',
          onclick: () => onRemove(i),
        }, icon('x'))));
    if (extra) row.append(extra);
    quoteEl.append(row);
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
