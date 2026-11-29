import { applyRoute, setHistoryBridge, useNav } from './nav';
import { isTabOnly, parseRoute, pathForRoute, titleFor } from './route';

/**
 * The nav store is the source of truth; this mirrors it into the History API
 * (7.6). Tabs replace the current entry, Detail and the Player push a new one;
 * `popstate` maps the URL back into the store and runs the same closing
 * animations. No router library.
 */
let started = false;
/** Entries this app pushed, so in-app Back only calls `history.back()` when it can. */
let depth = 0;
let applying = false;

function currentUrl(): string {
    return `${window.location.pathname}${window.location.search}`;
}

export function startNavSync(): () => void {
    if (started || typeof window === 'undefined') return () => undefined;
    started = true;

    // A deep link becomes state before the first paint; the URL is normalised so
    // `/discover/` and `/` look the same to the code above.
    const initial = parseRoute(window.location.pathname, window.location.search);
    applyRoute(initial);
    window.history.replaceState({ swift: true }, '', pathForRoute(initial));
    document.title = titleFor(initial);

    setHistoryBridge({
        canGoBack: () => depth > 0,
        back: () => window.history.back(),
    });

    const onPopState = () => {
        applying = true;
        const route = parseRoute(window.location.pathname, window.location.search);
        applyRoute(route);
        depth = Math.max(0, depth - 1);
        document.title = titleFor(route);
        applying = false;
    };

    window.addEventListener('popstate', onPopState);

    const unsubscribe = useNav.subscribe((state) => {
        if (applying) return;
        const route = { tab: state.tab, query: state.query, detail: state.detail, player: state.player };
        const path = pathForRoute(route);
        if (path === currentUrl()) return;
        const replace = isTabOnly(route);
        if (replace) window.history.replaceState({ swift: true }, '', path);
        else {
            window.history.pushState({ swift: true }, '', path);
            depth += 1;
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
