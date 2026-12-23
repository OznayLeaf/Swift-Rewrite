/** Native has no service worker; web updates ride the EAS/APK paths instead. */
export function initSwUpdates(_onWaiting: () => void): void {
    void _onWaiting;
}

export function checkSwForUpdate(): void {
    // No-op on native.
}

export function applySwUpdate(): boolean {
    return false;
}
