import { Buffer } from 'buffer';

import { probeProviders, subtleMode, type ProviderMediaObject, type ProviderProbe } from '../../core/out/swift-core.js';
import { installPolyfills, type PolyfillReport } from './polyfills';

/**
 * Phase 0 feasibility spike (architecture.md 24, 16).
 *
 * Runs the portable core on this device, measures the crypto the providers need,
 * and checks whether this runtime can send the headers providers ask for.
 * Spike-only: Phase 7 replaces this with src/engine/runtime.ts.
 */

export const SPIKE_TIMEOUT_MS = 8000;

export const SPIKE_TITLES: ProviderMediaObject[] = [
    { type: 'movie', tmdbId: '550', releaseYear: '1999', imdbId: 'tt0137523', title: 'Fight Club' },
    { type: 'movie', tmdbId: '27205', releaseYear: '2010', imdbId: 'tt1375666', title: 'Inception' },
    { type: 'tv', tmdbId: '1399', s: 1, e: 1, releaseYear: '2011', imdbId: 'tt0944947', title: 'Game of Thrones' },
];

export interface BenchResult {
    name: string;
    ms: number;
    ok: boolean;
    detail: string;
}

export interface HeaderProbeResult {
    ok: boolean;
    status: number;
    sentUserAgent: string;
    receivedUserAgent: string | null;
    receivedReferer: string | null;
    honoured: boolean;
    error: string | null;
}

export interface TitleResult {
    id: string;
    probes: ProviderProbe[];
}

export interface SpikeResult {
    ranAt: string;
    polyfills: PolyfillReport;
    subtle: { mode: 'native' | 'lite'; benches: BenchResult[] };
    headerProbe: HeaderProbeResult;
    titles: TitleResult[];
    summary: { providers: number; withSources: number; bestMs: number | null };
}

type Bytes = Uint8Array<ArrayBuffer>;

const bytes = (length: number): Bytes => new Uint8Array(new ArrayBuffer(length));

async function timed(name: string, run: () => Promise<string>): Promise<BenchResult> {
    const startedAt = Date.now();
    try {
        const detail = await run();
        return { name, ms: Date.now() - startedAt, ok: true, detail };
    } catch (error) {
        return { name, ms: Date.now() - startedAt, ok: false, detail: String((error as Error)?.message ?? error) };
    }
}

