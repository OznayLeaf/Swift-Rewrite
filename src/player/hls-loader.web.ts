/**
 * HLS in a browser (Phase 0 hardening, areas 1 and 7).
 *
 * Three ways a browser can play HLS, tried in this order:
 *   1. natively, for Safari (`<video src>` and the platform demuxer);
 *   2. hls.js, loaded with a **dynamic** `import('hls.js')` so Metro can split it
 *      out and so the Android bundle — which never imports this file — cannot
 *      contain it;
 *   3. not at all, which the validator's gate records instead of failing silently.
 *
 * Recovery is the part the spec asks for and the part that matters in practice:
 * a fatal network error is retried once with `startLoad()`, a fatal media error
 * once with `recoverMediaError()`, and anything else after that is reported to the
 * caller so the player can fall back to the next source.
 */

import { decideHlsEngine, type HlsEngine } from './hls-support';
import { TsAudioFilter } from './ts-filter';

export type HlsEngineName = HlsEngine;

export interface HlsHandlers {
    onReady?: () => void;
    onFatal?: (reason: string) => void;
    /** Audio tracks changed (hls.js AUDIO_TRACKS_UPDATED); re-read the menu. */
    onAudioTracks?: () => void;
    /**
     * Preferred audio languages for muxed multi-audio TS (ts-filter.ts):
     * hls.js cannot switch TS audio PIDs, so the fragment loader keeps
     * only the preferred audio PID. Defaults to English.
     */
    preferredAudioLangs?: readonly string[];
}

export interface HlsAudioTrack {
    id: string;
    language: string;
    name: string;
}

export interface HlsSession {
    engine: HlsEngineName;
    destroy(): void;
    /** hls.js only: rendition heights, highest first; native playback is `[]`. */
    readonly levels: number[];
    /** hls.js only: cap the adaptive selector at this height; null is Auto. */
    setLevelCap(cap: number | null): void;
    /** hls.js only: the manifest's audio tracks. */
    readonly audioTracks: HlsAudioTrack[];
    /** hls.js only: switch to one audio track by its id. */
    selectAudio(id: string): void;
}

interface HlsErrorData {
    fatal?: boolean;
    type?: string;
    details?: string;
    response?: { code?: number };
}

interface HlsInstance {
    loadSource(url: string): void;
    attachMedia(video: HTMLVideoElement): void;
    startLoad(startPosition?: number): void;
    recoverMediaError(): void;
    destroy(): void;
    on(event: string, handler: (event: string, data: HlsErrorData) => void): void;
    readonly version?: string;
    levels?: { height?: number }[];
    audioTracks?: { id?: number; name?: string; lang?: string }[];
    audioTrack?: number;
    autoLevelCapping?: number;
    currentLevel?: number;
    nextLevel?: number;
}

interface LoaderResponseLike {
    data: ArrayBuffer | string;
    [key: string]: unknown;
}

interface LoaderContextLike {
    type?: string;
    url?: string;
    [key: string]: unknown;
}

interface LoaderCallbacksLike {
    onSuccess?: (response: LoaderResponseLike, stats: unknown, context: LoaderContextLike, details?: unknown) => void;
    onError?: (error: unknown, context: LoaderContextLike, details?: unknown, networkDetails?: unknown) => void;
    onTimeout?: (stats: unknown, context: LoaderContextLike, details?: unknown) => void;
    [key: string]: unknown;
}

interface LoaderLike {
    load(context: LoaderContextLike, config: Record<string, unknown>, callbacks: LoaderCallbacksLike): unknown;
    /** hls.js' FragmentLoader reads/writes `loader.stats.retry` (hls.mjs). */
    stats?: Record<string, unknown> | undefined;
    abort?(): void;
    destroy?(): void;
}

interface HlsConstructor {
    new (config?: Record<string, unknown>): HlsInstance;
    isSupported(): boolean;
    Events: { ERROR: string; MANIFEST_PARSED: string; AUDIO_TRACKS_UPDATED: string };
    DefaultConfig?: { loader?: new (config: Record<string, unknown>) => LoaderLike };
}

