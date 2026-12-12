/**
 * The browser player pipeline (Phase 0 hardening, areas 1, 2 and 5).
 *
 * What it does, in order, for every candidate source:
 *   1. gate   — `webPlayability`: never try an MKV in Chromium or DASH at all;
 *   2. verify — the shared validator, over the browser's own `fetch`. This is the
 *               only place where CORS decides what we can know: HLS playlists and
 *               progressive ranges are fetchable only when the origin allows it;
 *   3. play   — native `<video>` where the browser supports the format, hls.js
 *               otherwise, and fall back to the next source on a fatal error.
 *
 * `playWithFallback` is used by the measurement harness (`scripts/harness`), so
 * the numbers describe the same gate, validator and HLS loader the app's own
 * web adapter runs rather than a copy of them. The app player itself ranks and
 * loads through `ranking.ts` and `adapter.web.tsx`.
 */

import {
    needsCors,
    rankSources,
    validateSource,
    webPlayability,
    type BrowserCaps,
    type ByteFetch,
    type ByteResponse,
    type StreamLike,
    type Validation,
} from '../engine/validator';
import { attachHls } from './hls-loader';

export interface PlayAttempt {
    source: StreamLike;
    label: string;
    /** `gate`, `validate`, `load` or `play`. */
    phase: 'gate' | 'validate' | 'load' | 'play';
    ok: boolean;
    ms: number;
    reason: string | null;
    validation?: Validation | undefined;
}

export interface WebPlayResult {
    attempts: PlayAttempt[];
    played: StreamLike | null;
    ms: number;
}

export interface PlayOptions {
    /** Per request, and for the first-frame wait as a whole. */
    timeoutMs?: number;
    /** Skip the pre-check (only when a caller already validated). */
    validate?: boolean;
    caps?: BrowserCaps;
    fetchBytes?: ByteFetch;
    onEvent?: (message: string) => void;
    /** Give up after this many sources, so a long list cannot hang the UI. */
    maxSources?: number;
}

function describeError(error: unknown): string {
    const err = error as { name?: string; message?: string } | null;
    if (err?.name === 'AbortError') return 'timeout';
    return String(err?.message ?? error).slice(0, 160);
}

/**
 * `fetch` as the validator needs it. `credentials: 'omit'` keeps every request a
 * CORS simple request where possible, and `Range` is on the safelisted header
 * list, so a byte probe does not trigger a preflight.
 */
export function browserFetchBytes(defaultTimeoutMs = 12000): ByteFetch {
    return async (url, request = {}): Promise<ByteResponse> => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), request.timeoutMs ?? defaultTimeoutMs);
        try {
            const headers: Record<string, string> = { ...(request.headers ?? {}) };
            if (request.range) headers.Range = request.range;
            const response = await fetch(url, {
                method: 'GET',
                headers,
                credentials: 'omit',
                redirect: 'follow',
                signal: controller.signal,
            });
            const bytes = new Uint8Array(await response.arrayBuffer());
            return {
                status: response.status,
                contentType: (response.headers.get('content-type') ?? '').toLowerCase(),
                bytes,
                ok: response.ok,
            };
        } catch (error) {
            return { status: 0, contentType: '', bytes: new Uint8Array(), ok: false, error: describeError(error) };
        } finally {
            clearTimeout(timer);
        }
    };
}

/** What this browser can decode, as `canPlayType` reports it. */
export function browserCaps(): BrowserCaps {
    const video = document.createElement('video');
    const hls = (() => {
        const canPlay = video.canPlayType('application/vnd.apple.mpegurl');
        const mediaSource = typeof (globalThis as { MediaSource?: unknown }).MediaSource !== 'undefined';
        if (canPlay === 'probably') return 'native' as const;
        if (canPlay === 'maybe' && !/Chrome|Chromium|Edg/i.test(navigator.userAgent)) return 'native' as const;
        return mediaSource ? ('hlsjs' as const) : ('none' as const);
    })();
    return {
        hls,
        mp4: video.canPlayType('video/mp4; codecs="avc1.42E01E"') !== '',
        // Chromium answers "maybe" for Matroska and cannot demux it, so only a
        // "probably" counts: measured, `ref-streamflix`'s MKV otherwise burned an
        // 11 s timeout before failing.
        mkv: video.canPlayType('video/x-matroska') === 'probably',
        webm: video.canPlayType('video/webm; codecs="vp9"') === 'probably',
    };
}

/** The message a browser's fetch throws when the origin does not allow CORS. */
function isCorsBlocked(reason: string | null): boolean {
    if (!reason) return false;
    return /Failed to fetch|NetworkError|Load failed|CORS|access control|timeout/i.test(reason);
}

interface FrameWaiter {
    promise: Promise<{ played: boolean; reason: string | null }>;
    cancel(): void;
}

