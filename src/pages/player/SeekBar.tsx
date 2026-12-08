import { useEffect, useMemo, useState } from 'react';
import { Animated, PanResponder, StyleSheet, Text, View } from 'react-native';

import { formatTime } from '../../player/playback';
import { palette, radius, weight } from '../../theme/tokens';

/**
 * The seek bar (17.11).
 *
 * While the finger or the mouse is down the bar follows it locally and no seek
 * goes out: progress ticks are ignored, and **one** seek is committed on
 * release. Asking for a seek on every move is what stutters the picture.
 *
 * The bar itself is one `Animated.Value`, written straight from the gesture
 * handler, so a drag never re-renders React; only the time bubble updates, and
 * only when it crosses a whole second. The touch area is the full row height
 * rather than the 4 px line, and the thumb grows while it is held.
 */

export interface SeekBarProps {
    positionMs: number;
    durationMs: number;
    enabled: boolean;
    onSeek(ms: number): void;
    testID?: string;
}

const THUMB = 14;
const THUMB_HELD = 18;
/** The row the finger can grab, not the line it draws. */
const TOUCH_H = 32;

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

export function SeekBar({ positionMs, durationMs, enabled, onSeek, testID }: SeekBarProps) {
    const [width, setWidth] = useState(0);
    const [held, setHeld] = useState(false);
    const [bubbleMs, setBubbleMs] = useState<number | null>(null);

    // The bar's own value, created once: an `Animated.Value` in a ref is read
    // during render, which React Compiler rejects.
    const [progress] = useState(() => new Animated.Value(0));

    // Following the playhead is cheap (one setValue); a drag owns the value.
    useEffect(() => {
        if (held || durationMs <= 0) return;
        progress.setValue(clamp01(positionMs / durationMs));
    }, [durationMs, held, positionMs, progress]);

    const responder = useMemo(() => {
        const fractionAt = (x: number): number => (width > 0 ? clamp01(x / width) : 0);
        const msAt = (fraction: number): number => Math.round(fraction * durationMs);
        const follow = (x: number): number => {
            const fraction = fractionAt(x);
            progress.setValue(fraction);
            const ms = msAt(fraction);
            // The bubble is text: it re-renders once per whole second, not once
            // per move (returning the same value is a no-op for React).
            setBubbleMs((current) =>
                current !== null && Math.floor(current / 1000) === Math.floor(ms / 1000) ? current : ms,
            );
            return ms;
        };
        const stop = (commit: number | null) => {
            setHeld(false);
            setBubbleMs(null);
            if (commit !== null) onSeek(commit);
        };
        return PanResponder.create({
            onStartShouldSetPanResponder: () => enabled && durationMs > 0,
            onMoveShouldSetPanResponder: () => enabled && durationMs > 0,
            onPanResponderGrant: (event) => {
                setHeld(true);
                follow(event.nativeEvent.locationX);
            },
            onPanResponderMove: (event) => {
                follow(event.nativeEvent.locationX);
            },
            onPanResponderRelease: (event) => stop(follow(event.nativeEvent.locationX)),
            onPanResponderTerminate: () => stop(null),
        });
    }, [durationMs, enabled, onSeek, progress, width]);

    const thumb = held ? THUMB_HELD : THUMB;
    const travel = Math.max(0, width - thumb);
    const shown = bubbleMs ?? positionMs;
    const fraction = durationMs > 0 ? clamp01(shown / durationMs) : 0;

    // Each `interpolate` is a node attached to `progress`, and nothing detaches
    // it: building one in the render body added two nodes per frame and every
    // later tick had to notify all of them, which is what made the app crawl.
    const fillWidth = useMemo(
        () => progress.interpolate({ inputRange: [0, 1], outputRange: [0, width] }),
        [progress, width],
    );
    const thumbX = useMemo(
        () => progress.interpolate({ inputRange: [0, 1], outputRange: [0, travel] }),
        [progress, travel],
    );

    return (
        <View
            style={styles.wrap}
            testID={testID}
            onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
            accessibilityRole="adjustable"
            accessibilityLabel="Seek"
            accessibilityValue={{ min: 0, max: Math.round(durationMs / 1000), now: Math.round(shown / 1000) }}
            {...responder.panHandlers}
        >
            <View style={styles.track} pointerEvents="none">
                <Animated.View style={[styles.fill, { width: fillWidth }]} />
                <Animated.View
                    style={[
                        styles.thumb,
                        {
                            width: thumb,
                            height: thumb,
                            borderRadius: thumb / 2,
                            top: (4 - thumb) / 2,
                            transform: [{ translateX: thumbX }],
                        },
                    ]}
                />
            </View>
            {bubbleMs !== null ? (
                <View
                    pointerEvents="none"
                    style={[
                        styles.bubble,
                        { left: Math.min(Math.max(0, fraction * width - 30), Math.max(0, width - 60)) },
                    ]}
                >
                    <Text style={styles.bubbleText}>{formatTime(bubbleMs)}</Text>
                </View>
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: { height: TOUCH_H, justifyContent: 'center' },
    track: { height: 4, borderRadius: 2, backgroundColor: '#FFFFFF33' },
    fill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 2, backgroundColor: '#FFFFFF' },
    thumb: { position: 'absolute', left: 0, backgroundColor: '#FFFFFF' },
    bubble: {
        position: 'absolute',
        bottom: TOUCH_H,
        minWidth: 60,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: radius.card - 8,
        backgroundColor: 'rgba(0, 0, 0, 0.75)',
        alignItems: 'center',
    },
    bubbleText: { color: palette.textPrimary, fontSize: 12, fontWeight: weight.semibold },
});
