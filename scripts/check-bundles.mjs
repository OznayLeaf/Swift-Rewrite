/**
 * The dev-only boundary, verified instead of asserted (housekeeping).
 *
 *   node scripts/check-bundles.mjs
 *
 * Exports both production bundles with `expo export` and greps them for the dev
 * markers. Two claims are tested:
 *
 *   1. the spike screens (engine spike, playback spike, header chain) are not in
 *      the release web or Android bundle;
 *   2. nothing outside a web-only module imports hls.js, and hls.js is not in the
 *      Android bundle (Media3 plays HLS natively, and it would be dead weight in
 *      the APK).
 *
 * A failure exits 1: this is a gate, not a report.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const DIST = path.join(ROOT, 'dist');

const DEV_MARKERS = [
    'swift-dev-only-screen',
    '[playback-json]',
    'engine feasibility spike',
    'header chain',
    '[spike-json]',
    'swift-data-probe',
];
const HLS_MARKERS = ['hls.js', 'MANIFEST_PARSED'];

/** An actual import/require of hls.js — a comment that names it is not a bundling risk. */
const HLS_IMPORT = /(?:from\s*|import\s*\(\s*|require\s*\(\s*)['"]hls\.js['"]/;

const log = (...args) => console.log('[check-bundles]', ...args);

function run(command, args) {
    log(`$ ${command} ${args.join(' ')}`);
    execFileSync(command, args, { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
}

function filesUnder(dir) {
    const out = [];
    if (!fs.existsSync(dir)) return out;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...filesUnder(full));
        else out.push(full);
    }
    return out;
}

/** Hermes bytecode keeps its strings, so a plain byte search is the right test. */
function containsAny(files, markers) {
    const hits = [];
    for (const file of files) {
        const buffer = fs.readFileSync(file);
        for (const marker of markers) {
            if (buffer.includes(Buffer.from(marker))) hits.push({ file: path.relative(ROOT, file), marker });
        }
    }
    return hits;
}

function exportPlatform(platform, outDir) {
    fs.rmSync(outDir, { recursive: true, force: true });
    run('npx', ['expo', 'export', '--platform', platform, '--output-dir', outDir]);
    return filesUnder(outDir);
}

const webDir = path.join(DIST, 'web');
const androidDir = path.join(DIST, 'android');

const webFiles = exportPlatform('web', webDir);
const androidFiles = exportPlatform('android', androidDir);

const webDev = containsAny(webFiles, DEV_MARKERS);
const androidDev = containsAny(androidFiles, DEV_MARKERS);
const webHls = containsAny(webFiles, HLS_MARKERS);
const androidHls = containsAny(androidFiles, HLS_MARKERS);

/** Only a `.web.ts` module may import hls.js: that is what keeps it out of the APK. */
function hlsReferences() {
    const out = [];
    const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('.')) continue;
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                walk(full);
                continue;
            }
            if (!/\.(ts|tsx|js|mjs)$/.test(entry.name)) continue;
            const relative = path.relative(ROOT, full).replace(/\\/g, '/');
            if (relative === 'scripts/check-bundles.mjs') continue;
            const webOnly = relative.startsWith('scripts/') || /\.web\.(?:ts|tsx)$/.test(relative);
            if (webOnly) continue;
            const source = fs
                .readFileSync(full, 'utf8')
                .replace(/\/\*[\s\S]*?\*\//g, '')
                .replace(/^\s*\/\/.*$/gm, '');
            if (HLS_IMPORT.test(source)) out.push(relative);
        }
    };
    walk(ROOT);
    return out;
}

/**
 * Phase 3 split the cache limits out of `config/defaults` (which reads the
 * credential environment) into `data/constants`, so a module that only needs a
 * number cannot drag credential parsing into its bundle. This holds that split.
 */
function constantsFile() {
    const file = path.join(ROOT, 'src', 'data', 'constants.ts');
    if (!fs.existsSync(file)) return { pass: false, detail: 'src/data/constants.ts is missing' };
    const source = fs.readFileSync(file, 'utf8');
    const leaks = [];
    if (/from\s+['"][^'"]*config\/defaults['"]/.test(source)) leaks.push('imports config/defaults');
    if (/process\.env/.test(source)) leaks.push('reads process.env');
    return { pass: leaks.length === 0, detail: leaks };
}

const strayHls = hlsReferences();
const cacheLimits = constantsFile();

const results = [
    { claim: 'no dev screens in the release web bundle', pass: webDev.length === 0, detail: webDev },
    { claim: 'no dev screens in the release Android bundle', pass: androidDev.length === 0, detail: androidDev },
    { claim: 'hls.js is not in the Android bundle', pass: androidHls.length === 0, detail: androidHls },
    {
        claim: 'hls.js is imported only by web-only modules',
        pass: strayHls.length === 0,
        detail: strayHls.map((file) => ({ file, marker: "import 'hls.js'" })),
    },
    {
        claim: 'the cache limits do not read credentials',
        pass: cacheLimits.pass,
        detail: Array.isArray(cacheLimits.detail)
            ? cacheLimits.detail.map((marker) => ({ file: 'src/data/constants.ts', marker }))
            : cacheLimits.detail,
    },
];

log('');
for (const result of results) {
    log(
        `${result.pass ? 'PASS' : 'FAIL'}  ${result.claim}${typeof result.detail === 'number' ? ` (${result.detail} marker hit(s))` : ''}`,
    );
    if (Array.isArray(result.detail) && result.detail.length > 0) {
        for (const hit of result.detail.slice(0, 5)) log(`        ${hit.file}: ${hit.marker}`);
    }
}

const failed = results.filter((result) => !result.pass);
log('');
log(
    `web: ${webFiles.length} files, ${(webFiles.reduce((sum, file) => sum + fs.statSync(file).size, 0) / 1024 / 1024).toFixed(1)} MiB (hls.js markers: ${webHls.length}; the player screen lands in Phase 8)`,
);
log(
    `android: ${androidFiles.length} files, ${(androidFiles.reduce((sum, file) => sum + fs.statSync(file).size, 0) / 1024 / 1024).toFixed(1)} MiB`,
);
if (failed.length > 0) {
    log(`${failed.length} claim(s) failed`);
    process.exit(1);
}
log('all claims hold');
