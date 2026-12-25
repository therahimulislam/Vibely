// Restrict storage to same-origin build assets and the public app shell.
const CACHE_NAME = 'vibely-shell-dev';
const SHELL = [
    '/', '/manifest.webmanifest', '/grove.svg', '/grove-night.svg', '/landing/stars.svg', '/profile-lake.svg',
    '/favicon.ico', '/icons/vibely.svg', '/icons/vibely-48.png', '/icons/vibely-touch.png',
    '/icons/vibely-192.png', '/icons/icon-512.png', '/icons/vibely-maskable.png',
    /* build assets */
];
self.addEventListener('install', event => event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting())
));
self.addEventListener('activate', event => event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(key =>
        key.startsWith('vibely-shell-') && key !== CACHE_NAME
    ).map(key => caches.delete(key)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', event => {
    const { request } = event;
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.origin !== self.location.origin ||
        request.headers.has('Authorization') || /^\/(api|socket\.io)(\/|$)/.test(url.pathname)) return;
    const navigation = request.mode === 'navigate';
    const pattern = /^\/wallpapers\/v1\/[a-z-]+-(airy|classic|rich|thumb)\.webp$/.test(url.pathname);
    if (!navigation && (url.search || (!pattern && !SHELL.includes(url.pathname)))) return;
    event.respondWith((async () => {
        const cache = await caches.open(CACHE_NAME);
        // Keep the fallback HTML pinned to its installed chunk set during updates.
        if (navigation) {
            try { return await fetch(request); }
            catch { return (await cache.match('/')) || Response.error(); }
        }
        const cached = await cache.match(url.pathname);
        if (cached) return cached;
        const result = await fetch(request);
        if (pattern && result.ok && result.headers.get('content-type')?.startsWith('image/webp')) {
            await cache.put(url.pathname,result.clone()).catch(()=>{});
        }
        return result;
    })());
});

// Delivery metadata never controls the notification text, icon or destination.
self.addEventListener('push', event => {
    let silent = true;
    let kind = 'message';
    try {
        const payload = event.data?.json();
        silent = payload?.silent !== false;
        if (payload?.kind === 'call') kind = 'call';
    } catch { /* Keep a private alert. */ }
    const isCall = kind === 'call';
    event.waitUntil(self.registration.showNotification('Vibely', {
        body: isCall ? 'Incoming call.' : 'You have a new message.',
        tag: isCall ? 'vibely-call' : 'vibely-inbox',
        ...(isCall ? { renotify: true, requireInteraction: true } : {}),
        silent: isCall ? false : silent,
        icon: '/icons/vibely.svg', badge: '/icons/vibely.svg',
    }));
});
self.addEventListener('notificationclick', event => {
    event.notification.close();
    event.waitUntil((async () => {
        const windows = await self.clients.matchAll({type:'window',includeUncontrolled:true});
        const app = windows.find(client => new URL(client.url).origin === self.location.origin);
        return app ? app.focus() : self.clients.openWindow('/');
    })());
});
