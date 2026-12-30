import { readFileSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderWindowRaster, analyzeProduct, visibleFace, layoutWindow, homography, mapPoint, usesDrawing, frameQuad, coverOldFrame, oldFrameVisible, estimateGlassQuads } from '../js/overlay-render.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
let failed = 0;
const fail = (msg) => { failed++; console.error('FAIL', msg); };
const ok = (msg) => console.log('OK  ', msg);

const manifest = JSON.parse(read('data/overlay/manifest.json'));
if (!Array.isArray(manifest.assets) || manifest.assets.length !== 75) fail('manifest should list 75 overlays, got ' + (manifest.assets || []).length);
else ok('75 overlay assets');

const colors = ['white', 'adobe', 'black', 'bronze'];
const types = ['hslider', 'vslider', 'picture'];
let bytes = 0;
for (const series of ['V250', 'V300', 'V400']) {
  for (const type of types) {
    for (const color of colors) {
      for (const zbar of [false, true]) {
        const name = `${series}_${type}_${color}${zbar ? '_zbar' : ''}.webp`;
        const row = manifest.assets.find((a) => a.file === `data/overlay/${name}`);
        if (!row) { fail('missing manifest row ' + name); continue; }
        if (row.series !== series || row.type !== type || row.color !== color || row.zbar !== zbar) fail('row fields ' + name);
        const file = join(root, row.file);
        const head = readFileSync(file).subarray(0, 12);
        if (head.toString('ascii', 0, 4) !== 'RIFF' || head.toString('ascii', 8, 12) !== 'WEBP') fail(name + ' is not webp');
        bytes += statSync(file).size;
        const picture = type === 'picture';
        const hung = series === 'V400' && type === 'vslider';
        if (picture && !row.note.includes('meeting rail removed')) fail(name + ' should say the picture rail was removed');
        if (hung && !row.note.includes('turned horizontal')) fail(name + ' should say the V400 single hung is built from the slider');
        if (zbar && !row.note.includes('Z-bar')) fail(name + ' should say Z-bar is approximate');
        if ((picture || hung || zbar) && !row.approximate) fail(name + ' should be approximate');
        if (!picture && !hung && !zbar && row.approximate) fail(name + ' is a real exterior photo');
      }
    }
  }
}
const installed = [
  ['andersen100_picture_black.webp', 'andersen100', 'picture', '', 'black'],
  ['V300_hslider_black_block.webp', 'V300', 'hslider', 'block', 'black'],
  ['andersen100_hslider_black_nailfin.webp', 'andersen100', 'hslider', 'nailfin', 'black'],
];
const banned = [
  'andersen100_picture_white.webp',
  'andersen100_picture_sandtone.webp',
  'andersen100_picture_terratone.webp',
  'andersen100_picture_dkbronze.webp',
  'V300_hslider_white_block.webp',
  'V300_hslider_adobe_block.webp',
  'V300_hslider_bronze_block.webp',
  'V300_vslider_black_block.webp',
  'V300_vslider_white_block.webp',
  'andersen100_hslider_white_nailfin.webp',
  'andersen100_hslider_sandtone_nailfin.webp',
];
for (const [name, series, type, frame, color] of installed) {
  const row = manifest.assets.find((a) => a.file === `data/overlay/${name}`);
  if (!row) { fail('missing installed overlay ' + name); continue; }
  if (row.approximate) fail(name + ' should be a real photo');
  if (row.note) fail(name + ' should not carry a recolor note');
  if (row.zbar) fail(name + ' should not be a z-bar');
  if (row.series !== series || row.type !== type || (row.frame || '') !== frame || row.color !== color) fail(name + ' fields');
  const file = join(root, row.file);
  const head = readFileSync(file).subarray(0, 12);
  if (head.toString('ascii', 0, 4) !== 'RIFF' || head.toString('ascii', 8, 12) !== 'WEBP') fail(name + ' is not webp');
  bytes += statSync(file).size;
}
const listed = manifest.assets.map((a) => a.file).join(' ');
for (const token of banned) {
  if (listed.includes(token)) fail('recolor or single-hung block overlay still listed: ' + token);
}
if (manifest.colors.some((c) => ['sandtone', 'terratone', 'dkbronze'].includes(c.id))) fail('overlay color list should not add recolor-only colors');
else ok('only real installed photos were added');
const seriesIds = manifest.series.map((s) => s.id);
if (!seriesIds.includes('andersen100')) fail('Andersen 100 should be an overlay series');
else ok('Andersen 100 is in the overlay series list');
if ((manifest.frames || []).map((f) => f.id).join(',') !== ',block,nailfin') fail('frame list should be product photo, block, nail fin');
else ok('frame list');

