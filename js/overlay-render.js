// Draws a window to scale from data/overlay-specs.json and warps it with a true
// 4-point homography. No DOM except the canvas pixels the page passes in.

const STYLE_CUSTOMER = {
  hslider: 'Horizontal Slider',
  vslider: 'Vertical Slider (Single Hung)',
  picture: 'Picture',
  casement: 'Casement',
  xox: '3-lite slider',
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

export { renderWindowRaster, productFile, analyzeProduct, visibleFace, needsRecolor } from './overlay-raster.js';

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

function frameSrc(drawn) {
  const fr = drawn.frameRect;
  return [
    { x: fr.x * drawn.ppi, y: fr.y * drawn.ppi },
    { x: (fr.x + fr.w) * drawn.ppi, y: fr.y * drawn.ppi },
    { x: (fr.x + fr.w) * drawn.ppi, y: (fr.y + fr.h) * drawn.ppi },
    { x: fr.x * drawn.ppi, y: (fr.y + fr.h) * drawn.ppi },
  ];
}

export function frameQuad(opening, drawn) {
  const srcFrame = frameSrc(drawn);
  const H = homography(srcFrame, opening);
  if (!H) return null;
  return srcFrame.map((p) => mapPoint(H, p.x, p.y));
}

export function outerQuad(opening, drawn) {
  const srcFrame = frameSrc(drawn);
  const H = homography(srcFrame, opening);
  if (!H) return opening.map((p) => ({ ...p }));
  return [0, 1, 2, 3].map((i) => {
    const x = i === 1 || i === 2 ? drawn.pxW : 0;
    const y = i >= 2 ? drawn.pxH : 0;
    return mapPoint(H, x, y);
  });
}

export function quadPoint(q, u, v) {
  const topx = q[0].x * (1 - u) + q[1].x * u;
  const topy = q[0].y * (1 - u) + q[1].y * u;
  const botx = q[3].x * (1 - u) + q[2].x * u;
  const boty = q[3].y * (1 - u) + q[2].y * u;
  return { x: topx * (1 - v) + botx * v, y: topy * (1 - v) + boty * v };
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

function quadOf(raw) {
  if (!raw || raw.length !== 4) return null;
  return raw.map((p) => (p.x != null ? p : { x: p[0], y: p[1] }));
}

export function oldFrameVisible(data, width, height, opening, glasses) {
  const open = quadOf(opening);
  const panes = (glasses || []).map(quadOf).filter(Boolean);
  if (!open || !panes.length) return { frame: 0, visible: 0, ratio: 0 };
  let frame = 0;
  let visible = 0;
  const d = data;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = { x: x + 0.5, y: y + 0.5 };
      if (!inQuad(p, open)) continue;
      if (panes.some((g) => inQuad(p, g))) continue;
      frame++;
      if (d[(y * width + x) * 4 + 3] < 200) visible++;
    }
  }
  return { frame, visible, ratio: frame ? visible / frame : 0 };
}

function nearestFrame(d, width, height, x, y, face) {
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  for (let r = 1; r <= 36; r++) {
    for (let k = 0; k < dirs.length; k++) {
      const xx = x + dirs[k][0] * r;
      const yy = y + dirs[k][1] * r;
      if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
      const i = (yy * width + xx) * 4;
      if (d[i + 3] >= 220) return [d[i], d[i + 1], d[i + 2]];
    }
  }
  return face;
}

export function coverOldFrame(data, width, height, opening, glasses, face) {
  const before = oldFrameVisible(data, width, height, opening, glasses);
  const fallback = (face && face.length === 3 ? face : [32, 32, 32]).map((v) => Math.max(0, Math.min(255, Math.round(Number(v)))));
  const open = quadOf(opening);
  const panes = (glasses || []).map(quadOf).filter(Boolean);
  const d = data;
  if (!open || !panes.length) return { before, after: before };
  const holes = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = { x: x + 0.5, y: y + 0.5 };
      if (!inQuad(p, open)) continue;
      if (panes.some((g) => inQuad(p, g))) continue;
      const i = (y * width + x) * 4;
      if (d[i + 3] >= 200) continue;
      holes.push(i, x, y);
    }
  }
  for (let n = 0; n < holes.length; n += 3) {
    const i = holes[n];
    const rgb = nearestFrame(d, width, height, holes[n + 1], holes[n + 2], fallback);
    d[i] = rgb[0];
    d[i + 1] = rgb[1];
    d[i + 2] = rgb[2];
    d[i + 3] = 255;
  }
  const after = oldFrameVisible(data, width, height, opening, glasses);
  return { before, after };
}

export function coverVinylBleed(overlay, photo, width, height, opening, face) {
  const q = quadOf(opening);
  if (!q || !overlay || !photo) return;
  const unit = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
  const H = homography(q, unit);
  if (!H) return;
  const rgb = (face && face.length === 3) ? face : [40, 40, 40];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (overlay[i + 3] >= 200) continue;
      const p = { x: x + 0.5, y: y + 0.5 };
      if (!inQuad(p, q)) continue;
      const uv = mapPoint(H, p.x, p.y);
      if (uv.x > 0.16 && uv.x < 0.84 && uv.y > 0.16 && uv.y < 0.84) continue;
      const r = photo[i];
      const g = photo[i + 1];
      const b = photo[i + 2];
      const lum = (r + g + b) / 3;
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      if (lum < 215 || chroma > 32) continue;
      overlay[i] = rgb[0];
      overlay[i + 1] = rgb[1];
      overlay[i + 2] = rgb[2];
      overlay[i + 3] = 255;
    }
  }
}

