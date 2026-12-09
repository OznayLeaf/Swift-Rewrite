/**
 * The web gateway client (architecture.md 16.9).
 *
 * Android keeps direct networking. On the web only, the providers named in
 * `shared/gateway-providers.json` use one small Node service for the two things
 * a page cannot do: read a CORS-closed discovery endpoint, and fetch a stream
 * that requires a forbidden Referer/User-Agent. Media is never proxied when the
 * CDN already allows the browser (VixSrc), and nothing is signed unless the
 * provider's own media hosts are allowlisted on the server.
 *
 * If `GATEWAY_URL` is empty the module is inert: discovery goes direct (the old
 * behaviour) and none of the gateway providers is enabled, so the app states
 * the limit instead of pretending a source exists.
 */

import providersFile from '../../shared/gateway-providers.json';
import type { StreamSource, SubtitleTrack } from '../data/models';

/**
 * Build-time configuration, inlined by Expo/Metro. It is intentionally read
 * here rather than through `expo-constants`: this module is also reached from
 * the web HTTP adapter, and keeping it free of native config imports lets the
 * platform tests run without an Expo runtime.
 */
function configuredGateway(): string {
    const raw =
        typeof process !== 'undefined' && process.env ? process.env.EXPO_PUBLIC_SWIFT_GATEWAY_URL : undefined;
    return typeof raw === 'string' ? raw.trim().replace(/\/+$/, '') : '';
}

const GATEWAY_URL = configuredGateway();

export interface GatewayProvider {
    id: string;
    name: string;
    webEnabled: boolean;
    relayMedia: boolean;
    directMedia: boolean;
    discoveryHosts: string[];
    mediaHosts: string[];
}

interface ProviderFile {
    providers: GatewayProvider[];
}

const providers = (providersFile as ProviderFile).providers.filter((provider) => provider.webEnabled === true);

const DISCOVERY = new Map<string, GatewayProvider>();
for (const provider of providers) {
    for (const host of provider.discoveryHosts) DISCOVERY.set(host.toLowerCase(), provider);
}

export function gatewayBase(): string {
    return GATEWAY_URL.replace(/\/+$/, '');
}

export function gatewayEnabled(): boolean {
    return gatewayBase().length > 0;
}

export function gatewayProviders(): readonly GatewayProvider[] {
    return providers;
}

export function gatewayProvider(id: string): GatewayProvider | undefined {
    return providers.find((provider) => provider.id === id);
}

/** Only enabled providers, and only when a backend URL is configured. */
export function gatewayProviderIds(): string[] {
    return gatewayEnabled() ? providers.map((provider) => provider.id) : [];
}

export function hostMatches(host: string, patterns: readonly string[]): boolean {
    const name = host.trim().toLowerCase().replace(/\.$/, '');
    if (!name) return false;
    for (const raw of patterns) {
        const pattern = raw.trim().toLowerCase().replace(/\.$/, '');
        if (!pattern) continue;
        if (pattern.startsWith('*.')) {
            const suffix = pattern.slice(1);
            if (name.endsWith(suffix) && name.length > suffix.length) return true;
        } else if (name === pattern) {
            return true;
        }
    }
    return false;
}

export function providerForUrl(url: string): GatewayProvider | undefined {
    let parsed: URL;
    try {
        parsed = new URL(url);
    } catch {
        return undefined;
    }
    return DISCOVERY.get(parsed.hostname.toLowerCase());
}

/** The transport asks this before every provider request. */
export function shouldProxyDiscovery(url: string): GatewayProvider | undefined {
    if (!gatewayEnabled()) return undefined;
    return providerForUrl(url);
}

function headerValue(headers: HeadersInit | undefined, wanted: string): string | undefined {
    if (!headers) return undefined;
    if (headers instanceof Headers) return headers.get(wanted) ?? undefined;
    const entries = Array.isArray(headers) ? headers : Object.entries(headers);
    for (const [name, value] of entries) {
        if (name.toLowerCase() === wanted) return String(value);
    }
    return undefined;
}

function requestUrl(input: RequestInfo | URL): string {
    if (typeof input === 'string') return input;
    if (input instanceof URL) return input.href;
    return input.url;
}

const FORWARDED = ['content-type', 'content-disposition', 'accept-ranges', 'etag', 'last-modified'];

/**
 * Sends one provider request through the gateway and rebuilds the `Response`
 * the core expects, including `response.url` (the adapters resolve relative
 * redirects against it).
 */
