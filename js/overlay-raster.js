// Photoreal window built from showroom photos at the sourced inch sizes.
// Glass stays transparent so the house photo shows through. An optional flat darken is off unless asked.

import { layoutWindow, colorHex, sightlineIn, lipIn } from './overlay-render.js';

export function productFile(series, type, color) {
  const id = series === 'andersen100' || series === '100' || series === 'A100' ? 'A100' : series;
  const style = ['hslider', 'vslider', 'picture', 'casement'].includes(type) ? type : 'hslider';
  if (id === 'V250' || id === 'V300' || id === 'V400' || id === 'A100' || id === 'A250' || id === '8200') {
    return `data/overlay/masters/${id}_${style}_${color}.webp`;
  }
  return '';
}

export function needsRecolor(series, color) {
  const id = series === 'andersen100' || series === '100' || series === 'A100' ? 'A100' : series;
  return id === 'A100' && color !== 'black';
}

export function visibleFace(specs, series) {
  const block = sightlineIn(specs, series, 'block');
  const zLip = lipIn(specs, series, 'zbar');
  const sLip = lipIn(specs, series, 'stucco');
  const sSight = sightlineIn(specs, series, 'stucco');
  return {
    block,
    depth: Number(specs?.series?.[series === 'andersen100' || series === '100' ? 'A100' : series]?.depthIn?.in) || 0,
    zbarLip: zLip,
    zbarTotal: block + zLip,
    stuccoLip: sLip,
    stuccoSight: sSight,
    stuccoTotal: sSight + sLip,
  };
}

function at(src, x, y) {
  const xx = Math.max(0, Math.min(src.width - 1, x | 0));
  const yy = Math.max(0, Math.min(src.height - 1, y | 0));
  const i = (yy * src.width + xx) * 4;
  return src.data[i + 3];
}

export function analyzeProduct(src) {
  if (!src?.data || !src.width || !src.height) return null;
  const w = src.width;
  const h = src.height;
  let minx = w, miny = h, maxx = 0, maxy = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (at(src, x, y) > 80) {
        if (x < minx) minx = x;
        if (y < miny) miny = y;
        if (x > maxx) maxx = x;
        if (y > maxy) maxy = y;
      }
    }
  }
  if (maxx <= minx || maxy <= miny) return null;
  const seen = new Uint8Array(w * h);
  const glasses = [];
  for (let y = miny; y <= maxy; y++) {
    for (let x = minx; x <= maxx; x++) {
      const k = y * w + x;
      if (seen[k] || at(src, x, y) > 80) continue;
      let x0 = x, x1 = x, y0 = y, y1 = y, n = 0, touch = false;
      const stack = [x, y];
      seen[k] = 1;
      while (stack.length) {
        const cy = stack.pop();
        const cx = stack.pop();
        n++;
        if (cx < x0) x0 = cx;
        if (cy < y0) y0 = cy;
        if (cx > x1) x1 = cx;
        if (cy > y1) y1 = cy;
        if (cx <= minx + 1 || cy <= miny + 1 || cx >= maxx - 1 || cy >= maxy - 1) touch = true;
        const nxt = [cx + 1, cy, cx - 1, cy, cx, cy + 1, cx, cy - 1];
        for (let i = 0; i < 8; i += 2) {
          const nx = nxt[i], ny = nxt[i + 1];
          if (nx < minx || ny < miny || nx > maxx || ny > maxy) continue;
          const nk = ny * w + nx;
          if (seen[nk] || at(src, nx, ny) > 80) continue;
          seen[nk] = 1;
          stack.push(nx, ny);
        }
      }
      if (!touch && n > 400) glasses.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, n });
    }
  }
  glasses.sort((a, b) => b.n - a.n);
  const keep = glasses.filter((g) => g.n > (glasses[0]?.n || 1) * 0.2).slice(0, 4);
  if (!keep.length) return null;
  return { outer: { x: minx, y: miny, w: maxx - minx + 1, h: maxy - miny + 1 }, glasses: keep };
}

