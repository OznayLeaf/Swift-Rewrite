/**
 * Provider capability matrix (architecture.md 16.6).
 *
 *   node scripts/provider-matrix.mjs node       baseline: Node, no restrictions
 *   node scripts/provider-matrix.mjs web        headless Chromium from a loopback origin
 *   node scripts/provider-matrix.mjs allowlist  merge whatever matrices exist
 *
 * Android results are produced in-app (Settings -> Engine Lab in later phases;
 * the Phase 0 spike screen now) and saved to core/out/matrix.android.json.
 *
 * No browser automation dependency: Chromium is driven over the DevTools
 * protocol through Node's built-in WebSocket.
 */
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(ROOT, 'core', 'out');
const CORE_DIR = path.join(ROOT, 'core');
const BUNDLE = path.join(OUT_DIR, 'swift-core.js');
const CINEPRO_COMMIT = '98ba005f75d2675877774f5a676b3bc1c4150c27';

// TMDb v3 key: the same account as the app's v4 token (architecture.md 10.1).
const TMDB_V3_KEY = '0db6febf537adac2d590e0757fcdfb89';

const TIMEOUT_MS = { node: 8000, web: 6000 };

const MEDIA = [
    { type: 'movie', tmdbId: '550', releaseYear: '1999', imdbId: 'tt0137523', title: 'Fight Club' },
    { type: 'movie', tmdbId: '27205', releaseYear: '2010', imdbId: 'tt1375666', title: 'Inception' },
    { type: 'tv', tmdbId: '1399', s: 1, e: 1, releaseYear: '2011', imdbId: 'tt0944947', title: 'Game of Thrones' },
];

const mediaId = (media) =>
    media.type === 'movie' ? `movie:${media.tmdbId}` : `tv:${media.tmdbId}:s${media.s}e${media.e}`;

const log = (...args) => console.log('[matrix]', ...args);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function loadCore() {
    return import(pathToFileURL(BUNDLE).href);
}

async function runNode() {
    const core = await loadCore();
    log(`bundle exports ${core.providerClasses.length} providers`);
    const titles = [];
    for (const media of MEDIA) {
        log(`probing ${mediaId(media)} …`);
        const probes = await core.probeProviders(media, { timeoutMs: TIMEOUT_MS.node });
        titles.push({ id: mediaId(media), media, probes });
        for (const probe of probes) {
            const state = probe.ok
                ? `ok ${probe.ms}ms src=${probe.sources}`
                : `${probe.errorClass} ${probe.ms}ms ${probe.error ?? ''}`;
            log(`  ${probe.id.padEnd(20)} ${state}`);
        }
    }
    return {
        generatedAt: new Date().toISOString(),
        platform: 'node',
        runtime: `node ${process.version}`,
        cinepro: CINEPRO_COMMIT,
        timeoutMs: TIMEOUT_MS.node,
        titles,
    };
}

/** Minimal CDP client over Node's global WebSocket. */
class Cdp {
    constructor(ws) {
        this.ws = ws;
        this.nextId = 1;
        this.pending = new Map();
        ws.addEventListener('message', (event) => {
            const message = JSON.parse(event.data);
            const entry = this.pending.get(message.id);
            if (!entry) return;
            this.pending.delete(message.id);
            if (message.error) entry.reject(new Error(message.error.message));
            else entry.resolve(message.result);
        });
    }

    static async open(url) {
        const ws = new WebSocket(url);
        await new Promise((resolve, reject) => {
            ws.addEventListener('open', () => resolve(), { once: true });
            ws.addEventListener('error', () => reject(new Error(`cannot connect to ${url}`)), { once: true });
        });
        return new Cdp(ws);
    }

    send(method, params = {}, sessionId) {
        const id = this.nextId++;
        const payload = { id, method, params };
        if (sessionId) payload.sessionId = sessionId;
        this.ws.send(JSON.stringify(payload));
        return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
    }

    close() {
        this.ws.close();
    }
}

function findChromium() {
    const candidates = [
        process.env.SWIFT_CHROME,
        'C:/Program Files/Google/Chrome/Application/chrome.exe',
        'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
        'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
        'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    ].filter(Boolean);
    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) return candidate;
    }
    throw new Error('No Chromium found. Set SWIFT_CHROME to a Chrome or Edge executable.');
}

function matrixPage() {
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Swift provider matrix</title></head>
<body><pre id="out">running…</pre>
<script type="module">
import { probeProviders, recordedHeaderNames } from '/swift-core.js';

const MEDIA = ${JSON.stringify(MEDIA)};
const TMDB_KEY = ${JSON.stringify(TMDB_V3_KEY)};
const TIMEOUT_MS = ${TIMEOUT_MS.web};
const mediaId = (m) => (m.type === 'movie' ? 'movie:' + m.tmdbId : 'tv:' + m.tmdbId + ':s' + m.s + 'e' + m.e);

async function checkTmdm() {
  try {
    const response = await fetch('https://api.themoviedb.org/3/movie/550?api_key=' + TMDB_KEY, { credentials: 'omit' });
    return { ok: response.ok, status: response.status };
  } catch (error) {
    return { ok: false, status: 0, error: String(error && error.message || error) };
  }
}

async function checkImdb() {
  try {
    const response = await fetch('https://api.graphql.imdb.com/', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'omit',
      body: JSON.stringify({ query: '{ title(id: "tt0137523") { id titleText { text } } }' }),
    });
    const body = await response.text();
    return { ok: response.ok, status: response.status, sample: body.slice(0, 80) };
  } catch (error) {
    return { ok: false, status: 0, error: String(error && error.message || error) };
  }
}

