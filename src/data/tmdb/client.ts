import type { KV } from '../../storage/kv.types';
import { cacheEntries, kv } from '../../storage/kv';
import type { Detail, Episode, MediaKind } from '../models';
import {
    API_BASE,
    DETAIL_TTL_MS,
    EXTERNAL_TTL_MS,
    LANGUAGE,
    LIST_TTL_MS,
    MEMORY_BODIES,
    REQUEST_TIMEOUT_MS,
    tmdbReadToken,
} from './defaults';
import { TmdbError, failureForStatus } from './errors';
import { parseDetail, parseExternalIds, parseList, parseSeason, parseSearch, type ListPage } from './mapping';
import {
    cacheKey,
    detailRequest,
    externalIdsRequest,
    fnv1a,
    searchRequest,
    seasonRequest,
    type ApiRequest,
    type ListRequest,
} from './requests';

/**
 * The TMDb client (architecture.md 10.4): memory then disk then network, one
 * request per key in flight, a 12 s timeout, two retries with backoff, and the
 * oldest cached body served rather than an error when the network is gone.
 */

const BACKOFF_MS = [400, 1000];
const MAX_RETRIES = 2;
const MAX_RETRY_AFTER_MS = 10_000;

interface Body {
    body: string;
    /** When the body was fetched; never the time it was read. */
    at: number;
}

export interface TmdbClient {
    list(request: ListRequest, page: number): Promise<ListPage>;
    /**
     * The list already on disk or in memory, ignoring its TTL, or `null`.
     * Synchronous on purpose: Home paints from this before the network is
     * touched (13.2, stale-while-revalidate).
     */
    listCached(request: ListRequest, page: number): ListPage | null;
    search(query: string, page: number): Promise<ListPage>;
    detail(kind: MediaKind, id: number): Promise<Detail>;
    season(tvId: number, season: number): Promise<Episode[]>;
    externalId(kind: MediaKind, id: number): Promise<string | null>;
    /**
     * The already-cached IMDb id, synchronously, or null. For provisional
     * paints that must not await a lookup (2026-12-23): a stale id mapping
     * is harmless here because ids do not change once issued.
     */
    cachedExternalId(kind: MediaKind, id: number): string | null;
}

