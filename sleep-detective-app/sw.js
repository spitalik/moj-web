/* Service worker Spitalik Sleep: offline režim a inštalovateľnosť.
   Pri zmene súborov zvýš verziu CACHE, inak si používatelia načítajú starú verziu. */
const CACHE = 'sleep-detective-v58';
const ASSETS = [
  './',
  './index.html',
  './THIRD-PARTY-NOTICES.txt',
  './boot.js',
  './app.js',
  './views.js',
  './backup.js',
  './record.js',
  './main.js',
  './sound.js',
  // preklady (jadro + 12 jazykov)
  './i18n/core.js',
  './i18n/sk.js',
  './i18n/en.js',
  './i18n/es.js',
  './i18n/pt.js',
  './i18n/de.js',
  './i18n/fr.js',
  './i18n/it.js',
  './i18n/ru.js',
  './i18n/tr.js',
  './i18n/ja.js',
  './i18n/ko.js',
  './i18n/zh.js',
  './manifest.webmanifest',
  './icons/logo.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  // písma sú v appke (bez Google Fonts), aby sa nič neposielalo tretím stranám
  './fonts/fonts.css',
  './fonts/bricolage-grotesque-500-latin.woff2',
  './fonts/bricolage-grotesque-500-latin-ext.woff2',
  './fonts/IBMPlexMono-Regular-Latin1.woff2',
  './fonts/IBMPlexMono-Regular-Latin2.woff2',
  './fonts/IBMPlexMono-Regular-Latin3.woff2',
  './fonts/IBMPlexMono-Medium-Latin1.woff2',
  './fonts/IBMPlexMono-Medium-Latin2.woff2',
  './fonts/IBMPlexMono-Medium-Latin3.woff2',
  './fonts/instrument-sans-400-latin.woff2',
  './fonts/instrument-sans-400-latin-ext.woff2'
];

self.addEventListener('install', e => {
  // cache: 'reload' = vždy zo servera, nie z HTTP cache prehliadača: inak by sa nová verzia mohla zmiešať
  // so starými súbormi (skripty appky sú v piatich súboroch, ktoré musia byť z tej istej verzie)
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('sleep-detective-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin !== location.origin) return;

  // HTML a skripty: najprv sieť (nová verzia sa ukáže hneď a stránka nedostane starý skript k novému HTML),
  // bez signálu z cache
  const isJs = url.pathname.endsWith('.js');
  if (req.mode === 'navigate' || url.pathname.endsWith('.html') || isJs) {
    e.respondWith(
      // no-cache: prehliadač si overí u servera, či má súbor aktuálny (ak áno, server pošle len krátke 304)
      fetch(req, { cache: 'no-cache' }).then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
        return res;
      }).catch(() => caches.match(req).then(hit => hit || (isJs ? Response.error() : caches.match('./index.html'))))
    );
    return;
  }

  // Ostatné (ikony, písma, manifest): najprv cache
  e.respondWith(caches.match(req).then(hit => hit || fetch(req)));
});
