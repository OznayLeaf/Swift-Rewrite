import { getLookmovieStreams } from '../core/adapters/lookmovie.js';

/**
 * LookMovie (lmscript.xyz JSON API): search by title, match on
 * normalized title + year, then read streams from the view response.
 * Measured live 2026-12-22 on Dune: Part Two / Spider-Man: Brand New
 * Day / Home Alone / Breaking Bad S1E1 (TS segments).
 */

function mockResponse(url: string, body: string, ok = true, status = 200) {
    return { ok, status, url, headers: new Headers(), text: async () => body };
}

describe('lookmovie (mocked transport)', () => {
    const originalFetch = global.fetch;
    afterEach(() => {
        global.fetch = originalFetch;
    });

    it('matches by title and year, emits ordered quality streams and deduped subtitles', async () => {
        const seen: string[] = [];
        global.fetch = (async (input: unknown) => {
            const url = String(input);
            seen.push(url);
            if (url.includes('/v1/movies?')) {
                return mockResponse(
                    url,
                    JSON.stringify({
                        items: [
                            { title: 'Dune: Part Two', year: '1984', id_movie: 'old' },
                            { title: 'Dune: Part Two', year: '2024', id_movie: '129562' },
                        ],
                    }),
                );
            }
            if (url.includes('/v1/movies/view')) {
                expect(url).toContain('id=129562');
                expect(url).toContain('expand=streams%2Csubtitles');
                return mockResponse(
                    url,
                    JSON.stringify({
                        streams: {
                            '720p': 'https://srv.example.test/aes/720.m3u8',
                            '1080p': 'https://srv.example.test/aes/1080.m3u8',
                        },
                        subtitles: [
                            { language: 'English', url: '/subs/en.vtt' },
                            { language: 'English', url: '/subs/en2.vtt' },
                            { language: 'Hindi', url: '/subs/hi.vtt' },
                        ],
                    }),
                );
            }
            throw new Error(`unexpected fetch ${url}`);
        }) as typeof fetch;

        const streams = await getLookmovieStreams({
            type: 'movie',
            tmdbId: '693134',
            title: 'Dune: Part Two',
            releaseYear: '2024',
        });

        expect(streams.map((s) => s.quality)).toEqual(['1080p', '720p']);
        expect(streams[0]?.headers?.['User-Agent']).toContain('Chrome/134');
        expect(streams[0]?.subtitles).toEqual([
            { url: 'https://lmscript.xyz/subs/en.vtt', lang: 'English', format: 'vtt' },
            { url: 'https://lmscript.xyz/subs/hi.vtt', lang: 'Hindi', format: 'vtt' },
        ]);
        expect(seen[0]).toContain('filters[q]=Dune%3A%20Part%20Two');
    });

    it('resolves tv via the episode id', async () => {
        global.fetch = (async (input: unknown) => {
            const url = String(input);
            if (url.includes('/v1/shows?') && url.includes('filters')) {
                return mockResponse(
                    url,
                    JSON.stringify({ items: [{ title: 'Breaking Bad', year: '2008', id_show: '1' }] }),
                );
            }
            if (url.includes('/v1/shows?')) {
                return mockResponse(
                    url,
                    JSON.stringify({
                        episodes: [
                            { season: '1', episode: '1', id: 'ep11' },
                            { season: '1', episode: '2', id: 'ep12' },
                        ],
                    }),
                );
            }
            if (url.includes('/v1/episodes/view')) {
                expect(url).toContain('id=ep12');
                return mockResponse(
                    url,
                    JSON.stringify({ streams: { '480p': 'https://srv.example.test/ep12.mp4' }, subtitles: [] }),
                );
            }
            throw new Error(`unexpected fetch ${url}`);
        }) as typeof fetch;

        const streams = await getLookmovieStreams({
            type: 'tv',
            tmdbId: '1399',
            title: 'Breaking Bad',
            releaseYear: '2008',
            s: 1,
            e: 2,
        });

        expect(streams).toHaveLength(1);
        expect(streams[0]?.type).toBe('mp4');
        expect(streams[0]?.quality).toBe('480p');
    });

    it('returns nothing when no candidate matches the title', async () => {
        let calls = 0;
        global.fetch = (async (input: unknown) => {
            calls += 1;
            return mockResponse(
                String(input),
                JSON.stringify({ items: [{ title: 'Some Other Film', year: '2024', id_movie: '9' }] }),
            );
        }) as typeof fetch;

        await expect(
            getLookmovieStreams({ type: 'movie', tmdbId: '1', title: 'Dune: Part Two', releaseYear: '2024' }),
        ).resolves.toEqual([]);
        expect(calls).toBe(1);
    });

    it('refuses to guess when same-title candidates exist but none matches the year', async () => {
        global.fetch = (async (input: unknown) =>
            mockResponse(
                String(input),
                JSON.stringify({
                    items: [
                        { title: 'The Lion King', year: '1994', id_movie: 'a' },
                        { title: 'The Lion King', year: '2019', id_movie: 'b' },
                    ],
                }),
            )) as typeof fetch;

        await expect(
            getLookmovieStreams({ type: 'movie', tmdbId: '2', title: 'The Lion King', releaseYear: '2026' }),
        ).resolves.toEqual([]);
    });
});
