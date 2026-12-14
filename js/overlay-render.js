// Draws a window to scale from data/overlay-specs.json and warps it with a true
// 4-point homography. No DOM except the canvas pixels the page passes in.

const STYLE_CUSTOMER = {
  hslider: 'Horizontal Slider',
  vslider: 'Vertical Slider (Single Hung)',
  picture: 'Picture',
};

export function specSeriesId(series) {
  if (series === 'andersen100' || series === '100' || series === 'A100') return 'A100';
  return series;
}

export function fieldIn(field) {
  if (field == null) return 0;
  if (typeof field === 'number') return field;
  return Number(field.in) || 0;
}

export function seriesSpec(specs, series) {
  return specs?.series?.[specSeriesId(series)] || null;
}

export function colorHex(specs, series, color) {
  const id = specSeriesId(series);
  return specs?.colors?.[color]?.bySeries?.[id]?.hex || '#F4F4F1';
}

export function customerColor(specs, color) {
  return specs?.colors?.[color]?.customer || color;
}

export function frameOffered(specs, series, frame) {
  const s = seriesSpec(specs, series);
  if (!s) return false;
  return (s.frames || []).includes(frame);
}

export function lipIn(specs, series, frame) {
  if (frame === 'block' || frame === 'nailfin') return 0;
  const row = specs?.frames?.[frame];
  if (!row) return 0;
  if (row.seriesLip) return fieldIn(row.seriesLip[specSeriesId(series)]);
  return fieldIn(row.lipIn);
}

export function sightlineIn(specs, series, frame) {
  const id = specSeriesId(series);
  const over = specs?.frames?.[frame]?.seriesLip?.[id];
  if (over && over.sightlineIn) return over.sightlineIn;
  return fieldIn(seriesSpec(specs, series)?.sightlineIn);
}

export function frameFaceIn(specs, series, frame) {
  const id = specSeriesId(series);
  const over = specs?.frames?.[frame]?.seriesLip?.[id];
  if (over && over.frameFaceIn) return over.frameFaceIn;
  return fieldIn(seriesSpec(specs, series)?.frameFaceIn);
}

export function usesDrawing(specs, series, type, color) {
  const s = seriesSpec(specs, series);
  if (!s) return false;
  if (!(s.styles || []).includes(type)) return false;
  if (!(s.colors || []).includes(color)) return false;
  return true;
}

export function layoutWindow(specs, { series, type, frame, widthIn, heightIn }) {
  const s = seriesSpec(specs, series);
  const w = Math.max(8, Number(widthIn) || specs?.nominal?.widthIn || 36);
  const h = Math.max(8, Number(heightIn) || specs?.nominal?.heightIn || 48);
  const lip = lipIn(specs, series, frame);
  const sight = sightlineIn(specs, series, frame);
  let face = frameFaceIn(specs, series, frame);
  if (!(face > 0) || face > sight - 0.2) face = Math.min(sight * 0.45, sight - 0.3);
  const sash = Math.max(0.35, sight - face);
  const meet = type === 'vslider' ? fieldIn(s?.checkRailIn) : fieldIn(s?.meetingIn);
  return {
    widthIn: w,
    heightIn: h,
    lip,
    sight,
    face,
    sash,
    meet: Math.max(0.6, meet || 1.25),
    outerW: w + 2 * lip,
    outerH: h + 2 * lip,
    glassW: type === 'picture' ? w - 2 * sight : w - 2 * sight - (type === 'hslider' ? Math.max(0.6, meet || 1.25) : 0),
    glassH: type === 'picture' ? h - 2 * sight : h - 2 * sight - (type === 'vslider' ? Math.max(0.6, meet || 1.25) : 0),
  };
}

function mix(hex, toward, t) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  const m = parseInt(String(toward).replace('#', ''), 16);
  const ch = (s, d) => Math.max(0, Math.min(255, Math.round(s + (d - s) * t)));
  const r = ch((n >> 16) & 255, (m >> 16) & 255);
  const g = ch((n >> 8) & 255, (m >> 8) & 255);
  const b = ch(n & 255, m & 255);
  return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
}

