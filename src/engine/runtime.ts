import { Platform } from 'react-native';

import { installPolyfills } from './polyfills';
import { installHttpAdapter as installHttpNative } from '../platform/http';
import { installHttpAdapter as installHttpWeb } from '../platform/http.web';
import { ensureCrypto } from '../platform/crypto';
import { verifySources } from './verify';
import { enginePlatform, allowedProviderIds, isSuitable, computeWebPlayable } from './capability';
import { qualityFromUrl, audioHints, dedupeKey, scoreSource, extensionType } from './normalize';
import type { StreamSource, SubtitleTrack, ResolvedMedia } from '../data/models';

import { tmdb } from '../data/tmdb/client';

// Core module shape (core/out/swift-core.d.ts).
interface CoreModule {
    providerClasses: (new () => CoreProvider)[];
    headersFor: (url: string) => Record<string, string> | undefined;
    clearHeaderRegistry: () => void;
    classifyError: (error: unknown) => string;
}
interface CoreProvider {
    id: string;
    name: string;
    enabled: boolean;
    BASE_URL: string;
    capabilities: { supportedContentTypes: ('movies' | 'tv' | 'sub')[] };
    getMovieSources(media: CoreMedia): Promise<CoreResult>;
    getTVSources(media: CoreMedia, s?: number, e?: number): Promise<CoreResult>;
}
interface CoreMedia {
    type: 'movie' | 'tv';
    tmdbId: string;
    s?: number;
    e?: number;
    releaseYear: string;
    imdbId: string;
    title: string;
}
interface CoreResult {
    sources: {
        url: string;
        type: string;
        quality: string;
        streamable?: boolean;
        /** The picture codec when the provider states it, e.g. `hevc`. */
        codec?: string;
        audioTracks?: { language: string }[];
        subtitles?: { url: string; label: string; format: string }[];
        provider?: { id: string; name: string };
    }[];
    subtitles: { url: string; label: string; format: string }[];
    diagnostics: { code: string; message: string }[];
}

const PROVIDER_TIMEOUT_MS = Platform.OS === 'web' ? 6000 : 8000;
const GLOBAL_BUDGET_MS = 15000;
const FIRST_BATCH_GRACE_MS = 700;
const CACHE_TTL_MS = 10 * 60 * 1000;
/** Keep the resolved-media cache small: one entry per title viewed lately. */
const CACHE_LIMIT = 24;
// 20 of 28 providers in flight at once: with 12, slow resolutions (buzz
// races legitimately take ~11 s) starved the queue so later providers
// (vidrock) never started inside the global budget — their sources
// vanished run-to-run (measured 2026-12-19).
const CONCURRENCY = 20;
const CIRCUIT_BREAK_AFTER = 3;
const CIRCUIT_BREAK_MS = 5 * 60 * 1000;

interface CircuitState {
    failures: number;
    brokenUntil: number;
}
const circuits = new Map<string, CircuitState>();

interface CacheEntry {
    at: number;
    result: ResolvedMedia;
}
const cache = new Map<string, CacheEntry>();

/**
 * A request several callers are waiting on. The controller is internal: one
 * caller cancelling only stops waiting, and the provider fan-out is aborted when
 * the last caller has gone, so a cancelled player cannot reject a prefetch that
 * still wants the same title.
 */
interface SharedRequest {
    controller: AbortController;
    consumers: number;
    promise: Promise<ResolvedMedia>;
    /** Batch listeners (the player's early start); notified as providers land. */
    listeners: Set<(batch: SourceBatch) => void>;
    /**
     * The latest non-final batch, replayed to listeners that join after it
     * fired (a Detail prefetch emits before the player mounts; without the
     * replay the player would wait for the final answer anyway — measured
     * 2026-12-23: no batch ever reached the session).
     */
    lastBatch: SourceBatch | null;
}
const inflight = new Map<string, SharedRequest>();

let coreModule: CoreModule | null = null;
let corePromise: Promise<CoreModule> | null = null;
/** Resolves currently holding headers in the core's process-wide registry. */
let activeResolves = 0;

export interface SourceBatch {
    sources: StreamSource[];
    subtitles: SubtitleTrack[];
    final: boolean;
    /** From the TMDb detail the fan-out already fetched; '' when unknown. */
    originalLanguage: string;
}

export interface ResolveOptions {
    signal?: AbortSignal;
    preferredAudio?: string[];
    onBatch?: (batch: SourceBatch) => void;
}

