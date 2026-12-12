import type { InstallBrowser, InstallKind, InstallOs, PlatformInfo } from './types';

/**
 * Installation detection (architecture.md 27.1). Pure on purpose: the real
 * browser globals are read once by `useInstall.web`, and the fixture table in
 * `__tests__/install.test.ts` exercises this file without a DOM.
 */
export interface DetectInput {
    runtime: 'native-android' | 'web';
    userAgent: string;
    platform: string;
    maxTouchPoints: number;
    /** `matchMedia('(display-mode: standalone)').matches`. */
    standalone: boolean;
    /** `navigator.standalone`, the iOS-only hint. */
    navigatorStandalone: boolean;
}

export function detectBrowser(userAgent: string): InstallBrowser {
    // Edge's token comes first: it also carries Chrome/Safari tokens.
    if (/\bEdg(?:e|A|iOS)?\//.test(userAgent) || /\bEdge\//.test(userAgent)) return 'edge';
    // Samsung Internet carries both SamsungBrowser and Chrome tokens.
    if (/\bSamsungBrowser\//.test(userAgent)) return 'samsung';
    if (/\bCriOS\//.test(userAgent) || /\bChrome\//.test(userAgent) || /\bChromium\//.test(userAgent)) {
        return 'chrome';
    }
    if (/\bFxiOS\//.test(userAgent) || /\bFirefox\//.test(userAgent)) return 'firefox';
    if (/\bSafari\//.test(userAgent)) return 'safari';
    return 'other';
}

function detectOs(input: DetectInput): { os: InstallOs; iosVariant?: 'iphone' | 'ipad' } {
    const { userAgent, maxTouchPoints } = input;
    const ipad = /\biPad\b/.test(userAgent);
    // iPadOS 13+ reports a desktop Macintosh UA; the touch count is the only
    // reliable browser-side tell (27.1).
    if (ipad || (/\bMacintosh\b/.test(userAgent) && maxTouchPoints > 1)) {
        return { os: 'ios', iosVariant: 'ipad' };
    }
    if (/\biPhone\b|\biPod\b/.test(userAgent)) return { os: 'ios', iosVariant: 'iphone' };
    if (/\bAndroid\b/.test(userAgent)) return { os: 'android' };
    if (/\bWindows\b|\bWin32\b|\bWin64\b/.test(userAgent)) return { os: 'windows' };
    if (/\bMacintosh\b|\bMac OS X\b/.test(userAgent)) return { os: 'mac' };
    if (/\bLinux\b|\bX11\b/.test(userAgent)) return { os: 'linux' };
    return { os: 'other' };
}

/** One answer for the whole app; components only render it. */
export function detectPlatform(input: DetectInput): PlatformInfo {
    const detected = detectOs(input);
    return {
        runtime: input.runtime,
        os: detected.os,
        browser: detectBrowser(input.userAgent),
        standalone: input.standalone || input.navigatorStandalone,
        ...(detected.iosVariant === undefined ? {} : { iosVariant: detected.iosVariant }),
    };
}

/**
 * What the Install button may offer. A native install has nothing to offer; a
 * standalone web app is already installed. iOS never exposes a prompt, Android
 * browsers get the APK (not the PWA), and a Chromium desktop gets the native
 * prompt only after `beforeinstallprompt` was captured (27.1, 27.8).
 */
export function installKindFor(info: PlatformInfo, hasPrompt: boolean): InstallKind {
    if (info.runtime === 'native-android') return 'none';
    if (info.standalone) return 'none';
    if (info.os === 'ios') return 'ios-instructions';
    if (info.os === 'android') return 'android-apk';
    if (hasPrompt && (info.browser === 'chrome' || info.browser === 'edge')) return 'pwa-prompt';
    return 'manual-instructions';
}
