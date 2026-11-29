import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Expo config (architecture.md 3). Native folders are generated (CNG); never
 * edit android/ or ios/ by hand.
 */
export default ({ config }: ConfigContext): ExpoConfig => ({
    ...config,
    name: 'Swift',
    slug: 'swift',
    version: '1.0.0',
    // Portrait is enforced at runtime (7.3); the config stays flexible so the
    // player can rotate into landscape.
    orientation: 'default',
    scheme: 'swift',
    userInterfaceStyle: 'dark',
    icon: './assets/images/icon.png',
    android: {
        package: 'cc.swift',
        softwareKeyboardLayoutMode: 'resize',
        predictiveBackGestureEnabled: false,
        adaptiveIcon: {
            backgroundColor: '#0A0A0C',
            foregroundImage: './assets/images/android-icon-foreground.png',
            backgroundImage: './assets/images/android-icon-background.png',
            monochromeImage: './assets/images/android-icon-monochrome.png',
        },
    },
    web: {
        bundler: 'metro',
        output: 'single',
        favicon: './assets/images/favicon.png',
    },
    plugins: [
        // Windows only: newer CMake/ninja so arm64 object paths fit (NOTES.md 4.4).
        './plugins/withAndroidCmakeVersion',
        // Player for the Phase 0 playback spike (D17); removed with it.
        'react-native-video',
        // Phase 1: the blurred backdrop (expo-image) and Inter (expo-font).
        'expo-image',
        'expo-font',
        [
            'expo-splash-screen',
            {
                backgroundColor: '#0A0A0C',
                image: './assets/images/splash-icon.png',
                imageWidth: 76,
            },
        ],
    ],
    experiments: {
        reactCompiler: true,
    },
});
