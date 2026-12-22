import { chunkRefs, parseBuzzConfig } from '../core/adapters/lib/buzz-parse.js';
import { getTwoembedStreams } from '../core/adapters/twoembed.js';

/**
 * The buzz engine (TwoEmbed on vidsrc.buzz, Videm on videm.cc): embed page
 * `var Q` config → race refs → `/_stream` candidates. Measured live: the
 * embed page 403s without any Referer, the race endpoint answers relative
 * stream URLs, and `_stream` requires a desktop Chrome UA.
 */

const Q_JSON = {
    type: 'movie',
    id: 'tt0137523',
    t: 'token-abc',
    ssr: {
        servers: [
            { ref: 'ref-xpm', name: 'Server XPM', lang: null },
            { ref: 'ref-eng', name: 'Server VRH1-English', lang: 'English' },
            { ref: 'ref-hin', name: 'Server Vega-Hindi', lang: 'Hindi' },
        ],
    },
};

function embedPage(): string {
    return `<html><script>var Q = ${JSON.stringify(Q_JSON)};\n</script></html>`;
}

function mockResponse(url: string, body: string, ok = true, status = 200) {
    return { ok, status, url, headers: new Headers(), text: async () => body };
}

describe('buzz config parsing', () => {
    it('extracts the nested Q object (braces inside strings do not end it)', () => {
        const html = `<script>var Q = {"t":"x{y}z","ssr":{"servers":[{"ref":"r1"}]}};\nrest`;
        expect(parseBuzzConfig(html)?.t).toBe('x{y}z');
        expect(parseBuzzConfig(embedPage())?.ssr?.servers).toHaveLength(3);
        expect(parseBuzzConfig('<html>no config here</html>')).toBeNull();
    });

    it('chunks race refs six at a time', () => {
        expect(chunkRefs(['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toEqual([['a', 'b', 'c', 'd', 'e', 'f'], ['g']]);
    });
});

describe('buzz resolution (mocked transport)', () => {
    const originalFetch = global.fetch;
    afterEach(() => {
        global.fetch = originalFetch;
    });

    it('races refs and maps the candidate with its server language and UA header', async () => {
        const seen: string[] = [];
        global.fetch = (async (input: unknown, init?: { headers?: Record<string, string> }) => {
            const url = String(input);
            seen.push(url);
            if (url.includes('/embed/movie/550')) {
                expect(init?.headers?.Referer).toBe('https://www.2embed.cc/');
                return mockResponse(url, embedPage());
            }
            if (url.includes('a=race')) {
                expect(url).toContain(encodeURIComponent('ref-eng'));
                expect(init?.headers?.Referer).toContain('vidsrc.buzz/embed/movie/550');
                return mockResponse(
                    url,
                    JSON.stringify({ cands: [{ ref: 'ref-eng', url: '/_stream?id=abc123', type: 'hls' }] }),
                );
            }
            throw new Error(`unexpected fetch ${url}`);
        }) as typeof fetch;

        const streams = await getTwoembedStreams({ type: 'movie', tmdbId: '550' });
        expect(streams).toHaveLength(1);
        expect(streams[0]?.url).toBe('https://vidsrc.buzz/_stream?id=abc123');
        expect(streams[0]?.type).toBe('hls');
        expect(streams[0]?.audioTracks).toEqual([{ language: 'English' }]);
        expect(streams[0]?.headers?.['User-Agent']).toContain('Chrome/137');
        expect(seen.some((u) => u.includes('vidsrc.buzz/pl/api.php'))).toBe(true);
    });

    it('mints via play when the race comes back empty (XPM servers skipped)', async () => {
        global.fetch = (async (input: unknown) => {
            const url = String(input);
            if (url.includes('/embed/movie/550')) return mockResponse(url, embedPage());
            if (url.includes('a=race')) return mockResponse(url, JSON.stringify({ cands: [] }));
            if (url.includes('a=play')) {
                expect(url).not.toContain('ref-xpm');
                expect(url).toContain('t=token-abc');
                return mockResponse(url, JSON.stringify({ url: '/_stream?id=minted1', type: 'hls' }));
            }
            throw new Error(`unexpected fetch ${url}`);
        }) as typeof fetch;

        const streams = await getTwoembedStreams({ type: 'movie', tmdbId: '550' });
        expect(streams.length).toBeGreaterThan(0);
        expect(streams[0]?.url).toBe('https://vidsrc.buzz/_stream?id=minted1');
    });

});
