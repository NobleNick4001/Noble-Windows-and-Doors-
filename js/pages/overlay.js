import { h, toast, estimates, uid, typeName, grilleKind } from '../core.js';
import {
  renderWindowRaster, productFile, warp, outerQuad, usesDrawing,
  specSeriesId, frameOffered, layoutWindow, homography, mapPoint,
} from '../overlay-render.js';

const MAXPX = 2000;
const SAVE_MAX = 2000;
const COLOR_FROM = {
  ww: 'white', bw: 'black', bb: 'black', adobe: 'adobe', bronze: 'bronze',
  sandtone: 'sandtone', sandtone_sandtone: 'sandtone', white: 'white', black: 'black',
  'bronze-anodized': 'bronze-anodized', 'clear-anodized': 'clear-anodized',
};
const FRAME_IDS = ['block', 'zbar', 'stucco', 'nailfin'];
const S = {
  photo: null,
  name: 'photo',
  manifest: null,
  specs: null,
  series: 'V300',
  type: 'hslider',
  color: 'white',
  frame: 'block',
  zbar: false,
  opacity: 1,
  original: false,
  compare: 1,
  lock: false,
  grids: '',
  hideOld: false,
  masters: null,
  w: 36,
  h: 48,
  lineId: '',
  corners: null,
  drag: null,
  selected: 0,
  coarse: false,
  step: 1,
  pxPerIn: 4,
  rot: 0,
  advanced: false,
  cx: 0,
  cy: 0,
};
const images = new Map();
const drawn = new Map();
let redraw = () => {};
let manifestPromise = null;
let specsPromise = null;

function loadManifest() {
  if (!manifestPromise) {
    manifestPromise = fetch('data/overlay/manifest.json').then((r) => {
      if (!r.ok) throw new Error('manifest ' + r.status);
      return r.json();
    });
  }
  return manifestPromise;
}
function loadMasters() {
  if (!mastersPromise) {
    mastersPromise = fetch('data/overlay/masters/manifest.json').then((r) => {
      if (!r.ok) throw new Error('masters ' + r.status);
      return r.json();
    });
  }
  return mastersPromise;
}
let mastersPromise = null;
let desertPromise = null;
let desertPixels = null;
function loadDesert() {
  if (!desertPromise) {
    desertPromise = new Promise((resolve) => {
      const im = new Image();
      im.onload = () => {
        const c = document.createElement('canvas');
        c.width = im.naturalWidth;
        c.height = im.naturalHeight;
        const g = c.getContext('2d');
        g.drawImage(im, 0, 0);
        desertPixels = g.getImageData(0, 0, c.width, c.height);
        resolve(desertPixels);
      };
      im.onerror = () => resolve(null);
      im.src = 'data/overlay/desert-reflection.webp';
    });
  }
  return desertPromise;
}
function loadSpecs() {
  if (!specsPromise) {
    specsPromise = fetch('data/overlay-specs.json').then((r) => {
      if (!r.ok) throw new Error('specs ' + r.status);
      return r.json();
    });
  }
  return specsPromise;
}

function mount(el, nodes) {
  const list = [];
  const walk = (n) => {
    if (Array.isArray(n)) n.forEach(walk);
    else if (n != null && n !== false) list.push(n.nodeType ? n : document.createTextNode(String(n)));
  };
  walk(nodes);
  el.replaceChildren(...list);
}

