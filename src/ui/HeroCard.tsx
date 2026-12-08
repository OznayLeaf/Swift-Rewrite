import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';

import { Pressable } from './Pressable';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';

import type { HeroVM } from '../data/models';
import type { Breakpoint } from '../theme/layout';
import { NATIVE_DRIVER, palette, radius, scrim, size, weight } from '../theme/tokens';
import { useMotion } from '../theme/useMotion';
import { Icon } from './icons';

const PADDING = 16;
const DOT_ACTIVE = 16;
const DOT_IDLE = 6;

export interface HeroCardProps {
    slide: HeroVM;
    index: number;
    count: number;
    active: boolean;
    width: number;
    height: number;
    bp: Breakpoint;
    onOpen(): void;
    onWatch(): void;
}

/** 26 on compact (6.6), 32 on the wide card, 40 from expanded (25.3). */
function titleSize(bp: Breakpoint): number {
    if (bp === 'expanded' || bp === 'large') return 40;
    if (bp === 'medium') return 32;
    return 26;
}

/**
 * One featured banner (6.6, 25.3). The artwork fades in from 35% opacity with the
 * text, once per slide change; the gradient is the reference's 6/46/82 scrim, so
 * every glyph sits on the card colour however bright the frame is.
 *
 * On `medium` and up the text block is left-aligned and capped at 560, and the
 * overview keeps a third line.
 */
export function HeroCard({ slide, index, count, active, width, height, bp, onOpen, onWatch }: HeroCardProps) {
    const motion = useMotion();
    const wide = bp !== 'compact';
    const [fade] = useState(() => new Animated.Value(0));
    const [dots] = useState(() => Array.from({ length: count }, () => new Animated.Value(0)));

    // One fade per slide change: reset, then animate once. Never re-armed by a
    // re-render or by the artwork landing (6.6).
    useEffect(() => {
        fade.stopAnimation();
        if (!active) {
            fade.setValue(0);
            return;
        }
        fade.setValue(0);
        if (motion.hero === 0) {
            fade.setValue(1);
            return;
        }
        Animated.timing(fade, {
            toValue: 1,
            duration: motion.hero,
            easing: Easing.out(Easing.ease),
            useNativeDriver: NATIVE_DRIVER,
        }).start();
    }, [active, fade, motion.hero, slide.id, slide.kind]);

    // Pager dots are 6 wide, and the active one grows to 16 over `motion.fast`.
    useEffect(() => {
        dots.forEach((value, dotIndex) => {
            const to = dotIndex === index ? 1 : 0;
            if (motion.fast === 0) value.setValue(to);
            else Animated.timing(value, { toValue: to, duration: motion.fast, useNativeDriver: false }).start();
        });
    }, [dots, index, motion.fast]);

    const artworkOpacity = fade.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] });
    const textSize = titleSize(bp);

    return (
        <View style={[styles.card, { width, height, backgroundColor: palette.surface }]} testID={`hero-slide-${index}`}>
            <Animated.View style={[StyleSheet.absoluteFill, { opacity: artworkOpacity }]}>
                {slide.backdropUri ? (
                    <Image
                        source={{ uri: slide.backdropUri }}
                        style={StyleSheet.absoluteFill}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                        transition={0}
                        accessibilityIgnoresInvertColors
                    />
                ) : null}
            </Animated.View>

            <LinearGradient
                colors={[scrim.hero[0], scrim.hero[1], scrim.hero[2]]}
                locations={[0.06, 0.46, 0.82]}
                style={StyleSheet.absoluteFill}
                pointerEvents="none"
            />

            <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Open ${slide.title}`}
                onPress={onOpen}
                testID={`hero-artwork-${index}`}
                style={StyleSheet.absoluteFill}
            />

            <Animated.View
                pointerEvents="box-none"
                style={[
                    styles.textBlock,
                    wide ? styles.textWide : null,
                    {
                        opacity: fade,
                        transform: [{ translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }],
                    },
                ]}
            >
                <Text style={styles.label}>FEATURED</Text>
                <Text
                    style={[styles.title, { fontSize: textSize, lineHeight: Math.round(textSize * 1.15) }]}
                    numberOfLines={1}
                >
                    {slide.title}
                </Text>
                {slide.meta ? <Text style={styles.meta}>{slide.meta}</Text> : null}
                {slide.overview ? (
                    <Text style={styles.overview} numberOfLines={wide ? 3 : 2}>
                        {slide.overview}
                    </Text>
                ) : null}
                <View style={styles.spacer} />
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Watch ${slide.title} now`}
                    onPress={onWatch}
                    testID={`hero-watch-${index}`}
                    style={({ pressed }) => [styles.watch, pressed && { backgroundColor: '#D9D9DE' }]}
                >
                    <Icon glyph="play" size={12} color="#000000" filled />
                    <Text style={styles.watchLabel}>Watch Now</Text>
                </Pressable>
            </Animated.View>

            {count > 1 ? (
                <View style={[styles.dots, { width: width - PADDING * 2 }]} pointerEvents="none">
                    {dots.map((value, dotIndex) => (
                        <Animated.View
                            key={dotIndex}
                            style={[
                                styles.dot,
                                {
                                    width: value.interpolate({
                                        inputRange: [0, 1],
                                        outputRange: [DOT_IDLE, DOT_ACTIVE],
                                    }),
                                    backgroundColor: value.interpolate({
                                        inputRange: [0, 1],
                                        outputRange: ['#6A6A73', '#FFFFFF'],
                                    }),
                                },
                            ]}
                        />
                    ))}
                </View>
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    card: { borderRadius: radius.hero, overflow: 'hidden' },
    // Anchored to the bottom, 16 padding, 8 gap (6.6).
    textBlock: {
        position: 'absolute',
        left: PADDING,
        right: PADDING,
        bottom: PADDING,
        alignItems: 'flex-start',
        gap: 8,
    },
    // 25.3: the wide card's text block is left-aligned and at most 560 wide.
    textWide: { maxWidth: 560 },
    label: {
        color: palette.textSecondary,
        fontSize: 10,
        fontWeight: weight.semibold,
        letterSpacing: 1.4,
        fontFamily: 'Inter_600SemiBold',
    },
    title: {
        color: palette.textPrimary,
        fontWeight: weight.bold,
        fontFamily: 'Inter_700Bold',
    },
    meta: {
        color: palette.textSecondary,
        fontSize: 13,
        fontWeight: weight.semibold,
        fontFamily: 'Inter_600SemiBold',
    },
    overview: {
        color: palette.textSecondary,
        fontSize: 13,
        lineHeight: 18,
        fontFamily: 'Inter_400Regular',
    },
    spacer: { height: 2 },
    watch: {
        width: 148,
        height: size.pillHeight,
        borderRadius: radius.button,
        backgroundColor: '#FFFFFF',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
    },
    watchLabel: { color: '#000000', fontSize: 15, fontWeight: weight.semibold, fontFamily: 'Inter_600SemiBold' },
    dots: {
        position: 'absolute',
        bottom: 22,
        right: PADDING,
        flexDirection: 'row',
        justifyContent: 'flex-end',
        gap: 6,
        height: 8,
    },
    dot: { height: 6, borderRadius: 3, marginTop: 1 },
});
