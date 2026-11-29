import { create } from 'zustand';

import { useMotionStore } from '../theme/useMotion';

/**
 * Navigation store (architecture.md 7.1). The single source of truth for the
 * shell: which tab is visible, whether a Detail page or the Player is open, and
 * the order in which Back closes things.
 */
export type Tab = 'home' | 'discover' | 'settings';
export type MediaKind = 'movie' | 'tv';

export interface DetailTarget {
    kind: MediaKind;
    id: number;
    startTab?: 'about' | 'episodes';
    /** Opened from Continue Watching: closing returns to this title's Detail. */
    from?: 'continue';
}

export interface PlayerTarget {
    kind: MediaKind;
    id: number;
    season?: number;
    episode?: number;
    startMs?: number;
}

export interface NavState {
    tab: Tab;
    /** Discover's search text, mirrored into `?q=` on the web (7.6). */
    query: string;
    detail: DetailTarget | null;
    /** True between Back and unmount, so the page animates out (7.1). */
    detailClosing: boolean;
    player: PlayerTarget | null;
    setTab(tab: Tab): void;
    setQuery(query: string): void;
    openDetail(target: DetailTarget): void;
    closeDetail(): void;
    openPlayer(target: PlayerTarget, startMs?: number): void;
    closePlayer(): void;
    /** Returns true when the event was consumed (7.1). */
    handleBack(): boolean;
}

/**
 * Page-local closers (filter sheet, settings picker, player menu) register
 * themselves here so Back closes the topmost one first. The stack is module
 * state on purpose: it is not rendered, and only the newest entry matters.
 */
type Closer = { id: number; close: () => void };
const closers: Closer[] = [];
let nextCloserId = 1;

export function registerCloser(close: () => void): () => void {
    const entry: Closer = { id: nextCloserId++, close };
    closers.push(entry);
    return () => {
        const index = closers.findIndex((candidate) => candidate.id === entry.id);
        if (index >= 0) closers.splice(index, 1);
    };
}

/** Number of registered closers; the top one is what Back would close. */
export function closerCount(): number {
    return closers.length;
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

function closingDelayMs(): number {
    return useMotionStore.getState().animations ? 260 : 0;
}

export const useNav = create<NavState>((set, get) => ({
    tab: 'home',
    query: '',
    detail: null,
    detailClosing: false,
    player: null,

    setTab: (tab) => set({ tab }),
    setQuery: (query) => set({ query }),

    openDetail: (detail) =>
        set({
            detail,
            detailClosing: false,
            // A Detail page always lands on a tab underneath it, so closing has
            // somewhere to go (7.6).
            player: null,
        }),

    closeDetail: () => {
        if (!get().detail) return;
        set({ detailClosing: true });
        setTimeout(() => set({ detail: null, detailClosing: false }), closingDelayMs());
    },

    openPlayer: (player, startMs) =>
        set({
            player: typeof startMs === 'number' ? { ...player, startMs } : player,
        }),

    closePlayer: () => set({ player: null }),

    handleBack: () => {
        const top = closers[closers.length - 1];
        if (top) {
            top.close();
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
    const closingDetail = Boolean(current.detail) && !route.detail;

    if (closingDetail) {
        useNav.setState({ tab: route.tab, query: route.query, player: route.player, detailClosing: true });
        setTimeout(() => {
            if (useNav.getState().detailClosing) useNav.setState({ detail: null, detailClosing: false });
        }, closingDelayMs());
        return;
    }

    useNav.setState({
        tab: route.tab,
        query: route.query,
        detail: route.detail,
        detailClosing: false,
        player: route.player,
    });
}