if (bytes > 6 * 1024 * 1024) fail('overlay webps are ' + bytes + ' bytes');
else ok('overlay webps ' + (bytes / 1024).toFixed(0) + 'KB');

const colorNames = Object.fromEntries(manifest.colors.map((c) => [c.id, c.name]));
if (colorNames.white !== 'White / White' || colorNames.adobe !== 'Adobe' || colorNames.black !== 'Black / Black' || colorNames.bronze !== 'Bronze') {
  fail('overlay colors should use the app color names');
} else ok('color names match the app');

const page = read('js/pages/overlay.js');
for (const needle of ['ov-zbar', 'ov-op', 'ov-save', 'estimates.save', 'e.overlays', 'warp(', 'Show original photo', 'data/overlay/manifest.json', 'pick-frame-block', 'pick-frame-nailfin', 'S.frame']) {
  if (!page.includes(needle)) fail('overlay.js missing ' + needle);
}
if (!page.includes("match(a, '')")) fail('overlay lookup should fall back to the product photo');
else ok('overlay lookup matches frame and falls back');
ok('overlay page warps, sets opacity, and saves onto the estimate');

const pdf = read('js/pdf.js');
if (!pdf.includes('e.overlays') || !pdf.includes('Window overlay') || !pdf.includes("addImage(shot.image, 'JPEG'")) fail('estimate PDF should embed overlay photos');
else ok('pdf embeds overlays');

const estimate = read('js/pages/estimate.js');
if (!estimate.includes('id: \'sh-overlays\'') || !estimate.includes('id: \'overlay-card\'')) fail('estimate screen and print sheet should show overlays');
else ok('estimate shows overlays');

const sw = read('sw.js');
if (!sw.includes('data/overlay/manifest.json') || !sw.includes('manifest?.assets')) fail('service worker should cache overlay files from the manifest');
else ok('service worker caches the manifest list');

const specs = JSON.parse(read('data/overlay-specs.json'));
const drawSeries = [
  ['V300', ['white', 'black', 'adobe']],
  ['V400', ['white', 'black', 'adobe']],
  ['A100', ['white', 'black', 'sandtone']],
];
const drawTypes = ['hslider', 'vslider', 'picture'];
const drawFrames = ['block', 'zbar', 'stucco', 'nailfin'];
let drawn = 0;
for (const [series, colors] of drawSeries) {
  for (const type of drawTypes) {
    for (const color of colors) {
      if (!usesDrawing(specs, series === 'A100' ? 'andersen100' : series, type, color)) fail('drawing should cover ' + series + ' ' + type + ' ' + color);
      for (const frame of drawFrames) {
        if (series === 'A100' && frame === 'zbar') continue;
        let raster;
        try {
          raster = renderWindowRaster(specs, { series, type, color, frame, widthIn: 36, heightIn: 60, grids: 'colonial', ppi: 8 }, null, {});
        } catch (err) {
          fail('render threw ' + series + ' ' + type + ' ' + color + ' ' + frame + ' ' + err.message);
          continue;
        }
        if (!raster.data || raster.data.length !== raster.pxW * raster.pxH * 4) fail('bad raster ' + series + ' ' + type + ' ' + color + ' ' + frame);
        drawn++;
      }
    }
  }
}
if (drawn < 18) fail('expected at least the 18 series x style x color drawings, got ' + drawn);
else ok('rendered ' + drawn + ' series x style x color x frame drawings');

