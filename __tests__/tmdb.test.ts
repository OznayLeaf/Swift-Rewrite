import { createTmdbClient } from '../src/data/tmdb/client';
import { LIST_TTL_MS } from '../src/data/tmdb/defaults';
import { TmdbError, userMessage } from '../src/data/tmdb/errors';
import { formatDate, movieCertification, parseDetail, parseList, tvCertification } from '../src/data/tmdb/mapping';
import { cacheKey, regionalPopular, todayIso } from '../src/data/tmdb/requests';
import { createMemoryKv } from '../src/storage/memoryKv';

const response = (body: unknown, status = 200): Response =>
    ({
        ok: status >= 200 && status < 300,
        status,
        headers: { get: () => null },
        text: async () => JSON.stringify(body),
        json: async () => body,
    }) as unknown as Response;

const item = (overrides: Record<string, unknown> = {}) => ({
    id: 1,
    title: 'A',
    poster_path: '/a.jpg',
    release_date: '2020-01-01',
    vote_average: 7.5,
    vote_count: 1000,
    popularity: 10,
    genre_ids: [28],
    original_language: 'en',
    ...overrides,
});

describe('cache keys', () => {
    it('ignores parameter order and depends on the page', () => {
        const one = {
            path: 'discover/movie',
            params: { region: 'US', 'vote_count.gte': 150, 'vote_average.gte': '7.0' },
        };
        const two = {
            path: 'discover/movie',
            params: { 'vote_average.gte': '7.0', 'vote_count.gte': 150, region: 'US' },
        };
        expect(cacheKey(one)).toBe(cacheKey(two));
        expect(cacheKey(one, 1)).not.toBe(cacheKey(one, 2));
        expect(cacheKey(one, 3)).toContain('page=3');
        expect(cacheKey(regionalPopular('tv', 'GB', 7, '2026-11-30'))).toContain('first_air_date.lte=2026-11-30');
    });

    it('formats today as a local calendar date', () => {
        expect(todayIso(new Date(2026, 6, 31))).toBe('2026-07-31');
    });
});

describe('mapping', () => {
    it('drops items without a poster and items with an unparseable date', () => {
        const page = parseList(
            {
                total_pages: 4,
                results: [
                    item({ id: 1 }),
                    item({ id: 2, poster_path: null }),
                    item({ id: 3, release_date: '2020-13-45' }),
                    item({ id: 4, release_date: '' }),
                    item({ id: 5, release_date: '2026-02-31' }),
                ],
            },
            'movie',
        );
        expect(page.totalPages).toBe(4);
        expect(page.titles.map((title) => title.id)).toEqual([1, 4]);
        expect(page.titles[1]?.year).toBeNull();
        expect(page.titles[1]?.releaseDate).toBeNull();
    });

    it('chooses the US theatrical certification first', () => {
        expect(
            movieCertification({
                results: [
                    { iso_3166_1: 'GB', release_dates: [{ type: 3, certification: '15' }] },
                    {
                        iso_3166_1: 'US',
                        release_dates: [
                            { type: 5, certification: 'R' },
                            { type: 3, certification: 'PG-13' },
                        ],
                    },
                ],
            }),
        ).toBe('PG-13');
        expect(
            movieCertification({ results: [{ iso_3166_1: 'US', release_dates: [{ type: 5, certification: 'R' }] }] }),
        ).toBe('R');
        expect(
            movieCertification({
                results: [
                    { iso_3166_1: 'US', release_dates: [{ type: 3, certification: '' }] },
                    { iso_3166_1: 'FR', release_dates: [{ type: 3, certification: '12' }] },
                ],
            }),
        ).toBe('12');
        expect(movieCertification(null)).toBeNull();
    });

    it('chooses the US content rating for a show', () => {
        expect(
            tvCertification({
                results: [
                    { iso_3166_1: 'GB', rating: '15' },
                    { iso_3166_1: 'US', rating: 'TV-MA' },
                ],
            }),
        ).toBe('TV-MA');
        expect(tvCertification({ results: [] })).toBeNull();
    });

    it('formats dates and refuses bad ones', () => {
        expect(formatDate('2026-07-31')).toBe('31 Jul 2026');
        expect(formatDate('2026-01-05')).toBe('5 Jan 2026');
        expect(formatDate('')).toBe('');
        expect(formatDate(null)).toBe('');
        expect(formatDate('2026-13-01')).toBe('');
        expect(formatDate('2026-02-31')).toBe('');
        expect(formatDate('31/07/2026')).toBe('');
    });

    it('parses a detail with runtime, genres, certification and specials first', () => {
        const detail = parseDetail(
            {
                id: 603,
                title: 'The Matrix',
                poster_path: '/m.jpg',
                release_date: '1999-03-31',
                runtime: 136,
                genres: [{ name: 'Action' }, { name: 'Science Fiction' }],
                imdb_id: 'tt0133093',
                vote_average: 8.2,
                vote_count: 24000,
                popularity: 30,
                genre_ids: [28],
                original_language: 'en',
                release_dates: { results: [{ iso_3166_1: 'US', release_dates: [{ type: 3, certification: 'R' }] }] },
            },
            'movie',
        );
        expect(detail?.runtimeMinutes).toBe(136);
        expect(detail?.genres).toEqual(['Action', 'Science Fiction']);
        expect(detail?.certification).toBe('R');
        expect(detail?.title.certification).toBe('R');
        expect(detail?.imdbId).toBe('tt0133093');
        expect(detail?.released).toBe('1999-03-31');

        const show = parseDetail(
            {
                id: 1399,
                name: 'Game of Thrones',
                poster_path: '/g.jpg',
                first_air_date: '2011-04-17',
                episode_run_time: [57],
                genres: [{ name: 'Drama' }],
                seasons: [
                    { season_number: 1, name: 'Season 1', episode_count: 10 },
                    { season_number: 0, name: 'Specials', episode_count: 2 },
                ],
                vote_average: 8.4,
                vote_count: 22000,
                popularity: 40,
                genre_ids: [18],
                original_language: 'en',
                content_ratings: { results: [{ iso_3166_1: 'US', rating: 'TV-MA' }] },
            },
            'tv',
        );
        expect(show?.seasons.map((season) => season.number)).toEqual([0, 1]);
        expect(show?.runtimeMinutes).toBe(57);
    });
});

