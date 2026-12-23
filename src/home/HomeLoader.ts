import type { Title } from '../data/models';
import { shelfTitles } from './feeds';
import { cachedHero, cachedPools, loadHero, loadShelf, type HomeDeps, type HomeRequest } from './homeData';

/**
 * Home's orchestration (architecture.md 13.2), outside React so the race rules
 * can be tested without a renderer.
 *
 * - Each shelf is an independent task: it paints the moment its own answer
 *   lands, and a slow or failed shelf never holds the others.
 * - `start()` captures a generation. Every continuation checks it, so a response
 *   for a request the page no longer wants is dropped instead of overwriting a
 *   newer one.
 * - A cached body paints before the network is touched, then the network answer
 *   replaces it. What is on screen is never cleared while refreshing.
 * - `dispose()` retires the generation and stops accepting anything.
 */

export type ShelfKey = 'hero' | 'movie' | 'tv';

export interface HomeSnapshot {
    hero: Title[];
    movie: Title[];
    tv: Title[];
    /** The inline error card: only when both suggestion shelves have nothing. */
    error: string | null;
    loading: boolean;
}

export const EMPTY_HOME: HomeSnapshot = { hero: [], movie: [], tv: [], error: null, loading: true };

/** 1 = the cached body, 2 = the network answer. A newer stage may not be replaced. */
type Stage = 0 | 1 | 2;

export class HomeLoader {
    private generation = 0;
    private pending = 0;
    private stage: Record<ShelfKey, Stage> = { hero: 0, movie: 0, tv: 0 };
    private shelfError: { movie: string | null; tv: string | null } = { movie: null, tv: null };
    private snapshot: HomeSnapshot = EMPTY_HOME;
    private request: HomeRequest | null = null;

    constructor(
        private readonly deps: HomeDeps,
        private readonly onUpdate: (snapshot: HomeSnapshot) => void,
    ) {}

    getSnapshot(): HomeSnapshot {
        return this.snapshot;
    }

    /** Reload with the same request (the Retry pill). */
    retry(): void {
        if (this.request) this.start(this.request);
    }

    start(request: HomeRequest): void {
        const generation = ++this.generation;
        this.request = request;
        this.pending = 3;
        this.stage = { hero: 0, movie: 0, tv: 0 };
        this.shelfError = { movie: null, tv: null };

        // Keep the lists that are on screen; only the banner and the error reset.
        this.emit({ loading: true, error: null }, generation);

        // The cache pass is async only because the mature filter may have to
        // answer first; the network starts now, in parallel, not behind it.
        void this.paintCached(generation, request);
        void this.runHero(generation, request);
        void this.runShelf('movie', generation, request);
        void this.runShelf('tv', generation, request);
    }

    dispose(): void {
        this.generation += 1;
        this.request = null;
    }

    private async paintCached(generation: number, request: HomeRequest): Promise<void> {
        const hero = cachedHero(this.deps, request);
        if (hero && hero.length > 0) this.publish('hero', hero, 1, generation);

        await Promise.all([
            this.paintCachedShelf('movie', request, generation),
            this.paintCachedShelf('tv', request, generation),
        ]);
    }

    private async paintCachedShelf(kind: 'movie' | 'tv', request: HomeRequest, generation: number): Promise<void> {
        const cached = cachedPools(this.deps, kind, request);
        if (!cached) return;

        let { pools, hot } = cached;
        if (request.blockMature) {
            try {
                const judged = await this.deps.mature.filterPools(this.deps.client, [...pools, hot]);
                pools = judged.slice(0, pools.length);
                hot = judged[pools.length] ?? [];
            } catch {
                // Fail soft: keep every cached title rather than paint nothing.
            }
        }

        if (generation !== this.generation) return;
        const titles = shelfTitles(pools, hot, request.cfg, request.ctx);
        if (titles.length > 0) this.publish(kind, titles, 1, generation);
    }

    private async runHero(generation: number, request: HomeRequest): Promise<void> {
        const started = Date.now();
        const outcome = await loadHero(this.deps, request);
        if (generation !== this.generation) return;
        if (outcome.slides.length > 0) this.publish('hero', outcome.slides, 2, generation);
        if (__DEV__) {
            console.log(`[home] hero ${outcome.slides.length} slides in ${Date.now() - started} ms`);
        }
        this.settle(generation);
    }

    private async runShelf(kind: 'movie' | 'tv', generation: number, request: HomeRequest): Promise<void> {
        const started = Date.now();
        // Paint first (2026-12-23): the provisional ranking paints as soon as
        // the pools land; the filtered ranking replaces it when the mature
        // filter answers (~2 s cold, near-instant from cache when warm).
        const outcome = await loadShelf(this.deps, kind, request, true);
        if (generation !== this.generation) return;

        if (outcome.titles.length > 0) {
            this.shelfError[kind] = null;
            this.publish(kind, outcome.titles, 2, generation);
        } else {
            this.shelfError[kind] = outcome.error;
        }
        if (__DEV__) {
            console.log(
                `[home] ${kind} shelf ${outcome.titles.length} titles in ${Date.now() - started} ms${outcome.error ? ' (failed)' : ''}`,
            );
        }
        if (outcome.filtered) {
            void outcome.filtered
                .then((titles) => {
                    if (titles.length > 0) this.publish(kind, titles, 2, generation);
                })
                .catch(() => undefined);
        }

        this.settle(generation);
    }

    /** Only a newer stage may replace a shelf; empty lists never clear a painted one. */
    private publish(key: ShelfKey, titles: Title[], stage: Stage, generation: number): void {
        if (generation !== this.generation) return;
        if (stage < this.stage[key]) return;
        if (titles.length === 0) return;
        this.stage[key] = stage;
        const patch: Partial<HomeSnapshot> = {};
        patch[key] = titles;
        this.emit(patch, generation);
    }

    private settle(generation: number): void {
        if (generation !== this.generation) return;
        this.pending -= 1;
        if (this.pending > 0) return;
        // The hero and both shelves have settled: now an empty page can say why.
        const error =
            this.snapshot.movie.length === 0 && this.snapshot.tv.length === 0
                ? (this.shelfError.movie ?? this.shelfError.tv)
                : null;
        this.emit({ loading: false, error }, generation);
    }

    private emit(patch: Partial<HomeSnapshot>, generation: number): void {
        if (generation !== this.generation) return;
        this.snapshot = { ...this.snapshot, ...patch };
        this.onUpdate(this.snapshot);
    }
}
