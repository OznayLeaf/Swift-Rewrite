import { useMemo, useState } from 'react';

import { useInputMode } from '../theme/useInputMode';
import type { HoverHandlers, HoverRegion } from './hoverRegion.types';

/**
 * Pointer enter/leave on the region's own view (25.5). Entering a descendant
 * still fires `pointerenter` on the ancestors and does not end the region's
 * hover, so a card's own effects and the shelf's chevrons can coexist.
 *
 * A touch window gets no handlers at all, so nothing can stick after a tap.
 */
export function useHoverRegion(): HoverRegion {
    const mouse = useInputMode() === 'mouse';
    const [hovered, setHovered] = useState(false);

    const handlers = useMemo<HoverHandlers>(
        () =>
            mouse
                ? {
                      onPointerEnter: () => setHovered(true),
                      onPointerLeave: () => setHovered(false),
                  }
                : {},
        [mouse],
    );

    if (!mouse) return { hovered: false, handlers };
    return { hovered, handlers };
}
