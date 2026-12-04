import type { Title } from '../src/data/models';
import type { RankConfig } from '../src/data/recommend';
import type { MatureFilter } from '../src/data/mature';
import type { TmdbClient } from '../src/data/tmdb/client';
import type { ListPage } from '../src/data/tmdb/mapping';
import type { ListRequest } from '../src/data/tmdb/requests';
import { DiscoverLoader, EMPTY_DISCOVER, type DiscoverSnapshot } from '../src/discover/DiscoverLoader';
import {
    activeFilterCount,
    decadeFor,
    DEFAULT_FILTERS,
    genreIdFor,
    pinnedYear,
    ratingFloor,
    splitQueryYear,
    yearLabels,
    yearMatches,
    type Filters,
} from '../src/discover/filters';
import {
    defaultCalls,
    discoverParams,
    filteredCalls,
    filteredTotalPages,
    interleaveByKind,
    searchMatches,
    type DiscoverRequest,
} from '../src/discover/discoverData';

const CFG: RankConfig = {
    minRating: 7,
    allowAnime: false,
    weights: { quality: 0.52, attention: 0.4, freshness: 0.08 },
    genreCap: 2,
    markets: ['US', 'GB'],
};

function title(id: number, overrides: Partial<Title> = {}): Title {
    return {
        id,
        kind: 'movie',
        name: `Title ${id}`,
        year: 2020,
        overview: '',
        posterPath: `/p${id}.jpg`,
        backdropPath: null,
        rating: 8,
        genreIds: [18],
        popularity: 10,
        voteCount: 1000,
        originalLanguage: 'en',
        certification: null,
        releaseDate: '2020-01-01',
        ...overrides,
    };
}

function request(overrides: Partial<DiscoverRequest> = {}): DiscoverRequest {
    return {
        query: '',
        filters: DEFAULT_FILTERS,
        cfg: CFG,
        ctx: { today: '2026-12-02', year: 2026, watched: { hasTitle: () => false } },
        today: '2026-12-02',
        regions: ['US', 'GB'],
        blockMature: false,
        ...overrides,
    };
}

function page(titles: Title[], totalPages = 3): ListPage {
    return { titles, totalPages };
}

/** One macrotask: enough for the loader's awaits and the mature filter's promises. */
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function fakeClient(overrides: Partial<TmdbClient> = {}): TmdbClient {
    return {
        list: jest.fn(async () => page([])),
        listCached: jest.fn(() => null),
        search: jest.fn(async () => page([])),
        detail: jest.fn(),
        season: jest.fn(),
        externalId: jest.fn(async () => null),
        ...overrides,
    } as TmdbClient;
}

const keepAll: MatureFilter = {
    keep: async (_client, titles) => titles.map(() => true),
    filter: async (_client, titles) => [...titles],
    filterPools: async (_client, pools) => pools.map((pool) => [...pool]),
    degraded: () => false,
};

describe('Discover filters', () => {
    it('turns a trailing year into a year filter, never a bare one', () => {
        expect(splitQueryYear('snow bride 2013')).toEqual({ text: 'snow bride', year: 2013 });
        expect(splitQueryYear('  1999  ')).toEqual({ text: '1999', year: null });
        expect(splitQueryYear('blade runner 2049')).toEqual({ text: 'blade runner', year: 2049 });
        expect(splitQueryYear('1913')).toEqual({ text: '1913', year: null });
        expect(splitQueryYear('')).toEqual({ text: '', year: null });
    });

    it('strips control characters and a committed newline', () => {
        expect(splitQueryYear('heat\u0000\n')).toEqual({ text: 'heat', year: null });
        expect(splitQueryYear('heat\u0007 wave')).toEqual({ text: 'heat wave', year: null });
    });

    it('counts the five active values', () => {
        expect(activeFilterCount(DEFAULT_FILTERS)).toBe(0);
        expect(activeFilterCount({ ...DEFAULT_FILTERS, genre: 2, sort: 2 })).toBe(2);
    });

    it('generates seven recent years and three decades from the clock', () => {
        const labels = yearLabels(2026);
        expect(labels.slice(0, 3)).toEqual(['Any', '2026', '2025']);
        expect(labels[7]).toBe('2020');
        expect(labels.slice(8)).toEqual(['2010s', '2000s', '1990s']);
        expect(decadeFor(8)).toEqual({ start: 2010, end: 2019 });
        expect(decadeFor(10)).toEqual({ start: 1990, end: 1999 });
        expect(pinnedYear(1, 2026)).toBe(2026);
        expect(pinnedYear(7, 2026)).toBe(2020);
        expect(pinnedYear(0, 2026)).toBeNull();
        expect(pinnedYear(8, 2026)).toBeNull();
    });

    it('pills raise the rating floor but never lower it', () => {
        expect(ratingFloor(0, 7)).toBe(7);
        expect(ratingFloor(1, 7)).toBe(7);
        expect(ratingFloor(3, 7)).toBe(8);
        expect(ratingFloor(1, 6.5)).toBe(6.5);
    });

    it('skips a genre that has no id for a kind', () => {
        expect(genreIdFor('movie', 8)).toBe(53);
        expect(genreIdFor('tv', 8)).toBeNull();
        expect(genreIdFor('movie', 0)).toBeNull();
    });

    it('lets the query year win over the pill and accepts a decade', () => {
        const filters: Filters = { ...DEFAULT_FILTERS, year: 1 };
        // The query's year wins over the pill, so the pill's year no longer applies.
        expect(yearMatches(1999, filters, 1999, 2026)).toBe(true);
        expect(yearMatches(2026, filters, 1999, 2026)).toBe(false);
        expect(yearMatches(2026, filters, null, 2026)).toBe(true);
        expect(yearMatches(2025, filters, null, 2026)).toBe(false);
        const decade: Filters = { ...DEFAULT_FILTERS, year: 8 };
        expect(yearMatches(2014, decade, null, 2026)).toBe(true);
        expect(yearMatches(1984, decade, null, 2026)).toBe(false);
        expect(yearMatches(null, DEFAULT_FILTERS, null, 2026)).toBe(true);
    });
});

