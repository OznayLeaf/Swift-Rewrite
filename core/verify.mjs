/**
 * Checks the committed core artifact against the pin that would rebuild it.
 *
 *   node core/verify.mjs      (or: npm run core:verify)
 *
 * `core/out/` is committed so an app build needs no network, while
 * `core/.vendor/` (the upstream clone and its dependencies) is not. That leaves
 * one failure mode worth guarding: a stale or hand-edited bundle whose manifest
 * no longer matches the pinned commit in `core/build.mjs`. This is the cheap
 * half of reproducibility — it never clones anything.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CORE_DIR = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(CORE_DIR, 'out');
const failures = [];

function check(ok, message) {
    if (!ok) failures.push(message);
}

function read(file) {
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
}

const bundlePath = path.join(OUT_DIR, 'swift-core.js');
const manifestPath = path.join(OUT_DIR, 'providers.manifest.json');
const packagePath = path.join(OUT_DIR, 'package.json');

const bundle = read(bundlePath);
const manifestText = read(manifestPath);
const packageText = read(packagePath);
const buildSource = read(path.join(CORE_DIR, 'build.mjs'));

check(bundle !== null, 'core/out/swift-core.js is missing — run npm run core');
check(manifestText !== null, 'core/out/providers.manifest.json is missing — run npm run core');
check(packageText !== null, 'core/out/package.json is missing — run npm run core');

let manifest = null;
if (manifestText !== null) {
    try {
        manifest = JSON.parse(manifestText);
    } catch {
        failures.push('core/out/providers.manifest.json is not valid JSON');
    }
}

const pin = buildSource === null ? null : /CINEPRO_COMMIT = '([0-9a-f]{40})'/.exec(buildSource)?.[1];

check(buildSource !== null, 'core/build.mjs is missing');
check(typeof pin === 'string', 'core/build.mjs does not declare a 40-character CINEPRO_COMMIT');

if (manifest) {
    check(
        manifest.cinepro === pin,
        `manifest pins CinePro ${String(manifest.cinepro)}, build.mjs pins ${String(pin)} — rebuild with npm run core`,
    );
    check(
        typeof manifest.framework === 'string' && manifest.framework.length > 0,
        'manifest records no @omss/framework version',
    );
    check(Array.isArray(manifest.providers) && manifest.providers.length > 0, 'manifest lists no providers');
    for (const provider of Array.isArray(manifest.providers) ? manifest.providers : []) {
        check(
            Boolean(provider?.id) && Boolean(provider?.name) && Boolean(provider?.source),
            `manifest provider ${String(provider?.id)} is incomplete`,
        );
    }
}

if (bundle !== null) {
    check(bundle.length > 100_000, 'core/out/swift-core.js is smaller than any real build');
    check(bundle.includes('providerClasses'), 'bundle does not export providerClasses');
    check(!bundle.includes('sourceMappingURL'), 'bundle carries a source map');
}

if (packageText !== null) {
    try {
        check(JSON.parse(packageText).type === 'module', 'core/out/package.json must declare "type": "module"');
    } catch {
        failures.push('core/out/package.json is not valid JSON');
    }
}

if (failures.length > 0) {
    console.error('[core:verify] FAILED');
    for (const failure of failures) console.error(`  - ${failure}`);
    process.exit(1);
}

console.log(
    `[core:verify] ok — CinePro ${pin}, framework ${manifest.framework}, ${manifest.providers.length} providers, ` +
        `${(bundle.length / 1024).toFixed(0)} KiB bundle`,
);
