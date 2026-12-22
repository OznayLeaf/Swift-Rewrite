/**
 * PrimeSrc — TMDB-keyed aggregator over file hosts.
 *
 *   GET /api/v1/s?type=movie&tmdb=<id>          (no auth; server list)
 *   GET /api/v1/s?type=tv&tmdb=<id>&season=&episode=
 *   GET /api/v1/l?key=<server key>              → { link: <file-host embed> }
 *
 * The list endpoint answers plain fetch clients on Android. The link
 * endpoint is gated by a Cloudflare Turnstile token minted by the embed
 * page's widget: a bare request (any fetch client, including this one)
 * receives the challenge page instead of JSON, and the adapter then simply
 * has no link for that server. Resolving a server therefore depends on the
 * environment passing the challenge, which a headless or scripted client
 * must not fake — Swift deliberately does not render the third-party
 * challenge widget. When a link does arrive, the file-host extractors in
 * lib/filehosts.js turn it into a direct media URL (Filemoon HLS, VOE,
 * Dood/Streamtape MP4, MixDrop, StreamWish, …).
 *
 * Neither endpoint sends CORS headers, so the web build cannot use this
 * adapter directly.
 */

import { request } from './http.js';
import { extractFileHost, FILE_HOST_NAMES } from './lib/filehosts.js';

const BASE = 'https://primesrc.me';
/** Bound the link round-trips: each is a network call behind a challenge. */
const MAX_LINK_ATTEMPTS = 6;

/** Height label from a release file name; 'Auto' when it carries none. */
export function primesrcQualityFromName(fileName) {
    const text = String(fileName ?? '');
    if (/\b(2160p|4k)\b/i.test(text)) return '2160p';
    const match = /\b(1440|1080|720|576|540|480|360|240)p\b/i.exec(text);
    return match ? `${match[1]}p` : 'Auto';
}

function normalizeName(name) {
    return String(name ?? '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');
}

export async function getPrimesrcStreams(media) {
    const isTv = media.type === 'tv';
    const kind = isTv ? 'tv' : 'movie';
    const query = isTv
        ? `type=tv&tmdb=${media.tmdbId}&season=${media.s ?? 1}&episode=${media.e ?? 1}`
        : `type=movie&tmdb=${media.tmdbId}`;
    const embedRef = `${BASE}/embed/${kind}?${query.replace(/^type=\w+&/, '')}`;
    const list = await request(`${BASE}/api/v1/s?${query}`, {
        headers: { Referer: embedRef },
        timeoutMs: 12000,
    });
    if (!list.ok) throw new Error(`PrimeSrc server list HTTP ${list.status}`);
    const servers = JSON.parse(list.text)?.servers ?? [];
    const supported = servers.filter(
        (server) => server && typeof server.key === 'string' && FILE_HOST_NAMES.has(normalizeName(server.name)),
    );

    const streams = [];
    for (const server of supported.slice(0, MAX_LINK_ATTEMPTS)) {
        let link = null;
        try {
            const linkResponse = await request(`${BASE}/api/v1/l?key=${encodeURIComponent(server.key)}`, {
                headers: { Referer: embedRef, Origin: BASE },
                timeoutMs: 12000,
            });
            if (linkResponse.ok) {
                const parsed = JSON.parse(linkResponse.text);
                if (typeof parsed?.link === 'string' && parsed.link) link = parsed.link;
            }
        } catch {
            // A challenge page instead of JSON: no link from this server.
        }
        if (!link) continue;
        let extracted = null;
        try {
            extracted = await extractFileHost(server.name, link);
        } catch {
            extracted = null;
        }
        if (!extracted?.url) continue;
        streams.push({
            url: extracted.url,
            ...(extracted.type ? { type: extracted.type } : {}),
            quality: primesrcQualityFromName(server.file_name),
            headers: extracted.headers ?? {},
            labelText: `${server.name} ${server.file_name ?? ''}`.trim(),
            ...(server.audio_language ? { audioTracks: [{ language: String(server.audio_language) }] } : {}),
        });
    }
    return streams;
}
