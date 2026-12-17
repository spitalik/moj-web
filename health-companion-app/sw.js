/* Service worker Spitalik Medication & Visits Tracker: offline režim a inštalovateľnosť.
   Pri zmene súborov zvýš verziu CACHE, inak si používatelia načítajú starú verziu. */
const CACHE = 'health-companion-c08aac91';
const ASSETS = [
  './',
  './index.html',
  './logic.js',
  './securebox.js',
  './store.js',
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
  './THIRD-PARTY-NOTICES.txt',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('health-companion-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Klik na upozornenie otvorí appku (alebo ju zaostrí, ak už beží) a odovzdá jej, čoho sa upozornenie týka
// (napr. konkrétna návšteva lekára): otvorenému oknu správou, novému oknu cez #hcn=.
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const data = e.notification.data || null;
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      const win = list.find(w => 'focus' in w);
      if (win) { if (data) win.postMessage({ hcNotif: data }); return win.focus(); }
      return self.clients.openWindow(data ? './#hcn=' + encodeURIComponent(JSON.stringify(data)) : './');
    })
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  // HTML a skripty: najprv sieť, cache ako záloha (nová verzia sa ukáže hneď)
  if (req.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname.endsWith('.js')) {
    e.respondWith(
      fetch(req).then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy));
        return res;
      }).catch(() => caches.match(req).then(hit => hit || caches.match('./index.html')))
    );
    return;
  }

  // Ostatné (ikony, manifest): najprv cache
  e.respondWith(caches.match(req).then(hit => hit || fetch(req)));
});
