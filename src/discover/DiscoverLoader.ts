import type { Title } from '../data/models';
import { loadDiscoverPage, viewFor, type DiscoverDeps, type DiscoverRequest } from './discoverData';

/**
 * Discover's sequencing (architecture.md 14.3): every reload bumps a generation
 * and any response carrying an older one is dropped, so a slow first search can
 * never overwrite the results of the third. `more()` appends the next page and
 * de-duplicates against every title already shown; nothing is fetched while a
 * page is loading or after the last page.
 */

export interface DiscoverSnapshot {
    items: Title[];
    loading: boolean;
    error: string | null;
    /** The screen page currently shown; 0 before the first answer. */
    page: number;
    totalPages: number;
}

export const EMPTY_DISCOVER: DiscoverSnapshot = {
    items: [],
    loading: true,
    error: null,
    page: 0,
    totalPages: 1,
};

export class DiscoverLoader {
    private generation = 0;
    private request: DiscoverRequest | null = null;
    private snapshot: DiscoverSnapshot = EMPTY_DISCOVER;
    private shown = new Set<string>();
    private busy = false;

    constructor(
        private readonly deps: DiscoverDeps,
        private readonly onUpdate: (snapshot: DiscoverSnapshot) => void,
    ) {}

    getSnapshot(): DiscoverSnapshot {
        return this.snapshot;
    }

    /** A new query or filter set: page 1 replaces whatever is on screen. */
    start(request: DiscoverRequest): void {
        const generation = ++this.generation;
        this.request = request;
        this.shown.clear();
        this.busy = false;
        this.snapshot = { ...EMPTY_DISCOVER, loading: true };
        this.onUpdate(this.snapshot);
        void this.load(generation, request, 1, true);
    }

    /** The endless grid's next page; a no-op while loading or at the end. */
    more(): void {
        const request = this.request;
        if (!request || this.busy || this.snapshot.error !== null) return;
        if (this.snapshot.page >= this.snapshot.totalPages) return;
        void this.load(this.generation, request, this.snapshot.page + 1, false);
    }

    retry(): void {
        if (this.request) this.start(this.request);
    }

    dispose(): void {
        this.generation += 1;
        this.request = null;
        this.busy = false;
    }

    private async load(generation: number, request: DiscoverRequest, page: number, replace: boolean): Promise<void> {
        this.busy = true;
        const started = Date.now();
        if (!replace) this.emit({ loading: true, error: null }, generation);

        const outcome = await loadDiscoverPage(this.deps, request, page);
        if (generation !== this.generation) return;
        this.busy = false;

        // Two TMDb pages can repeat a title (and page 1 mixes three pools), so
        // a screen page is de-duplicated against itself as well.
        const fresh: Title[] = [];
        const pageKeys = new Set<string>();
        for (const title of outcome.titles) {
            const key = `${title.kind}:${title.id}`;
            if (this.shown.has(key) || pageKeys.has(key)) continue;
            pageKeys.add(key);
            fresh.push(title);
        }
        if (__DEV__) {
            console.log(
                `[discover] ${viewFor(request)} page ${page}: ${fresh.length} titles in ${Date.now() - started} ms` +
                    `${outcome.error ? ' (failed)' : ''}`,
            );
        }

        if (outcome.error !== null && fresh.length === 0) {
            // A failed page never clears what is already on screen.
            this.emit({ loading: false, error: outcome.error }, generation);
            return;
        }

        for (const title of fresh) this.shown.add(`${title.kind}:${title.id}`);
        this.emit(
            {
                items: replace ? fresh : [...this.snapshot.items, ...fresh],
                loading: false,
                error: null,
                page,
                totalPages: Math.max(page, outcome.totalPages),
            },
            generation,
        );
    }

    private emit(patch: Partial<DiscoverSnapshot>, generation: number): void {
        if (generation !== this.generation) return;
        this.snapshot = { ...this.snapshot, ...patch };
        this.onUpdate(this.snapshot);
    }
}
