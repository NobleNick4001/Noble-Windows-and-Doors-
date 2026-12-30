// Accounts and durable sync. supabase-js is the vendored bundle so sign-in does
// not wait on cdn.jsdelivr.net. That URL is only a fallback if the local file throws.
// The publishable key is a client key.
import { h, store, estimates, totals, summaryLines, toast, browserOffline, OFFLINE_MESSAGE, setMarginProfile, clearMarginProfile, validateMarginPercents } from './core.js';
import { canDeleteEstimate, wasPresented } from './mine-rules.js';
import { passwordError, publicPasswordFailure, recoveryFromHash, toPublicAccount } from '../supabase/functions/account-passwords/password.js';

export const SUPABASE_URL = 'https://nmyatpcjqfokmfbssimc.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_SnKqbI5z7tlZzQmntcxumQ_AqB1pNJ9';
const LOCAL_SUPABASE = './vendor/supabase-js-2.119.0.mjs';
const CDN = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
const SIGNIN_LOAD_MESSAGE = "Couldn't load sign-in. Check your connection or reload the app.";
const QUEUE_KEY = 'nwd.syncQueue';
const STASH_KEY = 'nwd.deleteStash';
const TOMBSTONE_KEY = 'nwd.deletedRemoteIds';
export const DELETE_FAILED_MESSAGE = "Couldn't delete this estimate. It is back in your list.";

export const ACCOUNTS = [
  { email: 'mgr@noblewandd.com', role: 'admin', fullName: 'Nicholas Sommer' },
  { email: 'eric@noblewandd.com', role: 'sales', fullName: 'Eric Havins' },
  { email: 'mgr@noblegcllc.com', role: 'sales', fullName: 'George Piekarski' },
  { email: 'dan@noblewandd.com', role: 'sales', fullName: 'Daniel Smalley' },
];

const AUTH_STORAGE_KEY = 'sb-nmyatpcjqfokmfbssimc-auth-token';
const ACCESS_KEY = 'nwd.access';

// Seeded names for offline display. The allowlist in Supabase decides who may sign in.
// An email that is not in this list is not treated as a sales rep.
export function roleForEmail(email) {
  const hit = ACCOUNTS.find((a) => a.email === String(email || '').trim().toLowerCase());
  return hit?.role || null;
}

export function sessionFromStorage(raw) {
  if (!raw || typeof raw !== 'string') return null;
  let parsed;
  try { parsed = JSON.parse(raw); } catch { return null; }
  if (!parsed || typeof parsed !== 'object') return null;
  const session = parsed.currentSession?.access_token ? parsed.currentSession : parsed;
  const token = session.access_token;
  const email = String(session.user?.email || '').trim().toLowerCase();
  const id = String(session.user?.id || '');
  if (typeof token !== 'string' || token.length < 20) return null;
  if (!id || !email.includes('@')) return null;
  return { access_token: token, user: { id, email } };
}

export function offlineAccessOk(access, session) {
  if (!access || access.allowed !== true || !session?.user?.email) return false;
  const role = access.role === 'admin' ? 'admin' : access.role === 'sales' ? 'sales' : null;
  if (!role) return false;
  return String(access.email || '').trim().toLowerCase() === session.user.email;
}
export function nameForEmail(email) {
  const hit = ACCOUNTS.find((a) => a.email === String(email || '').trim().toLowerCase());
  return hit?.fullName || '';
}

let client = null;
let loading = null;
let localAttempts = 0;
let cdnAttempts = 0;
let me = null;
let profile = null;
let timer = null;
let flushing = null;
let readyHook = null;
let signedOutHook = null;
let accessOk = false;
let lastConfirm = 0;
let pendingMessage = '';
let signingOut = false;
let watchingAccess = false;
let passwordGate = false;

const RECOVERY_PENDING = 'nwd.recoveryPending';

export function userId() { return me; }
export function currentProfile() { return profile; }
export function isAdmin() { return profile?.role === 'admin'; }
export function canSeeAllEstimates() { return profile?.role === 'admin' || profile?.see_all === true; }

function loadReason(err) {
  const text = err instanceof Error ? err.message : String(err || 'unknown error');
  return text.split('\n')[0].slice(0, 180);
}

function withRetry(url, attempt) {
  if (!attempt) return url;
  return `${url}${url.includes('?') ? '&' : '?'}retry=${attempt}`;
}

function signInLoadError() {
  return browserOffline() ? OFFLINE_MESSAGE : SIGNIN_LOAD_MESSAGE;
}

// A failed import() stays rejected in Safari until the page reloads. The next
// try uses a new URL. client stays null, and loading is cleared when the
// attempt finishes, so a rejected promise is not reused.
async function importSupabaseModule() {
  try {
    return await import(withRetry(LOCAL_SUPABASE, localAttempts));
  } catch (localErr) {
    localAttempts += 1;
    console.error('local supabase-js:', loadReason(localErr));
    try {
      return await import(withRetry(CDN, cdnAttempts));
    } catch (cdnErr) {
      cdnAttempts += 1;
      throw cdnErr;
    }
  }
}

async function createSupabase() {
  try {
    const mod = await importSupabaseModule();
    if (typeof mod.createClient !== 'function') throw new Error('supabase-js did not export createClient');
    client = mod.createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    });
    return client;
  } catch (err) {
    client = null;
    console.error("Couldn't load sign-in:", loadReason(err));
    return null;
  }
}

export async function getSupabase() {
  if (client) return client;
  if (!loading) loading = createSupabase().finally(() => { loading = null; });
  return loading;
}

function loadQueue() { return store.get(QUEUE_KEY, []); }
function saveQueue(q) { store.set(QUEUE_KEY, q); }

export function ensureRemote(e) {
  if (!e.remoteId) e.remoteId = crypto.randomUUID();
  if (!e.status) e.status = 'draft';
  if (me && !e.ownerId) e.ownerId = me;
  return e;
}

export function toRow(e, ownerId) {
  const t = totals(e);
  const row = {
    id: e.remoteId,
    owner_id: e.ownerId || ownerId,
    customer_name: e.customer?.name || '',
    customer_email: e.customer?.email || '',
    customer_phone: e.customer?.phone || '',
    customer_address: e.customer?.address || '',
    lines: e.lines || [],
    totals: { ...t, summary: summaryLines(t) },
    document: e,
    total_amount: t.total,
    status: e.status || 'draft',
    presented_at: e.presentedAt || null,
    signed_at: e.signedAt || null,
    lost_at: e.lostAt || null,
    won_at: e.wonAt || null,
  };
  if (e.sentAt) row.sent_at = e.sentAt;
  if (e.sentTo) row.sent_to = e.sentTo;
  if (e.hubspotChoice === 'new') {
    row.hubspot_contact_id = null;
    row.hubspot_deal_id = null;
  } else if (e.hubspotChoice === 'existing') {
    row.hubspot_contact_id = e.hubspotContactId || null;
    row.hubspot_deal_id = e.hubspotDealId || null;
  } else {
    if (e.hubspotContactId) row.hubspot_contact_id = e.hubspotContactId;
    if (e.hubspotDealId) row.hubspot_deal_id = e.hubspotDealId;
  }
  return row;
}

export function fromRow(row) {
  const doc = row?.document;
  if (!doc || typeof doc !== 'object' || !doc.id) return null;
  const e = doc;
  e.remoteId = row.id;
  e.ownerId = row.owner_id;
  const owner = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
  if (owner && (owner.full_name || owner.email)) e.ownerName = owner.full_name || owner.email;
  e.status = row.status || e.status || 'draft';
  if (row.hubspot_contact_id) e.hubspotContactId = row.hubspot_contact_id;
  if (row.hubspot_deal_id) e.hubspotDealId = row.hubspot_deal_id;
  if (row.presented_at) e.presentedAt = row.presented_at;
  if (row.signed_at) e.signedAt = row.signed_at;
  if (row.lost_at) e.lostAt = row.lost_at;
  if (row.won_at) e.wonAt = row.won_at;
  if (row.won_on) e.wonOn = row.won_on;
  if (row.deposit_paid_at) e.depositPaidAt = row.deposit_paid_at;
  if (row.sent_at) e.sentAt = row.sent_at;
  if (row.sent_to) e.sentTo = row.sent_to;
  if (row.updated_at) e.updated = Date.parse(row.updated_at);
  const contracts = row.contracts || [];
  if (contracts.length && !e.contractRowId) {
    const latest = [...contracts].sort((a, b) => String(b.signed_at).localeCompare(String(a.signed_at)))[0];
    e.contractRowId = latest.id;
  }
  return e;
}

