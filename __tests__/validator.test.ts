import {
    extensionType,
    isImageUri,
    needsCors,
    parsePlaylist,
    rankSources,
    sniffKind,
    sourceScore,
    validateSource,
    webPlayability,
    type ByteFetch,
    type ByteResponse,
    type StreamLike,
} from '../src/engine/validator';

const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);

function response(body: string | Uint8Array, status = 200, contentType = ''): ByteResponse {
    const bytes = typeof body === 'string' ? bytesOf(body) : body;
    return { status, contentType, bytes, ok: status >= 200 && status < 300 };
}

/** Answers by exact URL; anything unmatched is a 404, like a real host. */
function fakeFetch(routes: Record<string, ByteResponse | ((url: string) => ByteResponse)>): ByteFetch {
    return async (url) => {
        const route = routes[url];
        if (!route) return response('not found', 404, 'text/plain');
        return typeof route === 'function' ? route(url) : route;
    };
}

const MASTER = `#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360
low/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080
high/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=9000000,RESOLUTION=3840x2160
uhd/index.m3u8
`;

const MEDIA = `#EXTM3U
#EXT-X-TARGETDURATION:6
#EXTINF:6.0,
seg0.ts
`;

const IMAGE_PLAYLIST = `#EXTM3U
#EXTINF:2.0,
thumb1.jpg
#EXTINF:2.0,
thumb2.jpg
`;

const AUDIO_MASTER = `#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",LANGUAGE="eng",NAME="English",URI="audio/en.m3u8"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",LANGUAGE="ita",NAME="Italian",URI="audio/it.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080,AUDIO="aud"
hd/index.m3u8
`;

const AMBIGUOUS_AUDIO_MASTER = `#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",LANGUAGE="eng",NAME="English",URI="audio/shared.m3u8"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",LANGUAGE="ita",NAME="Italian",URI="audio/shared.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080,AUDIO="aud"
hd/index.m3u8
`;

const DASH = `<?xml version="1.0"?>
<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" mediaPresentationDuration="PT10S">
  <Period>
    <AdaptationSet contentType="video" mimeType="video/mp4">
      <Representation id="v1" width="1920" height="1080" bandwidth="5000000" />
    </AdaptationSet>
    <AdaptationSet contentType="audio" mimeType="audio/mp4" lang="en">
      <Representation id="a1" bandwidth="128000" />
    </AdaptationSet>
  </Period>
</MPD>`;

const host = 'https://cdn.example.test';

describe('parsePlaylist', () => {
    it('reads variants, heights and bandwidths from a master', () => {
        const parsed = parsePlaylist(MASTER);
        expect(parsed.isMaster).toBe(true);
        expect(parsed.variants.map((variant) => variant.height)).toEqual([360, 1080, 2160]);
        expect(parsed.variants[0]?.uri).toBe('low/index.m3u8');
        expect(parsed.segments).toEqual([]);
    });

    it('reads segments, keys and the image-only flag from a media playlist', () => {
        const encrypted = parsePlaylist(`#EXTM3U
#EXT-X-KEY:METHOD=AES-128,URI="key.bin"
#EXTINF:6.0,
seg0.ts
seg1.ts
`);
        expect(encrypted.isMaster).toBe(false);
        expect(encrypted.segments).toEqual(['seg0.ts', 'seg1.ts']);
        expect(encrypted.keys).toEqual(['key.bin']);
        expect(encrypted.encrypted).toBe(true);
        expect(encrypted.imagesOnly).toBe(false);
    });

    it('flags a playlist whose segments are all images (CastleTV non-english titles)', () => {
        expect(parsePlaylist(IMAGE_PLAYLIST).imagesOnly).toBe(true);
        expect(isImageUri('thumb1.jpg')).toBe(true);
        expect(isImageUri('thumb1.jpg?x=1')).toBe(true);
        expect(isImageUri('seg0.ts')).toBe(false);
    });

    it('treats CRLF playlists the same as LF ones', () => {
        expect(parsePlaylist(MASTER.replace(/\n/g, '\r\n')).variants).toHaveLength(3);
    });

    it('reads the audio files and languages a master declares', () => {
        const parsed = parsePlaylist(AUDIO_MASTER);
        expect(parsed.audioRenditions).toEqual([
            { language: 'eng', name: 'English', uri: 'audio/en.m3u8' },
            { language: 'ita', name: 'Italian', uri: 'audio/it.m3u8' },
        ]);
    });
});

