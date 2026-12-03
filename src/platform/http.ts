import { Platform } from 'react-native';

import { type SwiftFetchContext } from './http.types';

const DEFAULT_TIMEOUT_MS = 8000;
/** The real transport, captured before the adapter replaces the global. */
const nativeFetch = globalThis.fetch.bind(globalThis);

interface MergedSignal {
    signal: AbortSignal;
    dispose(): void;
}

/** Merges the caller's signal with the timeout, removing listeners at the end. */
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

/**
 * Android (and any native) transport: React Native's fetch is not bound by
 * browser rules, so headers pass through unchanged. A per-request timeout is
 * always applied and the caller's signal is honoured.
 */
export async function swiftFetch(
    input: RequestInfo | URL,
    init: RequestInit = {},
    ctx: SwiftFetchContext = {},
): Promise<Response> {
    const timeoutMs = ctx.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const timeoutController = new AbortController();
    const timer = setTimeout(() => timeoutController.abort(new Error('TimeoutError')), timeoutMs);
    const merged = mergeSignals(init.signal, ctx.signal, timeoutController.signal);
    if (merged.signal.aborted) {
        clearTimeout(timer);
        merged.dispose();
        throw aborted();
    }
    try {
        return await nativeFetch(input, { ...init, signal: merged.signal });
    } finally {
        clearTimeout(timer);
        merged.dispose();
    }
}

/** Installed at boot so the portable core's bare `fetch` calls route here. */
let installed = false;

/** Installs once; `swiftFetch` uses the transport captured before the wrap. */
export function installHttpAdapter(): void {
    if (Platform.OS === 'web' || installed) return;
    installed = true;
    (globalThis as { fetch: typeof fetch }).fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
        swiftFetch(input, init)) as typeof fetch;
}
