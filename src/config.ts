import Constants from 'expo-constants';
import { Platform } from 'react-native';

/** Version shown in the sidebar footer; comes from app.config.ts. */
export const APP_VERSION: string = Constants.expoConfig?.version ?? '1.0.0';

/**
 * Site identity (architecture.md 4, 28). On the web, `WEB_ORIGIN` is the origin
 * the app is actually served from, so a deploy to any host advertises itself
 * instead of a placeholder that answers with an empty page. The literal is only
 * the non-web fallback. `GITHUB_REPO` is the release source for the PWA's
 * Android APK flow (20.4, 27.3); it is a repository name, never a version or an
 * asset URL.
 */
const runtimeOrigin =
    typeof window !== 'undefined' && typeof window.location?.origin === 'string' ? window.location.origin : '';
export const WEB_ORIGIN = runtimeOrigin || 'https://safhaat.github.io/Swift-Rewrite';
export const GITHUB_REPO = 'safhaat/Swift-Rewrite';

/**
 * 12: the mature filter needs IMDb's parents guide, and that endpoint refuses
 * browser origins (no CORS headers). A TMDb certification cap is no substitute:
 * it also drops films with no US rating and still varies by title, so the web
 * build has no filter at all and lists every title. Android keeps the toggle.
 */
export const canBlockMature = Platform.OS !== 'web';
