import * as Updates from 'expo-updates';

import type { OtaClient } from './ota.types';

/**
 * Native EAS Update client (architecture.md 20.2/20.3). `ON_LOAD` in
 * app.config already downloads in the background at launch; this is the
 * manual path Settings and the foreground re-check use. Every call is
 * guarded: an OTA failure must never affect the app.
 */
function enabled(): boolean {
    try {
        return !__DEV__ && Updates.isEnabled === true;
    } catch {
        return false;
    }
}

export const otaClient: OtaClient = {
    get supported() {
        return enabled();
    },
    get channel() {
        try {
            return Updates.channel ?? null;
        } catch {
            return null;
        }
    },
    get updateId() {
        try {
            return Updates.updateId ?? null;
        } catch {
            return null;
        }
    },
    get createdAt() {
        try {
            return Updates.createdAt ? Updates.createdAt.toISOString() : null;
        } catch {
            return null;
        }
    },
    async checkAndDownload() {
        if (!enabled()) return 'unsupported';
        try {
            const check = await Updates.checkForUpdateAsync();
            if (!check.isAvailable && !check.isRollBackToEmbedded) return 'upToDate';
            const fetched = await Updates.fetchUpdateAsync();
            return fetched.isNew || fetched.isRollBackToEmbedded ? 'ready' : 'upToDate';
        } catch {
            return 'error';
        }
    },
    async reload() {
        if (!enabled()) return false;
        try {
            await Updates.reloadAsync();
            return true;
        } catch {
            return false;
        }
    },
};
