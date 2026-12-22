/**
 * File-host embed extractors: an embed-page URL in, a direct media URL out.
 *
 * These hosts are not TMDB-keyed on their own — an aggregator (PrimeSrc, §24
 * in the migration report) supplies the embed URL per title, and each host
 * then resolves it with its own mechanism:
 *
 *   doodstream  /pass_md5/… → base stream + token/expiry suffix (MP4)
 *   streamtape  repeated robotlink `id=…ip=…` pair → /get_video?… (MP4)
 *   filemoon    /api/videos/<code> → AES-256-GCM playback payload → HLS
 *   voe         obfuscated JSON + LUT alphabet in the player script → source
 *   uqload      `sources:["…"]` in the page (MP4)
 *   streamwish  optional iframe hop, then packed JS → HLS
 *   mixdrop     packed JS `MDCore.wurl` (MP4/HLS)
 *   supervideo  packed JS `file:"…"` (HLS)
 *   fastream    packed JS `file:"…"` (HLS)
 *
 * Every extractor follows the same contract as the other adapters: it
 * returns `{ url, type?, headers? }` or null, and never throws on a page
 * shape it does not recognise. Transport is injectable so the pure page
 * parsers can be unit-tested with fixtures; production goes through the
 * shared `request` helper.
 */

import { createDecipheriv } from 'crypto';

import { originOf, request } from '../http.js';
import { firstMatchInPacked, hasPackedBlock } from './packed.js';

const DEFAULT_UA =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150 Safari/537.36';

/** The transport these extractors use unless a test injects its own. */
async function defaultFetchPage(url, headers = {}) {
    const response = await request(url, { headers, timeoutMs: 15000 });
    return { status: response.status, ok: response.ok, url: response.url, text: response.text };
}

function resolveUrl(candidate, base) {
    try {
        return new URL(candidate, base).href;
    } catch {
        return candidate;
    }
}