export function toContract(e, ownerId) {
  const c = e.contract || {};
  return {
    estimate_id: e.remoteId,
    owner_id: e.ownerId || ownerId,
    agreement: {
      number: e.number,
      specifications: c.specifications || '',
      completionDate: c.completionDate || '',
      submittedBy: c.submittedBy || '',
      snapshot: c.snapshot || null,
      customer: e.customer || {},
    },
    signature_data: JSON.stringify({
      initials: c.initials || '',
      signatures: c.signatures || {},
      signedOn: c.signedOn || {},
    }),
    signer_name: e.customer?.name || '',
    signed_at: e.signedAt || new Date().toISOString(),
  };
}

function findByRemote(remoteId) {
  return Object.values(estimates.all()).find((e) => e.remoteId === remoteId) || null;
}

function addOps(remoteId, ops) {
  const q = loadQueue();
  let item = q.find((x) => x.remoteId === remoteId);
  if (!item) { item = { remoteId, ops: [] }; q.push(item); }
  if (ops.includes('delete')) item.ops = ['delete'];
  else if (!item.ops.includes('delete')) {
    for (const op of ops) if (!item.ops.includes(op)) item.ops.push(op);
  }
  saveQueue(q);
}

const SYNC_WORD = { ok: 'Saved', wait: 'Waiting', off: 'Offline' };

export function connectionWord() {
  return browserOffline() ? 'off' : 'ok';
}

function setSyncState(mode) {
  const word = SYNC_WORD[mode] || SYNC_WORD.off;
  const el = document.getElementById('sync-state');
  if (el) {
    el.className = 'syncdot' + (mode === 'ok' ? '' : ' ' + mode);
    el.title = word;
  }
  const label = document.getElementById('sync-word');
  if (label) label.textContent = word;
}

export function paintConnection() {
  const off = browserOffline();
  const bar = document.getElementById('offline-bar');
  if (bar) bar.hidden = !off;
  document.body.classList.toggle('is-offline', off);
  if (off) setSyncState('off');
}

function rememberAccount(userId) {
  const prev = store.get('nwd.accountId', null);
  if (prev && prev !== userId) {
    store.set('nwd.estimates', {});
    store.set('nwd.currentId', null);
    store.set(QUEUE_KEY, []);
    estimates._cur = null;
  }
  store.set('nwd.accountId', userId);
}

const origSave = estimates.save.bind(estimates);
const origRemove = estimates.remove.bind(estimates);

function loadTombstones() {
  const ids = store.get(TOMBSTONE_KEY, []);
  return new Set(Array.isArray(ids) ? ids : []);
}

function rememberTombstone(remoteId) {
  const ids = store.get(TOMBSTONE_KEY, []);
  const list = (Array.isArray(ids) ? ids : []).filter((id) => id !== remoteId);
  list.push(remoteId);
  store.set(TOMBSTONE_KEY, list.slice(-400));
}

function dropTombstone(remoteId) {
  const ids = store.get(TOMBSTONE_KEY, []);
  store.set(TOMBSTONE_KEY, (Array.isArray(ids) ? ids : []).filter((id) => id !== remoteId));
}

function stashDelete(e) {
  if (!e?.remoteId) return;
  const all = store.get(STASH_KEY, {});
  all[e.remoteId] = JSON.parse(JSON.stringify(e));
  store.set(STASH_KEY, all);
}

function takeStash(remoteId) {
  const all = store.get(STASH_KEY, {});
  const saved = all?.[remoteId] || null;
  if (saved) {
    delete all[remoteId];
    store.set(STASH_KEY, all);
  }
  return saved;
}

function restoreDeleted(remoteId) {
  dropTombstone(remoteId);
  const saved = takeStash(remoteId);
  if (!saved?.id) return false;
  origSave(saved);
  return true;
}

function notifyDeleteFailed(message) {
  const specific = /only an admin can delete an estimate after it has been presented/i.test(String(message || ''));
  const text = specific
    ? 'Only an admin can delete an estimate after it has been presented.'
    : DELETE_FAILED_MESSAGE;
  toast(text);
  window.dispatchEvent(new CustomEvent('nwd-delete-failed', { detail: { message: text } }));
}

function installSync() {
  if (estimates._synced) return;
  estimates._synced = true;
  estimates.save = (e) => {
    ensureRemote(e);
    origSave(e);
    // Seeing another rep's estimate does not make it yours to overwrite.
    if (e.ownerId && me && e.ownerId !== me && !isAdmin()) return;
    addOps(e.remoteId, ['upsert']);
    scheduleFlush();
  };
  estimates.remove = (id) => {
    const e = estimates.all()[id];
    if (e && !canDeleteEstimate(e, { admin: isAdmin(), uid: me })) {
      if (wasPresented(e) && !isAdmin()) {
        notifyDeleteFailed('only an admin can delete an estimate after it has been presented');
        return;
      }
      toast('You can only delete your own estimates.');
      return;
    }
    // Soft delete only. Do not call HubSpot. Keep a copy so a failed save can put it back.
    if (e?.remoteId) {
      stashDelete(e);
      addOps(e.remoteId, ['delete']);
    }
    origRemove(id);
    scheduleFlush();
  };
}

function scheduleFlush() {
  setSyncState(navigator.onLine ? 'wait' : 'off');
  clearTimeout(timer);
  timer = setTimeout(() => flush(), 700);
}

export function flush() {
  if (flushing) return flushing;
  flushing = doFlush().finally(() => { flushing = null; });
  return flushing;
}

async function flushFocused(remoteId) {
  focusRemote = remoteId;
  hubReport = null;
  await flush();
  const still = loadQueue().some((q) => q.remoteId === remoteId);
  if (still) await flush();
  return hubReport;
}

let focusRemote = null;
let hubReport = null;
let profileWarned = false;

function mergeQueue(remain, fresh) {
  const map = new Map();
  for (const item of [...remain, ...fresh]) {
    const prev = map.get(item.remoteId);
    if (!prev) map.set(item.remoteId, { remoteId: item.remoteId, ops: [...item.ops] });
    else if (item.ops.includes('delete') || prev.ops.includes('delete')) prev.ops = ['delete'];
    else for (const op of item.ops) if (!prev.ops.includes(op)) prev.ops.push(op);
  }
  return [...map.values()];
}

async function doFlush() {
  if (!navigator.onLine) { setSyncState('off'); return hubReport; }
  const sb = await getSupabase();
  if (!sb) { setSyncState('off'); return hubReport; }
  const { data: sessionData } = await sb.auth.getSession();
  const session = sessionData?.session;
  if (!session) { setSyncState('wait'); return hubReport; }
  if (passwordGate || session.user?.app_metadata?.must_change_password === true) {
    if (session.user?.app_metadata?.must_change_password === true) {
      window.dispatchEvent(new Event('nwd-lock'));
      await showPasswordChange('temporary');
    }
    setSyncState('wait');
    return hubReport;
  }
  const gate = await confirmAccess(sb, session, { maxAge: 8000 });
  if (!gate.ok) {
    if (gate.reason === 'denied') await forceSignOut('This account no longer has access.');
    else setSyncState('off');
    return hubReport;
  }
  applyProfile(session, gate.access);
  const batch = loadQueue();
  saveQueue([]);
  const remain = [];
  try {
    for (const item of batch) {
      try {
        if (item.ops.includes('delete')) {
          // RPC, not PATCH. A PATCH that sets deleted_at is rejected by e_sel (403).
          const { error } = await sb.rpc('soft_delete_estimate', { p_id: item.remoteId });
          if (error) throw error;
          rememberTombstone(item.remoteId);
          takeStash(item.remoteId);
          continue;
        }
        const e = findByRemote(item.remoteId);
        if (!e) continue;
        ensureRemote(e);
        const { error } = await sb.from('estimates').upsert(toRow(e, session.user.id));
        if (error) throw error;
        const left = [];
        if (item.ops.includes('contract') && !e.contractRowId) {
          const saved = await insertContract(sb, e, session.user.id);
          if (!saved) left.push('contract');
        }
        if (item.ops.includes('lost')) {
          const hub = await syncHubspot(e, 'lost', { quiet: true });
          if (item.remoteId === focusRemote) hubReport = hub;
          if (!hub.ok && !hub.skipped) left.push('lost');
        } else if (item.ops.includes('won')) {
          const hub = await syncHubspot(e, 'won', { quiet: true });
          if (item.remoteId === focusRemote) hubReport = hub;
          if (!hub.ok && !hub.skipped) left.push('won');
        } else if (item.ops.includes('reopen')) {
          const hub = await syncHubspot(e, 'reopen', { quiet: true });
          if (item.remoteId === focusRemote) hubReport = hub;
          if (!hub.ok && !hub.skipped) left.push('reopen');
        } else if (item.ops.includes('signed') || item.ops.includes('presented')) {
          const event = item.ops.includes('signed') ? 'signed' : 'presented';
          const hub = await syncHubspot(e, event, { quiet: true, followUp: item.ops.includes('followup') });
          if (item.remoteId === focusRemote) hubReport = hub;
          if (!hub.ok && !hub.skipped) left.push(event);
        }
        if (left.length) remain.push({ remoteId: item.remoteId, ops: ['upsert', ...left] });
      } catch (err) {
        const msg = String(err?.message || err);
        if (item.ops.includes('delete')) {
          restoreDeleted(item.remoteId);
          notifyDeleteFailed(msg);
          console.error('soft delete failed', msg);
          continue;
        }
        if (/foreign key|profiles/i.test(msg) && !profileWarned) {
          profileWarned = true;
          toast('This account has no profile yet. Apply the database migration, then sign in again.');
        }
        if (/signed estimate locked|only admin can reassign|hard delete is disabled/i.test(msg)) continue;
        remain.push(item);
      }
    }
    await pull(sb);
  } finally {
    saveQueue(mergeQueue(remain, loadQueue()));
  }
  const pending = loadQueue();
  setSyncState(pending.length ? 'wait' : 'ok');
  window.dispatchEvent(new Event('nwd-synced'));
  return hubReport;
}

