import type { MediaKind, ProgressEntry } from '../data/models';
import { EnvelopeStore } from './envelope';
import { kv } from './kv';
import { int, isRecord, mediaKind, num, optionalInt, optionalText, text } from '../data/validate';
import { bumpProgress } from './revisions';

/**
 * Continue watching (architecture.md 9, `progress`): one entry per title, a show
 * replaces its own episode, the newest save moves to the front, and at most 100
 * entries are kept.
 */

const VERSION = 1;
export const PROGRESS_CAP = 100;

export function coerceProgress(value: unknown): ProgressEntry | null {
    if (!isRecord(value)) return null;
    const id = int(value.id);
    const kind = mediaKind(value.kind);
    const name = text(value.name);
    const positionMs = num(value.positionMs);
    const durationMs = num(value.durationMs);
    const updatedAt = num(value.updatedAt);
    if (id === null || kind === null || name === null) return null;
    if (positionMs === null || durationMs === null || updatedAt === null) return null;
    return {
        id,
        kind,
        name,
        posterPath: text(value.posterPath),
        season: optionalInt(value.season),
        episode: optionalInt(value.episode),
        episodeName: optionalText(value.episodeName),
        positionMs,
        durationMs,
        updatedAt,
    };
}

export const progressStore = new EnvelopeStore<ProgressEntry>({
    kv,
    key: 'progress',
    version: VERSION,
    coerce: coerceProgress,
    cap: PROGRESS_CAP,
});

export const progress = (): readonly ProgressEntry[] => progressStore.items;

export interface ProgressInput {
    id: number;
    kind: MediaKind;
    name: string;
    posterPath: string | null;
    season?: number;
    episode?: number;
    episodeName?: string;
    positionMs: number;
    durationMs: number;
}

/** Saves the play; a show keeps one entry, so the latest episode wins. */
export function saveProgress(input: ProgressInput, now: number): boolean {
    const entry: ProgressEntry = { ...input, updatedAt: now };
    const others = progressStore.items.filter((item) => item.kind !== input.kind || item.id !== input.id);
    const changed = progressStore.write([entry, ...others]);
    if (changed) bumpProgress();
    return changed;
}

export function removeProgress(kind: MediaKind, id: number): boolean {
    const changed = progressStore.write(progressStore.items.filter((item) => item.kind !== kind || item.id !== id));
    if (changed) bumpProgress();
    return changed;
}

export function progressFor(kind: MediaKind, id: number): ProgressEntry | undefined {
    return progressStore.items.find((item) => item.kind === kind && item.id === id);
}
