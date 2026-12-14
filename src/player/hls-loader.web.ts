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

export type HlsEngineName = HlsEngine;

export interface HlsHandlers {
    onReady?: () => void;
    onFatal?: (reason: string) => void;
    /** Audio tracks changed (hls.js AUDIO_TRACKS_UPDATED); re-read the menu. */
    onAudioTracks?: () => void;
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
}

interface HlsConstructor {
    new (config?: Record<string, unknown>): HlsInstance;
    isSupported(): boolean;
    Events: { ERROR: string; MANIFEST_PARSED: string; AUDIO_TRACKS_UPDATED: string };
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

    const hls = new Hls(LOADER_CONFIG);
    let networkRecovered = false;
    let mediaRecovered = false;
    let settled = false;

    hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => handlers.onAudioTracks?.());
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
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
        setLevelCap(cap: number | null) {
            if (cap === null) {
                hls.autoLevelCapping = -1;
                return;
            }
            let best = -1;
            (hls.levels ?? []).forEach((level, index) => {
                const height = level.height ?? 0;
                if (height > 0 && height <= cap) best = index;
            });
            hls.autoLevelCapping = best;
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
