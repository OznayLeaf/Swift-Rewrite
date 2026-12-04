import { useMemo } from 'react';
import { useWindowDimensions } from 'react-native';

import { useNav } from '../app/nav';
import { useSettledInsets } from '../platform/insets';
import type { Insets } from '../platform/insets.types';
import { useInputMode, type InputMode } from './useInputMode';

/**
 * Responsive layout (architecture.md 25.1). Breakpoints are measured on the
 * **window** width in dp / CSS px, not on the device, and they update live: a
 * desktop window resize re-renders with a new breakpoint without remounting.
 */
export type Breakpoint = 'compact' | 'medium' | 'expanded' | 'large';

export const BP = { medium: 600, expanded: 1024, large: 1440 } as const;

export function breakpointFor(width: number): Breakpoint {
    if (width >= BP.large) return 'large';
    if (width >= BP.expanded) return 'expanded';
    if (width >= BP.medium) return 'medium';
    return 'compact';
}

export interface BreakpointMetrics {
    /** Page gutter: the space between the window edge and content. */
    gutter: number;
    shelfCardW: number;
    shelfCardH: number;
    heroH: number;
    /** 0 means the content may use the whole window. */
    maxContent: number;
    /**
     * The horizontal space the navigation owns: 0 for the floating tab bar, 90
     * for the floating sidebar (75 wide, 12 from the window edge, plus air).
     */
    navWidth: number;
}

export const METRICS: Record<Breakpoint, BreakpointMetrics> = {
    compact: { gutter: 16, shelfCardW: 132, shelfCardH: 246, heroH: 384, maxContent: 0, navWidth: 0 },
    medium: { gutter: 24, shelfCardW: 148, shelfCardH: 270, heroH: 440, maxContent: 0, navWidth: 90 },
    expanded: { gutter: 32, shelfCardW: 168, shelfCardH: 304, heroH: 520, maxContent: 0, navWidth: 90 },
    large: { gutter: 40, shelfCardW: 184, shelfCardH: 328, heroH: 560, maxContent: 0, navWidth: 90 },
};

/**
 * The content width inside the window: capped by `maxContent` and centred.
 * `navWidth` is the *effective* nav space, so a page covering the navigation
 * gets the whole window instead of a strip beside a bar that is not there.
 */
export function contentWidth(bp: Breakpoint, width: number, navWidth = METRICS[bp].navWidth): number {
    const { maxContent } = METRICS[bp];
    const available = Math.max(0, width - navWidth);
    return maxContent > 0 ? Math.min(available, maxContent) : available;
}

/**
 * Discover grid columns (25.3):
 * `clamp(2, floor((contentWidth - 2*gutter + gap) / (minCard + gap)), 8)`,
 * with a fixed two columns on compact.
 */
export function gridColumns(bp: Breakpoint, width: number): number {
    if (bp === 'compact') return 2;
    const { gutter } = METRICS[bp];
    const gap = bp === 'expanded' || bp === 'large' ? 16 : 12;
    const minCard = 150;
    const inner = contentWidth(bp, width) - 2 * gutter;
    const columns = Math.floor((inner + gap) / (minCard + gap));
    return Math.min(8, Math.max(2, columns));
}

export interface Layout extends BreakpointMetrics {
    bp: Breakpoint;
    isCompact: boolean;
    columns: number;
    width: number;
    height: number;
    /** The window width minus the navigation, capped by `maxContent`. */
    contentWidth: number;
    /**
     * False while Detail or the Player covers the window: both are full-bleed,
     * no navigation shows over them, and `navWidth` is 0 then (25.2).
     */
    navVisible: boolean;
    inputMode: InputMode;
    safe: Insets;
}

export type LayoutMetrics = Omit<Layout, 'width' | 'height' | 'contentWidth' | 'inputMode' | 'safe' | 'navVisible'>;

export function metricsFor(bp: Breakpoint, width: number): LayoutMetrics {
    return { ...METRICS[bp], bp, isCompact: bp === 'compact', columns: gridColumns(bp, width) };
}

/**
 * The layout every component reads. The object keeps its identity between
 * renders that do not change the window, the breakpoint, the pointer or the safe
 * areas, so a page wrapped in `memo` skips a tab switch it is not part of.
 */
export function useLayout(): Layout {
    const { width, height } = useWindowDimensions();
    const inputMode = useInputMode();
    const { top, right, bottom, left } = useSettledInsets();
    // Detail and the Player cover the window, navigation included (25.2), so the
    // layout they read reports the whole window as their content area.
    const covered = useNav((state) => state.detail !== null || state.player !== null);

    return useMemo(() => {
        const bp = breakpointFor(width);
        const navWidth = covered ? 0 : METRICS[bp].navWidth;
        return {
            ...metricsFor(bp, width),
            navWidth,
            navVisible: !covered,
            width,
            height,
            contentWidth: contentWidth(bp, width, navWidth),
            inputMode,
            safe: { top, right, bottom, left },
        };
    }, [width, height, inputMode, top, right, bottom, left, covered]);
}
