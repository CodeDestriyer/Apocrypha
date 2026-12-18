// App-shell SW: the installed PWA starts from cache instead of waiting on the
// network. The shell (index.html + the entry JS/CSS it references) is
// precached per build; a new deploy ships a new sw.js, which installs the new
// shell and main.jsx reloads onto it (controllerchange).

// __BUILD_ID__ is stamped with a unique id at build time (see vite.config.js),
// so every deploy ships a byte-different sw.js. That's what makes the installed
// PWA's update check pick up the new worker and refresh to the latest build.
const CACHE = 'varkanis-shell-__BUILD_ID__';
// Google Fonts URLs are versioned by Google, so this one survives deploys. The
// stylesheet <link> is crossorigin so its response isn't opaque and a failed
// fetch never gets cached.
const FONTS = 'varkanis-fonts';
const SHELL = ['/manifest.webmanifest', '/varkanis-logo-192.png', '/varkanis-logo-512.png'];

async function precache() {
  const c = await caches.open(CACHE);
  const res = await fetch('/index.html', { cache: 'no-cache' });
  if (!res.ok) throw new Error('index.html ' + res.status);
  const html = await res.clone().text();
  const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  await c.addAll([...SHELL, ...new Set(assets)]);
  // Last, so a cached index.html never points at assets that failed to cache.
  await c.put('/index.html', res);
}

self.addEventListener('install', (e) => {
  e.waitUntil(precache().catch(() => {}));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE && k !== FONTS).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('message', (e) => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
});

async function cacheFirst(req, cacheName) {
  const hit = await caches.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) {
    const clone = res.clone();
    caches.open(cacheName).then((c) => c.put(req, clone)).catch(() => {});
  }
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(cacheFirst(req, FONTS));
    return;
  }
  if (url.origin !== self.location.origin) return;

  // The SPA lives at / (hash-routed) and /apocrypha/ (the PWA's scope). Other
  // pages (privacy, tos…) and /api go to the network untouched.
  if (req.mode === 'navigate') {
    const spa = url.pathname === '/' || url.pathname === '/index.html' ||
      url.pathname === '/apocrypha' || url.pathname.startsWith('/apocrypha/');
    if (!spa) return;
    e.respondWith(
      caches.match('/index.html').then((hit) => hit || fetch(req))
    );
    return;
  }

  // Hashed, immutable build output.
  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(cacheFirst(req, CACHE));
  }
});

// Calendario reminders (api/push.js).
const MONTHS = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];

// Calendar-page tile: month on a band in the event's colour, day below.
async function dayIcon(iso, color) {
  const [, m, d] = iso.split('-').map(Number);
  const S = 192, R = 36, BAND = 58;
  const c = new OffscreenCanvas(S, S), g = c.getContext('2d');
  g.beginPath(); g.roundRect(0, 0, S, S, R); g.clip();
  g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, S, S);
  g.fillStyle = color; g.fillRect(0, 0, S, BAND);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#FFFFFF'; g.font = '700 30px sans-serif';
  g.fillText(MONTHS[m - 1], S / 2, BAND / 2 + 2);
  g.fillStyle = '#1F1A17'; g.font = '700 92px sans-serif';
  g.fillText(String(d), S / 2, BAND + (S - BAND) / 2 + 4);
  const bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return 'data:image/png;base64,' + btoa(bin);
}

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: e.data?.text() }; }
  e.waitUntil((async () => {
    let icon = '/varkanis-logo-192.png';
    if (d.date && d.color) { try { icon = await dayIcon(d.date, d.color); } catch { /* logo */ } }
    await self.registration.showNotification(d.title || 'Apocrypha', {
      body: d.body || '',
      tag: d.tag,
      icon,
      badge: '/cal-badge.png', // status bar: Android uses the alpha only
    });
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const app = wins.find((w) => new URL(w.url).pathname.startsWith('/apocrypha')) || wins[0];
    if (app) return app.focus();
    return self.clients.openWindow('/apocrypha/');
  })());
});
