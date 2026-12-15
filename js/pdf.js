// Builds the contract PDF and the estimate PDF in the browser (no server).
import { fmt, totals, summaryLines, settings, data, compactWindowLine, windowSections, quoteLine, rowAmountText, grilleKind } from './core.js';
import { droppedExtra } from './held-configs.js';
import { currentProfile } from './cloud.js';
import { windowDrawingSVG } from './drawings.js';
import { isPrehungLine, migratePrehungEstimate } from './prehung.js';
import { renderPrehungPng } from './door-figure.js';

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function chunk(n) {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '');
  return ONES[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' ' + chunk(n % 100) : '');
}
function words(n) {
  if (!n) return 'zero';
  const parts = [];
  for (const [name, v] of [['billion', 1e9], ['million', 1e6], ['thousand', 1e3]]) {
    if (n >= v) { parts.push(chunk(Math.floor(n / v)) + ' ' + name); n %= v; }
  }
  if (n) parts.push(chunk(n));
  return parts.join(' ');
}
export function moneyWords(amount) {
  const cents = Math.round(Math.abs(Number(amount) || 0) * 100);
  const dollars = Math.floor(cents / 100);
  const c = String(cents % 100).padStart(2, '0');
  const text = words(dollars);
  return text.charAt(0).toUpperCase() + text.slice(1) + ` and ${c}/100`;
}
export function contractPay(total, depositPct = 60) {
  const cents = Math.round((Number(total) || 0) * 100);
  const deposit = Math.round(cents * (Number(depositPct) || 0) / 100);
  return { total: cents / 100, deposit: deposit / 100, balance: (cents - deposit) / 100 };
}

const plain = (s) => String(s ?? '').replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/×/g, 'x').replace(/\u00a0/g, ' ');

function jsPDF() {
  const lib = window.jspdf;
  if (!lib?.jsPDF) throw new Error('PDF library did not load');
  return new lib.jsPDF({ unit: 'pt', format: 'letter', compress: true });
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const maxW = 320;
      const scale = Math.min(1, maxW / img.naturalWidth);
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * scale));
      c.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const g = c.getContext('2d');
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      resolve({ data: c.toDataURL('image/jpeg', 0.82), w: c.width, h: c.height, fmt: 'JPEG' });
    };
    img.onerror = () => reject(new Error(url));
    img.src = url;
  });
}

function writer(doc) {
  const margin = 40;
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const maxW = pageW - margin * 2;
  let y = margin;
  function newPage() { doc.addPage(); y = margin; }
  function need(h) { if (y + h > pageH - 36) newPage(); }
  function text(str, { size = 10, bold = false, gap = 3, indent = 0, color = [17, 17, 17] } = {}) {
    const body = plain(str);
    if (!body) { y += gap; return; }
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    doc.setTextColor(...color);
    const lines = doc.splitTextToSize(body, maxW - indent);
    const lh = size + 2.5;
    if (y + lines.length * lh > pageH - 36) newPage();
    doc.text(lines, margin + indent, y + size);
    y += lines.length * lh + gap;
  }
  function rule() {
    need(8);
    doc.setDrawColor(242, 140, 40);
    doc.setLineWidth(2);
    doc.line(margin, y, pageW - margin, y);
    y += 10;
  }
  function image(dataUrl, w, h) {
    if (!dataUrl) return;
    need(h + 4);
    try { doc.addImage(dataUrl, 'PNG', margin, y, w, h); } catch { return; }
    y += h + 4;
  }
  function pair(left, right, { size = 10, bold = false, gap = 0, color = [17, 17, 17] } = {}) {
    const leftBody = plain(left);
    const rightBody = plain(right);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(size);
    const rightW = rightBody ? doc.getTextWidth(rightBody) + 10 : 0;
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    const lines = leftBody ? doc.splitTextToSize(leftBody, Math.max(40, maxW - rightW)) : [''];
    const lh = size + 2.5;
    if (y + lines.length * lh > pageH - 36) newPage();
    doc.setTextColor(...color);
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    if (leftBody) doc.text(lines, margin, y + size);
    if (rightBody) {
      doc.setFont('helvetica', 'bold');
      doc.text(rightBody, pageW - margin, y + size, { align: 'right' });
    }
    y += Math.max(lines.length, 1) * lh + gap;
  }
  return { text, pair, rule, image, need, newPage, get y() { return y; }, set y(v) { y = v; }, margin, maxW, pageW, pageH, doc };
}

