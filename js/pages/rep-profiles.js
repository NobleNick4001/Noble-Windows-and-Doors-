import { h, toast, validateMarginPercents } from '../core.js';
import { isAdmin, ACCOUNTS, loadRoster, loadRepMargins, saveRepMargin } from '../cloud.js';

const DEFAULT_START = '45';
const DEFAULT_FLOOR = '40';
let selected = '';
let added = [];

function slug(email) {
  return String(email || 'rep').toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'rep';
}
function pctText(fraction, fallback) {
  const n = Number(fraction);
  if (!Number.isFinite(n)) return fallback;
  const pct = n > 1 ? n : n * 100;
  const rounded = Math.round(pct * 100) / 100;
  return String(rounded);
}

export function repProfilesView({ people, note, onSelect, onSave, onAdd }) {
  const page = h('div', { class: 'page', id: 'rep-profiles' },
    h('h1', {}, 'Rep profiles'),
    h('p', { class: 'fine' }, 'Starting margin is the price that rep sees and presents. Lowest margin is as far as any discount can go. A starting margin of 45% keeps today’s prices. Nothing changes until you tap Save.'),
    note ? h('p', { class: 'note', id: 'rep-profiles-note' }, note) : null);
  const grid = h('div', { class: 'rep-grid', id: 'rep-grid' });
  for (const person of people) {
    const email = String(person.email || '').toLowerCase();
    const id = slug(email);
    const on = selected === email;
    const box = h('div', { class: 'rep-box' + (on ? ' on' : ''), id: 'rep-' + id },
      h('button', {
        type: 'button',
        class: 'rep-hit',
        id: 'open-' + id,
        'aria-expanded': on ? 'true' : 'false',
        onclick: () => onSelect(on ? '' : email),
      },
        h('b', {}, person.full_name || email),
        h('span', {}, person.role === 'admin' ? 'Admin' : 'Sales'),
        h('span', {}, `Starting margin ${person.startPct}%`),
        h('span', {}, `Lowest margin ${person.floorPct}%`)));
    if (on) {
      const startInput = h('input', {
        type: 'text', inputmode: 'decimal', id: 'start-' + id, value: person.startPct,
        'aria-label': 'Starting margin percent for ' + (person.full_name || email),
      });
      const floorInput = h('input', {
        type: 'text', inputmode: 'decimal', id: 'floor-' + id, value: person.floorPct,
        'aria-label': 'Lowest margin percent for ' + (person.full_name || email),
      });
      const err = h('p', { class: 'warn', id: 'err-' + id, hidden: true });
      box.append(h('form', {
        class: 'rep-form',
        onsubmit: async (ev) => {
          ev.preventDefault();
          const message = validateMarginPercents(startInput.value, floorInput.value);
          if (message) { err.hidden = false; err.textContent = message; return; }
          err.hidden = true;
          const btn = ev.target.querySelector('button');
          if (btn) btn.disabled = true;
          await onSave({ email, fullName: person.full_name || email, startPct: startInput.value, floorPct: floorInput.value });
        },
      },
        h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Starting margin %'), startInput),
        h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Lowest margin %'), floorInput),
        err,
        h('button', { type: 'submit', class: 'btn primary', id: 'save-' + id }, 'Save')));
    }
    grid.append(box);
  }
  page.append(grid);

  const nameInput = h('input', { type: 'text', id: 'new-rep-name', autocomplete: 'name', placeholder: 'Name' });
  const emailInput = h('input', { type: 'email', id: 'new-rep-email', autocomplete: 'off', placeholder: 'Email' });
  const startInput = h('input', { type: 'text', inputmode: 'decimal', id: 'new-rep-start', value: '65', 'aria-label': 'Starting margin percent for the new rep' });
  const floorInput = h('input', { type: 'text', inputmode: 'decimal', id: 'new-rep-floor', value: '40', 'aria-label': 'Lowest margin percent for the new rep' });
  const err = h('p', { class: 'warn', id: 'new-rep-error', hidden: true });
  page.append(h('div', { class: 'rep-box', id: 'rep-new' },
    h('b', {}, 'New rep'),
    h('p', { class: 'fine' }, 'Set the price they start from before they sign in. 65% start and 40% lowest is the usual first setting.'),
    h('form', {
      class: 'rep-form',
      id: 'new-rep-form',
      onsubmit: async (ev) => {
        ev.preventDefault();
        const email = String(emailInput.value || '').trim().toLowerCase();
        const fullName = String(nameInput.value || '').trim();
        if (!fullName) { err.hidden = false; err.textContent = 'Enter a name.'; return; }
        if (!email.includes('@')) { err.hidden = false; err.textContent = 'Enter an email address.'; return; }
        const message = validateMarginPercents(startInput.value, floorInput.value);
        if (message) { err.hidden = false; err.textContent = message; return; }
        err.hidden = true;
        await onAdd({ email, fullName, startPct: startInput.value, floorPct: floorInput.value });
      },
    },
      h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Name'), nameInput),
      h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Email'), emailInput),
      h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Starting margin %'), startInput),
      h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Lowest margin %'), floorInput),
      err,
      h('button', { type: 'submit', class: 'btn primary', id: 'save-new-rep' }, 'Save new rep'))));
  return page;
}

