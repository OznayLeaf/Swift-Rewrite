import type { MediaKind } from '../data/models';
import { isSaved } from '../storage/savedStore';
import { watched } from '../storage/watchedStore';

/**
 * Detail's two library reads, keyed by the sum of the store revisions
 * (the same pattern as `home/library.ts`).
 *
 * The stores are plain classes (9.2), not hooks, so a revision read is how the
 * page sees a change. Caching the result per revision gives the same `Set`
 * identity back when nothing changed, which keeps the episode rows memoised
 * across a tab switch or a re-render, and a new one the moment the player marks
 * an episode watched.
 */
export interface DetailLibrary {
    saved: boolean;
    /** Episode numbers with a finished play in the season on screen. */
    watched: ReadonlySet<number>;
}

const EMPTY: DetailLibrary = { saved: false, watched: new Set() };

let key = '';
let current: DetailLibrary = EMPTY;

export function detailLibraryFor(revision: number, kind: MediaKind, id: number, season: number | null): DetailLibrary {
    const nextKey = `${revision}:${kind}:${id}:${season ?? ''}`;
    if (nextKey === key) return current;

    const watchedEpisodes = new Set<number>();
    if (season !== null) {
        for (const entry of watched()) {
            if (entry.kind === kind && entry.id === id && entry.season === season && entry.episode !== undefined) {
                watchedEpisodes.add(entry.episode);
            }
        }
    }

    key = nextKey;
    current = { saved: isSaved(kind, id), watched: watchedEpisodes };
    return current;
}