const block = layoutWindow(specs, { series: 'V300', type: 'hslider', frame: 'block', widthIn: 36, heightIn: 48 });
const zbar = layoutWindow(specs, { series: 'V300', type: 'hslider', frame: 'zbar', widthIn: 36, heightIn: 48 });
const stucco = layoutWindow(specs, { series: 'V300', type: 'hslider', frame: 'stucco', widthIn: 36, heightIn: 48 });
if (!(zbar.lip > block.lip && zbar.outerW > block.outerW)) fail('V300 Z-bar should lap outside the block frame');
else ok('V300 Z-bar lip ' + zbar.lip + ' in');
if (!(stucco.lip > 0 && stucco.outerW > block.outerW && stucco.outerW !== zbar.outerW)) fail('V300 stucco fin should differ from block and Z-bar');
else ok('V300 stucco fin lip ' + stucco.lip + ' in');
const aBlock = layoutWindow(specs, { series: 'A100', type: 'picture', frame: 'block', widthIn: 48, heightIn: 36 });
const aFin = layoutWindow(specs, { series: 'A100', type: 'picture', frame: 'stucco', widthIn: 48, heightIn: 36 });
if (!(aFin.lip > 0 && aFin.outerW > aBlock.outerW)) fail('Andersen flush fin should lap outside the insert frame');
else ok('Andersen flush fin lip ' + aFin.lip + ' in, sightline ' + aFin.sight + ' in');
if (!page.includes('ov-width') || !page.includes('ov-height') || !page.includes('ov-scale') || !page.includes('ov-advanced')) fail('overlay page missing size, scale, or advanced placement');
else if (!page.includes('ov-compare') || !page.includes('pick-frame-stucco') || !page.includes('ov-hide-old')) fail('overlay page missing compare, stucco fin, or glass darken');
else ok('size-then-drag placement, before/after, and stucco fin are on the page');
if (/replaceChildren\(\s*[^)]*\bnull\b/.test(page)) fail('null is still passed into replaceChildren');
else ok('replaceChildren is not handed a null child');

const H = homography([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 8 }, { x: 0, y: 8 }], [{ x: 1, y: 2 }, { x: 30, y: 0 }, { x: 28, y: 22 }, { x: 2, y: 20 }]);
const back = mapPoint(H, 10, 8);
if (!H || Math.hypot(back.x - 28, back.y - 22) > 0.05) fail('homography should map the fourth corner');
else ok('4-corner homography');

for (const needle of ['data/overlay-specs.json', 'js/overlay-render.js']) {
  if (!sw.includes(needle)) fail('service worker should precache ' + needle);
}
if (!sw.includes('nwd-sales-v103-five-year-warranty')) fail('cache should be v93');
else ok('cache nwd-sales-v103-five-year-warranty');
const face = visibleFace(specs, 'V300');
const face4 = visibleFace(specs, 'V400');
if (Math.abs(face.block - 2.5625) > 0.001) fail('V300 block face should be 2-9/16, got ' + face.block);
else ok('V300 block visible face ' + face.block + ' in (depth ' + face.depth + ' in)');
if (Math.abs(face.zbarTotal - 4.0625) > 0.001) fail('V300 Z-bar total visible should be 4-1/16, got ' + face.zbarTotal);
else ok('V300 Z-bar visible ' + face.zbarLip + ' lip + ' + face.block + ' face = ' + face.zbarTotal);
if (Math.abs(face4.block - 2.875) > 0.001 || Math.abs(face4.zbarTotal - 5) > 0.001) fail('V400 faces ' + face4.block + ' / ' + face4.zbarTotal);
else ok('V400 block face ' + face4.block + ' in, Z-bar total ' + face4.zbarTotal + ' in');

