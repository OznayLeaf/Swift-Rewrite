import type { MediaKind, NavRoute, Tab } from './nav';

/**
 * URL mapping for the web shell (architecture.md 7.6). Pure functions, so the
 * round trip is unit-tested instead of clicked through.
 *
 *   /                                   Home
 *   /discover[?q=text]                  Discover
 *   /settings                           Settings
 *   /movie/550  ·  /tv/1399[?tab=episodes&s=2]   Detail
 *   /watch/movie/550 · /watch/tv/1399/1/1        Player
 */
export const HOME_ROUTE: NavRoute = { tab: 'home', query: '', detail: null, player: null };

const TABS: readonly string[] = ['home', 'discover', 'settings'];

function positiveInt(value: string | undefined): number | null {
    if (!value) return null;
    if (!/^\d+$/.test(value)) return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function kindOf(value: string | undefined): MediaKind | null {
    return value === 'movie' || value === 'tv' ? value : null;
}

export function queryFrom(search: string): string {
    if (!search) return '';
    const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    return params.get('q') ?? '';
}

/** Unknown paths fall back to Home (7.6). */
export function parseRoute(pathname: string, search = ''): NavRoute {
    const segments = pathname.split('/').filter((segment) => segment.length > 0);
    const [first, second, third, fourth, fifth] = segments;
    const query = queryFrom(search);

    if (segments.length === 0) return { ...HOME_ROUTE, query };

    if (segments.length === 1) {
        if (first === 'discover') return { tab: 'discover', query, detail: null, player: null };
        if (first === 'settings') return { tab: 'settings', query: '', detail: null, player: null };
        return { ...HOME_ROUTE, query };
    }

    if (segments.length === 2) {
        const kind = kindOf(first);
        const id = positiveInt(second);
        if (kind && id) {
            const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
            const tab = params.get('tab');
            const detail: NavRoute['detail'] = {
                kind,
                id,
                ...(tab === 'episodes' || tab === 'about' ? { startTab: tab } : {}),
            };
            return { tab: 'home', query: '', detail, player: null };
        }
        return { ...HOME_ROUTE, query };
    }

    if (first === 'watch') {
        const kind = kindOf(second);
        const id = positiveInt(third);
        if (kind === 'movie' && id) {
            return { tab: 'home', query: '', detail: null, player: { kind, id } };
        }
        if (kind === 'tv' && id) {
            const season = positiveInt(fourth);
            const episode = positiveInt(fifth);
            if (season && episode) {
                return { tab: 'home', query: '', detail: null, player: { kind, id, season, episode } };
            }
        }
    }

    return { ...HOME_ROUTE, query };
}

export function pathForRoute(route: NavRoute): string {
    if (route.player) {
        const { kind, id, season, episode } = route.player;
        if (kind === 'tv' && season && episode) return `/watch/tv/${id}/${season}/${episode}`;
        return `/watch/${kind}/${id}`;
    }
    if (route.detail) {
        const params = new URLSearchParams();
        if (route.detail.startTab && route.detail.startTab !== 'about') params.set('tab', route.detail.startTab);
        const suffix = params.toString();
        return `/${route.detail.kind}/${route.detail.id}${suffix ? `?${suffix}` : ''}`;
    }
    if (route.tab === 'discover') {
        const trimmed = route.query.trim();
        return trimmed ? `/discover?q=${encodeURIComponent(trimmed)}` : '/discover';
    }
    if (route.tab === 'settings') return '/settings';
    return '/';
}

/**
 * A tab-only route replaces the current history entry instead of stacking one,
 * so switching Home/Discovers/Settings does not fill the Back button (7.6).
 */
export function isTabOnly(route: NavRoute): boolean {
    return route.detail === null && route.player === null;
}

export function titleFor(route: NavRoute): string {
    if (route.player) return 'Swift · Player';
    if (route.detail) return 'Swift · Detail';
    if (route.tab === 'discover') return 'Swift · Discover';
    if (route.tab === 'settings') return 'Swift · Settings';
    return 'Swift';
}

export function isTab(value: string): value is Tab {
    return TABS.includes(value);
}
