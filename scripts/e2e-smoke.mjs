/**
 * Minimal Playwright smoke for CI (Phase 11): the exported web app boots at
 * the GitHub Pages base path, and deep links render through the 404.html
 * SPA fallback. Serves the parent of the export dir so /Swift-Rewrite/*
 * resolves, with index.html as the fallback file (what Pages serves).
 *
 *   node scripts/e2e-smoke.mjs [web-dir]        (default: dist/web)
 *   SWIFT_PLAYWRIGHT=<dir with playwright>      (default: D15 temp dir)
 *
 * Playwright itself is never an app dependency: CI installs it into a temp
 * dir and points SWIFT_PLAYWRIGHT there, same pattern as playback-web.mjs.
 */
import { createServer } from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const WEB_DIR = path.resolve(ROOT, process.argv[2] ?? 'dist/web');
const SERVE_ROOT = path.dirname(WEB_DIR);
const BASE_SEGMENT = path.basename(WEB_DIR) === 'web' ? '/Swift-Rewrite' : '';
const PLAYWRIGHT_DIR = process.env.SWIFT_PLAYWRIGHT ?? path.join(os.homedir(), 'AppData', 'Local', 'Temp', 'pw');

const MIME = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.png': 'image/png',
    '.ico': 'image/x-icon',
    '.svg': 'image/svg+xml',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.webmanifest': 'application/manifest+json',
};

if (!fs.existsSync(path.join(WEB_DIR, 'index.html'))) {
    console.error(`e2e-smoke: no index.html in ${WEB_DIR} — run npm run export:web first`);
    process.exit(1);
}

const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const rel =
        BASE_SEGMENT && url.pathname.startsWith(BASE_SEGMENT) ? url.pathname.slice(BASE_SEGMENT.length) : url.pathname;
    let file = path.join(WEB_DIR, rel);
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        file = path.join(WEB_DIR, '404.html');
        if (!fs.existsSync(file)) file = path.join(WEB_DIR, 'index.html');
    }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}${BASE_SEGMENT}`;

const entry = path.join(PLAYWRIGHT_DIR, 'node_modules', 'playwright', 'index.mjs');
if (!fs.existsSync(entry)) {
    console.error(`e2e-smoke: Playwright is not installed at ${PLAYWRIGHT_DIR}`);
    process.exit(1);
}
const pw = await import(`file://${entry.replace(/\\/g, '/')}`);
let browser;
try {
    browser = await pw.chromium.launch({ channel: 'chrome' });
} catch {
    browser = await pw.chromium.launch();
}

const failures = [];
async function check(name, run) {
    try {
        await run();
        console.log(`  PASS  ${name}`);
    } catch (error) {
        failures.push(name);
        console.log(`  FAIL  ${name} — ${String(error?.message ?? error).slice(0, 160)}`);
    }
}

const page = await browser.newPage();
page.on('pageerror', (error) => console.log(`  pageerror: ${String(error).slice(0, 160)}`));

await check('home boots at the base path with shelves', async () => {
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await page.getByText('Suggested Movies').waitFor({ timeout: 30000 });
});

await check('discover deep link renders', async () => {
    await page.goto(`${base}/discover`, { waitUntil: 'domcontentloaded' });
    await page.getByText('Search movies and shows').waitFor({ timeout: 30000 });
});

await check('movie deep link renders the detail page', async () => {
    await page.goto(`${base}/movie/550`, { waitUntil: 'domcontentloaded' });
    await page.getByText('Play', { exact: true }).first().waitFor({ timeout: 30000 });
});

await browser.close();
server.close();

if (failures.length > 0) {
    console.error(`e2e-smoke: ${failures.length} check(s) failed`);
    process.exit(1);
}
console.log('e2e-smoke: all checks passed');
