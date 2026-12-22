/**
 * The transport every rewritten adapter shares (D17).
 *
 * The reference adapters used axios (five of them) or node's `http`/`https`
 * (4khdhub). Neither exists in the portable core: React Native and the browser
 * only have `fetch`, which the audit allows, so every request in this folder
 * goes through `request` below. Behaviour that mattered is kept: per-request
 * timeout, redirect following, response headers (4khdhub reads `location` and
 * `hx-redirect`), and the returned final URL after redirects. Each adapter does
 * its own status check and parsing, because what counts as an error differs.
 */

/** The default UA for requests that do not name one (domain lists, HEAD probes). */
const DEFAULT_UA =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150 Safari/537.36';

/**
 * `fetch` with a hard timeout. AbortSignal.timeout() is missing on some Hermes
 * versions, so the controller is driven by setTimeout, which every runtime has.
 */
export async function request(url, options = {}) {
    const { method = 'GET', headers = {}, body, timeoutMs = 12000, redirect = 'follow', referrerPolicy } = options;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const response = await fetch(url, {
            method,
            headers: { 'User-Agent': DEFAULT_UA, ...headers },
            ...(body === undefined ? {} : { body }),
            ...(referrerPolicy === undefined ? {} : { referrerPolicy }),
            redirect,
            signal: controller.signal,
        });
        const text = await response.text();
        return {
            status: response.status,
            ok: response.ok,
            url: response.url || url,
            headers: headerReader(response.headers),
            text,
        };
    } finally {
        clearTimeout(timer);
    }
}

/**
 * One canonical lower-case view of the response headers. `Headers` is a real
 * class on web and in Node but only a partial one in React Native, so every
 * adapter reads headers through this instead of calling `.get()` itself.
 */
function headerReader(headers) {
    const list = {};
    if (headers && typeof headers.forEach === 'function') {
        headers.forEach((value, name) => {
            list[String(name).toLowerCase()] = String(value);
        });
    }
    return {
        get(name) {
            return list[String(name).toLowerCase()] ?? null;
        },
    };
}

/** The file name a host reports for a URL, from `content-disposition` or the path. */
export async function headFilename(url, options = {}) {
    try {
        const response = await request(url, { ...options, method: 'HEAD', timeoutMs: options.timeoutMs ?? 10000 });
        const disposition = response.headers.get('content-disposition');
        if (disposition) {
            const match = disposition.match(/filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/i);
            const raw = match && match[1] ? match[1].replace(/["']/g, '') : '';
            if (raw) return decodeFilename(raw);
        }
        const last = new URL(url).pathname.split('/').filter(Boolean).pop() ?? '';
        return decodeFilename(last.replace(/\.[^.]+$/, '')) || null;
    } catch {
        return null;
    }
}

/** `UTF-8`-prefixed, percent-encoded names arrive from several of these hosts. */
export function decodeFilename(filename) {
    if (!filename) return filename;
    let decoded = filename;
    if (decoded.startsWith('UTF-8')) decoded = decoded.substring(5);
    try {
        return decodeURIComponent(decoded);
    } catch {
        return decoded;
    }
}

export function base64Decode(value) {
    return Buffer.from(value, 'base64').toString('utf8');
}

export function rot13(value) {
    return value.replace(/[A-Za-z]/g, (char) => {
        const start = char <= 'Z' ? 65 : 97;
        return String.fromCharCode(((char.charCodeAt(0) - start + 13) % 26) + start);
    });
}

export function hostOf(url) {
    try {
        return new URL(url).hostname;
    } catch {
        return '';
    }
}

export function originOf(url) {
    try {
        const parsed = new URL(url);
        return `${parsed.protocol}//${parsed.host}`;
    } catch {
        return '';
    }
}
