import { useEffect, useState } from 'react';

import { Animated, BackHandler, Easing, Platform, StyleSheet, View } from 'react-native';

import { EngineLab } from '../engine/lab';
import { DetailPage } from '../pages/DetailPage';
import { DiscoverPage } from '../pages/DiscoverPage';
import { HomePage } from '../pages/HomePage';
import { PlayerPage } from '../pages/player/PlayerPage';
import { SettingsPage } from '../pages/SettingsPage';
import { useLayout } from '../theme/layout';
import { NATIVE_DRIVER, palette } from '../theme/tokens';
import { useMotion } from '../theme/useMotion';
import { Backdrop } from '../ui/Backdrop';
import { SideNav } from '../ui/SideNav';
import { TabBar } from '../ui/TabBar';
import { Toast } from '../ui/Toast';
import { UpdateBanner } from '../updates/UpdateBanner';
import { useUpdateStatus } from '../updates/useUpdateStatus';
import { useBackdrop } from './backdrop';
import { startBackdropSeed } from './backdrop-seed';
import { ErrorBoundary } from './ErrorBoundary';
import { useNav, type Tab } from './nav';
import { startNavSync } from './nav-sync';

/**
 * The shell (architecture.md 7.2). Painting order, bottom to top: Backdrop →
 * active tab page → navigation → Detail → Toast → Player. The navigation is
 * *rendered* before the page even though it paints above it, so Tab reaches it
 * first (25.5: logical order is navigation, then the page).
 *
 * Tabs mount lazily and stay mounted, so Home keeps its scroll position and
 * Discover keeps its query; the hidden ones are `display: none` and get
 * `isFocused={false}` so their timers pause. A tab page also pauses while Detail
 * or the Player covers it: the hero must not keep rotating (and publishing
 * backdrops) behind an overlay.
 *
 * Detail is an opaque page covering the whole window, where the navigation
 * would be (25.2), and the Player covers everything. The layout never changes
 * for Detail, so leaving it unmounts the page and mounts the navigation in its
 * final place in the same frame — nothing appears late, and nothing re-adjusts
 * afterwards.
 */
