import Constants from 'expo-constants';

/** Version shown in the sidebar footer; comes from app.config.ts. */
export const APP_VERSION: string = Constants.expoConfig?.version ?? '1.0.0';

/** Filled in when the site is deployed (Phase 11). */
export const WEB_ORIGIN = 'https://swift.pages.dev';

/** Filled in when the first release exists (Phase 9). */
export const GITHUB_REPO = '';
