/**
 * Stream validation, ranking and browser gating (Phase 0 hardening, area 5).
 *
 * One module, three users: the Android playback path, the web player and the
 * measurement scripts. It therefore imports nothing platform-specific — the
 * transport is injected as `ByteFetch` — and it never assumes a header or a
 * status means what the label says: every check reads the bytes.
 *
 * The rules come from the failures measured in NOTES §4.7/§4.8:
 *   - a playlist must parse, and its first segment must return media bytes;
 *   - a playlist whose segments are image bytes is not a video (judged by
 *     segment content, not extension: hscow names TS segments `.jpg`);
 *   - a 403/429/522 body is frequently an HTML page, not an error document;
 *   - a host that ignores `Range` cannot be seeked and, on Android, stalls.
 *   - muxed TS audio languages come from the segment PMT when the playlist
 *     declares no renditions (hscow files: hin/tam/tel/kan/mal/eng in one TS).
 */

import { parseTsStreams } from './ts-parse';

/** A source as the core hands it to a player (headers included, §16.5). */
export interface StreamLike {
    url: string;
    type: string;
    quality: string;
    headers?: Record<string, string>;
}

export interface ByteResponse {
    status: number;
    contentType: string;
    bytes: Uint8Array;
    ok: boolean;
    /** Set when the request never produced a response (timeout, DNS, CORS). */
    error?: string;
}

export interface ByteRequest {
    headers?: Record<string, string>;
    /** e.g. `bytes=0-262143`; omitted when the whole body is wanted. */
    range?: string;
    timeoutMs?: number;
}

export type ByteFetch = (url: string, request?: ByteRequest) => Promise<ByteResponse>;

/** Bytes of a progressive file to ask for, and the largest body accepted. */
export const VALIDATE_PROGRESSIVE_BYTES = 262144;
export const VALIDATE_SEGMENT_BYTES = 4096;

export interface PlaylistVariant {
    height: number;
    bandwidth: number;
    uri: string;
}

export interface HlsAudioRendition {
    language: string;
    name: string;
    /** Empty for in-band audio; one URI is one audio file. */
    uri: string;
}

export interface PlaylistInfo {
    isMaster: boolean;
    variants: PlaylistVariant[];
    segments: string[];
    /** `#EXT-X-KEY` URIs; a non-empty list means AES-128 encrypted. */
    keys: string[];
    /** True when every segment is an image: CastleTV's non-english titles do this. */
    imagesOnly: boolean;
    encrypted: boolean;
    /** `#EXT-X-MEDIA` audio entries, in manifest order. */
    audioRenditions: HlsAudioRendition[];
}

const IMAGE_RE = /\.(jpe?g|png|webp|gif|avif|bmp)(\?|#|$)/i;

/** Does this URI name an image rather than a video segment? */
export function isImageUri(uri: string): boolean {
    return IMAGE_RE.test(uri.trim());
}

/**
 * The HLS subset a validator needs: variants, segment URIs, key URIs and the
 * audio entries. Deliberately not a full parser — IFRAME and `#EXT-X-MAP` are
 * ignored; the first segment is fetched as-is.
 */
export function parsePlaylist(text: string): PlaylistInfo {
    const variants: PlaylistVariant[] = [];
    const segments: string[] = [];
    const keys: string[] = [];
    const audioRenditions: HlsAudioRendition[] = [];
    let pendingVariant: { height: number; bandwidth: number } | null = null;

    for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line) continue;

        if (line.startsWith('#EXT-X-STREAM-INF')) {
            const height = Number(/RESOLUTION=\d+x(\d+)/i.exec(line)?.[1] ?? 0);
            const bandwidth = Number(/BANDWIDTH=(\d+)/i.exec(line)?.[1] ?? 0);
            pendingVariant = { height: Number.isFinite(height) ? height : 0, bandwidth };
            continue;
        }

        if (line.startsWith('#EXT-X-KEY')) {
            const uri = /URI="([^"]+)"/.exec(line)?.[1];
            if (uri) keys.push(uri);
            continue;
        }

        if (line.startsWith('#EXT-X-MEDIA')) {
            if (/TYPE=AUDIO/i.test(line)) {
                audioRenditions.push({
                    language: /LANGUAGE="([^"]+)"/i.exec(line)?.[1] ?? '',
                    name: /NAME="([^"]+)"/i.exec(line)?.[1] ?? '',
                    uri: /URI="([^"]+)"/i.exec(line)?.[1] ?? '',
                });
            }
            continue;
        }

        if (line.startsWith('#')) continue;

        if (pendingVariant) {
            variants.push({ ...pendingVariant, uri: line });
            pendingVariant = null;
        } else {
            segments.push(line);
        }
    }

    return {
        isMaster: variants.length > 0,
        variants,
        segments,
        keys,
        imagesOnly: segments.length > 0 && segments.every(isImageUri),
        encrypted: keys.length > 0,
        audioRenditions,
    };
}