/** Did the browser actually send the headers a provider asks for? */
async function checkHeaderEcho() {
  try {
    const response = await fetch('https://httpbin.org/headers', {
      credentials: 'omit',
      headers: { 'User-Agent': 'swift-spike/1.0', Referer: 'https://swift.example/' },
    });
    const body = await response.json();
    const seen = body && body.headers ? body.headers : {};
    const userAgent = seen['User-Agent'] || seen['User-agent'] || null;
    const referer = seen['Referer'] || seen['Referrer'] || null;
    return {
      ok: true,
      status: response.status,
      sent: { 'User-Agent': 'swift-spike/1.0', Referer: 'https://swift.example/' },
      received: { userAgent, referer },
      customHeadersHonoured: userAgent === 'swift-spike/1.0' && referer === 'https://swift.example/',
    };
  } catch (error) {
    return { ok: false, error: String(error && error.message || error) };
  }
}

window.__runMatrix = async () => {
  const control = { tmdm: await checkTmdm(), imdb: await checkImdb(), headerEcho: await checkHeaderEcho() };
  const titles = [];
  for (const media of MEDIA) {
    document.getElementById('out').textContent = 'probing ' + mediaId(media);
    const probes = await probeProviders(media, { timeoutMs: TIMEOUT_MS });
    titles.push({
      id: mediaId(media),
      media,
      probes: probes.map((probe) => {
        // A TypeError (thrown or swallowed into a diagnostic) while the network is
        // up and TMDb answers is a CORS/header block, not a dead provider.
        const text = [probe.error || '', ...(probe.diagnostics || [])].join(' ');
        const lookedNetworked = probe.errorClass === 'network' || /Failed to fetch|NetworkError|Load failed|CORS/i.test(text);
        let errorClass = probe.errorClass;
        if (lookedNetworked && !navigator.onLine) errorClass = 'offline';
        else if (lookedNetworked && control.tmdm.ok) errorClass = 'cors';
        return { ...probe, errorClass };
      }),
    });
  }
  const result = {
    generatedAt: new Date().toISOString(),
    platform: 'web',
    runtime: navigator.userAgent,
    origin: location.origin,
    cinepro: ${JSON.stringify(CINEPRO_COMMIT)},
    timeoutMs: TIMEOUT_MS,
    control,
    headerNames: recordedHeaderNames(),
    titles,
  };
  document.getElementById('out').textContent = JSON.stringify(result, null, 2);
  return result;
};
</script></body></html>`;
}

async function runWeb() {
    const html = matrixPage();
    const server = createServer((req, res) => {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        if (url.pathname === '/') {
            res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
            res.end(html);
            return;
        }
        const file = path.join(OUT_DIR, url.pathname.replace(/^\//, ''));
        if (!file.startsWith(OUT_DIR) || !fs.existsSync(file)) {
            res.writeHead(404);
            res.end('not found');
            return;
        }
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
        res.end(fs.readFileSync(file));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    log(`serving ${origin}`);

    const exe = findChromium();
    const port = 9400 + Math.floor(Math.random() * 400);
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'swift-chrome-'));
    const child = spawn(
        exe,
        [
            '--headless=new',
            `--remote-debugging-port=${port}`,
            `--user-data-dir=${userDataDir}`,
            '--no-first-run',
            '--no-default-browser-check',
            '--disable-gpu',
            '--disable-dev-shm-usage',
            'about:blank',
        ],
        { stdio: 'ignore' },
    );

    try {
        let wsUrl = null;
        for (let attempt = 0; attempt < 60 && !wsUrl; attempt++) {
            try {
                const response = await fetch(`http://127.0.0.1:${port}/json/version`);
                wsUrl = (await response.json()).webSocketDebuggerUrl ?? null;
            } catch {
                await sleep(500);
            }
        }
        if (!wsUrl) throw new Error('Chromium did not expose a DevTools endpoint');

        const browser = await Cdp.open(wsUrl);
        try {
            const { targetId } = await browser.send('Target.createTarget', { url: `${origin}/` });
            const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });

            let ready = false;
            for (let attempt = 0; attempt < 60 && !ready; attempt++) {
                try {
                    const probe = await browser.send(
                        'Runtime.evaluate',
                        { expression: 'typeof window.__runMatrix', returnByValue: true },
                        sessionId,
                    );
                    ready = probe.result?.value === 'function';
                } catch {
                    // execution context not created yet
                }
                if (!ready) await sleep(500);
            }
            if (!ready) throw new Error('the matrix page did not load');

            log('running the matrix in headless Chromium (about a minute)');
            const evaluated = await Promise.race([
                browser.send(
                    'Runtime.evaluate',
                    { expression: 'window.__runMatrix()', awaitPromise: true, returnByValue: true },
                    sessionId,
                ),
                sleep(240000).then(() => {
                    throw new Error('the browser matrix timed out after 240 s');
                }),
            ]);
            if (evaluated.exceptionDetails) {
                throw new Error(`page threw: ${evaluated.exceptionDetails.text}`);
            }
            return evaluated.result.value;
        } finally {
            browser.close();
        }
    } finally {
        child.kill();
        server.close();
        await fsp.rm(userDataDir, { recursive: true, force: true }).catch(() => {});
    }
}

