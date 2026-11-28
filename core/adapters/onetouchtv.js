/**
 * OneTouchTV — ported to the portable core (D17).
 *
 * Unchanged flow against api3.devcorp.me: every response is a dash-encoded,
 * AES-256-CBC-encrypted JSON envelope; search, then detail, then the episode's
 * stream list. `crypto.createDecipheriv` goes through the bundle's noble shim.
 *
 * Two things are different, both because the engine supplies the catalog data:
 *   - the TMDb lookups are replaced by the media object (title, year, IMDb id);
 *   - the reference adapter's extra IMDB cross-check (`tmdbTitleToImdbId`) is
 *     gone, for the reason recorded in hdghartv.js: it needs a TMDb key, and the
 *     matcher already compares the same titles.
 * Cinemeta is still consulted for absolute episode numbers on season 2+.
 */

import { createDecipheriv } from 'crypto';

import { getEpisodesPerSeason } from './lib/cinemeta.js';
import { findBestMatch } from './lib/title-match.js';
import { request } from './http.js';

const MAIN_URL = 'https://api3.devcorp.me';
const AES_KEY = Buffer.from('im72charPasswordofdInitVectorStm', 'utf8');
const AES_IV = Buffer.from('im72charPassword', 'utf8');
const FETCH_HEADERS = {
    'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    Referer: 'https://onetouchtv.xyz/',
};
const FETCH_TIMEOUT_MS = 15000;
const FETCH_RETRIES = 2;
const FETCH_RETRY_DELAY_MS = 400;
const CACHE_TTL_MS = 5 * 60 * 1000;

const cache = new Map();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function fromCache(key) {
    const entry = cache.get(key);
    if (!entry) return null;
    if (Date.now() - entry.ts > CACHE_TTL_MS) {
        cache.delete(key);
        return null;
    }
    return entry.data;
}

function decrypt(encoded) {
    let value = encoded.replace(/-_\./g, '/').replace(/@/g, '+').replace(/\s+/g, '');
    const pad = value.length % 4;
    if (pad !== 0) value += '='.repeat(4 - pad);

    const decipher = createDecipheriv('aes-256-cbc', AES_KEY, AES_IV);
    const decrypted = Buffer.concat([decipher.update(Buffer.from(value, 'base64')), decipher.final()]);
    return JSON.parse(decrypted.toString('utf8'));
}

async function fetchEncrypted(path, cacheTtlMs = CACHE_TTL_MS) {
    const url = path.startsWith('https://') ? path : `${MAIN_URL}${path}`;
    if (cacheTtlMs > 0) {
        const cached = fromCache(url);
        if (cached !== null) return cached;
    }

    let lastError;
    for (let attempt = 0; attempt <= FETCH_RETRIES; attempt++) {
        try {
            const response = await request(url, { headers: FETCH_HEADERS, timeoutMs: FETCH_TIMEOUT_MS });
            if (!response.ok) throw new Error(`HTTP ${response.status} from ${url}`);
            const data = decrypt(response.text).result;
            if (cacheTtlMs > 0) cache.set(url, { data, ts: Date.now() });
            return data;
        } catch (error) {
            lastError = error;
            if (attempt < FETCH_RETRIES) await sleep(FETCH_RETRY_DELAY_MS * (attempt + 1));
        }
    }
    throw lastError;
}

const TYPE_MAP = { movie: new Set(['movie']), series: new Set(['drama', 'variety', 'anime']) };

function findBestOttMatch(results, title, year, stremioType, targetSeason) {
    if (results.length === 0) return null;
    const allowed = TYPE_MAP[stremioType];
    const filtered = allowed ? results.filter((row) => allowed.has(String(row.type).toLowerCase())) : results;
    if (filtered.length === 0) return null;

    const candidates = filtered.map((row) => ({
        title: row.title,
        year: parseInt(row.year, 10) || undefined,
        type: stremioType,
        season: targetSeason ?? undefined,
        raw: row,
    }));

    const { best } = findBestMatch(
        { title, year: year ?? undefined, type: stremioType, season: targetSeason ?? undefined },
        candidates,
        { provider: 'OneTouchTV', threshold: 0.45 },
    );
    return best ? best.raw : null;
}