describe('sniffKind', () => {
    it('identifies a playlist, HTML, JSON, an empty body and media', () => {
        expect(sniffKind(bytesOf('#EXTM3U\n'))).toBe('playlist');
        expect(sniffKind(bytesOf('  <!doctype html>'))).toBe('html');
        expect(sniffKind(bytesOf('{"message":""}'))).toBe('json');
        expect(sniffKind(new Uint8Array())).toBe('empty');
        expect(sniffKind(new Uint8Array([0x47, 0x40, 0x11, 0x10]))).toBe('media');
    });

    it('ignores a UTF-8 BOM before the playlist tag', () => {
        expect(sniffKind(bytesOf('\uFEFF#EXTM3U\n'))).toBe('playlist');
    });
});

describe('validateSource', () => {
    const masterUrl = `${host}/master.m3u8`;
    const source: StreamLike = { url: masterUrl, type: 'hls', quality: '1080p' };

    it('accepts a master -> child -> first segment chain and reports the heights', async () => {
        const fetchBytes = fakeFetch({
            [masterUrl]: response(MASTER, 200, 'application/vnd.apple.mpegurl'),
            [`${host}/high/index.m3u8`]: response(MEDIA, 200, 'application/vnd.apple.mpegurl'),
            [`${host}/high/seg0.ts`]: response(new Uint8Array([0x47, 0x40, 0x11, 0x10])),
        });
        const validation = await validateSource(source, fetchBytes);
        expect(validation.valid).toBe(true);
        expect(validation.kind).toBe('hls');
        expect(validation.heights).toEqual([2160, 1080, 360]);
        expect(validation.steps.map((step) => step.step)).toEqual(['master', 'child', 'segment']);
        // 2160p is above the 1080p ceiling the reference engine used.
        expect(validation.steps[1]?.url).toBe('cdn.example.test/high/index.m3u8');
    });

    it('accepts a DASH manifest and reports its heights and audio language', async () => {
        const dash: StreamLike = { url: `${host}/movie.mpd`, type: 'dash', quality: '2160p' };
        const validation = await validateSource(
            dash,
            fakeFetch({ [dash.url]: response(DASH, 200, 'application/dash+xml') }),
        );
        expect(validation.valid).toBe(true);
        expect(validation.kind).toBe('dash');
        expect(validation.heights).toEqual([1080]);
        expect(validation.audioLanguages).toEqual(['en']);
        expect(validation.audioDeclared).toBe(true);
    });

    it('rejects an HTML body served at a .mpd URL', async () => {
        const dash: StreamLike = { url: `${host}/movie.mpd`, type: 'dash', quality: '1080p' };
        const validation = await validateSource(
            dash,
            fakeFetch({ [dash.url]: response('<html>blocked</html>', 200, 'text/html') }),
        );
        expect(validation.valid).toBe(false);
        expect(validation.reason).toBe('master is an HTML page');
    });

    it('names two audio tracks when their URIs differ, and flags one shared URI', async () => {
        const master = `${host}/master.m3u8`;
        const routes = (body: string) => ({
            [master]: response(body),
            [`${host}/hd/index.m3u8`]: response(MEDIA),
            [`${host}/hd/seg0.ts`]: response(new Uint8Array([0x47, 0x40])),
        });
        const clear = await validateSource(
            { url: master, type: 'hls', quality: '1080p' },
            fakeFetch(routes(AUDIO_MASTER)),
        );
        expect(clear.audioLanguages).toEqual(['eng', 'ita']);
        expect(clear.audioAmbiguous).toBe(false);

        const shared = await validateSource(
            { url: master, type: 'hls', quality: '1080p' },
            fakeFetch(routes(AMBIGUOUS_AUDIO_MASTER)),
        );
        expect(shared.audioLanguages).toEqual([]);
        expect(shared.audioAmbiguous).toBe(true);
    });

    it('falls through to the next segment when the first segment is empty (measured buzz quirk)', async () => {
        const twoSegMedia = `#EXTM3U
#EXT-X-TARGETDURATION:6
#EXTINF:6.0,
seg0.ts
#EXTINF:6.0,
seg1.ts
`;
        const fetchBytes = fakeFetch({
            [masterUrl]: response(MASTER, 200, 'application/vnd.apple.mpegurl'),
            [`${host}/high/index.m3u8`]: response(twoSegMedia, 200, 'application/vnd.apple.mpegurl'),
            [`${host}/high/seg0.ts`]: response(new Uint8Array([])),
            [`${host}/high/seg1.ts`]: response(new Uint8Array([0x47, 0x40, 0x11, 0x10])),
        });
        const validation = await validateSource(source, fetchBytes);
        expect(validation.valid).toBe(true);
        expect(validation.steps.filter((step) => step.step === 'segment')).toHaveLength(2);
    });

    it('still rejects when every probed segment is empty', async () => {
        const twoSegMedia = `#EXTM3U
#EXT-X-TARGETDURATION:6
#EXTINF:6.0,
seg0.ts
#EXTINF:6.0,
seg1.ts
`;
        const fetchBytes = fakeFetch({
            [masterUrl]: response(MASTER, 200, 'application/vnd.apple.mpegurl'),
            [`${host}/high/index.m3u8`]: response(twoSegMedia, 200, 'application/vnd.apple.mpegurl'),
            [`${host}/high/seg0.ts`]: response(new Uint8Array([])),
            [`${host}/high/seg1.ts`]: response(new Uint8Array([])),
        });
        const validation = await validateSource(source, fetchBytes);
        expect(validation.valid).toBe(false);
        expect(validation.reason).toBe('first segment is empty');
    });

    it('rejects an image-only playlist with a named reason', async () => {
        const fetchBytes = fakeFetch({
            [masterUrl]: response(MEDIA.replace('seg0.ts', 'thumb.jpg')),
            [`${host}/thumb.jpg`]: response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])),
        });
        const validation = await validateSource(source, fetchBytes);
        expect(validation.valid).toBe(false);
        expect(validation.imagesOnly).toBe(true);
        expect(validation.reason).toBe('image playlist');
    });

    it('accepts a master whose first segment is a WEBP placeholder but later segments are TS (planetary pattern)', async () => {
        // Measured 2026-12-21: planetary interleaves 72-byte WEBP segments
        // among TS segments; segment 0 is WEBP on all three probed titles
        // while segment 1 is TS. One image must not condemn the master.
        const twoSegMedia = `#EXTM3U
#EXT-X-TARGETDURATION:6
#EXTINF:6.0,
seg0.ts
#EXTINF:6.0,
seg1.ts
`;
        const webpPlaceholder = new Uint8Array(72);
        webpPlaceholder.set(bytesOf('RIFF'), 0);
        webpPlaceholder.set(bytesOf('WEBP'), 8);
        const fetchBytes = fakeFetch({
            [masterUrl]: response(MASTER, 200, 'application/vnd.apple.mpegurl'),
            [`${host}/high/index.m3u8`]: response(twoSegMedia, 200, 'application/vnd.apple.mpegurl'),
            [`${host}/high/seg0.ts`]: response(webpPlaceholder, 200, 'image/webp'),
            [`${host}/high/seg1.ts`]: response(new Uint8Array([0x47, 0x40, 0x11, 0x10]), 200, 'video/mp2t'),
        });
        const validation = await validateSource(source, fetchBytes);
        expect(validation.valid).toBe(true);
        expect(validation.imagesOnly).toBe(false);
        expect(validation.heights).toEqual([2160, 1080, 360]);
    });

    it('accepts TS segments named .jpg (hscow serves media under image names)', async () => {
        const fetchBytes = fakeFetch({
            [masterUrl]: response(MEDIA.replace('seg0.ts', '0.jpg')),
            [`${host}/0.jpg`]: response(new Uint8Array([0x47, 0x40, 0x11, 0x10])),
        });
        const validation = await validateSource(source, fetchBytes);
        expect(validation.valid).toBe(true);
        expect(validation.imagesOnly).toBe(false);
    });

    it('reads muxed TS audio languages from the segment PMT (hscow multi-audio)', async () => {
        const packet = (pid: number, payload: Uint8Array, pusi = false): Uint8Array => {
            const out = new Uint8Array(188).fill(0xff);
            out[0] = 0x47;
            out[1] = (pusi ? 0x40 : 0x00) | ((pid >> 8) & 0x1f);
            out[2] = pid & 0xff;
            out[3] = 0x10;
            out.set(payload.subarray(0, 184), 4);
            return out;
        };
        const section = (tableId: number, body: Uint8Array): Uint8Array => {
            const sectionLength = body.length + 4;
            const out = new Uint8Array(1 + 3 + body.length + 4);
            out[0] = 0;
            out[1] = tableId;
            out[2] = 0xb0 | ((sectionLength >> 8) & 0x0f);
            out[3] = sectionLength & 0xff;
            out.set(body, 4);
            return out;
        };
        const desc = (lang: string) => new Uint8Array([0x0a, 0x03, ...[...lang].map((c) => c.charCodeAt(0))]);
        const entry = (type: number, pid: number, lang?: string): Uint8Array => {
            const d = lang ? desc(lang) : new Uint8Array([]);
            const out = new Uint8Array(5 + d.length);
            out[0] = type;
            out[1] = 0xe0 | ((pid >> 8) & 0x1f);
            out[2] = pid & 0xff;
            out[3] = 0xf0 | ((d.length >> 8) & 0x0f);
            out[4] = d.length & 0xff;
            out.set(d, 5);
            return out;
        };
        const patBody = new Uint8Array([
            0x00,
            0x01,
            0xc1,
            0x00,
            0x00,
            0x00,
            0x01,
            0xe0 | ((4096 >> 8) & 0x1f),
            4096 & 0xff,
        ]);
        const pmtEntries = Buffer.concat([
            Buffer.from(entry(0x1b, 256)),
            Buffer.from(entry(0x0f, 257, 'hin')),
            Buffer.from(entry(0x0f, 262, 'eng')),
        ]);
        const pmtBody = Buffer.concat([
            Buffer.from([0x00, 0x01, 0xc1, 0x00, 0x00, 0xe1, 0x00, 0xf0, 0x00]),
            pmtEntries,
        ]);
        const segment = new Uint8Array([
            ...packet(0, section(0x00, patBody), true),
            ...packet(4096, section(0x02, new Uint8Array(pmtBody)), true),
            ...packet(256, new Uint8Array([0x00, 0x00, 0x01])),
            ...packet(257, new Uint8Array([0x00, 0x00, 0x01])),
        ]);
        const fetchBytes = fakeFetch({
            [masterUrl]: response(MEDIA),
            [`${host}/seg0.ts`]: response(segment, 200, 'video/mp2t'),
        });
        const validation = await validateSource(source, fetchBytes);
        expect(validation.valid).toBe(true);
        expect(validation.audioDeclared).toBe(true);
        expect(validation.audioLanguages).toEqual(['hi', 'en']);
    });

    it('sniffs image magic bytes regardless of the segment name', async () => {
        const fetchBytes = fakeFetch({
            [masterUrl]: response(MEDIA),
            [`${host}/seg0.ts`]: response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])),
        });
        const validation = await validateSource(source, fetchBytes);
        expect(validation.valid).toBe(false);
        expect(validation.reason).toBe('image playlist');
    });

    it('names the phase when the child playlist is refused (403)', async () => {
        const fetchBytes = fakeFetch({
            [masterUrl]: response(MASTER),
            [`${host}/high/index.m3u8`]: response('{"message":""}', 403, 'application/json'),
        });
        const validation = await validateSource(source, fetchBytes);
        expect(validation.valid).toBe(false);
        expect(validation.reason).toBe('child playlist HTTP 403');
        expect(validation.steps.map((step) => step.step)).toEqual(['master', 'child']);
    });

    it('rejects an HTML page served as a master', async () => {
        const validation = await validateSource(
            source,
            fakeFetch({ [masterUrl]: response('<!doctype html><title>no</title>') }),
        );
        expect(validation.valid).toBe(false);
        expect(validation.reason).toBe('master is an HTML page');
    });

    it('reports a timeout as the reason instead of throwing', async () => {
        const validation = await validateSource(source, async () => ({
            status: 0,
            contentType: '',
            bytes: new Uint8Array(),
            ok: false,
            error: 'timeout',
        }));
        expect(validation.valid).toBe(false);
        expect(validation.reason).toBe('timeout');
    });

    it('validates a progressive file and records Range support', async () => {
        const file: StreamLike = { url: `${host}/movie.mp4`, type: 'mp4', quality: '1080p' };
        const withRange = await validateSource(
            file,
            fakeFetch({
                [file.url]: response(new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]), 206, 'video/mp4'),
            }),
        );
        expect(withRange.valid).toBe(true);
        expect(withRange.rangeSupported).toBe(true);

        const withoutRange = await validateSource(
            file,
            fakeFetch({
                [file.url]: response(new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]), 200, 'video/mp4'),
            }),
        );
        expect(withoutRange.valid).toBe(true);
        expect(withoutRange.rangeSupported).toBe(false);
    });

    it('rejects an HTML error page from a progressive URL (DahmerMovies 403 body)', async () => {
        const file: StreamLike = { url: `${host}/movie.mp4`, type: 'mp4', quality: '1080p' };
        const validation = await validateSource(file, fakeFetch({ [file.url]: response('<html>blocked</html>') }));
        expect(validation.valid).toBe(false);
        expect(validation.reason).toBe('HTML instead of media');
    });

    it('follows an untyped source that is really a playlist (VixSrc /playlist/ID)', async () => {
        const untyped: StreamLike = { url: `${host}/playlist/abc`, type: 'http', quality: '720p' };
        const validation = await validateSource(
            untyped,
            fakeFetch({
                [untyped.url]: response(MEDIA, 200, 'text/html'),
                [`${host}/playlist/seg0.ts`]: response(new Uint8Array([0x47, 0x40])),
            }),
        );
        expect(validation.valid).toBe(true);
        expect(validation.kind).toBe('hls');
    });
});

