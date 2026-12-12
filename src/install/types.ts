/**
 * The installation contract (architecture.md 27.1). One module owns every
 * platform answer, so no component reads the user agent or calls the GitHub API
 * itself.
 */

export type InstallKind = 'ios-instructions' | 'pwa-prompt' | 'android-apk' | 'manual-instructions' | 'none';

export type InstallState =
    'available' | 'instructions' | 'resolving' | 'downloading' | 'started' | 'installed' | 'unavailable' | 'error';

export type InstallError = 'offline' | 'rate_limited' | 'no_release' | 'no_apk_asset' | 'download_blocked' | 'unknown';

export type InstallOs = 'ios' | 'android' | 'windows' | 'mac' | 'linux' | 'other';

export type InstallBrowser = 'safari' | 'chrome' | 'edge' | 'firefox' | 'samsung' | 'other';

/** `detect.ts`'s answer for one browser (27.1). */
export interface PlatformInfo {
    runtime: 'native-android' | 'web';
    os: InstallOs;
    browser: InstallBrowser;
    standalone: boolean;
    iosVariant?: 'iphone' | 'ipad';
}

export interface InstallApi {
    kind: InstallKind;
    state: InstallState;
    error?: InstallError;
    /** The latest release's display version, without a leading `v`. */
    version?: string;
    /** The chosen APK's size in whole megabytes, when GitHub reports it. */
    sizeMb?: number;
    /** The asset URL, kept so a blocked download can offer the same file again. */
    url?: string;
    /** Web only: the detected browser and iOS form, for the instruction copy. */
    browser?: InstallBrowser;
    iosVariant?: 'iphone' | 'ipad';
    start(): Promise<void>;
    dismiss(): void;
}

/** Chromium's `beforeinstallprompt`, still absent from lib.dom. */
export interface BeforeInstallPromptEvent extends Event {
    prompt(): Promise<void>;
    userChoice?: Promise<{ outcome: 'accepted' | 'dismissed'; platform?: string }>;
}

export interface InstallWindow extends Window {
    __swiftInstall?: BeforeInstallPromptEvent;
    __swiftInstalled?: boolean;
}
