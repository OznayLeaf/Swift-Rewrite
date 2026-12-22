import type { StreamSource } from '../data/models';
import { swiftFetch } from '../platform/http';
import { audioHints } from './normalize';
import { validateSource, type ByteFetch, type ByteResponse, type Validation } from './validator';

/**
 * Source pre-flight (P4, P5): does this stream contain video, at what height?
 *
 * A label is not evidence. CastleTV labelled image-storyboard playlists `720p`
 * and the player spent the whole first-frame window on them; a 1080p file name
 * proves nothing until a variant playlist says 1080. So the sources that are
 * about to be ranked are checked against what the host really serves, and only
 * a *definitive* answer is acted on:
 *
 *   - a playlist with image segments, a master without variants, an HTTP error
 *     or a non-media body: the source is marked unplayable;
 *   - a network failure or a CORS refusal (web): the source is left as it was,
 *     because the player may still reach it even though this probe could not.
 *
 * The check is bounded: only the first few sources in rank order, in parallel,
 * with a short timeout, so startup waits for the answer it needs and no more.
 */

/** A playlist is small; a segment only needs its first bytes. */
const CHECK_TIMEOUT_MS = 4000;
/** Native has no CORS limit, so it can afford more answers. Web gets less. */
const MAX_CHECKS = 12;
const MAX_CHECKS_WEB = 6;
const BATCH_SIZE = 6;
const BATCH_SIZE_WEB = 3;
const BUDGET_MS = 5000;
/** Extra wall-clock when Auto masters are queued: their 3-hop probe through
 * the tablet tunnel legitimately outruns the 5 s budget (measured
 * 2026-12-21 on Dune 2 / Home Alone, where masters were discarded whole). */
const AUTO_MASTER_BUDGET_BONUS_MS = 4000;

function describe(error: unknown): string {
    const err = error as { name?: string; message?: string } | null;
    if (err?.name === 'AbortError') return 'timeout';
    return String(err?.message ?? error).slice(0, 120);
}

/**
 * `fetch` as the validator needs it. Native passes headers through untouched;
 * the web transport drops the ones a browser refuses and reports the failure
 * instead of throwing, so the caller can tell "blocked" from "bad media".
 */
export function httpFetchBytes(defaultTimeoutMs = CHECK_TIMEOUT_MS): ByteFetch {
    return async (url, request = {}): Promise<ByteResponse> => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), request.timeoutMs ?? defaultTimeoutMs);
        try {
            const headers: Record<string, string> = { ...(request.headers ?? {}) };
            if (request.range) headers.Range = request.range;
            const response = await swiftFetch(url, {
                method: 'GET',
                headers,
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
            return { status: 0, contentType: '', bytes: new Uint8Array(), ok: false, error: describe(error) };
        } finally {
            clearTimeout(timer);
        }
    };
}

