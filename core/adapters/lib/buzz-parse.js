/**
 * Pure parsing for the buzz embed engine (see buzz.js for the flow):
 * the `var Q = {...}` config in an embed page, embed URL shapes and the
 * race chunking. Kept free of transport so the parser stays unit-testable
 * without a network surface.
 */

/** Extract the `var Q = {...}` config object from an embed page. */
export function parseBuzzConfig(html) {
    const text = String(html ?? '');
    const start = text.indexOf('var Q = ');
    if (start < 0) return null;
    const open = text.indexOf('{', start);
    if (open < 0) return null;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = open; i < text.length; i += 1) {
        const ch = text[i];
        if (inString) {
            if (escaped) escaped = false;
            else if (ch === '\\') escaped = true;
            else if (ch === '"') inString = false;
            continue;
        }
        if (ch === '"') inString = true;
        else if (ch === '{') depth += 1;
        else if (ch === '}') {
            depth -= 1;
            if (depth === 0) {
                try {
                    return JSON.parse(text.slice(open, i + 1));
                } catch {
                    return null;
                }
            }
        }
    }
    return null;
}

export function buzzEmbedUrl(embedHost, media) {
    const kind = media.type === 'tv' ? 'tv' : 'movie';
    const base = `https://${embedHost}/embed/${kind}/${media.tmdbId}`;
    return kind === 'tv' ? `${base}/${media.s ?? 1}/${media.e ?? 1}` : base;
}

/** The race endpoint takes refs six at a time (the page's own chunking). */
export function chunkRefs(refs, size = 6) {
    const chunks = [];
    for (let i = 0; i < refs.length; i += size) chunks.push(refs.slice(i, i + size));
    return chunks;
}
