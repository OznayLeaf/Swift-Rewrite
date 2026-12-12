import { useCallback, useEffect, useRef, useState } from 'react';

import { useToast } from '../ui/Toast';
import { ApkError, latest, triggerDownload, type ApkRelease } from './apkDownload';
import { detectPlatform, installKindFor } from './detect';
import type {
    BeforeInstallPromptEvent,
    InstallApi,
    InstallError,
    InstallKind,
    InstallState,
    PlatformInfo,
} from './types';

interface Environment {
    info: PlatformInfo;
    prompt: BeforeInstallPromptEvent | null;
    installed: boolean;
}

interface RelatedAppsNavigator extends Navigator {
    getInstalledRelatedApps?: () => Promise<unknown[]>;
}

function readEnvironment(): Environment {
    const fallback: PlatformInfo = {
        runtime: 'web',
        os: 'other',
        browser: 'other',
        standalone: false,
    };
    if (typeof navigator === 'undefined' || typeof window === 'undefined') {
        return { info: fallback, prompt: null, installed: false };
    }

    let standalone = false;
    try {
        standalone = window.matchMedia('(display-mode: standalone)').matches;
    } catch {
        // A browser without matchMedia is treated as a tab.
    }

    const info = detectPlatform({
        runtime: 'web',
        userAgent: navigator.userAgent,
        platform: navigator.platform ?? '',
        maxTouchPoints: navigator.maxTouchPoints ?? 0,
        standalone,
        navigatorStandalone: (navigator as Navigator & { standalone?: boolean }).standalone === true,
    });
    const installedWindow = window as Window & {
        __swiftInstall?: BeforeInstallPromptEvent;
        __swiftInstalled?: boolean;
    };
    return {
        info,
        prompt: installedWindow.__swiftInstall ?? null,
        installed: installedWindow.__swiftInstalled === true,
    };
}

const TOAST_MS = 8000;

/**
 * One install answer for the Home button and its dialogs (27.1-27.4).
 *
 * The early `/install-capture.js` keeps the browser's single-use prompt; the
 * icon additionally listens in case the script ran before Expo mounted. Android
 * browsers resolve the latest GitHub release and start an anchor download, never
 * a navigation. Nothing here renders on the native app.
 */
export function useInstall(): InstallApi {
    const [initial] = useState(readEnvironment);
    const installedAtLaunch = initial.installed || initial.info.standalone;
    const initialKind = installedAtLaunch ? 'none' : installKindFor(initial.info, initial.prompt !== null);
    const [kind, setKind] = useState<InstallKind>(initialKind);
    const [state, setState] = useState<InstallState>(
        installedAtLaunch ? 'installed' : initialKind === 'none' ? 'unavailable' : 'available',
    );
    const [error, setError] = useState<InstallError | undefined>(undefined);
    const [release, setRelease] = useState<ApkRelease | undefined>(undefined);
    const prompt = useRef<BeforeInstallPromptEvent | null>(initial.prompt);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        const target = window as Window & { __swiftInstall?: BeforeInstallPromptEvent; __swiftInstalled?: boolean };
        let live = true;

        const onPrompt = (incoming: Event) => {
            // Keep Chromium's mini-infobar away; the header button replaces it.
            incoming.preventDefault();
            prompt.current = incoming as BeforeInstallPromptEvent;
            setKind((current) => (current === 'manual-instructions' ? installKindFor(initial.info, true) : current));
        };
        const onInstalled = () => {
            prompt.current = null;
            setState('installed');
        };

        if (target.__swiftInstall) prompt.current = target.__swiftInstall;
        window.addEventListener('beforeinstallprompt', onPrompt);
        window.addEventListener('appinstalled', onInstalled);

        // An optional extra signal (27.4). A browser without the API, or a
        // manifest without related_applications, resolves with an empty list.
        const related = (navigator as RelatedAppsNavigator).getInstalledRelatedApps;
        if (typeof related === 'function') {
            void related
                .call(navigator)
                .then((apps) => {
                    if (live && apps.length > 0) onInstalled();
                })
                .catch(() => undefined);
        }

        return () => {
            live = false;
            window.removeEventListener('beforeinstallprompt', onPrompt);
            window.removeEventListener('appinstalled', onInstalled);
        };
    }, [initial.info]);

    useEffect(
        () => () => {
            if (timer.current !== null) clearTimeout(timer.current);
        },
        [],
    );

    const start = useCallback(async () => {
        if (state === 'resolving' || state === 'downloading') return;
        if (kind === 'none') return;
        if (kind === 'ios-instructions' || kind === 'manual-instructions') {
            setState('instructions');
            return;
        }

        if (kind === 'pwa-prompt') {
            const event = prompt.current;
            if (!event) {
                // The event is gone (already used or never fired): explain the
                // manual route instead of leaving the press unanswered.
                setKind('manual-instructions');
                setState('instructions');
                return;
            }
            prompt.current = null;
            try {
                await event.prompt();
                const choice = await event.userChoice;
                if (choice?.outcome === 'accepted') {
                    setState('installed');
                } else {
                    // The prompt is single-use; the next press explains the menu.
                    setKind('manual-instructions');
                    setState('available');
                }
            } catch {
                setKind('manual-instructions');
                setState('instructions');
            }
            return;
        }

        if (kind === 'android-apk') {
            if (timer.current !== null) clearTimeout(timer.current);
            setError(undefined);
            setState('resolving');
            try {
                const found = await latest();
                setRelease(found);
                setState('downloading');
                if (!triggerDownload(found.url, found.name)) {
                    setError('download_blocked');
                    setState('error');
                    return;
                }
                setState('started');
                const size = found.sizeMb > 0 ? `, ${found.sizeMb} MB` : '';
                useToast
                    .getState()
                    .show(
                        `Download started (Swift ${found.version}${size}). When it finishes, open the file and allow installs from this browser if Android asks.`,
                    );
                timer.current = setTimeout(() => {
                    timer.current = null;
                    setState((current) => (current === 'started' ? 'available' : current));
                }, TOAST_MS);
            } catch (caught) {
                setError(caught instanceof ApkError ? caught.code : 'unknown');
                setState('error');
            }
        }
    }, [kind, state]);

    const dismiss = useCallback(() => {
        setError(undefined);
        setState((current) => (current === 'instructions' || current === 'error' ? 'available' : current));
    }, []);

    return {
        kind,
        state,
        ...(error === undefined ? {} : { error }),
        ...(release === undefined
            ? {}
            : {
                  version: release.version,
                  ...(release.sizeMb > 0 ? { sizeMb: release.sizeMb } : {}),
                  url: release.url,
              }),
        browser: initial.info.browser,
        ...(initial.info.iosVariant === undefined ? {} : { iosVariant: initial.info.iosVariant }),
        start,
        dismiss,
    };
}
