const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
    expoConfig,
    {
        ignores: ['dist/*', 'node_modules/*', 'core/.vendor/*', 'core/.build/*', 'core/out/*', 'reference/*'],
    },
    {
        // `src/engine/status.ts` reads the measurements Phase 0 wrote
        // (`core/out/providers.*.json`). TypeScript and Metro both resolve a
        // JSON import; the lint resolver needs the extension named.
        files: ['src/**/*.{ts,tsx}'],
        settings: {
            'import/resolver': {
                node: { extensions: ['.js', '.jsx', '.ts', '.tsx', '.json'] },
            },
        },
    },
]);
