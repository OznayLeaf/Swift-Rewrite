/**
 * Stream verification for the rewritten reference adapters (D17, step 4).
 *
 *   node scripts/verify-streams.mjs            all three titles
 *   node scripts/verify-streams.mjs movie:550  one title
 *
 * For every source the reference adapters return, this requests what a player
 * would request, with the headers that source needs, and records the evidence:
 *
 *   HLS          master playlist -> first child playlist -> first segment
 *   progressive  one range request (bytes=0-262143)
 *
 * A source counts as **valid** only when the playlist parses and the first
 * segment returns media bytes (2xx, non-HTML body, non-zero length). A source is
 * **invalid** with a reason otherwise, so a dead host, an image playlist, a
 * token-gated 403 or an HTML error page is named instead of guessed.
 *
 * The URLs are printed as host + path only: the query carries the signature.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const BUNDLE = path.join(ROOT, 'core', 'out', 'swift-core.js');
const OUT = path.join(ROOT, 'core', 'out', 'stream-verify.json');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150 Safari/537.36';

const MEDIA = [
    { type: 'movie', tmdbId: '550', releaseYear: '1999', imdbId: 'tt0137523', title: 'Fight Club' },
    { type: 'movie', tmdbId: '27205', releaseYear: '2010', imdbId: 'tt1375666', title: 'Inception' },
    { type: 'tv', tmdbId: '1399', s: 1, e: 1, releaseYear: '2011', imdbId: 'tt0944947', title: 'Game of Thrones' },
];

const mediaId = (media) =>
    media.type === 'movie' ? `movie:${media.tmdbId}` : `tv:${media.tmdbId}:s${media.s}e${media.e}`;

const REQUEST_TIMEOUT_MS = 12000;
const MAX_BYTES = 262144;

const log = (...args) => console.log('[verify]', ...args);

function hostPath(url) {
    try {
        const parsed = new URL(url);
        return `${parsed.host}${parsed.pathname}`;
    } catch {
        return 'invalid-url';
    }
}

async function fetchBytes(url, headers, range) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
        const response = await fetch(url, {
            headers: { 'User-Agent': UA, ...headers, ...(range ? { Range: range } : {}) },
            redirect: 'follow',
            signal: controller.signal,
        });
        const contentType = (response.headers.get('content-type') || '').toLowerCase();
        const buffer = Buffer.from(await response.arrayBuffer());
        const body = buffer.subarray(0, MAX_BYTES);
        return { status: response.status, contentType, bytes: buffer.length, body };
    } catch (error) {
        return { status: 0, contentType: '', bytes: 0, body: Buffer.alloc(0), error: String(error?.message ?? error) };
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Sniff the body, not the header: VixSrc's CDN labels media segments
 * `text/html` and still sends MPEG-TS bytes, so a contentType test alone
 * rejected a working stream.
 */
function looksLikeHtml(check) {
    const head = check.body.subarray(0, 64).toString('latin1').trim().toLowerCase();
    return head.startsWith('<!doctype') || head.startsWith('<html') || head.startsWith('<?xml') || head.startsWith('<');
}

function isPlaylist(check) {
    return check.body.subarray(0, 7).toString('latin1') === '#EXTM3U';
}

