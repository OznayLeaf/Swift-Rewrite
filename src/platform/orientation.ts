import * as ScreenOrientation from 'expo-screen-orientation';

import type { OrientationApi } from './orientation.types';

/**
 * Native orientation (7.3). Locks are explicit, never `UNLOCK`: after the player
 * the app returns to `PORTRAIT_UP`, and a phone must not start following the
 * sensor because it was left unlocked.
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
};