function hexRgb(hex) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mixc(a, b, t) {
  return a.map((v, i) => Math.max(0, Math.min(255, Math.round(v + (b[i] - v) * t))));
}
function recolorPixel(r, g, b, base) {
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  const n = Math.max(0, Math.min(1, (lum - 0.015) / 0.42));
  const hi = mixc(base, [255, 255, 255], 0.62);
  const lo = mixc(base, [0, 0, 0], 0.55);
  return mixc(lo, hi, Math.pow(n, 0.8));
}
function sample(src, x, y) {
  const x0 = Math.max(0, Math.min(src.width - 1, Math.floor(x)));
  const y0 = Math.max(0, Math.min(src.height - 1, Math.floor(y)));
  const x1 = Math.min(src.width - 1, x0 + 1);
  const y1 = Math.min(src.height - 1, y0 + 1);
  const tx = x - x0;
  const ty = y - y0;
  const d = src.data;
  const i00 = (y0 * src.width + x0) * 4;
  const i10 = (y0 * src.width + x1) * 4;
  const i01 = (y1 * src.width + x0) * 4;
  const i11 = (y1 * src.width + x1) * 4;
  const ch = (c) => (d[i00 + c] * (1 - tx) + d[i10 + c] * tx) * (1 - ty) + (d[i01 + c] * (1 - tx) + d[i11 + c] * tx) * ty;
  const a = ch(3);
  return [ch(0), ch(1), ch(2), a];
}
function put(img, w, x, y, rgb, a = 255) {
  if (x < 0 || y < 0 || x >= w || y >= img.height) return;
  const i = (y * w + x) * 4;
  const d = img.data;
  const sa = a / 255;
  const da = d[i + 3] / 255;
  const out = sa + da * (1 - sa);
  if (out <= 0) return;
  d[i] = (rgb[0] * sa + d[i] * da * (1 - sa)) / out;
  d[i + 1] = (rgb[1] * sa + d[i + 1] * da * (1 - sa)) / out;
  d[i + 2] = (rgb[2] * sa + d[i + 2] * da * (1 - sa)) / out;
  d[i + 3] = out * 255;
}
function blit(img, dx, dy, dw, dh, src, sx, sy, sw, sh, tone, balance) {
  if (dw < 1 || dh < 1 || sw < 1 || sh < 1) return;
  for (let y = 0; y < dh; y++) {
    const yy = sy + ((y + 0.5) / dh) * sh;
    for (let x = 0; x < dw; x++) {
      const xx = sx + ((x + 0.5) / dw) * sw;
      const p = sample(src, xx, yy);
      if (p[3] < 24) continue;
      let rgb = [p[0], p[1], p[2]];
      if (tone) rgb = recolorPixel(rgb[0], rgb[1], rgb[2], tone);
      if (balance) rgb = rgb.map((v, i) => Math.max(0, Math.min(255, v * balance[i])));
      put(img, img.width, dx + x, dy + y, rgb, p[3]);
    }
  }
}
function hash(x, y) {
  let n = (x * 374761393 + y * 668265263) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function drawProcedural(img, x, y, w, h, sight, meet, type, base, balance) {
  const tone = (u, along) => {
    const steps = u < 0.08 ? 0.92 : u < 0.22 ? 0.55 : u < 0.38 ? 0.78 : u < 0.62 ? 0.4 : u < 0.8 ? 0.7 : 0.48;
    const n = (hash(Math.floor(along / 2), Math.floor(u * 40)) - 0.5) * 0.06;
    return Math.max(0, Math.min(1, steps + n));
  };
  const paint = (px, py, t) => {
    const hi = mixc(base, [255, 255, 255], 0.5);
    const lo = mixc(base, [0, 0, 0], 0.62);
    let rgb = mixc(lo, hi, t);
    if (balance) rgb = rgb.map((v, i) => Math.max(0, Math.min(255, v * balance[i])));
    put(img, img.width, px, py, rgb, 255);
  };
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      const l = xx, r = w - 1 - xx, t = yy, b = h - 1 - yy;
      const m = Math.min(l, r, t, b);
      if (m >= sight) continue;
      const u = m / sight;
      paint(x + xx, y + yy, tone(u, l + t));
    }
  }
  if (type === 'hslider') {
    const mx = x + Math.round((w - meet) / 2);
    for (let yy = 0; yy < h; yy++) {
      for (let xx = 0; xx < meet; xx++) paint(mx + xx, y + yy, tone(xx / meet, yy));
    }
  } else if (type === 'vslider') {
    const my = y + Math.round((h - meet) / 2);
    for (let xx = 0; xx < w; xx++) {
      for (let yy = 0; yy < meet; yy++) paint(x + xx, my + yy, tone(yy / meet, xx));
    }
  }
}

