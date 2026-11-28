/**
 * Windows long-path fix for the Android native build (NOTES.md 4.4).
 *
 * The New Architecture compiles C++ for every autolinked library. On Windows the
 * generated object paths live under android/app/.cxx/<variant>/<hash>/<abi>/ and
 * the longest of them — react-native-gesture-handler's codegen surface at 211
 * characters relative — reaches 260 characters from `D:\sr`, one over the limit.
 *
 * The error comes from ninja, not from CMake: the AGP default (the SDK's CMake
 * 3.22.1 package) bundles ninja 1.10.2, which is not long-path aware. CMake
 * 3.31.6 ships ninja 1.12.1, which is.
 *
 * The Expo root-project Gradle plugin reads the `android.cmakeVersion` property
 * and applies it to every module, so pinning it in gradle.properties is enough —
 * no build.gradle patching, no new dependency. Windows only: the 260-character
 * limit does not exist on macOS/Linux, and pinning the version there would
 * require a package those machines do not need.
 *
 * Requires: sdkmanager "cmake;3.31.6" (and Windows LongPathsEnabled=1, already
 * the default on Windows 11). Documented in README.md.
 */
const { withGradleProperties } = require('expo/config-plugins');

const CMAKE_VERSION = '3.31.6';

module.exports = function withAndroidCmakeVersion(config) {
    if (process.platform !== 'win32') return config;

    return withGradleProperties(config, (gradleProperties) => {
        const existing = gradleProperties.modResults.find(
            (item) => item.type === 'property' && item.key === 'android.cmakeVersion',
        );
        if (existing) {
            existing.value = CMAKE_VERSION;
        } else {
            gradleProperties.modResults.push({
                type: 'property',
                key: 'android.cmakeVersion',
                value: CMAKE_VERSION,
            });
        }
        return gradleProperties;
    });
};

module.exports.CMAKE_VERSION = CMAKE_VERSION;