async function insertContract(sb, e, ownerId) {
  const { data: existing, error: readErr } = await sb.from('contracts').select('id').eq('estimate_id', e.remoteId).limit(1);
  if (readErr) return false;
  if (existing?.length) {
    e.contractRowId = existing[0].id;
    origSave(e);
    return true;
  }
  const { data, error } = await sb.from('contracts').insert(toContract(e, ownerId)).select('id').single();
  if (error) return false;
  e.contractRowId = data.id;
  origSave(e);
  return true;
}

async function pull(sb) {
  const { data, error } = await sb.from('estimates').select('id, owner_id, status, document, hubspot_contact_id, hubspot_deal_id, presented_at, signed_at, won_at, won_on, deposit_paid_at, lost_at, sent_at, sent_to, updated_at, deleted_at, profiles!owner_id(full_name, email), contracts(id, signed_at)').order('updated_at', { ascending: false });
  if (error || !data) return;
  const queued = new Set(loadQueue().map((q) => q.remoteId));
  const gone = loadTombstones();
  const all = estimates.all();
  for (const row of data) {
    if (row.deleted_at || queued.has(row.id) || gone.has(row.id)) continue;
    const remote = fromRow(row);
    if (!remote) continue;
    const foreign = me && remote.ownerId && remote.ownerId !== me && !isAdmin();
    if (estimates._cur?.id === remote.id && !foreign) continue;
    const local = all[remote.id];
    if (!local || foreign || (remote.updated || 0) >= (local.updated || 0)) all[remote.id] = remote;
  }
  for (const [id, e] of Object.entries(all)) {
    if (e?.remoteId && gone.has(e.remoteId)) {
      delete all[id];
      continue;
    }
    if (!canSeeAllEstimates() && e.ownerId && me && e.ownerId !== me && !queued.has(e.remoteId)) delete all[id];
  }
  if (estimates._cur?.remoteId && gone.has(estimates._cur.remoteId)) {
    estimates._cur = null;
    store.set('nwd.currentId', null);
  }
  store.set('nwd.estimates', all);
}

export async function refreshEstimates() { await flush(); }

function hubspotChoice(e) {
  if (e?.hubspotChoice === 'new' && !e.hubspotContactId) return { createNew: true };
  if (e?.hubspotContactId || e?.hubspotChoice === 'existing') {
    return { contactId: e.hubspotContactId || null, dealId: e.hubspotDealId || null };
  }
  return null;
}

export async function syncHubspot(e, event, opts = {}) {
  const sb = await getSupabase();
  if (!sb || !e?.remoteId) return { ok: false, skipped: true };
  try {
    const body = { estimateId: e.remoteId, event };
    if (opts.followUp) body.followUp = true;
    if (event === 'won') {
      body.amountPaid = e.amountPaid;
      body.paymentMethod = e.paymentMethod || '';
      body.paymentMethodOther = e.paymentMethodOther || '';
      body.paymentNote = e.paymentNote || '';
      body.wonBy = e.wonBy || '';
      body.wonAt = e.wonAt || '';
    }
    const choice = hubspotChoice(e);
    if (choice) body.choice = choice;
    const { data, error } = await sb.functions.invoke('hubspot-sync', { body });
    if (error || !data?.ok) {
      if (!opts.quiet) toast('Saved. HubSpot sync is not available yet.');
      return { ok: false, skipped: event !== 'won', error: data?.error || error?.message || '' };
    }
    if (data.hubspot_contact_id) e.hubspotContactId = data.hubspot_contact_id;
    if (data.hubspot_deal_id) e.hubspotDealId = data.hubspot_deal_id;
    if (e.hubspotContactId) e.hubspotChoice = 'existing';
    if (Array.isArray(data.possible_matches) && data.possible_matches.length) e.hubspotPossibleMatch = data.possible_matches;
    else delete e.hubspotPossibleMatch;
    origSave(e);
    return { ok: true, data };
  } catch (err) {
    if (!opts.quiet) toast('Saved. HubSpot sync is not available yet.');
    return { ok: false, skipped: event !== 'won', error: err instanceof Error ? err.message : '' };
  }
}

export async function previewHubspot(e) {
  const sb = await getSupabase();
  if (!sb || !e?.remoteId) return { ok: false, skipped: true };
  try {
    const { data, error } = await sb.functions.invoke('hubspot-sync', {
      body: { estimateId: e.remoteId, event: 'presented', mode: 'preview' },
    });
    if (error || !data?.ok) return { ok: false, skipped: true };
    if (data.mode !== 'preview') {
      if (data.hubspot_contact_id) e.hubspotContactId = data.hubspot_contact_id;
      if (data.hubspot_deal_id) e.hubspotDealId = data.hubspot_deal_id;
      if (e.hubspotContactId) e.hubspotChoice = 'existing';
      return { ok: true, legacy: true, data };
    }
    return { ok: true, data };
  } catch {
    return { ok: false, skipped: true };
  }
}

export function applyHubspotChoice(e, choice) {
  if (choice?.createNew) {
    e.hubspotChoice = 'new';
    delete e.hubspotContactId;
    delete e.hubspotDealId;
    e.hubspotPossibleMatch = (choice.matches || []).map((m) => ({
      id: m.id, name: m.name || '', phone: m.phone || '', email: m.email || '',
    }));
    return;
  }
  e.hubspotChoice = 'existing';
  e.hubspotContactId = choice.match.id;
  if (choice.match.deal?.id) e.hubspotDealId = choice.match.deal.id;
  else delete e.hubspotDealId;
  delete e.hubspotPossibleMatch;
}

export async function preparePresented(e) {
  if (!e.customer?.name && !(e.lines || []).length) {
    toast('Add a customer or a window first.');
    return { ok: false };
  }
  ensureRemote(e);
  if ((e.hubspotChoice === 'existing' || e.hubspotChoice === 'new') && (e.hubspotContactId || e.hubspotChoice === 'new')) {
    return { ok: true, ready: true };
  }
  estimates.save(e);
  await flush();
  const preview = await previewHubspot(e);
  if (!preview.ok) return { ok: true, ready: true, skipped: true };
  if (preview.legacy) return { ok: true, ready: true, legacy: true };
  const matches = preview.data?.matches || [];
  if (!matches.length) {
    e.hubspotChoice = 'new';
    return { ok: true, ready: true };
  }
  return { ok: true, ready: false, matches, autoId: preview.data?.autoId || null };
}

export async function markPresented(e, opts = {}) {
  if (!e.customer?.name && !(e.lines || []).length) { toast('Add a customer or a window first.'); return { ok: false }; }
  ensureRemote(e);
  if (e.status === 'signed') {
    estimates.save(e);
    return { ok: true, signed: true };
  }
  if (e.status === 'lost' || e.status === 'won') {
    toast(e.status === 'lost' ? 'This estimate is lost.' : 'This estimate is won.');
    return { ok: false };
  }
  e.status = 'presented';
  e.presentedAt = e.presentedAt || new Date().toISOString();
  estimates.save(e);
  addOps(e.remoteId, ['presented', 'followup']);
  const hub = await flushFocused(e.remoteId);
  if (!opts.quiet) {
    if (hub?.ok && hub.data?.task_error) toast('Marked presented. The follow-up task was not created.');
    else if (hub?.ok && hub.data?.note_error) toast('Marked presented. HubSpot deal updated, but the note was not attached.');
    else if (hub?.ok) toast('Marked presented. HubSpot deal updated.');
    else toast('Marked presented and saved. HubSpot sync is not available yet.');
  }
  return hub || { ok: false, skipped: true };
}