describe('Discover request planning', () => {
    it('builds a filtered query with the sort, floors and release ceiling', () => {
        const params = discoverParams('movie', DEFAULT_FILTERS, null, CFG, 2026, '2026-12-02');
        expect(params.sort_by).toBe('popularity.desc');
        expect(params['vote_average.gte']).toBe('7.0');
        expect(params['vote_count.gte']).toBe(150);
        expect(params['primary_release_date.lte']).toBe('2026-12-02');
        expect(params.with_genres).toBeUndefined();

        const top = discoverParams(
            'tv',
            { ...DEFAULT_FILTERS, sort: 1, rating: 3 },
            genreIdFor('tv', 1),
            CFG,
            2026,
            '2026-12-02',
        );
        expect(top.sort_by).toBe('vote_average.desc');
        expect(top['vote_average.gte']).toBe('8.0');
        expect(top['vote_count.gte']).toBe(150);
        expect(top.with_genres).toBe(10759);
        expect(top['first_air_date.lte']).toBe('2026-12-02');
    });

    it('turns a year pill into a release year and a decade into an inclusive range', () => {
        const pinned = discoverParams('movie', { ...DEFAULT_FILTERS, year: 2 }, null, CFG, 2026, '2026-12-02');
        expect(pinned.primary_release_year).toBe(2025);
        expect(pinned['primary_release_date.lte']).toBeUndefined();

        const decade = discoverParams('tv', { ...DEFAULT_FILTERS, year: 9 }, null, CFG, 2026, '2026-12-02');
        expect(decade['first_air_date.gte']).toBe('2000-01-01');
        expect(decade['first_air_date.lte']).toBe('2009-12-31');
    });

    it('asks for popular lists per market and adds top rated and trending on page 1', () => {
        const first = defaultCalls(request(), 1, '2026-12-02');
        // Two markets x two kinds x the three TMDb pages one screen page needs.
        expect(first.filter((call) => call.group === 'popular')).toHaveLength(12);
        expect(first.filter((call) => call.group === 'top')).toHaveLength(4);
        expect(first.filter((call) => call.group === 'trending')).toHaveLength(2);
        expect(first[0]?.request.params.region).toBe('US');
        expect(new Set(first.filter((call) => call.group === 'popular').map((call) => call.page))).toEqual(
            new Set([1, 2, 3]),
        );

        const second = defaultCalls(request(), 2, '2026-12-02');
        expect(second).toHaveLength(12);
        expect(new Set(second.map((call) => call.page))).toEqual(new Set([4, 5, 6]));
    });

    it('asks three TMDb pages per kind for a filtered page of fifty', () => {
        const calls = filteredCalls(request({ filters: { ...DEFAULT_FILTERS, genre: 1 } }), 1);
        expect(calls.map((call) => `${call.kind}:${call.page}`)).toEqual([
            'movie:1',
            'movie:2',
            'movie:3',
            'tv:1',
            'tv:2',
            'tv:3',
        ]);
        expect(filteredCalls(request({ filters: { ...DEFAULT_FILTERS, genre: 1 } }), 2)[0]?.page).toBe(4);

        const movies = filteredCalls(request({ filters: { ...DEFAULT_FILTERS, kind: 1 } }), 1);
        expect(movies).toHaveLength(3);
        expect(movies.every((call) => call.kind === 'movie')).toBe(true);
    });

    it('never queries a kind for a genre it does not have', () => {
        const calls = filteredCalls(request({ filters: { ...DEFAULT_FILTERS, genre: 8 } }), 1);
        expect(calls).toHaveLength(3);
        expect(calls.every((call) => call.kind === 'movie')).toBe(true);
    });

    it('interleaves the kinds and counts screen pages from both', () => {
        const merged = interleaveByKind([
            { kind: 'movie', titles: [title(1), title(2)] },
            { kind: 'tv', titles: [title(3, { kind: 'tv' })] },
        ]);
        expect(merged.map((entry) => entry.id)).toEqual([1, 3, 2]);
        expect(filteredTotalPages([5, 4])).toBe(2);
        expect(filteredTotalPages([1, 20])).toBe(1);
        expect(filteredTotalPages([])).toBe(1);
    });

    it('keeps an exact search match that the recommendation floor would hide', () => {
        const weak = title(7, { rating: 6.3, genreIds: [16], originalLanguage: 'ja' });
        expect(searchMatches(weak, DEFAULT_FILTERS, null, 2026)).toBe(true);
        expect(searchMatches(weak, { ...DEFAULT_FILTERS, kind: 2 }, null, 2026)).toBe(false);
        expect(searchMatches(weak, DEFAULT_FILTERS, 1999, 2026)).toBe(false);
        expect(searchMatches(weak, DEFAULT_FILTERS, 2020, 2026)).toBe(true);
    });
});

