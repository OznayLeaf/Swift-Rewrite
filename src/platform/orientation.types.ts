/**
 * Orientation and system bars (architecture.md 7.3, 25.1).
 *
 * Android pins portrait at runtime and the player rotates into landscape; the
 * web has no equivalent (the player is a full-viewport container, 26.2), so its
 * adapter is a no-op with the same contract.
 */
export type OrientationApi = {
    lockPortrait(): Promise<void>;
    lockLandscape(): Promise<void>;
    unlock(): Promise<void>;
    /** Immersive mode for the player: status + navigation bars hidden (7.3). */
    hideBars(): Promise<void>;
    /** Restore the bars the player hid. */
    showBars(): Promise<void>;
};
