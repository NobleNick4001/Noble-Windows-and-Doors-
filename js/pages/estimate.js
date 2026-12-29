import { h, fmt, esc, data, settings, typeName, colorById, brandById, priceWindow, installUnit, addonNames, installLabel, defaultInstall, estimates, totals, summaryLines, stuccoState, windowCount, lineIncludesStuccoRepair, findPromo, parsePercentDiscount, toast, uid, lineOptionNames, compactWindowLine, windowSections, needsFrameWarning, FRAME_TYPE_WARNING, browserOffline, OFFLINE_MESSAGE, captureView, restoreView, linePriceText, PRICE_PENDING_LABEL, seriesColorIds, sizeLimitText, isIntegralType, FLUSH_FIN_NOTE, isPrehungLine, isAx650Line, isPrlLine, rowAmountText, syncCustomerName, joinCustomerName, lineFeatures, marginProfile } from '../core.js';
import { mineTabs } from '../mine-tabs.js';
import { prehungEstimateRow } from './prehung-ui.js';
import { prehungSizeText, prehungSummary, migratePrehungEstimate } from '../prehung.js';
import { isMilgardDoorLine, doorColorLabel, PENDING_WINDOW_STYLES } from '../milgard.js';
import { droppedExtra } from '../held-configs.js';
import { doorInstallEditor, milgardLineEditor, ax650LineEditor } from './milgard-ui.js';
import { prlLineEditor } from './prl-ui.js';
import { WALL_STRUCTURAL, refreshWallMod, snapHalfFoot, wallModAmount, wallModRate, wallModText } from '../wall-mod.js';
import { prlDescription, PRL_QUOTE_LABEL } from '../prl.js';
import { ax650Description, ax650Model } from '../ax650.js';
import { markPresented, preparePresented, applyHubspotChoice, userId, refreshEstimates, sendEstimateEmail, canSeeAllEstimates, isAdmin, markLost, markWon, retryWonSync, reopenEstimate, recordAppointment, ensureRemote, flush, linkLeadEstimate } from '../cloud.js';
import { refresh as refreshLeads, leadsForEstimate, closeLeadForEstimate } from './leads.js';
import { applyLeadFill, customerHasText, filterPickerLeads, leadCity } from '../lead-fill.js';
import { MINE_FILTERS, canDeleteEstimate, inMineFolder, mineCounts, mineSearchMatch } from '../mine-rules.js';
import { lostConfirm, wonConfirm, deleteConfirm } from './lost.js';
import { canMarkWon, emptyWonDraft, paymentReady, wonSummary } from '../mark-won.js';
import { formatPhoenix } from '../../supabase/functions/_shared/assistant.js';
import { renderRep } from './sales.js';
import { contractPay, makeEstimatePdf } from '../pdf.js';
import { icon } from '../icons.js';
import { stepper, installEditor, upgradeEditor, customPriceFields } from './calculator.js';
import { drawingEl } from '../drawings.js';

const open = new Set(); // line ids being edited
const promoUi = { forId: null, draft: '', dirty: false, error: '' };
const pctUi = { forId: null, draft: '', dirty: false, error: '' };
const hubUi = { estimateId: null, matches: [], autoId: null, busy: false, intent: null, goPresent: false };
const sendUi = { busy: false, error: '', confirm: '' };
const lostUi = { forId: null, confirm: false, busy: false };
const wonUi = { forId: null, confirm: false, busy: false, draft: null };
const deleteUi = { forId: null, confirm: false, busy: false };
let deleteNotice = '';
window.addEventListener('nwd-delete-failed', (ev) => {
  deleteNotice = ev.detail?.message || "Couldn't delete this estimate. It is back in your list.";
});
const fdate = (t) => formatPhoenix(t, { year: 'numeric', month: 'long', day: 'numeric' });
function statusLabel(status) {
  if (status === 'signed') return 'Signed, deposit due';
  if (status === 'presented') return 'Shown';
  if (status === 'lost') return 'No';
  if (status === 'won') return 'Won';
  return 'Draft';
}
function openWon(e, total) {
  wonUi.forId = e.id;
  wonUi.confirm = true;
  wonUi.draft = emptyWonDraft(total);
}
async function confirmWon(e, rerender) {
  if (wonUi.busy) return;
  if (!paymentReady(wonUi.draft || {})) return;
  wonUi.busy = true;
  rerender();
  try {
    await markWon(e, wonUi.draft || {});
    closeLeadForEstimate(e);
    wonUi.confirm = false;
    wonUi.draft = null;
  } finally { wonUi.busy = false; rerender(); }
}
function canDelete(e, uid) {
  return canDeleteEstimate(e, { admin: isAdmin(), uid });
}
async function confirmLost(e, rerender) {
  if (lostUi.busy) return;
  lostUi.busy = true;
  rerender();
  try { await markLost(e); lostUi.confirm = false; }
  finally { lostUi.busy = false; rerender(); }
}

function lineDesc(l, form) {
  if (isPrehungLine(l)) return prehungSummary(data.prehung, l).title;
  if (isAx650Line(l)) {
    const d = ax650Description(data.ax650, l);
    return `Milgard AX650 ${d.style}, ${d.color} · ${d.glass}`;
  }
  if (isPrlLine(l)) {
    const d = prlDescription(data.prl, l);
    return [d.title, ...d.details, d.note].filter(Boolean).join(', ');
  }
  const custom = l.customDescription ? `${l.customDescription} — ` : '';
  const mull = Number(l.unitsPerLine) > 1 ? ` · ${l.unitsPerLine} units` : '';
  const color = isMilgardDoorLine(l) ? (doorColorLabel(l.series, l.color) || colorById(l.color)?.name || l.color) : (colorById(l.color)?.name || l.color);
  const head = l.shape === 'eyebrow' ? ' eyebrow' : '';
  const style = typeName(l.type, form === 'code' ? 'code' : undefined);
  return `${custom}${brandById(l.brand)?.name || l.brand} ${l.series} ${style}${head}, ${color}${mull}`;
}
function typeChip(t, on, onclick) {
  const code = typeName(t, 'code');
  const full = typeName(t);
  const hint = typeName(t, 'hint');
  const tip = code !== full ? full : '';
  return h('button', {
    type: 'button', class: 'chip' + (on ? ' on' : ''),
    title: tip || null,
    'aria-label': hint ? `${code}, ${hint}` : (tip ? `${code}, ${tip}` : null),
    onclick,
  }, code, hint ? h('small', { class: 'style-hint' }, hint) : null);
}
function optNames(l) { return lineOptionNames(l); }
function featureList(features) {
  if (!features?.length) return null;
  return h('ul', { class: 'feat-list' }, features.map((text) => h('li', {}, text)));
}
function lineFlags(l) {
  const flags = [];
  if ((l.addons || []).includes('flush_fin_trim')) flags.push(h('div', { class: 'note flush-fin-note', id: 'flush-fin-' + (l.id || 'line') }, FLUSH_FIN_NOTE));
  return flags;
}
export function compactWindowList(lines, { always = false, id = 'compact-windows', estimate = null } = {}) {
  const root = h('div', { class: 'sh-compact' + (always ? ' always' : ''), id });
  for (const section of windowSections(lines)) {
    root.append(h('div', { class: 'sh-brand' }, section.brandName));
    for (const l of section.lines) {
      const row = compactWindowLine(l, { estimate });
      root.append(h('div', { class: 'win-card' },
        drawingEl(l, 'win-drawing', { boxW: 132, boxH: 112 }),
        h('div', { class: 'win-copy' },
          h('div', { class: 'win-top' }, h('span', { class: 'win-title' }, row.title), h('b', { class: 'win-price' + (row.priceText ? ' pending-price' : '') }, row.priceText || fmt(row.price))),
          h('div', { class: 'win-sub' }, row.detail),
          featureList(row.features))));
    }
  }
  return root;
}
function paintSize(l) {
  const err = document.getElementById('size-err-edit-' + l.id);
  if (err) {
    err.textContent = l.sizeError || '';
    err.hidden = !l.sizeError;
  }
  const rowErr = document.getElementById('size-err-' + l.id);
  if (rowErr) {
    rowErr.textContent = l.sizeError || '';
    rowErr.hidden = !l.sizeError;
  }
  const price = document.getElementById('li-price-' + l.id);
  if (price) price.textContent = linePriceText(l);
}
function reprice(l) {
  if (isIntegralType(l) || isPrlLine(l)) l.unitsPerLine = 1;
  const p = priceWindow(l);
  if (p && !p.blocked && p.unit != null) {
    l.unitBase = p.unitBase; l.optionsEach = p.optionsEach; l.unit = p.unit; l.rate = p.rate; l.rateSet = settings.rateSet; l.estimated = p.estimated; l.pricingMode = p.mode; l.pricePending = !!p.pricePending;
    l.provisional = !!p.provisional; l.verifyIq = !!p.verifyIq; l.unavailable = false; l.quoteRequired = false;
    l.unpriced = false; l.sizeError = '';
  } else {
    l.unitBase = 0; l.optionsEach = 0; l.unit = 0; l.pricePending = false; l.provisional = false; l.verifyIq = false;
    l.unavailable = !!(p && p.unavailable);
    l.quoteRequired = !!(p && p.quoteRequired);
    l.unpriced = !!(p && p.blocked);
    const bits = [];
    if (p?.quoteRequired) bits.push(p.quoteMessage || PRL_QUOTE_LABEL);
    else if (p?.unavailable) bits.push('Not available');
    if (p?.errors?.length) bits.push(p.errors.join(' '));
    l.sizeError = bits.join(' ');
  }
  l.installUnit = installUnit(l.install, l);
}
const MILGARD_OPTION_TYPES = ['hslider', 'xox', 'vslider', 'picture', 'casement', 'awning', ...PENDING_WINDOW_STYLES];
function usesMilgardEditor(l) {
  return l.pricingMode === 'onelink' || (l.brand === 'milgard' && (isMilgardDoorLine(l) || MILGARD_OPTION_TYPES.includes(l.type)));
}
async function showCustomer(rerender) {
  const e = estimates.current();
  syncCustomerName(e.customer);
  if (!e.customer.name && !(e.lines || []).length) {
    toast('Add a name or a window first.');
    return;
  }
  if (!e.status || e.status === 'draft') {
    hubUi.goPresent = true;
    await presentEstimate(rerender);
    return;
  }
  location.hash = '#/estimate/present';
}

