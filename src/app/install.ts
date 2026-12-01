import type { InstallPrompt } from './install.types';

/**
 * Android has no in-app install offer: the app either is installed or is a
 * development build, so the header keeps only Search (13.1: "only when
 * applicable", F10).
 */
export function useInstallPrompt(): InstallPrompt | null {
    return null;
}