let uidN = 0;
function uid() { uidN += 1; return 'w' + uidN; }

function rect(x, y, w, h, fill, extra = '') {
  if (w <= 0 || h <= 0) return '';
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${extra}/>`;
}

function glass(id, x, y, w, h, tint) {
  return `<g>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#${id}sky)"/>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${tint}" opacity="0.16"/>
    <path d="M${x},${y} L${x + w * 0.72},${y} L${x},${y + h * 0.42} Z" fill="#fff" opacity="0.28"/>
    <path d="M${x + w * 0.15},${y + h} L${x + w},${y + h * 0.55} L${x + w},${y + h} Z" fill="#ffffff" opacity="0.07"/>
    <rect x="${x}" y="${y}" width="${w}" height="${Math.max(0.08, h * 0.045)}" fill="#000" opacity="0.18"/>
    <rect x="${x}" y="${y + h - Math.max(0.06, h * 0.03)}" width="${w}" height="${Math.max(0.06, h * 0.03)}" fill="#000" opacity="0.12"/>
  </g>`;
}

function gridLines(x, y, w, h, kind, bar, prairie) {
  if (!kind || w < 4 || h < 4) return '';
  const ink = 'rgba(40,44,48,0.55)';
  let d = '';
  if (kind === 'prairie') {
    const ix = Math.min(prairie, w * 0.28);
    const iy = Math.min(prairie, h * 0.28);
    d += `<rect x="${x + ix}" y="${y + iy}" width="${w - 2 * ix}" height="${h - 2 * iy}" fill="none" stroke="${ink}" stroke-width="${bar}"/>`;
    return d;
  }
  const cols = w < 18 ? 1 : w < 34 ? 2 : 3;
  const rows = h < 18 ? 1 : h < 34 ? 2 : 3;
  for (let i = 1; i < cols; i++) {
    const gx = x + (w * i) / cols;
    d += `<line x1="${gx}" y1="${y}" x2="${gx}" y2="${y + h}" stroke="${ink}" stroke-width="${bar}"/>`;
  }
  for (let i = 1; i < rows; i++) {
    const gy = y + (h * i) / rows;
    d += `<line x1="${x}" y1="${gy}" x2="${x + w}" y2="${gy}" stroke="${ink}" stroke-width="${bar}"/>`;
  }
  return d;
}

function sashRing(x, y, w, h, t, fill, edge) {
  return rect(x, y, w, t, fill) + rect(x, y + h - t, w, t, fill)
    + rect(x, y, t, h, fill) + rect(x + w - t, y, t, h, fill)
    + `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="${edge}" stroke-width="0.03"/>`;
}

export function renderWindowSVG(specs, opts) {
  const series = specSeriesId(opts.series);
  const type = opts.type || 'hslider';
  const frame = opts.frame || 'block';
  const lay = layoutWindow(specs, { ...opts, series, frame });
  const base = colorHex(specs, series, opts.color);
  const hi = mix(base, '#ffffff', base.toLowerCase() === '#f4f4f1' || base.toLowerCase() === '#f1eee5' ? 0.35 : 0.28);
  const faceCol = base;
  const lo = mix(base, '#000000', 0.38);
  const edge = mix(base, '#000000', 0.55);
  const lipCol = mix(base, '#000000', 0.08);
  const lipHi = mix(base, '#ffffff', 0.18);
  const id = uid();
  const pad = 0.55;
  const W = lay.outerW;
  const H = lay.outerH;
  const ox = lay.lip;
  const oy = lay.lip;
  const fw = lay.widthIn;
  const fh = lay.heightIn;
  const face = lay.face;
  const sash = lay.sash;
  const sight = lay.sight;
  const grids = opts.grids || '';
  const bar = fieldIn(specs?.grids?.barIn) || 0.625;
  const prairie = fieldIn(specs?.grids?.prairieInsetIn) || 4;
  const tint = '#9eb8c4';

  let body = '';
  if (lay.lip > 0) {
    const L = lay.lip;
    body += rect(0, 0, W, L, lipCol);
    body += rect(0, H - L, W, L, lo);
    body += rect(0, 0, L, H, lipCol);
    body += rect(W - L, 0, L, H, lo);
    body += rect(L * 0.15, L * 0.15, W - L * 0.3, Math.max(0.06, L * 0.12), lipHi);
    if (frame === 'zbar') {
      const rib = Math.min(0.35, L * 0.28);
      body += rect(rib, rib, W - 2 * rib, rib, hi);
      body += rect(rib, H - rib * 2, W - 2 * rib, rib, edge);
      body += rect(rib, rib, rib, H - 2 * rib, hi);
      body += rect(W - rib * 2, rib, rib, H - 2 * rib, edge);
    } else {
      body += `<rect x="0.08" y="0.08" width="${W - 0.16}" height="${H - 0.16}" fill="none" stroke="${edge}" stroke-width="0.06"/>`;
      const groove = Math.min(0.5, L * 0.45);
      body += `<rect x="${groove}" y="${groove}" width="${W - 2 * groove}" height="${H - 2 * groove}" fill="none" stroke="${edge}" stroke-width="0.04" opacity="0.7"/>`;
    }
  }

  body += rect(ox, oy, fw, face, hi);
  body += rect(ox, oy + fh - face, fw, face, lo);
  body += rect(ox, oy, face, fh, hi);
  body += rect(ox + fw - face, oy, face, fh, lo);
  body += `<rect x="${ox}" y="${oy}" width="${fw}" height="${fh}" fill="none" stroke="${edge}" stroke-width="0.035"/>`;

  const gx = ox + sight;
  const gy = oy + sight;
  const gw = Math.max(1, fw - 2 * sight);
  const gh = Math.max(1, fh - 2 * sight);
  const innerX = ox + face;
  const innerY = oy + face;
  const innerW = Math.max(1, fw - 2 * face);
  const innerH = Math.max(1, fh - 2 * face);
  const scr = `<pattern id="${id}scr" width="0.22" height="0.22" patternUnits="userSpaceOnUse"><path d="M0 0 H0.22 M0 0 V0.22" stroke="#1c2a33" stroke-width="0.012"/></pattern>`;

  if (type === 'picture') {
    body += glass(id, gx, gy, gw, gh, tint);
    body += gridLines(gx, gy, gw, gh, grids, bar, prairie);
    body += `<rect x="${gx}" y="${gy}" width="${gw}" height="${gh}" fill="none" stroke="${edge}" stroke-width="0.045"/>`;
  } else if (type === 'hslider') {
    const rail = Math.min(lay.meet, Math.max(0.8, gw * 0.18));
    const mid = ox + fw / 2;
    const leftW = Math.max(0.8, mid - rail / 2 - gx);
    const rightX = mid + rail / 2;
    const rightW = Math.max(0.8, gx + gw - rightX);
    body += glass(id, gx, gy, leftW, gh, tint);
    body += glass(id, rightX, gy, rightW, gh, tint);
    body += gridLines(gx, gy, leftW, gh, grids, bar, prairie);
    body += gridLines(rightX, gy, rightW, gh, grids, bar, prairie);
    body += sashRing(innerX, innerY, innerW, innerH, Math.min(sash, innerW / 5), faceCol, edge);
    body += rect(mid - rail / 2, oy, rail, fh, faceCol);
    body += rect(mid - rail / 2, oy, Math.max(0.08, rail * 0.16), fh, hi);
    body += rect(mid + rail / 2 - Math.max(0.08, rail * 0.16), oy, Math.max(0.08, rail * 0.16), fh, lo);
    body += rect(mid - rail * 0.08, innerY, rail * 0.55, innerH, hi);
    body += `<rect x="${rightX}" y="${gy}" width="${rightW}" height="${gh}" fill="url(#${id}scr)" opacity="0.2"/>`;
    const ay = oy + fh / 2;
    const ax = rightX + Math.min(rightW * 0.35, 4);
    body += `<path d="M${ax + 1.15},${ay} H${ax} l0.42,-0.42 M${ax},${ay} l0.42,0.42" fill="none" stroke="${edge}" stroke-width="0.1" stroke-linecap="round" stroke-linejoin="round"/>`;
  } else {
    const rail = Math.min(lay.meet, Math.max(0.8, gh * 0.16));
    const mid = oy + fh / 2;
    const topH = Math.max(0.8, mid - rail / 2 - gy);
    const botY = mid + rail / 2;
    const botH = Math.max(0.8, gy + gh - botY);
    body += glass(id, gx, botY, gw, botH, tint);
    body += glass(id, gx, gy, gw, topH, tint);
    body += gridLines(gx, botY, gw, botH, grids, bar, prairie);
    body += gridLines(gx, gy, gw, topH, grids, bar, prairie);
    body += sashRing(innerX, innerY, innerW, innerH, Math.min(sash, innerH / 6), faceCol, edge);
    body += rect(ox, mid - rail / 2 - rail * 0.2, fw, rail + rail * 0.2, hi);
    body += rect(ox, mid - rail / 2, fw, rail, faceCol);
    body += rect(ox, mid - rail / 2, fw, Math.max(0.08, rail * 0.18), hi);
    body += `<rect x="${gx}" y="${botY}" width="${gw}" height="${botH}" fill="url(#${id}scr)" opacity="0.2"/>`;
    const ax = ox + fw / 2;
    const ay = botY + Math.min(botH * 0.4, 6);
    body += `<path d="M${ax},${ay + 1.15} V${ay} l-0.42,0.42 M${ax},${ay} l0.42,0.42" fill="none" stroke="${edge}" stroke-width="0.1" stroke-linecap="round" stroke-linejoin="round"/>`;
  }

  const vbX = -pad;
  const vbY = -pad;
  const vbW = W + pad * 2;
  const vbH = H + pad * 2;
  const ppi = opts.ppi || 32;
  const pxW = Math.max(2, Math.round(vbW * ppi));
  const pxH = Math.max(2, Math.round(vbH * ppi));
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${pxW}" height="${pxH}" viewBox="${vbX} ${vbY} ${vbW} ${vbH}">
  <defs>
    ${scr}
    <linearGradient id="${id}sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#d7e7f2"/>
      <stop offset="0.55" stop-color="#c5d5df"/>
      <stop offset="1" stop-color="#b7c8c4"/>
    </linearGradient>
    <filter id="${id}sit" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="0.08" stdDeviation="0.16" flood-color="#000" flood-opacity="0.38"/>
    </filter>
  </defs>
  <g filter="url(#${id}sit)">${body}</g>
</svg>`;
  return {
    svg,
    pxW,
    pxH,
    ppi,
    pad,
    layout: lay,
    frameRect: { x: pad + lay.lip, y: pad + lay.lip, w: lay.widthIn, h: lay.heightIn },
  };
}

