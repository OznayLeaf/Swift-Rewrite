import { getVidgoldStreams } from '../core/adapters/vidgold.js';

/**
 * VidGold lanes (g.vidgold.vip JSON API): measured live 2026-12-21 — the
 * Sovereign lane answers an ngcloud HLS source for Dune 2 / Home Alone,
 * all-null lanes mean "nothing for this title", never an error.
 */

function mockResponse(url: string, body: string, ok = true, status = 200) {
    return { ok, status, url, headers: new Headers(), text: async () => body };
}

const MASTER = 'https://cdn2.ngcloud.app/movie/abc.def/bigtits.m3u8';

describe('vidgold lanes (mocked transport)', () => {
    const originalFetch = global.fetch;
    afterEach(() => {
        global.fetch = originalFetch;
    });

    it('fans out over lanes, maps the answering lane, and dedupes subtitles by language', async () => {
        const seen: string[] = [];
        global.fetch = (async (input: unknown, init?: { headers?: Record<string, string> }) => {
            const url = String(input);
            seen.push(url);
            if (url.includes('sources=s4')) {
                expect(init?.headers?.Origin).toBe('https://player.vidgold.net');
                expect(init?.headers?.Referer).toBe('https://player.vidgold.net/embed/movie/550');
                expect(init?.headers?.['Sec-Ch-Ua']).toContain('Chromium');
                return mockResponse(
                    url,
                    JSON.stringify({
                        source: {
                            label: 'Sovereign',
                            h: 804,
                            url: MASTER,
                            qualities: [{ quality: 'Auto', type: 'hls', url: MASTER }],
                        },
                        subtitles: [
                            { label: 'English', file: 'https://cache.vdrk.site/v1/vtt/movie/550/English.vtt' },
                            { label: 'English', file: 'https://cache.vdrk.site/v1/vtt/movie/550/English2.vtt' },
                            { label: 'Hindi', file: 'https://cache.vdrk.site/v1/vtt/movie/550/Hindi.vtt' },
                        ],
                    }),
                );
            }
            return mockResponse(url, JSON.stringify({ source: null, subtitles: [] }));
        }) as typeof fetch;

        const streams = await getVidgoldStreams({ type: 'movie', tmdbId: '550' });

        expect(streams).toHaveLength(1);
        expect(streams[0]?.url).toBe(MASTER);
        expect(streams[0]?.type).toBe('hls');
        expect(streams[0]?.quality).toBe('720p');
        expect(streams[0]?.labelText).toBe('Sovereign');
        expect(streams[0]?.headers?.Origin).toBe('https://player.vidgold.net');
        expect(streams[0]?.subtitles).toEqual([
            { url: 'https://cache.vdrk.site/v1/vtt/movie/550/English.vtt', lang: 'English', format: 'vtt' },
            { url: 'https://cache.vdrk.site/v1/vtt/movie/550/Hindi.vtt', lang: 'Hindi', format: 'vtt' },
        ]);
        expect(seen.some((u) => u.includes('g.vidgold.vip/movie?'))).toBe(true);
        expect(seen.filter((u) => u.includes('sources='))).toHaveLength(7);
    });

    it('builds tv lane URLs with season and episode', async () => {
        const seen: string[] = [];
        global.fetch = (async (input: unknown) => {
            const url = String(input);
            seen.push(url);
            if (url.includes('sources=s2')) {
                return mockResponse(
                    url,
                    JSON.stringify({
                        source: { label: 'Bullion', h: 1080, url: 'https://cdn.example.test/movie/ep1.mp4' },
                        subtitles: [],
                    }),
                );
            }
            return mockResponse(url, JSON.stringify({ source: null, subtitles: [] }));
        }) as typeof fetch;

        const streams = await getVidgoldStreams({ type: 'tv', tmdbId: '1399', s: 1, e: 2 });

        expect(seen[0]).toContain('/tv?');
        expect(seen[0]).toContain('season=1');
        expect(seen[0]).toContain('episode=2');
        expect(streams).toHaveLength(1);
        expect(streams[0]?.type).toBe('mp4');
        expect(streams[0]?.quality).toBe('1080p');
    });

    it('returns no sources when every lane is null or failing', async () => {
        global.fetch = (async (input: unknown) => {
            const url = String(input);
            if (url.includes('sources=s1')) throw new Error('network down');
            return mockResponse(url, JSON.stringify({ source: null, subtitles: [] }), false, 503);
        }) as typeof fetch;

        await expect(getVidgoldStreams({ type: 'movie', tmdbId: '550' })).resolves.toEqual([]);
    });
});
