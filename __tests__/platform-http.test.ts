const originalFetch = globalThis.fetch;

afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.resetModules();
});

describe('web HTTP adapter', () => {
    it('installs once and wraps the transport it captured, not itself', async () => {
        jest.resetModules();
        const native = jest.fn(async () => new Response('{}', { status: 200 }));
        globalThis.fetch = native as unknown as typeof fetch;

        const http = require('../src/platform/http.web') as typeof import('../src/platform/http.web');
        http.installHttpAdapter();
        const wrapped = globalThis.fetch;
        http.installHttpAdapter();
        expect(globalThis.fetch).toBe(wrapped);

        await wrapped('https://api.themoviedb.org/3/tv/550', {
            headers: { Authorization: 'Bearer token', Referer: 'https://evil.test/' },
        });

        expect(native).toHaveBeenCalledTimes(1);
        const init = native.mock.calls[0]?.[1] as RequestInit;
        const headers = init.headers as Record<string, string>;
        // TMDb needs its bearer to survive the adapter, or Detail dies after
        // the engine first installs it.
        expect(headers.Authorization).toBe('Bearer token');
        // A provider's recorded Referer cannot be set by a browser anyway.
        expect(headers.Referer).toBeUndefined();
        expect(init.mode).toBe('cors');
        expect(init.credentials).toBe('omit');
    });

    it('refuses an already-aborted request without calling the transport', async () => {
        jest.resetModules();
        const native = jest.fn(async () => new Response('{}', { status: 200 }));
        globalThis.fetch = native as unknown as typeof fetch;

        const http = require('../src/platform/http.web') as typeof import('../src/platform/http.web');
        http.installHttpAdapter();

        const controller = new AbortController();
        controller.abort();
        await expect(
            globalThis.fetch('https://api.themoviedb.org/3/tv/550', { signal: controller.signal }),
        ).rejects.toMatchObject({ name: 'AbortError' });
        expect(native).not.toHaveBeenCalled();
    });
});
