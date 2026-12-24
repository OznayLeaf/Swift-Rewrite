/**
 * Live probe of the reference adapters, one by one (Android-first triage).
 *
 *   node scripts/probe-adapters.mjs                  all adapters, 3 titles
 *   node scripts/probe-adapters.mjs 4khdhub          one adapter
 *   node scripts/probe-adapters.mjs 4khdhub movie:550
 *
 * Each adapter is imported from core/adapters directly (Node fetch has the same
 * freedom Android fetch has: any header, no CORS). Every returned stream is
 * then asked for real media bytes the way a player would: HLS master -> child
 * playlist -> first segment, progressive = one ranged request. A stream is
 * valid only when media bytes come back. Output is written to
 * core/out/adapter-probe.json so the result survives the run.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const ADAPTERS_DIR = path.join(ROOT, 'core', 'adapters');
const OUT = path.join(ROOT, 'core', 'out', 'adapter-probe.json');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150 Safari/537.36';

const MEDIA = [
    { key: 'movie:550', type: 'movie', tmdbId: '550', title: 'Fight Club', releaseYear: '1999', imdbId: 'tt0137523' },
    {
        key: 'movie:27205',
        type: 'movie',
        tmdbId: '27205',
        title: 'Inception',
        releaseYear: '2010',
        imdbId: 'tt1375666',
    },
    {
        key: 'tv:1399:s1e1',
        type: 'tv',
        tmdbId: '1399',
        title: 'Game of Thrones',
        releaseYear: '2011',
        imdbId: 'tt0944947',
        s: 1,
        e: 1,
    },
];

const MAX_BYTES = 262144;
const TIMEOUT_MS = 12000;

async function fetchBytes(url, headers, range) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
        const response = await fetch(url, {
            headers: { 'User-Agent': UA, ...(headers ?? {}), ...(range ? { Range: range } : {}) },
            redirect: 'follow',
            signal: controller.signal,
        });
        const buffer = Buffer.from(await response.arrayBuffer());
        return {
            status: response.status,
            contentType: (response.headers.get('content-type') ?? '').toLowerCase(),
            bytes: buffer.length,
            body: buffer.subarray(0, MAX_BYTES),
        };
    } catch (error) {
        return { status: 0, contentType: '', bytes: 0, body: Buffer.alloc(0), error: String(error?.message ?? error) };
    } finally {
        clearTimeout(timer);
    }
}

const looksLikeHtml = (check) => {
    const head = check.body.subarray(0, 64).toString('latin1').trim().toLowerCase();
    return head.startsWith('<!doctype') || head.startsWith('<html') || head.startsWith('<');
};
const isPlaylist = (check) => check.body.subarray(0, 7).toString('latin1') === '#EXTM3U';

function parsePlaylist(text) {
    const variants = [];
    const segments = [];
    for (const rawLine of text.split('\n')) {
        const line = rawLine.trim();
        if (!line) continue;
        if (line.startsWith('#EXT-X-STREAM-INF')) {
            variants.push({ next: true });
            continue;
        }
        if (line.startsWith('#')) continue;
        if (variants.length > 0 && variants[variants.length - 1].next) {
            variants[variants.length - 1].uri = line;
            variants[variants.length - 1].next = false;
        } else {
            segments.push(line);
        }
    }
    return { variants, segments };
}

const hostPath = (url) => {
    try {
        const parsed = new URL(url);
        return `${parsed.host}${parsed.pathname.slice(0, 80)}`;
    } catch {
        return 'invalid-url';
    }
};

/** Walk master -> child -> first segment. Returns {valid, reason}. */
async function checkHls(url, headers) {
    const master = await fetchBytes(url, headers);
    if (master.status < 200 || master.status >= 300)
        return { valid: false, reason: `master HTTP ${master.status || master.error}` };
    if (!isPlaylist(master)) return { valid: false, reason: 'master is not a playlist' };
    const parsed = parsePlaylist(master.body.toString('utf8'));
    let childUrl = url;
    let child = master;
    if (parsed.variants.length > 0) {
        if (!parsed.variants[0].uri) return { valid: false, reason: 'master without variants' };
        childUrl = new URL(parsed.variants[0].uri, url).href;
        child = await fetchBytes(childUrl, headers);
        if (child.status < 200 || child.status >= 300 || !isPlaylist(child))
            return { valid: false, reason: `child HTTP ${child.status}` };
    }
    const childParsed = parsePlaylist(child.body.toString('utf8'));
    const segments = childParsed.segments.length > 0 ? childParsed.segments : parsed.segments;
    if (segments.length === 0) return { valid: false, reason: 'playlist without segments' };
    if (segments.every((s) => /\.(jpe?g|png|webp|gif|avif)(\?|$)/i.test(s)))
        return { valid: false, reason: 'image playlist' };
    const seg = await fetchBytes(new URL(segments[0], childUrl).href, headers);
    const ok = seg.status >= 200 && seg.status < 300 && seg.bytes > 0 && !looksLikeHtml(seg);
    return { valid: ok, reason: ok ? null : `segment HTTP ${seg.status} (${seg.bytes} B)` };
}

