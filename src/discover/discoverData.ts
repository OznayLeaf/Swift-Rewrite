import type { MediaKind, Title } from '../data/models';
import type { RankConfig, RankContext } from '../data/recommend';
import type { TmdbClient } from '../data/tmdb/client';
import { userMessage } from '../data/tmdb/errors';
import type { MatureFilter } from '../data/mature';
import { HOME_MARKET_BONUS, TRENDING_BONUS, rankFeeds, rankWith } from '../data/recommend';
import { regionalPopular, topRated, trending, type ListRequest, type Params } from '../data/tmdb/requests';
import {
    cleanedQuery,
    genreIdFor,
    kindsFor,
    pinnedYear,
    decadeFor,
    ratingFloor,
    splitQueryYear,
    yearMatches,
    type Filters,
} from './filters';

/**
 * Discover's request planning and page assembly (architecture.md 14.2-14.5),
 * kept pure where it can be: which calls a screen page makes, how their answers
 * become one ranked page, and which search results survive the filters. The
 * loader owns only the sequencing.
 */

/**
 * One screen page is 50 cards (F23): two and a half of TMDb's own 20-title
 * pages, so a load shows 2.5x more than TMDb hands back at once. A screen page
 * therefore assembles `TMDB_PAGES_PER_SCREEN` TMDb pages per list.
 */
export const PAGE_ITEMS = 50;
/** TMDb's page size. */
export const TMDB_PAGE = 20;
export const TMDB_PAGES_PER_SCREEN = Math.ceil(PAGE_ITEMS / TMDB_PAGE);
/** One vote floor for every filtered sort, Top rated included (14.5). */
export const VOTE_FLOOR = 150;

/** The first TMDb page a screen page starts at. */
function firstTmdbPage(page: number): number {
    return Math.max(1, (page - 1) * TMDB_PAGES_PER_SCREEN + 1);
}

/** Screen pages in a TMDb page count. */
export function screenPages(tmdbPages: number): number {
    return Math.max(1, Math.ceil(tmdbPages / TMDB_PAGES_PER_SCREEN));
}

export interface DiscoverRequest {
    /** The field's text, exactly as typed; the year split happens here. */
    query: string;
    filters: Filters;
    cfg: RankConfig;
    ctx: RankContext;
    /** The local calendar date, also the release ceiling. */
    today: string;
    /** Markets in preference order; the first carries the market bonus. */
    regions: readonly string[];
    blockMature: boolean;
}

export interface DiscoverDeps {
    client: TmdbClient;
    mature: MatureFilter;
}

export interface PlannedCall {
    request: ListRequest;
    /** The TMDb page this call asks for; not always the screen page. */
    page: number;
    kind: MediaKind;
    group: 'popular' | 'top' | 'trending';
    /** Index into `regions`; 0 for trending. */
    market: number;
}

export interface PageOutcome {
    titles: Title[];
    totalPages: number;
    error: string | null;
}

const datePrefix = (kind: MediaKind): string => (kind === 'movie' ? 'primary_release_date' : 'first_air_date');
const yearKey = (kind: MediaKind): string => (kind === 'movie' ? 'primary_release_year' : 'first_air_date_year');

/**
 * One filtered TMDb query (14.5). The pills can only raise the rating bar, the
 * release ceiling keeps unreleased titles out unless a year is pinned, and a
 * decade becomes an inclusive date range.
 */
export function discoverParams(
    kind: MediaKind,
    filters: Filters,
    genreId: number | null,
    cfg: RankConfig,
    currentYear: number,
    day: string,
): Params {
    const params: Params = {};
    const newest = kind === 'movie' ? 'primary_release_date.desc' : 'first_air_date.desc';
    params.sort_by = filters.sort === 1 ? 'vote_average.desc' : filters.sort === 2 ? newest : 'popularity.desc';
    params['vote_average.gte'] = ratingFloor(filters.rating, cfg.minRating).toFixed(1);
    params['vote_count.gte'] = VOTE_FLOOR;
    if (genreId !== null) params.with_genres = genreId;

    const prefix = datePrefix(kind);
    const year = pinnedYear(filters.year, currentYear);
    const decade = decadeFor(filters.year);
    if (year !== null) params[yearKey(kind)] = year;
    else if (decade) {
        params[`${prefix}.gte`] = `${decade.start}-01-01`;
        params[`${prefix}.lte`] = `${decade.end}-12-31`;
    } else {
        // Nothing unreleased unless a year is pinned (14.5).
        params[`${prefix}.lte`] = day;
    }
    return params;
}

/**
 * The default view's page: popular for every market and kind across the TMDb
 * pages one screen page needs, and on the first screen page only the top-rated
 * lists (their first TMDb page) and the weekly trending lists — the weekly list
 * is finite, so repeating it per page would just loop (14.5).
 */
