/**
 * Browser playback test (NOTES 4.8): can the web target actually play what the
 * adapters return?
 *
 *   node scripts/playback-web.mjs
 *
 * Two questions, answered separately because they fail for different reasons:
 *
 *   1. can the page obtain a source at all?  `resolveSources` in the browser is a
 *      `fetch`, so this is where CORS decides;
 *   2. can the browser play a URL it already has?  That is player + codec + the
 *      headers a `<video>` element cannot send.
 *
 * A known-good HLS stream and a known-good MP4 are played first as controls. A
 * "nothing plays" result without them would prove nothing: it could just as well
 * mean the harness or this machine is broken.
 *
 * hls.js is fetched once from the CDN and served to the page from this process, so
 * the test has no third-party dependency at run time and the version is recorded.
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
const BUNDLE = path.join(OUT_DIR, 'swift-core.js');
const HLS_CDN = 'https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js';

const MEDIA = [
    {
        type: 'movie',
        tmdbId: '550',
        releaseYear: '1999',
        imdbId: 'tt0137523',
        title: 'Fight Club',
    },
    {
        type: 'movie',
        tmdbId: '27205',
        releaseYear: '2010',
        imdbId: 'tt1375666',
        title: 'Inception',
    },
    {
        type: 'tv',
        tmdbId: '1399',
        s: 1,
        e: 1,
        releaseYear: '2011',
        imdbId: 'tt0944947',
        title: 'Game of Thrones',
    },
];

/** Public streams that answer with CORS: if these fail, the harness is at fault. */
const CONTROLS = [
    {
        label: 'control: HLS (mux test stream)',
        url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
        type: 'hls',
    },
    {
        label: 'control: MP4 (MDN flower)',
        url: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4',
        type: 'mp4',
    },
];

const log = (...args) => console.log('[playback-web]', ...args);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

/** Minimal CDP client over Node's global WebSocket (same approach as the matrix). */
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

function playbackPage() {
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Swift browser playback</title></head>
<body><pre id="out">running…</pre>
<script src="/hls.min.js"></script>
<script type="module">
import { resolveSources } from '/swift-core.js';

const MEDIA = ${JSON.stringify(MEDIA)};
const mediaId = (m) => (m.type === 'movie' ? 'movie:' + m.tmdbId : 'tv:' + m.tmdbId + ':s' + m.s + 'e' + m.e);

const native = (() => {
  const probe = document.createElement('video');
  return {
    hls: probe.canPlayType('application/vnd.apple.mpegurl') || '',
    mp4: probe.canPlayType('video/mp4; codecs="avc1.42E01E"') || '',
    mkv: probe.canPlayType('video/x-matroska') || '',
    webm: probe.canPlayType('video/webm; codecs="vp9"') || '',
  };
})();

/**
 * One playback attempt. Resolves on the first decoded frame (loadeddata), on an
 * error, or on the timeout; never rejects, so one bad source cannot stop the run.
 */
function playProbe(label, url, type, timeoutMs = 12000) {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.style.cssText = 'position:fixed;left:-400px;top:0;width:160px;height:90px';
    document.body.appendChild(video);

    const started = performance.now();
    let finished = false;
    let hls = null;

    const done = (played, reason) => {
      if (finished) return;
      finished = true;
      const ms = Math.round(performance.now() - started);
      try { if (hls) hls.destroy(); } catch {}
      video.removeAttribute('src');
      try { video.load(); } catch {}
      video.remove();
      resolve({ label, type, played, ms, reason });
    };

    video.addEventListener('loadeddata', () => done(true, 'decoded a frame (loadeddata)'));
    video.addEventListener('error', () => {
      const error = video.error;
      done(false, error ? 'video error ' + error.code + (error.message ? ' (' + error.message + ')' : '') : 'video error');
    });

    if (type === 'hls') {
      if (window.Hls && window.Hls.isSupported()) {
        hls = new window.Hls({ maxBufferLength: 10, manifestLoadingTimeOut: 8000, manifestLoadingMaxRetry: 0 });
        hls.on(window.Hls.Events.MANIFEST_PARSED, () => { video.play().catch(() => {}); });
        hls.on(window.Hls.Events.ERROR, (_event, data) => {
          if (!data.fatal) return;
          const status = data.response && data.response.code ? ' HTTP ' + data.response.code : '';
          done(false, 'hls.js ' + data.type + '/' + data.details + status);
        });
        hls.loadSource(url);
        hls.attachMedia(video);
      } else {
        done(false, 'hls.js unsupported in this browser');
      }
    } else {
      video.src = url;
      video.play().catch(() => {});
    }

    setTimeout(() => done(false, 'timeout after ' + timeoutMs + ' ms'), timeoutMs);
  });
}