function drawLip(img, x, y, w, h, lip, base, balance) {
  let rgb = base.slice();
  if (balance) rgb = rgb.map((v, i) => Math.max(0, Math.min(255, v * balance[i])));
  for (let i = 0; i < lip; i++) {
    for (let xx = x - lip; xx < x + w + lip; xx++) {
      put(img, img.width, xx, y - lip + i, rgb, 255);
      put(img, img.width, xx, y + h + lip - 1 - i, rgb, 255);
    }
    for (let yy = y - lip; yy < y + h + lip; yy++) {
      put(img, img.width, x - lip + i, yy, rgb, 255);
      put(img, img.width, x + w + lip - 1 - i, yy, rgb, 255);
    }
  }
}

function paintDarken(img, rect) {
  const { x, y, w, h } = rect;
  if (w < 2 || h < 2) return;
  const a = 33;
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) put(img, img.width, x + xx, y + yy, [0, 0, 0], a);
  }
}

function soften(src) {
  let cur = src.data;
  let w = src.width;
  let h = src.height;
  for (let pass = 0; pass < 4; pass++) {
    const next = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let r = 0, g = 0, b = 0, n = 0;
        for (let dy = -2; dy <= 2; dy++) {
          const yy = Math.max(0, Math.min(h - 1, y + dy));
          for (let dx = -2; dx <= 2; dx++) {
            const xx = Math.max(0, Math.min(w - 1, x + dx));
            const i = (yy * w + xx) * 4;
            r += cur[i]; g += cur[i + 1]; b += cur[i + 2]; n++;
          }
        }
        const o = (y * w + x) * 4;
        next[o] = r / n; next[o + 1] = g / n; next[o + 2] = b / n; next[o + 3] = 255;
      }
    }
    cur = next;
  }
  return { width: w, height: h, data: cur };
}
function contactShadow(img, x, y, w, h, reach) {
  const r = Math.max(1, Math.min(3, reach));
  for (let yy = y - r; yy < y + h + r; yy++) {
    for (let xx = x - r; xx < x + w + r; xx++) {
      if (xx >= x && xx < x + w && yy >= y && yy < y + h) continue;
      const dx = xx < x ? x - xx : xx >= x + w ? xx - (x + w - 1) : 0;
      const dy = yy < y ? y - yy : yy >= y + h ? yy - (y + h - 1) : 0;
      const dist = Math.hypot(dx, dy);
      if (dist <= 0 || dist > r) continue;
      put(img, img.width, xx, yy, [0, 0, 0], (1 - dist / r) * 64);
    }
  }
}

