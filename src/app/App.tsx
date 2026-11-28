import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import PlaybackScreen from '../engine/PlaybackScreen';
import SpikeScreen from '../engine/SpikeScreen';

/**
 * Phase 0 entry. Phase 1 replaces this with the Shell (tabs + overlays).
 *
 * Two spike screens, because the playback spike needs a full-screen player and
 * the engine spike needs a scroll view; Phase 1 deletes both.
 */
export default function App() {
    const [mode, setMode] = useState<'spike' | 'playback'>('spike');

    return (
        <SafeAreaProvider>
            <StatusBar style="light" />
            {mode === 'playback' ? (
                <PlaybackScreen />
            ) : (
                <>
                    <SpikeScreen />
                    <View style={styles.switcher} pointerEvents="box-none">
                        <Pressable onPress={() => setMode('playback')} style={styles.button}>
                            <Text style={styles.label}>Playback spike</Text>
                        </Pressable>
                    </View>
                </>
            )}
        </SafeAreaProvider>
    );
}

const styles = StyleSheet.create({
    switcher: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 24,
        alignItems: 'center',
    },
    button: {
        backgroundColor: '#16161B',
        borderColor: '#2C2C33',
        borderWidth: 1,
        borderRadius: 999,
        paddingHorizontal: 20,
        height: 44,
        justifyContent: 'center',
    },
    label: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
});
