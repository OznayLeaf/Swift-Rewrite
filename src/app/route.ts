import type { MediaKind, NavRoute } from './nav';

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

/**
 * Deployment base (Phase 11): GitHub Pages serves this project site under
 * `/Swift-Rewrite`, while local dev and the Android app live at the root.
 * Detection is by the actual URL, so both work from one build of the router:
 * paths under the base parse as if the base were not there, and generated
 * paths carry it again when the current location has it.
 */
export const WEB_BASE = '/Swift-Rewrite';

export function detectBase(pathname: string): string {
    return pathname === WEB_BASE || pathname.startsWith(`${WEB_BASE}/`) ? WEB_BASE : '';
}

function stripBase(pathname: string): string {
    const base = detectBase(pathname);
    if (!base) return pathname;
    const rest = pathname.slice(base.length);
    return rest === '' ? '/' : rest;
}

function positiveInt(value: string | undefined): number | null {
    if (!value) return null;
    if (!/^\d+$/.test(value)) return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function kindOf(value: string | undefined): MediaKind | null {
    return value === 'movie' || value === 'tv' ? value : null;
}

function queryFrom(search: string): string {
    if (!search) return '';
    const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    return params.get('q') ?? '';
}

/** Unknown paths fall back to Home (7.6). */
export function parseRoute(pathname: string, search = ''): NavRoute {
    const segments = stripBase(pathname)
        .split('/')
        .filter((segment) => segment.length > 0);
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

export function pathForRoute(route: NavRoute, base = ''): string {
    let path: string;
    if (route.player) {
        const { kind, id, season, episode } = route.player;
        if (kind === 'tv' && season && episode) path = `/watch/tv/${id}/${season}/${episode}`;
        else path = `/watch/${kind}/${id}`;
    } else if (route.detail) {
        const params = new URLSearchParams();
        if (route.detail.startTab && route.detail.startTab !== 'about') params.set('tab', route.detail.startTab);
        const suffix = params.toString();
        path = `/${route.detail.kind}/${route.detail.id}${suffix ? `?${suffix}` : ''}`;
    } else if (route.tab === 'discover') {
        const trimmed = route.query.trim();
        path = trimmed ? `/discover?q=${encodeURIComponent(trimmed)}` : '/discover';
    } else if (route.tab === 'settings') {
        path = '/settings';
    } else {
        path = '/';
    }
    return base ? (path === '/' ? `${base}/` : `${base}${path}`) : path;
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
