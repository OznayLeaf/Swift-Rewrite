import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, type StyleProp, type ViewStyle } from 'react-native';

import { NATIVE_DRIVER } from '../theme/tokens';
import { useMotion } from '../theme/useMotion';

export interface RevealProps {
    children: ReactNode;
    style?: StyleProp<ViewStyle>;
    /** Stagger for a row of cards; 0 for a single item. */
    delayMs?: number;
    testID?: string;
}

/**
 * One-shot fade-and-lift (6.4): opacity 0 to 1 and translateY 8 to 0 over
 * `motion.slow`, ease-out, **once**. It never re-arms on a re-render, scroll or a
 * data refresh — the reference app repainted at 60 fps because it did.
 */
export function Reveal({ children, style, delayMs = 0, testID }: RevealProps) {
    const motion = useMotion();
    // `useState(() => new Animated.Value(0))`, not `useRef(...).current`: the React
    // Compiler is on (app.config.ts) and reading a ref during render is an error.
    const [progress] = useState(() => new Animated.Value(0));
    const started = useRef(false);

    useEffect(() => {
        if (started.current) return;
        started.current = true;
        if (motion.slow === 0) {
            progress.setValue(1);
            return;
        }
        Animated.timing(progress, {
            toValue: 1,
            duration: motion.slow,
            delay: delayMs,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: NATIVE_DRIVER,
        }).start();
    }, [delayMs, motion.slow, progress]);

    return (
        <Animated.View
            testID={testID}
            style={[
                style,
                {
                    opacity: progress,
                    transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }],
                },
            ]}
        >
            {children}
        </Animated.View>
    );
}
