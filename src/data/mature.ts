import { parentalCache, type ParentalCache } from '../storage/parentalCache';
import { key, type Title } from './models';
import type { TmdbClient } from './tmdb/client';
import { isRecord } from './validate';

/**
 * The mature-content filter (architecture.md 12). The decision comes from IMDb's
 * parents guide, category "Sex & Nudity": blocked at Moderate or Severe, Mild is
 * not blocked, and **unknown is not blocked** — no IMDb id, no guide, no category
 * or a failed lookup all keep the title.
 *
 * The web build never calls this: the endpoint refuses browser origins (no CORS
 * headers) and the filter has no server-side equivalent, so `canBlockMature` is
 * false there (`config.ts`) and Settings shows no toggle (12). On Android, if the
 * endpoint ever refuses, the first blocked request flips `degraded()`: every title
 * is kept, nothing throws, and the setting is untouched.
 */

const ENDPOINT = 'https://api.graphql.imdb.com/';
const NONE = 0;
const MILD = 1;
const MODERATE = 2;
const SEVERE = 3;
export const BATCH = 24; // titles per GraphQL request; IMDb truncates huge documents
const CONCURRENCY = 24; // parallel external_ids lookups
/** A lookup that never answers must not hold the shelf's loading state open. */
const LOOKUP_TIMEOUT_MS = 6000;

export const blocks = (severity: number): boolean => severity >= MODERATE;

const SEVERITIES: Record<string, number> = { none: NONE, mild: MILD, moderate: MODERATE, severe: SEVERE };

/** `"Mild"` → 1; an unknown word is not a severity. */
export const severityOf = (value: string): number | null => SEVERITIES[value.trim().toLowerCase()] ?? null;

export function chunk<T>(items: readonly T[], size: number): T[][] {
    const out: T[][] = [];
    for (let index = 0; index < items.length; index += size) out.push(items.slice(index, index + size));
    return out;
}

/** One alias per id (`t0`, `t1`, …) so a missing title cannot shift the rest. */
export function queryFor(ids: readonly string[]): string {
    const fields = ids
        .map(
            (id, index) =>
                `t${index}: title(id: "${id}") { parentsGuide { categories { category { id } severity { text } } } }`,
        )
        .join(' ');
    return `query{ ${fields} }`;
}

function readSeverity(data: unknown, alias: string): number | null {
    if (!isRecord(data)) return null;
    const title = data[alias];
    if (!isRecord(title)) return null;
    const guide = title.parentsGuide;
    if (!isRecord(guide)) return null;
    const categories = Array.isArray(guide.categories) ? guide.categories : [];
    for (const category of categories) {
        if (!isRecord(category)) continue;
        const id = isRecord(category.category) ? category.category.id : null;
        if (id !== 'NUDITY') continue;
        const severity = isRecord(category.severity) ? category.severity.text : null;
        return typeof severity === 'string' ? severityOf(severity) : null;
    }
    return null;
}

/** Answers for one batch, or `null` when the endpoint refused us (CORS, 5xx, offline). */
export type BatchAnswer = Record<string, number | null> | null;

export interface MatureFilterDeps {
    fetch: typeof fetch;
    now: () => number;
    cache: ParentalCache;
}

export interface MatureFilter {
    keep(client: TmdbClient, titles: readonly Title[]): Promise<boolean[]>;
    filter(client: TmdbClient, titles: readonly Title[]): Promise<Title[]>;
    filterPools(client: TmdbClient, pools: readonly Title[][]): Promise<Title[][]>;
    /**
     * Synchronously drop titles whose cached IMDb severity already blocks
     * them. For provisional paints (2026-12-23): titles with no cached id or
     * no cached severity are kept — the full filter still decides later.
     */
    dropKnownBlocked(client: TmdbClient, titles: readonly Title[]): Title[];
    /** True once a lookup was blocked: every title is kept, nothing is retried. */
    degraded(): boolean;
}