function waitForFrame(video: HTMLVideoElement, timeoutMs: number): FrameWaiter {
    let settle: (value: { played: boolean; reason: string | null }) => void = () => {};
    const promise = new Promise<{ played: boolean; reason: string | null }>((resolve) => {
        let done = false;
        const finish = (played: boolean, reason: string | null) => {
            if (done) return;
            done = true;
            cleanup();
            resolve({ played, reason });
        };
        const onLoaded = () => finish(true, null);
        const onError = () => {
            const error = video.error;
            finish(false, error ? `video error ${error.code}` : 'video error');
        };
        const timer = setTimeout(() => finish(false, `no first frame within ${timeoutMs} ms`), timeoutMs);
        const cleanup = () => {
            clearTimeout(timer);
            video.removeEventListener('loadeddata', onLoaded);
            video.removeEventListener('error', onError);
        };
        video.addEventListener('loadeddata', onLoaded);
        video.addEventListener('error', onError);
        settle = (value) => finish(value.played, value.reason);
    });
    return { promise, cancel: () => settle({ played: false, reason: 'cancelled' }) };
}

/** Clears the element so the next source starts from nothing. */
function resetVideo(video: HTMLVideoElement): void {
    video.pause();
    video.removeAttribute('src');
    try {
        video.load();
    } catch {
        // Some engines throw when there is no source; nothing to recover.
    }
}

/**
 * Tries the sources best-first (after validation and gating) and resolves on the
 * first decoded frame. Never rejects: every failure becomes an attempt record.
 */
export async function playWithFallback(
    video: HTMLVideoElement,
    sources: StreamLike[],
    options: PlayOptions = {},
): Promise<WebPlayResult> {
    const started = Date.now();
    const timeoutMs = options.timeoutMs ?? 12000;
    const caps = options.caps ?? browserCaps();
    const fetchBytes = options.fetchBytes ?? browserFetchBytes(timeoutMs);
    const maxSources = options.maxSources ?? 8;
    const attempts: PlayAttempt[] = [];
    const emit = (message: string) => options.onEvent?.(message);

    const validations = new Map<string, Validation>();
    /** Sources the pre-check could not read, but the element may still play opaquely. */
    const unverified = new Set<string>();

    if (options.validate !== false) {
        for (const source of sources.slice(0, maxSources)) {
            const gate = webPlayability(source, caps);
            if (!gate.playable) continue;
            const validation = await validateSource(source, fetchBytes, { timeoutMs });
            validations.set(source.url, validation);
            if (validation.valid) continue;

            // A fetch that was blocked by the origin's CORS policy says nothing about
            // whether the media plays: a <video> element fetches in no-cors mode. So a
            // progressive source (or native HLS) survives a blocked pre-check and is
            // left as `unverified`; HLS through hls.js cannot, because it uses fetch.
            const blocked = isCorsBlocked(validation.reason);
            const opaqueCapable = !needsCors(source) || caps.hls === 'native';
            if (blocked && opaqueCapable) {
                unverified.add(source.url);
                emit(`unverified ${source.type} ${source.quality}: ${validation.reason}; trying without CORS`);
                continue;
            }

            attempts.push({
                source,
                label: source.quality,
                phase: 'validate',
                ok: false,
                ms: 0,
                reason: validation.reason,
                validation,
            });
            emit(`skip ${source.type} ${source.quality}: ${validation.reason ?? 'invalid'}`);
        }
    }

    const candidates = rankSources(
        sources.filter((source) => {
            const validation = validations.get(source.url);
            return !validation || validation.valid || unverified.has(source.url);
        }),
        validations,
    ).slice(0, maxSources);

    for (const source of candidates) {
        const gate = webPlayability(source, caps);
        if (!gate.playable) {
            attempts.push({ source, label: source.quality, phase: 'gate', ok: false, ms: 0, reason: gate.reason });
            emit(`skip ${source.type} ${source.quality}: ${gate.reason ?? 'gated'}`);
            continue;
        }

        const at = Date.now();
        emit(`play ${source.type} ${source.quality} ${source.url.slice(0, 40)}`);
        resetVideo(video);
        const waiter = waitForFrame(video, timeoutMs);
        let session: Awaited<ReturnType<typeof attachHls>> = null;
        let fatal: string | null = null;

        try {
            // Only HLS goes through the loader: handing an MP4 to hls.js makes it fail
            // with a manifest error that looks like a dead source.
            const isHls = source.type === 'hls' || /\.[mM]3[uU]8(\?|#|$)/.test(source.url);
            if (isHls) {
                session = await attachHls(video, source.url, {
                    onFatal: (reason) => {
                        fatal = reason;
                        waiter.cancel();
                    },
                });
            }
            if (!session) {
                // Native HLS, or a progressive file: the element fetches it itself,
                // in no-cors mode, which is why a progressive source can play from
                // an origin that refuses CORS.
                video.src = source.url;
                video.load();
            }
            void video.play().catch(() => {});
        } catch (error) {
            fatal = describeError(error);
        }

        const outcome = await waiter.promise;
        session?.destroy();

        const ok = outcome.played && !fatal;
        attempts.push({
            source,
            label: source.quality,
            phase: ok ? 'play' : fatal ? 'load' : 'play',
            ok,
            ms: Date.now() - at,
            reason: ok ? null : (fatal ?? outcome.reason),
            ...(validations.get(source.url) ? { validation: validations.get(source.url) } : {}),
        });
        emit(
            `${ok ? 'played' : 'failed'} ${source.quality}: ${ok ? `${Date.now() - at} ms` : (fatal ?? outcome.reason)}`,
        );
        if (ok) {
            return { attempts, played: source, ms: Date.now() - started };
        }
    }

    resetVideo(video);
    return { attempts, played: null, ms: Date.now() - started };
}
