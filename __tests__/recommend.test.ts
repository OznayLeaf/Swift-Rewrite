import type { Title } from '../src/data/models';
import {
    BALANCED,
    FRESH,
    POPULAR,
    configFrom,
    isAnime,
    rankFeeds,
    rankWith,
    score,
    type RankConfig,
    type RankContext,
} from '../src/data/recommend';

function title(overrides: Partial<Title> = {}): Title {
    return {
        id: 1,
        kind: 'movie',
        name: 'A',
        year: 2020,
        overview: '',
        posterPath: '/poster.jpg',
        backdropPath: null,
        rating: 7.5,
        genreIds: [28],
        popularity: 20,
        voteCount: 1000,
        originalLanguage: 'en',
        certification: null,
        releaseDate: '2020-01-01',
        ...overrides,
    };
}

const nobodyWatched = { hasTitle: () => false };

function context(overrides: Partial<RankContext> = {}): RankContext {
    return { today: '2026-11-30', watched: nobodyWatched, year: 2026, ...overrides };
}

const settings = {
    minRating: 6.5 as const,
    includeAnime: false,
    market: 'us_uk' as const,
    ranking: 'balanced' as const,
    variety: 'balanced' as const,
};

const config: RankConfig = configFrom(settings);

describe('recommend: constants and config', () => {
    it('keeps every weight set summing to one', () => {
        for (const weights of [BALANCED, POPULAR, FRESH]) {
            expect(weights.quality + weights.attention + weights.freshness).toBeCloseTo(1, 10);
        }
    });

    it('clamps a hand-edited rating and maps the variety and market settings', () => {
        expect(configFrom({ ...settings, minRating: 5 as never }).minRating).toBe(6.5);
        expect(configFrom({ ...settings, minRating: 9 as never }).minRating).toBe(8);
        expect(configFrom({ ...settings, variety: 'off' }).genreCap).toBe(0);
        expect(configFrom({ ...settings, variety: 'strict' }).genreCap).toBe(1);
        expect(configFrom({ ...settings, variety: 'balanced' }).genreCap).toBe(2);
        expect(configFrom({ ...settings, market: 'uk_us' }).markets).toEqual(['GB', 'US']);
        expect(configFrom({ ...settings, market: 'uk' }).markets).toEqual(['GB']);
        expect(configFrom({ ...settings, ranking: 'fresh' }).weights).toBe(FRESH);
        expect(configFrom({ ...settings, ranking: 'popular' }).weights).toBe(POPULAR);
    });

    it('bans animation from Japan, China and Korea only', () => {
        expect(isAnime(title({ genreIds: [16], originalLanguage: 'ja' }))).toBe(true);
        expect(isAnime(title({ genreIds: [16], originalLanguage: 'zh' }))).toBe(true);
        expect(isAnime(title({ genreIds: [16], originalLanguage: 'ko' }))).toBe(true);
        expect(isAnime(title({ genreIds: [16], originalLanguage: 'en' }))).toBe(false);
        expect(isAnime(title({ genreIds: [12], originalLanguage: 'ja' }))).toBe(false);
    });
});

describe('recommend: score', () => {
    it('pulls a 9.4 from nine votes below an 8.2 from eight thousand', () => {
        const loud = title({ id: 1, rating: 9.4, voteCount: 9 });
        const solid = title({ id: 2, rating: 8.2, voteCount: 8000 });
        expect(score(loud, BALANCED, 2026)).toBeLessThan(score(solid, BALANCED, 2026));
    });
});

describe('recommend: rankFeeds', () => {
    it('drops anything unreleased', () => {
        const future = title({ id: 2, releaseDate: '2027-05-01' });
        const known = title({ id: 3, releaseDate: null });
        const ranked = rankWith([title({ id: 1 }), future, known], 10, config, context());
        expect(ranked.map((item) => item.id)).toEqual([1, 3]);
    });

    it('drops anything under the rating floor and keeps the floor itself', () => {
        const below = title({ id: 2, rating: 6.4 });
        const exactly = title({ id: 3, rating: 6.5 });
        const ranked = rankWith([title({ id: 1, rating: 7.2 }), below, exactly], 10, config, context());
        expect(ranked.map((item) => item.id).sort()).toEqual([1, 3]);
    });

    it('drops anime while the switch is off and keeps it while on', () => {
        const anime = title({ id: 2, genreIds: [16], originalLanguage: 'ja', rating: 8.5, voteCount: 5000 });
        const pixar = title({ id: 3, genreIds: [16], originalLanguage: 'en', rating: 8.4, voteCount: 5000 });
        expect(rankWith([anime, pixar], 10, config, context()).map((item) => item.id)).toEqual([3]);
        const allowing = configFrom({ ...settings, includeAnime: true });
        expect(
            rankWith([anime, pixar], 10, allowing, context())
                .map((item) => item.id)
                .sort(),
        ).toEqual([2, 3]);
    });

    it('drops a title with a finished episode', () => {
        const watched = { hasTitle: (kind: string, id: number) => kind === 'tv' && id === 1399 };
        const ranked = rankWith([title({ id: 1 }), title({ id: 1399, kind: 'tv' })], 10, config, context({ watched }));
        expect(ranked.map((item) => item.id)).toEqual([1]);
    });

    it('defers a crowded genre but never loses a title', () => {
        const same = (id: number, genre: number, popularity: number) =>
            title({ id, genreIds: [genre], popularity, voteCount: 1000, rating: 7.5 });
        const pool = [same(1, 28, 100), same(2, 28, 100), same(3, 28, 100), same(4, 28, 100), same(9, 18, 1)];
        const ranked = rankWith(pool, 5, config, context());
        expect(ranked).toHaveLength(5);
        expect(ranked.map((item) => item.id)).toEqual([1, 2, 9, 3, 4]);
    });

    it('orders equal scores by id, every time', () => {
        const pool = [title({ id: 5 }), title({ id: 3 }), title({ id: 4 })];
        const first = rankWith(pool, 10, config, context()).map((item) => item.id);
        const again = rankWith(pool, 10, config, context()).map((item) => item.id);
        expect(first).toEqual([3, 4, 5]);
        expect(again).toEqual(first);
    });

    it('lets the home-market bonus decide a near tie and nothing else', () => {
        const lead = title({ id: 2 });
        const other = title({ id: 1 });
        const ranked = rankFeeds(
            [
                { titles: [lead], bonus: 0.02 },
                { titles: [other], bonus: 0 },
            ],
            10,
            config,
            context(),
        );
        expect(ranked.map((item) => item.id)).toEqual([2, 1]);
        // Without the bonus the two are identical, so the id breaks the tie.
        expect(rankFeeds([{ titles: [lead, other], bonus: 0 }], 10, config, context()).map((t) => t.id)).toEqual([
            1, 2,
        ]);
    });

    it('takes the first feed’s copy of a title that appears twice', () => {
        const ranked = rankFeeds(
            [
                { titles: [title({ id: 7, name: 'First' })], bonus: 0 },
                { titles: [title({ id: 7, name: 'Second' })], bonus: 0.5 },
            ],
            10,
            config,
            context(),
        );
        expect(ranked).toHaveLength(1);
        expect(ranked[0]?.name).toBe('First');
    });
});