window.__runPlayback = async (seed) => {
  const out = document.getElementById('out');
  const results = [];

  out.textContent = 'controls…';
  for (const control of ${JSON.stringify(CONTROLS)}) {
    results.push({ group: 'control', ...(await playProbe(control.label, control.url, control.type)) });
  }

  const obtained = [];
  out.textContent = 'resolving in the browser…';
  for (const media of MEDIA) {
    let providers = [];
    try {
      providers = await resolveSources(media, { timeoutMs: 6000 });
    } catch (error) {
      results.push({ group: 'resolve', label: mediaId(media), error: String(error && error.message || error) });
      continue;
    }
    for (const provider of providers.filter((entry) => entry.ok)) {
      const sources = provider.sources.slice(0, 2);
      obtained.push({ id: mediaId(media), provider: provider.id, sources: sources.length });
      for (const source of sources) {
        out.textContent = 'playing ' + provider.id + ' ' + source.quality + '…';
        results.push({
          group: 'browser-resolved',
          provider: provider.id,
          media: mediaId(media),
          ...(await playProbe(provider.id + ' ' + source.quality, source.url, source.type)),
        });
      }
    }
    results.push({ group: 'browser-obtained', media: mediaId(media), providers: providers.filter((p) => p.ok).map((p) => ({ id: p.id, sources: p.sources.length })) });
  }

  // URLs found on the host, for the adapters the browser cannot fetch itself:
  // this separates "the page cannot get the URL" from "the page cannot play it".
  for (const candidate of seed) {
    out.textContent = 'playing seeded ' + candidate.label + '…';
    results.push({ group: 'seeded', ...(await playProbe(candidate.label, candidate.url, candidate.type)) });
  }

  const payload = {
    generatedAt: new Date().toISOString(),
    runtime: navigator.userAgent,
    origin: location.origin,
    nativeSupport: native,
    hlsJs: window.Hls ? window.Hls.version : null,
    obtained,
    results,
  };
  out.textContent = JSON.stringify(payload, null, 2);
  return payload;
};
</script></body></html>`;
}

async function fetchHlsJs() {
    const response = await fetch(HLS_CDN);
    if (!response.ok) throw new Error(`hls.js download failed: HTTP ${response.status}`);
    const source = await response.text();
    const version = /hls\.js v?([\d.]+)/i.exec(source.slice(0, 2000))?.[1] ?? null;
    return { source, version };
}

async function resolveOnHost() {
    const core = await import(pathToFileURL(BUNDLE).href);
    const seed = [];
    for (const media of MEDIA) {
        const providers = await core.resolveSources(media, { timeoutMs: 8000 });
        for (const provider of providers.filter((entry) => entry.ok && entry.id.startsWith('ref-'))) {
            for (const source of provider.sources.slice(0, 1)) {
                seed.push({
                    label: `${provider.id} ${source.quality}`,
                    url: source.url,
                    type: source.type,
                    media:
                        media.type === 'movie' ? `movie:${media.tmdbId}` : `tv:${media.tmdbId}:s${media.s}e${media.e}`,
                });
            }
        }
    }
    return seed;
}

async function main() {
    const { source: hlsSource, version: hlsVersion } = await fetchHlsJs();
    log(`hls.js ${hlsVersion ?? 'unknown'} fetched for the page`);

    const seed = await resolveOnHost();
    log(`${seed.length} host-resolved source(s) will be seeded into the page`);

    const html = playbackPage();
    const server = createServer((req, res) => {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        if (url.pathname === '/') {
            res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
            res.end(html);
            return;
        }
        if (url.pathname === '/hls.min.js') {
            res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
            res.end(hlsSource);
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
    const port = 9800 + Math.floor(Math.random() * 400);
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'swift-playback-'));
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
            '--autoplay-policy=no-user-gesture-required',
            'about:blank',
        ],
        { stdio: 'ignore' },
    );

    let payload;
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
            const { targetId } = await browser.send('Target.createTarget', {
                url: `${origin}/`,
            });
            const { sessionId } = await browser.send('Target.attachToTarget', {
                targetId,
                flatten: true,
            });

            let ready = false;
            for (let attempt = 0; attempt < 60 && !ready; attempt++) {
                try {
                    const probe = await browser.send(
                        'Runtime.evaluate',
                        { expression: 'typeof window.__runPlayback', returnByValue: true },
                        sessionId,
                    );
                    ready = probe.result?.value === 'function';
                } catch {
                    // the execution context is not there yet
                }
                if (!ready) await sleep(500);
            }
            if (!ready) throw new Error('the playback page did not load');

            payload = await Promise.race([
                browser
                    .send(
                        'Runtime.evaluate',
                        {
                            expression: `window.__runPlayback(${JSON.stringify(seed)})`,
                            awaitPromise: true,
                            returnByValue: true,
                        },
                        sessionId,
                    )
                    .then((evaluated) => {
                        if (evaluated.exceptionDetails) {
                            throw new Error(`page threw: ${evaluated.exceptionDetails.text}`);
                        }
                        return evaluated.result.value;
                    }),
                sleep(300000).then(() => {
                    throw new Error('the browser playback run timed out after 300 s');
                }),
            ]);
        } finally {
            browser.close();
        }
    } finally {
        child.kill();
        server.close();
        await fsp.rm(userDataDir, { recursive: true, force: true }).catch(() => {});
    }

    payload.hlsJs = payload.hlsJs ?? hlsVersion;
    await fsp.writeFile(path.join(OUT_DIR, 'playback-web.json'), `${JSON.stringify(payload, null, 2)}\n`);

    log('');
    log('support: ' + JSON.stringify(payload.nativeSupport) + ` · hls.js ${payload.hlsJs}`);
    for (const result of payload.results) {
        if (result.group === 'browser-obtained') {
            log(`  ${result.media.padEnd(18)} obtained in browser: ${JSON.stringify(result.providers)}`);
            continue;
        }
        if (result.group === 'resolve') {
            log(`  ${result.label} resolve failed: ${result.error}`);
            continue;
        }
        const state = result.played ? 'PLAYED' : 'no';
        log(`  ${state.padEnd(6)} ${String(result.ms).padStart(5)}ms  ${result.label.padEnd(34)} ${result.reason}`);
    }
    log('wrote core/out/playback-web.json');
}

main().then(
    () => process.exit(0),
    (error) => {
        console.error('[playback-web] FAILED:', error?.message ?? error);
        process.exit(1);
    },
);
