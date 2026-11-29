/**
 * Design tokens (architecture.md 6.1), copied from the reference app's
 * `reference/Swift/ui/theme.slint` so the two look identical.
 *
 * The app ships dark only. The light palette stays here for parity with the
 * original tokens; there is no theme switch.
 */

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
    /** 0%, 58%, 100% */
    backdrop: ['#0A0A0CAB', '#0A0A0CEE', '#0A0A0CFA'],
    /** 6%, 46%, 82% */
    hero: ['#0A0A0C00', '#0A0A0C99', '#0A0A0C'],
    /** 0%, 58%, 100% */
    tabFade: ['#0A0A0C00', '#0A0A0CD9', '#0A0A0CF7'],
} as const;

/** Sheet and tab-bar surfaces read the backdrop through them (6.4). */
export const glass = {
    tabBar: '#141419F2',
    tabBarBorder: '#FFFFFF24',
    tabCapsule: '#FFFFFF14',
    sheet: '#0F0F13',
    nav: '#0F0F13',
    navHover: '#FFFFFF0D',
    navCapsule: '#FFFFFF14',
} as const;

export const gradientStops = (colors: readonly string[]): readonly [number, number, number] =>
    colors.length === 3 ? [0, 0.58, 1] : [0, 0.5, 1];
