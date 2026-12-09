/**
 * The only outbound transport. Redirects are followed by hand so every hop can
 * be validated, the body is bounded for playlists, and timeouts abort the
 * socket rather than leaving it hanging. No cookies, no authorization and no
 * client-supplied header ever reach a provider.
 */

import { GatewayError, errors } from './errors.mjs';

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

function combine(signal, timeoutMs) {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
        timedOut = true;
        controller.abort(new Error('TimeoutError'));
    }, timeoutMs);
    const onAbort = () => controller.abort(signal?.reason);
    if (signal) {
        if (signal.aborted) onAbort();
        else signal.addEventListener('abort', onAbort, { once: true });
    }
    return {
        signal: controller.signal,
        timedOut: () => timedOut,
        dispose: () => {
            clearTimeout(timer);
            signal?.removeEventListener('abort', onAbort);
        },
    };
}

/**
 * @param {string} startUrl
 * @param {{
 *   method?: string, headers?: Record<string,string>, body?: string|Uint8Array,
 *   signal?: AbortSignal, fetchImpl?: typeof fetch, maxRedirects?: number,
 *   timeoutMs?: number, validate: (url: string) => Promise<URL>
 * }} options
 * @returns {Promise<{ response: Response, finalUrl: string }>}
 */
export async function fetchWithRedirects(startUrl, options) {
    const {
        method = 'GET',
        headers = {},
        body,
        signal,
        fetchImpl = globalThis.fetch,
        maxRedirects = 5,
        timeoutMs = 15000,
        validate,
    } = options;
    let current = String(startUrl);
    let currentMethod = method.toUpperCase();
    let currentBody = body;
    const requestHeaders = { ...headers };
    // Compression makes Content-Length lie about the decoded body; identity is
    // also what every provider adapter expects.
    requestHeaders['Accept-Encoding'] = requestHeaders['Accept-Encoding'] ?? 'identity';

    for (let hop = 0; hop <= maxRedirects; hop += 1) {
        await validate(current);
        const abort = combine(signal, timeoutMs);
        let response;
        try {
            response = await fetchImpl(current, {
                method: currentMethod,
                headers: requestHeaders,
                body: currentMethod === 'GET' || currentMethod === 'HEAD' ? undefined : currentBody,
                redirect: 'manual',
                signal: abort.signal,
            });
        } catch (error) {
            if (abort.timedOut()) throw errors.timeout();
            if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : errors.timeout('Request cancelled');
            if (error instanceof GatewayError) throw error;
            throw errors.upstream();
        } finally {
            abort.dispose();
        }

        if (response.status >= 200 && response.status < 400 && !REDIRECTS.has(response.status)) {
            return { response, finalUrl: current };
        }

        if (REDIRECTS.has(response.status)) {
            const location = response.headers.get('location');
            if (!location) throw errors.upstream('Upstream redirect had no Location');
            if (hop === maxRedirects) throw errors.upstream('Too many redirects');
            let next;
            try {
                next = new URL(location, current).toString();
            } catch {
                throw errors.upstream('Upstream redirect was invalid');
            }
            // Free the redirect body before the next hop.
            try {
                await response.body?.cancel();
            } catch {
                // A body that is already gone is not an error.
            }
            if (response.status === 303 || ((response.status === 301 || response.status === 302) && currentMethod === 'POST')) {
                currentMethod = 'GET';
                currentBody = undefined;
                delete requestHeaders['Content-Type'];
            }
            current = next;
            continue;
        }

        // Any other status is a final answer (403, 404, 429...). The discovery
        // proxy passes it through so the adapter can classify it.
        return { response, finalUrl: current };
    }
    throw errors.upstream('Too many redirects');
}

/** Reads at most `maxBytes`; an oversized body is a hard failure. */
export async function readLimited(response, maxBytes) {
    if (!response.body) return new Uint8Array(0);
    const chunks = [];
    let total = 0;
    try {
        for await (const chunk of response.body) {
            const bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
            total += bytes.byteLength;
            if (total > maxBytes) {
                throw errors.tooLarge('Upstream response is too large');
            }
            chunks.push(bytes);
        }
    } catch (error) {
        if (error instanceof GatewayError) throw error;
        throw errors.upstream();
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        out.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return out;
}
