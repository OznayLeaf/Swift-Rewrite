/**
 * Web service-worker updates (architecture.md 20.5). The hand-written worker
 * (`public/sw.js`) already waits for `SKIP_WAITING`; this module watches for
 * a waiting successor and applies it on the user's tap, reloading when the
 * new worker takes control. Checks are throttled to hourly (20.5).
 */

const HOURLY_MS = 60 * 60 * 1000;

let registration: ServiceWorkerRegistration | null = null;
let applying = false;
let lastCheckAt = 0;

function supported(): boolean {
    return typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
}

export function initSwUpdates(onWaiting: () => void): void {
    if (!supported()) return;

    void navigator.serviceWorker.ready
        .then((ready) => {
            registration = ready;
            if (ready.waiting && navigator.serviceWorker.controller) onWaiting();
            ready.addEventListener('updatefound', () => {
                const installing = ready.installing;
                installing?.addEventListener('statechange', () => {
                    if (installing.state === 'installed' && navigator.serviceWorker.controller) onWaiting();
                });
            });
            lastCheckAt = Date.now();
        })
        .catch(() => undefined);

    navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (applying) window.location.reload();
    });
}

/** Ask the browser for a newer worker, at most once an hour (20.5). */
export function checkSwForUpdate(): void {
    if (!supported() || !registration) return;
    const now = Date.now();
    if (now - lastCheckAt < HOURLY_MS) return;
    lastCheckAt = now;
    void registration.update().catch(() => undefined);
}

/** Tell the waiting worker to take over; `controllerchange` reloads. */
export function applySwUpdate(): boolean {
    if (!registration?.waiting) return false;
    applying = true;
    registration.waiting.postMessage({ type: 'SKIP_WAITING' });
    return true;
}
