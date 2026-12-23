import type { Title } from '../data/models';
import type { RankConfig, RankContext } from '../data/recommend';
import type { TmdbClient } from '../data/tmdb/client';
import { userMessage } from '../data/tmdb/errors';
import type { ListPage } from '../data/tmdb/mapping';
import { heroRequest, regionalPopular, trending } from '../data/tmdb/requests';
import type { MatureFilter } from '../data/mature';
import { heroSlides, shelfTitles } from './feeds';

/**
 * One Home load (architecture.md 13.2). Everything a load needs is captured in
 * a `HomeRequest`, so a page can never mix two settings versions, and every
 * network call is made with `Promise.allSettled`: one market timing out must not
 * take the shelf with it.
 */

export interface HomeRequest {
    cfg: RankConfig;
    ctx: RankContext;
    /** Local calendar date; also the release ceiling sent to TMDb. */
    today: string;
    /** Markets in preference order (the leading one carries the bonus). */
    regions: readonly string[];
    blockMature: boolean;
}

export interface HomeDeps {
    client: TmdbClient;
    mature: MatureFilter;
}

export interface HeroOutcome {
    slides: Title[];
    error: string | null;
}

export interface ShelfOutcome {
    titles: Title[];
    error: string | null;
    /**
     * The same shelf after the mature filter answers, when the caller asked
     * to paint first (2026-12-23). Null when the filter already ran inline
     * (blocking off) — `titles` is final then.
     */
    filtered: Promise<Title[]> | null;
}

const KINDS = ['movie', 'tv'] as const;

/** The first real failure's sentence, or null when every call answered. */
function firstFailure(results: readonly PromiseSettledResult<unknown>[]): string | null {
    for (const result of results) {
        if (result.status === 'rejected') return userMessage(result.reason);
    }
    return null;
}

/**
 * The five hero candidates: both kinds for every market, at once. The mature
 * filter is not applied here — the PG-13 / TV-14 certification cap already does
 * that job server-side, and the banner must never be empty because IMDb was
 * unreachable (13.2 item 2).
 */
export async function loadHero(deps: HomeDeps, request: HomeRequest): Promise<HeroOutcome> {
    const calls: { kind: (typeof KINDS)[number]; region: number; page: Promise<ListPage> }[] = [];
    request.regions.forEach((region, index) => {
        for (const kind of KINDS) {
            calls.push({
                kind,
                region: index,
                page: deps.client.list(heroRequest(kind, region, request.cfg.minRating, request.today), 1),
            });
        }
    });

    const settled = await Promise.allSettled(calls.map((call) => call.page));
    const moviePools: Title[][] = request.regions.map(() => []);
    const showPools: Title[][] = request.regions.map(() => []);

    settled.forEach((result, index) => {
        const call = calls[index];
        if (!call || result.status !== 'fulfilled') return;
        // One page per region and kind, so the page *is* that region's pool.
        const pools = call.kind === 'movie' ? moviePools : showPools;
        pools[call.region] = result.value.titles;
    });

    const slides = heroSlides(moviePools, showPools, request.cfg, request.ctx);
    const nothingAtAll = moviePools.every((pool) => pool.length === 0) && showPools.every((pool) => pool.length === 0);
    return { slides, error: nothingAtAll ? firstFailure(settled) : null };
}

/**
 * One suggestion shelf: the market pages and the weekly trending list in
 * parallel, the mature filter over the pools, then `rankFeeds` (13.2 item 3).
 * A shelf only reports an error when every list failed **and** nothing is left
 * to show; a partial answer is shown as it is.
 */
