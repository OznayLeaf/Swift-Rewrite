/*
 * Swift's service worker (architecture.md 27.7). Hand-written: no Workbox, no
 * build-time framework. `scripts/make-sw.mjs` replaces BUILD and PRECACHE after
 * `expo export`, so this file is valid on its own and only the export gets the
 * real list and hash.
 *
 * It owns the shell and TMDb images only. Data stays in IndexedDB, and every
 * media request (Range, video/audio, HLS/MP4/VTT) and every cross-origin
 * non-image request passes through untouched.
 */
const BUILD = '__SW_BUILD__';
const PRECACHE = [];
const SHELL_CACHE = `swift-shell-${BUILD}`;
const IMAGE_CACHE = `swift-images-${BUILD}`;
// Scope-relative URLs (Phase 11): the site may live under /Swift-Rewrite/;
// the registration scope is that prefix plus '/'.
const SCOPE = self.registration.scope;
const SCOPE_PATH = new URL(SCOPE).pathname;
const atScope = (name) => new URL(name, SCOPE).href;
const OFFLINE_URL = atScope('offline.html');
const NAV_TIMEOUT_MS = 3000;
const IMAGE_LIMIT = 300;
const MEDIA_PATH = /\.(?:m3u8|ts|m4s|mp4|m4v|mov|webm|vtt|aac|mp3|m4a|ogg)$/i;

self.addEventListener('install', (event) => {
    event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(PRECACHE)));
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        (async () => {
            const keys = await caches.keys();
            await Promise.all(
                keys
                    .filter((key) => key.startsWith('swift-') && key !== SHELL_CACHE && key !== IMAGE_CACHE)
                    .map((key) => caches.delete(key)),
            );
            await self.clients.claim();
        })(),
    );
});

self.addEventListener('message', (event) => {
    // The app asks the waiting worker to take over after the update toast (20.5).
    if (event.data && event.data.type === 'SKIP_WAITING') void self.skipWaiting();
});

function isStatic(pathname) {
    return (
        pathname.startsWith('/_expo/static/') ||
        pathname.startsWith('/assets/') ||
        pathname.startsWith('/icons/') ||
        /\.(?:js|css|html|woff2?|ttf|otf|png|svg|ico|webmanifest)$/i.test(pathname)
    );
}

async function cacheFirst(request) {
    const cache = await caches.open(SHELL_CACHE);
    const hit = await cache.match(request);
    if (hit) return hit;
    try {
        const response = await fetch(request);
        if (response && response.ok) {
            try {
                await cache.put(request, response.clone());
            } catch {
                // A full cache must not turn a good response into a failure.
            }
        }
        return response;
    } catch {
        return Response.error();
    }
}

async function navigate(request) {
    const cache = await caches.open(SHELL_CACHE);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), NAV_TIMEOUT_MS);
    try {
        const response = await fetch(request, { signal: controller.signal });
        if (response && response.ok) {
            // The host returns index.html for every route (SPA); keep that copy
            // as the offline shell that the next navigation opens.
            try {
                await cache.put(atScope('index.html'), response.clone());
            } catch {
                // The live response still wins; the old shell stays for offline.
            }
            return response;
        }
    } catch {
        // Offline or slower than the 3 s budget: use the shell below.
    } finally {
        clearTimeout(timer);
    }
    return (await cache.match(atScope('index.html'))) || (await cache.match(OFFLINE_URL)) || Response.error();
}

async function trimImages(cache) {
    const keys = await cache.keys();
    const excess = keys.length - IMAGE_LIMIT;
    if (excess <= 0) return;
    await Promise.all(keys.slice(0, excess).map((key) => cache.delete(key)));
}

async function staleImage(request, event) {
    const cache = await caches.open(IMAGE_CACHE);
    const hit = await cache.match(request);
    const update = fetch(request)
        .then(async (response) => {
            if (response && (response.ok || response.type === 'opaque')) {
                try {
                    await cache.put(request, response.clone());
                    await trimImages(cache);
                } catch {
                    // The picture still renders; only the offline copy is lost.
                }
            }
            return response;
        })
        .catch(() => null);
    if (hit) {
        event.waitUntil(update.then(() => undefined));
        return hit;
    }
    return (await update) || Response.error();
}

self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.method !== 'GET') return;

    const url = new URL(request.url);
    const sameOrigin = url.origin === self.location.origin;
    // Path relative to the deployment base, so the checks below work at the
    // root (local preview) and under /Swift-Rewrite/ (GitHub Pages) alike.
    const path = url.pathname.startsWith(SCOPE_PATH) ? `/${url.pathname.slice(SCOPE_PATH.length)}` : url.pathname;

    // Never intercept the player's traffic (27.7).
    if (request.headers.has('range')) return;
    if (request.destination === 'video' || request.destination === 'audio') return;
    if (MEDIA_PATH.test(path)) return;

    // Cross-origin JSON (TMDb, IMDb, GitHub, providers) is the app's business.
    if (!sameOrigin && url.hostname !== 'image.tmdb.org') return;
    if (sameOrigin && path === '/sw.js') return;

    if (request.mode === 'navigate') {
        event.respondWith(navigate(request));
        return;
    }
    if (url.hostname === 'image.tmdb.org') {
        event.respondWith(staleImage(request, event));
        return;
    }
    if (sameOrigin && isStatic(path)) {
        event.respondWith(cacheFirst(request));
    }
});
