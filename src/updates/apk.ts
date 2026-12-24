import { nativeApplicationVersion, nativeBuildVersion } from 'expo-application';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';

import { latest } from '../install/apkDownload';
import type { ApkClient } from './apk.types';
import { isNewerBuild } from './versions';

/**
 * Native GitHub APK updater (architecture.md 20.4). Discovery reuses the web
 * install button's shared, cached `latest()` lookup; this module adds the
 * version compare, the resumable download into the cache dir, and the
 * installer intent. SDK 58's file-system legacy surface is used on purpose:
 * it still exposes `createDownloadResumable`/`getContentUriAsync`, which the
 * spec's flow is written against.
 */
const APK_FILENAME = 'swift-update.apk';
const PACKAGE_ID = 'cc.swift';

export const apkClient: ApkClient = {
    supported: true,

    currentVersion() {
        return nativeApplicationVersion ?? null;
    },

    async check() {
        const unavailable = { available: false, version: null, url: null, name: null };
        try {
            const release = await latest();
            if (
                !isNewerBuild(
                    release.version,
                    nativeApplicationVersion ?? null,
                    release.notes,
                    nativeBuildVersion ?? null,
                )
            ) {
                return { ...unavailable, version: release.version };
            }
            return { available: true, version: release.version, url: release.url, name: release.name };
        } catch {
            return unavailable;
        }
    },

    async downloadAndInstall(url, _name, onProgress) {
        void _name;
        const directory = FileSystem.cacheDirectory;
        if (!directory) return false;
        try {
            const destination = `${directory}${APK_FILENAME}`;
            const task = FileSystem.createDownloadResumable(url, destination, {}, (progress) => {
                const fraction =
                    progress.totalBytesExpectedToWrite > 0
                        ? progress.totalBytesWritten / progress.totalBytesExpectedToWrite
                        : 0;
                onProgress(Math.min(1, Math.max(0, fraction)));
            });
            const result = await task.downloadAsync();
            if (!result || result.status !== 200) return false;
            onProgress(1);
            const contentUri = await FileSystem.getContentUriAsync(result.uri);
            await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
                data: contentUri,
                // FLAG_GRANT_READ_URI_PERMISSION (20.4): the installer reads our cache file.
                flags: 1,
                type: 'application/vnd.android.package-archive',
            });
            return true;
        } catch {
            // Usually: "install from unknown sources" is off for this app. Send
            // the user to the one switch that fixes it, with the row's text
            // having already explained; never force anything (20.4).
            try {
                await IntentLauncher.startActivityAsync('android.settings.MANAGE_UNKNOWN_APP_SOURCES', {
                    data: `package:${PACKAGE_ID}`,
                });
            } catch {
                // Nothing more to do; the Settings row reports the error state.
            }
            return false;
        }
    },
};
