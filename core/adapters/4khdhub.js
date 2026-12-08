/**
 * 4KHDHub — rewritten for the portable core (D17).
 *
 * The reference adapter was the one that could not be ported as-is: it used
 * node's `https`/`http` (raw sockets, `res.on('data')`), `url.parse`, `fs` for a
 * cache directory that was already a no-op, and cheerio for four selectors. This
 * version keeps every endpoint and request in the same order:
 *
 *   domains.json -> /?s=<query>       search the catalogue
 *   /<title page>                     download items (movie) or the season/episode tree
 *   ?id=...                           WordPress captcha redirect -> extractor page
 *   hubdrive / hubcloud page          file buttons -> final file URL
 *
 * What changed besides the transport:
 *   - cheerio is replaced by ./lib/html.js (DOM parsing for four selectors is not
 *     worth ~300 KB inside the APK);
 *   - the `blog_url?re=` fallback read `resp.document.body`, which never existed
 *     on a cheerio response, so it always threw; it now reads the page text;
 *   - the env-gated "HEAD-validate every URL" pass is gone: the engine verifies
 *     every returned source itself, with the headers that source needs, and
 *     records the evidence. Doing it here as well made every 4khdhub answer wait
 *     for a second round of requests to prove what the next step re-proves;
 *   - the TMDb lookup is replaced by the media object.
 */

import { anchors, anchorsWithClass, attributeValue, findTag, splitBlocks, text, textOfId } from './lib/html.js';
import { findBestMatch } from './lib/title-match.js';
import { base64Decode, decodeFilename, headFilename, hostOf, originOf, request, rot13 } from './http.js';

