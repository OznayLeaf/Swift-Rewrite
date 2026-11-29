/**
 * The dev-only entry (Phase 0 hardening, housekeeping).
 *
 * Every spike screen lives under `src/dev/` and is reached only from
 * `src/app/App.tsx` behind `if (__DEV__)`. `npm run check:bundles` greps the
 * production web and Android exports for the markers below, so "dev-only" is a
 * measured property of the release bundles rather than a folder name.
 */

import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import HeaderChainScreen from './HeaderChainScreen';
import PlaybackScreen from './PlaybackScreen';
import SpikeScreen from './SpikeScreen';

type Mode = 'spike' | 'playback' | 'chain';

export const DEV_BUNDLE_MARKER = 'swift-dev-only-screen';

export default function DevApp() {
    const insets = useSafeAreaInsets();
    const [mode, setMode] = useState<Mode>('spike');

    return (
        <View style={styles.root}>
            {mode === 'playback' ? <PlaybackScreen /> : mode === 'chain' ? <HeaderChainScreen /> : <SpikeScreen />}
            <View style={[styles.switcher, { paddingBottom: insets.bottom + 16 }]} pointerEvents="box-none">
                <Text style={styles.marker}>{DEV_BUNDLE_MARKER}</Text>
                {(['spike', 'playback', 'chain'] as Mode[]).map((entry) => (
                    <Pressable key={entry} onPress={() => setMode(entry)} style={styles.button}>
                        <Text style={styles.label}>{entry === mode ? `· ${entry}` : entry}</Text>
                    </Pressable>
                ))}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    root: { flex: 1 },
    switcher: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center', gap: 8 },
    marker: { color: '#5A5A64', fontSize: 9, fontFamily: 'monospace' },
    button: {
        backgroundColor: '#16161B',
        borderColor: '#2C2C33',
        borderWidth: 1,
        borderRadius: 999,
        paddingHorizontal: 16,
        height: 36,
        justifyContent: 'center',
    },
    label: { color: '#FFFFFF', fontSize: 13, fontWeight: '600' },
});
