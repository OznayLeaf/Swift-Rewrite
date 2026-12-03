import type { Title } from '../src/data/models';
import { BATCH, blocks, chunk, createMatureFilter, queryFor, severityOf } from '../src/data/mature';
import type { TmdbClient } from '../src/data/tmdb/client';
import { createMemoryKv } from '../src/storage/memoryKv';
import { ParentalCache, UNRATED_TTL_S } from '../src/storage/parentalCache';

function title(id: number, kind: 'movie' | 'tv' = 'movie'): Title {
    return {
        id,
        kind,
        name: `Title ${id}`,
        year: 2020,
        overview: '',
        posterPath: '/p.jpg',
        backdropPath: null,
        rating: 7.5,
        genreIds: [28],
        popularity: 10,
        voteCount: 500,
        originalLanguage: 'en',
        certification: null,
        releaseDate: '2020-01-01',
    };
}

function clientFor(ids: Record<string, string | null>): TmdbClient {
    return {
        externalId: jest.fn(async (kind: string, id: number) => ids[`${kind}:${id}`] ?? null),
        list: jest.fn(),
        search: jest.fn(),
        detail: jest.fn(),
        season: jest.fn(),
    } as unknown as TmdbClient;
}

/** The guide answers: a severity word, `null` for "no category", `'missing'` for a null title. */
function imdbFetch(answers: Record<string, string | null | 'missing'>) {
    return jest.fn(async (_url: string, init?: RequestInit) => {
        const query = (JSON.parse(String(init?.body)) as { query: string }).query;
        const ids = [...query.matchAll(/title\(id: "([^"]+)"\)/g)].map((match) => match[1]);
        const data: Record<string, unknown> = {};
        ids.forEach((id, index) => {
            const answer = id ? answers[id] : undefined;
            if (answer === 'missing' || answer === undefined) {
                data[`t${index}`] = null;
                return;
            }
            data[`t${index}`] = {
                parentsGuide: {
                    categories: answer === null ? [] : [{ category: { id: 'NUDITY' }, severity: { text: answer } }],
                },
            };
        });
        return { ok: true, json: async () => ({ data }) } as unknown as Response;
    });
}

describe('severity vocabulary', () => {
    it('maps IMDb’s words and blocks from Moderate up', () => {
        expect(severityOf('None')).toBe(0);
        expect(severityOf(' mild ')).toBe(1);
        expect(severityOf('MODERATE')).toBe(2);
        expect(severityOf('Severe')).toBe(3);
        expect(severityOf('spicy')).toBeNull();
        expect(blocks(1)).toBe(false);
        expect(blocks(2)).toBe(true);
        expect(blocks(3)).toBe(true);
    });

    it('batches into groups of 24 and builds one alias per id', () => {
        const groups = chunk(
            Array.from({ length: 50 }, (_, index) => index),
            BATCH,
        );
        expect(groups.map((group) => group.length)).toEqual([24, 24, 2]);

        const ids = Array.from({ length: 24 }, (_, index) => `tt${index}`);
        const query = queryFor(ids);
        expect(query).toContain('t0: title(id: "tt0")');
        expect(query).toContain('t23: title(id: "tt23")');
        expect(query).not.toContain('t24:');
    });
});

describe('mature filter', () => {
    let now = 1_700_000_000_000;

    function build(answers: Record<string, string | null | 'missing'>, ids: Record<string, string | null>) {
        const kv = createMemoryKv();
        const cache = new ParentalCache({ kv });
        const fetcher = imdbFetch(answers);
        const filter = createMatureFilter({
            fetch: fetcher as unknown as typeof fetch,
            now: () => now,
            cache,
        });
        return { filter, cache, fetcher, kv, client: clientFor(ids) };
    }

    beforeEach(() => {
        now = 1_700_000_000_000;
    });

    it('keeps Mild and None, drops Moderate and Severe', async () => {
        const { filter, client } = build(
            { tt1: 'Mild', tt2: 'Moderate', tt3: 'Severe', tt4: 'None' },
            { 'movie:1': 'tt1', 'movie:2': 'tt2', 'movie:3': 'tt3', 'movie:4': 'tt4' },
        );
        const mask = await filter.keep(client, [title(1), title(2), title(3), title(4)]);
        expect(mask).toEqual([true, false, false, true]);
    });

    it('keeps everything unknown: no IMDb id, no guide, no category', async () => {
        const { filter, client } = build(
            { tt2: null, tt3: 'missing' },
            { 'movie:1': null, 'movie:2': 'tt2', 'movie:3': 'tt3' },
        );
        const mask = await filter.keep(client, [title(1), title(2), title(3)]);
        expect(mask).toEqual([true, true, true]);
    });

    it('matches aliases by position when a title is missing from the answer', async () => {
        const { filter, client } = build(
            { 'tt-a': 'missing', 'tt-b': 'Severe' },
            { 'movie:1': 'tt-a', 'movie:2': 'tt-b' },
        );
        const mask = await filter.keep(client, [title(1), title(2)]);
        expect(mask).toEqual([true, false]);
    });

    it('answers from the cache the second time and asks IMDb once', async () => {
        const { filter, client, fetcher } = build(
            { tt1: 'Moderate', tt2: 'Mild' },
            { 'movie:1': 'tt1', 'movie:2': 'tt2' },
        );
        await filter.keep(client, [title(1), title(2)]);
        expect(fetcher).toHaveBeenCalledTimes(1);
        const again = await filter.keep(client, [title(1), title(2)]);
        expect(again).toEqual([false, true]);
        expect(fetcher).toHaveBeenCalledTimes(1);
    });

    it('remembers an empty answer for three days and asks again after', async () => {
        const { filter, client, fetcher } = build({ tt1: null }, { 'movie:1': 'tt1' });
        expect(await filter.keep(client, [title(1)])).toEqual([true]);
        expect(fetcher).toHaveBeenCalledTimes(1);

        now += (UNRATED_TTL_S - 60) * 1000;
        await filter.keep(client, [title(1)]);
        expect(fetcher).toHaveBeenCalledTimes(1);

        now += 120 * 1000;
        await filter.keep(client, [title(1)]);
        expect(fetcher).toHaveBeenCalledTimes(2);
    });

    it('writes nothing when a merge changes nothing', () => {
        const kv = createMemoryKv();
        const set = jest.spyOn(kv, 'set');
        const cache = new ParentalCache({ kv });
        expect(cache.record({ tt1: 2 }, now / 1000)).toBe(true);
        cache.flush();
        expect(set).toHaveBeenCalledTimes(1);

        expect(cache.record({ tt1: 2 }, now / 1000)).toBe(false);
        cache.flush();
        expect(set).toHaveBeenCalledTimes(1);
    });

    it('treats a GraphQL error as blocked instead of caching an unrated title', async () => {
        const kv = createMemoryKv();
        const cache = new ParentalCache({ kv });
        const fetcher = jest.fn(
            async () =>
                ({ ok: true, json: async () => ({ errors: [{ message: 'rate limited' }] }) }) as unknown as Response,
        );
        const filter = createMatureFilter({ fetch: fetcher as unknown as typeof fetch, now: () => now, cache });
        const client = clientFor({ 'movie:1': 'tt1' });

        expect(await filter.keep(client, [title(1)])).toEqual([true]);
        expect(cache.known('tt1', Math.floor(now / 1000))).toBe(false);
        expect(filter.degraded()).toBe(true);
    });

    it('stops waiting for a lookup that never answers', async () => {
        jest.useFakeTimers();
        try {
            const kv = createMemoryKv();
            const cache = new ParentalCache({ kv });
            const fetcher = jest.fn(
                (_url: string, init?: RequestInit) =>
                    new Promise<Response>((_resolve, reject) => {
                        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
                    }),
            );
            const filter = createMatureFilter({ fetch: fetcher as unknown as typeof fetch, now: () => now, cache });
            const client = clientFor({ 'movie:1': 'tt1' });
            const pending = filter.keep(client, [title(1)]);
            // Async version runs the microtasks that start the fetch and register
            // the timer; the sync version fired before either existed.
            await jest.advanceTimersByTimeAsync(6000);
            await expect(pending).resolves.toEqual([true]);
            expect(filter.degraded()).toBe(true);
        } finally {
            jest.useRealTimers();
        }
    });

    it('degrades instead of failing when the endpoint refuses the browser', async () => {
        const kv = createMemoryKv();
        const cache = new ParentalCache({ kv });
        const fetcher = jest.fn(async () => {
            throw new TypeError('Failed to fetch');
        });
        const filter = createMatureFilter({ fetch: fetcher as unknown as typeof fetch, now: () => now, cache });
        const client = clientFor({ 'movie:1': 'tt1' });

        expect(await filter.keep(client, [title(1)])).toEqual([true]);
        expect(filter.degraded()).toBe(true);
        expect(fetcher).toHaveBeenCalledTimes(1);

        expect(await filter.keep(client, [title(1)])).toEqual([true]);
        expect(fetcher).toHaveBeenCalledTimes(1);
    });

    it('judges a title that sits in two pools once', async () => {
        const { filter, client, fetcher } = build({ tt1: 'Severe' }, { 'movie:1': 'tt1' });
        const pools = await filter.filterPools(client, [[title(1), title(2)], [title(1)]]);
        expect(pools).toEqual([[title(2)], []]);
        expect(fetcher).toHaveBeenCalledTimes(1);
    });
});
