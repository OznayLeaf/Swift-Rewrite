import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';

import { useNav } from '../app/nav';
import { apkClient } from './apk';
import { otaClient } from './ota';
import { useUpdates } from './store';
import { applySwUpdate, checkSwForUpdate, initSwUpdates } from './swUpdate';

/**
 * Update orchestration (architecture.md 20.3/20.5): a launch check, a
 * foreground re-check throttled to six hours, and the Settings row's one tap
 * doing the right thing for whichever path has something to apply. Nothing
 * here ever reloads over the player, and every failure lands in the store as
 * an `error` phase instead of an alert.
 *
 * Updates apply themselves (2026-12-24): a downloaded OTA reloads as soon as
 * it is ready and the player is closed; a waiting service worker takes over
 * the same way. The manual paths (Settings tap, banner) stay as fallbacks,
 * and the APK installer always needs its own tap + the system's confirm.
 */

const RECHECK_MS = 6 * 60 * 60 * 1000;

let initialized = false;
let otaAutoAttempted = false;
let swAutoAttempted = false;

/** Reload into a downloaded OTA when it is safe: ready, and no player open. */
async function maybeAutoApplyOta(): Promise<void> {
    if (otaAutoAttempted) return;
    if (useUpdates.getState().otaPhase !== 'ready') return;
    if (useNav.getState().player) return;
    otaAutoAttempted = true;
    const applied = await otaClient.reload();
    if (!applied) otaAutoAttempted = false;
}

/** Let a waiting service worker take over when it is safe (same rule). */
function maybeAutoApplySw(): void {
    if (swAutoAttempted || !useUpdates.getState().swWaiting) return;
    if (useNav.getState().player) return;
    swAutoAttempted = true;
    setTimeout(() => {
        if (useNav.getState().player) {
            swAutoAttempted = false;
            return;
        }
        applySwUpdate();
    }, 800);
}

/** One full check round across the paths this platform has. Never throws. */
export async function checkForUpdatesNow(force: boolean): Promise<void> {
    const state = useUpdates.getState();
    if (!force && state.lastCheckedAt > 0 && Date.now() - state.lastCheckedAt < RECHECK_MS) return;

    state.patch({
        otaPhase: otaClient.supported ? 'checking' : 'unsupported',
        apkPhase: apkClient.supported ? 'checking' : 'unsupported',
    });
    try {
        const [otaPhase, apk] = await Promise.all([otaClient.checkAndDownload(), apkClient.check()]);
        useUpdates.getState().patch({
            otaPhase,
            apkPhase: apk.available ? 'available' : apkClient.supported ? 'upToDate' : 'unsupported',
            apkVersion: apk.version,
            apkUrl: apk.url,
            apkName: apk.name,
            apkProgress: 0,
            lastCheckedAt: Date.now(),
        });
        if (otaPhase !== 'ready') otaAutoAttempted = false;
        else void maybeAutoApplyOta();
    } catch {
        useUpdates.getState().patch({ otaPhase: 'error', apkPhase: 'error', lastCheckedAt: Date.now() });
    }
    if (Platform.OS === 'web') checkSwForUpdate();
}

/** The Settings row tap (20.3): apply what's ready, install what's offered, else re-check. */
export async function pressUpdateRow(): Promise<void> {
    const state = useUpdates.getState();

    if (state.swWaiting) {
        applySwUpdate();
        return;
    }
    if (state.otaPhase === 'ready') {
        // Never reload over the player or a loading title (20.3).
        if (useNav.getState().player) return;
        await otaClient.reload();
        return;
    }
    if (state.apkPhase === 'available' && state.apkUrl) {
        state.patch({ apkPhase: 'downloading', apkProgress: 0 });
        const opened = await apkClient.downloadAndInstall(
            state.apkUrl,
            state.apkName ?? 'swift-update.apk',
            (fraction) => {
                useUpdates.getState().patch({ apkProgress: fraction });
            },
        );
        useUpdates.getState().patch({ apkPhase: opened ? 'installing' : 'error', apkProgress: opened ? 1 : 0 });
        return;
    }
    if (state.apkPhase === 'downloading' || state.otaPhase === 'checking' || state.apkPhase === 'checking') return;
    await checkForUpdatesNow(true);
}

/** Wire the launch + foreground checks once (called from Shell). */
export function initUpdates(): void {
    if (initialized) return;
    initialized = true;

    // Deferred auto-applies fire when the player closes.
    useNav.subscribe((state, prev) => {
        if (prev.player && !state.player) {
            void maybeAutoApplyOta();
            maybeAutoApplySw();
        }
    });

    if (Platform.OS === 'web') {
        initSwUpdates(() => {
            useUpdates.getState().patch({ swWaiting: true });
            maybeAutoApplySw();
        });
        if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', () => {
                if (document.visibilityState === 'visible') checkSwForUpdate();
            });
        }
    } else {
        AppState.addEventListener('change', (next) => {
            if (next !== 'active') return;
            // Returning from the system installer: recheck unthrottled so a
            // just-installed build stops offering itself (2026-12-24).
            const phase = useUpdates.getState().apkPhase;
            void checkForUpdatesNow(phase === 'installing' || phase === 'available');
        });
    }
    void checkForUpdatesNow(true);
}

/** Shell mounts this once; Settings reads the same store directly. */
export function useUpdateStatus(): void {
    useEffect(() => {
        initUpdates();
    }, []);
}
