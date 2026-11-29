/**
 * Jest, extending `jest-expo`'s preset instead of repeating it.
 *
 * Three additions, each for a measured reason:
 *   - `.mjs` goes through the same babel transform as `.ts`, because
 *     `core/audit.mjs` is an ES module the tests import directly;
 *   - `@noble/*` and `hls.js` are transformed: both ship ESM, and the crypto tests
 *     exercise the exact shim that runs on Hermes;
 *   - a relative `.js` specifier resolves without the extension, so a `.ts` test can
 *     import `../core/adapters/http.js` the way the bundle does.
 */
const preset = require('jest-expo/jest-preset');

const babelTransform = preset.transform['\\.[jt]sx?$'];

module.exports = {
    ...preset,
    testMatch: ['**/__tests__/**/*.test.ts'],
    modulePathIgnorePatterns: ['<rootDir>/reference/'],
    moduleNameMapper: {
        '^(\\.\\.?/.*)\\.js$': '$1',
    },
    transform: {
        ...preset.transform,
        '^.+\\.mjs$': babelTransform,
    },
    transformIgnorePatterns: [
        '/node_modules/(?!(.pnpm|react-native|@react-native|@react-native-community|expo|@expo|@expo-google-fonts|react-navigation|@react-navigation|@sentry/react-native|native-base|standard-navigation|@noble|hls\\.js))',
        '/node_modules/react-native-reanimated/plugin/',
        '/node_modules/@react-native/babel-preset/',
    ],
};
