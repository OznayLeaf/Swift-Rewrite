import { applyRoute, setHistoryBridge, useNav } from './nav';
import { detectBase, isTabOnly, parseRoute, pathForRoute, titleFor } from './route';

/**
 * The nav store is the source of truth; this mirrors it into the History API
 * (7.6). Tabs replace the current entry, Detail and the Player push a new one;
 * `popstate` maps the URL back into the store and runs the same closing
 * animations. No router library.
 *
 * Depth lives in each entry's state (`swiftIndex`) rather than in a counter: a
 * counter drifted as soon as the user pressed Forward or stepped back onto an
 * entry the app did not push, which then made in-app Back replace the URL
 * instead of popping it.
 */
interface SwiftHistoryState {
    swiftIndex: number;
}

let started = false;
let applying = false;
/** Depth of the entry showing right now; 0 is the one the app loaded on. */
let index = 0;

function depthOf(state: unknown): number | null {
    if (state === null || typeof state !== 'object') return null;
    const value = (state as { swiftIndex?: unknown }).swiftIndex;
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function currentUrl(): string {
    return `${window.location.pathname}${window.location.search}`;
}

function writeState(mode: 'push' | 'replace', path: string): void {
    const state: SwiftHistoryState = { swiftIndex: index };
    if (mode === 'push') window.history.pushState(state, '', path);
    else window.history.replaceState(state, '', path);
}

export function startNavSync(): () => void {
    if (started || typeof window === 'undefined') return () => undefined;
    started = true;

    // A deep link becomes state before the first paint; the URL is normalised so
    // `/discover/` and `/` look the same to the code above.
    const base = detectBase(window.location.pathname);
    const initial = parseRoute(window.location.pathname, window.location.search);
    index = depthOf(window.history.state) ?? 0;
    applyRoute(initial);
    writeState('replace', pathForRoute(initial, base));
    document.title = titleFor(initial);

    setHistoryBridge({
        canGoBack: () => index > 0,
        back: () => window.history.back(),
    });

    const onPopState = (event: PopStateEvent) => {
        applying = true;
        const route = parseRoute(window.location.pathname, window.location.search);
        applyRoute(route);
        index = depthOf(event.state) ?? 0;
        document.title = titleFor(route);
        applying = false;
    };

    window.addEventListener('popstate', onPopState);

    const unsubscribe = useNav.subscribe((state) => {
        if (applying) return;
        const route = { tab: state.tab, query: state.query, detail: state.detail, player: state.player };
        const path = pathForRoute(route, base);
        if (path === currentUrl()) return;
        if (isTabOnly(route)) {
            writeState('replace', path);
        } else {
            index += 1;
            writeState('push', path);
        }
        document.title = titleFor(route);
    });

    return () => {
        unsubscribe();
        window.removeEventListener('popstate', onPopState);
        setHistoryBridge(null);
        started = false;
    };
}