/**
 * The audio languages a playlist can support. One URI is one audio file, so
 * two labels on one URI are not two languages: they are a conflict and become
 * Unknown. In-band audio (no URI) is one file too, so it gets the same rule.
 */
export function declaredAudioLanguages(info: PlaylistInfo): {
    languages: string[];
    declared: boolean;
    ambiguous: boolean;
} {
    const groups = new Map<string, Set<string>>();
    for (const rendition of info.audioRenditions) {
        const language = rendition.language.trim();
        if (!language) continue;
        const key = rendition.uri.trim() || '__inband__';
        const languages = groups.get(key) ?? new Set<string>();
        languages.add(language);
        groups.set(key, languages);
    }
    const languages = new Set<string>();
    let ambiguous = false;
    for (const group of groups.values()) {
        if (group.size === 1) languages.add([...group][0] as string);
        else ambiguous = true;
    }
    return { languages: [...languages], declared: groups.size > 0, ambiguous };
}

export type SniffKind = 'playlist' | 'html' | 'json' | 'empty' | 'image' | 'media';

/**
 * What the bytes are, not what the header claims. VixSrc's CDN labels MPEG-TS
 * segments `text/html`, and several rejected requests answer with an HTML page
 * under a `video/*` content type — both were measured in §4.7. Image magic is
 * checked too: hscow/castletv serve TS segments named `.jpg`, and judging by
 * extension rejected real 720p video as an image playlist (measured
 * 2026-12-17 on Spider-Man/Odyssey: segment bytes are TS, names are .jpg).
 */
export function sniffKind(bytes: Uint8Array): SniffKind {
    if (bytes.length === 0) return 'empty';
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image';
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image';
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return 'image';
    if (
        bytes.length >= 12 &&
        bytes[0] === 0x52 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x46 &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50
    )
        return 'image';
    // A UTF-8 BOM is three latin1 bytes, so it has to be skipped before decoding.
    const start = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
    const head = new TextDecoder('latin1').decode(bytes.subarray(start, start + 64)).trimStart();
    if (head.startsWith('#EXTM3U')) return 'playlist';
    const first = head[0];
    if (first === '<') return 'html';
    if (first === '{' || first === '[') return 'json';
    return 'media';
}

export interface ValidationStep {
    step: 'master' | 'child' | 'key' | 'segment' | 'range';
    status: number;
    contentType: string;
    bytes: number;
    url: string;
}

export interface Validation {
    valid: boolean;
    kind: 'hls' | 'dash' | 'progressive' | 'unknown';
    /** Variant heights, highest first; empty for a media playlist. */
    heights: number[];
    steps: ValidationStep[];
    /** Null when valid; a short, user-facing reason otherwise. */
    reason: string | null;
    /** Progressive only: false when the host answers 200 with the whole file. */
    rangeSupported: boolean | null;
    /** HLS only: the playlist is AES-128 encrypted, so a key fetch happens too. */
    encrypted: boolean;
    /** HLS/DASH only: image playlist (no video). */
    imagesOnly: boolean;
    /** Languages the manifest itself names, one entry per distinct audio file. */
    audioLanguages: string[];
    /** True when the manifest has audio entries that name a language. */
    audioDeclared: boolean;
    /** True when two language labels point at the same audio file. */
    audioAmbiguous: boolean;
    /** Set by a caller that decided to try the source anyway (e.g. playback). */
    unverified?: boolean;
}

export interface ValidateOptions {
    timeoutMs?: number;
}

function hostPath(url: string): string {
    try {
        const parsed = new URL(url);
        return `${parsed.host}${parsed.pathname}`;
    } catch {
        return 'invalid-url';
    }
}

