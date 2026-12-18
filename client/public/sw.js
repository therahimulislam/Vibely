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
