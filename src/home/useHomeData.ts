import { useCallback, useEffect, useMemo, useState } from 'react';

import { heroVM } from '../data/cards';
import type { HeroVM, PosterVM, ProgressEntry, Title } from '../data/models';
import { mature } from '../data/mature';
import { configFrom } from '../data/recommend';
import { tmdb } from '../data/tmdb/client';
import { regionsFor, todayIso } from '../data/tmdb/requests';
import { useLibraryRevisions } from '../storage/revisions';
import { useSettings } from '../storage/settings';
import { hasTitle } from '../storage/watchedStore';
import { libraryFor } from './library';
import { EMPTY_HOME, HomeLoader, type HomeSnapshot } from './HomeLoader';
import { HEADING, continuePosters, savedPosters, savedTitles, shelfPosters, type Heading } from './feeds';

/**
 * Home's data (architecture.md 13.2). Settings decide the request; the loader
 * decides when a response is still wanted. Everything the page gets back is a
 * card view-model, so no component below it knows TMDb's field names.
 */

export interface HomeShelf {
    heading: Heading;
    items: PosterVM[];
    /** The titles behind the cards, used to route a tap. Continue Watching uses its own entries. */
    titles: Title[];
}

export interface HomeData {
    hero: HeroVM[];
    shelves: readonly HomeShelf[];
    continueEntries: readonly ProgressEntry[];
    loading: boolean;
    error: string | null;
    retry(): void;
}

export function useHomeData(): HomeData {
    const settings = useSettings((state) => state.settings);
    const recommendation = settings.recommendation;
    const cfg = useMemo(() => configFrom(recommendation), [recommendation]);

    // One selector over the three counters: any library write re-reads all three
    // stores once (they are tiny) instead of three subscriptions.
    const libraryRevision = useLibraryRevisions((state) => state.watched + state.saved + state.progress);

    const [snapshot, setSnapshot] = useState<HomeSnapshot>(EMPTY_HOME);
    const [loader] = useState(() => new HomeLoader({ client: tmdb, mature }, setSnapshot));

    // The stores are plain classes (9.2), so a revision read is how a page sees
    // a change: re-reading them redraws the eye badges and Your Saved without
    // refetching a single list or repeating an artwork request (13.2 item 8).
    const { watched: watchedSet, saved: savedEntries, progress: recentEntries } = libraryFor(libraryRevision);

    useEffect(() => () => loader.dispose(), [loader]);

    useEffect(() => {
        const today = todayIso();
        loader.start({
            cfg,
            ctx: { today, year: new Date().getFullYear(), watched: { hasTitle } },
            today,
            regions: regionsFor(recommendation.market),
            blockMature: settings.blockMature,
        });
    }, [loader, cfg, recommendation.market, settings.blockMature]);

    const hero = useMemo(() => snapshot.hero.map(heroVM), [snapshot.hero]);
    const movieItems = useMemo(() => shelfPosters(snapshot.movie, watchedSet), [snapshot.movie, watchedSet]);
    const showItems = useMemo(() => shelfPosters(snapshot.tv, watchedSet), [snapshot.tv, watchedSet]);
    const savedItems = useMemo(() => savedPosters(savedEntries, watchedSet), [savedEntries, watchedSet]);
    const recentItems = useMemo(() => continuePosters(recentEntries), [recentEntries]);

    const shelves = useMemo(() => {
        const rows: HomeShelf[] = [];
        if (recentItems.length > 0) rows.push({ heading: HEADING.continue, items: recentItems, titles: [] });
        if (savedItems.length > 0)
            rows.push({ heading: HEADING.saved, items: savedItems, titles: savedTitles(savedEntries) });
        if (movieItems.length > 0) rows.push({ heading: HEADING.movies, items: movieItems, titles: snapshot.movie });
        if (showItems.length > 0) rows.push({ heading: HEADING.shows, items: showItems, titles: snapshot.tv });
        return rows;
    }, [recentItems, savedItems, movieItems, showItems, savedEntries, snapshot.movie, snapshot.tv]);

    const retry = useCallback(() => loader.retry(), [loader]);

    return {
        hero,
        shelves,
        continueEntries: recentEntries,
        loading: snapshot.loading,
        error: snapshot.error,
        retry,
    };
}
