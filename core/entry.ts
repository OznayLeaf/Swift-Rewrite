/**
 * Entry point of the portable CinePro core (architecture.md 16.3).
 *
 * Exports the audited provider set plus the small runtime surface the app needs.
 * The fan-out here (`probeProviders`) is **spike-only**: Phase 7 replaces it with
 * `src/engine/runtime.ts` (first-batch emit, cancellation, circuit breaker).
 */

// Must stay first: installs crypto.subtle before any provider module evaluates.
import './shims/install.js';

import { providerClasses as generatedProviders } from './.build/providers.generated.js';
import {
    headersFor,
    recordedHeaderNames,
    clearHeaderRegistry,
    type ProviderMediaObject,
    type ProviderResult,
    type ProviderCapabilities,
} from './shims/omss-framework.js';

export { headersFor, recordedHeaderNames, clearHeaderRegistry };
export { subtleMode } from './shims/install.js';
export type { ProviderMediaObject, ProviderResult, ProviderCapabilities };

export interface ProviderInstance {
    id: string;
    name: string;
    enabled: boolean;
    BASE_URL: string;
    capabilities: ProviderCapabilities;
    getMovieSources(media: ProviderMediaObject): Promise<ProviderResult>;
    getTVSources(media: ProviderMediaObject): Promise<ProviderResult>;
}

export interface ProviderCtor {
    new (): ProviderInstance;
}

export const providerClasses = generatedProviders as unknown as ProviderCtor[];

export interface ProbeMedia extends ProviderMediaObject {}

export type ErrorClass = 'timeout' | 'network' | 'http' | 'parse' | 'crypto' | 'other';

export interface ProbeSource {
    host: string;
    type: string;
    quality: string;
    streamable: boolean;
    needsHeaders: boolean;
}

export interface ProviderProbe {
    id: string;
    name: string;
    enabled: boolean;
    supported: boolean;
    ok: boolean;
    ms: number;
    errorClass: ErrorClass | null;
    error: string | null;
    diagnostics: string[];
    sources: number;
    subtitles: number;
    headers: string[];
    sample: ProbeSource[];
}

class TimeoutError extends Error {
    constructor(ms: number) {
        super(`timed out after ${ms} ms`);
        this.name = 'TimeoutError';
    }
}

export function classifyError(error: unknown): ErrorClass {
    const err = error as { name?: string; message?: string } | null;
    const name = err?.name ?? '';
    const message = err?.message ?? String(error);
    if (name === 'TimeoutError' || name === 'AbortError') return 'timeout';
    if (name === 'SyntaxError' || /JSON|Unexpected token/i.test(message)) return 'parse';
    if (/HTTP\s+\d{3}|status\s+\d{3}/i.test(message)) return 'http';
    if (name === 'TypeError' || /Network request failed|Failed to fetch|CORS/i.test(message)) return 'network';
    if (/crypto|subtle|decrypt|decipher/i.test(message)) return 'crypto';
    return 'other';
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(new TimeoutError(ms)), ms);
        promise.then(
            (value) => {
                clearTimeout(timer);
                resolve(value);
            },
            (error: unknown) => {
                clearTimeout(timer);
                reject(error);
            },
        );
    });
}

/** Host only: stream URLs are signed and must never be logged or stored. */
function hostOf(url: string): string {
    try {
        return new URL(url).host;
    } catch {
        return 'invalid-url';
    }
}

export interface ProbeOptions {
    timeoutMs?: number;
}

/** A source with its URL and the headers it needs. Host-side only (§16.5). */
export interface ResolvedSource {
    url: string;
    type: string;
    quality: string;
    headers: Record<string, string>;
}

export interface ResolvedProvider {
    id: string;
    name: string;
    ok: boolean;
    ms: number;
    errorClass: ErrorClass | null;
    error: string | null;
    sources: ResolvedSource[];
}

/**
 * Runs the providers and returns the stream URLs with the headers each one needs.
 *
 * `probeProviders` deliberately reports only hosts: a signed URL must not end up
 * in a log or a screenshot. Verifying a stream, playing it and handing it to the
 * player all need the URL, so this variant exists for the spike harnesses — the
 * stream verification script, the playback screen — and is not part of the app's
 * runtime surface (§16.5 keeps the URL on the device).
 */
