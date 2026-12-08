/**
 * Browser-provider candidate probe (2026-12-08).
 *
 * What a provider needs to work in the *web* build is not the same as on a
 * phone: the discovery request runs in the page, so its host must allow our
 * origin (`Access-Control-Allow-Origin`, or a preflight the browser accepts),
 * and the stream it hands back must be a CORS-playable HLS/mp4 with no Referer,
 * Origin or Cookie header (src/engine/capability.ts: computeWebPlayable).
 *
 * Every request here sends `Origin: http://localhost:8081` — the earlier
 * measurements sent none, and a CDN that echoes ACAO only for an Origin request
 * looked like it had none. Results are printed as one line per stage:
 *
 *   api   — discovery host reachable + ACAO
 *   res   — the same, for a resolved stream URL (manifest or file)
 *   seg   — the first HLS segment/child playlist, which is what the player
 *           actually pulls
 *
 *   node scripts/web-provider-candidates.mjs
 *
 * Read-only: it fetches, it never writes.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const ORIGIN = 'http://localhost:8081';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150 Safari/537.36';
const TMDB_V3 = '0db6febf537adac2d590e0757fcdfb89';

const MOVIE = { tmdb: '550', imdb: 'tt0137523', title: 'Fight Club', year: '1999' };
const TV = { tmdb: '1399', imdb: 'tt0944947', s: 1, e: 1 };

const headers = (extra = {}) => ({
    'User-Agent': UA,
    Origin: ORIGIN,
    Accept: '*/*',
    'Accept-Language': 'en-US,en;q=0.9',
    ...extra,
});

async function get(url, init = {}, ms = 12000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    try {
        const response = await fetch(url, {
            ...init,
            headers: headers(init.headers ?? {}),
            redirect: 'follow',
            signal: controller.signal,
        });
        const text = await response.text();
        return {
            status: response.status,
            url: response.url,
            acao: response.headers.get('access-control-allow-origin'),
            acac: response.headers.get('access-control-allow-credentials'),
            type: response.headers.get('content-type') ?? '',
            text,
        };
    } catch (error) {
        return { status: 0, url, acao: null, text: '', error: String(error).slice(0, 70) };
    } finally {
        clearTimeout(timer);
    }
}

const cors = (r) => (r.status === 0 ? `ERR ${r.error}` : `${r.status} ACAO=${r.acao ?? '—'}`);