export function customerCaption(specs, { series, type, color, frame }) {
  const s = seriesSpec(specs, series);
  const seriesName = s?.customerSeries || series;
  const style = STYLE_CUSTOMER[type] || type;
  const col = customerColor(specs, color);
  const fr = specs?.frames?.[frame]?.customer || '';
  return [seriesName, style].filter(Boolean).join(' ') + (col ? `, ${col}` : '') + (fr ? `, ${fr}` : '');
}

export function homography(src, dst) {
  const A = [];
  const b = [];
  for (let i = 0; i < 4; i++) {
    const x = src[i].x;
    const y = src[i].y;
    const X = dst[i].x;
    const Y = dst[i].y;
    A.push([x, y, 1, 0, 0, 0, -x * X, -y * X]);
    b.push(X);
    A.push([0, 0, 0, x, y, 1, -x * Y, -y * Y]);
    b.push(Y);
  }
  const h = solve(A, b);
  if (!h) return null;
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

function solve(A, b) {
  const n = 8;
  const M = A.map((row, i) => row.concat(b[i]));
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-10) return null;
    if (piv !== c) { const t = M[c]; M[c] = M[piv]; M[piv] = t; }
    const div = M[c][c];
    for (let k = c; k <= n; k++) M[c][k] /= div;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c];
      if (!f) continue;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row) => row[n]);
}

