/**
 * Videasy — rewritten for the portable core (D17).
 *
 * Flow unchanged: GET /seed?mediaId= from api.speedracelight.com, then one request
 * per server (`cdn`, `lamovie`, `meine`) which answers with `enc=2`, i.e. a
 * base64url payload XOR-ed with a keystream derived from (seed, tmdbId) and
 * prefixed with the magic `mvm1`. The keystream and the magic check are the
 * reference adapter's, kept byte-for-byte because they are the site's format.
 * axios became fetch; the TMDb lookup became the media object.
 */

import { request } from './http.js';

const VIDEASY_HEADERS = {
    'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36',
    Accept: 'application/json, text/plain, */*',
    Origin: 'https://player.videasy.net',
    Referer: 'https://player.videasy.net/',
};

const VIDEASY_API = 'https://api.speedracelight.com';

/** `meine` has no TV catalogue. */
const SERVERS = {
    CDN: { url: `${VIDEASY_API}/cdn/sources-with-title` },
    LaMovie: { url: `${VIDEASY_API}/lamovie/sources-with-title` },
    Meine: { url: `${VIDEASY_API}/meine/sources-with-title`, moviesOnly: true },
};

const MAGIC = [109, 118, 109, 49]; // "mvm1"

const HASH_TABLE = [
    1116352408, 1899447441, 3049323471, 3921009573, 961987163, 1508970993, 2453635748, 2870763221, 3624381080,
    310598401, 607225278, 1426881987, 1925078388, 2162078206, 2614888103, 3248222580,
];

const u32 = (value) => value >>> 0;
const mul32 = (a, b) => Math.imul(a, b) >>> 0;

function rotl32(value, shift) {
    const v = value >>> 0;
    const n = shift & 31;
    return n === 0 ? v : ((v << n) | (v >>> (32 - n))) >>> 0;
}

function hash32(value) {
    let x = u32(value);
    x ^= x >>> 16;
    x = mul32(x, 2246822507);
    x ^= x >>> 13;
    x = mul32(x, 3266489909);
    x ^= x >>> 16;
    return u32(x);
}

function fnv1a(text) {
    let hash = 2166136261;
    for (let i = 0; i < text.length; i++) hash = mul32(hash ^ text.charCodeAt(i), 16777619);
    return hash32(hash);
}

function initStream(seed, secondKey) {
    const state = new Array(61);
    let accumulator = u32(hash32(fnv1a(seed) ^ hash32(u32((secondKey >>> 0) ^ 2654435769))));
    for (let i = 0; i < 8; i++) {
        if (((i * (i + 1)) & 1) === 0) {
            const index = accumulator % 61;
            accumulator = rotl32(accumulator + u32(2654435769), 7 + (7 & i));
            state[index] = u32(accumulator ^ hash32(accumulator));
            accumulator = hash32(u32(accumulator + index));
        } else {
            state[i] = HASH_TABLE[15 & i];
        }
    }
    return { state, accumulator: u32(hash32(2779096485 ^ accumulator)) };
}

function nextByte(stream, counter) {
    const ring = stream.state;
    const previous = stream.accumulator;
    const index = previous % 61;
    const inSet = 0 - Number(index in ring);
    const current = ring[index] >>> 0;
    const x = u32(current ^ mul32(2654435769, counter + 1));
    const y = u32((previous ^ x) | (previous & x & inSet));
    const next = hash32(
        u32(rotl32(u32(y + previous), 31 & index) ^ rotl32(previous, 31 & Math.imul(index, 7))) + 2654435769,
    );
    ring[index] = next >>> 0;
    stream.accumulator = next;
    return next >>> 0;
}

function keystream(seed, secondKey, length) {
    const stream = initStream(seed, secondKey);
    const out = new Uint8Array(length);
    let counter = 0;
    for (let i = 0; i < length;) {
        const value = nextByte(stream, counter++);
        out[i++] = 255 & value;
        if (i < length) out[i++] = (value >>> 8) & 255;
        if (i < length) out[i++] = (value >>> 16) & 255;
        if (i < length) out[i++] = (value >>> 24) & 255;
    }
    return out;
}

function decryptPayload(payload, seed, secondKey) {
    const base64 = payload
        .replace(/-/g, '+')
        .replace(/_/g, '/')
        .padEnd(4 * Math.ceil(payload.length / 4), '=');
    const data = Buffer.from(base64, 'base64');
    const stream = keystream(seed, secondKey, data.length);
    for (let i = 0; i < data.length; i++) data[i] ^= stream[i];
    for (let i = 0; i < MAGIC.length; i++) {
        if (data[i] !== MAGIC[i]) throw new Error('invalid encrypted payload');
    }
    return data.subarray(MAGIC.length).toString('utf8');
}

async function fetchSeed(tmdbId) {
    const response = await request(`${VIDEASY_API}/seed?mediaId=${tmdbId}`, {
        headers: VIDEASY_HEADERS,
        timeoutMs: 8000,
    });
    if (!response.ok) throw new Error(`seed HTTP ${response.status}`);
    return JSON.parse(response.text)?.seed ?? null;
}

export async function getVideasyStreams(media) {
    const { type, tmdbId, title, releaseYear, imdbId } = media;
    if (!title) return [];

    const details = {
        title,
        year: releaseYear ? String(releaseYear).slice(0, 4) : '',
        imdbId: imdbId ?? '',
    };

    let seed = await fetchSeed(tmdbId);
    if (!seed) return [];

    const streams = [];
    const seen = new Set();

    const queryServers = async (activeSeed) => {
        await Promise.all(
            Object.entries(SERVERS).map(async ([name, server]) => {
                if (server.moviesOnly && type === 'tv') return;

                let apiUrl =
                    `${server.url}?title=${encodeURIComponent(details.title)}` +
                    `&mediaType=${type === 'tv' ? 'TV Series' : 'Movie'}&year=${details.year}` +
                    `&tmdbId=${tmdbId}&imdbId=${details.imdbId || ''}`;
                if (type === 'tv') apiUrl += `&seasonId=${media.s ?? 1}&episodeId=${media.e ?? 1}`;
                apiUrl += `&enc=2&seed=${activeSeed}`;

                try {
                    const response = await request(apiUrl, { headers: VIDEASY_HEADERS, timeoutMs: 8000 });
                    const encrypted = response.text;
                    if (!response.ok || !encrypted || encrypted.length < 20 || encrypted.startsWith('<')) return;

                    const parsed = JSON.parse(decryptPayload(encrypted, activeSeed, String(tmdbId)));
                    if (!parsed || !Array.isArray(parsed.sources)) return;

                    for (const source of parsed.sources) {
                        if (!source.url || seen.has(source.url)) continue;
                        seen.add(source.url);
                        streams.push({
                            name: `Videasy ${name} ${source.quality || 'Auto'}`,
                            url: source.url,
                            quality: source.quality || 'Auto',
                            headers: {
                                Referer: 'https://player.videasy.net/',
                                Origin: 'https://player.videasy.net',
                            },
                        });
                    }
                } catch {
                    // That server answered with no usable payload.
                }
            }),
        );
    };

    await queryServers(seed);
    if (streams.length === 0) {
        // The seed is cached per media id with a short TTL; one retry with a fresh
        // one is the reference adapter's behaviour.
        seed = await fetchSeed(tmdbId).catch(() => null);
        if (seed) await queryServers(seed);
    }

    return streams;
}
