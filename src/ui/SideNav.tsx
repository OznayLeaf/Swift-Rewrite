import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { font, glass, palette, radius, space, weight } from '../theme/tokens';
import type { Layout } from '../theme/layout';
import { APP_VERSION } from '../config';
import type { Tab } from '../app/nav';
import { Icon, type IconName } from './icons';

const ITEMS: readonly { tab: Tab; label: string; glyph: IconName }[] = [
    { tab: 'home', label: 'Home', glyph: 'home' },
    { tab: 'discover', label: 'Discover', glyph: 'search' },
    { tab: 'settings', label: 'Settings', glyph: 'settings' },
];

export interface SideNavProps {
    current: Tab;
    onSelect(tab: Tab): void;
    layout: Layout;
}

/**
 * Medium and up navigation (25.2): an 80 px rail at medium, a 232 px sidebar
 * from expanded. Solid panel with a hairline on the right; the active item gets
 * the same `#FFFFFF14` capsule the tab bar uses, and a mouse row lightens on
 * hover. There is no floating bar and no bottom gradient.
 */
export function SideNav({ current, onSelect, layout }: SideNavProps) {
    const wide = layout.bp !== 'medium';
    const width = layout.navWidth;

    return (
        <View
            testID="side-nav"
            accessibilityRole="tablist"
            style={[styles.panel, { width, paddingTop: layout.safe.top + space[4] }]}
        >
            <View style={[styles.brand, wide ? styles.brandWide : styles.brandRail]}>
                {wide ? (
                    <Text style={styles.wordmark}>Swift</Text>
                ) : (
                    <View style={styles.mark}>
                        <Text style={styles.markText}>S</Text>
                    </View>
                )}
            </View>

            <View style={[styles.items, { gap: wide ? 4 : 10 }]}>
                {ITEMS.map((item) => (
                    <NavItem
                        key={item.tab}
                        item={item}
                        active={item.tab === current}
                        wide={wide}
                        onPress={() => onSelect(item.tab)}
                    />
                ))}
            </View>

            <View style={styles.footer}>{wide ? <Text style={styles.version}>v{APP_VERSION}</Text> : null}</View>
        </View>
    );
}

function NavItem({
    item,
    active,
    wide,
    onPress,
}: {
    item: { tab: Tab; label: string; glyph: IconName };
    active: boolean;
    wide: boolean;
    onPress(): void;
}) {
    const [hovered, setHovered] = useState(false);

    return (
        <Pressable
            testID={`tab-${item.tab}`}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={item.label}
            onPress={onPress}
            onHoverIn={() => setHovered(true)}
            onHoverOut={() => setHovered(false)}
            style={[
                styles.item,
                wide ? styles.itemWide : styles.itemRail,
                active && { backgroundColor: glass.navCapsule },
                !active && hovered && { backgroundColor: glass.navHover },
            ]}
        >
            {/* SideNav keeps the icons as outlines (25.2); only the tab bar fills. */}
            <Icon
                glyph={item.glyph}
                size={wide ? 22 : 23}
                color={active ? '#FFFFFF' : palette.textSecondary}
                strokeWidth={active ? 1.9 : 1.7}
                filled={false}
            />
            <Text
                style={[
                    wide ? styles.labelWide : styles.labelRail,
                    {
                        color: active ? '#FFFFFF' : palette.textSecondary,
                        fontWeight: active ? weight.semibold : weight.regular,
                    },
                ]}
                numberOfLines={1}
            >
                {item.label}
            </Text>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    panel: {
        position: 'absolute',
        left: 0,
        top: 0,
        bottom: 0,
        backgroundColor: glass.nav,
        borderRightWidth: 1,
        borderRightColor: '#FFFFFF14',
    },
    brand: { height: 48, justifyContent: 'center' },
    brandRail: { alignItems: 'center' },
    brandWide: { paddingHorizontal: space[4] },
    wordmark: {
        color: palette.textPrimary,
        fontSize: font.title,
        fontWeight: weight.bold,
        fontFamily: 'Inter_700Bold',
    },
    mark: {
        width: 30,
        height: 30,
        borderRadius: 10,
        backgroundColor: glass.navCapsule,
        alignItems: 'center',
        justifyContent: 'center',
    },
    markText: { color: '#FFFFFF', fontSize: 15, fontWeight: weight.bold, fontFamily: 'Inter_700Bold' },
    items: { paddingHorizontal: space[2], marginTop: space[3] },
    item: { alignItems: 'center' },
    itemRail: { height: 58, borderRadius: radius.card, justifyContent: 'center', gap: 4 },
    itemWide: {
        height: 44,
        borderRadius: 14,
        paddingHorizontal: space[3],
        flexDirection: 'row',
        justifyContent: 'flex-start',
        gap: space[3],
    },
    labelRail: { fontSize: 10, textAlign: 'center' },
    labelWide: { fontSize: 15, fontFamily: 'Inter_600SemiBold' },
    footer: { marginTop: 'auto', padding: space[4] },
    version: { color: palette.textSecondary, fontSize: font.micro },
});
