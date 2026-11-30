import Constants from 'expo-constants';

/** Version shown in the sidebar footer; comes from app.config.ts. */
export const APP_VERSION: string = Constants.expoConfig?.version ?? '1.0.0';

/**
 * Placeholders required by architecture.md 4. Phase 11 fills WEB_ORIGIN when the
 * site is deployed; Phase 9 fills GITHUB_REPO when the first release exists.
 * They are referenced from that phase on, so neither is dead config.
 */
export const WEB_ORIGIN = 'https://swift.pages.dev';
export const GITHUB_REPO = '';
