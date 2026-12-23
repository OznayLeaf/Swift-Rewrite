import type { Detail, ProgressEntry, SavedEntry, Title } from '../src/data/models';
import type { MatureFilter } from '../src/data/mature';
import { BALANCED, type RankConfig, type RankContext } from '../src/data/recommend';
import type { TmdbClient } from '../src/data/tmdb/client';
import type { ListPage } from '../src/data/tmdb/mapping';
import {
    HEADING,
    continueEntries,
    continuePosters,
    heroSlides,
    resumable,
    savedTitles,
    shelfPosters,
    shelfTitles,
} from '../src/home/feeds';
import { cachedPools, cachedShelf, loadHero, loadShelf, type HomeRequest } from '../src/home/homeData';
import { HomeLoader, type HomeSnapshot } from '../src/home/HomeLoader';

function title(id: number, kind: 'movie' | 'tv', overrides: Partial<Title> = {}): Title {
    return {
        id,
        kind,
        name: `${kind} ${id}`,
        year: 2020,
        overview: 'An overview.',
        posterPath: `/p${id}.jpg`,
        backdropPath: `/b${id}.jpg`,
        rating: 8,
        genreIds: [18],
        popularity: 100,
        voteCount: 1000,
        originalLanguage: 'en',
        certification: null,
        releaseDate: '2020-01-01',
        ...overrides,
    };
}

const CFG: RankConfig = { minRating: 7, allowAnime: false, weights: BALANCED, genreCap: 2, markets: ['US'] };
const CTX: RankContext = { today: '2026-12-01', year: 2026, watched: { hasTitle: () => false } };

function page(titles: Title[]): ListPage {
    return { titles, totalPages: 1 };
}

function fakeClient(overrides: Partial<TmdbClient> = {}): TmdbClient {
    return {
        list: async () => page([]),
        listCached: () => null,
        search: async () => page([]),
        detail: async (): Promise<Detail> => {
            throw new Error('unused');
        },
        season: async () => [],
        externalId: async () => null,
        ...overrides,
    };
}

const NO_FILTER: MatureFilter = {
    keep: async (_client, titles) => titles.map(() => true),
    filter: async (_client, titles) => [...titles],
    filterPools: async (_client, pools) => pools.map((pool) => [...pool]),
    degraded: () => false,
};

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

function request(overrides: Partial<HomeRequest> = {}): HomeRequest {
    return {
        cfg: CFG,
        ctx: CTX,
        today: '2026-12-01',
        regions: ['US'],
        blockMature: false,
        ...overrides,
    };
}

describe('hero slides', () => {
    it('alternates films and shows and stops at five', () => {
        const movies = [title(1, 'movie'), title(2, 'movie'), title(3, 'movie')];
        const shows = [title(11, 'tv'), title(12, 'tv')];
        const slides = heroSlides([movies], [shows], CFG, CTX);
        expect(slides.map((slide) => slide.kind)).toEqual(['movie', 'tv', 'movie', 'tv', 'movie']);
        expect(slides).toHaveLength(5);
    });

    it('drops a candidate with no backdrop: a slide cannot be the card colour', () => {
        const slides = heroSlides([[title(1, 'movie'), title(2, 'movie', { backdropPath: null })]], [], CFG, CTX);
        expect(slides.map((slide) => slide.id)).toEqual([1]);
    });

    it('honours the rating floor, the anime ban and watched titles', () => {
        const slides = heroSlides(
            [
                [
                    title(1, 'movie', { rating: 6.9 }),
                    title(2, 'movie', { genreIds: [16], originalLanguage: 'ja' }),
                    title(3, 'movie'),
                ],
            ],
            [],
            CFG,
            { ...CTX, watched: { hasTitle: (_kind, id) => id === 3 } },
        );
        expect(slides).toEqual([]);
    });
});

describe('suggestion shelves', () => {
    it('merges the markets and trending, dedupes and caps at fourteen', () => {
        const pools = [
            [title(1, 'movie'), title(2, 'movie')],
            [title(2, 'movie'), title(3, 'movie')],
        ];
        const hot = [title(4, 'movie'), title(3, 'movie')];
        const shelf = shelfTitles(pools, hot, CFG, CTX);
        expect(shelf).toHaveLength(4);
        expect(new Set(shelf.map((item) => item.id)).size).toBe(4);
    });

    it('never returns more than the row limit', () => {
        const many = Array.from({ length: 40 }, (_, index) => title(index + 1, 'tv'));
        expect(shelfTitles([many], [], CFG, CTX)).toHaveLength(14);
    });
});

