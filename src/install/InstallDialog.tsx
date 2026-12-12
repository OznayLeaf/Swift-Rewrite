import { StyleSheet, Text, View } from 'react-native';

import { font, palette, radius, space, weight } from '../theme/tokens';
import { useLayout } from '../theme/layout';
import { Icon } from '../ui/icons';
import { Pressable } from '../ui/Pressable';
import { Sheet } from '../ui/Sheet';
import { useHover } from '../ui/useHover';
import { triggerDownload } from './apkDownload';
import { installErrorCopy } from './copy';
import { IosInstructions } from './IosInstructions';
import type { InstallApi } from './types';

function PrimaryPill({ label, onPress }: { label: string; onPress(): void }) {
    const hover = useHover();
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={onPress}
            onHoverIn={hover.onHoverIn}
            onHoverOut={hover.onHoverOut}
            style={({ pressed }) => [styles.primary, { backgroundColor: pressed ? '#D9D9DE' : '#FFFFFF' }]}
        >
            <Text style={styles.primaryLabel}>{label}</Text>
        </Pressable>
    );
}

function SecondaryPill({ label, onPress }: { label: string; onPress(): void }) {
    const hover = useHover();
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={onPress}
            onHoverIn={hover.onHoverIn}
            onHoverOut={hover.onHoverOut}
            style={({ pressed }) => [
                styles.secondary,
                { backgroundColor: pressed || hover.hovered ? palette.surfaceElevated : palette.surface },
            ]}
        >
            <Text style={styles.secondaryLabel}>{label}</Text>
        </Pressable>
    );
}

function ManualInstructions() {
    return (
        <View style={styles.body}>
            <Text style={styles.lead}>This browser does not offer an in-app install prompt.</Text>
            <View style={styles.manualRow}>
                <View style={styles.manualBadge}>
                    <Text style={styles.manualBadgeText}>1</Text>
                </View>
                <View style={styles.manualText}>
                    <Text style={styles.manualTitle}>Open the browser menu</Text>
                    <Text style={styles.manualCaption}>Use the menu button in the toolbar.</Text>
                </View>
            </View>
            <View style={styles.manualRow}>
                <View style={styles.manualBadge}>
                    <Text style={styles.manualBadgeText}>2</Text>
                </View>
                <View style={styles.manualText}>
                    <Text style={styles.manualTitle}>Choose Install Swift</Text>
                    <Text style={styles.manualCaption}>
                        Chrome and Edge call it Install Swift. Safari calls it Add to Home Screen.
                    </Text>
                </View>
            </View>
            <Text style={styles.note}>Swift then opens in its own window, like an app.</Text>
        </View>
    );
}

function ErrorBody({ install }: { install: InstallApi }) {
    const url = install.url;
    return (
        <View style={styles.body}>
            <View style={styles.errorHead}>
                <View style={styles.errorIcon}>
                    <Icon glyph="download" size={20} color={palette.textPrimary} />
                </View>
                <Text style={styles.errorText}>{installErrorCopy(install.error)}</Text>
            </View>
            <View style={styles.actions}>
                {url ? (
                    <SecondaryPill
                        label="Download"
                        onPress={() => {
                            triggerDownload(url, 'swift.apk');
                        }}
                    />
                ) : null}
                <PrimaryPill
                    label="Retry"
                    onPress={() => {
                        install.dismiss();
                        void install.start();
                    }}
                />
            </View>
        </View>
    );
}

/**
 * The install windows (architecture.md 27.2-27.4): a bottom sheet on compact and
 * a centred card elsewhere. One `Sheet` stays mounted through the close
 * animation; only its contents change with the state machine.
 */
export function InstallDialog({ install }: { install: InstallApi }) {
    const layout = useLayout();
    const error = install.state === 'error';
    const open = install.state === 'instructions' || error;

    return (
        <Sheet
            open={open}
            onClose={install.dismiss}
            title="Install Swift"
            variant={layout.isCompact ? 'sheet' : 'float'}
            maxWidth={420}
            testID="install-dialog"
            panelTestID="install-dialog-panel"
        >
            {error ? (
                <ErrorBody install={install} />
            ) : install.kind === 'ios-instructions' ? (
                <IosInstructions
                    {...(install.browser === undefined ? {} : { browser: install.browser })}
                    {...(install.iosVariant === undefined ? {} : { iosVariant: install.iosVariant })}
                />
            ) : (
                <ManualInstructions />
            )}
            {error ? null : (
                <View style={styles.footer}>
                    <PrimaryPill label="Got it" onPress={install.dismiss} />
                </View>
            )}
        </Sheet>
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
    footer: { padding: space[4], paddingTop: space[2] },
    primary: {
        height: 48,
        borderRadius: radius.pill,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: space[5],
    },
    primaryLabel: {
        color: '#0A0A0C',
        fontSize: font.body,
        fontWeight: weight.semibold,
        fontFamily: 'Inter_600SemiBold',
    },
    secondary: {
        height: 48,
        borderRadius: radius.pill,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: space[5],
    },
    secondaryLabel: {
        color: palette.textPrimary,
        fontSize: font.body,
        fontWeight: weight.semibold,
        fontFamily: 'Inter_600SemiBold',
    },
    actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: space[3] },
    manualRow: { flexDirection: 'row', gap: space[3], alignItems: 'flex-start' },
    manualBadge: {
        width: 22,
        height: 22,
        borderRadius: 11,
        backgroundColor: palette.surfaceElevated,
        alignItems: 'center',
        justifyContent: 'center',
        marginTop: 1,
    },
    manualBadgeText: {
        color: palette.textPrimary,
        fontSize: 12,
        fontWeight: weight.bold,
        fontFamily: 'Inter_700Bold',
    },
    manualText: { flex: 1, gap: 2 },
    manualTitle: {
        color: palette.textPrimary,
        fontSize: font.body,
        fontWeight: weight.semibold,
        fontFamily: 'Inter_600SemiBold',
    },
    manualCaption: { color: palette.textSecondary, fontSize: font.caption, lineHeight: 18 },
    note: { color: palette.textSecondary, fontSize: 12, lineHeight: 17, fontFamily: 'Inter_400Regular' },
    errorHead: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
    errorIcon: {
        width: 40,
        height: 40,
        borderRadius: 20,
        backgroundColor: palette.surface,
        alignItems: 'center',
        justifyContent: 'center',
    },
    errorText: { flex: 1, color: palette.textPrimary, fontSize: font.body, lineHeight: 22 },
});
