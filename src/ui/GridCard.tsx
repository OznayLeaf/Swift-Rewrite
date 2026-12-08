import { memo, useEffect, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { Pressable } from './Pressable';
import { Image } from 'expo-image';

import type { PosterVM } from '../data/models';
import { NATIVE_DRIVER, palette, radius, weight } from '../theme/tokens';
import { useMotion } from '../theme/useMotion';
import { Icon } from './icons';
import { Reveal } from './Reveal';
import { useHover } from './useHover';

/** 8 + title 24 + 8 + row 18 (6.4): the card is artwork x 1.5 plus this block. */
const TEXT_BLOCK = 58;
const EYE = 28;

export interface GridCardProps {
    item: PosterVM;
    width: number;
    onPress(): void;
    testID?: string;
}

/**
 * One Discover card (6.4, F24): 2:3 artwork, title, then a row with the star
 * rating on the left and the Movie/Show chip on the right. It is laid out at its
 * final width before the artwork lands, so the grid never reflows on a page.
 */
export const GridCard = memo(function GridCard({ item, width, onPress, testID }: GridCardProps) {
    const hover = useHover();
    const motion = useMotion();
    const [lift] = useState(() => new Animated.Value(1));
    const height = Math.round(width * 1.5) + TEXT_BLOCK;

    // Both directions animate: leaving the card eases back to 1 instead of
    // snapping, and an interrupted hover restarts from the value it reached.
    useEffect(() => {
        const to = hover.hovered ? 1.03 : 1;
        if (motion.fast === 0) {
            lift.setValue(to);
            return;
        }
        const animation = Animated.timing(lift, {
            toValue: to,
            duration: motion.fast,
            useNativeDriver: NATIVE_DRIVER,
        });
        animation.start();
        return () => animation.stop();
    }, [hover.hovered, lift, motion.fast]);

    return (
        <Reveal>
            <Animated.View style={{ width, height, transform: [{ scale: lift }] }}>
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={item.rating ? `${item.title}, ${item.tag}, rated ${item.rating}` : item.title}
                    onPress={onPress}
                    onHoverIn={hover.onHoverIn}
                    onHoverOut={hover.onHoverOut}
                    testID={testID}
                    style={({ pressed }) => [pressed && styles.pressed]}
                >
                    <View style={[styles.artwork, { height: Math.round(width * 1.5) }]}>
                        {item.posterUri ? (
                            <Image
                                source={{ uri: item.posterUri }}
                                style={StyleSheet.absoluteFill}
                                contentFit="cover"
                                cachePolicy="memory-disk"
                                transition={0}
                                accessibilityIgnoresInvertColors
                            />
                        ) : null}
                        {item.watched ? (
                            <View style={styles.eye}>
                                <Icon glyph="eye" size={EYE} color={palette.star} strokeWidth={1.4} filled />
                            </View>
                        ) : null}
                    </View>

                    <Text style={styles.title} numberOfLines={1}>
                        {item.title}
                    </Text>

                    <View style={styles.metaRow}>
                        {item.rating ? (
                            <>
                                <Icon glyph="star" size={12} color={palette.star} />
                                <Text style={styles.rating} numberOfLines={1}>
                                    {item.rating}
                                </Text>
                            </>
                        ) : null}
                        <View style={styles.spacer} />
                        <View style={styles.chip}>
                            <Text style={styles.chipText} numberOfLines={1}>
                                {item.tag}
                            </Text>
                        </View>
                    </View>
                </Pressable>
            </Animated.View>
        </Reveal>
    );
});

const styles = StyleSheet.create({
    pressed: { opacity: 0.7 },
    artwork: {
        borderRadius: radius.card,
        backgroundColor: palette.surface,
        overflow: 'hidden',
    },
    eye: { position: 'absolute', top: 8, right: 8 },
    // The block is fixed height so a page that appends rows never moves the
    // rows above it.
    title: {
        height: 24,
        marginTop: 8,
        color: palette.textPrimary,
        fontSize: 14,
        lineHeight: 24,
        fontWeight: weight.semibold,
        fontFamily: 'Inter_600SemiBold',
    },
    metaRow: { height: 18, marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 5 },
    rating: {
        color: palette.textSecondary,
        fontSize: 11,
        lineHeight: 14,
        fontFamily: 'Inter_400Regular',
    },
    spacer: { flex: 1 },
    chip: {
        width: 52,
        height: 18,
        borderRadius: 6,
        backgroundColor: palette.surface,
        alignItems: 'center',
        justifyContent: 'center',
    },
    chipText: {
        color: palette.textSecondary,
        fontSize: 10,
        fontWeight: weight.semibold,
        fontFamily: 'Inter_600SemiBold',
    },
});