export function mapPoint(H, x, y) {
  const w = H[6] * x + H[7] * y + H[8];
  if (Math.abs(w) < 1e-8) return { x: 0, y: 0 };
  return { x: (H[0] * x + H[1] * y + H[2]) / w, y: (H[3] * x + H[4] * y + H[5]) / w };
}

export function outerQuad(opening, drawn) {
  const fr = drawn.frameRect;
  const srcFrame = [
    { x: fr.x * drawn.ppi, y: fr.y * drawn.ppi },
    { x: (fr.x + fr.w) * drawn.ppi, y: fr.y * drawn.ppi },
    { x: (fr.x + fr.w) * drawn.ppi, y: (fr.y + fr.h) * drawn.ppi },
    { x: fr.x * drawn.ppi, y: (fr.y + fr.h) * drawn.ppi },
  ];
  const H = homography(srcFrame, opening);
  if (!H) return opening.map((p) => ({ ...p }));
  return [0, 1, 2, 3].map((i) => {
    const x = i === 1 || i === 2 ? drawn.pxW : 0;
    const y = i >= 2 ? drawn.pxH : 0;
    return mapPoint(H, x, y);
  });
}

function inQuad(p, q) {
  let inside = false;
  for (let i = 0, j = 3; i < 4; j = i++) {
    const a = q[j];
    const b = q[i];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function warp(ctx, image, dst, alpha = 1, step = 1) {
  if (!image || !dst || dst.length !== 4) return;
  const sw = image.width;
  const sh = image.height;
  if (!sw || !sh) return;
  const src = [{ x: 0, y: 0 }, { x: sw, y: 0 }, { x: sw, y: sh }, { x: 0, y: sh }];
  const H = homography(dst, src);
  if (!H) return;
  const cw = ctx.canvas.width;
  const ch = ctx.canvas.height;
  const xs = dst.map((p) => p.x);
  const ys = dst.map((p) => p.y);
  const x0 = Math.max(0, Math.floor(Math.min(...xs)));
  const y0 = Math.max(0, Math.floor(Math.min(...ys)));
  const x1 = Math.min(cw, Math.ceil(Math.max(...xs)));
  const y1 = Math.min(ch, Math.ceil(Math.max(...ys)));
  const bw = x1 - x0;
  const bh = y1 - y0;
  if (bw < 2 || bh < 2) return;
  const sctx = image.getContext ? image.getContext('2d') : null;
  const srcIm = sctx ? sctx.getImageData(0, 0, sw, sh) : null;
  if (!srcIm) return;
  const sd = srcIm.data;
  const dest = ctx.getImageData(x0, y0, bw, bh);
  const dd = dest.data;
  const s = Math.max(1, step | 0);
  const aMul = Math.max(0, Math.min(1, alpha));
  for (let y = 0; y < bh; y += s) {
    for (let x = 0; x < bw; x += s) {
      const px = x0 + x + 0.5;
      const py = y0 + y + 0.5;
      if (!inQuad({ x: px, y: py }, dst)) continue;
      const u = mapPoint(H, px, py);
      const sx = u.x;
      const sy = u.y;
      if (sx < 0 || sy < 0 || sx >= sw - 1 || sy >= sh - 1) continue;
      const xA = Math.floor(sx);
      const yA = Math.floor(sy);
      const tx = sx - xA;
      const ty = sy - yA;
      const i00 = (yA * sw + xA) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + sw * 4;
      const i11 = i01 + 4;
      const sa = ((sd[i00 + 3] * (1 - tx) + sd[i10 + 3] * tx) * (1 - ty) + (sd[i01 + 3] * (1 - tx) + sd[i11 + 3] * tx) * ty) / 255 * aMul;
      if (sa < 0.004) continue;
      const sample = (c) => (sd[i00 + c] * (1 - tx) + sd[i10 + c] * tx) * (1 - ty) + (sd[i01 + c] * (1 - tx) + sd[i11 + c] * tx) * ty;
      const sr = sample(0);
      const sg = sample(1);
      const sb = sample(2);
      const yEnd = Math.min(bh, y + s);
      const xEnd = Math.min(bw, x + s);
      for (let yy = y; yy < yEnd; yy++) {
        for (let xx = x; xx < xEnd; xx++) {
          const di = (yy * bw + xx) * 4;
          const da = dd[di + 3] / 255;
          const outA = sa + da * (1 - sa);
          if (outA <= 0) continue;
          dd[di] = (sr * sa + dd[di] * da * (1 - sa)) / outA;
          dd[di + 1] = (sg * sa + dd[di + 1] * da * (1 - sa)) / outA;
          dd[di + 2] = (sb * sa + dd[di + 2] * da * (1 - sa)) / outA;
          dd[di + 3] = outA * 255;
        }
      }
    }
  }
  ctx.putImageData(dest, x0, y0);
}

export function paintSampleHouse(ctx, w, h) {
  ctx.fillStyle = '#8fb4d4';
  ctx.fillRect(0, 0, w, h * 0.34);
  ctx.fillStyle = '#6d8eab';
  ctx.fillRect(0, h * 0.28, w, h * 0.08);
  ctx.fillStyle = '#d9c7a6';
  ctx.fillRect(0, h * 0.32, w, h * 0.68);
  for (let i = 0; i < 9000; i++) {
    const x = Math.random() * w;
    const y = h * 0.34 + Math.random() * h * 0.6;
    ctx.fillStyle = `rgba(${150 + Math.random() * 40},${120 + Math.random() * 30},${80 + Math.random() * 25},0.13)`;
    ctx.fillRect(x, y, 2.2, 1.4);
  }
  ctx.fillStyle = '#8a5a3a';
  ctx.beginPath();
  ctx.moveTo(0, h * 0.36);
  ctx.lineTo(w * 0.5, h * 0.08);
  ctx.lineTo(w, h * 0.36);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#6e452c';
  ctx.fillRect(0, h * 0.34, w, h * 0.025);
  const x0 = w * 0.30;
  const x1 = w * 0.72;
  const y0 = h * 0.40;
  const y1 = h * 0.74;
  ctx.fillStyle = '#6e7470';
  ctx.beginPath();
  ctx.moveTo(x0 - w * 0.012, y0 - h * 0.012);
  ctx.lineTo(x1 + w * 0.018, y0 - h * 0.02);
  ctx.lineTo(x1 + w * 0.028, y1 + h * 0.02);
  ctx.lineTo(x0 - w * 0.016, y1 + h * 0.028);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#243038';
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y0 - h * 0.008);
  ctx.lineTo(x1 + w * 0.012, y1);
  ctx.lineTo(x0 - w * 0.004, y1 + h * 0.012);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#9aa7ad';
  ctx.fillRect(x0 + (x1 - x0) * 0.48, y0, w * 0.012, y1 - y0);
  ctx.fillStyle = '#c4b39a';
  ctx.fillRect(x0 - w * 0.02, y1 + h * 0.018, (x1 - x0) + w * 0.05, h * 0.02);
  ctx.fillStyle = '#5d6b43';
  ctx.beginPath();
  ctx.ellipse(w * 0.18, h * 0.86, w * 0.1, h * 0.06, 0, 0, Math.PI * 2);
  ctx.ellipse(w * 0.84, h * 0.88, w * 0.09, h * 0.05, 0, 0, Math.PI * 2);
  ctx.fill();
}

export function sampleOpening(w, h) {
  return [
    { x: w * 0.30, y: h * 0.40 },
    { x: w * 0.72, y: h * 0.392 },
    { x: w * 0.732, y: h * 0.74 },
    { x: w * 0.296, y: h * 0.752 },
  ];
}