export async function markLost(e) {
  if (e.status !== 'presented' && e.status !== 'signed') {
    toast('Only a shown or signed estimate can be marked no.');
    return { ok: false };
  }
  ensureRemote(e);
  e.status = 'lost';
  e.lostAt = new Date().toISOString();
  estimates.save(e);
  addOps(e.remoteId, ['lost']);
  const hub = await flushFocused(e.remoteId);
  if (hub?.ok) toast('Marked lost. HubSpot deal moved to Closed Lost.');
  else toast('Marked lost and saved. HubSpot sync is not available yet.');
  return hub || { ok: false, skipped: true };
}

export async function markWon(e, payment = {}) {
  if (e.status !== 'presented' && e.status !== 'signed') {
    toast('Show the estimate before marking it won.');
    return { ok: false };
  }
  const amount = Number(String(payment.amount ?? e.amountPaid ?? '').toString().replace(/[$,\s]/g, ''));
  const method = String(payment.method || e.paymentMethod || '').trim();
  const other = String(payment.other || e.paymentMethodOther || '').trim();
  if (!(amount > 0) || !method) {
    toast('Enter the amount paid and how they paid.');
    return { ok: false };
  }
  if (method === 'Other' && !other) {
    toast('Enter how they paid.');
    return { ok: false };
  }
  ensureRemote(e);
  const who = currentProfile();
  e.status = 'won';
  e.wonAt = new Date().toISOString();
  e.depositPaidAt = e.wonAt;
  e.amountPaid = Math.round(amount * 100) / 100;
  e.paymentMethod = method;
  e.paymentMethodOther = other;
  e.paymentNote = String(payment.note || '').trim();
  e.wonBy = who?.full_name || who?.email || '';
  e.wonById = me || e.ownerId || '';
  e.hubspotWonPending = true;
  estimates.save(e);
  addOps(e.remoteId, ['won']);
  const hub = await flushFocused(e.remoteId);
  if (hub?.ok) {
    delete e.hubspotWonPending;
    estimates.save(e);
    toast('Marked won. HubSpot deal moved to Closed Won.');
  } else {
    e.hubspotWonPending = true;
    estimates.save(e);
    toast('Marked won and saved. HubSpot will sync.');
  }
  return hub || { ok: false, skipped: false };
}

export async function retryWonSync(e) {
  if (!e || e.status !== 'won') return { ok: false };
  ensureRemote(e);
  addOps(e.remoteId, ['won']);
  const hub = await flushFocused(e.remoteId);
  if (hub?.ok) {
    delete e.hubspotWonPending;
    estimates.save(e);
    toast('HubSpot deal moved to Closed Won.');
  } else {
    e.hubspotWonPending = true;
    estimates.save(e);
    toast('Saved. HubSpot will sync.');
  }
  return hub || { ok: false, skipped: false };
}

export async function reopenEstimate(e) {
  if (!isAdmin()) return { ok: false, error: 'Only an admin can reopen an estimate.' };
  if (e.status !== 'won' && e.status !== 'lost') return { ok: false, error: 'This estimate is still open.' };
  ensureRemote(e);
  e.status = 'presented';
  delete e.wonAt;
  delete e.lostAt;
  delete e.amountPaid;
  delete e.paymentMethod;
  delete e.paymentMethodOther;
  delete e.paymentNote;
  delete e.wonBy;
  delete e.wonById;
  delete e.hubspotWonPending;
  delete e.depositPaidAt;
  estimates.save(e);
  addOps(e.remoteId, ['reopen']);
  const hub = await flushFocused(e.remoteId);
  if (hub?.ok) toast('Reopened. HubSpot deal moved back to Presentation Scheduled.');
  else toast('Reopened locally. HubSpot sync is not available yet.');
  return hub || { ok: false, skipped: true };
}

export async function recordAppointment(e) {
  if (!e?.customer?.name && !(e.lines || []).length) {
    toast('Add a customer or a window first.');
    return { ok: false };
  }
  ensureRemote(e);
  estimates.save(e);
  await flush();
  const sb = await getSupabase();
  if (!sb || !me) return { ok: false, error: 'Sign in to record an appointment.' };
  const { error } = await sb.from('appointments').insert({
    estimate_id: e.remoteId,
    owner_id: e.ownerId || me,
    set_at: new Date().toISOString(),
    source: 'app',
  });
  if (error) {
    toast(error.message);
    return { ok: false, error: error.message };
  }
  toast('Appointment set.');
  const sbAfter = await getSupabase();
  if (sbAfter) sbAfter.functions.invoke('hubspot-sync', { body: { action: 'push-appointment', estimateId: e.remoteId } }).catch(() => {});
  return { ok: true };
}

async function selectOpenFollowUps(sb) {
  const embed = 'estimates(customer_name, total_amount, status, deleted_at, customer_phone), profiles!owner_id(full_name, email)';
  const withNote = `id, estimate_id, owner_id, hubspot_task_id, due_at, status, completed_at, created_at, note, ${embed}`;
  const withoutNote = `id, estimate_id, owner_id, hubspot_task_id, due_at, status, completed_at, created_at, ${embed}`;
  const run = (columns) => sb.from('follow_ups').select(columns).eq('status', 'open').order('due_at', { ascending: true });
  let result = await run(withNote);
  if (result.error && /note/i.test(result.error.message || '')) result = await run(withoutNote);
  return result;
}

export function plainLoadError(message) {
  const msg = String(message || '').trim();
  if (browserOffline() || /failed to fetch|networkerror|network request failed|offline/i.test(msg)) return OFFLINE_MESSAGE;
  if (/permission denied|jwt|row-level|row level|pgrst/i.test(msg)) return "Couldn't load that. Try again when you are online.";
  if (!msg || msg.length > 140) return "Couldn't load that. Try again.";
  return msg;
}

export async function backfillFollowUps() {
  if (!isAdmin()) return { ok: false, error: 'Only an admin can pull notes.' };
  if (browserOffline()) return { ok: false, error: OFFLINE_MESSAGE };
  const sb = await getSupabase();
  if (!sb) return { ok: false, error: 'Sign in to pull notes.' };
  const { data, error } = await sb.functions.invoke('hubspot-sync', { body: { action: 'backfill-followups' } });
  if (error || data?.error || data?.ok === false) {
    return { ok: false, error: plainLoadError(data?.error || error?.message || 'Could not pull notes. Try again.') };
  }
  return { ok: true, created: Number(data?.created) || 0, updated: Number(data?.updated) || 0 };
}

export async function loadFollowUps() {
  if (browserOffline()) return { error: OFFLINE_MESSAGE, rows: [] };
  const sb = await getSupabase();
  if (!sb) return { error: 'Sign in to see follow-ups.', rows: [] };
  const { data, error } = await selectOpenFollowUps(sb);
  if (error) return { error: plainLoadError(error.message), rows: [] };
  return { rows: (data || []).filter((row) => row.estimates && !row.estimates.deleted_at) };
}

export async function logFollowUp({ followUpId, estimateId, type, outcome, note }) {
  if (browserOffline()) return { ok: false, error: OFFLINE_MESSAGE };
  const sb = await getSupabase();
  if (!sb) return { ok: false, error: 'Sign in to log a follow-up.' };
  const { data, error } = await sb.functions.invoke('hubspot-sync', {
    body: {
      action: 'log-followup',
      followUpId: followUpId || '',
      estimateId: estimateId || '',
      type,
      outcome,
      note: note || '',
    },
  });
  if (error || !data?.ok) return { ok: false, error: plainLoadError(data?.error || error?.message || 'The follow-up was not logged.') };
  return { ok: true, data };
}

export async function completeFollowUp(id) {
  if (browserOffline()) return { ok: false, error: OFFLINE_MESSAGE };
  const sb = await getSupabase();
  if (!sb) return { ok: false, error: 'Sign in to complete a follow-up.' };
  const { data, error } = await sb.functions.invoke('hubspot-sync', {
    body: { action: 'complete-followup', followUpId: id },
  });
  if (error || !data?.ok) return { ok: false, error: plainLoadError(data?.error || error?.message || 'The follow-up was not completed.') };
  return { ok: true, data };
}

export async function snoozeFollowUp(id, days = 1) {
  if (browserOffline()) return { ok: false, error: OFFLINE_MESSAGE };
  const sb = await getSupabase();
  if (!sb) return { ok: false, error: 'Sign in to snooze a follow-up.' };
  const span = Number(days) === 3 ? 3 : 1;
  const { data, error } = await sb.functions.invoke('hubspot-sync', { body: { action: 'snooze-followup', followUpId: id, days: span } });
  if (error || !data?.ok) return { ok: false, error: plainLoadError(data?.error || error?.message || 'The follow-up was not snoozed.') };
  return { ok: true, data };
}

export async function logHubspotNote(body) {
  const sb = await getSupabase();
  if (!sb) return { ok: false, error: 'Sign in to log a note.' };
  const { data, error } = await sb.functions.invoke('hubspot-sync', { body: { action: 'log-note', ...body } });
  if (error || !data?.ok) return { ok: false, error: data?.error || 'The note was not saved.' };
  return { ok: true };
}