export async function proxyProviderRequest(
    input: RequestInfo | URL,
    init: RequestInit,
    provider: GatewayProvider,
    context: { fetch: typeof fetch; signal?: AbortSignal },
): Promise<Response> {
    const url = requestUrl(input);
    const method = String(init.method ?? 'GET').toUpperCase();
    let body: string | undefined;
    if (init.body !== undefined && init.body !== null) {
        if (typeof init.body === 'string') body = init.body;
        else if (init.body instanceof URLSearchParams) body = init.body.toString();
        else throw new Error('Gateway cannot forward this request body');
    }
    const payload = JSON.stringify({
        provider: provider.id,
        url,
        method,
        body,
        contentType: headerValue(init.headers, 'content-type'),
    });
    const response = await context.fetch(`${gatewayBase()}/api/proxy`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: payload,
        mode: 'cors',
        credentials: 'omit',
        ...(context.signal ? { signal: context.signal } : {}),
    });
    const text = method === 'HEAD' ? '' : await response.text();
    const headers = new Headers();
    for (const name of FORWARDED) {
        const value = response.headers.get(name);
        if (value !== null) headers.set(name, value);
    }
    const upstreamStatus = Number(response.headers.get('x-swift-status') ?? response.status);
    const status = Number.isFinite(upstreamStatus) && upstreamStatus >= 200 ? upstreamStatus : response.status;
    const rebuilt = new Response(status === 204 || status === 205 || status === 304 ? null : text, {
        status,
        headers,
    });
    const finalUrl = response.headers.get('x-swift-final-url');
    if (finalUrl) {
        try {
            Object.defineProperty(rebuilt, 'url', { value: decodeURI(finalUrl), configurable: true });
        } catch {
            // A Response whose url cannot be patched keeps the requested URL.
        }
    }
    return rebuilt;
}

async function signOne(provider: string, url: string, signal?: AbortSignal): Promise<string> {
    const response = await fetch(`${gatewayBase()}/api/media/sign`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ provider, url }),
        ...(signal ? { signal } : {}),
    });
    if (!response.ok) throw new Error(`gateway sign ${response.status}`);
    const data = (await response.json()) as { url?: unknown };
    if (typeof data.url !== 'string' || !data.url) throw new Error('gateway sign returned no url');
    return data.url;
}

async function signSubtitle(provider: string, url: string, signal?: AbortSignal): Promise<string> {
    return signOne(provider, url, signal);
}

/**
 * Called once per provider result, before suitability filtering. Relays only
 * the providers whose allowlist says so; direct media keeps its URL but drops
 * the headers a browser cannot send. A signing failure marks the source
 * unplayable rather than pretending it will work.
 */
export async function prepareGatewayMedia(
    providerId: string,
    sources: StreamSource[],
    subtitles: SubtitleTrack[],
    signal?: AbortSignal,
): Promise<{ sources: StreamSource[]; subtitles: SubtitleTrack[] }> {
    const provider = gatewayProvider(providerId);
    if (!provider) return { sources, subtitles };
    const enabled = gatewayEnabled();

    const preparedSources = await Promise.all(
        sources.map(async (source): Promise<StreamSource> => {
            const adaptive = source.type === 'hls' || source.type === 'mp4';
            const https = /^https:\/\//i.test(source.url);
            if (!adaptive || !https) return { ...source, webPlayable: false };
            if (provider.relayMedia) {
                if (!enabled) return { ...source, webPlayable: false };
                try {
                    const url = await signOne(provider.id, source.url, signal);
                    return { ...source, url, headers: {}, webPlayable: true };
                } catch {
                    return { ...source, headers: {}, webPlayable: false };
                }
            }
            if (provider.directMedia) {
                // hls.js cannot send the provider's Referer, but the measured
                // stream host is CORS-open, so the bare URL is the right one.
                return { ...source, headers: {}, webPlayable: true };
            }
            return { ...source, webPlayable: false };
        }),
    );

    if (!provider.relayMedia || !enabled) return { sources: preparedSources, subtitles };

    const preparedSubtitles = (
        await Promise.all(
            subtitles.map(async (track): Promise<SubtitleTrack | null> => {
                if (!/^https?:\/\//i.test(track.url)) return track;
                try {
                    const url = await signSubtitle(provider.id, track.url, signal);
                    return { ...track, url };
                } catch {
                    // A caption track that cannot be relayed is omitted, not
                    // handed to the player as a cross-origin fetch.
                    return null;
                }
            }),
        )
    ).filter((track): track is SubtitleTrack => track !== null);

    return { sources: preparedSources, subtitles: preparedSubtitles };
}