export function defaultCalls(request: DiscoverRequest, page: number, day: string): PlannedCall[] {
    const calls: PlannedCall[] = [];
    const first = firstTmdbPage(page);
    request.regions.forEach((region, market) => {
        for (const kind of kindsFor(0)) {
            for (let index = 0; index < TMDB_PAGES_PER_SCREEN; index += 1) {
                calls.push({
                    request: regionalPopular(kind, region, request.cfg.minRating, day),
                    page: first + index,
                    kind,
                    group: 'popular',
                    market,
                });
            }
        }
    });
    if (page !== 1) return calls;

    request.regions.forEach((region, market) => {
        for (const kind of kindsFor(0)) {
            calls.push({
                request: topRated(kind, region, request.cfg.minRating, day),
                page: 1,
                kind,
                group: 'top',
                market,
            });
        }
    });
    for (const kind of kindsFor(0)) {
        calls.push({ request: trending(kind), page: 1, kind, group: 'trending', market: 0 });
    }
    return calls;
}

/**
 * The filtered view fetches two TMDb pages per screen page for each selected
 * kind, so the ranker has twice the candidates while the grid still advances one
 * page at a time (14.5).
 */
export function filteredCalls(request: DiscoverRequest, page: number): PlannedCall[] {
    const first = firstTmdbPage(page);
    const calls: PlannedCall[] = [];
    for (const kind of kindsFor(request.filters.kind)) {
        const genreId = genreIdFor(kind, request.filters.genre);
        // A genre with no id for this kind is never queried with a wrong id.
        if (request.filters.genre > 0 && genreId === null) continue;
        const params = discoverParams(kind, request.filters, genreId, request.cfg, request.ctx.year, request.today);
        for (let index = 0; index < TMDB_PAGES_PER_SCREEN; index += 1) {
            calls.push({
                request: { kind, path: `discover/${kind}`, params },
                page: first + index,
                kind,
                group: 'popular',
                market: 0,
            });
        }
    }
    return calls;
}

/** `movie, tv, movie, tv …`: `All` never shows twenty films before the first show. */
export function interleaveByKind(lists: readonly { kind: MediaKind; titles: readonly Title[] }[]): Title[] {
    const byKind = new Map<MediaKind, readonly Title[]>();
    for (const list of lists) byKind.set(list.kind, [...(byKind.get(list.kind) ?? []), ...list.titles]);
    const merged: Title[] = [];
    for (let index = 0; ; index += 1) {
        let added = false;
        for (const kind of ['movie', 'tv'] as const) {
            const title = byKind.get(kind)?.[index];
            if (!title) continue;
            merged.push(title);
            added = true;
        }
        if (!added) break;
    }
    return merged;
}

/** Screen pages available from the per-kind page counts. */
export function filteredTotalPages(perKind: readonly number[]): number {
    if (perKind.length === 0) return 1;
    return screenPages(Math.min(...perKind));
}

/**
 * Search is a lookup, not a recommendation (14.4): TMDb's order is kept and only
 * the mature filter, the kind and the year apply. The rating floor, the anime
 * ban, the watched filter and the genre cap must not hide an exact match.
 */
export function searchMatches(title: Title, filters: Filters, queryYear: number | null, currentYear: number): boolean {
    const kinds = kindsFor(filters.kind);
    if (!kinds.includes(title.kind)) return false;
    return yearMatches(title.year, filters, queryYear, currentYear);
}

function firstFailure(results: readonly PromiseSettledResult<unknown>[]): string | null {
    for (const result of results) {
        if (result.status === 'rejected') return userMessage(result.reason);
    }
    return null;
}

async function matureKept(deps: DiscoverDeps, request: DiscoverRequest, titles: readonly Title[]): Promise<Title[]> {
    if (!request.blockMature) return [...titles];
    try {
        return await deps.mature.filter(deps.client, titles);
    } catch {
        // Fail soft: a filter that cannot answer keeps every title (12).
        return [...titles];
    }
}

/**
 * The first screen page of a search: TMDb's relevance order, filtered, across
 * every TMDb page the screen page needs. TMDb's own page size is 20, so one
 * screen page reads `TMDB_PAGES_PER_SCREEN` of them, de-duplicated — TMDb can
 * return the same title on two pages.
 */
async function searchPage(
    deps: DiscoverDeps,
    request: DiscoverRequest,
    page: number,
    text: string,
    queryYear: number | null,
): Promise<PageOutcome> {
    const first = firstTmdbPage(page);
    const settled = await Promise.allSettled(
        Array.from({ length: TMDB_PAGES_PER_SCREEN }, (_, index) => deps.client.search(text, first + index)),
    );

    const matching: Title[] = [];
    const seen = new Set<string>();
    let answered = 0;
    let totalPages = 1;
    let failure: string | null = null;
    for (const result of settled) {
        if (result.status === 'rejected') {
            failure ??= userMessage(result.reason);
            continue;
        }
        answered += 1;
        totalPages = Math.max(totalPages, result.value.totalPages);
        for (const title of result.value.titles) {
            if (!searchMatches(title, request.filters, queryYear, request.ctx.year)) continue;
            const key = `${title.kind}:${title.id}`;
            if (seen.has(key)) continue;
            seen.add(key);
            matching.push(title);
        }
    }

    if (answered === 0) return { titles: [], totalPages: 1, error: failure };
    const kept = await matureKept(deps, request, matching);
    return { titles: kept.slice(0, PAGE_ITEMS), totalPages: screenPages(totalPages), error: null };
}

