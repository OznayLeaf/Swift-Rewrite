/*
 * Fill the service worker's precache list after the web export (27.7).
 *
 *   node scripts/make-sw.mjs [output-dir]
 *
 * Expo copies `public/sw.js` into the export with `BUILD = '__SW_BUILD__'` and an
 * empty list. This script hashes the shell files, lists the files a cold start
 * needs, and replaces those two placeholders. It is a gate: a missing export, a
 * malformed template or a listed file that does not exist exits 1.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

function fail(message) {
    console.error(`make-sw: ${message}`);
    process.exit(1);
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

function isPrecache(relative) {
    if (relative === 'index.html' || relative === 'offline.html') return true;
    if (
        relative === 'install-capture.js' ||
        relative === 'viewport-fix.js' ||
        relative === 'manifest.webmanifest' ||
        relative === 'favicon.ico'
    ) {
        return true;
    }
    if (relative.startsWith('icons/')) return true;
    if (relative.startsWith('_expo/static/')) return !relative.endsWith('.map') && !relative.endsWith('.hbc');
    if (relative.startsWith('assets/')) {
        return /\.(?:js|css|woff2?|ttf|otf|png|jpg|jpeg|svg|gif|webp)$/i.test(relative);
    }
    return false;
}

const argument = process.argv[2];
const dist = path.join(ROOT, 'dist');
const outDir = argument
    ? path.resolve(ROOT, argument)
    : fs.existsSync(path.join(dist, 'web', 'index.html'))
      ? path.join(dist, 'web')
      : dist;

if (!fs.existsSync(path.join(outDir, 'index.html'))) fail(`no index.html in ${path.relative(ROOT, outDir)}`);
const worker = path.join(outDir, 'sw.js');
if (!fs.existsSync(worker)) fail(`no sw.js in ${path.relative(ROOT, outDir)}`);

const files = filesUnder(outDir)
    .map((full) => path.relative(outDir, full).replace(/\\/g, '/'))
    .filter((relative) => isPrecache(relative))
    .sort();

if (files.length === 0) fail('nothing to precache');

const hash = crypto.createHash('sha256');
for (const relative of files) {
    hash.update(relative);
    hash.update('\0');
    hash.update(fs.readFileSync(path.join(outDir, relative)));
}
const version = hash.digest('hex').slice(0, 12);

// Scope-relative on purpose (Phase 11): the site deploys under /Swift-Rewrite/
// on GitHub Pages and at the root in local previews; `./x` resolves against
// the worker's own URL in both.
const precache = files.map((relative) => `./${relative}`);
const template = fs.readFileSync(worker, 'utf8');
if (!template.includes("const BUILD = '__SW_BUILD__';")) fail('sw.js is missing the BUILD placeholder');
if (!template.includes('const PRECACHE = [];')) fail('sw.js is missing the PRECACHE placeholder');

const source = template
    .replace("const BUILD = '__SW_BUILD__';", `const BUILD = '${version}';`)
    .replace('const PRECACHE = [];', `const PRECACHE = ${JSON.stringify(precache, null, 4)};`);

fs.writeFileSync(worker, source);
console.log(`make-sw: ${path.relative(ROOT, worker)} ${version} with ${precache.length} files`);
