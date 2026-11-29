import { useEffect, useState } from 'react';
import { BackHandler, Platform, StyleSheet, Text, View } from 'react-native';

import { DiscoverPage } from '../pages/DiscoverPage';
import { HomePage } from '../pages/HomePage';
import { SettingsPage } from '../pages/SettingsPage';
import { useLayout, type Layout } from '../theme/layout';
import { font, palette, space, weight } from '../theme/tokens';
import { Backdrop } from '../ui/Backdrop';
import { RoundButton } from '../ui/RoundButton';
import { SideNav } from '../ui/SideNav';
import { TabBar } from '../ui/TabBar';
import { Toast } from '../ui/Toast';
import { ErrorBoundary } from './ErrorBoundary';
import { useNav, type Tab } from './nav';
import { startNavSync } from './nav-sync';

/**
 * The shell (architecture.md 7.2). Bottom to top: Backdrop → active tab page →
 * tab-bar fade + TabBar (compact) or SideNav (medium and up) → Detail → Player.
 *
 * Tabs mount lazily and stay mounted, so Home keeps its scroll position and
 * Discover keeps its query; the hidden ones are `display: none` and get
 * `isFocused={false}` so their timers can pause.
 */
export function Shell() {
    const layout = useLayout();
    const tab = useNav((state) => state.tab);
    const detail = useNav((state) => state.detail);
    const player = useNav((state) => state.player);
    const setTab = useNav((state) => state.setTab);

    const [visited, setVisited] = useState<Record<Tab, boolean>>({ home: true, discover: false, settings: false });

    // Lazy mount, kept mounted (7.2). Adjusting state during render is the
    // documented pattern for "remember what has been shown" and avoids a
    // setState-in-effect render pass.
    if (!visited[tab]) setVisited({ ...visited, [tab]: true });

    // Web: URLs and the browser's Back button (7.6). Native: BackHandler (7.1).
    useEffect(() => startNavSync(), []);

    useEffect(() => {
        if (Platform.OS === 'web') return;
        const subscription = BackHandler.addEventListener('hardwareBackPress', () => useNav.getState().handleBack());
        return () => subscription.remove();
    }, []);

    // 25.5: Esc closes the topmost thing in the same order as Back; `/` opens
    // Discover. Both are web-only (Android has no keyboard in scope).
    useEffect(() => {
        if (Platform.OS !== 'web' || typeof window === 'undefined') return;
        const onKeyDown = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            const typing =
                target !== null &&
                (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable === true);
            if (event.key === 'Escape') {
                if (useNav.getState().handleBack()) event.preventDefault();
                return;
            }
            if (event.key === '/' && !typing) {
                event.preventDefault();
                useNav.getState().setTab('discover');
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, []);

    return (
        <View style={styles.root} testID="shell">
            <Backdrop uri={null} visible={!player} />

            {/*
             * `marginLeft`, not `paddingLeft`: an absolutely positioned child (the
             * tab layers) is positioned against the padding box, so padding left
             * the pages under the sidebar and the sidebar swallowed their clicks.
             */}
            <View style={[{ flex: 1, marginLeft: layout.navWidth }]} testID="content">
                {visited.home ? (
                    <TabLayer active={tab === 'home'} label="home">
                        <HomePage layout={layout} isFocused={tab === 'home'} />
                    </TabLayer>
                ) : null}
                {visited.discover ? (
                    <TabLayer active={tab === 'discover'} label="discover">
                        <DiscoverPage layout={layout} isFocused={tab === 'discover'} />
                    </TabLayer>
                ) : null}
                {visited.settings ? (
                    <TabLayer active={tab === 'settings'} label="settings">
                        <SettingsPage layout={layout} isFocused={tab === 'settings'} />
                    </TabLayer>
                ) : null}
            </View>

            {layout.isCompact && !detail && !player ? <TabBar current={tab} onSelect={setTab} /> : null}
            {!layout.isCompact && !player ? <SideNav current={tab} onSelect={setTab} layout={layout} /> : null}

            <Toast />

            {detail && !player ? <DetailStub layout={layout} /> : null}
            {player ? <PlayerStub layout={layout} /> : null}
        </View>
    );
}

function TabLayer({ active, label, children }: { active: boolean; label: string; children: React.ReactNode }) {
    return (
        <View
            style={[StyleSheet.absoluteFill, !active && styles.hidden]}
            accessibilityElementsHidden={!active}
            importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
            testID={`layer-${label}`}
        >
            <ErrorBoundary label={label}>{children}</ErrorBoundary>
        </View>
    );
}

/**
 * Placeholder for the Detail page: Phase 1 needs something for the open/close
 * state and for the Back order, and Phase 4 replaces it (architecture.md 15).
 */
function DetailStub({ layout }: { layout: Layout }) {
    const detail = useNav((state) => state.detail);
    const closeDetail = useNav((state) => state.closeDetail);
    if (!detail) return null;

    return (
        <View style={[StyleSheet.absoluteFill, styles.overlay, { left: layout.navWidth }]} testID="detail-stub">
            <View style={{ paddingTop: layout.safe.top + space[2], paddingHorizontal: layout.gutter }}>
                <View style={styles.stubRow}>
                    <RoundButton
                        glyph="back"
                        diameter={40}
                        iconSize={18}
                        accessibilityLabel="Back"
                        onPress={closeDetail}
                        testID="detail-back"
                    />
                    <Text style={styles.stubTitle}>
                        Detail · {detail.kind}/{detail.id}
                    </Text>
                </View>
                <Text style={styles.stubNote}>The Detail page arrives in Phase 4.</Text>
            </View>
        </View>
    );
}

/** Placeholder for the Player: Phase 8 replaces it. */
function PlayerStub({ layout }: { layout: Layout }) {
    const player = useNav((state) => state.player);
    const closePlayer = useNav((state) => state.closePlayer);
    if (!player) return null;

    return (
        <View style={[StyleSheet.absoluteFill, styles.player]} testID="player-stub">
            <View style={{ paddingTop: layout.safe.top + space[2], paddingHorizontal: layout.gutter }}>
                <View style={styles.stubRow}>
                    <RoundButton
                        glyph="back"
                        diameter={40}
                        iconSize={18}
                        accessibilityLabel="Back"
                        onPress={closePlayer}
                        testID="player-back"
                    />
                    <Text style={styles.stubTitle}>
                        Player · {player.kind}/{player.id}
                    </Text>
                </View>
                <Text style={styles.stubNote}>The player arrives in Phase 8.</Text>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: palette.bg },
    fill: { flex: 1 },
    hidden: { display: 'none' },
    overlay: { backgroundColor: palette.bg },
    player: { backgroundColor: '#000000' },
    stubRow: { flexDirection: 'row', alignItems: 'center', gap: space[3], height: 48 },
    stubTitle: { color: palette.textPrimary, fontSize: font.title, fontWeight: weight.bold },
    stubNote: { color: palette.textSecondary, fontSize: font.caption, paddingTop: space[4] },
});