export interface ResolveTarget {
    kind: 'movie' | 'tv';
    id: number;
    season?: number;
    episode?: number;
    title?: string;
}

function cacheKey(target: ResolveTarget): string {
    return `${target.kind}:${target.id}:${target.season ?? 0}:${target.episode ?? 0}`;
}

/** Same claims in any order: `['en','ta']` and `['ta','en']` are one answer. */
function sameAudio(left: readonly string[], right: readonly string[]): boolean {
    if (left.length !== right.length) return false;
    return [...left].sort().join(',') === [...right].sort().join(',');
}

function abortError(): Error {
    const error = new Error('The request was cancelled');
    error.name = 'AbortError';
    return error;
}

async function ensureCore(): Promise<CoreModule> {
    if (coreModule) return coreModule;
    if (corePromise) return corePromise;
    corePromise = (async () => {
        if (Platform.OS !== 'web') installPolyfills();
        if (Platform.OS === 'web') installHttpWeb();
        else installHttpNative();
        ensureCrypto();
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const mod = require('../../core/out/swift-core') as CoreModule;
        coreModule = mod;
        return mod;
    })().catch((error: unknown) => {
        // A failed load must be retryable: leaving the rejected promise cached
        // made every later resolve fail without trying again.
        corePromise = null;
        throw error;
    });
    return corePromise;
}

function isCircuitBroken(id: string): boolean {
    const state = circuits.get(id);
    if (!state) return false;
    if (Date.now() >= state.brokenUntil) {
        circuits.delete(id);
        return false;
    }
    return state.failures >= CIRCUIT_BREAK_AFTER;
}

function recordSuccess(id: string): void {
    circuits.delete(id);
}

function recordFailure(id: string): void {
    const state = circuits.get(id) ?? { failures: 0, brokenUntil: 0 };
    state.failures += 1;
    if (state.failures >= CIRCUIT_BREAK_AFTER) {
        state.brokenUntil = Date.now() + CIRCUIT_BREAK_MS;
    }
    circuits.set(id, state);
}

/** Drops expired bodies and keeps the cache under its limit (oldest first). */
function pruneCache(now: number): void {
    for (const [key, entry] of cache) {
        if (now - entry.at >= CACHE_TTL_MS) cache.delete(key);
    }
    while (cache.size > CACHE_LIMIT) {
        let oldestKey: string | null = null;
        let oldestAt = Number.POSITIVE_INFINITY;
        for (const [key, entry] of cache) {
            if (entry.at < oldestAt) {
                oldestAt = entry.at;
                oldestKey = key;
            }
        }
        if (oldestKey === null) return;
        cache.delete(oldestKey);
    }
}

/**
 * Waits for a shared request without letting this caller's abort stop it.
 * When the last waiter leaves, the shared controller aborts the provider calls.
 */
function waitFor(
    shared: SharedRequest,
    signal?: AbortSignal,
    onBatch?: (batch: SourceBatch) => void,
): Promise<ResolvedMedia> {
    shared.consumers += 1;
    if (onBatch) {
        shared.listeners.add(onBatch);
        const replay = shared.lastBatch;
        if (replay && !replay.final) {
            void Promise.resolve().then(() => {
                if (!shared.listeners.has(onBatch)) return;
                try {
                    onBatch(replay);
                } catch {
                    // A listener's failure must not fail the shared answer.
                }
            });
        }
    }
    return new Promise<ResolvedMedia>((resolve, reject) => {
        let settled = false;
        const finish = (): boolean => {
            if (settled) return false;
            settled = true;
            signal?.removeEventListener('abort', onAbort);
            if (onBatch) shared.listeners.delete(onBatch);
            shared.consumers -= 1;
            return true;
        };
        const onAbort = () => {
            if (!finish()) return;
            if (shared.consumers <= 0) shared.controller.abort();
            reject(abortError());
        };

        if (signal?.aborted) {
            onAbort();
            return;
        }
        signal?.addEventListener('abort', onAbort, { once: true });
        shared.promise.then(
            (result) => {
                if (finish()) resolve(result);
            },
            (error: unknown) => {
                if (finish()) reject(error);
            },
        );
    });
}

