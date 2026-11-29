import { Inter_400Regular, Inter_600SemiBold, Inter_700Bold } from '@expo-google-fonts/inter';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { palette } from '../theme/tokens';
import { boot } from './boot';
import { ErrorBoundary } from './ErrorBoundary';
import { Shell } from './Shell';

/**
 * Root component. Fonts are the only thing between launch and the first paint
 * (7.5): while they load the window is already the canvas colour, so there is no
 * white flash and no splash hold. The Phase 0 spike screens stay in `src/dev/`
 * but are no longer reachable — Phase 1 replaces them with the shell.
 */
export default function App() {
    const [fontsLoaded, fontError] = useFonts({
        Inter_400Regular,
        Inter_600SemiBold,
        Inter_700Bold,
    });

    useEffect(() => {
        boot();
    }, []);

    return (
        <SafeAreaProvider>
            <StatusBar style="light" />
            {fontsLoaded || fontError ? (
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
