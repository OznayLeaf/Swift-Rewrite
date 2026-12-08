import { memo, useEffect, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { Pressable } from './Pressable';
import { Image } from 'expo-image';

import { NATIVE_DRIVER, palette, radius, weight } from '../theme/tokens';
import { useMotion } from '../theme/useMotion';
import type { PosterVM } from '../data/models';
import { Icon } from './icons';
import { Reveal } from './Reveal';
import { useHover } from './useHover';

/** 8 + title 18 + 8 + meta row 14 (6.4). The artwork takes the rest. */
const TEXT_BLOCK = 50;
const EYE = 26;

export interface PosterCardProps {
    item: PosterVM;
    width: number;
    height: number;
    onPress(): void;
    testID?: string;
}

/**
 * One shelf card (6.4): 2:3 artwork, title, then a rating row (or the `meta`
 * line Continue Watching supplies). It is laid out at its final size before the
 * image arrives, so a shelf never jumps while artwork loads.
 */
export const PosterCard = memo(function PosterCard({ item, width, height, onPress, testID }: PosterCardProps) {
    const hover = useHover();
    const motion = useMotion();
    const [lift] = useState(() => new Animated.Value(1));

    // Both directions animate: a pointer leaving the card eases back from 1.03
    // to 1 instead of snapping, and a hover interrupted mid-way restarts from
    // the value it had reached (6.4).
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

    const artworkHeight = height - TEXT_BLOCK;

    return (
        <Reveal>
            <Animated.View style={{ width, height, transform: [{ scale: lift }] }}>
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={item.rating ? `${item.title}, rated ${item.rating}` : item.title}
                    onPress={onPress}
                    onHoverIn={hover.onHoverIn}
                    onHoverOut={hover.onHoverOut}
                    testID={testID}
                    style={({ pressed }) => [{ width, height }, pressed && styles.pressed]}
                >
                    <View
                        style={[
                            styles.artwork,
                            {
                                width,
                                height: artworkHeight,
                                backgroundColor: palette.surface,
                                shadowOpacity: hover.hovered ? 0.45 : 0,
                            },
                        ]}
                    >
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
                        {item.watched ? <EyeBadge /> : null}
                    </View>

                    <Text style={styles.title} numberOfLines={1}>
                        {item.title}
                    </Text>

                    <View style={styles.metaRow}>
                        {item.rating ? (
                            <>
                                <Icon glyph="star" size={11} color={palette.star} />
                                <Text style={styles.meta} numberOfLines={1}>
                                    {item.rating}
                                </Text>
                            </>
                        ) : (
                            <Text style={styles.meta} numberOfLines={1}>
                                {item.meta}
                            </Text>
                        )}
                    </View>
                </Pressable>
            </Animated.View>
        </Reveal>
    );
});

function EyeBadge() {
    return (
        <View style={styles.eye}>
            <Icon glyph="eye" size={EYE} color={palette.star} strokeWidth={1.4} filled />
        </View>
    );
}

const styles = StyleSheet.create({
    pressed: { opacity: 0.7 },
    artwork: {
        borderRadius: radius.card,
        overflow: 'hidden',
        shadowColor: '#000000',
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 6 },
    },
    eye: { position: 'absolute', top: 8, right: 8 },
    // Section headings and card rows must not shift when the image lands: the
    // title is one fixed 18 high line and the meta row a fixed 14 (6.4).
    title: {
        height: 18,
        marginTop: 8,
        color: palette.textPrimary,
        fontSize: 13,
        lineHeight: 18,
        fontWeight: weight.semibold,
        fontFamily: 'Inter_600SemiBold',
    },
    metaRow: { height: 14, marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 4 },
    meta: {
        color: palette.textSecondary,
        fontSize: 11,
        lineHeight: 14,
        fontWeight: '400',
        fontFamily: 'Inter_400Regular',
    },
});
