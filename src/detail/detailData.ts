import type { Detail, Episode, ProgressEntry, SeasonRef } from '../data/models';
import { episodeLabel } from '../data/cards';
import { detailPosterUri, stillUri } from '../data/tmdb/images';
import { formatDate } from '../data/tmdb/mapping';
import type { PlayerTarget } from '../app/nav';

/**
 * Detail's view models (architecture.md 15, 25.3). Everything the page shows is
 * derived here, in pure functions, so the formatting and the season/episode
 * rules are unit-tested without a renderer, a network or a clock.
 *
 * The strings match the reference app: `2008 · 8.6 · 59 min`, `1 h 33 min`,
 * `31 Jul 2026`, `Genres · Genres`, `Pilot (1)`, `S1E2 · 41 min`.
 */

export interface SeasonChipVM {
    number: number;
    label: string;
}

export interface EpisodeRowVM {
    number: number;
    /** `Name (number)`, or `Episode N` for a nameless episode (data/cards). */
    label: string;
    /** `S1E2 · 41 min`; the runtime is left out when TMDb has none. */
    meta: string;
    stillUri: string | null;
    watched: boolean;
}

/** `59 min`, `1 h`, `1 h 33 min`; empty when the runtime is unknown (15.1). */
export function runtimeLabel(minutes: number | null): string {
    if (minutes === null || minutes <= 0) return '';
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (hours === 0) return `${rest} min`;
    if (rest === 0) return `${hours} h`;
    return `${hours} h ${rest} min`;
}

/** `2008 · 8.6 · 59 min`, each part only when it is known. */
export function detailMeta(detail: Detail): string {
    const parts: string[] = [];
    if (detail.title.year) parts.push(String(detail.title.year));
    if (detail.title.rating > 0) parts.push(detail.title.rating.toFixed(1));
    const runtime = runtimeLabel(detail.runtimeMinutes);
    if (runtime) parts.push(runtime);
    return parts.join(' \u00B7 ');
}

/** `8.6`, or `''` so the rating card shows `Not rated yet`. */
export function detailRating(detail: Detail): string {
    return detail.title.rating > 0 ? detail.title.rating.toFixed(1) : '';
}

/** The reference joins genres with a middle dot; `—` when TMDb has none. */
export function genresLabel(detail: Detail): string {
    return detail.genres.length > 0 ? detail.genres.join(' \u00B7 ') : '\u2014';
}

/** `31 Jul 2026`, or `—` when the date is missing or unparseable. */
export function releasedLabel(detail: Detail): string {
    return formatDate(detail.released) || '\u2014';
}

/**
 * The season the page opens on: the first one with episodes, preferring season
 * 1 over the specials that TMDb sorts first (15.3 item 1). Floor 0 is fine —
 * some shows only have specials.
 */
export function defaultSeason(seasons: readonly SeasonRef[]): number | null {
    const withEpisodes = seasons.filter((season) => season.episodeCount > 0);
    const first = withEpisodes.find((season) => season.number === 1);
    if (first) return first.number;
    return withEpisodes[0]?.number ?? null;
}

/** `Season 2`, `Specials`, or TMDb's own name when it has a real one. */
export function seasonLabel(season: SeasonRef): string {
    if (season.number === 0) return 'Specials';
    const name = season.name.trim();
    if (name && name !== `Season ${season.number}`) return name;
    return `Season ${season.number}`;
}

export function seasonChips(seasons: readonly SeasonRef[]): SeasonChipVM[] {
    return seasons.map((season) => ({ number: season.number, label: seasonLabel(season) }));
}

/** `S1E2 · 41 min`; the second half is dropped when there is no runtime. */
export function episodeMeta(season: number, episode: Episode): string {
    const prefix = `S${season}E${episode.number}`;
    return episode.runtimeMinutes ? `${prefix} \u00B7 ${episode.runtimeMinutes} min` : prefix;
}

/**
 * Rows for the Episodes tab. `watched` is asked per episode number, so the eye
 * is the exact play the watched store records, not a whole-title guess (9.2).
 */
export function episodeRows(
    episodes: readonly Episode[],
    season: number,
    watched: (episodeNumber: number) => boolean,
): EpisodeRowVM[] {
    return episodes.map((episode) => ({
        number: episode.number,
        label: episodeLabel(episode),
        meta: episodeMeta(season, episode),
        stillUri: stillUri(episode.stillPath),
        watched: watched(episode.number),
    }));
}

/** The 320-wide poster on a desktop two-column page is a w500 (25.4). */
export function detailPoster(detail: Detail | null): string | null {
    return detail ? detailPosterUri(detail.title.posterPath) : null;
}

/**
 * Where a play resumes from: part-way through, and not past the point that
 * counts as finished (17.9, 15.3). Anything else starts at zero.
 */
export function resumeStart(entry: ProgressEntry | undefined): number {
    if (!entry || entry.durationMs <= 0) return 0;
    const fraction = entry.positionMs / entry.durationMs;
    if (fraction <= 0 || fraction >= 0.95) return 0;
    return Math.max(0, entry.positionMs);
}

/**
 * The player target for one episode of the season on screen, with the **whole
 * rest of the season** chained behind it (15.3 item 4). A one-hop chain left
 * the player without a Next button after the first hand-off.
 */
export function playerTargetFor(
    detail: Detail,
    season: number,
    episodes: readonly Episode[],
    index: number,
): PlayerTarget | null {
    const episode = episodes[index];
    if (!episode) return null;

    const targetFor = (entry: Episode): PlayerTarget => ({
        kind: 'tv',
        id: detail.title.id,
        season,
        episode: entry.number,
        title: detail.title.name,
        posterPath: detail.title.posterPath,
        episodeName: entry.name,
    });

    // Every target carries its own chains, not just the one being opened: a
    // one-hop chain left the player without a Next button after the first
    // hand-off (15.3 item 4), and Previous had the same hole.
    const targets = episodes.map(targetFor);
    targets.forEach((target, at) => {
        const next = targets.slice(at + 1);
        if (next.length > 0) target.next = next;
        // Nearest first (26.3), so the Previous button steps back one episode.
        const prev = targets.slice(0, at).reverse();
        if (prev.length > 0) target.prev = prev;
    });
    return targets[index] ?? null;
}
