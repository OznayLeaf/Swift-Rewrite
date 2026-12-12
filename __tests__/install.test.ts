import { ApkError, parseRelease } from '../src/install/apkDownload';
import { detectBrowser, detectPlatform, installKindFor, type DetectInput } from '../src/install/detect';

/**
 * Installation detection and APK discovery (architecture.md 27.1, 27.3, 20.4).
 * The user-agent table is the point: one wrong branch offers the wrong install
 * route to a whole platform.
 */

const IPHONE_SAFARI =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
const IPHONE_CHROME =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/124.0.6367.88 Mobile/15E148 Safari/604.1';
const IPADOS_AS_MAC =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15';
const ANDROID_CHROME =
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
const ANDROID_SAMSUNG =
    'Mozilla/5.0 (Linux; Android 14; SM-S928B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36';
const WINDOWS_EDGE =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Edg/124.0.0.0';
const WINDOWS_FIREFOX = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:126.0) Gecko/20100101 Firefox/126.0';
const MAC_SAFARI =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15';

function input(userAgent: string, overrides: Partial<DetectInput> = {}): DetectInput {
    return {
        runtime: 'web',
        userAgent,
        platform: '',
        maxTouchPoints: 0,
        standalone: false,
        navigatorStandalone: false,
        ...overrides,
    };
}

describe('detectPlatform', () => {
    it.each([
        [IPHONE_SAFARI, 'ios', 'safari', 'iphone'],
        [IPHONE_CHROME, 'ios', 'chrome', 'iphone'],
        [IPADOS_AS_MAC, 'ios', 'safari', 'ipad'],
        [ANDROID_CHROME, 'android', 'chrome', undefined],
        [ANDROID_SAMSUNG, 'android', 'samsung', undefined],
        [WINDOWS_EDGE, 'windows', 'edge', undefined],
        [WINDOWS_FIREFOX, 'windows', 'firefox', undefined],
    ] as const)('maps %s to %s/%s', (userAgent, os, browser, iosVariant) => {
        const info = detectPlatform(
            input(userAgent, {
                // iPadOS reports a Macintosh UA; its touch count is the tell.
                maxTouchPoints: userAgent === IPADOS_AS_MAC ? 5 : 0,
            }),
        );
        expect(info.os).toBe(os);
        expect(info.browser).toBe(browser);
        expect(info.iosVariant).toBe(iosVariant);
    });

    it('keeps a desktop Mac without touch as macOS', () => {
        const info = detectPlatform(input(MAC_SAFARI, { maxTouchPoints: 0 }));
        expect(info.os).toBe('mac');
        expect(info.iosVariant).toBeUndefined();
    });

    it('treats an installed web app as standalone, including the iOS flag', () => {
        expect(detectPlatform(input(IPHONE_SAFARI, { navigatorStandalone: true })).standalone).toBe(true);
        expect(detectPlatform(input(WINDOWS_EDGE, { standalone: true })).standalone).toBe(true);
    });

    it('has no install offer in the native Android app', () => {
        const info = detectPlatform(input(ANDROID_CHROME, { runtime: 'native-android' }));
        expect(info.runtime).toBe('native-android');
        expect(installKindFor(info, false)).toBe('none');
    });
});

describe('installKindFor', () => {
    const ios = detectPlatform(input(IPHONE_SAFARI));
    const android = detectPlatform(input(ANDROID_CHROME));
    const windowsEdge = detectPlatform(input(WINDOWS_EDGE));
    const windowsFirefox = detectPlatform(input(WINDOWS_FIREFOX));
    const macSafari = detectPlatform(input(MAC_SAFARI));

    it('gives iOS instructions and Android browsers the APK', () => {
        expect(installKindFor(ios, false)).toBe('ios-instructions');
        expect(installKindFor(android, true)).toBe('android-apk');
    });

    it('offers Chromium desktops the native prompt only when it was captured', () => {
        expect(installKindFor(windowsEdge, true)).toBe('pwa-prompt');
        expect(installKindFor(windowsEdge, false)).toBe('manual-instructions');
        expect(installKindFor(windowsFirefox, true)).toBe('manual-instructions');
        expect(installKindFor(macSafari, true)).toBe('manual-instructions');
    });

    it('hides the button on an installed PWA', () => {
        const installed = detectPlatform(input(IPHONE_SAFARI, { standalone: true }));
        expect(installKindFor(installed, false)).toBe('none');
    });

    it('recognises the Chromium token before the generic Safari token', () => {
        expect(detectBrowser(IPHONE_CHROME)).toBe('chrome');
        expect(detectBrowser(WINDOWS_EDGE)).toBe('edge');
        expect(detectBrowser(ANDROID_SAMSUNG)).toBe('samsung');
    });
});

