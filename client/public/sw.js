// Restrict storage to same-origin build assets and the public app shell.
const CACHE_NAME = 'vibely-shell-v4';
const SHELL = ['/', '/manifest.webmanifest', '/grove.svg', '/icons/vibely.svg'];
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
    const asset = /^\/assets\/[\w.-]+\.(js|css|woff2)$/.test(url.pathname);
    if (!navigation && !asset && !SHELL.includes(url.pathname)) return;
    event.respondWith((async () => {
        const cache = await caches.open(CACHE_NAME);
        const key = navigation ? '/' : url.pathname;
        try {
            const response = await fetch(request);
            if (response.ok && !response.redirected && !url.search &&
                (asset || SHELL.includes(url.pathname)) && (!navigation || url.pathname === '/')) {
                await cache.put(key, response.clone()).catch(() => {});
            }
            return response;
        } catch {
            return (await cache.match(key)) || Response.error();
        }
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
