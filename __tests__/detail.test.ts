import type { Detail, Episode, ProgressEntry, SeasonRef, Title } from '../src/data/models';
import type { TmdbClient } from '../src/data/tmdb/client';
import { DetailLoader, type DetailSnapshot } from '../src/detail/DetailLoader';
import {
    defaultSeason,
    detailMeta,
    detailPoster,
    detailRating,
    episodeMeta,
    episodeRows,
    genresLabel,
    playerTargetFor,
    releasedLabel,
    resumeStart,
    runtimeLabel,
    seasonChips,
    seasonLabel,
} from '../src/detail/detailData';
import type { PrefetchTarget } from '../src/detail/prefetch';

function title(overrides: Partial<Title> = {}): Title {
    return {
        id: 550,
        kind: 'movie',
        name: 'Fight Club',
        year: 1999,
        overview: 'An insomniac office worker.',
        posterPath: '/poster.jpg',
        backdropPath: '/backdrop.jpg',
        rating: 8.44,
        genreIds: [18],
        popularity: 90,
        voteCount: 2000,
        originalLanguage: 'en',
        certification: 'R',
        releaseDate: '1999-10-15',
        ...overrides,
    };
}

function detail(overrides: Partial<Detail> = {}): Detail {
    return {
        title: title(),
        runtimeMinutes: 139,
        genres: ['Drama', 'Thriller'],
        released: '1999-10-15',
        certification: 'R',
        seasons: [],
        imdbId: 'tt0137523',
        ...overrides,
    };
}

function season(number: number, episodeCount: number, name = `Season ${number}`): SeasonRef {
    return { number, name, episodeCount };
}

function episode(number: number, overrides: Partial<Episode> = {}): Episode {
    return {
        number,
        name: `Episode ${number}`,
        stillPath: `/still-${number}.jpg`,
        runtimeMinutes: 41,
        airDate: '2020-01-01',
        overview: '',
        ...overrides,
    };
}

describe('Detail formatting', () => {
    it('reads runtimes like the reference', () => {
        expect(runtimeLabel(59)).toBe('59 min');
        expect(runtimeLabel(60)).toBe('1 h');
        expect(runtimeLabel(139)).toBe('2 h 19 min');
        expect(runtimeLabel(null)).toBe('');
        expect(runtimeLabel(0)).toBe('');
    });

    it('builds the meta line from the parts TMDb knows', () => {
        expect(detailMeta(detail())).toBe('1999 \u00B7 8.4 \u00B7 2 h 19 min');
        expect(detailMeta(detail({ runtimeMinutes: null, title: title({ rating: 0 }) }))).toBe('1999');
        expect(detailMeta(detail({ title: title({ year: null }) }))).toBe('8.4 \u00B7 2 h 19 min');
    });

    it('hides a missing rating and uses the reference separators', () => {
        expect(detailRating(detail())).toBe('8.4');
        expect(detailRating(detail({ title: title({ rating: 0 }) }))).toBe('');
        expect(genresLabel(detail())).toBe('Drama \u00B7 Thriller');
        expect(genresLabel(detail({ genres: [] }))).toBe('\u2014');
        expect(releasedLabel(detail())).toBe('15 Oct 1999');
        expect(releasedLabel(detail({ released: null }))).toBe('\u2014');
    });

    it('asks for the w500 poster the desktop column draws', () => {
        expect(detailPoster(detail())).toContain('/w500/poster.jpg');
        expect(detailPoster(detail({ title: title({ posterPath: null }) }))).toBeNull();
        expect(detailPoster(null)).toBeNull();
    });
});

describe('Detail seasons', () => {
    it('prefers season 1 over the specials TMDb sorts first', () => {
        expect(defaultSeason([season(0, 3, 'Specials'), season(1, 8), season(2, 10)])).toBe(1);
    });

    it('takes the first season that actually has episodes', () => {
        expect(defaultSeason([season(0, 4, 'Specials'), season(2, 10)])).toBe(0);
        expect(defaultSeason([season(3, 6)])).toBe(3);
        expect(defaultSeason([season(1, 0)])).toBeNull();
        expect(defaultSeason([])).toBeNull();
    });

    it('labels chips with the real season number', () => {
        expect(seasonLabel(season(0, 4, 'Specials'))).toBe('Specials');
        expect(seasonLabel(season(2, 10))).toBe('Season 2');
        expect(seasonLabel(season(3, 6, 'Book Three'))).toBe('Book Three');
        expect(seasonChips([season(0, 4, 'Specials'), season(1, 8)])).toEqual([
            { number: 0, label: 'Specials' },
            { number: 1, label: 'Season 1' },
        ]);
    });

    it('labels episode rows and marks only the exact plays watched', () => {
        const rows = episodeRows(
            [episode(1), episode(2, { runtimeMinutes: null, name: 'Two' })],
            3,
            (number) => number === 2,
        );
        expect(rows[0]).toEqual({
            number: 1,
            label: 'Episode 1 (1)',
            meta: 'S3E1 \u00B7 41 min',
            stillUri: expect.stringContaining('/w300/still-1.jpg'),
            watched: false,
        });
        expect(rows[1]?.meta).toBe('S3E2');
        expect(rows[1]?.label).toBe('Two (2)');
        expect(rows[1]?.watched).toBe(true);
        expect(episodeMeta(1, episode(2, { runtimeMinutes: null }))).toBe('S1E2');
    });
});

