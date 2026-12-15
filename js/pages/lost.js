import { h, fmt } from '../core.js';

export function lostConfirm({ customer, total, busy, onCancel, onConfirm }) {
  const amount = total == null ? '' : ` (${fmt(total)})`;
  return h('div', { class: 'modal', id: 'lost-confirm', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'lost-confirm-title' },
    h('div', { class: 'modal-card' },
      h('h3', { id: 'lost-confirm-title' }, 'Mark this as a no?'),
      h('p', {}, `${customer || 'This customer'}${amount} will be marked no. The HubSpot deal moves to Closed Lost, and open follow-ups are closed. This counts in the close rate.`),
      h('div', { class: 'row gap wrap' },
        h('button', { type: 'button', class: 'btn', id: 'lost-cancel', onclick: onCancel }, 'Cancel'),
        h('button', { type: 'button', class: 'btn danger', id: 'lost-confirm-yes', disabled: busy ? true : null, onclick: onConfirm }, busy ? 'Saving…' : 'Mark no'))));
}

export function wonConfirm({ customer, total, busy, onCancel, onConfirm }) {
  const amount = total == null ? '' : ` (${fmt(total)})`;
  return h('div', { class: 'modal', id: 'won-confirm', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'won-confirm-title' },
    h('div', { class: 'modal-card' },
      h('h3', { id: 'won-confirm-title' }, 'Mark the deposit paid?'),
      h('p', {}, `${customer || 'This customer'}${amount} counts as a sale. The HubSpot deal moves to Closed Won. A signature alone does not.`),
      h('div', { class: 'row gap wrap' },
        h('button', { type: 'button', class: 'btn', id: 'won-cancel', onclick: onCancel }, 'Cancel'),
        h('button', { type: 'button', class: 'btn primary', id: 'won-confirm-yes', disabled: busy ? true : null, onclick: onConfirm }, busy ? 'Saving…' : 'Deposit paid'))));
}

export function deleteConfirm({ customer, busy, onCancel, onConfirm }) {
  return h('div', { class: 'modal', id: 'delete-confirm', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'delete-confirm-title' },
    h('div', { class: 'modal-card' },
      h('h3', { id: 'delete-confirm-title' }, "Delete this estimate? This can't be undone."),
      customer ? h('p', {}, h('b', {}, customer)) : null,
      h('div', { class: 'row gap wrap' },
        h('button', { type: 'button', class: 'btn', id: 'delete-cancel', onclick: onCancel }, 'Cancel'),
        h('button', { type: 'button', class: 'btn danger', id: 'delete-confirm-yes', disabled: busy ? true : null, onclick: onConfirm }, busy ? 'Deleting…' : 'Delete'))));
}
