/**
 * Browser playback, measured in Chromium, Firefox and WebKit (areas 1, 2, 4, 7).
 *
 *   node scripts/playback-web.mjs            all browsers that are available
 *   node scripts/playback-web.mjs chromium   one browser
 *
 * What it measures, with the app's own player code:
 *
 *   1. controls first — a public HLS stream and a public MP4 through the same
 *      pipeline, so "nothing plays" cannot be blamed on the harness;
 *   2. a CORS lab on a different loopback origin that sends **no**
 *      `Access-Control-Allow-Origin`: what `fetch` can read, what a `<video>`
 *      element can play anyway, and whether HLS needs CORS (it does);
 *   3. every reference adapter, resolved inside the page and then played, with
 *      the failing request that stopped it when it fails.
 *
 * Playwright lives in the system temp directory (D15) and is never a dependency
 * of the app. hls.js is served from `node_modules` as its ESM build and reached
 * through an import map, so the page really does a dynamic `import('hls.js')`.
 */
import { createServer } from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(ROOT, 'core', 'out');
const BUILD_DIR = path.join(ROOT, 'core', '.build');
const BUNDLE = path.join(OUT_DIR, 'swift-core.js');
const HLS_ESM = path.join(ROOT, 'node_modules', 'hls.js', 'dist', 'hls.mjs');

/** Where each adapter's *discovery* request goes, from its own source constants. */
const ADAPTER_API_HOSTS = {
    'ref-4khdhub': ['raw.githubusercontent.com', '4khdhub'],
    'ref-castletv': ['api.hlowb.com'],
    'ref-dahmermovies': ['111477.xyz'],
    'ref-onetouchtv': ['devcorp.me'],
    'ref-primesrc': ['primesrc.me'],
    'ref-streamflix': ['streamflix.app', 'firebasedatabase.app'],
    'ref-twoembed': ['vidsrc.buzz'],
    'ref-videm': ['videm.cc', 'videm.buzz'],
    'ref-vidlink': ['vidlink.pro'],
    'ref-vidrock': ['vidrock.net', 'sub.vdrk.site'],
    'ref-vixsrc': ['vixsrc.to'],
};
const OUT = path.join(OUT_DIR, 'browser-playback.json');
const GATE_OUT = path.join(ROOT, 'src', 'player', 'web-adapters.generated.ts');

const PLAYWRIGHT_DIR = process.env.SWIFT_PLAYWRIGHT ?? path.join(os.homedir(), 'AppData', 'Local', 'Temp', 'pw');

const MEDIA = [
    { type: 'movie', tmdbId: '550', releaseYear: '1999', imdbId: 'tt0137523', title: 'Fight Club' },
    { type: 'movie', tmdbId: '27205', releaseYear: '2010', imdbId: 'tt1375666', title: 'Inception' },
    { type: 'tv', tmdbId: '1399', s: 1, e: 1, releaseYear: '2011', imdbId: 'tt0944947', title: 'Game of Thrones' },
];

const CONTROL_HLS = 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8';
const CONTROL_MP4 = 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4';

const log = (...args) => console.log('[playback-web]', ...args);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const mediaId = (media) =>
    media.type === 'movie' ? `movie:${media.tmdbId}` : `tv:${media.tmdbId}:s${media.s}e${media.e}`;

/** The app's player, bundled the way Metro would resolve it. */
async function buildHarness() {
    await fsp.mkdir(BUILD_DIR, { recursive: true });
    const outfile = path.join(BUILD_DIR, 'web-harness.js');
    await esbuild.build({
        entryPoints: [path.join(ROOT, 'scripts', 'harness', 'web-entry.ts')],
        outfile,
        bundle: true,
        format: 'esm',
        target: ['es2020'],
        platform: 'browser',
        // Metro picks `.web.ts` for `./hls-loader`; esbuild needs to be told.
        plugins: [
            {
                name: 'metro-web-variant',
                setup(build) {
                    build.onResolve({ filter: /^\.\/hls-loader$/ }, () => ({
                        path: path.join(ROOT, 'src', 'player', 'hls-loader.web.ts'),
                    }));
                },
            },
        ],
        external: ['/swift-core.js', 'hls.js'],
        logLevel: 'warning',
    });
    return outfile;
}

/**
 * The CORS lab: a second origin (different port) that serves the same media with
 * no `Access-Control-Allow-Origin`. It is a measurement fixture only —
 * nothing in `src/` knows it exists.
 */