async function drawHeader(w, company) {
  let logo = null;
  try { logo = await loadImage('assets/noble-logo-trim.png'); } catch { /* header text still prints */ }
  const top = w.y;
  let textTop = top;
  if (logo) {
    const h = 34;
    const lw = Math.min(150, h * (logo.w / logo.h));
    try { w.doc.addImage(logo.data, logo.fmt || 'PNG', w.margin, top, lw, h); } catch { /* ignore */ }
    textTop = top + 2;
  }
  const lines = [company.name, company.address, company.phone, company.email, ...(String(company.license || '').split('\n').map((s) => s.trim()).filter(Boolean)), company.hours].filter(Boolean);
  w.doc.setFont('helvetica', 'normal');
  w.doc.setFontSize(8);
  w.doc.setTextColor(17, 17, 17);
  lines.forEach((line, i) => {
    w.doc.setFont('helvetica', i === 0 ? 'bold' : 'normal');
    w.doc.text(plain(line), w.pageW - w.margin, textTop + 9 + i * 10, { align: 'right' });
  });
  w.y = Math.max(top + (logo ? 40 : 0), textTop + lines.length * 10) + 6;
  w.rule();
}

const fdate = (t) => new Date(t).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

function sigBlock(w, label, dataUrl, when) {
  w.text(label, { size: 11, bold: true, gap: 2 });
  if (dataUrl) w.image(dataUrl, Math.min(w.maxW, 280), 64);
  else {
    w.need(16);
    w.doc.setDrawColor(80, 80, 80);
    w.doc.setLineWidth(0.6);
    w.doc.line(w.margin, w.y + 10, w.margin + 220, w.y + 10);
    w.y += 16;
  }
  w.text('Date: ' + (when ? fdate(when) : fdate(Date.now())), { size: 9, gap: 8, color: [40, 40, 40] });
}

export async function makeContractPdf(model) {
  const doc = jsPDF();
  const w = writer(doc);
  const a = model.agreement;
  const co = model.company;
  await drawHeader(w, co);
  w.text(a.title, { size: 16, bold: true, gap: 6, color: [29, 117, 188] });
  w.text('Estimate # ' + model.number, { size: 10, gap: 8 });
  const row = (label, value) => w.text(label + '  ' + (value || '—'), { size: 11, gap: 4 });
  row('Submitted by:', model.submittedBy);
  row('Contract submitted to:', model.customer.name);
  row('Property address:', model.customer.address);
  row('Home Phone and/ or cell phone:', model.customer.phone);
  row('Email Address:', model.customer.email);
  w.text('Specifications of work needed:', { size: 11, bold: true, gap: 1 });
  w.text(model.specifications || '—', { size: 11, gap: 6 });
  if ((model.lines || []).length) {
    w.text('Windows', { size: 11, bold: true, gap: 2 });
    writeCompactWindows(w, model.lines, { lines: model.lines, stuccoRepair: model.stuccoRepair });
  }
  for (const mod of model.wallMods || []) {
    if (!(Number(mod.amount) > 0)) continue;
    w.text(mod.title || 'Wall Modification', { size: 11, bold: true, gap: 1 });
    w.text(mod.description || '', { size: 9, gap: 1 });
    w.text(fmt(mod.amount), { size: 11, bold: true, gap: 4 });
  }
  row('Estimated completion date:', model.completionDate ? fdate(model.completionDate + 'T12:00:00') : '');
  (model.summary || []).forEach((line) => w.text(line.label + '  ' + rowAmountText(line), { size: 11, gap: line.note ? 1 : 1 }));
  (model.summary || []).filter((line) => line.note).forEach((line) => w.text(line.note, { size: 9, gap: 2 }));
  w.text('Project Total Cost  ' + fmt(model.pay.total), { size: 12, bold: true, gap: 3 });
  w.text(a.depositLabel + '  ' + fmt(model.pay.deposit), { size: 11, gap: 2 });
  w.text(a.balanceLabel + '  ' + fmt(model.pay.balance), { size: 11, gap: 8 });
  w.text(a.promise, { size: 10, gap: 4 });
  w.text(model.words + ' Dollars (' + fmt(model.pay.total) + ').', { size: 11, bold: true, gap: 4 });
  w.text(a.payNote, { size: 10, bold: true, gap: 6 });
  w.text(a.initialLead, { size: 10, gap: 2 });
  if (model.initials) {
    w.image(model.initials, 180, 48);
    w.text('Date: ' + fdate(model.signedOn.initials || Date.now()), { size: 9, gap: 4 });
  }
  w.text(a.initialRest, { size: 10, gap: 6 });
  w.text(a.ack, { size: 10, gap: 8 });
  sigBlock(w, 'Purchaser 1', model.signatures.p1a, model.signedOn.p1a);
  sigBlock(w, 'Purchaser 2' + (model.signatures.p2a ? '' : ' (optional)'), model.signatures.p2a, model.signedOn.p2a);

  w.newPage();
  await drawHeader(w, co);
  w.text(a.termsTitle, { size: 13, bold: true, gap: 6, color: [29, 117, 188] });
  a.clauses.forEach((clause, i) => w.text((i + 1) + '.  ' + clause, { size: 8.5, gap: 3 }));
  w.y += 6;
  sigBlock(w, 'Purchaser 1', model.signatures.p1b, model.signedOn.p1b);
  sigBlock(w, 'Purchaser 2' + (model.signatures.p2b ? '' : ' (optional)'), model.signatures.p2b, model.signedOn.p2b);
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(80, 80, 80);
    doc.text('Page ' + i + ' of ' + pages, w.pageW - w.margin, w.pageH - 22, { align: 'right' });
  }
  return doc.output('blob');
}

