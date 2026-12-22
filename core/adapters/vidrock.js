/**
 * VidRock — current contract (measured against the live frontend bundle).
 *
 *   GET https://vidrock.net/api/movie/<tmdbId>
 *   GET https://vidrock.net/api/tv/<tmdbId>/<season>/<episode>
 *
 * Both answer `Access-Control-Allow-Origin: *` with a per-server map
 * `{ Nova: { url, language, flag, type }, … }` where `url` is an
 * AES-256-GCM ciphertext (base64url, 12-byte IV prefix, tag suffix) under
 * the hex key the public player bundle ships. The vendored CinePro
 * provider still speaks the previous encrypted-id contract, which now
 * returns empty URLs for every server — hence this adapter, the same
 * pattern as `ref-vixsrc` next to CinePro's own `vixsrc`.
 *
 * Media differs by server family (measured per host):
 *   - img1.hscow.com / img1.fcxmb.com signed HLS: no Referer/Origin needed,
 *     manifests answer ACAO `*` → playable in the browser as-is.
 *   - planetaryodyssey.xyz / cdn*.ngcloud.app: 403 unless the request carries
 *     `Referer: https://vidrock.net/` (+ Origin) → Android header hand-off.
 *
 * Subtitles come from sub.vdrk.site (ACAO `*`, [label, file] pairs).
 */

import { createDecipheriv } from 'crypto';

import { request } from './http.js';

const API_BASE = 'https://vidrock.net';
const SUB_BASE = 'https://sub.vdrk.site';
/** The 32-byte AES key the public player bundle uses for its own decrypt. */
const KEY_HEX = '7f3e9c2a8b5d1f4e6a9c3b7d2e5f8a1c4b6d9e2f5a8c1b4d7e9f2a5c8b1d4e7f';

function keyBytes() {
    const bytes = new Uint8Array(KEY_HEX.length / 2);
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = parseInt(KEY_HEX.substr(i * 2, 2), 16);
    return bytes;
}

function b64urlDecode(value) {
    let text = String(value).replace(/-/g, '+').replace(/_/g, '/');
    const rem = text.length % 4;
    if (rem === 2) text += '==';
    else if (rem === 3) text += '=';
    else if (rem === 1) throw new Error('invalid base64url length');
    return Buffer.from(text, 'base64');
}

/** Decrypt one server's AES-256-GCM URL (IV prefix, tag suffix). Throws on junk. */
export function decryptVidrockUrl(encrypted) {
    const data = b64urlDecode(encrypted);
    if (data.length < 29) throw new Error('ciphertext too short');
    const iv = data.subarray(0, 12);
    const tag = data.subarray(data.length - 16);
    const ciphertext = data.subarray(12, data.length - 16);
    const decipher = createDecipheriv('aes-256-gcm', keyBytes(), iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return plain.toString('utf8');
}

/** Headers a decrypted URL needs, by the host family it landed on. */
export function vidrockHeadersFor(url) {
    let host = '';
    try {
        host = new URL(url).hostname.toLowerCase();
    } catch {
        return {};
    }
    if (
        host === 'planetaryodyssey.xyz' ||
        host.endsWith('.planetaryodyssey.xyz') ||
        host === 'ngcloud.app' ||
        host.endsWith('.ngcloud.app')
    ) {
        return { Referer: 'https://vidrock.net/', Origin: 'https://vidrock.net' };
    }
    return {};
}

/** Height hint from a signed path (`…/720/…`, `…/1080p/…`); null when absent. */
export function vidrockQualityFromUrl(url) {
    const match = /\/(2160|1440|1080|720|576|540|480|360|240)(?:p)?\//.exec(String(url));
    return match ? `${match[1]}p` : 'Auto';
}

async function fetchSubtitles(media) {
    const path =
        media.type === 'tv' ? `/v2/tv/${media.tmdbId}/${media.s ?? 1}/${media.e ?? 1}` : `/v2/movie/${media.tmdbId}`;
    try {
        const response = await request(`${SUB_BASE}${path}`, {
            headers: { Accept: 'application/json' },
            timeoutMs: 8000,
        });
        if (!response.ok) return [];
        const rows = JSON.parse(response.text);
        if (!Array.isArray(rows)) return [];
        return rows
            .filter((row) => row && typeof row.file === 'string' && row.file)
            .map((row) => ({ url: row.file, lang: String(row.label ?? ''), format: 'vtt' }));
    } catch {
        return [];
    }
}

export async function getVidrockStreams(media) {
    // Subtitles run in parallel and are time-boxed: they are nice-to-have,
    // and a slow sub.vdrk.site must never hold the video sources hostage
    // past the engine's per-provider timeout (measured 2026-12-19: the
    // sequential await let one slow subs fetch discard every source).
    const subtitlesPromise = fetchSubtitles(media).catch(() => []);
    const path =
        media.type === 'tv' ? `/api/tv/${media.tmdbId}/${media.s ?? 1}/${media.e ?? 1}` : `/api/movie/${media.tmdbId}`;
    const response = await request(`${API_BASE}${path}`, {
        headers: { Accept: 'application/json' },
        timeoutMs: 12000,
    });
    if (!response.ok) throw new Error(`VidRock API HTTP ${response.status}`);
    const servers = JSON.parse(response.text);
    if (!servers || typeof servers !== 'object') return [];

    const subtitles = await Promise.race([
        subtitlesPromise,
        new Promise((resolve) => setTimeout(() => resolve([]), 2000)),
    ]);
    const streams = [];
    let first = true;
    for (const [name, entry] of Object.entries(servers)) {
        if (!entry || typeof entry.url !== 'string' || !entry.url) continue;
        let url;
        try {
            url = decryptVidrockUrl(entry.url);
        } catch {
            continue;
        }
        if (!/^https?:\/\//i.test(url)) continue;
        const type =
            entry.type === 'mp4' ? 'mp4' : /\.m3u8($|\?)/i.test(url) ? 'hls' : entry.type === 'hls' ? 'hls' : undefined;
        const headers = vidrockHeadersFor(url);
        streams.push({
            url,
            ...(type ? { type } : {}),
            quality: vidrockQualityFromUrl(url),
            headers,
            labelText: `VidRock ${name}`,
            ...(entry.language ? { audioTracks: [{ language: String(entry.language) }] } : {}),
            ...(first && subtitles.length ? { subtitles } : {}),
        });
        first = false;
    }
    return streams;
}
