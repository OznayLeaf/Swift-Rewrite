/**
 * StreamFlix — rewritten for the portable core (D17).
 *
 * Flow unchanged: GET api.streamflix.app/data.json to find the title by TMDb id,
 * GET its config for the download CDN bases, and (TV) GET the Firebase episode
 * list to resolve one episode's file. The file is a plain path appended to each
 * CDN base. axios became fetch; the in-memory caches and their TTLs are kept.
 */

import { request } from './http.js';

const API_BASE = 'https://api.streamflix.app';
const FIREBASE_BASE = 'https://chilflix-410be-default-rtdb.asia-southeast1.firebasedatabase.app';

const DATA_TTL = 30 * 60 * 1000;
const CONFIG_TTL = 5 * 60 * 1000;
const EPISODES_TTL = 60 * 60 * 1000;

const REQUEST_HEADERS = {
    'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36',
    Accept: 'application/json, */*',
    'Accept-Language': 'en-US,en;q=0.9',
};

let dataCache = null;
let configCache = null;
const episodesCache = new Map();

async function getData() {
    if (dataCache && Date.now() - dataCache.ts < DATA_TTL) return dataCache.items;
    const response = await request(`${API_BASE}/data.json`, { headers: REQUEST_HEADERS, timeoutMs: 20000 });
    if (!response.ok) throw new Error(`data.json HTTP ${response.status}`);
    const items = JSON.parse(response.text)?.data || [];
    dataCache = { items, ts: Date.now() };
    return items;
}

async function getConfig() {
    if (configCache && Date.now() - configCache.ts < CONFIG_TTL) return configCache.config;
    const response = await request(`${API_BASE}/config/config-streamflixapp.json`, {
        headers: REQUEST_HEADERS,
        timeoutMs: 8000,
    });
    if (!response.ok) throw new Error(`config HTTP ${response.status}`);
    const config = JSON.parse(response.text);
    configCache = { config, ts: Date.now() };
    return config;
}

async function getEpisodes(movieKey, season) {
    const cacheKey = `${movieKey}:${season}`;
    const cached = episodesCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < EPISODES_TTL) return cached.episodes;

    const response = await request(`${FIREBASE_BASE}/Data/${movieKey}/seasons/${season}/episodes.json`, {
        headers: REQUEST_HEADERS,
        timeoutMs: 10000,
    });
    if (!response.ok) throw new Error(`firebase HTTP ${response.status}`);

    const raw = JSON.parse(response.text) || {};
    const episodes = {};
    for (const [key, value] of Object.entries(raw)) episodes[parseInt(key, 10)] = value;
    episodesCache.set(cacheKey, { episodes, ts: Date.now() });
    return episodes;
}

function downloadBases(config) {
    const seen = new Set();
    const out = [];
    for (const url of config.download || []) {
        if (url && !seen.has(url)) {
            seen.add(url);
            out.push(url);
        }
    }
    return out;
}

function subtitleHint(filename) {
    const lower = String(filename || '').toLowerCase();
    return lower.includes('esub') || lower.includes('.srt') || lower.includes('.ass') || lower.includes('sub')
        ? ' [Embedded Subs]'
        : '';
}

export async function getStreamflixStreams(media) {
    const { type, tmdbId } = media;

    const [items, config] = await Promise.all([getData(), getConfig()]);

    const match = items.find((item) => item.tmdb === String(tmdbId));
    if (!match) return [];

    const bases = downloadBases(config);
    if (bases.length === 0) return [];

    const toStreams = (link, titleText) => {
        const suffix = subtitleHint(link);
        return bases.map((base, index) => ({
            name: `StreamFlix${index > 0 ? ` Mirror ${index}` : ''}`,
            labelText: `${index > 0 ? `Mirror ${index} ` : ''}${suffix} | ${titleText}`.trim(),
            url: `${base}${link}`,
            quality: 'Auto',
            headers: { 'User-Agent': REQUEST_HEADERS['User-Agent'] },
        }));
    };

    if (type === 'movie') {
        if (!match.movielink) return [];
        return toStreams(match.movielink, match.moviename ?? '');
    }

    const season = media.s ?? 1;
    const episodeNumber = media.e ?? 1;
    let episodes;
    try {
        episodes = await getEpisodes(match.moviekey, season);
    } catch {
        return [];
    }

    const episode = episodes[episodeNumber - 1] || episodes[episodeNumber];
    if (!episode || !episode.link) return [];

    const titleText = `${match.moviename ?? ''} S${season}E${episodeNumber}${episode.name ? ` • ${episode.name}` : ''}`;
    return toStreams(episode.link, titleText);
}
