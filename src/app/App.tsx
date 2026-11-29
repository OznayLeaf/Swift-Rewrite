import { StatusBar } from 'expo-status-bar';
import type { ComponentType } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

/**
 * Root component. Phase 1 replaces this placeholder with the Shell (tabs +
 * overlays); the Phase 0 spike screens are dev-only and reached from
 * `src/dev/DevApp.tsx` through the `__DEV__` branch below (NOTES §4.9).
 */
function Placeholder() {
    return (
        <View style={styles.root}>
            <Text style={styles.title}>Swift</Text>
            <Text style={styles.line}>Phase 0 complete · see NOTES.md</Text>
        </View>
    );
}

export default function App() {
    // Dev-only boundary: the require is inside a branch that the production
    // transform evaluates to `false`, so the spike screens are not part of a
    // release bundle. `npm run check:bundles` verifies that claim on the real
    // web and Android exports instead of trusting it.
    if (__DEV__) {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const DevApp = require('../dev/DevApp').default as ComponentType;
        return (
            <SafeAreaProvider>
                <StatusBar style="light" />
                <DevApp />
            </SafeAreaProvider>
        );
    }

    return (
        <SafeAreaProvider>
            <StatusBar style="light" />
            <Placeholder />
        </SafeAreaProvider>
    );
}

const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: '#0A0A0C', alignItems: 'center', justifyContent: 'center', gap: 8 },
    title: { color: '#FFFFFF', fontSize: 34, fontWeight: '700' },
    line: { color: '#9C9CA6', fontSize: 13 },
});
