import type { OrientationApi } from './orientation.types';

/**
 * Web orientation (26.2): the browser owns rotation, so nothing is locked. The
 * player fills the viewport with a fixed `100dvh` container instead of asking
 * for a landscape lock (which browsers refuse outside fullscreen).
 */
export const orientation: OrientationApi = {
    async lockPortrait() {},
    async lockLandscape() {},
    async unlock() {},
    // The browser's chrome is the user's own; fullscreen is the web player's
    // equivalent and it is driven from the player page, not here.
    async hideBars() {},
    async showBars() {},
};
