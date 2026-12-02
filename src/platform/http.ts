import { Platform } from 'react-native';

import { type SwiftFetchContext } from './http.types';

const DEFAULT_TIMEOUT_MS = 8000;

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
    const signal = mergeSignals(init.signal, ctx.signal, timeoutController.signal);
    try {
        return await fetch(input, { ...init, signal });
    } finally {
        clearTimeout(timer);
    }
}

/** Installed at boot so the portable core's bare `fetch` calls route here. */
export function installHttpAdapter(): void {
    if (Platform.OS === 'web') return;
    const original = globalThis.fetch;
    (globalThis as { fetch: typeof fetch }).fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
        swiftFetch(input, init)) as typeof fetch;
    void original;
}
