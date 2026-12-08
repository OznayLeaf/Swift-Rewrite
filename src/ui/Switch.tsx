import { useEffect, useState } from 'react';
import { Animated, StyleSheet } from 'react-native';

import { Pressable } from './Pressable';

import { palette, radius } from '../theme/tokens';
import { useMotion } from '../theme/useMotion';

/** 18's switch: a 46 x 28 track with a 22 knob, accent when on. */
const TRACK_W = 46;
const TRACK_H = 28;
const KNOB = 22;
const INSET = 3;

export interface SwitchProps {
    on: boolean;
    onToggle(): void;
    label: string;
    testID?: string;
}

/**
 * The toggle itself, without its row. The whole row is the hit box (25.5: 62 px
 * is far past the 44 px minimum), so the switch only has to draw and announce.
 */
export function Switch({ on, onToggle, label, testID }: SwitchProps) {
    const motion = useMotion();
    const [progress] = useState(() => new Animated.Value(on ? 1 : 0));

    useEffect(() => {
        if (motion.fast === 0) {
            progress.setValue(on ? 1 : 0);
            return;
        }
        Animated.timing(progress, { toValue: on ? 1 : 0, duration: motion.fast, useNativeDriver: false }).start();
    }, [on, motion.fast, progress]);

    return (
        <Pressable
            accessibilityRole="switch"
            accessibilityLabel={label}
            accessibilityState={{ checked: on }}
            aria-checked={on}
            onPress={onToggle}
            // 28 px of track plus 8 px above and below is the 44 px target
            // 25.5 asks for (16's rows are 62, but the switch is the control).
            hitSlop={{ top: 8, bottom: 8 }}
            testID={testID}
            // The row already answers a tap; keeping the switch's own target
            // stops a screen reader's activation from bubbling into it twice.
            style={({ pressed }) => [
                styles.track,
                { backgroundColor: on ? palette.accent : palette.surfaceElevated, opacity: pressed ? 0.85 : 1 },
            ]}
        >
            <Animated.View
                pointerEvents="none"
                style={[
                    styles.knob,
                    {
                        left: progress.interpolate({
                            inputRange: [0, 1],
                            outputRange: [INSET, TRACK_W - KNOB - INSET],
                        }),
                    },
                ]}
            />
        </Pressable>
    );
}

const styles = StyleSheet.create({
    track: {
        width: TRACK_W,
        height: TRACK_H,
        borderRadius: radius.pill,
        justifyContent: 'center',
    },
    knob: {
        position: 'absolute',
        width: KNOB,
        height: KNOB,
        borderRadius: KNOB / 2,
        backgroundColor: '#FFFFFF',
    },
});
