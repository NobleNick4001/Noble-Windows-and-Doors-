import { h, estimates, toast } from './core.js';
import { logFollowUp, logHubspotNote, markLost, markWon } from './cloud.js';
import { LOG_FOLLOW_UP_OUTCOMES, LOG_FOLLOW_UP_TYPES } from '../supabase/functions/hubspot-sync/followup.js';

function localEstimate(estimateId) {
  if (!estimateId) return null;
  return estimates.list().find((item) => item.remoteId === estimateId || item.id === estimateId) || null;
}

export async function submitLogFollowUp({ followUpId, estimateId, leadId, type, outcome, note, payment }) {
  const estimate = localEstimate(estimateId);
  if (outcome === 'Deposit paid' && (!estimate || (estimate.status !== 'presented' && estimate.status !== 'signed'))) {
    return { ok: false, error: 'Show the estimate before marking it won.' };
  }
  if (outcome === 'Said no' && estimate && estimate.status !== 'presented' && estimate.status !== 'signed') {
    return { ok: false, error: 'Show the estimate before marking it no.' };
  }
  const logged = await logFollowUp({ followUpId, estimateId, type, outcome, note });
  if (!logged.ok) return logged;
  const text = logged.data?.note || '';
  if (text) {
    const hub = estimateId
      ? await logHubspotNote({ estimateId, note: text })
      : leadId
        ? await logHubspotNote({ leadId, note: text })
        : { ok: false };
    if (!hub.ok) toast('Follow-up saved here. HubSpot did not get the note yet.');
  }
  if (logged.data?.sale === 'deposit' && estimate) await markWon(estimate, payment);
  if (logged.data?.sale === 'lost' && estimate) await markLost(estimate);
  return logged;
}

export function logFollowUpPanel({ idPrefix, onSave, onCancel }) {
  let type = '';
  let outcome = '';
  let note = '';
  let busy = false;
  const root = h('div', { class: 'log-panel', id: 'log-panel-' + idPrefix });
  const paint = () => {
    const how = h('div', { class: 'pick', id: 'log-how-' + idPrefix });
    for (const label of LOG_FOLLOW_UP_TYPES) {
      how.append(h('button', {
        type: 'button',
        class: 'more-box' + (type === label ? ' on' : ''),
        id: 'log-type-' + idPrefix + '-' + label.toLowerCase().replace(/[^a-z]+/g, '-'),
        onclick: () => { type = label; paint(); },
      }, h('b', {}, label)));
    }
    const went = h('div', { class: 'pick', id: 'log-outcome-' + idPrefix });
    for (const label of LOG_FOLLOW_UP_OUTCOMES) {
      went.append(h('button', {
        type: 'button',
        class: 'more-box' + (outcome === label ? ' on' : ''),
        id: 'log-outcome-' + idPrefix + '-' + label.toLowerCase().replace(/[^a-z]+/g, '-'),
        onclick: () => { outcome = label; paint(); },
      }, h('b', {}, label)));
    }
    const field = h('textarea', {
      id: 'log-note-' + idPrefix,
      rows: '3',
      placeholder: 'Notes for next follow-up',
      value: note,
      oninput: (ev) => { note = ev.target.value; },
    });
    root.replaceChildren(
      h('h3', {}, 'Log follow-up'),
      h('p', { class: 'lbl' }, 'How'),
      how,
      h('p', { class: 'lbl' }, 'How did it go'),
      went,
      h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Notes for next follow-up'), field),
      h('div', { class: 'row gap wrap' },
        h('button', {
          type: 'button',
          class: 'btn primary',
          id: 'log-save-' + idPrefix,
          disabled: busy || !type || !outcome ? true : null,
          onclick: async () => {
            if (!type || !outcome || busy) return;
            busy = true;
            paint();
            await onSave?.({ type, outcome, note });
            busy = false;
            paint();
          },
        }, busy ? 'Saving…' : 'Save'),
        h('button', { type: 'button', class: 'btn', id: 'log-cancel-' + idPrefix, onclick: () => onCancel?.() }, 'Cancel')));
  };
  paint();
  return root;
}
