import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Animated, Modal, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { NATIVE_DRIVER, glass, radius, space } from '../theme/tokens';
import { useMotion } from '../theme/useMotion';

export interface AnchorRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface PopoverProps {
    open: boolean;
    onClose: () => void;
    /** Window coordinates of the control it hangs from. */
    anchor: AnchorRect;
    width?: number;
    children: ReactNode;
    /** The card itself, for its width and its bottom edge. */
    cardTestID?: string;
    testID?: string;
}

const GAP = 8;

/**
 * Anchored popover (25.3, 25.5): used instead of a sheet on pointer-fine
 * devices at expanded and large windows. It flips above the anchor when there is
 * no room below, and a transparent scrim closes it on an outside click.
 */
export function Popover({ open, onClose, anchor, width = 360, children, cardTestID, testID }: PopoverProps) {
    const motion = useMotion();
    const { width: windowWidth, height: windowHeight } = useWindowDimensions();
    const [progress] = useState(() => new Animated.Value(0));
    const [mounted, setMounted] = useState(open);
    const [measured, setMeasured] = useState(0);

    if (open && !mounted) setMounted(true);
    // Animations off (F06): no spring to wait for, so unmount in the same render.
    if (!open && mounted && motion.fast === 0) setMounted(false);

    useEffect(() => {
        if (open) {
            if (motion.fast === 0) {
                progress.setValue(1);
                return;
            }
            const animation = Animated.timing(progress, {
                toValue: 1,
                duration: motion.fast,
                useNativeDriver: NATIVE_DRIVER,
            });
            animation.start();
            return () => animation.stop();
        }
        if (!mounted || motion.fast === 0) return;
        const animation = Animated.timing(progress, {
            toValue: 0,
            duration: motion.fast,
            useNativeDriver: NATIVE_DRIVER,
        });
        animation.start(({ finished }) => {
            if (finished) setMounted(false);
        });
        // A reopened popover interrupts this close: stop it so its completion
        // cannot unmount the card the user just reopened.
        return () => animation.stop();
    }, [open, motion.fast, progress, mounted]);

    const swallow = useCallback(() => true, []);

    if (!mounted) return null;

    const below = anchor.y + anchor.height + GAP;
    const fitsBelow = measured === 0 || below + measured <= windowHeight - GAP;
    const top = fitsBelow ? below : Math.max(GAP, anchor.y - GAP - measured);
    const left = Math.max(GAP, Math.min(anchor.x, windowWidth - width - GAP));

    return (
        // A Modal, so the card is positioned against the window: the anchor comes
        // from `measureInWindow`, and an absolutely positioned child inside a page
        // would add that page's own offset on top of it.
        <Modal visible transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
            <View style={StyleSheet.absoluteFill} testID={testID}>
                <Pressable
                    style={StyleSheet.absoluteFill}
                    onPress={onClose}
                    accessibilityLabel="Close"
                    accessibilityRole="button"
                />
                <Animated.View
                    testID={cardTestID}
                    onStartShouldSetResponder={swallow}
                    onLayout={(event) => setMeasured(event.nativeEvent.layout.height)}
                    style={[
                        styles.card,
                        {
                            top,
                            left,
                            width,
                            opacity: progress,
                            transform: [
                                { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [-4, 0] }) },
                                { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.98, 1] }) },
                            ],
                        },
                    ]}
                >
                    {children}
                </Animated.View>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    card: {
        position: 'absolute',
        backgroundColor: glass.sheet,
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: glass.border,
        paddingVertical: space[2],
        shadowColor: '#000000',
        shadowOpacity: 0.4,
        shadowRadius: 24,
        shadowOffset: { width: 0, height: 8 },
        elevation: 12,
        overflow: 'hidden',
    },
});
