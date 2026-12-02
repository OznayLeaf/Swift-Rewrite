import type { MediaKind } from '../data/models';

/**
 * Stream prefetch for a Detail page (15.3 item 2, 16.7, F37). The page calls it
 * the moment it opens — for a film, and for the first episode of the season on
 * screen — and again whenever the season changes.
 *
 * Phase 4 ships the call sites only: the engine runtime that resolves sources
 * is Phase 7, so this is deliberately a no-op until then (the phase's own
 * acceptance list says "prefetch stubbed until Phase 7"). Keeping the seam here
 * means the page and the loader do not change when it is wired up.
 */
export interface PrefetchTarget {
    kind: MediaKind;
    id: number;
    season?: number;
    episode?: number;
}

export function prefetchSources(target: PrefetchTarget): void {
    // 16.4's `resolve(target)` warms the engine here in Phase 7.
    void target;
}
