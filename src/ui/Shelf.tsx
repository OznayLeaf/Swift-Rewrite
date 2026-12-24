import { memo, useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { Animated, ScrollView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { Pressable } from './Pressable';

import type { PosterVM } from '../data/models';
import type { Layout } from '../theme/layout';
import { NATIVE_DRIVER, palette, space, weight } from '../theme/tokens';
import { useMotion } from '../theme/useMotion';
import { useHoverRegion } from './hoverRegion';
import { Icon, type IconName } from './icons';
import { PosterCard } from './PosterCard';

const CARD_GAP = space[3];
const CHEVRON = 48;
/**
 * The strip is this much taller than its cards and inset by half at each end,
 * so a hovered card that scales to 1.03 (about 4 px at the top and bottom) has
 * room inside the scroll view instead of having its top clipped (6.4). The
 * negative margin and the matching chevron offset keep the cards, the heading
 * and the page buttons exactly where they were.
 */
const LIFT_ROOM = 12;
/** One page moves 80% of the visible width, so the next card is recognisable (25.3). */
const PAGE_FRACTION = 0.8;

export interface ShelfProps {
    heading: string;
    items: readonly PosterVM[];
    layout: Layout;
    onOpen(index: number): void;
    testID: string;
}

interface Edges {
    start: boolean;
    end: boolean;
}

/**
 * A Home shelf (6.4, 25.3): a heading, then a horizontal strip of cards.
 *
 * The strip and the page each own one axis. On Android a diagonal swipe is kept
 * from panning the shelf *and* scrolling the page by `nestedScrollEnabled` plus
 * the platform's own directional locking; the measurement is in NOTES §10.
 *
 * A mouse device at medium or up gets two round page buttons that fade in when
 * the shelf is hovered and page by 80% of the visible width; the strip itself
 * keeps mouse dragging and shift/trackpad scrolling. A compact window — the
 * mobile layout, even in a browser that reports a mouse — scrolls by swiping
 * the strip, exactly like the mobile app, because two round buttons do not
 * feel natural under a thumb and RNW already drags a horizontal scroller on
 * touch. The horizontal scrollbar is hidden by React Native Web's own
 * ScrollView.
 */
export const Shelf = memo(function Shelf({ heading, items, layout, onOpen, testID }: ShelfProps) {
    const motion = useMotion();
    // The region covers the heading and the strip; its chevrons live inside it,
    // so moving onto one never ends the hover that revealed it.
    const region = useHoverRegion();
    const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
    const metrics = useRef({ x: 0, width: 0, content: 0 });
    const [edges, setEdges] = useState<Edges>({ start: true, end: false });

    const syncEdges = useCallback(() => {
        const { x, width, content } = metrics.current;
        const start = x <= 1;
        const end = width > 0 && x >= content - width - 1;
        setEdges((previous) => (previous.start === start && previous.end === end ? previous : { start, end }));
    }, []);

    const scrollBy = useCallback(
        (direction: -1 | 1) => {
            const { x, width, content } = metrics.current;
            const page = Math.max(0, width * PAGE_FRACTION);
            const max = Math.max(0, content - width);
            const target = Math.min(max, Math.max(0, x + direction * page));
            if (Math.abs(target - x) < 1) return;
            scrollRef.current?.scrollTo({ x: target, animated: motion.slow !== 0 });
        },
        [motion.slow],
    );

    // 20/700, and 22 on the two widest breakpoints (25.3).
    const headingSize = layout.bp === 'expanded' || layout.bp === 'large' ? 22 : 20;
    const controls = !layout.isCompact && layout.inputMode === 'mouse' && items.length > 0;
    // Centred on the artwork, not on the card's text rows below it (25.3), then
    // moved down by the strip's own top inset.
    const chevronTop = (layout.shelfCardH - 50) / 2 - CHEVRON / 2 + LIFT_ROOM / 2;

    return (
        <View testID={testID} {...region.handlers}>
            <Text style={[styles.heading, { fontSize: headingSize, lineHeight: headingSize + 8 }]} numberOfLines={1}>
                {heading}
            </Text>

            <View style={styles.strip}>
                <ScrollView
                    ref={scrollRef}
                    horizontal
                    nestedScrollEnabled
                    showsHorizontalScrollIndicator={false}
                    scrollEventThrottle={32}
                    onScroll={(event) => {
                        metrics.current.x = event.nativeEvent.contentOffset.x;
                        syncEdges();
                    }}
                    onLayout={(event) => {
                        metrics.current.width = event.nativeEvent.layout.width;
                        syncEdges();
                    }}
                    onContentSizeChange={(content) => {
                        metrics.current.content = content;
                        syncEdges();
                    }}
                    contentContainerStyle={[
                        styles.content,
                        { paddingRight: layout.gutter, paddingVertical: LIFT_ROOM / 2, gap: CARD_GAP },
                    ]}
                    style={{ height: layout.shelfCardH + LIFT_ROOM, marginTop: -LIFT_ROOM / 2 }}
                    testID={`${testID}-strip`}
                >
                    {items.map((item, index) => (
                        <PosterCard
                            key={item.key}
                            item={item}
                            width={layout.shelfCardW}
                            height={layout.shelfCardH}
                            onPress={() => onOpen(index)}
                            testID={`${testID}-card-${index}`}
                        />
                    ))}
                </ScrollView>

                {/* Edge fades (2026-12-24): posters leaving the strip dissolve
                    into the page instead of being sliced by a hard frame. */}
                <LinearGradient
                    pointerEvents="none"
                    colors={['#0A0A0CFF', '#0A0A0C00']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={[styles.edgeFade, { height: layout.shelfCardH + LIFT_ROOM, left: 0 }]}
                />
                <LinearGradient
                    pointerEvents="none"
                    colors={['#0A0A0C00', '#0A0A0CFF']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={[styles.edgeFade, { height: layout.shelfCardH + LIFT_ROOM, right: 0 }]}
                />

                {controls ? (
                    <>
                        <ChevronButton
                            glyph="chevronLeft"
                            label={`Scroll ${heading} back`}
                            onPress={() => scrollBy(-1)}
                            style={[styles.side, { left: 8, top: chevronTop }]}
                            duration={motion.fast}
                            visible={region.hovered && !edges.start}
                            testID={`${testID}-prev`}
                        />
                        <ChevronButton
                            glyph="chevronRight"
                            label={`Scroll ${heading} forward`}
                            onPress={() => scrollBy(1)}
                            style={[styles.side, { right: 8, top: chevronTop }]}
                            duration={motion.fast}
                            visible={region.hovered && !edges.end}
                            testID={`${testID}-next`}
                        />
                    </>
                ) : null}
            </View>
        </View>
    );
});

function ChevronButton({
    glyph,
    label,
    onPress,
    style,
    duration,
    visible,
    testID,
}: {
    glyph: IconName;
    label: string;
    onPress(): void;
    style: StyleProp<ViewStyle>;
    duration: number;
    visible: boolean;
    testID: string;
}) {
    // Mounted for as long as the shelf is, so the pointer can move from a card
    // onto the button without the hover ending under it; only its opacity
    // follows the region's hover.
    const [opacity] = useState(() => new Animated.Value(0));

    useEffect(() => {
        const to = visible ? 1 : 0;
        if (duration === 0) {
            opacity.setValue(to);
            return;
        }
        const animation = Animated.timing(opacity, { toValue: to, duration, useNativeDriver: NATIVE_DRIVER });
        animation.start();
        return () => animation.stop();
    }, [duration, opacity, visible]);

    return (
        <Animated.View style={[style, { opacity }]} pointerEvents={visible ? 'auto' : 'none'}>
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={label}
                tabIndex={visible ? 0 : -1}
                onPress={onPress}
                testID={testID}
                style={({ pressed }) => [styles.chevron, pressed && { opacity: 0.7 }]}
            >
                <Icon glyph={glyph} size={22} color={palette.textPrimary} strokeWidth={2} />
            </Pressable>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    heading: {
        color: palette.textPrimary,
        fontWeight: weight.bold,
        fontFamily: 'Inter_700Bold',
        marginBottom: space[3],
    },
    strip: { position: 'relative' },
    edgeFade: { position: 'absolute', top: -LIFT_ROOM / 2, width: 28, zIndex: 1 },
    content: { alignItems: 'flex-start' },
    side: { position: 'absolute' },
    chevron: {
        width: CHEVRON,
        height: CHEVRON,
        borderRadius: CHEVRON / 2,
        backgroundColor: '#23232BE6',
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: '#000000',
        shadowOpacity: 0.35,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 4 },
    },
});