function typeOfMediaUrl(url) {
    const clean = String(url).split(/[?#]/)[0].toLowerCase();
    if (clean.endsWith('.m3u8') || clean.includes('.m3u8')) return 'hls';
    if (clean.endsWith('.mpd')) return 'dash';
    if (clean.endsWith('.mp4') || clean.endsWith('.m4v')) return 'mp4';
    if (clean.endsWith('.webm')) return 'webm';
    if (clean.endsWith('.mkv')) return 'mkv';
    return undefined;
}

function b64urlDecode(value) {
    const padded = String(value).replace(/-/g, '+').replace(/_/g, '/');
    const padding = padded.length % 4;
    return Buffer.from(padding ? padded + '='.repeat(4 - padding) : padded, 'base64');
}

// ---------------------------------------------------------------- streamtape

/**
 * Streamtape prints the robotlink in two halves on consecutive lines and
 * only the repeated half that carries `ip=` is the real token pair.
 */
export function extractStreamtapeFromHtml(html, embedUrl) {
    const matches = [...String(html ?? '').matchAll(/id=.*?(?=')/g)].map((m) => m[0]);
    for (let i = 1; i < matches.length; i += 1) {
        if (matches[i - 1] === matches[i] && matches[i].includes('ip=')) {
            const origin = originOf(embedUrl);
            if (!origin) return null;
            return {
                url: `${origin}/get_video?${matches[i]}`,
                type: 'mp4',
                headers: { Referer: embedUrl },
            };
        }
    }
    return null;
}

async function streamtape(url, fetchPage) {
    const page = await fetchPage(url);
    return page.text ? extractStreamtapeFromHtml(page.text, url) : null;
}

// -------------------------------------------------------------------- dood

/** The suffix DoodStream appends to the pass_md5 base stream. */
export function doodFinalUrl(baseStream, token, expirySeconds) {
    return `${baseStream}123456789?token=${token}&expiry=${expirySeconds}`;
}

async function doodstream(url, fetchPage) {
    const origin = originOf(url);
    let page = await fetchPage(url, { Referer: `${origin}/` });
    let html = page.text ?? '';
    if (!html.includes('pass_md5')) {
        // Some mirrors bounce through a JS redirect to a different host.
        const redirect = /(?:window\.location|location\.href)\s*=\s*['"]https?:\/\/([^\/'"]+)/.exec(html);
        const id = /\/[ed]\/([^/?#]+)/.exec(url)?.[1];
        if (redirect && id) {
            page = await fetchPage(`https://${redirect[1]}/e/${id}`, { Referer: `https://${redirect[1]}/` });
            html = page.text ?? '';
        }
    }
    const passMatch = /(\/pass_md5\/[^'"<\s]+)/.exec(html);
    if (!passMatch) return null;
    const passUrl = resolveUrl(passMatch[1], page.url || url);
    const resolved = await fetchPage(passUrl, { 'User-Agent': DEFAULT_UA, Referer: `${originOf(passUrl)}/` });
    const baseStream = String(resolved.text ?? '').trim();
    if (!baseStream || baseStream.includes('RELOAD')) return null;
    if (baseStream.toLowerCase().includes('cloudflarestorage.')) {
        return { url: baseStream, type: 'mp4', headers: { Referer: `${origin}/` } };
    }
    const tokenMatch = /token=([^&\s'"]+)/.exec(html);
    if (!tokenMatch) return null;
    return {
        url: doodFinalUrl(baseStream, tokenMatch[1], Math.floor(Date.now() / 1000)),
        type: 'mp4',
        headers: { Referer: `${origin}/` },
    };
}

// ------------------------------------------------------------------ filemoon

/** AES-256-GCM playback payload: key parts concatenated, tag is the last 16 bytes. */
export function decryptFilemoonPlayback(playback) {
    const key = Buffer.concat((playback.key_parts ?? []).map((part) => b64urlDecode(part)));
    const iv = b64urlDecode(playback.iv ?? '');
    const payload = b64urlDecode(playback.payload ?? '');
    if (key.length !== 16 && key.length !== 24 && key.length !== 32) return null;
    if (iv.length === 0 || payload.length <= 16) return null;
    const tag = payload.subarray(payload.length - 16);
    const ciphertext = payload.subarray(0, payload.length - 16);
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return JSON.parse(plain.toString('utf8'));
}

export function pickFilemoonSource(decrypted) {
    const sources = decrypted?.sources ?? [];
    const hls = sources.find((s) => String(s.mime_type ?? '').includes('mpegurl'));
    if (hls?.url) return hls.url;
    const any = sources.find((s) => typeof s.url === 'string' && (s.url.includes('.m3u8') || s.url.includes('.mp4')));
    return any?.url ?? null;
}

async function filemoon(url, fetchPage) {
    const parsed = new URL(url);
    const code = parsed.pathname.replace(/\/+$/, '').split('/').filter(Boolean).pop();
    if (!code || code === 'e' || code === 'd') return null;
    const apiUrl = `${parsed.origin}/api/videos/${code}`;
    const api = await fetchPage(apiUrl, { Referer: url });
    if (api.text) {
        try {
            const data = JSON.parse(api.text);
            const playback = data?.playback;
            if (playback?.key_parts?.length && playback?.payload) {
                const source = pickFilemoonSource(decryptFilemoonPlayback(playback));
                if (source) return { url: source, type: 'hls', headers: { Referer: url } };
            }
        } catch {
            // Fall through to the page scan below.
        }
    }
    // Legacy shape: the player setup rides in a packed script on the page.
    const page = await fetchPage(url, { Referer: `${parsed.origin}/` });
    const match = page.text ? firstMatchInPacked(page.text, /file:\s*"(.*?)"/) : null;
    if (!match) return null;
    const mediaUrl = resolveUrl(match[1], page.url || url);
    return { url: mediaUrl, type: typeOfMediaUrl(mediaUrl), headers: { Referer: url } };
}

// ----------------------------------------------------------------------- voe

/** VOE's string scramble: ROT13, strip LUT pairs, base64, −3 shift, reverse, base64. */
export function voeDecode(cipherText, luts) {
    const entries = String(luts).slice(2, -2).split("','").filter(Boolean);
    let txt = '';
    for (const ch of String(cipherText)) {
        const x = ch.charCodeAt(0);
        if (x > 64 && x < 91) txt += String.fromCharCode(((x - 52) % 26) + 65);
        else if (x > 96 && x < 123) txt += String.fromCharCode(((x - 84) % 26) + 97);
        else txt += ch;
    }
    for (const entry of entries) {
        if (entry) txt = txt.split(entry).join('');
    }
    const stage1 = Buffer.from(txt, 'base64').toString('utf8');
    const shifted = [...stage1].map((ch) => String.fromCharCode(ch.charCodeAt(0) - 3)).join('');
    const stage2 = Buffer.from(shifted.split('').reverse().join(''), 'base64').toString('utf8');
    return JSON.parse(stage2);
}

async function voe(url, fetchPage, redirected = false) {
    const page = await fetchPage(url);
    const html = page.text ?? '';
    const pageUrl = page.url || url;
    const redirect = /window\.location\.href\s*=\s*'([^']+)'/.exec(html);
    if (redirect) {
        if (redirected) return null;
        return voe(resolveUrl(redirect[1], pageUrl), fetchPage, true);
    }
    const parts = /json">\["([^"]+)"]<\/script>\s*<script\s*src="([^"]+)"/.exec(html);
    if (!parts) return null;
    const script = await fetchPage(resolveUrl(parts[2], pageUrl));
    const luts = /(\[(?:'\W{2}'[,\]]){1,9})/.exec(script.text ?? '')?.[1];
    if (!luts) return null;
    let source = null;
    try {
        source = voeDecode(parts[1], luts).source;
    } catch {
        return null;
    }
    if (!source) return null;
    return { url: source, type: typeOfMediaUrl(source), headers: { Referer: url } };
}

// -------------------------------------------------------------------- uqload

export function extractUqloadFromHtml(html) {
    const match = /sources:\s*\["(https?:\/\/[^"]+)"/.exec(String(html ?? ''));
    return match ? match[1] : null;
}

async function uqload(url, fetchPage) {
    const page = await fetchPage(url);
    const mediaUrl = page.text ? extractUqloadFromHtml(page.text) : null;
    if (!mediaUrl) return null;
    return {
        url: mediaUrl,
        type: typeOfMediaUrl(mediaUrl),
        headers: { Referer: `${originOf(page.url || url)}/` },
    };
}

// ------------------------------------------------- packed-JS hosts (shared)

function packedFileFromHtml(html, baseUrl, pattern) {
    if (!html) return null;
    const match = firstMatchInPacked(html, pattern);
    if (!match?.[1]) return null;
    return resolveUrl(match[1], baseUrl);
}

async function streamwish(url, fetchPage) {
    const origin = originOf(url);
    const headers = { Referer: `${origin}/` };
    const first = await fetchPage(url, headers);
    const html = first.text ?? '';
    const iframe = /<iframe[^>]+src=["']([^"']+)["']/i.exec(html)?.[1];
    const target = iframe ? resolveUrl(iframe, first.url || url) : url;
    const page = target === (first.url || url) ? first : await fetchPage(target, headers);
    const body = page.text ?? '';
    const direct = /https?:\/\/[^"']+\.m3u8[^"']*/.exec(body)?.[0];
    const relative = !direct ? /(\/stream\/[^"']+\.m3u8[^"']*)/.exec(body)?.[1] : null;
    const packed =
        !direct && !relative && hasPackedBlock(body)
            ? firstMatchInPacked(body, /(https?:\/\/[^"']+\.m3u8[^"']*|\/stream\/[^"']+\.m3u8[^"']*)/)
            : null;
    const found = direct ?? relative ?? packed?.[1] ?? null;
    if (!found) return null;
    return {
        url: resolveUrl(found, page.url || target),
        type: 'hls',
        headers: { Referer: headers.Referer, Origin: origin },
    };
}

async function mixdrop(url, fetchPage) {
    let target = url;
    if (target.includes('club')) target = target.replace('club', 'ps').split('/2')[0];
    const page = await fetchPage(target, { 'Accept-Language': 'en-US,en;q=0.5' });
    const mediaUrl = packedFileFromHtml(page.text, page.url || target, /MDCore\.wurl\s*=\s*"(.*?)"/);
    if (!mediaUrl) return null;
    return { url: mediaUrl, type: typeOfMediaUrl(mediaUrl), headers: { Referer: target } };
}

async function packedFileHost(url, fetchPage, withOrigin) {
    const page = await fetchPage(url);
    const mediaUrl = packedFileFromHtml(page.text, page.url || url, /file:\s*"(.*?)"/);
    if (!mediaUrl) return null;
    const origin = originOf(url);
    return {
        url: mediaUrl,
        type: typeOfMediaUrl(mediaUrl) ?? 'hls',
        headers: withOrigin ? { Referer: url, Origin: origin } : { Referer: url },
    };
}

async function supervideo(url, fetchPage) {
    return packedFileHost(url, fetchPage, false);
}

async function fastream(url, fetchPage) {
    return packedFileHost(url, fetchPage, true);
}

/** Last resort for hosts in the same family: any packed file/m3u8 on the page. */
async function genericPacked(url, fetchPage) {
    const page = await fetchPage(url, { Referer: `${originOf(url)}/` });
    const html = page.text ?? '';
    const file = packedFileFromHtml(html, page.url || url, /file:\s*"(.*?)"/);
    if (file) return { url: file, type: typeOfMediaUrl(file), headers: { Referer: url } };
    const direct = /https?:\/\/[^"']+\.(?:m3u8|mp4)[^"']*/.exec(html)?.[0];
    if (direct) return { url: direct, type: typeOfMediaUrl(direct), headers: { Referer: url } };
    return null;
}

// ------------------------------------------------------------------ dispatch

const BY_SERVER_NAME = {
    dood: doodstream,
    doodstream: doodstream,
    streamtape: streamtape,
    filemoon: filemoon,
    voe: voe,
    uqload: uqload,
    mixdrop: mixdrop,
    streamwish: streamwish,
    luluvdoo: streamwish,
    lulustream: streamwish,
    supervideo: supervideo,
    fastream: fastream,
    vidmoly: genericPacked,
    vinovo: genericPacked,
    primevid: genericPacked,
};

/** Server names (as an aggregator spells them) this module can resolve. */
export const FILE_HOST_NAMES = new Set(Object.keys(BY_SERVER_NAME));

function normalizeName(name) {
    return String(name ?? '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');
}

/**
 * Resolve one embed URL with the extractor its host (or aggregator server
 * name) calls for. Returns `{ url, type?, headers? }` or null.
 */
export async function extractFileHost(name, url, deps = {}) {
    const fetchPage = deps.fetchPage ?? defaultFetchPage;
    const key = normalizeName(name);
    const byName = BY_SERVER_NAME[key];
    if (byName) return byName(url, fetchPage);
    return extractByUrl(url, deps);
}

/** Resolve an embed URL by recognising its host. */
export async function extractByUrl(url, deps = {}) {
    const fetchPage = deps.fetchPage ?? defaultFetchPage;
    let host = '';
    try {
        host = new URL(url).hostname.toLowerCase();
    } catch {
        return null;
    }
    const route =
        (host.includes('dood') && doodstream) ||
        (host.includes('streamtape') && streamtape) ||
        (host.includes('tapecontent') && streamtape) ||
        (host.includes('filemoon') && filemoon) ||
        (host.includes('voe') && voe) ||
        (host.includes('uqload') && uqload) ||
        (host.includes('mixdrop') && mixdrop) ||
        (host.includes('streamwish') && streamwish) ||
        (host.includes('cdnwish') && streamwish) ||
        (host.includes('wishzone') && streamwish) ||
        (host.includes('supervideo') && supervideo) ||
        (host.includes('fastream') && fastream) ||
        null;
    if (route) return route(url, fetchPage);
    return genericPacked(url, fetchPage);
}