const masters = JSON.parse(read('data/overlay/masters/manifest.json'));
const photos = masters.masters.filter((m) => m.origin === 'photo');
const need = ['A100_casement_black', 'A100_picture_black', 'A100_vslider_sandtone', 'A100_hslider_black', 'A250_vslider_bronze-anodized', 'V250_hslider_black', 'V300_casement_black', 'V400_hslider_adobe'];
for (const id of need) {
  const row = photos.find((m) => m.id === id);
  if (!row) { fail('showroom master missing ' + id); continue; }
  const file = join(root, row.file);
  const head = readFileSync(file).subarray(0, 12);
  if (head.toString('ascii', 0, 4) !== 'RIFF' || head.toString('ascii', 8, 12) !== 'WEBP') fail(id + ' is not webp');
}
if (photos.length >= 8) ok('showroom photos ' + photos.map((m) => m.id).join(', '));
else fail('expected 8 showroom photos');
if (!usesDrawing(specs, 'V300', 'casement', 'black')) fail('V300 casement should draw');
else ok('V300 casement is a drawing style');
if (!usesDrawing(specs, 'A250', 'vslider', 'bronze-anodized')) fail('A250 single hung should draw');
else ok('A250 single hung is a drawing style');
if (!usesDrawing(specs, 'andersen100', 'casement', 'black')) fail('Andersen casement should draw');
else ok('Andersen 100 casement is a drawing style');
const v250 = layoutWindow(specs, { series: 'V250', type: 'hslider', frame: 'block', widthIn: 48, heightIn: 36 });
if (Math.abs(v250.sight - 1.25) > 0.001) fail('V250 sightline should be 1-1/4, got ' + v250.sight);
else ok('V250 sightline 1-1/4 in');
const v250z = layoutWindow(specs, { series: 'V250', type: 'hslider', frame: 'zbar', widthIn: 48, heightIn: 36 });
if (!(v250z.lip > v250.lip)) fail('V250 Z-bar should lap the wall');
else ok('V250 Z-bar lip ' + v250z.lip + ' in');
const w = 48;
const h = 72;
const data = new Uint8ClampedArray(w * h * 4);
for (let y = 0; y < h; y++) {
  for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const frame = x < 8 || y < 8 || x >= w - 8 || y >= h - 8;
    data[i] = frame ? 20 : 0;
    data[i + 1] = frame ? 20 : 0;
    data[i + 2] = frame ? 20 : 0;
    data[i + 3] = frame ? 255 : 0;
  }
}
const guide = { framePx: { left: 8, right: 8, top: 8, bottom: 8 }, meetingStileXPx: [], meetingRailYPx: [], bandIn: 2.5625, includesFin: false, frameMedian: [20, 20, 20] };
const sliced = renderWindowRaster(specs, { series: 'V300', type: 'picture', color: 'black', frame: 'block', widthIn: 36, heightIn: 48, ppi: 6 }, {
  width: w, height: h, data, guide,
}, {});
const fx = Math.round((sliced.pad + 0.2) * sliced.ppi);
const fy = Math.round((sliced.pad + 0.2) * sliced.ppi);
const fi = (fy * sliced.pxW + fx) * 4;
if (sliced.data[fi + 3] < 200) fail('9-slice frame pixel should be opaque');
else ok('9-slice keeps the master frame');
const nativePpi = 8 / 2.5625;
const native = renderWindowRaster(specs, {
  series: 'V300', type: 'picture', color: 'black', frame: 'block',
  widthIn: 48 / nativePpi, heightIn: 72 / nativePpi, ppi: nativePpi,
}, { width: w, height: h, data, guide }, {});
const nox = Math.round((native.pad) * native.ppi);
const noy = Math.round((native.pad) * native.ppi);
const frameAt = (x, y) => native.data[(y * native.pxW + x) * 4 + 3] > 200;
const leftOk = frameAt(nox + 4, noy + 36) && !frameAt(nox + 12, noy + 36);
const topOk = frameAt(nox + 24, noy + 4) && !frameAt(nox + 24, noy + 12);
if (!leftOk || !topOk) fail('at the master size the frame should stay 8px, left ' + leftOk + ' top ' + topOk);
else ok('master-size frame thickness matches within 2px');

