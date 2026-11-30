import type { Settings } from '../storage/settings';
import { isReleased, key, type MediaKind, type Title } from './models';

/**
 * The recommendation engine (architecture.md 11). Pure, deterministic and
 * synchronous: the same candidates always rank the same way (ties break on id),
 * so paging never reshuffles the screen.
 */

export const VOTE_PRIOR = 250; // votes at which a title's own average counts as much as the catalogue mean
export const MEAN_RATING = 6.8;
export const GENRE_CAP = 2;
export const HOME_MARKET_BONUS = 0.02; // an edge for the leading market, worth less than half a rating point
export const TRENDING_BONUS = 0.03;
export const ANIMATION_GENRE = 16;

export interface Weights {
    quality: number;
    attention: number;
    freshness: number;
}

export const BALANCED: Weights = { quality: 0.52, attention: 0.4, freshness: 0.08 };
export const POPULAR: Weights = { quality: 0.45, attention: 0.5, freshness: 0.05 };
export const FRESH: Weights = { quality: 0.5, attention: 0.18, freshness: 0.32 };

export interface RankConfig {
    minRating: number;
    allowAnime: boolean;
    weights: Weights;
    genreCap: number;
    markets: string[];
}

/** A hand-edited settings file cannot leave the offered ranges. */
export function configFrom(recommendation: Settings['recommendation']): RankConfig {
    const minRating = Math.min(8, Math.max(6.5, recommendation.minRating));
    const weights =
        recommendation.ranking === 'popular' ? POPULAR : recommendation.ranking === 'fresh' ? FRESH : BALANCED;
    const genreCap = recommendation.variety === 'off' ? 0 : recommendation.variety === 'strict' ? 1 : GENRE_CAP;
    const markets =
        recommendation.market === 'us'
            ? ['US']
            : recommendation.market === 'uk'
              ? ['GB']
              : recommendation.market === 'uk_us'
                ? ['GB', 'US']
                : ['US', 'GB'];
    return { minRating, allowAnime: recommendation.includeAnime, weights, genreCap, markets };
}

/** Animation from Japan, China or Korea; a Pixar film is not anime. */
export const isAnime = (title: Title): boolean =>
    title.genreIds.includes(ANIMATION_GENRE) && ['ja', 'zh', 'ko'].includes(title.originalLanguage);

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

export function score(title: Title, weights: Weights, referenceYear: number): number {
    const votes = title.voteCount;
    const bayes = (votes / (votes + VOTE_PRIOR)) * title.rating + (VOTE_PRIOR / (votes + VOTE_PRIOR)) * MEAN_RATING;
    const quality = clamp01(bayes / 10);
    const age = Math.max(0, referenceYear - (title.year ?? 1990));
    const fresh = Math.exp(-age / 16); // three years old is still fresh; thirty is not
    const attention = clamp01(Math.log(Math.max(0, title.popularity) + 1) / 9);
    return quality * weights.quality + attention * weights.attention + fresh * weights.freshness;
}

export interface WatchedLookup {
    hasTitle(kind: MediaKind, id: number): boolean;
}

export interface RankContext {
    today: string;
    watched: WatchedLookup;
    year: number;
}

export interface Feed {
    titles: Title[];
    bonus: number;
}

/**
 * Merges candidate feeds and ranks them. Earlier feeds win duplicates, so the
 * first market's list is the canonical entry for a title it shares.
 */
export function rankFeeds(feeds: readonly Feed[], limit: number, cfg: RankConfig, ctx: RankContext): Title[] {
    const seen = new Set<string>();
    const scored: { score: number; title: Title }[] = [];

    for (const { titles, bonus } of feeds) {
        for (const title of titles) {
            const identity = key(title.kind, title.id);
            if (seen.has(identity)) continue;
            seen.add(identity);
            if (!isReleased(title, ctx.today)) continue; // nothing unreleased ever reaches a page
            if (title.rating < cfg.minRating) continue; // the floor
            if (!cfg.allowAnime && isAnime(title)) continue; // the anime ban
            if (ctx.watched.hasTitle(title.kind, title.id)) continue; // drop what has been watched
            scored.push({ score: score(title, cfg.weights, ctx.year) + bonus, title });
        }
    }

    scored.sort((a, b) => b.score - a.score || a.title.id - b.title.id);

    // Genre diversity: no genre may take more than genreCap slots in the first
    // three quarters of the page. A deferred title is kept for the tail, so the
    // cap reorders but never loses anything.
    const soft = Math.floor((limit * 3) / 4);
    const counts = new Map<number, number>();
    const picked: Title[] = [];
    const deferred: Title[] = [];

    for (const { title } of scored) {
        if (picked.length >= limit) break;
        const crowded = cfg.genreCap > 0 && title.genreIds.some((genre) => (counts.get(genre) ?? 0) >= cfg.genreCap);
        if (crowded && picked.length < soft) {
            deferred.push(title);
            continue;
        }
        for (const genre of title.genreIds) counts.set(genre, (counts.get(genre) ?? 0) + 1);
        picked.push(title);
    }

    for (const title of deferred) {
        if (picked.length >= limit) break;
        picked.push(title);
    }
    return picked;
}

/** One list, no bonus: the Discover default view and search fall back here. */
export function rankWith(titles: Title[], limit: number, cfg: RankConfig, ctx: RankContext): Title[] {
    return rankFeeds([{ titles, bonus: 0 }], limit, cfg, ctx);
}
