import type { OtaClient } from './ota.types';

/** Web has no OTA client: the service worker path owns web updates (20.5). */
export const otaClient: OtaClient = {
    supported: false,
    channel: null,
    updateId: null,
    createdAt: null,
    async checkAndDownload() {
        return 'unsupported';
    },
    async reload() {
        return false;
    },
};
