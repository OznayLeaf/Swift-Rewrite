import { useCallback, useEffect, useMemo, useState } from 'react';

import { posterVM } from '../data/cards';
import { mature } from '../data/mature';
import type { PosterVM, Title } from '../data/models';
import { configFrom } from '../data/recommend';
import { tmdb } from '../data/tmdb/client';
import { regionsFor, todayIso } from '../data/tmdb/requests';
import { libraryFor } from '../home/library';
import { useLibraryRevisions } from '../storage/revisions';
import { useSettings } from '../storage/settings';
import { hasTitle } from '../storage/watchedStore';
import { DEFAULT_FILTERS, type Filters } from './filters';
import { DiscoverLoader, EMPTY_DISCOVER, type DiscoverSnapshot } from './DiscoverLoader';

/**
 * Discover's data (architecture.md 14.3/14.5). The field's text and the five
 * filter values decide the request; the loader decides when an answer is still
 * wanted. Cards come back as view-models, so the grid knows nothing of TMDb.
 */

export interface DiscoverData {
    items: PosterVM[];
    /** The titles behind the cards, in the same order, for routing a tap. */
    titles: Title[];
    loading: boolean;
    error: string | null;
    hasMore: boolean;
    more(): void;
    retry(): void;
}

export function useDiscover(query: string, filters: Filters = DEFAULT_FILTERS): DiscoverData {
    const settings = useSettings((state) => state.settings);
    const recommendation = settings.recommendation;
    const cfg = useMemo(() => configFrom(recommendation), [recommendation]);

    // One selector over the three counters: a finished play updates the eye
    // badges in the grid without refetching a page (13.2 item 8's rule, here).
    const libraryRevision = useLibraryRevisions((state) => state.watched + state.saved + state.progress);
    const { watched: watchedSet } = libraryFor(libraryRevision);

    const [snapshot, setSnapshot] = useState<DiscoverSnapshot>(EMPTY_DISCOVER);
    const [loader] = useState(() => new DiscoverLoader({ client: tmdb, mature }, setSnapshot));

    useEffect(() => () => loader.dispose(), [loader]);

    useEffect(() => {
        const today = todayIso();
        loader.start({
            query,
            filters,
            cfg,
            ctx: { today, year: new Date().getFullYear(), watched: { hasTitle } },
            today,
            regions: regionsFor(recommendation.market),
            blockMature: settings.blockMature,
        });
    }, [loader, query, filters, cfg, recommendation.market, settings.blockMature]);

    const items = useMemo(
        () => snapshot.items.map((title) => posterVM(title, watchedSet.has(`${title.kind}:${title.id}`))),
        [snapshot.items, watchedSet],
    );

    const more = useCallback(() => loader.more(), [loader]);
    const retry = useCallback(() => loader.retry(), [loader]);

    return {
        items,
        titles: snapshot.items,
        loading: snapshot.loading,
        error: snapshot.error,
        hasMore: snapshot.page < snapshot.totalPages,
        more,
        retry,
    };
}
