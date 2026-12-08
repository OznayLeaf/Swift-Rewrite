/**
 * Stream-host CORS check (2026-12-08).
 *
 * The provider probe in web-provider-candidates.mjs shows which *discovery*
 * hosts a browser can call. This one answers the other half: once a source is
 * resolved (in Node, where nothing is blocked), does its CDN let a page on
 * http://localhost:8081 fetch the manifest and its first segment without any
 * header the browser refuses to send?
 *
 * That combination — discovery cors + stream cors + no Referer/Origin/Cookie —
 * is exactly what src/engine/capability.ts requires before `webPlayable` is
 * true, so this is the list a browser provider must clear.
 *
 *   node scripts/web-stream-cors.mjs
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const BUNDLE = path.join(ROOT, 'core', 'out', 'swift-core.js');
const ORIGIN = 'http://localhost:8081';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150 Safari/537.36';

const HEADERS = { 'User-Agent': UA, Origin: ORIGIN, Accept: '*/*' };

const MEDIA = [
    { type: 'movie', tmdbId: '550', releaseYear: '1999', imdbId: 'tt0137523', title: 'Fight Club' },
    { type: 'tv', tmdbId: '1399', s: 1, e: 1, releaseYear: '2011', imdbId: 'tt0944947', title: 'Game of Thrones' },
];

async function fetchText(url, ms = 8000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    try {
        const response = await fetch(url, { headers: HEADERS, signal: controller.signal, redirect: 'follow' });
        const text = await response.text();
        return {
            status: response.status,
            acao: response.headers.get('access-control-allow-origin'),
            text,
        };
    } catch (error) {
        return { status: 0, acao: null, error: String(error).slice(0, 48), text: '' };
    } finally {
        clearTimeout(timer);
    }
}

function firstChild(manifest, base) {
    for (const line of manifest.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        try {
            return new URL(trimmed, base).href;
        } catch {
            continue;
        }
    }
    return null;
}

function audioGroups(manifest) {
    return [...manifest.matchAll(/#EXT-X-MEDIA:TYPE=AUDIO[^\n]*/g)]
        .map((entry) => /LANGUAGE="([^"]+)"/.exec(entry[0])?.[1] ?? '?')
        .join(',');
}

async function checkSource(source) {
    const head = await fetchText(source.url);
    if (head.status === 0) return { line: `ERR ${head.error}` };
    const hls = head.text.startsWith('#EXTM3U');
    const parts = [`${head.status} ACAO=${head.acao ?? '—'}`, hls ? 'hls' : 'file'];
    const audio = hls ? audioGroups(head.text) : '';
    if (audio) parts.push(`audio=${audio}`);
    if (hls) {
        const child = firstChild(head.text, source.url);
        if (child) {
            const seg = await fetchText(child);
            parts.push(`child ${seg.status} ACAO=${seg.acao ?? '—'}`);
        }
    }
    return { line: parts.join(' '), acao: Boolean(head.acao) && head.status < 400 };
}

async function main() {
    const core = await import(pathToFileURL(BUNDLE).href);
    console.log(`[streams] origin ${ORIGIN}; each request 8 s max`);
    for (const media of MEDIA) {
        const label = media.type === 'movie' ? `movie ${media.tmdbId}` : `tv ${media.tmdbId} s${media.s}e${media.e}`;
        console.log(`\n${label} ${media.title}`);
        const providers = await core.resolveSources(media, { timeoutMs: 15000 });
        for (const provider of providers) {
            const sources = provider.sources ?? [];
            if (sources.length === 0) continue;
            const source = sources[0];
            const result = await checkSource(source);
            const banned = Object.keys(source.headers ?? {})
                .map((name) => name.toLowerCase())
                .filter((name) => ['referer', 'origin', 'cookie'].includes(name));
            console.log(
                `  ${provider.id.padEnd(18)} ${String(sources.length).padStart(2)} src  ${result.line}` +
                    `${banned.length ? `  headers:${banned.join('+')}` : ''}  ${result.acao && !banned.length ? 'BROWSER-OK' : 'not-playable'}`,
            );
        }
    }
}

await main();