export interface TmdbDeps {
    kv: KV;
    fetch: typeof fetch;
    now: () => number;
    /** Cache entries kept on disk: 600 on Android, 200 on the web (9.3). */
    cacheLimit: number;
}

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function encodeParams(params: Record<string, string | number>): string {
    return Object.entries(params)
        .map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(String(value))}`)
        .join('&');
}

export function createTmdbClient(overrides: Partial<TmdbDeps> = {}): TmdbClient {
    const deps: TmdbDeps = {
        kv: overrides.kv ?? kv,
        fetch: overrides.fetch ?? ((input, init) => globalThis.fetch(input, init)),
        now: overrides.now ?? Date.now,
        cacheLimit: overrides.cacheLimit ?? cacheEntries,
    };

    /** LRU by insertion order: a hit is re-inserted. */
    const memory = new Map<string, Body>();
    const inflight = new Map<string, Promise<string>>();

    function remember(key: string, entry: Body): void {
        memory.delete(key);
        memory.set(key, entry);
        while (memory.size > MEMORY_BODIES) {
            const oldest = memory.keys().next().value;
            if (oldest === undefined) break;
            memory.delete(oldest);
        }
    }

    function buildUrl(request: ApiRequest, page?: number): string {
        const params: Record<string, string | number> = { ...request.params, language: LANGUAGE };
        if (page !== undefined) params.page = page;
        return `${API_BASE}/${request.path}?${encodeParams(params)}`;
    }

    function readDisk(diskKey: string): Body | null {
        const raw = deps.kv.getString(diskKey);
        if (!raw) return null;
        try {
            const parsed = JSON.parse(raw) as { at?: unknown; body?: unknown };
            if (typeof parsed.at !== 'number' || typeof parsed.body !== 'string') return null;
            return { at: parsed.at, body: parsed.body };
        } catch {
            return null;
        }
    }

    /**
     * Disk timestamps, without re-reading every cached body. Pruning used to
     * parse all 600 bodies (tens of KB each) after every network write, which
     * blocked the JS thread; a body is now only parsed when it is actually read.
     */
    const diskTimes = new Map<string, number>();
    let diskTimesLoaded = false;

    function storedAt(raw: string): number {
        // New entries write `at` first; old ones wrote it last. Both edges are
        // small, so neither needs a JSON parse of the body in between.
        const first = /^\{"at":(\d+),/.exec(raw);
        if (first) return Number(first[1]);
        const last = /"at":(\d+)\}\s*$/.exec(raw.slice(-48));
        if (last) return Number(last[1]);
        return 0;
    }

    function loadDiskTimes(): void {
        if (diskTimesLoaded) return;
        diskTimesLoaded = true;
        for (const key of deps.kv.keys('tmdb:')) {
            const raw = deps.kv.getString(key);
            diskTimes.set(key, raw ? storedAt(raw) : 0);
        }
    }

    function writeDisk(diskKey: string, entry: Body): void {
        // Best effort: a full disk must not turn a body the network just returned
        // into a failed request (the memory copy already holds it).
        try {
            // `at` goes first so pruning can read it from the head of the string.
            deps.kv.set(diskKey, JSON.stringify({ at: entry.at, body: entry.body }));
        } catch (error) {
            if (__DEV__) console.error('[swift] could not cache a TMDb body', error);
            return;
        }
        if (!diskKey.startsWith('tmdb:')) return;
        if (deps.kv.keys('tmdb:').length <= deps.cacheLimit) return;
        loadDiskTimes();
        diskTimes.set(diskKey, entry.at);
        if (diskTimes.size <= deps.cacheLimit) return;
        const rows = [...diskTimes.entries()].sort((a, b) => a[1] - b[1]).slice(0, diskTimes.size - deps.cacheLimit);
        for (const [key] of rows) {
            try {
                deps.kv.delete(key);
            } catch {
                // Pruning is housekeeping; a failed delete keeps the entry.
            }
            diskTimes.delete(key);
        }
    }

    function retryDelay(response: Response, attempt: number): number {
        if (response.status === 429) {
            const header = Number(response.headers.get('Retry-After'));
            if (Number.isFinite(header) && header > 0) return Math.min(header * 1000, MAX_RETRY_AFTER_MS);
        }
        return BACKOFF_MS[attempt] ?? BACKOFF_MS[BACKOFF_MS.length - 1]!;
    }

    async function send(url: string, attempt: number): Promise<string> {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
        try {
            const response = await deps.fetch(url, {
                headers: { Authorization: `Bearer ${tmdbReadToken}`, Accept: 'application/json' },
                signal: controller.signal,
            });
            if (response.ok) return await response.text();
            const retryable = response.status === 429 || response.status >= 500;
            if (retryable && attempt < MAX_RETRIES) {
                await delay(retryDelay(response, attempt));
                return await send(url, attempt + 1);
            }
            throw new TmdbError(failureForStatus(response.status), response.status);
        } catch (error) {
            if (error instanceof TmdbError) throw error;
            if (attempt < MAX_RETRIES) {
                await delay(BACKOFF_MS[attempt] ?? BACKOFF_MS[BACKOFF_MS.length - 1]!);
                return await send(url, attempt + 1);
            }
            throw new TmdbError('network');
        } finally {
            clearTimeout(timer);
        }
    }

    /**
     * Memory → disk → network, with the in-flight gate. A stale body is served
     * only when the network fails, and keeps its original age, so it never
     * passes for fresh and never blocks the next attempt.
     */
    async function cachedBody(key: string, diskKey: string, ttl: number, load: () => Promise<string>): Promise<string> {
        await deps.kv.ready;
        const now = deps.now();
        const cached = memory.get(key);
        if (cached && now - cached.at < ttl) {
            remember(key, cached);
            return cached.body;
        }

        let stale: Body | null = cached ?? null;
        const disk = readDisk(diskKey);
        if (disk) {
            if (now - disk.at < ttl) {
                remember(key, disk);
                return disk.body;
            }
            stale ??= disk;
        }

        const running = inflight.get(key);
        if (running) return running;

        const task = (async () => {
            try {
                const body = await load();
                const entry: Body = { body, at: deps.now() };
                remember(key, entry);
                writeDisk(diskKey, entry);
                return body;
            } catch (error) {
                if (stale && error instanceof TmdbError && error.kind === 'network') {
                    remember(key, stale);
                    return stale.body;
                }
                throw error;
            }
        })().finally(() => inflight.delete(key));

        inflight.set(key, task);
        return task;
    }

    function parseJson(body: string): unknown {
        try {
            return JSON.parse(body);
        } catch {
            throw new TmdbError('other');
        }
    }

    async function list(request: ListRequest, page: number): Promise<ListPage> {
        const key = cacheKey(request, page);
        const body = await cachedBody(key, `tmdb:${fnv1a(key)}`, LIST_TTL_MS, () => send(buildUrl(request, page), 0));
        return parseList(parseJson(body), request.kind);
    }

    /** Memory first, then disk: the cache-first paint reads through this. */
    function listCached(request: ListRequest, page: number): ListPage | null {
        const key = cacheKey(request, page);
        const diskKey = `tmdb:${fnv1a(key)}`;
        const cached = memory.get(key);
        const body = cached ?? readDisk(diskKey);
        if (!body) return null;
        if (cached) remember(key, cached);
        try {
            return parseList(parseJson(body.body), request.kind);
        } catch {
            return null;
        }
    }

    return {
        list,
        listCached,

        async search(query: string, page: number): Promise<ListPage> {
            const request = searchRequest(query);
            const key = cacheKey(request, page);
            const body = await cachedBody(key, `tmdb:${fnv1a(key)}`, LIST_TTL_MS, () =>
                send(buildUrl(request, page), 0),
            );
            return parseSearch(parseJson(body));
        },

        async detail(kind: MediaKind, id: number): Promise<Detail> {
            const request = detailRequest(kind, id);
            const key = cacheKey(request);
            const body = await cachedBody(key, `tmdb:${fnv1a(key)}`, DETAIL_TTL_MS, () => send(buildUrl(request), 0));
            const detail = parseDetail(parseJson(body), kind);
            if (!detail) throw new TmdbError('other');
            return detail;
        },

        async season(tvId: number, season: number): Promise<Episode[]> {
            const request = seasonRequest(tvId, season);
            const key = cacheKey(request);
            const body = await cachedBody(key, `tmdb:${fnv1a(key)}`, DETAIL_TTL_MS, () => send(buildUrl(request), 0));
            return parseSeason(parseJson(body));
        },

        async externalId(kind: MediaKind, id: number): Promise<string | null> {
            const request = externalIdsRequest(kind, id);
            const key = `external:${kind}:${id}`;
            const storeKey = `imdbid:${kind}:${id}`;
            const body = await cachedBody(key, storeKey, EXTERNAL_TTL_MS, () => send(buildUrl(request), 0));
            return parseExternalIds(parseJson(body));
        },

        cachedExternalId(kind: MediaKind, id: number): string | null {
            try {
                const raw = kv.getString(`imdbid:${kind}:${id}`);
                if (!raw) return null;
                const parsed = JSON.parse(raw) as { body?: unknown };
                if (typeof parsed.body !== 'string') return null;
                return parseExternalIds(parseJson(parsed.body));
            } catch {
                return null;
            }
        },
    };
}

/** The app's client: MMKV/IndexedDB cache, the device clock, the platform limit. */
export const tmdb = createTmdbClient();
