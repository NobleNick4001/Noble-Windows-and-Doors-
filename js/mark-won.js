// Mark a presented estimate won: deposit amount, how they paid, and Phoenix dates.
import { h, fmt } from './core.js';
import { contractPay } from './pdf.js';
import { formatPhoenix } from '../supabase/functions/_shared/assistant.js';
import { phoenixParts } from '../supabase/functions/hubspot-sync/followup.js';

export const PAYMENT_METHODS = Object.freeze([
  'Credit card',
  'Check',
  'Cash',
  'ACH / bank transfer',
  'Financing',
  'Other',
]);

export const RESIDENTIAL_PIPELINE_ID = '2458003176';
export const CLOSED_WON_STAGE_ID = '4066102990';

export function canMarkWon(estimate) {
  const status = estimate?.status;
  return status === 'presented' || status === 'signed';
}

export function depositPrefill(total, depositPct = 60) {
  return contractPay(total, depositPct).deposit;
}

export function parseAmount(value) {
  const n = Number(String(value ?? '').replace(/[$,\s]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

export function paymentReady({ amount, method, other } = {}) {
  if (!(parseAmount(amount) > 0)) return false;
  if (!PAYMENT_METHODS.includes(method)) return false;
  if (method === 'Other' && !String(other || '').trim()) return false;
  return true;
}

export function methodLabel(method, other) {
  if (method === 'Other') {
    const extra = String(other || '').trim();
    return extra ? extra : 'Other';
  }
  return method || '';
}

export function moneyPlain(amount) {
  const n = parseAmount(amount);
  const whole = Math.abs(n - Math.round(n)) < 0.001;
  return n.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

export function phoenixWonDate(iso) {
  if (!iso) return '';
  return formatPhoenix(iso, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function phoenixWonWhen(iso) {
  if (!iso) return '';
  return formatPhoenix(iso, {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
    hour: 'numeric', minute: '2-digit',
  });
}

export function phoenixCloseDate(iso) {
  const p = phoenixParts(iso || new Date());
  const month = String(p.month + 1).padStart(2, '0');
  const day = String(p.day).padStart(2, '0');
  return `${p.year}-${month}-${day}`;
}

export function wonHubspotNote({ amount, method, other, note, rep } = {}) {
  const paid = moneyPlain(amount);
  const how = methodLabel(method, other) || 'payment';
  const extra = String(note || '').replace(/\s+/g, ' ').trim();
  const who = String(rep || '').trim() || 'a rep';
  const parts = [`Won – deposit ${paid} paid by ${how}`];
  if (extra) parts.push(extra);
  parts.push(`marked by ${who}`);
  return parts.join(' – ');
}

export function emptyWonDraft(total, depositPct = 60) {
  return {
    amount: String(depositPrefill(total, depositPct) || ''),
    method: '',
    other: '',
    note: '',
  };
}

export function wonSummary(estimate) {
  if (!estimate || estimate.status !== 'won') return '';
  const amount = estimate.amountPaid != null ? moneyPlain(estimate.amountPaid) : '';
  const how = methodLabel(estimate.paymentMethod, estimate.paymentMethodOther);
  const when = phoenixWonWhen(estimate.wonAt);
  const who = estimate.wonBy || '';
  const bits = ['Won'];
  if (amount) bits.push(amount);
  if (how) bits.push('paid by ' + how);
  if (when) bits.push(when + ' Phoenix');
  if (who) bits.push('marked by ' + who);
  return bits.join(' · ');
}

export function markWonModal({
  customer, total, draft, busy, onDraft, onCancel, onConfirm,
}) {
  const state = draft || emptyWonDraft(total);
  const paintReady = () => {
    const btn = document.getElementById('won-confirm-yes');
    if (btn) btn.disabled = !!(busy || !paymentReady(state));
  };
  const methods = h('div', { class: 'pick', id: 'won-methods' });
  for (const label of PAYMENT_METHODS) {
    const id = 'won-method-' + label.toLowerCase().replace(/[^a-z]+/g, '-');
    methods.append(h('button', {
      type: 'button',
      class: 'more-box' + (state.method === label ? ' on' : ''),
      id,
      onclick: () => onDraft?.({ ...state, method: label }),
    }, h('b', {}, label)));
  }
  return h('div', { class: 'modal', id: 'won-confirm', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'won-confirm-title' },
    h('div', { class: 'modal-card won-card' },
      h('h3', { id: 'won-confirm-title' }, 'Mark as won'),
      h('p', {}, `${customer || 'This customer'}${total == null ? '' : ' · ' + fmt(total)}. Enter how much they paid and how they paid.`),
      h('label', { class: 'field' },
        h('span', { class: 'lbl' }, 'Amount paid'),
        h('input', {
          type: 'text',
          inputmode: 'decimal',
          id: 'won-amount',
          value: state.amount,
          autocomplete: 'off',
          oninput: (ev) => { state.amount = ev.target.value; paintReady(); },
        })),
      h('p', { class: 'fine' }, 'Prefilled with the deposit. Change it if they paid a different amount.'),
      h('p', { class: 'lbl' }, 'How they paid'),
      methods,
      state.method === 'Other' ? h('label', { class: 'field' },
        h('span', { class: 'lbl' }, 'Other payment'),
        h('input', {
          type: 'text',
          id: 'won-other',
          value: state.other,
          placeholder: 'How they paid',
          autocomplete: 'off',
          oninput: (ev) => { state.other = ev.target.value; paintReady(); },
        })) : null,
      h('label', { class: 'field' },
        h('span', { class: 'lbl' }, 'Note (optional)'),
        h('textarea', {
          id: 'won-note',
          rows: '2',
          placeholder: 'Optional note',
          oninput: (ev) => { state.note = ev.target.value; },
        }, state.note)),
      h('div', { class: 'row gap wrap' },
        h('button', { type: 'button', class: 'btn', id: 'won-cancel', onclick: onCancel }, 'Cancel'),
        h('button', {
          type: 'button',
          class: 'btn primary',
          id: 'won-confirm-yes',
          disabled: busy || !paymentReady(state) ? true : null,
          onclick: onConfirm,
        }, busy ? 'Saving…' : 'Mark as won'))));
}