function release(assets: unknown[]) {
    return { tag_name: 'v1.4.0', body: 'Notes', assets };
}

describe('parseRelease', () => {
    it('prefers the universal APK, then arm64, then the largest file', () => {
        const universal = parseRelease(
            release([
                { name: 'swift-1.4.0-arm64-v8a.apk', browser_download_url: 'https://x/arm.apk', size: 90 },
                { name: 'swift-1.4.0-universal.apk', browser_download_url: 'https://x/all.apk', size: 80 },
                { name: 'source.zip', browser_download_url: 'https://x/source.zip', size: 900 },
            ]),
        );
        expect(universal.url).toBe('https://x/all.apk');
        expect(universal.version).toBe('1.4.0');

        const arm = parseRelease(
            release([
                { name: 'swift-1.4.0-arm64-v8a.apk', browser_download_url: 'https://x/arm.apk', size: 90 },
                { name: 'swift-1.4.0-x86_64.apk', browser_download_url: 'https://x/x86.apk', size: 10 },
            ]),
        );
        expect(arm.url).toBe('https://x/arm.apk');

        const largest = parseRelease(
            release([
                { name: 'swift-small.apk', browser_download_url: 'https://x/small.apk', size: 10 * 1_048_576 },
                { name: 'swift-big.apk', browser_download_url: 'https://x/big.apk', size: 100 * 1_048_576 },
            ]),
        );
        expect(largest.url).toBe('https://x/big.apk');
        expect(largest.sizeMb).toBe(100);
    });

    it('never accepts a source archive and reports a missing APK', () => {
        expect(() =>
            parseRelease(
                release([
                    { name: 'swift-1.4.0-source.zip', browser_download_url: 'https://x/source.zip', size: 900 },
                    { name: 'swift-1.4.0-source.tar.gz', browser_download_url: 'https://x/source.tar.gz', size: 900 },
                ]),
            ),
        ).toThrow(ApkError);
        try {
            parseRelease(release([{ name: 'swift-source.zip', browser_download_url: 'https://x/source.zip' }]));
        } catch (error) {
            expect((error as ApkError).code).toBe('no_apk_asset');
        }
    });
});

describe('latest', () => {
    const realFetch = globalThis.fetch;

    afterEach(() => {
        globalThis.fetch = realFetch;
        jest.resetModules();
        delete (navigator as { onLine?: boolean }).onLine;
    });

    function load(handler: (url: string) => Promise<Response> | Response) {
        jest.resetModules();
        const native = jest.fn(async (url: RequestInfo | URL) => handler(String(url)));
        globalThis.fetch = native as unknown as typeof fetch;
        const module = require('../src/install/apkDownload') as typeof import('../src/install/apkDownload');
        module.resetApkCache();
        return { module, native };
    }

    it('resolves the latest release and caches it for ten minutes', async () => {
        const { module, native } = load(
            () =>
                new Response(
                    JSON.stringify(
                        release([
                            {
                                name: 'swift-1.4.0-universal.apk',
                                browser_download_url: 'https://x/all.apk',
                                size: 82 * 1_048_576,
                            },
                        ]),
                    ),
                    { status: 200 },
                ),
        );
        const first = await module.latest(1_000);
        const second = await module.latest(2_000);
        expect(first).toMatchObject({ version: '1.4.0', url: 'https://x/all.apk', sizeMb: 82 });
        expect(second).toEqual(first);
        expect(native).toHaveBeenCalledTimes(1);
        expect(String(native.mock.calls[0]?.[0])).toContain('/repos/');
        expect(String(native.mock.calls[0]?.[0])).toContain('/releases/latest');
    });

    it('maps rate limits, missing releases and unknown failures', async () => {
        const limited = load(() => new Response('', { status: 403 }));
        await expect(limited.module.latest(1)).rejects.toMatchObject({ code: 'rate_limited' });

        const missing = load(() => new Response('', { status: 404 }));
        await expect(missing.module.latest(1)).rejects.toMatchObject({ code: 'no_release' });

        const broken = load(() => new Response('', { status: 500 }));
        await expect(broken.module.latest(1)).rejects.toMatchObject({ code: 'unknown' });
    });

    it('reports offline when the transport refuses the request', async () => {
        Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
        const { module } = load(() => {
            throw new TypeError('network');
        });
        await expect(module.latest(1)).rejects.toMatchObject({ code: 'offline' });
    });
});
