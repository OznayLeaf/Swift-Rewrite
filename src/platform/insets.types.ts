/**
 * Safe-area insets (architecture.md 6.2, 25.6).
 *
 * One shape for both platforms, so every component's math is shared:
 * `safeTop/Bottom/Left/Right`. Native reads the context provider; web measures
 * `env(safe-area-inset-*)` through a hidden element (see `insets.web.ts`).
 */
export interface Insets {
    top: number;
    right: number;
    bottom: number;
    left: number;
}

export const ZERO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/** How long the insets keep re-publishing after an orientation change (6.2). */
export const SETTLE_MS = 600;
