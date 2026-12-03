import { isRecord, num, text } from '../validate';
import type { Detail, Episode, MediaKind, SeasonRef, Title } from '../models';

/**
 * TMDb mapping (architecture.md 10.5). Everything is read through `unknown` and
 * validated: a body that arrives in a new shape loses the fields it no longer
 * has instead of crashing a page.
 */

export interface ListPage {
    titles: Title[];
    totalPages: number;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

type DateReading = { ok: true; date: string | null } | { ok: false };

/** Missing date → unknown (kept). Present but unparseable → the item is dropped. */
function readDate(value: unknown): DateReading {
    const raw = text(value);
    if (!raw) return { ok: true, date: null };
    if (!DATE.test(raw)) return { ok: false };
    const stamp = Date.parse(`${raw}T00:00:00Z`);
    if (Number.isNaN(stamp)) return { ok: false };
    // A date that parses but does not exist (`2026-02-31`) rolls over; only an
    // exact round trip is a date TMDb actually means.
    if (new Date(stamp).toISOString().slice(0, 10) !== raw) return { ok: false };
    return { ok: true, date: raw };
}

export function mapTitle(value: unknown, kind: MediaKind): Title | null {
    if (!isRecord(value)) return null;
    const id = num(value.id);
    if (id === null) return null;
    const posterPath = text(value.poster_path);
    if (!posterPath) return null; // a card with no artwork is not shown at all
    const date = readDate(kind === 'movie' ? value.release_date : value.first_air_date);
    if (!date.ok) return null;
    const name = (text(kind === 'movie' ? value.title : value.name) ?? '').trim();
    if (!name) return null;
    const genreIds = Array.isArray(value.genre_ids)
        ? value.genre_ids.map(num).filter((genre): genre is number => genre !== null)
        : [];
    return {
        id,
        kind,
        name,
        year: date.date ? Number(date.date.slice(0, 4)) : null,
        overview: text(value.overview) ?? '',
        posterPath,
        backdropPath: text(value.backdrop_path),
        rating: num(value.vote_average) ?? 0,
        genreIds,
        popularity: num(value.popularity) ?? 0,
        voteCount: num(value.vote_count) ?? 0,
        originalLanguage: text(value.original_language) ?? '',
        certification: null,
        releaseDate: date.date,
    };
}

export function parseList(body: unknown, kind: MediaKind): ListPage {
    const raw = isRecord(body) ? body : {};
    const results = Array.isArray(raw.results) ? raw.results : [];
    const titles: Title[] = [];
    for (const result of results) {
        const title = mapTitle(result, kind);
        if (title) titles.push(title);
    }
    return { titles, totalPages: num(raw.total_pages) ?? 1 };
}

/** `search/multi` mixes people and episodes in; only films and shows survive. */
export function parseSearch(body: unknown): ListPage {
    const raw = isRecord(body) ? body : {};
    const results = Array.isArray(raw.results) ? raw.results : [];
    const titles: Title[] = [];
    for (const result of results) {
        if (!isRecord(result)) continue;
        const kind = result.media_type;
        if (kind !== 'movie' && kind !== 'tv') continue;
        const title = mapTitle(result, kind);
        if (title) titles.push(title);
    }
    return { titles, totalPages: num(raw.total_pages) ?? 1 };
}

/** US theatrical first, then any US entry, then any country with a rating. */
export function movieCertification(value: unknown): string | null {
    if (!isRecord(value)) return null;
    const results = Array.isArray(value.results) ? value.results.filter(isRecord) : [];
    const entries = results.flatMap((row) =>
        Array.isArray(row.release_dates) ? row.release_dates.filter(isRecord).map((entry) => ({ row, entry })) : [],
    );
    const rated = entries
        .map(({ row, entry }) => ({
            country: text(row.iso_3166_1),
            type: num(entry.type),
            certification: (text(entry.certification) ?? '').trim(),
        }))
        .filter((entry) => entry.certification.length > 0);
    return (
        rated.find((entry) => entry.country === 'US' && entry.type === 3)?.certification ??
        rated.find((entry) => entry.country === 'US')?.certification ??
        rated[0]?.certification ??
        null
    );
}

export function tvCertification(value: unknown): string | null {
    if (!isRecord(value)) return null;
    const results = Array.isArray(value.results) ? value.results.filter(isRecord) : [];
    const rated = results
        .map((row) => ({ country: text(row.iso_3166_1), certification: (text(row.rating) ?? '').trim() }))
        .filter((entry) => entry.certification.length > 0);
    return rated.find((entry) => entry.country === 'US')?.certification ?? rated[0]?.certification ?? null;
}

function firstRuntime(value: unknown): number | null {
    if (!Array.isArray(value)) return null;
    for (const entry of value) {
        const minutes = num(entry);
        if (minutes !== null && minutes > 0) return minutes;
    }
    return null;
}

function readSeasons(value: unknown): SeasonRef[] {
    if (!Array.isArray(value)) return [];
    const seasons: SeasonRef[] = [];
    for (const raw of value) {
        if (!isRecord(raw)) continue;
        const number = num(raw.season_number);
        if (number === null) continue;
        seasons.push({
            number,
            name: text(raw.name) ?? `Season ${number}`,
            episodeCount: num(raw.episode_count) ?? 0,
        });
    }
    // Season 0 (specials) sorts first, exactly as the season chips expect.
    return seasons.sort((a, b) => a.number - b.number);
}

export function parseDetail(body: unknown, kind: MediaKind): Detail | null {
    const title = mapTitle(body, kind);
    if (!title) return null;
    const raw = body as Record<string, unknown>;
    const certification =
        kind === 'movie' ? movieCertification(raw.release_dates) : tvCertification(raw.content_ratings);
    const genres = Array.isArray(raw.genres)
        ? raw.genres
              .map((entry) => (isRecord(entry) ? text(entry.name) : null))
              .filter((name): name is string => Boolean(name))
        : [];
    return {
        title: { ...title, certification },
        runtimeMinutes: kind === 'movie' ? num(raw.runtime) : firstRuntime(raw.episode_run_time),
        genres,
        released: title.releaseDate,
        certification,
        seasons: kind === 'tv' ? readSeasons(raw.seasons) : [],
        imdbId: text(raw.imdb_id),
    };
}

export function parseSeason(body: unknown): Episode[] {
    const raw = isRecord(body) ? body : {};
    const episodes = Array.isArray(raw.episodes) ? raw.episodes : [];
    const out: Episode[] = [];
    for (const entry of episodes) {
        if (!isRecord(entry)) continue;
        const number = num(entry.episode_number);
        if (number === null) continue;
        out.push({
            number,
            name: text(entry.name) ?? '',
            stillPath: text(entry.still_path),
            runtimeMinutes: num(entry.runtime),
            airDate: text(entry.air_date) || null,
            overview: text(entry.overview) ?? '',
        });
    }
    return out;
}

export function parseExternalIds(body: unknown): string | null {
    if (!isRecord(body)) return null;
    const imdbId = text(body.imdb_id);
    return imdbId && imdbId.startsWith('tt') ? imdbId : null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `2026-07-31` → `31 Jul 2026`; anything unparseable → `''` (the UI shows —). */
export function formatDate(iso: string | null): string {
    if (!iso || !DATE.test(iso)) return '';
    const stamp = Date.parse(`${iso}T00:00:00Z`);
    if (Number.isNaN(stamp)) return '';
    // Reject a date that parses but does not exist (`2026-02-31`), which would
    // otherwise print as "31 Feb 2026".
    if (new Date(stamp).toISOString().slice(0, 10) !== iso) return '';
    const [year, month, day] = iso.split('-').map(Number) as [number, number, number];
    return `${day} ${MONTHS[month - 1]} ${year}`;
}