export async function loadShelf(
    deps: HomeDeps,
    kind: 'movie' | 'tv',
    request: HomeRequest,
    paintFirst = false,
): Promise<ShelfOutcome> {
    const calls = request.regions.map((region) =>
        deps.client.list(regionalPopular(kind, region, request.cfg.minRating, request.today), 1),
    );
    calls.push(deps.client.list(trending(kind), 1));

    const settled = await Promise.allSettled(calls);
    // One slot per market, even when a market failed: `shelfTitles` gives the
    // *first* slot the leading-market bonus, and the cached first paint keeps the
    // same shape, so compacting a failure away would hand market 2 the bonus and
    // reorder the shelf between the cache pass and the network answer.
    let pools: Title[][] = request.regions.map(() => []);
    let hot: Title[] = [];

    settled.forEach((result, index) => {
        if (result.status !== 'fulfilled') return;
        if (index === request.regions.length) hot = result.value.titles;
        else pools[index] = result.value.titles;
    });

    // One filter pass over pools + trending together (2026-12-23): the split
    // version paid a second external-ids wave and IMDb round trip. Measured
    // cold on the emulator the single pass still takes ~2.1 s of a ~3.8 s
    // shelf (pools ~1.5 s), so with `paintFirst` the shelf paints from the
    // unfiltered ranking now and the filtered ranking replaces it when the
    // filter lands; blocking callers await the same pass inline.
    const applyFilter = async (poolsIn: Title[][], hotIn: Title[]): Promise<{ pools: Title[][]; hot: Title[] }> => {
        if (!request.blockMature) return { pools: poolsIn, hot: hotIn };
        try {
            const judged = await deps.mature.filterPools(deps.client, [...poolsIn, hotIn]);
            return {
                pools: judged.slice(0, request.regions.length),
                hot: judged[request.regions.length] ?? [],
            };
        } catch {
            // Fail soft (5): a filter that cannot answer keeps every title.
            return { pools: poolsIn, hot: hotIn };
        }
    };

    if (pools.every((pool) => pool.length === 0) && hot.length === 0) {
        return { titles: [], error: firstFailure(settled), filtered: null };
    }

    if (request.blockMature && paintFirst) {
        const filtered = applyFilter(pools, hot).then((done) =>
            shelfTitles(done.pools, done.hot, request.cfg, request.ctx),
        );
        // Provisional paint drops titles the cache already knows are blocked;
        // the rest are replaced by the filtered ranking when it lands.
        const knownPools = pools.map((pool) => deps.mature.dropKnownBlocked(deps.client, pool));
        const knownHot = deps.mature.dropKnownBlocked(deps.client, hot);
        return { titles: shelfTitles(knownPools, knownHot, request.cfg, request.ctx), error: null, filtered };
    }

    const done = await applyFilter(pools, hot);
    return { titles: shelfTitles(done.pools, done.hot, request.cfg, request.ctx), error: null, filtered: null };
}

/** The cached first paint: the same selection, from bodies already on disk. */
export function cachedShelf(deps: HomeDeps, kind: 'movie' | 'tv', request: HomeRequest): Title[] | null {
    const cached = cachedPools(deps, kind, request);
    if (!cached) return null;
    return shelfTitles(cached.pools, cached.hot, request.cfg, request.ctx);
}

export function cachedHero(deps: HomeDeps, request: HomeRequest): Title[] | null {
    // Keep one slot per market, even when only a later market is cached: pushing
    // only the hits would give the second market the first market's priority and
    // paint a different banner before the network answer arrives with the same
    // bodies. The network path already keeps its pools aligned.
    const movies: Title[][] = request.regions.map(() => []);
    const shows: Title[][] = request.regions.map(() => []);
    let found = false;
    request.regions.forEach((region, market) => {
        for (const kind of KINDS) {
            const page = deps.client.listCached(heroRequest(kind, region, request.cfg.minRating, request.today), 1);
            if (!page) continue;
            found = true;
            (kind === 'movie' ? movies : shows)[market] = page.titles;
        }
    });
    if (!found) return null;
    return heroSlides(movies, shows, request.cfg, request.ctx);
}

/** The cached pools, for the mature filter's second pass before the network lands. */
export function cachedPools(
    deps: HomeDeps,
    kind: 'movie' | 'tv',
    request: HomeRequest,
): { pools: Title[][]; hot: Title[] } | null {
    // One slot per market: `shelfTitles` gives the *first* market the small
    // priority bonus, so compacting away an uncached first market would award it
    // to the second and reorder the cached first paint.
    const pools: Title[][] = request.regions.map(() => []);
    let found = false;
    request.regions.forEach((region, market) => {
        const page = deps.client.listCached(regionalPopular(kind, region, request.cfg.minRating, request.today), 1);
        if (!page) return;
        found = true;
        pools[market] = page.titles;
    });
    const hot = deps.client.listCached(trending(kind), 1);
    if (!found && !hot) return null;
    return { pools, hot: hot?.titles ?? [] };
}