function writeCompactWindows(w, lines, estimate) {
  for (const section of windowSections(lines)) {
    w.text(section.brandName, { size: 11, bold: true, gap: 2, color: [29, 117, 188] });
    for (const l of section.lines) {
      const row = compactWindowLine(l, { includeBrand: false, ascii: true, estimate });
      w.pair(row.title, row.priceText || fmt(row.price), { size: 10, bold: true, gap: 0 });
      w.text(row.detail, { size: 8, gap: 2, color: [92, 101, 112] });
      if (row.features?.length) w.text(row.features.map((feature) => '- ' + feature).join('   '), { size: 8, gap: 4, color: [14, 76, 146] });
    }
  }
}

// Every emailed line drawing sits in this same box. The window's own W:H
// decides the shape inside the box. Frame and sash thickness follow real inches.
export const ELEVATION_BOX = { w: 62, h: 48 };
export const FRAME_FACE_IN = 2.75;
export const SASH_FACE_IN = 1.25;
const ELEVATION_BLOCK = ELEVATION_BOX.h + 14;

export function fitElevation(wIn, hIn, box = ELEVATION_BOX) {
  const w = Math.max(1, Number(wIn) || 1);
  const h = Math.max(1, Number(hIn) || 1);
  const aspect = w / h;
  let dw = box.w;
  let dh = dw / aspect;
  if (dh > box.h) {
    dh = box.h;
    dw = dh * aspect;
  }
  return { wIn: w, hIn: h, dw, dh, scale: dw / w };
}

function glassFlags(line) {
  const ids = new Set([...(line?.options || []), ...(line?.addons || [])]);
  return { obscure: ids.has('obscure'), grid: grilleKind(line) };
}

function archOutline(w, h, inset) {
  const x = inset;
  const y = inset;
  const iw = Math.max(1, w - inset * 2);
  const ih = Math.max(1, h - inset * 2);
  const r = Math.min(iw / 2, ih * 0.48);
  const bodyTop = y + r;
  const cx = x + iw / 2;
  const steps = 12;
  const pts = [[x, y + ih], [x, bodyTop]];
  for (let i = 1; i < steps; i++) {
    const a = Math.PI * (1 - i / steps);
    pts.push([cx + r * Math.cos(a), bodyTop - r * Math.sin(a)]);
  }
  pts.push([x + iw, bodyTop], [x + iw, y + ih]);
  return { pts, body: { x, y: bodyTop, w: iw, h: Math.max(1, ih - r) }, apex: { x: cx, y: bodyTop - r } };
}

