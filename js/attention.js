// Counts the Mine tab shows. Each section registers its own number.
// The Mine tab bubble is the sum, so it matches the chips inside Mine.

const sources = {};

export function registerAttention(name, fn) {
  sources[name] = fn;
}

export function attention(name) {
  const fn = sources[name];
  const n = fn ? Number(fn()) : 0;
  return Number.isFinite(n) && n > 0 ? n : 0;
}

// The Mine tab bubble is new leads only. Follow-ups due are the More bubble,
// so the same call is not counted on both icons.
export function mineAttentionTotal(leadsN) {
  const leads = Math.max(0, Number(leadsN) || 0);
  return leads;
}
