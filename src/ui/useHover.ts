import { useCallback, useState } from 'react';

import { useInputMode } from '../theme/useInputMode';

/**
 * Hover state for a control (architecture.md 25.5): mouse only, so nothing can
 * stick on a touch screen after a tap. Spread the returned handlers onto the
 * Pressable; `hovered` is always false on touch, which means the same component
 * keeps a single visual path.
 */
export interface HoverHandlers {
    onHoverIn?: () => void;
    onHoverOut?: () => void;
}

export function useHover(): HoverHandlers & { hovered: boolean } {
    const mouse = useInputMode() === 'mouse';
    const [hovered, setHovered] = useState(false);
    const onHoverIn = useCallback(() => setHovered(true), []);
    const onHoverOut = useCallback(() => setHovered(false), []);

    if (!mouse) return { hovered: false };
    return { hovered, onHoverIn, onHoverOut };
}
