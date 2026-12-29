import { h, fmt, toast, estimates, totals, browserOffline, OFFLINE_MESSAGE } from '../core.js';
import { mineTabs } from '../mine-tabs.js';
import { registerAttention } from '../attention.js';
import { isAdmin, loadFollowUps, completeFollowUp, snoozeFollowUp, syncFromHubspot } from '../cloud.js';
import { logFollowUpPanel, submitLogFollowUp } from '../log-followup.js';
import { markWonModal } from '../mark-won.js';
import { closeLeadForEstimate } from './leads.js';
import { canMarkWon, emptyWonDraft, paymentReady } from '../mark-won.js';
import { dueBucket, formatPhoenix, isDueOrOverdue } from '../../supabase/functions/_shared/assistant.js';

let rows = [];
let due = 0;
let loaded = false;
let lastError = '';

function nameOf(row) {
  const job = row.estimates || {};
  return job.customer_name || 'Customer';
}

function totalOf(row) {
  const job = row.estimates || {};
  return job.total_amount;
}

function ownerOf(row) {
  const person = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
  return person?.full_name || person?.email || '';
}

export function dueCount() { return due; }

export function countDue(list, now = new Date()) {
  return (list || []).filter((row) => isDueOrOverdue(row.due_at, now, row.status || 'open')).length;
}

export function countOverdue(list, now = new Date()) {
  return (list || []).filter((row) => (row.status || 'open') === 'open' && dueBucket(row.due_at, now) === 'overdue').length;
}

export function overdueCount(now = new Date()) { return countOverdue(rows, now); }

function phoneOf(row) {
  return String(row.estimates?.customer_phone || '').trim();
}

function telHref(phone) {
  const digits = String(phone || '').replace(/[^\d+]/g, '');
  return digits ? 'tel:' + digits : '';
}

export function syncBadge(nav) {
  const link = nav?.querySelector('a[href="#/more"]') || nav?.querySelector('a[href="#/followups"]');
  if (!link) return;
  let badge = link.querySelector('.nav-badge');
  if (due <= 0) {
    badge?.remove();
    link.setAttribute('aria-label', 'Follow-ups');
    return;
  }
  if (!badge) {
    badge = h('span', { class: 'nav-badge', id: 'followup-badge' }, String(due));
    link.append(badge);
  } else badge.textContent = String(due);
  link.setAttribute('aria-label', `Follow-ups, ${due} due`);
}

export async function refresh() {
  const res = await loadFollowUps();
  loaded = true;
  lastError = res.error || '';
  if (!lastError) {
    rows = res.rows || [];
    due = countDue(rows);
  }
  window.dispatchEvent(new Event('nwd-followups'));
  return res;
}

export async function refreshFromHubspot() {
  const sync = await syncFromHubspot();
  const res = await refresh();
  const count = (res.rows || []).length;
  const noun = count === 1 ? 'open follow-up' : 'open follow-ups';
  if (!sync.ok) return { ...res, syncError: sync.error || 'HubSpot sync is not available yet.', statusLine: '' };
  if (res.error) return { ...res, syncError: '', statusLine: '' };
  return { ...res, syncError: '', statusLine: `Updated just now · ${count} ${noun}` };
}