function frameId(asset) {
  return (asset && asset.frame) || '';
}
function typesFor(series) {
  const ids = new Set(S.manifest.assets.filter((a) => a.series === series).map((a) => a.type));
  return S.manifest.types.filter((t) => ids.has(t.id));
}
function colorsFor(series, type, frame) {
  const ids = new Set(S.manifest.assets.filter((a) => a.series === series && a.type === type && frameId(a) === frame && !a.zbar).map((a) => a.color));
  return S.manifest.colors.filter((c) => ids.has(c.id));
}
function drawingOn() {
  return !!(S.specs && usesDrawing(S.specs, S.series, S.type, S.color));
}
function masterRec() {
  const id = specSeriesId(S.series);
  return S.masters?.masters?.find((m) => m.series === id && m.style === S.type && m.color === S.color) || null;
}
function fullGuide(rec) {
  if (!rec) return rec;
  if (rec.framePx && Number(rec.pixelsPerInch) > 0) return rec;
  const base = S.masters?.masters?.find((m) => m.id === rec.recoloredFrom);
  if (!base) return rec;
  return {
    ...base,
    ...rec,
    framePx: rec.framePx || base.framePx,
    pixelsPerInch: Number(rec.pixelsPerInch) > 0 ? rec.pixelsPerInch : base.pixelsPerInch,
    meetingStileXPx: rec.meetingStileXPx?.length ? rec.meetingStileXPx : base.meetingStileXPx,
    meetingRailYPx: rec.meetingRailYPx?.length ? rec.meetingRailYPx : base.meetingRailYPx,
    glassRectsPx: rec.glassRectsPx?.length ? rec.glassRectsPx : base.glassRectsPx,
    bandIn: rec.bandIn || base.bandIn,
    includesFin: rec.includesFin ?? base.includesFin,
    widthPx: rec.widthPx || base.widthPx,
    heightPx: rec.heightPx || base.heightPx,
  };
}
function snap() {
  const s = S.specs && S.specs.series[specSeriesId(S.series)];
  if (s) {
    if (!s.colors.includes(S.color)) S.color = s.colors[0];
    if (!s.styles.includes(S.type)) S.type = s.styles[0];
    if (!frameOffered(S.specs, S.series, S.frame)) S.frame = (s.frames && s.frames[0]) || 'block';
    S.zbar = S.frame === 'zbar';
    return;
  }
  if (!S.manifest) return;
  const types = typesFor(S.series);
  if (types.length && !types.some((t) => t.id === S.type)) S.type = types[0].id;
  const colors = colorsFor(S.series, S.type, '');
  if (colors.length && !colors.some((c) => c.id === S.color)) S.color = colors[0].id;
  S.zbar = S.frame === 'zbar';
}
function assetRow() {
  const m = S.manifest;
  if (!m) return null;
  const wantZ = S.frame === 'zbar' || S.frame === 'stucco';
  const frame = S.frame === 'nailfin' ? 'nailfin' : (S.frame === 'block' ? 'block' : '');
  const match = (a, wanted) => a.series === S.series && a.type === S.type && a.color === S.color && frameId(a) === wanted && !!a.zbar === !!wantZ;
  return m.assets.find((a) => match(a, frame)) || m.assets.find((a) => match(a, '')) || null;
}
function windowImage() {
  const row = assetRow();
  if (!row) return null;
  let im = images.get(row.file);
  if (!im) {
    im = new Image();
    im.onload = () => redraw();
    im.src = row.file;
    images.set(row.file, im);
  }
  return im;
}
function asCanvas(im) {
  if (!im || im.getContext) return im;
  if (!im.complete || !im.naturalWidth) return null;
  const key = im.src;
  let c = images.get('c:' + key);
  if (!c) {
    c = document.createElement('canvas');
    c.width = im.naturalWidth;
    c.height = im.naturalHeight;
    c.getContext('2d').drawImage(im, 0, 0);
    images.set('c:' + key, c);
  }
  return c;
}
function drawKey() {
  return [S.series, S.type, S.color, S.frame, S.w, S.h, S.grids, S.hideOld ? 'h' : 's', S.name, drawingOn() ? 'd' : 'p'].join('|');
}
function blurDown(imageData, sw, sh, dw, dh) {
  const src = imageData.data;
  const data = new Uint8ClampedArray(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      let r = 0, g = 0, b = 0, n = 0;
      const x0 = Math.floor(x * sw / dw);
      const y0 = Math.floor(y * sh / dh);
      const x1 = Math.min(sw, x0 + Math.ceil(sw / dw) + 2);
      const y1 = Math.min(sh, y0 + Math.ceil(sh / dh) + 2);
      for (let yy = y0; yy < y1; yy += 2) {
        for (let xx = x0; xx < x1; xx += 2) {
          const i = (yy * sw + xx) * 4;
          r += src[i]; g += src[i + 1]; b += src[i + 2]; n++;
        }
      }
      const o = (y * dw + x) * 4;
      data[o] = r / (n || 1);
      data[o + 1] = g / (n || 1);
      data[o + 2] = b / (n || 1);
      data[o + 3] = 255;
    }
  }
  return { width: dw, height: dh, data };
}
function envFromPhoto() {
  if (!S.photo || !S.corners) return {};
  const photo = S.photo;
  const g = photo.getContext('2d');
  const top = Math.min(...S.corners.map((p) => p.y));
  const left = Math.min(...S.corners.map((p) => p.x));
  const right = Math.max(...S.corners.map((p) => p.x));
  const bot = Math.max(...S.corners.map((p) => p.y));
  const y0 = Math.max(0, Math.floor(top + (bot - top) * 0.08));
  const y1 = Math.max(y0 + 4, Math.floor(top + (bot - top) * 0.5));
  const x0 = Math.max(0, Math.floor(left + (right - left) * 0.08));
  const x1 = Math.min(photo.width, Math.ceil(right - (right - left) * 0.08));
  let reflect = null;
  if (y1 > y0 + 2 && x1 > x0 + 2) {
    reflect = blurDown(g.getImageData(x0, y0, x1 - x0, y1 - y0), x1 - x0, y1 - y0, 72, 40);
  }
  const wx = Math.max(0, Math.floor(left) - 28);
  const wy = Math.min(photo.height - 12, Math.max(0, Math.floor(top) + 12));
  const wall = g.getImageData(wx, wy, Math.min(18, photo.width - wx), 12);
  let r = 0, gg = 0, b = 0, n = 0;
  for (let i = 0; i < wall.data.length; i += 4) {
    r += wall.data[i]; gg += wall.data[i + 1]; b += wall.data[i + 2]; n++;
  }
  n = n || 1;
  const avg = (r + gg + b) / (3 * n) || 1;
  const balance = [r / n / avg, gg / n / avg, b / n / avg].map((v) => 1 + (v - 1) * 0.4);
  return { reflect, balance };
}
function ensureDrawn() {
  if (!drawingOn()) return null;
  const key = drawKey();
  const hit = drawn.get(key);
  if (hit) return hit;
  if (drawn.get('pend:' + key)) return null;
  drawn.set('pend:' + key, 1);
  const finish = (source) => {
    const made = renderWindowRaster(S.specs, {
      series: S.series, type: S.type, color: S.color, frame: S.frame,
      widthIn: S.w, heightIn: S.h, grids: S.grids, hideOld: S.hideOld === true,
    }, source, envFromPhoto());
    const c = document.createElement('canvas');
    c.width = made.pxW;
    c.height = made.pxH;
    c.getContext('2d').putImageData(new ImageData(made.data, made.pxW, made.pxH), 0, 0);
    drawn.set(key, { canvas: c, drawn: made });
    drawn.delete('pend:' + key);
    redraw();
  };
  const rec = masterRec();
  const file = rec?.file || productFile(S.series, S.type, S.color);
  if (!file || !rec) { finish(null); return null; }
  const im = new Image();
  im.onload = () => {
    const c = document.createElement('canvas');
    c.width = im.naturalWidth;
    c.height = im.naturalHeight;
    const g = c.getContext('2d');
    g.drawImage(im, 0, 0);
    const source = { width: c.width, height: c.height, data: g.getImageData(0, 0, c.width, c.height).data, guide: fullGuide(rec) };
    const barFile = rec.origin === 'photo' || rec.origin === 'derived' || rec.origin === 'recolor'
      ? (S.masters?.bars?.[rec.series === 'A100' ? 'a100' : 'milgard'])
      : '';
    if (!barFile || !S.grids) { finish(source); return; }
    const bar = new Image();
    bar.onload = () => {
      const b = document.createElement('canvas');
      b.width = bar.naturalWidth;
      b.height = bar.naturalHeight;
      const bg = b.getContext('2d');
      bg.drawImage(bar, 0, 0);
      source.bar = { width: b.width, height: b.height, data: bg.getImageData(0, 0, b.width, b.height).data };
      finish(source);
    };
    bar.onerror = () => finish(source);
    bar.src = barFile;
  };
  im.onerror = () => finish(null);
  im.src = file;
  return null;
}

