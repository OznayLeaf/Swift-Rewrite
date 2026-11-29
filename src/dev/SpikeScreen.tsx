import { probeLine, runSpike, type SpikeResult } from '../engine/spike';

import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const BG = '#0A0A0C';
const SURFACE = '#16161B';
const TEXT = '#FFFFFF';
const MUTED = '#9C9CA6';
const ACCENT = '#0A84FF';

/**
 * Dev-only: runs the engine feasibility spike on this runtime.
 * Phase 1 replaces this screen with the real shell; it is not in the release
 * bundle (see `src/dev/DevApp.tsx` and `npm run check:bundles`).
 */
export default function SpikeScreen() {
    const insets = useSafeAreaInsets();
    const [busy, setBusy] = useState(false);
    const [progress, setProgress] = useState('idle');
    const [result, setResult] = useState<SpikeResult | null>(null);
    const [error, setError] = useState<string | null>(null);

    const run = useCallback(async () => {
        setBusy(true);
        setError(null);
        setResult(null);
        try {
            const spike = await runSpike(setProgress);
            setResult(spike);
            logJson(JSON.stringify(spike));
        } catch (caught) {
            setError(String((caught as Error)?.message ?? caught));
        } finally {
            setBusy(false);
            setProgress('done');
        }
    }, []);

    return (
        <ScrollView
            style={styles.root}
            contentContainerStyle={[
                styles.content,
                { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 120 },
            ]}
        >
            <Text style={styles.title}>Swift</Text>
            <Text style={styles.subtitle}>Phase 0 · engine feasibility spike</Text>

            <Pressable
                onPress={run}
                disabled={busy}
                style={({ pressed }) => [styles.button, pressed && styles.buttonPressed, busy && styles.buttonDisabled]}
            >
                <Text style={styles.buttonLabel}>{busy ? 'Running…' : 'Run spike'}</Text>
            </Pressable>

            <Text style={styles.status}>{progress}</Text>
            {busy && <ActivityIndicator color={ACCENT} />}
            {error !== null && <Text style={styles.error}>{error}</Text>}

            {result && (
                <View style={styles.block}>
                    <Text style={styles.section}>Summary</Text>
                    <Text style={styles.mono}>
                        {`providers ${result.summary.providers} · with sources ${result.summary.withSources} · best ${
                            result.summary.bestMs ?? '—'
                        } ms`}
                    </Text>
                    <Text
                        style={styles.mono}
                    >{`polyfills installed: ${result.polyfills.installed.join(', ') || 'none'}`}</Text>
                    <Text
                        style={styles.mono}
                    >{`polyfills present: ${result.polyfills.present.join(', ') || 'none'}`}</Text>
                    <Text style={styles.mono}>{`subtle: ${result.subtle.mode}`}</Text>

                    <Text style={styles.section}>Crypto</Text>
                    {result.subtle.benches.map((bench) => (
                        <Text key={bench.name} style={styles.mono}>
                            {`${bench.name}: ${bench.ms} ms ${bench.ok ? '' : `FAILED ${bench.detail}`}`}
                        </Text>
                    ))}

                    <Text style={styles.section}>Request headers</Text>
                    <Text style={styles.mono}>
                        {`custom User-Agent honoured: ${result.headerProbe.honoured ? 'yes' : 'no'}\n`}
                        {`sent: ${result.headerProbe.sentUserAgent}\n`}
                        {`received: ${result.headerProbe.receivedUserAgent ?? '—'}\n`}
                        {`referer: ${result.headerProbe.receivedReferer ?? '—'}`}
                    </Text>

                    {result.titles.map((title) => (
                        <View key={title.id}>
                            <Text style={styles.section}>{title.id}</Text>
                            {title.probes.map((probe) => (
                                <Text key={`${title.id}:${probe.id}`} style={styles.mono}>
                                    {probeLine(probe)}
                                </Text>
                            ))}
                        </View>
                    ))}

                    <Text style={styles.section}>JSON</Text>
                    <Text selectable style={styles.json}>
                        {JSON.stringify(result, null, 2)}
                    </Text>
                    <Text style={styles.hint}>
                        The same JSON is in the Metro log in chunks tagged [spike-json]; on a device it is also in adb
                        logcat.
                    </Text>
                </View>
            )}
        </ScrollView>
    );
}

/** logcat truncates long lines, so the payload is logged in numbered chunks. */
function logJson(json: string): void {
    const size = 3000;
    for (let offset = 0, index = 0; offset < json.length; offset += size, index++) {
        console.log('[spike-json]', index, json.slice(offset, offset + size));
    }
}

const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: BG },
    content: { paddingHorizontal: 20, gap: 12 },
    title: { color: TEXT, fontSize: 34, fontWeight: '700' },
    subtitle: { color: MUTED, fontSize: 13, marginBottom: 8 },
    button: {
        backgroundColor: TEXT,
        height: 48,
        borderRadius: 999,
        alignItems: 'center',
        justifyContent: 'center',
    },
    buttonPressed: { backgroundColor: '#D9D9DE' },
    buttonDisabled: { opacity: 0.5 },
    buttonLabel: { color: '#0A0A0C', fontSize: 15, fontWeight: '600' },
    status: { color: MUTED, fontSize: 13 },
    error: { color: '#FF6B6B', fontSize: 13 },
    block: { gap: 6 },
    section: { color: TEXT, fontSize: 16, fontWeight: '700', marginTop: 12 },
    mono: { color: MUTED, fontSize: 12, fontFamily: 'monospace' },
    json: {
        color: MUTED,
        fontSize: 11,
        fontFamily: 'monospace',
        backgroundColor: SURFACE,
        borderRadius: 12,
        padding: 12,
    },
    hint: { color: MUTED, fontSize: 11, marginTop: 4 },
});
