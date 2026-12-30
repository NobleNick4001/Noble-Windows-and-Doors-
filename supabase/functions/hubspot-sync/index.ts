// Finds an existing HubSpot contact and open deal for an estimate, or creates one.
// Preview mode only searches. Sync links a confident match (or the rep's choice)
// and attaches an estimate note. Secret: HUBSPOT_TOKEN. The app still saves locally
// when this function is not deployed.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  customerQuery, normEmail, parseName, phoneFormats, rankCandidates, resolveContactChoice, pickDeal,
} from './match.js';
import { firstFollowUpDue, followUpTitle, LOG_FOLLOW_UP_OUTCOMES, LOG_FOLLOW_UP_TYPES, logFollowUpPlan, loggedFollowUpNote, matchOwner, nextFollowUpAfterDone, presentedFollowUpNote, resolveTaskOwner, shouldCreateFollowUp } from './followup.js';
import { hubspotBodyAllowed, lostDealNote, snoozeDue } from '../_shared/assistant.js';
import { pullHubspot } from './pull.js';
import { backfillPresentedFollowUps } from './backfill-followups.js';
import { assignLead, invalidateLead, loseLeadDeal, pullUnassigned, pushLeadAppointment, retryLeadText } from './leads.js';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const CONTACT_PROPS = ['email', 'phone', 'mobilephone', 'firstname', 'lastname', 'address', 'zip', 'city'];
const DEAL_PROPS = ['dealname', 'amount', 'dealstage', 'pipeline', 'hs_is_closed', 'hs_is_closed_won', 'hs_lastmodifieddate'];

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
}

async function hubspot(token: string, path: string, init: RequestInit = {}) {
  const res = await fetch('https://api.hubapi.com' + path, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  let body: any = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = { raw: text }; }
  if (!res.ok) {
    const message = body?.message || body?.raw || res.statusText;
    throw new Error(`HubSpot ${res.status}: ${message}`);
  }
  return body;
}

async function recordAudit(admin: any, row: {
  actorId?: string | null; estimateId?: string | null; followUpId?: string | null;
  action: string; hubspotObject?: string | null; hubspotId?: string | null; detail?: Record<string, unknown>;
}) {
  try {
    const { error } = await admin.from('assistant_audit').insert({
      actor_id: row.actorId || null,
      estimate_id: row.estimateId || null,
      follow_up_id: row.followUpId || null,
      action: row.action,
      hubspot_object: row.hubspotObject || null,
      hubspot_id: row.hubspotId || null,
      detail: row.detail || {},
    });
    if (error) console.error('assistant_audit', error.message);
  } catch (err) {
    console.error('assistant_audit', err instanceof Error ? err.message : err);
  }
}

async function loggedWrite(admin: any, token: string, path: string, init: RequestInit, meta: {
  actorId?: string | null; estimateId?: string | null; followUpId?: string | null;
  action: string; hubspotObject?: string | null; hubspotId?: string | null; detail?: Record<string, unknown>;
}) {
  const method = String(init?.method || 'GET').toUpperCase();
  if (init?.body && !hubspotBodyAllowed(JSON.parse(String(init.body)))) {
    throw new Error('Refusing to send cost data to HubSpot');
  }
  try {
    const body = await hubspot(token, path, init);
    if (method !== 'GET') {
      await recordAudit(admin, {
        ...meta,
        hubspotId: meta.hubspotId || (body?.id ? String(body.id) : null),
        detail: { ...(meta.detail || {}), method, path, ok: true },
      });
    }
    return body;
  } catch (err) {
    if (method !== 'GET') {
      await recordAudit(admin, {
        ...meta,
        detail: {
          ...(meta.detail || {}),
          method,
          path,
          ok: false,
          error: err instanceof Error ? err.message : 'HubSpot write failed',
        },
      });
    }
    throw err;
  }
}

