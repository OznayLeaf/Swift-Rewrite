import { applyRoute, registerCloser, setHistoryBridge, useNav } from '../src/app/nav';
import { useMotionStore } from '../src/theme/useMotion';

/** Every closer registered during a test is unregistered again afterwards. */
let cleanups: Array<() => void> = [];

function register(close: () => void): void {
    cleanups.push(registerCloser(close));
}

beforeEach(() => {
    useNav.setState({ tab: 'home', query: '', searchFocusAt: 0, detail: null, player: null });
    setHistoryBridge(null);
    useMotionStore.setState({ animations: true });
});

afterEach(() => {
    cleanups.forEach((fn) => fn());
    cleanups = [];
    setHistoryBridge(null);
});

describe('nav store', () => {
    it('opens Detail and closes it in the same frame Back runs', () => {
        useNav.getState().openDetail({ kind: 'movie', id: 550 });
        expect(useNav.getState().detail).toEqual({ kind: 'movie', id: 550 });

        useNav.getState().closeDetail();
        expect(useNav.getState().detail).toBeNull();
    });

    it('consumes Back for the player before a page-local closer (7.1)', () => {
        const closed: string[] = [];
        register(() => closed.push('sheet'));
        useNav.getState().openDetail({ kind: 'movie', id: 550 });
        useNav.getState().openPlayer({ kind: 'movie', id: 550 });

        expect(useNav.getState().handleBack()).toBe(true);
        expect(closed).toEqual([]);
        expect(useNav.getState().player).toBeNull();

        expect(useNav.getState().handleBack()).toBe(true);
        expect(closed).toEqual(['sheet']);
        expect(useNav.getState().detail).not.toBeNull();
    });

    it('returns false when there is nothing left to close', () => {
        expect(useNav.getState().handleBack()).toBe(false);
    });

    it('asks the browser to go back when a history entry exists', () => {
        let backs = 0;
        setHistoryBridge({ canGoBack: () => true, back: () => (backs += 1) });
        useNav.getState().openDetail({ kind: 'movie', id: 550 });
        expect(useNav.getState().handleBack()).toBe(true);
        expect(backs).toBe(1);
        // The store itself is untouched: the popstate that follows owns it.
        expect(useNav.getState().detail).not.toBeNull();
    });

    it('applies a deep-link route and closes Detail in the same frame', () => {
        useNav.setState({ detail: { kind: 'movie', id: 550 }, tab: 'home' });
        applyRoute({ tab: 'discover', query: '', detail: null, player: null });
        expect(useNav.getState().tab).toBe('discover');
        expect(useNav.getState().detail).toBeNull();
    });

    it('opens the player at a resume position when one is passed', () => {
        useNav.getState().openPlayer({ kind: 'tv', id: 1399, season: 1, episode: 2 }, 120_000);
        expect(useNav.getState().player).toEqual({ kind: 'tv', id: 1399, season: 1, episode: 2, startMs: 120_000 });
    });

    it('closes the player before a page sheet, whatever the registration order (7.1)', () => {
        const closed: string[] = [];
        register(() => closed.push('sheet'));
        registerCloserPlayer(() => closed.push('player menu'));

        useNav.getState().openDetail({ kind: 'movie', id: 550 });
        useNav.getState().openPlayer({ kind: 'movie', id: 550 });

        expect(useNav.getState().handleBack()).toBe(true);
        expect(closed).toEqual(['player menu']);
        expect(useNav.getState().player).not.toBeNull();
    });

    it('closes the player before a page sheet once the player menu is gone', () => {
        const closed: string[] = [];
        register(() => closed.push('sheet'));
        useNav.getState().openDetail({ kind: 'movie', id: 550 });
        useNav.getState().openPlayer({ kind: 'movie', id: 550 });

        expect(useNav.getState().handleBack()).toBe(true);
        expect(closed).toEqual([]);
        expect(useNav.getState().player).toBeNull();
        expect(useNav.getState().detail).not.toBeNull();
    });

    it('swaps one open Detail for another without closing the page', () => {
        useNav.getState().openDetail({ kind: 'movie', id: 550 });
        useNav.getState().openDetail({ kind: 'movie', id: 13 });

        expect(useNav.getState().detail).toEqual({ kind: 'movie', id: 13 });
    });

    it('closes Detail in one frame whatever the animation setting', () => {
        useMotionStore.setState({ animations: false });
        useNav.getState().openDetail({ kind: 'movie', id: 550 });
        useNav.getState().closeDetail();
        expect(useNav.getState().detail).toBeNull();
    });

    it('ignores a second close once Detail is gone', () => {
        useNav.getState().openDetail({ kind: 'movie', id: 550 });
        useNav.getState().closeDetail();
        useNav.getState().closeDetail();
        expect(useNav.getState().detail).toBeNull();
    });

    it('bumps the search-focus request so Discover can focus its field', () => {
        const before = useNav.getState().searchFocusAt;
        useNav.getState().requestSearchFocus();
        expect(useNav.getState().searchFocusAt).toBe(before + 1);
    });
});

function registerCloserPlayer(close: () => void): void {
    cleanups.push(registerCloser(close, 'player'));
}
