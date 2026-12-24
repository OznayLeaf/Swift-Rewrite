import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Expo config (architecture.md 3). Native folders are generated (CNG); never
 * edit android/ or ios/ by hand.
 */
export default ({ config }: ConfigContext): ExpoConfig => ({
    ...config,
    name: 'Swift',
    slug: 'swift',
    version: '1.0.6',
    // Portrait is enforced at runtime (7.3); the config stays flexible so the
    // player can rotate into landscape.
    orientation: 'default',
    scheme: 'swift',
    // Phase 10 (architecture.md 20.2): OTA via EAS Update. Fingerprint runtime
    // so an update only reaches builds with matching native code. The channel
    // header covers locally built APKs (EAS profiles set their own channel);
    // SWIFT_UPDATE_CHANNEL=preview npx expo prebuild builds a preview APK.
    runtimeVersion: { policy: 'fingerprint' },
    updates: {
        url: 'https://u.expo.dev/cc570c64-87a9-4f80-bbba-c5af613ac9ce',
        checkAutomatically: 'ON_LOAD',
        fallbackToCacheTimeout: 0,
        requestHeaders: {
            'expo-channel-name': process.env.SWIFT_UPDATE_CHANNEL ?? 'production',
        },
    },
    extra: {
        eas: {
            projectId: 'cc570c64-87a9-4f80-bbba-c5af613ac9ce',
        },
    },
    userInterfaceStyle: 'dark',
    icon: './assets/images/icon.png',
    android: {
        package: 'cc.swift',
        versionCode: 7,
        // Phase 10 (20.4): the in-app APK updater installs a downloaded APK.
        permissions: ['REQUEST_INSTALL_PACKAGES'],
        softwareKeyboardLayoutMode: 'resize',
        predictiveBackGestureEnabled: false,
        // Adaptive, but the plain static icon as the foreground (2026-12-24):
        // full-bleed, cropped by the launcher's icon shape — the same artwork
        // as the browser/PWA icons, filling the shape edge to edge.
        adaptiveIcon: {
            backgroundColor: '#0A0A0C',
            foregroundImage: './assets/images/icon.png',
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
        // Release signing from the gitignored signing.properties (Phase 10, §20.4).
        './plugins/withAndroidSigning',
        // Player for the Phase 0 playback spike (D17); removed with it.
        'react-native-video',
        // Phase 10: EAS Update manifest meta-data from the `updates` block above.
        'expo-updates',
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
        // GitHub Pages project site: the web export lives under
        // /Swift-Rewrite/ (safhaat.github.io/Swift-Rewrite). Local root
        // previews override with SWIFT_BASE_URL= (empty) at export time.
        baseUrl: process.env.SWIFT_BASE_URL ?? '/Swift-Rewrite',
    },
});
