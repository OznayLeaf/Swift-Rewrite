import { key, kindCode, metaLine, type HeroVM, type PosterVM, type ProgressEntry, type Title } from './models';
import { backdropUri, blurUri, posterUri } from './tmdb/images';

/**
 * Card view-models (architecture.md 8, "Card text rules"). Presentational
 * components take these, never a `Title`, so no component has to know TMDb's
 * field names.
 */

/** `7.9`, or `''` when TMDb has no rating. */
export const ratingString = (rating: number): string => (rating > 0 ? rating.toFixed(1) : '');

export function posterVM(title: Title, watched: boolean): PosterVM {
    return {
        key: key(title.kind, title.id),
        id: title.id,
        kind: kindCode(title.kind),
        title: title.name,
        meta: metaLine(title),
        rating: ratingString(title.rating),
        tag: title.kind === 'movie' ? 'Movie' : 'Show',
        watched,
        posterUri: posterUri(title.posterPath),
    };
}

export function heroVM(title: Title): HeroVM {
    return {
        id: title.id,
        kind: kindCode(title.kind),
        title: title.name,
        meta: metaLine(title),
        overview: title.overview,
        backdropUri: backdropUri(title.backdropPath),
        blurUri: blurUri(title.backdropPath),
    };
}

/**
 * Continue Watching text: `S1E2 · 41 min left` for a show, `41 min left` for a
 * film. Remaining time is rounded up and never below one minute.
 */
export function progressMeta(entry: ProgressEntry): string {
    const remainingMs = Math.max(0, entry.durationMs - entry.positionMs);
    const minutes = Math.max(1, Math.ceil(remainingMs / 60_000));
    const left = `${minutes} min left`;
    if (entry.kind === 'tv' && entry.season !== undefined && entry.episode !== undefined) {
        return `S${entry.season}E${entry.episode} \u00B7 ${left}`;
    }
    return left;
}

/** Episode row label: `Name (number)`, or `Episode N` for a nameless episode (D124). */
export function episodeLabel(episode: { number: number; name: string }): string {
    const name = episode.name.trim();
    return name ? `${name} (${episode.number})` : `Episode ${episode.number}`;
}
