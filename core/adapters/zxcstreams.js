/**
 * ZXCStreams — ported to the portable core (D17).
 *
 * Unchanged request flow: discover a working backend base (portal redirect, then
 * subdomain probe), POST /backend/token with the salted SHA-512 frontend token,
 * then GET /backend_/servers/{name} per server. The only edits are the module
 * system (the file is an ES module now), `crypto.createHash` (which the bundle
 * aliases to the noble-backed shim, so it runs on Hermes) and the removal of the
 * TMDb lookup: the engine passes the title, year, release year and IMDb id in.
 */

import { createHash } from 'crypto';

import { request } from './http.js';

const PORTALS = ['https://zxcstream.xyz', 'https://zxcprime.xyz'];
const INITIAL_BASE = 'https://r1.zxcstream.xyz';
const SALT = '3435443433';
const SERVERS = ['icarus', 'berkas', 'orion', 'athena'];
const BASE_TTL = 10 * 60 * 1000;
const PROBE_SUBDOMAINS = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'v4', 'cdn', 'api', 'stream'];

/** Obfuscated query keys, as in the player. */
const F = {
    id: 'rgrwsdsdfgwrwrwwr',
    fToken: 'xfgdfgdsffgrwgrwyjhkjt',
    ts: 'rdghhdghhfssft',
    token: 'ZDDVHJFGHYRHG',
    title: 'TUKTHFSSFGDGHJS',
    year: '53653TRFG647GF',
    season: 'adkljfhdahfladhfjahfjlahfhfljkadfdf',
    episode: '546745ygy46ytfgty',
    imdbId: '564745ygtuy5yi75yuy',
};

const COMMON_HEADERS = {
    'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36',
    Accept: 'application/json, text/plain, */*',
};

let currentBase = INITIAL_BASE;
let baseValidatedAt = 0;
let discoveryPromise = null;

function sha512Hex(data) {
    return createHash('sha512').update(data).digest('hex');
}

async function verifyBase(base) {
    const rt = Date.now();
    const xt = sha512Hex(`${rt}:${SALT}:550`).slice(0, 64);
    const response = await request(`${base}/backend/token`, {
        method: 'POST',
        headers: {
            ...COMMON_HEADERS,
            Origin: base,
            'Content-Type': 'application/json',
            Referer: `${base}/player/movie/550`,
        },
        body: JSON.stringify({ [F.id]: '550', [F.fToken]: xt, [F.ts]: rt }),
        timeoutMs: 6000,
    });
    if (response.ok && JSON.parse(response.text)[F.token]) return base;
    throw new Error(`verify failed: ${response.status}`);
}

async function tryPortal(portal) {
    const response = await request(portal, {
        headers: { 'User-Agent': COMMON_HEADERS['User-Agent'] },
        timeoutMs: 10000,
    });
    const redirectedBase = new URL(response.url).origin;
    if (redirectedBase === new URL(portal).origin) throw new Error(`portal ${portal} did not redirect`);
    return verifyBase(redirectedBase);
}

function probeSubdomain(subdomain) {
    return verifyBase(`https://${subdomain}.zxcstream.xyz`);
}

async function discoverBase() {
    const portals = await Promise.allSettled(PORTALS.map((portal) => tryPortal(portal)));
    for (const result of portals) {
        if (result.status === 'fulfilled') return result.value;
    }

    const probed = await Promise.allSettled(PROBE_SUBDOMAINS.map((subdomain) => probeSubdomain(subdomain)));
    for (const result of probed) {
        if (result.status === 'fulfilled') return result.value;
    }

    return currentBase;
}

async function getBase() {
    if (Date.now() - baseValidatedAt <= BASE_TTL) return currentBase;
    if (!discoveryPromise) {
        discoveryPromise = discoverBase()
            .then((base) => {
                currentBase = base;
                baseValidatedAt = Date.now();
                return base;
            })
            .finally(() => {
                discoveryPromise = null;
            });
    }
    return discoveryPromise;
}

function invalidateBase() {
    baseValidatedAt = 0;
}

async function requestServerToken(base, tmdbId, referer) {
    const rt = Date.now();
    const xt = sha512Hex(`${rt}:${SALT}:${tmdbId}`).slice(0, 64);
    const response = await request(`${base}/backend/token`, {
        method: 'POST',
        headers: { ...COMMON_HEADERS, Origin: base, 'Content-Type': 'application/json', Referer: referer },
        body: JSON.stringify({ [F.id]: tmdbId, [F.fToken]: xt, [F.ts]: rt }),
        timeoutMs: 12000,
    });
    if (!response.ok) throw new Error(`token failed ${response.status}`);
    const data = JSON.parse(response.text);
    return { serverToken: data[F.token], serverTs: data[F.ts], xt };
}

