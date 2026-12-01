import { posterVM, progressMeta } from '../data/cards';
import { key, type MediaKind, type PosterVM, type ProgressEntry, type SavedEntry, type Title } from '../data/models';
import { HOME_MARKET_BONUS, TRENDING_BONUS, rankFeeds, type RankConfig, type RankContext } from '../data/recommend';

/**
 * Home's selection rules (architecture.md 13.2), kept pure so the orchestration
 * can be unit-tested without a renderer, a network or a clock.
 *
 * The headings are the identity of a shelf: taps are routed by heading, never by
 * index, because the shelves appear as their answers land (13.2 item 7).
 */

export const ROW_LIMIT = 14;
export const HERO_COUNT = 5;

/** A title must have played this long before it is worth resuming (17.9). */
export const MIN_RESUME_MS = 3_000;
/** …and must not be this far through, or it belongs in Watched, not resume. */
export const RESUME_FRACTION = 0.95;

export const HEADING = {
    continue: 'Continue Watching',
    saved: 'Your Saved',
    movies: 'Suggested Movies',
    shows: 'Suggested TV Shows',
} as const;

export type Heading = (typeof HEADING)[keyof typeof HEADING];

const withBackdrop = (title: Title): boolean => title.backdropPath !== null;

/**
 * The hero's five slides: films and shows ranked separately, then interleaved so
 * the banner alternates kinds when both exist. Only titles with a backdrop can
 * headline, and `rankFeeds` already drops unreleased, below-floor, anime and
 * watched titles (13.2 item 2).
 */
export function heroSlides(
    moviePools: readonly Title[][],
    showPools: readonly Title[][],
    cfg: RankConfig,
    ctx: RankContext,
    limit: number = HERO_COUNT,
): Title[] {
    const movies = rankFeeds([{ titles: moviePools.flat().filter(withBackdrop), bonus: 0 }], limit * 2, cfg, ctx);
    const shows = rankFeeds([{ titles: showPools.flat().filter(withBackdrop), bonus: 0 }], limit * 2, cfg, ctx);

    const slides: Title[] = [];
    for (let index = 0; index < Math.max(movies.length, shows.length); index += 1) {
        const movie = movies[index];
        if (movie) slides.push(movie);
        if (slides.length >= limit) break;
        const show = shows[index];
        if (show) slides.push(show);
        if (slides.length >= limit) break;
    }
    return slides;
}

/**
 * One suggestion shelf: every market's popular page plus the weekly trending
 * list, the leading market carrying a small bonus and trending a smaller one
 * (13.2 item 3). The mature filter has already been applied to the pools.
 */
export function shelfTitles(
    pools: readonly Title[][],
    hot: readonly Title[],
    cfg: RankConfig,
    ctx: RankContext,
    limit: number = ROW_LIMIT,
): Title[] {
    const feeds = pools.map((titles, index) => ({ titles: [...titles], bonus: index === 0 ? HOME_MARKET_BONUS : 0 }));
    return rankFeeds([...feeds, { titles: [...hot], bonus: TRENDING_BONUS }], limit, cfg, ctx);
}

/** Past the opening seconds, not yet finished, and with a real duration. */
export function resumable(entry: ProgressEntry): boolean {
    if (entry.durationMs <= 0) return false;
    if (entry.positionMs < MIN_RESUME_MS) return false;
    return entry.positionMs / entry.durationMs < RESUME_FRACTION;
}

export function continueEntries(
    entries: readonly ProgressEntry[],
    limit: number = ROW_LIMIT,
): readonly ProgressEntry[] {
    return entries.filter(resumable).slice(0, limit);
}

/** Newest first: the store already keeps that order (9.2). */
export function savedTitles(entries: readonly SavedEntry[], limit: number = ROW_LIMIT): Title[] {
    return entries.slice(0, limit).map(titleFromSaved);
}

/**
 * A stored entry carries only what a card needs. The empty fields are what the
 * card view-model reads as "no rating, no genre", so nothing invents metadata.
 */
export function titleFromSaved(entry: SavedEntry): Title {
    return {
        id: entry.id,
        kind: entry.kind,
        name: entry.name,
        year: entry.year,
        overview: '',
        posterPath: entry.posterPath,
        backdropPath: null,
        rating: entry.rating,
        genreIds: [],
        popularity: 0,
        voteCount: 0,
        originalLanguage: '',
        certification: null,
        releaseDate: null,
    };
}

export function titleFromProgress(entry: ProgressEntry): Title {
    return {
        id: entry.id,
        kind: entry.kind,
        name: entry.name,
        year: null,
        overview: '',
        posterPath: entry.posterPath,
        backdropPath: null,
        rating: 0,
        genreIds: [],
        popularity: 0,
        voteCount: 0,
        originalLanguage: '',
        certification: null,
        releaseDate: null,
    };
}

export type WatchedLookup = (kind: MediaKind, id: number) => boolean;

/** `kind:id` for every title with a finished play: the eye badge's answer. */
export function watchedKeys(entries: readonly { kind: MediaKind; id: number }[]): ReadonlySet<string> {
    return new Set(entries.map((entry) => key(entry.kind, entry.id)));
}

export function shelfPosters(titles: readonly Title[], watched: ReadonlySet<string>): PosterVM[] {
    return titles.map((title) => posterVM(title, watched.has(key(title.kind, title.id))));
}

/** Continue Watching cards show the remaining time instead of a rating. */
export function continuePosters(entries: readonly ProgressEntry[]): PosterVM[] {
    return entries.map((entry) => ({ ...posterVM(titleFromProgress(entry), false), meta: progressMeta(entry) }));
}

export function savedPosters(entries: readonly SavedEntry[], watched: ReadonlySet<string>): PosterVM[] {
    return entries.map((entry) => posterVM(titleFromSaved(entry), watched.has(key(entry.kind, entry.id))));
}
