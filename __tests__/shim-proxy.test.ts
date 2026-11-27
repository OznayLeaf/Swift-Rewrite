import {
    BaseProvider,
    clearHeaderRegistry,
    headersFor,
    recordedHeaderNames,
    type ProviderMediaObject,
    type ProviderResult,
} from '../core/shims/omss-framework';

class FakeProvider extends BaseProvider {
    readonly id = 'fake';
    readonly name = 'Fake';
    readonly enabled = true;
    readonly BASE_URL = 'https://example.test';
    readonly HEADERS = {};
    readonly capabilities = { supportedContentTypes: ['movies' as const, 'tv' as const] };

    async getMovieSources(media: ProviderMediaObject): Promise<ProviderResult> {
        void media;
        return { sources: [], subtitles: [], diagnostics: [] };
    }

    async getTVSources(media: ProviderMediaObject): Promise<ProviderResult> {
        void media;
        return { sources: [], subtitles: [], diagnostics: [] };
    }

    exposeProxy(url: string, headers?: Record<string, string>): string {
        return this.createProxyUrl(url, headers);
    }
}

describe('framework shim proxy helpers', () => {
    beforeEach(() => clearHeaderRegistry());

    it('returns the stream URL untouched instead of wrapping it in a proxy URL', () => {
        const provider = new FakeProvider();
        const url = 'https://cdn.example.test/movie/550/master.m3u8?token=abc';
        expect(provider.exposeProxy(url, { 'User-Agent': 'Mozilla/5.0' })).toBe(url);
        expect(url).not.toContain('/v1/proxy');
    });

    it('records the headers the provider asked for, keyed by that URL', () => {
        const provider = new FakeProvider();
        const url = 'https://cdn.example.test/master.m3u8';
        provider.exposeProxy(url, { Referer: 'https://embed.example.test/' });
        expect(headersFor(url)).toEqual({ Referer: 'https://embed.example.test/' });
        expect(recordedHeaderNames()).toEqual(['referer']);
    });

    it('records nothing when a provider asks for no headers', () => {
        const provider = new FakeProvider();
        const url = 'https://cdn.example.test/plain.m3u8';
        provider.exposeProxy(url);
        expect(headersFor(url)).toBeUndefined();
        expect(recordedHeaderNames()).toEqual([]);
    });

    it('reports capabilities per content type', () => {
        const provider = new FakeProvider();
        expect(provider.capabilities.supportedContentTypes).toContain('movies');
        expect(provider.capabilities.supportedContentTypes).not.toContain('sub');
    });
});
