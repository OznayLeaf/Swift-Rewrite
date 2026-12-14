import Svg, { Path } from 'react-native-svg';

/**
 * Icons (architecture.md 6.3): `react-native-svg` paths on a 24x24 viewBox,
 * stroke-based with round caps unless the glyph is filled. The path strings are
 * the reference app's own (`ui/components/icons.slint`), so nothing depends on an
 * emoji or an icon font being present.
 */
export const GLYPHS = {
    home: 'M3 10.6 L12 3.2 L21 10.6 L21 21 L14.6 21 L14.6 14.4 L9.4 14.4 L9.4 21 L3 21 Z',
    search: 'M10.6 3 a7.6 7.6 0 1 0 0 15.2 a7.6 7.6 0 1 0 0 -15.2 Z M16.4 16.4 L21 21',
    // A real cog: eight trapezoidal teeth on a 6.6 valley radius with arcs
    // between them, and a counter-clockwise hub, so `filled` leaves its hole.
    settings:
        'M9.85 5.76 L10.37 2.24 L13.63 2.24 L14.15 5.76 A6.6 6.6 0 0 1 14.89 6.07 L17.75 3.94 L20.06 6.25 L17.93 9.11 A6.6 6.6 0 0 1 18.24 9.85 L21.76 10.37 L21.76 13.63 L18.24 14.15 A6.6 6.6 0 0 1 17.93 14.89 L20.06 17.75 L17.75 20.06 L14.89 17.93 A6.6 6.6 0 0 1 14.15 18.24 L13.63 21.76 L10.37 21.76 L9.85 18.24 A6.6 6.6 0 0 1 9.11 17.93 L6.25 20.06 L3.94 17.75 L6.07 14.89 A6.6 6.6 0 0 1 5.76 14.15 L2.24 13.63 L2.24 10.37 L5.76 9.85 A6.6 6.6 0 0 1 6.07 9.11 L3.94 6.25 L6.25 3.94 L9.11 6.07 A6.6 6.6 0 0 1 9.85 5.76 Z M12 8.6 A3.4 3.4 0 1 0 12 15.4 A3.4 3.4 0 1 0 12 8.6 Z',
    back: 'M15 4 L7 12 L15 20',
    // The same chevron, mirrored, for the hero and shelf paging controls (25.3).
    chevronLeft: 'M15 4 L7 12 L15 20',
    chevronRight: 'M9 4 L17 12 L9 20',
    close: 'M7 7 L17 17 M17 7 L7 17',
    // The picked row in a settings or player menu (18).
    check: 'M5 12.5 L9.6 17 L19 7',
    star: 'M12 2.5 L14.9 9 L22 9.8 L16.7 14.5 L18.2 21.5 L12 18 L5.8 21.5 L7.3 14.5 L2 9.8 L9.1 9 Z',
    eye: 'M12 5 C16.4 5 20.3 8 22 12 C20.3 16 16.4 19 12 19 C7.6 19 3.7 16 2 12 C3.7 8 7.6 5 12 5 Z M12 8.6 a3.4 3.4 0 1 0 0 6.8 a3.4 3.4 0 1 0 0 -6.8 Z',
    filter: 'M4 7 h9 M17 7 h3 M4 17 h4 M12 17 h8 M15 4.5 v5 M8 14.5 v5',
    download: 'M12 4 V14 M7.5 10 L12 14.5 L16.5 10 M5 19 H19',
    // iOS instructions (27.2): Safari's share control and the Add to Home Screen
    // row's plus-in-a-square.
    share: 'M12 15 V3.5 M8 7.5 L12 3.5 L16 7.5 M6 10 H4 V21 H20 V10 H18',
    plusSquare: 'M5 5 H19 V19 H5 Z M12 9 V15 M9 12 H15',
    // Save (6.3): outlined on the pill, filled when the title is in Watch Later.
    bookmark: 'M7 3 h10 v18 l-5 -4 -5 4 Z',
    play: 'M 0 0 L 14 8 L 0 16 Z',
    // Player transport (17.11): two bars, one bar for pause, an open ring with a
    // head pointing into the gap for each skip, and the triangle-plus-bar Next.
    pause: 'M9 5 V19 M15 5 V19',
    // Circular-arrow glyphs fully inside the 24x24 box (Lucide rotate-ccw/cw shapes):
    // the old paths drew the arrowhead at y<1, outside the viewBox.
    skipBack: 'M3 12 a9 9 0 1 0 9 -9 a9.75 9.75 0 0 0 -6.74 2.74 L3 8 M3 3 v5 h5',
    skipForward: 'M21 12 a9 9 0 1 1 -9 -9 a9.75 9.75 0 0 1 6.74 2.74 L21 8 M21 3 v5 h-5',
    next: 'M6 5 L15 12 L6 19 Z M18 5 V19 Z',
    previous: 'M18 5 L9 12 L18 19 Z M6 5 V19 Z',
    // Lock (17.11, F42): a closed shackle over a body; the open one lifts
    // the shackle's left leg so the two read differently at 24 px.
    lock: 'M7 10.5 V7 a5 5 0 0 1 10 0 V10.5 M5.5 10.5 H18.5 V20.5 H5.5 Z',
    unlock: 'M7 10.5 V7 a5 5 0 0 1 9.6 -2 M5.5 10.5 H18.5 V20.5 H5.5 Z',
    // Picture size (F42): fit is the plain square, crop a diagonal opened at
    // both ends, stretch the same idea horizontally.
    fit: 'M5 5 H19 V19 H5 Z',
    crop: 'M6.5 6.5 L17.5 17.5 M12.5 17.5 H17.5 V12.5 M6.5 11.5 V6.5 H11.5',
    stretch: 'M4 12 H20 M7.5 8.5 L4 12 L7.5 15.5 M16.5 8.5 L20 12 L16.5 15.5',
    // Volume (26.3): a speaker with two arcs, and the same with an X.
    volume: 'M4 10 V14 H8 L13 18 V6 L8 10 Z M16 9.5 a4 4 0 0 1 0 5 M18.5 7 a7.5 7.5 0 0 1 0 10',
    mute: 'M4 10 V14 H8 L13 18 V6 L8 10 Z M16.5 9.5 L21.5 14.5 M21.5 9.5 L16.5 14.5',
    fullscreen: 'M4 9 V4 H9 M15 4 H20 V9 M20 15 V20 H15 M9 20 H4 V15',
    fullscreenExit: 'M9 4 V9 H4 M20 9 H15 V4 M15 20 V15 H20 M4 15 H9 V20',
    // The Audio, Subtitles and Quality menus as glyphs on a compact row (17.11).
    audio: 'M3 12 h2 M8 8 v8 M12 5.5 v13 M16 9 v6 M20 10.5 v3',
    subtitles: 'M4 5 H20 V17 H12 L8 21 V17 H4 Z M8 10 H16 M8 13 H13',
    // Three slider rows with vertical knobs: clean straight lines and ticks,
    // replacing the old degenerate near-zero arcs that rendered as blobs.
    quality: 'M3 7 H21 M3 12 H21 M3 17 H21 M8 4.5 V9.5 M15.5 9.5 V14.5 M6 14.5 V19.5',
} as const;

