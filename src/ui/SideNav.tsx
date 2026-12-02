import { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { NATIVE_DRIVER, glass, palette, scrim, space, weight } from '../theme/tokens';
import { useMotion } from '../theme/useMotion';
import type { Layout } from '../theme/layout';
import type { Tab } from '../app/nav';
import { Icon, type IconName } from './icons';

const TABS: readonly { tab: Tab; label: string; glyph: IconName }[] = [
    { tab: 'home', label: 'Home', glyph: 'home' },
    { tab: 'discover', label: 'Discover', glyph: 'search' },
    { tab: 'settings', label: 'Settings', glyph: 'settings' },
];

const SLOT = 62;
const PADDING = 6;
const BAR_WIDTH = 72;

export interface SideNavProps {
    current: Tab;
    onSelect(tab: Tab): void;
    layout: Layout;
}

/**
 * Floating vertical tab bar (25.2): a glass pill on the left that mirrors the
 * mobile TabBar — sliding capsule, crossfading icons, labels — turned vertical.
 */
export function SideNav({ current, onSelect, layout }: SideNavProps) {
    const motion = useMotion();
    const { safe, height } = layout;
    const index = Math.max(0, TABS.findIndex((entry) => entry.tab === current));
    const barHeight = TABS.length * SLOT + PADDING * 2;
    const top = Math.max(safe.top + space[3], Math.round((height - barHeight) / 2));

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

    return (
        <>
            <View pointerEvents="none" style={[styles.fade, { width: 132 + safe.left, height: barHeight + space[6] }]}>
                <LinearGradient
                    colors={[scrim.tabFade[0], scrim.tabFade[1], scrim.tabFade[2]]}
                    locations={[0, 0.58, 1]}
                    start={{ x: 0, y: 0.5 }}
                    end={{ x: 1, y: 0.5 }}
                    style={StyleSheet.absoluteFill}
                />
            </View>
            <View
                testID="side-nav"
                accessibilityRole="tablist"
                style={[
                    styles.bar,
                    {
                        width: BAR_WIDTH,
                        left: safe.left + space[3],
                        top,
                        height: barHeight,
                    },
                ]}
            >
                <Animated.View
                    pointerEvents="none"
                    style={[
                        styles.capsule,
                        {
                            height: SLOT - 8,
                            transform: [
                                {
                                    translateY: slide.interpolate({
                                        inputRange: TABS.map((_, i) => i),
                                        outputRange: TABS.map((_, i) => PADDING + 4 + i * SLOT),
                                    }),
                                },
                            ],
                        },
                    ]}
                />
                {TABS.map((entry, i) => {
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
                            <View style={{ width: 23, height: 23 }}>
                                <Animated.View
                                    style={{
                                        position: 'absolute',
                                        opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
                                    }}
                                >
                                    <Icon glyph={entry.glyph} size={23} color={palette.textSecondary} strokeWidth={1.7} filled={false} />
                                </Animated.View>
                                <Animated.View style={{ position: 'absolute', opacity: progress }}>
                                    <Icon glyph={entry.glyph} size={23} color="#FFFFFF" strokeWidth={1.9} filled />
                                </Animated.View>
                            </View>
                            <Animated.Text
                                style={[
                                    styles.label,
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
    fade: {
        position: 'absolute',
        left: 0,
        top: 0,
        zIndex: 2,
    },
    bar: {
        position: 'absolute',
        zIndex: 2,
        borderRadius: 31,
        backgroundColor: glass.tabBar,
        borderWidth: 1,
        borderColor: glass.tabBarBorder,
        paddingHorizontal: PADDING,
        paddingVertical: PADDING,
        shadowColor: '#000000',
        shadowOpacity: 0.4,
        shadowRadius: 24,
        shadowOffset: { width: 8, height: 0 },
        elevation: 12,
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    capsule: {
        position: 'absolute',
        left: PADDING,
        top: 0,
        width: BAR_WIDTH - PADDING * 2,
        borderRadius: (SLOT - 8) / 2,
        backgroundColor: glass.tabCapsule,
    },
    item: {
        width: BAR_WIDTH - PADDING * 2,
        height: SLOT,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
    },
    label: {
        fontSize: 10,
        fontWeight: weight.regular,
        fontFamily: 'Inter_400Regular',
        lineHeight: 14,
        textAlign: 'center',
    },
});