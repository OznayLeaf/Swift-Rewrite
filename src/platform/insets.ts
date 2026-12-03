import { useEffect, useRef, useState } from 'react';
import { Dimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SETTLE_MS, type Insets } from './insets.types';

export type { Insets } from './insets.types';

export function useInsets(): Insets {
    const insets = useSafeAreaInsets();
    return { top: insets.top, right: insets.right, bottom: insets.bottom, left: insets.left };
}

/**
 * Insets that keep re-publishing for ~600 ms after an orientation change (6.2).
 *
 * The reference app had a bug where the status-bar inset read as 0 for the first
 * frames after rotating back from the player, so the title ended up under the
 * status bar. Re-reading on the next frame and again after 300 ms and 600 ms is
 * the fix: the value is read live each render, and the extra renders happen after
 * the system has settled.
 */
export function useSettledInsets(): Insets {
    const insets = useSafeAreaInsets();
    const [, bump] = useState(0);
    const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

    useEffect(() => {
        const subscription = Dimensions.addEventListener('change', () => {
            bump((n) => n + 1);
            // A second rotation before the first settled must not stack the
            // old pair; only the latest re-reads matter.
            for (const active of timers.current) clearTimeout(active);
            timers.current = [];
            timers.current.push(
                setTimeout(() => bump((n) => n + 1), 300),
                setTimeout(() => bump((n) => n + 1), SETTLE_MS),
            );
        });
        return () => {
            subscription.remove();
            for (const timer of timers.current) clearTimeout(timer);
            timers.current = [];
        };
    }, []);

    return { top: insets.top, right: insets.right, bottom: insets.bottom, left: insets.left };
}
