import { useSyncExternalStore } from 'react';

/**
 * Network presence for the two places the shell admits it: Home's "You're
 * offline" note and the player's no-sources card (architecture.md 27.7). The
 * browser owns the answer; the native app reports online because Android's
 * transport raises its own errors.
 *
 * One pair of listeners serves the whole app, and `useSyncExternalStore` keeps
 * the snapshot synchronous, so a reconnect repaints once.
 */
const listeners = new Set<() => void>();
let listening = false;

function emit(): void {
    for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    // Hermes defines a bare `window` with no event API; subscribe only when
    // the browser really offers addEventListener.
    const canListen =
        typeof window !== 'undefined' &&
        typeof (window as { addEventListener?: unknown }).addEventListener === 'function';
    if (!listening && canListen) {
        window.addEventListener('online', emit);
        window.addEventListener('offline', emit);
        listening = true;
    }
    return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && listening && typeof window !== 'undefined') {
            window.removeEventListener('online', emit);
            window.removeEventListener('offline', emit);
            listening = false;
        }
    };
}

export function isOffline(): boolean {
    return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export function useOffline(): boolean {
    return useSyncExternalStore(subscribe, isOffline, () => false);
}
