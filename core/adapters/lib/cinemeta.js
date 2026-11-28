/**
 * Episode counts per season from Cinemeta (utils/cinemetaEpisodes.js in the
 * reference tree), as an ES module (D17).
 *
 * OneTouchTV needs the absolute episode number for season 2+, which is the sum of
 * the earlier seasons' episode counts. The endpoint and the cache TTL are the
 * original's; only `AbortSignal.timeout` became the shared request helper, which
 * carries its own timer.
 */

import { request } from '../http.js';

const CINEMETA_BASE = 'https://v3-cinemeta.strem.io';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 12000;

const episodeCountCache = new Map();

export async function getEpisodesPerSeason(imdbId) {
    const cacheKey = `eps:${imdbId}`;
    const cached = episodeCountCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < CACHE_TTL_MS) return cached.data;

    const store = (data) => {
        episodeCountCache.set(cacheKey, { data, ts: Date.now() });
        return data;
    };

    try {
        const response = await request(`${CINEMETA_BASE}/meta/series/${imdbId}.json`, {
            headers: { 'User-Agent': 'Stremio Addon' },
            timeoutMs: FETCH_TIMEOUT_MS,
        });
        if (!response.ok) return store([]);

        const json = JSON.parse(response.text);
        const videos = (json.meta && json.meta.videos) || [];
        if (videos.length === 0) return store([]);

        const seasonMaxEp = new Map();
        for (const video of videos) {
            if (!video.season || video.season <= 0) continue;
            const episode = video.number || video.episode || 0;
            if (episode > 0) {
                seasonMaxEp.set(video.season, Math.max(seasonMaxEp.get(video.season) || 0, episode));
            }
        }
        if (seasonMaxEp.size === 0) return store([]);

        const maxSeason = Math.max(...seasonMaxEp.keys());
        const result = [];
        for (let season = 1; season <= maxSeason; season++) result.push(seasonMaxEp.get(season) || 0);
        return store(result);
    } catch {
        return store([]);
    }
}