describe('client', () => {
    let now = 1_000_000;
    const kv = createMemoryKv();
    const fetcher = jest.fn();
    const client = createTmdbClient({
        kv,
        fetch: fetcher as unknown as typeof fetch,
        now: () => now,
        cacheLimit: 10,
    });
    const request = regionalPopular('movie', 'US', 7, '2026-11-30');

    beforeEach(() => {
        jest.setTimeout(20_000);
        now = 1_000_000;
        fetcher.mockReset();
    });

    it('sends the bearer token and language, and caches the body', async () => {
        fetcher.mockResolvedValueOnce(response({ total_pages: 2, results: [item({ id: 1 })] }));
        const page = await client.list(request, 1);
        expect(page.titles.map((title) => title.id)).toEqual([1]);
        expect(page.totalPages).toBe(2);

        const [url, init] = fetcher.mock.calls[0] as [string, RequestInit];
        expect(url).toContain('language=en-US');
        expect(init.headers).toEqual(expect.objectContaining({ Accept: 'application/json' }));

        await client.list(request, 1);
        expect(fetcher).toHaveBeenCalledTimes(1);
        expect(kv.keys('tmdb:')).toHaveLength(1);
    });

    it('serves the stale body offline and keeps its real age', async () => {
        fetcher.mockReset();
        fetcher.mockResolvedValueOnce(response({ total_pages: 1, results: [item({ id: 1 })] }));
        const first = await client.list(request, 3);
        expect(first.titles).toHaveLength(1);

        now += LIST_TTL_MS + 1000;
        fetcher.mockRejectedValue(new Error('offline'));
        const offline = await client.list(request, 3);
        expect(offline.titles.map((title) => title.id)).toEqual([1]);

        now += 1000;
        fetcher.mockReset();
        fetcher.mockResolvedValueOnce(response({ total_pages: 1, results: [item({ id: 9 })] }));
        const fresh = await client.list(request, 3);
        expect(fresh.titles.map((title) => title.id)).toEqual([9]);
    });

    it('retries a 5xx once and then succeeds', async () => {
        fetcher.mockReset();
        fetcher
            .mockResolvedValueOnce(response({}, 500))
            .mockResolvedValueOnce(response({ total_pages: 1, results: [item({ id: 5 })] }));
        const page = await client.list(request, 7);
        expect(page.titles.map((title) => title.id)).toEqual([5]);
        expect(fetcher).toHaveBeenCalledTimes(2);
    });

    it('maps a rejected request to a user message', async () => {
        fetcher.mockReset();
        fetcher.mockResolvedValue(response({}, 401));
        await expect(client.list(request, 9)).rejects.toBeInstanceOf(TmdbError);
        await client.list(request, 9).catch((error: unknown) => {
            expect(userMessage(error)).toBe('TMDb rejected the request.');
        });
    });

    it('evicts the oldest disk entries beyond the limit', async () => {
        const localKv = createMemoryKv();
        const localFetch = jest.fn(async (url: string) => {
            const page = Number(new URL(url).searchParams.get('page'));
            return response({ total_pages: 9, results: [item({ id: page })] });
        });
        let clock = 1_000_000;
        const small = createTmdbClient({
            kv: localKv,
            fetch: localFetch as unknown as typeof fetch,
            now: () => clock,
            cacheLimit: 2,
        });
        await small.list(request, 1);
        clock += 10;
        await small.list(request, 2);
        clock += 10;
        await small.list(request, 3);
        expect(localKv.keys('tmdb:')).toHaveLength(2);
    });

    it('serves a fetched body even when the disk write throws', async () => {
        // A full disk (or a KV that rejects a write) must not turn a body the
        // network just returned into a failed request: the memory copy has it.
        const base = createMemoryKv();
        const throwing: typeof base = {
            ...base,
            set: () => {
                throw new Error('quota exceeded');
            },
        };
        const localFetch = jest.fn(async () => response({ total_pages: 1, results: [item({ id: 42 })] }));
        const fragile = createTmdbClient({
            kv: throwing,
            fetch: localFetch as unknown as typeof fetch,
            now: () => 1_000_000,
            cacheLimit: 10,
        });
        const page = await fragile.list(request, 1);
        expect(page.titles.map((title) => title.id)).toEqual([42]);
    });

    it('caches the IMDb id for 30 days', async () => {
        fetcher.mockReset();
        fetcher.mockResolvedValue(response({ imdb_id: 'tt0137523' }));
        expect(await client.externalId('movie', 550)).toBe('tt0137523');
        expect(await client.externalId('movie', 550)).toBe('tt0137523');
        expect(fetcher).toHaveBeenCalledTimes(1);
        expect(kv.keys('imdbid:')).toEqual(['imdbid:movie:550']);
    });
});