function parsePlaylist(text) {
    const variants = [];
    const segments = [];
    for (const rawLine of text.split('\n')) {
        const line = rawLine.trim();
        if (!line) continue;
        if (line.startsWith('#EXT-X-STREAM-INF')) {
            const height = /RESOLUTION=\d+x(\d+)/i.exec(line)?.[1];
            variants.push({ height: height ? Number(height) : 0, next: true });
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
    return {
        isMaster: variants.length > 0,
        variants,
        segments,
        imagesOnly:
            segments.length > 0 && segments.every((segment) => /\.(jpe?g|png|webp|gif|avif)(\?|$)/i.test(segment)),
    };
}

/** What a player would do with this source, step by step. */
async function verifySource(source) {
    const steps = [];
    const headers = source.headers ?? {};

    if (source.type === 'hls') {
        const master = await fetchBytes(source.url, headers);
        steps.push({ step: 'master', status: master.status, contentType: master.contentType, bytes: master.bytes });
        if (master.status < 200 || master.status >= 300) {
            return { valid: false, kind: 'hls', steps, reason: `master HTTP ${master.status || master.error}` };
        }
        if (!isPlaylist(master)) {
            return {
                valid: false,
                kind: 'hls',
                steps,
                reason: looksLikeHtml(master) ? 'master is an HTML page' : 'master is not a playlist',
            };
        }

        const parsed = parsePlaylist(master.body.toString('utf8'));
        if (parsed.isMaster) {
            const variant = parsed.variants[0];
            if (!variant?.uri) return { valid: false, kind: 'hls', steps, reason: 'master without variants' };
            const variantUrl = new URL(variant.uri, source.url).href;
            const child = await fetchBytes(variantUrl, headers);
            steps.push({ step: 'child', status: child.status, contentType: child.contentType, bytes: child.bytes });
            if (child.status < 200 || child.status >= 300 || !isPlaylist(child)) {
                return { valid: false, kind: 'hls', steps, reason: `child playlist HTTP ${child.status}` };
            }
            const childParsed = parsePlaylist(child.body.toString('utf8'));
            if (childParsed.segments.length === 0) {
                return { valid: false, kind: 'hls', steps, reason: 'child playlist has no segments' };
            }
            if (childParsed.imagesOnly) return { valid: false, kind: 'hls', steps, reason: 'image playlist' };

            const segmentUrl = new URL(childParsed.segments[0], variantUrl).href;
            const segment = await fetchBytes(segmentUrl, headers);
            steps.push({
                step: 'segment',
                status: segment.status,
                contentType: segment.contentType,
                bytes: segment.bytes,
            });
            const mediaOk =
                segment.status >= 200 && segment.status < 300 && segment.bytes > 0 && !looksLikeHtml(segment);
            return {
                valid: mediaOk,
                kind: 'hls',
                heights: parsed.variants.map((entry) => entry.height).filter(Boolean),
                steps,
                reason: mediaOk
                    ? null
                    : `first segment HTTP ${segment.status} (${segment.contentType || 'no type'}, ${segment.bytes} B)`,
            };
        }

        if (parsed.segments.length === 0)
            return { valid: false, kind: 'hls', steps, reason: 'media playlist without segments' };
        if (parsed.imagesOnly) return { valid: false, kind: 'hls', steps, reason: 'image playlist' };
        const segmentUrl = new URL(parsed.segments[0], source.url).href;
        const segment = await fetchBytes(segmentUrl, headers);
        steps.push({ step: 'segment', status: segment.status, contentType: segment.contentType, bytes: segment.bytes });
        const mediaOk = segment.status >= 200 && segment.status < 300 && segment.bytes > 0 && !looksLikeHtml(segment);
        return {
            valid: mediaOk,
            kind: 'hls',
            heights: [],
            steps,
            reason: mediaOk ? null : `first segment HTTP ${segment.status}`,
        };
    }

    const head = await fetchBytes(source.url, headers, 'bytes=0-262143');
    steps.push({ step: 'range', status: head.status, contentType: head.contentType, bytes: head.bytes });
    if (head.status < 200 || head.status >= 300) {
        return { valid: false, kind: 'progressive', steps, reason: `HTTP ${head.status || head.error}` };
    }
    // An HLS master served from a path that does not end in .m3u8 (VixSrc's
    // /playlist/ID, several workers.dev hosts) is a playlist, not a file.
    if (isPlaylist(head)) {
        const parsed = parsePlaylist(head.body.toString('utf8'));
        if (!parsed.variants.length && !parsed.segments.length) {
            return { valid: false, kind: 'hls', steps, reason: 'playlist without variants or segments' };
        }
        const firstUri = parsed.variants[0]?.uri ?? parsed.segments[0];
        const childUrl = new URL(firstUri, source.url).href;
        const child = await fetchBytes(childUrl, headers);
        steps.push({ step: 'child', status: child.status, contentType: child.contentType, bytes: child.bytes });
        if (child.status < 200 || child.status >= 300 || !isPlaylist(child)) {
            return { valid: false, kind: 'hls', steps, reason: `child playlist HTTP ${child.status}` };
        }
        const childParsed = parsePlaylist(child.body.toString('utf8'));
        if (childParsed.segments.length === 0)
            return { valid: false, kind: 'hls', steps, reason: 'child playlist has no segments' };
        if (childParsed.imagesOnly) return { valid: false, kind: 'hls', steps, reason: 'image playlist' };
        const segmentUrl = new URL(childParsed.segments[0], childUrl).href;
        const segment = await fetchBytes(segmentUrl, headers);
        steps.push({ step: 'segment', status: segment.status, contentType: segment.contentType, bytes: segment.bytes });
        const mediaOk = segment.status >= 200 && segment.status < 300 && segment.bytes > 0 && !looksLikeHtml(segment);
        return {
            valid: mediaOk,
            kind: 'hls',
            heights: parsed.variants.map((entry) => entry.height).filter(Boolean),
            steps,
            reason: mediaOk ? null : `first segment HTTP ${segment.status}`,
        };
    }
    if (head.bytes === 0) return { valid: false, kind: 'progressive', steps, reason: 'empty body' };
    if (looksLikeHtml(head)) return { valid: false, kind: 'progressive', steps, reason: 'HTML instead of media' };
    if (head.contentType.includes('json'))
        return { valid: false, kind: 'progressive', steps, reason: 'JSON instead of media' };
    // A 200 to a ranged request means the host ignores Range and is sending the
    // whole file: a player cannot seek it, which is why the reference engine
    // excluded Google's download links. Recorded, not silently accepted.
    const rangeIgnored = head.status === 200 && head.bytes > MAX_BYTES;
    return { valid: true, kind: 'progressive', rangeIgnored, steps, reason: null };
}

async function mapLimited(items, limit, worker) {
    const results = new Array(items.length);
    let next = 0;
    const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (next < items.length) {
            const index = next++;
            results[index] = await worker(items[index], index);
        }
    });
    await Promise.all(runners);
    return results;
}

