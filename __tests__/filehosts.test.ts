import { createCipheriv } from 'node:crypto';

import {
    doodFinalUrl,
    extractByUrl,
    extractFileHost,
    extractStreamtapeFromHtml,
    extractUqloadFromHtml,
    voeDecode,
} from '../core/adapters/lib/filehosts.js';
import { unpackedBlocks } from '../core/adapters/lib/packed.js';

/**
 * File-host extractors behind PrimeSrc's server list. Each host resolves an
 * embed URL with its own mechanism (see core/adapters/lib/filehosts.js);
 * fixtures here are built from the live page shapes, not invented URLs.
 */

function packedBlock(payload: string, radix: number, keywords: string[]): string {
    return (
        `<script>eval(function(p,a,c,k,e,d){while(c--)if(k[c])p=p.replace(new RegExp('\\\\b'+c.toString(a)+'\\\\b','g'),k[c]);return p}` +
        `('${payload}',${radix},${keywords.length},'${keywords.join('|')}'.split('|'),0,{}))</script>`
    );
}

describe('packed unpacker', () => {
    it('substitutes dictionary words back into the payload', () => {
        const html = packedBlock('0 1={2:"3"};', 10, ['var', 'player', 'setup', 'file']);
        expect(unpackedBlocks(html)).toEqual(['var player={setup:"file"};']);
    });

    it('leaves tokens without a dictionary entry untouched', () => {
        const html = packedBlock('0 9;', 10, ['var']);
        expect(unpackedBlocks(html)).toEqual(['var 9;']);
    });
});

describe('streamtape robotlink', () => {
    it('takes the repeated id=…ip=… pair as /get_video', () => {
        const token = 'id=abc123&ip=203.0.113.9&expires=999';
        const html = `<script>a='${token}';b='${token}';</script>`;
        const found = extractStreamtapeFromHtml(html, 'https://streamtape.com/e/xyz');
        expect(found?.url).toBe(`https://streamtape.com/get_video?${token}`);
        expect(found?.type).toBe('mp4');
    });
});

describe('uqload sources array', () => {
    it('reads sources:["…"] from the page', () => {
        expect(extractUqloadFromHtml(`sources:["https://136.0.0.1/v.mp4?tok=1"]`)).toBe(
            'https://136.0.0.1/v.mp4?tok=1',
        );
        expect(extractUqloadFromHtml('<html>nothing</html>')).toBeNull();
    });
});

describe('doodstream pass_md5', () => {
    it('builds base + 123456789?token&expiry', async () => {
        expect(doodFinalUrl('https://cdn.test/d/abc/', 'tok9', 1700000000)).toBe(
            'https://cdn.test/d/abc/123456789?token=tok9&expiry=1700000000',
        );
        const fetchPage = async (url: string) => {
            if (url.includes('/e/')) {
                return {
                    status: 200,
                    ok: true,
                    url,
                    text: `<script>$.get("/pass_md5/xyz/abc",function(){});var t='?token=tok9&expiry=1';</script>`,
                };
            }
            if (url.includes('/pass_md5/')) {
                return { status: 200, ok: true, url, text: 'https://cdn.test/d/abc/' };
            }
            throw new Error(`unexpected ${url}`);
        };
        const found = await extractFileHost('Dood', 'https://dood.so/e/xyz', { fetchPage });
        expect(found?.url).toMatch(/^https:\/\/cdn\.test\/d\/abc\/123456789\?token=tok9&expiry=\d+$/);
        expect(found?.type).toBe('mp4');
    });
});

describe('filemoon AES-GCM playback', () => {
    it('decrypts key_parts/iv/payload and picks the HLS source', async () => {
        const key = Buffer.from('00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff', 'hex');
        const iv = Buffer.from('0102030405060708090a0b0c', 'hex');
        const plaintext = JSON.stringify({
            sources: [
                { url: 'https://cdn.test/movie.mp4', mime_type: 'video/mp4' },
                { url: 'https://cdn.test/master.m3u8', mime_type: 'application/vnd.apple.mpegurl' },
            ],
        });
        const cipher = createCipheriv('aes-256-gcm', key, iv);
        const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final(), cipher.getAuthTag()]);
        const playback = {
            key_parts: [key.subarray(0, 10).toString('base64url'), key.subarray(10).toString('base64url')],
            iv: iv.toString('base64url'),
            payload: ciphertext.toString('base64url'),
        };
        const fetchPage = async (url: string) => ({
            status: 200,
            ok: true,
            url,
            text: JSON.stringify({ playback }),
        });
        const found = await extractByUrl('https://filemoon.sx/e/abc123', { fetchPage });
        expect(found?.url).toBe('https://cdn.test/master.m3u8');
        expect(found?.type).toBe('hls');
        expect(found?.headers?.Referer).toBe('https://filemoon.sx/e/abc123');
    });
});

describe('voe scramble', () => {
    function rot13(text: string): string {
        return text.replace(/[a-zA-Z]/g, (c) => {
            const base = c <= 'Z' ? 65 : 97;
            return String.fromCharCode(((c.charCodeAt(0) - base + 13) % 26) + base);
        });
    }

    it('inverts the documented decode (encoder built from the same steps)', () => {
        const json = JSON.stringify({ source: 'https://cdn.test/voe.m3u8' });
        const stage2 = Buffer.from(json, 'utf8').toString('base64');
        const shifted = stage2.split('').reverse().join('');
        const stage1 = [...shifted].map((c) => String.fromCharCode(c.charCodeAt(0) + 3)).join('');
        const intermediate = Buffer.from(stage1, 'utf8').toString('base64');
        // Insert a LUT pair the decoder strips, then ROT13 (decode undoes both).
        const withLut = `${intermediate.slice(0, 6)}ab${intermediate.slice(6)}`;
        const cipherText = rot13(withLut);
        expect(voeDecode(cipherText, `['ab','cd']`)).toEqual({ source: 'https://cdn.test/voe.m3u8' });
    });
});

describe('packed hosts (mixdrop / supervideo / streamwish)', () => {
    it('mixdrop reads MDCore.wurl from the unpacked player script', async () => {
        const html = packedBlock('0="1";', 10, ['MDCore.wurl', 'https://mixdrop.test/f/movie.mp4']);
        const fetchPage = async (url: string) => ({ status: 200, ok: true, url, text: html });
        const found = await extractFileHost('Mixdrop', 'https://mixdrop.top/f/abc', { fetchPage });
        expect(found?.url).toBe('https://mixdrop.test/f/movie.mp4');
        expect(found?.type).toBe('mp4');
    });

    it('supervideo reads file:"…" from the unpacked script', async () => {
        const html = packedBlock('0:"1";', 10, ['file', 'https://super.test/hls/master.m3u8']);
        const fetchPage = async (url: string) => ({ status: 200, ok: true, url, text: html });
        const found = await extractFileHost('Supervideo', 'https://supervideo.test/e/abc', { fetchPage });
        expect(found?.url).toBe('https://super.test/hls/master.m3u8');
        expect(found?.type).toBe('hls');
        expect(found?.headers?.Referer).toBe('https://supervideo.test/e/abc');
    });
});