function cropOpaque(src, x, y, w, h) {
  const data = new Uint8ClampedArray(w * h * 4);
  let n = 0;
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      const p = sample(src, x + xx, y + yy);
      const i = (yy * w + xx) * 4;
      data[i] = p[0]; data[i + 1] = p[1]; data[i + 2] = p[2]; data[i + 3] = p[3];
      if (p[3] > 80) n++;
    }
  }
  return n > w * h * 0.4 ? { width: w, height: h, data } : null;
}
function jambProfile(src, glass) {
  const gy = Math.round(glass.y + glass.h * 0.5);
  let x0 = glass.x;
  while (x0 > 1 && at(src, x0 - 1, gy) > 80) x0--;
  const w = glass.x - x0;
  if (w < 4) return null;
  const y = Math.max(0, gy - 20);
  return cropOpaque(src, x0, y, w, 40);
}
function railProfile(src, glass, side) {
  const gx = Math.round(glass.x + glass.w * 0.45);
  if (side === 'top') {
    let y0 = glass.y;
    while (y0 > 1 && at(src, gx, y0 - 1) > 80) y0--;
    const h = glass.y - y0;
    if (h < 4) return null;
    return { strip: cropOpaque(src, Math.max(0, gx - 20), y0, 40, h), across: 'y' };
  }
  let y1 = glass.y + glass.h - 1;
  while (y1 < src.height - 2 && at(src, gx, y1 + 1) > 80) y1++;
  const h = y1 - (glass.y + glass.h) + 1;
  if (h < 4) return null;
  return { strip: cropOpaque(src, Math.max(0, gx - 20), glass.y + glass.h, 40, h), across: 'y' };
}
function paintProfile(img, dx, dy, dw, dh, prof, horizontal, tone, balance) {
  if (!prof) return;
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      const depth = horizontal ? y / dh : x / dw;
      const along = horizontal ? x : y;
      const sx = horizontal ? (along % prof.width) : depth * (prof.width - 1);
      const sy = horizontal ? depth * (prof.height - 1) : (along % prof.height);
      const p = sample(prof, sx, sy);
      if (p[3] < 40) continue;
      let rgb = [p[0], p[1], p[2]];
      if (tone) rgb = recolorPixel(rgb[0], rgb[1], rgb[2], tone);
      if (balance) rgb = rgb.map((v, i) => Math.max(0, Math.min(255, v * balance[i])));
      put(img, img.width, dx + x, dy + y, rgb, 255);
    }
  }
}
function lineProfile(src, x, y, len, stepX, stepY) {
  const pts = [];
  for (let i = 0; i < len; i++) {
    const p = sample(src, x + stepX * i, y + stepY * i);
    if (p[3] < 70) break;
    pts.push(p);
  }
  return pts.length >= 4 ? pts : null;
}
function colorize(p, tone, balance, weld) {
  let rgb = tone ? recolorPixel(p[0], p[1], p[2], tone) : [p[0], p[1], p[2]];
  if (!tone) {
    const avg = (rgb[0] + rgb[1] + rgb[2]) / 3;
    if (avg > 110) {
      const lift = Math.max(0, 214 - avg) * 0.62;
      rgb = rgb.map((v) => Math.min(255, v + lift));
    }
  }
  if (balance) rgb = rgb.map((v, i) => Math.max(0, Math.min(255, v * balance[i])));
  if (weld) rgb = rgb.map((v) => Math.max(0, v * 0.78));
  return rgb;
}
function paint1D(img, x, y, w, h, profile, horizontal, flip, tone, balance) {
  const n = profile.length;
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      let depth = horizontal ? yy / h : xx / w;
      if (flip) depth = 1 - depth;
      const p = profile[Math.min(n - 1, Math.max(0, Math.floor(depth * n)))];
      put(img, img.width, x + xx, y + yy, colorize(p, tone, balance, false), 255);
    }
  }
}
function extrudeFrame(img, src, glasses, ox, oy, fw, fh, sight, meet, type, tone, balance) {
  const leftG = glasses.slice().sort((a, b) => a.x - b.x)[0];
  const topG = glasses.slice().sort((a, b) => a.y - b.y)[0];
  const gy = Math.round(leftG.y + leftG.h * 0.5);
  let x0 = leftG.x - 1;
  const sidePts = [];
  while (x0 > 0 && sidePts.length < 80 && at(src, x0, gy) > 70) {
    sidePts.push(sample(src, x0, gy));
    x0--;
  }
  sidePts.reverse();
  const gx = Math.round(topG.x + topG.w * 0.5);
  let y0 = topG.y - 1;
  const headPts = [];
  while (y0 > 0 && headPts.length < 80 && at(src, gx, y0) > 70) {
    headPts.push(sample(src, gx, y0));
    y0--;
  }
  headPts.reverse();
  const side = sidePts.length >= 4 ? sidePts : null;
  const head = headPts.length >= 4 ? headPts : side;
  const sill = head;
  if (side) {
    paint1D(img, ox, oy + sight, sight, Math.max(1, fh - 2 * sight), side, false, false, tone, balance);
    paint1D(img, ox + fw - sight, oy + sight, sight, Math.max(1, fh - 2 * sight), side, false, true, tone, balance);
  }
  if (head) paint1D(img, ox + sight, oy, Math.max(1, fw - 2 * sight), sight, head, true, false, tone, balance);
  if (sill) paint1D(img, ox + sight, oy + fh - sight, Math.max(1, fw - 2 * sight), sight, sill, true, true, tone, balance);
  const prof = side || head;
  if (prof) {
    for (const [cx, cy, flipX, flipY] of [[0, 0, 1, 1], [fw - sight, 0, -1, 1], [0, fh - sight, 1, -1], [fw - sight, fh - sight, -1, -1]]) {
      for (let y = 0; y < sight; y++) {
        for (let x = 0; x < sight; x++) {
          const dx = flipX > 0 ? x : sight - 1 - x;
          const dy = flipY > 0 ? y : sight - 1 - y;
          const p = prof[Math.min(prof.length - 1, Math.floor((Math.min(dx, dy) / sight) * prof.length))];
          put(img, img.width, ox + cx + x, oy + cy + y, colorize(p, tone, balance, Math.abs(dx - dy) < 1.3), 255);
        }
      }
    }
  }
  const horiz = glasses.slice().sort((a, b) => a.x - b.x);
  const vert = glasses.slice().sort((a, b) => a.y - b.y);
  if (type === 'hslider' && horiz.length >= 2) {
    const a = horiz[0];
    const b = horiz[horiz.length - 1];
    const gy = Math.round(a.y + a.h * 0.5);
    const pts = [];
    for (let x = a.x + a.w; x < b.x && pts.length < 80; x++) {
      const p = sample(src, x, gy);
      if (p[3] > 70) pts.push(p);
    }
    if (pts.length >= 3) paint1D(img, ox + Math.round((fw - meet) / 2), oy, meet, fh, pts, false, false, tone, balance);
  } else if (type === 'vslider') {
    let pts = [];
    if (vert.length >= 2 && vert[1].y > vert[0].y + 8) {
      const a = vert[0];
      const gx = Math.round(a.x + a.w * 0.5);
      for (let y = a.y + a.h; y < vert[vert.length - 1].y && pts.length < 80; y++) {
        const p = sample(src, gx, y);
        if (p[3] > 70) pts.push(p);
      }
    } else if (horiz.length >= 2) {
      const a = horiz[0];
      const b = horiz[horiz.length - 1];
      const gy = Math.round(a.y + Math.min(30, a.h * 0.2));
      for (let x = a.x + a.w; x < b.x && pts.length < 80; x++) {
        const p = sample(src, x, gy);
        if (p[3] > 70) pts.push(p);
      }
    }
    if (pts.length >= 3) paint1D(img, ox, oy + Math.round((fh - meet) / 2), fw, meet, pts, true, false, tone, balance);
  }
}
function rotate(src) {
  const data = new Uint8ClampedArray(src.width * src.height * 4);
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const s = (y * src.width + x) * 4;
      const d = (x * src.height + y) * 4;
      data[d] = src.data[s];
      data[d + 1] = src.data[s + 1];
      data[d + 2] = src.data[s + 2];
      data[d + 3] = src.data[s + 3];
    }
  }
  return data;
}