function chunks<T>(items: T[], size: number) {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

async function searchContacts(token: string, filterGroups: any[], limit = 20) {
  if (!filterGroups.length) return [];
  const found = await hubspot(token, '/crm/v3/objects/contacts/search', {
    method: 'POST',
    body: JSON.stringify({ filterGroups, properties: CONTACT_PROPS, limit }),
  });
  return found?.results || [];
}

async function gatherContacts(token: string, query: { name: string; email: string; phone: string; address: string }) {
  const map = new Map<string, any>();
  const add = (rows: any[]) => {
    for (const row of rows) if (row?.id && !map.has(String(row.id))) map.set(String(row.id), row);
  };
  const email = normEmail(query.email);
  if (email) {
    add(await searchContacts(token, [{ filters: [{ propertyName: 'email', operator: 'EQ', value: email }] }]));
  }
  for (const group of chunks(phoneFormats(query.phone), 5)) {
    add(await searchContacts(token, group.map((value) => ({ filters: [{ propertyName: 'phone', operator: 'EQ', value }] }))));
    add(await searchContacts(token, group.map((value) => ({ filters: [{ propertyName: 'mobilephone', operator: 'EQ', value }] }))));
  }
  const name = parseName(query.name);
  const lastNames = [...new Set([name.last, name.last ? name.last.replace(/\b\w/g, (c) => c.toUpperCase()) : ''].filter(Boolean))];
  for (const last of lastNames) {
    add(await searchContacts(token, [{ filters: [{ propertyName: 'lastname', operator: 'EQ', value: last }] }], 25));
  }
  return [...map.values()];
}

async function dealsForContact(token: string, contactId: string) {
  const assoc = await hubspot(token, `/crm/v4/objects/contacts/${contactId}/associations/deals`);
  const ids = (assoc?.results || []).map((r: any) => r.toObjectId || r.id).filter(Boolean).map(String);
  if (!ids.length) return [];
  const read = await hubspot(token, '/crm/v3/objects/deals/batch/read', {
    method: 'POST',
    body: JSON.stringify({
      properties: DEAL_PROPS,
      inputs: ids.slice(0, 50).map((id) => ({ id })),
    }),
  });
  return read?.results || [];
}

function openDealSummary(deals: any[]) {
  const pick = pickDeal({ deals });
  if (pick.action !== 'update') return null;
  const deal = deals.find((d) => String(d.id) === pick.dealId);
  const p = deal?.properties || {};
  return { id: pick.dealId, name: p.dealname || '', amount: p.amount || '', stage: p.dealstage || '' };
}

async function createContact(token: string, query: { name: string; email: string; phone: string; address: string }, audit: any) {
  const name = parseName(query.name);
  const properties: Record<string, string> = {};
  const email = normEmail(query.email);
  if (email) properties.email = email;
  if (query.phone) properties.phone = String(query.phone).trim();
  if (name.first) properties.firstname = name.first;
  if (name.last) properties.lastname = name.last;
  if (query.address) properties.address = String(query.address).trim();
  if (!Object.keys(properties).length) properties.firstname = 'Customer';
  return loggedWrite(audit.admin, token, '/crm/v3/objects/contacts', {
    method: 'POST',
    body: JSON.stringify({ properties }),
  }, { ...audit, action: 'contact.create', hubspotObject: 'contact' });
}

// Residential pipeline Closed Won, looked up from HubSpot portal 245683170.
const RESIDENTIAL_PIPELINE_ID = '2458003176';
const CLOSED_WON_STAGE_ID = '4066102990';

function phoenixCloseDate(iso?: string) {
  const at = iso ? new Date(iso) : new Date();
  const shifted = new Date(at.getTime() - 7 * 60 * 60 * 1000);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function moneyPlain(amount: unknown) {
  const n = Number(amount);
  const value = Number.isFinite(n) ? n : 0;
  const whole = Math.abs(value - Math.round(value)) < 0.001;
  return value.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

function wonDealNote({ amount, method, other, note, rep }: {
  amount?: unknown; method?: string; other?: string; note?: string; rep?: string;
}) {
  const how = String(method || '') === 'Other'
    ? (String(other || '').trim() || 'Other')
    : (String(method || '').trim() || 'payment');
  const extra = String(note || '').replace(/\s+/g, ' ').trim();
  const who = String(rep || '').trim() || 'a rep';
  const parts = [`Won – deposit ${moneyPlain(amount)} paid by ${how}`];
  if (extra) parts.push(extra);
  parts.push(`marked by ${who}`);
  return parts.join(' – ');
}

async function dealStage(token: string, event: string, pipelineHint?: string) {
  const pipelines = await hubspot(token, '/crm/v3/pipelines/deals');
  const list = pipelines?.results || [];
  const pipeline = (event === 'won' ? list.find((p: any) => p.id === RESIDENTIAL_PIPELINE_ID) : null)
    || list.find((p: any) => p.id === pipelineHint)
    || list.find((p: any) => p.id === 'default')
    || list[0];
  const stages = pipeline?.stages || [];
  const label = (s: any) => String(s.label || '');
  let stage = null;
  // Marking won closes the deal. Signing the agreement does not.
  if (event === 'won') {
    stage = stages.find((s: any) => s.id === CLOSED_WON_STAGE_ID)
      || stages.find((s: any) => /closed\s*won/i.test(label(s)) || s.id === 'closedwon');
  } else if (event === 'lost') {
    stage = stages.find((s: any) => /closed\s*lost/i.test(label(s)) || s.id === 'closedlost');
  } else {
    stage = stages.find((s: any) => /presentation/i.test(label(s)))
      || stages.find((s: any) => /appointment/i.test(label(s)))
      || stages.find((s: any) => s.id === 'presentationscheduled' || s.id === 'appointmentscheduled');
  }
  const fallbackId = event === 'won' ? CLOSED_WON_STAGE_ID : event === 'lost' ? 'closedlost' : 'presentationscheduled';
  const fallbackLabel = event === 'won' ? 'Closed Won' : event === 'lost' ? 'Closed Lost' : 'Presentation Scheduled';
  return {
    pipelineId: pipeline?.id || (event === 'won' ? RESIDENTIAL_PIPELINE_ID : 'default'),
    stageId: stage?.id || fallbackId,
    stageLabel: stage?.label || fallbackLabel,
  };
}

function noteBody(estimate: any, event: string, flag: any[]) {
  const doc = estimate.document || {};
  const lines = doc.lines || [];
  const windows = lines.reduce((n: number, line: any) => n + (Number(line?.qty) > 0 ? Number(line.qty) : 1), 0);
  const totalNum = Number(estimate.total_amount);
  const total = Number.isFinite(totalNum) ? `$${totalNum.toFixed(2)}` : '';
  const cents = Number.isFinite(totalNum) ? Math.round(totalNum * 100) : null;
  const depositCents = cents == null ? null : Math.round(cents * 60 / 100);
  const linesOut = [
    `Estimate ${doc.number || estimate.id} ${event}`,
    `Customer: ${estimate.customer_name || ''}`,
    `Phone: ${estimate.customer_phone || ''}`,
    `Email: ${estimate.customer_email || ''}`,
    `Address: ${estimate.customer_address || ''}`,
    `Windows: ${windows}`,
    `Total: ${total}`,
  ];
  if (depositCents != null && cents != null) {
    linesOut.push(`Deposit (60%): $${(depositCents / 100).toFixed(2)}`);
    linesOut.push(`Final (40%): $${((cents - depositCents) / 100).toFixed(2)}`);
  }
  const extraPct = Number(doc.percentDiscount);
  if (extraPct > 0) linesOut.push(`Additional materials discount: ${Math.min(extraPct, 10)}%`);
  if (flag?.length) {
    linesOut.push('Possible matching contacts were not linked:');
    for (const match of flag) linesOut.push(`- ${match.name || 'Unnamed'} · ${match.phone || ''} · ${match.email || ''}`);
  }
  return linesOut.join('\n');
}

async function attachNote(token: string, dealId: string, body: string, audit: any) {
  const note = await loggedWrite(audit.admin, token, '/crm/v3/objects/notes', {
    method: 'POST',
    body: JSON.stringify({
      properties: { hs_timestamp: new Date().toISOString(), hs_note_body: body },
    }),
  }, { ...audit, action: 'note.create', hubspotObject: 'note' });
  if (note?.id) {
    await loggedWrite(audit.admin, token, `/crm/v4/objects/notes/${note.id}/associations/default/deals/${dealId}`, {
      method: 'PUT',
      body: '{}',
    }, { ...audit, action: 'association.write', hubspotObject: 'note', hubspotId: String(note.id), detail: { dealId } });
  }
  return note?.id || null;
}

async function createFollowUp(token: string, { contactId, dealId, title, due, ownerId, ownerEmail }: {
  contactId: string; dealId: string; title: string; due: string; ownerId?: string | null; ownerEmail: string;
}, audit: any) {
  let resolved = String(ownerId || '').trim() || null;
  if (!resolved && ownerEmail) {
    const found = await hubspot(token, '/crm/v3/owners/?email=' + encodeURIComponent(ownerEmail) + '&limit=10');
    const owner = matchOwner(found?.results || [], ownerEmail);
    resolved = owner?.id ? String(owner.id) : null;
  }
  const properties: Record<string, string> = {
    hs_task_subject: title,
    hs_task_status: 'NOT_STARTED',
    hs_task_priority: 'MEDIUM',
    hs_task_type: 'TODO',
    hs_timestamp: due,
  };
  if (resolved) properties.hubspot_owner_id = resolved;
  const task = await loggedWrite(audit.admin, token, '/crm/v3/objects/tasks', {
    method: 'POST',
    body: JSON.stringify({ properties }),
  }, { ...audit, action: 'task.create', hubspotObject: 'task', detail: { ownerSource: ownerId ? 'profile' : 'email' } });
  const taskId = task?.id ? String(task.id) : '';
  if (taskId && contactId) {
    await loggedWrite(audit.admin, token, `/crm/v4/objects/tasks/${taskId}/associations/default/contacts/${contactId}`, {
      method: 'PUT',
      body: '{}',
    }, { ...audit, action: 'association.write', hubspotObject: 'task', hubspotId: taskId, detail: { contactId } });
  }
  if (taskId && dealId) {
    await loggedWrite(audit.admin, token, `/crm/v4/objects/tasks/${taskId}/associations/default/deals/${dealId}`, {
      method: 'PUT',
      body: '{}',
    }, { ...audit, action: 'association.write', hubspotObject: 'task', hubspotId: taskId, detail: { dealId } });
  }
  return { id: taskId || null, ownerId: resolved };
}

async function taskOwnerFor(token: string, admin: any, ownerProfileId: string) {
  const { data: owner } = await admin.from('profiles').select('email, hubspot_owner_id').eq('id', ownerProfileId).maybeSingle();
  let owners: any[] = [];
  const stored = String(owner?.hubspot_owner_id || '').trim();
  if (!stored && owner?.email) {
    const found = await hubspot(token, '/crm/v3/owners/?email=' + encodeURIComponent(owner.email) + '&limit=10');
    owners = found?.results || [];
  }
  return {
    email: owner?.email || '',
    resolved: resolveTaskOwner({ hubspotOwnerId: owner?.hubspot_owner_id, owners, email: owner?.email || '' }),
  };
}

async function ensureFollowUp(admin: any, token: string, estimate: any, contactId: string, dealId: string, actorId: string) {
  const { data: existing, error: readErr } = await admin.from('follow_ups')
    .select('id, hubspot_task_id, due_at, status, note')
    .eq('estimate_id', estimate.id)
    .eq('status', 'open')
    .maybeSingle();
  if (readErr) return { taskId: null, taskDue: null, taskError: readErr.message, existing: false };
  if (existing && !shouldCreateFollowUp(existing)) {
    return { taskId: existing.hubspot_task_id, taskDue: existing.due_at, taskError: null, existing: true };
  }
  const taskDue = firstFollowUpDue(new Date());
  const title = followUpTitle(estimate.customer_name, estimate.total_amount);
  const owner = await taskOwnerFor(token, admin, estimate.owner_id);
  const audit = { admin, actorId, estimateId: estimate.id };
  try {
    const task = await createFollowUp(token, {
      contactId: String(contactId),
      dealId: String(dealId),
      title,
      due: taskDue,
      ownerId: owner.resolved.ownerId,
      ownerEmail: owner.email,
    }, audit);
    const note = presentedFollowUpNote(estimate);
    const row = {
      estimate_id: estimate.id,
      owner_id: estimate.owner_id,
      hubspot_task_id: task.id,
      due_at: taskDue,
      status: 'open',
      note,
    };
    const saved = existing
      ? await admin.from('follow_ups').update({
        hubspot_task_id: task.id,
        due_at: taskDue,
        ...(String(existing.note || '').trim() ? {} : { note }),
      }).eq('id', existing.id)
      : await admin.from('follow_ups').insert(row);
    if (saved.error) return { taskId: task.id, taskDue, taskError: saved.error.message, existing: false };
    return { taskId: task.id, taskDue, taskError: null, existing: false };
  } catch (err) {
    return { taskId: null, taskDue, taskError: err instanceof Error ? err.message : 'Follow-up task was not created', existing: false };
  }
}

async function completeFollowUp(admin: any, token: string, user: any, profile: any, payload: any) {
  const id = String(payload.followUpId || '');
  if (!id) return json(400, { ok: false, error: 'followUpId is required' });
  const { data: row, error } = await admin.from('follow_ups').select('*').eq('id', id).maybeSingle();
  if (error) return json(500, { ok: false, error: error.message });
  if (!row) return json(404, { ok: false, error: 'Follow-up not found' });
  if (row.owner_id !== user.id && profile?.role !== 'admin') return json(403, { ok: false, error: 'Not your follow-up' });
  if (row.status !== 'open') return json(200, { ok: true, already: true, status: row.status });
  const audit = { admin, actorId: user.id, estimateId: row.estimate_id, followUpId: row.id };
  if (row.hubspot_task_id) {
    try {
      await loggedWrite(admin, token, `/crm/v3/objects/tasks/${row.hubspot_task_id}`, {
        method: 'PATCH',
        body: JSON.stringify({ properties: { hs_task_status: 'COMPLETED' } }),
      }, { ...audit, action: 'task.complete', hubspotObject: 'task', hubspotId: String(row.hubspot_task_id) });
    } catch (err) {
      return json(502, { ok: false, error: err instanceof Error ? err.message : 'HubSpot task was not completed' });
    }
  } else {
    await recordAudit(admin, { ...audit, action: 'task.complete', detail: { hubspot: 'none', ok: true } });
  }
  const completedAt = new Date().toISOString();
  const { error: saveErr } = await admin.from('follow_ups').update({ status: 'done', completed_at: completedAt }).eq('id', row.id);
  if (saveErr) return json(500, { ok: false, error: saveErr.message });
  const { data: estimate } = row.estimate_id
    ? await admin.from('estimates').select('id, owner_id, status, won_at, lost_at, deleted_at, deposit_paid_at, customer_name, total_amount, hubspot_contact_id, hubspot_deal_id, presented_at, document').eq('id', row.estimate_id).maybeSingle()
    : { data: null };
  const plan = nextFollowUpAfterDone(estimate, new Date(completedAt));
  let nextDue: string | null = null;
  if (plan.schedule && estimate?.id) {
    nextDue = plan.due;
    const owner = await taskOwnerFor(token, admin, estimate.owner_id || row.owner_id);
    let taskId: string | null = null;
    try {
      const task = await createFollowUp(token, {
        contactId: String(estimate.hubspot_contact_id || ''),
        dealId: String(estimate.hubspot_deal_id || ''),
        title: followUpTitle(estimate.customer_name, estimate.total_amount),
        due: nextDue,
        ownerId: owner.resolved.ownerId,
        ownerEmail: owner.email,
      }, audit);
      taskId = task.id;
    } catch {
      taskId = null;
    }
    await admin.from('follow_ups').insert({
      estimate_id: estimate.id,
      owner_id: estimate.owner_id || row.owner_id,
      hubspot_task_id: taskId,
      due_at: nextDue,
      status: 'open',
      note: 'Next follow-up, 3 business days after the last call.',
    });
  }
  return json(200, { ok: true, status: 'done', completed_at: completedAt, next_due: nextDue });
}

async function finishOpenFollowUp(admin: any, token: string, user: any, row: any, note: string, completedAt: string) {
  const audit = { admin, actorId: user.id, estimateId: row.estimate_id, followUpId: row.id };
  if (row.hubspot_task_id) {
    try {
      await loggedWrite(admin, token, `/crm/v3/objects/tasks/${row.hubspot_task_id}`, {
        method: 'PATCH',
        body: JSON.stringify({ properties: { hs_task_status: 'COMPLETED' } }),
      }, { ...audit, action: 'task.complete', hubspotObject: 'task', hubspotId: String(row.hubspot_task_id) });
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'HubSpot task was not completed' };
    }
  }
  const { error } = await admin.from('follow_ups').update({ status: 'done', completed_at: completedAt, note }).eq('id', row.id);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

async function scheduleNextFollowUp(admin: any, token: string, user: any, estimate: any, due: string, note: string) {
  const owner = await taskOwnerFor(token, admin, estimate.owner_id);
  const audit = { admin, actorId: user.id, estimateId: estimate.id };
  let taskId: string | null = null;
  try {
    const task = await createFollowUp(token, {
      contactId: String(estimate.hubspot_contact_id || ''),
      dealId: String(estimate.hubspot_deal_id || ''),
      title: followUpTitle(estimate.customer_name, estimate.total_amount),
      due,
      ownerId: owner.resolved.ownerId,
      ownerEmail: owner.email,
    }, audit);
    taskId = task.id;
  } catch {
    taskId = null;
  }
  const { error } = await admin.from('follow_ups').insert({
    estimate_id: estimate.id,
    owner_id: estimate.owner_id,
    hubspot_task_id: taskId,
    due_at: due,
    status: 'open',
    note,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true, due };
}

async function logFollowUp(admin: any, token: string, user: any, profile: any, payload: any) {
  const type = String(payload.type || '');
  const outcome = String(payload.outcome || '');
  if (!LOG_FOLLOW_UP_TYPES.includes(type)) return json(400, { ok: false, error: 'Choose how you followed up.' });
  if (!LOG_FOLLOW_UP_OUTCOMES.includes(outcome)) return json(400, { ok: false, error: 'Choose how it went.' });
  const at = new Date();
  const note = loggedFollowUpNote({ type, note: payload.note, at });
  const followUpId = String(payload.followUpId || '');
  let estimateId = String(payload.estimateId || '');
  let openRow: any = null;
  if (followUpId) {
    const { data, error } = await admin.from('follow_ups').select('*').eq('id', followUpId).maybeSingle();
    if (error) return json(500, { ok: false, error: error.message });
    if (!data) return json(404, { ok: false, error: 'Follow-up not found' });
    if (data.owner_id !== user.id && profile?.role !== 'admin') return json(403, { ok: false, error: 'Not your follow-up' });
    if (data.status === 'open') openRow = data;
    estimateId = estimateId || data.estimate_id;
  }
  if (!estimateId) return json(400, { ok: false, error: 'This lead has no estimate yet.' });
  const { data: estimate, error: estErr } = await admin.from('estimates').select('id, owner_id, status, won_at, lost_at, deleted_at, deposit_paid_at, customer_name, total_amount, hubspot_contact_id, hubspot_deal_id').eq('id', estimateId).maybeSingle();
  if (estErr) return json(500, { ok: false, error: estErr.message });
  if (!estimate || estimate.deleted_at) return json(404, { ok: false, error: 'Estimate not found' });
  if (estimate.owner_id !== user.id && profile?.role !== 'admin') return json(403, { ok: false, error: 'Not your estimate' });
  if (!openRow) {
    const { data: existing } = await admin.from('follow_ups').select('*').eq('estimate_id', estimateId).eq('status', 'open').maybeSingle();
    if (existing) {
      if (existing.owner_id !== user.id && profile?.role !== 'admin') return json(403, { ok: false, error: 'Not your follow-up' });
      openRow = existing;
    }
  }
  const plan = logFollowUpPlan({ outcome, hasOpen: !!openRow, estimate, at });
  if (!plan.ok) return json(400, { ok: false, error: plan.error });
  const completedAt = at.toISOString();
  if (openRow && plan.markOpenDone) {
    const closed = await finishOpenFollowUp(admin, token, user, openRow, note, completedAt);
    if (!closed.ok) return json(502, { ok: false, error: closed.error });
  } else if (plan.insertDone) {
    const { error } = await admin.from('follow_ups').insert({
      estimate_id: estimate.id,
      owner_id: estimate.owner_id,
      due_at: completedAt,
      status: 'done',
      completed_at: completedAt,
      note,
    });
    if (error) return json(500, { ok: false, error: error.message });
  }
  let nextDue: string | null = null;
  if (plan.scheduleNext && plan.due) {
    const next = await scheduleNextFollowUp(admin, token, user, estimate, plan.due, note);
    if (!next.ok) return json(500, { ok: false, error: next.error });
    nextDue = plan.due;
  }
  return json(200, { ok: true, note, next_due: nextDue, sale: plan.sale, completed_at: completedAt });
}

async function loseEstimate(admin: any, token: string, user: any, estimate: any) {
  const audit = { admin, actorId: user.id, estimateId: estimate.id };
  let stageLabel: string | null = null;
  if (estimate.hubspot_deal_id) {
    try {
      const read = await hubspot(token, `/crm/v3/objects/deals/${estimate.hubspot_deal_id}?properties=pipeline,dealstage`);
      const stage = await dealStage(token, 'lost', read?.properties?.pipeline);
      await loggedWrite(admin, token, `/crm/v3/objects/deals/${estimate.hubspot_deal_id}`, {
        method: 'PATCH',
        body: JSON.stringify({ properties: { pipeline: stage.pipelineId, dealstage: stage.stageId } }),
      }, { ...audit, action: 'deal.lost', hubspotObject: 'deal', hubspotId: String(estimate.hubspot_deal_id), detail: { stage: stage.stageLabel } });
      stageLabel = stage.stageLabel;
    } catch (err) {
      return json(502, { ok: false, error: err instanceof Error ? err.message : 'HubSpot deal was not moved' });
    }
  } else {
    await recordAudit(admin, { ...audit, action: 'deal.lost', hubspotObject: 'deal', detail: { skipped: 'no deal', ok: true } });
  }
  if (estimate.hubspot_deal_id) {
    try {
      const { data: owner } = await admin.from('profiles').select('full_name, email').eq('id', estimate.owner_id).maybeSingle();
      const doc = estimate.document || {};
      const note = lostDealNote({
        repName: owner?.full_name || owner?.email || '',
        presentedAt: estimate.presented_at,
        total: estimate.total_amount,
        lines: doc.lines || estimate.lines || [],
      });
      await attachNote(token, String(estimate.hubspot_deal_id), note, audit);
    } catch {
      // The stage change already succeeded. The note error is in assistant_audit.
    }
  }
  const lostAt = new Date().toISOString();
  const { error: saveErr } = await admin.from('estimates').update({ status: 'lost', lost_at: lostAt }).eq('id', estimate.id);
  if (saveErr) return json(500, { ok: false, error: saveErr.message });
  const { data: openRows } = await admin.from('follow_ups').select('id, hubspot_task_id').eq('estimate_id', estimate.id).eq('status', 'open');
  for (const row of openRows || []) {
    if (row.hubspot_task_id) {
      try {
        await loggedWrite(admin, token, `/crm/v3/objects/tasks/${row.hubspot_task_id}`, {
          method: 'PATCH',
          body: JSON.stringify({ properties: { hs_task_status: 'COMPLETED' } }),
        }, { ...audit, followUpId: row.id, action: 'task.complete', hubspotObject: 'task', hubspotId: String(row.hubspot_task_id), detail: { reason: 'lost' } });
      } catch {
        // loggedWrite already stored the failed HubSpot write. The follow-up is still closed locally.
      }
    }
    await admin.from('follow_ups').update({ status: 'canceled' }).eq('id', row.id);
    await recordAudit(admin, { ...audit, followUpId: row.id, action: 'followup.cancel', detail: { reason: 'lost', ok: true } });
  }
  return json(200, { ok: true, event: 'lost', stage: stageLabel, lost_at: lostAt });
}

async function moveDeal(admin, token, user, estimate, event) {
  const audit = { admin, actorId: user.id, estimateId: estimate.id };
  if (!estimate.hubspot_deal_id) {
    await recordAudit(admin, { ...audit, action: event === 'won' ? 'deal.won' : 'deal.reopen', detail: { skipped: 'no deal', ok: true } });
    return { stageLabel: null };
  }
  const read = await hubspot(token, `/crm/v3/objects/deals/${estimate.hubspot_deal_id}?properties=pipeline,dealstage`);
  const stage = await dealStage(token, event, read?.properties?.pipeline);
  const properties: Record<string, string> = { pipeline: stage.pipelineId, dealstage: stage.stageId };
  if (event === 'won') {
    const day = phoenixCloseDate(estimate.won_at || estimate.document?.wonAt);
    properties.closedate = `${day}T07:00:00.000Z`;
  }
  await loggedWrite(admin, token, `/crm/v3/objects/deals/${estimate.hubspot_deal_id}`, {
    method: 'PATCH',
    body: JSON.stringify({ properties }),
  }, { ...audit, action: event === 'won' ? 'deal.won' : 'deal.reopen', hubspotObject: 'deal', hubspotId: String(estimate.hubspot_deal_id), detail: { stage: stage.stageLabel } });
  return { stageLabel: stage.stageLabel };
}

async function winEstimate(admin: any, token: string, user: any, estimate: any, payload: any = {}) {
  const doc = estimate.document || {};
  const amount = payload.amountPaid ?? doc.amountPaid ?? estimate.amount_paid;
  const method = payload.paymentMethod || doc.paymentMethod || estimate.payment_method || '';
  const other = payload.paymentMethodOther || doc.paymentMethodOther || '';
  const note = payload.paymentNote || doc.paymentNote || estimate.payment_note || '';
  const wonAt = payload.wonAt || doc.wonAt || estimate.won_at || new Date().toISOString();
  estimate.won_at = wonAt;
  let stageLabel = null;
  try {
    const moved = await moveDeal(admin, token, user, estimate, 'won');
    stageLabel = moved.stageLabel;
  } catch (err) {
    return json(502, { ok: false, error: err instanceof Error ? err.message : 'HubSpot deal was not moved' });
  }
  if (estimate.hubspot_deal_id) {
    try {
      const { data: owner } = await admin.from('profiles').select('full_name, email').eq('id', user.id).maybeSingle();
      const body = wonDealNote({
        amount,
        method,
        other,
        note,
        rep: payload.wonBy || doc.wonBy || owner?.full_name || owner?.email || '',
      });
      await attachNote(token, String(estimate.hubspot_deal_id), body, { admin, actorId: user.id, estimateId: estimate.id });
    } catch {
      // The stage change already succeeded. The note error is in assistant_audit.
    }
  }
  const paymentMethod = method === 'Other' && other ? `Other: ${other}` : method;
  const wonOn = phoenixCloseDate(wonAt);
  const full = {
    status: 'won',
    won_at: wonAt,
    deposit_paid_at: wonAt,
    amount_paid: Number.isFinite(Number(amount)) ? Number(amount) : null,
    payment_method: paymentMethod || null,
    payment_note: note || null,
    won_by: user.id,
    won_on: wonOn,
  };
  const { error } = await admin.from('estimates').update(full).eq('id', estimate.id);
  if (error) {
    const retry = await admin.from('estimates').update({ status: 'won', won_at: wonAt, deposit_paid_at: wonAt }).eq('id', estimate.id);
    if (retry.error) {
      const last = await admin.from('estimates').update({ status: 'won', won_at: wonAt }).eq('id', estimate.id);
      if (last.error) return json(500, { ok: false, error: last.error.message });
    }
  }
  const { data: openRows } = await admin.from('follow_ups').select('id, hubspot_task_id').eq('estimate_id', estimate.id).eq('status', 'open');
  for (const row of openRows || []) {
    if (row.hubspot_task_id) {
      try {
        await loggedWrite(admin, token, `/crm/v3/objects/tasks/${row.hubspot_task_id}`, {
          method: 'PATCH',
          body: JSON.stringify({ properties: { hs_task_status: 'COMPLETED' } }),
        }, { admin, actorId: user.id, estimateId: estimate.id, followUpId: row.id, action: 'task.complete', hubspotObject: 'task', hubspotId: String(row.hubspot_task_id), detail: { reason: 'deposit' } });
      } catch { /* the follow-up is still closed locally */ }
    }
    await admin.from('follow_ups').update({ status: 'canceled' }).eq('id', row.id);
  }
  return json(200, { ok: true, event: 'won', stage: stageLabel, won_at: wonAt });
}

async function reopenEstimate(admin, token, user, profile, estimate) {
  if (profile?.role !== 'admin') return json(403, { ok: false, error: 'Only an admin can reopen an estimate' });
  let stageLabel = null;
  try {
    const moved = await moveDeal(admin, token, user, estimate, 'presented');
    stageLabel = moved.stageLabel;
  } catch (err) {
    return json(502, { ok: false, error: err instanceof Error ? err.message : 'HubSpot deal was not moved' });
  }
  const { error } = await admin.from('estimates').update({ status: 'presented', won_at: null, lost_at: null }).eq('id', estimate.id);
  if (error) return json(500, { ok: false, error: error.message });
  return json(200, { ok: true, event: 'reopen', stage: stageLabel });
}

async function snoozeFollowUp(admin, token, user, profile, payload) {
  const id = String(payload.followUpId || '');
  if (!id) return json(400, { ok: false, error: 'followUpId is required' });
  const { data: row, error } = await admin.from('follow_ups').select('*').eq('id', id).maybeSingle();
  if (error) return json(500, { ok: false, error: error.message });
  if (!row) return json(404, { ok: false, error: 'Follow-up not found' });
  if (row.owner_id !== user.id && profile?.role !== 'admin') return json(403, { ok: false, error: 'Not your follow-up' });
  const days = Number(payload.days) === 3 ? 3 : 1;
  const due = snoozeDue(new Date(), days);
  if (row.hubspot_task_id) {
    await loggedWrite(admin, token, `/crm/v3/objects/tasks/${row.hubspot_task_id}`, {
      method: 'PATCH',
      body: JSON.stringify({ properties: { hs_timestamp: due } }),
    }, { admin, actorId: user.id, estimateId: row.estimate_id, followUpId: row.id, action: 'task.snooze', hubspotObject: 'task', hubspotId: String(row.hubspot_task_id) });
  }
  const { error: saveErr } = await admin.from('follow_ups').update({ due_at: due }).eq('id', row.id);
  if (saveErr) return json(500, { ok: false, error: saveErr.message });
  return json(200, { ok: true, due_at: due });
}

async function logNote(admin, token, user, profile, payload) {
  const text = String(payload.note || '').trim();
  if (!text) return json(400, { ok: false, error: 'A note is required' });
  const leadId = String(payload.leadId || '');
  if (leadId) {
    const { data: lead, error: leadErr } = await admin.from('leads').select('id, owner_id, name, notes, hubspot_contact_id, hubspot_deal_id').eq('id', leadId).maybeSingle();
    if (leadErr) return json(500, { ok: false, error: leadErr.message });
    if (!lead) return json(404, { ok: false, error: 'Lead not found' });
    if (profile?.role !== 'admin' && lead.owner_id !== user.id) return json(403, { ok: false, error: 'Not your lead' });
    const contactId = String(lead.hubspot_contact_id || '');
    const dealId = String(lead.hubspot_deal_id || '');
    if (!contactId && !dealId) return json(400, { ok: false, error: 'There is no HubSpot record to attach this note to' });
    const audit = { admin, actorId: user.id, estimateId: null };
    const note = await loggedWrite(admin, token, '/crm/v3/objects/notes', {
      method: 'POST',
      body: JSON.stringify({ properties: { hs_timestamp: new Date().toISOString(), hs_note_body: text } }),
    }, { ...audit, action: 'note.create', hubspotObject: 'note', detail: { leadId } });
    const noteId = note?.id ? String(note.id) : '';
    if (noteId && contactId) {
      await loggedWrite(admin, token, `/crm/v4/objects/notes/${noteId}/associations/default/contacts/${contactId}`, {
        method: 'PUT', body: '{}',
      }, { ...audit, action: 'association.write', hubspotObject: 'note', hubspotId: noteId, detail: { contactId } });
    }
    if (noteId && dealId) {
      await loggedWrite(admin, token, `/crm/v4/objects/notes/${noteId}/associations/default/deals/${dealId}`, {
        method: 'PUT', body: '{}',
      }, { ...audit, action: 'association.write', hubspotObject: 'note', hubspotId: noteId, detail: { dealId } });
    }
    const prev = String(lead.notes || '').trim();
    const combined = (prev ? `${prev}\n` : '') + text;
    await admin.from('leads').update({ notes: combined.slice(0, 2000) }).eq('id', lead.id);
    return json(200, { ok: true, note: combined.slice(0, 2000) });
  }
  const estimateId = String(payload.estimateId || '');
  let dealId = String(payload.hubspotId || '');
  let object = String(payload.hubspotObject || 'deal');
  let ownerId = user.id;
  if (estimateId) {
    const { data: estimate, error } = await admin.from('estimates').select('id, owner_id, hubspot_deal_id, deleted_at').eq('id', estimateId).maybeSingle();
    if (error) return json(500, { ok: false, error: error.message });
    if (!estimate || estimate.deleted_at) return json(404, { ok: false, error: 'Estimate not found' });
    if (estimate.owner_id !== user.id && profile?.role !== 'admin') return json(403, { ok: false, error: 'Not your estimate' });
    dealId = String(estimate.hubspot_deal_id || '');
    object = 'deal';
    ownerId = estimate.owner_id;
  } else if (profile?.role !== 'admin' && payload.ownerId && payload.ownerId !== user.id) {
    return json(403, { ok: false, error: 'Not your lead' });
  }
  if (!dealId) return json(400, { ok: false, error: 'There is no HubSpot record to attach this note to' });
  const audit = { admin, actorId: user.id, estimateId: estimateId || null };
  if (object === 'deal') await attachNote(token, dealId, text, audit);
  else {
    await loggedWrite(admin, token, '/crm/v3/objects/notes', {
      method: 'POST',
      body: JSON.stringify({ properties: { hs_timestamp: new Date().toISOString(), hs_note_body: text } }),
    }, { ...audit, action: 'note.create', hubspotObject: 'note', detail: { ownerId } });
  }
  return json(200, { ok: true });
}

async function pushAppointment(admin, token, user, profile, payload) {
  const estimateId = String(payload.estimateId || '');
  const { data: estimate, error } = await admin.from('estimates').select('*').eq('id', estimateId).maybeSingle();
  if (error) return json(500, { ok: false, error: error.message });
  if (!estimate || estimate.deleted_at) return json(404, { ok: false, error: 'Estimate not found' });
  if (estimate.owner_id !== user.id && profile?.role !== 'admin') return json(403, { ok: false, error: 'Not your estimate' });
  const { data: owner } = await admin.from('profiles').select('hubspot_owner_id').eq('id', estimate.owner_id).maybeSingle();
  const start = new Date().toISOString();
  const properties = {
    hs_meeting_title: `Appointment: ${estimate.customer_name || 'Customer'}`,
    hs_meeting_start_time: start,
    hs_timestamp: start,
  };
  if (owner?.hubspot_owner_id) properties.hubspot_owner_id = String(owner.hubspot_owner_id);
  const meeting = await loggedWrite(admin, token, '/crm/v3/objects/meetings', {
    method: 'POST',
    body: JSON.stringify({ properties }),
  }, { admin, actorId: user.id, estimateId, action: 'meeting.create', hubspotObject: 'meeting' });
  const meetingId = meeting?.id ? String(meeting.id) : null;
  if (meetingId && estimate.hubspot_deal_id) {
    await loggedWrite(admin, token, `/crm/v4/objects/meetings/${meetingId}/associations/default/deals/${estimate.hubspot_deal_id}`, {
      method: 'PUT',
      body: '{}',
    }, { admin, actorId: user.id, estimateId, action: 'association.write', hubspotObject: 'meeting', hubspotId: meetingId });
  }
  if (meetingId) {
    await admin.from('appointments').update({ hubspot_meeting_id: meetingId }).eq('estimate_id', estimateId).eq('source', 'app').is('hubspot_meeting_id', null);
  }
  return json(200, { ok: true, hubspot_meeting_id: meetingId });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json(405, { ok: false, error: 'POST only' });

  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const token = Deno.env.get('HUBSPOT_TOKEN') ?? '';
  if (!url || !serviceKey) return json(500, { ok: false, error: 'Supabase service role is not available' });
  if (!token) return json(500, { ok: false, error: 'HUBSPOT_TOKEN is not set' });

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!jwt) return json(401, { ok: false, error: 'Sign in required' });
  const { data: userData, error: userErr } = await admin.auth.getUser(jwt);
  const user = userData?.user;
  if (userErr || !user) return json(401, { ok: false, error: 'Sign in required' });

  let payload: any = {};
  try { payload = await req.json(); } catch { return json(400, { ok: false, error: 'Expected JSON' }); }
  const { data: profile } = await admin.from('profiles').select('id, role, email, full_name, hubspot_owner_id').eq('id', user.id).maybeSingle();
  if (payload.action === 'complete-followup') return completeFollowUp(admin, token, user, profile, payload);
  if (payload.action === 'log-followup') return logFollowUp(admin, token, user, profile, payload);
  if (payload.action === 'snooze-followup') return snoozeFollowUp(admin, token, user, profile, payload);
  if (payload.action === 'log-note') return logNote(admin, token, user, profile, payload);
  if (payload.action === 'push-appointment') return pushAppointment(admin, token, user, profile, payload);
  if (payload.action === 'pull-unassigned' || payload.action === 'assign-lead' || payload.action === 'retry-lead-text' || payload.action === 'lead-appointment' || payload.action === 'lead-lost' || payload.action === 'lead-invalid') {
    const env = {
      QUO_API_KEY: Deno.env.get('QUO_API_KEY') ?? '',
      QUO_FROM_NUMBER: Deno.env.get('QUO_FROM_NUMBER') ?? '',
    };
    try {
      if (payload.action === 'pull-unassigned') {
        if (profile?.role !== 'admin') return json(403, { ok: false, error: 'Only an admin can refresh leads.' });
        const summary = await pullUnassigned({
          admin,
          token,
          inboxOwnerId: Deno.env.get('HUBSPOT_INBOX_OWNER_ID') ?? '',
          stageLabel: Deno.env.get('HUBSPOT_INBOX_STAGE_LABEL') ?? '',
        });
        return json(summary.ok ? 200 : 502, summary);
      }
      if (payload.action === 'assign-lead') {
        const result = await assignLead({ admin, token, actor: profile, leadId: String(payload.leadId || ''), repId: String(payload.repId || ''), env });
        return json(result.status || 200, result);
      }
      if (payload.action === 'retry-lead-text') {
        const result = await retryLeadText({ admin, actor: profile, leadId: String(payload.leadId || ''), env });
        return json(result.status || 200, result);
      }
      if (payload.action === 'lead-appointment') {
        const result = await pushLeadAppointment({ admin, token, actor: profile, leadId: String(payload.leadId || '') });
        return json(result.status || 200, result);
      }
      if (payload.action === 'lead-invalid') {
        const result = await invalidateLead({
          admin,
          token,
          actor: profile,
          leadId: String(payload.leadId || ''),
          reason: payload.reason,
        });
        return json(result.status || 200, result);
      }
      const result = await loseLeadDeal({ admin, token, actor: profile, leadId: String(payload.leadId || '') });
      return json(result.status || 200, result);
    } catch (err) {
      return json(502, { ok: false, error: err instanceof Error ? err.message : 'Lead request failed' });
    }
  }
  if (payload.action === 'pull') {
    const profiles = profile?.role === 'admin'
      ? (await admin.from('profiles').select('id, full_name, email, role, hubspot_owner_id')).data || []
      : [profile].filter(Boolean);
    const summary = await pullHubspot({ admin, token, profiles });
    return json(200, { ok: !summary.error, ...summary, last_synced_at: new Date().toISOString() });
  }
  if (payload.action === 'backfill-followups') {
    const profiles = profile?.role === 'admin'
      ? (await admin.from('profiles').select('id, full_name, email, role, hubspot_owner_id')).data || []
      : [profile].filter(Boolean);
    const summary = await backfillPresentedFollowUps({
      admin,
      profiles,
      get: (path: string) => hubspot(token, path),
    });
    return json(200, { ok: !summary.error, ...summary });
  }

  const estimateId = String(payload.estimateId || '');
  const mode = payload.mode === 'preview' ? 'preview' : 'sync';
  const event = payload.event === 'signed' ? 'signed' : payload.event === 'presented' ? 'presented' : payload.event === 'lost' ? 'lost' : payload.event === 'won' ? 'won' : payload.event === 'reopen' ? 'reopen' : '';
  if (!estimateId) return json(400, { ok: false, error: 'estimateId is required' });
  if (mode === 'sync' && !event) return json(400, { ok: false, error: 'estimateId and event are required' });

  const { data: estimate, error: estErr } = await admin.from('estimates').select('*').eq('id', estimateId).maybeSingle();
  if (estErr) return json(500, { ok: false, error: estErr.message });
  if (!estimate || estimate.deleted_at) return json(404, { ok: false, error: 'Estimate not found' });
  if (estimate.owner_id !== user.id && profile?.role !== 'admin') return json(403, { ok: false, error: 'Not your estimate' });
  if (event === 'lost') return loseEstimate(admin, token, user, estimate);
  if (event === 'won') return winEstimate(admin, token, user, estimate, payload);
  if (event === 'reopen') return reopenEstimate(admin, token, user, profile, estimate);

  try {
    const query = customerQuery(estimate);
    const ranked = rankCandidates(query, await gatherContacts(token, query));
    const shown = ranked.matches.slice(0, 8);

    if (mode === 'preview') {
      const matches = [];
      for (const match of shown) {
        const deals = await dealsForContact(token, match.id);
        matches.push({ ...match, deal: openDealSummary(deals) });
      }
      return json(200, { ok: true, mode: 'preview', matches, autoId: ranked.auto?.id || null });
    }

    const choice = payload.choice && typeof payload.choice === 'object' ? payload.choice : null;
    const decision = resolveContactChoice(choice, shown);
    const audit = { admin, actorId: user.id, estimateId: estimate.id };
    let contactId = decision.contactId;
    if (decision.action === 'create') {
      const created = await createContact(token, query, audit);
      contactId = created?.id ? String(created.id) : null;
    }
    if (!contactId) return json(502, { ok: false, error: 'HubSpot contact was not created' });

    const createNew = decision.action === 'create';
    const deals = createNew ? [] : await dealsForContact(token, contactId);
    const explicitChoice = Boolean(choice && Object.prototype.hasOwnProperty.call(choice, 'dealId') && !choice.createNew);
    const picked = pickDeal({
      createNew,
      estimateDealId: estimate.hubspot_deal_id || null,
      chosenDealId: choice?.dealId || null,
      explicitChoice,
      deals,
    });

    let pipelineHint: string | undefined;
    if (picked.action === 'update' && picked.dealId) {
      const existing = deals.find((d: any) => String(d.id) === String(picked.dealId));
      pipelineHint = existing?.properties?.pipeline;
      if (!pipelineHint) {
        const read = await hubspot(token, `/crm/v3/objects/deals/${picked.dealId}?properties=pipeline,dealstage`);
        pipelineHint = read?.properties?.pipeline;
      }
    }
    const stage = await dealStage(token, event, pipelineHint);
    const doc = estimate.document || {};
    const properties: Record<string, string> = {
      dealname: `${estimate.customer_name || 'Customer'} — ${doc.number || estimate.id}`,
      amount: estimate.total_amount == null ? '0' : String(estimate.total_amount),
      pipeline: stage.pipelineId,
      dealstage: stage.stageId,
    };
    let dealId = picked.dealId;
    let createdDeal = false;
    if (picked.action === 'update' && dealId) {
      await loggedWrite(admin, token, `/crm/v3/objects/deals/${dealId}`, {
        method: 'PATCH',
        body: JSON.stringify({ properties }),
      }, { ...audit, action: 'deal.update', hubspotObject: 'deal', hubspotId: String(dealId), detail: { stage: stage.stageLabel } });
    } else {
      const created = await loggedWrite(admin, token, '/crm/v3/objects/deals', {
        method: 'POST',
        body: JSON.stringify({ properties }),
      }, { ...audit, action: 'deal.create', hubspotObject: 'deal', detail: { stage: stage.stageLabel } });
      dealId = created.id;
      createdDeal = true;
    }
    await loggedWrite(admin, token, `/crm/v4/objects/deals/${dealId}/associations/default/contacts/${contactId}`, {
      method: 'PUT',
      body: '{}',
    }, { ...audit, action: 'association.write', hubspotObject: 'deal', hubspotId: String(dealId), detail: { contactId } });

    const { error: saveErr } = await admin.from('estimates').update({
      hubspot_contact_id: contactId,
      hubspot_deal_id: dealId,
    }).eq('id', estimateId);
    if (saveErr) return json(500, { ok: false, error: saveErr.message });

    let noteError: string | null = null;
    try {
      await attachNote(token, String(dealId), noteBody(estimate, event, decision.flag), audit);
    } catch (err) {
      noteError = err instanceof Error ? err.message : 'Note was not attached';
    }

    let taskId: string | null = null;
    let taskDue: string | null = null;
    let taskError: string | null = null;
    let taskExisting = false;
    if (event === 'presented') {
      const task = await ensureFollowUp(admin, token, estimate, String(contactId), String(dealId), user.id);
      taskId = task.taskId;
      taskDue = task.taskDue;
      taskError = task.taskError;
      taskExisting = task.existing;
    }

    return json(200, {
      ok: true,
      mode: 'sync',
      event,
      hubspot_contact_id: contactId,
      hubspot_deal_id: dealId,
      stage: stage.stageLabel,
      created_contact: decision.action === 'create',
      created_deal: createdDeal,
      possible_matches: decision.flag,
      note_error: noteError,
      task_id: taskId,
      task_due: taskDue,
      task_error: taskError,
      task_existing: taskExisting,
    });
  } catch (err) {
    return json(502, { ok: false, error: err instanceof Error ? err.message : 'HubSpot request failed' });
  }
});
