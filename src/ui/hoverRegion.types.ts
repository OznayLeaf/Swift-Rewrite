/**
 * Shared contract for a hover region (25.5).
 *
 * A region is the *area* a pointer is over — the hero card, a whole shelf —
 * rather than a single control. React Native Web's `Pressable` hover is
 * exclusive: entering a nested `Pressable` ends the parent's hover, which is
 * why a hero wrapped in one never reported the pointer resting on its artwork.
 * Pointer enter/leave on the region's own view has no such rule.
 *
 * The two implementations live in `hoverRegion.ts` (native, where a finger has
 * no hover state) and `hoverRegion.web.ts` (pointer events), per 3.1.
 */
export interface HoverHandlers {
    onPointerEnter?: () => void;
    onPointerLeave?: () => void;
}

export interface HoverRegion {
    hovered: boolean;
    /** Spread onto the region's `View`. */
    handlers: HoverHandlers;
}
