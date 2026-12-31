// Offline shell for iPad (Safari / Add to Home Screen).
// Network-first, then this versioned cache. A new CACHE name drops the old one on
// activate, so price files update the next time the iPad is online.
const CACHE = 'nwd-sales-v105-quote-layout';
const PRECACHE = ['./', 'index.html', 'manifest.webmanifest', 'css/styles.css', 'js/app.js', 'js/icons.js', 'js/core.js', 'js/line-features.js', 'js/milgard.js', 'js/cloud.js', 'js/frames.js', 'js/drawings.js', 'js/pdf.js', 'js/sign.js', 'js/vendor/jspdf.umd.min.js', 'js/vendor/pdf.min.mjs', 'js/vendor/pdf.worker.min.mjs', 'js/vendor/supabase-js-2.119.0.mjs',
  'js/ax650.js', 'js/prl.js', 'js/held-configs.js', 'js/prehung.js', 'js/door-figure.js', 'js/pages/calculator.js', 'js/pages/quote-shell.js', 'js/pages/milgard-ui.js', 'js/pages/prl-ui.js', 'js/pages/prehung-ui.js', 'js/pages/estimate.js', 'js/pages/contract.js', 'js/pages/options.js', 'js/pages/gallery.js', 'js/pages/brochures.js', 'js/pages/overlay.js', 'js/overlay-render.js', 'js/overlay-raster.js', 'js/pages/settings.js', 'js/pages/obscure.js', 'js/pages/frame-types.js', 'js/pages/auth.js', 'js/pages/admin.js', 'js/pages/rep-profiles.js', 'js/pages/accounts.js', 'js/pages/followups.js', 'js/log-followup.js', 'js/pages/more.js', 'js/pages/leads.js', 'js/lead-labels.js', 'js/lead-fill.js', 'js/wall-mod.js', 'js/mine-tabs.js', 'js/mine-rules.js', 'js/attention.js', 'js/pages/report.js', 'js/pages/lost.js', 'js/mark-won.js', 'js/commission.js', 'js/pages/sales.js', 'supabase/functions/account-passwords/password.js', 'supabase/functions/send-brochures/mail.js', 'supabase/functions/send-estimate/mail.js', 'supabase/functions/_shared/assistant.js', 'supabase/functions/_shared/lead-clock.js', 'supabase/functions/_shared/lead-invalid.js', 'supabase/functions/_shared/lead-dismiss.js', 'supabase/functions/_shared/quo.js', 'supabase/functions/hubspot-sync/followup.js',
  'data/rates.json', 'data/variable-rates.json', 'data/milgard-onelink.json', 'data/milgard-ax650.json', 'data/prl.json', 'data/options.json', 'data/install.json', 'data/settings.default.json', 'data/obscure-glass.json', 'data/frame-types.json', 'data/promos.json', 'data/purchase-agreement.json', 'data/prehung-doors.json', 'data/commission.json', 'data/overlay/manifest.json', 'data/overlay/masters/manifest.json', 'data/overlay-specs.json', 'assets/gallery/gallery.json',
  'assets/doors/solid-1-panel-shaker.jpg', 'assets/doors/solid-2-panel-shaker.jpg', 'assets/doors/solid-3-panel-equal-shaker.jpg', 'assets/doors/solid-3-panel-craftsman.jpg', 'assets/doors/solid-5-panel-shaker.jpg', 'assets/doors/hollow-1-panel-shaker.jpg', 'assets/doors/hollow-2-panel-shaker.jpg', 'assets/doors/hollow-3-panel-equal-shaker.jpg', 'assets/doors/hollow-3-panel-craftsman.jpg',
  'assets/noble-logo-trim.png', 'assets/noble-logo.jpg', 'assets/icon-192.png', 'assets/icon-512.png',
  'assets/obscure/cascade.png', 'assets/obscure/fern.png', 'assets/obscure/obscure.png', 'assets/obscure/reed.png', 'assets/obscure/satin-etch.png'];
// Gallery JPEGs are not precached (67 photos). The fetch handler below stores each one on first view.
// Brochure PDFs are not precached, including the large Therma-Tru catalogs.
// The first open stores that one file for offline. A file that is never opened is not cached.
// PDF.js is precached so the in-app viewer can draw a saved brochure with no network.
// Overlay WebPs are read from the manifest so a replaced photo is cached without editing this list.
self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(PRECACHE);
    try {
      const res = await fetch('data/overlay/manifest.json');
      const manifest = res.ok ? await res.json() : null;
      const files = (manifest?.assets || []).map((a) => a.file).filter(Boolean);
      await Promise.all(files.map((file) => c.add(file).catch(() => {})));
      const mastersRes = await fetch('data/overlay/masters/manifest.json');
      const masters = mastersRes.ok ? await mastersRes.json() : null;
      const masterFiles = (masters?.masters || []).map((m) => m.file).concat(Object.values(masters?.bars || {})).filter(Boolean);
      await Promise.all(masterFiles.map((file) => c.add(file).catch(() => {})));
      await c.add('data/overlay/desert-reflection.webp').catch(() => {});
    } catch { /* a later visit stores each photo */ }
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
function brochureKey(url) {
  return url.origin + url.pathname;
}
function isBrochurePdf(url) {
  return /\/brochures\/[^/]+\.pdf$/i.test(url.pathname);
}
// Range responses (206) cannot be stored. Keep a full copy under a stable key, and
// still hand the viewer whatever the network returned so Safari can show the PDF.
async function brochurePdf(req) {
  const cache = await caches.open(CACHE);
  const url = new URL(req.url);
  const key = brochureKey(url);
  try {
    const res = await fetch(req);
    if (res.ok && res.status === 200) {
      await cache.put(key, res.clone());
      return res;
    }
    if (res.ok && res.status === 206) {
      fetch(key).then(async (full) => {
        if (full.ok && full.status === 200) {
          const c = await caches.open(CACHE);
          await c.put(key, full);
        }
      }).catch(() => {});
      return res;
    }
    const hit = await cache.match(key);
    if (hit) return hit;
    return res;
  } catch {
    const hit = await cache.match(key);
    if (hit) return hit;
    return new Response('This brochure is not on this iPad yet. Open it once while online.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
}
self.addEventListener('fetch', (e) => {
  const req = e.request; if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (isBrochurePdf(new URL(req.url))) { e.respondWith(brochurePdf(req)); return; }
  e.respondWith(fetch(req).then((res) => { if (res.ok && res.status !== 206) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return res; })
    .catch(() => caches.match(req).then((m) => m || caches.match('index.html'))));
});
