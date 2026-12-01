import type { MediaKind, WatchedEntry } from '../data/models';
import { EnvelopeStore } from './envelope';
import { kv } from './kv';
import { int, isRecord, mediaKind, num, optionalInt, text } from '../data/validate';
import { bumpWatched } from './revisions';

/**
 * Watched (architecture.md 9, `watched`): `contains` matches one exact play,
 * `hasTitle` answers the eye badge on a card (any finished episode), and the
 * list keeps at most 2000 entries, newest first.
 */

const VERSION = 1;
export const WATCHED_CAP = 2000;

export function coerceWatched(value: unknown): WatchedEntry | null {
    if (!isRecord(value)) return null;
    const id = int(value.id);
    const kind = mediaKind(value.kind);
    const name = text(value.name);
    const watchedAt = num(value.watchedAt);
    if (id === null || kind === null || name === null || watchedAt === null) return null;
    return {
        id,
        kind,
        name,
        posterPath: text(value.posterPath),
        season: optionalInt(value.season),
        episode: optionalInt(value.episode),
        watchedAt,
    };
}

export const watchedStore = new EnvelopeStore<WatchedEntry>({
    kv,
    key: 'watched',
    version: VERSION,
    coerce: coerceWatched,
    cap: WATCHED_CAP,
});

export const watched = (): readonly WatchedEntry[] => watchedStore.items;

/** An exact play. Omitting the episode matches the whole title (a film). */
export function contains(kind: MediaKind, id: number, season?: number, episode?: number): boolean {
    return watchedStore.items.some(
        (entry) => entry.kind === kind && entry.id === id && entry.season === season && entry.episode === episode,
    );
}

/** Any finished episode: what the eye badge on a card asks. */
export function hasTitle(kind: MediaKind, id: number): boolean {
    return watchedStore.items.some((entry) => entry.kind === kind && entry.id === id);
}

export interface WatchTarget {
    id: number;
    kind: MediaKind;
    name: string;
    posterPath: string | null;
    season?: number;
    episode?: number;
}

/** Marks one play finished; returns false when it was already recorded. */
export function markWatched(target: WatchTarget, now: number): boolean {
    if (contains(target.kind, target.id, target.season, target.episode)) return false;
    const entry: WatchedEntry = {
        id: target.id,
        kind: target.kind,
        name: target.name,
        posterPath: target.posterPath,
        season: target.season,
        episode: target.episode,
        watchedAt: now,
    };
    watchedStore.write([entry, ...watchedStore.items]);
    bumpWatched();
    return true;
}

export function unwatch(kind: MediaKind, id: number, season?: number, episode?: number): boolean {
    const changed = watchedStore.write(
        watchedStore.items.filter(
            (entry) =>
                !(entry.kind === kind && entry.id === id && entry.season === season && entry.episode === episode),
        ),
    );
    if (changed) bumpWatched();
    return changed;
}