async function presentEstimate(rerender) {
  if (hubUi.busy) return;
  hubUi.busy = true;
  const current = estimates.current();
  try {
    const prep = await preparePresented(current);
    if (!prep.ok) return;
    if (!prep.ready) {
      hubUi.estimateId = current.id;
      hubUi.matches = prep.matches || [];
      hubUi.autoId = prep.autoId || null;
      return;
    }
    hubUi.estimateId = null;
    await markPresented(current);
    if (hubUi.goPresent && current.status === 'presented') {
      hubUi.goPresent = false;
      location.hash = '#/estimate/present';
    }
  } finally {
    hubUi.busy = false;
    rerender();
  }
}

async function confirmHubspot(e, choice, rerender) {
  if (hubUi.busy) return;
  hubUi.busy = true;
  const sending = hubUi.intent === 'send';
  try {
    applyHubspotChoice(e, choice);
    hubUi.estimateId = null;
    hubUi.matches = [];
    hubUi.intent = null;
    if (sending) await deliverEstimate(e, rerender);
    else {
      await markPresented(e);
      if (hubUi.goPresent && e.status === 'presented') {
        hubUi.goPresent = false;
        location.hash = '#/estimate/present';
      }
    }
  } finally {
    hubUi.busy = false;
    rerender();
  }
}

async function blobToBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  const size = 0x8000;
  for (let i = 0; i < bytes.length; i += size) bin += String.fromCharCode(...bytes.subarray(i, i + size));
  return btoa(bin);
}

async function deliverEstimate(e, rerender) {
  if (sendUi.busy) return;
  sendUi.busy = true;
  sendUi.error = '';
  rerender();
  try {
    const pdfBase64 = await blobToBase64(await makeEstimatePdf(e));
    const sent = await sendEstimateEmail(e, pdfBase64);
    if (!sent.ok) {
      sendUi.error = sent.error || 'Email failed. The estimate was not marked presented.';
      toast(sendUi.error);
      return;
    }
    const who = sent.data?.sent_to || e.customer?.email || '';
    if (e.status === 'signed') {
      estimates.save(e);
      toast(`Emailed ${who}.`);
      return;
    }
    const hub = await markPresented(e, { followUp: true, quiet: true });
    if (hub?.ok && hub.data?.task_error) toast(`Emailed ${who}. The follow-up task was not created.`);
    else if (hub?.ok) toast(`Emailed ${who} and marked presented.`);
    else toast(`Emailed ${who} and marked presented. HubSpot sync is not available yet.`);
  } catch (err) {
    console.error(err);
    sendUi.error = 'Email failed. The estimate was not marked presented.';
    toast(sendUi.error);
  } finally {
    sendUi.busy = false;
    rerender();
  }
}

function askToSend(e, rerender) {
  if (browserOffline()) {
    sendUi.error = OFFLINE_MESSAGE;
    toast(sendUi.error);
    rerender();
    return;
  }
  const email = String(e.customer?.email || '').trim();
  if (!email || !email.includes('@')) {
    sendUi.error = 'Enter the client email before sending.';
    toast(sendUi.error);
    rerender();
    return;
  }
  sendUi.error = '';
  sendUi.confirm = email;
  rerender();
}

async function confirmedSend(e, rerender) {
  if (hubUi.busy || sendUi.busy) return;
  sendUi.confirm = '';
  hubUi.busy = true;
  rerender();
  try {
    const prep = await preparePresented(e);
    if (!prep.ok) return;
    if (!prep.ready) {
      hubUi.intent = 'send';
      hubUi.estimateId = e.id;
      hubUi.matches = prep.matches || [];
      hubUi.autoId = prep.autoId || null;
      return;
    }
    await deliverEstimate(e, rerender);
  } finally {
    hubUi.busy = false;
    rerender();
  }
}

function hubspotPicker(e, rerender) {
  if (hubUi.estimateId !== e.id || !hubUi.matches.length) return null;
  return h('div', { class: 'modal', id: 'hubspot-match' },
    h('div', { class: 'modal-card hubspot-match' },
      h('h3', {}, 'HubSpot lead'),
      h('p', { class: 'muted' }, hubUi.intent === 'send'
        ? 'A similar contact is already in HubSpot. Confirm that lead before the estimate is emailed.'
        : 'A similar contact is already in HubSpot. Confirm that lead, or start a new one.'),
      ...hubUi.matches.map((m) => h('div', { class: 'match' + (m.id === hubUi.autoId ? ' best' : '') },
        h('b', {}, m.name || 'Unnamed contact'),
        h('span', { class: 'fine' }, m.confident ? ' Likely match' : ' Possible match'),
        h('div', {}, m.phone || 'No phone'),
        h('div', {}, m.email || 'No email'),
        m.deal
          ? h('div', { class: 'fine' }, `Open deal: ${m.deal.name || m.deal.id}${m.deal.amount ? ' · $' + m.deal.amount : ''}`)
          : h('div', { class: 'fine' }, 'No open deal yet. A new deal will be created.'),
        h('button', { type: 'button', class: 'btn primary', onclick: () => confirmHubspot(e, { match: m }, rerender) }, 'Use this lead'))),
      h('button', { type: 'button', class: 'btn', id: 'hubspot-new-lead', onclick: () => confirmHubspot(e, { createNew: true, matches: hubUi.matches }, rerender) }, 'New lead')));
}

const pickUi = { forId: '', open: false, query: '', confirmId: '', loading: false };

function leadPickList(e, rerender) {
  const leads = filterPickerLeads(leadsForEstimate(), pickUi.query);
  const box = h('div', { class: 'lead-pick', id: 'lead-pick' },
    h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Search leads'),
      h('input', {
        type: 'text', id: 'lead-pick-search', value: pickUi.query, placeholder: 'Name, phone or city', autocomplete: 'off',
        oninput: (ev) => { pickUi.query = ev.target.value; rerender(); },
      })));
  if (pickUi.loading) {
    box.append(h('p', { class: 'fine', id: 'lead-pick-loading' }, 'Loading leads…'));
    return box;
  }
  if (!leads.length) {
    box.append(h('p', { class: 'fine', id: 'lead-pick-empty' }, pickUi.query ? 'No leads match.' : 'No open leads.'));
    return box;
  }
  for (const lead of leads) {
    const city = leadCity(lead.address);
    box.append(h('button', {
      type: 'button',
      class: 'more-box',
      id: 'lead-pick-' + lead.id,
      onclick: () => chooseLead(e, lead, rerender),
    }, h('b', {}, lead.name || 'Customer'), h('span', {}, [lead.phone, city].filter(Boolean).join(' · ') || 'No phone yet')));
  }
  return box;
}