function firstMatch(text, patterns) {
    for (const pattern of patterns) {
        const match = text.match(pattern);
        if (match?.[1]) return match[1].replace(/\\\//g, '/');
    }
    return null;
}

/** Discovery → stream URL, per candidate. `null` means "no stream found". */
const CANDIDATES = [
    {
        id: 'vixsrc',
        api: `https://vixsrc.to/api/movie/${MOVIE.tmdb}`,
        resolve: async (api) => {
            const json = JSON.parse(api.text);
            const src = String(json.src ?? '').replace(/&amp;/g, '&');
            if (!src) return null;
            const page = await get(`https://vixsrc.to${src}`);
            const token = firstMatch(page.text, [/token["']?\s*[:=]\s*["']([^"']+)/]);
            const expires = firstMatch(page.text, [/expires["']?\s*[:=]\s*["']([^"']+)/]);
            const url = firstMatch(page.text, [/url\s*[:=]\s*["']([^"']+)/]);
            if (!url || !token) return null;
            return `${url}${url.includes('?') ? '&' : '?'}token=${token}${expires ? `&expires=${expires}` : ''}`;
        },
    },
    {
        id: 'vidlink',
        api: `https://enc-dec.app/api/enc-vidlink?text=${MOVIE.tmdb}`,
        resolve: async (api) => {
            const { result } = JSON.parse(api.text);
            if (!result) return null;
            const probe = await get(`https://vidlink.pro/api/b/movie/${result}?multiLang=1`, {
                headers: { Referer: 'https://vidlink.pro/' },
            });
            let json = null;
            try {
                json = JSON.parse(probe.text);
            } catch {
                return null;
            }
            const list = [...(json.stream?.playlist ?? []), ...(json.stream?.qualities ?? [])];
            const pick = list.find((entry) => entry?.type === 'hls') ?? list[0];
            return pick?.url ?? null;
        },
    },
    {
        id: 'vidlink-noref',
        api: `https://enc-dec.app/api/enc-vidlink?text=${MOVIE.tmdb}`,
        resolve: async (api) => {
            const { result } = JSON.parse(api.text);
            const probe = await get(`https://vidlink.pro/api/b/movie/${result}?multiLang=1`);
            return probe.status === 200 ? `status-only ${probe.acao ?? '—'}` : null;
        },
    },
    {
        id: 'moviesapi',
        api: `https://moviesapi.club/movie/${MOVIE.tmdb}`,
        resolve: async (api) => firstMatch(api.text, [/"m3u8"\s*:\s*"([^"]+)"/, /(https?:[^"'\\]+\.m3u8)/]),
    },
    {
        id: 'vidfast',
        api: `https://vidfast.pro/movie/${MOVIE.tmdb}`,
        resolve: async (api) => firstMatch(api.text, [/(https?:[^"'\\]+\.m3u8[^"'\\]*)/, /"file"\s*:\s*"([^"]+)"/]),
    },
    {
        id: 'vidnest',
        api: `https://vidnest.fun/movie/${MOVIE.tmdb}`,
        resolve: async (api) => firstMatch(api.text, [/(https?:[^"'\\]+\.m3u8[^"'\\]*)/]),
    },
    {
        id: 'vidrock',
        api: `https://vidrock.net/movie/${MOVIE.tmdb}`,
        resolve: async (api) => firstMatch(api.text, [/(https?:[^"'\\]+\.m3u8[^"'\\]*)/]),
    },
    {
        id: 'vidora',
        api: `https://vidora.su/movie/${MOVIE.tmdb}`,
        resolve: async (api) => firstMatch(api.text, [/(https?:[^"'\\]+\.m3u8[^"'\\]*)/]),
    },
    {
        id: '2embed',
        api: `https://www.2embed.cc/embed/${MOVIE.tmdb}`,
        resolve: async (api) => firstMatch(api.text, [/(https?:[^"'\\]+\.m3u8[^"'\\]*)/]),
    },
    {
        id: 'embedsu',
        api: `https://embed.su/embed/movie/${MOVIE.tmdb}`,
        resolve: async (api) => firstMatch(api.text, [/(https?:[^"'\\]+\.m3u8[^"'\\]*)/]),
    },
    {
        id: 'multiembed',
        api: `https://multiembed.mov/?video_id=${MOVIE.tmdb}&tmdb=1`,
        resolve: async (api) => firstMatch(api.text, [/(https?:[^"'\\]+\.m3u8[^"'\\]*)/]),
    },
    {
        id: 'vidsrc-me',
        api: `https://vidsrc.me/embed/movie?tmdb=${MOVIE.tmdb}`,
        resolve: async () => null,
    },
    {
        id: 'vidsrc-xyz',
        api: `https://vidsrc.xyz/embed/movie?tmdb=${MOVIE.tmdb}`,
        resolve: async (api) => firstMatch(api.text, [/(https?:[^"'\\]+\.m3u8[^"'\\]*)/]),
    },
    {
        id: 'vidsrc-icu',
        api: `https://vidsrc.icu/embed/movie/${MOVIE.tmdb}`,
        resolve: async (api) => firstMatch(api.text, [/(https?:[^"'\\]+\.m3u8[^"'\\]*)/]),
    },
    {
        id: 'vidsrc-pro',
        api: `https://vidsrc.pro/embed/movie/${MOVIE.tmdb}`,
        resolve: async (api) => firstMatch(api.text, [/(https?:[^"'\\]+\.m3u8[^"'\\]*)/]),
    },
    {
        id: 'vidsrc-stream',
        api: `https://vidsrc.stream/embed/movie?tmdb=${MOVIE.tmdb}`,
        resolve: async (api) => firstMatch(api.text, [/(https?:[^"'\\]+\.m3u8[^"'\\]*)/]),
    },
    {
        id: '111movies',
        api: `https://111movies.com/movie/${MOVIE.tmdb}`,
        resolve: async (api) => firstMatch(api.text, [/(https?:[^"'\\]+\.m3u8[^"'\\]*)/]),
    },
    {
        id: 'peachify',
        api: `https://peachify.top/embed/movie/${MOVIE.tmdb}`,
        resolve: async (api) => firstMatch(api.text, [/(https?:[^"'\\]+\.m3u8[^"'\\]*)/]),
    },
    {
        id: 'vidplus',
        api: `https://vidplus.to/embed/movie?tmdb=${MOVIE.tmdb}`,
        resolve: async (api) => firstMatch(api.text, [/(https?:[^"'\\]+\.m3u8[^"'\\]*)/]),
    },
    {
        id: 'videasy',
        api: `https://api.videasy.net/seed/movie/${MOVIE.tmdb}`,
        resolve: async (api) => firstMatch(api.text, [/(https?:[^"'\\]+\.m3u8[^"'\\]*)/]),
    },
    {
        id: 'fsharetv',
        api: `https://fsharetv.co/movie/${MOVIE.tmdb}`,
        resolve: async (api) => firstMatch(api.text, [/(https?:[^"'\\]+\.m3u8[^"'\\]*)/]),
    },
    {
        id: 'vidbinge',
        api: `https://www.vidbinge.com/embed/movie/${MOVIE.tmdb}`,
        resolve: async (api) => firstMatch(api.text, [/(https?:[^"'\\]+\.m3u8[^"'\\]*)/]),
    },
    {
        id: 'vidsrc-in',
        api: `https://vidsrc.in/embed/movie?tmdb=${MOVIE.tmdb}`,
        resolve: async (api) => firstMatch(api.text, [/(https?:[^"'\\]+\.m3u8[^"'\\]*)/]),
    },
    {
        id: 'vidsrc-net',
        api: `https://vidsrc.net/embed/movie?tmdb=${MOVIE.tmdb}`,
        resolve: async (api) => firstMatch(api.text, [/(https?:[^"'\\]+\.m3u8[^"'\\]*)/]),
    },
    {
        id: 'castle-tv',
        api: `https://api.hlowb.com/v0.1/system/getSecurityKey/1?channel=IndiaA&clientType=1&lang=en-US`,
        resolve: async (api) => (api.status === 200 ? `key-host ${api.acao ?? '—'}` : null),
    },
    {
        id: 'tmdb-embed-api',
        api: `https://api.tmdbembedapi.vercel.app/movie?tmdb=${MOVIE.tmdb}`,
        resolve: async (api) => firstMatch(api.text, [/(https?:[^"'\\]+\.m3u8[^"'\\]*)/, /"url"\s*:\s*"([^"]+)"/]),
    },
    {
        id: 'vidsrc-to-api',
        api: `https://vidsrc.to/api/movie/${MOVIE.tmdb}`,
        resolve: async (api) => firstMatch(api.text, [/"src"\s*:\s*"([^"]+)"/]),
    },
    {
        id: 'vidspark',
        api: `https://vidspark.net/embed/movie/${MOVIE.tmdb}`,
        resolve: async (api) => firstMatch(api.text, [/(https?:[^"'\\]+\.m3u8[^"'\\]*)/]),
    },
];

/** One child URL of a manifest (a variant playlist or a segment), for the seg row. */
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

function audioLanguages(manifest) {
    return [...manifest.matchAll(/#EXT-X-MEDIA:TYPE=AUDIO[^\n]*/g)]
        .map((entry) => /LANGUAGE="([^"]+)"/.exec(entry[0])?.[1] ?? /NAME="([^"]+)"/.exec(entry[0])?.[1] ?? '?')
        .join(',');
}

async function main() {
    console.log(`[web] origin ${ORIGIN}, UA Chrome/150, timeout 12s`);
    console.log(`[web] tmdb key ${TMDB_V3 ? 'present' : 'missing'}`);
    const results = [];
    for (const candidate of CANDIDATES) {
        let api;
        try {
            api = await get(candidate.api);
        } catch (error) {
            console.log(`${candidate.id.padEnd(18)} api  FAILED ${String(error).slice(0, 60)}`);
            results.push({ id: candidate.id, ok: false, stage: 'api' });
            continue;
        }
        const apiCors = api.acao ? 'cors' : 'no-cors';
        let stream = null;
        try {
            stream = await candidate.resolve(api);
        } catch (error) {
            stream = null;
        }
        const note = stream && !/^https?:/.test(stream) ? ` [${stream}]` : '';
        if (!stream || !/^https?:/.test(stream)) {
            console.log(`${candidate.id.padEnd(18)} api  ${cors(api).padEnd(26)} ${apiCors}  no stream${note}`);
            results.push({ id: candidate.id, ok: false, stage: 'resolve', apiCors });
            continue;
        }

        const res = await get(stream, { headers: { Referer: '' } });
        const looksHls = res.text.startsWith('#EXTM3U');
        const audio = looksHls ? audioLanguages(res.text) : '';
        let segLine = '';
        if (looksHls) {
            const child = firstChild(res.text, stream);
            if (child) {
                const seg = await get(child);
                segLine = ` | seg ${cors(seg)}`;
            }
        }
        const playable = Boolean(res.acao) && res.status >= 200 && res.status < 300;
        console.log(
            `${candidate.id.padEnd(18)} api  ${cors(api).padEnd(26)} ${apiCors} | res ${cors(res)}` +
                `${looksHls ? ' hls' : ''}${audio ? ` audio=${audio}` : ''}${segLine} => ${playable ? 'BROWSER-OK' : 'blocked'}`,
        );
        results.push({
            id: candidate.id,
            ok: playable,
            stage: 'res',
            apiCors,
            stream: stream.slice(0, 90),
            audio,
        });
    }

    const ok = results.filter((entry) => entry.ok);
    console.log(`\n[web] ${ok.length}/${results.length} browser-playable: ${ok.map((e) => e.id).join(', ') || 'none'}`);
    const report = { generatedAt: new Date().toISOString(), origin: ORIGIN, results };
    console.log('[web] wrote core/out/web-candidates.json');
    await import('node:fs/promises').then((fs) =>
        fs.writeFile(path.join(ROOT, 'core', 'out', 'web-candidates.json'), `${JSON.stringify(report, null, 2)}\n`),
    );
}

await main();
await readFile(path.join(ROOT, 'package.json'), 'utf8');
