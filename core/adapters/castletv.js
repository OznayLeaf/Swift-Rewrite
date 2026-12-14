/**
 * CastleTV — ported to the portable core (D17).
 *
 * The crypto and the request flow are the reference adapter's: GET a security
 * key, AES-128-CBC-decrypt the search and detail payloads, then ask getVideo2 per
 * language track and resolution. `crypto.createDecipheriv` is resolved through the
 * bundle's noble-backed shim, which is why this file can keep using node's API.
 *
 * The TMDb lookup is gone: the engine passes the title and release year in.
 */

import { createDecipheriv } from 'crypto';

import { request } from './http.js';
import { findBestMatch } from './lib/title-match.js';

const CASTLE_BASE = 'https://api.hlowb.com';
const PKG = 'com.external.castle';
const CHANNEL = 'IndiaA';
const CLIENT = '1';
const LANG = 'en-US';

const API_HEADERS = {
    'User-Agent': 'okhttp/4.9.3',
    Accept: 'application/json',
    'Accept-Language': 'en-US,en;q=0.9',
    Connection: 'Keep-Alive',
    Referer: CASTLE_BASE,
};

const PLAYBACK_HEADERS = {
    'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36',
    Accept: 'video/webm,video/ogg,video/*;q=0.9,application/ogg;q=0.7,audio/*;q=0.6,*/*;q=0.5',
    'Accept-Language': 'en-US,en;q=0.9',
    'Accept-Encoding': 'identity',
    Connection: 'keep-alive',
    'Sec-Fetch-Dest': 'video',
    'Sec-Fetch-Mode': 'no-cors',
    'Sec-Fetch-Site': 'cross-site',
    DNT: '1',
};