function labOriginServer() {
    const rewrite = (text, base) =>
        text
            .split('\n')
            .map((line) => {
                const trimmed = line.trim();
                if (!trimmed) return line;
                if (trimmed.startsWith('#')) {
                    return line.replace(
                        /URI="([^"]+)"/g,
                        (_whole, uri) => `URI="/lab/hls?u=${encodeURIComponent(new URL(uri, base).href)}"`,
                    );
                }
                return `/lab/hls?u=${encodeURIComponent(new URL(trimmed, base).href)}`;
            })
            .join('\n');

    return async (req, res) => {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        try {
            if (url.pathname === '/lab/hls') {
                const upstream = url.searchParams.get('u');
                if (!upstream) throw new Error('missing u');
                const response = await fetch(upstream, {
                    headers: { 'User-Agent': 'swift-cors-lab/1.0' },
                });
                const buffer = Buffer.from(await response.arrayBuffer());
                const type = response.headers.get('content-type') ?? '';
                const isPlaylist = buffer.subarray(0, 7).toString('latin1') === '#EXTM3U';
                if (isPlaylist) {
                    const rewritten = rewrite(buffer.toString('utf8'), upstream);
                    res.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' }); // no ACAO
                    res.end(rewritten);
                    return;
                }
                res.writeHead(response.status, { 'content-type': type || 'video/mp2t' }); // no ACAO
                res.end(buffer);
                return;
            }
            if (url.pathname === '/lab/mp4') {
                // Always the whole file with a 200: a 206 without `Content-Range`
                // (which this fixture does not forward) is rejected by `<video>` with
                // MEDIA_ERR_SRC_NOT_SUPPORTED, which hid the point of the lab.
                const response = await fetch(CONTROL_MP4);
                const buffer = Buffer.from(await response.arrayBuffer());
                res.writeHead(200, {
                    'content-type': 'video/mp4',
                    'content-length': buffer.length,
                }); // no ACAO
                res.end(buffer);
                return;
            }
        } catch (error) {
            res.writeHead(502, { 'content-type': 'text/plain' });
            res.end(String(error?.message ?? error));
            return;
        }
        res.writeHead(404);
        res.end('not found');
    };
}