/** Mirrors exactly what the audited providers do (tulnex 50k/100k PBKDF2, AES-CBC, HMAC). */
async function runCryptoBench(): Promise<BenchResult[]> {
    const subtle = (globalThis as unknown as { crypto: { subtle: SubtleCrypto } }).crypto.subtle;
    const enc = (value: string): Bytes => {
        const source = Buffer.from(value, 'utf8');
        const out = bytes(source.length);
        out.set(source);
        return out;
    };

    // Every bench is a thunk: it must start only when it is its turn. Building the
    // promises first (which `Promise.all([...])` and an array literal both do)
    // starts all of them at once, and because lite's PBKDF2 blocks the JS thread
    // synchronously, every other completion queues behind it and reports the batch
    // wall clock. That is the only reason six different operations all read
    // 34.5 s on the emulator — the numbers said nothing about the hashers.
    const pbkdf2 = (iterations: number, hash: string) => () =>
        timed(`PBKDF2 ${iterations} ${hash}`, async () => {
            const base = await subtle.importKey('raw', enc('swift'), { name: 'PBKDF2' }, false, ['deriveKey']);
            const derived = await subtle.deriveKey(
                { name: 'PBKDF2', salt: enc('salt'), iterations, hash },
                base,
                { name: 'AES-GCM', length: 256 },
                true,
                ['encrypt', 'decrypt'],
            );
            const raw = new Uint8Array(await subtle.exportKey('raw', derived));
            return `${raw.length} bytes`;
        });

    const noop = () => timed('no-op (harness overhead)', async () => 'ok');

    const aes = () =>
        timed('AES-CBC encrypt+decrypt 64 KiB', async () => {
            const key = await subtle.importKey('raw', bytes(32), { name: 'AES-CBC' }, false, ['encrypt', 'decrypt']);
            const iv = bytes(16);
            const plain = bytes(64 * 1024);
            const cipher = await subtle.encrypt({ name: 'AES-CBC', iv }, key, plain);
            const back = new Uint8Array(await subtle.decrypt({ name: 'AES-CBC', iv }, key, cipher));
            if (back.length !== plain.length) throw new Error(`round trip mismatch ${back.length}`);
            return `${cipher.byteLength} bytes ciphertext`;
        });

    const aesGcm = () =>
        timed('AES-GCM encrypt+decrypt 4 KiB', async () => {
            const key = await subtle.importKey('raw', bytes(32), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
            const iv = bytes(12);
            const plain = bytes(4096);
            const cipher = await subtle.encrypt({ name: 'AES-GCM', iv }, key, plain);
            const back = await subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher);
            if (back.byteLength !== plain.length) throw new Error('round trip mismatch');
            return `${cipher.byteLength} bytes ciphertext`;
        });

    const hmac = () =>
        timed('HMAC SHA-512 sign 1 KiB', async () => {
            const key = await subtle.importKey('raw', bytes(32), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
            const signature = await subtle.sign('HMAC', key, bytes(1024));
            return `${signature.byteLength} bytes`;
        });

    const digest = () =>
        timed('SHA-256 digest 1 KiB', async () => {
            const out = await subtle.digest('SHA-256', bytes(1024));
            return `${out.byteLength} bytes`;
        });

    // Cheap first, PBKDF2 last: the run takes as long as the slowest hasher, and
    // 5k/50k/100k side by side show whether the cost really scales with iterations.
    const order = [
        noop,
        digest,
        hmac,
        aes,
        aesGcm,
        pbkdf2(5000, 'SHA-256'),
        pbkdf2(50000, 'SHA-256'),
        pbkdf2(100000, 'SHA-512'),
    ];
    const benches: BenchResult[] = [];
    for (const bench of order) {
        benches.push(await bench());
        // Let the screen paint between measurements.
        await new Promise((resolve) => setTimeout(resolve, 16));
    }
    return benches;
}

/** Does this runtime let page code set the headers providers need? */
async function runHeaderProbe(): Promise<HeaderProbeResult> {
    const sentUserAgent = 'swift-spike/1.0';
    try {
        const response = await fetch('https://httpbin.org/headers', {
            headers: { 'User-Agent': sentUserAgent, Referer: 'https://swift.example/' },
        });
        const body = (await response.json()) as { headers?: Record<string, string> };
        const headers = body.headers ?? {};
        const receivedUserAgent = headers['User-Agent'] ?? headers['User-agent'] ?? null;
        const receivedReferer = headers['Referer'] ?? headers['Referrer'] ?? null;
        return {
            ok: response.ok,
            status: response.status,
            sentUserAgent,
            receivedUserAgent,
            receivedReferer,
            honoured: receivedUserAgent === sentUserAgent,
            error: null,
        };
    } catch (error) {
        return {
            ok: false,
            status: 0,
            sentUserAgent,
            receivedUserAgent: null,
            receivedReferer: null,
            honoured: false,
            error: String((error as Error)?.message ?? error),
        };
    }
}

export async function runSpike(onProgress: (message: string) => void): Promise<SpikeResult> {
    onProgress('installing polyfills');
    const polyfills = installPolyfills();

    onProgress('benchmarking crypto');
    const benches = await runCryptoBench();

    onProgress('checking request headers');
    const headerProbe = await runHeaderProbe();

    const titles: TitleResult[] = [];
    for (const media of SPIKE_TITLES) {
        const id = media.type === 'movie' ? `movie:${media.tmdbId}` : `tv:${media.tmdbId}:s${media.s}e${media.e}`;
        onProgress(`probing ${id}`);
        const probes = await probeProviders(media, { timeoutMs: SPIKE_TIMEOUT_MS });
        titles.push({ id, probes });
    }

    const allProbes = titles.flatMap((title) => title.probes);
    const withSources = allProbes.filter((probe) => probe.ok);
    const bestMs = withSources.length > 0 ? Math.min(...withSources.map((probe) => probe.ms)) : null;

    return {
        ranAt: new Date().toISOString(),
        polyfills,
        subtle: { mode: subtleMode, benches },
        headerProbe,
        titles,
        summary: {
            providers: new Set(allProbes.map((probe) => probe.id)).size,
            withSources: new Set(withSources.map((probe) => probe.id)).size,
            bestMs,
        },
    };
}

/** One line per provider, compact enough for logcat and a screenshot. */
export function probeLine(probe: ProviderProbe): string {
    const state = probe.ok
        ? `ok ${probe.ms}ms src=${probe.sources}`
        : `${probe.errorClass ?? 'none'} ${probe.ms}ms ${probe.error ?? ''}`;
    const headers = probe.headers.length > 0 ? ` hdr=${probe.headers.join('+')}` : '';
    return `${probe.id} ${state}${headers}`;
}