describe('Continue Watching eligibility', () => {
    const entry = (overrides: Partial<ProgressEntry>): ProgressEntry => ({
        id: 1,
        kind: 'movie',
        name: 'Film',
        posterPath: '/p.jpg',
        positionMs: 60_000,
        durationMs: 7_200_000,
        updatedAt: 1,
        ...overrides,
    });

    it('needs three seconds played, a duration and an unfinished title', () => {
        expect(resumable(entry({ positionMs: 2_999 }))).toBe(false);
        expect(resumable(entry({ positionMs: 3_000 }))).toBe(true);
        expect(resumable(entry({ durationMs: 0 }))).toBe(false);
        expect(resumable(entry({ positionMs: 6_840_000 }))).toBe(false);
        expect(resumable(entry({ positionMs: 6_830_000 }))).toBe(true);
    });

    it('keeps the store order and caps at fourteen', () => {
        const entries = Array.from({ length: 20 }, (_, index) => entry({ id: index + 1 }));
        const kept = continueEntries(entries);
        expect(kept).toHaveLength(14);
        expect(kept[0]?.id).toBe(1);
    });

    it('labels a show with its episode and the time left', () => {
        const posters = continuePosters([
            entry({ kind: 'tv', season: 1, episode: 2, durationMs: 2_460_000, positionMs: 1_740_000 }),
        ]);
        expect(posters[0]?.meta).toBe('S1E2 \u00B7 12 min left');
        expect(posters[0]?.rating).toBe('');
    });
});

describe('Your Saved', () => {
    const saved = (id: number, addedAt: number): SavedEntry => ({
        id,
        kind: 'movie',
        name: `Saved ${id}`,
        year: 2019,
        posterPath: `/s${id}.jpg`,
        rating: 7.5,
        addedAt,
    });

    it('keeps newest first and builds a card with its rating', () => {
        const titles = savedTitles([saved(2, 200), saved(1, 100)]);
        expect(titles.map((item) => item.id)).toEqual([2, 1]);
        const posters = shelfPosters(titles, new Set(['movie:1']));
        expect(posters[0]?.rating).toBe('7.5');
        expect(posters[1]?.watched).toBe(true);
    });
});

describe('loadShelf', () => {
    it('shows what arrived when one market fails', async () => {
        const client = fakeClient({
            list: async (listRequest) => {
                const region = String(listRequest.params.region ?? '');
                if (region === 'GB') throw new Error('offline');
                if (listRequest.path === 'trending/movie/week') return page([]);
                return page([title(1, 'movie')]);
            },
        });
        const outcome = await loadShelf({ client, mature: NO_FILTER }, 'movie', request({ regions: ['US', 'GB'] }));
        expect(outcome.error).toBeNull();
        expect(outcome.titles.map((item) => item.id)).toEqual([1]);
    });

    it('keeps one pool per market, so a failed leading market hands its bonus to nobody', async () => {
        // GB and CA are identical apart from their ids; only the leading-market
        // bonus could separate them. With the US market failed, GB must not move
        // into slot 0 and collect the bonus it never earned — the cached first
        // paint pads the slot, and the network answer has to rank the same way.
        const client = fakeClient({
            list: async (listRequest) => {
                const region = String(listRequest.params.region ?? '');
                if (listRequest.path.startsWith('trending')) return page([]);
                if (region === 'US') throw new Error('offline');
                return page([title(region === 'GB' ? 20 : 10, 'movie')]);
            },
        });
        const outcome = await loadShelf(
            { client, mature: NO_FILTER },
            'movie',
            request({ regions: ['US', 'GB', 'CA'] }),
        );
        expect(outcome.titles.map((item) => item.id)).toEqual([10, 20]);
    });

    it('reports the first failure only when every list failed', async () => {
        const client = fakeClient({
            list: async () => {
                throw new Error('offline');
            },
        });
        const outcome = await loadShelf({ client, mature: NO_FILTER }, 'movie', request());
        expect(outcome.titles).toEqual([]);
        expect(outcome.error).toBe('Something went wrong loading this page.');
    });

    it('applies the mature filter to both pools when the setting is on', async () => {
        const calls: string[] = [];
        const filter: MatureFilter = {
            ...NO_FILTER,
            filterPools: async (_client, pools) => {
                calls.push('pools');
                return pools.map((pool) => pool.filter((item) => item.id !== 2));
            },
            filter: async (_client, titles) => {
                calls.push('trending');
                return titles;
            },
        };
        const client = fakeClient({
            list: async (listRequest) =>
                listRequest.path === 'trending/movie/week' ? page([]) : page([title(1, 'movie'), title(2, 'movie')]),
        });
        const outcome = await loadShelf({ client, mature: filter }, 'movie', request({ blockMature: true }));
        // One merged pass over pools + trending (2026-12-23), not two calls.
        expect(calls).toEqual(['pools']);
        expect(outcome.titles.map((item) => item.id)).toEqual([1]);
    });

    it('does not ask the filter when the setting is off', async () => {
        let asked = false;
        const filter: MatureFilter = {
            ...NO_FILTER,
            filter: async (_client, titles) => {
                asked = true;
                return titles;
            },
        };
        await loadShelf({ client: fakeClient(), mature: filter }, 'tv', request());
        expect(asked).toBe(false);
    });
});

