// Plain words for lead sources and stages. Reps never see a margin label here.

const SOURCE_LABELS = {
  OFFLINE: 'Offline',
  ORGANIC_SEARCH: 'Google search',
  PAID_SEARCH: 'Google ad',
  PAID_SOCIAL: 'Facebook/Instagram ad',
  SOCIAL_MEDIA: 'Social media',
  DIRECT_TRAFFIC: 'Website',
  REFERRALS: 'Referral',
  EMAIL_MARKETING: 'Email',
  OTHER_CAMPAIGNS: 'Campaign',
  HUBSPOT: 'HubSpot',
};

export function sourceLabel(source) {
  const raw = String(source || '').trim();
  if (!raw) return '';
  const key = raw.toUpperCase().replace(/[\s-]+/g, '_');
  if (SOURCE_LABELS[key]) return SOURCE_LABELS[key];
  if (SOURCE_LABELS[raw]) return SOURCE_LABELS[raw];
  return raw.replace(/[_-]+/g, ' ').toLowerCase().replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
}

const STAGE_LABELS = {
  new: 'New',
  called: 'Called',
  appointment: 'Appointment',
  presented: 'Shown',
  follow_up: 'Follow-up',
  signed: 'Signed, deposit due',
  won: 'Deposit paid',
  lost: 'No',
  invalid: 'Invalid',
  dismissed: 'Dismissed',
};

export function stageLabel(stage) {
  const key = String(stage || '').trim();
  if (STAGE_LABELS[key]) return STAGE_LABELS[key];
  return sourceLabel(key);
}

export function isNewLead(row) {
  return !!row && row.stage === 'new' && !row.called_at && isBoardLead(row);
}

export function isActiveLead(row) {
  return !!row && ['called', 'appointment', 'presented', 'follow_up', 'signed'].includes(row.stage);
}

export function isBoardLead(row) {
  if (!row) return false;
  return !['won', 'lost', 'invalid', 'dismissed'].includes(row.stage);
}

export function repBlockReason(person) {
  const id = person?.id || person?.profile_id || '';
  if (!id) return 'Not signed in yet';
  const missing = [];
  if (!String(person.hubspot_owner_id || '').trim()) missing.push('No HubSpot owner');
  if (!String(person.phone || '').trim()) missing.push('No mobile');
  return missing.join(' · ');
}

export function lastTouch(row) {
  const marks = [
    ['Appointment', row?.appointment_at],
    ['Called', row?.called_at],
    ['Assigned', row?.assigned_at],
    ['Added', row?.created_at],
  ].filter((pair) => pair[1]);
  marks.sort((a, b) => String(b[1]).localeCompare(String(a[1])));
  return marks[0] || null;
}
