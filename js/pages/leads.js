import { h, toast, estimates, totals, browserOffline, OFFLINE_MESSAGE } from '../core.js';
import { mineTabs } from '../mine-tabs.js';
import { registerAttention } from '../attention.js';
import {
  isAdmin, userId, ensureRemote, flush,
  loadLeads, loadLeadReps, loadRoster, markLeadCalled, setLeadAppointment, linkLeadEstimate,
  markLeadLost, dismissLead, leadAction, markWon, markLost, logHubspotNote,
} from '../cloud.js';
import { sourceLabel, stageLabel, repBlockReason, isNewLead, isActiveLead, isBoardLead, lastTouch } from '../lead-labels.js';
import { logFollowUpPanel, submitLogFollowUp } from '../log-followup.js';
import { markWonModal } from '../mark-won.js';
import { canMarkWon, emptyWonDraft, paymentReady, wonSummary } from '../mark-won.js';
import { applyLeadFill, pickerLeads } from '../lead-fill.js';
import { assignmentText, overdueText } from '../../supabase/functions/_shared/quo.js';
import { leadCallPlan } from '../../supabase/functions/_shared/lead-clock.js';
import { INVALID_LEAD_REASONS } from '../../supabase/functions/_shared/lead-invalid.js';
import { DISMISS_LEAD_REASONS } from '../../supabase/functions/_shared/lead-dismiss.js';

let rows = [];
let reps = [];
let loaded = false;
let repPick = '';
let timer = 0;
let viewGen = 0;

export function stop() {
  clearInterval(timer);
  timer = 0;
  viewGen += 1;
}

function isUncalled(row, me = userId()) {
  return row.owner_id === me && row.stage === 'new' && !row.called_at;
}

export function uncalledCount() {
  const me = userId();
  return rows.filter((row) => isUncalled(row, me)).length;
}

export function uncalledOverdueCount(now = new Date()) {
  const me = userId();
  return rows.filter((row) => isUncalled(row, me) && row.call_due_at && new Date(row.call_due_at).getTime() < now.getTime()).length;
}

export function waitingCount() {
  return rows.filter((row) => !row.owner_id && row.stage !== 'invalid' && row.stage !== 'dismissed').length;
}

export function dismissedLeadCount(list = rows) {
  return (list || []).filter((row) => row.stage === 'dismissed').length;
}

function isListedLead(row) {
  return row && row.stage !== 'invalid' && row.stage !== 'dismissed' && row.stage !== 'won' && row.stage !== 'lost';
}

export function invalidLeadCount(list = rows) {
  return (list || []).filter((row) => row.stage === 'invalid').length;
}

function applyLocalWon(list) {
  const won = estimates.list().filter((item) => item.status === 'won');
  if (!won.length) return list || [];
  return (list || []).map((row) => {
    if (row.stage === 'won' || row.stage === 'lost' || row.stage === 'invalid' || row.stage === 'dismissed') return row;
    const hit = won.find((item) => item.leadId === row.id || (row.estimate_id && item.remoteId === row.estimate_id));
    return hit ? { ...row, stage: 'won' } : row;
  });
}

export function closeLeadForEstimate(estimate) {
  if (!estimate) return;
  rows = applyLocalWon(rows.map((row) => {
    if (row.id === estimate.leadId || (estimate.remoteId && row.estimate_id === estimate.remoteId)) {
      return { ...row, stage: 'won' };
    }
    return row;
  }));
  window.dispatchEvent(new Event('nwd-leads'));
}

export async function refresh() {
  const res = await loadLeads();
  loaded = true;
  if (!res.error) rows = applyLocalWon(res.rows || []);
  window.dispatchEvent(new Event('nwd-leads'));
  return res;
}

const NEW_LEADS_EMPTY = 'New leads come in automatically every 5 minutes during business hours. Your manager assigns them to you.';

export function repRefreshMessage(before, after) {
  const prev = Number(before) || 0;
  const next = Number(after) || 0;
  const added = next - prev;
  if (added > 0) return added === 1 ? '1 new' : `${added} new`;
  return `Up to date · ${next} ${next === 1 ? 'lead' : 'leads'}`;
}

export function adminRefreshMessage(data) {
  const pull = data && typeof data.pull === 'object' && data.pull ? data.pull : data;
  const imported = Number(pull?.imported);
  if (!Number.isFinite(imported)) return 'Leads refreshed.';
  if (imported > 0) return `Leads refreshed · ${imported} new`;
  return 'No new leads';
}

export function lastRefreshedLabel(at = new Date()) {
  const when = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Phoenix',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(at));
  return `Last refreshed ${when}`;
}

export function unassignedHintLabel(count) {
  const n = Number(count) || 0;
  return `${n} ${n === 1 ? 'unassigned lead' : 'unassigned leads'} waiting on the Leads tab`;
}

function refreshControl(id, refreshing, onClick) {
  return h('button', {
    type: 'button',
    class: 'btn',
    id,
    disabled: refreshing ? true : null,
    'aria-busy': refreshing ? 'true' : 'false',
    onclick: onClick,
  },
    refreshing ? h('span', { class: 'spin', 'aria-hidden': 'true' }) : null,
    refreshing ? 'Refreshing…' : 'Refresh');
}