describe('DiscoverLoader', () => {
    it('drops a search answer for a query that is no longer wanted', async () => {
        let releaseFirst: (value: ListPage) => void = () => undefined;
        const first = new Promise<ListPage>((resolve) => {
            releaseFirst = resolve;
        });
        const client = fakeClient({
            search: jest.fn((query: string) => (query === 'old' ? first : Promise.resolve(page([title(2)])))),
        });
        const snapshots: DiscoverSnapshot[] = [];
        const loader = new DiscoverLoader({ client, mature: keepAll }, (snapshot) => snapshots.push(snapshot));

        loader.start(request({ query: 'old' }));
        loader.start(request({ query: 'new' }));
        await flush();
        releaseFirst(page([title(1)]));
        await flush();

        expect(loader.getSnapshot().items.map((entry) => entry.id)).toEqual([2]);
        const last = snapshots[snapshots.length - 1];
        expect(last?.items.map((entry) => entry.id)).toEqual([2]);
    });

    it('appends pages, de-duplicates them and stops at the last one', async () => {
        const seen: number[] = [];
        const client = fakeClient({
            list: jest.fn(async (_request: ListRequest, tmdbPage: number) => {
                seen.push(tmdbPage);
                const fresh = title(tmdbPage * 100 + seen.length);
                // TMDb page 2 and page 4 both carry title 101: the copies must
                // not appear twice, within a screen page or across two.
                return page(tmdbPage === 2 || tmdbPage === 4 ? [title(101), fresh] : [fresh], 6);
            }),
        });
        const loader = new DiscoverLoader({ client, mature: keepAll }, () => undefined);
        loader.start(request());
        await flush();

        const firstPage = loader.getSnapshot();
        expect(firstPage.page).toBe(1);
        expect(firstPage.totalPages).toBe(2);
        expect(firstPage.items).toHaveLength(18); // 12 popular + 4 top + 2 trending

        loader.more();
        loader.more(); // in flight: ignored
        await flush();

        const second = loader.getSnapshot();
        expect(second.page).toBe(2);
        expect(new Set(second.items.map((entry) => entry.id)).size).toBe(second.items.length);
        expect(second.items).toHaveLength(30);

        const callsBefore = (client.list as jest.Mock).mock.calls.length;
        loader.more();
        await flush();
        expect((client.list as jest.Mock).mock.calls.length).toBe(callsBefore);
        expect(seen).toContain(4);
    });

    it('keeps the titles already shown when a later page fails', async () => {
        const client = fakeClient({
            list: jest.fn(async (_request: ListRequest, tmdbPage: number) => {
                // Every TMDb page of the second screen page fails.
                if (tmdbPage >= 4) throw new Error('offline');
                return page([title(1), title(2)], 6);
            }),
        });
        const loader = new DiscoverLoader({ client, mature: keepAll }, () => undefined);
        loader.start(request());
        await flush();
        expect(loader.getSnapshot().items).toHaveLength(2);

        loader.more();
        await flush();
        const failed = loader.getSnapshot();
        expect(failed.items).toHaveLength(2);
        expect(failed.error).toBe('Something went wrong loading this page.');
        expect(failed.page).toBe(1);
    });

    it('filters a search by kind, year and the mature filter, in TMDb order', async () => {
        const client = fakeClient({
            search: jest.fn(async () =>
                page([
                    title(1, { year: 2020 }),
                    title(2, { kind: 'tv', year: 2020 }),
                    title(3, { year: 2013 }),
                    title(4, { year: 2020, rating: 6.2 }),
                ]),
            ),
        });
        const loader = new DiscoverLoader({ client, mature: keepAll }, () => undefined);
        loader.start(request({ query: 'snow bride 2020' }));
        await flush();

        expect(loader.getSnapshot().items.map((entry) => entry.id)).toEqual([1, 2, 4]);
        expect(loader.getSnapshot().error).toBeNull();
    });

    it('starts empty and reports the first page of the default view', async () => {
        const client = fakeClient({ list: jest.fn(async () => page([title(1)], 5)) });
        const loader = new DiscoverLoader({ client, mature: keepAll }, () => undefined);
        expect(loader.getSnapshot()).toEqual(EMPTY_DISCOVER);
        loader.start(request());
        await flush();
        expect(loader.getSnapshot().page).toBe(1);
        expect(loader.getSnapshot().loading).toBe(false);
    });
});
