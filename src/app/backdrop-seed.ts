import { mature } from '../data/mature';
import type { Title } from '../data/models';
import { configFrom } from '../data/recommend';
import { tmdb } from '../data/tmdb/client';
import { blurUri } from '../data/tmdb/images';
import { regionsFor, todayIso, trending } from '../data/tmdb/requests';
import { cachedHero } from '../home/homeData';
import { kv } from '../storage/kv';
import { useSettings } from '../storage/settings';
import { hasTitle } from '../storage/watchedStore';
import { useBackdrop } from './backdrop';
import { useNav } from './nav';

let started = false;

/**
 * A refreshed page that is not Home starts with nothing to paint behind it: Home
 * publishes the banner's artwork (6.5), and it never ran, so the window stayed
 * pure black until Home or Detail published one. On boot, when nothing is
 * published and Home is not the page showing, seed Home's own banner from the
 * cache, so a refresh on Settings or Discover paints the same blurred poster
 * Home last showed. With no cached banner yet, the weekly trending films seed
 * one instead. Home and Detail still publish their own over it.
 */
export async function startBackdropSeed(): Promise<void> {
    if (started) return;
    started = true;
    if (useBackdrop.getState().uri !== null) return;
    if (useNav.getState().tab === 'home') return;

    const publish = (titles: readonly Title[]): void => {
        if (useBackdrop.getState().uri !== null) return;
        const title = titles.find((entry) => entry.backdropPath !== null);
        if (title) useBackdrop.getState().setUri(blurUri(title.backdropPath));
    };

    // The web's store opens asynchronously (IndexedDB), so wait for it before
    // reading the banner Home already fetched.
    await kv.ready;
    if (useBackdrop.getState().uri !== null) return;

    const settings = useSettings.getState().settings;
    const recommendation = settings.recommendation;
    const today = todayIso();
    const request = {
        cfg: configFrom(recommendation),
        ctx: { today, year: new Date().getFullYear(), watched: { hasTitle } },
        today,
        regions: regionsFor(recommendation.market),
        blockMature: settings.blockMature,
    };
    const hero = cachedHero({ client: tmdb, mature }, request);
    if (hero) {
        publish(hero);
        return;
    }

    // Nothing cached yet: one request. A failure only leaves the window black,
    // which is what it did before.
    const page = await tmdb.list(trending('movie'), 1).catch(() => null);
    if (page) publish(page.titles);
}