function axisCuts(masterLen, frameNear, frameFar, rails, targetLen, targetNear, targetFar, scale) {
  const src = [0, frameNear];
  const dst = [0, targetNear];
  const inner0 = frameNear;
  const inner1 = masterLen - frameFar;
  const span = Math.max(1, inner1 - inner0);
  const t0 = targetNear;
  const t1 = targetLen - targetFar;
  const kept = (rails || []).filter((p) => p && p[1] > p[0] + 1).slice().sort((a, b) => a[0] - b[0]);
  for (const rail of kept) {
    const thick = Math.max(2, (rail[1] - rail[0]) * scale);
    const frac = (((rail[0] + rail[1]) / 2) - inner0) / span;
    let a = t0 + frac * (t1 - t0) - thick / 2;
    let b = a + thick;
    if (a < t0 + 1) { a = t0 + 1; b = a + thick; }
    if (b > t1 - 1) { b = t1 - 1; a = Math.max(t0 + 1, b - thick); }
    if (b - a < 2 || a <= t0 || b >= t1) continue;
    src.push(rail[0], rail[1]);
    dst.push(a, b);
  }
  src.push(masterLen - frameFar, masterLen);
  dst.push(targetLen - targetFar, targetLen);
  return { src, dst };
}
function mapAxis(p, src, dst) {
  for (let i = 0; i < dst.length - 1; i++) {
    const d0 = dst[i];
    const d1 = dst[i + 1];
    if (p <= d1 || i === dst.length - 2) {
      const span = d1 - d0;
      const t = span === 0 ? 0 : (p - d0) / span;
      return src[i] + t * (src[i + 1] - src[i]);
    }
  }
  return src[src.length - 1];
}
function stampBar(img, x, y, w, h, barImg) {
  if (!barImg || w < 1 || h < 1) return;
  for (let yy = 0; yy < h; yy++) {
    const across = ((yy + 0.5) / h) * (barImg.height - 1);
    for (let xx = 0; xx < w; xx++) {
      const along = ((xx + 0.5) / w) * (barImg.width - 1);
      const p = sample(barImg, along, across);
      if (p[3] < 12) continue;
      put(img, img.width, x + xx, y + yy, p, Math.min(255, p[3]));
    }
  }
}
function fillBar(img, x, y, w, h, rgb) {
  const x0 = Math.round(x);
  const y0 = Math.round(y);
  const x1 = Math.round(x + w);
  const y1 = Math.round(y + h);
  for (let yy = y0; yy < y1; yy++) {
    for (let xx = x0; xx < x1; xx++) put(img, img.width, xx, yy, rgb, 255);
  }
}
function paintBars(img, pane, grids, barPx, prairie, rgb) {
  const { x, y, w, h } = pane;
  if (w < 8 || h < 8 || !rgb) return;
  const thick = Math.max(2, Math.min(barPx, Math.round(Math.min(w, h) * 0.045)));
  if (grids === 'prairie') {
    const ix = Math.min(prairie, w * 0.28);
    const iy = Math.min(prairie, h * 0.28);
    fillBar(img, x + ix, y + iy, w - 2 * ix, thick, rgb);
    fillBar(img, x + ix, y + h - iy - thick, w - 2 * ix, thick, rgb);
    fillBar(img, x + ix, y + iy, thick, h - 2 * iy, rgb);
    fillBar(img, x + w - ix - thick, y + iy, thick, h - 2 * iy, rgb);
    return;
  }
  fillBar(img, x + (w - thick) / 2, y, thick, h, rgb);
  fillBar(img, x, y + (h - thick) / 2, w, thick, rgb);
}
function paintMaster(img, source, box) {
  const g = source.guide;
  const f = g.framePx || { left: 8, right: 8, top: 8, bottom: 8 };
  const srcMed = Math.max(1, (Number(f.left) + Number(f.right) + Number(f.top) + Number(f.bottom)) / 4);
  const { ox, oy, fw, fh, ppi, lay, lipPx } = box;
  const ppiMaster = Number(g.pixelsPerInch) || (srcMed / Math.max(0.5, Number(g.bandIn) || lay.sight || 2.5));
  let scale = ppi / ppiMaster;
  const fit = Math.min(
    (fw * 0.46) / Math.max(1, Number(f.left) || 1, Number(f.right) || 1),
    (fh * 0.46) / Math.max(1, Number(f.top) || 1, Number(f.bottom) || 1),
  );
  if (scale > fit) scale = fit;
  const tL = Math.max(2, Math.round(Number(f.left) * scale));
  const tR = Math.max(2, Math.round(Number(f.right) * scale));
  const tT = Math.max(2, Math.round(Number(f.top) * scale));
  const tB = Math.max(2, Math.round(Number(f.bottom) * scale));
  const railsX = (g.meetingStileXPx || []).filter((p) => p && p[1] > p[0]);
  const railsY = (g.meetingRailYPx || []).filter((p) => p && p[1] > p[0]);
  const xC = axisCuts(source.width, f.left, f.right, railsX, fw, tL, tR, scale);
  const yC = axisCuts(source.height, f.top, f.bottom, railsY, fh, tT, tB, scale);
  if (lipPx > 1) {
    const face = (g.frameMedian && g.frameMedian.length === 3) ? g.frameMedian : [180, 180, 176];
    for (let y = -lipPx; y < fh + lipPx; y++) {
      for (let x = -lipPx; x < fw + lipPx; x++) {
        if (x >= 0 && y >= 0 && x < fw && y < fh) continue;
        put(img, img.width, ox + x, oy + y, face, 255);
      }
    }
  }
  for (let y = 0; y < fh; y++) {
    const sy = mapAxis(y + 0.5, yC.src, yC.dst);
    for (let x = 0; x < fw; x++) {
      const sx = mapAxis(x + 0.5, xC.src, xC.dst);
      const p = sample(source, sx, sy);
      if (p[3] < 16) continue;
      put(img, img.width, ox + x, oy + y, p, p[3]);
    }
  }
  const panes = [];
  const xBreaks = xC.dst;
  const yBreaks = yC.dst;
  for (let j = 1; j < yBreaks.length - 1; j += 2) {
    for (let i = 1; i < xBreaks.length - 1; i += 2) {
      const x0 = Math.round(xBreaks[i]);
      const x1 = Math.round(xBreaks[i + 1]);
      const y0 = Math.round(yBreaks[j]);
      const y1 = Math.round(yBreaks[j + 1]);
      if (x1 - x0 < 4 || y1 - y0 < 4) continue;
      const right = i >= 3;
      const lower = j >= 3;
      panes.push({
        x: ox + x0, y: oy + y0, w: x1 - x0, h: y1 - y0,
        right, lower, screen: false,
      });
    }
  }
  if (!panes.length) panes.push({ x: ox + tL, y: oy + tT, w: Math.max(2, fw - tL - tR), h: Math.max(2, fh - tT - tB), right: false, lower: false });
  return { panes, members: { left: tL, right: tR, top: tT, bottom: tB } };
}

