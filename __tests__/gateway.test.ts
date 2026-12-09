process.env.EXPO_PUBLIC_SWIFT_GATEWAY_URL = 'https://gateway.test';

import type { StreamSource, SubtitleTrack } from '../src/data/models';

const gateway = require('../src/engine/gateway') as typeof import('../src/engine/gateway');

function source(overrides: Partial<StreamSource> = {}): StreamSource {
    return {
        url: 'https://akm-cdn-play.hitv.ltd/x/master.m3u8',
        quality: '720p',
        type: 'hls',
        streamable: true,
        audio: [],
        label: '720p',
        codec: '',
        heights: [720],
        audioCodecs: [],
        headers: { Referer: 'https://api3.devcorp.me/' },
        webPlayable: false,
        provider: 'ref-onetouchtv',
        ...overrides,
    };
}

describe('gateway allowlist', () => {
    it('enables only the configured providers when a backend exists', () => {
        expect(gateway.gatewayProviderIds()).toEqual(['ref-vixsrc', 'ref-onetouchtv', 'ref-vidlink']);
        expect(gateway.shouldProxyDiscovery('https://vixsrc.to/api/movie/550')?.id).toBe('ref-vixsrc');
        expect(gateway.shouldProxyDiscovery('https://api3.devcorp.me/vod/search?keyword=a')?.id).toBe('ref-onetouchtv');
        expect(gateway.shouldProxyDiscovery('https://enc-dec.app/api/enc-vidlink?text=550')?.id).toBe('ref-vidlink');
        expect(gateway.shouldProxyDiscovery('https://api.themoviedb.org/3/movie/550')).toBeUndefined();
        expect(gateway.shouldProxyDiscovery('https://evil.example/api')).toBeUndefined();
        expect(gateway.shouldProxyDiscovery('not a url')).toBeUndefined();
    });

    it('matches exact hosts and subdomain patterns', () => {
        expect(gateway.hostMatches('vixsrc.to', ['vixsrc.to'])).toBe(true);
        expect(gateway.hostMatches('cdn.vixsrc.to', ['vixsrc.to'])).toBe(false);
        expect(gateway.hostMatches('a.b.example.com', ['*.example.com'])).toBe(true);
        expect(gateway.hostMatches('example.com', ['*.example.com'])).toBe(false);
        expect(gateway.hostMatches('badexample.com', ['*.example.com'])).toBe(false);
    });
});

describe('discovery proxy', () => {
    const originalFetch = globalThis.fetch;
    afterEach(() => {
        globalThis.fetch = originalFetch;
    });

    it('posts the provider and url, then rebuilds status, headers and final url', async () => {
        const transport = jest.fn(async () => {
            const headers = new Headers({
                'content-type': 'application/json',
                'x-swift-status': '201',
                'x-swift-final-url': encodeURI('https://vixsrc.to/final/path'),
            });
            return new Response('{"src":"/embed"}', { status: 200, headers });
        });
        const provider = gateway.shouldProxyDiscovery('https://vixsrc.to/api/movie/550');
        expect(provider).toBeDefined();
        const response = await gateway.proxyProviderRequest(
            'https://vixsrc.to/api/movie/550',
            { method: 'GET', headers: { Referer: 'https://vixsrc.to' } },
            provider!,
            { fetch: transport as unknown as typeof fetch },
        );
        expect(transport).toHaveBeenCalledTimes(1);
        const [url, init] = transport.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toBe('https://gateway.test/api/proxy');
        const body = JSON.parse(String(init.body)) as { provider: string; url: string };
        expect(body.provider).toBe('ref-vixsrc');
        expect(body.url).toBe('https://vixsrc.to/api/movie/550');
        expect(init.credentials).toBe('omit');
        expect(response.status).toBe(201);
        expect(response.headers.get('content-type')).toBe('application/json');
        expect(response.url).toBe('https://vixsrc.to/final/path');
        expect(await response.text()).toBe('{"src":"/embed"}');
    });
});

