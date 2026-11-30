import { episodeLabel, heroVM, posterVM, progressMeta, ratingString } from '../src/data/cards';
import { isReleased, key, kindCode, metaLine, type Title } from '../src/data/models';

function title(overrides: Partial<Title> = {}): Title {
    return {
        id: 550,
        kind: 'movie',
        name: 'Fight Club',
        year: 1999,
        overview: 'An insomniac office worker…',
        posterPath: '/poster.jpg',
        backdropPath: '/backdrop.jpg',
        rating: 8.44,
        genreIds: [18],
        popularity: 50,
        voteCount: 9000,
        originalLanguage: 'en',
        certification: null,
        releaseDate: '1999-10-15',
        ...overrides,
    };
}

describe('models', () => {
    it('separates ids per kind and codes the kind for view-models', () => {
        expect(key('movie', 550)).toBe('movie:550');
        expect(key('tv', 550)).toBe('tv:550');
        expect(kindCode('movie')).toBe(0);
        expect(kindCode('tv')).toBe(1);
    });

    it('treats a missing or short date as released and a future date as not', () => {
        expect(isReleased(title({ releaseDate: null }), '2026-11-30')).toBe(true);
        expect(isReleased(title({ releaseDate: '1999' }), '2026-11-30')).toBe(true);
        expect(isReleased(title({ releaseDate: '2027-01-01' }), '2026-11-30')).toBe(false);
        expect(isReleased(title({ releaseDate: '2026-11-30' }), '2026-11-30')).toBe(true);
    });

    it('writes the meta line as year · rating', () => {
        expect(metaLine(title())).toBe('1999 \u00B7 8.4');
        expect(metaLine(title({ year: null }))).toBe('8.4');
        expect(metaLine(title({ rating: 0 }))).toBe('1999');
        expect(metaLine(title({ year: null, rating: 0 }))).toBe('');
    });
});

describe('card view-models', () => {
    it('builds a poster card with the real artwork size', () => {
        const card = posterVM(title(), false);
        expect(card).toEqual({
            key: 'movie:550',
            id: 550,
            kind: 0,
            title: 'Fight Club',
            meta: '1999 \u00B7 8.4',
            rating: '8.4',
            tag: 'Movie',
            watched: false,
            posterUri: 'https://image.tmdb.org/t/p/w342/poster.jpg',
        });
    });

    it('leaves the rating empty when TMDb has none', () => {
        expect(ratingString(0)).toBe('');
        expect(posterVM(title({ rating: 0 }), true).rating).toBe('');
        expect(posterVM(title({ rating: 0 }), true).watched).toBe(true);
    });

    it('builds a hero with a backdrop and a blur of the same path', () => {
        const hero = heroVM(title({ kind: 'tv' }));
        expect(hero.kind).toBe(1);
        expect(hero.backdropUri).toBe('https://image.tmdb.org/t/p/w780/backdrop.jpg');
        expect(hero.blurUri).toBe('https://image.tmdb.org/t/p/w300/backdrop.jpg');
        expect(heroVM(title({ backdropPath: null })).backdropUri).toBeNull();
    });

    it('writes Continue Watching as S1E2 · 41 min left, floor one minute', () => {
        const episode = {
            id: 1399,
            kind: 'tv' as const,
            name: 'Game of Thrones',
            posterPath: null,
            season: 1,
            episode: 2,
            positionMs: 0,
            durationMs: 41 * 60_000,
            updatedAt: 1,
        };
        expect(progressMeta(episode)).toBe('S1E2 \u00B7 41 min left');
        expect(
            progressMeta({
                ...episode,
                kind: 'movie',
                season: undefined,
                episode: undefined,
                durationMs: 40 * 60_000 + 1,
            }),
        ).toBe('41 min left');
        expect(progressMeta({ ...episode, kind: 'movie', season: undefined, episode: undefined })).toBe('41 min left');
        expect(progressMeta({ ...episode, positionMs: episode.durationMs })).toBe('S1E2 \u00B7 1 min left');
    });

    it('labels an episode Name (number) and falls back to Episode N', () => {
        expect(episodeLabel({ number: 1, name: 'Pilot' })).toBe('Pilot (1)');
        expect(episodeLabel({ number: 4, name: '   ' })).toBe('Episode 4');
    });
});