export function elevationModel(line, box = ELEVATION_BOX) {
  const fit = fitElevation(line?.w, line?.h, box);
  const { dw, dh, scale } = fit;
  const type = line?.type || 'picture';
  let face = scale * FRAME_FACE_IN;
  const faceCap = Math.min(dw, dh) * 0.22;
  if (face > faceCap) face = faceCap;
  if (face < 0.55) face = 0.55;
  const ix = face;
  const iy = face;
  const iw = Math.max(1, dw - face * 2);
  const ih = Math.max(1, dh - face * 2);
  let sash = Math.min(scale * SASH_FACE_IN, face * 0.85, iw / 7, ih / 7);
  if (!(sash > 0.4)) sash = 0.4;
  const panes = [];
  const add = (x, y, w, h, op) => {
    if (w > 0.8 && h > 0.8) panes.push({ x, y, w, h, op: op || '' });
  };
  let arch = null;
  if (type === 'arch' || type === 'archtop') {
    arch = { outer: archOutline(dw, dh, 0), inner: archOutline(dw, dh, face) };
    const body = arch.inner.body;
    add(body.x, body.y, body.w, body.h, '');
  } else if (type === 'dcasement') {
    const each = (iw - sash) / 2;
    add(ix, iy, each, ih, 'casement');
    add(ix + each + sash, iy, each, ih, 'casement-right');
  } else if (type === 'hslider' || type === '2panel') {
    const each = (iw - sash) / 2;
    add(ix, iy, each, ih, '');
    add(ix + each + sash, iy, each, ih, 'slide-left');
  } else if (type === 'xox') {
    const each = (iw - sash * 2) / 3;
    add(ix, iy, each, ih, 'slide-right');
    add(ix + each + sash, iy, each, ih, '');
    add(ix + (each + sash) * 2, iy, each, ih, 'slide-left');
  } else if (type === '4panel') {
    const each = (iw - sash * 3) / 4;
    add(ix, iy, each, ih, '');
    add(ix + (each + sash), iy, each, ih, 'slide-right');
    add(ix + (each + sash) * 2, iy, each, ih, 'slide-left');
    add(ix + (each + sash) * 3, iy, each, ih, '');
  } else if (type === 'vslider') {
    const each = (ih - sash) / 2;
    add(ix, iy, iw, each, '');
    add(ix, iy + each + sash, iw, each, 'slide-up');
  } else if (type === 'dshung' || type === 'twin_vslider') {
    const eachW = (iw - sash) / 2;
    const eachH = (ih - sash) / 2;
    add(ix, iy, eachW, eachH, '');
    add(ix, iy + eachH + sash, eachW, eachH, 'slide-up');
    add(ix + eachW + sash, iy, eachW, eachH, '');
    add(ix + eachW + sash, iy + eachH + sash, eachW, eachH, 'slide-up');
  } else if (type === 'hvb') {
    const vent = (ih - sash) / 3;
    const picture = vent * 2;
    add(ix, iy, iw, picture, '');
    add(ix, iy + picture + sash, iw, vent, 'awning');
  } else if (type === 'casement') {
    add(ix, iy, iw, ih, 'casement');
  } else if (type === 'awning') {
    add(ix, iy, iw, ih, 'awning');
  } else {
    add(ix, iy, iw, ih, '');
  }
  return { dw, dh, scale, face, sash, type, frameRatio: face / dw, panes, arch, flags: glassFlags(line) };
}

function drawPoly(doc, pts, ox, oy) {
  if (!pts || pts.length < 2) return;
  const rel = [];
  for (let i = 1; i < pts.length; i++) rel.push([pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]]);
  doc.lines(rel, ox + pts[0][0], oy + pts[0][1], [1, 1], 'S', true);
}

function hatchRect(doc, x, y, w, h) {
  if (w < 3 || h < 3) return;
  const step = 3.4;
  doc.setDrawColor(176, 184, 192);
  doc.setLineWidth(0.25);
  for (let d = -h + step; d < w; d += step) {
    const x1 = Math.max(0, d);
    const x2 = Math.min(w, h + d);
    if (x2 - x1 < 0.5) continue;
    doc.line(x + x1, y + (x1 - d), x + x2, y + (x2 - d));
  }
}

function drawGrids(doc, pane, kind, scale, ox, oy) {
  const x = ox + pane.x;
  const y = oy + pane.y;
  if (pane.w < 5 || pane.h < 5) return;
  doc.setDrawColor(35, 35, 35);
  doc.setLineWidth(0.32);
  if (kind === 'prairie') {
    const inset = Math.min(scale * 3.5, pane.w * 0.28, pane.h * 0.28);
    if (inset < 1 || pane.w - inset * 2 < 2 || pane.h - inset * 2 < 2) return;
    doc.rect(x + inset, y + inset, pane.w - inset * 2, pane.h - inset * 2);
    return;
  }
  const cols = Math.max(2, Math.round((pane.w / scale) / 14));
  const rows = Math.max(2, Math.round((pane.h / scale) / 16));
  for (let c = 1; c < cols; c++) {
    const lx = x + (pane.w * c) / cols;
    doc.line(lx, y, lx, y + pane.h);
  }
  for (let r = 1; r < rows; r++) {
    const ly = y + (pane.h * r) / rows;
    doc.line(x, ly, x + pane.w, ly);
  }
}

