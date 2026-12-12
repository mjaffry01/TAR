// Keeps a copy of TAR's screens on the device so it opens even on a weak connection.
// It never stores TAR's data: calls to the server go straight through.
const CACHE = 'tar-mxk12d75';
const FILES = ['./', 'shell.js', 'app.js', 'manager.js', 'employee.js', 'base.css', 'manager.css', 'employee.css'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'no-cache' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('tar-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Newest version first; the saved copy if there is no connection or it takes too long.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.href.startsWith(self.registration.scope)) return;
  const saved = () => caches.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true });
  const online = fetch(e.request.url, { cache: 'no-cache' });
  const slow = new Promise((r) => setTimeout(r, 3000)).then(saved);
  e.respondWith(
    Promise.race([online, slow.then((s) => s || online)])
      .catch(() => saved().then((s) => s || Response.error()))
  );
});

// A notification from TAR's server
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch (err) { /* show the general message below */ }
  e.waitUntil(self.registration.showNotification(d.title || 'TAR', {
    body: d.body || 'There is something new in TAR.',
    icon: `icons/${d.app === 'manager' ? 'manager' : 'employee'}-192.png`,
    badge: 'icons/badge-96.png',
    data: { task: String(d.task || '') }
  }));
});

// Tapped: go to the open TAR, or open it
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const task = (e.notification.data && e.notification.data.task) || '';
  const open = () => self.clients.openWindow('./' + (task ? '#task=' + encodeURIComponent(task) : ''));
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((all) => {
    const tar = all.find((c) => c.url.startsWith(self.registration.scope));
    if (!tar) return open();
    return tar.focus().then((c) => { (c || tar).postMessage({ tarTask: task }); }, open);
  }));
});
