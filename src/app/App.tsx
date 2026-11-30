import { Inter_400Regular, Inter_600SemiBold, Inter_700Bold } from '@expo-google-fonts/inter';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { kv } from '../storage/kv';
import { palette } from '../theme/tokens';
import { boot } from './boot';
import { ErrorBoundary } from './ErrorBoundary';
import { Shell } from './Shell';

/**
 * Root component. Fonts are the only thing between launch and the first paint
 * (7.5): while they load the window is already the canvas colour, so there is no
 * white flash and no splash hold. The Phase 0 spike screens stay in `src/dev/`
 * but are no longer reachable — Phase 1 replaces them with the shell.
 *
 * The web also waits for `kv.ready` (9.3): IndexedDB opens asynchronously and the
 * stores hydrate behind it, so rendering first would show empty settings and
 * empty shelves for a frame. On Android the promise is already resolved.
 */
export default function App() {
    const [fontsLoaded, fontError] = useFonts({
        Inter_400Regular,
        Inter_600SemiBold,
        Inter_700Bold,
    });

    const [storageReady, setStorageReady] = useState(Platform.OS !== 'web');

    useEffect(() => {
        boot();
    }, []);

    useEffect(() => {
        if (storageReady) return;
        let live = true;
        void kv.ready.then(() => {
            if (live) setStorageReady(true);
        });
        return () => {
            live = false;
        };
    }, [storageReady]);

    return (
        <SafeAreaProvider>
            <StatusBar style="light" />
            {(fontsLoaded || fontError) && storageReady ? (
                <ErrorBoundary label="app">
                    <Shell />
                </ErrorBoundary>
            ) : (
                <View style={styles.blank} />
            )}
        </SafeAreaProvider>
    );
}

const styles = StyleSheet.create({
    blank: { flex: 1, backgroundColor: palette.bg },
});
