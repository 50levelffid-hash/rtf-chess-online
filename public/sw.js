'use strict';
/* RTF Chess offline cache: page ek baar khul jaye to save ho jata hai.
   Internet/server band ho tab bhi Vs AI + Offline Dost chalega.
   Online mode ko internet chahiye hi chahiye. */
const CACHE = 'rtf-pro-league-v15';
const ASSETS = ['./', './index.html', './manifest.webmanifest', './pool.js', './pool-ui.js', './metro.html'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  /* Socket / API kabhi cache nahi */
  if (url.pathname.includes('/socket.io/') || url.pathname.includes('/health') || url.pathname.includes('/api/')) return;
  if (e.request.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('/index.html')) {
    /* Pehle fresh page, net na ho to saved page */
    e.respondWith(
      fetch(e.request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('./index.html', copy));
          return res;
        })
        .catch(() => caches.match('./index.html').then((r) => r || caches.match('./')))
    );
    return;
  }
  e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request)));
});
