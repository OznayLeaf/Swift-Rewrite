import { applyRoute, registerCloser, setHistoryBridge, useNav } from '../src/app/nav';

/** Every closer registered during a test is unregistered again afterwards. */
let cleanups: Array<() => void> = [];

function register(close: () => void): void {
    cleanups.push(registerCloser(close));
}

beforeEach(() => {
    useNav.setState({ tab: 'home', query: '', detail: null, detailClosing: false, player: null });
    setHistoryBridge(null);
});

afterEach(() => {
    cleanups.forEach((fn) => fn());
    cleanups = [];
    setHistoryBridge(null);
});

describe('nav store', () => {
    it('opens and closes Detail, animating out before unmounting', () => {
        jest.useFakeTimers();
        useNav.getState().openDetail({ kind: 'movie', id: 550 });
        expect(useNav.getState().detail).toEqual({ kind: 'movie', id: 550 });

        useNav.getState().closeDetail();
        expect(useNav.getState().detailClosing).toBe(true);
        expect(useNav.getState().detail).not.toBeNull();

        jest.advanceTimersByTime(300);
        expect(useNav.getState().detail).toBeNull();
        expect(useNav.getState().detailClosing).toBe(false);
        jest.useRealTimers();
    });

    it('consumes Back for a page-local closer before the player and detail', () => {
        const closed: string[] = [];
        let unregister: (() => void) | null = null;
        unregister = registerCloser(() => closed.push('sheet'));
        useNav.getState().openDetail({ kind: 'movie', id: 550 });
        useNav.getState().openPlayer({ kind: 'movie', id: 550 });

        expect(useNav.getState().handleBack()).toBe(true);
        expect(closed).toEqual(['sheet']);
        expect(useNav.getState().player).not.toBeNull();

        unregister();
        unregister = null;
        expect(useNav.getState().handleBack()).toBe(true);
        expect(useNav.getState().player).toBeNull();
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

    it('applies a deep-link route and animates a detail close', () => {
        jest.useFakeTimers();
        useNav.setState({ detail: { kind: 'movie', id: 550 }, tab: 'home' });
        applyRoute({ tab: 'discover', query: '', detail: null, player: null });
        expect(useNav.getState().tab).toBe('discover');
        expect(useNav.getState().detailClosing).toBe(true);
        jest.advanceTimersByTime(300);
        expect(useNav.getState().detail).toBeNull();
        jest.useRealTimers();
    });

    it('opens the player at a resume position when one is passed', () => {
        useNav.getState().openPlayer({ kind: 'tv', id: 1399, season: 1, episode: 2 }, 120_000);
        expect(useNav.getState().player).toEqual({ kind: 'tv', id: 1399, season: 1, episode: 2, startMs: 120_000 });
    });
});
