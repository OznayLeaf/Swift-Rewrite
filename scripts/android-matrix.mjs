/**
 * The Android column of the provider matrix (architecture.md 16.6).
 *
 *   node scripts/android-matrix.mjs [serial]
 *   node scripts/android-matrix.mjs --from logcat.txt    parse a saved dump
 *
 * `--from` matters because logcat rolls over: the run whose numbers are being
 * recorded is often older than the last few thousand lines.
 *
 * The device produces the measurements: the Phase 0 spike screen runs every
 * provider and logs the result in `[spike-json]` chunks (logcat truncates long
 * lines, D11). This reads them back out of logcat and writes the same shape the
 * Node and web matrices use, so `node scripts/provider-matrix.mjs allowlist` can
 * merge all three.
 *
 * Nothing is assumed: a provider missing from the payload stays missing, and a
 * provider with no device measurement is `untested` in the allowlist, never `ok`.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'core', 'out', 'matrix.android.json');
const fromIndex = process.argv.indexOf('--from');
const FROM = fromIndex > -1 ? process.argv[fromIndex + 1] : null;
const SERIAL = fromIndex > -1 ? null : process.argv[2];

function readLogcat() {
    const args = ['logcat', '-d', '-s', 'ReactNativeJS:V'];
    if (SERIAL) args.unshift('-s', SERIAL);
    return execFileSync('adb', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

/** Each log line is `'[spike-json]', <index>, '<chunk>'`; reassemble by index. */
function readChunks(logcat) {
    const chunks = new Map();
    for (const line of logcat.split('\n')) {
        // The line starts at the opening quote of the tag: `'[spike-json]', 0, '…'`,
        // so that the slice is a complete JS array literal.
        const at = line.indexOf("'[spike-json]',");
        if (at === -1) continue;
        try {
            // The chunk was written by console.log, so it is a JS string literal.
            const [, index, chunk] = eval(`[${line.slice(at).trim()}]`);
            chunks.set(Number(index), String(chunk));
        } catch {
            // Not a chunk line, or a broken one: skip it.
        }
    }
    return chunks;
}

const chunks = readChunks(FROM ? fs.readFileSync(FROM, 'utf8') : readLogcat());
if (chunks.size === 0) {
    console.error('[android-matrix] no [spike-json] lines in logcat — run the spike on the device first');
    process.exit(1);
}

const json = [...chunks.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, chunk]) => chunk)
    .join('');
const spike = JSON.parse(json);

const providers = new Set(spike.titles.flatMap((title) => title.probes.map((probe) => probe.id)));
const matrix = {
    generatedAt: spike.ranAt,
    platform: 'android',
    runtime: 'Hermes (Android emulator), debug build over Metro',
    cinepro: '98ba005f75d2675877774f5a676b3bc1c4150c27',
    timeoutMs: 8000,
    controls: {
        subtle: spike.subtle.mode,
        crypto: spike.subtle.benches,
        headerProbe: spike.headerProbe,
        polyfills: spike.polyfills,
    },
    titles: spike.titles.map((title) => ({ id: title.id, media: null, probes: title.probes })),
    summary: spike.summary,
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, `${JSON.stringify(matrix, null, 2)}\n`);

console.log(
    `[android-matrix] ${providers.size} providers, ${spike.summary.withSources} with sources, subtle=${spike.subtle.mode}`,
);
for (const probe of spike.titles.flatMap((title) => title.probes).filter((probe) => probe.id.startsWith('ref-'))) {
    console.log(
        `  ${probe.id.padEnd(18)} ${probe.ok ? `ok ${probe.sources} src` : (probe.error ?? 'none')} ${probe.ms}ms`,
    );
}
console.log(`[android-matrix] wrote ${path.relative(ROOT, OUT)}`);