export function followUpCards(list, { now = new Date(), busyId = '', loggingId = '', onDone, onSnooze, onOpen, onLog, onSaveLog, onCancelLog } = {}) {
  const open = (list || []).filter((row) => (row.status || 'open') === 'open');
  if (!open.length) {
    return h('div', { class: 'card', id: 'followups-empty' },
      h('p', { id: 'followups-empty-text' }, 'No follow-ups due. Mark an estimate Presented to schedule one.'));
  }
  const box = h('div', { id: 'followups-list', class: 'page' });
  open.forEach((row) => {
    const bucket = dueBucket(row.due_at, now);
    const flag = bucket === 'overdue' ? 'Overdue' : bucket === 'today' ? 'Due today' : 'Upcoming';
    const when = formatPhoenix(row.due_at, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const phone = phoneOf(row);
    const call = telHref(phone);
    const busy = busyId === row.id;
    box.append(h('div', { class: 'card fu-card' + (bucket === 'overdue' ? ' overdue' : ''), id: 'followup-' + row.id },
      h('div', { class: 'row between wrap gap' },
        h('div', {},
          h('b', {}, nameOf(row)),
          isAdmin() && ownerOf(row) ? h('div', { class: 'fine' }, ownerOf(row)) : null,
          h('div', { class: 'muted' }, when),
          row.note ? h('p', { class: 'fine fu-note', id: 'followup-note-' + row.id }, row.note) : null,
          h('span', { class: 'pill' + (bucket === 'later' ? ' ph' : '') }, flag)),
        h('div', { class: 'li-price' }, h('b', {}, fmt(Number(totalOf(row)) || 0)))),
      h('div', { class: 'fu-actions' },
        call
          ? h('a', { class: 'btn primary', id: 'followup-call-' + row.id, href: call }, 'Call')
          : h('button', { type: 'button', class: 'btn', id: 'followup-call-' + row.id, disabled: true }, 'Call'),
        h('button', { type: 'button', class: 'btn', id: 'followup-open-' + row.id, onclick: () => onOpen?.(row) }, 'Open'),
        h('button', {
          type: 'button', class: 'btn', id: 'followup-done-' + row.id,
          disabled: busy ? true : null, onclick: () => onDone?.(row),
        }, busy ? 'Saving…' : 'Done'),
        h('button', {
          type: 'button', class: 'btn', id: 'followup-snooze-1-' + row.id,
          disabled: busy ? true : null, onclick: () => onSnooze?.(row, 1),
        }, 'Snooze 1 day'),
        h('button', {
          type: 'button', class: 'btn', id: 'followup-snooze-3-' + row.id,
          disabled: busy ? true : null, onclick: () => onSnooze?.(row, 3),
        }, 'Snooze 3 days'),
        h('button', {
          type: 'button', class: 'btn', id: 'followup-log-' + row.id,
          disabled: busy ? true : null, onclick: () => onLog?.(row),
        }, 'Log follow-up')),
      loggingId === row.id ? logFollowUpPanel({
        idPrefix: row.id,
        onCancel: () => onCancelLog?.(),
        onSave: (fields) => onSaveLog?.(row, fields),
      }) : null));
  });
  return box;
}

export function followUpsPage({ rows: list, refreshing = false, message = '', statusLine = '', busyId = '', loggingId = '', now, onRefresh, onDone, onSnooze, onOpen, onLog, onSaveLog, onCancelLog } = {}) {
  return h('div', { class: 'page', id: 'followups-page' },
    mineTabs('followups'),
    h('div', { class: 'row between wrap gap' },
      h('h1', {}, 'Follow-ups'),
      h('button', {
        type: 'button',
        class: 'btn',
        id: 'followups-refresh',
        disabled: refreshing ? true : null,
        'aria-busy': refreshing ? 'true' : 'false',
        onclick: onRefresh,
      }, refreshing ? 'Refreshing…' : 'Refresh')),
    h('p', { class: 'fine', id: 'followup-schedule' }, 'The first follow-up is the next business day after the estimate is shown. Then every 3 business days, until the deposit is paid or the customer says no. Snooze is 1 or 3 business days.'),
    message ? h('p', { class: 'warn', id: 'followups-error' }, message) : null,
    !message && statusLine ? h('p', { class: 'fine', id: 'followups-status' }, statusLine) : null,
    message ? null : followUpCards(list, { now, busyId, loggingId, onDone, onSnooze, onOpen, onLog, onSaveLog, onCancelLog }));
}

export async function render(root) {
  let busyId = '';
  let loggingId = '';
  let refreshing = false;
  let message = '';
  let statusLine = '';
  const wonUi = { confirm: false, busy: false, draft: null, estimate: null, row: null, fields: null };
  const draw = () => {
    root.replaceChildren(followUpsPage({
      rows,
      refreshing,
      message,
      statusLine,
      busyId,
      loggingId,
      onRefresh: async () => {
        if (refreshing) return;
        if (browserOffline()) {
          message = OFFLINE_MESSAGE;
          statusLine = '';
          draw();
          return;
        }
        refreshing = true;
        message = '';
        draw();
        const res = await refreshFromHubspot();
        refreshing = false;
        message = res.syncError || res.error || '';
        statusLine = message ? '' : (res.statusLine || '');
        draw();
      },
      onDone,
      onSnooze: (row, days) => onSnooze({ ...row, snoozeDays: days }),
      onOpen: openRow,
      onLog: (row) => { loggingId = loggingId === row.id ? '' : row.id; draw(); },
      onCancelLog: () => { loggingId = ''; draw(); },
      onSaveLog: async (row, fields) => {
        if (fields.outcome === 'Deposit paid') {
          const local = estimates.list().find((e) => e.remoteId === row.estimate_id || e.id === row.estimate_id);
          if (!local || !canMarkWon(local)) {
            message = 'Show the estimate before marking it won.';
            draw();
            return;
          }
          wonUi.confirm = true;
          wonUi.estimate = local;
          wonUi.row = row;
          wonUi.fields = fields;
          wonUi.draft = emptyWonDraft(totals(local).total);
          draw();
          return;
        }
        busyId = row.id;
        draw();
        const res = await submitLogFollowUp({
          followUpId: row.id,
          estimateId: row.estimate_id,
          type: fields.type,
          outcome: fields.outcome,
          note: fields.note,
        });
        busyId = '';
        if (!res.ok) {
          message = res.error || 'The follow-up was not logged.';
          statusLine = '';
          draw();
          return;
        }
        loggingId = '';
        statusLine = fields.outcome === 'Still deciding'
          ? nameOf(row) + ' logged. Next follow-up is in 3 business days.'
          : nameOf(row) + ' logged.';
        message = '';
        await refresh();
        draw();
      },
    }));
    if (wonUi.confirm && wonUi.estimate) {
      root.append(markWonModal({
        customer: wonUi.estimate.customer?.name,
        total: totals(wonUi.estimate).total,
        draft: wonUi.draft,
        busy: wonUi.busy,
        onDraft: (next) => { wonUi.draft = next; draw(); },
        onCancel: () => { wonUi.confirm = false; wonUi.draft = null; wonUi.estimate = null; wonUi.row = null; wonUi.fields = null; draw(); },
        onConfirm: async () => {
          if (wonUi.busy || !paymentReady(wonUi.draft || {})) return;
          wonUi.busy = true;
          draw();
          const row = wonUi.row;
          const fields = wonUi.fields || {};
          const res = await submitLogFollowUp({
            followUpId: row?.id,
            estimateId: row?.estimate_id,
            type: fields.type,
            outcome: fields.outcome,
            note: fields.note,
            payment: wonUi.draft,
          });
          wonUi.busy = false;
          if (!res.ok) {
            message = res.error || 'The follow-up was not logged.';
            draw();
            return;
          }
          closeLeadForEstimate(wonUi.estimate);
          wonUi.confirm = false;
          wonUi.draft = null;
          wonUi.estimate = null;
          wonUi.row = null;
          wonUi.fields = null;
          loggingId = '';
          statusLine = nameOf(row) + ' logged.';
          message = '';
          await refresh();
          draw();
        },
      }));
    }
  };
  function openRow(row) {
    const local = estimates.list().find((e) => e.remoteId === row.estimate_id || e.id === row.estimate_id);
    if (!local) {
      toast('Open Mine and refresh so this job downloads.');
      return;
    }
    estimates.open(local.id);
    location.hash = '#/estimate';
  }
  async function onDone(row) {
    busyId = row.id;
    draw();
    const res = await completeFollowUp(row.id);
    busyId = '';
    if (!res.ok) {
      message = res.error || 'The follow-up was not completed.';
      statusLine = '';
      draw();
      return;
    }
    statusLine = nameOf(row) + ' marked done';
    message = '';
    await refresh();
    draw();
  }
  async function onSnooze(row) {
    busyId = row.id;
    draw();
    const res = await snoozeFollowUp(row.id, row.snoozeDays || 1);
    busyId = '';
    if (!res.ok) {
      message = res.error || 'The follow-up was not snoozed.';
      statusLine = '';
      draw();
      return;
    }
    statusLine = nameOf(row) + ' snoozed ' + (row.snoozeDays === 3 ? '3 business days' : '1 business day');
    message = '';
    await refresh();
    draw();
  }
  if (!loaded) {
    if (browserOffline()) {
      message = OFFLINE_MESSAGE;
      loaded = true;
      lastError = message;
      draw();
      return;
    }
    root.replaceChildren(h('div', { class: 'page' }, h('h1', {}, 'Follow-ups'), h('p', { class: 'muted' }, 'Loading follow-ups…')));
    const res = await refresh();
    message = res.error || '';
    draw();
    return;
  }
  if (!message && lastError) message = lastError;
  draw();
}

registerAttention('followups', dueCount);
registerAttention('followupsLate', overdueCount);
