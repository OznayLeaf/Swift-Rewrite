import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
    Animated,
    Modal,
    Platform,
    Pressable,
    StyleSheet,
    Text,
    View,
    useWindowDimensions,
    type ViewStyle,
} from 'react-native';

import { NATIVE_DRIVER, floating, palette, radius, space, weight } from '../theme/tokens';
import { useLayout } from '../theme/layout';
import { useMotion } from '../theme/useMotion';
import { Icon } from './icons';
import { useInsets } from '../platform/insets';

export interface SheetProps {
    open: boolean;
    onClose: () => void;
    title?: string;
    /**
     * `sheet` keeps the reference's bottom edge and size (the compact filter
     * window); `float` is the centred card every other window uses (6.4).
     */
    variant?: 'sheet' | 'float';
    children: ReactNode;
    /** Clearance under the sheet's content: tab bar on pages, insets in the player. */
    bottomClearance?: number;
    maxHeight?: number;
    /** The floating card's width cap (520 unless a window asks for less). */
    maxWidth?: number;
    /** The panel itself, for a measured height or clearance. */
    panelTestID?: string;
    testID?: string;
}

const SPRING_OPEN = { stiffness: 270, damping: 21, mass: 1 };
/** Critically damped: 2 * sqrt(stiffness), so the close never bounces. */
const SPRING_CLOSE = { stiffness: 270, damping: 33, mass: 1 };

/**
 * The window's own frost: it blurs whatever it is over, a real backdrop blur.
 * The web gets it; Android has no backdrop blur without a native module, so
 * the grey surface carries the window there.
 */
const FROST = Platform.OS === 'web' ? ({ backdropFilter: 'blur(32px) saturate(160%)' } as unknown as ViewStyle) : null;

/**
 * The window's lift. RN-Web stopped carrying `shadowRadius` into the CSS blur,
 * so a window there drew a hard black band under its bottom edge; the web gets
 * the CSS `boxShadow` it blurs properly, and native keeps the legacy props.
 */
const LIFT = (Platform.OS === 'web'
    ? { boxShadow: '0 18px 40px rgba(0, 0, 0, 0.5)' }
    : {
          shadowColor: '#000000',
          shadowOpacity: 0.5,
          shadowRadius: 40,
          shadowOffset: { width: 0, height: 18 },
          elevation: 18,
      }) as unknown as ViewStyle;

/** The floating card sits a little higher than the sheet. */
const FLOAT_LIFT = (Platform.OS === 'web'
    ? { boxShadow: '0 24px 48px rgba(0, 0, 0, 0.55)' }
    : { shadowOffset: { width: 0, height: 24 } }) as unknown as ViewStyle;

/**
 * Picker and filter windows (6.4, 14.6, 18).
 *
 * The window is one dark grey card at 75 %, frosted over the page behind it.
 * It outlives its `open` flag so the close animates instead of cutting: the
 * content stays mounted until the spring settles.
 *
 * `float` is the redesigned window: it sits in the middle of the content
 * area and scales with the window — 520 wide at a large window or the width
 * minus 48 at a phone, up to 80 % of the height — and enters with a small
 * spring scale. It renders through a `Modal`, so its dim covers the whole
 * window, navigation included; the card stays over the content area, where
 * the page title is centred. `sheet` keeps the reference's bottom edge and
 * size for the compact filter window, inside the page so the tab bar can sit
 * over its clearance.
 *
 * The window swallows touches on its own padding and gaps, and the dim behind
 * it closes on a tap.
 */
