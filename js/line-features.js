// Customer-facing feature chips for one quote line. The rep builder does not use this.
// Glass, screen, and Milgard warranty lines follow Nick's confirmed product rules.
// Andersen and IWC warranty lines are shortened from the manufacturer's own warranty.
//
// Still omitted:
// - High-heat glazing bead on doors, V250, A250, and AX650. Nick limited it to V300 and V400 windows.
// - Full Lifetime Warranty on V250 and A250.
// - A screen on AX650. The catalog says those doors have no screen.
// - Argon on AX650. Nick named SunCoat Max for every Milgard line, and argon for Andersen and IWC.
// - IWC glass-breakage coverage. The IWC warranty extends that only to Gentry 5400.
// - Prehung (Steves) features. That sheet has no feature or warranty list.

const VINYL = new Set(['V250', 'V300', 'V400']);
const MILGARD_DOOR_TYPES = new Set(['2panel', '3panel', '4panel']);
const LIFETIME_SERIES = new Set(['V300', 'V400']);
const GLASS = 'SunCoat Max Low-E glass';
const ANDERSEN_WARRANTY = 'Transferable 20-year glass and 10-year parts limited warranty';
const IWC_WARRANTY = 'Lifetime limited warranty for the original single-family homeowner (not transferable)';

const BRAND_NAMES = {
  milgard: 'Milgard',
  andersen: 'Andersen',
  iwc: 'IWC',
  prl: 'PRL',
};

const SERIES_NAMES = {
  V250: 'V250',
  V300: 'V300',
  V400: 'V400',
  A250: 'A250',
  AX650: 'AX650',
  100: '100 Series',
  8200: '8200',
  8900: '8900 Doors',
  max: 'Max multi-slide',
  bifold: 'Bifold',
};

const TYPE_NAMES = {
  hslider: 'Horizontal Slider',
  vslider: 'Vertical Slider (Single Hung)',
  dshung: 'Double Single Hung',
  picture: 'Picture',
  casement: 'Casement',
  dcasement: 'Double casement',
  archtop: 'Equal-leg arch top',
  arch_xo: 'Arch / eyebrow XO',
  arch_xox: 'Arch / eyebrow XOX',
  arch_hr: 'Half-round single hung',
  arch_over_xo: 'Arch over XO',
  arch_over_xox: 'Arch over XOX',
  arch: 'Shape / Arch Top',
  awning: 'Awning',
  twin_vslider: 'Double Single Hung',
  twin_casement: 'Twin casement',
  arch_sh: 'Arch single hung',
  specialty_arch: 'Specialty arch',
  patio_door_2p: 'Patio door (2-panel)',
  xox: 'XOX Horizontal Slider',
  hvb: 'Half Vent Below Picture',
  '2panel': '2-Panel Sliding Door (OX/XO)',
  '3panel': '3-Panel Sliding Door',
  '4panel': '4-Panel Sliding Door (OXXO)',
  stack2: '2-panel stacking',
  stack3: '3-panel stacking',
  stack4: '4-panel stacking',
  pocket2: '2-panel pocket',
  pocket3: '3-panel pocket',
  pocket4: '4-panel pocket',
  bifold3: '3-panel bifold',
  bifold4: '4-panel bifold',
  bifold5: '5-panel bifold',
  custom_supplier: 'Custom unit',
  multislide: 'Multi-slide',
  bifold: 'Bifold',
};

function brandOf(line) {
  const brand = line?.brand;
  if (brand === 'iwc_window' || brand === 'iwc_door') return 'iwc';
  return brand || '';
}

function selectedIds(line) {
  const ids = new Set([...(line?.addons || []), ...(line?.options || [])]);
  if (line?.tempered) ids.add('tempered');
  if (line?.pureview) ids.add('pureview');
  if (line?.laminated) ids.add('laminated');
  if (line?.obscure && line.obscure !== 'none') ids.add('obscure');
  return ids;
}

function addGlassUpgrades(features, picked) {
  const has = (re) => features.some((feature) => re.test(feature));
  if (picked.has('tempered')) {
    if (!has(/tempered/i)) features.push('Tempered glass');
  } else if (picked.has('tempered_lower') && !has(/tempered/i)) {
    features.push('Tempered glass (lower sash)');
  }
  if (picked.has('laminated') && !has(/laminated/i)) features.push('Laminated glass');
  if (picked.has('obscure') && !has(/obscur/i)) features.push('Obscured glass');
}

function addPureView(features, picked) {
  if (picked.has('pureview')) features.push('PureView screen');
}