export function dueClock(dueAt, now = new Date()) {
  const due = new Date(dueAt).getTime();
  if (!Number.isFinite(due)) return { overdue: false, clock: '' };
  const ms = due - now.getTime();
  if (ms <= 0) return { overdue: true, clock: 'Overdue' };
  const total = Math.floor(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return { overdue: false, clock: hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}` };
}

export function dueWhen(iso) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Phoenix',
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));
}

export function windowLabel(callWindow) {
  return callWindow === 'weekend' ? 'Weekend · 4 hours' : 'Weekday · 1 hour';
}

function telHref(phone) {
  const digits = String(phone || '').replace(/[^\d+]/g, '');
  return digits ? 'tel:' + digits : '';
}

function slaBox(row, now) {
  const clock = dueClock(row.call_due_at, now);
  return h('div', { class: 'sla' + (clock.overdue ? ' over' : ''), id: 'sla-' + row.id, 'data-due': row.call_due_at },
    h('span', { class: 'fine' }, windowLabel(row.call_window)),
    h('span', { class: 'time' }, clock.clock || '—'),
    h('span', { class: 'fine sla-note' }, clock.overdue ? 'Past the business-hours deadline' : 'Due ' + dueWhen(row.call_due_at)));
}

function tickClocks() {
  document.querySelectorAll('[data-due]').forEach((el) => {
    const clock = dueClock(el.getAttribute('data-due'));
    const time = el.querySelector('.time');
    const note = el.querySelector('.sla-note');
    if (time) time.textContent = clock.clock || '—';
    if (note) note.textContent = clock.overdue ? 'Past the business-hours deadline' : 'Due ' + dueWhen(el.getAttribute('data-due'));
    el.classList.toggle('over', clock.overdue);
  });
}

function leadCountRow(list, { showDismissed = false } = {}) {
  const open = (list || []).filter(isListedLead).length;
  const dismissed = dismissedLeadCount(list);
  return h('div', { class: 'metric-grid', id: 'lead-counts' },
    h('div', { class: 'metric', id: 'lead-open-count' }, h('span', {}, 'Leads'), h('b', {}, String(open))),
    h('div', { class: 'metric', id: 'invalid-count' }, h('span', {}, 'Invalid'), h('b', {}, String(invalidLeadCount(list)))),
    showDismissed && dismissed ? h('div', { class: 'metric', id: 'dismissed-count' }, h('span', {}, 'Dismissed'), h('b', {}, String(dismissed))) : null);
}

function reasonSlug(reason) {
  return String(reason || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function invalidPanel(row, reason, actions) {
  return h('div', { class: 'invalid-panel', id: 'invalid-panel-' + row.id },
    h('h3', {}, 'Mark invalid'),
    h('p', { class: 'fine' }, 'Optional. Pick a reason, then confirm. Nothing is texted.'),
    h('div', { class: 'pick', id: 'invalid-reasons-' + row.id },
      ...INVALID_LEAD_REASONS.map((label) => h('button', {
        type: 'button',
        class: 'more-box' + (reason === label ? ' on' : ''),
        id: 'invalid-reason-' + reasonSlug(label),
        onclick: () => actions.onInvalidReason?.(row, label),
      }, h('b', {}, label)))),
    h('div', { class: 'row gap wrap' },
      h('button', { type: 'button', class: 'btn primary', id: 'invalid-confirm-' + row.id, onclick: () => actions.onInvalidConfirm?.(row, reason) }, 'Confirm invalid'),
      h('button', { type: 'button', class: 'btn', id: 'invalid-cancel-' + row.id, onclick: () => actions.onInvalidCancel?.() }, 'Cancel')));
}

function dismissPanel(row, reason, actions) {
  return h('div', { class: 'invalid-panel', id: 'dismiss-panel-' + row.id },
    h('h3', {}, 'Dismiss this lead?'),
    h('p', { class: 'fine' }, 'It leaves the assign list and New Leads. HubSpot is not changed, and no text is sent.'),
    h('div', { class: 'pick', id: 'dismiss-reasons-' + row.id },
      ...DISMISS_LEAD_REASONS.map((label) => h('button', {
        type: 'button',
        class: 'more-box' + (reason === label ? ' on' : ''),
        id: 'dismiss-reason-' + reasonSlug(label),
        onclick: () => actions.onDismissReason?.(row, label),
      }, h('b', {}, label)))),
    h('div', { class: 'row gap wrap' },
      h('button', { type: 'button', class: 'btn primary', id: 'dismiss-confirm-' + row.id, onclick: () => actions.onDismissConfirm?.(row, reason) }, 'Dismiss'),
      h('button', { type: 'button', class: 'btn', id: 'dismiss-cancel-' + row.id, onclick: () => actions.onDismissCancel?.() }, 'Cancel')));
}

function mapsHref(address) {
  const q = String(address || '').trim();
  return q ? 'https://maps.apple.com/?q=' + encodeURIComponent(q) : '';
}

function personLine(row) {
  const call = telHref(row.phone);
  const maps = mapsHref(row.address);
  return h('div', { class: 'lead-person' },
    h('div', { class: 'row between gap wrap' },
      h('b', {}, row.name || 'Customer'),
      row.source ? h('span', { class: 'pill ph' }, sourceLabel(row.source)) : null),
    call ? h('a', { class: 'lead-link', id: 'lead-phone-' + row.id, href: call }, row.phone) : h('p', { class: 'muted' }, 'No phone yet'),
    row.email ? h('p', { class: 'muted lead-email' }, row.email) : null,
    maps ? h('a', { class: 'lead-link', id: 'lead-map-' + row.id, href: maps }, row.address) : null,
    row.notes ? h('p', { class: 'note' }, row.notes) : null);
}

function callButton(row, id) {
  const call = telHref(row.phone);
  if (!call) return null;
  return h('a', { class: 'btn primary xl lead-call', id, href: call }, 'Call');
}

export function leadsForEstimate() {
  return pickerLeads(rows, { userId: userId(), admin: isAdmin() });
}

export function repLeadsPage({ rows: list, now = new Date(), title = 'New Leads', tab = 'leads', empty = NEW_LEADS_EMPTY, refreshing = false, refreshedAt = null, waiting = 0, showWaiting = false, onRefresh, onOpen, onStart, invalidId = '', invalidReason = '', onInvalid, onInvalidReason, onInvalidConfirm, onInvalidCancel }) {
  const page = h('div', { class: 'page', id: tab === 'active' ? 'active-leads-page' : 'new-leads-page' }, mineTabs(tab));
  page.append(h('div', { class: 'row between wrap gap' },
    h('h1', {}, title),
    refreshControl('leads-refresh', refreshing, onRefresh)));
  if (refreshedAt) page.append(h('p', { class: 'fine', id: 'leads-refreshed' }, lastRefreshedLabel(refreshedAt)));
  if (showWaiting && waiting > 0) {
    page.append(h('a', { class: 'more-box', id: 'unassigned-hint', href: '#/leads' }, h('b', {}, unassignedHintLabel(waiting))));
  }
  page.append(leadCountRow(list));
  const open = list || [];
  if (!open.length) {
    page.append(h('div', { class: 'card', id: 'leads-empty' }, h('p', {}, empty)));
    return page;
  }
  const grid = h('div', { class: 'lead-split', id: 'new-leads-list' });
  open.forEach((row) => {
    grid.append(h('div', { class: 'card lead-card', id: 'lead-card-' + row.id },
      personLine(row),
      row.call_due_at && row.stage === 'new' && !row.called_at ? slaBox(row, now) : h('p', { class: 'fine' }, stageWord(row)),
      h('div', { class: 'row gap wrap' },
        h('button', { type: 'button', class: 'btn', id: 'lead-open-' + row.id, onclick: () => onOpen?.(row) }, 'Open'),
        h('button', { type: 'button', class: 'btn', id: 'lead-start-' + row.id, onclick: () => onStart?.(row) }, 'Start estimate'),
        onInvalid && invalidId !== row.id ? h('button', { type: 'button', class: 'btn', id: 'invalid-lead-' + row.id, onclick: () => onInvalid(row) }, 'Mark invalid') : null),
      callButton(row, 'lead-call-' + row.id),
      invalidId === row.id ? invalidPanel(row, invalidReason, { onInvalidReason, onInvalidConfirm, onInvalidCancel }) : null));
  });
  page.append(grid);
  return page;
}

function wonLeadCards(list, onOpen) {
  const won = list || [];
  if (!won.length) return null;
  const box = h('div', { id: 'won-leads-list' }, h('h2', {}, 'Closed won'));
  won.forEach((row) => {
    const local = estimates.list().find((item) => item.remoteId === row.estimate_id || item.leadId === row.id);
    box.append(h('div', { class: 'card lead-card', id: 'lead-card-' + row.id },
      personLine(row),
      h('p', { class: 'fine', id: 'lead-won-' + row.id }, wonSummary(local) || 'Won. This lead is closed.'),
      h('button', { type: 'button', class: 'btn', id: 'lead-open-' + row.id, onclick: () => onOpen?.(row) }, 'Open')));
  });
  return box;
}

function stageWord(row) {
  if (row.stage === 'appointment' && row.appointment_at) return 'Appointment ' + dueWhen(row.appointment_at);
  return stageLabel(row.stage);
}

function touchLine(row) {
  const touch = lastTouch(row);
  if (!touch) return null;
  return h('p', { class: 'fine', id: 'last-touch-' + row.id }, 'Last touch: ' + touch[0] + ' ' + dueWhen(touch[1]));
}

function noteForm(row, onSave) {
  return h('form', {
    class: 'lead-note',
    id: 'lead-note-' + row.id,
    onsubmit: async (ev) => {
      ev.preventDefault();
      const field = ev.target.querySelector('textarea');
      const text = String(field?.value || '').trim();
      if (!text) return;
      const btn = ev.target.querySelector('button');
      if (btn) btn.disabled = true;
      await onSave?.(row, text);
      if (btn) btn.disabled = false;
    },
  },
    h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Note'),
      h('textarea', { id: 'note-' + row.id, rows: '3', placeholder: 'What did they say?' })),
    h('button', { type: 'submit', class: 'btn', id: 'save-note-' + row.id }, 'Save note'));
}

function assignBoxes(row, people, repId, onPick) {
  const boxes = [];
  if (row.owner_id) {
    boxes.push(h('button', {
      type: 'button',
      class: 'more-box' + (repId === 'waiting' ? ' on' : ''),
      id: 'pick-' + row.id + '-waiting',
      onclick: () => onPick?.('waiting'),
    }, h('b', {}, 'Waiting'), h('span', {}, 'Take the rep off')));
  }
  for (const person of people || []) {
    if (person.role !== 'sales' && person.role !== 'admin') continue;
    const reason = repBlockReason(person);
    const ready = !reason && person.id;
    boxes.push(h('button', {
      type: 'button',
      class: 'more-box' + (ready && person.id === repId ? ' on' : ''),
      id: 'pick-' + row.id + '-' + String(person.id || person.email || 'rep').replace(/[^a-z0-9]+/gi, '-'),
      disabled: ready ? null : true,
      onclick: () => onPick?.(person.id),
    }, h('b', {}, person.full_name || person.email || 'Rep'), h('span', {}, reason || person.phone || 'Ready')));
  }
  return h('div', { class: 'pick', id: 'assign-picks-' + row.id }, ...boxes);
}

export function adminLeadsPage({ rows: list, reps: people, repId, now = new Date(), onPick, onAssign, onRefresh, onRetry, onSaveNote, refreshing, refreshedAt = null, invalidId = '', invalidReason = '', onInvalid, onInvalidReason, onInvalidConfirm, onInvalidCancel, dismissId = '', dismissReason = '', onDismiss, onDismissReason, onDismissConfirm, onDismissCancel }) {
  const page = h('div', { class: 'page', id: 'admin-leads-page' });
  page.append(h('div', { class: 'row between wrap gap' },
    h('h1', {}, 'Leads'),
    refreshControl('admin-leads-refresh', refreshing, onRefresh)));
  if (refreshedAt) page.append(h('p', { class: 'fine', id: 'admin-leads-refreshed' }, lastRefreshedLabel(refreshedAt)));
  page.append(h('p', { class: 'fine' }, 'Assign or move a lead with the boxes. That writes the HubSpot owner, texts the new rep, and starts their call clock. Leads stay here until the deposit is paid, the customer says no, or you mark the lead invalid or dismissed.'));
  page.append(leadCountRow(list, { showDismissed: true }));
  const board = (list || []).filter(isBoardLead);
  const waiting = board.filter((row) => !row.owner_id);
  const byRep = new Map();
  for (const row of board) {
    if (!row.owner_id) continue;
    if (!byRep.has(row.owner_id)) byRep.set(row.owner_id, []);
    byRep.get(row.owner_id).push(row);
  }
  const chosen = repId === 'waiting' ? null : (people || []).find((person) => person.id === repId);
  const paintGroup = (title, rows) => {
    page.append(h('h2', { id: 'lead-group-' + String(title).toLowerCase().replace(/[^a-z0-9]+/g, '-') }, title));
    if (!rows.length) {
      page.append(h('p', { class: 'fine' }, 'None right now.'));
      return;
    }
    rows.forEach((row) => page.append(adminCard(row)));
  };
  const adminCard = (row) => {
    const overdue = row.owner_id && row.stage === 'new' && !row.called_at && row.call_due_at && new Date(row.call_due_at).getTime() < now.getTime();
    const card = h('div', { class: 'card', id: 'admin-lead-' + row.id }, personLine(row));
    if (invalidId === row.id) {
      card.append(invalidPanel(row, invalidReason, { onInvalidReason, onInvalidConfirm, onInvalidCancel }));
      return card;
    }
    if (!row.owner_id && dismissId === row.id) {
      card.append(dismissPanel(row, dismissReason, { onDismissReason, onDismissConfirm, onDismissCancel }));
      return card;
    }
    const showClock = row.stage === 'new' && !row.called_at && row.call_due_at;
    card.append(h('p', { class: 'fine' }, stageWord(row)));
    if (showClock) card.append(slaBox(row, now));
    else card.append(touchLine(row));
    card.append(callButton(row, 'admin-call-' + row.id));
    card.append(h('div', { class: 'row gap wrap' },
      h('button', { type: 'button', class: 'btn', id: 'invalid-lead-' + row.id, onclick: () => onInvalid?.(row) }, 'Mark invalid'),
      !row.owner_id ? h('button', { type: 'button', class: 'btn', id: 'dismiss-lead-' + row.id, onclick: () => onDismiss?.(row) }, 'Dismiss') : null));
    const plan = leadCallPlan(now);
    const moveLabel = repId === 'waiting'
      ? 'Move back to waiting'
      : chosen
        ? (row.owner_id ? 'Move to ' : 'Assign to ') + (chosen.full_name || 'rep')
        : 'Choose a rep';
    const picks = h('div', {},
      h('h3', {}, row.owner_id ? 'Move to' : 'Assign to'),
      assignBoxes(row, people, repId, onPick),
      h('button', {
        type: 'button', class: 'btn primary xl', id: 'assign-' + row.id,
        disabled: repId === 'waiting' || chosen ? null : true,
        onclick: () => onAssign?.(row, repId === 'waiting' ? null : chosen),
      }, moveLabel));
    const preview = repId === 'waiting' || !chosen ? h('p', { class: 'fine' }, row.owner_id
      ? 'Moving texts the new rep and starts their clock. Waiting clears the HubSpot owner.'
      : 'The clock starts when you assign it.') : h('div', {},
      h('div', { class: 'sms', id: 'assign-preview-' + row.id },
        h('b', {}, 'Text to ' + (chosen.full_name || 'the rep')),
        h('pre', {}, assignmentText({
          name: row.name, phone: row.phone, address: row.address, note: row.notes, callWindow: plan.callWindow,
        }))),
      h('p', { class: 'fine' }, 'Due ' + dueWhen(plan.dueAt) + ' · ' + windowLabel(plan.callWindow) + '.'));
    card.append(h('div', { class: 'lead-split' }, picks, preview));
    if (overdue) {
      const rep = (people || []).find((person) => person.id === row.owner_id);
      card.append(h('div', { class: 'sms' },
        h('b', {}, 'Text to admins'),
        h('pre', {}, overdueText({
          name: row.name, phone: row.phone, address: row.address, repName: rep?.full_name, callWindow: row.call_window,
        }))));
    }
    if (row.rep_text_error && !row.rep_text_at) {
      card.append(h('p', { class: 'warn' }, row.rep_text_error));
      card.append(h('button', { type: 'button', class: 'btn', id: 'retry-text-' + row.id, onclick: () => onRetry?.(row) }, 'Retry text'));
    }
    card.append(noteForm(row, onSaveNote));
    return card;
  };
  paintGroup('Waiting', waiting);
  const named = [...byRep.entries()].map(([id, rows]) => {
    const person = (people || []).find((item) => item.id === id);
    return { id, name: person?.full_name || person?.email || 'Rep', rows };
  }).sort((a, b) => a.name.localeCompare(b.name));
  if (!waiting.length && !named.length) page.append(h('div', { class: 'card' }, h('p', {}, 'No open leads. Refresh pulls new ones from HubSpot.')));
  named.forEach((group) => paintGroup(group.name, group.rows));
  return page;
}

export function leadDetailPage({ lead, now = new Date(), onBack, onCalled, onSaveAppointment, onPresented, onWon, onLost, onSaveNote, logging = false, onLog, onSaveLog, onCancelLog }) {
  const backTo = lead && isActiveLead(lead) ? 'active' : 'leads';
  const page = h('div', { class: 'page', id: 'lead-detail' }, mineTabs(backTo));
  page.append(h('div', {}, h('button', { type: 'button', class: 'btn', id: 'lead-back', onclick: onBack }, backTo === 'active' ? 'Back to Active' : 'Back to New Leads')));
  if (!lead) {
    page.append(h('div', { class: 'card' }, h('p', {}, 'This lead is not on your list.')));
    return page;
  }
  if (lead.stage === 'invalid') {
    page.append(h('div', { class: 'card' },
      h('h1', {}, lead.name || 'Customer'),
      h('p', {}, 'This lead is invalid.'),
      lead.invalid_reason ? h('p', { class: 'fine' }, lead.invalid_reason) : null));
    return page;
  }
  if (lead.stage === 'dismissed') {
    page.append(h('div', { class: 'card' },
      h('h1', {}, lead.name || 'Customer'),
      h('p', {}, 'This lead was dismissed. HubSpot was not changed.'),
      lead.dismiss_reason ? h('p', { class: 'fine' }, lead.dismiss_reason) : null));
    return page;
  }
  if (lead.stage === 'won') {
    const local = estimates.list().find((item) => item.remoteId === lead.estimate_id || item.leadId === lead.id);
    page.append(h('div', { class: 'card', id: 'lead-won' },
      h('h1', {}, lead.name || 'Customer'),
      h('p', { id: 'lead-won-summary' }, wonSummary(local) || 'Won. This lead is closed.'),
      local?.hubspotWonPending ? h('p', { class: 'warn' }, 'Saved. HubSpot will sync.') : null));
    return page;
  }
  const call = telHref(lead.phone);
  const showClock = lead.stage === 'new' && !lead.called_at && lead.call_due_at;
  const current = lead.stage;
  const stageBtn = (id, label, onclick, extra = '') => h('button', {
    type: 'button',
    class: 'btn' + (current === id ? ' on' : '') + extra,
    id: 'stage-' + id,
    onclick,
  }, label);
  const actions = h('div', { class: 'card stage-card' },
    h('div', { class: 'row between gap wrap' }, h('h1', { style: 'margin:0' }, lead.name || 'Customer'), lead.source ? h('span', { class: 'pill ph' }, sourceLabel(lead.source)) : null),
    showClock ? slaBox(lead, now) : null,
    call ? h('a', { class: 'btn primary xl', href: call }, 'Call ' + (lead.phone || '')) : null,
    h('h3', {}, 'Stage'),
    h('div', { class: 'stages' },
      stageBtn('called', 'Called', onCalled),
      stageBtn('appointment', 'Appointment', () => document.getElementById('appt-date')?.focus()),
      stageBtn('presented', 'Shown', onPresented),
      h('a', { class: 'btn' + (current === 'follow_up' ? ' on' : ''), id: 'stage-follow_up', href: '#/saved/followups' }, 'Follow-up'),
      stageBtn('won', 'Mark as won', onWon),
      stageBtn('lost', 'No', onLost, ' danger')),
    h('button', { type: 'button', class: 'btn', id: 'lead-log', onclick: () => onLog?.() }, 'Log follow-up'),
    logging ? logFollowUpPanel({ idPrefix: 'lead', onSave: onSaveLog, onCancel: onCancelLog }) : null,
    h('h3', { style: 'margin-top:.7rem' }, 'Set appointment'),
    h('div', { class: 'when' },
      h('label', { class: 'fine' }, 'Date', h('input', { type: 'date', id: 'appt-date' })),
      h('label', { class: 'fine' }, 'Time', h('input', { type: 'time', id: 'appt-time', value: '10:30' }))),
    h('button', { type: 'button', class: 'btn primary', id: 'save-appt', onclick: onSaveAppointment, style: 'margin-top:.45rem' }, 'Save appointment'),
    h('p', { class: 'fine' }, 'Times are Phoenix. Shown opens an estimate. The first follow-up is the next business day, then every 3 business days until the deposit is paid or the customer says no.'),
    noteForm(lead, onSaveNote));
  page.append(h('div', { class: 'lead-split' },
    actions,
    h('div', { class: 'card' }, personLine(lead))));
  return page;
}

export function phoenixInputToIso(date, time) {
  const [y, m, d] = String(date || '').split('-').map(Number);
  const [hh, mm] = String(time || '').split(':').map(Number);
  if (!y || !m || !d || Number.isNaN(hh) || Number.isNaN(mm)) return '';
  return new Date(Date.UTC(y, m - 1, d, hh + 7, mm, 0)).toISOString();
}

function byDue(list) {
  return [...list].sort((a, b) => String(a.call_due_at || '9').localeCompare(String(b.call_due_at || '9')));
}

async function confirmInvalid(row, reason, draw, reset) {
  const res = await leadAction('lead-invalid', { leadId: row.id, reason: reason || '' });
  if (!res.ok) {
    toast(res.error || 'Not saved.');
    if (res.data?.invalid) {
      reset();
      await refresh();
      draw();
    }
    return;
  }
  toast(res.data?.note_error ? 'Marked invalid. The HubSpot note was not saved.' : 'Marked invalid.');
  reset();
  await refresh();
  draw();
}

async function confirmDismiss(row, reason, draw, reset) {
  const res = await dismissLead(row.id, reason);
  if (!res.ok) { toast(res.error || 'Not dismissed.'); return; }
  toast('Dismissed. HubSpot was not changed.');
  reset();
  await refresh();
  draw();
}

function mineNew() {
  const me = userId();
  return byDue(rows.filter((row) => row.owner_id && row.owner_id === me && isNewLead(row)));
}

async function runRepRefresh(stillHere, count) {
  const before = count();
  const res = await refresh();
  if (!stillHere()) return null;
  if (res.error) {
    toast(res.error);
    return null;
  }
  toast(repRefreshMessage(before, count()));
  return new Date();
}

export async function renderRep(root) {
  const gen = viewGen;
  let invalidId = '';
  let invalidReason = '';
  let refreshing = false;
  let refreshedAt = null;
  const draw = () => {
    if (gen !== viewGen) return;
    root.replaceChildren(repLeadsPage({
      rows: mineNew(),
      refreshing,
      refreshedAt,
      waiting: waitingCount(),
      showWaiting: isAdmin(),
      invalidId,
      invalidReason,
      onRefresh: async () => {
        if (refreshing) return;
        if (browserOffline()) { toast(OFFLINE_MESSAGE); return; }
        refreshing = true;
        draw();
        const at = await runRepRefresh(() => gen === viewGen, () => mineNew().length);
        refreshing = false;
        if (gen !== viewGen) return;
        if (at) refreshedAt = at;
        draw();
      },
      onOpen: (row) => { location.hash = '#/saved/leads/' + row.id; },
      onStart: (row) => openEstimate(row),
      onInvalid: (row) => { invalidId = row.id; invalidReason = ''; draw(); },
      onInvalidReason: (_row, label) => { invalidReason = invalidReason === label ? '' : label; draw(); },
      onInvalidCancel: () => { invalidId = ''; invalidReason = ''; draw(); },
      onInvalidConfirm: (row, reason) => confirmInvalid(row, reason, draw, () => { invalidId = ''; invalidReason = ''; }),
    }));
  };
  if (!loaded) {
    if (browserOffline()) {
      root.replaceChildren(h('div', { class: 'page' }, mineTabs('leads'), h('p', { class: 'warn' }, OFFLINE_MESSAGE)));
      return;
    }
    root.replaceChildren(h('div', { class: 'page' }, mineTabs('leads'), h('p', { class: 'muted' }, 'Loading leads…')));
    await refresh();
    if (gen !== viewGen) return;
  }
  draw();
  clearInterval(timer);
  timer = window.setInterval(tickClocks, 1000);
}

function mineActive() {
  const me = userId();
  return byDue(rows.filter((row) => row.owner_id && row.owner_id === me && isActiveLead(row)));
}

function mineWon() {
  const me = userId();
  return rows.filter((row) => row.owner_id && row.owner_id === me && row.stage === 'won');
}

export async function renderActive(root) {
  const gen = viewGen;
  let refreshing = false;
  let refreshedAt = null;
  const draw = () => {
    if (gen !== viewGen) return;
    const page = repLeadsPage({
      rows: mineActive(),
      title: 'Active',
      tab: 'active',
      empty: 'No active leads. After you mark a lead Called, it shows up here until the deposit is paid or the customer says no.',
      refreshing,
      refreshedAt,
      onRefresh: async () => {
        if (refreshing) return;
        if (browserOffline()) { toast(OFFLINE_MESSAGE); return; }
        refreshing = true;
        draw();
        const at = await runRepRefresh(() => gen === viewGen, () => mineActive().length);
        refreshing = false;
        if (gen !== viewGen) return;
        if (at) refreshedAt = at;
        draw();
      },
      onOpen: (row) => { location.hash = '#/saved/leads/' + row.id; },
      onStart: (row) => openEstimate(row),
    });
    const won = wonLeadCards(mineWon(), (row) => { location.hash = '#/saved/leads/' + row.id; });
    if (won) page.append(won);
    root.replaceChildren(page);
  };
  if (!loaded) {
    if (browserOffline()) {
      root.replaceChildren(h('div', { class: 'page' }, mineTabs('active'), h('p', { class: 'warn' }, OFFLINE_MESSAGE)));
      return;
    }
    root.replaceChildren(h('div', { class: 'page' }, mineTabs('active'), h('p', { class: 'muted' }, 'Loading leads…')));
    await refresh();
    if (gen !== viewGen) return;
  }
  draw();
}

export async function renderDetail(root, id) {
  const gen = viewGen;
  let logging = false;
  const wonUi = { confirm: false, busy: false, draft: null, estimate: null, after: null };
  const draw = () => {
    if (gen !== viewGen) return;
    const lead = rows.find((row) => row.id === id && (isAdmin() || row.owner_id === userId()));
    const page = leadDetailPage({
      lead,
      onBack: () => { location.hash = lead && isActiveLead(lead) ? '#/saved/active' : '#/saved/leads'; },
      onCalled: async () => {
        const res = await markLeadCalled(id);
        if (!res.ok) { toast(res.error || 'Not saved.'); return; }
        toast('Marked called.');
        await refresh();
        draw();
      },
      onSaveAppointment: async () => {
        const iso = phoenixInputToIso(document.getElementById('appt-date')?.value, document.getElementById('appt-time')?.value);
        if (!iso) { toast('Choose a date and time.'); return; }
        const res = await setLeadAppointment(id, iso);
        if (!res.ok) { toast(res.error || 'Not saved.'); return; }
        const hub = await leadAction('lead-appointment', { leadId: id });
        toast(hub.ok ? 'Appointment set.' : 'Appointment saved. HubSpot sync is not available yet.');
        await refresh();
        draw();
      },
      onPresented: () => openEstimate(lead),
      onWon: () => startWon(lead),
      onLost: () => outcome(lead, 'lost'),
      logging,
      onLog: () => { logging = !logging; draw(); },
      onCancelLog: () => { logging = false; draw(); },
      onSaveLog: async (fields) => {
        if (fields.outcome === 'Deposit paid') {
          startWon(lead, fields);
          return;
        }
        const res = await submitLogFollowUp({
          estimateId: lead?.estimate_id || '',
          leadId: id,
          type: fields.type,
          outcome: fields.outcome,
          note: fields.note,
        });
        if (!res.ok) { toast(res.error || 'The follow-up was not logged.'); return; }
        logging = false;
        toast(fields.outcome === 'Still deciding' ? 'Logged. Next follow-up is in 3 business days.' : 'Follow-up logged.');
        await refresh();
        draw();
      },
      onSaveNote: async (_row, text) => {
        const res = await logHubspotNote({ leadId: id, note: text });
        if (!res.ok) { toast(res.error || 'The note was not saved.'); return; }
        toast('Note saved.');
        const found = rows.find((item) => item.id === id);
        if (found && res.data?.note) found.notes = res.data.note;
        await refresh();
        draw();
      },
    });
    if (wonUi.confirm && wonUi.estimate) {
      page.append(markWonModal({
        customer: wonUi.estimate.customer?.name || lead?.name,
        total: totals(wonUi.estimate).total,
        draft: wonUi.draft,
        busy: wonUi.busy,
        onDraft: (next) => { wonUi.draft = next; draw(); },
        onCancel: () => { wonUi.confirm = false; wonUi.draft = null; wonUi.estimate = null; wonUi.after = null; draw(); },
        onConfirm: async () => {
          if (wonUi.busy || !paymentReady(wonUi.draft || {})) return;
          wonUi.busy = true;
          draw();
          try {
            if (wonUi.after) {
              const logged = await submitLogFollowUp({ ...wonUi.after, payment: wonUi.draft });
              if (!logged.ok) { toast(logged.error || 'The follow-up was not logged.'); return; }
              closeLeadForEstimate(wonUi.estimate);
              logging = false;
            } else {
              const res = await markWon(wonUi.estimate, wonUi.draft || {});
              if (res?.ok === false && wonUi.estimate.status !== 'won') return;
              closeLeadForEstimate(wonUi.estimate);
            }
            wonUi.confirm = false;
            wonUi.draft = null;
            wonUi.estimate = null;
            wonUi.after = null;
            await refresh();
          } finally {
            wonUi.busy = false;
            draw();
          }
        },
      }));
    }
    root.replaceChildren(page);
  };
  function startWon(lead, logFields) {
    const local = estimates.list().find((item) => item.remoteId === lead?.estimate_id || item.leadId === lead?.id);
    if (!local || !canMarkWon(local)) {
      toast('Show the estimate before marking it won.');
      return;
    }
    wonUi.estimate = local;
    wonUi.draft = emptyWonDraft(totals(local).total);
    wonUi.confirm = true;
    wonUi.after = logFields ? {
      estimateId: lead?.estimate_id || '',
      leadId: id,
      type: logFields.type,
      outcome: logFields.outcome,
      note: logFields.note,
    } : null;
    draw();
  }
  if (!loaded) {
    await refresh();
    if (gen !== viewGen) return;
  }
  draw();
  clearInterval(timer);
  timer = window.setInterval(tickClocks, 1000);
}

async function openEstimate(lead) {
  if (!lead) return;
  let local = estimates.list().find((item) => item.leadId === lead.id || (lead.estimate_id && item.remoteId === lead.estimate_id));
  if (!local) {
    local = estimates.startNew();
    applyLeadFill(local, lead, { overwrite: true });
    if (lead.owner_id) local.ownerId = lead.owner_id;
  }
  estimates.open(local.id);
  ensureRemote(local);
  estimates.save(local);
  await flush();
  if (!lead.owner_id) {
    toast('Filled from the lead. Assign it before the stage can follow this estimate.');
  } else if (local.remoteId && !lead.estimate_id) {
    const linked = await linkLeadEstimate(lead.id, local.remoteId);
    if (!linked.ok) toast(linked.error || 'Estimate is on this iPad. Linking it needs a connection.');
  }
  location.hash = '#/estimate';
}

async function outcome(lead, kind) {
  if (!lead) return;
  const local = estimates.list().find((item) => item.remoteId === lead.estimate_id || item.leadId === lead.id);
  if (kind === 'won') {
    if (!local || !canMarkWon(local)) {
      toast('Show the estimate before marking it won.');
      return;
    }
    return;
  }
  if (local && (local.status === 'presented' || local.status === 'signed')) {
    const res = await markLost(local);
    if (res?.ok !== false) await refresh();
    return;
  }
  const res = await markLeadLost(lead.id);
  if (!res.ok) { toast(res.error || 'Not saved.'); return; }
  const hub = await leadAction('lead-lost', { leadId: lead.id });
  toast(hub.ok ? 'Marked lost.' : 'Marked lost. HubSpot sync is not available yet.');
  await refresh();
  location.hash = '#/saved/leads';
}

export async function renderAdmin(root) {
  if (!isAdmin()) {
    root.replaceChildren(h('div', { class: 'page', id: 'leads-denied' }, h('div', { class: 'card' }, h('h1', {}, 'Leads'), h('p', {}, 'Only an admin can assign leads.'))));
    return;
  }
  let refreshing = false;
  let refreshedAt = null;
  let invalidId = '';
  let invalidReason = '';
  let dismissId = '';
  let dismissReason = '';
  const draw = () => {
    const ready = reps.filter((person) => String(person.hubspot_owner_id || '').trim() && String(person.phone || '').trim());
    if (!repPick || !ready.some((person) => person.id === repPick)) repPick = ready[0]?.id || '';
    root.replaceChildren(adminLeadsPage({
      rows,
      reps,
      repId: repPick,
      refreshing,
      refreshedAt,
      invalidId,
      invalidReason,
      dismissId,
      dismissReason,
      onInvalid: (row) => { invalidId = row.id; invalidReason = ''; dismissId = ''; dismissReason = ''; draw(); },
      onInvalidReason: (_row, label) => { invalidReason = invalidReason === label ? '' : label; draw(); },
      onInvalidCancel: () => { invalidId = ''; invalidReason = ''; draw(); },
      onInvalidConfirm: (row, reason) => confirmInvalid(row, reason, draw, () => { invalidId = ''; invalidReason = ''; }),
      onDismiss: (row) => { dismissId = row.id; dismissReason = ''; invalidId = ''; invalidReason = ''; draw(); },
      onDismissReason: (_row, label) => { dismissReason = dismissReason === label ? '' : label; draw(); },
      onDismissCancel: () => { dismissId = ''; dismissReason = ''; draw(); },
      onDismissConfirm: (row, reason) => confirmDismiss(row, reason, draw, () => { dismissId = ''; dismissReason = ''; }),
      onPick: (id) => { repPick = id; draw(); },
      onRefresh: async () => {
        if (refreshing) return;
        if (browserOffline()) { toast(OFFLINE_MESSAGE); return; }
        refreshing = true;
        draw();
        const hub = await leadAction('pull-unassigned', {});
        const res = await refresh();
        refreshing = false;
        if (!res.error) refreshedAt = new Date();
        if (!hub.ok) toast(hub.error || 'HubSpot sync is not available yet.');
        else if (res.error) toast(res.error);
        else toast(adminRefreshMessage(hub.data));
        draw();
      },
      onAssign: async (row, rep) => {
        const res = await leadAction('assign-lead', { leadId: row.id, repId: rep?.id || '' });
        if (!res.ok) { toast(res.error || 'Not saved.'); return; }
        if (!rep) toast('Moved back to waiting.');
        else toast(res.data?.text_error ? 'Moved. The text did not send.' : 'Moved. The rep was texted and their clock started.');
        await refresh();
        draw();
      },
      onSaveNote: async (row, text) => {
        const res = await logHubspotNote({ leadId: row.id, note: text });
        if (!res.ok) { toast(res.error || 'The note was not saved.'); return; }
        toast('Note saved.');
        await refresh();
        draw();
      },
      onRetry: async (row) => {
        const res = await leadAction('retry-lead-text', { leadId: row.id });
        toast(res.ok ? 'Text sent.' : (res.error || 'The text did not send.'));
        await refresh();
        draw();
      },
    }));
  };
  if (!loaded || !reps.length) {
    root.replaceChildren(h('div', { class: 'page' }, h('h1', {}, 'Leads'), h('p', { class: 'muted' }, 'Loading leads…')));
    const [leadRes, repRes, rosterRes] = await Promise.all([refresh(), loadLeadReps(), loadRoster()]);
    reps = mergeAssignPeople(repRes.people || [], rosterRes.people || []);
    if (leadRes.error && !rows.length) {
      root.replaceChildren(h('div', { class: 'page' }, h('h1', {}, 'Leads'), h('p', { class: 'warn' }, leadRes.error)));
      return;
    }
  }
  draw();
  clearInterval(timer);
  timer = window.setInterval(tickClocks, 1000);
}

function mergeAssignPeople(profiles, roster) {
  const byEmail = new Map();
  for (const person of profiles || []) {
    const email = String(person.email || '').toLowerCase();
    if (email) byEmail.set(email, { ...person });
  }
  for (const person of roster || []) {
    const email = String(person.email || '').toLowerCase();
    if (!email) continue;
    const existing = byEmail.get(email);
    if (existing) {
      if (!existing.phone && person.phone) existing.phone = person.phone;
      if (!existing.hubspot_owner_id && person.hubspot_owner_id) existing.hubspot_owner_id = person.hubspot_owner_id;
      continue;
    }
    byEmail.set(email, {
      id: person.profile_id || '',
      email,
      full_name: person.full_name || email,
      role: person.role || 'sales',
      hubspot_owner_id: person.hubspot_owner_id || '',
      phone: person.phone || '',
    });
  }
  return [...byEmail.values()];
}

registerAttention('leads', uncalledCount);
registerAttention('leadsLate', uncalledOverdueCount);
