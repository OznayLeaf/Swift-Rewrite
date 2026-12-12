import type { InstallApi } from './types';

/** Native Android has no in-app offer: the app is already installed (27.1). */
const NATIVE: InstallApi = {
    kind: 'none',
    state: 'installed',
    start: async () => undefined,
    dismiss: () => undefined,
};

export function useInstall(): InstallApi {
    return NATIVE;
}