describe('loadHero', () => {
    it('takes films and shows from every market and never asks the mature filter', async () => {
        let asked = false;
        const filter: MatureFilter = {
            ...NO_FILTER,
            filter: async (_client, titles) => {
                asked = true;
                return titles;
            },
            filterPools: async (_client, pools) => {
                asked = true;
                return pools;
            },
        };
        const client = fakeClient({
            list: async (listRequest) => page([title(listRequest.path.startsWith('movie') ? 1 : 11, listRequest.kind)]),
        });
        const outcome = await loadHero({ client, mature: filter }, request({ blockMature: true }));
        expect(asked).toBe(false);
        expect(outcome.slides.map((slide) => slide.kind)).toEqual(['movie', 'tv']);
    });

    it('reports a failure only when every candidate request failed', async () => {
        const client = fakeClient({
            list: async () => {
                throw new Error('offline');
            },
        });
        const outcome = await loadHero({ client, mature: NO_FILTER }, request());
        expect(outcome.slides).toEqual([]);
        expect(outcome.error).not.toBeNull();
    });
});

describe('cached first paint', () => {
    it('ranks the cached bodies without a network call', () => {
        const client = fakeClient({
            listCached: () => page([title(5, 'movie')]),
            list: async () => {
                throw new Error('must not be called');
            },
        });
        const titles = cachedShelf({ client, mature: NO_FILTER }, 'movie', request());
        expect(titles?.map((item) => item.id)).toEqual([5]);
    });

    it('is null when nothing is cached', () => {
        expect(cachedShelf({ client: fakeClient(), mature: NO_FILTER }, 'movie', request())).toBeNull();
    });

    it('keeps an uncached first market in place instead of awarding its bonus to the second', () => {
        const client = fakeClient({
            listCached: (listRequest) => (listRequest.params.region === 'GB' ? page([title(5, 'movie')]) : null),
        });
        const cached = cachedPools({ client, mature: NO_FILTER }, 'movie', request({ regions: ['US', 'GB'] }));
        expect(cached?.pools).toHaveLength(2);
        expect(cached?.pools[0]).toEqual([]);
        expect(cached?.pools[1]?.map((item) => item.id)).toEqual([5]);
    });
});