function arrow(doc, x1, y1, x2, y2) {
  doc.setLineDashPattern([], 0);
  doc.setDrawColor(25, 25, 25);
  doc.setLineWidth(0.55);
  doc.line(x1, y1, x2, y2);
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const len = Math.min(3.2, Math.hypot(x2 - x1, y2 - y1) * 0.55);
  doc.line(x2, y2, x2 - len * Math.cos(ang - 0.5), y2 - len * Math.sin(ang - 0.5));
  doc.line(x2, y2, x2 - len * Math.cos(ang + 0.5), y2 - len * Math.sin(ang + 0.5));
}

function chevron(doc, ax, ay, bx, by, cx, cy) {
  doc.setDrawColor(25, 25, 25);
  doc.setLineWidth(0.5);
  doc.setLineDashPattern([1.5, 1.15], 0);
  doc.line(ax, ay, bx, by);
  doc.line(ax, ay, cx, cy);
  doc.setLineDashPattern([], 0);
}

function drawMark(doc, pane, ox, oy) {
  const x = ox + pane.x;
  const y = oy + pane.y;
  const pad = Math.min(1.6, pane.w * 0.1, pane.h * 0.1);
  if (pane.op === 'slide-left' || pane.op === 'slide-right' || pane.op === 'slide-up') {
    const cx = x + pane.w / 2;
    const cy = y + pane.h / 2;
    const len = pane.op === 'slide-up' ? Math.min(pane.h * 0.34, 11) : Math.min(pane.w * 0.34, 11);
    if (len < 2.4) return;
    if (pane.op === 'slide-left') arrow(doc, cx + len / 2, cy, cx - len / 2, cy);
    else if (pane.op === 'slide-right') arrow(doc, cx - len / 2, cy, cx + len / 2, cy);
    else arrow(doc, cx, cy + len / 2, cx, cy - len / 2);
    return;
  }
  if (pane.op === 'casement' && pane.w > 6 && pane.h > 6) {
    chevron(doc, x + pane.w - pad, y + pane.h / 2, x + pad, y + pad, x + pad, y + pane.h - pad);
  } else if (pane.op === 'casement-right' && pane.w > 6 && pane.h > 6) {
    chevron(doc, x + pad, y + pane.h / 2, x + pane.w - pad, y + pad, x + pane.w - pad, y + pane.h - pad);
  } else if (pane.op === 'awning' && pane.w > 6 && pane.h > 6) {
    chevron(doc, x + pane.w / 2, y + pane.h - pad, x + pad, y + pad, x + pane.w - pad, y + pad);
  }
}

function svgToPng(svg, w, h) {
  return new Promise((resolve, reject) => {
    if (typeof document === 'undefined') { reject(new Error('no document')); return; }
    const img = new Image();
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const finish = (err, data) => { URL.revokeObjectURL(url); err ? reject(err) : resolve(data); };
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        finish(null, canvas.toDataURL('image/png'));
      } catch (err) { finish(err); }
    };
    img.onerror = () => finish(new Error('svg'));
    img.src = url;
  });
}

// The emailed PDF keeps the line drawing it already had if the SVG will not rasterize.
async function lineDrawingImage(line) {
  if (isPrehungLine(line)) {
    try { return await renderPrehungPng(line, data.prehung); }
    catch { return null; }
  }
  try {
    const drawn = windowDrawingSVG(line, { boxW: 280, boxH: 230 });
    const url = await svgToPng(drawn.svg, 280, 230);
    return url ? { url, w: 280, h: 230, fmt: 'PNG' } : null;
  } catch {
    return null;
  }
}

