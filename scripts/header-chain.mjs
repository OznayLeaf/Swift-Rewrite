/**
 * Header-chain proof (Phase 0 hardening, area 3).
 *
 *   node scripts/header-chain.mjs
 *
 * Serves a deliberately hostile HLS stream on the host loopback and requires two
 * non-simple headers on **every** request:
 *
 *   Referer: https://swift.example/
 *   X-Swift-Token: chain-test
 *
 * The chain is the one a real source uses: a 302 on the master, a master that
 * points at a relative child playlist, a child that names an AES-128 key and one
 * segment, and a 302 on the segment itself. Every request is logged with the
 * headers it arrived with, so "the player sends our headers" becomes a table of
 * lines instead of an assumption.
 *
 * The key/segment are real: the segment is the first TS segment of a public test
 * stream, encrypted with AES-128-CBC exactly as HLS specifies (PKCS#7, IV =
 * sequence number), so Media3 has to fetch the key with the same headers and
 * decrypt it before a frame can appear. A missing header is answered with 403 —
 * a silent success would prove nothing.
 *
 * Then run the app's "Header chain" dev screen (it plays
 * `http://10.0.2.2:8799/redirect.m3u8`) and read this process's log.
 */
import { createCipheriv, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import fsp from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'core', 'out', 'header-chain.json');
const PORT = Number(process.env.SWIFT_CHAIN_PORT ?? 8799);

const REQUIRED = {
    referer: 'https://swift.example/',
    'x-swift-token': 'chain-test',
};

const TEST_STREAM = 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8';
const KEY = Buffer.from('0123456789abcdef', 'utf8');

const log = (...args) => console.log('[header-chain]', ...args);

/**
 * The report is written after every request (debounced), not only at exit: a
 * background run whose terminal is gone must still leave its evidence behind.
 */
let flush = null;
let flushTimer = null;
function flushSoon() {
    if (!flush) return;
    clearTimeout(flushTimer);
    flushTimer = setTimeout(() => {
        void flush();
    }, 400);
}

/** One real TS segment from a CORS-friendly public stream, so AES-128 has a payload. */
async function fetchTestSegment() {
    const master = await (await fetch(TEST_STREAM)).text();
    const variant = master.split('\n').find((line) => line && !line.startsWith('#'));
    if (!variant) throw new Error('the test master has no variant');
    const variantUrl = new URL(variant, TEST_STREAM).href;
    const child = await (await fetch(variantUrl)).text();
    const lines = child.split('\n');
    let duration = 4;
    let segment = null;
    for (const line of lines) {
        if (line.startsWith('#EXTINF:')) duration = Number(line.slice(8).split(',')[0]) || duration;
        else if (line && !line.startsWith('#')) {
            segment = new URL(line.trim(), variantUrl).href;
            break;
        }
    }
    if (!segment) throw new Error('the test playlist has no segment');
    const body = Buffer.from(await (await fetch(segment)).arrayBuffer());
    // HLS AES-128: PKCS#7 padded CBC, IV = media sequence number (0 here).
    const cipher = createCipheriv('aes-128-cbc', KEY, Buffer.alloc(16, 0));
    const encrypted = Buffer.concat([cipher.update(body), cipher.final()]);
    log(`test segment ${segment.split('/').pop()} ${body.length} B -> ${encrypted.length} B encrypted`);
    return { duration, encrypted };
}

function headerTable(req) {
    return {
        referer: req.headers.referer ?? null,
        userAgent: req.headers['user-agent'] ?? null,
        token: req.headers['x-swift-token'] ?? null,
        range: req.headers.range ?? null,
        origin: req.headers.origin ?? null,
        accept: req.headers.accept ?? null,
    };
}

function missingHeaders(seen) {
    const missing = [];
    if (seen.referer !== REQUIRED.referer) missing.push('Referer');
    if (seen.token !== REQUIRED['x-swift-token']) missing.push('X-Swift-Token');
    return missing;
}

