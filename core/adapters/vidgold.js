/**
 * VidGold — rewritten for the portable core (2026-12-21, D67).
 *
 * VidGold's embed player resolves through a plain JSON API
 * (`g.vidgold.vip/movie|tv?id=..&mode=json&sources=<lane>`): one request
 * per named lane (Aurum/Sovereign/Bullion/Ingot/Nugget/Doubloon/Gilt)
 * answers either a null source (lane has nothing for the title — all-null
 * across lanes is the upstream's challenge-page answer) or one source
 * with an HLS/MP4 URL, optional explicit quality rows, and a subtitle
 * list. No embed-page scraping and no token minting are involved.
 *
 * Measured live 2026-12-21 (residential egress, Node fetch):
 *   - Dune: Part Two (693134) and Home Alone (771): lane s4 (Sovereign)
 *     answers an ngcloud HLS playlist plus a large subtitle set.
 *   - Spider-Man: Brand New Day (969681): every lane null that day —
 *     the title is simply not in their catalog yet; the adapter returns
 *     no sources rather than inventing any.
 *
 * The lane API requires a browser identity (a request without Sec-Ch-Ua
 * gets an all-null payload) and the stream CDNs require the player
 * Origin/Referer, so every source carries those headers. The CDNs answer
 * CORS only for the player origin, which keeps this adapter off the web
 * build (the generated web gate excludes it); Android/native fetch sends
 * the headers and plays them direct.
 *
 * The player's dubbed-audio second phase (Ingot lane re-asked with
 * `hevc=1&audio=<code>`, kept only on confirmation) is not implemented:
 * v1 publishes the original-audio lanes only and invents no languages.
 */

import { request } from './http.js';

const API_BASE = 'https://g.vidgold.vip';
const PLAYER_BASE = 'https://player.vidgold.net';
const USER_AGENT =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

const LANES = [
    { key: 's1', label: 'Aurum' },
    { key: 's4', label: 'Sovereign' },
    { key: 's2', label: 'Bullion' },
    { key: 's3', label: 'Ingot' },
    { key: 's5', label: 'Nugget' },
    { key: 's7', label: 'Doubloon' },
    { key: 's6', label: 'Gilt' },
];

const MAX_SOURCES = 12;

function playerReferer(media) {
    return media.type === 'tv'
        ? `${PLAYER_BASE}/embed/tv/${media.tmdbId}/${media.s ?? 1}/${media.e ?? 1}`
        : `${PLAYER_BASE}/embed/movie/${media.tmdbId}`;
}

function laneHeaders(media) {
    return {
        'User-Agent': USER_AGENT,
        Accept: 'application/json, text/plain, */*',
        'Accept-Language': 'en-US,en;q=0.9',
        Origin: PLAYER_BASE,
        Referer: playerReferer(media),
        'Sec-Ch-Ua': '"Chromium";v="134", "Not:A-Brand";v="24", "Google Chrome";v="134"',
        'Sec-Ch-Ua-Mobile': '?0',
        'Sec-Ch-Ua-Platform': '"macOS"',
        'Sec-Fetch-Dest': 'empty',
        'Sec-Fetch-Mode': 'cors',
        'Sec-Fetch-Site': 'cross-site',
    };
}

function laneUrl(media, laneKey) {
    const params = new URLSearchParams({ id: String(media.tmdbId), mode: 'json', sources: laneKey });
    if (media.type === 'tv') {
        params.set('season', String(media.s ?? 1));
        params.set('episode', String(media.e ?? 1));
        return `${API_BASE}/tv?${params.toString()}`;
    }
    return `${API_BASE}/movie?${params.toString()}`;
}

/** Bucket a declared pixel height into the canonical tier label. */
function heightLabel(height) {
    const h = Number(height) || 0;
    if (h >= 1800) return '2160p';
    if (h >= 900) return '1080p';
    if (h >= 600) return '720p';
    if (h >= 400) return '480p';
    if (h > 0) return '360p';
    return 'Auto';
}

function qualityType(quality, url) {
    const declared = String(quality?.type ?? '').toLowerCase();
    if (declared === 'hls' || declared === 'm3u8') return 'hls';
    if (declared === 'mp4') return 'mp4';
    return /\.m3u8($|\?)/i.test(url) ? 'hls' : 'mp4';
}

/** Merge lane subtitle lists, one entry per language label (first lane wins). */
function mergeSubtitles(laneResults) {
    const seen = new Set();
    const subtitles = [];
    for (const data of laneResults) {
        for (const item of Array.isArray(data?.subtitles) ? data.subtitles : []) {
            const url = typeof item?.file === 'string' ? item.file.trim() : '';
            if (!url) continue;
            const label = String(item.label ?? '').trim();
            const clean = label.replace(/\s*(?:hi\d*|\d+)$/i, '').trim() || label;
            const key = clean.toLowerCase() || url;
            if (seen.has(key)) continue;
            seen.add(key);
            subtitles.push({ url, lang: label, format: /\.srt($|\?)/i.test(url) ? 'srt' : 'vtt' });
        }
    }
    return subtitles;
}

async function fetchLane(media, lane) {
    try {
        const response = await request(laneUrl(media, lane.key), { headers: laneHeaders(media), timeoutMs: 12000 });
        if (!response.ok) return null;
        const data = JSON.parse(response.text);
        return data && typeof data === 'object' ? data : null;
    } catch {
        return null;
    }
}

export async function getVidgoldStreams(media) {
    const headers = laneHeaders(media);
    const laneResults = await Promise.all(LANES.map((lane) => fetchLane(media, lane)));
    const subtitles = mergeSubtitles(laneResults);
    const streams = [];
    const seenUrls = new Set();

    const push = (stream) => {
        if (!stream.url || seenUrls.has(stream.url) || streams.length >= MAX_SOURCES) return;
        seenUrls.add(stream.url);
        streams.push({
            ...stream,
            headers,
            ...(subtitles.length ? { subtitles } : {}),
        });
    };

    laneResults.forEach((data, index) => {
        const source = data?.source;
        if (!source || typeof source !== 'object') return;
        const labelText = String(source.label ?? '').trim() || LANES[index].label;
        const rows = Array.isArray(source.qualities)
            ? source.qualities.filter((q) => q && typeof q.url === 'string' && q.url)
            : [];
        if (rows.length > 0) {
            for (const row of rows) {
                const quality = String(row.quality ?? '').trim();
                push({
                    url: row.url,
                    type: qualityType(row, row.url),
                    // An Auto row falls back to the lane's declared height tier;
                    // flag-like heights below 240 stay Auto (never a "1p").
                    quality:
                        !quality || /^auto$/i.test(quality)
                            ? Number(source.h) >= 240
                                ? heightLabel(source.h)
                                : 'Auto'
                            : quality,
                    labelText,
                });
            }
            return;
        }
        if (typeof source.url !== 'string' || !source.url) return;
        push({
            url: source.url,
            type: qualityType(source, source.url),
            quality: Number(source.h) >= 240 ? heightLabel(source.h) : 'Auto',
            labelText,
        });
    });

    return streams;
}
