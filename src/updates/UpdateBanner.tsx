import { StyleSheet, Text, View } from 'react-native';

import { useNav } from '../app/nav';
import { useInsets } from '../platform/insets';
import { font, palette, radius, space, weight } from '../theme/tokens';
import { Pressable } from '../ui/Pressable';
import { useUpdates } from './store';
import { pressUpdateRow } from './useUpdateStatus';

/**
 * The small update prompt (architecture.md 20.3/20.5): one pressable pill
 * above the tab bar offering the tap that applies what's ready — restart
 * for a downloaded OTA or the Settings row for a new APK. Updates apply
 * themselves when safe (useUpdateStatus), so this is the manual fallback.
 * It never shows over the player, so playback is never interrupted.
 */
export function UpdateBanner({ insetLeft = 0, compact = true }: { insetLeft?: number; compact?: boolean }) {
    const insets = useInsets();
    const player = useNav((state) => state.player);
    const otaPhase = useUpdates((state) => state.otaPhase);
    const apkPhase = useUpdates((state) => state.apkPhase);
    const apkVersion = useUpdates((state) => state.apkVersion);

    if (player) return null;

    const isApk = apkPhase === 'available';
    // The service worker now applies itself (useUpdateStatus), so the banner
    // is the manual fallback for a downloaded OTA and the APK offer.
    const message =
        otaPhase === 'ready'
            ? 'Update downloaded — tap to restart'
            : isApk
              ? `New version ${apkVersion ?? ''} available`
              : null;
    if (!message) return null;

    const onPress = () => {
        if (isApk && otaPhase !== 'ready') {
            // The APK itself downloads from Settings, where its progress lives.
            const nav = useNav.getState();
            if (nav.detail) nav.closeDetail();
            nav.setTab('settings');
            return;
        }
        void pressUpdateRow();
    };

    return (
        <View
            pointerEvents="box-none"
            style={[styles.wrap, { left: insetLeft, bottom: insets.bottom + (compact ? 96 : 24) }]}
        >
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={message}
                onPress={onPress}
                testID="update-banner"
                style={({ pressed }) => [styles.pill, pressed && { backgroundColor: '#23232B' }]}
            >
                <Text style={styles.text} numberOfLines={1}>
                    {message}
                </Text>
            </Pressable>
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: {
        position: 'absolute',
        zIndex: 4,
        right: 0,
        alignItems: 'center',
        paddingHorizontal: space[4],
    },
    pill: {
        minHeight: 48,
        maxWidth: 420,
        borderRadius: radius.pill,
        backgroundColor: palette.surfaceElevated,
        borderWidth: 1,
        borderColor: '#FFFFFF24',
        paddingHorizontal: space[5],
        paddingVertical: space[3],
        justifyContent: 'center',
    },
    text: { color: palette.textPrimary, fontSize: font.caption, fontWeight: weight.semibold },
});
