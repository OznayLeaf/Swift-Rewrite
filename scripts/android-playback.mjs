/**
 * Device playback evidence (area 5), read back from logcat.
 *
 *   node scripts/android-playback.mjs                  latest [playback] run
 *   node scripts/android-playback.mjs --from dump.txt  a saved logcat dump
 *
 * The playback screen logs one summary line per adapter and then the whole payload
 * in `[playback-json]` chunks (logcat truncates long lines, D11). This turns those
 * into core/out/playback-android.json, which `scripts/allowlist.mjs` uses to decide
 * whether Android is `ok` — a first frame, not a promise.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'core', 'out', 'playback-android.json');
const fromIndex = process.argv.indexOf('--from');
const FROM = fromIndex > -1 ? process.argv[fromIndex + 1] : null;

function readLogcat() {
    return execFileSync('adb', ['logcat', '-d', '-s', 'ReactNativeJS:V'], {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
    });
}

function readChunks(logcat) {
    const chunks = new Map();
    for (const line of logcat.split('\n')) {
        const at = line.indexOf("'[playback-json]',");
        if (at === -1) continue;
        try {
            const [, index, chunk] = eval(`[${line.slice(at).trim()}]`);
            chunks.set(Number(index), String(chunk));
        } catch {
            // Not a chunk line.
        }
    }
    return chunks;
}

const logcat = FROM ? fs.readFileSync(FROM, 'utf8') : readLogcat();
const chunks = readChunks(logcat);
if (chunks.size === 0) {
    console.error('[android-playback] no [playback-json] lines — run the playback screen on the device first');
    process.exit(1);
}

const payload = JSON.parse(
    [...chunks.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([, chunk]) => chunk)
        .join(''),
);

const report = {
    generatedAt: payload.ranAt ?? new Date().toISOString(),
    platform: 'android',
    runtime: 'Hermes (Android emulator), debug build over Metro',
    target: 'movie:550',
    outcomes: payload.outcomes ?? [],
    summary: {
        attempted: (payload.outcomes ?? []).length,
        firstFrame: (payload.outcomes ?? []).filter((outcome) => outcome.firstFrame).length,
    },
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);

console.log(
    `[android-playback] ${report.summary.firstFrame}/${report.summary.attempted} adapters rendered a first frame`,
);
for (const outcome of report.outcomes) {
    console.log(
        `  ${String(outcome.adapter).padEnd(18)} firstFrame=${outcome.firstFrame ? 'yes' : 'no'} ${String(outcome.ms).padStart(5)}ms ${
            outcome.error ?? ''
        }`,
    );
}
console.log(`[android-playback] wrote ${path.relative(ROOT, OUT)}`);
