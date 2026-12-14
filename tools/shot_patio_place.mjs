import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const require = createRequire('/tmp/shots/package.json');
const puppeteer = require('puppeteer-core');
const out = '/opt/cursor/artifacts';
mkdirSync(out, { recursive: true });
mkdirSync('/tmp/desert', { recursive: true });

// Outer frame of the left window on milgard-v400-tuscany-02.jpg, full photo pixels.
const OLD = { x0: 73, y0: 478, x1: 568, y1: 960 };

function bboxAt768(box, width) {
  const s = 768 / width;
  return { x0: box.x0 * s, y0: box.y0 * s, x1: box.x1 * s, y1: box.y1 * s };
}

function overlap768(oldBox, neu, width) {
  const o = bboxAt768(oldBox, width);
  const n = bboxAt768(neu, width);
  return {
    left: o.x0 - n.x0,
    top: o.y0 - n.y0,
    right: n.x1 - o.x1,
    bottom: n.y1 - o.y1,
    old: o,
    neu: n,
  };
}

const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
});
const page = await browser.newPage();
await page.setViewport({ width: 768, height: 1024, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
await page.goto('http://127.0.0.1:8765/tools/overlay-place.html?v=16', { waitUntil: 'networkidle0' });
await page.click('#ov-sample');
await page.waitForFunction(() => Number(document.querySelector('#ov-canvas')?.dataset.fw) > 50, { timeout: 20000 });
await new Promise((r) => setTimeout(r, 400));
await page.click('#ov-step-2');
await new Promise((r) => setTimeout(r, 200));
await page.screenshot({ path: out + '/place-size-real.png' });

async function click(id) {
  await (await page.waitForSelector('#' + id)).click();
  await new Promise((r) => setTimeout(r, 160));
}
async function save(name) {
  const b64 = await page.evaluate(() => document.querySelector('#ov-canvas').toDataURL('image/jpeg', 0.92));
  const buf = Buffer.from(b64.split(',')[1], 'base64');
  writeFileSync(out + '/' + name, buf);
  writeFileSync('/tmp/desert/' + name, buf);
}
async function show(series, type, color, grids, file) {
  await click('ov-step-3');
  await click('pick-series-' + series);
  await click('pick-type-' + type);
  await click('pick-color-' + color);
  await click('pick-frame-block');
  if (grids) await click('ov-grid-colonial');
  else await click('ov-grid-none');
  await new Promise((r) => setTimeout(r, 250));
  await save(file);
  console.log('saved', file);
}

const placed = await page.evaluate(async (old) => {
  const canvas = document.querySelector('#ov-canvas');
  const photo = await new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = reject;
    im.src = '/assets/gallery/milgard-v400-tuscany-02.jpg';
  });
  const ref = document.createElement('canvas');
  ref.width = canvas.width;
  ref.height = canvas.height;
  ref.getContext('2d').drawImage(photo, 0, 0, ref.width, ref.height);
  const a = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
  const b = ref.getContext('2d').getImageData(0, 0, ref.width, ref.height).data;
  let minx = canvas.width, miny = canvas.height, maxx = 0, maxy = 0, n = 0;
  const x0 = Math.max(0, old.x0 - 40), x1 = Math.min(canvas.width - 1, old.x1 + 40);
  const y0 = Math.max(0, old.y0 - 40), y1 = Math.min(canvas.height - 1, old.y1 + 40);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = (y * canvas.width + x) * 4;
      const d = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
      if (d < 40) continue;
      n++;
      if (x < minx) minx = x;
      if (y < miny) miny = y;
      if (x > maxx) maxx = x;
      if (y > maxy) maxy = y;
    }
  }
  return { width: canvas.width, height: canvas.height, n, box: { x0: minx, y0: miny, x1: maxx, y1: maxy }, size: { w: document.querySelector('#ov-width').value, h: document.querySelector('#ov-height').value } };
}, OLD);