export function renderWindowRaster(specs, opts, source, env = {}) {
  const lay = layoutWindow(specs, opts);
  let ppi = opts.ppi || 28;
  const long = Math.max(lay.outerW, lay.outerH);
  if (long * ppi > 1500) ppi = 1500 / long;
  const pad = 0.55;
  const pxW = Math.max(2, Math.round((lay.outerW + pad * 2) * ppi));
  const pxH = Math.max(2, Math.round((lay.outerH + pad * 2) * ppi));
  const data = new Uint8ClampedArray(pxW * pxH * 4);
  const img = { width: pxW, height: pxH, data };
  const ox = Math.round((pad + lay.lip) * ppi);
  const oy = Math.round((pad + lay.lip) * ppi);
  const fw = Math.max(8, Math.round(lay.widthIn * ppi));
  const fh = Math.max(8, Math.round(lay.heightIn * ppi));
  const sight = Math.max(5, Math.min(Math.round(lay.sight * ppi), Math.floor(Math.min(fw, fh) / 3)));
  const meet = Math.max(4, Math.min(Math.round(lay.meet * ppi), Math.floor(Math.min(fw, fh) / 3)));
  const lipPx = Math.max(0, Math.round(lay.lip * ppi));
  const base = hexRgb(colorHex(specs, opts.series, opts.color));
  const balance = env.balance || null;
  const tone = needsRecolor(opts.series, opts.color) ? base : null;
  const geom = source ? analyzeProduct(source) : null;

  const bar = Math.max(2, Math.round((Number(specs?.grids?.barIn?.in) || 0.625) * ppi));
  const prairie = Math.max(4, Math.round((Number(specs?.grids?.prairieInsetIn?.in) || 4) * ppi));
  const hideOld = opts.hideOld === true;
  const face = (source?.guide?.frameMedian && source.guide.frameMedian.length === 3) ? source.guide.frameMedian : base;
  let panes = [];
  let members = null;
  const mastered = !!(source?.guide && source?.data);
  if (mastered) {
    const useLip = (source.guide.includesFin && (opts.frame === 'block' || opts.frame === 'nailfin')) ? 0 : lipPx;
    const painted = paintMaster(img, source, { ox, oy, fw, fh, ppi, lay, lipPx: useLip, type: opts.type, frame: opts.frame });
    panes = painted.panes;
    members = painted.members;
  } else {
    if (lipPx > 1) drawLip(img, ox, oy, fw, fh, lipPx, base, balance);
    const g = geom?.glasses || [];
    if (g.length) extrudeFrame(img, source, g, ox, oy, fw, fh, sight, meet, opts.type, tone, balance);
    else drawProcedural(img, ox, oy, fw, fh, sight, meet, opts.type, base, balance);
  }
  if (!mastered) {
    if (opts.type === 'hslider') {
      const mid = ox + Math.round(fw / 2);
      const rail = Math.round(meet / 2);
      panes.push({ x: ox + sight, y: oy + sight, w: mid - rail - (ox + sight), h: fh - 2 * sight });
      panes.push({ x: mid + rail, y: oy + sight, w: ox + fw - sight - (mid + rail), h: fh - 2 * sight });
    } else if (opts.type === 'vslider') {
      const mid = oy + Math.round(fh / 2);
      const rail = Math.round(meet / 2);
      panes.push({ x: ox + sight, y: oy + sight, w: fw - 2 * sight, h: mid - rail - (oy + sight) });
      panes.push({ x: ox + sight, y: mid + rail, w: fw - 2 * sight, h: oy + fh - sight - (mid + rail) });
    } else {
      panes.push({ x: ox + sight, y: oy + sight, w: fw - 2 * sight, h: fh - 2 * sight });
    }
  }
  for (const pane of panes) {
    if (hideOld) paintDarken(img, pane);
    if (opts.grids) paintBars(img, pane, opts.grids, bar, prairie, face);
  }

  const outerX = ox - lipPx;
  const outerY = oy - lipPx;
  if (!mastered) contactShadow(img, outerX, outerY, fw + lipPx * 2, fh + lipPx * 2, 2);

  if (!mastered) {
    for (let y = 0; y < pxH; y += 1) {
      for (let x = 0; x < pxW; x += 1) {
        const i = (y * pxW + x) * 4;
        if (data[i + 3] < 8) continue;
        const n = (hash(x, y) - 0.5) * 14;
        data[i] = Math.max(0, Math.min(255, data[i] + n));
        data[i + 1] = Math.max(0, Math.min(255, data[i + 1] + n));
        data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + n * 0.85));
      }
    }
  }

  return {
    pxW,
    pxH,
    ppi,
    pad,
    data,
    layout: lay,
    frameRect: { x: pad + lay.lip, y: pad + lay.lip, w: lay.widthIn, h: lay.heightIn },
    glassRects: panes,
    members,
  };
}
