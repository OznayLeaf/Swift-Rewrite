/**
 * Version arithmetic for the update paths (architecture.md 20.4). Pure and
 * unit-tested: the GitHub release tag, the installed native version and an
 * optional `versionCode: N` footer in the release body are the only inputs.
 */

/** `v1.4.0` -> `1.4.0`; anything that is not dotted numbers (plus a suffix) is not a version. */
export function parseVersionTag(tag: string): string | null {
    const stripped = tag.trim().replace(/^v/i, '');
    return /^\d+(?:\.\d+)*(?:[-+][0-9A-Za-z.-]+)?$/.test(stripped) ? stripped : null;
}

/** Numeric dotted compare: `1.10.0` > `1.9.0`, missing parts count as 0, suffixes ignored. */
export function compareVersions(a: string, b: string): number {
    const parts = (value: string): number[] => {
        const core = value.trim().replace(/^v/i, '').split(/[-+]/)[0] ?? '';
        return core.split('.').map((part) => Number.parseInt(part, 10) || 0);
    };
    const left = parts(a);
    const right = parts(b);
    const length = Math.max(left.length, right.length);
    for (let index = 0; index < length; index += 1) {
        const diff = (left[index] ?? 0) - (right[index] ?? 0);
        if (diff !== 0) return diff > 0 ? 1 : -1;
    }
    return 0;
}

/**
 * Is this release actually newer than the installed build? (2026-12-24)
 * Marketing version decides first. The `versionCode:` footer only counts
 * when the marketing versions are equal AND the native build string is a
 * plain integer (Android versionCode): a versionName-shaped build string
 * ("1.0.3") would parse to 1 and false-fire an update offer on the very
 * build that is already current. An unreadable current version (null)
 * never offers — unknown is not "ancient".
 */
export function isNewerBuild(
    releaseVersion: string,
    currentVersion: string | null,
    releaseNotes: string,
    buildVersion: string | null,
): boolean {
    if (!currentVersion) return false;
    const order = compareVersions(releaseVersion, currentVersion);
    if (order > 0) return true;
    if (order < 0) return false;
    if (!buildVersion || !/^\d+$/.test(buildVersion.trim())) return false;
    const footer = parseVersionCodeFooter(releaseNotes);
    return footer !== null && footer > Number.parseInt(buildVersion.trim(), 10);
}

/** The release body's optional footer (`versionCode: 12`, 20.4). */
export function parseVersionCodeFooter(body: string): number | null {
    const match = /versionCode:\s*(\d+)/i.exec(body);
    if (!match?.[1]) return null;
    const value = Number.parseInt(match[1], 10);
    return Number.isFinite(value) ? value : null;
}
