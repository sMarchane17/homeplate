// Aucune page privée n'est gardée en cache : seulement un message hors connexion.
self.addEventListener('install', e => e.waitUntil(caches.open('v1').then(c => c.add('/hors-ligne.html'))));
self.addEventListener('fetch', e => {
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => caches.match('/hors-ligne.html')));
});