async function checkStream(stream) {
    const url = String(stream.url ?? '');
    const headers = stream.headers ?? {};
    const looksHls = stream.type === 'hls' || /\.m3u8(\?|$)/i.test(url);
    if (looksHls) return checkHls(url, headers);
    const head = await fetchBytes(url, headers, 'bytes=0-262143');
    if (head.status < 200 || head.status >= 300) return { valid: false, reason: `HTTP ${head.status || head.error}` };
    if (isPlaylist(head)) return checkHls(url, headers);
    if (head.bytes === 0) return { valid: false, reason: 'empty body' };
    if (looksLikeHtml(head)) return { valid: false, reason: 'HTML instead of media' };
    if (head.contentType.includes('json')) return { valid: false, reason: 'JSON instead of media' };
    return { valid: true, reason: null, rangeIgnored: head.status === 200 && head.bytes > MAX_BYTES };
}

async function main() {
    const wantedAdapter = process.argv[2];
    const wantedTitle = process.argv[3];
    const { ADAPTERS } = await import(pathToFileURL(path.join(ADAPTERS_DIR, 'index.js')).href);
    const adapters = wantedAdapter ? ADAPTERS.filter((a) => a.id === wantedAdapter) : ADAPTERS;
    if (adapters.length === 0) {
        console.error(`no adapter "${wantedAdapter}" — have: ${ADAPTERS.map((a) => a.id).join(', ')}`);
        process.exit(1);
    }
    const mediaList = wantedTitle ? MEDIA.filter((m) => m.key === wantedTitle) : MEDIA;

    const results = [];
    for (const adapter of adapters) {
        for (const media of mediaList) {
            const started = Date.now();
            let streams = [];
            let error = null;
            try {
                streams = (await adapter.fn({ ...media })) ?? [];
            } catch (caught) {
                error = String(caught?.message ?? caught).slice(0, 200);
            }
            const checked = [];
            for (const stream of streams.slice(0, 8)) {
                const verdict = await checkStream(stream);
                checked.push({
                    quality: stream.quality ?? null,
                    host: hostPath(String(stream.url ?? '')),
                    headers: Object.keys(stream.headers ?? {}),
                    ...verdict,
                });
            }
            const valid = checked.filter((c) => c.valid).length;
            const row = {
                adapter: adapter.id,
                dead: adapter.dead,
                title: media.key,
                ms: Date.now() - started,
                error,
                streams: streams.length,
                valid,
                checks: checked,
            };
            results.push(row);
            console.log(
                `${adapter.id.padEnd(14)} ${media.key.padEnd(18)} streams=${String(streams.length).padStart(2)} valid=${valid} ${row.ms}ms${error ? ` ERR ${error}` : ''}${adapter.dead ? ' (marked dead)' : ''}`,
            );
            for (const check of checked) {
                console.log(
                    `    ${check.valid ? 'OK ' : 'BAD'} ${String(check.quality ?? '').padEnd(8)} ${check.host}${check.valid ? '' : ` — ${check.reason}`}`,
                );
            }
        }
    }

    const report = { generatedAt: new Date().toISOString(), results };
    await fsp.writeFile(OUT, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`\nwrote ${path.relative(ROOT, OUT)}`);
    process.exit(0);
}

main().catch((error) => {
    console.error('[probe] FAILED:', error?.stack ?? error);
    process.exit(1);
});
