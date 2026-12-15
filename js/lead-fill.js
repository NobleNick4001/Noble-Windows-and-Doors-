// Map a lead onto a new estimate. No network.
import { joinCustomerName, splitCustomerName } from './core.js';
import { isBoardLead } from './lead-labels.js';

const FILLED_KEYS = ['first', 'last', 'phone', 'email', 'address'];

export function parseLeadAddress(address) {
  const raw = String(address || '').trim().replace(/\s+/g, ' ');
  const parts = raw.split(',').map((part) => part.trim()).filter(Boolean);
  const street = parts[0] || '';
  let city = '';
  let state = '';
  let zip = '';
  const rest = parts.slice(1).join(', ');
  const match = rest.match(/^(.*?)(?:,\s*|\s+)([A-Za-z]{2})(?:\s+(\d{5}(?:-\d{4})?))?$/);
  if (match && String(match[1] || '').trim()) {
    city = match[1].replace(/,/g, '').trim();
    state = match[2].toUpperCase();
    zip = match[3] || '';
  } else if (parts[1]) {
    city = parts[1];
  }
  return { street, city, state, zip, address: raw };
}

export function leadCity(address) {
  return parseLeadAddress(address).city;
}

export function leadFillPatch(lead) {
  const name = splitCustomerName(lead?.name);
  const place = parseLeadAddress(lead?.address);
  return {
    customer: {
      name: joinCustomerName(name.first, name.last),
      first: name.first,
      last: name.last,
      phone: String(lead?.phone || '').trim(),
      email: String(lead?.email || '').trim(),
      address: place.address,
      street: place.street,
      city: place.city,
      state: place.state,
      zip: place.zip,
    },
    notes: String(lead?.notes || '').trim(),
    source: String(lead?.source || '').trim(),
    leadId: lead?.id || '',
    hubspotContactId: String(lead?.hubspot_contact_id || '').trim(),
    hubspotDealId: String(lead?.hubspot_deal_id || '').trim(),
  };
}

export function customerHasText(estimate) {
  const customer = estimate?.customer || {};
  if (FILLED_KEYS.some((key) => String(customer[key] || '').trim())) return true;
  return !!String(estimate?.notes || '').trim();
}

// Copies the lead onto the estimate. Refuses when the form already has text
// unless overwrite is set, so a rep confirms before a name is replaced.
export function applyLeadFill(estimate, lead, { overwrite = false } = {}) {
  if (!estimate || typeof estimate !== 'object') return { applied: false, needsConfirm: false };
  if (!overwrite && customerHasText(estimate)) return { applied: false, needsConfirm: true };
  const patch = leadFillPatch(lead);
  estimate.customer = { ...(estimate.customer || {}) };
  for (const key of ['first', 'last', 'phone', 'email', 'address', 'street', 'city', 'state', 'zip']) {
    if (patch.customer[key]) estimate.customer[key] = patch.customer[key];
  }
  estimate.customer.name = joinCustomerName(estimate.customer.first, estimate.customer.last);
  if (patch.notes) estimate.notes = patch.notes;
  if (patch.source) estimate.source = patch.source;
  if (patch.leadId) estimate.leadId = patch.leadId;
  if (patch.hubspotContactId) {
    estimate.hubspotContactId = patch.hubspotContactId;
    estimate.hubspotChoice = 'existing';
  }
  if (patch.hubspotDealId) estimate.hubspotDealId = patch.hubspotDealId;
  return { applied: true, needsConfirm: false };
}

// Open leads for the signed-in rep. An admin also sees unassigned and other reps.
// Newest created_at first. Won, lost, invalid, and dismissed stay off the list.
export function pickerLeads(rows, { userId = '', admin = false } = {}) {
  return (rows || [])
    .filter((row) => isBoardLead(row) && (admin || row.owner_id === userId))
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
}

export function filterPickerLeads(rows, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return rows || [];
  return (rows || []).filter((row) => {
    const city = leadCity(row.address);
    return [row.name, row.phone, row.email, city, row.address].join(' ').toLowerCase().includes(q);
  });
}
