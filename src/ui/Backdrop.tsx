import { useEffect, useRef, useState } from 'react';

import { Animated, Platform, StyleSheet, View, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';

import { NATIVE_DRIVER, palette, scrim } from '../theme/tokens';
import { useMotion } from '../theme/useMotion';

export interface BackdropProps {
    /** Blurred artwork URI (`w300`), or null on an empty page. */
    uri: string | null;
    /** Hidden while the player covers the window (6.5, 7.2). */
    visible?: boolean;
}

const DISSOLVE_MS = 700;

/**
 * The window-wide blurred artwork behind every page (6.5).
 *
 * The new artwork is the base layer and always opaque; the outgoing one sits on
 * top and dissolves away over 700 ms, so a slide change blends its palette into
 * the next instead of cutting. The previous layer is reset to full opacity in one
 * frame before the fade starts — animating that reset is what flashed the old
 * image for a frame in the reference app.
 */
export function Backdrop({ uri, visible = true }: BackdropProps) {
    const motion = useMotion();
    const [previous, setPrevious] = useState<string | null>(null);
    const [fade] = useState(() => new Animated.Value(1));
    const lastUri = useRef<string | null>(uri);

    useEffect(() => {
        if (uri === lastUri.current) return;
        const outgoing = lastUri.current;
        lastUri.current = uri;
        if (!outgoing) {
            setPrevious(null);
            return;
        }
        setPrevious(outgoing);
        fade.setValue(1);
        const duration = motion.slow === 0 ? 0 : DISSOLVE_MS;
        if (duration === 0) {
            setPrevious(null);
            return;
        }
        const animation = Animated.timing(fade, {
            toValue: 0,
            duration,
            useNativeDriver: NATIVE_DRIVER,
        });
        animation.start(({ finished }) => {
            if (finished) setPrevious(null);
        });
        // A second artwork change before this dissolve ends must stop the old
        // fade; otherwise its completion would clear the new outgoing layer.
        return () => animation.stop();
    }, [uri, fade, motion.slow]);

    if (!visible) return null;

    // On web the layer is fixed to the viewport (100dvh) rather than the
    // pinned shell root: when mobile Chrome hides its URL bar the layout
    // viewport grows beyond the pinned height, and this extension fills
    // the exposed strip with artwork instead of dead black (2026-12-24).
    const layerStyle: ViewStyle =
        Platform.OS === 'web'
            ? ({ position: 'fixed', top: 0, left: 0, right: 0, height: '100dvh' } as unknown as ViewStyle)
            : StyleSheet.absoluteFill;
    return (
        <View
            pointerEvents="none"
            style={[layerStyle, styles.layer, { backgroundColor: palette.bg }]}
            testID="backdrop"
        >
            {uri ? (
                // Blur is done by expo-image at decode size (6.5); a full-size
                // backdrop is never decoded just to blur it.
                <Image
                    source={{ uri }}
                    style={StyleSheet.absoluteFill}
                    contentFit="cover"
                    blurRadius={40}
                    cachePolicy="memory-disk"
                    transition={0}
                    accessibilityElementsHidden
                />
            ) : null}
            {previous ? (
                <Animated.Image
                    source={{ uri: previous }}
                    style={[StyleSheet.absoluteFill, { opacity: fade }]}
                    resizeMode="cover"
                    blurRadius={40}
                    accessibilityElementsHidden
                />
            ) : null}
            <LinearGradient
                colors={[scrim.backdrop[0], scrim.backdrop[1], scrim.backdrop[2]]}
                locations={[0, 0.58, 1]}
                style={StyleSheet.absoluteFill}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    layer: { zIndex: 0 },
});
