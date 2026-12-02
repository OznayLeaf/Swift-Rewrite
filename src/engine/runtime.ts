import { Platform } from 'react-native';

import { installPolyfills } from './polyfills';
import { installHttpAdapter as installHttpNative } from '../platform/http';
import { installHttpAdapter as installHttpWeb } from '../platform/http.web';
import { ensureCrypto } from '../platform/crypto';
import { enginePlatform, allowedProviderIds, isSuitable, computeWebPlayable } from './capability';
import { qualityFromUrl, audioHints, dedupeKey, scoreSource } from './normalize';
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
    sources: { url: string; type: string; quality: string; streamable?: boolean; audioTracks?: { language: string }[]; subtitles?: { url: string; label: string; format: string }[]; provider?: { id: string; name: string } }[];
    subtitles: { url: string; label: string; format: string }[];
    diagnostics: { code: string; message: string }[];
}

const PROVIDER_TIMEOUT_MS = Platform.OS === 'web' ? 6000 : 8000;
const GLOBAL_BUDGET_MS = 12000;
const FIRST_BATCH_GRACE_MS = 700;
const CACHE_TTL_MS = 10 * 60 * 1000;
const CONCURRENCY = 8;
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
const inflight = new Map<string, Promise<ResolvedMedia>>();

let coreModule: CoreModule | null = null;
let corePromise: Promise<CoreModule> | null = null;