export type IconName = keyof typeof GLYPHS;

/** `play` is drawn in its own 14x16 space; every other glyph is 24x24. */
const VIEW_BOX: Partial<Record<IconName, string>> = { play: '0 0 14 16' };
const FILLED: ReadonlySet<IconName> = new Set<IconName>(['star', 'eye', 'play', 'next', 'previous']);

export interface IconProps {
    glyph: IconName;
    size?: number;
    color?: string;
    strokeWidth?: number;
    /** Force fill (or stroke) instead of the glyph's default. */
    filled?: boolean;
}

export function Icon({ glyph, size = 24, color = '#FFFFFF', strokeWidth = 1.7, filled }: IconProps) {
    const isFilled = filled ?? FILLED.has(glyph);
    return (
        // No accessibility props here: react-native-svg forwards them to the DOM
        // <svg> and React warns. The glyph is decorative — the button around it
        // carries the label.
        <Svg width={size} height={size} viewBox={VIEW_BOX[glyph] ?? '0 0 24 24'}>
            {/*
             * Fill *and* stroke when filled, like the reference: filling alone
             * turns the search glyph into a plain dot because its handle is an
             * unfilled line.
             */}
            <Path
                d={GLYPHS[glyph]}
                fill={isFilled ? color : 'none'}
                fillRule={glyph === 'eye' ? 'evenodd' : 'nonzero'}
                stroke={color}
                strokeWidth={strokeWidth}
                strokeLinecap="round"
                strokeLinejoin="round"
            />
        </Svg>
    );
}