async function main() {
    const core = await import(pathToFileURL(BUNDLE).href);
    const only = process.argv[2];
    const media = only ? MEDIA.filter((entry) => mediaId(entry) === only) : MEDIA;
    const titles = [];

    for (const entry of media) {
        log(`resolving ${mediaId(entry)} …`);
        const providers = await core.resolveSources(entry, { timeoutMs: 20000 });
        const reference = providers.filter((provider) => provider.id.startsWith('ref-') && provider.ok);
        log(`  ${reference.length} reference providers returned sources`);

        const checks = [];
        for (const provider of reference) {
            const verified = await mapLimited(provider.sources, 6, async (source) => {
                const verdict = await verifySource(source);
                return {
                    provider: provider.id,
                    title: mediaId(entry),
                    quality: source.quality,
                    type: source.type,
                    host: hostPath(source.url),
                    headers: Object.keys(source.headers ?? {}),
                    ...verdict,
                };
            });
            checks.push(...verified);
            const valid = verified.filter((check) => check.valid).length;
            log(`    ${provider.id.padEnd(18)} ${String(verified.length).padStart(2)} sources, ${valid} valid`);
        }
        titles.push({ title: mediaId(entry), checks });
    }

    const report = {
        generatedAt: new Date().toISOString(),
        checkedFrom: 'node reference verification (master -> child playlist -> first segment)',
        titles,
    };
    await fsp.mkdir(path.dirname(OUT), { recursive: true });
    await fsp.writeFile(OUT, `${JSON.stringify(report, null, 2)}\n`);

    log('');
    log('provider            title                 sources  valid  first valid');
    for (const title of titles) {
        const byProvider = new Map();
        for (const check of title.checks) {
            const entry = byProvider.get(check.provider) ?? { sources: 0, valid: 0, first: null, reasons: [] };
            entry.sources += 1;
            if (check.valid) {
                entry.valid += 1;
                if (!entry.first)
                    entry.first = `${check.quality} ${check.kind}${check.rangeIgnored ? ' (ignores Range)' : ''}`;
            } else if (entry.reasons.length < 3 && check.reason) {
                entry.reasons.push(check.reason);
            }
            byProvider.set(check.provider, entry);
        }
        for (const [provider, entry] of byProvider) {
            log(
                `${provider.padEnd(20)}${title.title.padEnd(22)}${String(entry.sources).padStart(4)}${String(entry.valid).padStart(7)}  ${
                    entry.first ?? `— (${entry.reasons.join('; ')})`
                }`,
            );
        }
    }
    log(`wrote ${path.relative(ROOT, OUT)}`);
}

main().catch((error) => {
    console.error('[verify] FAILED:', error?.stack ?? error);
    process.exit(1);
});
