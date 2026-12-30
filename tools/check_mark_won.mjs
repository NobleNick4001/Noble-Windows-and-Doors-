// Mark a presented estimate won: amount, payment method, Phoenix date, HubSpot Closed Won.
// Run: node tools/check_mark_won.mjs
import { readFileSync } from 'node:fs';
import {
  CLOSED_WON_STAGE_ID, PAYMENT_METHODS, canMarkWon, depositPrefill, emptyWonDraft,
  methodLabel, paymentReady, phoenixCloseDate, phoenixWonDate, phoenixWonWhen, wonHubspotNote, wonSummary,
} from '../js/mark-won.js';

const fail = (msg) => { console.error('FAIL', msg); process.exitCode = 1; };
const eq = (actual, expected, msg) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) fail(msg + ' — ' + JSON.stringify(actual));
};
const has = (text, needle, msg) => {
  if (!String(text).includes(needle)) fail(msg + ' — missing ' + needle);
};
const lacks = (text, needle, msg) => {
  if (String(text).includes(needle)) fail(msg + ' — found ' + needle);
};
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

eq(canMarkWon({ status: 'presented' }), true, 'a presented estimate can be marked won');
eq(canMarkWon({ status: 'signed' }), true, 'a signed estimate can still be marked won');
eq(canMarkWon({ status: 'draft' }), false, 'a draft cannot be marked won');
eq(depositPrefill(9000), 5400, 'the deposit prefills at 60%');
eq(emptyWonDraft(9000).amount, '5400', 'the modal amount starts as the deposit');
eq(paymentReady({ amount: '5400', method: '' }), false, 'confirm stays off until a method is picked');
eq(paymentReady({ amount: '0', method: 'Check' }), false, 'confirm stays off until the amount is more than zero');
eq(paymentReady({ amount: '5400', method: 'Check' }), true, 'amount and Check can confirm');
eq(paymentReady({ amount: '5400', method: 'Other', other: '' }), false, 'Other needs a short description');
eq(paymentReady({ amount: '5400', method: 'Other', other: 'Zelle' }), true, 'Other with a description can confirm');
eq(PAYMENT_METHODS.join('|'), 'Credit card|Check|Cash|ACH / bank transfer|Financing|Other', 'the payment boxes are the six methods');
eq(methodLabel('Other', 'Zelle'), 'Zelle', 'Other uses the typed method');

eq(
  wonHubspotNote({ amount: 5400, method: 'Check', note: 'Paid at the kitchen table', rep: 'Alex Rivera' }),
  'Won – deposit $5,400 paid by Check – Paid at the kitchen table – marked by Alex Rivera',
  'the HubSpot note names the deposit, method, note, and rep',
);
eq(
  wonHubspotNote({ amount: 5400, method: 'Check', rep: 'Alex Rivera' }),
  'Won – deposit $5,400 paid by Check – marked by Alex Rivera',
  'a blank note stays out of the HubSpot line',
);

// 6:52 PM Phoenix on Dec 29 is already Dec 30 in UTC. The won date must stay Dec 29.
const evening = '2026-12-30T01:52:00.000Z';
eq(phoenixWonDate(evening), 'Dec 29, 2026', 'the won date uses the Phoenix calendar, not a UTC slice');
eq(phoenixCloseDate(evening), '2026-12-29', 'HubSpot closedate uses the Phoenix day');
has(wonSummary({
  status: 'won', amountPaid: 5400, paymentMethod: 'Check', wonAt: evening, wonBy: 'Alex Rivera',
}), 'Dec 29, 2026', 'the won summary shows the Phoenix date');
has(wonSummary({
  status: 'won', amountPaid: 5400, paymentMethod: 'Check', wonAt: evening, wonBy: 'Eric Havins',
}), 'Phoenix', 'the won summary labels Phoenix time');
has(wonSummary({
  status: 'won', amountPaid: 5400, paymentMethod: 'Check', wonAt: evening, wonBy: 'Eric Havins',
}), 'marked by Eric Havins', 'the won summary names the rep, not the customer');
const now = new Date();
const phoenixNow = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Phoenix', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
  hour: 'numeric', minute: '2-digit',
}).format(now);
eq(phoenixWonWhen(now.toISOString()), phoenixNow, 'the won time uses America/Phoenix, not a UTC slice');
const utcHour = now.getUTCHours();
const phoenixHour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Phoenix', hour: 'numeric', hour12: false }).format(now));
if (utcHour !== phoenixHour) {
  const utcLabel = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' }).format(now);
  if (phoenixWonWhen(now.toISOString()).includes(utcLabel) && utcHour !== phoenixHour) {
    fail('the won time used the UTC clock');
  }
}

eq(CLOSED_WON_STAGE_ID, '4066102990', 'Closed Won is the Residential stage from HubSpot');

const sw = read('../sw.js');
has(sw, "const CACHE = 'nwd-sales-v103-five-year-warranty'", 'service worker cache was bumped');
has(sw, 'js/mark-won.js', 'the mark-won module is cached');

const page = read('../js/pages/estimate.js');
has(page, 'Mark as won', 'a presented estimate has a Mark as won button');
has(page, 'canMarkWon(e)', 'the estimate page offers Mark as won after it is shown');
has(page, 'HubSpot will sync', 'a failed HubSpot win stays saved and can retry');
lacks(page, 'Sign the agreement before marking the deposit paid.', 'presented estimates are no longer blocked on a signature');

const cloud = read('../js/cloud.js');
has(cloud, "e.status !== 'presented' && e.status !== 'signed'", 'markWon accepts a presented estimate');
has(cloud, 'amountPaid', 'the win stores the amount paid');
has(cloud, 'paymentMethod', 'the win stores how they paid');
has(cloud, 'Marked won and saved. HubSpot will sync.', 'HubSpot failure still keeps the win');
has(cloud, "event !== 'won'", 'a failed won sync stays queued');

const hub = read('../supabase/functions/hubspot-sync/index.ts');
has(hub, "const CLOSED_WON_STAGE_ID = '4066102990'", 'hubspot-sync uses the Residential Closed Won id');
has(hub, "const RESIDENTIAL_PIPELINE_ID = '2458003176'", 'won deals stay on the Residential pipeline');
has(hub, 'closedate', 'winning a deal sets closedate');
has(hub, 'Won – deposit', 'winning a deal writes the payment note');
has(hub, 'amount_paid', 'hubspot-sync stores the amount paid when the columns exist');

const migration = read('../supabase/migrations/015_mark_won_payment.sql');
has(migration, 'amount_paid', 'the migration adds amount_paid');
has(migration, 'payment_method', 'the migration adds payment_method');
has(migration, 'won_on date', 'the migration stores the Phoenix won date');
has(migration, "new.status is distinct from 'won'", 'a signed estimate can move to won');
has(migration, 'close_follow_ups_on_outcome', 'winning stops open follow-ups');
eq(/pat-|sk_live|service_role key|eyJ/.test(migration), false, 'migration has no secrets');

const log = read('../js/log-followup.js');
has(log, "estimate.status !== 'presented' && estimate.status !== 'signed'", 'log follow-up can mark a presented estimate won');
has(read('../js/pages/leads.js'), 'Closed won', 'the Active leads list can show a lead closed as won');
has(read('../js/pages/leads.js'), 'closeLeadForEstimate', 'marking an estimate won closes the linked lead in the app');

if (process.exitCode) console.error('mark won check failed');
else console.log('mark won check ok');
