import type { ApkClient } from './apk.types';

/** The web build downloads APKs through the Install button instead (27.3). */
export const apkClient: ApkClient = {
    supported: false,
    currentVersion() {
        return null;
    },
    async check() {
        return { available: false, version: null, url: null, name: null };
    },
    async downloadAndInstall() {
        return false;
    },
};
