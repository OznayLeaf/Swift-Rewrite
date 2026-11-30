import { useEffect, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';

import { NATIVE_DRIVER } from '../theme/tokens';
import { useMotion } from '../theme/useMotion';

export interface SpinnerProps {
    color?: string;
    /** Dot diameter; the reference spinner is 8 px with 7 px gaps. */
    dotSize?: number;
    accessibilityLabel?: string;
}

/**
 * Three dots that light up in sequence (6.3). Driven by one 120 ms timer and an
 * opacity ramp, so it costs nothing per frame and needs no font or rotation.
 */
export function Spinner({ color = '#FFFFFF', dotSize = 8, accessibilityLabel = 'Loading' }: SpinnerProps) {
    const motion = useMotion();
    const [values] = useState(() => [new Animated.Value(1), new Animated.Value(0.22), new Animated.Value(0.22)]);

    useEffect(() => {
        if (motion.fast === 0) return;
        let step = 0;
        const tick = () => {
            values.forEach((value, index) => {
                Animated.timing(value, {
                    toValue: (step + index) % 3 === 0 ? 1 : 0.22,
                    duration: 180,
                    useNativeDriver: NATIVE_DRIVER,
                }).start();
            });
            step = (step + 1) % 3;
        };
        tick();
        const timer = setInterval(tick, 120);
        return () => clearInterval(timer);
    }, [motion.fast, values]);

    useEffect(() => {
        if (motion.fast !== 0) return;
        // Animations off: a static first dot, no timer at all.
        values[0]?.setValue(1);
        values[1]?.setValue(0.22);
        values[2]?.setValue(0.22);
    }, [motion.fast, values]);

    return (
        <View style={styles.row} accessibilityRole="progressbar" accessibilityLabel={accessibilityLabel}>
            {values.map((value, index) => (
                <Animated.View
                    key={index}
                    style={{
                        width: dotSize,
                        height: dotSize,
                        borderRadius: dotSize / 2,
                        backgroundColor: color,
                        opacity: value,
                    }}
                />
            ))}
        </View>
    );
}

const styles = StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: 7 },
});