async function main() {
    const { duration, encrypted } = await fetchTestSegment();
    const requests = [];

    const master = `#EXTM3U
#EXT-X-VERSION:3
#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360,CODECS="avc1.42e01e,mp4a.40.2"
child/index.m3u8
`;

    // A separate, unencrypted variant would hide a key-fetch failure, so the only
    // rendition is the encrypted one: a first frame proves the key was fetched.
    const child = `#EXTM3U
#EXT-X-VERSION:3
#EXT-X-TARGETDURATION:${Math.ceil(duration)}
#EXT-X-MEDIA-SEQUENCE:0
#EXT-X-KEY:METHOD=AES-128,URI="key.bin",IV=0x${'0'.repeat(32)}
#EXTINF:${duration.toFixed(3)},
seg0.ts
#EXT-X-ENDLIST
`;

    const server = createServer((req, res) => {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        const seen = headerTable(req);
        const missing = missingHeaders(seen);
        const entry = {
            at: new Date().toISOString(),
            method: req.method ?? 'GET',
            path: url.pathname,
            ...seen,
            missing,
            status: 0,
        };
        requests.push(entry);
        res.on('finish', flushSoon);

        // Redirects first: both the master and the segment are served behind a 302,
        // which is where a player that drops headers on redirect loses them.
        const redirects = {
            '/redirect.m3u8': '/cdn/master.m3u8',
            '/cdn/child/seg0.ts': '/cdn/media/seg0.ts',
        };
        if (redirects[url.pathname]) {
            entry.status = 302;
            entry.redirectedTo = redirects[url.pathname];
            res.writeHead(302, { location: redirects[url.pathname] });
            res.end();
            return;
        }

        if (missing.length > 0) {
            entry.status = 403;
            res.writeHead(403, { 'content-type': 'text/plain' });
            res.end(`missing ${missing.join(', ')}`);
            return;
        }

        const body =
            url.pathname === '/cdn/master.m3u8'
                ? master
                : url.pathname === '/cdn/child/index.m3u8'
                  ? child
                  : url.pathname === '/cdn/child/key.bin'
                    ? KEY
                    : url.pathname === '/cdn/media/seg0.ts'
                      ? encrypted
                      : null;

        if (body === null) {
            entry.status = 404;
            res.writeHead(404, { 'content-type': 'text/plain' });
            res.end('not found');
            return;
        }

        entry.status = 200;
        const isPlaylist = typeof body === 'string';
        res.writeHead(200, {
            'content-type': isPlaylist ? 'application/vnd.apple.mpegurl' : 'video/mp2t',
            'content-length': Buffer.byteLength(body),
            // Deliberately no CORS header: this test is about the Android player.
        });
        res.end(body);
        log(
            `${entry.status} ${entry.method} ${entry.path} ua=${seen.userAgent?.slice(0, 24) ?? '—'} range=${seen.range ?? '—'}`,
        );
    });

    await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));
    log(`serving http://127.0.0.1:${PORT}/redirect.m3u8 (emulator: http://10.0.2.2:${PORT}/redirect.m3u8)`);
    log(`required headers: ${JSON.stringify(REQUIRED)}`);
    log("now run the app's Header chain screen; this log fills as the player fetches");

    const write = async () => {
        const byPath = requests.reduce((acc, entry) => {
            acc[entry.path] ??= [];
            acc[entry.path].push(entry);
            return acc;
        }, {});
        const phases = {
            master: byPath['/redirect.m3u8'] ?? [],
            masterRedirect: byPath['/cdn/master.m3u8'] ?? [],
            child: byPath['/cdn/child/index.m3u8'] ?? [],
            key: byPath['/cdn/child/key.bin'] ?? [],
            segment: byPath['/cdn/child/seg0.ts'] ?? [],
            segmentRedirect: byPath['/cdn/media/seg0.ts'] ?? [],
        };
        const summary = Object.fromEntries(
            Object.entries(phases).map(([phase, entries]) => [
                phase,
                entries.length === 0
                    ? 'not requested'
                    : entries.every((entry) => entry.missing.length === 0 && entry.status < 400)
                      ? `ok (${entries.length} request${entries.length === 1 ? '' : 's'}, headers present)`
                      : `failed (${entries.map((entry) => `HTTP ${entry.status} missing ${entry.missing.join('+') || 'none'}`).join(', ')})`,
            ]),
        );
        const report = {
            generatedAt: new Date().toISOString(),
            port: PORT,
            requiredHeaders: REQUIRED,
            chain: [
                '302 master',
                'master playlist',
                'child playlist',
                'AES-128 key',
                '302 segment',
                'encrypted segment',
            ],
            summary,
            requests,
        };
        await fsp.mkdir(path.dirname(OUT), { recursive: true });
        await fsp.writeFile(OUT, `${JSON.stringify(report, null, 2)}\n`);
        log(`wrote ${path.relative(ROOT, OUT)}`);
        log('');
        for (const [phase, state] of Object.entries(summary)) log(`  ${phase.padEnd(16)} ${state}`);
    };
    flush = write;

    // Ctrl-C writes the report, so a stopped run still leaves evidence.
    process.on('SIGINT', async () => {
        await write();
        server.close();
        process.exit(0);
    });
    // A hard cap, so an unattended run cannot hang forever.
    const budgetMs = Number(process.env.SWIFT_CHAIN_MS ?? 180000);
    setTimeout(async () => {
        await write();
        server.close();
        process.exit(0);
    }, budgetMs).unref();

    // `--wait` keeps it alive for the device run; otherwise one pass and exit.
    if (!process.argv.includes('--wait')) {
        log('run with --wait to keep the server up for the emulator');
    }
}

main().catch((error) => {
    console.error('[header-chain] FAILED:', error?.message ?? error);
    process.exit(1);
});

void randomBytes;