function chooseLead(e, lead, rerender) {
  const existing = estimates.list().find((item) => item.id !== e.id && (item.leadId === lead.id || (lead.estimate_id && item.remoteId === lead.estimate_id)));
  if (existing) {
    estimates.open(existing.id);
    pickUi.open = false;
    pickUi.confirmId = '';
    toast('Opened the estimate already linked to this lead.');
    location.hash = '#/estimate';
    rerender();
    return;
  }
  if (customerHasText(e) && pickUi.confirmId !== lead.id) {
    pickUi.confirmId = lead.id;
    rerender();
    return;
  }
  fillFromLead(e, lead, rerender);
}

async function fillFromLead(e, lead, rerender) {
  applyLeadFill(e, lead, { overwrite: true });
  if (lead.owner_id) e.ownerId = lead.owner_id;
  ensureRemote(e);
  estimates.save(e);
  pickUi.open = false;
  pickUi.confirmId = '';
  await flush();
  if (!lead.owner_id) {
    toast('Filled from the lead. Assign it before the stage can follow this estimate.');
  } else if (e.remoteId) {
    const linked = await linkLeadEstimate(lead.id, e.remoteId);
    toast(linked.ok ? 'Filled from the lead.' : (linked.error || 'Filled here. Linking it needs a connection.'));
  }
  rerender();
}

