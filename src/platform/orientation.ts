import * as NavigationBar from 'expo-navigation-bar';
import * as ScreenOrientation from 'expo-screen-orientation';
import { setStatusBarHidden } from 'expo-status-bar';

import type { OrientationApi } from './orientation.types';

/**
 * Native orientation (7.3). Locks are explicit, never `UNLOCK`: after the player
 * the app returns to `PORTRAIT_UP`, and a phone must not start following the
 * sensor because it was left unlocked.
 *
 * System bars follow the player, not the lock: entering hides status and
 * navigation bars (immersive; a swipe reveals them transiently), leaving
 * restores both. Everything is best-effort — a bar that refuses must never
 * take the player down with it.
 */
export const orientation: OrientationApi = {
    async lockPortrait() {
        await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => undefined);
    },
    async lockLandscape() {
        await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE).catch(() => undefined);
    },
    async unlock() {
        await ScreenOrientation.unlockAsync().catch(() => undefined);
    },
    async hideBars() {
        try {
            setStatusBarHidden(true, 'fade');
        } catch {
            // A status bar that will not hide is cosmetic, not fatal.
        }
        await NavigationBar.setVisibilityAsync('hidden').catch(() => undefined);
    },
    async showBars() {
        try {
            setStatusBarHidden(false, 'fade');
        } catch {
            // As above.
        }
        await NavigationBar.setVisibilityAsync('visible').catch(() => undefined);
    },
};