describe('ranking', () => {
    const sources: StreamLike[] = [
        { url: `${host}/2160.mp4`, type: 'mp4', quality: '2160p' },
        { url: `${host}/720.mp4`, type: 'mp4', quality: '720p' },
        { url: `${host}/master.m3u8`, type: 'hls', quality: '720p' },
        { url: 'https://x.googleusercontent.com/f/1080.mp4', type: 'mp4', quality: '1080p' },
    ];

    it('prefers HLS, then progressive up to 1080p, and never a Google download link', () => {
        const ranked = rankSources(sources).map((source) => source.url.replace(host, ''));
        expect(ranked[0]).toBe('/master.m3u8');
        expect(ranked[1]).toBe('/720.mp4');
        expect(ranked.at(-1)).toBe('https://x.googleusercontent.com/f/1080.mp4');
    });

    it('sinks a source that failed validation below one that passed', () => {
        const worst: StreamLike = { url: `${host}/dead.mp4`, type: 'mp4', quality: '1080p' };
        const ranked = rankSources([...sources, worst], new Map([[worst.url, { valid: false } as never]]));
        expect(ranked[0]?.url).toBe(`${host}/master.m3u8`);
        expect(ranked.at(-1)?.url).toBe(worst.url);
    });

    it('keeps the input order for equal scores', () => {
        const a: StreamLike = { url: `${host}/a.mp4`, type: 'mp4', quality: '720p' };
        const b: StreamLike = { url: `${host}/b.mp4`, type: 'mp4', quality: '720p' };
        expect(rankSources([a, b]).map((source) => source.url)).toEqual([a.url, b.url]);
        expect(sourceScore(a)).toBe(sourceScore(b));
    });
});

