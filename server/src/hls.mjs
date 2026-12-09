/**
 * HLS rewriting.
 *
 * A relay that returns a playlist unchanged is broken: the child URLs bypass
 * the relay and lose the provider headers (the old reference app learned this
 * the hard way). Every URI is resolved against the *final* playlist URL and
 * replaced with a freshly signed relay URL: variants, media playlists, segments,
 * `EXT-X-KEY`, `EXT-X-MAP`, I-frame playlists, parts, preload hints and
 * rendition reports.
 */

const URI_TAGS = new Set([
    '#EXT-X-KEY',
    '#EXT-X-SESSION-KEY',
    '#EXT-X-MAP',
    '#EXT-X-MEDIA',
    '#EXT-X-I-FRAME-STREAM-INF',
    '#EXT-X-PART',
    '#EXT-X-PRELOAD-HINT',
    '#EXT-X-RENDITION-REPORT',
    '#EXT-X-SESSION-DATA',
]);

export const PLAYLIST_CONTENT_TYPES = [
    'application/vnd.apple.mpegurl',
    'application/x-mpegurl',
    'audio/mpegurl',
    'audio/x-mpegurl',
    'application/mpegurl',
];

export function looksLikePlaylistContentType(contentType) {
    const value = String(contentType ?? '').toLowerCase();
    return PLAYLIST_CONTENT_TYPES.some((type) => value.includes(type));
}

export function looksLikePlaylistPath(pathname) {
    return /\.m3u8?$/i.test(String(pathname ?? ''));
}

export function looksLikePlaylistBody(text) {
    return /^\uFEFF?#EXTM3U/.test(String(text ?? ''));
}

function isAbsoluteHttp(uri) {
    return /^https?:\/\//i.test(uri);
}

/**
 * @param {string} text playlist body
 * @param {string} baseUrl final URL after redirects
 * @param {(absoluteUrl: string) => string} buildUrl signed relay URL
 * @returns {{ text: string, rewritten: number, skipped: number }}
 */
export function rewritePlaylist(text, baseUrl, buildUrl) {
    const source = String(text ?? '');
    const bom = source.startsWith('\uFEFF') ? '\uFEFF' : '';
    const body = bom ? source.slice(1) : source;
    const newline = body.includes('\r\n') ? '\r\n' : '\n';
    const lines = body.split(/\r?\n/);
    let rewritten = 0;
    let skipped = 0;

    const replaceUri = (uri) => {
        const value = String(uri ?? '').trim();
        if (!value) return uri;
        // Playlist variables cannot be validated before substitution.
        if (value.includes('{$')) {
            skipped += 1;
            return uri;
        }
        let absolute;
        try {
            absolute = new URL(value, baseUrl);
        } catch {
            skipped += 1;
            return uri;
        }
        if (absolute.protocol !== 'https:' && absolute.protocol !== 'http:') {
            // data: keys and urn: identifiers are not network requests.
            skipped += 1;
            return uri;
        }
        const replacement = buildUrl(absolute.toString());
        rewritten += 1;
        return replacement;
    };

    const output = lines.map((line) => {
        const trimmed = line.trim();
        if (!trimmed) return line;
        if (trimmed.startsWith('#')) {
            const tag = trimmed.split(':', 1)[0];
            if (!URI_TAGS.has(tag)) return line;
            return line.replace(/\b(URI|SERVER-URI)="([^"]*)"/g, (match, attribute, uri) => {
                return `${attribute}="${replaceUri(uri)}"`;
            });
        }
        // A bare line is a variant playlist or a segment.
        const leading = line.match(/^\s*/)?.[0] ?? '';
        const trailing = line.match(/\s*$/)?.[0] ?? '';
        return `${leading}${replaceUri(trimmed)}${trailing}`;
    });

    return { text: `${bom}${output.join(newline)}`, rewritten, skipped };
}

export { isAbsoluteHttp };
