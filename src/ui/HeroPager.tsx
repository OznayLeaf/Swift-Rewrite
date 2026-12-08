import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

import { Pressable } from './Pressable';

import type { HeroVM } from '../data/models';
import type { Layout } from '../theme/layout';
import { NATIVE_DRIVER, palette, space } from '../theme/tokens';
import { useAppActive } from '../theme/useAppActive';
import { useMotion } from '../theme/useMotion';
import { HeroCard } from './HeroCard';
import { useHoverRegion } from './hoverRegion';
import { Icon, type IconName } from './icons';

const GAP = space[3];
const SLIDE_MS = 320;
/** A drag shorter than this is a tap, not a swipe (6.6). */
const SWIPE_DISTANCE = 12;
/** Quiet ticks before the banner advances: 7 seconds (6.6). */
const QUIET_TICKS = 7;
const CHEVRON = 44;
/** The wide hero never grows past 1280 (25.3). */
const WIDE_MAX = 1280;

export interface HeroPagerProps {
    slides: readonly HeroVM[];
    index: number;
    layout: Layout;
    isFocused: boolean;
    onIndexChange(index: number): void;
    onOpen(index: number): void;
    onWatch(index: number): void;
}

/**
 * The featured pager (6.6, 25.3).
 *
 * Compact is the reference pager: a strip of cards that steps exactly one slide
 * per gesture. Nothing follows the finger — a swipe is just `index +/- 1`, played
 * with the same 320 ms slide — and the page's own vertical scroll keeps its axis
 * because the pan responder only claims a gesture that is more horizontal than
 * vertical.
 *
 * Medium and up is one wide card of the content width (max 1280) with round
 * chevrons that appear while it is hovered; swipe still works on touch.
 *
 * Auto-advance is a one-second ticker with a quiet counter: seven ticks of no
 * input, then one step. It runs only while Home is the visible tab, the app is
 * in the foreground, the pointer is not resting on the banner and nothing inside
 * it has keyboard focus. Every manual change resets the counter.
 */