export async function syncFromHubspot() {
  if (browserOffline()) return { ok: false, error: OFFLINE_MESSAGE };
  const sb = await getSupabase();
  if (!sb) return { ok: false, error: 'Sign in to sync HubSpot.' };
  const { data, error } = await sb.functions.invoke('hubspot-sync', { body: { action: 'pull' } });
  if (error || data?.error) return { ok: false, error: data?.error || 'HubSpot sync is not available yet.', data };
  return { ok: true, data };
}

export async function loadSalesExtras() {
  const sb = await getSupabase();
  if (!sb) return { appointments: [], leads: [], syncedAt: null, conflicts: [] };
  const [appointments, leads, appLeads, state, conflicts] = await Promise.all([
    sb.from('appointments').select('id, owner_id, estimate_id, lead_id, set_at, source'),
    sb.from('hubspot_leads').select('id, owner_id, hubspot_object, hubspot_id, name, phone, email, uncontacted').eq('uncontacted', true),
    sb.from('leads').select('id, owner_id, stage, estimate_id, hubspot_contact_id, hubspot_deal_id').is('deleted_at', null),
    sb.from('hubspot_sync_state').select('last_synced_at').maybeSingle(),
    sb.from('hubspot_conflicts').select('id, field, estimates(customer_name)').is('resolved_at', null),
  ]);
  return {
    appointments: appointments.data || [],
    leads: leads.data || [],
    appLeads: appLeads.data || [],
    syncedAt: state.data?.last_synced_at || null,
    conflicts: (conflicts.data || []).map((row) => ({
      id: row.id,
      field: row.field === 'status' ? 'Status' : row.field,
      customer: row.estimates?.customer_name || 'Customer',
    })),
  };
}

export async function loadCommissionPeople() {
  if (!isAdmin()) return { people: [] };
  const sb = await getSupabase();
  if (!sb) return { error: 'Sign in to open commission.', people: [] };
  const { data, error } = await sb.from('profiles').select('id, email, full_name, role').order('full_name');
  if (error) return { error: error.message, people: [] };
  return { people: data || [] };
}

export async function loadAdminSales() {
  const sb = await getSupabase();
  if (!sb) return { error: 'Sign in to open the team dashboard.' };
  const { data, error } = await sb.rpc('admin_sales_bundle');
  if (error) return { error: error.message };
  return { bundle: data || {} };
}

export async function loadReportSource() {
  const sb = await getSupabase();
  if (!sb) return { error: 'Sign in to open the weekly report.' };
  const [profiles, estimates, followUps, appointments, activity, leads] = await Promise.all([
    sb.from('profiles').select('id, email, full_name, role, hubspot_owner_id'),
    sb.from('estimates').select('id, owner_id, customer_name, status, total_amount, presented_at, signed_at, won_at, lost_at, updated_at, created_at, deleted_at'),
    sb.from('follow_ups').select('id, estimate_id, owner_id, due_at, status, completed_at, created_at, updated_at'),
    sb.from('appointments').select('id, estimate_id, lead_id, owner_id, set_at, source'),
    sb.from('assistant_audit').select('estimate_id, created_at'),
    sb.from('leads').select('id, owner_id, stage, estimate_id, hubspot_contact_id, hubspot_deal_id').is('deleted_at', null),
  ]);
  const err = profiles.error || estimates.error || followUps.error || appointments.error || activity.error || leads.error;
  if (err) return { error: err.message };
  return {
    reps: profiles.data || [],
    estimates: estimates.data || [],
    followUps: followUps.data || [],
    appointments: appointments.data || [],
    activity: activity.data || [],
    leads: leads.data || [],
  };
}

export async function loadHubspotOwners() {
  const sb = await getSupabase();
  if (!sb) return { error: 'Needs a connection.', people: [] };
  const { data, error } = await sb.from('profiles').select('email, hubspot_owner_id, phone');
  if (error) return { error: error.message, people: [] };
  return { people: data || [] };
}

const LEAD_COLUMNS = 'id, owner_id, name, phone, email, address, notes, source, stage, assigned_at, call_due_at, call_window, called_at, appointment_at, estimate_id, hubspot_contact_id, hubspot_deal_id, rep_text_at, rep_text_error, created_at';

export async function loadLeads() {
  const sb = await getSupabase();
  if (!sb) return { error: 'Sign in to see leads.', rows: [] };
  const { data, error } = await sb.from('leads').select(LEAD_COLUMNS).is('deleted_at', null);
  if (error) return { error: error.message, rows: [] };
  return { rows: data || [] };
}

export async function loadLeadReps() {
  const sb = await getSupabase();
  if (!sb) return { error: 'Needs a connection.', people: [] };
  const { data, error } = await sb.from('profiles').select('id, full_name, email, role, hubspot_owner_id, phone');
  if (error) return { error: error.message, people: [] };
  return { people: data || [] };
}

async function leadRpc(name, args) {
  const offline = needsConnection();
  if (offline) return { ok: false, error: offline };
  const sb = await getSupabase();
  if (!sb) return { ok: false, error: 'Sign in required.' };
  const { data, error } = await sb.rpc(name, args);
  if (error) return { ok: false, error: error.message };
  return { ok: true, data };
}

export function markLeadCalled(id) { return leadRpc('lead_mark_called', { p_id: id }); }
export function setLeadAppointment(id, at) { return leadRpc('lead_set_appointment', { p_id: id, p_at: at }); }
export function linkLeadEstimate(id, estimateId) { return leadRpc('lead_link_estimate', { p_id: id, p_estimate: estimateId }); }
export function markLeadLost(id) { return leadRpc('lead_mark_lost', { p_id: id }); }
export function dismissLead(id, reason) { return leadRpc('lead_dismiss', { p_id: id, p_reason: reason || '' }); }

export async function leadAction(action, body) {
  const offline = needsConnection();
  if (offline) return { ok: false, error: offline };
  const sb = await getSupabase();
  if (!sb) return { ok: false, error: 'Sign in required.' };
  const { data, error } = await sb.functions.invoke('hubspot-sync', { body: { action, ...body } });
  if (error || data?.ok === false) return { ok: false, error: data?.error || data?.message || 'HubSpot sync is not available yet.', data };
  return { ok: true, data };
}

export async function setHubspotOwner(email, ownerId) {
  const offline = needsConnection();
  if (offline) return { error: offline };
  const sb = await getSupabase();
  if (!sb) return { error: 'Needs a connection.' };
  const { error } = await sb.rpc('admin_set_hubspot_owner', {
    p_email: String(email || '').trim().toLowerCase(),
    p_owner_id: String(ownerId || '').trim(),
  });
  if (error) return { error: error.message };
  return { ok: true };
}

export async function setProfilePhone(email, phone) {
  const offline = needsConnection();
  if (offline) return { error: offline };
  const sb = await getSupabase();
  if (!sb) return { error: 'Needs a connection.' };
  const { data, error } = await sb.rpc('admin_set_profile_phone', {
    p_email: String(email || '').trim().toLowerCase(),
    p_phone: String(phone || '').trim(),
  });
  if (error) return { error: error.message };
  return { ok: true, phone: data?.phone || '' };
}

export async function sendEstimateEmail(e, pdfBase64) {
  if (browserOffline()) return { ok: false, error: OFFLINE_MESSAGE };
  const email = String(e.customer?.email || '').trim();
  if (!email || !email.includes('@')) return { ok: false, error: 'Enter the client email before sending.' };
  const sb = await getSupabase();
  if (!sb) return { ok: false, error: 'Sign in to email an estimate.' };
  ensureRemote(e);
  estimates.save(e);
  await flush();
  let data = null;
  let error = null;
  try {
    const result = await sb.functions.invoke('send-estimate', {
      body: { estimateId: e.remoteId, pdfBase64, filename: `Noble-estimate-${e.number || 'estimate'}.pdf` },
    });
    data = result.data;
    error = result.error;
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Email failed. The estimate was not marked presented.' };
  }
  if (error || !data?.ok) {
    let message = data?.error;
    if (!message && error?.context?.json) {
      try { message = (await error.context.json())?.error; } catch { /* body already read */ }
    }
    return { ok: false, error: message || 'Email failed. The estimate was not marked presented.' };
  }
  e.sentAt = data.sent_at || new Date().toISOString();
  e.sentTo = data.sent_to || email;
  return { ok: true, data };
}

