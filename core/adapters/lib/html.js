/**
 * The few HTML operations the adapters need, without cheerio (D17).
 *
 * 4khdhub was the only adapter using cheerio, and it used exactly four things:
 * "collect anchors", "text of the element with id X", "text of the first element
 * with class X", and "strip tags". A DOM-parser dependency would add ~300 KB and
 * a tree walker to a bundle that ships in the APK for that; these regexes cover
 * the same selectors on the two server-rendered pages involved and nothing else.
 * They are deliberately not a general HTML parser.
 */

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Text content of a fragment: tags removed, entities resolved, whitespace collapsed. */
export function text(html) {
    if (!html) return '';
    return html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (whole, entity) => {
            const key = String(entity).toLowerCase();
            if (key.startsWith('#x')) return String.fromCharCode(parseInt(key.slice(2), 16));
            if (key.startsWith('#')) return String.fromCharCode(parseInt(key.slice(1), 10));
            return ENTITIES[key] ?? whole;
        })
        .replace(/\s+/g, ' ')
        .trim();
}

/** `attr` of the first tag that matches `attribute`/`value`, e.g. id="download". */
export function attrOfFirst(html, attribute, value, attrName = 'href') {
    const tag = findTag(html, attribute, value);
    if (!tag) return null;
    return attributeValue(tag, attrName);
}

/** The whole opening tag that carries `attribute="value"` (class matches by substring). */
export function findTag(html, attribute, value) {
    if (!html) return null;
    const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern =
        attribute === 'class'
            ? new RegExp(`<[a-z][^>]*class=["'][^"']*${escaped}[^"']*["'][^>]*>`, 'i')
            : new RegExp(`<[a-z][^>]*${attribute}=["']${escaped}["'][^>]*>`, 'i');
    return pattern.exec(html)?.[0] ?? null;
}

export function attributeValue(tag, name) {
    if (!tag) return null;
    const match = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tag);
    if (!match) return null;
    return (match[2] ?? match[3] ?? '').replace(/&amp;/g, '&').trim();
}

/** Text of the element with that id, e.g. `<i id="size">1.4 GB</i>`. */
export function textOfId(html, id) {
    if (!html) return '';
    const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`<([a-z][a-z0-9]*)[^>]*\\bid=["']${escaped}["'][^>]*>([\\s\\S]*?)</\\1>`, 'i').exec(html);
    return match ? text(match[2]) : '';
}

/** Which of several selectors finds a link; returns { selector, href, html of the element }. */
export function firstAnchor(html, selectors) {
    for (const selector of selectors) {
        const found = anchorBySelector(html, selector);
        if (found) return { selector, ...found };
    }
    return null;
}

/**
 * Supports the selector shapes the adapter uses:
 *   a[href*="text"]   -> anchor whose href contains text
 *   .class            -> first element whose class contains class, then its href
 *   tag.class         -> same, restricted to that tag
 */
export function anchorBySelector(html, selector) {
    if (!html) return null;
    const hrefContains = /^a\[href\*=["']([^"']+)["']\]$/i.exec(selector);
    if (hrefContains) {
        for (const anchor of anchors(html)) {
            if (anchor.href.includes(hrefContains[1])) return anchor;
        }
        return null;
    }
    const classOnly = /^(?:([a-z][a-z0-9]*))?\.([\w-]+)$/i.exec(selector);
    if (classOnly) {
        const tag = classOnly[1] ?? '[a-z][a-z0-9]*';
        const escaped = classOnly[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const pattern = new RegExp(`<(${tag})[^>]*class=["'][^"']*${escaped}[^"']*["'][^>]*>`, 'i');
        const match = pattern.exec(html);
        if (!match) return null;
        const opening = match[0];
        const start = match.index + opening.length;
        const close = html.toLowerCase().indexOf(`</${match[1].toLowerCase()}>`, start);
        const inner = html.slice(start, close === -1 ? undefined : close);
        const direct = attributeValue(opening, 'href');
        if (direct) return { href: direct, inner };
        const nested = anchors(inner)[0];
        return nested ? { href: nested.href, inner } : null;
    }
    return null;
}

/** Every `<a>` with its href, opening tag and inner HTML (non-nested markup only). */
export function anchors(html) {
    if (!html) return [];
    const out = [];
    const pattern = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
    let match;
    while ((match = pattern.exec(html)) !== null) {
        const href = attributeValue(`<a ${match[1]}>`, 'href');
        if (!href) continue;
        out.push({ href, opening: match[1], inner: match[2] });
    }
    return out;
}

/** Anchors whose class contains `needle`, in document order (tdb "buttons"). */
export function anchorsWithClass(html, needle) {
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const classPattern = new RegExp(`class=["'][^"']*${escaped}[^"']*["']`, 'i');
    return anchors(html).filter((anchor) => classPattern.test(`class="${anchor.opening}"`)).map((anchor) => ({
        ...anchor,
        label: text(anchor.inner),
    }));
}

/** Split a page into the blocks that start at every match of `pattern`. */
export function splitBlocks(html, pattern) {
    const out = [];
    let lastIndex = null;
    let lastMatch = null;
    const regex = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
    let match;
    while ((match = regex.exec(html)) !== null) {
        if (lastMatch) out.push({ match: lastMatch, body: html.slice(lastIndex, match.index) });
        lastIndex = match.index;
        lastMatch = match;
    }
    if (lastMatch) out.push({ match: lastMatch, body: html.slice(lastIndex) });
    return out;
}
