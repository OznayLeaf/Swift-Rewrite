/**
 * VidLink — rewritten for the portable core (D17).
 *
 * The reference adapter encrypts the TMDb id through enc-dec.app and then asks
 * vidlink.pro for the per-quality files. Both endpoints and the order are kept;
 * axios became fetch.
 */

import { request } from './http.js';

const REFERER = 'https://vidlink.pro';

const VIDLINK_HEADERS = {
    'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36',
    Referer: REFERER,
};

function qualityToNumber(quality) {
    if (quality === '4k') return 2160;
    if (quality === 'Auto' || quality === 'unknown') return 0;
    const parsed = parseInt(quality, 10);
    return Number.isNaN(parsed) ? 0 : parsed;
}

function qualityLabel(quality) {
    if (quality === '4k') return '4K';
    if (quality === 'Auto' || quality === 'unknown') return 'Auto';
    return `${quality}p`;
}

export async function getVidlinkStreams(media) {
    const { type, tmdbId, s, e } = media;

    const encResponse = await request(
        `https://enc-dec.app/api/enc-vidlink?text=${encodeURIComponent(String(tmdbId))}`,
        { timeoutMs: 8000 },
    );
    if (!encResponse.ok) throw new Error(`enc-dec HTTP ${encResponse.status}`);
    const encodedTmdb = JSON.parse(encResponse.text)?.result;
    if (!encodedTmdb) return [];

    const apiUrl =
        type === 'tv'
            ? `https://vidlink.pro/api/b/tv/${encodedTmdb}/${s ?? 1}/${e ?? 1}?multiLang=0`
            : `https://vidlink.pro/api/b/movie/${encodedTmdb}?multiLang=0`;

    const apiResponse = await request(apiUrl, { headers: VIDLINK_HEADERS, timeoutMs: 8000 });
    if (!apiResponse.ok) throw new Error(`vidlink api HTTP ${apiResponse.status}`);

    const qualities = JSON.parse(apiResponse.text)?.stream?.qualities;
    if (!qualities) return [];

    return Object.entries(qualities)
        .filter(([, entry]) => entry && entry.url)
        .sort((a, b) => qualityToNumber(b[0]) - qualityToNumber(a[0]))
        .map(([qualityKey, entry]) => ({
            name: `Vidlink ${qualityLabel(qualityKey)}`,
            url: entry.url,
            quality: qualityLabel(qualityKey),
            // Every file this provider serves is HEVC; saying so lets the player
            // rank an H.264 source at the same height above it.
            codec: typeof entry.codecName === 'string' ? entry.codecName : '',
            headers: { Referer: REFERER },
        }));
}