function screenIncluded(features) {
  features.push('Screen included');
}

export function lineFeatures(line) {
  if (!line || line.customSupplier || line.type === 'custom_supplier') return [];
  if (line.brand === 'prehung' || line.pricingMode === 'prehung') return [];
  const brand = brandOf(line);
  const series = String(line.series || '');
  const type = String(line.type || '');
  const picked = selectedIds(line);
  const features = [];

  if (brand === 'milgard' && series === 'AX650') {
    features.push(GLASS);
    features.push('Tempered glass');
    return features;
  }

  if (brand === 'milgard' && (VINYL.has(series) || series === 'A250')) {
    if (LIFETIME_SERIES.has(series)) {
      features.push('Full Lifetime Warranty');
      features.push('Accidental glass breakage coverage');
    }
    if (LIFETIME_SERIES.has(series) && !MILGARD_DOOR_TYPES.has(type)) features.push('High-heat glazing bead');
    features.push(GLASS);
    features.push('Argon gas fill');
    screenIncluded(features);
    addGlassUpgrades(features, picked);
    addPureView(features, picked);
    return features;
  }

  if (brand === 'milgard') {
    features.push(GLASS);
    screenIncluded(features);
    addGlassUpgrades(features, picked);
    addPureView(features, picked);
    return features;
  }

  if (brand === 'andersen') {
    features.push(ANDERSEN_WARRANTY);
    features.push('Dual-Pane Low-E SmartSun glass');
    features.push('Argon gas fill');
    // Patio door price includes tempered glass and the full fiberglass screen.
    if (type === 'patio_door_2p') features.push('Tempered glass');
    screenIncluded(features);
    if (picked.has('truscene')) features.push('TruScene screen');
    addGlassUpgrades(features, picked);
    return features;
  }

  if (brand === 'iwc' && series === '8900') {
    features.push(IWC_WARRANTY);
    features.push('Xtreme Low-E glass');
    features.push('Tempered glass');
    features.push('Argon gas fill');
    features.push('Deluxe screen included');
    features.push('Stainless rollers');
    features.push('Black flush handle');
    addGlassUpgrades(features, picked);
    return features;
  }

  if (brand === 'iwc' && series === '8200') {
    features.push(IWC_WARRANTY);
    features.push('Xtreme Low-E glass');
    features.push('Argon gas fill');
    // The fitted slider includes a standard screen. Picture does not.
    if (type === 'hslider' || picked.has('screen')) screenIncluded(features);
    addGlassUpgrades(features, picked);
    return features;
  }

  if (brand === 'iwc' && series === '8800') {
    features.push(IWC_WARRANTY);
    features.push('Thermally broken frame');
    features.push('Low-E glass');
    return features;
  }

  if (brand === 'prl') {
    features.push(line.glass === 'ea' ? 'Energy Advantage glass' : 'Solarban 70 glass');
    if (line.thermal) features.push('Max Thermal');
    if (line.nailOn) features.push('Nail-on screen');
    return features;
  }

  return features;
}

export function customerLineTitle(line) {
  if (!line) return 'Window';
  if (line.brand === 'prehung' || line.pricingMode === 'prehung') return 'Prehung door';
  if (line.customSupplier || line.type === 'custom_supplier') {
    return String(line.customDescription || '').trim() || 'Custom unit';
  }
  const brand = brandOf(line);
  const series = String(line.series || '');
  if (brand === 'prl') {
    const panels = Number(line.panels) || 0;
    const kind = line.type === 'bifold' || series === 'bifold' ? 'bifold' : 'Max multi-slide';
    return `PRL ${kind}${panels ? `, ${panels}-panel` : ''}`;
  }
  if (brand === 'milgard' && series === 'AX650') {
    return `Milgard AX650 ${TYPE_NAMES[line.type] || ''}`.replace(/\s+/g, ' ').trim();
  }
  const name = BRAND_NAMES[brand] || '';
  const seriesName = SERIES_NAMES[series] || series;
  const type = TYPE_NAMES[line.type] || '';
  return [name, seriesName, type].filter(Boolean).join(' ') || 'Window';
}

export function customerLinePriceText(line) {
  if (line?.quoteRequired) return 'Get a PRL quote';
  if (line?.unavailable) return 'Not available';
  if (line?.pricePending) return 'Price pending';
  if (line?.unpriced) return 'Not priced';
  const qty = Number(line?.qty) || 1;
  const amount = (Number(line?.unit) || 0) * qty;
  return amount.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}
