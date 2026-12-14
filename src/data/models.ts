/**
 * Data models (architecture.md 8). Types only, plus the four helpers the spec
 * defines here; nothing in this file touches the network or the platform.
 */

export type MediaKind = 'movie' | 'tv';

/** 0 for a film, 1 for a show: the card view-models carry the number, not the string. */
export const kindCode = (kind: MediaKind): 0 | 1 => (kind === 'movie' ? 0 : 1);

/** TMDb ids are only unique per kind, so every key in the app is `${kind}:${id}`. */
export const key = (kind: MediaKind, id: number): string => `${kind}:${id}`;

export interface Title {
    id: number;
    kind: MediaKind;
    name: string;
    year: number | null;
    overview: string;
    posterPath: string | null;
    backdropPath: string | null;
    /** TMDb `vote_average`, 0 when none. */
    rating: number;
    genreIds: number[];
    popularity: number;
    voteCount: number;
    /** ISO code. */
    originalLanguage: string;
    /** Filled only by the detail call. */
    certification: string | null;
    /** ISO `YYYY-MM-DD` when known. */
    releaseDate: string | null;
}

export interface SeasonRef {
    number: number;
    name: string;
    episodeCount: number;
}

export interface Detail {
    title: Title;
    runtimeMinutes: number | null;
    genres: string[];
    /** ISO date. */
    released: string | null;
    certification: string | null;
    /** TV only; specials (season 0) included. */
    seasons: SeasonRef[];
    imdbId: string | null;
}

export interface Episode {
    number: number;
    name: string;
    stillPath: string | null;
    runtimeMinutes: number | null;
    airDate: string | null;
    overview: string;
}

/**
 * Nothing unreleased ever reaches a page. A missing or short date counts as
 * released (TMDb leaves it empty for plenty of older titles).
 */
export function isReleased(title: Title, today: string): boolean {
    const date = title.releaseDate;
    if (!date || date.length < 10) return true;
    return date.slice(0, 10) <= today;
}

/** `2006 · 7.9`; either half may be missing. */
export function metaLine(title: Title): string {
    const parts: string[] = [];
    if (title.year) parts.push(String(title.year));
    if (title.rating > 0) parts.push(title.rating.toFixed(1));
    return parts.join(' \u00B7 ');
}

// ---- card view-models: what the presentational components receive ----

export interface PosterVM {
    key: string;
    id: number;
    kind: 0 | 1;
    title: string;
    meta: string;
    rating: string;
    tag: 'Movie' | 'Show';
    watched: boolean;
    posterUri: string | null;
}

export interface HeroVM {
    id: number;
    kind: 0 | 1;
    title: string;
    meta: string;
    overview: string;
    backdropUri: string | null;
    blurUri: string | null;
}

// ---- storage entries (shape fixed by 9.2; types live here so nothing cycles) ----

export interface SavedEntry {
    id: number;
    kind: MediaKind;
    name: string;
    year: number | null;
    posterPath: string | null;
    rating: number;
    addedAt: number;
}

export interface WatchedEntry {
    id: number;
    kind: MediaKind;
    name: string;
    posterPath: string | null;
    season?: number | undefined;
    episode?: number | undefined;
    watchedAt: number;
}

export interface ProgressEntry {
    id: number;
    kind: MediaKind;
    name: string;
    posterPath: string | null;
    season?: number | undefined;
    episode?: number | undefined;
    episodeName?: string | undefined;
    positionMs: number;
    durationMs: number;
    updatedAt: number;
}

export interface StreamSource {
    url: string;
    quality: string;
    type: string;
    streamable: boolean;
    audio: string[];
    label: string;
    codec: string;
    heights: number[];
    audioCodecs: string[];
    headers: Record<string, string>;
    webPlayable: boolean;
    provider: string;
    /**
     * True when the height came from a manifest the app read, not a label.
     * `heights` is then the verified track list (P4, P5).
     */
    qualityVerified?: boolean;
    /**
     * True when the advertised `audio` list is backed by evidence: separate
     * files, or a manifest that declares its audio groups. A shared master with
     * several provider labels is not evidence (P3).
     */
    audioVerified?: boolean;
}

export interface SubtitleTrack {
    url: string;
    language: string;
    label: string;
}

export interface ResolvedMedia {
    sources: StreamSource[];
    subtitles: SubtitleTrack[];
    originalLanguage: string;
}