export function frameFaceFrom(data, width, height) {
  const d = data;
  const bins = [0, 0, 0, 0];
  let n = 0;
  const step = Math.max(1, Math.floor(Math.sqrt((width * height) / 4000)));
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * 4;
      if (d[i + 3] < 220) continue;
      bins[0] += d[i]; bins[1] += d[i + 1]; bins[2] += d[i + 2]; n++;
    }
  }
  if (!n) return [40, 40, 40];
  return bins.slice(0, 3).map((v) => Math.round(v / n));
}

function rgbLum(rgb) {
  return (rgb[0] + rgb[1] + rgb[2]) / 3;
}

function rgbChroma(rgb) {
  return Math.max(rgb[0], rgb[1], rgb[2]) - Math.min(rgb[0], rgb[1], rgb[2]);
}

function vinylTone(rgb) {
  return rgbLum(rgb) > 198 && rgbChroma(rgb) < 46;
}

export function estimateGlassQuads(data, width, height, opening) {
  const q = quadOf(opening);
  if (!q || !data) return [];
  const at = (x, y) => {
    const xi = Math.max(0, Math.min(width - 1, Math.round(x)));
    const yi = Math.max(0, Math.min(height - 1, Math.round(y)));
    const i = (yi * width + xi) * 4;
    return [data[i], data[i + 1], data[i + 2]];
  };
  const dist = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
  const ray = (fixed, axis, dir) => {
    const out = [];
    let t = dir > 0 ? 0 : 1;
    for (let n = 0; n < 100; n++) {
      const u = axis === 'u' ? t : fixed;
      const v = axis === 'v' ? t : fixed;
      const p = quadPoint(q, u, v);
      out.push({ t, rgb: at(p.x, p.y) });
      t += dir * 0.01;
      if (t < -0.001 || t > 1.001) break;
    }
    return out;
  };
  // The opening edge may sit on stucco. Walk through that lip and the white
  // frame, and start the glass at the first interior color. A rectangle that
  // overlaps the wall still hides the old frame instead of treating it as glass.
  const walk = (fixed, axis, dir) => {
    const s = ray(fixed, axis, dir);
    if (s.length < 4) return dir > 0 ? 0.1 : 0.9;
    const ref = s[Math.min(1, s.length - 1)].rgb;
    let run = 0;
    let vinylAt = -1;
    for (let i = 0; i < Math.min(28, s.length); i++) {
      if (vinylTone(s[i].rgb)) {
        run++;
        if (run >= 2) { vinylAt = i - run + 1; break; }
      } else run = 0;
    }
    const clamp = (t) => {
      const pad = 0.012;
      const u = dir > 0 ? t + pad : t - pad;
      return dir > 0 ? Math.min(0.28, Math.max(0.05, u)) : Math.max(0.72, Math.min(0.95, u));
    };
    if (vinylAt >= 0) {
      const face = s[vinylAt].rgb;
      let clear = 0;
      for (let i = vinylAt; i < s.length; i++) {
        if (vinylTone(s[i].rgb) || dist(s[i].rgb, face) < 55) { clear = 0; continue; }
        clear++;
        if (clear >= 2) return clamp(s[Math.max(0, i - 1)].t);
      }
    }
    let i = 0;
    while (i < s.length && dist(s[i].rgb, ref) < 78) i++;
    const frameAt = i;
    if (i < s.length && rgbChroma(s[i].rgb) < 42) {
      const face = s[i].rgb;
      while (i < s.length && dist(s[i].rgb, face) < 55) i++;
      if (i > frameAt + 1) return clamp(s[Math.min(i, s.length - 1)].t);
    }
    if (i > 1) return clamp(s[Math.min(i, s.length - 1)].t);
    return dir > 0 ? 0.1 : 0.9;
  };
  const u0 = walk(0.5, 'u', 1);
  const u1 = walk(0.5, 'u', -1);
  const v0 = walk(0.5, 'v', 1);
  const v1 = walk(0.5, 'v', -1);
  let stile = null;
  let band = null;
  const span = Math.max(0.02, u1 - u0);
  for (let i = 0; i <= 100; i++) {
    const u = u0 + span * (i / 100);
    const p = quadPoint(q, u, 0.5);
    const on = vinylTone(at(p.x, p.y));
    if (on && !band) band = [u, u];
    else if (on && band) band[1] = u;
    else if (!on && band) {
      if (band[1] - band[0] > 0.012 && band[0] > u0 + span * 0.2 && band[1] < u1 - span * 0.2) stile = band;
      band = null;
    }
  }
  if (stile) {
    return [
      [quadPoint(q, u0, v0), quadPoint(q, stile[0], v0), quadPoint(q, stile[0], v1), quadPoint(q, u0, v1)],
      [quadPoint(q, stile[1], v0), quadPoint(q, u1, v0), quadPoint(q, u1, v1), quadPoint(q, stile[1], v1)],
    ];
  }
  return [[quadPoint(q, u0, v0), quadPoint(q, u1, v0), quadPoint(q, u1, v1), quadPoint(q, u0, v1)]];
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
