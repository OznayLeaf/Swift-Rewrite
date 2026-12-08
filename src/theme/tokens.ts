/**
 * Design tokens (architecture.md 6.1), copied from the reference app's
 * `reference/Swift/ui/theme.slint` so the two look identical.
 *
 * The app ships dark only. The light palette stays here for parity with the
 * original tokens; there is no theme switch.
 */

import { Platform } from 'react-native';

export const dark = {
    bg: '#0A0A0C',
    surface: '#16161B',
    surfaceElevated: '#23232B',
    separator: '#26262E',
    textPrimary: '#FFFFFF',
    textSecondary: '#9C9CA6',
    accent: '#0A84FF',
    star: '#FFC83D',
} as const;

export const light = {
    bg: '#FFFFFF',
    surface: '#F2F2F7',
    surfaceElevated: '#FFFFFF',
    separator: '#E3E3E8',
    textPrimary: '#0A0A0C',
    textSecondary: '#6C6C74',
} as const;

export type Palette = typeof dark;

export const palette: Palette = dark;

export const radius = {
    card: 16,
    hero: 24,
    sheet: 26,
    button: 999,
    pill: 999,
} as const;

export const space = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 24, 6: 32 } as const;

export const font = {
    largeTitle: 34,
    title: 22,
    section: 20,
    body: 16,
    caption: 13,
    micro: 11,
} as const;

export const weight = { bold: '700', semibold: '600', regular: '400' } as const;

/** Every primary pill is 48 high; every round control beside a title is 46. */
export const size = { pillHeight: 48, control: 46 } as const;

/** Durations collapse to 0 when Settings > Animations is off (6.1). */
export function motion(on: boolean) {
    return { fast: on ? 160 : 0, slow: on ? 260 : 0, hero: on ? 420 : 0 };
}

export type Motion = ReturnType<typeof motion>;

export const scrim = {
    /**
     * 0%, 58%, 100%.
     *
     * The reference's near-opaque scrim (67 %, 93 %, 98 % black), kept dark
     * at the user's request: the page sits close to black behind its rows,
     * with only the artwork's bright core showing through.
     */
    backdrop: ['#0A0A0CAB', '#0A0A0CEE', '#0A0A0CFA'],
    /** 6%, 46%, 82% */
    hero: ['#0A0A0C00', '#0A0A0C99', '#0A0A0C'],
    /** 0%, 58%, 100% */
    tabFade: ['#0A0A0C00', '#0A0A0CD9', '#0A0A0CF7'],
} as const;

/**
 * Sheet, tab-bar and sidebar surfaces read the backdrop through them (6.4).
 *
 * A desktop window is all glass: the floating panels read through at 66-84 %
 * instead of the native tab bar's near-opaque 95 %, so the artwork behind the
 * shell stays visible while every label still clears 4.5:1 over the blurred
 * backdrop. Native keeps the reference alphas exactly, so the Android tab bar
 * does not change.
 */
const nativeGlass = {
    tabBar: '#141419F2',
    tabBarBorder: '#FFFFFF24',
    tabCapsule: '#FFFFFF14',
    sheet: '#0F0F13',
    nav: '#0F0F13',
    navHover: '#FFFFFF0D',
    navCapsule: '#FFFFFF14',
    /** 1 px hairline on the sheet and the popover. */
    border: '#FFFFFF1F',
} as const;

const webGlass = {
    tabBar: '#141419A8',
    tabBarBorder: '#FFFFFF33',
    tabCapsule: '#FFFFFF1F',
    sheet: '#101015D6',
    nav: '#101015B8',
    navHover: '#FFFFFF1A',
    navCapsule: '#FFFFFF24',
    border: '#FFFFFF33',
} as const;

export const glass = Platform.OS === 'web' ? webGlass : nativeGlass;

/**
 * The picker and filter windows (6.4, 14.6, 18): a dark grey card at 75 %,
 * frosted over whatever is behind it. The compact filter window keeps the
 * reference's bottom sheet place and size and only takes this surface.
 */
export const floating = {
    surface: '#1B1B21BF',
} as const;

/**
 * The native driver is Android/iOS only; on the web it warns and falls back to
 * JS, so every animation passes this instead of a literal `true`.
 */
export const NATIVE_DRIVER = Platform.OS !== 'web';