function normalizeProviderSources(
    core: CoreModule,
    provider: CoreProvider,
    result: CoreResult,
): { sources: StreamSource[]; subtitles: SubtitleTrack[] } {
    const collected: StreamSource[] = [];
    for (const s of result.sources ?? []) {
        if (!s?.url) continue;
        let url: string;
        try {
            url = new URL(s.url).href;
        } catch {
            continue;
        }
        if (!/^https?:/i.test(url)) continue;
        const claimed = String(s.quality ?? '').match(/\d{3,4}/)?.[0];
        const structural = qualityFromUrl(url);
        const height = structural ?? (claimed ? Number(claimed) : 0);
        const quality = height ? `${height}p` : 'Auto';
        const type =
            s.type === 'http' ? (extensionType(url) as StreamSource['type']) : (s.type as StreamSource['type']);
        const progressive = type !== 'hls' && type !== 'dash';
        if (progressive && height >= 2160) continue;
        const headers = core.headersFor(s.url) ?? {};
        const source: StreamSource = {
            url,
            quality,
            type,
            streamable: s.streamable !== false,
            // The adapter's own language tracks (F50) come first: a Hindi
            // CastleTV stream must not outrank its English sibling.
            audio: audioHints(url, [
                ...(s.audioTracks ?? []).map((track) => String(track.language ?? '')),
                s.quality ?? '',
            ]),
            label: String(s.quality ?? '').slice(0, 120),
            // VidLink says `hevc` for every file it serves: without this the
            // ranking saw two 1080p entries and picked the one the device may
            // not decode (D49).
            codec: String(s.codec ?? ''),
            heights: height ? [height] : [],
            audioCodecs: [],
            headers,
            webPlayable: false,
            provider: provider.id,
            // Neither is proven until a manifest or a separate file says so.
            qualityVerified: false,
            audioVerified: false,
        };
        source.webPlayable = computeWebPlayable(source, headers);
        collected.push(source);
    }
    const subtitles: SubtitleTrack[] = (result.subtitles ?? []).map((sub) => ({
        url: sub.url,
        language: sub.label ?? '',
        label: sub.label ?? '',
    }));
    return { sources: collected, subtitles };
}

