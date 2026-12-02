import type { MediaKind } from '../data/models';

/**
 * Discover's filter vocabulary (architecture.md 14.5). Pure labels and index
 * maths: the sheet and the popover draw the same arrays, and the request
 * builders read the same functions, so a label and the id it sends can never
 * drift apart.
 */

export const KINDS = ['All', 'Movies', 'Shows'] as const;

export interface GenreOption {
    readonly name: string;
    readonly movie: number | null;
    readonly tv: number | null;
}

/** A genre without an id for a kind is skipped for that kind, never guessed. */
export const GENRES: readonly GenreOption[] = [
    { name: 'Action', movie: 28, tv: 10759 },
    { name: 'Comedy', movie: 35, tv: 35 },
    { name: 'Drama', movie: 18, tv: 18 },
    { name: 'Crime', movie: 80, tv: 80 },
    { name: 'Mystery', movie: 9648, tv: 9648 },
    { name: 'Sci-Fi', movie: 878, tv: 10765 },
    { name: 'Fantasy', movie: 14, tv: 10765 },
    { name: 'Thriller', movie: 53, tv: null },
    { name: 'Horror', movie: 27, tv: null },
    { name: 'Romance', movie: 10749, tv: null },
    { name: 'Animation', movie: 16, tv: 16 },
    { name: 'Documentary', movie: 99, tv: 99 },
    { name: 'Family', movie: 10751, tv: 10751 },
];

export const RATINGS = ['Any', '6+', '7+', '8+'] as const;
export const SORTS = ['Popular', 'Top rated', 'Newest'] as const;

/** The rating floor each pill means; 0 is "no floor beyond the recommendation one". */
export const RATING_FLOORS = [0, 6, 7, 8] as const;

/** `Any`, the 7 latest years, then the three decades (14.5). */
export const RECENT_YEARS = 7;
export const DECADES = [2010, 2000, 1990] as const;

export function yearLabels(currentYear: number): string[] {
    const labels = ['Any'];
    for (let index = 0; index < RECENT_YEARS; index += 1) labels.push(String(currentYear - index));
    for (const decade of DECADES) labels.push(`${decade}s`);
    return labels;
}

export interface Filters {
    /** Index into `KINDS`. */
    kind: number;
    /** Index into `GENRES`, plus 1 for Any. */
    genre: number;
    /** Index into `yearLabels`: 0 any, 1-7 a year, 8-10 a decade. */
    year: number;
    rating: number;
    sort: number;
}

export const DEFAULT_FILTERS: Filters = { kind: 0, genre: 0, year: 0, rating: 0, sort: 0 };

/** The filter button's dot and the active-filter count (14.5). */
export function activeFilterCount(filters: Filters): number {
    return [filters.kind, filters.genre, filters.year, filters.rating, filters.sort].filter((value) => value !== 0)
        .length;
}

export function kindsFor(kind: number): MediaKind[] {
    if (kind === 1) return ['movie'];
    if (kind === 2) return ['tv'];
    return ['movie', 'tv'];
}

/** The genre id for one kind, or null when the genre does not exist there. */
export function genreIdFor(kind: MediaKind, genre: number): number | null {
    const option = genre > 0 ? GENRES[genre - 1] : undefined;
    if (!option) return null;
    return kind === 'movie' ? option.movie : option.tv;
}

/** The calendar year behind a year pill, or null for Any and the decades. */
export function pinnedYear(index: number, currentYear: number): number | null {
    if (index < 1 || index > RECENT_YEARS) return null;
    return currentYear - (index - 1);
}

export function decadeFor(index: number): { start: number; end: number } | null {
    const decadeStart = DECADES[index - 1 - RECENT_YEARS];
    if (decadeStart === undefined) return null;
    return { start: decadeStart, end: decadeStart + 9 };
}

/** TMDb `vote_average.gte`: the pill may raise the floor, never lower it (14.5). */
export function ratingFloor(index: number, cfgMinRating: number): number {
    return Math.max(RATING_FLOORS[index] ?? 0, cfgMinRating);
}

/** Control characters and a committed newline from an IME never enter the field. */
export function cleanedQuery(raw: string): string {
    return raw.replace(/[\u0000-\u001F\u007F]/g, '');
}

/**
 * A trailing four-digit year is a year filter, not part of the text:
 * `"snow bride 2013"` → text `snow bride`, year 2013. A bare year, or a year
 * that leaves no text behind, stays in the query (14.4).
 */
export function splitQueryYear(raw: string): { text: string; year: number | null } {
    const cleaned = cleanedQuery(raw).trim();
    const match = /(^|\s)((?:19|20)\d{2})$/.exec(cleaned);
    if (!match) return { text: cleaned, year: null };
    const text = cleaned.slice(0, match.index).trimEnd();
    if (text.length === 0) return { text: cleaned, year: null };
    return { text, year: Number(match[2]) };
}

/**
 * Search's year rule (14.4): the query's year wins, otherwise the year pill.
 * A decade pin accepts any year inside it.
 */
export function yearMatches(
    year: number | null,
    filters: Filters,
    queryYear: number | null,
    currentYear: number,
): boolean {
    const wanted = queryYear ?? pinnedYear(filters.year, currentYear);
    if (wanted !== null) return year === wanted;
    const decade = decadeFor(filters.year);
    if (!decade) return true;
    return year !== null && year >= decade.start && year <= decade.end;
}
