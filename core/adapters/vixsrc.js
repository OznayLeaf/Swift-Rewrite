/**
 * VixSrc — rewritten for the portable core (D17).
 *
 * Same endpoints and the same six steps as the reference adapter:
 *   1 GET {base}/api/movie/{tmdb} or /api/tv/{tmdb}/{s}/{e}       -> { src }
 *   2 GET {base}{src}                                             -> embed HTML
 *   3 read `token`, `expires` and `url` out of the embed HTML
 *   4 the master playlist is `{url}?token=..&expires=..`
 *   5 GET the master playlist and read its renditions/audio/subs
 * Only the transport changed: axios -> fetch.
 */

import { request } from './http.js';

const BASE_URL = 'https://vixsrc.to';
const VIXSRC_HEADERS = {
    'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150 Safari/537.36',
    Accept: 'application/json, text/javascript, */*; q=0.01',
    'Accept-Language': 'en-US,en;q=0.9',
    Referer: BASE_URL,
    Origin: BASE_URL,
};

function extractTokenData(html) {
    const token = html.match(/token["']\s*:\s*["']([^"']+)/)?.[1];
    const expires = html.match(/expires["']\s*:\s*["']([^"']+)/)?.[1];
    const playlist = html.match(/url\s*:\s*["']([^"']+)/)?.[1];
    if (!token || !expires || !playlist) return null;
    // An expired token is not a missing source; it is dead until the site reissues.
    if (parseInt(expires, 10) * 1000 - 60_000 < Date.now()) return null;
    return { token, expires, playlist };
}

/**
 * The master playlist is the source: it already carries every rendition, so one
 * URL with `type: 'hls'` is what the player needs. Null when the body has no
 * STREAM-INF line, i.e. it is not a master.
 */
function parseMaster(content, masterUrl, pageApiUrl) {
    const subtitles = [];
    for (const line of content.split('\n')) {
        if (!line.startsWith('#EXT-X-MEDIA:TYPE=SUBTITLES')) continue;
        const url = line.match(/URI="([^"]+)"/)?.[1];
        if (!url) continue;
        subtitles.push({ url, lang: line.match(/NAME="([^"]+)"/)?.[1] ?? 'unknown', format: 'vtt' });
    }

    let bestResolution = 0;
    for (const match of content.matchAll(/#EXT-X-STREAM-INF:[^\n]*RESOLUTION=\d+x(\d+)/g)) {
        bestResolution = Math.max(bestResolution, parseInt(match[1], 10));
    }
    if (bestResolution === 0) return null;

    // The master names its audio groups; the engine needs them to rank an
    // English stream above an Italian one (F50).
    const audioTracks = [];
    for (const line of content.split('\n')) {
        if (!line.startsWith('#EXT-X-MEDIA') || !/TYPE=AUDIO/i.test(line)) continue;
        const language = /LANGUAGE="([^"]+)"/i.exec(line)?.[1] ?? /NAME="([^"]+)"/i.exec(line)?.[1];
        if (language) audioTracks.push({ language });
    }

    return {
        name: `Vixsrc - ${bestResolution}p`,
        url: masterUrl,
        // The master is an HLS playlist on a path without an .m3u8 suffix.
        type: 'hls',
        quality: `${bestResolution}p`,
        headers: { Referer: pageApiUrl, 'User-Agent': VIXSRC_HEADERS['User-Agent'] },
        subtitles,
        audioTracks,
    };
}

export async function getVixsrcStreams(media) {
    const { type, tmdbId, s, e } = media;
    const apiUrl =
        type === 'movie' ? `${BASE_URL}/api/movie/${tmdbId}` : `${BASE_URL}/api/tv/${tmdbId}/${s ?? 1}/${e ?? 1}`;

    const apiResponse = await request(apiUrl, { headers: VIXSRC_HEADERS, timeoutMs: 10000 });
    if (!apiResponse.ok) throw new Error(`vixsrc api HTTP ${apiResponse.status}`);
    const apiData = JSON.parse(apiResponse.text);
    if (!apiData || !apiData.src) return [];

    const embed = await request(`${BASE_URL}${apiData.src}`, {
        headers: { ...VIXSRC_HEADERS, Accept: 'text/html,application/xhtml+xml,*/*' },
        timeoutMs: 10000,
    });
    if (!embed.ok) throw new Error(`vixsrc embed HTTP ${embed.status}`);

    const tokenData = extractTokenData(embed.text);
    if (!tokenData) return [];

    // The reference adapter appended `&h=1`; that parameter is now answered with
    // 403 `{"message":""}` while the same URL without it returns the master
    // playlist (measured 2026-11-28 on movie:550: 403 with h=1, 200 #EXTM3U
    // without, same token). Dropping it is the whole difference between VixSrc
    // returning a source and returning nothing.
    const separator = tokenData.playlist.includes('?') ? '&' : '?';
    const masterUrl = `${tokenData.playlist}${separator}token=${tokenData.token}&expires=${tokenData.expires}`;

    const playlist = await request(masterUrl, {
        headers: { ...VIXSRC_HEADERS, Referer: apiUrl },
        timeoutMs: 10000,
    });
    if (!playlist.ok) throw new Error(`vixsrc playlist HTTP ${playlist.status}`);

    const source = parseMaster(playlist.text, masterUrl, apiUrl);
    return source ? [source] : [];
}