function page(importMap) {
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Swift browser playback</title>
<script type="importmap">${JSON.stringify(importMap)}</script>
</head>
<body><pre id="out">running…</pre>
<script type="module">
  import '/harness.js';
  window.addEventListener('error', (event) => {
    const out = document.getElementById('out');
    if (out) out.textContent = 'page error: ' + (event.message || event.error);
  });
</script>
</body></html>`;
}

function servePage(harnessFile, pageHtml) {
    return createServer((req, res) => {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        if (url.pathname === '/') {
            res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
            res.end(pageHtml);
            return;
        }
        if (url.pathname === '/harness.js') {
            res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
            res.end(fs.readFileSync(harnessFile));
            return;
        }
        if (url.pathname === '/hls.mjs') {
            res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
            res.end(fs.readFileSync(HLS_ESM));
            return;
        }
        if (url.pathname === '/swift-core.js') {
            res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
            res.end(fs.readFileSync(BUNDLE));
            return;
        }
        res.writeHead(404);
        res.end('not found');
    });
}

/**
 * Host-side: what did the failed URL actually answer, and did it allow CORS?
 *
 * `redirect: 'manual'` on purpose: a browser's CORS failure is decided by the
 * response it receives, and a 302 to a host without `Access-Control-Allow-Origin`
 * is invisible if the probe follows it (which is exactly what `raw.githubusercontent.com`
 * does for 4KHDHub's domains.json).
 */
async function inspectFailedRequest(url) {
    try {
        const response = await fetch(url, {
            headers: { 'User-Agent': 'swift-cors-probe/1.0' },
            redirect: 'manual',
        });
        await response.body?.cancel?.();
        return {
            status: response.status,
            accessControlAllowOrigin: response.headers.get('access-control-allow-origin'),
            contentType: response.headers.get('content-type'),
            location: response.headers.get('location'),
            reachableWithoutCors: true,
        };
    } catch (error) {
        return {
            status: 0,
            accessControlAllowOrigin: null,
            contentType: null,
            location: null,
            reachableWithoutCors: false,
            error: String(error?.message ?? error).slice(0, 120),
        };
    }
}

async function seedFromHost() {
    const core = await import(pathToFileURL(BUNDLE).href);
    const seed = [];
    for (const media of MEDIA) {
        const providers = await core.resolveSources(media, { timeoutMs: 9000 });
        for (const provider of providers.filter((entry) => entry.ok && entry.id.startsWith('ref-'))) {
            for (const source of provider.sources.slice(0, 1)) {
                seed.push({
                    label: `${provider.id} ${source.quality}`,
                    url: source.url,
                    type: source.type,
                    media: mediaId(media),
                });
            }
        }
    }
    return seed;
}

async function loadPlaywright() {
    const entry = path.join(PLAYWRIGHT_DIR, 'node_modules', 'playwright', 'index.mjs');
    if (!fs.existsSync(entry)) return null;
    return import(pathToFileURL(entry).href);
}

async function runBrowser(pw, name) {
    const launch = () => {
        if (name === 'chromium') {
            // The packaged Chrome, so the measurement is the browser a user has.
            return pw.chromium.launch({ channel: process.env.SWIFT_CHROME_CHANNEL ?? 'chrome' });
        }
        return pw[name].launch();
    };

    let browser;
    try {
        browser = await launch();
    } catch (error) {
        return { name, available: false, reason: String(error?.message ?? error).slice(0, 300) };
    }

    const context = await browser.newContext({ viewport: { width: 900, height: 600 } });
    const failed = [];
    const responses = [];
    context.on('requestfailed', (request) => {
        failed.push({ url: request.url(), error: request.failure()?.errorText ?? 'failed' });
    });
    context.on('response', (response) => {
        if (response.status() >= 400) responses.push({ url: response.url(), status: response.status() });
    });

    // Two origins on purpose: the page, and a second port that refuses CORS.
    const harnessFile = await buildHarness();
    const html = page({ imports: { 'hls.js': '/hls.mjs' } });
    const app = servePage(harnessFile, html);
    await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
    const pageOrigin = `http://127.0.0.1:${app.address().port}`;

    const labHandler = labOriginServer();
    const lab = createServer((req, res) => void labHandler(req, res));
    await new Promise((resolve) => lab.listen(0, '127.0.0.1', resolve));
    const labBase = `http://127.0.0.1:${lab.address().port}`;
    const config = {
        media: MEDIA,
        seed: await seedFromHost(),
        control: { hls: CONTROL_HLS, mp4: CONTROL_MP4 },
        lab: {
            hls: `${labBase}/lab/hls?u=${encodeURIComponent(CONTROL_HLS)}`,
            mp4: `${labBase}/lab/mp4`,
        },
    };

    const pageErrors = [];
    const tab = await context.newPage();
    tab.on('pageerror', (error) => pageErrors.push(String(error.message).slice(0, 200)));
    let payload = null;
    try {
        await tab.goto(`${pageOrigin}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await tab.waitForFunction('typeof window.__run === "function"', { timeout: 30000 });
        log(`  ${name}: running (this takes a few minutes)`);
        payload = await tab.evaluate((runConfig) => window.__run(runConfig), config);
    } catch (error) {
        payload = { error: String(error?.message ?? error).slice(0, 400) };
    } finally {
        await context.close();
        await browser.close();
        await new Promise((resolve) => app.close(resolve));
        await new Promise((resolve) => lab.close(resolve));
    }

    // Classify every adapter by *where* it failed, and probe the failed URL from
    // Node (no CORS) to separate "the origin refused the browser" from "the
    // origin is actually down".
    const classification = {};
    for (const adapter of payload?.adapters ?? []) {
        const existing = classification[adapter.id] ?? { media: [], played: 0, resolved: 0 };
        existing.media.push(adapter.media);
        existing.resolved += adapter.resolved;
        if (adapter.played) existing.played += 1;
        classification[adapter.id] = existing;
    }
    for (const [id, entry] of Object.entries(classification)) {
        if (entry.resolved === 0) {
            // Attribute the failure by host, not by "the first failure anywhere":
            // several CinePro providers fail at the same time for their own reasons.
            const hosts = ADAPTER_API_HOSTS[id] ?? [];
            const related = failed.filter((failure) => hosts.some((host) => failure.url.includes(host)));
            entry.phase = 'discovery';
            entry.failure = related[0] ?? null;
            entry.failedRequests = related.map((failure) => failure.url.split('?')[0]);
            // Probe the first failure that answers without an ACAO; otherwise the first.
            let probe = null;
            for (const failure of related.slice(0, 4)) {
                const candidate = await inspectFailedRequest(failure.url);
                probe ??= candidate;
                if (!candidate.accessControlAllowOrigin) {
                    probe = candidate;
                    break;
                }
            }
            if (probe) entry.probe = probe;
        } else if (entry.played === 0) {
            entry.phase = 'playback';
            const attempt = (payload.adapters ?? [])
                .filter((adapter) => adapter.id === id)
                .flatMap((adapter) => adapter.attempts ?? [])
                .find((item) => !item.ok);
            entry.failure = attempt ? { error: attempt.reason } : null;
        } else {
            entry.phase = 'ok';
        }
    }

    return {
        name,
        available: true,
        version: browser.version?.() ?? null,
        payload,
        pageErrors,
        failedRequests: failed.slice(0, 60),
        errorResponses: responses.slice(0, 60),
        classification,
    };
}

function writeGate(report) {
    const ids = new Set();
    for (const browser of report.browsers.filter((entry) => entry.available)) {
        for (const [id, entry] of Object.entries(browser.classification ?? {})) {
            if (entry.phase === 'ok' && entry.resolved > 0) ids.add(id);
        }
    }
    const list = [...ids].sort();
    const body = `/**
 * Generated by scripts/playback-web.mjs — do not edit.
 *
 * The adapters that resolved *and* played a first frame in a browser with no help
 * from the host (unseeded). Anything else is not offered by the web build: the
 * per-source gate in \`src/engine/validator.ts\` handles format, and this list
 * handles the adapters whose discovery request a browser cannot make at all.
 *
 * Measured ${report.generatedAt} in: ${report.browsers
     .filter((entry) => entry.available)
     .map((entry) => entry.name)
     .join(', ')}.
 */
export const WEB_PLAYABLE_ADAPTERS: readonly string[] = [${list.map((id) => `'${id}'`).join(', ')}];

export function isAdapterWebPlayable(adapterId: string): boolean {
    return WEB_PLAYABLE_ADAPTERS.includes(adapterId);
}
`;
    fs.writeFileSync(GATE_OUT, body);
    return list;
}

async function main() {
    const only = process.argv[2];
    const pw = await loadPlaywright();
    if (!pw) {
        throw new Error(
            `Playwright is not installed at ${PLAYWRIGHT_DIR}. Run: cd "$PLAYWRIGHT_DIR" && npm i playwright && npx playwright install chromium firefox webkit`,
        );
    }

    const seed = await seedFromHost();
    log(`${seed.length} host-resolved source(s) will be seeded (for the seeded column)`);

    const names = only ? [only] : ['chromium', 'firefox', 'webkit'];
    const browsers = [];
    for (const name of names) {
        log(`${name}: launching`);
        const result = await runBrowser(pw, name);
        if (!result.available) {
            log(`${name}: unavailable — ${result.reason}`);
        } else {
            log(`${name}: done`);
        }
        browsers.push(result);
    }

    const report = {
        generatedAt: new Date().toISOString(),
        note: "Playwright stands in for the user's browser: the same engine, a fresh profile, autoplay allowed.",
        controls: { hls: CONTROL_HLS, mp4: CONTROL_MP4 },
        hlsJs: (() => {
            try {
                return JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules', 'hls.js', 'package.json'), 'utf8'))
                    .version;
            } catch {
                return null;
            }
        })(),
        browsers,
    };
    await fsp.mkdir(OUT_DIR, { recursive: true });
    await fsp.writeFile(OUT, `${JSON.stringify(report, null, 2)}\n`);
    const gate = writeGate(report);

    log('');
    for (const browser of browsers) {
        if (!browser.available) {
            log(`${browser.name.padEnd(9)} UNAVAILABLE ${browser.reason}`);
            continue;
        }
        const payload = browser.payload ?? {};
        const controls = payload.controls ?? {};
        log(
            `${browser.name.padEnd(9)} controls: mp4=${controls.mp4?.played ? `played ${controls.mp4.ms}ms` : 'FAILED'} ` +
                `hls=${controls.hls?.played ? `played ${controls.hls.ms}ms` : 'FAILED'} ` +
                `mp4(app)=${controls.mp4App?.played ? `played ${controls.mp4App.ms}ms` : 'FAILED'} ` +
                `nativeHls=${controls.nativeHls?.played ? 'yes' : 'no'} ` +
                `caps=${JSON.stringify(payload.caps ?? {})}`,
        );
        log(
            `${' '.repeat(10)}lab(no CORS): fetchBlocked=${payload.lab?.fetchBlocked} videoMp4=${payload.lab?.videoMp4WithoutCors} hls=${payload.lab?.hlsWithoutCors}`,
        );
        for (const [id, entry] of Object.entries(browser.classification ?? {})) {
            const probe = entry.probe
                ? ` [probe ${entry.probe.status}, ACAO=${entry.probe.accessControlAllowOrigin ?? 'none'}]`
                : '';
            log(
                `${' '.repeat(10)}${id.padEnd(18)} ${entry.phase.padEnd(9)} played ${entry.played}/${entry.media.length}${probe}`,
            );
        }
        if (browser.pageErrors.length > 0) log(`${' '.repeat(10)}page errors: ${browser.pageErrors.join(' | ')}`);
    }
    log('');
    log(`web allowlist (played unseeded): ${gate.length === 0 ? 'none' : gate.join(', ')}`);
    log(`wrote ${path.relative(ROOT, OUT)} and ${path.relative(ROOT, GATE_OUT)}`);
}

main().then(
    () => process.exit(0),
    (error) => {
        console.error('[playback-web] FAILED:', error?.message ?? error);
        process.exit(1);
    },
);
