import type { Detail, Episode, MediaKind } from '../data/models';
import type { TmdbClient } from '../data/tmdb/client';
import { userMessage } from '../data/tmdb/errors';
import { defaultSeason } from './detailData';
import type { PrefetchTarget } from './prefetch';

/**
 * One Detail page's data (architecture.md 15.3), outside React so the races can
 * be tested without a renderer.
 *
 * - `start()` captures a generation. Every continuation checks it, so a detail
 *   or a season that lands after the page moved on is dropped instead of
 *   overwriting the newer title.
 * - The detail response and the selected season are separate stages: a tap on
 *   another season never waits for the first one's episodes.
 * - A season response is only applied while that season is still the one on
 *   screen. Episode numbers repeat across seasons, so a late answer would put
 *   one season's rows under another season's chip and Watch would play the wrong
 *   episode.
 * - Failures stay inline (`error`, `episodesError`); a Detail that cannot load
 *   still shows the title and artwork its card carried in.
 */

export interface DetailSnapshot {
    detail: Detail | null;
    loading: boolean;
    /** The detail request's sentence, shown under the tabs (15.2). */
    error: string | null;
    /** The season on screen; null for a film and before the detail lands. */
    season: number | null;
    episodes: readonly Episode[];
    episodesLoading: boolean;
    episodesError: string | null;
}

export const EMPTY_DETAIL: DetailSnapshot = {
    detail: null,
    loading: true,
    error: null,
    season: null,
    episodes: [],
    episodesLoading: false,
    episodesError: null,
};

export interface DetailDeps {
    client: Pick<TmdbClient, 'detail' | 'season'>;
    prefetch(target: PrefetchTarget): void;
}

export class DetailLoader {
    private generation = 0;
    private kind: MediaKind = 'movie';
    private id = 0;
    private snapshot: DetailSnapshot = EMPTY_DETAIL;

    constructor(
        private readonly deps: DetailDeps,
        private readonly onUpdate: (snapshot: DetailSnapshot) => void,
    ) {}

    getSnapshot(): DetailSnapshot {
        return this.snapshot;
    }

    start(kind: MediaKind, id: number): void {
        const generation = ++this.generation;
        this.kind = kind;
        this.id = id;
        this.snapshot = { ...EMPTY_DETAIL, episodesLoading: kind === 'tv' };

        // 15.3 item 2: warm the streams while the detail request runs. A show's
        // season is not known yet, so the first episode of season 1 stands in;
        // the season load prefetches the real first episode below.
        this.deps.prefetch(kind === 'movie' ? { kind, id } : { kind, id, season: 1, episode: 1 });
        this.onUpdate(this.snapshot);
        void this.loadDetail(generation, kind, id);
    }

    /** A season chip. Ignored for a film, for the season already shown, and before the detail lands. */
    selectSeason(season: number): void {
        if (this.kind !== 'tv' || this.snapshot.detail === null) return;
        if (this.snapshot.season === season) return;
        this.emit({ season, episodes: [], episodesLoading: true, episodesError: null });
        void this.loadSeason(this.generation, this.id, season);
    }

    dispose(): void {
        this.generation += 1;
    }

    private async loadDetail(generation: number, kind: MediaKind, id: number): Promise<void> {
        const started = Date.now();
        try {
            const detail = await this.deps.client.detail(kind, id);
            if (generation !== this.generation) return;
            if (__DEV__) {
                console.log(`[detail] ${kind}:${id} in ${Date.now() - started} ms`);
            }
            const season = kind === 'tv' ? defaultSeason(detail.seasons) : null;
            this.emit({
                detail,
                loading: false,
                error: null,
                season,
                episodes: [],
                episodesLoading: season !== null,
                episodesError: null,
            });
            // A show with no seasons at all has nothing to load; Play toasts.
            if (season !== null) void this.loadSeason(generation, id, season);
        } catch (error) {
            if (generation !== this.generation) return;
            this.emit({ loading: false, error: userMessage(error), episodesLoading: false });
        }
    }

    private async loadSeason(generation: number, tvId: number, season: number): Promise<void> {
        const started = Date.now();
        try {
            const episodes = await this.deps.client.season(tvId, season);
            if (generation !== this.generation) return;
            if (this.snapshot.season !== season) return;
            const first = episodes[0];
            if (first) this.deps.prefetch({ kind: 'tv', id: tvId, season, episode: first.number });
            if (__DEV__) {
                console.log(`[detail] season ${season} ${episodes.length} episodes in ${Date.now() - started} ms`);
            }
            this.emit({ episodes, episodesLoading: false, episodesError: null });
        } catch (error) {
            if (generation !== this.generation) return;
            if (this.snapshot.season !== season) return;
            this.emit({ episodes: [], episodesLoading: false, episodesError: userMessage(error) });
        }
    }

    private emit(patch: Partial<DetailSnapshot>): void {
        this.snapshot = { ...this.snapshot, ...patch };
        this.onUpdate(this.snapshot);
    }
}