export async function sendBrochureEmail(payload) {
  if (browserOffline()) return { ok: false, error: OFFLINE_MESSAGE, fallback: true };
  const sb = await getSupabase();
  if (!sb) return { ok: false, error: 'Sign in to email brochures.', fallback: true };
  const { data: sessionWrap } = await sb.auth.getSession();
  if (!sessionWrap?.session) return { ok: false, error: 'Sign in to email brochures.', fallback: true };
  let data = null;
  let error = null;
  try {
    const result = await sb.functions.invoke('send-brochures', {
      body: {
        to: payload.to,
        customerName: payload.customerName || '',
        note: payload.note || '',
        files: payload.files,
      },
    });
    data = result.data;
    error = result.error;
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Email failed.', fallback: true };
  }
  if (!error && data?.ok) return { ok: true, data };
  let message = data?.error;
  let status = 0;
  if (error?.context?.status) status = Number(error.context.status) || 0;
  if (!message && error?.context?.json) {
    try { message = (await error.context.json())?.error; } catch { /* body already read */ }
  }
  const fallback = status === 0 || status === 404 || status >= 500;
  return { ok: false, error: message || 'Email failed.', fallback, status };
}

export async function recordSigned(e) {
  ensureRemote(e);
  e.status = 'signed';
  e.signedAt = e.signedAt || new Date().toISOString();
  estimates.save(e);
  addOps(e.remoteId, ['contract', 'signed']);
  if (browserOffline()) {
    toast(OFFLINE_MESSAGE);
    return { ok: false, offline: true };
  }
  const hub = await flushFocused(e.remoteId);
  if (!hub?.ok) toast('Agreement saved. HubSpot sync is not available yet.');
  return hub || { ok: false, skipped: true };
}

function readCachedAccess() {
  const row = store.get(ACCESS_KEY, null);
  return row && typeof row === 'object' ? row : null;
}

function writeCachedAccess(row) {
  store.set(ACCESS_KEY, row);
}

export function consumeAuthMessage() {
  const msg = pendingMessage;
  pendingMessage = '';
  return msg;
}

function friendlyAuth(message) {
  const msg = String(message || '');
  if (/not allowed to create an account/i.test(msg)) return 'This email is not allowed to create an account.';
  if (/not allowed/i.test(msg)) return 'This email is not allowed to sign in.';
  if (/database error saving new user/i.test(msg)) return 'This email is not allowed to create an account.';
  if (/could not find the function|schema cache|current_access/i.test(msg)) return 'Access control is not turned on in Supabase yet. Run the new migration, then try again.';
  return msg || 'Sign-in failed.';
}

function applyProfile(session, access) {
  const email = String(session?.user?.email || access?.email || '').trim().toLowerCase();
  const role = access?.role === 'admin' ? 'admin' : 'sales';
  me = session.user.id;
  accessOk = true;
  profile = {
    id: me,
    email,
    full_name: access?.fullName || access?.full_name || nameForEmail(email) || email,
    role,
    see_all: role === 'admin' || access?.seeAll === true || access?.see_all === true,
  };
}

function recoveryPending() {
  try { return sessionStorage.getItem(RECOVERY_PENDING) === '1'; } catch { return false; }
}

function setRecoveryPending(on) {
  try {
    if (on) sessionStorage.setItem(RECOVERY_PENDING, '1');
    else sessionStorage.removeItem(RECOVERY_PENDING);
  } catch { /* storage blocked */ }
}

function needsPasswordChange(session) {
  return session?.user?.app_metadata?.must_change_password === true;
}

function bootFromCache(session, access) {
  applyProfile(session, {
    email: access.email,
    role: access.role,
    fullName: access.fullName || access.full_name || nameForEmail(session.user.email),
    seeAll: access.seeAll === true || access.see_all === true,
  });
  if (access.mustChangePassword === true || recoveryPending()) {
    showPasswordChange(access.mustChangePassword === true ? 'temporary' : 'recovery');
    return;
  }
  readyHook?.();
  mountAccount(document.getElementById('account'));
}

async function confirmAccess(sb, session, opts = {}) {
  const email = String(session?.user?.email || '').trim().toLowerCase();
  const token = session?.access_token;
  if (!email || !session?.user?.id || typeof token !== 'string' || token.length < 20) {
    return { ok: false, reason: 'nosession' };
  }
  const cached = readCachedAccess();
  const maxAge = opts.maxAge || 0;
  if (maxAge && accessOk && cached?.allowed === true && cached.email === email && Date.now() - lastConfirm < maxAge) {
    return { ok: true, access: cached };
  }
  const { data, error } = await sb.rpc('current_access');
  if (error) {
    if (offlineAccessOk(cached, { user: { email } })) return { ok: true, access: cached, transient: true };
    return { ok: false, reason: 'error', error: friendlyAuth(error.message) };
  }
  const row = Array.isArray(data) ? data[0] : (data && typeof data === 'object' ? data : null);
  if (!row || row.allowed !== true) {
    writeCachedAccess({ email, allowed: false, role: null, fullName: '', checkedAt: Date.now() });
    accessOk = false;
    lastConfirm = 0;
    return { ok: false, reason: 'denied' };
  }
  const access = {
    email: String(row.email || email).toLowerCase(),
    allowed: true,
    role: row.role === 'admin' ? 'admin' : 'sales',
    fullName: row.full_name || nameForEmail(email) || email,
    seeAll: row.role === 'admin' || row.see_all === true,
    mustChangePassword: session?.user?.app_metadata?.must_change_password === true,
    checkedAt: Date.now(),
  };
  writeCachedAccess(access);
  lastConfirm = Date.now();
  return { ok: true, access };
}

async function afterLogin(session, access) {
  rememberAccount(session.user.id);
  applyProfile(session, access);
  await flush();
  readyHook?.();
  mountAccount(document.getElementById('account'));
}

