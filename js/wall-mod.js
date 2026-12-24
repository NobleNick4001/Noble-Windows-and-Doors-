// Wall modification for a multi-slide or bifold opening. Labor, not a window price.

export const WALL_STRUCTURAL = 'structural';
export const WALL_NONSTRUCTURAL = 'nonstructural';

const STRUCTURAL_DESCRIPTION = 'Modify existing wall opening, approx. {LF}\' wide, to accept new door system. Install temporary shoring to support wall and ceiling during reframing. Install plastic dust containment, move furniture, and protect floors. Demo existing wall, including framing, insulation, drywall and stucco; haul off and dispose. Reframe opening with new structural header/beam, hold-downs and framing. Includes relocation of electrical (switches/outlets) in the affected wall, insulation, drywall and stucco repairs (texture to match), and prime and paint repairs to match existing (client to provide paint match). Labor and materials. Does not include door or door installation, engineering or permit fees if required, or full-wall/whole-room paint.';

const NONSTRUCTURAL_DESCRIPTION = 'Minor modification of existing opening to accept new door system, no structural changes required. Includes framing adjustments, drywall and stucco repairs (texture to match), and prime and paint repairs to match existing. Labor and materials. Does not include door or door installation.';

export function wallModRate(install) {
  const n = Number(install?.wallModPerLf);
  return Number.isFinite(n) && n > 0 ? n : 850;
}

export function snapHalfFoot(raw) {
  const n = Number(String(raw ?? '').trim());
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * 2) / 2;
}

export function formatLf(feet) {
  const n = snapHalfFoot(feet);
  if (!(n > 0)) return '0';
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

export function wallModText(kind, feet) {
  if (kind === WALL_NONSTRUCTURAL) {
    return {
      title: 'Wall Modification – Non-Structural',
      description: NONSTRUCTURAL_DESCRIPTION,
    };
  }
  const lf = formatLf(feet);
  return {
    title: `Wall Modification – ${lf} ln ft`,
    description: STRUCTURAL_DESCRIPTION.replaceAll('{LF}', lf),
  };
}

export function wallModAmount(kind, feet, price, rate) {
  if (kind === WALL_NONSTRUCTURAL) {
    const n = Number(price);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
  }
  const lf = snapHalfFoot(feet);
  const each = Number(rate) > 0 ? Number(rate) : 850;
  return lf > 0 ? Math.round(lf * each * 100) / 100 : 0;
}

export function makeWallMod({ kind = WALL_STRUCTURAL, feet = 0, price = 0, rate = 850, id = '' } = {}) {
  const structural = kind !== WALL_NONSTRUCTURAL;
  const usedFeet = structural ? snapHalfFoot(feet) : 0;
  const amount = wallModAmount(structural ? WALL_STRUCTURAL : WALL_NONSTRUCTURAL, usedFeet, price, rate);
  if (!(amount > 0)) return null;
  const copy = wallModText(structural ? WALL_STRUCTURAL : WALL_NONSTRUCTURAL, usedFeet);
  return {
    id: id || `wall-${usedFeet}-${amount}`,
    kind: structural ? WALL_STRUCTURAL : WALL_NONSTRUCTURAL,
    feet: usedFeet,
    amount,
    title: copy.title,
    description: copy.description,
  };
}

export function refreshWallMod(row, rate = 850) {
  if (!row) return row;
  const copy = wallModText(row.kind, row.feet);
  row.title = copy.title;
  if (row.kind === WALL_STRUCTURAL) {
    row.feet = snapHalfFoot(row.feet);
    row.amount = wallModAmount(WALL_STRUCTURAL, row.feet, 0, rate);
    row.description = copy.description;
  }
  return row;
}

export function wallModTotal(list) {
  return Math.round((list || []).reduce((sum, row) => sum + (Number(row?.amount) || 0), 0) * 100) / 100;
}