export function createMatureFilter(overrides: Partial<MatureFilterDeps> = {}): MatureFilter {
    const deps: MatureFilterDeps = {
        fetch: overrides.fetch ?? ((input, init) => globalThis.fetch(input, init)),
        now: overrides.now ?? Date.now,
        cache: overrides.cache ?? parentalCache,
    };
    let degraded = false;

    async function ask(batch: readonly string[]): Promise<BatchAnswer> {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), LOOKUP_TIMEOUT_MS);
        let response: Response;
        try {
            response = await deps.fetch(ENDPOINT, {
                method: 'POST',
                headers: { 'content-type': 'application/json', 'x-imdb-client-name': 'imdb-web-next' },
                body: JSON.stringify({ query: queryFor(batch) }),
                signal: controller.signal,
            });
        } catch {
            return null;
        } finally {
            clearTimeout(timer);
        }
        if (!response.ok) return null;
        let payload: unknown;
        try {
            payload = await response.json();
        } catch {
            return null;
        }
        // A GraphQL error is not "asked and unrated": recording it would keep
        // mature titles visible behind a false three-day cache entry.
        if (isRecord(payload) && Array.isArray(payload.errors) && payload.errors.length > 0) return null;
        const data = isRecord(payload) ? payload.data : null;
        const ratings: Record<string, number | null> = {};
        batch.forEach((imdbId, index) => {
            ratings[imdbId] = readSeverity(data, `t${index}`);
        });
        return ratings;
    }

    /** 24 in flight: a slow lookup never holds a finished slot idle. */
    async function resolveImdbIds(client: TmdbClient, titles: readonly Title[]): Promise<(string | null)[]> {
        const ids: (string | null)[] = titles.map(() => null);
        let cursor = 0;
        const workers = Array.from({ length: Math.min(CONCURRENCY, titles.length) }, async () => {
            for (;;) {
                const index = cursor;
                cursor += 1;
                const title = titles[index];
                if (!title) return;
                try {
                    ids[index] = await client.externalId(title.kind, title.id);
                } catch {
                    ids[index] = null; // a failed lookup keeps the title
                }
            }
        });
        await Promise.all(workers);
        return ids;
    }

    async function keep(client: TmdbClient, titles: readonly Title[]): Promise<boolean[]> {
        if (titles.length === 0) return [];
        if (degraded) return titles.map(() => true);
        const started = deps.now();
        const nowSeconds = Math.floor(started / 1000);

        const imdbIds = await resolveImdbIds(client, titles);
        const wanted = [
            ...new Set(
                imdbIds.filter((id): id is string => id !== null && id !== '' && !deps.cache.known(id, nowSeconds)),
            ),
        ];

        if (wanted.length > 0) {
            const answers = await Promise.all(chunk(wanted, BATCH).map((batch) => ask(batch)));
            const ratings: Record<string, number | null> = {};
            let blocked = false;
            for (const answer of answers) {
                if (answer === null) {
                    blocked = true;
                    continue;
                }
                Object.assign(ratings, answer);
            }
            if (Object.keys(ratings).length > 0) deps.cache.record(ratings, nowSeconds);
            if (blocked) degraded = true;
        }

        if (degraded) return titles.map(() => true);

        const mask = imdbIds.map((imdbId) => {
            if (!imdbId) return true; // no IMDb id: unknown, so not blocked
            const severity = deps.cache.severity(imdbId);
            if (severity === undefined) return true; // no guide or no category
            return !blocks(severity);
        });
        if (__DEV__) {
            const kept = mask.filter(Boolean).length;
            console.log(`[swift] kept ${kept} of ${titles.length} in ${deps.now() - started} ms`);
        }
        return mask;
    }

    return {
        keep,

        async filter(client, titles) {
            const mask = await keep(client, titles);
            return titles.filter((_, index) => mask[index] ?? true);
        },

        dropKnownBlocked(client, titles) {
            return titles.filter((title) => {
                const imdbId = client.cachedExternalId?.(title.kind, title.id) ?? null;
                if (!imdbId) return true;
                const severity = deps.cache.severity(imdbId);
                return severity === undefined || !blocks(severity);
            });
        },

        async filterPools(client, pools) {
            // One title may sit in two markets: judge it once.
            const unique: Title[] = [];
            const indexByKey = new Map<string, number>();
            for (const pool of pools) {
                for (const title of pool) {
                    const identity = key(title.kind, title.id);
                    if (indexByKey.has(identity)) continue;
                    indexByKey.set(identity, unique.length);
                    unique.push(title);
                }
            }
            const mask = await keep(client, unique);
            return pools.map((pool) =>
                pool.filter((title) => mask[indexByKey.get(key(title.kind, title.id)) ?? 0] ?? true),
            );
        },

        degraded: () => degraded,
    };
}

export const mature = createMatureFilter();
