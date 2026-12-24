/**
 * LookMovie — rewritten for the portable core (2026-12-22, D70).
 *
 * LookMovie's player resolves through a plain JSON API on lmscript.xyz:
 *   GET /v1/movies?filters[q]=<title>            -> { items[] }
 *   GET /v1/movies/view?expand=streams,subtitles&id=<id_movie>
 *                                                  -> { streams{1080p: url, …}, subtitles[] }
 * TV mirrors it via /v1/shows (search, then episodes by id) and
 * /v1/episodes/view. No embed scraping, tokens or decryption involved.
 *
 * Identity is title+year — TMDB ids do not exist on their side — so a
 * candidate is accepted only on a normalized-title match (year must
 * also match when the app knows it); anything else returns no sources
 * rather than risking the wrong film.
 *
 * Measured live 2026-12-22 (residential egress, Node fetch): exact
 * title+year matches and TS-playlist segments for Dune: Part Two,
 * Spider-Man: Brand New Day and Home Alone. The search/view APIs send
 * no CORS headers (browser discovery is blocked, so the web generated
 * gate excludes this adapter); the playlist CDN answers ACAO * and the
 * play URLs are IP-bound to the fetching device, which suits a direct
 * adapter: discovery and playback happen on the same device.
 */

import { request } from './http.js';

const BASE_URL = 'https://lmscript.xyz';
const USER_AGENT =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

const QUALITY_ORDER = [
    'auto',
    '1080p',
    '1080',
    '720p',
    '720',
    '480p',
    '480',
    '360p',
    '360',
    '240p',
    '240',
    '144p',
    '144',
];
const MAX_SOURCES = 6;

function normalizeTitle(value) {
    return String(value ?? '')
        .toLowerCase()
        .replace(/&/g, ' and ')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
        .replace(/^the /, '')
        .replace(/\s+/g, ' ');
}

function findMatch(items, media) {
    const wanted = normalizeTitle(media.title);
    if (!wanted || !Array.isArray(items)) return null;
    const byTitle = items.filter((item) => item && normalizeTitle(item.title) === wanted);
    if (byTitle.length === 0) return null;
    const year = Number(media.releaseYear) || 0;
    if (year > 0) {
        const byYear = byTitle.find((item) => Number(item.year) === year);
        if (byYear) return byYear;
    }
    return byTitle.length === 1 ? byTitle[0] : null;
}

async function fetchJson(url) {
    try {
        const response = await request(url, { headers: { 'User-Agent': USER_AGENT }, timeoutMs: 12000 });
        if (!response.ok) return null;
        const data = JSON.parse(response.text);
        return data && typeof data === 'object' ? data : null;
    } catch {
        return null;
    }
}

function qualityLabel(key) {
    if (/^auto$/i.test(key)) return 'Auto';
    const digits = String(key).replace(/[^0-9]/g, '');
    return digits ? `${digits}p` : 'Auto';
}

function toSubtitles(raw) {
    const seen = new Set();
    const subtitles = [];
    for (const item of Array.isArray(raw) ? raw : []) {
        const rawUrl = typeof item?.url === 'string' ? item.url.trim() : '';
        const label = String(item?.language ?? '').trim();
        if (!rawUrl || !label) continue;
        const key = normalizeTitle(label) || label.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        let url = rawUrl;
        try {
            url = new URL(rawUrl, `${BASE_URL}/`).href;
        } catch {
            continue;
        }
        subtitles.push({ url, lang: label, format: /\.srt($|\?)/i.test(url) ? 'srt' : 'vtt' });
    }
    return subtitles;
}

async function resolveView(media, view) {
    if (!view || typeof view !== 'object') return [];
    const streams = view.streams && typeof view.streams === 'object' ? view.streams : {};
    const subtitles = toSubtitles(view.subtitles);
    const out = [];
    const seenUrls = new Set();
    for (const key of QUALITY_ORDER) {
        const url = typeof streams[key] === 'string' ? streams[key].trim() : '';
        if (!url || seenUrls.has(url) || out.length >= MAX_SOURCES) continue;
        seenUrls.add(url);
        out.push({
            url,
            type: /\.mp4($|\?)/i.test(url) ? 'mp4' : 'hls',
            quality: qualityLabel(key),
            headers: { 'User-Agent': USER_AGENT },
            labelText: 'LookMovie',
            ...(subtitles.length ? { subtitles } : {}),
        });
    }
    return out;
}

export async function getLookmovieStreams(media) {
    try {
        if (media.type === 'tv') {
            const search = await fetchJson(`${BASE_URL}/v1/shows?filters[q]=${encodeURIComponent(media.title ?? '')}`);
            const match = findMatch(search?.items, media);
            if (!match?.id_show) return [];
            const show = await fetchJson(
                `${BASE_URL}/v1/shows?expand=episodes&id=${encodeURIComponent(match.id_show)}`,
            );
            const season = Number(media.s ?? 1);
            const episode = Number(media.e ?? 1);
            const found = (Array.isArray(show?.episodes) ? show.episodes : []).find(
                (entry) => Number(entry?.season) === season && Number(entry?.episode) === episode,
            );
            if (!found?.id) return [];
            const view = await fetchJson(
                `${BASE_URL}/v1/episodes/view?expand=${encodeURIComponent('streams,subtitles')}&id=${encodeURIComponent(found.id)}`,
            );
            return await resolveView(media, view);
        }

        const search = await fetchJson(`${BASE_URL}/v1/movies?filters[q]=${encodeURIComponent(media.title ?? '')}`);
        const match = findMatch(search?.items, media);
        if (!match?.id_movie) return [];
        const view = await fetchJson(
            `${BASE_URL}/v1/movies/view?expand=${encodeURIComponent('streams,subtitles')}&id=${encodeURIComponent(match.id_movie)}`,
        );
        return await resolveView(media, view);
    } catch {
        return [];
    }
}
