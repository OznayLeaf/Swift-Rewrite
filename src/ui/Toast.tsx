import { useEffect, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { create } from 'zustand';

import { NATIVE_DRIVER, font, radius, space, weight } from '../theme/tokens';

interface ToastState {
    message: string;
    /** Bumped on every show, so the same message restarts the clock (6.4). */
    id: number;
    show(message: string): void;
    clear(): void;
}

export const useToast = create<ToastState>((set) => ({
    message: '',
    id: 0,
    show: (message) => set((state) => ({ message, id: state.id + 1 })),
    clear: () => set({ message: '', id: 0 }),
}));

const VISIBLE_MS = 3000;
const FADE_MS = 400;

/** 48 high, 50% black, centred near the top of the content area (6.4, 25.3). */
export function Toast({ insetLeft = 0 }: { insetLeft?: number }) {
    const message = useToast((state) => state.message);
    const id = useToast((state) => state.id);
    const clear = useToast((state) => state.clear);
    const [opacity] = useState(() => new Animated.Value(0));

    useEffect(() => {
        if (!message) return;
        opacity.setValue(1);
        let fade: Animated.CompositeAnimation | null = null;
        const hide = setTimeout(() => {
            fade = Animated.timing(opacity, {
                toValue: 0,
                duration: FADE_MS,
                useNativeDriver: NATIVE_DRIVER,
            });
            fade.start(({ finished }) => {
                // A second toast may have replaced this one during the 400 ms
                // fade; the old fade must not clear the new message.
                if (finished && useToast.getState().id === id) clear();
            });
        }, VISIBLE_MS);
        return () => {
            clearTimeout(hide);
            fade?.stop();
            opacity.stopAnimation();
        };
    }, [id, message, opacity, clear]);

    if (!message) return null;

    return (
        <View pointerEvents="none" style={[styles.wrap, { left: insetLeft }]}>
            <Animated.View
                style={[styles.pill, { opacity }]}
                accessibilityRole="alert"
                accessibilityLiveRegion="polite"
            >
                <Text style={styles.text} numberOfLines={2}>
                    {message}
                </Text>
            </Animated.View>
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: {
        position: 'absolute',
        zIndex: 4,
        top: 96,
        right: 0,
        alignItems: 'center',
        paddingHorizontal: space[4],
    },
    pill: {
        minHeight: 48,
        maxWidth: 420,
        borderRadius: radius.pill,
        backgroundColor: '#00000080',
        paddingHorizontal: space[5],
        paddingVertical: space[3],
        justifyContent: 'center',
    },
    text: { color: '#FFFFFF', fontSize: font.caption, fontWeight: weight.semibold, textAlign: 'center' },
});