function inQuad(p, q) {
  let inside = false;
  for (let i = 0, j = 3; i < 4; j = i++) {
    const a = q[j], b = q[i];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
function defaultCorners(w, h) {
  const aspect = openingAspect();
  const bw = w * 0.42;
  const bh = bw / aspect;
  const cx = w * 0.5;
  const cy = h * 0.52;
  return rectCorners(cx - bw / 2, cy - bh / 2, bw, bh);
}
function rectCorners(x, y, w, h) {
  return [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
}
function openingAspect() {
  const w = Number(S.w) || 36;
  const h = Number(S.h) || 48;
  return w / h;
}
function fitLocked() {
  if (!S.photo || !S.corners) return;
  const xs = S.corners.map((p) => p.x);
  const ys = S.corners.map((p) => p.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  let bw = Math.max(...xs) - Math.min(...xs);
  let bh = Math.max(...ys) - Math.min(...ys);
  const aspect = openingAspect();
  if (bw / bh > aspect) bh = bw / aspect;
  else bw = bh * aspect;
  S.corners = rectCorners(cx - bw / 2, cy - bh / 2, bw, bh);
}
function captionFor(row) {
  if (drawingOn()) {
    const s = S.specs.series[specSeriesId(S.series)];
    const seriesName = s?.customerSeries || S.series;
    const style = typeName(S.type);
    const col = S.specs.colors[S.color]?.customer || S.color;
    const fr = S.specs.frames[S.frame]?.customer || '';
    return seriesName + ' ' + style + ', ' + col + (fr ? ', ' + fr : '');
  }
  const m = S.manifest;
  if (!m) return 'Window overlay';
  const series = m.series.find((s) => s.id === S.series)?.name || S.series;
  const type = typeName(S.type);
  const color = m.colors.find((c) => c.id === S.color)?.name || S.color;
  const bits = [series, type, color];
  if (row?.approximate) bits.push('approximate');
  return bits.join(' · ');
}
function quoteLines() {
  const e = estimates.current();
  return (e?.lines || []).filter((l) => {
    if (!l?.type) return false;
    const t = String(l.type);
    return !/door|panel|bifold|multislide|prehung/.test(t);
  });
}
function applyLine(line) {
  S.lineId = line.id || '';
  S.series = line.brand === 'andersen' || line.series === '100' ? 'andersen100' : (line.series || S.series);
  if (['hslider', 'vslider', 'picture'].includes(line.type)) S.type = line.type;
  if (COLOR_FROM[line.color]) S.color = COLOR_FROM[line.color];
  const ft = line.install?.frameType || line.frameType || '';
  if ((S.series === 'andersen100' || line.brand === 'andersen') && ft === 'zbar') S.frame = 'stucco';
  else if (FRAME_IDS.includes(ft)) S.frame = ft;
  const w = Number(line.w);
  const h = Number(line.h);
  if (w > 0) S.w = w;
  if (h > 0) S.h = h;
  S.grids = grilleKind(line) || '';
  S.lock = true;
  S.zbar = S.frame === 'zbar';
  snap();
  if (S.photo) fitLocked();
}

export function render(root) {
  const wrap = h('div', { class: 'page ov' });
  const canvas = h('canvas', { id: 'ov-canvas', class: 'ov-canvas' });
  const ctx = canvas.getContext('2d');
  const loupe = h('canvas', { id: 'ov-loupe', class: 'ov-loupe', width: 168, height: 168 });
  const loupeCtx = loupe.getContext('2d');
  const stage = h('div', { class: 'ov-stage', id: 'ov-stage' }, canvas);
  document.body.append(loupe);
  const empty = h('div', { class: 'ov-empty', id: 'ov-empty' },
    h('p', {}, 'Take a photo of the wall, or choose one from the library.'),
    h('p', { class: 'fine' }, 'Then drag the four corners onto the opening.'));
  const controls = h('div', { class: 'card ov-controls', id: 'ov-controls' });
  const fileIn = h('input', { type: 'file', accept: 'image/*', hidden: true, id: 'ov-file', onchange: (e) => loadFile(e.target.files[0]) });
  const camIn = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, id: 'ov-cam', onchange: (e) => loadFile(e.target.files[0]) });
  const steps = h('div', { class: 'ov-steps', id: 'ov-steps' },
    stepBtn(1, 'Photo'), stepBtn(2, 'Size'), stepBtn(3, 'Window'));
  const top = h('div', { class: 'row gap wrap' },
    h('button', { class: 'btn primary', id: 'ov-take', type: 'button', onclick: () => camIn.click() }, 'Take photo'),
    h('button', { class: 'btn', id: 'ov-choose', type: 'button', onclick: () => fileIn.click() }, 'Choose photo'),
    h('button', { class: 'btn', id: 'ov-sample', type: 'button', onclick: sample }, 'Use house photo'),
    fileIn, camIn);
  wrap.append(h('h1', {}, 'Window photo'), steps, top, h('div', { class: 'two ovtwo' }, h('div', {}, stage, empty), controls));
  root.replaceChildren(wrap);
  redraw = () => draw();

  function stepBtn(n, label) {
    return h('button', {
      type: 'button', class: 'ov-step' + (S.step === n ? ' on' : ''), id: 'ov-step-' + n,
      onclick: () => { S.step = n; syncControls(); },
    }, h('b', {}, String(n)), h('span', {}, label));
  }
  function loadFile(f) {
    if (!f) return;
    const url = URL.createObjectURL(f);
    const im = new Image();
    im.onload = () => { setPhoto(im); URL.revokeObjectURL(url); };
    im.onerror = () => toast('Could not read that photo');
    im.src = url;
    S.name = (f.name || 'photo').replace(/\.[^.]+$/, '');
  }
  function setPhoto(im) {
    const sw = im.naturalWidth || im.width, sh = im.naturalHeight || im.height;
    const sc = Math.min(1, MAXPX / Math.max(sw, sh));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(sw * sc));
    c.height = Math.max(1, Math.round(sh * sc));
    c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    S.photo = c;
    drawn.clear();
    S.original = false;
    S.compare = 1;
    S.corners = defaultCorners(c.width, c.height);
    placeFresh();
    S.step = 2;
    layout();
  }
  function placeFresh() {
    if (!S.photo) return;
    const wIn = Number(S.w) || 36;
    S.pxPerIn = (S.photo.width * 0.8) / wIn;
    S.cx = S.photo.width * 0.5;
    S.cy = S.photo.height * 0.5;
    S.rot = 0;
  }
  function sample() {
    const im = new Image();
    im.onload = () => {
      setPhoto(im);
      S.series = 'V300';
      S.type = 'hslider';
      S.color = 'adobe';
      S.frame = 'block';
      S.w = 49.5;
      S.h = 48.2;
      S.zbar = false;
      const sc = S.photo.width / (im.naturalWidth || im.width);
      // Outer frame, including the head casing. The stored glass corners sit inside this.
      const raw = [[73, 478], [568, 478], [568, 960], [73, 960]];
      const xs = raw.map((p) => p[0] * sc);
      const ys = raw.map((p) => p[1] * sc);
      coverBox(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
      draw();
      syncControls();
    };
    im.src = '/assets/gallery/milgard-v400-tuscany-02.jpg';
    S.name = 'front';
  }

  function layout() {
    empty.style.display = S.photo ? 'none' : 'block';
    canvas.style.display = S.photo ? 'block' : 'none';
    if (S.photo) { canvas.width = S.photo.width; canvas.height = S.photo.height; }
    draw();
    syncControls();
  }
  function screenScale() {
    const r = canvas.getBoundingClientRect();
    return S.photo ? S.photo.width / (r.width || S.photo.width) : 1;
  }
  function draw(target, forExport = false) {
    if (!S.photo) return;
    const g = target || ctx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, S.photo.width, S.photo.height);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(S.photo, 0, 0);
    if (S.original || !S.corners) return;
    const cut = forExport ? 1 : S.compare;
    g.save();
    if (!forExport && cut < 0.995) {
      g.beginPath();
      g.rect(0, 0, S.photo.width * cut, S.photo.height);
      g.clip();
    }
    if (!S.advanced) syncRect();
    paintWindow(g, 1);
    g.restore();
    if (!forExport && cut > 0.02 && cut < 0.995) {
      const x = S.photo.width * cut;
      g.save();
      g.strokeStyle = '#fff';
      g.lineWidth = Math.max(3, S.photo.width / 280);
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, S.photo.height);
      g.stroke();
      g.strokeStyle = '#f15a22';
      g.lineWidth = Math.max(1.5, S.photo.width / 500);
      g.stroke();
      g.restore();
    }
    if (!forExport && cut > 0.9 && S.advanced) drawHandles(g);
    canvas.dataset.cx = String(S.cx || 0);
    canvas.dataset.cy = String(S.cy || 0);
    canvas.dataset.fw = String((Number(S.w) || 0) * (S.pxPerIn || 0));
    canvas.dataset.fh = String((Number(S.h) || 0) * (S.pxPerIn || 0));
  }
  function syncRect() {
    const hw = ((Number(S.w) || 36) * S.pxPerIn) / 2;
    const hh = ((Number(S.h) || 48) * S.pxPerIn) / 2;
    const c = Math.cos(S.rot || 0);
    const s = Math.sin(S.rot || 0);
    const p = (x, y) => ({ x: S.cx + x * c - y * s, y: S.cy + x * s + y * c });
    S.corners = [p(-hw, -hh), p(hw, -hh), p(hw, hh), p(-hw, hh)];
  }
  function coverBox(x0, y0, x1, y1) {
    const bw = Math.max(20, x1 - x0);
    const bh = Math.max(20, y1 - y0);
    S.cx = (x0 + x1) / 2;
    S.cy = (y0 + y1) / 2;
    S.rot = 0;
    const wIn = Number(S.w) || 36;
    const hIn = Number(S.h) || 48;
    S.pxPerIn = Math.max(bw / wIn, bh / hIn) * 1.038;
    syncRect();
  }
  function ambientShade(corners) {
    const x0 = Math.min(...corners.map((p) => p.x));
    const y0 = Math.min(...corners.map((p) => p.y));
    const x1 = Math.max(...corners.map((p) => p.x));
    const y1 = Math.max(...corners.map((p) => p.y));
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 10;
    const g = c.getContext('2d');
    const side = Math.min(48, Math.max(8, x0));
    g.drawImage(S.photo, Math.max(0, x0 - side), y0, side, Math.max(8, y1 - y0), 0, 0, 8, 10);
    const below = Math.min(48, Math.max(0, S.photo.height - y1));
    if (below > 6) g.drawImage(S.photo, x0, y1, Math.max(8, x1 - x0), below, 8, 0, 8, 10);
    const data = g.getImageData(0, 0, 16, 10).data;
    let sum = 0;
    let n = 0;
    for (let i = 0; i < data.length; i += 16) {
      const y = data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722;
      if (y < 25) continue;
      sum += y;
      n++;
    }
    const luma = n ? sum / n : 150;
    return Math.max(0.5, Math.min(1, luma / 210));
  }
  function sampleDesert(u, v) {
    const src = desertPixels;
    const w = src.width;
    const h = src.height;
    const x = Math.max(0, Math.min(w - 1.001, u * (w - 1)));
    const y = Math.max(0, Math.min(h - 1.001, v * (h - 1)));
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const tx = x - x0;
    const ty = y - y0;
    const d = src.data;
    const row = w * 4;
    const i00 = (y0 * w + x0) * 4;
    const i10 = i00 + 4;
    const i01 = i00 + row;
    const i11 = i01 + 4;
    const mix = (a, b, t) => a + (b - a) * t;
    return [
      mix(mix(d[i00], d[i10], tx), mix(d[i01], d[i11], tx), ty),
      mix(mix(d[i00 + 1], d[i10 + 1], tx), mix(d[i01 + 1], d[i11 + 1], tx), ty),
      mix(mix(d[i00 + 2], d[i10 + 2], tx), mix(d[i01 + 2], d[i11 + 2], tx), ty),
    ];
  }
  function glassOpenings(made) {
    const drawn = made.drawn;
    const rects = drawn.glassRects || [];
    const fr = drawn.frameRect;
    if (!rects.length || !fr) return [];
    const p = drawn.ppi;
    const src = [
      { x: fr.x * p, y: fr.y * p },
      { x: (fr.x + fr.w) * p, y: fr.y * p },
      { x: (fr.x + fr.w) * p, y: (fr.y + fr.h) * p },
      { x: fr.x * p, y: (fr.y + fr.h) * p },
    ];
    const H = homography(src, S.corners);
    if (!H) return [];
    return rects.map((r) => {
      const x0 = r.x - 1;
      const y0 = r.y - 1;
      const x1 = r.x + r.w + 1;
      const y1 = r.y + r.h + 1;
      return {
        quad: [mapPoint(H, x0, y0), mapPoint(H, x1, y0), mapPoint(H, x1, y1), mapPoint(H, x0, y1)],
        right: !!r.right,
        lower: !!r.lower,
      };
    });
  }
  function paintReflection(img, openings) {
    const q = S.corners;
    const tl = q[0];
    const ux = q[1].x - tl.x;
    const uy = q[1].y - tl.y;
    const vx = q[3].x - tl.x;
    const vy = q[3].y - tl.y;
    const ulen2 = ux * ux + uy * uy || 1;
    const vlen2 = vx * vx + vy * vy || 1;
    const shiftU = 6 / Math.sqrt(ulen2);
    const shiftV = 6 / Math.sqrt(vlen2);
    const shade = ambientShade(q);
    const tint = [24, 38, 36];
    const k = 0.44;
    const d = img.data;
    const w = img.width;
    const hasDesert = !!desertPixels;
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const pt = { x: x + 0.5, y: y + 0.5 };
        let hit = null;
        for (let n = 0; n < openings.length; n++) {
          if (inQuad(pt, openings[n].quad)) { hit = openings[n]; break; }
        }
        if (!hit) continue;
        const px = x + 0.5 - tl.x;
        const py = y + 0.5 - tl.y;
        let u = (px * ux + py * uy) / ulen2;
        let v = (px * vx + py * vy) / vlen2;
        if (hit.right) u += shiftU;
        if (hit.lower) v += shiftV;
        u = Math.max(0, Math.min(1, u));
        v = Math.max(0, Math.min(1, v));
        let r = tint[0];
        let g = tint[1];
        let b = tint[2];
        if (hasDesert) {
          const lift = (0.68 + 0.48 * (1 - v)) * shade;
          const src = sampleDesert(1 - u, v);
          const l = src[0] * 0.2126 + src[1] * 0.7152 + src[2] * 0.0722;
          const sat = 0.76;
          const sr = (l + (src[0] - l) * sat) * lift;
          const sg = (l + (src[1] - l) * sat) * lift;
          const sb = (l + (src[2] - l) * sat) * lift;
          const screen = (base, refl) => 255 - ((255 - base) * (255 - Math.max(0, Math.min(255, refl)))) / 255;
          r = tint[0] * (1 - k) + screen(tint[0], sr) * k;
          g = tint[1] * (1 - k) + screen(tint[1], sg) * k;
          b = tint[2] * (1 - k) + screen(tint[2], sb) * k;
          const diag = u * 0.62 + v * 0.38;
          const band = Math.exp(-((diag - 0.36) * (diag - 0.36)) / 0.02);
          const sheen = band * 11 * shade;
          r += sheen;
          g += sheen;
          b += sheen * 0.92;
        }
        d[i] = Math.max(0, Math.min(255, Math.round(r)));
        d[i + 1] = Math.max(0, Math.min(255, Math.round(g)));
        d[i + 2] = Math.max(0, Math.min(255, Math.round(b)));
        d[i + 3] = 255;
      }
    }
  }
  function paintWindow(g, step) {
    const made = ensureDrawn();
    if (made && S.corners) {
      const layer = document.createElement('canvas');
      layer.width = g.canvas.width;
      layer.height = g.canvas.height;
      const lg = layer.getContext('2d');
      const img = lg.getImageData(0, 0, layer.width, layer.height);
      paintReflection(img, glassOpenings(made));
      lg.putImageData(img, 0, 0);
      warp(lg, made.canvas, outerQuad(S.corners, made.drawn), S.opacity, 1, 'frame');
      g.drawImage(layer, 0, 0);
      return;
    }
    if (drawingOn()) return;
    const im = asCanvas(windowImage());
    if (im && S.corners) warp(g, im, S.corners, S.opacity, step);
  }
  function drawHandles(g) {
    const q = S.corners;
    if (!q) return;
    const sc = screenScale();
    const lw = Math.max(2, 3 * sc);
    const r = Math.max(14, 22 * sc);
    g.save();
    g.strokeStyle = '#f15a22';
    g.lineWidth = lw;
    g.beginPath();
    g.moveTo(q[0].x, q[0].y);
    for (let i = 1; i < 4; i++) g.lineTo(q[i].x, q[i].y);
    g.closePath();
    g.stroke();
    q.forEach((p, i) => {
      g.beginPath();
      g.fillStyle = i === S.selected ? '#0e4c92' : '#f15a22';
      g.arc(p.x, p.y, i === S.selected ? r * 1.15 : r, 0, Math.PI * 2);
      g.fill();
      g.lineWidth = lw;
      g.strokeStyle = '#fff';
      g.stroke();
    });
    g.restore();
  }
  function paintLoupe(clientX, clientY, p) {
    const L = 168;
    const zoom = 2.8;
    loupe.style.display = 'block';
    const x = Math.min(window.innerWidth - L - 8, Math.max(8, clientX - L / 2));
    const y = Math.max(8, clientY - L - 36);
    loupe.style.left = x + 'px';
    loupe.style.top = y + 'px';
    loupeCtx.clearRect(0, 0, L, L);
    loupeCtx.save();
    loupeCtx.beginPath();
    loupeCtx.arc(L / 2, L / 2, L / 2 - 2, 0, Math.PI * 2);
    loupeCtx.clip();
    const sw = L / zoom;
    loupeCtx.drawImage(S.photo, p.x - sw / 2, p.y - sw / 2, sw, sw, 0, 0, L, L);
    loupeCtx.strokeStyle = '#f15a22';
    loupeCtx.lineWidth = 2;
    loupeCtx.beginPath();
    loupeCtx.moveTo(L / 2, 18);
    loupeCtx.lineTo(L / 2, L - 18);
    loupeCtx.moveTo(18, L / 2);
    loupeCtx.lineTo(L - 18, L / 2);
    loupeCtx.stroke();
    loupeCtx.restore();
  }
  function hideLoupe() { loupe.style.display = 'none'; }

  const toCanvas = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * canvas.width / r.width, y: (e.clientY - r.top) * canvas.height / r.height };
  };
  function hitCorner(p) {
    const r = Math.max(28, 36 * screenScale());
    let best = -1, bestD = r * r;
    S.corners.forEach((c, i) => {
      const d = (c.x - p.x) ** 2 + (c.y - p.y) ** 2;
      if (d <= bestD) { best = i; bestD = d; }
    });
    return best;
  }
  function clampCorner(p) {
    const m = 4;
    return {
      x: Math.min(S.photo.width - m, Math.max(m, p.x)),
      y: Math.min(S.photo.height - m, Math.max(m, p.y)),
    };
  }
  function moveLocked(index, p) {
    const anchor = S.corners[(index + 2) % 4];
    const aspect = openingAspect();
    const dx = p.x - anchor.x;
    const dy = p.y - anchor.y;
    let bw = Math.abs(dx);
    let bh = Math.abs(dy);
    if (bw < 20) bw = 20;
    if (bh < 20) bh = 20;
    if (bw / bh > aspect) bh = bw / aspect;
    else bw = bh * aspect;
    const left = dx >= 0 ? anchor.x : anchor.x - bw;
    const top = dy >= 0 ? anchor.y : anchor.y - bh;
    S.corners = rectCorners(left, top, bw, bh).map(clampCorner);
    S.selected = index;
  }
  const pointers = new Map();
  function hitWindow(p) {
    const dx = p.x - S.cx;
    const dy = p.y - S.cy;
    const c = Math.cos(-(S.rot || 0));
    const s = Math.sin(-(S.rot || 0));
    const x = dx * c - dy * s;
    const y = dx * s + dy * c;
    const hw = ((Number(S.w) || 36) * S.pxPerIn) / 2;
    const hh = ((Number(S.h) || 48) * S.pxPerIn) / 2;
    return Math.abs(x) <= hw * 1.08 && Math.abs(y) <= hh * 1.08;
  }
  function pinchScale() {
    const pts = [...pointers.values()];
    if (pts.length < 2 || !S.drag || S.drag.mode !== 'pinch') return;
    const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
    S.pxPerIn = Math.min(40, Math.max(0.15, S.drag.pxPerIn * (dist / S.drag.dist)));
    draw();
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (!S.photo || S.original || S.compare < 0.9) return;
    canvas.setPointerCapture(e.pointerId);
    const p = toCanvas(e);
    pointers.set(e.pointerId, p);
    if (!S.advanced) {
      if (pointers.size >= 2) {
        const pts = [...pointers.values()];
        S.drag = { mode: 'pinch', dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1, pxPerIn: S.pxPerIn };
      } else if (hitWindow(p)) {
        S.drag = { mode: 'move', pointer: e.pointerId, x: p.x, y: p.y, cx: S.cx, cy: S.cy };
      } else S.drag = null;
      draw();
      return;
    }
    if (!S.corners) return;
    const corner = hitCorner(p);
    if (corner >= 0) {
      S.selected = corner;
      S.drag = { mode: 'corner', index: corner, pointer: e.pointerId };
      paintLoupe(e.clientX, e.clientY, S.corners[corner]);
    } else if (inQuad(p, S.corners)) S.drag = { mode: 'move', pointer: e.pointerId, x: p.x, y: p.y, corners: S.corners.map((c) => ({ ...c })) };
    else S.drag = null;
    draw();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId) && !(S.drag && S.drag.pointer === e.pointerId)) return;
    const p = toCanvas(e);
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, p);
    if (!S.advanced && S.drag?.mode === 'pinch') { pinchScale(); return; }
    if (!S.drag || (S.drag.pointer && S.drag.pointer !== e.pointerId)) return;
    if (!S.advanced && S.drag.mode === 'move') {
      S.cx = S.drag.cx + (p.x - S.drag.x);
      S.cy = S.drag.cy + (p.y - S.drag.y);
      draw();
      return;
    }
    if (S.drag.mode === 'corner') {
      if (S.lock) moveLocked(S.drag.index, p);
      else S.corners[S.drag.index] = clampCorner(p);
      S.selected = S.drag.index;
      paintLoupe(e.clientX, e.clientY, S.corners[S.selected]);
    } else if (S.drag.corners) {
      const dx = p.x - S.drag.x, dy = p.y - S.drag.y;
      S.corners = S.drag.corners.map((c) => clampCorner({ x: c.x + dx, y: c.y + dy }));
    }
    draw();
  });
  const up = (e) => {
    pointers.delete(e.pointerId);
    if (S.drag?.mode === 'pinch' && pointers.size >= 2) return;
    if (S.drag?.mode === 'pinch' && pointers.size === 1) {
      const left = [...pointers.entries()][0];
      S.drag = { mode: 'move', pointer: left[0], x: left[1].x, y: left[1].y, cx: S.cx, cy: S.cy };
      return;
    }
    if (S.drag && S.drag.pointer && S.drag.pointer !== e.pointerId) return;
    S.drag = null;
    S.coarse = false;
    hideLoupe();
    const names = ['Top left', 'Top right', 'Bottom right', 'Bottom left'];
    const label = document.getElementById('ov-corner-name');
    if (label && S.advanced) label.textContent = 'Selected corner: ' + names[S.selected || 0];
    draw();
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', (e) => {
    if (S.advanced || !S.photo) return;
    e.preventDefault();
    const factor = e.deltaY > 0 ? 0.96 : 1.04;
    S.pxPerIn = Math.min(40, Math.max(0.15, S.pxPerIn * factor));
    draw();
    const slider = document.getElementById('ov-scale');
    if (slider) slider.value = String(Math.round(S.pxPerIn * 10) / 10);
  }, { passive: false });

  function nudge(dx, dy) {
    if (!S.corners || !S.photo) return;
    const step = Math.max(2, S.photo.width / 280);
    const i = S.selected || 0;
    if (S.lock) moveLocked(i, { x: S.corners[i].x + dx * step, y: S.corners[i].y + dy * step });
    else S.corners[i] = clampCorner({ x: S.corners[i].x + dx * step, y: S.corners[i].y + dy * step });
    draw();
  }

  function syncControls() {
    steps.querySelectorAll('.ov-step').forEach((b, i) => b.classList.toggle('on', S.step === i + 1));
    const bits = [];
    if (S.step === 1) bits.push(photoStep());
    else if (S.step === 2) bits.push(placeStep());
    else bits.push(windowStep());
    mount(controls, bits);
  }
  function photoStep() {
    return [
      h('h3', {}, '1 · Photo'),
      h('p', {}, 'Stand straight in front of the window for the best fit. Next you enter the size and drag the window into place.'),
      S.photo ? h('button', { type: 'button', class: 'btn primary xl', onclick: () => { S.step = 2; syncControls(); } }, 'Next: size and place') : h('p', { class: 'ov-empty-note' }, 'No photo yet. Use the buttons above.'),
    ];
  }
  function sizeField(id, label, key) {
    return h('label', { class: 'field ov-size-field' },
      h('span', { class: 'lbl' }, label),
      h('input', {
        id, type: 'number', inputmode: 'decimal', min: '8', max: '240', step: '0.125', value: String(S[key] || ''),
        onchange: (e) => {
          const n = Number(e.target.value);
          if (n > 0) S[key] = n;
          drawn.clear();
          const read = document.getElementById('ov-size-read');
          if (read) read.textContent = trimNum(S.w) + ' × ' + trimNum(S.h) + ' in. Proportions stay locked.';
          draw();
        },
      }));
  }
  function placeStep() {
    const names = ['Top left', 'Top right', 'Bottom right', 'Bottom left'];
    const simple = [
      h('h3', {}, '2 · Size, then drag'),
      h('p', {}, 'Enter the window size. Drag it over the old window. Pinch, or use the slider, to scale it. The shape stays locked.'),
      h('div', { class: 'ov-size' },
        sizeField('ov-width', 'Width (in)', 'w'),
        sizeField('ov-height', 'Height (in)', 'h')),
      h('p', { class: 'fine', id: 'ov-size-read' }, `${trimNum(S.w)} × ${trimNum(S.h)} in. Proportions stay locked.`),
      h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Scale'), h('input', {
        type: 'range', id: 'ov-scale', min: '0.4', max: '60', step: '0.1', value: String(Math.round(S.pxPerIn * 10) / 10),
        oninput: (e) => { S.pxPerIn = parseFloat(e.target.value); draw(); },
      })),
      h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Tilt'), h('input', {
        type: 'range', id: 'ov-rot', min: '-8', max: '8', step: '0.1', value: String(Math.round((S.rot || 0) * 180 / Math.PI * 10) / 10),
        oninput: (e) => { S.rot = parseFloat(e.target.value) * Math.PI / 180; draw(); },
      })),
    ];
    const advanced = [
      h('p', { class: 'fine', id: 'ov-corner-name' }, 'Selected corner: ' + names[S.selected || 0]),
      h('div', { class: 'ov-nudge', id: 'ov-nudge' },
        h('button', { type: 'button', class: 'btn', 'aria-label': 'Nudge up', onclick: () => nudge(0, -1) }, '↑'),
        h('span', { class: 'ov-nudge-mid' },
          h('button', { type: 'button', class: 'btn', 'aria-label': 'Nudge left', onclick: () => nudge(-1, 0) }, '←'),
          h('button', { type: 'button', class: 'btn', 'aria-label': 'Nudge right', onclick: () => nudge(1, 0) }, '→')),
        h('button', { type: 'button', class: 'btn', 'aria-label': 'Nudge down', onclick: () => nudge(0, 1) }, '↓')),
      h('label', { class: 'check' }, h('input', {
        type: 'checkbox', id: 'ov-lock', checked: S.lock ? true : undefined,
        onchange: (e) => { S.lock = e.target.checked; if (S.lock) fitLocked(); draw(); },
      }), h('span', {}, 'Lock to the quote size')),
    ];
    return [
      ...(S.advanced ? [h('h3', {}, '2 · Advanced corners')] : simple),
      h('label', { class: 'check' }, h('input', {
        type: 'checkbox', id: 'ov-advanced', checked: S.advanced ? true : undefined,
        onchange: (e) => {
          S.advanced = e.target.checked;
          if (S.advanced && S.photo) {
            const bw = (Number(S.w) || 36) * S.pxPerIn;
            const bh = (Number(S.h) || 48) * S.pxPerIn;
            S.corners = rectCorners(S.cx - bw / 2, S.cy - bh / 2, bw, bh);
          }
          hideLoupe();
          draw();
          syncControls();
        },
      }), h('span', {}, 'Advanced: 4-corner perspective')),
      ...(S.advanced ? advanced : []),
      h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Before / after'), h('input', {
        type: 'range', id: 'ov-compare', min: '0', max: '1', step: '0.01', value: String(S.compare),
        oninput: (e) => { S.compare = parseFloat(e.target.value); S.original = false; draw(); },
      })),
      h('div', { class: 'row between fine' }, h('span', {}, 'Before'), h('span', {}, 'After')),
      h('label', { class: 'check' }, h('input', {
        type: 'checkbox', id: 'ov-original', checked: S.original ? true : undefined,
        onchange: (e) => { S.original = e.target.checked; draw(); },
      }), h('span', {}, 'Show original photo')),
      h('button', { type: 'button', class: 'btn primary xl', onclick: () => { S.step = 3; syncControls(); } }, 'Next: pick the window'),
    ];
  }
  function windowStep() {
    const m = S.manifest;
    const lines = quoteLines();
    const manual = manualPickers(m);
    return [
      h('h3', {}, '3 · Window'),
      h('b', {}, 'From this estimate'),
      lines.length ? h('div', { class: 'ov-lines', id: 'ov-lines' }, lines.map((line, i) => lineBox(line, i))) : h('p', { class: 'ov-empty-note', id: 'ov-noline' }, 'No windows on this estimate yet. Add one on the quote, or pick the series below.'),
      ...manual,
      h('button', { type: 'button', class: 'btn primary xl', id: 'ov-save', onclick: saveToEstimate }, 'Save to estimate'),
    ];
  }
  function lineBox(line, i) {
    const code = typeName(line.type, 'code');
    const full = typeName(line.type);
    const on = S.lineId && S.lineId === line.id;
    const ft = line.install?.frameType || line.frameType || '';
    const frameText = (line.brand === 'andersen' || line.series === '100') && ft === 'zbar' ? 'stucco fin' : ft;
    const size = (Number(line.w) && Number(line.h)) ? `${trimNum(line.w)} × ${trimNum(line.h)}` : '';
    return h('button', {
      type: 'button', class: 'ov-line' + (on ? ' on' : ''), id: 'ov-line-' + i,
      onclick: () => { applyLine(line); draw(); syncControls(); },
    }, h('b', {}, code), h('span', {}, full), h('small', {}, [line.series || line.brand || '', size, frameText].filter(Boolean).join(' · ')));
  }
  function manualPickers(m) {
    if (!m && !S.specs) return [h('p', { class: 'muted' }, 'Loading window drawings…')];
    snap();
    const series = S.specs
      ? [{ id: 'V250', name: 'V250' }, { id: 'V300', name: 'V300' }, { id: 'V400', name: 'V400' }, { id: 'A250', name: 'A250' }, { id: '8200', name: 'IWC 8200' }, { id: 'andersen100', name: 'Andersen 100' }]
      : (m?.series || [{ id: 'V300', name: 'V300' }, { id: 'V400', name: 'V400' }, { id: 'andersen100', name: 'Andersen 100' }]);
    const chip = (id, on, label, fn, tip) => h('button', {
      type: 'button', class: 'ov-box' + (on ? ' on' : ''), id, title: tip || '',
      'aria-label': tip && tip !== label ? `${label}. ${tip}` : label,
      onclick: fn,
    }, label);
    const go = (fn) => { fn(); snap(); draw(); syncControls(); };
    const types = drawingOn()
      ? (S.specs.series[specSeriesId(S.series)].styles || []).map((id) => ({ id }))
      : (m ? typesFor(S.series) : []);
    const specColors = drawingOn() ? (S.specs.series[specSeriesId(S.series)].colors) : null;
    const colors = specColors
      ? specColors.map((id) => ({ id, name: S.specs.colors[id]?.customer || id, swatch: colorHexSafe(id) }))
      : (m ? colorsFor(S.series, S.type, '') : []);
    const frameBtn = (id, label) => {
      const offered = !S.specs || frameOffered(S.specs, S.series, id) || !drawingOn();
      const domId = { block: 'pick-frame-block', zbar: 'ov-zbar', stucco: 'pick-frame-stucco', nailfin: 'pick-frame-nailfin' }[id];
      return h('button', {
        type: 'button',
        class: 'ov-box' + (S.frame === id ? ' on' : '') + (offered ? '' : ' off'),
        id: domId,
        disabled: offered ? undefined : true,
        onclick: () => {
          if (!offered) { toast('That frame is not made for this series'); return; }
          go(() => { S.frame = id; S.zbar = id === 'zbar'; S.lineId = ''; });
        },
      }, label);
    };
    const row = assetRow();
    const sizeNote = drawingOn() ? layoutWindow(S.specs, S) : null;
    return [
      h('b', {}, 'Or pick it yourself'),
      h('div', { class: 'ov-boxes', id: 'ov-series' }, series.map((s) => chip('pick-series-' + s.id, S.series === s.id, s.name, () => go(() => { S.series = s.id; S.lineId = ''; })))),
      h('div', { class: 'ov-boxes', id: 'ov-types' }, types.map((t) => chip('pick-type-' + t.id, S.type === t.id, typeName(t.id, 'code'), () => go(() => { S.type = t.id; S.lineId = ''; }), typeName(t.id)))),
      h('div', { class: 'ov-boxes', id: 'ov-frames' }, [
        frameBtn('block', 'Block'),
        frameBtn('zbar', 'Z-bar'),
        frameBtn('stucco', 'Stucco fin'),
        frameBtn('nailfin', 'Nail fin'),
      ]),
      h('div', { class: 'swatches', id: 'ov-colors' }, colors.map((c) => h('button', {
        type: 'button', class: 'swatch' + (S.color === c.id ? ' on' : ''), id: 'pick-color-' + c.id,
        onclick: () => go(() => { S.color = c.id; S.lineId = ''; }),
      }, h('i', { style: `background:${c.swatch || '#ccc'}` }), h('span', {}, c.name)))),
      h('div', { class: 'ov-boxes', id: 'ov-grids' }, [
        chip('ov-grid-none', !S.grids, 'No grids', () => go(() => { S.grids = ''; })),
        chip('ov-grid-colonial', S.grids === 'colonial', 'Colonial', () => go(() => { S.grids = 'colonial'; })),
        chip('ov-grid-prairie', S.grids === 'prairie', 'Prairie', () => go(() => { S.grids = 'prairie'; })),
      ]),
      h('label', { class: 'check' }, h('input', {
        type: 'checkbox', id: 'ov-hide-old', checked: S.hideOld ? true : undefined,
        onchange: (e) => { S.hideOld = e.target.checked; draw(); },
      }), h('span', {}, 'Darken the glass')),
      h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Opacity'), h('input', {
        type: 'range', id: 'ov-op', min: '0.15', max: '1', step: '0.01', value: String(S.opacity),
        oninput: (e) => { S.opacity = parseFloat(e.target.value); draw(); },
      })),
      sizeNote ? h('p', { class: 'fine' }, `Frame ${trimNum(S.w)} × ${trimNum(S.h)} in. Glass inset ${trimNum(sizeNote.sight)} in.` + (sizeNote.lip ? ` ${S.frame === 'zbar' ? 'Z-bar' : 'Stucco fin'} adds ${trimNum(sizeNote.lip)} in over the wall.` : '')) : null,
      drawingOn() ? h('p', { class: 'fine', id: 'ov-note' }, masterRec()
        ? (masterRec().candidate ? 'Color is a recolor of a showroom photo. Drag the window on the Size step.' : 'Scaled from a showroom photo. Drag the window on the Size step.')
        : 'This style still uses the older drawing.') : (row?.approximate ? h('p', { class: 'ov-note', id: 'ov-note' }, row.note) : h('p', { class: 'fine', id: 'ov-note' }, 'This series still uses the photo library.')),
    ];
  }

  async function saveToEstimate() {
    if (!S.photo) return toast('Choose a photo first');
    const row = drawingOn() ? { approximate: false, note: '' } : assetRow();
    if (!drawingOn() && !row) return toast('That window photo is not loaded yet');
    if (!drawingOn()) {
      const im = windowImage();
      if (!im?.complete) return toast('The window photo is still loading');
    } else if (!ensureDrawn()) return toast('The drawing is still loading');
    const sc = Math.min(1, SAVE_MAX / Math.max(S.photo.width, S.photo.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(S.photo.width * sc));
    c.height = Math.max(1, Math.round(S.photo.height * sc));
    const g = c.getContext('2d');
    g.scale(sc, sc);
    const was = S.original;
    const cmp = S.compare;
    S.original = false;
    S.compare = 1;
    draw(g, true);
    S.original = was;
    S.compare = cmp;
    const image = c.toDataURL('image/jpeg', 0.85);
    const e = estimates.current();
    e.overlays = e.overlays || [];
    e.overlays.push({
      id: uid(),
      at: Date.now(),
      caption: captionFor(row),
      image,
      series: S.series,
      type: S.type,
      color: S.color,
      colorName: drawingOn() ? (S.specs.colors[S.color]?.customer || S.color) : (S.manifest?.colors?.find((c) => c.id === S.color)?.name || S.color),
      frame: S.frame || '',
      zbar: S.frame === 'zbar',
      approximate: !drawingOn() && !!row?.approximate,
      note: drawingOn() ? '' : (row?.note || ''),
      w: S.w,
      h: S.h,
      grids: S.grids || '',
    });
    estimates.save(e);
    toast('Saved to the current estimate');
  }

  layout();
  Promise.all([loadManifest().catch(() => null), loadSpecs().catch(() => null), loadMasters().catch(() => null), loadDesert().catch(() => null)]).then(([manifest, specs, masters]) => {
    if (manifest) S.manifest = manifest;
    if (specs) S.specs = specs;
    if (masters) S.masters = masters;
    if (!manifest && !specs) {
      mount(controls, [h('h3', {}, 'Window'), h('p', { class: 'warn' }, 'Window drawings could not be loaded. Connect once so they can be saved on this device.')]);
      return;
    }
    syncControls();
    draw();
  });
}

function trimNum(n) {
  const v = Math.round(Number(n) * 1000) / 1000;
  return String(v);
}
function colorHexSafe(id) {
  try {
    const map = S.specs?.colors?.[id]?.bySeries?.[specSeriesId(S.series)];
    return map?.hex || '#ccc';
  } catch { return '#ccc'; }
}
