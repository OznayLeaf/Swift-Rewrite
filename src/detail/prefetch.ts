import type { MediaKind } from '../data/models';
import { resolve } from '../engine/runtime';

export interface PrefetchTarget {
    kind: MediaKind;
    id: number;
    season?: number;
    episode?: number;
}

export function prefetchSources(target: PrefetchTarget): void {
    void resolve(
        {
            kind: target.kind,
            id: target.id,
            ...(typeof target.season === 'number' ? { season: target.season } : {}),
            ...(typeof target.episode === 'number' ? { episode: target.episode } : {}),
        },
        {},
    ).catch(() => {
        // Prefetch failures are silent (16.7).
    });
}