describe('HomeLoader', () => {
    function track(): { snapshots: HomeSnapshot[]; onUpdate: (snapshot: HomeSnapshot) => void } {
        const snapshots: HomeSnapshot[] = [];
        return { snapshots, onUpdate: (snapshot) => snapshots.push(snapshot) };
    }

    it('paints each shelf as it lands instead of waiting for all of them', async () => {
        const movie = deferred<ListPage>();
        const tv = deferred<ListPage>();
        const hero = deferred<ListPage>();
        const client = fakeClient({
            list: (listRequest) => {
                if (listRequest.path.startsWith('hero') || listRequest.path.startsWith('discover/movie'))
                    return movie.promise;
                if (listRequest.path === 'trending/movie/week') return Promise.resolve(page([]));
                if (listRequest.path === 'trending/tv/week') return Promise.resolve(page([]));
                if (listRequest.path.startsWith('discover/tv')) return tv.promise;
                return hero.promise;
            },
        });
        const { snapshots, onUpdate } = track();
        const loader = new HomeLoader({ client, mature: NO_FILTER }, onUpdate);
        loader.start(request());

        movie.resolve(page([title(1, 'movie')]));
        await new Promise((resolve) => setTimeout(resolve, 0));

        const latest = snapshots[snapshots.length - 1];
        expect(latest?.movie.map((item) => item.id)).toEqual([1]);
        expect(latest?.tv).toEqual([]);
        expect(latest?.loading).toBe(true);

        tv.resolve(page([title(2, 'tv')]));
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(snapshots[snapshots.length - 1]?.loading).toBe(false);
    });

    it('surfaces the error only after both shelves settled empty, and Retry clears it', async () => {
        let failing = true;
        const client = fakeClient({
            list: async () => {
                if (failing) throw new Error('offline');
                return page([title(1, 'movie')]);
            },
        });
        const { snapshots, onUpdate } = track();
        const loader = new HomeLoader({ client, mature: NO_FILTER }, onUpdate);
        loader.start(request());
        await new Promise((resolve) => setTimeout(resolve, 0));

        const failed = snapshots[snapshots.length - 1];
        expect(failed?.error).toBe('Something went wrong loading this page.');
        expect(failed?.loading).toBe(false);

        failing = false;
        loader.retry();
        await new Promise((resolve) => setTimeout(resolve, 0));

        const recovered = snapshots[snapshots.length - 1];
        expect(recovered?.error).toBeNull();
        expect(recovered?.movie.length).toBeGreaterThan(0);
    });

    it('drops a response whose generation is no longer current', async () => {
        const first = deferred<ListPage>();
        const second = deferred<ListPage>();
        let calls = 0;
        const client = fakeClient({
            list: () => {
                calls += 1;
                if (calls <= 2) return first.promise;
                return second.promise;
            },
        });
        const { snapshots, onUpdate } = track();
        const loader = new HomeLoader({ client, mature: NO_FILTER }, onUpdate);

        loader.start(request());
        loader.start(request());

        second.resolve(page([title(2, 'movie')]));
        await new Promise((resolve) => setTimeout(resolve, 0));
        first.resolve(page([title(1, 'movie')]));
        await new Promise((resolve) => setTimeout(resolve, 0));

        const last = snapshots[snapshots.length - 1];
        expect(last?.movie.map((item) => item.id)).toEqual([2]);
    });

    it('paints the cached bodies before the network answers', async () => {
        const network = deferred<ListPage>();
        const client = fakeClient({
            listCached: () => page([title(7, 'movie')]),
            list: () => network.promise,
        });
        const { snapshots, onUpdate } = track();
        const loader = new HomeLoader({ client, mature: NO_FILTER }, onUpdate);
        loader.start(request());
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(snapshots.some((snapshot) => snapshot.movie.some((item) => item.id === 7))).toBe(true);

        network.resolve(page([title(8, 'movie')]));
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(snapshots[snapshots.length - 1]?.movie.map((item) => item.id)).toEqual([8]);
    });

    it('accepts nothing after dispose', async () => {
        const pending = deferred<ListPage>();
        const client = fakeClient({ list: () => pending.promise });
        const { snapshots, onUpdate } = track();
        const loader = new HomeLoader({ client, mature: NO_FILTER }, onUpdate);
        loader.start(request());
        const before = snapshots.length;
        loader.dispose();

        pending.resolve(page([title(1, 'movie')]));
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(snapshots).toHaveLength(before);
    });

    it('keeps the headings stable so a tap routes by heading', () => {
        expect(Object.values(HEADING)).toEqual([
            'Continue Watching',
            'Your Saved',
            'Suggested Movies',
            'Suggested TV Shows',
        ]);
    });
});