async function forceSignOut(message) {
  if (signingOut) return;
  signingOut = true;
  passwordGate = false;
  setRecoveryPending(false);
  pendingMessage = message || '';
  const email = profile?.email || readCachedAccess()?.email || '';
  writeCachedAccess({ email, allowed: false, role: null, fullName: '', checkedAt: Date.now() });
  accessOk = false;
  lastConfirm = 0;
  me = null;
  profile = null;
  try {
    const sb = await getSupabase();
    if (sb) await sb.auth.signOut({ scope: 'local' });
    else localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch {
    try { localStorage.removeItem(AUTH_STORAGE_KEY); } catch { /* storage blocked */ }
  }
  mountAccount(document.getElementById('account'));
  signedOutHook?.();
  signingOut = false;
}

async function recheckAccess(andFlush) {
  if (passwordGate || !me || signingOut || browserOffline() || !navigator.onLine) return;
  const sb = await getSupabase();
  if (!sb) return;
  const { data } = await sb.auth.getSession();
  if (!data?.session) return;
  const { data: fresh, error: freshErr } = await sb.auth.getUser();
  if (!freshErr && fresh?.user?.app_metadata?.must_change_password === true) {
    window.dispatchEvent(new Event('nwd-lock'));
    await showPasswordChange('temporary');
    return;
  }
  const gate = await confirmAccess(sb, data.session);
  if (!gate.ok) {
    if (gate.reason === 'denied') await forceSignOut('This account no longer has access.');
    return;
  }
  const previous = profile?.role;
  const previousSee = profile?.see_all === true;
  applyProfile(data.session, gate.access);
  mountAccount(document.getElementById('account'));
  const seeChanged = previousSee !== (profile?.see_all === true);
  if ((previous && previous !== profile.role) || seeChanged) window.dispatchEvent(new Event('nwd-access'));
  if (andFlush || seeChanged) flush();
}

function watchAccess() {
  if (watchingAccess) return;
  watchingAccess = true;
  window.addEventListener('online', () => { paintConnection(); recheckAccess(true); });
  window.addEventListener('offline', () => { paintConnection(); setSyncState('off'); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') recheckAccess(false);
  });
  setInterval(() => {
    if (document.visibilityState === 'visible') recheckAccess(false);
  }, 45000);
}

export function mountAccount(el) {
  if (!el) return;
  if (!me) { el.replaceChildren(); return; }
  const who = profile?.full_name || profile?.email || 'Signed in';
  const pop = h('div', { class: 'account-pop', id: 'account-pop', hidden: true },
    h('p', { class: 'fine', id: 'account-pop-name' }, who),
    h('button', { type: 'button', class: 'btn sm', id: 'btn-signout-menu', onclick: () => signOut() }, 'Sign out'));
  el.replaceChildren(
    h('span', { class: 'syncdot', id: 'sync-state' }),
    h('span', { class: 'sync-word', id: 'sync-word' }, 'Saved'),
    h('span', { class: 'who account-full' }, who),
    h('button', { type: 'button', class: 'btn sm account-full', id: 'btn-signout', onclick: () => signOut() }, 'Sign out'),
    h('button', {
      type: 'button',
      class: 'btn sm',
      id: 'account-menu',
      'aria-expanded': 'false',
      'aria-label': 'Account menu',
      onclick: () => {
        pop.hidden = !pop.hidden;
        document.getElementById('account-menu')?.setAttribute('aria-expanded', pop.hidden ? 'false' : 'true');
      },
    }, 'Account'),
    pop);
  setSyncState(browserOffline() ? 'off' : 'ok');
  paintConnection();
}

export async function signOut() {
  await forceSignOut('');
}

export async function signIn(email, password) {
  if (browserOffline()) return { error: OFFLINE_MESSAGE };
  const sb = await getSupabase();
  if (!sb) return { error: signInLoadError() };
  const { data, error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
  if (error) return { error: friendlyAuth(error.message) };
  if (!data.session) return { error: 'Check your email to confirm the account, then sign in.' };
  const gate = await confirmAccess(sb, data.session);
  if (!gate.ok) {
    try { await sb.auth.signOut({ scope: 'local' }); } catch { /* already blocked */ }
    accessOk = false;
    me = null;
    profile = null;
    if (gate.reason === 'denied') return { error: 'This email is not allowed to sign in.' };
    return { error: gate.error || 'Could not confirm this account is allowed.' };
  }
  if (needsPasswordChange(data.session)) {
    writeCachedAccess({ ...gate.access, mustChangePassword: true });
    await showPasswordChange('temporary');
    return { ok: true, mustChange: true };
  }
  await afterLogin(data.session, gate.access);
  return { ok: true };
}

export async function signUp(email, password, fullName) {
  if (browserOffline()) return { error: OFFLINE_MESSAGE };
  const sb = await getSupabase();
  if (!sb) return { error: signInLoadError() };
  const known = nameForEmail(email);
  const { data, error } = await sb.auth.signUp({
    email: email.trim(),
    password,
    options: { data: { full_name: known || fullName || '' } },
  });
  if (error) return { error: friendlyAuth(error.message) };
  if (!data.session) return { error: 'Account created. Confirm the email, or turn off email confirmation in Supabase, then sign in.' };
  const gate = await confirmAccess(sb, data.session);
  if (!gate.ok) {
    try { await sb.auth.signOut({ scope: 'local' }); } catch { /* already blocked */ }
    accessOk = false;
    me = null;
    profile = null;
    if (gate.reason === 'denied') return { error: 'This email is not allowed to create an account.' };
    return { error: gate.error || 'Could not confirm this account is allowed.' };
  }
  await afterLogin(data.session, gate.access);
  return { ok: true };
}

export async function startAuth({ onReady, onSignedOut } = {}) {
  installSync();
  readyHook = onReady;
  signedOutHook = onSignedOut;
  watchAccess();
  const sb = await getSupabase();
  if (!sb) {
    const session = sessionFromStorage(localStorage.getItem(AUTH_STORAGE_KEY));
    const access = readCachedAccess();
    if (offlineAccessOk(access, session)) {
      bootFromCache(session, access);
      return;
    }
    await showLogin(signInLoadError());
    return;
  }
  const recovery = await adoptRecovery(sb);
  sb.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT' && !signingOut && me) forceSignOut('This account no longer has access.');
    if (event === 'TOKEN_REFRESHED' && session && !passwordGate) recheckAccess(false);
  });
  if (recovery?.error) { await showLogin(recovery.error); return; }
  if (recovery?.ok) {
    await showPasswordChange(needsPasswordChange(recovery.session) ? 'temporary' : 'recovery');
    return;
  }
  const { data } = await sb.auth.getSession();
  if (!data.session) { await showLogin(''); return; }
  const gate = await confirmAccess(sb, data.session);
  if (!gate.ok) {
    if (gate.reason === 'denied') {
      try { await sb.auth.signOut({ scope: 'local' }); } catch { /* token already useless */ }
      writeCachedAccess({
        email: String(data.session.user?.email || '').toLowerCase(),
        allowed: false,
        role: null,
        fullName: '',
        checkedAt: Date.now(),
      });
      await showLogin('This account no longer has access.');
      return;
    }
    const session = sessionFromStorage(JSON.stringify(data.session));
    const access = readCachedAccess();
    if (offlineAccessOk(access, session)) {
      bootFromCache(session, access);
      return;
    }
    await showLogin(gate.error || 'Could not confirm this account is allowed.');
    return;
  }
  if (needsPasswordChange(data.session) || recoveryPending()) {
    writeCachedAccess({ ...gate.access, mustChangePassword: needsPasswordChange(data.session) });
    await showPasswordChange(needsPasswordChange(data.session) ? 'temporary' : 'recovery');
    return;
  }
  await afterLogin(data.session, gate.access);
}

function shownPasswordError(message, password) {
  const msg = String(message || 'Could not update the password.');
  if (password && msg.includes(password)) return 'Could not update the password.';
  return msg;
}

async function adoptRecovery(sb) {
  const tokens = recoveryFromHash(location.hash);
  if (tokens) {
    const { data, error } = await sb.auth.setSession(tokens);
    try { history.replaceState(null, '', location.pathname + location.search); } catch { /* ignore */ }
    if (error || !data.session) return { error: 'That reset link has expired. Ask an admin to send a new one.' };
    setRecoveryPending(true);
    return { ok: true, session: data.session };
  }
  const code = new URLSearchParams(location.search).get('code');
  if (!code) return null;
  const { data, error } = await sb.auth.exchangeCodeForSession(code);
  try {
    const clean = new URL(location.href);
    clean.searchParams.delete('code');
    history.replaceState(null, '', clean.pathname + clean.search + clean.hash);
  } catch { /* ignore */ }
  if (error || !data.session) return { error: 'That reset link has expired. Ask an admin to send a new one.' };
  setRecoveryPending(true);
  return { ok: true, session: data.session };
}

async function showPasswordChange(mode) {
  passwordGate = true;
  const { renderSetPassword } = await import('./pages/auth.js');
  const root = document.getElementById('app');
  const draw = (message) => {
    renderSetPassword(root, {
      mode,
      message,
      onSubmit: (password) => finishPasswordChange(mode, password, draw),
    });
  };
  draw('');
}

async function finishPasswordChange(mode, password, draw) {
  const problem = passwordError(password);
  if (problem) { draw(problem); return; }
  if (browserOffline()) { draw(OFFLINE_MESSAGE); return; }
  const sb = await getSupabase();
  if (!sb) { draw('This needs a connection.'); return; }
  const { data: before } = await sb.auth.getSession();
  const flagged = mode === 'temporary' || needsPasswordChange(before?.session);
  if (!flagged) {
    const { error } = await sb.auth.updateUser({ password });
    if (error) {
      const via = await invokeAccounts({ action: 'complete_change', password });
      if (via.error) { draw(shownPasswordError(publicPasswordFailure(error.message, password), password)); return; }
    }
  } else {
    const via = await invokeAccounts({ action: 'complete_change', password });
    if (via.error) {
      if (mode !== 'recovery') { draw(shownPasswordError(via.error, password)); return; }
      const { error } = await sb.auth.updateUser({ password });
      if (error) { draw(shownPasswordError(via.error, password)); return; }
    }
  }
  setRecoveryPending(false);
  const { data: refreshed, error: refreshErr } = await sb.auth.refreshSession();
  const session = refreshed?.session;
  if (refreshErr || !session || needsPasswordChange(session)) {
    await forceSignOut('Password saved. Sign in with your new password.');
    return;
  }
  const gate = await confirmAccess(sb, session);
  if (!gate.ok) {
    await forceSignOut(gate.reason === 'denied' ? 'This email is not allowed to sign in.' : 'Password saved. Sign in with your new password.');
    return;
  }
  passwordGate = false;
  await afterLogin(session, { ...gate.access, mustChangePassword: false });
}

async function showLogin(message) {
  const { renderLogin } = await import('./pages/auth.js');
  renderLogin(document.getElementById('app'), { message, signIn, signUp });
}

function needsConnection() {
  if (browserOffline()) return OFFLINE_MESSAGE;
  return '';
}

export async function setSeeAll(email, on) {
  const offline = needsConnection();
  if (offline) return { error: offline };
  const sb = await getSupabase();
  if (!sb) return { error: 'Needs a connection.' };
  const address = String(email || '').trim().toLowerCase();
  const { error } = await sb.rpc('admin_set_see_all', { p_email: address, p_on: Boolean(on) });
  if (error) return { error: error.message };
  if (address === String(profile?.email || '')) {
    profile = { ...profile, see_all: profile?.role === 'admin' || Boolean(on) };
    const cached = readCachedAccess();
    if (cached) writeCachedAccess({ ...cached, seeAll: profile.see_all, checkedAt: Date.now() });
    window.dispatchEvent(new Event('nwd-access'));
  }
  return { ok: true };
}

