import type { StreamSource } from '../src/data/models';
import type { ByteFetch, ByteResponse } from '../src/engine/validator';
import { verifySources } from '../src/engine/verify';

let serial = 0;

function source(over: Partial<StreamSource> = {}): StreamSource {
    serial += 1;
    return {
        url: `https://example.test/${serial}/index.m3u8`,
        quality: '720p',
        type: 'hls',
        streamable: true,
        audio: [],
        label: '',
        codec: 'avc',
        heights: [],
        audioCodecs: [],
        headers: {},
        webPlayable: true,
        provider: 'p',
        ...over,
    };
}

function bytes(text: string): Uint8Array {
    return new TextEncoder().encode(text);
}

function ok(body: string | Uint8Array, contentType = 'application/vnd.apple.mpegurl'): ByteResponse {
    const data = typeof body === 'string' ? bytes(body) : body;
    return { status: 200, contentType, bytes: data, ok: true };
}

const MASTER = [
    '#EXTM3U',
    '#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080',
    'hd/index.m3u8',
    '#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1280x720',
    'sd/index.m3u8',
].join('\n');

const MEDIA = ['#EXTM3U', '#EXT-X-TARGETDURATION:6', '#EXTINF:6,', 'seg0.ts'].join('\n');

const AUDIO_MASTER = [
    '#EXTM3U',
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",LANGUAGE="eng",NAME="English",URI="audio/en.m3u8"',
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",LANGUAGE="ita",NAME="Italian",URI="audio/it.m3u8"',
    '#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080,AUDIO="aud"',
    'hd/index.m3u8',
].join('\n');

const SHARED_AUDIO_MASTER = [
    '#EXTM3U',
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",LANGUAGE="eng",NAME="English",URI="audio/shared.m3u8"',
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",LANGUAGE="ita",NAME="Italian",URI="audio/shared.m3u8"',
    '#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080,AUDIO="aud"',
    'hd/index.m3u8',
].join('\n');

/** A fetcher that answers from a path map and records the requests it saw. */
function fetcher(routes: Record<string, ByteResponse | 'network'>): { fetchBytes: ByteFetch; seen: string[] } {
    const seen: string[] = [];
    const fetchBytes: ByteFetch = async (url) => {
        seen.push(url);
        const path = new URL(url).pathname;
        const route = routes[path];
        if (!route || route === 'network') {
            return { status: 0, contentType: '', bytes: new Uint8Array(), ok: false, error: 'Network request failed' };
        }
        return route;
    };
    return { fetchBytes, seen };
}

