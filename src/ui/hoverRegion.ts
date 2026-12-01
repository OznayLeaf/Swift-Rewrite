import type { HoverRegion } from './hoverRegion.types';

const NONE: HoverRegion = { hovered: false, handlers: {} };

/**
 * Native has no hover: a finger is either down or away, and a connected mouse on
 * a tablet is out of scope (25.5). Returning the same frozen object keeps this
 * free of state and effects on Android.
 */
export function useHoverRegion(): HoverRegion {
    return NONE;
}