function drawElevation(doc, colX, colW, top, line, sizeText) {
  const model = elevationModel(line);
  const ox = colX + (colW - model.dw) / 2;
  const oy = top + (ELEVATION_BOX.h - model.dh) / 2;
  doc.setDrawColor(20, 20, 20);
  doc.setLineWidth(0.8);
  doc.setLineDashPattern([], 0);
  if (model.arch) drawPoly(doc, model.arch.outer.pts, ox, oy);
  else doc.rect(ox, oy, model.dw, model.dh);
  if (model.flags.obscure) {
    model.panes.forEach((pane) => hatchRect(doc, ox + pane.x, oy + pane.y, pane.w, pane.h));
  }
  doc.setDrawColor(20, 20, 20);
  doc.setLineWidth(0.6);
  doc.setLineDashPattern([], 0);
  if (model.arch) {
    drawPoly(doc, model.arch.inner.pts, ox, oy);
    const body = model.arch.inner.body;
    doc.line(ox + body.x, oy + body.y, ox + body.x + body.w, oy + body.y);
    doc.line(ox + model.arch.inner.apex.x, oy + model.arch.inner.apex.y, ox + model.arch.inner.apex.x, oy + body.y);
  } else {
    model.panes.forEach((pane) => doc.rect(ox + pane.x, oy + pane.y, pane.w, pane.h));
  }
  if (model.flags.grid) {
    model.panes.forEach((pane) => drawGrids(doc, pane, model.flags.grid, model.scale, ox, oy));
  }
  model.panes.forEach((pane) => drawMark(doc, pane, ox, oy));
  doc.setLineDashPattern([], 0);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6);
  doc.setTextColor(70, 70, 70);
  const cap = plain(sizeText || '');
  if (cap) doc.text(cap, colX + colW / 2, top + ELEVATION_BOX.h + 9, { align: 'center', maxWidth: colW - 2 });
}

const QUOTE_ROC = 'ROC #364772 / #364771';

function drawFeatureTick(doc, x, baseline) {
  doc.setDrawColor(241, 90, 34);
  doc.setLineWidth(1.15);
  const y = baseline - 1;
  doc.line(x, y - 2, x + 2.1, y + 1.2);
  doc.line(x + 2.1, y + 1.2, x + 6.2, y - 4.4);
}

function salesRep(explicit) {
  const given = String(explicit || '').trim();
  if (given) return given;
  const profile = currentProfile() || {};
  return profile.full_name || profile.email || settings.salesperson || '';
}

function customerLines(e) {
  const c = e.customer || {};
  return [c.name, c.address, c.phone, c.email].map((s) => String(s || '').trim()).filter(Boolean);
}