export interface SourceBatch {
    sources: StreamSource[];
    subtitles: SubtitleTrack[];
    final: boolean;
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

async function ensureCore(): Promise<CoreModule> {
    if (coreModule) return coreModule;
    if (corePromise) return corePromise;
    corePromise = (async () => {
        if (Platform.OS !== 'web') installPolyfills();
        if (Platform.OS === 'web') installHttpWeb();
        else installHttpNative();
        ensureCrypto();
        const mod = (await import('../../core/out/swift-core')) as unknown as CoreModule;
        coreModule = mod;
        return mod;
    })();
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

function linkAbort(parent?: AbortSignal): { signal: AbortSignal; abort: () => void } {
    const controller = new AbortController();
    if (parent) {
        if (parent.aborted) controller.abort(parent.reason);
        else parent.addEventListener('abort', () => controller.abort(parent.reason), { once: true });
    }
    return { signal: controller.signal, abort: () => controller.abort() };
}

function suitableSources(sources: StreamSource[], platform: ReturnType<typeof enginePlatform>): StreamSource[] {
    return sources.filter((source) => isSuitable(source, platform));
}

function normalizeProviderSources(
    core: CoreModule,
    provider: CoreProvider,
    result: CoreResult,
): { sources: StreamSource[]; subtitles: SubtitleTrack[] } {
    core.clearHeaderRegistry();
    // headers are recorded during the call; read after.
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
        const type = s.type === 'http' ? (extensionTypeLocal(url) as StreamSource['type']) : (s.type as StreamSource['type']);
        const progressive = type !== 'hls' && type !== 'dash';
        if (progressive && height >= 2160) continue;
        const headers = core.headersFor(s.url) ?? {};
        const source: StreamSource = {
            url,
            quality,
            type,
            streamable: s.streamable !== false,
            audio: audioHints(url, [s.quality ?? '']),
            label: String(s.quality ?? '').slice(0, 120),
            codec: '',
            heights: height ? [height] : [],
            audioCodecs: [],
            headers,
            webPlayable: computeWebPlayable(
                { url, quality, type, streamable: true, audio: [], label: '', codec: '', heights: [], audioCodecs: [], headers, webPlayable: false, provider: provider.id } as StreamSource,
                headers,
            ),
            provider: provider.id,
        };
        collected.push(source);
    }
    const subtitles: SubtitleTrack[] = (result.subtitles ?? []).map((sub) => ({
        url: sub.url,
        language: sub.label ?? '',
        label: sub.label ?? '',
    }));
    return { sources: collected, subtitles };
}

function extensionTypeLocal(url: string): string {
    const path = url.split(/[?#]/)[0]?.toLowerCase() ?? '';
    const extension = path.slice(path.lastIndexOf('.') + 1);
    switch (extension) {
        case 'm3u8':
            return 'hls';
        case 'mpd':
            return 'dash';
        case 'mkv':
            return 'mkv';
        case 'webm':
            return 'webm';
        case 'm4v':
        case 'mp4':
            return 'mp4';
        default:
            return 'http';
    }
}

export async function resolve(target: ResolveTarget, options: ResolveOptions = {}): Promise<ResolvedMedia> {
    const key = cacheKey(target);
    const cached = cache.get(key);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
        return cached.result;
    }
    const existing = inflight.get(key);
    if (existing) return existing;

    const promise = (async () => {
        const core = await ensureCore();
        const platform = enginePlatform();
        const allowed = new Set(allowedProviderIds(platform));
        const { signal: linkedSignal, abort } = linkAbort(options.signal);
        const startedAt = Date.now();

        // Fetch TMDb detail for the media object.
        let detail: Awaited<ReturnType<typeof tmdb.detail>> | null = null;
        try {
            detail = await tmdb.detail(target.kind, target.id);
        } catch {
            detail = null;
        }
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
            const suitable = suitableSources(allSources, platform);
            // rank
            const ranked = [...suitable].sort((a, b) => scoreSource(b) - scoreSource(a));
            const batchSources = ranked;
            const batchSubs = allSubtitles;
            options.onBatch({ sources: batchSources, subtitles: batchSubs, final });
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
            if (!provider.capabilities.supportedContentTypes.includes(media.type === 'movie' ? 'movies' : 'tv')) return;
            if (!allowed.has(provider.id)) return;
            if (isCircuitBroken(provider.id)) return;
            if (Date.now() - startedAt > GLOBAL_BUDGET_MS) return;

            const controller = new AbortController();
            linkedSignal.addEventListener('abort', () => controller.abort(), { once: true });
            const timeoutTimer = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);

            try {
                const call =
                    media.type === 'movie'
                        ? provider.getMovieSources(media)
                        : provider.getTVSources(media, target.season, target.episode);
                const result = await Promise.race([
                    call,
                    new Promise<never>((_, reject) => {
                        controller.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
                    }),
                ]);
                clearTimeout(timeoutTimer);
                const { sources, subtitles } = normalizeProviderSources(core, provider, result as CoreResult);
                // filter suitable
                const suitable = sources.filter((s) => isSuitable(s, platform));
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
                    const hasHighQuality = suitable.some((s) => {
                        const h = Number(s.quality.match(/\d{3,4}/)?.[0] ?? 0);
                        return h >= 720;
                    });
                    if (hasHighQuality || now - firstArrival >= FIRST_BATCH_GRACE_MS) {
                        emitFirstBatch(false);
                    }
                }
            } catch {
                clearTimeout(timeoutTimer);
                recordFailure(provider.id);
            }
        };

        // Concurrency pool.
        const ctors = core.providerClasses;
        const queue = [...ctors];
        const workers: Promise<void>[] = [];
        const runNext = async () => {
            while (queue.length > 0 && !linkedSignal.aborted) {
                if (Date.now() - startedAt > GLOBAL_BUDGET_MS) return;
                const Ctor = queue.shift();
                if (!Ctor) return;
                await runProvider(Ctor);
            }
        };
        for (let i = 0; i < Math.min(CONCURRENCY, ctors.length); i++) {
            workers.push(runNext());
        }
        await Promise.all(workers);

        // Final batch.
        // Dedupe by dedupeKey, keep best score.
        const unique = new Map<string, StreamSource>();
        for (const source of allSources) {
            const k = dedupeKey(source.url);
            const existing = unique.get(k);
            if (!existing || scoreSource(source) > scoreSource(existing)) {
                unique.set(k, source);
            }
        }
        const finalSources = [...unique.values()].sort((a, b) => scoreSource(b) - scoreSource(a));
        const result: ResolvedMedia = {
            sources: finalSources,
            subtitles: allSubtitles,
            originalLanguage: media.releaseYear ? '' : '',
        };
        // Fetch original language? skip for now; could call tmdb detail but already have.
        // Try to get original language from detail? tmdb detail doesn't include original_language in our model. Leave empty.

        if (!firstBatchEmitted) {
            emitFirstBatch(true);
        } else if (options.onBatch) {
            options.onBatch({ sources: finalSources, subtitles: allSubtitles, final: true });
        }

        cache.set(key, { at: Date.now(), result });
        inflight.delete(key);
        abort();
        return result;
    })();

    inflight.set(key, promise);
    promise.catch(() => inflight.delete(key));
    return promise;
}

export function clearEngineCache(): void {
    cache.clear();
    inflight.clear();
}

// Re-export engine platform for convenience.
export { enginePlatform };