/** The default view's ranked mix of what is popular in the viewer's markets. */
async function defaultPage(deps: DiscoverDeps, request: DiscoverRequest, page: number): Promise<PageOutcome> {
    const calls = defaultCalls(request, page, request.today);
    const settled = await Promise.allSettled(calls.map((call) => deps.client.list(call.request, call.page)));

    const popular = new Map<number, Title[]>();
    const top = new Map<number, Title[]>();
    const hot: Title[] = [];
    let answered = 0;
    let totalPages = 1;

    settled.forEach((result, index) => {
        const call = calls[index];
        if (!call || result.status !== 'fulfilled') return;
        answered += 1;
        totalPages = Math.max(totalPages, result.value.totalPages);
        if (call.group === 'trending') hot.push(...result.value.titles);
        else {
            const pools = call.group === 'top' ? top : popular;
            pools.set(call.market, [...(pools.get(call.market) ?? []), ...result.value.titles]);
        }
    });

    if (answered === 0) return { titles: [], totalPages: 1, error: firstFailure(settled) };

    const pools = [...popular.values()];
    const tops = [...top.values()];
    let filteredPools = pools;
    let filteredTops = tops;
    let filteredHot = hot;
    if (request.blockMature) {
        try {
            const judged = await deps.mature.filterPools(deps.client, [...pools, ...tops, hot]);
            filteredPools = judged.slice(0, pools.length);
            filteredTops = judged.slice(pools.length, pools.length + tops.length);
            filteredHot = judged[pools.length + tops.length] ?? hot;
        } catch {
            // Fail soft: keep every title rather than paint nothing.
        }
    }

    const feeds = filteredPools.map((titles, market) => ({
        titles,
        bonus: market === 0 ? HOME_MARKET_BONUS : 0,
    }));
    if (page === 1) {
        for (const titles of filteredTops) feeds.push({ titles, bonus: 0 });
        feeds.push({ titles: filteredHot, bonus: TRENDING_BONUS });
    }

    return {
        titles: rankFeeds(feeds, PAGE_ITEMS, request.cfg, request.ctx),
        totalPages: screenPages(totalPages),
        error: null,
    };
}

/** The filtered view: two TMDb pages per kind, interleaved, then ranked as one list. */
async function filteredPage(deps: DiscoverDeps, request: DiscoverRequest, page: number): Promise<PageOutcome> {
    const calls = filteredCalls(request, page);
    if (calls.length === 0) return { titles: [], totalPages: 1, error: null };

    const settled = await Promise.allSettled(calls.map((call) => deps.client.list(call.request, call.page)));
    const perKind = new Map<MediaKind, Title[]>();
    const pagesByKind = new Map<MediaKind, number>();
    let answered = 0;

    settled.forEach((result, index) => {
        const call = calls[index];
        if (!call || result.status !== 'fulfilled') return;
        answered += 1;
        perKind.set(call.kind, [...(perKind.get(call.kind) ?? []), ...result.value.titles]);
        pagesByKind.set(call.kind, Math.max(pagesByKind.get(call.kind) ?? 1, result.value.totalPages));
    });

    if (answered === 0) return { titles: [], totalPages: 1, error: firstFailure(settled) };

    const merged = interleaveByKind([...perKind.entries()].map(([kind, titles]) => ({ kind, titles })));
    const kept = await matureKept(deps, request, merged);
    return {
        titles: rankWith(kept, PAGE_ITEMS, request.cfg, request.ctx),
        totalPages: filteredTotalPages([...pagesByKind.values()]),
        error: null,
    };
}

/** Which of the three views a request means. */
export function viewFor(request: DiscoverRequest): 'search' | 'filtered' | 'default' {
    if (splitQueryYear(request.query).text.length > 0) return 'search';
    return activeFilters(request.filters) ? 'filtered' : 'default';
}

function activeFilters(filters: Filters): boolean {
    return (
        filters.kind !== 0 || filters.genre !== 0 || filters.year !== 0 || filters.rating !== 0 || filters.sort !== 0
    );
}

/** One screen page for any view. Never throws: failures come back as `error`. */
export async function loadDiscoverPage(
    deps: DiscoverDeps,
    request: DiscoverRequest,
    page: number,
): Promise<PageOutcome> {
    const { text, year } = splitQueryYear(cleanedQuery(request.query));
    if (text.length > 0) return searchPage(deps, request, page, text, year);
    if (activeFilters(request.filters)) return filteredPage(deps, request, page);
    return defaultPage(deps, request, page);
}