const DOMAINS_URL = 'https://raw.githubusercontent.com/phisher98/TVVVV/refs/heads/main/domains.json';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150 Safari/537.36';
const HTML_HEADERS = { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,*/*' };

let cachedDomains = null;

/** A page-relative href resolved against the origin that served the page. */
function absoluteUrl(href, origin) {
    const base = origin.replace(/\/$/, '');
    return href.startsWith('/') ? `${base}${href}` : `${base}/${href}`;
}

const SUSPICIOUS = [
    'www-google-com.cdn.ampproject.org',
    'bloggingvector.shop',
    'cdn.ampproject.org',
    'hubcloud.cx/tg',
    '/tg/go',
    // A file host's landing page and a browser player page: neither is a
    // media URL, so ExoPlayer failed every one of them in turn (F56).
    'fuckingfast.net',
    'hbplay.pages.dev',
];

async function getDomains() {
    if (cachedDomains) return cachedDomains;
    const response = await request(DOMAINS_URL, { timeoutMs: 10000 });
    if (!response.ok) throw new Error(`domains.json HTTP ${response.status}`);
    cachedDomains = JSON.parse(response.text);
    return cachedDomains;
}

async function getHtml(url, options = {}) {
    const response = await request(url, { ...options, headers: { ...HTML_HEADERS, ...(options.headers ?? {}) } });
    if (!response.ok) throw new Error(`HTTP ${response.status} from ${url}`);
    return response;
}

/* ---------------------------------------------------------------- search --- */

async function searchContent(baseUrl, query) {
    const response = await getHtml(`${baseUrl}/?s=${encodeURIComponent(query)}`);
    const results = [];

    for (const anchor of anchors(response.text)) {
        const heading = /<h3[^>]*>([\s\S]*?)<\/h3>/i.exec(anchor.inner);
        if (!heading) continue;
        const meta = /class=["'][^"']*movie-card-meta[^"']*["'][^>]*>([\s\S]*?)<\//i.exec(anchor.inner);
        const year = meta ? /(19|20)\d{2}/.exec(text(meta[1])) : null;
        const href = anchor.href.startsWith('http')
            ? anchor.href
            : `${baseUrl}${anchor.href.startsWith('/') ? '' : '/'}${anchor.href}`;
        results.push({ title: text(heading[1]), url: href, year: year ? parseInt(year[0], 10) : null });
    }
    return results;
}

/** Year gating first (the site lists remakes under the same title), then the matcher. */
function pickMatch(results, title, year) {
    if (results.length === 0) return null;

    let candidates = results;
    if (year) {
        const exact = results.filter((result) => result.year && result.year === Number(year));
        if (exact.length > 0) candidates = exact;
        else {
            const unknown = results.filter((result) => !result.year);
            if (unknown.length === 0) return null;
            candidates = unknown;
        }
    }

    const { best } = findBestMatch(
        { title, year: year ? Number(year) : undefined, type: 'movie' },
        candidates.map((candidate) => ({ ...candidate, type: 'movie' })),
        { provider: '4KHDHub', threshold: 0.45 },
    );
    return best;
}

function alternativeQueries(title) {
    const queries = new Set();
    queries.add(title.replace(/:/g, ''));
    queries.add(
        title
            .replace(/[^a-zA-Z0-9\s]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim(),
    );
    queries.add(title.replace(/\bPart\s+(\d+)\b/gi, '$1'));
    return [...queries].filter((query) => query && query !== title);
}

/* ----------------------------------------------------------- title page --- */

function downloadLinksOn(html) {
    const blocks = splitBlocks(html, /<div[^>]*class=["'][^"']*download-item[^"']*["']/);
    const fromBlocks = blocks.flatMap((block) => anchors(block.body)).map((anchor) => anchor.href);
    const clean = fromBlocks.filter((href) => href && href.trim());
    if (clean.length > 0) return clean;

    const byHost = anchors(html)
        .map((anchor) => anchor.href)
        .filter((href) => /hubdrive|hubcloud|drive/i.test(href));
    if (byHost.length > 0) return byHost;

    return anchorsWithClass(html, 'btn')
        .map((anchor) => anchor.href)
        .filter((href) => /^https?:/i.test(href));
}

function parseEpisodes(html) {
    const episodes = new Map();
    for (const seasonBlock of splitBlocks(html, /<div[^>]*class=["'][^"']*season-item[^"']*["']/)) {
        const seasonText = /class=["'][^"']*episode-number[^"']*["'][^>]*>([\s\S]*?)<\//i.exec(seasonBlock.body);
        const seasonMatch = seasonText ? /S?([1-9][0-9]*)/.exec(text(seasonText[1])) : null;
        const season = seasonMatch ? parseInt(seasonMatch[1], 10) : null;
        if (!season) continue;

        for (const episodeBlock of splitBlocks(
            seasonBlock.body,
            /<div[^>]*class=["'][^"']*episode-download-item[^"']*["']/,
        )) {
            const episodeText =
                /class=["'][^"']*badge-psa[^"']*["'][^>]*>([\s\S]*?)<\//i.exec(episodeBlock.body) ?? null;
            const episodeMatch = episodeText ? /Episode-0*([1-9][0-9]*)/.exec(text(episodeText[1])) : null;
            if (!episodeMatch) continue;
            const episode = parseInt(episodeMatch[1], 10);
            const hrefs = anchors(episodeBlock.body)
                .map((anchor) => anchor.href)
                .filter((href) => href && href.trim());
            if (hrefs.length === 0) continue;

            const key = `${season}-${episode}`;
            const existing = episodes.get(key) ?? { season, episode, links: [] };
            existing.links.push(...hrefs);
            episodes.set(key, existing);
        }
    }
    return [...episodes.values()].map((episode) => ({ ...episode, links: [...new Set(episode.links)] }));
}

function loadContent(html) {
    const badges = [...html.matchAll(/class=["'][^"']*badge[^"']*["'][^>]*>([\s\S]*?)<\//gi)].map((match) =>
        text(match[1]),
    );
    const isMovie = badges.includes('Movies');
    const content = { isMovie, links: downloadLinksOn(html), episodes: [] };

    if (isMovie) return content;

    content.episodes = parseEpisodes(html);
    if (content.episodes.length === 0 && content.links.length > 0) {
        content.episodes = [{ season: 1, episode: 1, links: content.links }];
    }
    return content;
}

/* ------------------------------------------------------------- redirects --- */

async function getRedirectLinks(url) {
    const response = await getHtml(url);
    let combined = '';
    for (const match of response.text.matchAll(/s\('o','([A-Za-z0-9+/=]+)'|ck\('_wp_http_\d+','([^']+)'/g)) {
        const value = match[1] || match[2];
        if (value) combined += value;
    }
    if (!combined) return '';

    let payload;
    try {
        payload = JSON.parse(base64Decode(rot13(base64Decode(base64Decode(combined)))));
    } catch {
        return '';
    }

    const direct = base64Decode(payload.o || '').trim();
    if (direct) return direct;

    const wordpressUrl = String(payload.blog_url || '').trim();
    const data = base64Decode(payload.data || '').trim();
    if (wordpressUrl && data) {
        try {
            const page = await getHtml(`${wordpressUrl}?re=${data}`);
            return text(page.text) || '';
        } catch {
            return '';
        }
    }
    return '';
}

/* -------------------------------------------------------------- hubcloud --- */

function getIndexQuality(header) {
    const match = /(\d{3,4})[pP]/.exec(header || '');
    return match ? parseInt(match[1], 10) : 2160;
}

const QUALITY_TAGS = [
    'WEBRip',
    'WEB-DL',
    'WEB',
    'BluRay',
    'HDRip',
    'DVDRip',
    'HDTV',
    'CAM',
    'TS',
    'R5',
    'BRRip',
    'BDRip',
    'DVD',
    'PDTV',
    'HD',
];
const TAIL_TAGS = ['ESub', 'Subs', 'x264', 'x265', 'HEVC', 'H264', 'AVC', 'AAC', 'AC3', 'DTS', 'MP3', 'FLAC'];

/** The file name without the quality/audio/sub tags around it. */
function cleanTitle(title) {
    const parts = decodeFilename(title)
        .split(/[.\-_]/)
        .filter(Boolean);

    const start = parts.findIndex((part) => QUALITY_TAGS.some((tag) => part.toLowerCase().includes(tag.toLowerCase())));
    let end = -1;
    parts.forEach((part, index) => {
        if (TAIL_TAGS.some((tag) => part.toLowerCase().includes(tag.toLowerCase()))) end = index;
    });

    if (start !== -1 && end >= start) return parts.slice(start, end + 1).join('.');
    if (start !== -1) return parts.slice(start).join('.');
    return parts.slice(-3).join('.');
}

function fileHeaders(link, pageOrigin) {
    return /r2\.dev$/i.test(hostOf(link)) ? { Referer: `${pageOrigin}/`, Origin: pageOrigin } : {};
}

/** One download button of a hubcloud page -> one stream, or null. */
async function streamFromButton(button, context) {
    const { label, href } = button;
    if (!href) return null;
    const { quality, headerDetails, size, pageOrigin } = context;
    const qualityLabel = quality ? ` - ${quality}p` : '';
    const build = (url, name, headers = {}) => ({
        name: `${name}${qualityLabel}`,
        labelText: [headerDetails || 'Unknown', size].filter(Boolean).join('\n'),
        url,
        quality,
        headers,
    });

    if (label.includes('FSL Server')) {
        const filename = (await headFilename(href)) || headerDetails || 'Unknown';
        const stream = build(href, '4KHDHub - FSL Server', fileHeaders(href, pageOrigin));
        stream.labelText = [filename, size].filter(Boolean).join('\n');
        return stream;
    }

    if (label.includes('Download File')) {
        const filename = (await headFilename(href)) || headerDetails || 'Unknown';
        const stream = build(href, '4KHDHub - HubCloud');
        stream.labelText = [filename, size].filter(Boolean).join('\n');
        return stream;
    }

    if (label.includes('BuzzServer')) {
        const response = await request(`${href}/download`, {
            headers: { Referer: href, 'User-Agent': UA },
            redirect: 'manual',
            timeoutMs: 15000,
        });
        const target = response.headers.get('hx-redirect') || response.headers.get('location');
        if (!target) return null;
        const finalUrl = /^https?:/i.test(target) ? target : `${originOf(href)}${target}`;
        return build(finalUrl, '4KHDHub - BuzzServer');
    }

    if (href.includes('pixeldra')) {
        const fileId = /pixeldrain\.(?:dev|net|com)\/u\/([a-zA-Z0-9]+)/.exec(href)?.[1];
        const converted = fileId ? href.replace(/\/u\/([a-zA-Z0-9]+)/, `/api/file/${fileId}`) : href;
        return build(converted, '4KHDHub - Pixeldrain');
    }

    if (label.includes('S3 Server')) {
        return build(href, '4KHDHub - S3 Server');
    }

    if (label.includes('10Gbps') || /pixel\.hubcloud/i.test(href) || href.includes('dl.php')) {
        const response = await request(href, { headers: { 'User-Agent': UA } });
        const finalUrl = response.url || href;
        let decoded = '';
        try {
            const link = new URL(finalUrl).searchParams.get('link');
            if (link) decoded = link;
        } catch {
            // fall through to the string form below
        }
        if (!decoded) {
            const legacy = /[?&]link=([^&]+)/.exec(finalUrl);
            if (legacy) decoded = legacy[1];
        }
        if (!decoded) return null;
        try {
            decoded = decodeURIComponent(decoded);
        } catch {
            // keep it as-is
        }
        return build(decoded, '4KHDHub - 10Gbps Server');
    }

    return build(href, '4KHDHub - HubCloud');
}

async function extractHubCloudLinks(url) {
    const page = await getHtml(url);
    const pageOrigin = originOf(url);

    // The next step usually sits in `id="download"`; some page builds emit a plain
    // link to hubcloud.php / download instead, or only a button.
    let href = url.includes('hubcloud.php') ? url : null;
    if (!href) {
        const candidate =
            attributeValue(findTag(page.text, 'id', 'download'), 'href') ??
            anchors(page.text).find((anchor) => /hubcloud\.php|download/.test(anchor.href))?.href ??
            anchorsWithClass(page.text, 'btn')[0]?.href ??
            '';
        if (!candidate) throw new Error('download element not found');
        href = candidate.startsWith('http') ? candidate : absoluteUrl(candidate, pageOrigin);
    }

    const detail = await getHtml(href);
    const header = text(
        /<div[^>]*class=["'][^"']*card-header[^"']*["'][^>]*>([\s\S]*?)<\/div>/i.exec(detail.text)?.[1] ?? '',
    );
    const size = textOfId(detail.text, 'size');
    const quality = getIndexQuality(header);
    const headerDetails = cleanTitle(header);
    const context = { quality, headerDetails, size, pageOrigin };

    const buttons = anchorsWithClass(detail.text, 'btn').map((anchor) => ({ label: anchor.label, href: anchor.href }));

    // The pixeldrain button's href is rewritten at runtime; the page ships the real
    // URL in `var pxl = "..."` (the reference adapter applied it the same way).
    const pixelServer = /var\s+pxl\s*=\s*["']([^"']+)["']/.exec(detail.text)?.[1];
    if (pixelServer && !buttons.some((button) => button.href.includes('pixeldra'))) {
        buttons.push({ label: 'Download [PixelServer]', href: pixelServer });
    }

    const results = await Promise.allSettled(buttons.map((button) => streamFromButton(button, context)));
    return results.filter((result) => result.status === 'fulfilled' && result.value).map((result) => result.value);
}

/* --------------------------------------------------------------- hubdrive --- */

async function extractHubDriveLinks(url) {
    const page = await getHtml(url);
    const header = text(
        /<div[^>]*class=["'][^"']*card-header[^"']*["'][^>]*>([\s\S]*?)<\/div>/i.exec(page.text)?.[1] ?? '',
    );
    if (/file not found/i.test(header)) return [];

    const size = textOfId(page.text, 'size');
    const quality = getIndexQuality(header);
    const filename = cleanTitle(header) || header || 'Unknown';

    const buttons = anchorsWithClass(page.text, 'btn');
    const primary =
        buttons.find((button) => /btn-primary/i.test(button.opening) && /btn-user/i.test(button.opening)) ?? buttons[0];
    if (!primary || !primary.href) throw new Error('download button not found');

    if (/hubcloud/i.test(primary.href)) return extractHubCloudLinks(primary.href);

    const actual = (await headFilename(primary.href)) || filename;
    return [
        {
            name: '4KHDHub - HubDrive',
            labelText: [actual, size].filter(Boolean).join('\n'),
            url: primary.href,
            quality,
            headers: {},
        },
    ];
}

/* ------------------------------------------------------------------ main --- */

async function processLink(link) {
    const lower = link.toLowerCase();
    if (lower.includes('hubdrive')) return extractHubDriveLinks(link);
    if (lower.includes('hubcloud')) return extractHubCloudLinks(link);
    if (/^https?:/i.test(link) && /\.(mp4|mkv|avi)(\?|$)/i.test(link)) {
        const name =
            link
                .split('/')
                .pop()
                ?.replace(/\.[^/.]+$/, '')
                .replace(/[._]/g, ' ') ?? 'direct link';
        return [
            {
                name: '4KHDHub Direct Link',
                labelText: `${decodeURIComponent(name)}\n[Direct Link]`,
                url: link,
                quality: 1080,
                headers: {},
            },
        ];
    }
    return null;
}

export async function get4KHDHubStreams(media) {
    const title = media.title;
    if (!title) return [];

    const domains = await getDomains();
    const baseUrl = domains && domains['4khdhub'];
    if (!baseUrl) throw new Error('domains.json has no 4khdhub entry');

    const year = media.releaseYear ? String(media.releaseYear).slice(0, 4) : null;

    let results = await searchContent(baseUrl, title);
    let match = pickMatch(results, title, year);

    if (!match) {
        for (const query of alternativeQueries(title)) {
            const alternative = await searchContent(baseUrl, query).catch(() => []);
            const candidate = pickMatch(alternative, title, year);
            if (candidate) {
                match = candidate;
                break;
            }
        }
    }
    if (!match) return [];

    const content = loadContent((await getHtml(match.url)).text);

    let links = content.links;
    if (!content.isMovie && media.type === 'tv' && media.s != null && media.e != null) {
        const episode = content.episodes.find((entry) => entry.season === media.s && entry.episode === media.e);
        links = episode ? episode.links : [];
    } else if (!content.isMovie) {
        links = content.episodes[0]?.links ?? [];
    }
    if (links.length === 0) return [];

    // `?id=` links are WordPress captcha redirects; everything else is already
    // the file-host page.
    const resolved = [];
    for (const link of links) {
        if (!link.toLowerCase().includes('id=')) {
            resolved.push(link);
            continue;
        }
        const target = await getRedirectLinks(link).catch(() => '');
        if (target && target.trim()) resolved.push(target);
    }
    if (resolved.length === 0) return [];

    const extracted = await Promise.allSettled(resolved.map((link) => processLink(link)));
    const streams = extracted
        .filter((result) => result.status === 'fulfilled' && result.value)
        .flatMap((result) => result.value)
        .filter((stream) => stream && stream.url && !stream.url.toLowerCase().endsWith('.zip'))
        .filter((stream) => !SUSPICIOUS.some((pattern) => stream.url.toLowerCase().includes(pattern)));

    const seen = new Set();
    return streams
        .filter((stream) => {
            if (seen.has(stream.url)) return false;
            seen.add(stream.url);
            return !hostOf(stream.url).endsWith('r2.dev');
        })
        .map((stream) => ({
            name: stream.name,
            labelText: stream.labelText,
            url: stream.url,
            quality: `${stream.quality}p`,
            headers: stream.headers ?? {},
            // Its file names tag the dub ("... English ..."); the engine ranks
            // the English file above an unlabelled/Hindi one (F50).
            audioTracks: /\b(eng|english)\b/i.test(`${stream.name} ${stream.labelText ?? ''}`)
                ? [{ language: 'English' }]
                : [],
        }));
}