/** The provider fan-out and normalisation for one title. */
async function resolveWithCore(
    target: ResolveTarget,
    options: ResolveOptions,
    signal: AbortSignal,
): Promise<ResolvedMedia> {
    const key = cacheKey(target);
    const core = await ensureCore();
    // The registry is process-wide and a provider records headers while it
    // runs, then the normaliser reads them a microtask later. Clearing at the
    // start of every resolve let a second title wipe the first one's entries in
    // that gap, so the first source lost its headers (and, on web, the source
    // was then dropped as not `webPlayable`). The wrapper below clears only
    // when no other resolve is using the registry.
    if (activeResolves === 1) core.clearHeaderRegistry();
    const platform = enginePlatform();
    const allowed = new Set(allowedProviderIds(platform));
    const startedAt = Date.now();

    let detail: Awaited<ReturnType<typeof tmdb.detail>> | null = null;
    try {
        detail = await tmdb.detail(target.kind, target.id);
    } catch {
        detail = null;
    }
    const mediaType: 'movies' | 'tv' = target.kind === 'movie' ? 'movies' : 'tv';
    const media: CoreMedia = {
        type: target.kind === 'movie' ? 'movie' : 'tv',
        tmdbId: String(target.id),
        releaseYear: detail?.title?.year ? String(detail.title.year) : '',
        imdbId: detail?.imdbId ?? '',
        title: detail?.title?.name ?? target.title ?? '',
    };
    if (typeof target.season === 'number') media.s = target.season;
    if (typeof target.episode === 'number') media.e = target.episode;

    const allSources: StreamSource[] = [];
    const allSubtitles: SubtitleTrack[] = [];
    const seenSubs = new Set<string>();

    let firstArrival = 0;
    let firstBatchEmitted = false;
    const emitFirstBatch = (final: boolean) => {
        if (!options.onBatch) return;
        const suitable = allSources.filter((source) => isSuitable(source, platform));
        const ranked = [...suitable].sort((a, b) => scoreSource(b) - scoreSource(a));
        options.onBatch({
            sources: ranked,
            subtitles: allSubtitles,
            final,
            originalLanguage: detail?.title?.originalLanguage ?? '',
        });
        firstBatchEmitted = true;
    };

    const runProvider = async (Ctor: new () => CoreProvider) => {
        let provider: CoreProvider;
        try {
            provider = new Ctor();
        } catch {
            return;
        }
        if (!provider.enabled) return;
        if (!provider.capabilities.supportedContentTypes.includes(mediaType)) return;
        if (!allowed.has(provider.id)) return;
        if (isCircuitBroken(provider.id)) return;
        if (signal.aborted || Date.now() - startedAt > GLOBAL_BUDGET_MS) return;

        const controller = new AbortController();
        // A property, not a local, so TypeScript does not narrow it to `null`
        // because the assignment happens inside the promise executor.
        const abortCleanup: { stop: (() => void) | null } = { stop: null };
        const aborted = new Promise<never>((_, reject) => {
            let done = false;
            const fail = () => {
                if (done) return;
                done = true;
                controller.signal.removeEventListener('abort', fail);
                reject(abortError());
            };
            abortCleanup.stop = () => {
                done = true;
                controller.signal.removeEventListener('abort', fail);
            };
            if (controller.signal.aborted) fail();
            else controller.signal.addEventListener('abort', fail, { once: true });
        });
        const onParentAbort = () => controller.abort();
        signal.addEventListener('abort', onParentAbort, { once: true });
        const timeoutTimer = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);

        try {
            const call =
                media.type === 'movie'
                    ? provider.getMovieSources(media)
                    : provider.getTVSources(media, target.season, target.episode);
            const result = (await Promise.race([call, aborted])) as CoreResult;
            const { sources, subtitles } = normalizeProviderSources(core, provider, result);
            const suitable = sources.filter((source) => isSuitable(source, platform));
            try {
                if (typeof localStorage !== 'undefined' && localStorage.getItem('swift-ts-debug') === '1') {
                    console.log(
                        '[swift-resolve] provider',
                        provider.id,
                        'raw=',
                        sources.length,
                        'suitable=',
                        suitable.length,
                        sources.map((s) => `${s.quality}${s.webPlayable ? '' : '(nw)'}`).join(','),
                    );
                }
            } catch {
                // diagnostics only
            }
            allSources.push(...suitable);
            for (const sub of subtitles) {
                if (seenSubs.has(sub.url)) continue;
                seenSubs.add(sub.url);
                allSubtitles.push(sub);
            }
            recordSuccess(provider.id);

            if (!firstBatchEmitted) {
                const now = Date.now();
                if (firstArrival === 0) firstArrival = now;
                const hasHighQuality = suitable.some((source) => {
                    const height = Number(source.quality.match(/\d{3,4}/)?.[0] ?? 0);
                    return height >= 720;
                });
                if (hasHighQuality || now - firstArrival >= FIRST_BATCH_GRACE_MS) {
                    emitFirstBatch(false);
                }
            }
        } catch (error) {
            // An abort is this caller's decision, not a provider failure.
            if (!signal.aborted) recordFailure(provider.id);
            try {
                if (typeof localStorage !== 'undefined' && localStorage.getItem('swift-ts-debug') === '1') {
                    console.log(
                        '[swift-resolve] provider failed',
                        provider.id,
                        String((error as { name?: string })?.name ?? error).slice(0, 80),
                    );
                }
            } catch {
                // diagnostics only
            }
        } finally {
            clearTimeout(timeoutTimer);
            signal.removeEventListener('abort', onParentAbort);
            abortCleanup.stop?.();
            controller.abort();
        }
    };

    const ctors = core.providerClasses;
    const queue = [...ctors];
    const workers: Promise<void>[] = [];
    const runNext = async () => {
        while (queue.length > 0 && !signal.aborted) {
            if (Date.now() - startedAt > GLOBAL_BUDGET_MS) return;
            const Ctor = queue.shift();
            if (!Ctor) return;
            await runProvider(Ctor);
        }
    };
    for (let index = 0; index < Math.min(CONCURRENCY, ctors.length); index += 1) {
        workers.push(runNext());
    }
    await Promise.all(workers);

    if (signal.aborted) throw abortError();

    // One file, one language claim (P3). A provider that answers the same master
    // for six languages proves only that it was asked six times: the bytes are
    // identical, so the claims are dropped and the source says Unknown. Two
    // genuinely different files keep their own languages.
    const unique = new Map<string, StreamSource>();
    for (const source of allSources) {
        const identity = dedupeKey(source.url);
        const existing = unique.get(identity);
        if (!existing) {
            unique.set(identity, { ...source });
            continue;
        }
        if (sameAudio(existing.audio, source.audio)) {
            if (scoreSource(source) > scoreSource(existing)) unique.set(identity, { ...source });
            continue;
        }
        existing.audio = [];
        existing.audioVerified = false;
    }

    // A label is not a height (P4) and not a language (P3): check what the
    // leading streams really serve, then rank the answers.
    const ordered = [...unique.values()].sort((a, b) => scoreSource(b) - scoreSource(a));
    try {
        if (typeof localStorage !== 'undefined' && localStorage.getItem('swift-ts-debug') === '1') {
            console.log(
                '[swift-resolve] pre-verify',
                ordered
                    .map(
                        (s) =>
                            `${s.provider}:${s.quality}@${new URL(s.url).host}${s.webPlayable ? '' : '(not-web-playable)'}`,
                    )
                    .join(' | '),
            );
        }
    } catch {
        // diagnostics only
    }
    const verified = await verifySources(ordered, { platform });
    const finalSources = verified.sources.sort((a, b) => scoreSource(b) - scoreSource(a));
    try {
        if (typeof localStorage !== 'undefined' && localStorage.getItem('swift-ts-debug') === '1') {
            console.log(
                '[swift-resolve]',
                'rejected=' + verified.rejected,
                finalSources
                    .map(
                        (s) =>
                            `${s.provider}:${s.quality}${s.qualityVerified ? '✓' : ''}h=${s.heights.join('/')}a=${s.audio.join(',')}`,
                    )
                    .join(' | '),
            );
        }
    } catch {
        // diagnostics only
    }
    const result: ResolvedMedia = {
        sources: finalSources,
        subtitles: allSubtitles,
        originalLanguage: detail?.title?.originalLanguage ?? '',
    };

    // An empty answer is a failure, not a success: caching it for ten minutes
    // made Retry a no-op after a transient provider outage.
    if (finalSources.length > 0) {
        cache.delete(key);
        cache.set(key, { at: Date.now(), result });
        pruneCache(Date.now());
    }

    if (!firstBatchEmitted) {
        emitFirstBatch(true);
    } else if (options.onBatch) {
        options.onBatch({
            sources: finalSources,
            subtitles: allSubtitles,
            final: true,
            originalLanguage: result.originalLanguage,
        });
    }

    return result;
}

