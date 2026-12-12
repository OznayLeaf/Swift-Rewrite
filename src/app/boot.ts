import { Platform } from 'react-native';

import { registerServiceWorker } from '../install/registerServiceWorker';
import { orientation } from '../platform/orientation';

type ErrorUtilsLike = {
    getGlobalHandler?(): (error: Error, isFatal?: boolean) => void;
    setGlobalHandler?(handler: (error: Error, isFatal?: boolean) => void): void;
};

/**
 * Boot (architecture.md 7.5, step 2): fonts are the only thing that may hold the
 * first paint. This runs once, before the Shell mounts, and must never throw.
 *
 * Phase 1 does three things: pin Android to portrait (7.3), log unhandled errors
 * and rejections in development, and leave the rest (engine, OTA, cache
 * warming) to the phases that own it.
 */
export function boot(): void {
    if (Platform.OS !== 'web') void orientation.lockPortrait();

    const errorUtils = (globalThis as { ErrorUtils?: ErrorUtilsLike }).ErrorUtils;
    if (errorUtils?.setGlobalHandler) {
        // Chain instead of replacing: React Native's own handler draws the
        // development overlay, and a replacement would swallow it.
        const previous = errorUtils.getGlobalHandler?.();
        errorUtils.setGlobalHandler((error, isFatal) => {
            if (__DEV__) console.error(`[swift] unhandled ${isFatal ? 'fatal' : 'error'}`, error);
            previous?.(error, isFatal);
        });
    }

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.addEventListener('unhandledrejection', (event) => {
            if (__DEV__) console.error('[swift] unhandled rejection', event.reason);
        });
        // PWA shell (27.7): production + HTTPS only, after load.
        registerServiceWorker();
    }
}
