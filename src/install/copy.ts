import type { InstallError } from './types';

const COPY: Record<InstallError, string> = {
    offline: "You're offline. Connect and try again.",
    rate_limited: 'GitHub is limiting requests. Try again in a few minutes.',
    no_release: 'No release is published yet.',
    no_apk_asset: 'The latest release has no APK file.',
    download_blocked: "The download couldn't start.",
    unknown: "The download couldn't start.",
};

/** The failure sentence the dialog and any future Settings row share. */
export function installErrorCopy(error: InstallError | undefined): string {
    return error === undefined ? COPY.unknown : COPY[error];
}
