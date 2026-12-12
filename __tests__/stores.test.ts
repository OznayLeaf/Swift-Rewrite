import type { Title } from '../src/data/models';
import { EnvelopeStore } from '../src/storage/envelope';
import { createMemoryKv } from '../src/storage/memoryKv';
import { PROGRESS_CAP, coerceProgress, progress, removeProgress, saveProgress } from '../src/storage/progressStore';
import { addSaved, coerceSaved, isSaved, saved, toggleSaved } from '../src/storage/savedStore';
import { coerceWatched, contains, hasTitle, markWatched } from '../src/storage/watchedStore';

function title(id: number): Title {
    return {
        id,
        kind: 'movie',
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

describe('watch later', () => {
    it('adds newest first and reports a title it already holds', () => {
        expect(addSaved(title(1), 100)).toBe(true);
        expect(addSaved(title(1), 200)).toBe(false);
        expect(addSaved(title(2), 300)).toBe(true);
        expect(saved().map((entry) => entry.id)).toEqual([2, 1]);
        expect(isSaved('movie', 1)).toBe(true);
    });

    it('toggles and returns the new state', () => {
        expect(toggleSaved(title(3), 400)).toBe(true);
        expect(isSaved('movie', 3)).toBe(true);
        expect(toggleSaved(title(3), 500)).toBe(false);
        expect(isSaved('movie', 3)).toBe(false);
    });
});

describe('watched', () => {
    it('matches one exact play and answers the card badge for any episode', () => {
        expect(markWatched({ id: 550, kind: 'movie', name: 'Fight Club', posterPath: null }, 1)).toBe(true);
        expect(markWatched({ id: 550, kind: 'movie', name: 'Fight Club', posterPath: null }, 2)).toBe(false);
        expect(contains('movie', 550)).toBe(true);
        expect(hasTitle('movie', 550)).toBe(true);

        const episode = { id: 1399, kind: 'tv' as const, name: 'Game of Thrones', posterPath: null };
        markWatched({ ...episode, season: 1, episode: 1 }, 3);
        expect(contains('tv', 1399, 1, 1)).toBe(true);
        expect(contains('tv', 1399, 1, 2)).toBe(false);
        expect(contains('tv', 1399)).toBe(false);
        expect(hasTitle('tv', 1399)).toBe(true);
    });
});

describe('progress', () => {
    it('keeps one entry per title, newest first and capped at 100', () => {
        for (let index = 0; index < PROGRESS_CAP + 5; index += 1) {
            saveProgress(
                {
                    id: index,
                    kind: 'movie',
                    name: `Title ${index}`,
                    posterPath: null,
                    positionMs: 1000,
                    durationMs: 600_000,
                },
                index,
            );
        }
        expect(progress()).toHaveLength(PROGRESS_CAP);
        expect(progress()[0]?.id).toBe(PROGRESS_CAP + 4);

        const show = { id: 1399, kind: 'tv' as const, name: 'Game of Thrones', posterPath: null };
        saveProgress({ ...show, season: 1, episode: 1, positionMs: 0, durationMs: 1000 }, 10);
        saveProgress({ ...show, season: 1, episode: 2, positionMs: 0, durationMs: 1000 }, 11);
        const entries = progress().filter((entry) => entry.id === 1399);
        expect(entries).toHaveLength(1);
        expect(entries[0]?.episode).toBe(2);
        expect(progress()[0]?.id).toBe(1399);

        saveProgress(
            { id: 24680, kind: 'movie', name: 'Finished', posterPath: null, positionMs: 95_000, durationMs: 100_000 },
            20,
        );
        expect(progress().some((entry) => entry.id === 24680)).toBe(true);
        expect(removeProgress('movie', 24680)).toBe(true);
        expect(progress().some((entry) => entry.id === 24680)).toBe(false);
        expect(removeProgress('movie', 24680)).toBe(false);
    });
});

describe('corrupt storage', () => {
    it('resets only the broken store and leaves the others alone', () => {
        const kv = createMemoryKv();
        kv.set(
            'watch_later',
            JSON.stringify({
                version: 1,
                items: [{ id: 1, kind: 'movie', name: 'A', year: null, posterPath: null, rating: 7, addedAt: 1 }],
            }),
        );
        kv.set('progress', 'not json at all');

        const savedCopy = new EnvelopeStore({ kv, key: 'watch_later', version: 1, coerce: coerceSaved });
        const progressCopy = new EnvelopeStore({
            kv,
            key: 'progress',
            version: 1,
            coerce: coerceProgress,
            cap: PROGRESS_CAP,
        });

        expect(savedCopy.items).toHaveLength(1);
        expect(progressCopy.items).toEqual([]);

        expect(
            progressCopy.write([
                {
                    id: 2,
                    kind: 'movie',
                    name: 'B',
                    posterPath: null,
                    positionMs: 1,
                    durationMs: 2,
                    updatedAt: 3,
                },
            ]),
        ).toBe(true);
        expect(savedCopy.items).toHaveLength(1);
    });

    it('keeps the entries of a damaged envelope that still match the shape', () => {
        const kv = createMemoryKv();
        kv.set(
            'watched',
            JSON.stringify({ version: 3, items: [{ id: 1, kind: 'movie', name: 'A', watchedAt: 5 }, null] }),
        );
        const store = new EnvelopeStore({ kv, key: 'watched', version: 1, coerce: coerceWatched });
        expect(store.items).toEqual([
            { id: 1, kind: 'movie', name: 'A', posterPath: null, season: undefined, episode: undefined, watchedAt: 5 },
        ]);
    });
});
