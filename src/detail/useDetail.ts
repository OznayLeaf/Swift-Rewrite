import { useCallback, useEffect, useMemo, useState } from 'react';

import type { MediaKind } from '../data/models';
import { tmdb } from '../data/tmdb/client';
import { useLibraryRevisions } from '../storage/revisions';
import { EMPTY_DETAIL, DetailLoader, type DetailSnapshot } from './DetailLoader';
import { episodeRows, seasonChips, type EpisodeRowVM, type SeasonChipVM } from './detailData';
import { detailLibraryFor } from './library';
import { prefetchSources } from './prefetch';

/**
 * Detail's data for a page (15.3). The loader owns the requests and the race
 * rules; this hook owns the store reads.
 *
 * The watched store is a plain class (9.2), so a revision read is how the rows
 * see a finished episode: the player bumps it on close, the hook re-reads the
 * exact plays and the eye grows without reloading a still or a season.
 */

export interface DetailData extends DetailSnapshot {
    chips: SeasonChipVM[];
    rows: EpisodeRowVM[];
    /** Whether the title is in Watch Later right now (9.2, F32). */
    saved: boolean;
    selectSeason(season: number): void;
}

export function useDetail(kind: MediaKind, id: number): DetailData {
    const [snapshot, setSnapshot] = useState<DetailSnapshot>(EMPTY_DETAIL);
    const [loader] = useState(() => new DetailLoader({ client: tmdb, prefetch: prefetchSources }, setSnapshot));

    useEffect(() => {
        loader.start(kind, id);
    }, [loader, kind, id]);

    useEffect(() => () => loader.dispose(), [loader]);

    // Each row's eye is the exact play the store records (season and episode),
    // not a whole-title guess. The revision is the dependency that re-runs the
    // read; the helper hands back the same Set when nothing changed.
    const revision = useLibraryRevisions((state) => state.watched + state.saved);
    const library = detailLibraryFor(revision, kind, id, snapshot.season);

    const chips = useMemo(() => seasonChips(snapshot.detail?.seasons ?? []), [snapshot.detail]);

    const season = snapshot.season;
    const rows = useMemo(
        () =>
            season === null ? [] : episodeRows(snapshot.episodes, season, (episode) => library.watched.has(episode)),
        [season, snapshot.episodes, library],
    );

    const selectSeason = useCallback((next: number) => loader.selectSeason(next), [loader]);

    return { ...snapshot, chips, rows, saved: library.saved, selectSeason };
}
