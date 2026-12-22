/**
 * The "buzz" embed engine behind TwoEmbed and Videm.
 *
 * Both services serve the same player shell: an embed page whose inline
 * `var Q = {...}` config carries a signed token (`t`) and a server list
 * (`ssr.servers[].ref`). Asking the matching endpoint to race those refs
 * (`api.php?a=race&refs=…`, chunked) returns candidate streams, and
 * `api.php?a=play&ref=…&t=…` mints one on demand. Candidates are relative
 * `/_stream?id=…` URLs on the same host; that host answers master and child
 * playlists directly (segments live on a separate signed CDN), and needs no
 * Referer on the media itself — only the embed page refuses referer-less
 * requests.
 *
 * TwoEmbed's current backend is vidsrc.buzz (the 2embed.cc shell iframes
 * into it); Videm's is videm.cc (videm.buzz is its mirror). The mechanics
 * are identical, so one fetcher serves both, parameterised by host.
 *
 * Web: none of these endpoints sends CORS headers, so in a browser the
 * direct path fails at the embed fetch and the web gate keeps these
 * adapters off web entirely; they run on Android/native fetch, where the
 * required headers can be sent.
 */

import { request } from '../http.js';
import { buzzEmbedUrl, chunkRefs, parseBuzzConfig } from './buzz-parse.js';

export { buzzEmbedUrl, chunkRefs, parseBuzzConfig };

const MAX_MINTS = 4;
const MAX_SOURCES = 3;
const EMBED_REFERER = 'https://www.2embed.cc/';
/**
 * The buzz hosts' WAF answers 403 to the shared adapter UA (Chrome/150):
 * measured live — the same request with a Chrome/137 UA returns the page.
 */
const BUZZ_UA =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';

async function fetchJson(url, headers) {
    const response = await request(url, { headers: { 'User-Agent': BUZZ_UA, ...headers }, timeoutMs: 12000 });
    if (!response.ok) return null;
    try {
        return JSON.parse(response.text);
    } catch {
        return null;
    }
}

async function resolveDirect(config, media) {
    const apiBase = `https://${config.streamHost}${config.apiPath}`;
    let page = null;
    let embedUrl = '';
    for (const host of config.embedHosts) {
        embedUrl = buzzEmbedUrl(host, media);
        try {
            const response = await request(embedUrl, {
                headers: { 'User-Agent': BUZZ_UA, Referer: EMBED_REFERER },
                referrerPolicy: 'strict-origin-when-cross-origin',
                timeoutMs: 12000,
            });
            if (response.ok && response.text.includes('var Q = ')) {
                page = response.text;
                break;
            }
        } catch {
            // Try the next mirror host.
        }
    }
    if (!page) return [];
    const q = parseBuzzConfig(page);
    const servers = q?.ssr?.servers ?? [];
    if (!q?.t || servers.length === 0) return [];

    const apiHeaders = { Referer: embedUrl };
    const refs = servers.map((s) => s.ref).filter(Boolean);
    const candidates = [];
    for (const chunk of chunkRefs(refs)) {
        const data = await fetchJson(`${apiBase}?a=race&refs=${encodeURIComponent(chunk.join(','))}`, apiHeaders);
        for (const cand of data?.cands ?? []) candidates.push(cand);
    }
    if (candidates.length === 0) {
        const raced = new Set(candidates.map((c) => c.ref));
        const missing = servers
            .filter((s) => s.ref && !raced.has(s.ref) && !/XPM/i.test(String(s.name ?? '')))
            .slice(0, MAX_MINTS);
        // Mints are independent fetches; the race endpoint may already have
        // burned seconds, so do not serialize them behind each other.
        const minted = await Promise.all(
            missing.map((server) =>
                fetchJson(
                    `${apiBase}?a=play&ref=${encodeURIComponent(server.ref)}&t=${encodeURIComponent(q.t)}`,
                    apiHeaders,
                ).then((data) => (data?.url ? { ref: server.ref, url: data.url, type: data.type } : null)),
            ),
        );
        for (const cand of minted) if (cand) candidates.push(cand);
    }
    if (candidates.length === 0) return [];

    const streamBase = `https://${config.streamHost}/`;
    const serverByRef = new Map(servers.map((s) => [s.ref, s]));
    const seen = new Set();
    const streams = [];
    for (const cand of candidates) {
        if (!cand?.url) continue;
        let url;
        try {
            url = new URL(cand.url, streamBase).href;
        } catch {
            continue;
        }
        if (seen.has(url)) continue;
        seen.add(url);
        const server = serverByRef.get(cand.ref);
        streams.push({
            url,
            type: cand.type === 'mp4' ? 'mp4' : 'hls',
            quality: 'Auto',
            labelText: String(server?.name ?? ''),
            ...(server?.lang ? { audioTracks: [{ language: String(server.lang) }] } : {}),
            // Measured: _stream answers 403 to missing/mobile UAs and 200 to a
            // desktop Chrome UA. The player sends this header itself.
            headers: { 'User-Agent': BUZZ_UA },
        });
        if (streams.length >= MAX_SOURCES) break;
    }
    return streams;
}

/**
 * Build the adapter resolver for one buzz-backed service. `config` is
 * `{ embedHosts, apiPath, streamHost }`.
 */
export function makeBuzzFetcher(config) {
    return async (media) => {
        try {
            return await resolveDirect(config, media);
        } catch {
            return [];
        }
    };
}