export function Shell() {
    const layout = useLayout();
    const tab = useNav((state) => state.tab);
    const detail = useNav((state) => state.detail);
    const player = useNav((state) => state.player);
    const lab = useNav((state) => state.lab);
    const closeLab = useNav((state) => state.closeLab);
    // 6.5: Home publishes the visible slide's blur; Discover and Settings keep
    // whatever was last shown, and the player hides the layer entirely.
    const backdropUri = useBackdrop((state) => state.uri);

    const [visited, setVisited] = useState<Record<Tab, boolean>>({ home: true, discover: false, settings: false });

    // Lazy mount, kept mounted (7.2). Adjusting state during render is the
    // documented pattern for "remember what has been shown" and avoids a
    // setState-in-effect render pass.
    if (!visited[tab]) setVisited({ ...visited, [tab]: true });

    const overlay = detail !== null || player !== null || lab;

    /** A tab click from the sidebar closes the Detail page it was covering (25.2). */
    const selectTab = (next: Tab) => {
        const nav = useNav.getState();
        if (nav.detail) nav.closeDetail();
        nav.setTab(next);
    };

    // Web: URLs and the browser's Back button (7.6). Native: BackHandler (7.1).
    useEffect(() => startNavSync(), []);

    // Phase 10 (20.3/20.5): launch + foreground update checks, once.
    useUpdateStatus();

    // A refreshed Discover or Settings page never ran Home's hero, so the
    // window would open pure black (6.5). This seeds Home's banner once.
    useEffect(() => {
        void startBackdropSeed();
    }, []);

    useEffect(() => {
        if (Platform.OS === 'web') return;
        const subscription = BackHandler.addEventListener('hardwareBackPress', () => useNav.getState().handleBack());
        return () => subscription.remove();
    }, []);

    // 25.5: Esc closes the topmost thing in the same order as Back; `/` opens
    // Discover with the caret in its field. Both are web-only (Android has no
    // keyboard in scope).
    useEffect(() => {
        if (Platform.OS !== 'web' || typeof window === 'undefined') return;
        const onKeyDown = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            const typing =
                target !== null &&
                (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable === true);
            if (event.key === 'Escape') {
                // The player owns Esc while it is open: it closes its window,
                // then fullscreen, then itself (26.4), all in its own order.
                if (useNav.getState().player) return;
                if (useNav.getState().handleBack()) event.preventDefault();
                return;
            }
            if (event.key === '/' && !typing) {
                const state = useNav.getState();
                if (state.player) return;
                event.preventDefault();
                if (state.detail) state.closeDetail();
                state.setTab('discover');
                state.requestSearchFocus();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, []);

    return (
        <View style={styles.root} testID="shell">
            <Backdrop uri={backdropUri} visible={!player} />

            {/*
             * No navigation is mounted while Detail covers the window (7.2):
             * nothing behind the page can take focus. `layout` itself is
             * unchanged, so the content area keeps its exact box: leaving Detail
             * mounts the navigation at its final place in the same frame the
             * page is unmounted. The old page also dropped `navWidth`, so the
             * content was full-bleed for the whole close and then snapped back
             * when the sidebar returned.
             */}
            {!layout.isCompact && !detail ? <SideNav current={tab} onSelect={selectTab} layout={layout} /> : null}
            {layout.isCompact && !detail && !player && !lab ? (
                <TabBar current={tab} onSelect={selectTab} layout={layout} />
            ) : null}

            {/*
             * `marginLeft`, not `paddingLeft`: an absolutely positioned child (the
             * tab layers) is positioned against the padding box, so padding left
             * the pages under the sidebar and the sidebar swallowed their clicks.
             * The offset never changes for Detail, so nothing reflows when it
             * opens or closes.
             */}
            <View style={[styles.content, { marginLeft: layout.navWidth }]} testID="content">
                {visited.home ? (
                    <TabLayer active={tab === 'home'} tab="home">
                        <HomePage layout={layout} isFocused={tab === 'home' && !overlay} />
                    </TabLayer>
                ) : null}
                {visited.discover ? (
                    <TabLayer active={tab === 'discover'} tab="discover">
                        <DiscoverPage layout={layout} isFocused={tab === 'discover' && !overlay} />
                    </TabLayer>
                ) : null}
                {visited.settings ? (
                    <TabLayer active={tab === 'settings'} tab="settings">
                        <SettingsPage layout={layout} isFocused={tab === 'settings' && !overlay} />
                    </TabLayer>
                ) : null}

                {lab ? (
                    // The hidden Engine Lab (16.6) sits above Detail; it has no
                    // URL, and Back closes it before anything underneath.
                    <View style={styles.labLayer}>
                        <ErrorBoundary label="lab">
                            <EngineLab layout={layout} onClose={closeLab} />
                        </ErrorBoundary>
                    </View>
                ) : null}
            </View>

            {detail ? (
                // A window-level page, above where the navigation goes (7.2):
                // the page underneath keeps its normal layout throughout, so
                // closing this reveals an already-correct shell in one frame. The player
                // keeps Detail mounted but not rendered (7.1), so its season,
                // scroll and loaded stills survive the round trip.
                <View
                    style={[styles.detailLayer, player ? styles.hidden : null]}
                    pointerEvents={player ? 'none' : 'auto'}
                    testID="detail-layer"
                >
                    <ErrorBoundary label="detail">
                        <DetailPage key={`${detail.kind}:${detail.id}`} target={detail} />
                    </ErrorBoundary>
                </View>
            ) : null}

            <Toast insetLeft={layout.navWidth} />
            <UpdateBanner insetLeft={layout.navWidth} compact={layout.isCompact} />
            {player ? (
                // A window-level page above everything (7.2), not a flex child:
                // the page inside would otherwise share the height with Home.
                <View style={styles.playerLayer} testID="player-layer">
                    <ErrorBoundary label="player">
                        <PlayerPage />
                    </ErrorBoundary>
                </View>
            ) : null}
        </View>
    );
}

function TabLayer({ active, tab, children }: { active: boolean; tab: Tab; children: React.ReactNode }) {
    const motion = useMotion();
    // 1 while the layer is showing. A layer enters at 1, so a first mount (Home
    // at launch) paints with no animation at all.
    const [progress] = useState(() => new Animated.Value(active ? 1 : 0));

    // 7.2: a tab switch lands the new page in place; the window fades and
    // lifts it in over `motion.slow`, so switching tabs reads as moving between
    // panes instead of a cut (6.1: it collapses to one frame).
    useEffect(() => {
        if (!active) return;
        if (motion.slow === 0) {
            progress.setValue(1);
            return;
        }
        progress.setValue(0);
        const animation = Animated.timing(progress, {
            toValue: 1,
            duration: motion.slow,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: NATIVE_DRIVER,
        });
        animation.start();
        return () => animation.stop();
    }, [active, motion.slow, progress]);

    return (
        <Animated.View
            style={[
                StyleSheet.absoluteFill,
                styles.page,
                !active && styles.hidden,
                {
                    opacity: progress,
                    transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }],
                },
            ]}
            // `display: none` already keeps the hidden layer out of the Tab order;
            // `aria-hidden` tells a screen reader the same thing on the web.
            aria-hidden={!active}
            accessibilityElementsHidden={!active}
            importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
            testID={`layer-${tab}`}
        >
            <ErrorBoundary label={tab}>{children}</ErrorBoundary>
        </Animated.View>
    );
}

/** 7.2's stack: page 1, navigation 2, Detail 3, Toast 4, Player 5. */
const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: palette.bg },
    content: { flex: 1, zIndex: 1 },
    page: { zIndex: 1 },
    hidden: { display: 'none' },
    detailLayer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 3 },
    labLayer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 4 },
    playerLayer: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: '#000000',
        zIndex: 5,
    },
});