export function HeroPager({ slides, index, layout, isFocused, onIndexChange, onOpen, onWatch }: HeroPagerProps) {
    const motion = useMotion();
    const active = useAppActive();
    // The whole banner is the hover region (25.5): resting anywhere on it — the
    // artwork, the pill, a chevron — pauses the ticker and shows the arrows.
    const region = useHoverRegion();
    const wide = !layout.isCompact;

    const count = slides.length;
    const inner = layout.contentWidth - layout.gutter * 2;
    const slideWidth = wide ? Math.min(inner, WIDE_MAX) : inner;
    const step = slideWidth + GAP;
    const height = layout.heroH;
    /**
     * The banner is centred in the content area, so the chevrons are placed
     * against *its* edges rather than the pager's: on a window wider than the
     * 1280 cap the card is inset, and a fixed `left: 12` would float it far
     * from the artwork (25.3).
     */
    const inset = Math.max(0, (inner - slideWidth) / 2);

    const [position] = useState(() => new Animated.Value(index));
    const quiet = useRef(QUIET_TICKS);
    const indexRef = useRef(index);
    /** Where a horizontal drag began; only read from responder callbacks. */
    const drag = useRef<{ x: number; y: number; lastX: number } | null>(null);

    // A stable stepper for the ticker and the pan responder: both are created
    // once, so they read the live index through a ref instead of a stale closure.
    const goRef = useRef<(delta: number) => void>(() => undefined);
    const go = useCallback(
        (delta: number) => {
            if (count === 0) return;
            quiet.current = QUIET_TICKS;
            onIndexChange((((indexRef.current + delta) % count) + count) % count);
        },
        [count, onIndexChange],
    );

    useEffect(() => {
        indexRef.current = index;
        quiet.current = QUIET_TICKS;
    }, [index]);

    useEffect(() => {
        goRef.current = go;
    }, [go]);

    useEffect(() => {
        if (motion.slow === 0) {
            position.setValue(index);
            return;
        }
        const animation = Animated.timing(position, {
            toValue: index,
            duration: SLIDE_MS,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: NATIVE_DRIVER,
        });
        animation.start();
        return () => animation.stop();
    }, [index, motion.slow, position]);

    // One second per tick, so a swipe during a tick cannot starve the advance:
    // the counter is decremented rather than a single 7 s timer restarted (6.6).
    const paused = !isFocused || !active || count < 2 || region.hovered;
    useEffect(() => {
        if (paused) return;
        const timer = setInterval(() => {
            if (quiet.current > 0) {
                quiet.current -= 1;
                return;
            }
            goRef.current(1);
        }, 1000);
        return () => clearInterval(timer);
    }, [paused]);

    if (count === 0) return null;

    const card = (slide: HeroVM, slideIndex: number) => (
        <HeroCard
            slide={slide}
            index={slideIndex}
            count={count}
            active={slideIndex === index}
            width={slideWidth}
            height={height}
            bp={layout.bp}
            onOpen={() => onOpen(slideIndex)}
            onWatch={() => onWatch(slideIndex)}
        />
    );

    const showChevrons = wide && layout.inputMode === 'mouse';
    const current = slides[index];

    return (
        <View style={{ height, width: inner }} testID="hero-pager" {...region.handlers}>
            <View
                style={{ height, width: inner, overflow: 'hidden' }}
                // The responder only claims a gesture that is more horizontal
                // than vertical, so the page keeps its own vertical scroll and
                // a tap still reaches the artwork's Pressable (6.6).
                onStartShouldSetResponder={() => false}
                onMoveShouldSetResponder={(event) => {
                    const touch = event.nativeEvent.touches[0];
                    if (!touch) return false;
                    if (!drag.current) {
                        drag.current = { x: touch.pageX, y: touch.pageY, lastX: touch.pageX };
                        return false;
                    }
                    const dx = touch.pageX - drag.current.x;
                    const dy = touch.pageY - drag.current.y;
                    return Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy);
                }}
                onResponderMove={(event) => {
                    const touch = event.nativeEvent.touches[0];
                    if (touch && drag.current) drag.current.lastX = touch.pageX;
                }}
                onResponderRelease={() => {
                    const state = drag.current;
                    drag.current = null;
                    if (!state) return;
                    const dx = state.lastX - state.x;
                    if (Math.abs(dx) > SWIPE_DISTANCE) goRef.current(dx < 0 ? 1 : -1);
                }}
                onResponderTerminate={() => {
                    drag.current = null;
                }}
            >
                {wide ? (
                    <View
                        key={current ? `${current.kind}-${current.id}-${count}` : 'empty'}
                        style={{ width: slideWidth, height, alignSelf: 'center' }}
                    >
                        {current ? card(current, index) : null}
                    </View>
                ) : (
                    <Animated.View
                        style={{
                            position: 'absolute',
                            top: 0,
                            left: 0,
                            height,
                            width: inner,
                            transform: [
                                {
                                    translateX: Animated.multiply(position, -step),
                                },
                            ],
                        }}
                    >
                        {slides.map((slide, slideIndex) => (
                            <View
                                key={`${slide.kind}-${slide.id}-${count}`}
                                style={{
                                    position: 'absolute',
                                    top: 0,
                                    left: slideIndex * step,
                                    width: slideWidth,
                                    height,
                                }}
                            >
                                {card(slide, slideIndex)}
                            </View>
                        ))}
                    </Animated.View>
                )}
            </View>

            {showChevrons ? (
                <>
                    <HeroChevron
                        glyph="chevronLeft"
                        label="Previous featured title"
                        onPress={() => go(-1)}
                        side="left"
                        inset={inset}
                        visible={region.hovered}
                    />
                    <HeroChevron
                        glyph="chevronRight"
                        label="Next featured title"
                        onPress={() => go(1)}
                        side="right"
                        inset={inset}
                        visible={region.hovered}
                    />
                </>
            ) : null}
        </View>
    );
}

function HeroChevron({
    glyph,
    label,
    onPress,
    side,
    inset,
    visible,
}: {
    glyph: IconName;
    label: string;
    onPress(): void;
    side: 'left' | 'right';
    /** How far the banner's edge sits inside the pager. */
    inset: number;
    visible: boolean;
}) {
    const [opacity] = useState(() => new Animated.Value(0));

    useEffect(() => {
        const to = visible ? 1 : 0;
        const animation = Animated.timing(opacity, { toValue: to, duration: 160, useNativeDriver: NATIVE_DRIVER });
        animation.start();
        return () => animation.stop();
    }, [opacity, visible]);

    return (
        <Animated.View
            style={[styles.chevronBox, side === 'left' ? { left: inset + 12 } : { right: inset + 12 }, { opacity }]}
            pointerEvents={visible ? 'auto' : 'none'}
        >
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={label}
                tabIndex={visible ? 0 : -1}
                onPress={onPress}
                testID={side === 'left' ? 'hero-prev' : 'hero-next'}
                style={({ pressed }) => [styles.chevron, pressed && { opacity: 0.7 }]}
            >
                <Icon glyph={glyph} size={20} color={palette.textPrimary} strokeWidth={2} />
            </Pressable>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    chevronBox: { position: 'absolute', top: '50%', marginTop: -CHEVRON / 2 },
    chevron: {
        width: CHEVRON,
        height: CHEVRON,
        borderRadius: CHEVRON / 2,
        backgroundColor: '#23232BE6',
        alignItems: 'center',
        justifyContent: 'center',
    },
});