export function render(root) {
  sendUi.confirm = '';
  const view = captureView();
  const e = estimates.current();
  if (migratePrehungEstimate(data.prehung, e)) estimates.persist();
  e.extras ||= [];
  e.stuccoRepair ||= { on: false, qty: null };
  e.promoCode ??= '';
  e.percentDiscount ??= 0;
  if (promoUi.forId !== e.id) { promoUi.forId = e.id; promoUi.draft = e.promoCode; promoUi.dirty = false; promoUi.error = ''; }
  if (pctUi.forId !== e.id) { pctUi.forId = e.id; pctUi.draft = e.percentDiscount ? String(e.percentDiscount) : ''; pctUi.dirty = false; pctUi.error = ''; }
  const wrap = h('div', { class: 'page est' });
  const save = () => { estimates.persist(); };
  const rerender = () => render(root);
  if (!e.status || e.status === 'draft') {
    let changed = false;
    for (const l of e.lines) {
      const before = l.unit;
      reprice(l);
      if (l.unit !== before) changed = true;
    }
    if (changed) save();
  }

  syncCustomerName(e.customer);
  const signed = e.status === 'signed' || (e.contract?.signatures?.p1a && e.contract?.signatures?.p1b);
  if (lostUi.forId !== e.id) { lostUi.forId = e.id; lostUi.confirm = false; lostUi.busy = false; }
  if (wonUi.forId && wonUi.forId !== e.id) { wonUi.confirm = false; wonUi.draft = null; wonUi.busy = false; }
  const statusWord = statusLabel(e.status);
  const setPart = (key, value) => {
    e.customer[key] = value;
    e.customer.name = joinCustomerName(e.customer.first, e.customer.last);
    if (!e.hubspotContactId) delete e.hubspotChoice;
    save();
  };
  wrap.append(h('div', {}, h('h1', {}, 'Estimate'), h('div', { class: 'muted' }, `${e.number} · ${fdate(e.created)} · ${statusWord}`), signed ? h('div', { class: 'fine', id: 'agreement-signed' }, 'Agreement signed') : null, e.status === 'won' ? h('p', { class: 'fine won-summary', id: 'won-summary' }, wonSummary(e)) : null, e.status === 'won' && e.hubspotWonPending ? h('div', { class: 'row gap wrap', id: 'won-sync' }, h('p', { class: 'warn' }, 'Saved. HubSpot will sync.'), h('button', { type: 'button', class: 'btn sm', id: 'btn-won-retry', onclick: async () => { await retryWonSync(e); rerender(); } }, 'Retry HubSpot')) : null));
  if (pickUi.forId && pickUi.forId !== e.id) {
    pickUi.open = false;
    pickUi.query = '';
    pickUi.confirmId = '';
  }
  const confirmLead = pickUi.confirmId ? leadsForEstimate().find((row) => row.id === pickUi.confirmId) : null;
  wrap.append(h('div', { class: 'card', id: 'customer-names' },
    h('button', {
      type: 'button', class: 'btn xl', id: 'pick-from-leads',
      onclick: async () => {
        pickUi.forId = e.id;
        pickUi.open = !pickUi.open;
        pickUi.confirmId = '';
        if (!pickUi.open) { rerender(); return; }
        pickUi.loading = true;
        rerender();
        await refreshLeads();
        pickUi.loading = false;
        if (pickUi.forId === e.id) rerender();
      },
    }, pickUi.open ? 'Close' : 'Pick from my leads'),
    pickUi.open ? leadPickList(e, rerender) : null,
    confirmLead ? h('div', { class: 'card', id: 'lead-fill-confirm' },
      h('p', {}, 'Replace the customer info already on this estimate with ' + (confirmLead.name || 'this lead') + '?'),
      h('div', { class: 'row gap wrap' },
        h('button', { type: 'button', class: 'btn primary', id: 'lead-fill-replace', onclick: () => fillFromLead(e, confirmLead, rerender) }, 'Replace'),
        h('button', { type: 'button', class: 'btn', id: 'lead-fill-cancel', onclick: () => { pickUi.confirmId = ''; rerender(); } }, 'Cancel'))) : null,
    h('div', { class: 'cols2' },
      h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'First name'), h('input', { type: 'text', id: 'c-first', value: e.customer.first || '', autocomplete: 'off', oninput: (ev) => setPart('first', ev.target.value) })),
      h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Last name'), h('input', { type: 'text', id: 'c-last', value: e.customer.last || '', autocomplete: 'off', oninput: (ev) => setPart('last', ev.target.value) }))),
    h('button', { type: 'button', class: 'btn primary xl', id: 'btn-present', disabled: hubUi.busy ? true : null, onclick: () => showCustomer(rerender) }, hubUi.busy ? 'Saving…' : 'Show customer')));
  wrap.append(h('div', { class: 'row wrap gap' },
    h('button', { class: 'btn', onclick: () => { estimates.startNew(); rerender(); } }, icon('plus'), 'New'),
    h('button', { class: 'btn', onclick: () => { if (!e.lines.length && !e.customer.name && !(e.overlays || []).length) return toast('Nothing to duplicate yet'); save(); estimates.duplicate(e.id); toast('Duplicated'); rerender(); } }, 'Duplicate'),
    canMarkWon(e) ? h('button', { type: 'button', class: 'btn primary', id: 'btn-deposit', disabled: wonUi.busy ? true : null, onclick: () => { openWon(e, totals(e).total); rerender(); } }, 'Mark as won') : null,
    (e.status === 'presented' || e.status === 'signed') ? h('button', { type: 'button', class: 'btn danger', id: 'btn-lost', disabled: lostUi.busy ? true : null, onclick: () => { lostUi.confirm = true; rerender(); } }, 'No') : null,
    (e.status === 'won' || e.status === 'lost') && isAdmin() ? h('button', { type: 'button', class: 'btn', id: 'btn-reopen', onclick: () => reopenEstimate(e) }, 'Reopen') : null,
    canDelete(e, userId()) ? h('button', { type: 'button', class: 'btn danger', id: 'btn-delete', onclick: () => { deleteNotice = ''; deleteUi.forId = e.id; deleteUi.confirm = true; rerender(); } }, 'Delete') : null,
    h('a', { class: 'btn', id: 'btn-contract', href: '#/estimate/contract' }, 'Agreement'),
    h('a', { class: 'btn', id: 'btn-print', href: '#/estimate/print' }, 'PDF')));
  if (deleteNotice) wrap.append(h('p', { class: 'warn', id: 'delete-error' }, deleteNotice));
  const picker = hubspotPicker(e, rerender);
  if (picker) wrap.append(picker);

  // customer
  const cf = (key, label, type = 'text', ph = '') => h('label', { class: 'field' }, h('span', { class: 'lbl' }, label), h('input', { type, id: 'c-' + key, value: e.customer[key], placeholder: ph, autocomplete: 'off', oninput: (ev) => { e.customer[key] = ev.target.value; if (!e.hubspotContactId) delete e.hubspotChoice; save(); } }));
  wrap.append(h('div', { class: 'card' }, h('h3', {}, 'Customer'), h('div', { class: 'cols2' }, cf('phone', 'Phone', 'tel'), cf('email', 'Email', 'email'), cf('address', 'Job address')),
    e.status === 'signed' || e.status === 'lost' ? null : h('div', { class: 'row gap wrap' },
      h('button', { type: 'button', class: 'btn sm', id: 'btn-appointment', onclick: () => recordAppointment(e) }, 'Appointment set'))));

  // lines
  const doorLines = e.lines.filter((l) => isPrehungLine(l) || isPrlLine(l) || isAx650Line(l)).length;
  const lines = h('div', { class: 'card' }, h('h3', {}, doorLines && doorLines === e.lines.length ? 'Doors' : doorLines ? 'Windows & doors' : 'Windows'));
  if (e.lines.some((l) => l.pricePending)) lines.append(h('p', { class: 'warn', id: 'price-pending-banner' }, 'One or more windows say Price pending. That is a placeholder, not a OneLink price, and it is left out of the total until a real rate is entered.'));
  if (e.lines.some((l) => l.unpriced && l.brand === 'andersen')) lines.append(h('p', { class: 'warn', id: 'size-block-banner' }, 'One or more Andersen sizes are outside the iQ limits and are not priced. Change the size before presenting this estimate.'));
  if (e.lines.some((l) => isPrlLine(l) && (l.unpriced || l.quoteRequired))) lines.append(h('p', { class: 'warn', id: 'prl-block-banner' }, 'One or more PRL doors are outside the quoted range or need a PRL quote. They are not priced.'));
  if (!e.lines.length) lines.append(h('p', { class: 'muted' }, 'No windows yet. ', h('a', { href: '#/calculator' }, 'Add one from the calculator →')));
  e.lines.forEach((l, idx) => {
    if (isPrehungLine(l)) {
      lines.append(prehungEstimateRow(l, idx, e, { save, rerender, open }));
      return;
    }
    const isOpen = open.has(l.id);
    const row = h('div', { class: 'lineitem' },
      h('div', { class: 'li-main' },
        drawingEl(l, 'line-drawing', { boxW: 168, boxH: 142 }),
        h('div', { class: 'li-text' }, h('b', {}, l.label), h('div', { class: 'muted' }, `${lineDesc(l, 'code')} · ${l.w}" × ${l.h}"`), optNames(l).length ? h('div', { class: 'fine' }, optNames(l).join(' · ')) : null,
          h('div', { class: 'fine', id: 'li-install-' + l.id }, `Install: ${installLabel(l.install, l)}`),
          needsFrameWarning(l) ? h('div', { class: 'warn frame-warn', id: 'frame-warn-' + l.id }, FRAME_TYPE_WARNING) : null,
          l.sizeError ? h('div', { class: 'warn size-err', id: 'size-err-' + l.id }, l.sizeError) : null,
          addonNames(l.install, l).length ? h('div', { class: 'fine' }, `Add-ons: ${addonNames(l.install, l).join(', ')}`) : null,
          ...lineFlags(l)),
        h('div', { class: 'li-price' },
          h('b', { id: 'li-price-' + l.id, class: (l.pricePending || l.unpriced || l.unavailable || l.quoteRequired) ? 'pending-price' : '' }, linePriceText(l)),
          l.verifyIq ? h('div', { class: 'verify-iq', id: 'verify-iq-' + l.id }, 'Verify this size in iQ') : null)),
      h('div', { class: 'row gap wrap' }, h('button', { class: 'btn sm', onclick: () => { isOpen ? open.delete(l.id) : open.add(l.id); rerender(); } }, isOpen ? 'Done' : 'Edit'),
        h('button', { class: 'btn sm', onclick: () => { const c = JSON.parse(JSON.stringify(l)); c.id = uid(); e.lines.splice(idx + 1, 0, c); save(); rerender(); } }, 'Copy'),
        h('button', { class: 'btn sm danger', onclick: () => { e.lines.splice(idx, 1); save(); rerender(); } }, 'Remove')));
      if (isOpen) {
      const upd = (full) => { reprice(l); save(); full ? rerender() : refreshTotals(); };
      const seriesDef = brandById(l.brand)?.series?.find((s) => s.id === l.series);
      row.append(h('div', { class: 'edit' },
        seriesDef && !isPrlLine(l) && h('b', {}, 'Window type'),
        seriesDef && !isPrlLine(l) && h('div', { class: 'chips' }, [...seriesDef.types, 'custom_supplier'].map((t) => typeChip(t, t === l.type, () => {
          l.type = t;
          const nextColors = seriesColorIds(l.brand, l.series, t);
          if (nextColors.length && !nextColors.includes(l.color)) l.color = nextColors[0];
          if (isIntegralType(l)) l.unitsPerLine = 1;
          upd(true);
        }))),
        h('div', { class: 'room-size' },
          h('label', { class: 'field room-label' }, h('span', { class: 'lbl' }, 'Room / label'), h('input', {
            type: 'text', id: 'room-' + l.id, value: l.label || '', autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off', spellcheck: 'false',
            oninput: (ev) => {
              l.label = ev.target.value;
              const title = row.querySelector('.li-text b');
              if (title) title.textContent = ev.target.value;
              save();
            },
          })),
          h('div', { class: 'grid3' }, stepper(isAx650Line(l) && ax650Model(data.ax650, l.type)?.width?.daylight ? 'Opening (daylight) width' : (isMilgardDoorLine(l) || isAx650Line(l) ? 'Net frame width' : 'Width'), l.w, (v) => { l.w = isAx650Line(l) ? v : (parseFloat(v) || 0); reprice(l); save(); refreshTotals(); paintSize(l); }, { unit: 'in', inches: isAx650Line(l) }), stepper(isMilgardDoorLine(l) || isAx650Line(l) ? 'Net frame height' : 'Height', l.h, (v) => { l.h = isAx650Line(l) ? v : (parseFloat(v) || 0); reprice(l); save(); refreshTotals(); paintSize(l); }, { unit: 'in', inches: isAx650Line(l) }), stepper('Qty', l.qty, (v) => { l.qty = parseInt(v) || 1; reprice(l); save(); refreshTotals(); syncStuccoQty(); }, { min: 1 }))),
        sizeLimitText(l) ? h('p', { class: 'fine' }, sizeLimitText(l)) : null,
        h('p', { class: 'warn size-err', id: 'size-err-edit-' + l.id, hidden: l.sizeError ? null : true }, l.sizeError || ''),
        isPrlLine(l)
          ? null
          : isIntegralType(l)
          ? h('p', { class: 'fine' }, 'This twin is priced as one combined unit at the overall size. Use quantity for a second twin.')
          : stepper('Units in this line', l.unitsPerLine || 1, (v) => { l.unitsPerLine = parseInt(v, 10) || 1; reprice(l); save(); refreshTotals(); }, { min: 1 }),
        customPriceFields(l, () => { reprice(l); save(); refreshTotals(); }, 'li-' + l.id),
        seriesDef && !isMilgardDoorLine(l) && !isPrlLine(l) && h('b', {}, 'Frame color'),
        seriesDef && !isMilgardDoorLine(l) && !isPrlLine(l) && h('div', { class: 'swatches' }, seriesColorIds(l.brand, l.series, l.type).map((c) => { const cd = colorById(c); return h('button', { type: 'button', class: 'swatch' + (c === l.color ? ' on' : ''), onclick: () => { l.color = c; upd(true); } }, h('i', { style: cd ? `background:${cd.swatch}` : '' }), h('span', {}, cd?.name || c)); })),
        isPrlLine(l)
          ? prlLineEditor(l, () => { reprice(l); save(); rerender(); }, 'opt-' + l.id + '-')
          : isAx650Line(l)
          ? ax650LineEditor(l, () => { reprice(l); save(); rerender(); }, 'opt-' + l.id + '-')
          : usesMilgardEditor(l)
          ? milgardLineEditor(l, () => { reprice(l); save(); rerender(); }, 'opt-' + l.id + '-')
          : upgradeEditor(l, () => { reprice(l); save(); rerender(); }, 'opt-' + l.id + '-'),
        h('b', {}, 'Installation'),
        isPrlLine(l)
          ? h('div', { class: 'labor-boxes' }, h('div', { class: 'labor-box on', id: 'prl-install-' + l.id }, 'Installation'))
          : isAx650Line(l)
          ? h('div', { class: 'labor-boxes' }, h('div', { class: 'labor-box on', id: 'ax-install-' + l.id }, 'Installation'))
          : isMilgardDoorLine(l)
          ? doorInstallEditor(l, (full) => { reprice(l); save(); full ? rerender() : refreshTotals(); }, 'li-' + l.id + '-')
          : installEditor(l.install, (full) => { reprice(l); save(); full ? rerender() : refreshTotals(); }, 'li-' + l.id, l),
        h('button', { class: 'btn primary', onclick: () => { reprice(l); save(); open.delete(l.id); rerender(); } }, 'Save line')));
    }
    lines.append(row);
  });
  lines.append(h('div', { class: 'row gap wrap' },
    h('a', { class: 'btn', href: '#/calculator' }, '+ Add window'),
    h('a', { class: 'btn', href: '#/doors' }, '+ Add prehung door')));
  wrap.append(lines);

  const stDef = data.install.stuccoRepair || { name: 'Stucco repair', price: 650 };
  const stNow = stuccoState(e);
  function syncStuccoQty() {
    if (!e.stuccoRepair.on || e.stuccoRepair.qty != null) return;
    const input = document.getElementById('stucco-qty');
    const next = windowCount(e);
    if (input && document.activeElement !== input) input.value = String(next);
  }
  const stuccoCard = h('div', { class: 'card', id: 'stucco-card' },
    h('h3', {}, stDef.name),
    h('label', { class: 'check' },
      h('input', { type: 'checkbox', id: 'stucco-on', checked: e.stuccoRepair.on ? 'checked' : null, onchange: (ev) => { e.stuccoRepair.on = ev.target.checked; save(); rerender(); } }),
      h('span', {}, `Include ${stDef.name}`)),
    e.stuccoRepair.on && stepper('Quantity', stNow.qty, (v) => {
      e.stuccoRepair.qty = v === '' ? 0 : (parseInt(v, 10) || 0);
      save();
      refreshTotals();
    }, { min: 0, step: 1, id: 'stucco-qty' }),
    h('p', { class: 'fine' }, e.stuccoRepair.on && e.stuccoRepair.qty == null
      ? 'Quantity starts at the window count and follows it until you change it. Promo codes do not apply.'
      : 'Optional. Promo codes do not apply to stucco repair.'));
  wrap.append(stuccoCard);
  const wallEdit = wallModEditor(e, save, rerender, refreshTotals);
  if (wallEdit) wrap.append(wallEdit);

  // job extras
  const ex = h('div', { class: 'card' }, h('h3', {}, 'Additional items'));
  e.extras.forEach((x, i) => {
    if (droppedExtra(x)) return;
    ex.append(h('div', { class: 'row gap nowrap extra' },
      h('input', { type: 'text', value: x.label, 'aria-label': 'Item', oninput: (ev) => { x.label = ev.target.value; save(); } }),
      h('input', { type: 'text', inputmode: 'decimal', class: 'amt', value: x.amount, 'aria-label': 'Amount', oninput: (ev) => { x.amount = ev.target.value.replace(/[^0-9.-]/g, ''); save(); refreshTotals(); } }),
      h('button', { class: 'btn sm danger', 'aria-label': 'Remove item', onclick: () => { e.extras.splice(i, 1); save(); rerender(); } }, icon('x'))));
  });
  ex.append(h('div', { class: 'chips' }, (data.install.jobExtras || []).filter((x) => Number(x.amount) > 0).map((x) => h('button', { class: 'chip', onclick: () => { e.extras.push({ id: uid(), label: x.name, amount: x.amount }); save(); rerender(); } }, '+ ' + x.name)), h('button', { class: 'chip', id: 'btn-custom-extra', onclick: () => { e.extras.push({ id: uid(), label: 'Custom item', amount: 0 }); save(); rerender(); } }, '+ Custom')));
  wrap.append(ex);

  function applyPromo() {
    const raw = (promoUi.dirty ? promoUi.draft : (document.getElementById('promo-code')?.value || '')).trim();
    if (!raw) { e.promoCode = ''; promoUi.draft = ''; promoUi.dirty = false; promoUi.error = ''; save(); rerender(); return; }
    const promo = findPromo(raw);
    if (!promo) { promoUi.draft = raw; promoUi.dirty = true; promoUi.error = 'That code is not valid.'; rerender(); document.getElementById('promo-code')?.focus(); return; }
    e.promoCode = promo.code; promoUi.draft = promo.code; promoUi.dirty = false; promoUi.error = ''; save(); rerender();
  }
  function removePromo() { e.promoCode = ''; promoUi.draft = ''; promoUi.dirty = false; promoUi.error = ''; save(); rerender(); }
  const applied = findPromo(e.promoCode);
  const floorOn = marginProfile().enforced;
  const promoNote = totals(e).promo?.note;
  const promoError = promoUi.error || (e.promoCode && !applied ? 'That code is not valid.' : '');
  wrap.append(h('div', { class: 'card' }, h('h3', {}, 'Promo code'),
    h('div', { class: 'promo-row' },
      h('input', { type: 'text', id: 'promo-code', value: promoUi.dirty ? promoUi.draft : e.promoCode, placeholder: 'Enter code', autocomplete: 'off', autocapitalize: 'characters', autocorrect: 'off', spellcheck: 'false',
        oninput: (ev) => { promoUi.draft = ev.target.value; promoUi.dirty = true; promoUi.error = ''; const n = document.getElementById('promo-error'); if (n) n.remove(); },
        onkeydown: (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); applyPromo(); } } }),
      h('button', { type: 'button', class: 'btn', id: 'promo-apply', onclick: applyPromo }, 'Apply')),
    promoError && h('p', { class: 'warn', id: 'promo-error' }, promoError),
    applied && h('div', { class: 'row between wrap gap', id: 'promo-applied' }, h('span', {}, `${applied.code} · ${applied.label}`), h('button', { type: 'button', class: 'btn sm', id: 'promo-remove', onclick: removePromo }, 'Remove')),
    applied && promoNote && h('p', { class: 'fine', id: 'promo-note' }, promoNote),
    h('p', { class: 'fine' }, floorOn
      ? 'Applies to the window price, including glass. It stops at the lowest price for this quote. It does not apply to installation, add-ons, stucco repair, shipping, or a custom unit entered at the supplier price.'
      : 'Applies to the window price, including glass. Does not apply to installation, add-ons, stucco repair, shipping, or a custom unit entered at the supplier price. The additional discount below is applied after this code. Sales tax is 9.1% of the materials after both.')));

  function showPercentError(message) {
    pctUi.error = message;
    let node = document.getElementById('percent-discount-error');
    if (!message) { node?.remove(); return; }
    if (!node) {
      node = h('p', { class: 'warn', id: 'percent-discount-error' }, message);
      document.getElementById('percent-discount')?.closest('.card')?.append(node);
    } else node.textContent = message;
  }
  wrap.append(h('div', { class: 'card', id: 'percent-discount-card' },
    h('h3', {}, 'Additional discount'),
    h('label', { class: 'field' }, h('span', { class: 'lbl' }, floorOn ? 'Percent off materials' : 'Percent off materials (0–10%)'),
      h('input', { type: 'text', inputmode: 'decimal', id: 'percent-discount', placeholder: '0', autocomplete: 'off',
        value: pctUi.dirty ? pctUi.draft : (e.percentDiscount ? String(e.percentDiscount) : ''),
        oninput: (ev) => {
          pctUi.draft = ev.target.value;
          pctUi.dirty = true;
          const parsed = parsePercentDiscount(ev.target.value);
          if (!parsed.ok) { showPercentError(parsed.error); e.percentDiscount = 0; save(); refreshTotals(); return; }
          showPercentError('');
          if (parsed.clamped) { ev.target.value = '0'; pctUi.draft = '0'; }
          e.percentDiscount = parsed.value;
          save();
          refreshTotals();
        } })),
    pctUi.error && h('p', { class: 'warn', id: 'percent-discount-error' }, pctUi.error),
    h('p', { class: 'fine' }, floorOn
      ? 'Taken off windows and doors after the promo code. It stops at the lowest price for this quote. Labor and the $150 shipping charge are not discounted.'
      : 'Taken off windows and doors after the promo code. 0–10% only. Amounts over 10% are not applied. Labor and the $150 shipping charge are not discounted.')));

  // totals
  const tot = h('div', { class: 'card totals', id: 'totals' });
  function refreshTotals() {
    const t = totals(e);
    const idFor = { windows: 't-win', discount: 't-discount', percentDiscount: 't-pdisc', install: 't-inst', shipping: 't-ship', extras: 't-extras', tax: 't-tax' };
    const pay = contractPay(t.total, payPct());
    const materialLabel = e.lines.some(isPrehungLine) ? 'Windows & doors' : 'Windows';
    tot.replaceChildren(...summaryLines(t).flatMap((row) => [h('div', { class: 'line' + (row.discount ? ' discount' : '') }, h('span', { id: row.id === 'discount' ? 't-discount-lbl' : null }, row.id === 'windows' ? `${materialLabel} (${t.count})` : row.label), h('b', { id: idFor[row.id] }, rowAmountText(row))), row.note ? h('p', { class: row.noteId ? 'note' : 'fine', id: row.noteId || 'install-tbd-note' }, row.note) : null].filter(Boolean)),
      h('div', { class: 'line big2' }, h('span', {}, 'Total'), h('b', { id: 't-total' }, fmt(t.total))),
      h('div', { class: 'line' }, h('span', {}, `Deposit (${payPct()}%)`), h('b', { id: 't-deposit' }, fmt(pay.deposit))),
      h('div', { class: 'line' }, h('span', {}, `Final (${100 - payPct()}%)`), h('b', { id: 't-final' }, fmt(pay.balance))));
  }
  const payPct = () => Number(data.agreement?.depositPct) || 60;
  refreshTotals();
  wrap.append(tot);
  wrap.append(overlayCard(e, save, rerender));
  wrap.append(h('div', { class: 'card' }, h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Notes (shown on estimate)'), h('textarea', { rows: 3, id: 'e-notes', oninput: (ev) => { e.notes = ev.target.value; save(); } }, e.notes)),
    h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Estimate valid for (days)'), h('input', { type: 'text', inputmode: 'numeric', value: e.validDays, oninput: (ev) => { e.validDays = parseInt(ev.target.value) || 30; save(); } }))));
  if (lostUi.confirm && (e.status === 'presented' || e.status === 'signed')) {
    wrap.append(lostConfirm({
      customer: e.customer?.name,
      total: totals(e).total,
      busy: lostUi.busy,
      onCancel: () => { lostUi.confirm = false; rerender(); },
      onConfirm: () => confirmLost(e, rerender),
    }));
  }
  if (wonUi.confirm && canMarkWon(e)) {
    wrap.append(wonConfirm({
      customer: e.customer?.name,
      total: totals(e).total,
      draft: wonUi.draft,
      busy: wonUi.busy,
      onDraft: (next) => { wonUi.draft = next; rerender(); },
      onCancel: () => { wonUi.confirm = false; wonUi.draft = null; rerender(); },
      onConfirm: () => confirmWon(e, rerender),
    }));
  }
  if (deleteUi.confirm && deleteUi.forId === e.id) {
    wrap.append(deleteConfirm({
      customer: e.customer?.name,
      busy: deleteUi.busy,
      onCancel: () => { deleteUi.confirm = false; rerender(); },
      onConfirm: () => { deleteUi.confirm = false; estimates.remove(e.id); estimates.startNew(); location.hash = '#/saved'; },
    }));
  }
  root.replaceChildren(wrap);
  restoreView(view);
}

function overlayCard(e, save, rerender) {
  const shots = e.overlays || [];
  const card = h('div', { class: 'card', id: 'overlay-card' },
    h('div', { class: 'row between wrap gap' },
      h('h3', {}, 'Window overlays'),
      h('a', { class: 'btn sm', id: 'btn-add-overlay', href: '#/preview' }, 'Add window photo')));
  if (!shots.length) card.append(h('p', { class: 'fine' }, 'A before-and-after photo from Window overlay is saved here and included on the print view and the emailed PDF.'));
  shots.forEach((shot, i) => card.append(h('div', { class: 'ov-shot' },
    h('img', { src: shot.image, alt: shot.caption || 'Window overlay' }),
    h('div', { class: 'row between wrap gap' },
      h('span', {}, shot.caption || 'Window overlay'),
      h('button', { type: 'button', class: 'btn sm danger', onclick: () => { e.overlays.splice(i, 1); save(); rerender(); } }, 'Remove')),
    shot.note ? h('p', { class: 'fine' }, shot.note) : null)));
  return card;
}
function overlaySheet(e) {
  const shots = e.overlays || [];
  if (!shots.length) return null;
  return h('div', { id: 'sh-overlays' },
    h('h3', {}, 'Window overlay'),
    ...shots.map((shot) => h('figure', { class: 'sh-overlay' },
      h('img', { src: shot.image, alt: shot.caption || 'Window overlay' }),
      h('figcaption', {}, shot.caption || 'Window overlay'),
      shot.note ? h('div', { class: 'fine' }, shot.note) : null)));
}
function licenseLines(c) {
  return String(c?.license || '').split('\n').map((s) => s.trim()).filter(Boolean);
}
export function wallModView(rows) {
  const list = (rows || []).filter((row) => Number(row.amount) > 0);
  if (!list.length) return null;
  return h('div', { id: 'wall-mod-lines' }, h('h3', {}, 'Wall modification'), ...list.map((row) => h('div', { class: 'card', id: 'wall-line-' + row.id },
    h('div', { class: 'win-top' }, h('b', { class: 'win-title' }, row.title), h('b', { class: 'win-price' }, fmt(row.amount))),
    h('p', { class: 'win-sub', id: 'wall-desc-' + row.id }, row.description))));
}

function wallModEditor(e, save, rerender, refreshTotals) {
  e.wallMods ||= [];
  if (!e.wallMods.length) return null;
  const rate = wallModRate(data.install);
  const card = h('div', { class: 'card', id: 'wall-mod-edit' }, h('h3', {}, 'Wall modification'));
  e.wallMods.forEach((row, i) => {
    const structural = row.kind === WALL_STRUCTURAL;
    card.append(h('div', { class: 'card', id: 'wall-edit-' + row.id },
      h('div', { class: 'row between gap wrap' },
        h('b', {}, row.title),
        h('button', { type: 'button', class: 'btn sm danger', id: 'wall-remove-' + row.id, onclick: () => { e.wallMods.splice(i, 1); save(); rerender(); } }, 'Remove')),
      structural
        ? h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Linear feet'), h('input', {
          type: 'text', inputmode: 'decimal', id: 'wall-feet-' + row.id, value: row.feet ?? '', autocomplete: 'off',
          oninput: (ev) => { row.feet = ev.target.value.replace(/[^0-9.]/g, ''); save(); },
          onblur: (ev) => {
            row.feet = snapHalfFoot(ev.target.value);
            refreshWallMod(row, rate);
            save();
            rerender();
          },
        }))
        : h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Price'), h('input', {
          type: 'text', inputmode: 'decimal', id: 'wall-price-' + row.id, value: row.amount ?? '', autocomplete: 'off',
          oninput: (ev) => {
            row.amount = wallModAmount('nonstructural', 0, ev.target.value.replace(/[^0-9.]/g, ''), rate);
            const copy = wallModText('nonstructural', 0);
            row.title = copy.title;
            save();
            refreshTotals();
          },
        })),
      h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Description'), h('textarea', {
        id: 'wall-note-' + row.id, rows: '6',
        oninput: (ev) => { row.description = ev.target.value; save(); },
      }, row.description)),
      h('p', { class: 'fine' }, fmt(row.amount))));
  });
  return card;
}