/**
 * Placeholder segments: the planetary CDN interleaves 72-byte WEBP
 * images among TS segments (measured 2026-12-21). Fed to the demuxer
 * they read as fragment errors, and hls.js answers fragment errors by
 * retrying then down-switching levels — a manual 1080p pick decayed to
 * 720p within seconds. A few TS null packets (PID 0x1FFF, adaptation
 * field only) demux to nothing without erroring, so the stream
 * controller simply moves on to the next, real segment.
 */
const TS_NULL_SEGMENT: Uint8Array = (() => {
    const packets = 3;
    const bytes = new Uint8Array(packets * 188);
    for (let p = 0; p < packets; p += 1) {
        const at = p * 188;
        bytes[at] = 0x47;
        bytes[at + 1] = 0x1f;
        bytes[at + 2] = 0xff;
        bytes[at + 3] = 0x30 | (p & 0x0f);
        bytes[at + 4] = 183;
        bytes.fill(0xff, at + 5, at + 188);
    }
    return bytes;
})();

function isPlaceholderSegment(bytes: Uint8Array): boolean {
    if (bytes.length === 0 || bytes.length > 4096) return false;
    const tag = (at: number, text: string) =>
        at + text.length <= bytes.length && text.split('').every((ch, i) => bytes[at + i] === ch.charCodeAt(0));
    return (
        (tag(0, 'RIFF') && tag(8, 'WEBP')) ||
        (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) ||
        (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    );
}

/**
 * A fragment loader that runs segment bytes through the TS audio filter
 * (ts-filter.ts) before hls.js demuxes them. Wraps hls.js' own default
 * loader; when it is not reachable on the module, returns null and the
 * caller plays unfiltered (the previous behaviour).
 */
function makeFilteringLoaderClass(
    HlsCtor: HlsConstructor,
    filter: TsAudioFilter,
): (new (config: Record<string, unknown>) => LoaderLike) | null {
    const Inner = HlsCtor.DefaultConfig?.loader;
    if (!Inner) return null;
    const LoaderClass: new (config: Record<string, unknown>) => LoaderLike = Inner;
    return class FilteringLoader implements LoaderLike {
        private readonly inner: LoaderLike;
        constructor(config: Record<string, unknown>) {
            this.inner = new LoaderClass(config);
        }
        /** FragmentLoader assigns `loader.stats.retry` — delegate to the inner loader's stats object. */
        get stats(): Record<string, unknown> | undefined {
            return this.inner.stats;
        }
        set stats(value: Record<string, unknown> | undefined) {
            this.inner.stats = value;
        }
        load(context: LoaderContextLike, config: Record<string, unknown>, callbacks: LoaderCallbacksLike): unknown {
            const wrapped: LoaderCallbacksLike = {
                ...callbacks,
                onSuccess: (response, stats, ctx, details) => {
                    try {
                        const type = ctx?.type;
                        if (
                            (type === 'media-fragment' || type === 'audioTrack') &&
                            response?.data instanceof ArrayBuffer
                        ) {
                            const input = new Uint8Array(response.data);
                            if (isPlaceholderSegment(input)) {
                                try {
                                    if (
                                        typeof localStorage !== 'undefined' &&
                                        localStorage.getItem('swift-ts-debug') === '1'
                                    ) {
                                        console.log('[ts-filter] placeholder segment -> TS null pad');
                                    }
                                } catch {
                                    // diagnostics only
                                }
                                response = {
                                    ...response,
                                    data: TS_NULL_SEGMENT.buffer.slice(
                                        TS_NULL_SEGMENT.byteOffset,
                                        TS_NULL_SEGMENT.byteOffset + TS_NULL_SEGMENT.byteLength,
                                    ) as ArrayBuffer,
                                };
                                callbacks.onSuccess?.(response, stats, ctx, details);
                                return;
                            }
                            const filtered = filter.filter(input);
                            if (filtered !== input) {
                                response = {
                                    ...response,
                                    data: filtered.buffer.slice(
                                        filtered.byteOffset,
                                        filtered.byteOffset + filtered.byteLength,
                                    ) as ArrayBuffer,
                                };
                            }
                        }
                    } catch {
                        // The filter must never break playback: on any doubt
                        // the original bytes go to the demuxer untouched.
                    }
                    callbacks.onSuccess?.(response, stats, ctx, details);
                },
            };
            return this.inner.load(context, config, wrapped);
        }
        abort(): void {
            this.inner.abort?.();
        }
        destroy(): void {
            this.inner.destroy?.();
        }
    };
}

/** What this browser can do, decided once per page. */
export function htmlHlsEngine(): HlsEngineName {
    if (typeof document === 'undefined' || typeof navigator === 'undefined') return 'none';
    const probe = document.createElement('video');
    const canPlay = probe.canPlayType('application/vnd.apple.mpegurl');
    const mediaSource = typeof (globalThis as { MediaSource?: unknown }).MediaSource !== 'undefined';
    return decideHlsEngine(canPlay, navigator.userAgent, mediaSource);
}

let loader: Promise<HlsConstructor | null> | null = null;

/**
 * The hls.js module, imported on demand and only once. A browser without
 * MediaSource, or a failed chunk load, resolves to `null` instead of throwing:
 * the player then treats the source as unplayable and moves on.
 */
export async function hlsJs(): Promise<HlsConstructor | null> {
    if (loader) return loader;
    loader = (async () => {
        try {
            const module = (await import('hls.js')) as unknown as {
                default?: HlsConstructor;
            } & HlsConstructor;
            const ctor = (module.default ?? module) as HlsConstructor;
            return typeof ctor.isSupported === 'function' && ctor.isSupported() ? ctor : null;
        } catch {
            return null;
        }
    })();
    return loader;
}

const LOADER_CONFIG = {
    // Short, because a wrong source is the common case: the player would rather
    // fail over to the next candidate than wait out a 30 s default.
    manifestLoadingTimeOut: 8000,
    manifestLoadingMaxRetry: 1,
    levelLoadingTimeOut: 8000,
    fragLoadingTimeOut: 15000,
    fragLoadingMaxRetry: 1,
    startLevel: -1,
    enableWorker: false,
    lowLatencyMode: false,
    // Deeper forward/back buffer than the 30 s default: fewer stalls at
    // 1080p on variable links. Startup is governed by the first fragment,
    // not by these ceilings.
    maxBufferLength: 60,
    backBufferLength: 60,
};

/**
 * Attaches `url` to `video`. Returns `null` for the native path (the caller sets
 * `video.src` itself) and for an unsupported browser.
 */
export async function attachHls(
    video: HTMLVideoElement,
    url: string,
    handlers: HlsHandlers = {},
): Promise<HlsSession | null> {
    const engine = htmlHlsEngine();
    if (engine === 'native') return null;
    if (engine === 'none') return null;

    const Hls = await hlsJs();
    if (!Hls) return null;

    const audioFilter = new TsAudioFilter(handlers.preferredAudioLangs ?? ['en']);
    const FilteringLoader = makeFilteringLoaderClass(Hls, audioFilter);
    try {
        if (typeof localStorage !== 'undefined' && localStorage.getItem('swift-ts-debug') === '1') {
            console.log(
                '[ts-filter] attachHls preferred=',
                handlers.preferredAudioLangs,
                'loader=',
                FilteringLoader ? 'filtering' : 'DEFAULT (no DefaultConfig.loader)',
            );
        }
    } catch {
        // stay silent
    }
    const hls = new Hls(FilteringLoader ? { ...LOADER_CONFIG, loader: FilteringLoader } : LOADER_CONFIG);
    let networkRecovered = false;
    let mediaRecovered = false;
    let settled = false;

    // A cap requested before the manifest parses (the common case: the
    // adapter applies its stored cap the moment attachHls returns, when
    // hls.levels is still empty) is remembered and applied on parsed —
    // applying it immediately used to compute best=-1 and silently drop
    // the user's pick (measured 2026-12-21).
    let desiredCap: number | null = null;
    const applyLevelCap = () => {
        const cap = desiredCap;
        if (cap === null) {
            hls.autoLevelCapping = -1;
            return;
        }
        // Highest rendition that fits the cap, independent of the order
        // hls.js lists levels in (planetary manifests descend 2160→360;
        // last-match-wins picked the 360p index there).
        let best = -1;
        let bestHeight = 0;
        (hls.levels ?? []).forEach((level, index) => {
            const height = level.height ?? 0;
            if (height > bestHeight && height <= cap) {
                best = index;
                bestHeight = height;
            }
        });
        hls.autoLevelCapping = best;
        try {
            if (typeof localStorage !== 'undefined' && localStorage.getItem('swift-ts-debug') === '1') {
                console.log(
                    '[level-cap] cap=',
                    cap,
                    'levels=',
                    (hls.levels ?? []).map((level) => level.height ?? 0).join(','),
                    'best=',
                    best,
                    'bestHeight=',
                    bestHeight,
                );
            }
        } catch {
            // diagnostics only
        }
        if (best >= 0) {
            // Force the rendition, not just the ceiling: a cap alone lets
            // the ABR estimator sit on 720p indefinitely through the
            // tunnel even after the user picked the 1080p source. Both
            // setters put the level controller in manual mode (immediate
            // flush + next-fragment switch); setting only one at manifest
            // time was observed to lose to the already-scheduled auto load.
            try {
                hls.currentLevel = best;
                hls.nextLevel = best;
            } catch {
                // Manual level is a hint; the cap above still applies.
            }
            try {
                if (typeof localStorage !== 'undefined' && localStorage.getItem('swift-ts-debug') === '1') {
                    const manual = (hls as unknown as { levelController?: { manualLevel?: number } }).levelController
                        ?.manualLevel;
                    console.log('[level-cap] manual after set=', manual);
                }
            } catch {
                // diagnostics only
            }
        }
    };

    hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => handlers.onAudioTracks?.());
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
        applyLevelCap();
        void video.play().catch(() => {
            // Autoplay may be refused; the caller's play() attempt handles that.
        });
        handlers.onReady?.();
    });

    hls.on(Hls.Events.ERROR, (_event, data) => {
        if (!data?.fatal) return;
        if (data.type === 'networkError' && !networkRecovered) {
            networkRecovered = true;
            hls.startLoad();
            return;
        }
        if (data.type === 'mediaError' && !mediaRecovered) {
            mediaRecovered = true;
            hls.recoverMediaError();
            return;
        }
        if (settled) return;
        settled = true;
        const status = data.response?.code ? ` HTTP ${data.response.code}` : '';
        handlers.onFatal?.(`hls.js ${data.type ?? 'error'}/${data.details ?? 'unknown'}${status}`);
    });

    hls.loadSource(url);
    hls.attachMedia(video);

    return {
        engine: 'hlsjs',
        get levels() {
            return (hls.levels ?? [])
                .map((level) => level.height ?? 0)
                .filter((height) => height > 0)
                .sort((a, b) => b - a);
        },
        // Auto is `-1`; a cap is the highest rendition that fits under it, and
        // capping in Auto would hide the renditions the menu offers (17.11).
        // The cap is remembered for MANIFEST_PARSED (see applyLevelCap).
        setLevelCap(cap: number | null) {
            desiredCap = cap;
            applyLevelCap();
        },
        get audioTracks() {
            return (hls.audioTracks ?? []).map((track, index) => ({
                id: String(track.id ?? index),
                language: track.lang ?? '',
                name: track.name ?? '',
            }));
        },
        selectAudio(id: string) {
            const tracks = hls.audioTracks ?? [];
            const index = tracks.findIndex((track, at) => String(track.id ?? at) === id);
            if (index >= 0) hls.audioTrack = index;
        },
        destroy() {
            settled = true;
            try {
                hls.destroy();
            } catch {
                // A destroyed instance is the normal case on fallback.
            }
        },
    };
}
