import { resolveSources, type ProviderMediaObject, type ResolvedSource } from '../../core/out/swift-core.js';

/**
 * Throwaway playback spike for Phase 0 item (d) (D17).
 *
 * Phase 0 could not answer "do `source.headers` reach the manifest *and* every
 * segment, with no proxy" because that needed a player. This runs the rewritten
 * reference adapters on the device, picks the best source that the host-side
 * verification found valid for each working adapter, and plays it with
 * `source.headers` and an explicit container type — then reports whether a first
 * frame rendered.
 *
 * Spike-only: Phase 8 builds the real player.
 */

export const PLAYBACK_TIMEOUT_MS = 15000;
export const PLAYBACK_HOLD_MS = 2500;

export const PLAYBACK_MEDIA: ProviderMediaObject = {
    type: 'movie',
    tmdbId: '550',
    releaseYear: '1999',
    imdbId: 'tt0137523',
    title: 'Fight Club',
};

export interface PlaybackTarget {
    adapter: string;
    uri: string;
    host: string;
    quality: string;
    type: 'm3u8' | 'mp4';
    headers: Record<string, string>;
}

export interface PlaybackOutcome {
    adapter: string;
    host: string;
    quality: string;
    type: string;
    headers: string[];
    loaded: boolean;
    firstFrame: boolean;
    ms: number;
    error: string | null;
    durationMs: number | null;
}

function heightOf(quality: string): number {
    const match = /(\d{3,4})/.exec(quality ?? '');
    return match ? Number(match[1]) : 0;
}

/**
 * First candidate a range request actually accepts.
 *
 * 4KHDHub's file hosts rotate per request and several answer 403 for a signed URL
 * that looks fine (measured: 3 of 5 hosts refused a `bytes=0-` request from both
 * Node and the emulator while two answered 206). Playing the highest-ranked
 * source blindly therefore proves nothing about the adapter; the player checks the
 * head first, the same way the host-side verification does.
 */
async function pickPlayable(sources: ResolvedSource[]): Promise<ResolvedSource | null> {
    const ranked = [...sources].sort((a, b) => {
        const score = (source: ResolvedSource) => {
            if (/googleusercontent\.com$/i.test(hostOf(source.url))) return -1;
            const height = heightOf(source.quality);
            if (source.type === 'hls' || source.type === 'dash') return 2000 + height;
            if (height > 0 && height <= 1080) return 1000 + height;
            return 500;
        };
        return score(b) - score(a);
    });

    for (const source of ranked.slice(0, 6)) {
        try {
            const response = await fetch(source.url, {
                headers: { ...source.headers, Range: 'bytes=0-1' },
            });
            if (response.ok) {
                void response.body?.cancel?.();
                return source;
            }
        } catch {
            // try the next candidate
        }
    }
    return null;
}

export async function buildPlaybackTargets(
    onProgress: (message: string) => void,
): Promise<PlaybackTarget[]> {
    onProgress('resolving sources on this device');
    const providers = await resolveSources(PLAYBACK_MEDIA, { timeoutMs: 20000 });
    const targets: PlaybackTarget[] = [];
    for (const provider of providers) {
        if (!provider.id.startsWith('ref-') || !provider.ok) continue;
        onProgress(`checking ${provider.id}`);
        const source = await pickPlayable(provider.sources);
        if (!source) continue;
        targets.push({
            adapter: provider.id,
            uri: source.url,
            host: hostOf(source.url),
            quality: source.quality,
            type: source.type === 'hls' || source.type === 'dash' ? 'm3u8' : 'mp4',
            headers: source.headers,
        });
    }
    // The adapters the host-side verification found valid first, so the spike
    // reaches a playable source before spending its budget on 403s.
    const order = ['ref-castletv', 'ref-vixsrc', 'ref-4khdhub'];
    const rank = (id: string) => {
        const index = order.indexOf(id);
        return index === -1 ? 90 : index;
    };
    return targets.sort((a, b) => rank(a.adapter) - rank(b.adapter));
}

export function hostOf(url: string): string {
    try {
        return new URL(url).host;
    } catch {
        return 'invalid-url';
    }
}

export function logPlayback(message: string): void {
    console.log('[playback]', message);
}

/** logcat truncates long lines; the same chunking as the spike JSON. */
export function logPlaybackJson(json: string): void {
    const size = 3000;
    for (let offset = 0, index = 0; offset < json.length; offset += size, index++) {
        console.log('[playback-json]', index, json.slice(offset, offset + size));
    }
}
