import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import SpikeScreen from '../engine/SpikeScreen';

/**
 * Phase 0 entry. Phase 1 replaces this with the Shell (tabs + overlays).
 */
export default function App() {
    return (
        <SafeAreaProvider>
            <StatusBar style="light" />
            <SpikeScreen />
        </SafeAreaProvider>
    );
}