await show('V300', 'hslider', 'adobe', false, 'v300-adobe-block-full.jpg');
await show('V400', 'hslider', 'adobe', true, 'v400-adobe-grids-full.jpg');
await show('andersen100', 'casement', 'black', false, 'a100-casement-black-full.jpg');
await show('andersen100', 'vslider', 'sandtone', false, 'a100-sh-sandtone-full.jpg');
const bands = await page.evaluate(async () => {
  const specs = await fetch('/data/overlay-specs.json').then((r) => r.json());
  const man = await fetch('/data/overlay/masters/manifest.json').then((r) => r.json());
  const guide = man.masters.find((m) => m.id === 'A100_vslider_sandtone');
  const im = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = reject;
    el.src = '/' + guide.file;
  });
  const c = document.createElement('canvas');
  c.width = im.naturalWidth;
  c.height = im.naturalHeight;
  const g = c.getContext('2d');
  g.drawImage(im, 0, 0);
  const src = g.getImageData(0, 0, c.width, c.height);
  const ppi = guide.pixelsPerInch;
  const made = window.renderWindowRaster(specs, {
    series: 'A100', type: 'vslider', color: 'sandtone', frame: 'block',
    widthIn: guide.widthPx / ppi, heightIn: guide.heightPx / ppi, ppi,
  }, { width: src.width, height: src.height, data: src.data, guide }, {});
  const ox = Math.round(made.pad * made.ppi);
  const oy = Math.round(made.pad * made.ppi);
  const alpha = (x, y) => made.data[(y * made.pxW + x) * 4 + 3];
  const left = guide.framePx.left;
  const top = guide.framePx.top;
  return {
    leftIn: alpha(ox + Math.round(left / 2), oy + 400),
    leftOut: alpha(ox + left + 3, oy + 400),
    topIn: alpha(ox + 200, oy + Math.round(top / 2)),
    topOut: alpha(ox + 200, oy + top + 3),
    left, top,
  };
});
await browser.close();
const bandBad = bands.leftIn < 200 || bands.leftOut > 16 || bands.topIn < 200 || bands.topOut > 16;
if (bandBad) {
  console.error('MASTER FRAME WIDTH FAILED', JSON.stringify(bands));
  process.exit(1);
}
console.log('sandtone master-size frame matches within 2px', JSON.stringify(bands));

const fit = overlap768(OLD, placed.box, placed.width);
console.log(JSON.stringify({ size: placed.size, old: OLD, neu: placed.box, at768: fit, pixels: placed.n }, null, 2));
const sides = ['left', 'top', 'right', 'bottom'];
const bad = sides.filter((k) => fit[k] < 0 || fit[k] > 12);
if (bad.length) {
  console.error('FRAME BBOX FAILED', bad.map((k) => k + '=' + fit[k].toFixed(1)).join(' '));
  process.exit(1);
}
console.log('frame contains the old frame, overlap', sides.map((k) => k + ' ' + fit[k].toFixed(1) + 'px').join(', '));
const crop = spawnSync('python3', ['-c', `
from PIL import Image
def crop(src, dest):
    im = Image.open(src).convert('RGB')
    px = im.load()
    top = None
    for y in range(420, 560):
        r, g, b = px[260, y]
        if b > r + 12 and b > 70:
            top = y
            break
    if top is None:
        top = 490
    box = (30, max(0, top - 80), min(im.width, 640), min(im.height, top + 70))
    c = im.crop(box).resize(((box[2] - box[0]) * 2, (box[3] - box[1]) * 2), Image.Resampling.LANCZOS)
    c.save(dest, quality=92)
    print(dest, box, c.size)
crop('/tmp/desert/v400-adobe-grids-full.jpg', '${out}/v400-head-2x.jpg')
crop('/tmp/desert/v300-adobe-block-full.jpg', '${out}/v300-head-2x.jpg')
crop('/tmp/desert/a100-sh-sandtone-full.jpg', '${out}/a100-sh-head-2x.jpg')
crop('/tmp/desert/a100-casement-black-full.jpg', '${out}/a100-case-head-2x.jpg')
`], { encoding: 'utf8' });
if (crop.status !== 0) {
  console.error(crop.stderr || crop.stdout);
  process.exit(1);
}
process.stdout.write(crop.stdout || '');