export async function setUserRole(email, role) {
  const offline = needsConnection();
  if (offline) return { error: offline };
  const sb = await getSupabase();
  if (!sb) return { error: 'Needs a connection.' };
  const { error } = await sb.rpc('admin_set_role', {
    p_email: String(email || '').trim().toLowerCase(),
    p_role: role,
  });
  if (error) return { error: error.message };
  if (String(email || '').trim().toLowerCase() === String(profile?.email || '')) {
    profile = { ...profile, role: role === 'admin' ? 'admin' : 'sales' };
    const cached = readCachedAccess();
    if (cached) writeCachedAccess({ ...cached, role: profile.role, checkedAt: Date.now() });
    mountAccount(document.getElementById('account'));
    window.dispatchEvent(new Event('nwd-access'));
  }
  return { ok: true };
}

export async function addRep(email, fullName, role) {
  const offline = needsConnection();
  if (offline) return { error: offline };
  const sb = await getSupabase();
  if (!sb) return { error: 'Needs a connection.' };
  const { error } = await sb.rpc('admin_add_user', {
    p_email: String(email || '').trim().toLowerCase(),
    p_name: String(fullName || '').trim(),
    p_role: role,
  });
  if (error) return { error: error.message };
  return { ok: true };
}

export async function revokeAccess(email) {
  const offline = needsConnection();
  if (offline) return { error: offline };
  const sb = await getSupabase();
  if (!sb) return { error: 'Needs a connection.' };
  const address = String(email || '').trim().toLowerCase();
  const { error } = await sb.rpc('admin_revoke_user', { p_email: address });
  if (error) return { error: error.message };
  const kicked = await sb.functions.invoke('revoke-sessions', { body: { email: address } });
  return { ok: true, sessionFunction: !kicked.error };
}

export async function restoreAccess(email) {
  const offline = needsConnection();
  if (offline) return { error: offline };
  const sb = await getSupabase();
  if (!sb) return { error: 'Needs a connection.' };
  const { error } = await sb.rpc('admin_restore_user', { p_email: String(email || '').trim().toLowerCase() });
  if (error) return { error: error.message };
  return { ok: true };
}

export async function loadRoster() {
  const offline = needsConnection();
  if (offline) return { error: offline };
  const sb = await getSupabase();
  if (!sb) return { error: 'Needs a connection.' };
  const { data, error } = await sb.rpc('admin_list_users');
  if (error) return { error: error.message };
  return { people: Array.isArray(data) ? data : [] };
}

export async function reassignEstimate(remoteId, ownerId) {
  const offline = needsConnection();
  if (offline) return { error: offline };
  const sb = await getSupabase();
  if (!sb) return { error: 'Needs a connection.' };
  const { error } = await sb.from('estimates').update({ owner_id: ownerId }).eq('id', remoteId);
  if (error) return { error: error.message };
  const local = findByRemote(remoteId);
  if (local) { local.ownerId = ownerId; origSave(local); }
  return { ok: true };
}

export async function loadAdmin() {
  const offline = needsConnection();
  if (offline) return { error: offline };
  const sb = await getSupabase();
  if (!sb) return { error: 'Needs a connection.' };
  const [people, rows] = await Promise.all([
    sb.from('profiles').select('id, email, full_name, role').order('full_name'),
    sb.from('estimates').select('id, owner_id, customer_name, customer_email, customer_phone, status, total_amount, updated_at, document, contracts(id, signer_name, signed_at)').order('updated_at', { ascending: false }),
  ]);
  if (people.error) return { error: people.error.message };
  if (rows.error) return { error: rows.error.message };
  return { people: people.data || [], estimates: rows.data || [] };
}

async function invokeAccounts(body) {
  const offline = needsConnection();
  if (offline) return { error: offline, status: 0 };
  const sb = await getSupabase();
  if (!sb) return { error: 'Needs a connection.', status: 0 };
  const { data, error } = await sb.functions.invoke('account-passwords', { body });
  if (!error) {
    if (body.action === 'list') return { people: (Array.isArray(data?.people) ? data.people : []).map((row) => toPublicAccount(row)), status: 200 };
    if (body.action === 'set_temp') {
      const temporaryPassword = typeof data?.temporaryPassword === 'string' ? data.temporaryPassword : '';
      if (!temporaryPassword) return { error: 'The password was set but was not returned. Set a new temporary password and give that one to the rep.', status: 502 };
      return { ok: true, temporaryPassword, signedOut: data?.signedOut !== false, status: 200 };
    }
    return { ok: true, status: 200 };
  }
  let status = Number(error.context?.status) || 0;
  let message = 'Request failed.';
  try {
    if (error.context && typeof error.context.clone === 'function') {
      const payload = await error.context.clone().json();
      if (payload?.error) message = String(payload.error);
    }
  } catch { /* keep the generic message */ }
  if (body.password && message.includes(body.password)) message = 'Could not update the password.';
  return { error: message, status };
}

export async function listAccounts() {
  return invokeAccounts({ action: 'list' });
}

export async function sendPasswordReset(email) {
  return invokeAccounts({
    action: 'send_reset',
    email: String(email || '').trim().toLowerCase(),
    redirectTo: location.origin + location.pathname,
  });
}

export async function setTemporaryPassword(email, password) {
  return invokeAccounts({
    action: 'set_temp',
    email: String(email || '').trim().toLowerCase(),
    password,
  });
}

const MARGIN_KEY = 'nwd.repMargins';

function readLocalMargins() {
  const rows = store.get(MARGIN_KEY, []);
  return Array.isArray(rows) ? rows : [];
}

function writeLocalMargins(rows) {
  store.set(MARGIN_KEY, rows);
}

export async function loadRepMargins() {
  const local = readLocalMargins();
  try {
    const sb = await getSupabase();
    if (!sb) return { people: local, remote: false };
    const { data, error } = await sb.from('rep_margin_profiles').select('email, full_name, start_margin, floor_margin');
    if (error) return { people: local, remote: false, error: error.message };
    const remote = (data || []).map((row) => ({
      email: String(row.email || '').trim().toLowerCase(),
      full_name: row.full_name || '',
      start_margin: Number(row.start_margin),
      floor_margin: Number(row.floor_margin),
    })).filter((row) => row.email);
    const byEmail = new Map(local.map((row) => [row.email, row]));
    for (const row of remote) byEmail.set(row.email, row);
    const people = [...byEmail.values()];
    writeLocalMargins(people);
    return { people, remote: true };
  } catch (err) {
    return { people: local, remote: false, error: err instanceof Error ? err.message : 'Could not load rep profiles.' };
  }
}

export async function saveRepMargin({ email, fullName, startPct, floorPct }) {
  const invalid = validateMarginPercents(startPct, floorPct);
  if (invalid) return { error: invalid };
  const row = {
    email: String(email || '').trim().toLowerCase(),
    full_name: String(fullName || '').trim(),
    start_margin: Math.round(Number(startPct) * 100) / 10000,
    floor_margin: Math.round(Number(floorPct) * 100) / 10000,
  };
  if (!row.email.includes('@')) return { error: 'Enter an email address.' };
  if (!row.full_name) return { error: 'Enter a name.' };
  const people = readLocalMargins().filter((item) => item.email !== row.email);
  people.push(row);
  writeLocalMargins(people);
  if (row.email === String(profile?.email || '').trim().toLowerCase()) {
    setMarginProfile({ email: row.email, start: row.start_margin, floor: row.floor_margin, enforced: true });
    window.dispatchEvent(new Event('nwd-margin'));
  }
  try {
    const sb = await getSupabase();
    if (!sb) return { ok: true, remote: false, row };
    const { error } = await sb.from('rep_margin_profiles').upsert({
      email: row.email,
      full_name: row.full_name,
      start_margin: row.start_margin,
      floor_margin: row.floor_margin,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'email' });
    if (error) return { ok: true, remote: false, error: error.message, row };
    return { ok: true, remote: true, row };
  } catch (err) {
    return { ok: true, remote: false, error: err instanceof Error ? err.message : 'Saved on this iPad only.', row };
  }
}

export async function applyOwnMargin() {
  const email = String(profile?.email || '').trim().toLowerCase();
  if (!email) {
    clearMarginProfile();
    return;
  }
  const { people } = await loadRepMargins();
  const row = (people || []).find((item) => item.email === email);
  if (!row || !Number.isFinite(Number(row.start_margin))) {
    clearMarginProfile();
    return;
  }
  setMarginProfile({ email, start: row.start_margin, floor: row.floor_margin, enforced: true });
}

export async function loadSignatures(contractId) {
  const sb = await getSupabase();
  if (!sb) return null;
  const { data, error } = await sb.from('contracts').select('signature_data, signer_name, signed_at').eq('id', contractId).maybeSingle();
  if (error || !data) return null;
  try { return { ...data, parsed: JSON.parse(data.signature_data || '{}') }; } catch { return { ...data, parsed: {} }; }
}
