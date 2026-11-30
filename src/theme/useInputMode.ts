import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

/**
 * Mouse or touch (architecture.md 25.5). Only the web can answer: Android is
 * always touch, and a pointer connected to a tablet is out of scope.
 *
 * One `matchMedia` query and one listener for the whole app: the layout, every
 * hover style and the overlay decision all read the same value, so a mouse being
 * plugged in re-renders once instead of once per component.
 */
export type InputMode = 'touch' | 'mouse';

const FINE_POINTER_QUERY = '(hover: hover) and (pointer: fine)';

let query: MediaQueryList | null | undefined;

function finePointerQuery(): MediaQueryList | null {
    if (query !== undefined) return query;
    if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
        query = null;
    } else {
        query = window.matchMedia(FINE_POINTER_QUERY);
    }
    return query;
}

const listeners = new Set<() => void>();

function emit(): void {
    for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    if (listeners.size === 1) finePointerQuery()?.addEventListener('change', emit);
    return () => {
        listeners.delete(listener);
        if (listeners.size === 0) finePointerQuery()?.removeEventListener('change', emit);
    };
}

function snapshot(): InputMode {
    return finePointerQuery()?.matches ? 'mouse' : 'touch';
}

export function useInputMode(): InputMode {
    return useSyncExternalStore(subscribe, snapshot, snapshot);
}