export function Sheet({
    open,
    onClose,
    title,
    variant = 'sheet',
    children,
    bottomClearance,
    maxHeight,
    maxWidth,
    panelTestID,
    testID,
}: SheetProps) {
    const motion = useMotion();
    const insets = useInsets();
    const layout = useLayout();
    const { width: windowWidth, height: windowHeight } = useWindowDimensions();
    const [progress] = useState(() => new Animated.Value(0));
    const [mounted, setMounted] = useState(open);
    // Web fullscreen renders only the fullscreen element's subtree (the
    // player root). A Modal portals outside it, so a menu opened in
    // fullscreen ended up under the video (measured 2026-12-22: panel
    // present, visible, centred — and `insideFullscreen: false`). While
    // fullscreen is active the float window renders inline instead,
    // inside the player root that carries the fullscreen request.
    // Seeded synchronously: flipping into the inline branch after mount
    // remounts the panel and strands its open animation at opacity ~0.
    const [webFullscreen, setWebFullscreen] = useState(
        () => Platform.OS === 'web' && typeof document !== 'undefined' && document.fullscreenElement !== null,
    );
    useEffect(() => {
        if (Platform.OS !== 'web' || typeof document === 'undefined') return undefined;
        const onChange = () => setWebFullscreen(document.fullscreenElement !== null);
        document.addEventListener('fullscreenchange', onChange);
        return () => document.removeEventListener('fullscreenchange', onChange);
    }, []);
    const [height, setHeight] = useState(0);
    const clearance = bottomClearance ?? 82 + insets.bottom;
    const floats = variant === 'float';

    // Dynamically scaled: the card follows the window instead of a fixed width,
    // inside the content area when the sidebar owns 90 px of it.
    const width = Math.min(maxWidth ?? 520, Math.max(260, windowWidth - layout.navWidth - 2 * space[5]));
    const limit = Math.min(720, windowHeight * 0.8);
    const cap = maxHeight === undefined ? limit : Math.min(limit, maxHeight);
    // The sheet ends above the tab bar so the dimmed tab bar stays visible
    // through the window-level dim instead of disappearing under its bottom.
    const sheetCap = Math.min(maxHeight ?? Infinity, windowHeight - clearance - space[3]);

    // Mounting on open is a render-phase adjustment, not a setState in an
    // effect: the React Compiler lint rejects the latter (and it costs a frame).
    if (open && !mounted) setMounted(true);
    // Animations off: unmount in the render that closes.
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
    const scale = progress.interpolate({
        inputRange: [0, 1],
        outputRange: [floats ? 0.94 : 1, 1],
    });
    const dim = progress.interpolate({ inputRange: [0, 1], outputRange: [0, floats ? 0.55 : 0.6] });

    const swallow = useCallback(() => true, []);

    if (!mounted) return null;

    const panel = (
        <Animated.View
            testID={panelTestID}
            onStartShouldSetResponder={swallow}
            style={[
                styles.panel,
                FROST,
                floats ? styles.float : styles.sheet,
                {
                    width: floats ? width : undefined,
                    maxHeight: floats ? cap : sheetCap,
                    bottom: floats ? undefined : clearance,
                    opacity: floats ? progress : 1,
                    transform: floats ? [{ scale }] : [{ translateY }],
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
    );

    const scrim = (
        <Pressable
            style={StyleSheet.absoluteFill}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
        >
            <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.scrim, { opacity: dim }]} />
        </Pressable>
    );

    // Window-level, so the dim covers the navigation and the tab bar too — the
    // page's own scrim stopped at the navigation and left it bright (6.4). The
    // floating card keeps the content area's centre (the title's centre) on a
    // wide window instead of jumping left by half the sidebar.
    const content = (
        <View style={StyleSheet.absoluteFill} testID={testID}>
            {scrim}
            {floats ? (
                <View
                    pointerEvents="box-none"
                    style={[StyleSheet.absoluteFill, styles.centre, { paddingLeft: space[5] + layout.navWidth }]}
                >
                    {panel}
                </View>
            ) : (
                panel
            )}
        </View>
    );

    // In web fullscreen the Modal portal would render outside the
    // fullscreen subtree and stay invisible; the float window (the
    // player's menus) must stay inline inside the fullscreen root.
    if (Platform.OS === 'web' && floats && webFullscreen) return content;

    return (
        <Modal visible transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
            {content}
        </Modal>
    );
}

const styles = StyleSheet.create({
    centre: { alignItems: 'center', justifyContent: 'center', padding: space[5] },
    scrim: { backgroundColor: '#000000' },
    panel: {
        backgroundColor: floating.surface,
        overflow: 'hidden',
        ...LIFT,
    },
    // Same place and size as the reference sheet, above the tab bar: the
    // compact filter window.
    sheet: {
        position: 'absolute',
        left: 0,
        right: 0,
        borderRadius: radius.sheet,
    },
    // The floating window: a card with all four corners.
    float: { borderRadius: radius.hero, ...FLOAT_LIFT },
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
