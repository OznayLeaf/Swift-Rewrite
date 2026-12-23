/** The GitHub-release APK updater surface (architecture.md 20.4). Native only. */
export interface ApkCheckResult {
    available: boolean;
    version: string | null;
    url: string | null;
    name: string | null;
}

export interface ApkClient {
    readonly supported: boolean;
    /** Installed `versionName`, e.g. `1.0.0`. */
    currentVersion(): string | null;
    /** Compare the latest stable GitHub release with this build. Never throws. */
    check(): Promise<ApkCheckResult>;
    /**
     * Download with progress, then hand the file to Android's installer.
     * Returns false when anything failed before the installer opened; the
     * signature check at install time is the integrity guarantee (20.4).
     */
    downloadAndInstall(url: string, name: string, onProgress: (fraction: number) => void): Promise<boolean>;
}