export async function makeEstimatePdf(e, opts = {}) {
  if (migratePrehungEstimate(data.prehung, e)) { /* prices on the lines are current */ }
  const doc = jsPDF();
  const margin = 36;
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const right = pageW - margin;
  const width = right - margin;
  const cols = [
    { key: 'num', label: '#', w: 22, align: 'center' },
    { key: 'elev', label: '', w: 84, align: 'center' },
    { key: 'location', label: 'Location', w: 72, align: 'left' },
    { key: 'desc', label: 'Description', w: 196, align: 'left' },
    { key: 'size', label: 'Size', w: 72, align: 'left' },
    { key: 'qty', label: 'Qty', w: 28, align: 'center' },
    { key: 'price', label: 'Price', w: width - 22 - 84 - 72 - 196 - 72 - 28, align: 'right' },
  ];
  const t = totals(e);
  const co = settings.company || {};
  const rep = salesRep(opts.repName);
  let y = margin;

  const rule = (y0, weight = 0.6, color = [14, 58, 99]) => {
    doc.setDrawColor(...color);
    doc.setLineWidth(weight);
    doc.line(margin, y0, right, y0);
  };
  const wrapped = (text, max, size, bold) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    return doc.splitTextToSize(plain(text), max);
  };

  function drawLetterhead() {
    let logo = null;
    const top = y;
    let leftBottom = top;
    return loadImage('assets/noble-logo-trim.png').then((img) => { logo = img; }).catch(() => {}).then(() => {
      if (logo) {
        const h = 36;
        const lw = Math.min(150, h * (logo.w / logo.h));
        try { doc.addImage(logo.data, logo.fmt || 'JPEG', margin, top, lw, h); } catch { /* text header still prints */ }
        leftBottom = top + h + 6;
      }
      const company = [co.name || 'Noble Windows & Doors LLC', co.address, co.phone || '(623) 810-3460', QUOTE_ROC].filter(Boolean);
      company.forEach((line, i) => {
        const lines = wrapped(line, 250, i === 0 ? 11 : 8, i === 0);
        doc.setTextColor(14, 58, 99);
        doc.text(lines, margin, leftBottom + (i === 0 ? 11 : 8));
        leftBottom += lines.length * (i === 0 ? 13 : 10);
      });
      const boxW = 230;
      const boxX = right - boxW;
      const who = customerLines(e);
      const rows = [
        ['Quote #', e.number || ''],
        ['Date', fdate(e.created)],
        ['Customer', who.length ? who.join('\n') : '—'],
        ['Sales rep', rep || '—'],
      ];
      doc.setFillColor(14, 58, 99);
      doc.rect(boxX, top, boxW, 18, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(255, 255, 255);
      doc.text('QUOTE', boxX + boxW / 2, top + 13, { align: 'center' });
      let by = top + 18;
      rows.forEach(([label, value]) => {
        const valueLines = wrapped(value, boxW - 78, 8, false);
        const rowH = Math.max(16, valueLines.length * 10 + 6);
        doc.setDrawColor(14, 58, 99);
        doc.setLineWidth(0.6);
        doc.rect(boxX, by, boxW, rowH);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(14, 58, 99);
        doc.text(label, boxX + 6, by + 11);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(17, 17, 17);
        doc.text(valueLines, boxX + 70, by + 11);
        by += rowH;
      });
      y = Math.max(leftBottom, by) + 12;
      rule(y - 6, 1.4);
    });
  }

  function headerRow() {
    let x = margin;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(14, 58, 99);
    cols.forEach((col) => {
      const tx = col.align === 'right' ? x + col.w - 2 : col.align === 'center' ? x + col.w / 2 : x + 2;
      doc.text(col.label.toUpperCase(), tx, y + 11, { align: col.align === 'left' ? 'left' : col.align });
      x += col.w;
    });
    y += 16;
    rule(y, 1);
    y += 6;
  }

  await drawLetterhead();
  headerRow();

  const items = (e.lines || []).map((line, i) => ({ n: i + 1, line, ...quoteLine(line, { ascii: true, estimate: e }) }));
  for (const mod of e.wallMods || []) {
    if (!(Number(mod.amount) > 0)) continue;
    items.push({
      n: items.length + 1,
      location: '',
      title: mod.title || 'Wall Modification',
      details: [mod.description || ''],
      size: '',
      qty: 1,
      price: Number(mod.amount) || 0,
    });
  }
  for (const item of items) item.drawing = await lineDrawingImage(item.line);
  (e.extras || []).forEach((extra) => {
    if (droppedExtra(extra) || !(Number(extra.amount) > 0)) return;
    items.push({
      n: items.length + 1,
      location: '',
      title: extra.label || 'Additional item',
      details: [],
      size: '',
      qty: 1,
      price: Number(extra.amount) || 0,
    });
  });

  function rowHeight(item) {
    const descW = cols[3].w - 6;
    const title = wrapped(item.title, descW, 9, true);
    const rest = item.details.flatMap((d) => wrapped(d, descW, 8, false));
    const feats = (item.features || []).map((feature) => wrapped(feature, descW - 14, 8, false));
    const featLines = feats.reduce((n, lines) => n + lines.length, 0);
    const loc = wrapped(item.location || '', cols[2].w - 4, 8, false);
    const size = wrapped(item.size || '', cols[4].w - 4, 8, false);
    const elev = item.drawing ? 84 : (item.line ? ELEVATION_BLOCK : 24);
    const featH = featLines ? featLines * 10 + 4 : 0;
    const h = Math.max(elev, title.length * 11 + rest.length * 10 + featH + 10, loc.length * 10 + 10, size.length * 10 + 10);
    return { title, rest, feats, loc, size, h };
  }

  items.forEach((item) => {
    const drawn = rowHeight(item);
    if (y + drawn.h > pageH - 40) {
      doc.addPage();
      y = margin;
      headerRow();
    }
    let x = margin;
    const base = y + 10;
    doc.setTextColor(17, 17, 17);
    const paint = (text, col, yy, size, bold, align) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(size);
      const tx = align === 'right' ? x + col.w - 2 : align === 'center' ? x + col.w / 2 : x + 2;
      doc.text(text, tx, yy, { align: align === 'left' ? 'left' : align });
    };
    paint(String(item.n), cols[0], base, 8, false, 'center');
    x += cols[0].w;
    if (item.drawing) {
      const maxW = cols[1].w - 4;
      const maxH = 78;
      let iw = maxW;
      let ih = iw * (item.drawing.h / item.drawing.w);
      if (ih > maxH) { ih = maxH; iw = ih * (item.drawing.w / item.drawing.h); }
      const ix = x + (cols[1].w - iw) / 2;
      try { doc.addImage(item.drawing.url, item.drawing.fmt || 'PNG', ix, y + 2, iw, ih); }
      catch { drawElevation(doc, x, cols[1].w, y + 2, item.line, item.size); }
    } else if (item.line) drawElevation(doc, x, cols[1].w, y + 2, item.line, item.size);
    x += cols[1].w;
    drawn.loc.forEach((line, i) => paint(line, cols[2], base + i * 10, 8, false, 'left'));
    x += cols[2].w;
    let dy = 0;
    drawn.title.forEach((line) => { paint(line, cols[3], base + dy, 9, true, 'left'); dy += 11; });
    drawn.rest.forEach((line) => { paint(line, cols[3], base + dy, 8, false, 'left'); dy += 10; });
    if (drawn.feats.length) dy += 2;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(17, 17, 17);
    drawn.feats.forEach((lines) => {
      drawFeatureTick(doc, x + 2, base + dy);
      lines.forEach((line) => {
        doc.text(line, x + 12, base + dy);
        dy += 10;
      });
    });
    x += cols[3].w;
    drawn.size.forEach((line, i) => paint(line, cols[4], base + i * 10, 8, false, 'left'));
    x += cols[4].w;
    paint(String(item.qty), cols[5], base, 8, false, 'center');
    x += cols[5].w;
    paint(item.priceText || fmt(item.price), cols[6], base, 8, true, 'right');
    y += drawn.h;
    rule(y, 0.4, [197, 205, 214]);
    y += 4;
  });

  const pct = Number(data.agreement?.depositPct) || 60;
  const pay = contractPay(t.total, pct);
  const laborNote = summaryLines(t).find((row) => row.note)?.note || '';
  const totalRows = [
    ...summaryLines(t).map((row) => ({ label: row.label, value: rowAmountText(row), strong: false })),
    { label: 'TOTAL', value: fmt(t.total), strong: true },
    { label: `Deposit (${pct}%)`, value: fmt(pay.deposit), strong: false },
    { label: `Final (${100 - pct}%)`, value: fmt(pay.balance), strong: false },
  ];
  const boxW = 250;
  const boxH = totalRows.length * 16 + 8;
  if (y + boxH > pageH - 36) { doc.addPage(); y = margin; }
  y += 8;
  totalRows.forEach((row) => {
    doc.setFont('helvetica', row.strong ? 'bold' : 'normal');
    doc.setFontSize(row.strong ? 11 : 9);
    doc.setTextColor(17, 17, 17);
    if (row.strong) { rule(y, 1.2, [17, 17, 17]); y += 4; }
    doc.text(plain(row.label), right - boxW, y + 11);
    doc.text(row.value, right, y + 11, { align: 'right' });
    y += 16;
  });
  y += 8;
  if (laborNote) {
    const noteLines = wrapped(laborNote, width, 8, false);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(92, 101, 112);
    doc.text(noteLines, margin, y + 8);
    y += noteLines.length * 10 + 6;
  }
  if (e.notes) {
    const notes = wrapped(e.notes, width, 8, false);
    if (y + notes.length * 10 > pageH - 36) { doc.addPage(); y = margin; }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(14, 58, 99);
    doc.text('Notes', margin, y + 10);
    y += 14;
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(17, 17, 17);
    doc.text(notes, margin, y + 8);
    y += notes.length * 10 + 8;
  }
  const terms = wrapped(settings.terms || '', width, 7.5, false);
  if (y + 16 + terms.length * 9 > pageH - 28) { doc.addPage(); y = margin; }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(14, 58, 99);
  doc.text('Terms', margin, y + 10);
  y += 14;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(17, 17, 17);
  doc.text(terms, margin, y + 8);

  for (const shot of e.overlays || []) {
    if (!shot?.image) continue;
    doc.addPage();
    y = margin;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(14, 58, 99);
    doc.text('Window overlay', margin, y + 12);
    y += 22;
    const cap = wrapped(shot.caption || 'Window overlay', width, 9, false);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(17, 17, 17);
    doc.text(cap, margin, y + 9);
    y += cap.length * 12 + 4;
    if (shot.note) {
      const note = wrapped(shot.note, width, 8, false);
      doc.setTextColor(77, 100, 120);
      doc.text(note, margin, y + 8);
      y += note.length * 10 + 8;
    }
    try {
      const props = doc.getImageProperties(shot.image);
      const maxW = width;
      const maxH = pageH - y - margin;
      const scale = Math.min(maxW / props.width, maxH / props.height);
      doc.addImage(shot.image, 'JPEG', margin, y, props.width * scale, props.height * scale);
    } catch { /* a photo that will not embed is left as the caption */ }
  }
  return doc.output('blob');
}