describe('Detail play', () => {
    function progress(overrides: Partial<ProgressEntry> = {}): ProgressEntry {
        return {
            id: 550,
            kind: 'movie',
            name: 'Fight Club',
            posterPath: null,
            positionMs: 1_000_000,
            durationMs: 8_000_000,
            updatedAt: 1,
            ...overrides,
        };
    }

    it('resumes part-way through and never past the finished line', () => {
        expect(resumeStart(undefined)).toBe(0);
        expect(resumeStart(progress({ positionMs: 0 }))).toBe(0);
        expect(resumeStart(progress())).toBe(1_000_000);
        expect(resumeStart(progress({ positionMs: 7_900_000 }))).toBe(0);
        expect(resumeStart(progress({ durationMs: 0 }))).toBe(0);
    });

    it('chains the whole rest of the season behind an episode', () => {
        const episodes = [episode(1), episode(2), episode(3)];
        const first = playerTargetFor(detail({ title: title({ kind: 'tv', id: 1399 }) }), 2, episodes, 0);
        expect(first).toMatchObject({
            kind: 'tv',
            id: 1399,
            season: 2,
            episode: 1,
            title: 'Fight Club',
            posterPath: '/poster.jpg',
            episodeName: 'Episode 1',
        });
        expect(first?.next?.map((target) => target.episode)).toEqual([2, 3]);
        expect(first?.next?.[1]?.next).toBeUndefined();

        const last = playerTargetFor(detail({ title: title({ kind: 'tv', id: 1399 }) }), 2, episodes, 2);
        expect(last?.next).toBeUndefined();
        expect(playerTargetFor(detail(), 1, episodes, 3)).toBeNull();
    });

    it('chains the earlier episodes nearest first for Previous', () => {
        const episodes = [episode(1), episode(2), episode(3)];
        const cached = playerTargetFor(detail({ title: title({ kind: 'tv', id: 1399 }) }), 2, episodes, 2);
        expect(cached?.prev?.map((target) => target.episode)).toEqual([2, 1]);
        expect(cached?.next).toBeUndefined();
        expect(cached?.prev?.[0]?.prev?.map((target) => target.episode)).toEqual([1]);
        expect(cached?.prev?.[0]?.next?.map((target) => target.episode)).toEqual([3]);

        const first = playerTargetFor(detail({ title: title({ kind: 'tv', id: 1399 }) }), 2, episodes, 0);
        expect(first?.prev).toBeUndefined();

        // A hand-off target keeps its own chains, so Next survives after Next.
        expect(first?.next?.[0]?.next?.map((target) => target.episode)).toEqual([3]);
        expect(first?.next?.[1]?.prev?.map((target) => target.episode)).toEqual([2, 1]);
    });
});

// ---- the loader: one generation, two independent stages ----

interface Deferred<T> {
    promise: Promise<T>;
    resolve(value: T): void;
    reject(reason: unknown): void;
}

function deferred<T>(): Deferred<T> {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

function flush(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 0));
}

function harness() {
    const detailCalls: Array<Deferred<Detail>> = [];
    const seasonCalls = new Map<string, Deferred<Episode[]>>();
    const prefetches: PrefetchTarget[] = [];
    const updates: DetailSnapshot[] = [];

    const client: Pick<TmdbClient, 'detail' | 'season'> = {
        detail: () => {
            const call = deferred<Detail>();
            detailCalls.push(call);
            return call.promise;
        },
        season: (_tvId: number, seasonNumber: number) => {
            const call = deferred<Episode[]>();
            seasonCalls.set(String(seasonNumber), call);
            return call.promise;
        },
    };

    const loader = new DetailLoader({ client, prefetch: (target) => prefetches.push(target) }, (snapshot) =>
        updates.push(snapshot),
    );

    return { loader, detailCalls, seasonCalls, prefetches, updates };
}

