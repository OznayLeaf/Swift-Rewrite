import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

import { Pressable } from './Pressable';
import { LinearGradient } from 'expo-linear-gradient';

import { NATIVE_DRIVER, glass, palette, scrim, space, weight } from '../theme/tokens';
import type { Layout } from '../theme/layout';
import { useMotion } from '../theme/useMotion';
import type { Tab } from '../app/nav';
import { Icon, type IconName } from './icons';

const TABS: readonly { tab: Tab; label: string; glyph: IconName }[] = [
    { tab: 'home', label: 'Home', glyph: 'home' },
    { tab: 'discover', label: 'Discover', glyph: 'search' },
    { tab: 'settings', label: 'Settings', glyph: 'settings' },
];

export interface TabBarProps {
    current: Tab;
    onSelect(tab: Tab): void;
    layout: Layout;
}

const HEIGHT = 62;
const PADDING = 6;

/**
 * Floating glass pill (6.4). The active destination is a capsule that slides
 * between the three slots over `motion.slow`; the icon crossfades from the grey
 * stroke to the filled white one. Behind it a gradient fades content into the
 * canvas without intercepting touches, and the bar hides while Detail or the
 * Player covers the window (its caller decides that).
 */
export function TabBar({ current, onSelect, layout }: TabBarProps) {
    const motion = useMotion();
    const { width, safe } = layout;
    const barWidth = Math.max(0, width - safe.left - safe.right - space[4] * 2);
    const slot = (barWidth - PADDING * 2) / TABS.length;
    const index = Math.max(
        0,
        TABS.findIndex((entry) => entry.tab === current),
    );

    const [slide] = useState(() => new Animated.Value(index));
    const [activeValues] = useState(() => TABS.map((_, i) => new Animated.Value(i === index ? 1 : 0)));

    useEffect(() => {
        if (motion.slow === 0) {
            slide.setValue(index);
            return;
        }
        Animated.timing(slide, {
            toValue: index,
            duration: motion.slow,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: NATIVE_DRIVER,
        }).start();
    }, [index, motion.slow, slide]);

    useEffect(() => {
        activeValues.forEach((value, i) => {
            const to = i === index ? 1 : 0;
            if (motion.fast === 0) value.setValue(to);
            else Animated.timing(value, { toValue: to, duration: motion.fast, useNativeDriver: NATIVE_DRIVER }).start();
        });
    }, [index, motion.fast, activeValues]);

    if (barWidth <= 0) return null;

    return (
        <>
            <View pointerEvents="none" style={[styles.fade, { height: 132 + safe.bottom }]}>
                <LinearGradient
                    colors={[scrim.tabFade[0], scrim.tabFade[1], scrim.tabFade[2]]}
                    locations={[0, 0.58, 1]}
                    style={StyleSheet.absoluteFill}
                />
            </View>
            <View
                testID="tab-bar"
                accessibilityRole="tablist"
                style={[
                    styles.bar,
                    {
                        width: barWidth,
                        left: safe.left + space[4],
                        bottom: safe.bottom + 20,
                    },
                ]}
            >
                <Animated.View
                    pointerEvents="none"
                    style={[
                        styles.capsule,
                        {
                            width: slot,
                            transform: [
                                {
                                    translateX: slide.interpolate({
                                        inputRange: TABS.map((_, i) => i),
                                        outputRange: TABS.map((_, i) => PADDING + i * slot),
                                    }),
                                },
                            ],
                        },
                    ]}
                />
                {TABS.map((entry, i) => {
                    // Built from TABS, so every index has a value.
                    const progress = activeValues[i] as Animated.Value;
                    const active = entry.tab === current;
                    return (
                        <Pressable
                            key={entry.tab}
                            testID={`tab-${entry.tab}`}
                            accessibilityRole="tab"
                            accessibilityState={{ selected: active }}
                            accessibilityLabel={entry.label}
                            onPress={() => onSelect(entry.tab)}
                            style={styles.item}
                        >
                            <Animated.View
                                style={{
                                    position: 'absolute',
                                    top: 0,
                                    left: 0,
                                    right: 0,
                                    alignItems: 'center',
                                    transform: [
                                        {
                                            translateY: progress.interpolate({
                                                inputRange: [0, 1],
                                                outputRange: [11, 10.5],
                                            }),
                                        },
                                    ],
                                }}
                            >
                                <View style={{ height: 23, width: 23 }}>
                                    <Animated.View
                                        style={{
                                            position: 'absolute',
                                            opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
                                        }}
                                    >
                                        <Icon
                                            glyph={entry.glyph}
                                            size={23}
                                            color={palette.textSecondary}
                                            strokeWidth={1.7}
                                            filled={false}
                                        />
                                    </Animated.View>
                                    <Animated.View style={{ position: 'absolute', opacity: progress }}>
                                        <Icon glyph={entry.glyph} size={23} color="#FFFFFF" strokeWidth={1.9} filled />
                                    </Animated.View>
                                </View>
                            </Animated.View>
                            <Animated.Text
                                style={[
                                    styles.label,
                                    active && styles.labelActive,
                                    {
                                        color: progress.interpolate({
                                            inputRange: [0, 1],
                                            outputRange: [palette.textSecondary, '#FFFFFF'],
                                        }),
                                    },
                                ]}
                                numberOfLines={1}
                            >
                                {entry.label}
                            </Animated.Text>
                        </Pressable>
                    );
                })}
            </View>
        </>
    );
}

const styles = StyleSheet.create({
    fade: { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 2 },
    bar: {
        position: 'absolute',
        zIndex: 2,
        height: HEIGHT,
        borderRadius: 31,
        backgroundColor: glass.tabBar,
        borderWidth: 1,
        borderColor: glass.tabBarBorder,
        flexDirection: 'row',
        paddingHorizontal: PADDING,
        shadowColor: '#000000',
        shadowOpacity: 0.4,
        shadowRadius: 24,
        shadowOffset: { width: 0, height: 8 },
        elevation: 12,
    },
    capsule: {
        position: 'absolute',
        top: 4,
        left: 0,
        height: HEIGHT - 8,
        borderRadius: (HEIGHT - 8) / 2,
        backgroundColor: glass.tabCapsule,
    },
    item: { flex: 1, height: HEIGHT },
    // Reference (tab_bar.slint:47): semibold when active, regular otherwise.
    label: {
        position: 'absolute',
        top: 38,
        left: 0,
        right: 0,
        height: 14,
        textAlign: 'center',
        fontSize: 10,
        fontWeight: weight.regular,
        fontFamily: 'Inter_400Regular',
        lineHeight: 14,
    },
    labelActive: { fontWeight: weight.semibold, fontFamily: 'Inter_600SemiBold' },
});
