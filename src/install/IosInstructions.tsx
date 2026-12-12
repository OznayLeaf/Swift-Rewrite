import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { font, palette, radius, space, weight } from '../theme/tokens';
import { Icon } from '../ui/icons';
import type { InstallBrowser } from './types';

function Step({ number, title, children }: { number: number; title: string; children: ReactNode }) {
    return (
        <View style={styles.step}>
            <View style={styles.stepHead}>
                <View style={styles.badge}>
                    <Text style={styles.badgeText}>{number}</Text>
                </View>
                <Text style={styles.stepTitle}>{title}</Text>
            </View>
            {children}
        </View>
    );
}

/**
 * iOS and iPadOS instructions (architecture.md 27.2). Never pretends a prompt
 * exists: Safari exposes none, so the dialog teaches the Share sheet by showing
 * the controls. Every drawing is an RN view or an SVG glyph, no screenshot.
 */
export function IosInstructions({
    browser = 'safari',
    iosVariant = 'iphone',
}: {
    browser?: InstallBrowser;
    iosVariant?: 'iphone' | 'ipad';
}) {
    const ipad = iosVariant === 'ipad';
    const shareCaption =
        browser === 'safari'
            ? 'Tap the Share button in the toolbar.'
            : 'Tap the Share button in the toolbar of your browser.';

    return (
        <View style={styles.body}>
            <Text style={styles.lead}>Add Swift to your Home Screen for a full-screen, app-like experience.</Text>

            <Step number={1} title="Tap the Share button">
                <Text style={styles.caption}>{shareCaption}</Text>
                <View style={[styles.toolbar, ipad && styles.toolbarIpad]}>
                    <Icon glyph="back" size={17} color={palette.textSecondary} />
                    <Icon glyph="chevronRight" size={17} color={palette.textSecondary} />
                    <View style={styles.shareRing}>
                        <Icon glyph="share" size={18} color={palette.textPrimary} strokeWidth={1.9} />
                    </View>
                    <Icon glyph="bookmark" size={17} color={palette.textSecondary} />
                    <Icon glyph="subtitles" size={18} color={palette.textSecondary} />
                </View>
            </Step>

            <Step number={2} title="Scroll down and tap Add to Home Screen">
                <View style={styles.mockRow}>
                    <Icon glyph="plusSquare" size={20} color={palette.textPrimary} />
                    <Text style={styles.mockLabel}>Add to Home Screen</Text>
                </View>
            </Step>

            <Step number={3} title="Tap Add">
                <View style={styles.addRow}>
                    <View style={styles.addButton}>
                        <Text style={styles.addLabel}>Add</Text>
                    </View>
                </View>
            </Step>

            <Text style={styles.note}>
                Swift opens like a normal app. Your progress and settings stay on this device. Installed apps also keep
                their data more reliably than browser tabs.
            </Text>
        </View>
    );
}

const styles = StyleSheet.create({
    body: { paddingHorizontal: space[4], paddingBottom: space[2], gap: space[5] },
    lead: {
        color: palette.textPrimary,
        fontSize: font.body,
        lineHeight: 22,
        fontFamily: 'Inter_400Regular',
    },
    step: { gap: space[2] },
    stepHead: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
    badge: {
        width: 22,
        height: 22,
        borderRadius: 11,
        backgroundColor: palette.accent,
        alignItems: 'center',
        justifyContent: 'center',
    },
    badgeText: {
        color: '#FFFFFF',
        fontSize: 12,
        fontWeight: weight.bold,
        fontFamily: 'Inter_700Bold',
    },
    stepTitle: {
        flex: 1,
        color: palette.textPrimary,
        fontSize: font.body,
        fontWeight: weight.semibold,
        fontFamily: 'Inter_600SemiBold',
    },
    caption: {
        color: palette.textSecondary,
        fontSize: font.caption,
        lineHeight: 18,
        fontFamily: 'Inter_400Regular',
        marginLeft: 30,
    },
    toolbar: {
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'center',
        gap: space[5],
        paddingHorizontal: space[4],
        paddingVertical: space[2],
        borderRadius: radius.card,
        backgroundColor: palette.surface,
    },
    // iPad's Safari keeps its controls at the top-right (27.2).
    toolbarIpad: { alignSelf: 'flex-end', marginRight: 30 },
    shareRing: {
        width: 34,
        height: 34,
        borderRadius: 17,
        borderWidth: 2,
        borderColor: palette.accent,
        alignItems: 'center',
        justifyContent: 'center',
    },
    mockRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[3],
        minHeight: 50,
        marginLeft: 30,
        paddingHorizontal: space[3],
        borderRadius: radius.card,
        backgroundColor: palette.surface,
        borderWidth: 1,
        borderColor: palette.accent,
    },
    mockLabel: {
        color: palette.textPrimary,
        fontSize: font.body,
        fontWeight: weight.semibold,
        fontFamily: 'Inter_600SemiBold',
    },
    addRow: { alignItems: 'flex-end', marginLeft: 30 },
    addButton: {
        minWidth: 58,
        height: 34,
        paddingHorizontal: space[3],
        borderRadius: radius.pill,
        backgroundColor: palette.accent,
        alignItems: 'center',
        justifyContent: 'center',
    },
    addLabel: {
        color: '#FFFFFF',
        fontSize: font.caption,
        fontWeight: weight.semibold,
        fontFamily: 'Inter_600SemiBold',
    },
    note: {
        color: palette.textSecondary,
        fontSize: 12,
        lineHeight: 17,
        fontFamily: 'Inter_400Regular',
    },
});
