import { base64Decode, decodeFilename, headFilename, hostOf, originOf, request, rot13 } from '../core/adapters/http.js';

/**
 * `core/adapters/http.js` is the one transport all seven live reference adapters
 * share, so its contract is tested rather than assumed: a timeout that aborts, a
 * default UA that a caller can override, headers read case-insensitively, and the
 * filename helpers 4KHDHub's labels depend on.
 */

const realFetch = globalThis.fetch;

function mockFetch(handler: (url: string, init: RequestInit) => Promise<Response> | Response) {
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
        handler(String(input), init ?? {}),
    ) as unknown as typeof fetch;
}

afterEach(() => {
    globalThis.fetch = realFetch;
});

describe('request', () => {
    it('sends the default User-Agent and follows redirects', async () => {
        let seen: RequestInit | undefined;
        mockFetch((_url, init) => {
            seen = init;
            return new Response('ok', { status: 200 });
        });

        const response = await request('https://example.test/page');
        expect(response.status).toBe(200);
        expect(response.text).toBe('ok');
        expect(String((seen?.headers as Record<string, string>)['User-Agent'])).toContain('Mozilla/5.0');
        expect(seen?.redirect).toBe('follow');
    });

    it('lets a caller override the User-Agent without losing the default headers', async () => {
        let seen: Record<string, string> | undefined;
        mockFetch((_url, init) => {
            seen = init.headers as Record<string, string>;
            return new Response('', { status: 200 });
        });

        await request('https://example.test/', {
            headers: { 'User-Agent': 'okhttp/4.9.3', Accept: 'application/json' },
        });
        expect(seen?.['User-Agent']).toBe('okhttp/4.9.3');
        expect(seen?.Accept).toBe('application/json');
    });

    it('aborts a request that outlives its timeout', async () => {
        mockFetch(
            (_url, init) =>
                new Promise((_resolve, reject) => {
                    init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
                }),
        );

        await expect(request('https://example.test/slow', { timeoutMs: 20 })).rejects.toThrow('aborted');
    });

    it('exposes response headers case-insensitively', async () => {
        mockFetch(() => new Response('', { status: 200, headers: { 'HX-Redirect': 'https://next.test/x' } }));
        const response = await request('https://example.test/');
        expect(response.headers.get('hx-redirect')).toBe('https://next.test/x');
        expect(response.headers.get('missing')).toBeNull();
    });

    it('keeps the final URL after a redirect', async () => {
        mockFetch(() => new Response('', { status: 200 }));
        const response = await request('https://example.test/start');
        expect(response.url).toBe('https://example.test/start');
    });
});

describe('headFilename', () => {
    it('reads a filename from content-disposition', async () => {
        mockFetch(
            () =>
                new Response('', {
                    status: 200,
                    headers: { 'content-disposition': 'attachment; filename="Movie.2024.1080p.mkv"' },
                }),
        );
        expect(await headFilename('https://example.test/download')).toBe('Movie.2024.1080p.mkv');
    });

    it('falls back to the last path segment without its extension', async () => {
        mockFetch(() => new Response('', { status: 200 }));
        expect(await headFilename('https://example.test/files/Some.Movie.720p.mp4?token=1')).toBe('Some.Movie.720p');
    });

    it('returns null instead of throwing when the host refuses', async () => {
        mockFetch(() => {
            throw new Error('nope');
        });
        expect(await headFilename('https://example.test/x')).toBeNull();
    });
});

describe('encoding helpers', () => {
    it('rot13 is its own inverse', () => {
        expect(rot13('Hello, World!')).toBe('Uryyb, Jbeyq!');
        expect(rot13(rot13('Swift'))).toBe('Swift');
    });

    it('decodes base64 to utf8', () => {
        expect(base64Decode(Buffer.from('https://cdn.test/x', 'utf8').toString('base64'))).toBe('https://cdn.test/x');
    });

    it('strips the UTF-8 marker some hosts prepend to a filename', () => {
        expect(decodeFilename('UTF-8Movie%20Name.mkv')).toBe('Movie Name.mkv');
        expect(decodeFilename('plain.mkv')).toBe('plain.mkv');
    });
});

describe('url helpers', () => {
    it('reports host and origin and degrades on garbage', () => {
        expect(hostOf('https://api.hlowb.com/x')).toBe('api.hlowb.com');
        expect(originOf('https://api.hlowb.com/x?y=1')).toBe('https://api.hlowb.com');
        expect(hostOf('not a url')).toBe('');
        expect(originOf('not a url')).toBe('');
    });
});
