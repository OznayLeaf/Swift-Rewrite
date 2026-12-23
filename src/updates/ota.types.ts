import type { OtaPhase } from './store';

/** The EAS Update surface the app uses (architecture.md 20.3). Web has none. */
export interface OtaClient {
    /** False in development, on web, and when expo-updates has no URL/runtime. */
    readonly supported: boolean;
    readonly channel: string | null;
    readonly updateId: string | null;
    readonly createdAt: string | null;
    /** Check the server and download what it offers. Never throws. */
    checkAndDownload(): Promise<Exclude<OtaPhase, 'idle' | 'checking' | 'downloading'>>;
    /** Apply a downloaded update now. Callers must not call this over the player. */
    reload(): Promise<boolean>;
}
