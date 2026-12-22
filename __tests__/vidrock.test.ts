import { createCipheriv } from 'node:crypto';

import {
    decryptVidrockUrl,
    getVidrockStreams,
    vidrockHeadersFor,
    vidrockQualityFromUrl,
} from '../core/adapters/vidrock.js';

/**
 * The VidRock adapter's contract (measured live 2026-12): plain TMDB ids,
 * AES-256-GCM encrypted per-server URLs under the public bundle key, and
 * per-host header rules discovered by probing each CDN family.
 */

const KEY_HEX = '7f3e9c2a8b5d1f4e6a9c3b7d2e5f8a1c4b6d9e2f5a8c1b4d7e9f2a5c8b1d4e7f';

function encryptLikeFrontend(plaintext: string): string {
    const iv = Buffer.from('000102030405060708090a0b', 'hex');
    const cipher = createCipheriv('aes-256-gcm', Buffer.from(KEY_HEX, 'hex'), iv);
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([iv, ciphertext, tag]).toString('base64url');
}

describe('vidrock decrypt', () => {
    it('round-trips the frontend AES-GCM shape (IV prefix, tag suffix, base64url)', () => {
        const url = 'https://img1.hscow.com/hls/abc/720/index.m3u8?Expires=1&Signature=x';
        expect(decryptVidrockUrl(encryptLikeFrontend(url))).toBe(url);
    });

    it('rejects tampered ciphertext instead of returning garbage', () => {
        const good = encryptLikeFrontend('https://img1.hscow.com/hls/720/index.m3u8');
        const bytes = Buffer.from(good, 'base64url');
        bytes[20] = (bytes[20] ?? 0) ^ 0xff;
        expect(() => decryptVidrockUrl(bytes.toString('base64url'))).toThrow();
    });
});

describe('vidrock header rules (measured per CDN family)', () => {
    it('planetaryodyssey and ngcloud need the vidrock.net Referer/Origin', () => {
        expect(vidrockHeadersFor('https://planetaryodyssey.xyz/movie/x/bigtits.m3u8')).toEqual({
            Referer: 'https://vidrock.net/',
            Origin: 'https://vidrock.net',
        });
        expect(vidrockHeadersFor('https://cdn2.ngcloud.app/movie/x/bigtits.m3u8').Referer).toBe('https://vidrock.net/');
    });

    it('hscow/fcxmb signed HLS needs no headers (browser-playable)', () => {
        expect(vidrockHeadersFor('https://img1.hscow.com/hls/720/index.m3u8')).toEqual({});
        expect(vidrockHeadersFor('https://img1.fcxmb.com/hls/720/index.m3u8')).toEqual({});
    });

    it('heights come from the signed path segment, masters stay Auto', () => {
        expect(vidrockQualityFromUrl('https://img1.hscow.com/hls_mps/x/1080/index.m3u8')).toBe('1080p');
        expect(vidrockQualityFromUrl('https://planetaryodyssey.xyz/movie/x.y/bigtits.m3u8')).toBe('Auto');
    });
});

describe('vidrock adapter flow (mocked transport)', () => {
    const originalFetch = global.fetch;
    afterEach(() => {
        global.fetch = originalFetch;
    });

    it('decrypts servers, maps languages, attaches subtitles once', async () => {
        const novaUrl = 'https://planetaryodyssey.xyz/movie/abc.def/bigtits.m3u8';
        const lyraUrl = 'https://img1.hscow.com/hls/xyz/720/index_287.m3u8?Expires=1&Signature=s';
        const api = {
            Nova: { url: encryptLikeFrontend(novaUrl), language: 'English', flag: 'us', type: 'hls' },
            Lyra: { url: encryptLikeFrontend(lyraUrl), language: 'English', flag: 'us', type: 'hls' },
            Orion: { url: '', language: '', flag: '', type: '' },
        };
        global.fetch = (async (input: unknown) => {
            const url = String(input);
            if (url.includes('vidrock.net/api/movie/550')) {
                return { ok: true, status: 200, url, headers: new Headers(), text: async () => JSON.stringify(api) };
            }
            if (url.includes('sub.vdrk.site/v2/movie/550')) {
                return {
                    ok: true,
                    status: 200,
                    url,
                    headers: new Headers(),
                    text: async () =>
                        JSON.stringify([
                            { label: 'English', file: 'https://cache.vdrk.site/v3/movie/550/English.vtt' },
                        ]),
                };
            }
            throw new Error(`unexpected fetch ${url}`);
        }) as typeof fetch;

        const streams = await getVidrockStreams({ type: 'movie', tmdbId: '550' });
        expect(streams).toHaveLength(2);
        expect(streams[0]?.url).toBe(novaUrl);
        expect(streams[0]?.headers).toEqual({ Referer: 'https://vidrock.net/', Origin: 'https://vidrock.net' });
        expect(streams[0]?.audioTracks).toEqual([{ language: 'English' }]);
        expect(streams[0]?.subtitles).toEqual([
            { url: 'https://cache.vdrk.site/v3/movie/550/English.vtt', lang: 'English', format: 'vtt' },
        ]);
        expect(streams[1]?.url).toBe(lyraUrl);
        expect(streams[1]?.quality).toBe('720p');
        expect(streams[1]?.headers).toEqual({});
        expect(streams[1]?.subtitles).toBeUndefined();
    });

});