describe('media preparation', () => {
    const originalFetch = globalThis.fetch;
    afterEach(() => {
        globalThis.fetch = originalFetch;
    });

    it('signs relayed sources, strips headers and marks them web playable', async () => {
        globalThis.fetch = jest.fn(async () =>
            new Response(JSON.stringify({ url: 'https://gateway.test/media?t=signed', expiresAt: Date.now() + 1000 }), {
                status: 200,
                headers: { 'content-type': 'application/json' },
            }),
        ) as unknown as typeof fetch;

        const result = await gateway.prepareGatewayMedia(
            'ref-onetouchtv',
            [source(), source({ url: 'https://akm-cdn-play.hitv.ltd/y/master.m3u8' })],
            [{ url: 'https://akm-cdn-play.hitv.ltd/x/en.vtt', language: 'en', label: 'English' }],
        );
        expect(result.sources).toHaveLength(2);
        for (const entry of result.sources) {
            expect(entry.url).toBe('https://gateway.test/media?t=signed');
            expect(entry.headers).toEqual({});
            expect(entry.webPlayable).toBe(true);
        }
        expect(result.subtitles[0]?.url).toBe('https://gateway.test/media?t=signed');
    });

    it('keeps direct media on its own host and drops browser-forbidden headers', async () => {
        const sign = jest.fn();
        globalThis.fetch = sign as unknown as typeof fetch;
        const result = await gateway.prepareGatewayMedia(
            'ref-vixsrc',
            [source({ url: 'https://vixsrc.to/playlist/1', provider: 'ref-vixsrc' })],
            [],
        );
        expect(sign).not.toHaveBeenCalled();
        expect(result.sources[0]?.url).toBe('https://vixsrc.to/playlist/1');
        expect(result.sources[0]?.headers).toEqual({});
        expect(result.sources[0]?.webPlayable).toBe(true);
    });

    it('marks a source unplayable when signing fails instead of pretending', async () => {
        globalThis.fetch = jest.fn(async () => new Response('{}', { status: 503 })) as unknown as typeof fetch;
        const result = await gateway.prepareGatewayMedia('ref-onetouchtv', [source()], []);
        expect(result.sources[0]?.webPlayable).toBe(false);
    });

    it('does nothing for providers outside the gateway allowlist', async () => {
        const before: StreamSource = source({ provider: 'ref-castletv', headers: { 'User-Agent': 'x' } });
        const result = await gateway.prepareGatewayMedia('ref-castletv', [before], []);
        expect(result.sources[0]).toBe(before);
    });
});

describe('unconfigured gateway', () => {
    it('is inert when no backend URL is configured', () => {
        const saved = process.env.EXPO_PUBLIC_SWIFT_GATEWAY_URL;
        delete process.env.EXPO_PUBLIC_SWIFT_GATEWAY_URL;
        jest.resetModules();
        const inert = require('../src/engine/gateway') as typeof import('../src/engine/gateway');
        expect(inert.gatewayProviderIds()).toEqual([]);
        expect(inert.shouldProxyDiscovery('https://vixsrc.to/api')).toBeUndefined();
        if (saved !== undefined) process.env.EXPO_PUBLIC_SWIFT_GATEWAY_URL = saved;
        jest.resetModules();
    });
});

describe('web transport integration', () => {
    const originalFetch = globalThis.fetch;
    afterEach(() => {
        globalThis.fetch = originalFetch;
        jest.resetModules();
    });

    it('routes an allowlisted provider request through the gateway and not direct', async () => {
        jest.resetModules();
        process.env.EXPO_PUBLIC_SWIFT_GATEWAY_URL = 'https://gateway.test';
        const native = jest.fn(async () =>
            new Response('{"src":"/embed"}', {
                status: 200,
                headers: {
                    'content-type': 'application/json',
                    'x-swift-status': '200',
                    'x-swift-final-url': encodeURI('https://vixsrc.to/final'),
                },
            }),
        );
        globalThis.fetch = native as unknown as typeof fetch;
        const http = require('../src/platform/http.web') as typeof import('../src/platform/http.web');
        http.installHttpAdapter();
        const response = await globalThis.fetch('https://vixsrc.to/api/movie/550');
        expect(native).toHaveBeenCalledTimes(1);
        const [url] = native.mock.calls[0] as unknown as [string];
        expect(url).toBe('https://gateway.test/api/proxy');
        expect(response.status).toBe(200);
        expect(response.url).toBe('https://vixsrc.to/final');
        expect(await response.text()).toBe('{"src":"/embed"}');
    });

    it('leaves non-allowlisted hosts on the direct path', async () => {
        jest.resetModules();
        process.env.EXPO_PUBLIC_SWIFT_GATEWAY_URL = 'https://gateway.test';
        const native = jest.fn(async () => new Response('ok', { status: 200 }));
        globalThis.fetch = native as unknown as typeof fetch;
        const http = require('../src/platform/http.web') as typeof import('../src/platform/http.web');
        http.installHttpAdapter();
        await globalThis.fetch('https://api.themoviedb.org/3/movie/550');
        const [url] = native.mock.calls[0] as unknown as [string];
        expect(url).toBe('https://api.themoviedb.org/3/movie/550');
    });
});