/**
 * Counts this resolve in the registry lifetime. The first one in may clear the
 * registry because nobody else is reading it; the last one out clears it so the
 * process-wide map does not grow for the whole session.
 */
async function runResolve(target: ResolveTarget, options: ResolveOptions, signal: AbortSignal): Promise<ResolvedMedia> {
    activeResolves += 1;
    try {
        return await resolveWithCore(target, options, signal);
    } finally {
        activeResolves -= 1;
        if (activeResolves === 0 && coreModule) coreModule.clearHeaderRegistry();
    }
}

export function resolve(target: ResolveTarget, options: ResolveOptions = {}): Promise<ResolvedMedia> {
    if (options.signal?.aborted) return Promise.reject(abortError());

    const key = cacheKey(target);
    const now = Date.now();
    const cached = cache.get(key);
    if (cached && now - cached.at < CACHE_TTL_MS) {
        if (options.onBatch) {
            const onBatch = options.onBatch;
            const result = cached.result;
            void Promise.resolve().then(() => {
                try {
                    onBatch({
                        sources: result.sources,
                        subtitles: result.subtitles,
                        final: true,
                        originalLanguage: result.originalLanguage,
                    });
                } catch {
                    // A listener's failure must not fail the cached answer.
                }
            });
        }
        return Promise.resolve(cached.result);
    }

    pruneCache(now);

    // Every caller shares one fan-out now: batch listeners register on the
    // shared request (2026-12-23), so a Detail prefetch and the player's
    // early start join the same scrape instead of running it twice.
    const shared = inflight.get(key);
    if (shared && !shared.controller.signal.aborted) return waitFor(shared, options.signal, options.onBatch);
    if (shared) inflight.delete(key);

    const controller = new AbortController();
    const created: SharedRequest = {
        controller,
        consumers: 0,
        promise: Promise.resolve(undefined as unknown as ResolvedMedia),
        listeners: new Set(),
        lastBatch: null,
    };
    if (options.onBatch) created.listeners.add(options.onBatch);
    const dispatch = (batch: SourceBatch) => {
        if (!batch.final) created.lastBatch = batch;
        for (const listener of [...created.listeners]) {
            try {
                listener(batch);
            } catch {
                // One listener's failure must not stop the fan-out.
            }
        }
    };
    created.promise = runResolve(target, { ...options, onBatch: dispatch }, controller.signal).finally(() => {
        if (inflight.get(key) === created) inflight.delete(key);
    });
    inflight.set(key, created);

    return waitFor(created, options.signal, options.onBatch);
}

export function clearEngineCache(): void {
    cache.clear();
    inflight.clear();
}

export { enginePlatform };