function estimateSheet(e) {
  const t = totals(e); const c = settings.company;
  const valid = new Date(e.created + (e.validDays || 30) * 86400000);
  const sheet = h('div', { class: 'sheet' },
    h('div', { class: 'sh-head' }, h('img', { src: 'assets/noble-logo-trim.png', alt: 'Noble Windows & Doors LLC', class: 'sh-logo' }),
      h('div', { class: 'sh-co' }, h('b', {}, c.name), h('div', {}, c.address), h('div', {}, c.phone), c.email && h('div', {}, c.email), c.website && h('div', {}, c.website), c.hours && h('div', {}, c.hours), ...licenseLines(c).map((line) => h('div', {}, line)))),
    h('h1', { class: 'sh-title' }, 'ESTIMATE'),
    h('div', { class: 'sh-meta' }, h('div', {}, h('b', {}, 'Prepared for'), h('div', {}, e.customer.name || '—'), h('div', {}, e.customer.address), h('div', {}, e.customer.phone), h('div', {}, e.customer.email)),
      h('div', { class: 'r' }, h('div', {}, h('b', {}, 'Estimate #: '), e.number), h('div', {}, h('b', {}, 'Date: '), fdate(e.created)), h('div', {}, h('b', {}, 'Valid through: '), fdate(valid)))));
  const tw = h('table', { class: 'sh-table sh-wide' }, h('thead', {}, h('tr', {}, ['Location', 'Window', 'Size (W × H)', 'Qty', 'Each', 'Total'].map((x, i) => h('th', { class: i > 2 ? 'r' : '' }, x)))));
  const tb = h('tbody'); e.lines.forEach((l) => {
    const door = isPrehungLine(l);
    const detail = door ? prehungSummary(data.prehung, l).detail : '';
    tb.append(h('tr', {}, h('td', {}, h('b', {}, l.label)), h('td', {}, drawingEl(l, 'sheet-drawing', { boxW: 150, boxH: 128 }), lineDesc(l), door && detail ? h('div', { class: 'fine' }, detail) : null, !door && optNames(l).length ? h('div', { class: 'fine' }, optNames(l).join(', ')) : null, lineIncludesStuccoRepair(e, l) ? h('div', { class: 'fine', id: 'stucco-note-' + (l.id || 'line') }, 'Includes stucco repair') : null, featureList(lineFeatures(l)), l.pricePending ? h('div', { class: 'fine' }, PRICE_PENDING_LABEL + ' — not a OneLink price') : null, l.sizeError ? h('div', { class: 'warn' }, l.sizeError) : null, ...lineFlags(l)), h('td', {}, door ? prehungSizeText(data.prehung, l) : (isAx650Line(l) ? ax650Description(data.ax650, l).size : `${l.w}" × ${l.h}"`)), h('td', { class: 'r' }, l.qty), h('td', { class: 'r' }, l.quoteRequired ? PRL_QUOTE_LABEL : (l.unavailable ? 'Not available' : (l.pricePending ? PRICE_PENDING_LABEL : (l.unpriced ? 'Not priced' : fmt(l.unit))))), h('td', { class: 'r' }, linePriceText(l))));
  });
  tb.append(h('tr', { class: 'sub' }, h('td', { colspan: 5, class: 'r' }, 'Windows subtotal'), h('td', { class: 'r' }, fmt(t.windows))));
  if (t.promo?.windowAmount) tb.append(h('tr', { class: 'sub discount', id: 'sh-discount' }, h('td', { colspan: 5, class: 'r' }, t.discountLabel), h('td', { class: 'r' }, fmt(-t.promo.windowAmount))));
  if (t.percentDiscountAmount) tb.append(h('tr', { class: 'sub discount', id: 'sh-percent-discount-row' }, h('td', { colspan: 5, class: 'r' }, t.percentDiscountLabel), h('td', { class: 'r' }, fmt(-t.percentDiscountAmount))));
  tw.append(tb);
  const compact = compactWindowList(e.lines, { id: 'sh-compact', estimate: e });
  const foot = h('div', { class: 'win-foot' });
  const footLine = (label, amount, extra = {}) => h('div', { class: 'win-top' + (extra.discount ? ' discount' : ''), id: extra.id || null }, h('span', {}, label), h('b', {}, fmt(amount)));
  foot.append(footLine('Windows subtotal', t.windows, { id: 'sh-compact-windows' }));
  if (t.promo?.windowAmount) foot.append(footLine(t.discountLabel, -t.promo.windowAmount, { discount: true, id: 'sh-compact-discount' }));
  if (t.percentDiscountAmount) foot.append(footLine(t.percentDiscountLabel, -t.percentDiscountAmount, { discount: true, id: 'sh-compact-percent' }));
  compact.append(foot);
  sheet.append(h('h3', {}, e.lines.some(isPrehungLine) ? 'Windows & doors' : 'Windows (materials, including glass)'), tw, compact);
  const wallView = wallModView(e.wallMods);
  if (wallView) sheet.append(wallView);
  if (e.lines.some((l) => l.pricePending)) sheet.append(h('p', { class: 'warn', id: 'sh-price-pending' }, 'Price pending is a placeholder. It is not a OneLink price and it is not included in the total.'));
  if (e.extras.length) {
    const tx = h('table', { class: 'sh-table' }); e.extras.forEach((x) => { if (droppedExtra(x) || !(Number(x.amount) > 0)) return; tx.append(h('tr', {}, h('td', {}, x.label), h('td', { class: 'r' }, fmt(Number(x.amount) || 0)))); });
    tx.append(h('tr', { class: 'sub' }, h('td', { class: 'r' }, 'Additional items subtotal'), h('td', { class: 'r' }, fmt(t.extras))));
    sheet.append(h('h3', {}, 'Additional items'), tx);
  }
  const shId = { install: 'sh-labor', shipping: 'sh-shipping', extras: 'sh-extras', tax: 'sh-tax' };
  const pct = Number(data.agreement?.depositPct) || 60;
  const pay = contractPay(t.total, pct);
  sheet.append(h('div', { class: 'sh-totals' },
    ...summaryLines(t, { includeMaterials: false }).flatMap((row) => [h('div', { class: 'line' + (row.discount ? ' discount' : ''), id: shId[row.id] }, h('span', {}, row.label), h('b', {}, rowAmountText(row))), row.note ? h('p', { class: row.noteId ? 'note' : 'fine', id: row.noteId || 'sh-labor-note' }, row.note) : null].filter(Boolean)),
    h('div', { class: 'line big2' }, h('span', {}, 'TOTAL'), h('b', { id: 'sh-total' }, fmt(t.total))),
    h('div', { class: 'line' }, h('span', {}, `Deposit (${pct}%)`), h('b', { id: 'sh-deposit' }, fmt(pay.deposit))),
    h('div', { class: 'line' }, h('span', {}, `Final (${100 - pct}%)`), h('b', { id: 'sh-final' }, fmt(pay.balance)))));
  if (e.notes) sheet.append(h('h3', {}, 'Notes'), h('p', { class: 'pre' }, e.notes));
  const shots = overlaySheet(e);
  if (shots) sheet.append(shots);
  sheet.append(h('h3', {}, 'Terms'), h('p', { class: 'pre fine' }, settings.terms),
    h('div', { class: 'sig' }, h('div', {}, 'Accepted by (signature) ______________________________'), h('div', {}, 'Date ______________')));
  return sheet;
}
export function renderPrint(root) {
  const e = estimates.current();
  root.replaceChildren(h('div', { class: 'page printpage' },
    h('div', { class: 'noprint row gap wrap safe-top' }, h('a', { class: 'btn', href: '#/estimate' }, icon('arrow'), 'Back to estimate'), h('button', { class: 'btn primary', id: 'btn-do-print', onclick: () => window.print() }, 'Print / Save as PDF'), h('span', { class: 'muted' }, 'On iPad: tap Print, then pinch-out on the preview (or Share → Save to Files) to save a PDF.')), estimateSheet(e)));
}
export function renderPresent(root) {
  const e = estimates.current();
  const rerender = () => renderPresent(root);
  const page = h('div', { class: 'page present-page' },
    h('div', { class: 'noprint present-top safe-top' }, h('a', { class: 'btn sm', id: 'btn-present-back', href: '#/estimate' }, icon('arrow'), 'Estimate')),
    sendUi.error ? h('p', { class: 'warn', id: 'send-error' }, sendUi.error) : null,
    estimateSheet(e),
    h('div', { class: 'present-bar noprint' },
      h('a', { class: 'btn', id: 'btn-accept', href: '#/estimate/contract' }, 'Accept'),
      h('button', { type: 'button', class: 'btn primary', id: 'btn-save-send', disabled: sendUi.busy || hubUi.busy ? true : null, onclick: () => askToSend(e, rerender) }, sendUi.busy ? 'Sending…' : 'Save & Send')));
  if (sendUi.confirm) {
    page.append(h('div', { class: 'modal', id: 'send-confirm' },
      h('div', { class: 'modal-card' },
        h('h3', {}, 'Send estimate'),
        h('p', {}, 'Email this estimate PDF to'),
        h('p', {}, h('b', { id: 'send-confirm-email' }, sendUi.confirm)),
        h('div', { class: 'row gap' },
          h('button', { type: 'button', class: 'btn', id: 'send-cancel', onclick: () => { sendUi.confirm = ''; rerender(); } }, 'Cancel'),
          h('button', { type: 'button', class: 'btn primary', id: 'send-confirm-yes', onclick: () => confirmedSend(e, rerender) }, 'Send')))));
  }
  const picker = hubspotPicker(e, rerender);
  if (picker) page.append(picker);
  root.replaceChildren(page);
}

