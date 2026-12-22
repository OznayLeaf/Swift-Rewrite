/**
 * Release signing for local Gradle builds (architecture.md 20.4: every APK is
 * signed with the same key forever, or Android refuses in-place updates).
 *
 * The keystore and its passwords live outside git: `swift-release.jks` at the
 * project root (*.jks is ignored) and `signing.properties` beside it (gitignored;
 * keys SWIFT_RELEASE_STORE_FILE / _STORE_PASSWORD / _KEY_ALIAS / _KEY_PASSWORD).
 * This plugin copies those four values into the generated gradle.properties and
 * points the release build type at a `release` signing config that reads them.
 *
 * Without signing.properties (CI, a fresh clone, EAS builds with their own
 * credentials) nothing is injected and release falls back to the template's
 * debug signing — fine for throwaway builds, never for a published APK.
 * Back the keystore up somewhere off this machine; losing it means no update
 * can ever install over a published build.
 */
const fs = require('node:fs');
const path = require('node:path');
const { withAppBuildGradle, withGradleProperties } = require('expo/config-plugins');

const KEYS = [
    'SWIFT_RELEASE_STORE_FILE',
    'SWIFT_RELEASE_STORE_PASSWORD',
    'SWIFT_RELEASE_KEY_ALIAS',
    'SWIFT_RELEASE_KEY_PASSWORD',
];

function readSigningProperties(projectRoot) {
    const file = path.join(projectRoot, 'signing.properties');
    if (!fs.existsSync(file)) return null;
    const values = {};
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
        const match = /^([^#=\s][^=]*)=(.*)$/.exec(line.trim());
        if (match && KEYS.includes(match[1])) values[match[1]] = match[2].trim();
    }
    return KEYS.every((key) => values[key]) ? values : null;
}

module.exports = function withAndroidSigning(config) {
    const projectRoot = config._internal?.projectRoot ?? process.cwd();
    const signing = readSigningProperties(projectRoot);
    if (!signing) return config;

    config = withGradleProperties(config, (gradleProperties) => {
        for (const key of KEYS) {
            const existing = gradleProperties.modResults.find(
                (item) => item.type === 'property' && item.key === key,
            );
            if (existing) {
                existing.value = signing[key];
            } else {
                gradleProperties.modResults.push({ type: 'property', key, value: signing[key] });
            }
        }
        return gradleProperties;
    });

    return withAppBuildGradle(config, (appBuildGradle) => {
        let contents = appBuildGradle.modResults.language === 'groovy' ? appBuildGradle.modResults.contents : null;
        if (!contents || !contents.includes('signingConfigs {')) return appBuildGradle;

        const releaseConfig = [
            '        release {',
            "            storeFile file(findProperty('SWIFT_RELEASE_STORE_FILE'))",
            "            storePassword findProperty('SWIFT_RELEASE_STORE_PASSWORD')",
            "            keyAlias findProperty('SWIFT_RELEASE_KEY_ALIAS')",
            "            keyPassword findProperty('SWIFT_RELEASE_KEY_PASSWORD')",
            '        }',
        ].join('\n');
        contents = contents.replace('    signingConfigs {', `    signingConfigs {\n${releaseConfig}`);

        // Point only the release build type (the second occurrence) at it.
        const marker = 'signingConfig signingConfigs.debug';
        const first = contents.indexOf(marker);
        const second = first === -1 ? -1 : contents.indexOf(marker, first + marker.length);
        if (second !== -1) {
            contents =
                contents.slice(0, second) +
                'signingConfig signingConfigs.release' +
                contents.slice(second + marker.length);
        }

        appBuildGradle.modResults.contents = contents;
        return appBuildGradle;
    });
};
