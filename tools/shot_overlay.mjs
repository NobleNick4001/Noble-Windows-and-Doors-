import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';

const require = createRequire('/tmp/shots/package.json');
const puppeteer = require('puppeteer-core');
const out = '/opt/cursor/artifacts';
mkdirSync(out, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--hide-scrollbars'],
});
const page = await browser.newPage();
page.setDefaultTimeout(60000);
const errors = [];
page.on('pageerror', (err) => errors.push(String(err)));
page.on('console', (msg) => { if (msg.type() === 'error' && !/favicon|Failed to load resource/.test(msg.text())) errors.push(msg.text()); });
page.on('requestfailed', (req) => errors.push('failed ' + req.url()));
page.on('response', (res) => { if (res.status() >= 400 && !res.url().endsWith('favicon.ico')) errors.push(res.status() + ' ' + res.url()); });

async function shot(sel, file, pad = 8) {
  const el = await page.$(sel);
  if (!el) throw new Error('missing ' + sel);
  await el.screenshot({ path: out + '/' + file });
  console.log('saved', file);
}

await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
await page.goto('http://127.0.0.1:8765/tools/overlay-real.html', { waitUntil: 'networkidle0' });
await page.waitForFunction(() => window.__overlayReady === true && Array.isArray(window.__review), { timeout: 120000 });
const review = await page.evaluate(() => window.__review);
console.log(JSON.stringify(review, null, 2));
const bad = review.filter((row) => row.corner > 2 || row.visible > 0);
if (bad.length) {
  console.error('REVIEW FAILED', JSON.stringify(bad));
  process.exit(1);
}
await shot('#hero-v250-zbar', 'overlay-v250-xo-black-zbar.png');
await shot('#hero-v400-adobe', 'overlay-v400-xo-adobe-grids.png');
await shot('#hero-a100-sand', 'overlay-a100-sh-sandtone.png');
await shot('#hero-a100-case', 'overlay-a100-casement-black.png');
await shot('#hero-v300-xo', 'overlay-v300-xo-white-zbar.png');
await shot('#hero-iwc-pw', 'overlay-iwc-8200-pw.png');
await shot('#compare', 'overlay-vs-product.png');
await shot('#frames', 'overlay-block-zbar-stucco.png');
await shot('#corners-hero-v250-zbar', 'overlay-corners-v250.png');
await shot('#corners-hero-v400-adobe', 'overlay-corners-v400.png');
await shot('#corners-hero-a100-sand', 'overlay-corners-a100-sand.png');
await shot('#corners-hero-a100-case', 'overlay-corners-a100-case.png');
await shot('#corners-hero-v300-xo', 'overlay-corners-v300-xo.png');
await shot('#corners-hero-iwc-pw', 'overlay-corners-iwc-pw.png');
await shot('#print-sheet', 'overlay-print.png');

await page.click('#ov-sample');
await page.waitForFunction(() => {
  const c = document.querySelector('#ov-canvas');
  return c && c.width > 100 && getComputedStyle(c).display !== 'none';
});
await page.click('#ov-step-2');
const canvas = await page.$('#ov-canvas');
const box = await canvas.boundingBox();
const corner = { x: box.x + box.width * 0.72, y: box.y + box.height * 0.74 };
await page.mouse.move(corner.x, corner.y);
await page.mouse.down();
await page.mouse.move(corner.x + 36, corner.y + 28, { steps: 8 });
await page.screenshot({ path: out + '/overlay-loupe.png' });
console.log('saved overlay-loupe.png');
await page.mouse.up();

await page.evaluate(() => {
  const input = document.querySelector('#ov-compare');
  if (!input) return;
  input.value = '0.42';
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.screenshot({ path: out + '/overlay-slider-ui.png' });
console.log('saved overlay-slider-ui.png');

await page.evaluate(() => {
  const input = document.querySelector('#ov-compare');
  if (!input) return;
  input.value = '1';
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.setViewport({ width: 420, height: 900, deviceScaleFactor: 2 });
for (const [step, file] of [[1, 'overlay-phone-photo.png'], [2, 'overlay-phone-place.png'], [3, 'overlay-phone-window.png']]) {
  await page.click('#ov-step-' + step);
  await page.evaluate(() => document.querySelector('#phone-frame')?.scrollIntoView({ block: 'start' }));
  await shot('#phone-frame', file);
}

if (errors.length) {
  console.error('PAGE ERRORS');
  for (const e of errors) console.error(e);
  process.exitCode = 1;
}
await browser.close();
