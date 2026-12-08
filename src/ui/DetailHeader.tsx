import { useEffect, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';

import { Pressable } from './Pressable';

import type { Layout } from '../theme/layout';
import { NATIVE_DRIVER, palette, weight } from '../theme/tokens';
import { useMotion } from '../theme/useMotion';
import { useHover } from '../ui/useHover';
import { Icon } from '../ui/icons';

/** 460 on a phone, 520 on a tablet, 560 from expanded (15.1, 25.3). */
export const DETAIL_HEADER_H: Record<Layout['bp'], number> = {
    compact: 460,
    medium: 520,
    expanded: 560,
    large: 560,
};

const BUTTON = 40;

export interface DetailHeaderProps {
    layout: Layout;
    backdropUri: string | null;
    /** Compact and medium carry the title over the artwork; desktop moves it to the right column. */
    title: string;
    meta: string;
    certification: string | null;
    showTitleBlock: boolean;
    saved: boolean;
    onBack(): void;
    onSave(): void;
    testID?: string;
}

/**
 * The full-bleed backdrop header (15.1, 25.3): artwork, the gradient into the
 * canvas, Back and Save over it, and — on compact and medium — the title block
 * anchored to the bottom of the artwork.
 *
 * Save is translucent with a hairline, and becomes solid white with a dark
 * bookmark once the title is in Watch Later. On a desktop page the tagline
 * block is hidden: the title lives in the right column there.
 */
export function DetailHeader({
    layout,
    backdropUri,
    title,
    meta,
    certification,
    showTitleBlock,
    saved,
    onBack,
    onSave,
    testID,
}: DetailHeaderProps) {
    const height = DETAIL_HEADER_H[layout.bp];
    const top = layout.safe.top + 8;

    return (
        <View style={[styles.header, { height, backgroundColor: palette.surface }]} testID={testID ?? 'detail-header'}>
            {backdropUri ? (
                <Image
                    source={{ uri: backdropUri }}
                    style={StyleSheet.absoluteFill}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                    transition={0}
                    accessibilityIgnoresInvertColors
                />
            ) : null}

            <LinearGradient
                colors={['#0A0A0C00', '#0A0A0CE6']}
                locations={[0.2, 0.88]}
                style={StyleSheet.absoluteFill}
                pointerEvents="none"
            />

            <HeaderButton
                glyph="back"
                label="Back"
                top={top}
                left={layout.gutter}
                onPress={onBack}
                testID="detail-back"
            />

            <HeaderButton
                glyph="bookmark"
                label={saved ? 'Remove from Watch Later' : 'Save to Watch Later'}
                top={top}
                right={layout.gutter}
                active={saved}
                onPress={onSave}
                testID="detail-save"
            />

            {showTitleBlock ? (
                <View style={[styles.titleBlock, { paddingLeft: layout.gutter, paddingRight: layout.gutter }]}>
                    <Text style={styles.title} numberOfLines={2} testID="detail-title">
                        {title}
                    </Text>
                    <View style={styles.metaRow}>
                        {meta ? (
                            <Text style={styles.meta} numberOfLines={1} testID="detail-meta">
                                {meta}
                            </Text>
                        ) : null}
                        {certification ? (
                            <View style={styles.chip} testID="detail-certification">
                                <Text style={styles.chipText} numberOfLines={1}>
                                    {certification}
                                </Text>
                            </View>
                        ) : null}
                    </View>
                </View>
            ) : null}
        </View>
    );
}

function HeaderButton({
    glyph,
    label,
    top,
    left,
    right,
    active = false,
    onPress,
    testID,
}: {
    glyph: 'back' | 'bookmark';
    label: string;
    top: number;
    left?: number;
    right?: number;
    active?: boolean;
    onPress(): void;
    testID: string;
}) {
    const hover = useHover();
    const motion = useMotion();
    const [background] = useState(() => new Animated.Value(active ? 1 : 0));

    useEffect(() => {
        const to = active ? 1 : 0;
        if (motion.fast === 0) {
            background.setValue(to);
            return;
        }
        const animation = Animated.timing(background, {
            toValue: to,
            duration: motion.fast,
            useNativeDriver: NATIVE_DRIVER,
        });
        animation.start();
        return () => animation.stop();
    }, [active, background, motion.fast]);

    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ selected: active }}
            onPress={onPress}
            onHoverIn={hover.onHoverIn}
            onHoverOut={hover.onHoverOut}
            testID={testID}
            style={[
                styles.button,
                { top, borderColor: active ? '#FFFFFF' : '#FFFFFF1A' },
                left !== undefined ? { left } : { right: right ?? 0 },
            ]}
        >
            <Animated.View
                pointerEvents="none"
                style={[
                    StyleSheet.absoluteFill,
                    {
                        borderRadius: BUTTON / 2,
                        backgroundColor: background.interpolate({
                            inputRange: [0, 1],
                            outputRange: [hover.hovered ? '#2A2A33E6' : '#14141ACC', '#FFFFFF'],
                        }),
                    },
                ]}
            />
            {/*
             * The glyph sits in its own positioned layer: React Native Web paints
             * a positioned sibling *above* in-flow content, so rendering the
             * Icon directly after the animated background put it underneath it —
             * the white saved state hid the bookmark completely.
             */}
            <View pointerEvents="none" style={styles.glyph}>
                <Icon
                    glyph={glyph}
                    size={glyph === 'bookmark' ? 18 : 20}
                    color={active ? '#000000' : palette.textPrimary}
                    strokeWidth={glyph === 'bookmark' ? 1.8 : 2}
                    filled={glyph === 'bookmark' ? active : false}
                />
            </View>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    header: { overflow: 'hidden' },
    button: {
        position: 'absolute',
        width: BUTTON,
        height: BUTTON,
        borderRadius: BUTTON / 2,
        borderWidth: 1,
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: '#000000',
        shadowOpacity: 0.4,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 2 },
    },
    glyph: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        alignItems: 'center',
        justifyContent: 'center',
    },
    // 118 high, anchored to the artwork's bottom, 8 gap (15.1).
    titleBlock: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        height: 118,
        justifyContent: 'flex-end',
        gap: 8,
    },
    title: {
        color: palette.textPrimary,
        fontSize: 30,
        lineHeight: 36,
        fontWeight: weight.bold,
        fontFamily: 'Inter_700Bold',
    },
    metaRow: { height: 22, flexDirection: 'row', alignItems: 'center', gap: 8 },
    meta: {
        color: palette.textSecondary,
        fontSize: 13,
        lineHeight: 18,
        fontFamily: 'Inter_400Regular',
        flexShrink: 1,
    },
    chip: {
        minWidth: 34,
        height: 20,
        borderRadius: 5,
        backgroundColor: '#2A2A33',
        paddingHorizontal: 6,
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