function decodeWebp(file) {
  const py = [
    'from PIL import Image',
    'import sys',
    'im=Image.open(sys.argv[1]).convert("RGBA")',
    'w,h=im.size',
    'sys.stdout.buffer.write(w.to_bytes(4,"little")+h.to_bytes(4,"little")+im.tobytes())',
  ].join('\n');
  const out = spawnSync('python3', ['-c', py, file], { maxBuffer: 64 * 1024 * 1024 });
  if (out.status !== 0) return null;
  const buf = out.stdout;
  const width = buf.readUInt32LE(0);
  const height = buf.readUInt32LE(4);
  return { width, height, data: new Uint8ClampedArray(buf.buffer, buf.byteOffset + 8, width * height * 4) };
}
function opaqueRun(data, w, h, x, y, dx, dy) {
  let n = 0;
  while (x >= 0 && y >= 0 && x < w && y < h && n < 500) {
    if (data[(y * w + x) * 4 + 3] < 200) break;
    n++;
    x += dx;
    y += dy;
  }
  return n;
}
function guideOf(row) {
  if (row.framePx && Number(row.pixelsPerInch) > 0 && row.widthPx > 20) return row;
  const base = masters.masters.find((m) => m.id === row.recoloredFrom);
  if (!base || !(base.framePx && Number(base.pixelsPerInch) > 0)) return null;
  return { ...base, ...row, framePx: row.framePx || base.framePx, pixelsPerInch: base.pixelsPerInch, widthPx: base.widthPx, heightPx: base.heightPx, bandIn: row.bandIn || base.bandIn, includesFin: base.includesFin, meetingStileXPx: base.meetingStileXPx, meetingRailYPx: base.meetingRailYPx };
}
let memberFails = 0;
for (const row of masters.masters) {
  const guide = guideOf(row);
  if (!guide || guide.framePx.top < 4 || guide.framePx.bottom < 4) continue;
  const src = decodeWebp(join(root, guide.file || row.file));
  if (!src) { fail('could not read ' + row.id); memberFails++; continue; }
  const ppi = guide.pixelsPerInch;
  const made = renderWindowRaster(specs, {
    series: guide.series, type: guide.style, color: guide.color, frame: 'block',
    widthIn: guide.widthPx / ppi, heightIn: guide.heightPx / ppi, ppi,
  }, { width: src.width, height: src.height, data: src.data, guide }, {});
  if (!made.members) { fail(row.id + ' did not report member thickness'); memberFails++; continue; }
  const ox = Math.round(made.pad * made.ppi);
  const oy = Math.round(made.pad * made.ppi);
  const fw = Math.round((guide.widthPx / ppi) * made.ppi);
  const fh = Math.round((guide.heightPx / ppi) * made.ppi);
  const xIn = Math.min(made.pxW - 2, ox + Math.round(fw * 0.28));
  const yIn = Math.min(made.pxH - 2, oy + Math.round(fh * 0.32));
  const top = opaqueRun(made.data, made.pxW, made.pxH, xIn, oy, 0, 1);
  const bottom = opaqueRun(made.data, made.pxW, made.pxH, xIn, oy + fh - 1, 0, -1);
  const left = opaqueRun(made.data, made.pxW, made.pxH, ox, yIn, 1, 0);
  const right = opaqueRun(made.data, made.pxW, made.pxH, ox + fw - 1, yIn, -1, 0);
  const expect = made.members;
  const thin = (got, want) => got + 1 < want * 0.9;
  const short = [];
  if (thin(top, expect.top)) short.push('head ' + top + '/' + expect.top);
  if (thin(bottom, expect.bottom)) short.push('sill ' + bottom + '/' + expect.bottom);
  if (thin(left, expect.left)) short.push('left ' + left + '/' + expect.left);
  if (thin(right, expect.right)) short.push('right ' + right + '/' + expect.right);
  const avg = (data, w, x, y, n, dx, dy) => {
    let r = 0, g = 0, b = 0, k = 0;
    for (let i = 0; i < n; i++) {
      const xx = x + dx * i;
      const yy = y + dy * i;
      if (xx < 0 || yy < 0) continue;
      const o = (yy * w + xx) * 4;
      if (data[o + 3] < 200) break;
      r += data[o]; g += data[o + 1]; b += data[o + 2]; k++;
    }
    return k ? [r / k, g / k, b / k] : null;
  };
  const sx = Math.min(src.width - 1, Math.max(0, Math.floor(src.width * 0.28)));
  const srcHead = avg(src.data, src.width, sx, 0, guide.framePx.top, 0, 1);
  const outHead = avg(made.data, made.pxW, xIn, oy, top, 0, 1);
  let tinted = false;
  if (srcHead && outHead) {
    for (let c = 0; c < 3; c++) if (Math.abs(srcHead[c] - outHead[c]) > 36) tinted = true;
  }
  const srcTop = opaqueRun(src.data, src.width, src.height, sx, 0, 0, 1);
  const srcLeft = opaqueRun(src.data, src.width, src.height, 0, Math.floor(src.height * 0.4), 1, 0);
  if (srcTop > 4 && srcLeft > 4 && left > 4) {
    const srcRatio = srcTop / srcLeft;
    const outRatio = top / left;
    if (Math.abs(outRatio - srcRatio) / srcRatio > 0.15) short.push('head/jamb ' + outRatio.toFixed(2) + ' vs source ' + srcRatio.toFixed(2));
  }
  const luma = (rgb) => rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
  const edge = avg(made.data, made.pxW, xIn, oy, Math.min(2, top), 0, 1);
  if (edge && outHead && luma(edge) < luma(outHead) * 0.6) short.push('dark top line');
  if (short.length || tinted) {
    fail(row.id + ' frame ' + (short.join(', ') || 'color') + (tinted ? ' tinted' : ''));
    memberFails++;
  }
}
if (!memberFails) ok('every master head, sill and jamb keeps at least 90% of its scaled thickness and the head color');
const gx = Math.round((sliced.pad + 18) * sliced.ppi);
const gy = Math.round((sliced.pad + 24) * sliced.ppi);
const gi = (gy * sliced.pxW + gx) * 4;
if (sliced.data[gi + 3] > 8) fail('glass should stay transparent by default, alpha ' + sliced.data[gi + 3]);
else ok('glass is transparent by default');
const hidden = renderWindowRaster(specs, { series: 'V300', type: 'picture', color: 'black', frame: 'block', widthIn: 36, heightIn: 48, ppi: 6, hideOld: true }, {
  width: w, height: h, data, guide,
}, {});
const hi = (gy * hidden.pxW + gx) * 4;
const dark = hidden.data[hi + 3];
if (dark < 25 || dark > 45) fail('glass darken should be about 13%, alpha ' + dark);
else if (hidden.data[hi] > 2 || hidden.data[hi + 1] > 2 || hidden.data[hi + 2] > 2) fail('glass darken should be a flat black, not a tint');
else ok('optional glass darken is a flat 13%');
const gridded = renderWindowRaster(specs, { series: 'V400', type: 'hslider', color: 'adobe', frame: 'block', widthIn: 60, heightIn: 36, ppi: 8, grids: 'colonial' }, {
  width: w, height: h, data, guide: { ...guide, frameMedian: [189, 172, 154], meetingStileXPx: [[20, 28]] },
}, {});
const gPpi = gridded.ppi;
const gOx = Math.round((gridded.pad + gridded.layout.lip) * gPpi);
const gOy = gOx;
const gBand = Math.round(gridded.layout.sight * gPpi);
const gMeet = Math.round(gridded.layout.meet * gPpi);
const gFw = Math.round(gridded.layout.widthIn * gPpi);
const gFh = Math.round(gridded.layout.heightIn * gPpi);
const stileX = gOx + Math.round((gFw - gMeet) / 2);
const paneX = gOx + gBand;
const paneY = gOy + gBand;
const paneW = stileX - paneX;
const paneH = gFh - 2 * gBand;
const barX = paneX + Math.round(paneW / 2);
const barY = paneY + Math.round(paneH / 2);
const openX = paneX + Math.round(paneW * 0.2);
const openY = paneY + Math.round(paneH * 0.2);
const giBar = (barY * gridded.pxW + barX) * 4;
const giOpen = (openY * gridded.pxW + openX) * 4;
if (gridded.data[giBar + 3] < 200) fail('colonial bar should cross the middle of each sash');
else if (gridded.data[giOpen + 3] > 8) fail('colonial should be one cross, not a mesh');
else ok('colonial grid is one cross per sash');
const zDrawn = renderWindowRaster(specs, { series: 'V250', type: 'hslider', color: 'black', frame: 'zbar', widthIn: 48, heightIn: 36, ppi: 8 }, {
  width: w, height: h, data, guide: { ...guide, frameMedian: [20, 20, 20] },
}, {});
const sDrawn = renderWindowRaster(specs, { series: 'V250', type: 'hslider', color: 'black', frame: 'stucco', widthIn: 48, heightIn: 36, ppi: 8 }, {
  width: w, height: h, data, guide: { ...guide, frameMedian: [20, 20, 20] },
}, {});
function lipPixel(drawn, lipIn) {
  const ox = Math.round((drawn.pad + lipIn) * drawn.ppi);
  const oy = Math.round((drawn.pad + drawn.layout.heightIn / 2) * drawn.ppi);
  const x = ox - 3;
  const i = (oy * drawn.pxW + x) * 4;
  return [drawn.data[i], drawn.data[i + 1], drawn.data[i + 2], drawn.data[i + 3]];
}
const zLip = lipPixel(zDrawn, zDrawn.layout.lip);
const sLip = lipPixel(sDrawn, sDrawn.layout.lip);
if (zDrawn.layout.lip - sDrawn.layout.lip < 0.4) fail('stucco fin should be narrower than the Z-bar');
else if (zLip[3] < 200 || sLip[3] < 200) fail('lip should be an opaque band');
else if (Math.max(zLip[0], zLip[1], zLip[2]) > 40 || Math.abs(zLip[0] - zLip[1]) > 8) fail('Z-bar lip should match the frame, got ' + zLip.join(','));
else ok('Z-bar lip is flat frame color and wider than stucco');
const demo = JSON.parse(read('data/overlay/demo-corners.json'));
const demoPage = read('tools/overlay-real.html');
if (!demoPage.includes('demo-corners.json')) fail('demo should place from the measured corners');
else ok('demo reads the measured corners');
for (const [name, photo] of Object.entries(demo.photos)) {
  const opening = photo.corners.map(([x, y]) => ({ x, y }));
  const drawn = renderWindowRaster(specs, { series: 'V250', type: 'hslider', color: 'black', frame: 'block', widthIn: 60, heightIn: 36, ppi: 4 }, {
    width: w, height: h, data, guide,
  }, {});
  const quad = frameQuad(opening, drawn);
  const worst = Math.max(...quad.map((p, i) => Math.hypot(p.x - opening[i].x, p.y - opening[i].y)));
  if (worst > 2) fail(name + ' projected quad is ' + worst.toFixed(2) + 'px off');
  else ok(name + ' quad within ' + worst.toFixed(2) + 'px');
}