async function fetchServer(server, meta, type, season, episode) {
    let base = await getBase();
    const buildReferer = (value) =>
        `${value}/player/${type}/${meta.tmdbId}${season != null ? `/${season}/${episode}` : ''}`;

    let referer = buildReferer(base);
    let tokenData;
    try {
        tokenData = await requestServerToken(base, meta.tmdbId, referer);
    } catch {
        invalidateBase();
        base = await getBase();
        referer = buildReferer(base);
        tokenData = await requestServerToken(base, meta.tmdbId, referer);
    }

    const params = {
        [F.id]: meta.tmdbId,
        b: type,
        [F.ts]: String(tokenData.serverTs),
        [F.token]: tokenData.serverToken,
        [F.fToken]: tokenData.xt,
        [F.title]: meta.title,
        [F.year]: meta.year,
        date: meta.releaseDate,
        [F.imdbId]: meta.imdbId,
    };
    if (season != null && episode != null) {
        params[F.season] = String(season);
        params[F.episode] = String(episode);
    }

    const response = await request(`${base}/backend_/servers/${server}?${new URLSearchParams(params).toString()}`, {
        headers: { ...COMMON_HEADERS, Origin: base, Referer: referer },
        timeoutMs: 12000,
    });
    if (!response.ok) return [];
    const data = JSON.parse(response.text);
    if (!data.success || !Array.isArray(data.links)) return [];

    const requestHeaders = {
        Referer: referer,
        Origin: base,
        'User-Agent': COMMON_HEADERS['User-Agent'],
    };

    return data.links
        .filter((link) => link.link)
        .map((link) => ({
            server,
            type: link.type || (link.link.includes('.m3u8') ? 'hls' : 'mp4'),
            resolution: link.resolution ?? (link.source && link.source !== 'default' ? link.source : undefined) ?? '?',
            size: link.size,
            url: link.link,
            requestHeaders,
        }));
}

function resolutionLabel(resolution) {
    if (typeof resolution === 'number' && resolution <= 4) {
        return ['360p', '480p', '720p', '1080p', '4K'][resolution] ?? `q${resolution}`;
    }
    return typeof resolution === 'number' ? `${resolution}p` : String(resolution);
}

function formatSize(bytes) {
    if (!bytes) return '';
    const value = Number(bytes);
    if (!Number.isFinite(value)) return '';
    if (value > 1e9) return `${(value / 1e9).toFixed(2)} GB`;
    if (value > 1e6) return `${(value / 1e6).toFixed(0)} MB`;
    return `${(value / 1e3).toFixed(0)} KB`;
}

const SERVER_NAMES = { icarus: 'Icarus', orion: 'Orion', athena: 'Athena', berkas: 'Berkas' };

export async function getZxcstreamsStreams(media) {
    const type = media.type === 'tv' ? 'tv' : 'movie';
    const { title, imdbId, releaseYear, tmdbId } = media;
    if (!title) return [];
    if (!imdbId || !imdbId.startsWith('tt')) return [];

    const meta = {
        tmdbId: String(tmdbId),
        title,
        year: releaseYear ? String(releaseYear).slice(0, 4) : '',
        releaseDate: '',
        imdbId,
    };

    const season = type === 'tv' ? (media.s ?? 1) : null;
    const episode = type === 'tv' ? (media.e ?? 1) : null;

    const settled = await Promise.allSettled(SERVERS.map((server) => fetchServer(server, meta, type, season, episode)));
    const links = [];
    for (const result of settled) if (result.status === 'fulfilled') links.push(...result.value);
    if (!links.length) return [];

    const scored = links
        .map((link) => {
            const raw = typeof link.resolution === 'number' ? link.resolution : 0;
            const height = raw > 4 ? raw : ([240, 480, 720, 1080, 2160][raw] ?? 0);
            return { link, score: (link.type === 'mp4' ? 10000 : 0) + height };
        })
        .sort((a, b) => b.score - a.score);

    return scored.map(({ link }) => {
        const label = resolutionLabel(link.resolution);
        const kind = link.type === 'hls' ? 'HLS' : 'MP4';
        const size = formatSize(link.size);
        const serverName = SERVER_NAMES[link.server] ?? 'Berkas';
        return {
            name: `ZXCStreams ${serverName} ${label}`,
            labelText: [`${serverName} • ${label} • ${kind}`, size].filter(Boolean).join('\n'),
            url: link.url,
            quality: label,
            headers: {
                Referer: link.requestHeaders.Referer,
                Origin: link.requestHeaders.Origin,
                'User-Agent': link.requestHeaders['User-Agent'],
            },
        };
    });
}