describe('webPlayability', () => {
    const caps = { hls: 'hlsjs' as const, mp4: true, mkv: false, webm: true };

    it('offers HLS, MP4 and WebM, and refuses MKV and DASH with a reason', () => {
        expect(webPlayability({ url: `${host}/a.m3u8`, type: 'hls', quality: '720p' }, caps).playable).toBe(true);
        expect(webPlayability({ url: `${host}/a.mp4`, type: 'mp4', quality: '720p' }, caps).playable).toBe(true);
        expect(webPlayability({ url: `${host}/a.mkv`, type: 'mkv', quality: '1080p' }, caps)).toEqual({
            playable: false,
            reason: 'MKV is not playable in this browser',
        });
        expect(webPlayability({ url: `${host}/a.mpd`, type: 'dash', quality: '1080p' }, caps).playable).toBe(false);
    });

    it('refuses HLS when the browser has neither native support nor MediaSource', () => {
        const verdict = webPlayability(
            { url: `${host}/a.m3u8`, type: 'hls', quality: '720p' },
            {
                ...caps,
                hls: 'none',
            },
        );
        expect(verdict.playable).toBe(false);
        expect(verdict.reason).toContain('HLS');
    });

    it('classifies by extension when a source arrives as type http', () => {
        expect(extensionType(`${host}/x/y.M3U8?token=1`)).toBe('hls');
        expect(extensionType(`${host}/y.mkv`)).toBe('mkv');
        expect(extensionType(`${host}/playlist/123`)).toBe('http');
    });

    it('records that only HLS needs CORS to be read by the player', () => {
        expect(needsCors({ url: `${host}/a.m3u8`, type: 'hls', quality: '720p' })).toBe(true);
        expect(needsCors({ url: `${host}/a.mp4`, type: 'mp4', quality: '720p' })).toBe(false);
    });
});