function resolveQuality(quality) {
    if (!quality) return 'Unknown';
    const value = String(quality).toLowerCase();
    if (value === 'auto') return 'Auto';
    if (value.includes('1080')) return '1080p';
    if (value.includes('720')) return '720p';
    if (value.includes('480')) return '480p';
    if (value.includes('360')) return '360p';
    return quality;
}

async function resolveAbsoluteEpisode(imdbId, season, episode) {
    if (season <= 1) return episode;
    const episodesPerSeason = await getEpisodesPerSeason(imdbId);
    if (episodesPerSeason.length < season - 1) return null;

    let offset = 0;
    for (let index = 0; index < season - 1; index++) {
        const count = episodesPerSeason[index] ?? 0;
        if (count === 0) return null;
        offset += count;
    }
    return offset + episode;
}

export async function getOnetouchtvStreams(media) {
    const type = media.type === 'tv' ? 'series' : 'movie';
    const title = media.title;
    const year = media.releaseYear ? String(media.releaseYear).slice(0, 4) : null;
    if (!title) return [];

    const imdbId = media.imdbId;
    const season = media.s ?? 1;
    const episode = media.e ?? 1;

    const searchKeywords = [title];
    if (type === 'series' && season > 1) searchKeywords.unshift(`${title} Season ${season}`);

    let matchResult = null;
    for (const keyword of searchKeywords) {
        let results;
        try {
            results = await fetchEncrypted(`/vod/search?keyword=${encodeURIComponent(keyword)}`);
        } catch {
            results = [];
        }
        const searchYear = keyword !== title && season > 1 ? null : year;
        const match = findBestOttMatch(Array.isArray(results) ? results : [], keyword, searchYear, type, season);
        if (match) {
            matchResult = match;
            break;
        }
    }
    if (!matchResult) return [];

    const detail = await fetchEncrypted(`/vod/${matchResult.id}/detail`).catch(() => null);
    if (!detail || !detail.episodes || detail.episodes.length === 0) return [];

    let targetEpisode = null;
    if (type === 'movie') {
        targetEpisode = detail.episodes[0] ?? null;
    } else {
        const targetSeasonInTitle = new RegExp(`\\bseason\\s+${season}\\b`, 'i');
        const anySeasonInTitle = /\bseason\s+(\d+)\b/i;
        const matchedSeason = anySeasonInTitle.exec(matchResult.title);
        const entryIsForTargetSeason = season === 1 || targetSeasonInTitle.test(matchResult.title);

        if (season > 1 && matchedSeason !== null && parseInt(matchedSeason[1], 10) !== season) return [];

        if (entryIsForTargetSeason) {
            targetEpisode = detail.episodes.find((row) => parseInt(row.episode, 10) === episode) ?? null;
        } else {
            const absolute = imdbId ? await resolveAbsoluteEpisode(imdbId, season, episode) : null;
            if (absolute !== null) {
                targetEpisode = detail.episodes.find((row) => parseInt(row.episode, 10) === absolute) ?? null;
            }
            if (!targetEpisode && season === 1) {
                targetEpisode = detail.episodes.find((row) => parseInt(row.episode, 10) === episode) ?? null;
            }
        }
    }
    if (!targetEpisode) return [];

    const streamData = await fetchEncrypted(`/vod/${matchResult.id}/episode/${targetEpisode.playId}`, 0).catch(
        () => null,
    );
    if (!streamData) return [];

    const sources = streamData.sources ?? [];
    if (sources.length === 0) return [];

    const subtitles = [];
    for (const track of streamData.track ?? []) {
        if (track.file && track.name) subtitles.push({ url: track.file, lang: track.name });
    }

    const seen = new Set();
    const streams = [];
    for (const source of sources) {
        if (!source.url || seen.has(source.url)) continue;
        seen.add(source.url);
        const quality = resolveQuality(source.quality);
        streams.push({
            name: `OneTouchTV${source.name ? ` | ${source.name}` : ''}`,
            labelText: `${matchResult.title}\n${quality} · ${String(source.type ?? 'HLS').toUpperCase()}`,
            url: source.url,
            quality,
            headers: { 'User-Agent': 'Mozilla/5.0', Referer: `${MAIN_URL}/` },
            ...(subtitles.length ? { subtitles } : {}),
        });
    }
    return streams;
}