function emptyValidation(kind: Validation['kind'] = 'unknown'): Validation {
    return {
        valid: false,
        kind,
        heights: [],
        steps: [],
        reason: null,
        rangeSupported: null,
        encrypted: false,
        imagesOnly: false,
        audioLanguages: [],
        audioDeclared: false,
        audioAmbiguous: false,
    };
}

/** A playlist fetched under a URL that does not end in `.m3u8` is still a playlist. */
function looksLikeHls(source: StreamLike): boolean {
    if (source.type === 'hls') return true;
    return /\.m3u8(\?|#|$)/i.test(source.url);
}

/** A DASH source is a manifest, not a progressive file: parsing it is the check. */
function looksLikeDash(source: StreamLike): boolean {
    if (source.type === 'dash') return true;
    return /\.mpd(\?|#|$)/i.test(source.url);
}

function attribute(tag: string, name: string): string {
    return new RegExp(`\\b${name}="([^"]*)"`, 'i').exec(tag)?.[1] ?? '';
}

function dashHeights(text: string): number[] {
    const heights = new Set<number>();
    for (const match of text.matchAll(/<Representation\b[^>]*>/gi)) {
        const height = Number(attribute(match[0], 'height'));
        if (Number.isFinite(height) && height > 0) heights.add(height);
    }
    // Some packagers put the cap on the AdaptationSet, not each Representation.
    for (const match of text.matchAll(/<AdaptationSet\b[^>]*>/gi)) {
        const height = Number(attribute(match[0], 'maxHeight') || attribute(match[0], 'height'));
        if (Number.isFinite(height) && height > 0) heights.add(height);
    }
    return [...heights].sort((a, b) => b - a);
}

function dashAudio(text: string): { languages: string[]; declared: boolean } {
    const languages = new Set<string>();
    let declared = false;
    for (const match of text.matchAll(/<AdaptationSet\b[^>]*>/gi)) {
        const tag = match[0];
        const type = attribute(tag, 'contentType').toLowerCase();
        const mime = attribute(tag, 'mimeType').toLowerCase();
        if (type !== 'audio' && !mime.startsWith('audio/')) continue;
        const language = attribute(tag, 'lang').trim();
        if (!language) continue;
        declared = true;
        languages.add(language);
    }
    return { languages: [...languages], declared };
}

/**
 * Reads an MPD without pretending to be a DASH player: it proves the bytes are
 * a manifest with representations, and reports the heights and audio languages
 * it declares. A segment fetch would need a full segment-template resolver.
 */
async function validateDash(
    source: StreamLike,
    fetchBytes: ByteFetch,
    context: { timeoutMs: number; steps: ValidationStep[] },
): Promise<Validation> {
    const master = await fetchBytes(source.url, {
        headers: source.headers ?? {},
        timeoutMs: context.timeoutMs,
    });
    context.steps.push({
        step: 'master',
        status: master.status,
        contentType: master.contentType,
        bytes: master.bytes.length,
        url: hostPath(source.url),
    });
    if (master.error) return { ...emptyValidation('dash'), steps: context.steps, reason: master.error };
    if (master.status < 200 || master.status >= 300) {
        return { ...emptyValidation('dash'), steps: context.steps, reason: `master HTTP ${master.status}` };
    }
    const text = new TextDecoder('utf-8').decode(master.bytes);
    if (!/<MPD[\s>]/i.test(text)) {
        return {
            ...emptyValidation('dash'),
            steps: context.steps,
            reason: sniffKind(master.bytes) === 'html' ? 'master is an HTML page' : 'master is not an MPD',
        };
    }
    if (!/<Representation[\s>]/i.test(text)) {
        return { ...emptyValidation('dash'), steps: context.steps, reason: 'MPD without representations' };
    }
    const heights = dashHeights(text);
    const audio = dashAudio(text);
    return {
        ...emptyValidation('dash'),
        valid: true,
        heights,
        steps: context.steps,
        audioLanguages: audio.languages,
        audioDeclared: audio.declared,
    };
}

/**
 * Fetches what a player would fetch, and decides whether the source can play.
 *
 * HLS: master -> (best variant under 1080p) -> child -> first segment.
 * Progressive: one ranged GET, then a content sniff.
 * Every step is kept in `steps` so a failure names the phase, not just "no".
 */
export async function validateSource(
    source: StreamLike,
    fetchBytes: ByteFetch,
    options: ValidateOptions = {},
): Promise<Validation> {
    const timeoutMs = options.timeoutMs ?? 12000;
    const headers = source.headers ?? {};
    const steps: ValidationStep[] = [];

    if (!/^https?:\/\//i.test(source.url)) {
        return { ...emptyValidation('unknown'), reason: 'not an http(s) URL' };
    }

    if (looksLikeDash(source)) {
        return validateDash(source, fetchBytes, { timeoutMs, steps });
    }

    if (!looksLikeHls(source)) {
        const range = `bytes=0-${VALIDATE_PROGRESSIVE_BYTES - 1}`;
        const head = await fetchBytes(source.url, { headers, range, timeoutMs });
        steps.push({
            step: 'range',
            status: head.status,
            contentType: head.contentType,
            bytes: head.bytes.length,
            url: hostPath(source.url),
        });
        if (head.error) return { ...emptyValidation('progressive'), steps, reason: head.error };
        if (head.status < 200 || head.status >= 300) {
            return { ...emptyValidation('progressive'), steps, reason: `HTTP ${head.status}` };
        }
        // A master served from a path without `.m3u8` is a playlist, not a file.
        if (sniffKind(head.bytes) === 'playlist') {
            return validateHls(source, fetchBytes, { timeoutMs, seed: head, steps });
        }
        const kind = sniffKind(head.bytes);
        const rangeSupported = head.status === 206;
        if (kind === 'empty') return { ...emptyValidation('progressive'), steps, rangeSupported, reason: 'empty body' };
        if (kind === 'html')
            return { ...emptyValidation('progressive'), steps, rangeSupported, reason: 'HTML instead of media' };
        if (kind === 'json')
            return { ...emptyValidation('progressive'), steps, rangeSupported, reason: 'JSON instead of media' };
        if (kind === 'image')
            return {
                ...emptyValidation('progressive'),
                steps,
                rangeSupported,
                imagesOnly: true,
                reason: 'image instead of media',
            };
        if (/^text\//i.test(head.contentType)) {
            return {
                ...emptyValidation('progressive'),
                steps,
                rangeSupported,
                reason: `text body (${head.contentType})`,
            };
        }
        return {
            ...emptyValidation('progressive'),
            valid: true,
            steps,
            rangeSupported,
            reason: null,
        };
    }

    return validateHls(source, fetchBytes, { timeoutMs, steps });
}

async function validateHls(
    source: StreamLike,
    fetchBytes: ByteFetch,
    context: { timeoutMs: number; steps: ValidationStep[]; seed?: ByteResponse },
): Promise<Validation> {
    const headers = source.headers ?? {};
    const steps = context.steps;

    const master = context.seed ?? (await fetchBytes(source.url, { headers, timeoutMs: context.timeoutMs }));
    if (!context.seed) {
        steps.push({
            step: 'master',
            status: master.status,
            contentType: master.contentType,
            bytes: master.bytes.length,
            url: hostPath(source.url),
        });
    }
    if (master.error) return { ...emptyValidation('hls'), steps, reason: master.error };
    if (master.status < 200 || master.status >= 300) {
        return { ...emptyValidation('hls'), steps, reason: `master HTTP ${master.status}` };
    }
    const masterKind = sniffKind(master.bytes);
    if (masterKind !== 'playlist') {
        return {
            ...emptyValidation('hls'),
            steps,
            reason: masterKind === 'html' ? 'master is an HTML page' : 'master is not a playlist',
        };
    }

    const parsed = parsePlaylist(new TextDecoder('utf-8').decode(master.bytes));
    let playlistUrl = source.url;
    let playlist = parsed;

    // The master's own RESOLUTION lines are host-declared evidence, kept
    // even when the child/segment probe below fails (measured 2026-12-21:
    // Dune 2 / Home Alone Auto masters lost their 1080p+ heights entirely
    // when a proxied child fetch timed out, leaving a bare "Auto").
    const declaredHeights = [
        ...new Set(parsed.variants.map((variant) => variant.height).filter((height) => height > 0)),
    ].sort((a, b) => b - a);

    if (parsed.isMaster) {
        const variants = [...parsed.variants].sort((a, b) => b.height - a.height || b.bandwidth - a.bandwidth);
        const preferred = variants.find((variant) => variant.height > 0 && variant.height <= 1080) ?? variants[0];
        if (!preferred) return { ...emptyValidation('hls'), steps, reason: 'master without variants' };
        playlistUrl = new URL(preferred.uri, source.url).href;
        const child = await fetchBytes(playlistUrl, { headers, timeoutMs: context.timeoutMs });
        steps.push({
            step: 'child',
            status: child.status,
            contentType: child.contentType,
            bytes: child.bytes.length,
            url: hostPath(playlistUrl),
        });
        if (child.status < 200 || child.status >= 300 || sniffKind(child.bytes) !== 'playlist') {
            return {
                ...emptyValidation('hls'),
                heights: declaredHeights,
                steps,
                reason: `child playlist HTTP ${child.status}`,
            };
        }
        playlist = parsePlaylist(new TextDecoder('utf-8').decode(child.bytes));
        if (playlist.isMaster) return { ...emptyValidation('hls'), steps, reason: 'child playlist is another master' };
    }

    const heights = parsed.variants
        .map((variant) => variant.height)
        .filter((height) => height > 0)
        .sort((a, b) => b - a);
    const audio = declaredAudioLanguages(parsed.audioRenditions.length > 0 ? parsed : playlist);

    if (playlist.segments.length === 0) {
        return { ...emptyValidation('hls'), heights, steps, reason: 'playlist without segments' };
    }
    // NOTE: no extension-based image rejection here. hscow serves TS
    // segments named .jpg; the verdict below is by segment bytes (above).

    // Probe the first segment — and, when it comes back empty or as an
    // image, the next two (measured: one buzz rendition serves a
    // header-only first segment at the origin while its second segment is
    // full media, which is a broken probe target, not a dead stream; the
    // planetary CDN likewise interleaves 72-byte WEBP placeholder
    // segments among real TS segments — segment 0 is WEBP on Spider-Man /
    // Dune 2 / Home Alone while segment 1 is TS, so one image segment
    // must not condemn the master). HTTP/HTML/JSON answers are facts
    // about the stream and still fail immediately; only a run of nothing
    // but images across every probed segment is an image playlist.
    let segment: ByteResponse | null = null;
    for (let index = 0; index < Math.min(3, playlist.segments.length); index += 1) {
        const segmentUrl = new URL(playlist.segments[index] as string, playlistUrl).href;
        segment = await fetchBytes(segmentUrl, {
            headers,
            timeoutMs: context.timeoutMs,
            range: `bytes=0-${VALIDATE_SEGMENT_BYTES - 1}`,
        });
        steps.push({
            step: 'segment',
            status: segment.status,
            contentType: segment.contentType,
            bytes: segment.bytes.length,
            url: hostPath(segmentUrl),
        });
        if (segment.error) return { ...emptyValidation('hls'), heights, steps, reason: segment.error };
        if (segment.status < 200 || segment.status >= 300) {
            return { ...emptyValidation('hls'), heights, steps, reason: `first segment HTTP ${segment.status}` };
        }
        const kind = sniffKind(segment.bytes);
        if (kind === 'html') return { ...emptyValidation('hls'), heights, steps, reason: 'first segment is HTML' };
        if (kind === 'json') return { ...emptyValidation('hls'), heights, steps, reason: 'first segment is JSON' };
        if (kind !== 'empty' && kind !== 'image') break;
    }
    if (segment && sniffKind(segment.bytes) === 'image') {
        return { ...emptyValidation('hls'), heights, steps, imagesOnly: true, reason: 'image playlist' };
    }
    if (!segment || sniffKind(segment.bytes) === 'empty') {
        return { ...emptyValidation('hls'), heights, steps, reason: 'first segment is empty' };
    }

    // Muxed TS declares no renditions in the playlist; its PMT does (and is
    // the only truthful language list for those files — provider labels for
    // the same bytes conflict across languages and get dropped as Unknown).
    let audioLanguages = audio.languages;
    let audioDeclared = audio.declared;
    let audioAmbiguous = audio.ambiguous;
    if (!audioDeclared) {
        const ts = parseTsStreams(segment.bytes);
        if (ts && ts.audio.length > 0) {
            const langs = [...new Set(ts.audio.map((a) => a.lang).filter((l): l is string => l !== null))];
            if (langs.length > 0) {
                audioLanguages = langs;
                audioDeclared = true;
                audioAmbiguous = false;
            }
        }
    }

    return {
        ...emptyValidation('hls'),
        valid: true,
        heights,
        steps,
        encrypted: playlist.encrypted || parsed.encrypted,
        imagesOnly: false,
        audioLanguages,
        audioDeclared,
        audioAmbiguous,
    };
}

/**
 * Discovery is not enough: a source that failed validation is ranked last, so a
 * working 720p beats a 2160p host that has already refused a byte of itself.
 */
export function sourceScore(source: StreamLike, validation?: Validation): number {
    if (/googleusercontent\.com$/i.test(safeHost(source.url))) return -1;
    if (validation && !validation.valid) return -2;
    const height = Number(/(\d{3,4})/.exec(source.quality ?? '')?.[1] ?? 0);
    if (source.type === 'hls' || source.type === 'dash') return 2000 + (validation?.imagesOnly ? -500 : 0) + height;
    if (height > 0 && height <= 1080) return 1000 + height;
    return 500;
}

function safeHost(url: string): string {
    try {
        return new URL(url).host;
    } catch {
        return '';
    }
}

/**
 * Highest score first, stable for equal scores, never mutating the input.
 * A validated-away source sinks below every other source but is still returned:
 * the player may still try it if everything else fails.
 */
export function rankSources<T extends StreamLike>(sources: T[], validations?: Map<string, Validation>): T[] {
    return sources
        .map((source, index) => ({ source, index, score: sourceScore(source, validations?.get(source.url)) }))
        .sort((a, b) => b.score - a.score || a.index - b.index)
        .map((entry) => entry.source);
}

export interface BrowserCaps {
    /** `native` (Safari), `hlsjs` (MediaSource + the loader), `none`. */
    hls: 'native' | 'hlsjs' | 'none';
    mp4: boolean;
    mkv: boolean;
    webm: boolean;
}

export interface WebVerdict {
    playable: boolean;
    /** Null when playable; short enough for a UI line. */
    reason: string | null;
}

/**
 * The web gate: never offer a source the browser provably cannot play, and say
 * why. HLS needs either native support or hls.js over CORS; DASH needs a module
 * this build does not ship; MKV is Android-only in practice.
 */
export function webPlayability(source: StreamLike, caps: BrowserCaps): WebVerdict {
    const type = source.type === 'http' ? extensionType(source.url) : source.type;
    if (type === 'hls') {
        if (caps.hls === 'none')
            return { playable: false, reason: 'HLS needs a JavaScript loader this browser cannot run' };
        return { playable: true, reason: null };
    }
    if (type === 'dash') return { playable: false, reason: 'DASH needs a dash.js module this build does not ship' };
    if (type === 'mkv')
        return { playable: caps.mkv ? true : false, reason: caps.mkv ? null : 'MKV is not playable in this browser' };
    if (type === 'webm')
        return {
            playable: caps.webm ? true : false,
            reason: caps.webm ? null : 'WebM is not playable in this browser',
        };
    if (!caps.mp4) return { playable: false, reason: 'MP4 is not playable in this browser' };
    return { playable: true, reason: null };
}

/** The container a URL names, used when a source arrives as `type: 'http'`. */
export function extensionType(url: string): string {
    const path = url.split(/[?#]/)[0]?.toLowerCase() ?? '';
    const extension = path.slice(path.lastIndexOf('.') + 1);
    switch (extension) {
        case 'm3u8':
            return 'hls';
        case 'mpd':
            return 'dash';
        case 'mkv':
            return 'mkv';
        case 'webm':
            return 'webm';
        case 'm4v':
            return 'mp4';
        case 'mp4':
            return 'mp4';
        default:
            return 'http';
    }
}

/**
 * A `<video>` element fetches media in no-cors mode, so progressive files play
 * cross-origin without `Access-Control-Allow-Origin`. HLS through hls.js uses
 * fetch/XHR, so it does need CORS. This is the difference the gate encodes.
 */
export function needsCors(source: StreamLike): boolean {
    const type = source.type === 'http' ? extensionType(source.url) : source.type;
    return type === 'hls' || type === 'dash';
}
