// Minimal service worker so the dashboard can be installed as an app.
// It caches nothing: the dashboard is live data, so every request goes to the network.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