function readJson(file) {
    const full = path.join(OUT_DIR, file);
    if (!fs.existsSync(full)) return null;
    return JSON.parse(fs.readFileSync(full, 'utf8'));
}

/** A provider counts as working when it returned sources for at least one title. */
function aggregate(matrix) {
    const status = new Map();
    for (const title of matrix.titles) {
        for (const probe of title.probes) {
            const previous = status.get(probe.id) ?? { ok: false, titles: 0, sources: 0, errorClasses: new Set() };
            if (probe.ok) {
                previous.ok = true;
                previous.titles += 1;
                previous.sources += probe.sources;
            } else if (probe.errorClass) {
                previous.errorClasses.add(probe.errorClass);
            }
            status.set(probe.id, previous);
        }
    }
    return status;
}

async function runAllowlist() {
    const node = readJson('matrix.node.json');
    const web = readJson('matrix.web.json');
    const android = readJson('matrix.android.json');
    if (!node)
        throw new Error('core/out/matrix.node.json is missing — run "node scripts/provider-matrix.mjs node" first');

    const nodeStatus = aggregate(node);
    const webStatus = web ? aggregate(web) : null;
    const androidStatus = android ? aggregate(android) : null;

    const ids = [...nodeStatus.keys()].sort();
    const status = {};
    const androidList = [];
    const webList = [];

    for (const id of ids) {
        const androidOk = androidStatus ? Boolean(androidStatus.get(id)?.ok) : false;
        const webOk = webStatus ? Boolean(webStatus.get(id)?.ok) : false;
        const nodeOk = Boolean(nodeStatus.get(id)?.ok);
        // Without a device measurement Android is "untested", never assumed.
        const androidState = androidStatus ? (androidOk ? 'ok' : 'blocked') : nodeOk ? 'untested' : 'blocked';
        status[id] = {
            android: androidState,
            web: webStatus ? (webOk ? 'ok' : 'blocked') : 'untested',
            node: nodeOk ? 'ok' : 'blocked',
            webErrors: webStatus ? [...(webStatus.get(id)?.errorClasses ?? [])] : [],
        };
        if (androidOk || (androidState === 'untested' && nodeOk)) androidList.push(id);
        if (webOk) webList.push(id);
    }

    const allowlist = {
        generatedAt: new Date().toISOString(),
        cinepro: CINEPRO_COMMIT,
        measuredFrom: [
            'matrix.node.json',
            webStatus ? 'matrix.web.json' : null,
            androidStatus ? 'matrix.android.json' : null,
        ].filter(Boolean),
        android: androidList,
        web: webList,
        status,
    };
    await fsp.writeFile(path.join(CORE_DIR, 'providers.allowlist.json'), `${JSON.stringify(allowlist, null, 2)}\n`);

    const manifestPath = path.join(OUT_DIR, 'providers.manifest.json');
    if (fs.existsSync(manifestPath)) {
        const manifest = JSON.parse(await fsp.readFile(manifestPath, 'utf8'));
        for (const provider of manifest.providers) {
            const measured = status[provider.id];
            if (measured) provider.status = { android: measured.android, web: measured.web };
        }
        await fsp.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    }

    log(
        `android allowlist: ${androidList.length}/${ids.length}${androidStatus ? '' : ' (untested: no device matrix yet)'}`,
    );
    log(`web allowlist: ${webList.length}/${ids.length}`);
    log('wrote core/providers.allowlist.json');
}

const command = process.argv[2] ?? 'all';

if (command === 'node' || command === 'all') {
    const result = await runNode();
    await fsp.writeFile(path.join(OUT_DIR, 'matrix.node.json'), `${JSON.stringify(result, null, 2)}\n`);
    log('wrote core/out/matrix.node.json');
}

if (command === 'web' || command === 'all') {
    const result = await runWeb();
    await fsp.writeFile(path.join(OUT_DIR, 'matrix.web.json'), `${JSON.stringify(result, null, 2)}\n`);
    log('wrote core/out/matrix.web.json');
}

if (command === 'allowlist' || command === 'all') {
    await runAllowlist();
}

// Chromium's DevTools socket and undici keep-alive handles would otherwise keep
// the process alive after the work is done.
process.exit(0);
