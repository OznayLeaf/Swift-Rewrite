import { Platform } from 'react-native';

import { orientation } from '../platform/orientation';

type ErrorUtilsLike = { setGlobalHandler?(handler: (error: Error, isFatal?: boolean) => void): void };

/**
 * Boot (architecture.md 7.5, step 2): fonts are the only thing that may hold the
 * first paint. This runs once, before the Shell mounts, and must never throw.
 *
 * Phase 1 does three things: pin Android to portrait (7.3), install a global
 * error/rejection logger, and leave the rest (engine, OTA, cache warming) to the
 * phases that own it.
 */
export function boot(): void {
    if (Platform.OS !== 'web') void orientation.lockPortrait();

    const errorUtils = (globalThis as { ErrorUtils?: ErrorUtilsLike }).ErrorUtils;
    errorUtils?.setGlobalHandler?.((error, isFatal) => {
        console.error(`[swift] unhandled ${isFatal ? 'fatal' : 'error'}`, error);
    });

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.addEventListener('unhandledrejection', (event) => {
            console.error('[swift] unhandled rejection', event.reason);
        });
    }
}
