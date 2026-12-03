import { useEffect, useRef, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { Layout } from '../theme/layout';
import { glass, palette, radius, space, weight } from '../theme/tokens';
import { useToast } from '../ui/Toast';
import { RoundButton } from '../ui/RoundButton';
import { Pill } from '../ui/Pill';
import { CORE_HASH, allowedProviders, enginePlatform, labJson, providers } from './status';
import { resolve } from './runtime';

/**
 * The hidden Engine Lab (architecture.md 16.6), opened by tapping the Settings
 * version line seven times. It lists every provider with the status Phase 0's
 * capability measurements gave it on this platform and the measured valid-source
 * count, and copies the same JSON. Phase 7 adds the live test run and the
 * per-provider timings to this screen; the measured matrix is already the part
 * needed to decide an allowlist change.
 */
export function EngineLab({ layout, onClose }: { layout: Layout; onClose(): void }) {
    const toast = useToast((state) => state.show);
    const [rows] = useState(providers);
    const [allowed] = useState(allowedProviders);
    const platform = enginePlatform();
    const [running, setRunning] = useState(false);
    const [liveResult, setLiveResult] = useState<string | null>(null);
    const request = useRef<AbortController | null>(null);

    // Closing the Lab must cancel the test and stop it writing to a page that
    // is no longer mounted. The controller is recreated on mount because a
    // development StrictMode pass runs this cleanup without unmounting.
    useEffect(() => {
        const controller = new AbortController();
        request.current = controller;
        return () => {
            controller.abort();
            if (request.current === controller) request.current = null;
        };
    }, []);

    const runLive = async () => {
        const controller = request.current;
        if (!controller || running) return;
        setRunning(true);
        setLiveResult(null);
        try {
            const result = await resolve({ kind: 'movie', id: 550 }, { signal: controller.signal });
            if (controller.signal.aborted) return;
            setLiveResult(`${result.sources.length} ranked source(s) · ${result.subtitles.length} subtitle(s)`);
        } catch (error) {
            if (controller.signal.aborted) return;
            setLiveResult(`Failed: ${error instanceof Error ? error.message : String(error)}`);
        } finally {
            if (!controller.signal.aborted) setRunning(false);
        }
    };

    const copy = () => {
        if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !navigator.clipboard) {
            toast('Copy is available in the browser.');
            return;
        }
        void navigator.clipboard.writeText(labJson()).then(
            () => toast('Matrix copied'),
            () => toast('Could not copy the matrix.'),
        );
    };

    return (
        <View style={[styles.root, { paddingTop: layout.safe.top + space[3] }]} testID="engine-lab">
            <View style={[styles.header, { paddingHorizontal: layout.gutter }]}>
                <RoundButton glyph="back" diameter={40} iconSize={18} accessibilityLabel="Back" onPress={onClose} />
                <Text style={styles.title}>Engine Lab</Text>
            </View>

            <ScrollView contentContainerStyle={[styles.body, { paddingHorizontal: layout.gutter }]}>
                <View style={styles.summary}>
                    <Text style={styles.summaryTitle}>
                        {platform} · {allowed.length} of {rows.length} providers allowed
                    </Text>
                    <Text style={styles.summaryLine}>
                        Core {CORE_HASH} · measured {rows.length} adapters
                    </Text>
                    <Text style={styles.summaryNote}>
                        Statuses are the measured capability matrix; the engine runtime is wired (Phase 7).
                    </Text>
                </View>

                <View style={styles.list}>
                    {rows.map((provider) => (
                        <View key={provider.id} style={styles.row} testID={`lab-${provider.id}`}>
                            <View style={styles.rowText}>
                                <Text style={styles.rowName} numberOfLines={1}>
                                    {provider.name}
                                </Text>
                                <Text style={styles.rowMeta}>
                                    {provider.status} · {provider.validSources} valid source(s)
                                </Text>
                            </View>
                            {allowed.includes(provider.id) ? <Text style={styles.allowed}>Allowed</Text> : null}
                        </View>
                    ))}
                </View>

                <Pill
                    label={running ? 'Running…' : 'Run live test'}
                    variant="secondary"
                    onPress={() => void runLive()}
                    testID="lab-run"
                />
                {liveResult ? <Text style={styles.summaryLine}>{liveResult}</Text> : null}
                {Platform.OS === 'web' ? (
                    <Pill label="Copy JSON" variant="secondary" onPress={copy} testID="lab-copy" />
                ) : null}
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: palette.bg },
    header: { flexDirection: 'row', alignItems: 'center', gap: space[3], height: 48 },
    title: {
        color: palette.textPrimary,
        fontSize: 22,
        fontWeight: weight.bold,
        fontFamily: 'Inter_700Bold',
    },
    body: { paddingTop: space[4], paddingBottom: space[6], gap: space[4] },
    summary: {
        borderRadius: radius.card,
        backgroundColor: palette.surface,
        borderWidth: 1,
        borderColor: glass.border,
        padding: space[4],
        gap: space[1],
    },
    summaryTitle: {
        color: palette.textPrimary,
        fontSize: 15,
        fontWeight: weight.semibold,
        fontFamily: 'Inter_600SemiBold',
    },
    summaryLine: { color: palette.textSecondary, fontSize: 12 },
    summaryNote: { color: palette.textSecondary, fontSize: 12, marginTop: space[2] },
    list: {
        borderRadius: radius.card,
        backgroundColor: palette.surface,
        borderWidth: 1,
        borderColor: glass.border,
        overflow: 'hidden',
    },
    row: {
        minHeight: 56,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[3],
        paddingHorizontal: space[4],
    },
    rowText: { flex: 1, paddingVertical: space[2] },
    rowName: { color: palette.textPrimary, fontSize: 15, fontWeight: weight.semibold, fontFamily: 'Inter_600SemiBold' },
    rowMeta: { color: palette.textSecondary, fontSize: 12, marginTop: 2 },
    allowed: { color: palette.accent, fontSize: 12, fontWeight: weight.semibold, fontFamily: 'Inter_600SemiBold' },
});
