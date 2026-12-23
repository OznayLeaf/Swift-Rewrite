import { create } from 'zustand';

/**
 * Update status shared by the Settings row and the Shell banner
 * (architecture.md 20.3/20.5). One store for all three paths — EAS OTA,
 * GitHub APK, web service worker — so each surface reads the same state.
 * Platform modules write it; components only read and call the actions in
 * `useUpdateStatus.ts`.
 */

export type OtaPhase = 'idle' | 'checking' | 'downloading' | 'ready' | 'upToDate' | 'error' | 'unsupported';
export type ApkPhase =
    'idle' | 'checking' | 'available' | 'downloading' | 'installing' | 'upToDate' | 'error' | 'unsupported';

export interface UpdatesState {
    otaPhase: OtaPhase;
    apkPhase: ApkPhase;
    /** Newer GitHub release version when `apkPhase === 'available'`. */
    apkVersion: string | null;
    apkUrl: string | null;
    apkName: string | null;
    /** 0..1 while an APK downloads. */
    apkProgress: number;
    /** A new service worker is waiting (web only). */
    swWaiting: boolean;
    /** Epoch ms of the last completed check round, for the 6 h throttle (20.3). */
    lastCheckedAt: number;
    patch(partial: Partial<Omit<UpdatesState, 'patch'>>): void;
}

export const useUpdates = create<UpdatesState>((set) => ({
    otaPhase: 'idle',
    apkPhase: 'idle',
    apkVersion: null,
    apkUrl: null,
    apkName: null,
    apkProgress: 0,
    swWaiting: false,
    lastCheckedAt: 0,
    patch: (partial) => set(partial),
}));

/** What the Settings "App updates" row shows for a given state. Pure, tested. */
export function updateRowLabel(
    state: Pick<UpdatesState, 'otaPhase' | 'apkPhase' | 'apkVersion' | 'apkProgress' | 'swWaiting'>,
    appVersion: string,
): string {
    if (state.swWaiting) return 'Update ready';
    if (state.otaPhase === 'ready') return 'Restart to apply';
    if (state.apkPhase === 'available' && state.apkVersion) return `New version ${state.apkVersion}`;
    if (state.apkPhase === 'downloading') return `Downloading ${Math.round(state.apkProgress * 100)}%`;
    if (state.apkPhase === 'installing') return 'Opening installer…';
    if (state.otaPhase === 'downloading') return 'Downloading update…';
    if (state.otaPhase === 'checking' || state.apkPhase === 'checking') return 'Checking…';
    if (state.otaPhase === 'error' || state.apkPhase === 'error') return 'Tap to retry';
    return `Version ${appVersion}`;
}

/** The row is accented exactly when a tap applies something (20.3/20.5). */
export function updateRowIsActionable(state: Pick<UpdatesState, 'otaPhase' | 'apkPhase' | 'swWaiting'>): boolean {
    return state.swWaiting || state.otaPhase === 'ready' || state.apkPhase === 'available';
}
