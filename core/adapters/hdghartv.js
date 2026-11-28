/**
 * HDGharTV — ported to the portable core (D17).
 *
 * Already fetch-based; the port removes the TMDb lookups. The title the engine
 * passes in replaces `getDetails`, and one guard is dropped on the record: the
 * reference adapter re-resolved the matched title through TMDb
 * (`tmdbTitleToImdbId`) and rejected a mismatch. That lookup needs an API key and
 * node-fetch, and `findBestMatchWithRetry` already scores the same title text
 * against the same query, so the round-trip added latency without adding a signal
 * the matcher does not already have. Request flow otherwise unchanged:
 * GET /api/search?q=, then /api/movies/public/{id} or /api/series/public/{id}.
 */

import { findBestMatchWithRetry } from './lib/title-match.js';
import { request } from './http.js';

const HDGHARTV_API = 'https://hdghartv.cc/api';

const HEADERS = {
    'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    Accept: 'application/json, */*',
    Referer: 'https://hdghartv.cc/',
};

async function fetchJson(url, timeoutMs = 10000) {
    try {
        const response = await request(url, { headers: HEADERS, timeoutMs });
        if (!response.ok) return null;
        return JSON.parse(response.text);
    } catch {
        return null;
    }
}

async function searchHdghartv(title, kind, variants) {
    const searchByVariant = async (variantTitle) => {
        const data = await fetchJson(`${HDGHARTV_API}/search?q=${encodeURIComponent(variantTitle)}`);
        if (!data) return [];
        const results = kind === 'movie' ? data.movies : data.series;
        return (results || []).map((result) => ({ title: result.title, type: kind, raw: result }));
    };

    const { best } = await findBestMatchWithRetry({ title, type: kind }, variants, searchByVariant, {
        provider: 'HDGharTV',
    });
    if (!best) return null;
    return { id: best.raw._id, title: best.raw.title };
}

const QUALITY_RANK = { '4K': 0, '1080p': 1, '720p': 2, '480p': 3, '360p': 4 };

function linksToStreams(links, labelSuffix = '') {
    return [...links]
        .sort((a, b) => (QUALITY_RANK[a.quality] || 99) - (QUALITY_RANK[b.quality] || 99))
        .filter((link) => link.isActive && link.url)
        .map((link) => ({
            name: `HDGharTV${labelSuffix ? ` ${labelSuffix}` : ''} · ${link.quality}`,
            url: link.url,
            quality: link.quality,
            headers: HEADERS,
        }));
}

export async function getHdghartvStreams(media) {
    const kind = media.type === 'tv' ? 'series' : 'movie';
    const title = media.title;
    if (!title) return [];

    const match = await searchHdghartv(title, kind, [title]);
    if (!match) return [];

    if (kind === 'movie') {
        const movie = await fetchJson(`${HDGHARTV_API}/movies/public/${match.id}`);
        if (!movie || !movie.streamingLinks || !movie.streamingLinks.length) return [];
        return linksToStreams(movie.streamingLinks);
    }

    const season = media.s ?? 1;
    const episode = media.e ?? 1;
    const series = await fetchJson(`${HDGHARTV_API}/series/public/${match.id}`);
    const seasonData = (series?.seasons ?? []).find((entry) => entry.seasonNumber === season);
    if (!seasonData) return [];

    const episodeData = (seasonData.episodes ?? []).find((entry) => entry.episodeNumber === episode);
    if (!episodeData || !episodeData.streamingLinks || !episodeData.streamingLinks.length) return [];

    return linksToStreams(episodeData.streamingLinks, `S${season}E${episode}`);
}
