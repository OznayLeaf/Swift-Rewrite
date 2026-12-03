import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';

import { NATIVE_DRIVER, glass, palette, radius, space, weight } from '../theme/tokens';
import { useMotion } from '../theme/useMotion';
import { Icon } from './icons';
import { useInsets } from '../platform/insets';

export interface SheetProps {
    open: boolean;
    onClose: () => void;
    title?: string;
    children: ReactNode;
    /** Clearance under the sheet's content: tab bar on pages, insets in the player. */
    bottomClearance?: number;
    maxHeight?: number;
    /** The panel itself, for a measured height or clearance. */
    panelTestID?: string;
    testID?: string;
}

const SPRING_OPEN = { stiffness: 270, damping: 21, mass: 1 };
/** Critically damped: 2 * sqrt(stiffness), so the close never bounces. */
const SPRING_CLOSE = { stiffness: 270, damping: 33, mass: 1 };

/**
 * Shared bottom sheet (6.4). It outlives its `open` flag so the close animates
 * instead of cutting: the content stays mounted until the spring settles. The
 * sheet swallows touches on its own padding and gaps, and the scrim behind it
 * closes on a tap.
 */
export function Sheet({ open, onClose, title, children, bottomClearance, maxHeight, panelTestID, testID }: SheetProps) {
    const motion = useMotion();
    const insets = useInsets();
    const [progress] = useState(() => new Animated.Value(0));
    const [mounted, setMounted] = useState(open);
    const [height, setHeight] = useState(0);
    const clearance = bottomClearance ?? 82 + insets.bottom;

    // Mounting on open is a render-phase adjustment, not a setState in an
    // effect: the React Compiler lint rejects the latter (and it costs a frame).
    if (open && !mounted) setMounted(true);
    // Animations off: unmount in the render that closes, like the popover.
    if (!open && mounted && motion.slow === 0) setMounted(false);

    useEffect(() => {
        if (open) {
            if (motion.slow === 0) {
                progress.setValue(1);
                return;
            }
            const animation = Animated.spring(progress, {
                toValue: 1,
                useNativeDriver: NATIVE_DRIVER,
                ...SPRING_OPEN,
            });
            animation.start();
            return () => animation.stop();
        }
        if (!mounted) return;
        const animation = Animated.spring(progress, {
            toValue: 0,
            useNativeDriver: NATIVE_DRIVER,
            ...SPRING_CLOSE,
        });
        animation.start(({ finished }) => {
            if (finished) setMounted(false);
        });
        // A reopened sheet interrupts this close: stop it so its completion
        // cannot unmount the sheet the user just reopened.
        return () => animation.stop();
    }, [open, motion.slow, progress, mounted]);

    const translateY = progress.interpolate({
        inputRange: [0, 1],
        outputRange: [Math.max(height, 1), 0],
        extrapolate: 'clamp',
    });

    const swallow = useCallback(() => true, []);

    if (!mounted) return null;

    return (
        <View style={StyleSheet.absoluteFill} testID={testID}>
            <Pressable
                style={StyleSheet.absoluteFill}
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel="Close"
            >
                <Animated.View
                    pointerEvents="none"
                    style={[
                        StyleSheet.absoluteFill,
                        styles.scrim,
                        { opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0, 0.6] }) },
                    ]}
                />
            </Pressable>
            <Animated.View
                testID={panelTestID}
                onStartShouldSetResponder={swallow}
                style={[
                    styles.sheet,
                    {
                        maxHeight,
                        paddingBottom: clearance,
                        transform: [{ translateY }],
                    },
                ]}
                onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
                accessibilityViewIsModal
            >
                <View style={styles.header}>
                    <Text style={styles.title} numberOfLines={1}>
                        {title ?? ''}
                    </Text>
                    <Pressable
                        onPress={onClose}
                        accessibilityRole="button"
                        accessibilityLabel="Close"
                        // 25.5: 44 px of touch area around the 30 px control (6.4).
                        hitSlop={7}
                        style={({ pressed }) => [styles.close, pressed && { backgroundColor: palette.surfaceElevated }]}
                    >
                        <Icon glyph="close" size={16} color={palette.textPrimary} strokeWidth={1.9} />
                    </Pressable>
                </View>
                {children}
            </Animated.View>
        </View>
    );
}

const styles = StyleSheet.create({
    scrim: { backgroundColor: '#000000' },
    sheet: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: glass.sheet,
        borderTopLeftRadius: radius.sheet,
        borderTopRightRadius: radius.sheet,
        borderTopWidth: 1,
        borderColor: glass.border,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: space[4],
        paddingTop: space[4],
        paddingBottom: space[2],
        gap: space[3],
    },
    title: { flex: 1, color: palette.textPrimary, fontSize: 17, fontWeight: weight.bold },
    close: {
        width: 30,
        height: 30,
        borderRadius: 15,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: palette.surface,
    },
});
