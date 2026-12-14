/**
 * One OMSS provider per reference adapter (D17).
 *
 * The reference adapters return their own stream shape (`{ url, quality, headers,
 * labelText }`). The engine's contract is `ProviderResult` (sources, subtitles,
 * diagnostics), so each adapter is wrapped in a BaseProvider: the wrapper
 * normalises the quality and type, hands the headers to `createProxyUrl` so the
 * header registry records them (§16.5), and turns a thrown error into a
 * diagnostic instead of a rejected probe — exactly like CinePro's providers.
 *
 * Spike-only in the sense that it is not part of the app's provider layer; the
 * adapter set itself is the deliverable.
 */

import { BaseProvider } from '@omss/framework';

/** `1080`, `'1080p'`, `'4K'`, `'Auto'`, `'unknown'` -> the OMSS label. */
function qualityLabel(value) {
    if (value === null || value === undefined) return 'Auto';
    const text = String(value).trim();
    if (!text || /^(auto|unknown|default|-)$/i.test(text)) return 'Auto';
    const number = Number(text);
    if (Number.isFinite(number)) return `${number}p`;
    if (/4k/i.test(text)) return '2160p';
    const match = /(\d{3,4})/.exec(text);
    return match ? `${match[1]}p` : text.slice(0, 12);
}

const TYPES = { m3u8: 'hls', mpd: 'dash', mp4: 'mp4', mkv: 'mkv', webm: 'webm' };

/** The file extension decides the type; a URL with none is a plain http file. */
function sourceType(url) {
    const path = url.split(/[?#]/)[0].toLowerCase();
    return TYPES[path.slice(path.lastIndexOf('.') + 1)] ?? 'http';
}

/** The "nothing usable" result: the reason belongs in the diagnostics channel. */
function none(name, message, severity = 'warning') {
    return {
        sources: [],
        subtitles: [],
        diagnostics: [{ code: 'PROVIDER_ERROR', message: `${name}: ${message}`, field: '', severity }],
    };
}

export function makeReferenceProvider(adapter) {
    class ReferenceAdapterProvider extends BaseProvider {
        constructor() {
            super();
            this.id = `ref-${adapter.id}`;
            this.name = adapter.name;
            this.weight = adapter.weight;
            this.enabled = true;
            this.BASE_URL = '';
            this.HEADERS = {};
            this.capabilities = { supportedContentTypes: ['movies', 'tv'] };
        }

        async getMovieSources(media) {
            return this.collect(media);
        }

        async getTVSources(media) {
            return this.collect(media);
        }

        async collect(media) {
            let list;
            try {
                list = await adapter.fn({
                    type: media.type,
                    tmdbId: String(media.tmdbId),
                    title: media.title,
                    releaseYear: media.releaseYear,
                    imdbId: media.imdbId,
                    s: media.s,
                    e: media.e,
                });
            } catch (error) {
                return none(this.name, String(error?.message ?? error).slice(0, 180), 'error');
            }

            const streams = Array.isArray(list)
                ? list.filter((stream) => stream && typeof stream.url === 'string')
                : [];
            if (streams.length === 0) return none(this.name, 'no sources returned');

            const seen = new Set();
            const sources = [];
            const subtitles = [];
            const seenSubtitles = new Set();

            for (const stream of streams) {
                // Key by URL *and* advertised audio: CastleTV returns one shared
                // master for every language track, and deduping on URL alone
                // collapsed English/Tamil/... into whichever track came first
                // (usually Hindi).
                const identity = `${stream.url}|${stream.quality ?? ''}|${(stream.audioTracks ?? [])
                    .map((track) => String(track.language ?? ''))
                    .join(',')}`;
                if (seen.has(identity)) continue;
                seen.add(identity);
                const headers = sanitizeHeaders(stream.headers);
                // Recorded, not proxied: the player sends them itself (§16.5).
                const url = this.createProxyUrl(stream.url, headers);
                sources.push({
                    url,
                    // An adapter that already parsed a playlist says so: a VixSrc
                    // master lives at /playlist/<id> and has no .m3u8 extension.
                    type: stream.type ?? sourceType(url),
                    quality: qualityLabel(stream.quality),
                    // Only the adapters that know say it (VidLink serves HEVC).
                    codec: typeof stream.codec === 'string' ? stream.codec : '',
                    audioTracks: Array.isArray(stream.audioTracks)
                        ? stream.audioTracks.filter(
                              (track) => track && typeof track.language === 'string' && track.language,
                          )
                        : [],
                    provider: { id: this.id, name: this.name },
                    streamable: true,
                    label: String(stream.labelText ?? stream.name ?? '')
                        .split('\n')[0]
                        .slice(0, 120),
                    reliability: this.weight,
                });
                for (const subtitle of stream.subtitles ?? []) {
                    if (!subtitle || typeof subtitle.url !== 'string' || seenSubtitles.has(subtitle.url)) continue;
                    seenSubtitles.add(subtitle.url);
                    subtitles.push({
                        url: subtitle.url,
                        label: String(subtitle.lang ?? subtitle.label ?? ''),
                        format: subtitle.format === 'srt' ? 'srt' : 'vtt',
                    });
                }
            }

            return { sources, subtitles, diagnostics: [] };
        }
    }

    return ReferenceAdapterProvider;
}

/** Only string, non-empty headers: a Range from one source must not leak into another. */
function sanitizeHeaders(headers) {
    if (!headers || typeof headers !== 'object') return {};
    const out = {};
    for (const [name, value] of Object.entries(headers)) {
        if (typeof value === 'string' && value.length > 0) out[name] = value;
    }
    return out;
}