/** The payload has 16+ digit numbers unquoted; the reference parser quotes them. */
function castleSafeParse(payload) {
    return JSON.parse(payload.replace(/([:{,[\s*])(\d{16,})/g, '$1"$2"'));
}

function deriveKey(securityKey) {
    const keyBytes = Buffer.from(securityKey, 'base64');
    const combined = Buffer.concat([keyBytes, Buffer.from('T!BgJB', 'utf8')]);
    if (combined.length < 16) return Buffer.concat([combined, Buffer.alloc(16 - combined.length, 0)]);
    return combined.subarray(0, 16);
}

function decryptCastle(cipherText, securityKey) {
    const key = deriveKey(securityKey);
    const decipher = createDecipheriv('aes-128-cbc', key, key);
    decipher.setAutoPadding(true);
    const decrypted = Buffer.concat([decipher.update(Buffer.from(cipherText, 'base64')), decipher.final()]);
    return decrypted.toString('utf8');
}

async function extractCipher(response) {
    const trimmed = response.text.trim();
    if (!trimmed) throw new Error('empty response body');
    try {
        const parsed = JSON.parse(trimmed);
        if (parsed.data && typeof parsed.data === 'string') return parsed.data.trim();
    } catch {
        // Not JSON: the body is the raw cipher text.
    }
    return trimmed;
}

function unwrap(payload) {
    if (payload && payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data))
        return payload.data;
    return payload;
}

async function castleRequest(url, options = {}) {
    const response = await request(url, {
        ...options,
        headers: { ...API_HEADERS, ...(options.headers ?? {}) },
        timeoutMs: 12000,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.text.slice(0, 80)}`);
    return response;
}

async function getSecurityKey() {
    const url = `${CASTLE_BASE}/v0.1/system/getSecurityKey/1?channel=${CHANNEL}&clientType=${CLIENT}&lang=${LANG}`;
    const json = JSON.parse((await castleRequest(url)).text);
    if (json.code !== 200 || !json.data) throw new Error(`security key error: ${JSON.stringify(json).slice(0, 120)}`);
    return json.data;
}

async function searchCastle(securityKey, keyword) {
    const params = new URLSearchParams({
        channel: CHANNEL,
        clientType: CLIENT,
        keyword,
        lang: LANG,
        mode: '1',
        packageName: PKG,
        page: '1',
        size: '30',
    });
    const response = await castleRequest(`${CASTLE_BASE}/film-api/v1.1.0/movie/searchByKeyword?${params}`);
    return castleSafeParse(decryptCastle(await extractCipher(response), securityKey));
}

async function getCastleDetails(securityKey, movieId) {
    const url = `${CASTLE_BASE}/film-api/v1.9.9/movie?channel=${CHANNEL}&clientType=${CLIENT}&lang=${LANG}&movieId=${movieId}&packageName=${PKG}`;
    const response = await castleRequest(url);
    return castleSafeParse(decryptCastle(await extractCipher(response), securityKey));
}

async function getVideo(securityKey, movieId, episodeId, languageId, resolution) {
    const body = {
        mode: '1',
        appMarket: 'GuanWang',
        clientType: CLIENT,
        woolUser: 'false',
        apkSignKey: 'ED0955EB04E67A1D9F3305B95454FED485261475',
        androidVersion: '13',
        movieId,
        episodeId,
        ...(languageId == null ? {} : { languageId }),
        isNewUser: 'true',
        resolution: resolution.toString(),
        packageName: PKG,
    };
    const url = `${CASTLE_BASE}/film-api/v2.0.1/movie/getVideo2?clientType=${CLIENT}&packageName=${PKG}&channel=${CHANNEL}&lang=${LANG}`;
    const response = await castleRequest(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
    return castleSafeParse(decryptCastle(await extractCipher(response), securityKey));
}

const KNOWN_HEIGHTS = new Set([240, 360, 480, 540, 576, 720, 1080, 1440, 2160]);

function knownHeight(value) {
    const number = Number(value);
    return Number.isFinite(number) && KNOWN_HEIGHTS.has(number);
}

function resolutionNumToLabel(number) {
    return { 1: '480p', 2: '720p', 3: '1080p', 4: '4K' }[number] ?? null;
}

function streamQuality(url, description, resolutionNum, defaultQuality) {
    if (description) {
        const match = /(?:SD|HD|FHD|UHD|4K)?\s*(\d{3,4})\s*p?/i.exec(String(description).trim());
        if (match && knownHeight(match[1])) return `${match[1]}p`;
        if (/4k|uhd/i.test(String(description))) return '4K';
    }
    const fromNumber = resolutionNumToLabel(Number(resolutionNum));
    if (fromNumber) return fromNumber;
    if (url) {
        for (const token of url.match(/[^/a-z](?:(?:\d{3,4})\s*p?)[^a-z]/gi) ?? []) {
            const match = /(\d{3,4})/i.exec(token);
            if (match && knownHeight(match[1])) return `${match[1]}p`;
        }
    }
    return defaultQuality;
}

function formatSize(bytes) {
    if (typeof bytes !== 'number' || bytes <= 0) return 'Unknown';
    if (bytes > 1e9) return `${(bytes / 1e9).toFixed(2)} GB`;
    return `${(bytes / 1e6).toFixed(0)} MB`;
}

function buildStreams(rawPayload, languageLabel, titleLine, resolution) {
    const data = unwrap(rawPayload);
    const hasVideo = Boolean(data.videoUrl) || (data.videos ?? []).length > 0;
    if (!hasVideo) return [];

    const defaultQuality = resolutionNumToLabel(resolution) ?? `${resolution}p`;
    const subtitles = (data.subtitles ?? [])
        .filter((subtitle) => typeof subtitle.url === 'string' && subtitle.url.length > 0)
        .map((subtitle) => ({
            url: subtitle.url.replace(/ /g, '%20'),
            lang: subtitle.abbreviate || subtitle.title || 'Unknown',
        }));

    const language = languageLabel ? languageLabel.replace(/[\[\]]/g, '').trim() : '';
    const make = (url, quality, size) => ({
        name: `CastleTV${languageLabel ? ` ${languageLabel}` : ''} | ${quality}`,
        labelText: `${titleLine}\n${quality} | ${formatSize(size)} | Castle`,
        url,
        // CastleTV serves extensionless HLS masters: declaring the type stops
        // the runtime treating them as progressive files.
        type: 'hls',
        quality,
        headers: PLAYBACK_HEADERS,
        // The engine ranks sources by audio language (F50); without this every
        // track looked like the same unknown language.
        ...(language ? { audioTracks: [{ language }] } : {}),
        ...(subtitles.length ? { subtitles } : {}),
    });

    const streams = [];
    const seen = new Set();
    const push = (stream) => {
        const key = `${stream.url}|${stream.quality}`;
        if (seen.has(key)) return;
        seen.add(key);
        streams.push(stream);
    };

    // Only `videoUrl` is playable, and only at the exact height it was signed
    // for: each getVideo2 response lists every rendition (480/720/1080) but
    // the per-video entries carry no URL, and swapping the `/<height>/`
    // segment of a signed URL is rejected by the CDN (verified live). So the
    // rendition that arrives is the one we emit, labelled by what the API
    // says it is (resolutionDescription), falling back to the requested
    // resolution and the height embedded in the URL.
    if (data.videoUrl) {
        const listed = (data.videos ?? []).find(
            (video) => Number(video.resolution) === Number(resolution),
        );
        const quality = streamQuality(
            data.videoUrl,
            listed?.resolutionDescription ?? data.resolutionDescription,
            resolution,
            defaultQuality,
        );
        push(make(data.videoUrl, quality, listed?.size ?? data.size));
    }
    for (const video of data.videos ?? []) {
        if (!video.url) continue;
        const quality = streamQuality(video.url, video.resolutionDescription, video.resolution, defaultQuality);
        push(make(video.url, quality, video.size));
    }
    return streams;
}

/**
 * Every track the API lists, not just the ones with their own file (D53).
 *
 * `existIndividualVideo` only says the provider keeps a *separate* file for
 * that dub; filtering on it dropped Tamil from *Fight Club* (which returns the
 * shared file) and drops the English row on every title that marks English
 * false, which is most of them. The flag still decides the order, so the tracks
 * with a dedicated file are requested first and a later failure cannot starve
 * them.
 */
function pickPreferredTracks(tracks) {
    if (!tracks || !tracks.length) return tracks || [];
    const individual = tracks.filter((track) => track.existIndividualVideo === true);
    const shared = tracks.filter((track) => track.existIndividualVideo !== true);
    return [...individual, ...shared];
}

/** Tallest first: the API answers 4K/1080p/720p/480p, and 4 was never asked for. */
const RESOLUTIONS = [4, 3, 2, 1];

export async function getCastletvStreams(media) {
    const type = media.type === 'tv' ? 'series' : 'movie';
    const title = media.title;
    const year = media.releaseYear ? String(media.releaseYear).slice(0, 4) : null;
    if (!title) return [];

    const season = media.s ?? 1;
    const episode = media.e ?? 1;
    const titleLine =
        type === 'series'
            ? `${title} S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}${year ? ` (${year})` : ''}`
            : `${title}${year ? ` (${year})` : ''}`;

    const securityKey = await getSecurityKey();
    const searchResult = await searchCastle(securityKey, year ? `${title} ${year}` : title);
    const rows = unwrap(searchResult).rows || [];
    if (rows.length === 0) return [];

    // Strict scored match (title-match.js), never an arbitrary first row:
    // loose first-row fallback played unrelated titles (e.g. Spider-Man for
    // Obsession). CastleTV rows carry no year/type, so match on title only and
    // require the threshold; below it, return no streams.
    const candidates = rows
        .map((row) => {
            // CastleTV encodes type as movieType (1 = series, 2 = movie) and a
            // publishTime epoch; without them three different *Obsession*
            // entries (a multi-audio movie and two Hindi-only entries) tie on
            // title alone and the wrong one wins.
            const typeCode = Number(row.movieType);
            const publishYear =
                row.publishTime && Number.isFinite(Number(row.publishTime))
                    ? new Date(Number(row.publishTime)).getFullYear()
                    : null;
            return {
                title: String(row.title || row.name || ''),
                year: row.year || row.releaseYear || publishYear || null,
                type: typeCode === 1 ? 'series' : typeCode === 2 ? 'movie' : null,
                row,
            };
        })
        .filter((c) => c.title)
        // Hard year gate: an exact-title row from a different era (the 2025
        // *Obsession* master for the 1976 film) scores 0.905 on title+type
        // alone, so the weighted score cannot reject it. Publish year can lag
        // a theatrical year by one, hence the two-year tolerance.
        .filter((c) => {
            if (year == null || c.year == null) return true;
            return Math.abs(Number(c.year) - Number(year)) <= 2;
        });
    const scored = findBestMatch(
        { title, year: year ? Number(year) : null, type: type === 'series' ? 'series' : 'movie' },
        candidates.map((c) => ({ ...c, title: c.title })),
        { threshold: 0.85 },
    );
    const match = scored.best ? scored.best.row : null;
    if (!match) return [];

    const castleId = String(match.id || match.redirectId || match.redirectIdStr || '');
    if (!castleId) return [];

    let castleDetails = await getCastleDetails(securityKey, castleId);
    let activeId = castleId;

    if (type === 'series') {
        const seasonEntry = (unwrap(castleDetails).seasons || []).find((entry) => entry.number === season);
        if (seasonEntry && seasonEntry.movieId && String(seasonEntry.movieId) !== castleId) {
            castleDetails = await getCastleDetails(securityKey, String(seasonEntry.movieId));
            activeId = String(seasonEntry.movieId);
        }
    }

    const episodes = unwrap(castleDetails).episodes || [];
    const episodeId = type === 'series' ? episodes.find((entry) => entry.number === episode)?.id : episodes[0]?.id;
    if (episodeId == null) return [];
    const episodeIdText = String(episodeId);

    const episodeEntry = episodes.find((entry) => entry.id && String(entry.id) === episodeIdText);
    const tracks = pickPreferredTracks(episodeEntry?.tracks);
    const streams = [];
    // Do NOT dedupe by URL: several language tracks share one master URL, and
    // deduping kept only the first track's language (often Hindi) while the
    // English variant was dropped. Distinct (url, language) pairs survive;
    // exact repeats collapse.
    const seenSources = new Set();
    const collect = (built) => {
        for (const stream of built) {
            const key = `${stream.url}|${(stream.audioTracks || []).map((a) => a.language).join(',')}`;
            if (seenSources.has(key)) continue;
            seenSources.add(key);
            streams.push(stream);
        }
    };

    if (tracks.length > 0) {
        const perTrack = await Promise.all(
            tracks.map((track) =>
                Promise.allSettled(
                    RESOLUTIONS.map((resolution) =>
                        getVideo(securityKey, activeId, episodeIdText, String(track.languageId), resolution).then(
                            (raw) => ({ raw, resolution, track }),
                        ),
                    ),
                ),
            ),
        );
        for (const trackResults of perTrack) {
            for (const result of trackResults) {
                if (result.status !== 'fulfilled') continue;
                const { raw, resolution, track } = result.value;
                const languageLabel = `[${track.languageName || track.abbreviate || 'Unknown'}]`;
                collect(buildStreams(raw, languageLabel, titleLine, resolution));
            }
        }
    }

    if (streams.length === 0) {
        const shared = await Promise.allSettled(
            RESOLUTIONS.map((resolution) =>
                getVideo(securityKey, activeId, episodeIdText, undefined, resolution).then((raw) => ({
                    raw,
                    resolution,
                })),
            ),
        );
        for (const result of shared) {
            if (result.status !== 'fulfilled') continue;
            collect(buildStreams(result.value.raw, '', titleLine, result.value.resolution));
        }
    }

    return streams;
}
