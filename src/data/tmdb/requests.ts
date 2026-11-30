import type { MediaKind } from '../models';

/**
 * Request builders and cache keys (architecture.md 10.3). A cache key must not
 * depend on the order a builder happened to write its parameters in, and it must
 * include the page, or page 2 would serve page 1's body.
 */

export type Params = Record<string, string | number>;

export interface ApiRequest {
    path: string;
    params: Params;
}

export interface ListRequest extends ApiRequest {
    kind: MediaKind;
}

export type Market = 'us_uk' | 'us' | 'uk' | 'uk_us';

export const REGIONS: Record<Market, string[]> = {
    us_uk: ['US', 'GB'],
    us: ['US'],
    uk: ['GB'],
    uk_us: ['GB', 'US'],
};

/** A rating is only worth averaging with a real audience. */
export const MIN_VOTES = 150;
/** Top rated needs more votes than that, or a 9.4 from forty people heads it. */
export const TOP_RATED_MIN_VOTES = 300;
/** The hero never headlines adult material, whatever the mature filter says. */
export const HERO_CERTIFICATION: Record<MediaKind, string> = { movie: 'PG-13', tv: 'TV-14' };

export const regionsFor = (market: Market): string[] => REGIONS[market];

const pad = (value: number): string => String(value).padStart(2, '0');

/** Local calendar date: "today" is the viewer's, not UTC's. */
export function todayIso(now: Date = new Date()): string {
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const ceilingKey = (kind: MediaKind): string => (kind === 'movie' ? 'primary_release_date.lte' : 'first_air_date.lte');

export function marketParams(
    kind: MediaKind,
    region: string,
    minVotes: number,
    minRating: number,
    day: string,
): Params {
    return {
        region,
        [ceilingKey(kind)]: day,
        'vote_average.gte': minRating.toFixed(1),
        'vote_count.gte': minVotes,
    };
}

export function regionalPopular(kind: MediaKind, region: string, minRating: number, day: string): ListRequest {
    return {
        kind,
        path: `discover/${kind}`,
        params: { ...marketParams(kind, region, MIN_VOTES, minRating, day), sort_by: 'popularity.desc' },
    };
}

export function topRated(kind: MediaKind, region: string, minRating: number, day: string): ListRequest {
    return {
        kind,
        path: `discover/${kind}`,
        params: { ...marketParams(kind, region, TOP_RATED_MIN_VOTES, minRating, day), sort_by: 'vote_average.desc' },
    };
}

export function trending(kind: MediaKind): ListRequest {
    return { kind, path: `trending/${kind}/week`, params: {} };
}

export function heroRequest(kind: MediaKind, region: string, minRating: number, day: string): ListRequest {
    return {
        kind,
        path: `discover/${kind}`,
        params: {
            ...regionalPopular(kind, region, minRating, day).params,
            certification_country: 'US',
            'certification.lte': HERO_CERTIFICATION[kind],
        },
    };
}

export function searchRequest(query: string): ApiRequest {
    return { path: 'search/multi', params: { query } };
}

export function detailRequest(kind: MediaKind, id: number): ApiRequest {
    return {
        path: `${kind}/${id}`,
        params: { append_to_response: kind === 'movie' ? 'release_dates' : 'content_ratings' },
    };
}

export function seasonRequest(tvId: number, season: number): ApiRequest {
    return { path: `tv/${tvId}/season/${season}`, params: {} };
}

export function externalIdsRequest(kind: MediaKind, id: number): ApiRequest {
    return { path: `${kind}/${id}/external_ids`, params: {} };
}

/** `path?key=value&…&page=<n>`, parameters sorted, so order never matters. */
export function cacheKey(request: ApiRequest, page = 1): string {
    const query = Object.keys(request.params)
        .sort()
        .map((name) => `${name}=${request.params[name]}`)
        .join('&');
    return `${request.path}?${query}&page=${page}`;
}

/** FNV-1a, base 36: short, stable and dependency-free. */
export function fnv1a(value: string): string {
    let hash = 0x811c9dc5;
    for (let index = 0; index < value.length; index += 1) {
        hash ^= value.charCodeAt(index);
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(36);
}
