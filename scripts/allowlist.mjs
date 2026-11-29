/**
 * The provider allowlist, rebuilt from measurement only (area 5 / housekeeping).
 *
 *   node scripts/allowlist.mjs
 *
 * Inputs, all produced by a run, never by hand:
 *   core/out/matrix.node.json        Node baseline
 *   core/out/matrix.web.json         headless Chromium from a page
 *   core/out/matrix.android.json     the device spike (Hermes)
 *   core/out/stream-verify.json      HLS master -> child -> first segment, or a ranged file
 *   core/out/playback-android.json   first frame on the emulator, per adapter
 *   core/out/browser-playback.json   played end to end, unseeded, per browser
 *
 * The rule the spec asks for:
 *   android `ok`   only when a first frame rendered on the device;
 *   web     `ok`   only when the source played end to end in that browser with no
 *                   help from the host (a seeded URL is not a browser capability).
 * Everything else degrades to `partial`, `blocked`, `dead` or `untested`, and a
 * provider with no measurement is `untested` — never assumed to work.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(ROOT, 'core', 'out');
const ALLOWLIST = path.join(ROOT, 'core', 'providers.allowlist.json');

const read = (file) => {
    const full = path.join(OUT_DIR, file);
    if (!fs.existsSync(full)) return null;
    try {
        return JSON.parse(fs.readFileSync(full, 'utf8'));
    } catch {
        return null;
    }
};

const node = read('matrix.node.json');
const web = read('matrix.web.json');
const android = read('matrix.android.json');
const verify = read('stream-verify.json');
const devicePlayback = read('playback-android.json');
const browserPlayback = read('browser-playback.json');
const manifest = read('providers.manifest.json');

if (!node) {
    console.error('[allowlist] core/out/matrix.node.json is missing — run "npm run matrix:node" first');
    process.exit(1);
}

const dead = new Map((manifest?.deadAdapters ?? []).map((entry) => [entry.id, entry.reason]));

/** provider -> { ok, titles, sources, errors } for one matrix file. */
function fromMatrix(matrix) {
    const out = new Map();
    for (const title of matrix?.titles ?? []) {
        for (const probe of title.probes ?? []) {
            const entry = out.get(probe.id) ?? { ok: false, titles: 0, sources: 0, errors: new Set() };
            if (probe.ok) {
                entry.ok = true;
                entry.titles += 1;
                entry.sources += probe.sources ?? 0;
            } else if (probe.error) {
                entry.errors.add(String(probe.error).slice(0, 90));
            }
            out.set(probe.id, entry);
        }
    }
    return out;
}

/** provider -> { valid, returned } from the stream verifier. */
function fromVerify(report) {
    const out = new Map();
    for (const title of report?.titles ?? []) {
        for (const check of title.checks ?? []) {
            const entry = out.get(check.provider) ?? { returned: 0, valid: 0, reasons: [] };
            entry.returned += 1;
            if (check.valid) entry.valid += 1;
            else if (entry.reasons.length < 3 && check.reason) entry.reasons.push(check.reason);
            out.set(check.provider, entry);
        }
    }
    return out;
}

/** provider -> first frame on the device. */
function fromDevicePlayback(report) {
    const out = new Map();
    for (const outcome of report?.outcomes ?? []) {
        const entry = out.get(outcome.adapter) ?? { firstFrame: false, attempts: 0, error: null, quality: null };
        entry.attempts += 1;
        if (outcome.firstFrame) {
            entry.firstFrame = true;
            entry.quality = outcome.quality;
        } else if (!entry.error) {
            entry.error = outcome.error ?? 'no first frame';
        }
        out.set(outcome.adapter, entry);
    }
    return out;
}

/** provider -> per-browser played / resolved / phase. */
function fromBrowserPlayback(report) {
    const out = new Map();
    for (const browser of report?.browsers ?? []) {
        if (!browser.available) continue;
        for (const [id, entry] of Object.entries(browser.classification ?? {})) {
            const record = out.get(id) ?? { browsers: {}, played: 0, resolved: 0 };
            record.browsers[browser.name] = entry.played > 0 ? 'ok' : entry.phase;
            record.played += entry.played ?? 0;
            record.resolved += entry.resolved ?? 0;
            out.set(id, record);
        }
    }
    return out;
}

