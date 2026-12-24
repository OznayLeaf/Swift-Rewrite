import { HOME_ROUTE, detectBase, isTabOnly, parseRoute, pathForRoute, titleFor } from '../src/app/route';

describe('parseRoute', () => {
    it('maps the three tabs', () => {
        expect(parseRoute('/')).toMatchObject({ tab: 'home', detail: null, player: null });
        expect(parseRoute('/discover')).toMatchObject({ tab: 'discover' });
        expect(parseRoute('/settings')).toMatchObject({ tab: 'settings' });
    });

    it('keeps the search text of a Discover deep link', () => {
        expect(parseRoute('/discover', '?q=snow%20bride').query).toBe('snow bride');
    });

    it('maps Detail links, including the episode tab', () => {
        expect(parseRoute('/movie/550')).toMatchObject({ detail: { kind: 'movie', id: 550 } });
        expect(parseRoute('/tv/1399')).toMatchObject({ detail: { kind: 'tv', id: 1399 } });
        expect(parseRoute('/tv/1399', '?tab=episodes&s=2')).toMatchObject({
            detail: { kind: 'tv', id: 1399, startTab: 'episodes' },
        });
    });

    it('maps Player links for films and episodes', () => {
        expect(parseRoute('/watch/movie/550')).toMatchObject({ player: { kind: 'movie', id: 550 } });
        expect(parseRoute('/watch/tv/1399/2/3')).toMatchObject({
            player: { kind: 'tv', id: 1399, season: 2, episode: 3 },
        });
    });

    it('treats a missing season or episode as not a player route', () => {
        expect(parseRoute('/watch/tv/1399')).toMatchObject({ player: null, detail: null });
    });

    it('falls back to Home for anything unknown', () => {
        expect(parseRoute('/nope')).toEqual(HOME_ROUTE);
        expect(parseRoute('/movie/abc')).toEqual(HOME_ROUTE);
        expect(parseRoute('/movie/0')).toEqual(HOME_ROUTE);
    });

    it('ignores a trailing slash', () => {
        expect(parseRoute('/discover/')).toMatchObject({ tab: 'discover' });
    });

    it('strips the GitHub Pages base path before mapping (Phase 11)', () => {
        expect(detectBase('/Swift-Rewrite/movie/550')).toBe('/Swift-Rewrite');
        expect(detectBase('/Swift-Rewrite')).toBe('/Swift-Rewrite');
        expect(detectBase('/movie/550')).toBe('');
        expect(parseRoute('/Swift-Rewrite/')).toMatchObject({ tab: 'home', detail: null, player: null });
        expect(parseRoute('/Swift-Rewrite/discover')).toMatchObject({ tab: 'discover' });
        expect(parseRoute('/Swift-Rewrite/movie/550')).toMatchObject({ detail: { kind: 'movie', id: 550 } });
        expect(parseRoute('/Swift-Rewrite/watch/tv/1399/2/3')).toMatchObject({
            player: { kind: 'tv', id: 1399, season: 2, episode: 3 },
        });
        expect(parseRoute('/Swift-Rewrite/nope')).toEqual(HOME_ROUTE);
    });
});

describe('pathForRoute', () => {
    it('round-trips every route shape', () => {
        const urls = [
            '/',
            '/discover',
            '/discover?q=dune',
            '/settings',
            '/movie/550',
            '/tv/1399?tab=episodes',
            '/watch/movie/550',
            '/watch/tv/1399/2/3',
        ];
        for (const url of urls) {
            const [pathname, search] = url.split('?');
            const route = parseRoute(pathname ?? '/', search ? `?${search}` : '');
            expect(pathForRoute(route)).toBe(url);
        }
    });

    it('prepends the deployment base when given one', () => {
        expect(pathForRoute(HOME_ROUTE, '/Swift-Rewrite')).toBe('/Swift-Rewrite/');
        expect(pathForRoute({ tab: 'discover', query: 'dune', detail: null, player: null }, '/Swift-Rewrite')).toBe(
            '/Swift-Rewrite/discover?q=dune',
        );
        expect(
            pathForRoute(
                { tab: 'home', query: '', detail: { kind: 'movie', id: 550 }, player: null },
                '/Swift-Rewrite',
            ),
        ).toBe('/Swift-Rewrite/movie/550');
        expect(pathForRoute(HOME_ROUTE)).toBe('/');
    });

    it('trims the search text and drops an empty query', () => {
        expect(pathForRoute({ ...HOME_ROUTE, tab: 'discover', query: '  dune  ' })).toBe('/discover?q=dune');
        expect(pathForRoute({ ...HOME_ROUTE, tab: 'discover', query: '   ' })).toBe('/discover');
    });

    it('falls back to the film shape when an episode number is missing', () => {
        expect(pathForRoute({ ...HOME_ROUTE, player: { kind: 'tv', id: 1399, season: 2 } })).toBe('/watch/tv/1399');
    });

    it('does not write the default tab into the URL', () => {
        expect(pathForRoute({ ...HOME_ROUTE, detail: { kind: 'movie', id: 550, startTab: 'about' } })).toBe(
            '/movie/550',
        );
    });

    it('marks tab-only routes, which replace instead of pushing history', () => {
        expect(isTabOnly({ ...HOME_ROUTE, tab: 'settings' })).toBe(true);
        expect(isTabOnly({ ...HOME_ROUTE, detail: { kind: 'movie', id: 1 } })).toBe(false);
        expect(isTabOnly({ ...HOME_ROUTE, player: { kind: 'movie', id: 1 } })).toBe(false);
    });
});

describe('titleFor', () => {
    it('names the page in the tab title', () => {
        expect(titleFor(HOME_ROUTE)).toBe('Swift');
        expect(titleFor({ ...HOME_ROUTE, tab: 'discover' })).toBe('Swift · Discover');
        expect(titleFor({ ...HOME_ROUTE, detail: { kind: 'movie', id: 1 } })).toBe('Swift · Detail');
        expect(titleFor({ ...HOME_ROUTE, player: { kind: 'movie', id: 1 } })).toBe('Swift · Player');
    });
});
