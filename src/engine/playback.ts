import { resolveSources, type ProviderMediaObject, type ResolvedSource } from '../../core/out/swift-core.js';
import { rankSources, validateSource, type ByteFetch, type Validation } from './validator';

/**
 * Dev-only playback targets for the Phase 0 spike.
 *
 * Selection used to be a hand-written score plus a one-byte `Range` probe. It now
 * goes through the same `validator` the browser player uses: every candidate is
 * validated (playlist parses, first segment returns media, not an image playlist,
 * not an HTML error page), failures sink to the bottom, and the first *valid*
 * source in rank order is returned. The ranking itself is unchanged from the one
 * that was measured in §4.7, so the device numbers stay comparable.
 */

export const PLAYBACK_TIMEOUT_MS = 15000;
export const PLAYBACK_HOLD_MS = 2500;

/**
 * How many ranked sources to validate, and how many at once. Ten, because
 * CastleTV often lists several image playlists before the real one: with a limit
 * of 8 the working source was the ninth and the adapter was reported as having
 * nothing playable.
 */
const VALIDATE_LIMIT = 12;
const VALIDATE_CONCURRENCY = 4;
const VALIDATE_TIMEOUT_MS = 8000;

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

/** `fetch` with the source's own headers, as the player will send them. */
export function deviceFetch(headers: Record<string, string>): ByteFetch {
    return async (url, request = {}) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), request.timeoutMs ?? VALIDATE_TIMEOUT_MS);
        try {
            const response = await fetch(url, {
                headers: {
                    ...headers,
                    ...(request.headers ?? {}),
                    ...(request.range ? { Range: request.range } : {}),
                },
                redirect: 'follow',
                signal: controller.signal,
            });
            const bytes = new Uint8Array(await response.arrayBuffer());
            return {
                status: response.status,
                contentType: (response.headers.get('content-type') ?? '').toLowerCase(),
                bytes,
                ok: response.ok,
            };
        } catch (error) {
            const name = (error as { name?: string } | null)?.name;
            return {
                status: 0,
                contentType: '',
                bytes: new Uint8Array(),
                ok: false,
                error: name === 'AbortError' ? 'timeout' : String((error as Error)?.message ?? error).slice(0, 120),
            };
        } finally {
            clearTimeout(timer);
        }
    };
}

async function mapLimit<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
    const results = new Array<R>(items.length);
    let next = 0;
    const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (next < items.length) {
            const index = next++;
            results[index] = await worker(items[index] as T);
        }
    });
    await Promise.all(runners);
    return results;
}

/**
 * The highest-ranked source whose bytes actually play.
 *
 * 4KHDHub's file hosts rotate per request and several answer 403 for a signed URL
 * that looks fine (measured: 3 of 5 hosts refused), so "the adapter returned a
 * source" is not the same as "a player can open it".
 */
export async function pickPlayable(
    sources: ResolvedSource[],
): Promise<{ source: ResolvedSource; validation: Validation } | null> {
    const ranked = rankSources(sources).slice(0, VALIDATE_LIMIT);
    const validations = await mapLimit(ranked, VALIDATE_CONCURRENCY, async (source) =>
        validateSource(source, deviceFetch(source.headers), { timeoutMs: VALIDATE_TIMEOUT_MS }),
    );
    const byUrl = new Map(ranked.map((source, index) => [source.url, validations[index] as Validation]));

    const ordered = rankSources(ranked, byUrl);
    for (const source of ordered) {
        const validation = byUrl.get(source.url);
        if (validation?.valid) return { source, validation };
    }

    // Nothing passed the pre-check. Try the best-ranked source anyway and mark it:
    // a host that refuses a probe can still serve the player, and the alternative
    // is reporting an adapter as dead when it may only be a stale signed URL.
    const best = ordered[0];
    const validation = best ? byUrl.get(best.url) : undefined;
    return best && validation ? { source: best, validation: { ...validation, unverified: true } as Validation } : null;
}

export async function buildPlaybackTargets(onProgress: (message: string) => void): Promise<PlaybackTarget[]> {
    onProgress('resolving sources on this device');
    const providers = await resolveSources(PLAYBACK_MEDIA, { timeoutMs: 20000 });
    const targets: PlaybackTarget[] = [];
    for (const provider of providers) {
        if (!provider.id.startsWith('ref-') || !provider.ok) continue;
        onProgress(`validating ${provider.id}`);
        const picked = await pickPlayable(provider.sources).catch((error: unknown) => {
            logPlayback(`pick failed ${provider.id} ${String((error as Error)?.message ?? error)}`);
            return null;
        });
        logPlayback(
            `pick ${provider.id} sources=${provider.sources.length} ${picked ? `valid=${!picked.validation.unverified}` : 'none'}`,
        );
        if (!picked) continue;
        targets.push({
            adapter: provider.id,
            uri: picked.source.url,
            host: hostOf(picked.source.url),
            quality: picked.source.quality,
            type: picked.source.type === 'hls' || picked.source.type === 'dash' ? 'm3u8' : 'mp4',
            headers: picked.source.headers,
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