const maskW = 40;
const maskH = 40;
const mask = new Uint8ClampedArray(maskW * maskH * 4);
const ring = [{ x: 4, y: 4 }, { x: 36, y: 4 }, { x: 36, y: 36 }, { x: 4, y: 36 }];
const hole = [{ x: 14, y: 14 }, { x: 26, y: 14 }, { x: 26, y: 26 }, { x: 14, y: 26 }];
const painted = coverOldFrame(mask, maskW, maskH, ring, [hole], [10, 20, 30]);
const left = oldFrameVisible(mask, maskW, maskH, ring, [hole]);
if (left.visible !== 0) fail('old frame inside the opening should be covered, visible ' + left.visible);
else if (mask[(8 * maskW + 8) * 4 + 3] < 200) fail('frame inpaint should be opaque');
else if (mask[(20 * maskW + 20) * 4 + 3] !== 0) fail('true glass should stay clear');
else if (mask[(8 * maskW + 8) * 4] !== 10 || mask[(8 * maskW + 8) * 4 + 1] !== 20) fail('inpaint should be the frame color');
else ok('old frame mask is covered and glass stays clear');

const gw = 100;
const gh = 80;
const glassPhoto = new Uint8ClampedArray(gw * gh * 4);
for (let y = 0; y < gh; y++) {
  for (let x = 0; x < gw; x++) {
    const i = (y * gw + x) * 4;
    const onFrame = x >= 18 && x < 82 && y >= 14 && y < 66;
    const onGlass = x >= 30 && x < 70 && y >= 24 && y < 56;
    const rgb = onGlass ? [30, 40, 36] : onFrame ? [236, 236, 240] : [200, 178, 152];
    glassPhoto[i] = rgb[0]; glassPhoto[i + 1] = rgb[1]; glassPhoto[i + 2] = rgb[2]; glassPhoto[i + 3] = 255;
  }
}
const glassOpen = [{ x: 6, y: 4 }, { x: 94, y: 4 }, { x: 94, y: 76 }, { x: 6, y: 76 }];
const found = estimateGlassQuads(glassPhoto, gw, gh, glassOpen);
const glassPt = found[0] && found[0][0];
if (!found.length || !glassPt) fail('glass estimate should find the pane inside a stucco overlap');
else if (glassPt.x < 24 || glassPt.y < 18) fail('glass estimate stopped on the white frame at ' + glassPt.x.toFixed(1) + ',' + glassPt.y.toFixed(1));
else if (glassPt.x > 40) fail('glass estimate ate the pane, inset to ' + glassPt.x.toFixed(1));
else ok('glass estimate walks past stucco and the old frame');

const sized = renderWindowRaster(specs, { series: 'V300', type: 'hslider', color: 'adobe', frame: 'block', widthIn: 60, heightIn: 36, ppi: 8 }, {
  width: w, height: h, data, guide: { ...guide, frameMedian: [189, 172, 154], meetingStileXPx: [[20, 28]] },
}, {});
const ratio = sized.frameRect.w / sized.frameRect.h;
const want = 60 / 36;
if (Math.abs(ratio - want) / want > 0.005) fail('rendered aspect ' + ratio.toFixed(4) + ' is off from 60/36');
else ok('rendered aspect matches the entered size within 0.5%');

if (failed) {
  console.error(failed + ' failed');
  process.exit(1);
}
console.log('overlay checks passed');
