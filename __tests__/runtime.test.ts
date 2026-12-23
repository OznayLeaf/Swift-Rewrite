import { Platform } from 'react-native';

jest.mock('react-native', () => ({ Platform: { OS: 'web' } }));
jest.mock('../src/engine/polyfills', () => ({ installPolyfills: () => {} }));

const mockProviders: any[] = [];

jest.mock(
    '../core/out/swift-core',
    () => {
        const p1 = {
            id: 'p1',
            name: 'P1',
            enabled: true,
            BASE_URL: 'https://p1',
            capabilities: { supportedContentTypes: ['movies'] },
            getMovieSources: jest.fn(async () => ({
                sources: [
                    {
                        url: 'https://cdn.example.com/v/1080p/video.m3u8',
                        type: 'hls',
                        quality: '1080p',
                        streamable: true,
                    },
                ],
                subtitles: [{ url: 'https://cdn.example.com/sub.vtt', label: 'English', format: 'vtt' }],
                diagnostics: [],
            })),
            getTVSources: jest.fn(async () => ({ sources: [], subtitles: [], diagnostics: [] })),
        };
        const p2 = {
            id: 'p2',
            name: 'P2',
            enabled: true,
            BASE_URL: 'https://p2',
            capabilities: { supportedContentTypes: ['movies'] },
            getMovieSources: jest.fn(async () => {
                await new Promise((r) => setTimeout(r, 50));
                return {
                    sources: [
                        {
                            url: 'https://cdn.example.com/v/720p/video.mp4',
                            type: 'mp4',
                            quality: '720p',
                            streamable: true,
                        },
                    ],
                    subtitles: [],
                    diagnostics: [],
                };
            }),
            getTVSources: jest.fn(async () => ({ sources: [], subtitles: [], diagnostics: [] })),
        };
        mockProviders.push(p1, p2);
        return {
            providerClasses: [
                function () {
                    return p1;
                },
                function () {
                    return p2;
                },
            ],
            headersFor: () => ({}),
            clearHeaderRegistry: () => {},
            classifyError: (e: unknown) => String(e),
        };
    },
    { virtual: true },
);

jest.mock(
    '../core/providers.allowlist.json',
    () => ({
        android: ['p1', 'p2'],
        web: ['p1', 'p2'],
        providers: [
            { id: 'p1', name: 'P1', android: 'ok', web: 'ok', validSources: 1 },
            { id: 'p2', name: 'P2', android: 'ok', web: 'ok', validSources: 1 },
        ],
        generatedAt: '2026-01-01',
    }),
    { virtual: true },
);

jest.mock('../src/player/web-adapters.generated', () => ({
    WEB_PLAYABLE_ADAPTERS: ['p1', 'p2'],
    isAdapterWebPlayable: (id: string) => id === 'p1' || id === 'p2',
}));

jest.mock('../src/data/tmdb/client', () => ({
    tmdb: {
        detail: jest.fn(async () => ({
            title: {
                id: 550,
                kind: 'movie',
                name: 'Fight Club',
                year: 1999,
                overview: '',
                posterPath: null,
                backdropPath: null,
                rating: 0,
                genreIds: [],
                popularity: 0,
                voteCount: 0,
                originalLanguage: 'en',
                certification: null,
                releaseDate: null,
            },
            runtimeMinutes: 139,
            genres: [],
            released: null,
            certification: null,
            seasons: [],
            imdbId: 'tt0137523',
        })),
    },
}));

import { resolve, clearEngineCache } from '../src/engine/runtime';

describe('runtime cache', () => {
    beforeEach(() => clearEngineCache());

    it('returns cached result on second call without re-running providers', async () => {
        const first = await resolve({ kind: 'movie', id: 550 });
        expect(first.sources.length).toBeGreaterThan(0);
        const callsBefore = (mockProviders[0].getMovieSources as jest.Mock).mock.calls.length;
        const second = await resolve({ kind: 'movie', id: 550 });
        expect(second).toBe(first);
        expect((mockProviders[0].getMovieSources as jest.Mock).mock.calls.length).toBe(callsBefore);
    });
});

describe('runtime cancellation', () => {
    beforeEach(() => clearEngineCache());

    it('rejects when aborted', async () => {
        const controller = new AbortController();
        const promise = resolve({ kind: 'movie', id: 550 }, { signal: controller.signal });
        controller.abort();
        await expect(promise).rejects.toThrow();
    });

    it('does not cancel a shared request when one caller leaves', async () => {
        const controller = new AbortController();
        const first = resolve({ kind: 'movie', id: 550 }, { signal: controller.signal });
        const second = resolve({ kind: 'movie', id: 550 });
        controller.abort();
        await expect(first).rejects.toMatchObject({ name: 'AbortError' });
        await expect(second).resolves.toMatchObject({ sources: expect.any(Array) });
        expect((await second).sources.length).toBeGreaterThan(0);
    });
});

describe('runtime empty answers', () => {
    beforeEach(() => clearEngineCache());

    it('does not cache an empty answer, so Retry runs the providers again', async () => {
        const empty = { sources: [], subtitles: [], diagnostics: [] };
        const p1 = mockProviders[0] as { getMovieSources: jest.Mock };
        const p2 = mockProviders[1] as { getMovieSources: jest.Mock };
        p1.getMovieSources.mockResolvedValueOnce(empty);
        p2.getMovieSources.mockResolvedValueOnce(empty);
        const callsBefore = p1.getMovieSources.mock.calls.length;

        const failed = await resolve({ kind: 'movie', id: 550 });
        expect(failed.sources).toEqual([]);
        expect(p1.getMovieSources.mock.calls.length).toBe(callsBefore + 1);

        const retried = await resolve({ kind: 'movie', id: 550 });
        expect(retried.sources.length).toBeGreaterThan(0);
        expect(p1.getMovieSources.mock.calls.length).toBe(callsBefore + 2);
    });
});

describe('runtime first-batch', () => {
    beforeEach(() => clearEngineCache());

    it('replays the latest non-final batch to a listener that joins late', async () => {
        // The Detail-prefetch shape: the first caller has no listener, the
        // player joins after the first batch fired and must still get it.
        const p2 = mockProviders[1] as { getMovieSources: jest.Mock };
        p2.getMovieSources.mockImplementationOnce(
            () =>
                new Promise((resolveP2) =>
                    setTimeout(
                        () =>
                            resolveP2({
                                sources: [
                                    {
                                        url: 'https://cdn.example.com/v/720p/video.mp4',
                                        type: 'mp4',
                                        quality: '720p',
                                        streamable: true,
                                    },
                                ],
                                subtitles: [],
                                diagnostics: [],
                            }),
                        250,
                    ),
                ),
        );
        const target = { kind: 'movie', id: 99901 } as const;
        const prefetch = resolve(target);
        await new Promise((r) => setTimeout(r, 40));
        const batches: { count: number; final: boolean }[] = [];
        const joined = resolve(target, {
            onBatch: (b) => batches.push({ count: b.sources.length, final: b.final }),
        });
        await Promise.all([prefetch, joined]);
        expect(batches.some((b) => !b.final && b.count > 0)).toBe(true);
        expect(batches[batches.length - 1]?.final).toBe(true);
    });

    it('emits a first batch before final', async () => {
        const batches: { count: number; final: boolean }[] = [];
        await resolve(
            { kind: 'movie', id: 550 },
            {
                onBatch: (b) => batches.push({ count: b.sources.length, final: b.final }),
            },
        );
        expect(batches.length).toBeGreaterThanOrEqual(1);
        expect(batches[batches.length - 1].final).toBe(true);
    });
});
