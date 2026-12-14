import type { StreamSource } from '../data/models';
import type { Validation } from './validator';

const HEIGHTS = new Set([2160, 1440, 1080, 720, 576, 540, 480, 360, 240]);

export function qualityFromUrl(url: string): number | null {
    let path: string;
    try {
        path = decodeURIComponent(new URL(url).pathname);
    } catch {
        return null;
    }
    const found: number[] = [];
    for (const match of path.matchAll(/(?:^|[^0-9])(2160|1440|1080|720|576|540|480|360|240)(?:p)?(?:[^0-9]|$)/gi)) {
        const height = Number(match[1]);
        if (HEIGHTS.has(height)) found.push(height);
    }
    if (found.length === 0) return null;
    return Math.max(...found);
}

const DUB_WORDS: Record<string, string> = {
    hindi: 'hi',
    hin: 'hi',
    tamil: 'ta',
    tam: 'ta',
    telugu: 'te',
    tel: 'te',
    kannada: 'kn',
    kan: 'kn',
    malayalam: 'ml',
    mal: 'ml',
    bengali: 'bn',
    bangla: 'bn',
    marathi: 'mr',
    punjabi: 'pa',
    gujarati: 'gu',
    english: 'en',
    eng: 'en',
    japanese: 'ja',
    jpn: 'ja',
    korean: 'ko',
    kor: 'ko',
    spanish: 'es',
    spa: 'es',
    french: 'fr',
    fre: 'fr',
    german: 'de',
    ger: 'de',
    ita: 'it',
    italian: 'it',
    rus: 'ru',
    russian: 'ru',
    ara: 'ar',
    arabic: 'ar',
    por: 'pt',
    portuguese: 'pt',
    // Bare ISO 639-1 codes: VixSrc's master playlist sends `LANGUAGE="eng"`,
    // but other providers send `en`, and a code is a language too (D42).
    en: 'en',
    hi: 'hi',
    ta: 'ta',
    te: 'te',
    kn: 'kn',
    ml: 'ml',
    bn: 'bn',
    mr: 'mr',
    pa: 'pa',
    gu: 'gu',
    ja: 'ja',
    ko: 'ko',
    es: 'es',
    fr: 'fr',
    de: 'de',
    it: 'it',
    ru: 'ru',
    ar: 'ar',
    pt: 'pt',
};

export function audioHints(url: string, labels: string[] = []): string[] {
    const codes = new Set<string>();
    // Tokens, not surrounded words: CastleTV labels its track `English` on its
    // own, and the old boundary regex needed a non-alphanumeric on both sides,
    // so the English track carried no hint at all and a 720p VixSrc stream
    // outranked it (D42).
    const text = labels.filter(Boolean).join(' ').toLowerCase();
    for (const token of text.split(/[^a-z0-9]+/)) {
        const code = DUB_WORDS[token];
        if (code) codes.add(code);
    }
    try {
        const path = decodeURIComponent(new URL(url).pathname);
        for (const part of path.split(/[/_.\-\s]+/)) {
            const code = DUB_WORDS[part.toLowerCase()];
            if (code) codes.add(code);
        }
    } catch {
        // not a URL we can parse
    }
    return [...codes];
}

/** Query names that identify the request, not the media. */
const VOLATILE_PARAMS = new Set([
    'token',
    'sig',
    'signature',
    'expires',
    'expiry',
    'exp',
    'policy',
    'key-pair-id',
    'hmac',
    'auth',
    'authorization',
]);

function isVolatileParam(name: string): boolean {
    const lower = name.toLowerCase();
    return (
        VOLATILE_PARAMS.has(lower) ||
        lower.startsWith('x-amz-') ||
        lower.startsWith('x-goog-') ||
        lower.startsWith('x-ms-')
    );
}

function isTrackingParam(name: string): boolean {
    const lower = name.toLowerCase();
    return (
        lower.startsWith('utm_') ||
        ['fbclid', 'gclid', 'dclid', 'msclkid', 'mc_cid', 'mc_eid', 'igshid', 'ref_src', 'ref_url'].includes(
            lower,
        )
    );
}

/**
 * Identity for one media file, not one URL string. Signature and tracking
 * parameters do not change the bytes, but content selectors (`audio`, `id`,
 * `url`, range) do: stripping every query merged distinct audio tracks. The
 * remaining parameters are sorted so their order cannot create a duplicate.
 */
