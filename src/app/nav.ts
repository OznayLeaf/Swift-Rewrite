import { create } from 'zustand';

import { motion } from '../theme/tokens';
import { useMotionStore } from '../theme/useMotion';

/**
 * Navigation store (architecture.md 7.1). The single source of truth for the
 * shell: which tab is visible, whether a Detail page or the Player is open, and
 * the order in which Back closes things.
 */
export type Tab = 'home' | 'discover' | 'settings';
export type MediaKind = 'movie' | 'tv';

/**
 * What a card already knows, so Detail can paint its title and artwork on the
 * first frame instead of showing an empty header until TMDb answers (15.3).
 * A deep link has no preview and simply fills in when the request lands.
 */
export interface DetailPreview {
    title: string;
    meta: string;
    backdropUri: string | null;
    blurUri: string | null;
    posterUri: string | null;
}

export interface DetailTarget {
    kind: MediaKind;
    id: number;
    startTab?: 'about' | 'episodes';
    /** Opened from Continue Watching: closing returns to this title's Detail. */
    from?: 'continue';
    preview?: DetailPreview;
}

export interface PlayerTarget {
    kind: MediaKind;
    id: number;
    season?: number;
    episode?: number;
    startMs?: number;
    /** 17.1: the top bar's title and the Media Session metadata. */
    title?: string;
    posterPath?: string | null;
    episodeName?: string;
    /**
     * The whole rest of the season, in order (15.3 item 4). A single next
     * episode would leave the player without a Next button after one hand-off.
     */
    next?: PlayerTarget[];
}

export interface NavState {
    tab: Tab;
    /** Discover's search text, mirrored into `?q=` on the web (7.6). */
    query: string;
    /** Bumped by `/`; Discover focuses its field when this changes (25.5). */
    searchFocusAt: number;
    detail: DetailTarget | null;
    /** True between Back and unmount, so the page animates out (7.1). */
    detailClosing: boolean;
    /** The hidden Engine Lab (16.6); it has no URL and sits above Detail. */
    lab: boolean;
    player: PlayerTarget | null;
    setTab(tab: Tab): void;
    setQuery(query: string): void;
    requestSearchFocus(): void;
    openDetail(target: DetailTarget): void;
    closeDetail(): void;
    openLab(): void;
    closeLab(): void;
    openPlayer(target: PlayerTarget, startMs?: number): void;
    closePlayer(): void;
    /** Returns true when the event was consumed (7.1). */
    handleBack(): boolean;
}

/**
 * Page-local closers (filter sheet, settings picker) and player-local ones (the
 * player's menus) register themselves here so Back closes the topmost one first.
 * 7.1's order is player menu → player → page sheet → detail, which is why the
 * scope is part of the entry: a sheet left open on a tab page must not close
 * before the player that covers it.
 */
export type CloserScope = 'page' | 'player';

interface Closer {
    id: number;
    scope: CloserScope;
    close: () => void;
}

const closers: Closer[] = [];
let nextCloserId = 1;

export function registerCloser(close: () => void, scope: CloserScope = 'page'): () => void {
    const entry: Closer = { id: nextCloserId++, scope, close };
    closers.push(entry);
    return () => {
        const index = closers.findIndex((candidate) => candidate.id === entry.id);
        if (index >= 0) closers.splice(index, 1);
    };
}

/** Newest registered closer in a scope; Back closes that one. */
function topCloser(scope: CloserScope): Closer | undefined {
    for (let index = closers.length - 1; index >= 0; index -= 1) {
        const entry = closers[index];
        if (entry && entry.scope === scope) return entry;
    }
    return undefined;
}

/**
 * The web mirrors the store into the History API (7.6). The store calls this
 * bridge on Back instead of popping the URL itself, so the two platforms share
 * one Back order and the browser keeps its own entries.
 */
export interface HistoryBridge {
    canGoBack(): boolean;
    back(): void;
}

let bridge: HistoryBridge | null = null;

export function setHistoryBridge(next: HistoryBridge | null): void {
    bridge = next;
}

function closeDelay(): number {
    return motion(useMotionStore.getState().animations).slow;
}

/** The Detail close animation, owned by the store so it can be cancelled. */
let detailTimer: ReturnType<typeof setTimeout> | null = null;

function cancelDetailTimer(): void {
    if (detailTimer === null) return;
    clearTimeout(detailTimer);
    detailTimer = null;
}

function finishDetailClose(closing: DetailTarget): void {
    const state = useNav.getState();
    // Only unmount the page this timer started on: a Detail opened while the
    // old one was animating out is a different object and must survive.
    if (state.detail !== closing || !state.detailClosing) return;
    useNav.setState({ detail: null, detailClosing: false });
}

export const useNav = create<NavState>((set, get) => ({
    tab: 'home',
    query: '',
    searchFocusAt: 0,
    detail: null,
    detailClosing: false,
    lab: false,
    player: null,

    setTab: (tab) => set({ tab }),
    setQuery: (query) => set({ query }),
    requestSearchFocus: () => set((state) => ({ searchFocusAt: state.searchFocusAt + 1 })),

    openDetail: (detail) => {
        cancelDetailTimer();
        set({
            detail,
            detailClosing: false,
            // A Detail page always lands on a tab underneath it, so closing has
            // somewhere to go (7.6).
            player: null,
        });
    },

    closeDetail: () => {
        const { detail, detailClosing } = get();
        if (!detail || detailClosing) return;
        set({ detailClosing: true });
        cancelDetailTimer();
        detailTimer = setTimeout(() => {
            detailTimer = null;
            finishDetailClose(detail);
        }, closeDelay());
    },

    openLab: () => set({ lab: true }),
    closeLab: () => set({ lab: false }),

    openPlayer: (player, startMs) =>
        set({
            player: typeof startMs === 'number' ? { ...player, startMs } : player,
        }),

    closePlayer: () => set({ player: null }),

    handleBack: () => {
        // The Lab is the topmost layer above Detail; it closes before either.
        if (get().lab) {
            set({ lab: false });
            return true;
        }

        const playerCloser = topCloser('player');
        if (playerCloser) {
            playerCloser.close();
            return true;
        }

        const state = get();
        // On the web an in-app Back pops the history entry we pushed, so Back
        // and the browser button stay in step; off the web there is no entry.
        if (state.player) {
            if (bridge?.canGoBack()) bridge.back();
            else state.closePlayer();
            return true;
        }

        const pageCloser = topCloser('page');
        if (pageCloser) {
            pageCloser.close();
            return true;
        }

        if (state.detail) {
            if (bridge?.canGoBack()) bridge.back();
            else state.closeDetail();
            return true;
        }
        return false;
    },
}));

export interface NavRoute {
    tab: Tab;
    query: string;
    detail: DetailTarget | null;
    player: PlayerTarget | null;
}

/** Apply a route that came from the outside (a deep link or a popstate, 7.6). */
export function applyRoute(route: NavRoute): void {
    const current = useNav.getState();
    const closing = Boolean(current.detail) && !route.detail;

    if (closing) {
        const closingDetail = current.detail;
        useNav.setState({ tab: route.tab, query: route.query, player: route.player, detailClosing: true });
        if (!closingDetail) return;
        cancelDetailTimer();
        detailTimer = setTimeout(() => {
            detailTimer = null;
            finishDetailClose(closingDetail);
        }, closeDelay());
        return;
    }

    cancelDetailTimer();
    useNav.setState({
        tab: route.tab,
        query: route.query,
        detail: route.detail,
        detailClosing: false,
        player: route.player,
    });
}
