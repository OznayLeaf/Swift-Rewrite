import { proxyProviderRequest, shouldProxyDiscovery } from '../engine/gateway';
import { type SwiftFetchContext } from './http.types';

const DEFAULT_TIMEOUT_MS = 6000;
/** The real transport, captured before the adapter replaces the global. */
const nativeFetch = globalThis.fetch.bind(globalThis);

// `authorization` belongs here because the TMDb client shares this transport:
// stripping it after the engine first loaded made every later catalogue request
// fail, which is what the blank Detail page exposed.
const SAFE_HEADERS = new Set(['accept', 'accept-language', 'authorization', 'content-type', 'range']);

function filterHeaders(headers: HeadersInit | undefined): HeadersInit {
    if (!headers) return {};
    const out: Record<string, string> = {};
    const source =
        headers instanceof Headers
            ? Object.fromEntries(headers.entries())
            : Array.isArray(headers)
              ? Object.fromEntries(headers)
              : (headers as Record<string, string>);
    for (const [name, value] of Object.entries(source)) {
        if (SAFE_HEADERS.has(name.toLowerCase())) {
            out[name] = String(value);
        }
    }
    return out;
}

interface MergedSignal {
    signal: AbortSignal;
    dispose(): void;
}

/**
 * Merges the caller's signal with the timeout. The listeners are removed when
 * the request ends: a long-lived player signal would otherwise collect one
 * listener for every request it made.
 */
function mergeSignals(...signals: (AbortSignal | undefined | null)[]): MergedSignal {
    const controller = new AbortController();
    const listeners: { signal: AbortSignal; listener: () => void }[] = [];
    for (const signal of signals) {
        if (!signal) continue;
        if (signal.aborted) {
            controller.abort(signal.reason);
            break;
        }
        const listener = () => controller.abort(signal.reason);
        signal.addEventListener('abort', listener, { once: true });
        listeners.push({ signal, listener });
    }
    return {
        signal: controller.signal,
        dispose: () => {
            for (const entry of listeners) entry.signal.removeEventListener('abort', entry.listener);
            listeners.length = 0;
        },
    };
}

function aborted(): Error {
    const error = new Error('The request was cancelled');
    error.name = 'AbortError';
    return error;
}

export async function swiftFetch(
    input: RequestInfo | URL,
    init: RequestInit = {},
    ctx: SwiftFetchContext = {},
): Promise<Response> {
    const timeoutMs = ctx.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const timeoutController = new AbortController();
    const timer = setTimeout(() => timeoutController.abort(new Error('TimeoutError')), timeoutMs);
    const merged = mergeSignals(init.signal, ctx.signal, timeoutController.signal);
    const filtered = filterHeaders(init.headers);
    if (merged.signal.aborted) {
        clearTimeout(timer);
        merged.dispose();
        throw aborted();
    }
    // Discovery for the few providers the gateway allowlists goes through one
    // Node service instead of a cross-origin fetch the page cannot read (16.9).
    // With no gateway URL this returns undefined and the old path runs.
    const inputUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const gatewayProvider = shouldProxyDiscovery(inputUrl);
    if (gatewayProvider) {
        try {
            return await proxyProviderRequest(input, init, gatewayProvider, {
                fetch: nativeFetch,
                signal: merged.signal,
            });
        } finally {
            clearTimeout(timer);
            merged.dispose();
        }
    }
    try {
        return await nativeFetch(input, {
            ...init,
            headers: filtered,
            mode: 'cors',
            credentials: 'omit',
            referrerPolicy: 'no-referrer',
            signal: merged.signal,
        });
    } catch (error) {
        // A TypeError from fetch means the request never produced a response.
        // A hidden tab is the one case the app can name without guessing.
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            throw new Error('offline');
        }
        throw error instanceof Error ? error : new Error(String(error));
    } finally {
        clearTimeout(timer);
        merged.dispose();
    }
}

let installed = false;

/**
 * Installs the adapter once. `swiftFetch` calls the transport captured at
 * module load, never `globalThis.fetch`, so wrapping the global cannot recurse
 * into the wrapper (the previous version did exactly that, and the resulting
 * stack overflow surfaced as "Can't reach TMDb" on Detail).
 */
export function installHttpAdapter(): void {
    if (installed) return;
    installed = true;
    (globalThis as { fetch: typeof fetch }).fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
        swiftFetch(input, init)) as typeof fetch;
}
