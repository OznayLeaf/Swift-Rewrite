/**
 * Hand-written types for the generated bundle (core/out/swift-core.js).
 * Keep in step with core/entry.ts; the build overwrites only the .js.
 */

export interface ProviderMediaObject {
    type: 'movie' | 'tv';
    tmdbId: string;
    s?: number;
    e?: number;
    releaseYear: string;
    imdbId: string;
    title: string;
}

export interface ProviderResult {
    sources: Array<{ url: string; type: string; quality: string; streamable?: boolean }>;
    subtitles: Array<{ url: string; label: string; format: string }>;
    diagnostics: Array<{ code: string; message: string; field: string; severity: string }>;
}

export interface ProviderCapabilities {
    supportedContentTypes: Array<'movies' | 'tv' | 'sub'>;
}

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

export interface ProbeOptions {
    timeoutMs?: number;
}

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

export declare const providerClasses: ProviderCtor[];
export declare const subtleMode: 'native' | 'lite';
export declare function probeProviders(
    media: ProviderMediaObject,
    options?: ProbeOptions,
): Promise<ProviderProbe[]>;
export declare function resolveSources(
    media: ProviderMediaObject,
    options?: ProbeOptions,
): Promise<ResolvedProvider[]>;
export declare function classifyError(error: unknown): ErrorClass;
export declare function headersFor(url: string): Record<string, string> | undefined;
export declare function recordedHeaderNames(): string[];
export declare function clearHeaderRegistry(): void;
