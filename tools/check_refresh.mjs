// Refresh feedback: count toast, Phoenix time, empty copy. No network.
// Run: node tools/check_refresh.mjs
import { readFileSync } from 'node:fs';
import { adminRefreshMessage, lastRefreshedLabel, repRefreshMessage, unassignedHintLabel } from '../js/pages/leads.js';

const fail = (msg) => { console.error('FAIL', msg); process.exitCode = 1; };
const eq = (actual, expected, msg) => {
  if (actual !== expected) fail(msg + ' — ' + JSON.stringify(actual));
};
const has = (text, needle, msg) => {
  if (!String(text).includes(needle)) fail(msg + ' — missing ' + needle);
};
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

eq(repRefreshMessage(3, 3), 'Up to date · 3 leads', 'an unchanged list says it is up to date');
eq(repRefreshMessage(0, 1), '1 new', 'one added lead says 1 new');
eq(repRefreshMessage(1, 3), '2 new', 'a higher count says how many are new');
eq(repRefreshMessage(4, 1), 'Up to date · 1 lead', 'a shorter list is not called new');
eq(adminRefreshMessage({ imported: 2, updated: 1 }), 'Leads refreshed · 2 new', 'imported leads are the new count');
eq(adminRefreshMessage({ pull: { imported: 2, updated: 0 } }), 'Leads refreshed · 2 new', 'a nested pull count is used');
eq(adminRefreshMessage({ imported: 0, updated: 4 }), 'No new leads', 'updates without imports are not new leads');
eq(adminRefreshMessage({}), 'Leads refreshed.', 'a response with no count keeps the plain toast');
eq(unassignedHintLabel(2), '2 unassigned leads waiting on the Leads tab', 'the admin hint names the waiting count');
eq(unassignedHintLabel(1), '1 unassigned lead waiting on the Leads tab', 'one waiting lead stays singular');

const evening = new Date('2026-12-15T01:52:00.000Z');
const label = lastRefreshedLabel(evening).replace(/\s+/g, ' ');
eq(label, 'Last refreshed 6:52 PM', '6:52 PM Phoenix is not shown as the UTC time');
eq(label.includes('1:52'), false, 'the UTC hour is not sliced onto the page');

const page = read('../js/pages/leads.js');
const sw = read('../sw.js');
has(page, 'New leads come in automatically every 5 minutes during business hours. Your manager assigns them to you.', 'the empty New Leads card explains the 5-minute pull');
has(page, "href: '#/leads'", 'the waiting hint opens the Leads tab');
has(page, 'aria-busy', 'Refresh marks itself busy');
has(page, "class: 'spin'", 'Refresh shows a spinner while it runs');
has(page, 'res.error', 'a failed reload shows the error and keeps the old rows');
has(sw, "const CACHE = 'nwd-sales-v103-five-year-warranty'", 'service worker cache was bumped');

if (process.exitCode) console.error('refresh check failed');
else console.log('refresh check ok');
