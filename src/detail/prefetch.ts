import type { MediaKind } from '../data/models';
import { resolve } from '../engine/runtime';

export interface PrefetchTarget {
    kind: MediaKind;
    id: number;
    season?: number;
    episode?: number;
}

export function prefetchSources(target: PrefetchTarget): void {
    const resolveTarget: { kind: 'movie' | 'tv'; id: number; season?: number; episode?: number } = {
        kind: target.kind,
        id: target.id,
    };
    if (typeof target.season === 'number') resolveTarget.season = target.season;
    if (typeof target.episode === 'number') resolveTarget.episode = target.episode;
    void resolve(
        resolveTarget,
        {},
    ).catch(() => {
        // Prefetch failures are silent (16.7).
    });
}