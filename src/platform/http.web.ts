import { type SwiftFetchContext } from './http.types';

const DEFAULT_TIMEOUT_MS = 6000;

const SAFE_HEADERS = new Set(['accept', 'accept-language', 'content-type', 'range']);

export const droppedHeaders: string[] = [];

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
        } else {
            droppedHeaders.push(name);
        }
    }
    return out;
}

function mergeSignals(...signals: (AbortSignal | undefined | null)[]): AbortSignal {
    const controller = new AbortController();
    for (const signal of signals) {
        if (!signal) continue;
        if (signal.aborted) {
            controller.abort(signal.reason);
            return controller.signal;
        }
        signal.addEventListener('abort', () => controller.abort(signal.reason), { once: true });
    }
    return controller.signal;
}

export async function swiftFetch(
    input: RequestInfo | URL,
    init: RequestInit = {},
    ctx: SwiftFetchContext = {},
): Promise<Response> {
    const timeoutMs = ctx.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const timeoutController = new AbortController();
    const timer = setTimeout(() => timeoutController.abort(new Error('TimeoutError')), timeoutMs);
    const signal = mergeSignals(init.signal, ctx.signal, timeoutController.signal);
    const filtered = filterHeaders(init.headers);
    try {
        return await fetch(input, {
            ...init,
            headers: filtered,
            mode: 'cors',
            credentials: 'omit',
            referrerPolicy: 'no-referrer',
            signal,
        });
    } catch (error) {
        // A TypeError from fetch means the request never produced a response.
        // Decide offline vs cors/blocked with a control probe to TMDb when online.
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            throw new Error('offline');
        }
        throw error instanceof Error ? error : new Error(String(error));
    } finally {
        clearTimeout(timer);
    }
}

export function installHttpAdapter(): void {
    const original = globalThis.fetch;
    (globalThis as { fetch: typeof fetch }).fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
        swiftFetch(input, init)) as typeof fetch;
    void original;
}