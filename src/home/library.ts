import type { ProgressEntry, SavedEntry } from '../data/models';
import { continueEntries, watchedKeys } from './feeds';
import { progress } from '../storage/progressStore';
import { saved } from '../storage/savedStore';
import { watched } from '../storage/watchedStore';

/**
 * The three library stores, read once per revision.
 *
 * `storage/revisions` bumps a counter on every successful write, and Home reads
 * its revision through a zustand selector. The read itself is synchronous, so
 * this module keeps the last result keyed by the (monotonically increasing) sum:
 * a render that changes nothing gets the same Set and array identities back,
 * which is what lets the card view-models stay memoised across a hero tick or a
 * window resize.
 */
export interface Library {
    watched: ReadonlySet<string>;
    saved: readonly SavedEntry[];
    progress: readonly ProgressEntry[];
}

const EMPTY: Library = { watched: new Set(), saved: [], progress: [] };

let key = -1;
let current: Library = EMPTY;

export function libraryFor(revision: number): Library {
    if (key === revision) return current;
    key = revision;
    current = { watched: watchedKeys(watched()), saved: saved(), progress: continueEntries(progress()) };
    return current;
}
