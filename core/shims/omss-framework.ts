/**
 * Build-time replacement for `@omss/framework` (architecture.md 16.3).
 *
 * The real package is a Fastify + ioredis server. Providers only need
 * `BaseProvider`, its types, and the proxy helpers, so this shim keeps exactly
 * that surface and drops the server layer.
 *
 * `createProxyUrl(url, headers)` is reimplemented to return the URL **untouched**
 * and record the headers the provider asked for in `headerRegistry`. The runtime
 * attaches those headers to the resulting source instead of routing the stream
 * through a server proxy (16.5).
 */

export type SourceType = 'hls' | 'dash' | 'http' | 'mp4' | 'mkv' | 'webm' | 'embed';
export type SubtitleFormat = 'vtt' | 'srt' | 'ass' | 'ssa' | 'ttml';

export interface Subtitle {
    url: string;
    label: string;
    format: SubtitleFormat;
}

export interface AudioTrack {
    language: string;
    label: string;
}

export interface ProviderRef {
    id: string;
    name: string;
}

export interface Source {
    url: string;
    type: SourceType;
    quality: string;
    audioTracks: AudioTrack[];
    provider: ProviderRef;
    streamable?: boolean;
}

export interface Diagnostic {
    code: string;
    message: string;
    field: string;
    severity: 'info' | 'warning' | 'error';
}

export interface ProviderResult {
    sources: Source[];
    subtitles: Subtitle[];
    diagnostics: Diagnostic[];
}

export interface ProviderCapabilities {
    supportedContentTypes: Array<'movies' | 'tv' | 'sub'>;
}

export interface ProviderMediaObject {
    type: 'movie' | 'tv';
    tmdbId: string;
    s?: number;
    e?: number;
    releaseYear: string;
    imdbId: string;
    title: string;
}

export interface ProxyData {
    url: string;
    headers?: Record<string, string>;
}

export interface ProxyConfig {
    baseUrl?: string;
    host?: string;
    port?: number;
    protocol?: 'http' | 'https';
    proxyConfig?: { knownThirdPartyProxies?: Record<string, string[]> };
}

/** Headers a provider asked for, keyed by the exact stream URL it returned. */
const headerRegistry = new Map<string, Record<string, string>>();

export function headersFor(url: string): Record<string, string> | undefined {
    return headerRegistry.get(url);
}

export function headerRegistryEntries(): Array<[string, Record<string, string>]> {
    return [...headerRegistry.entries()];
}

export function clearHeaderRegistry(): void {
    headerRegistry.clear();
}

/** Every header name any provider recorded, for the capability matrix. */
export function recordedHeaderNames(): string[] {
    const names = new Set<string>();
    for (const headers of headerRegistry.values()) {
        for (const name of Object.keys(headers)) names.add(name.toLowerCase());
    }
    return [...names].sort();
}

class ProviderLogger {
    constructor(
        private readonly providerId: string,
        private readonly providerName: string,
    ) {}

    private prefix(): string {
        return `[${this.providerName}] [${this.providerId}]`;
    }

    log(message: string): void {
        void message;
        void this.prefix();
    }
    info(message: string): void {
        void message;
    }
    warn(message: string): void {
        void message;
    }
    error(message: string, error?: unknown): void {
        void message;
        void error;
    }
    debug(message: string, data?: unknown): void {
        void message;
        void data;
    }
    success(message: string): void {
        void message;
    }
}

export abstract class BaseProvider {
    abstract readonly id: string;
    abstract readonly name: string;
    abstract readonly enabled: boolean;
    abstract readonly BASE_URL: string;
    abstract readonly HEADERS: Record<string, string>;
    abstract readonly capabilities: ProviderCapabilities;

    private static proxyConfig: ProxyConfig = {};
    private static globalProxyConfig: ProxyConfig['proxyConfig'] | null = null;
    private logger: ProviderLogger | null = null;

    /** Same shape as the framework's lazy `protected get console`. */
    protected get console(): ProviderLogger {
        if (!this.logger) this.logger = new ProviderLogger(this.id, this.name);
        return this.logger;
    }

    static setProxyConfig(config: ProxyConfig): void {
        BaseProvider.proxyConfig = config;
    }

    static setGlobalProxyConfig(config: NonNullable<ProxyConfig['proxyConfig']>): void {
        BaseProvider.globalProxyConfig = config;
    }

    static getProxyBaseUrl(): string {
        return '';
    }

    abstract getMovieSources(media: ProviderMediaObject): Promise<ProviderResult>;
    abstract getTVSources(media: ProviderMediaObject): Promise<ProviderResult>;

    async healthCheck(): Promise<boolean> {
        return this.enabled;
    }

    /**
     * There is no proxy. Keep the URL and remember the headers it needs, so the
     * player can send them itself (Android) or the source can be filtered out
     * when the browser cannot send them (web, 16.5).
     */
    createProxyUrl(url: string, headers?: Record<string, string>): string {
        const cleanUrl = this.cleanThirdPartyProxy(url);
        if (headers && Object.keys(headers).length > 0) {
            headerRegistry.set(cleanUrl, { ...headers });
        }
        return cleanUrl;
    }

    protected createRelativeProxyUrl(url: string, headers?: Record<string, string>): string {
        return this.createProxyUrl(url, headers);
    }

    protected inferQuality(filename: string): string {
        const patterns: Array<{ re: RegExp; quality: string }> = [
            { re: /2160p|4k/i, quality: '2160p' },
            { re: /1080p/i, quality: '1080p' },
            { re: /720p/i, quality: '720p' },
            { re: /480p/i, quality: '480p' },
            { re: /360p/i, quality: '360p' },
        ];
        for (const { re, quality } of patterns) {
            if (re.test(filename)) return quality;
        }
        return 'unknown';
    }

    protected inferType(url: string): string {
        if (url.includes('.m3u8')) return 'hls';
        if (url.includes('.mpd')) return 'dash';
        if (url.includes('.mp4')) return 'mp4';
        if (url.includes('.mkv')) return 'mkv';
        if (url.includes('.webm')) return 'webm';
        return 'embed';
    }

    protected supportsContentType(type: 'movies' | 'tv' | 'sub'): boolean {
        return this.capabilities.supportedContentTypes.includes(type);
    }

    /** Ported from the framework unchanged; a no-op when no proxy config exists. */
    private cleanThirdPartyProxy(proxyUrl: string): string {
        const config = BaseProvider.globalProxyConfig;
        if (!config) return proxyUrl;
        try {
            const origin = new URL(proxyUrl).origin.toLowerCase();
            const patterns = [
                ...(config.knownThirdPartyProxies?.[origin] ?? []),
                ...(config.knownThirdPartyProxies?.['*'] ?? []),
            ];
            for (const pattern of patterns) {
                const match = proxyUrl.match(new RegExp(pattern));
                if (!match || !match[1]) continue;
                let extracted = match[1];
                for (let i = 0; i < 5 && extracted.includes('%'); i++) {
                    try {
                        extracted = decodeURIComponent(extracted);
                    } catch {
                        break;
                    }
                }
                if (!/^https?:\/\//i.test(extracted)) extracted = `https://${extracted}`;
                return extracted;
            }
            const fromQuery = new URLSearchParams(new URL(proxyUrl).search).get('url');
            if (fromQuery) return decodeURIComponent(fromQuery);
            return proxyUrl;
        } catch {
            return proxyUrl;
        }
    }
}