describe('verifySources', () => {
    it('reads the real heights from a master and labels the source by them', async () => {
        const item = source({ quality: '2160p', url: 'https://example.test/1/index.m3u8' });
        const { fetchBytes } = fetcher({
            '/1/index.m3u8': ok(MASTER),
            '/1/hd/index.m3u8': ok(MEDIA),
            '/1/hd/seg0.ts': ok(new Uint8Array([0x47, 0x40, 0, 0x10]), 'video/mp2t'),
        });

        const result = await verifySources([item], { platform: 'android', fetchBytes });

        expect(result.checked).toBe(1);
        expect(result.rejected).toBe(0);
        expect(result.sources).toHaveLength(1);
        expect(result.sources[0]?.qualityVerified).toBe(true);
        // The provider said 2160p; the manifest says its tallest is 1080p.
        expect(result.sources[0]?.quality).toBe('1080p');
        expect(result.sources[0]?.heights).toEqual([1080]);
    });

    it('rejects an HLS playlist whose segments are images', async () => {
        const storyboard = source({ url: 'https://example.test/1/index.m3u8' });
        const real = source({ url: 'https://example.test/2/index.m3u8' });
        const { fetchBytes } = fetcher({
            '/1/index.m3u8': ok(
                ['#EXTM3U', '#EXT-X-TARGETDURATION:10', '#EXTINF:6,', 's_0.jpg', '#EXTINF:6,', 's_1.jpg'].join('\n'),
            ),
            // Genuine storyboard frames: JPEG magic bytes under .jpg names.
            // (TS bytes under .jpg names are real video and now validate —
            // see validator.test.ts 'accepts TS segments named .jpg'.)
            '/1/s_0.jpg': ok(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), 'image/jpeg'),
            '/1/s_1.jpg': ok(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), 'image/jpeg'),
            '/2/index.m3u8': ok(MEDIA),
            '/2/seg0.ts': ok(new Uint8Array([0x47]), 'video/mp2t'),
        });

        const result = await verifySources([storyboard, real], { platform: 'android', fetchBytes });

        expect(result.rejected).toBe(1);
        expect(result.sources.map((item) => item.url)).toEqual([real.url]);
    });

    it('drops a source whose host refuses the bytes', async () => {
        const blocked = source({ url: 'https://example.test/1/index.m3u8' });
        const good = source({ url: 'https://example.test/2/index.m3u8' });
        const { fetchBytes } = fetcher({
            '/1/index.m3u8': { status: 403, contentType: 'text/plain', bytes: bytes('no'), ok: false },
            '/2/index.m3u8': ok(MEDIA),
            '/2/seg0.ts': ok(new Uint8Array([0x47]), 'video/mp2t'),
        });

        const result = await verifySources([blocked, good], { platform: 'android', fetchBytes });

        expect(result.rejected).toBe(1);
        expect(result.sources).toHaveLength(1);
        expect(result.sources[0]?.url).toBe(good.url);
    });

    it('leaves a source alone when the probe itself could not reach it', async () => {
        const item = source({ quality: '1080p', url: 'https://example.test/1/index.m3u8' });
        const { fetchBytes } = fetcher({ '/1/index.m3u8': 'network' });

        const result = await verifySources([item], { platform: 'web', fetchBytes });

        expect(result.rejected).toBe(0);
        expect(result.sources[0]).toEqual(item);
    });

    it('never empties a list because every probe was rejected', async () => {
        const one = source({ url: 'https://example.test/1/index.m3u8' });
        const { fetchBytes } = fetcher({
            '/1/index.m3u8': { status: 403, contentType: 'text/plain', bytes: bytes('no'), ok: false },
        });

        const result = await verifySources([one], { platform: 'android', fetchBytes });

        expect(result.rejected).toBe(0);
        expect(result.sources).toHaveLength(1);
        expect(result.sources[0]?.streamable).toBe(false);
    });

    it('leaves a checked source unverified when the playlist names no height', async () => {
        const item = source({ quality: '2160p', url: 'https://example.test/1/index.m3u8' });
        const { fetchBytes } = fetcher({
            '/1/index.m3u8': ok(MEDIA),
            '/1/seg0.ts': ok(new Uint8Array([0x47]), 'video/mp2t'),
        });

        const result = await verifySources([item], { platform: 'android', fetchBytes });

        expect(result.sources[0]?.qualityVerified).toBe(false);
        expect(result.sources[0]?.quality).toBe('2160p');
    });

    it('uses the languages the manifest declares, not the provider label', async () => {
        const item = source({ quality: '1080p', audio: ['en'], url: 'https://example.test/1/index.m3u8' });
        const { fetchBytes } = fetcher({
            '/1/index.m3u8': ok(AUDIO_MASTER),
            '/1/hd/index.m3u8': ok(MEDIA),
            '/1/hd/seg0.ts': ok(new Uint8Array([0x47]), 'video/mp2t'),
        });

        const result = await verifySources([item], { platform: 'android', fetchBytes });

        expect(result.sources[0]?.audio).toEqual(['en', 'it']);
        expect(result.sources[0]?.audioVerified).toBe(true);
    });

    it('drops conflicting language labels that point at one audio file', async () => {
        const item = source({
            quality: '1080p',
            audio: ['en', 'it'],
            url: 'https://example.test/1/index.m3u8',
        });
        const { fetchBytes } = fetcher({
            '/1/index.m3u8': ok(SHARED_AUDIO_MASTER),
            '/1/hd/index.m3u8': ok(MEDIA),
            '/1/hd/seg0.ts': ok(new Uint8Array([0x47]), 'video/mp2t'),
        });

        const result = await verifySources([item], { platform: 'android', fetchBytes });

        expect(result.sources[0]?.audio).toEqual([]);
        expect(result.sources[0]?.audioVerified).toBe(true);
    });

    it('checks the next batch when every leading source is definitely dead', async () => {
        const items = Array.from({ length: 7 }, () => source());
        const routes: Record<string, ByteResponse> = {};
        items.forEach((item, index) => {
            const path = new URL(item.url).pathname;
            if (index < 6) {
                routes[path] = { status: 403, contentType: 'text/plain', bytes: bytes('no'), ok: false };
            } else {
                routes[path] = ok(MEDIA);
                const directory = path.slice(0, path.lastIndexOf('/') + 1);
                routes[`${directory}seg0.ts`] = ok(new Uint8Array([0x47]), 'video/mp2t');
            }
        });
        const { fetchBytes } = fetcher(routes);

        const result = await verifySources(items, { platform: 'android', fetchBytes });

        expect(result.checked).toBe(7);
        expect(result.rejected).toBe(6);
        expect(result.sources).toHaveLength(1);
        expect(result.sources[0]?.url).toBe(items[6]?.url);
    });

    it('reserves budget for Auto-labelled masters beyond the labelled crowd (1080p lives there)', async () => {
        // Six labelled 720p media playlists first (the castletv pattern),
        // then an Auto master whose manifest actually carries 1080p.
        const items: StreamSource[] = [];
        const routes: Record<string, ByteResponse> = {};
        for (let i = 1; i <= 6; i += 1) {
            items.push(source({ url: `https://example.test/${i}/index.m3u8`, quality: '720p' }));
            routes[`/${i}/index.m3u8`] = ok(MEDIA);
            routes[`/${i}/seg0.ts`] = ok(new Uint8Array([0x47]), 'video/mp2t');
        }
        const master = source({ url: 'https://example.test/9/index.m3u8', quality: 'Auto' });
        items.push(master);
        routes['/9/index.m3u8'] = ok(MASTER);
        routes['/9/hd/index.m3u8'] = ok(MEDIA);
        routes['/9/hd/seg0.ts'] = ok(new Uint8Array([0x47]), 'video/mp2t');

        const { fetchBytes, seen } = fetcher(routes);
        const result = await verifySources(items, { platform: 'web', fetchBytes });

        expect(seen.some((url) => url.includes('/9/index.m3u8'))).toBe(true);
        const found = result.sources.find((s) => s.url === master.url);
        expect(found?.qualityVerified).toBe(true);
        expect(found?.quality).toBe('1080p');
    });

    it('keeps master-declared heights when the child probe cannot reach the stream', async () => {
        // The master manifest declares 1080p, but the child playlist fetch
        // fails inconclusively (status 0: timeout/CORS-shaped). The height
        // is host evidence from the manifest and must survive; the source
        // itself stays playable for the player's own first-frame guard.
        const master = source({ url: 'https://example.test/1/index.m3u8', quality: 'Auto' });
        const { fetchBytes } = fetcher({
            '/1/index.m3u8': ok(MASTER),
            '/1/hd/index.m3u8': 'network',
        });

        const result = await verifySources([master], { platform: 'web', fetchBytes });

        expect(result.rejected).toBe(0);
        expect(result.sources).toHaveLength(1);
        expect(result.sources[0]?.quality).toBe('1080p');
        expect(result.sources[0]?.heights).toEqual([1080]);
        expect(result.sources[0]?.qualityVerified).toBe(true);
        expect(result.sources[0]?.streamable).not.toBe(false);
    });

    it('does not discard answered siblings when one probe outruns the budget', async () => {
        const slow = source({ url: 'https://example.test/1/index.m3u8', quality: 'Auto' });
        const fast = source({ url: 'https://example.test/2/index.m3u8', quality: '720p' });
        const fetchBytes: ByteFetch = async (url) => {
            if (url.includes('/1/')) return new Promise<ByteResponse>(() => {});
            if (url.endsWith('/2/index.m3u8')) return ok(MEDIA);
            return ok(new Uint8Array([0x47]), 'video/mp2t');
        };

        const result = await verifySources([slow, fast], {
            platform: 'android',
            fetchBytes,
            budgetMs: 250,
        });

        // The fast source's answer was applied (counted as checked) even
        // though its batch-mate never settled; the slow one is untouched.
        expect(result.checked).toBe(1);
        expect(result.sources).toHaveLength(2);
        expect(result.sources.find((s) => s.url === fast.url)?.streamable).not.toBe(false);
        expect(result.sources.find((s) => s.url === slow.url)).toEqual(slow);
    });

    it('does not spend a request on a progressive file or a checked source', async () => {
        const file = source({ url: 'https://example.test/movie.mp4', type: 'mp4' });
        const checked = source({ qualityVerified: true });
        const { fetchBytes, seen } = fetcher({});

        const result = await verifySources([file, checked], { platform: 'android', fetchBytes });

        expect(seen).toHaveLength(0);
        expect(result.checked).toBe(0);
        expect(result.sources).toHaveLength(2);
    });
});
