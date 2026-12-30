// Lead autofill mapping. No network.
// Run: node tools/check_lead_fill.mjs
import { readFileSync } from 'node:fs';
import { applyLeadFill, customerHasText, filterPickerLeads, leadFillPatch, parseLeadAddress, pickerLeads } from '../js/lead-fill.js';

const fail = (msg) => { console.error('FAIL', msg); process.exitCode = 1; };
const eq = (actual, expected, msg) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) fail(msg + ' — ' + JSON.stringify(actual));
};
const has = (text, needle, msg) => {
  if (!String(text).includes(needle)) fail(msg + ' — missing ' + needle);
};
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

const lead = {
  id: 'lead-pat',
  owner_id: 'rep-eric',
  name: 'Pat Nguyen',
  phone: '(602) 555-0142',
  email: 'pat@example.com',
  address: '12 E Camelback Rd, Phoenix, AZ 85016',
  notes: 'Slider in the kitchen',
  source: 'ORGANIC_SEARCH',
  hubspot_contact_id: 'hs-9',
  hubspot_deal_id: 'deal-9',
  stage: 'new',
  created_at: '2026-12-14T18:00:00.000Z',
};

eq(parseLeadAddress(lead.address), {
  street: '12 E Camelback Rd',
  city: 'Phoenix',
  state: 'AZ',
  zip: '85016',
  address: lead.address,
}, 'a HubSpot address splits into street, city, state, and zip');

const patch = leadFillPatch(lead);
eq(patch.customer.first, 'Pat', 'the first name is the first word');
eq(patch.customer.last, 'Nguyen', 'the last name is the rest of the name');
eq(patch.customer.phone, lead.phone, 'phone is copied');
eq(patch.customer.email, lead.email, 'email is copied');
eq(patch.customer.city, 'Phoenix', 'city is copied');
eq(patch.customer.zip, '85016', 'zip is copied');
eq(patch.notes, 'Slider in the kitchen', 'notes are copied');
eq(patch.source, 'ORGANIC_SEARCH', 'source is copied');

const blank = { customer: { name: '', first: '', last: '', address: '', phone: '', email: '' }, notes: '' };
eq(applyLeadFill(blank, lead).applied, true, 'an empty form is filled without a confirm');
eq(blank.customer.name, 'Pat Nguyen', 'the stored name is first and last');
eq(blank.customer.address, lead.address, 'the job address keeps the full lead address');
eq(blank.customer.street, '12 E Camelback Rd', 'street is stored');
eq(blank.notes, 'Slider in the kitchen', 'notes land on the estimate');
eq(blank.source, 'ORGANIC_SEARCH', 'source lands on the estimate');
eq(blank.leadId, 'lead-pat', 'the estimate keeps the lead id');
eq(blank.hubspotContactId, 'hs-9', 'the HubSpot contact is reused');
eq(blank.hubspotChoice, 'existing', 'a picked lead is an existing HubSpot contact');

const typed = { customer: { first: 'Ada', last: '', phone: '', email: '', address: '' }, notes: '' };
eq(customerHasText(typed), true, 'a typed first name counts as text');
eq(applyLeadFill(typed, lead).needsConfirm, true, 'filled fields are not replaced until confirmed');
eq(typed.customer.first, 'Ada', 'the confirm leaves the typed name alone');
eq(applyLeadFill(typed, lead, { overwrite: true }).applied, true, 'confirm replaces the typed name');
eq(typed.customer.first, 'Pat', 'the lead name replaces the typed name');

const rows = [
  lead,
  { id: 'old', owner_id: 'rep-eric', name: 'Ada Brooks', stage: 'called', created_at: '2026-12-01T18:00:00.000Z', address: '1 Main, Mesa, AZ 85201' },
  { id: 'other', owner_id: 'rep-sam', name: 'Sam Patel', stage: 'new', created_at: '2026-12-15T18:00:00.000Z', address: '9 Central, Tempe, AZ 85281' },
  { id: 'wait', owner_id: null, name: 'Jo Kim', stage: 'new', created_at: '2026-12-13T18:00:00.000Z', address: '4 7th St, Phoenix, AZ 85004' },
  { id: 'won', owner_id: 'rep-eric', name: 'Won Job', stage: 'won', created_at: '2026-12-15T19:00:00.000Z' },
];
eq(pickerLeads(rows, { userId: 'rep-eric', admin: false }).map((row) => row.id), ['lead-pat', 'old'], 'a rep sees their own open leads, newest first');
eq(pickerLeads(rows, { userId: 'rep-eric', admin: true }).map((row) => row.id), ['other', 'lead-pat', 'wait', 'old'], 'an admin also sees unassigned and other reps');
eq(filterPickerLeads(pickerLeads(rows, { userId: 'rep-eric', admin: true }), 'phoenix').map((row) => row.id), ['lead-pat', 'wait'], 'search matches the city');

const page = read('../js/pages/estimate.js');
const leadsPage = read('../js/pages/leads.js');
const sw = read('../sw.js');
has(page, 'Pick from my leads', 'the customer form offers the lead picker');
has(page, "placeholder: 'Name, phone or city'", 'the lead search uses the same kind of input as the name fields');
has(page, "type: 'text', id: 'lead-pick-search'", 'the lead search is a text field, not an unstyled search box');
has(page, 'linkLeadEstimate', 'choosing a lead uses the existing link');
has(leadsPage, 'Start estimate', 'a lead card can start the estimate');
has(sw, "const CACHE = 'nwd-sales-v103-five-year-warranty'", 'service worker cache was bumped');
has(sw, 'js/lead-fill.js', 'the autofill module is cached');

if (process.exitCode) console.error('lead fill check failed');
else console.log('lead fill check ok');
