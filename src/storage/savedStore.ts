import type { MediaKind, SavedEntry, Title } from '../data/models';
import { EnvelopeStore } from './envelope';
import { kv } from './kv';
import { int, isRecord, mediaKind, num, text } from '../data/validate';
import { bumpSaved } from './revisions';

/**
 * Watch Later (architecture.md 9, `watch_later`): newest first, no cap, and
 * `add` reports false when the title is already there.
 */

const VERSION = 1;

export function coerceSaved(value: unknown): SavedEntry | null {
    if (!isRecord(value)) return null;
    const id = int(value.id);
    const kind = mediaKind(value.kind);
    const name = text(value.name);
    const addedAt = num(value.addedAt);
    if (id === null || kind === null || name === null || addedAt === null) return null;
    return {
        id,
        kind,
        name,
        year: int(value.year),
        posterPath: text(value.posterPath),
        rating: num(value.rating) ?? 0,
        addedAt,
    };
}

export const savedStore = new EnvelopeStore<SavedEntry>({
    kv,
    key: 'watch_later',
    version: VERSION,
    coerce: coerceSaved,
});

export const saved = (): readonly SavedEntry[] => savedStore.items;

export function isSaved(kind: MediaKind, id: number): boolean {
    return savedStore.items.some((entry) => entry.kind === kind && entry.id === id);
}

/** Returns false when the title was already saved. */
export function addSaved(title: Title, now: number): boolean {
    if (isSaved(title.kind, title.id)) return false;
    const entry: SavedEntry = {
        id: title.id,
        kind: title.kind,
        name: title.name,
        year: title.year,
        posterPath: title.posterPath,
        rating: title.rating,
        addedAt: now,
    };
    savedStore.write([entry, ...savedStore.items]);
    bumpSaved();
    return true;
}

export function removeSaved(kind: MediaKind, id: number): boolean {
    const changed = savedStore.write(savedStore.items.filter((entry) => entry.kind !== kind || entry.id !== id));
    if (changed) bumpSaved();
    return changed;
}

/** Returns true when the title is saved after the toggle. */
export function toggleSaved(title: Title, now: number): boolean {
    if (isSaved(title.kind, title.id)) {
        removeSaved(title.kind, title.id);
        return false;
    }
    addSaved(title, now);
    return true;
}