describe('DetailLoader', () => {
    it('prefetches the film while the detail request runs', async () => {
        const { loader, detailCalls, prefetches, updates } = harness();
        loader.start('movie', 550);
        expect(prefetches).toEqual([{ kind: 'movie', id: 550 }]);

        detailCalls[0]?.resolve(detail());
        await flush();

        expect(updates.at(-1)).toMatchObject({ loading: false, error: null, season: null, episodes: [] });
        expect(updates.at(-1)?.detail?.title.name).toBe('Fight Club');
        expect(prefetches).toHaveLength(1);
    });

    it('opens a show on its first real season and prefetches that episode', async () => {
        const { loader, detailCalls, seasonCalls, prefetches, updates } = harness();
        loader.start('tv', 1399);
        expect(prefetches[0]).toEqual({ kind: 'tv', id: 1399, season: 1, episode: 1 });

        detailCalls[0]?.resolve(
            detail({
                title: title({ kind: 'tv', id: 1399, name: 'Game of Thrones' }),
                seasons: [season(0, 0, 'Specials'), season(1, 10), season(2, 10)],
                runtimeMinutes: 57,
            }),
        );
        await flush();

        expect(updates.at(-1)?.season).toBe(1);
        expect(seasonCalls.has('1')).toBe(true);
        seasonCalls.get('1')?.resolve([episode(1), episode(2)]);
        await flush();

        expect(updates.at(-1)?.episodes).toHaveLength(2);
        expect(updates.at(-1)?.episodesLoading).toBe(false);
        expect(prefetches.at(-1)).toEqual({ kind: 'tv', id: 1399, season: 1, episode: 1 });
    });

    it('drops a detail answer for a page that moved on', async () => {
        const { loader, detailCalls, updates } = harness();
        loader.start('movie', 550);
        loader.start('movie', 27205);

        detailCalls[0]?.resolve(detail());
        await flush();
        expect(updates.some((snapshot) => snapshot.detail?.title.id === 550)).toBe(false);

        detailCalls[1]?.resolve(detail({ title: title({ id: 27205, name: 'Inception' }) }));
        await flush();
        expect(updates.at(-1)?.detail?.title.id).toBe(27205);
    });

    it('never puts one season under another season’s chip', async () => {
        const { loader, detailCalls, seasonCalls, updates } = harness();
        loader.start('tv', 1399);
        detailCalls[0]?.resolve(
            detail({
                title: title({ kind: 'tv', id: 1399 }),
                seasons: [season(1, 10), season(2, 8)],
            }),
        );
        await flush();

        loader.selectSeason(2);
        expect(updates.at(-1)).toMatchObject({ season: 2, episodes: [], episodesLoading: true });

        // Season 1 arrives late: the page no longer wants it.
        seasonCalls.get('1')?.resolve([episode(1), episode(2)]);
        await flush();
        expect(updates.at(-1)?.episodes).toEqual([]);
        expect(updates.at(-1)?.season).toBe(2);

        seasonCalls.get('2')?.resolve([episode(5)]);
        await flush();
        expect(updates.at(-1)?.episodes.map((entry) => entry.number)).toEqual([5]);
    });

    it('does not reload the season already on screen', async () => {
        const { loader, detailCalls, seasonCalls, updates } = harness();
        loader.start('tv', 1399);
        detailCalls[0]?.resolve(detail({ title: title({ kind: 'tv', id: 1399 }), seasons: [season(1, 10)] }));
        await flush();
        seasonCalls.get('1')?.resolve([episode(1)]);
        await flush();

        const before = updates.length;
        loader.selectSeason(1);
        await flush();
        expect(updates.length).toBe(before);
    });

    it('keeps a failed detail inline and a failed season on its own tab', async () => {
        const movie = harness();
        movie.loader.start('movie', 550);
        movie.detailCalls[0]?.reject(new Error('offline'));
        await flush();
        expect(movie.updates.at(-1)).toMatchObject({ loading: false, detail: null });
        expect(movie.updates.at(-1)?.error).toBeTruthy();

        const show = harness();
        show.loader.start('tv', 1399);
        show.detailCalls[0]?.resolve(detail({ title: title({ kind: 'tv', id: 1399 }), seasons: [season(1, 10)] }));
        await flush();
        show.seasonCalls.get('1')?.reject(new Error('offline'));
        await flush();
        expect(show.updates.at(-1)).toMatchObject({ episodes: [], episodesLoading: false });
        expect(show.updates.at(-1)?.episodesError).toBeTruthy();
        expect(show.updates.at(-1)?.error).toBeNull();
    });

    it('stops accepting answers after dispose', async () => {
        const { loader, detailCalls, updates } = harness();
        loader.start('movie', 550);
        const before = updates.length;
        loader.dispose();
        detailCalls[0]?.resolve(detail());
        await flush();
        expect(updates.length).toBe(before);
    });
});