function mergePeople(roster, margins) {
  const saved = new Map((margins || []).map((row) => [String(row.email || '').toLowerCase(), row]));
  const list = [];
  const seen = new Set();
  const add = (person) => {
    const email = String(person.email || '').trim().toLowerCase();
    if (!email || seen.has(email)) return;
    seen.add(email);
    const row = saved.get(email);
    list.push({
      email,
      full_name: person.full_name || person.fullName || row?.full_name || email,
      role: person.role || 'sales',
      startPct: row ? pctText(row.start_margin, DEFAULT_START) : DEFAULT_START,
      floorPct: row ? pctText(row.floor_margin, DEFAULT_FLOOR) : DEFAULT_FLOOR,
    });
  };
  (roster || []).forEach(add);
  if (!list.length) ACCOUNTS.forEach((account) => add(account));
  added.forEach(add);
  for (const row of saved.values()) {
    if (!seen.has(row.email)) add({ email: row.email, full_name: row.full_name, role: 'sales' });
  }
  return list;
}

export async function render(root, source) {
  if (!isAdmin() && !source) {
    root.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'card' }, h('h1', {}, 'Rep profiles'), h('p', {}, 'Only the admin account can open this page.'))));
    return;
  }
  let roster = source?.roster || [];
  let margins = source?.margins || [];
  let remote = !!source?.remote;
  let remoteError = source?.error || '';
  if (!source) {
    root.replaceChildren(h('div', { class: 'page' }, h('h1', {}, 'Rep profiles'), h('p', { class: 'muted' }, 'Loading reps…')));
    const [rosterRes, marginRes] = await Promise.all([loadRoster(), loadRepMargins()]);
    roster = rosterRes.people || [];
    margins = marginRes.people || [];
    remote = !!marginRes.remote;
    remoteError = rosterRes.error && !roster.length ? '' : (marginRes.error || '');
    if (!roster.length && rosterRes.error) remoteError = remoteError || rosterRes.error;
  }
  const people = mergePeople(roster, margins);
  const note = remote
    ? 'Saved profiles are stored for each rep. Only an admin can change them.'
    : 'Saved on this iPad for now. The database update is not installed yet, so other devices will not see a profile until that update is applied.';
  const redraw = () => render(root, { roster, margins, remote, error: remoteError || note });
  root.replaceChildren(repProfilesView({
    people,
    note: remoteError && !remote ? note : note,
    onSelect: (email) => { selected = email; redraw(); },
    onSave: async (fields) => {
      const res = await saveRepMargin(fields);
      if (res.error && !res.ok) { toast(res.error); return; }
      const email = fields.email;
      margins = margins.filter((row) => row.email !== email);
      margins.push(res.row);
      toast(res.remote ? 'Profile saved.' : 'Profile saved on this iPad. Other devices update after the database change is applied.');
      selected = email;
      redraw();
    },
    onAdd: async (fields) => {
      const res = await saveRepMargin(fields);
      if (res.error && !res.ok) { toast(res.error); return; }
      added = added.filter((row) => row.email !== fields.email);
      added.push({ email: fields.email, full_name: fields.fullName, role: 'sales' });
      margins = margins.filter((row) => row.email !== fields.email);
      margins.push(res.row);
      toast(res.remote ? 'New rep profile saved.' : 'New rep profile saved on this iPad.');
      selected = fields.email;
      redraw();
    },
  }));
}
