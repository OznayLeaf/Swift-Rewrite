/**
 * Register the hand-written service worker (architecture.md 27.7) only where it
 * can work: a production build, over HTTPS (or localhost), after the page has
 * loaded. Development is deliberately excluded so a stale shell cannot hide the
 * dev server's changes.
 */
export function registerServiceWorker(): void {
    if (__DEV__) return;
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
    if (!('serviceWorker' in navigator)) return;

    const { protocol, hostname } = window.location;
    const secure = protocol === 'https:' || hostname === 'localhost' || hostname === '127.0.0.1';
    if (!secure) return;

    const register = () => {
        void navigator.serviceWorker.register('/sw.js').catch((error: unknown) => {
            // An install failure must never affect the app; there is no UI for it.
            if (__DEV__) console.error('[swift] service worker registration failed', error);
        });
    };

    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });
}