/** A playlist-shaped source: the only kind this check can judge from bytes. */
function checkable(source: StreamSource): boolean {
    return source.type === 'hls' || source.type === 'dash' || /\.m3u8(\?|#|$)/i.test(source.url);
}

/**
 * Is the failure a fact about the stream, or only about this probe?
 * An HTTP status and a playlist that parses to images are facts; a timeout,
 * a DNS failure or a browser CORS refusal is not.
 */
function definitive(validation: Validation): boolean {
    return !validation.steps.some((step) => step.status === 0);
}

function applyValidation(source: StreamSource, validation: Validation): StreamSource {
    if (!validation.valid) {
        if (!definitive(validation)) {
            // The probe could not reach the stream (timeout/CORS), but the
            // master manifest itself declared variant heights. Those are
            // host evidence, unlike a provider label: stamp the tallest
            // and keep the source playable — the player's first-frame
            // guard, not this probe, decides whether it really plays.
            const tallest = validation.heights[0];
            if (tallest) {
                return { ...source, heights: [tallest], quality: `${tallest}p`, qualityVerified: true };
            }
            return source;
        }
        return {
            ...source,
            streamable: false,
            // The manifest can still prove the height of a source it rejected.
            ...(validation.heights.length > 0 ? { qualityVerified: true } : {}),
        };
    }
    const tallest = validation.heights[0];
    const next: StreamSource = {
        ...source,
        // A label is not a height: a media playlist with no variants leaves the
        // source unchecked instead of stamping the provider's claim as verified.
        ...(tallest
            ? { heights: [tallest], quality: `${tallest}p`, qualityVerified: true }
            : { qualityVerified: false }),
    };
    if (validation.audioDeclared) {
        // One URI is one audio file. Conflicting labels on that file are not
        // separate languages, so the source says Unknown rather than English.
        next.audio = validation.audioAmbiguous ? [] : audioHints('', validation.audioLanguages);
        next.audioVerified = true;
    }
    return next;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
    return new Promise<T | null>((resolve) => {
        const timer = setTimeout(() => resolve(null), Math.max(1, ms));
        (timer as { unref?: () => void }).unref?.();
        promise.then(
            (value) => {
                clearTimeout(timer);
                resolve(value);
            },
            () => {
                clearTimeout(timer);
                resolve(null);
            },
        );
    });
}

export interface VerifyOptions {
    platform: 'android' | 'web';
    /** Per request, and for the whole pre-flight. */
    timeoutMs?: number;
    budgetMs?: number;
    /** Total checks, across batches. */
    maxChecks?: number;
    /** Checks in one parallel batch. */
    batchSize?: number;
    fetchBytes?: ByteFetch;
}

export interface VerifyResult {
    sources: StreamSource[];
    checked: number;
    rejected: number;
}

/**
 * Checks the leading sources and returns the list with verified heights and
 * unplayable entries removed. When nothing could be verified, the input comes
 * back untouched: an unverifiable list is not an empty one.
 *
 * The first batch is the top of the rank order. If every source in it is
 * definitely dead, the next batch is checked inside the same budget, so a bad
 * run of high claims cannot hide a working source further down. Verification
 * stops as soon as it has a 1080p answer it can use.
 */
export async function verifySources(sources: readonly StreamSource[], options: VerifyOptions): Promise<VerifyResult> {
    const fetchBytes = options.fetchBytes ?? httpFetchBytes(options.timeoutMs ?? CHECK_TIMEOUT_MS);
    const maxChecks = options.maxChecks ?? (options.platform === 'web' ? MAX_CHECKS_WEB : MAX_CHECKS);
    const batchSize = Math.min(
        options.batchSize ?? (options.platform === 'web' ? BATCH_SIZE_WEB : BATCH_SIZE),
        maxChecks,
    );
    const candidates: number[] = [];
    sources.forEach((source, index) => {
        if (!checkable(source) || source.qualityVerified === true) return;
        candidates.push(index);
    });
    if (candidates.length === 0 || maxChecks <= 0) return { sources: [...sources], checked: 0, rejected: 0 };

    // Auto-labelled HLS masters carry no height claim, so label-based ranking
    // buries them below every labelled 720p — yet they are the sources that
    // actually contain 1080p/2160p renditions, and checking them takes
    // longer (master→child→segment chains). Measured
    // 2026-12-19: VidRock's planetary master sat at the back of the queue
    // and the 5 s budget expired before it was ever fetched, leaving it
    // unverified "Auto" while labelled 720p sources played. Check up to two
    // Auto masters FIRST instead: one parallel batch, heights known early,
    // and the spend is bounded by the same maxChecks.
    let hasAutoMaster = false;
    {
        const isAutoMaster = (index: number): boolean => {
            const s = sources[index]!;
            return (s.type === 'hls' || /\.m3u8(\?|#|$)/i.test(s.url)) && !/\d{3,4}/.test(s.quality ?? '');
        };
        const masters = candidates.filter(isAutoMaster).slice(0, 2);
        if (masters.length > 0) {
            hasAutoMaster = true;
            const rest = candidates.filter((index) => !masters.includes(index));
            candidates.length = 0;
            candidates.push(...masters, ...rest);
        }
    }

    const deadline =
        Date.now() + (options.budgetMs ?? BUDGET_MS + (hasAutoMaster ? AUTO_MASTER_BUDGET_BONUS_MS : 0));
    const byIndex = new Map<number, Validation>();
    let cursor = 0;

    while (cursor < candidates.length && byIndex.size < maxChecks) {
        const room = maxChecks - byIndex.size;
        const batch = candidates.slice(cursor, cursor + Math.min(batchSize, room));
        cursor += batch.length;
        if (batch.length === 0) break;

        const validateOne = async (index: number) => {
            const source = sources[index] as StreamSource;
            try {
                const validation = await validateSource(source, fetchBytes, {
                    timeoutMs: options.timeoutMs ?? CHECK_TIMEOUT_MS,
                });
                return { index, validation };
            } catch {
                // A thrown validation is the probe's failure, not the stream's.
                return { index, validation: null };
            }
        };

        // Per-item deadline, not per-batch: one slow master (three hops
        // through the tablet tunnel) must not discard siblings in the same
        // batch that already answered (measured 2026-12-21).
        const settled = (
            await Promise.all(
                batch.map(async (index) => {
                    const remaining = deadline - Date.now();
                    if (remaining <= 0) return null;
                    return withTimeout(validateOne(index), remaining);
                }),
            )
        ).filter((entry): entry is { index: number; validation: Validation | null } => entry !== null);
        if (settled.length === 0) break;

        let facts = 0;
        for (const entry of settled) {
            if (!entry.validation) continue;
            byIndex.set(entry.index, entry.validation);
            if (definitive(entry.validation)) facts += 1;
        }
        // All probes failed in an inconclusive way: trying more sources would
        // only spend the same budget on the same network problem.
        if (facts === 0) break;

        const best = [...byIndex.values()].reduce((height, validation) => {
            if (!validation.valid) return height;
            return Math.max(height, validation.heights[0] ?? 0);
        }, 0);
        if (best >= 1080) break;
    }

    const checked: StreamSource[] = [];
    let rejected = 0;
    sources.forEach((source, index) => {
        const validation = byIndex.get(index);
        if (!validation) {
            checked.push(source);
            return;
        }
        const next = applyValidation(source, validation);
        if (next.streamable === false) rejected += 1;
        checked.push(next);
    });

    // Never return an empty list because every probe was rejected: the player
    // can still try, and its own first-frame guard will move on.
    if (rejected > 0 && rejected < checked.length) {
        return { sources: checked.filter((source) => source.streamable !== false), checked: byIndex.size, rejected };
    }
    return { sources: checked, checked: byIndex.size, rejected: 0 };
}
