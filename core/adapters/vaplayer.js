/**
 * VaPlayer — ported to the portable core (D17).
 *
 * This adapter already used `fetch`; what it did not have was a usable TMDb id
 * source (it called the reference `resolveImdbId`, which needs an API key and
 * node-fetch). The media object the engine passes in already carries the IMDb id,
 * so the lookup is gone and the request flow is otherwise unchanged:
 * GET streamdata.vaplayer.ru/api.php?imdb=..&type=..
 */

import { request } from './http.js';

const STREAM_API = 'https://streamdata.vaplayer.ru/api.php';
const PLAYER_ORIGIN = 'https://nextgencloudfabric.com';
const USER_AGENT =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

export async function getVaplayerStreams(media) {
    const { type, imdbId, s, e } = media;
    if (!imdbId || !imdbId.startsWith('tt')) return [];

    const params = new URLSearchParams({ imdb: imdbId, type });
    if (type === 'tv' && s != null && e != null) {
        params.set('season', String(s));
        params.set('episode', String(e));
    }

    const referer =
        type === 'tv' ? `${PLAYER_ORIGIN}/embed/tv/${imdbId}/${s}/${e}` : `${PLAYER_ORIGIN}/embed/movie/${imdbId}`;

    const response = await request(`${STREAM_API}?${params.toString()}`, {
        headers: { 'User-Agent': USER_AGENT, Referer: referer, Origin: PLAYER_ORIGIN },
        timeoutMs: 12000,
    });
    if (!response.ok) throw new Error(`VaPlayer API HTTP ${response.status}`);

    const json = JSON.parse(response.text);
    if (json.status_code !== '200' && json.status_code !== 200) {
        throw new Error(`VaPlayer API error: ${json.error || `status_code=${json.status_code}`}`);
    }

    const suffix = type === 'tv' ? ` S${s}E${e}` : '';
    const urls = (json.data && json.data.stream_urls) || [];
    return urls.map((url, index) => ({
        name: `VaPlayer${suffix} · HLS ${index + 1}`,
        url,
        quality: 'Auto',
        headers: {
            Referer: `${PLAYER_ORIGIN}/`,
            Origin: PLAYER_ORIGIN,
            'User-Agent': USER_AGENT,
        },
    }));
}
