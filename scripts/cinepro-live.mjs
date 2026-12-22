/**
 * Live extraction probe for the CinePro expansion adapters (Node, no CORS).
 *
 *   node scripts/cinepro-live.mjs [vidrock|twoembed|videm|primesrc|all]
 *
 * Runs the adapter functions from `core/adapters/` exactly as the bundle
 * would (same files, same fetch surface) against three known titles, then
 * fetches each returned manifest/file with the headers the adapter
 * declared and reports status + CORS headers. Signed URLs are never
 * printed — host, type and quality only (NOTES §16.9).
 */
import { getPrimesrcStreams } from '../core/adapters/primesrc.js';
import { getTwoembedStreams } from '../core/adapters/twoembed.js';
import { getVidemStreams } from '../core/adapters/videm.js';
import { getVidrockStreams } from '../core/adapters/vidrock.js';

const TITLES = [
    { type: 'movie', tmdbId: '550', s: undefined, e: undefined, label: 'Fight Club' },
    { type: 'movie', tmdbId: '27205', s: undefined, e: undefined, label: 'Inception' },
    { type: 'tv', tmdbId: '1399', s: 1, e: 1, label: 'Game of Thrones S1E1' },
];

const ADAPTERS = {
    vidrock: getVidrockStreams,
    twoembed: getTwoembedStreams,
    videm: getVidemStreams,
    primesrc: getPrimesrcStreams,
};

function hostOf(url) {
    try {
        return new URL(url).host;
    } catch {
        return 'invalid';
    }
}

async function probeStream(stream) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 12000);
    try {
        const response = await fetch(stream.url, {
            headers: { ...(stream.headers ?? {}), Range: 'bytes=0-4095' },
            signal: ctl.signal,
            redirect: 'follow',
        });
        clearTimeout(timer);
        const text = await response.text();
        return {
            status: response.status,
            acao: response.headers.get('access-control-allow-origin'),
            contentType: response.headers.get('content-type'),
            isPlaylist: text.startsWith('#EXTM3U'),
            finalHost: hostOf(response.url),
        };
    } catch (error) {
        clearTimeout(timer);
        return { error: String(error?.cause?.message ?? error?.message ?? error).slice(0, 100) };
    }
}

async function run(name, fn) {
    for (const title of TITLES) {
        const started = Date.now();
        let streams = [];
        let error = null;
        try {
            streams = (await fn({ type: title.type, tmdbId: title.tmdbId, s: title.s, e: title.e })) ?? [];
        } catch (err) {
            error = String(err?.message ?? err).slice(0, 160);
        }
        console.log(
            JSON.stringify({
                adapter: name,
                title: title.label,
                ms: Date.now() - started,
                count: streams.length,
                error,
            }),
        );
        for (const stream of streams.slice(0, 4)) {
            const probe = stream.type === 'dash' ? { skipped: 'dash' } : await probeStream(stream);
            console.log(
                JSON.stringify({
                    adapter: name,
                    title: title.label,
                    host: hostOf(stream.url),
                    type: stream.type ?? 'inferred',
                    quality: stream.quality ?? 'Auto',
                    audio: (stream.audioTracks ?? []).map((t) => t.language),
                    headerNames: Object.keys(stream.headers ?? {}),
                    ...probe,
                }),
            );
        }
    }
}

const only = process.argv[2] ?? 'all';
for (const [name, fn] of Object.entries(ADAPTERS)) {
    if (only !== 'all' && only !== name) continue;
    await run(name, fn);
}
console.log('DONE', only);