const nodeBy = fromMatrix(node);
const webBy = fromMatrix(web);
const androidBy = fromMatrix(android);
const verifyBy = fromVerify(verify);
const deviceBy = fromDevicePlayback(devicePlayback);
const browserBy = fromBrowserPlayback(browserPlayback);

const ids = [
    ...new Set([...nodeBy.keys(), ...androidBy.keys(), ...webBy.keys(), ...browserBy.keys(), ...dead.keys()]),
].sort();

const providers = [];
for (const id of ids) {
    const verified = verifyBy.get(id) ?? { returned: 0, valid: 0, reasons: [] };
    const device = deviceBy.get(id) ?? null;
    const browsers = browserBy.get(id) ?? null;

    let androidState;
    if (dead.has(id)) androidState = 'dead';
    else if (!androidBy.has(id) && !device) androidState = 'untested';
    else if (device?.firstFrame) androidState = 'ok';
    else if (verified.valid > 0) androidState = 'partial';
    else if (androidBy.get(id)?.ok) androidState = 'partial';
    else androidState = 'blocked';

    let webState;
    if (dead.has(id)) webState = 'dead';
    else if (!browsers) webState = 'untested';
    else if (browsers.played > 0) webState = 'ok';
    else if (verified.valid > 0) webState = 'partial';
    else webState = 'blocked';

    providers.push({
        id,
        name: id.replace(/^ref-/, ''),
        android: androidState,
        web: webState,
        node: nodeBy.get(id)?.ok ? 'ok' : 'blocked',
        validSources: verified.valid,
        returnedSources: verified.returned,
        firstFrameAndroid: device?.firstFrame ?? false,
        firstFrameQuality: device?.quality ?? null,
        androidError: device?.error ?? null,
        verifyReasons: verified.reasons,
        browsers: browsers?.browsers ?? {},
        dead: dead.get(id) ?? null,
    });
}

const allowlist = {
    generatedAt: new Date().toISOString(),
    measuredFrom: [
        ['matrix.node.json', node],
        ['matrix.web.json', web],
        ['matrix.android.json', android],
        ['stream-verify.json', verify],
        ['playback-android.json', devicePlayback],
        ['browser-playback.json', browserPlayback],
    ]
        .filter(([, value]) => value !== null)
        .map(([name]) => name),
    rules: {
        android_ok: 'a first frame rendered on the emulator',
        web_ok: 'played end to end in that browser with no host-side help (unseeded)',
        partial: 'sources were returned and verified, but the platform did not play them',
    },
    android: providers.filter((provider) => provider.android === 'ok').map((provider) => provider.id),
    web: providers.filter((provider) => provider.web === 'ok').map((provider) => provider.id),
    status: Object.fromEntries(
        providers.map((provider) => [
            provider.id,
            { android: provider.android, web: provider.web, node: provider.node, validSources: provider.validSources },
        ]),
    ),
    providers,
};

fs.writeFileSync(ALLOWLIST, `${JSON.stringify(allowlist, null, 2)}\n`);

const manifestPath = path.join(OUT_DIR, 'providers.manifest.json');
if (fs.existsSync(manifestPath)) {
    const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    for (const provider of parsed.providers ?? []) {
        const measured = allowlist.status[provider.id];
        if (measured) provider.status = { android: measured.android, web: measured.web };
    }
    fs.writeFileSync(manifestPath, `${JSON.stringify(parsed, null, 2)}\n`);
}

const pad = (value, width) => String(value).padEnd(width);
console.log('[allowlist] provider            android    web        valid  firstFrame  browsers');
for (const provider of providers) {
    console.log(
        `  ${pad(provider.id, 20)}${pad(provider.android, 11)}${pad(provider.web, 11)}${pad(provider.validSources, 7)}${pad(
            provider.firstFrameAndroid ? 'yes' : 'no',
            12,
        )}${Object.entries(provider.browsers)
            .map(([browser, state]) => `${browser}:${state}`)
            .join(' ')}`,
    );
}
console.log(
    `[allowlist] android ok: ${allowlist.android.length}/${providers.length}, web ok: ${allowlist.web.length}/${providers.length}`,
);
console.log(`[allowlist] wrote ${path.relative(ROOT, ALLOWLIST)}`);
