import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

/**
 * Mouse or touch (architecture.md 25.5). Only the web can answer: Android is
 * always touch, and a pointer connected to a tablet is out of scope.
 */
export type InputMode = 'touch' | 'mouse';

export const FINE_POINTER_QUERY = '(hover: hover) and (pointer: fine)';

function matchesFinePointer(): boolean {
    if (Platform.OS !== 'web') return false;
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia(FINE_POINTER_QUERY).matches;
}

export function useInputMode(): InputMode {
    const [mode, setMode] = useState<InputMode>(() => (matchesFinePointer() ? 'mouse' : 'touch'));

    useEffect(() => {
        if (Platform.OS !== 'web') return;
        if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
        const query = window.matchMedia(FINE_POINTER_QUERY);
        const update = () => setMode(query.matches ? 'mouse' : 'touch');
        update();
        // `change` covers a mouse being plugged in or a hybrid device switching.
        query.addEventListener('change', update);
        return () => query.removeEventListener('change', update);
    }, []);

    return mode;
}