export function dedupeKey(url: string): string {
    try {
        const parsed = new URL(url);
        if (/^\/(v1\/)?proxy/.test(parsed.pathname)) {
            const payload = parsed.searchParams.get('data');
            if (payload) {
                try {
                    const inner = JSON.parse(payload)?.url;
                    if (typeof inner === 'string') return dedupeKey(inner);
                } catch {
                    // fall through
                }
            }
        }
        const params: [string, string][] = [];
        for (const [name, value] of parsed.searchParams) {
            if (isVolatileParam(name) || isTrackingParam(name)) continue;
            params.push([name, value]);
        }
        params.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
        const query = params.length > 0 ? `?${new URLSearchParams(params).toString()}` : '';
        return `${parsed.host}${parsed.pathname}${query}`;
    } catch {
        return url;
    }
}

export function scoreSource(source: StreamSource, validation?: Validation): number {
    let host = '';
    try {
        host = new URL(source.url).host;
    } catch {
        host = '';
    }
    if (/googleusercontent\.com$/i.test(host)) return -1;
    if (validation && !validation.valid) return -2;
    const height = Number((source.quality ?? '').match(/\d{3,4}/)?.[0] ?? 0);
    if (source.type === 'hls' || source.type === 'dash') return 2000 + height;
    if (height > 0 && height <= 1080) return 1000 + height;
    return 500;
}

export interface ParsedPlaylist {
    isMaster: boolean;
    heights: number[];
    audio: string[];
    audioCodecs: string[];
    codec: string;
    segments: number;
    imageOnly: boolean;
    imageHead: boolean;
}

export function parsePlaylist(text: string): ParsedPlaylist {
    const heights = new Set<number>();
    const audio = new Set<string>();
    const codecs = new Set<string>();
    const audioCodecs = new Set<string>();
    const segments: string[] = [];
    let isMaster = false;

    const audioCodecOf = (text: string): string => {
        const lower = text.toLowerCase();
        const pairs: [string, string][] = [
            ['mp4a', 'aac'],
            ['ac-3', 'ac3'],
            ['ec-3', 'eac3'],
            ['dtsc', 'dts'],
            ['dtsh', 'dts'],
            ['opus', 'opus'],
            ['flac', 'flac'],
        ];
        for (const [needle, name] of pairs) {
            if (lower.includes(needle)) return name;
        }
        return '';
    };

    const codecOf = (text: string): string => {
        if (/avc1|V_MPEG4\/ISO\/AVC/i.test(text)) return 'avc';
        if (/hvc1|hev1|V_MPEGH\/ISO\/HEVC/i.test(text)) return 'hevc';
        if (/av01|V_AV1/i.test(text)) return 'av1';
        return '';
    };

    for (const raw of text.split(/\r?\n/)) {
        const line = raw.trim();
        if (!line) continue;
        if (line.startsWith('#EXT-X-STREAM-INF')) {
            isMaster = true;
            const heightMatch = /RESOLUTION=\d+x(\d+)/i.exec(line);
            if (heightMatch) heights.add(Number(heightMatch[1]));
            const language = /(?:^|,)LANGUAGE="([^"]+)"/i.exec(line)?.[1];
            if (language) audio.add(language);
            const codecsAttr = /CODECS="([^"]+)"/i.exec(line)?.[1];
            if (codecsAttr) {
                const codec = codecOf(codecsAttr);
                if (codec) codecs.add(codec);
                const sound = audioCodecOf(codecsAttr);
                if (sound) audioCodecs.add(sound);
            }
            continue;
        }
        if (line.startsWith('#EXT-X-MEDIA')) {
            if (/TYPE=AUDIO/i.test(line)) {
                const language = /LANGUAGE="([^"]+)"/i.exec(line)?.[1];
                const name = /NAME="([^"]+)"/i.exec(line)?.[1];
                if (language) audio.add(language);
                else if (name && DUB_WORDS[name.toLowerCase()]) audio.add(DUB_WORDS[name.toLowerCase()]!);
            }
            continue;
        }
        if (line.startsWith('#')) continue;
        segments.push(line);
    }

    const isImage = (segment: string): boolean => /\.(jpe?g|png|webp|gif|avif)(\?|$)/i.test(segment);
    const imageOnly = segments.length > 0 && segments.every(isImage);
    const imageHead = segments.length >= 3 && segments.slice(0, 3).every(isImage);

    return {
        isMaster,
        heights: [...heights],
        audio: [...audio],
        audioCodecs: [...audioCodecs],
        codec: codecs.has('avc') ? 'avc' : ([...codecs][0] ?? ''),
        segments: segments.length,
        imageOnly,
        imageHead,
    };
}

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