export async function resolveSources(
    media: ProbeMedia,
    options: ProbeOptions = {},
): Promise<ResolvedProvider[]> {
    const timeoutMs = options.timeoutMs ?? 8000;
    clearHeaderRegistry();

    return Promise.all(
        providerClasses.map(async (Ctor): Promise<ResolvedProvider> => {
            const startedAt = Date.now();
            const base: ResolvedProvider = {
                id: Ctor.name,
                name: Ctor.name,
                ok: false,
                ms: 0,
                errorClass: null,
                error: null,
                sources: [],
            };
            try {
                const provider = new Ctor();
                const supported = provider.capabilities.supportedContentTypes.includes(
                    media.type === 'movie' ? 'movies' : 'tv',
                );
                if (!provider.enabled || !supported) return { ...base, id: provider.id, name: provider.name };

                const call =
                    media.type === 'movie'
                        ? provider.getMovieSources(media)
                        : provider.getTVSources(media);
                const result = await withTimeout(call, timeoutMs);
                const sources: ResolvedSource[] = [];
                for (const source of result?.sources ?? []) {
                    sources.push({
                        url: source.url,
                        type: source.type,
                        quality: source.quality,
                        headers: headersFor(source.url) ?? {},
                    });
                }
                return {
                    ...base,
                    id: provider.id,
                    name: provider.name,
                    ok: sources.length > 0,
                    ms: Date.now() - startedAt,
                    sources,
                    error:
                        sources.length === 0
                            ? ((result?.diagnostics ?? [])[0]?.message ?? 'no sources')
                            : null,
                };
            } catch (error) {
                return {
                    ...base,
                    ms: Date.now() - startedAt,
                    errorClass: classifyError(error),
                    error: String((error as Error)?.message ?? error).slice(0, 200),
                };
            }
        }),
    );
}

/**
 * Runs every provider once for one media object and reports what happened.
 * Concurrency is unbounded on purpose: the spike measures the worst case.
 */
export async function probeProviders(media: ProbeMedia, options: ProbeOptions = {}): Promise<ProviderProbe[]> {
    const timeoutMs = options.timeoutMs ?? 8000;
    clearHeaderRegistry();

    const runs = providerClasses.map(async (Ctor): Promise<ProviderProbe> => {
        const startedAt = Date.now();
        let provider: ProviderInstance;
        try {
            provider = new Ctor();
        } catch (error) {
            return {
                id: Ctor.name,
                name: Ctor.name,
                enabled: false,
                supported: false,
                ok: false,
                ms: 0,
                errorClass: classifyError(error),
                error: String((error as Error)?.message ?? error),
                diagnostics: [],
                sources: 0,
                subtitles: 0,
                headers: [],
                sample: [],
            };
        }

        const supported = provider.capabilities.supportedContentTypes.includes(
            media.type === 'movie' ? 'movies' : 'tv',
        );
        const base: ProviderProbe = {
            id: provider.id,
            name: provider.name,
            enabled: provider.enabled,
            supported,
            ok: false,
            ms: 0,
            errorClass: null,
            error: null,
            diagnostics: [],
            sources: 0,
            subtitles: 0,
            headers: [],
            sample: [],
        };

        if (!provider.enabled || !supported) return base;

        try {
            const call =
                media.type === 'movie'
                    ? provider.getMovieSources(media)
                    : provider.getTVSources(media);
            const result = await withTimeout(call, timeoutMs);
            const sources = result?.sources ?? [];
            // Providers swallow their own failures into diagnostics, so they are
            // the only evidence of *why* a provider produced nothing.
            const diagnostics = (result?.diagnostics ?? []).map((d) => `${d.code}: ${d.message}`.slice(0, 200));
            const headers = new Set<string>();
            const sample: ProbeSource[] = [];
            for (const source of sources.slice(0, 4)) {
                const recorded = headersFor(source.url);
                const names = recorded ? Object.keys(recorded).map((n) => n.toLowerCase()) : [];
                for (const name of names) headers.add(name);
                sample.push({
                    host: hostOf(source.url),
                    type: source.type,
                    quality: source.quality,
                    streamable: source.streamable !== false,
                    needsHeaders: names.length > 0,
                });
            }
            return {
                ...base,
                ok: sources.length > 0,
                ms: Date.now() - startedAt,
                sources: sources.length,
                subtitles: result?.subtitles?.length ?? 0,
                headers: [...headers].sort(),
                sample,
                diagnostics,
                error: sources.length === 0 ? (diagnostics[0] ?? 'no sources') : null,
            };
        } catch (error) {
            const errorClass = classifyError(error);
            return {
                ...base,
                ms: Date.now() - startedAt,
                errorClass,
                error: String((error as Error)?.message ?? error).slice(0, 200),
                diagnostics: [],
            };
        }
    });

    return Promise.all(runs);
}