function ownerLine(x, uid) {
  const name = x.ownerName || '';
  if (!x.ownerId || x.ownerId === uid) return '';
  return name || 'Another rep';
}

let mineQuery = '';
let mineFilter = 'all';

export function renderList(root, sub) {
  if (sub === 'sales') { renderRep(root, sub === 'sales' ? '' : sub); return; }
  const uid = userId();
  const seeAll = canSeeAllEstimates();
  const owned = estimates.list().filter((x) => {
    if (x.deletedAt) return false;
    return seeAll || !uid || !x.ownerId || x.ownerId === uid;
  });
  const counts = mineCounts(owned, mineQuery);
  const all = owned.filter((x) => inMineFolder(x, mineFilter) && mineSearchMatch(x, mineQuery));
  const cur = estimates.currentId();
  const wrap = h('div', { class: 'page' }, mineTabs('estimates'),
  h('div', { class: 'row between wrap gap' }, h('h1', {}, seeAll ? 'Estimates' : 'My estimates'), h('div', { class: 'row gap' },
    h('button', { class: 'btn', id: 'btn-refresh-estimates', onclick: async () => { deleteNotice = ''; await refreshEstimates(); renderList(root); } }, 'Refresh'),
    h('button', { class: 'btn primary', onclick: () => { estimates.startNew(); location.hash = '#/estimate'; } }, '+ New estimate'))));
  if (deleteNotice) wrap.append(h('p', { class: 'warn', id: 'delete-error' }, deleteNotice));
  wrap.append(h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Search'), h('input', {
    type: 'text', id: 'mine-search', value: mineQuery, placeholder: 'Name or address', autocomplete: 'off',
    oninput: (ev) => {
      mineQuery = ev.target.value;
      const pos = ev.target.selectionStart;
      renderList(root);
      const next = document.getElementById('mine-search');
      if (next) {
        next.focus();
        try { next.setSelectionRange(pos, pos); } catch { /* ignore */ }
      }
    },
  })));
  wrap.append(h('div', { class: 'chips', id: 'mine-filters' }, MINE_FILTERS.map(([id, label]) => h('button', {
    type: 'button', class: 'chip' + (mineFilter === id ? ' on' : ''), id: 'mine-filter-' + id,
    onclick: () => { mineFilter = id; renderList(root); },
  }, label, h('span', { class: 'chip-n', id: 'mine-count-' + id }, String(counts[id] || 0))))));
  if (!all.length) {
    const empty = mineQuery ? 'No estimates match.'
      : mineFilter === 'all' && counts.lost ? 'No open estimates. Lost estimates are under Lost.'
      : mineFilter !== 'all' ? 'No estimates match.'
      : 'No estimates yet. They show up here as you build them.';
    wrap.append(h('div', { class: 'card muted', id: 'mine-empty' }, empty));
  }
  all.forEach((x) => {
    const t = totals(x);
    const statusWord = statusLabel(x.status);
    const mine = !x.ownerId || x.ownerId === uid || isAdmin();
    const who = ownerLine(x, uid);
    const digits = String(x.customer?.phone || '').replace(/[^\d+]/g, '');
    wrap.append(h('div', { class: 'card lineitem' + (x.id === cur ? ' current' : '') },
      h('div', { class: 'li-main' }, h('div', { class: 'li-text' },
        h('b', {}, x.customer.name || '(no name)'),
        who ? h('div', { class: 'muted', id: 'estimate-owner-' + x.id }, who) : null,
        h('div', { class: 'muted' }, `${x.number} · ${statusWord} · ${fdate(x.updated)} · ${t.count} window${t.count === 1 ? '' : 's'}${x.promoCode ? ' · ' + x.promoCode : ''}`),
        h('div', { class: 'fine' }, x.customer.address)), h('div', { class: 'li-price' }, h('b', {}, fmt(t.total)))),
      h('div', { class: 'row gap wrap' },
        h('button', { class: 'btn primary', onclick: () => { estimates.open(x.id); location.hash = '#/estimate'; } }, 'Open'),
        digits ? h('a', { class: 'btn', href: 'tel:' + digits }, 'Call') : null,
        h('button', { class: 'btn sm', onclick: () => { estimates.duplicate(x.id); location.hash = '#/estimate'; } }, 'Duplicate'),
        canMarkWon(x) && mine ? h('button', { type: 'button', class: 'btn sm primary', id: 'btn-deposit-' + x.id, onclick: () => { openWon(x, totals(x).total); renderList(root); } }, 'Mark as won') : null,
        (x.status === 'presented' || x.status === 'signed') && mine ? h('button', { type: 'button', class: 'btn sm danger', id: 'btn-lost-' + x.id, onclick: () => { lostUi.forId = x.id; lostUi.confirm = true; renderList(root); } }, 'No') : null,
        canDelete(x, uid) ? h('button', { type: 'button', class: 'btn sm danger', id: 'btn-delete-' + x.id, onclick: () => { deleteNotice = ''; deleteUi.forId = x.id; deleteUi.confirm = true; renderList(root); } }, 'Delete') : null)));
  });
  if (lostUi.confirm) {
    const target = all.find((x) => x.id === lostUi.forId && (x.status === 'presented' || x.status === 'signed'));
    if (target) {
      wrap.append(lostConfirm({
        customer: target.customer?.name,
        total: totals(target).total,
        busy: lostUi.busy,
        onCancel: () => { lostUi.confirm = false; renderList(root); },
        onConfirm: () => confirmLost(target, () => renderList(root)),
      }));
    }
  }
  if (wonUi.confirm) {
    const target = all.find((x) => x.id === wonUi.forId && canMarkWon(x));
    if (target) {
      wrap.append(wonConfirm({
        customer: target.customer?.name,
        total: totals(target).total,
        draft: wonUi.draft,
        busy: wonUi.busy,
        onDraft: (next) => { wonUi.draft = next; renderList(root); },
        onCancel: () => { wonUi.confirm = false; wonUi.draft = null; renderList(root); },
        onConfirm: () => confirmWon(target, () => renderList(root)),
      }));
    }
  }
  if (deleteUi.confirm) {
    const target = all.find((x) => x.id === deleteUi.forId);
    if (target) {
      wrap.append(deleteConfirm({
        customer: target.customer?.name,
        busy: deleteUi.busy,
        onCancel: () => { deleteUi.confirm = false; renderList(root); },
        onConfirm: () => { deleteUi.confirm = false; estimates.remove(target.id); renderList(root); },
      }));
    }
  }
  root.replaceChildren(wrap);
}
