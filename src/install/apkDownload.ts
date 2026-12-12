import { GITHUB_REPO } from '../config';
import { swiftFetch } from '../platform/http';

/**
 * GitHub Releases is the only APK source (architecture.md 20.4, 27.3). This
 * module is shared by the web Install button and, later, the native updater:
 * discovery is dynamic, the answer is cached for ten minutes, and clicking an
 * asset never leaves the page.
 */

export type ApkErrorCode = 'offline' | 'rate_limited' | 'no_release' | 'no_apk_asset' | 'unknown';

export class ApkError extends Error {
    constructor(readonly code: ApkErrorCode) {
        super(code);
        this.name = 'ApkError';
    }
}

export interface ApkRelease {
    /** The release tag without a leading `v`, e.g. `1.4.0`. */
    version: string;
    /** The chosen asset's `browser_download_url`. */
    url: string;
    /** The chosen asset's file name, used as the download hint. */
    name: string;
    /** Whole megabytes; 0 when GitHub did not publish a size. */
    sizeMb: number;
    /** The release body, for the native updater's sheet in Phase 10. */
    notes: string;
}

interface GithubAsset {
    name?: unknown;
    browser_download_url?: unknown;
    size?: unknown;
}

interface GithubRelease {
    tag_name?: unknown;
    body?: unknown;
    assets?: unknown;
}

const CACHE_MS = 10 * 60 * 1000;
const SESSION_PREFIX = 'swift:latest-apk:';

interface Cached {
    at: number;
    release: ApkRelease;
}

let memory: Cached | null = null;

function cacheKey(): string {
    return `${SESSION_PREFIX}${GITHUB_REPO}`;
}

function readSession(): Cached | null {
    try {
        if (typeof sessionStorage === 'undefined') return null;
        const raw = sessionStorage.getItem(cacheKey());
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Cached;
        if (typeof parsed.at !== 'number' || !parsed.release || typeof parsed.release.url !== 'string') return null;
        return parsed;
    } catch {
        return null;
    }
}

function writeSession(cached: Cached): void {
    try {
        if (typeof sessionStorage === 'undefined') return;
        sessionStorage.setItem(cacheKey(), JSON.stringify(cached));
    } catch {
        // Private windows can refuse storage; the in-memory cache still works.
    }
}

/** Tests (and the native updater's explicit refresh) can drop the ten-minute cache. */
export function resetApkCache(): void {
    memory = null;
    try {
        if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(cacheKey());
    } catch {
        // A refused removal is not worth reporting.
    }
}

function isAsset(asset: GithubAsset): asset is GithubAsset & { name: string; browser_download_url: string } {
    return (
        typeof asset.name === 'string' &&
        asset.name.toLowerCase().endsWith('.apk') &&
        typeof asset.browser_download_url === 'string' &&
        asset.browser_download_url.length > 0
    );
}

function assetSize(asset: GithubAsset): number {
    return typeof asset.size === 'number' && Number.isFinite(asset.size) && asset.size > 0 ? asset.size : 0;
}

/**
 * Pick the APK the way 20.4 describes: universal first, then arm64-v8a, then
 * the largest remaining file. Source ZIP/TAR assets never enter the pool.
 */
export function pickApk(assets: readonly GithubAsset[]): GithubAsset & { name: string; browser_download_url: string } {
    const apks = assets.filter(isAsset);
    if (apks.length === 0) throw new ApkError('no_apk_asset');
    const universal = apks.filter((asset) => /universal/i.test(asset.name));
    const arm64 = apks.filter((asset) => /arm64-v8a/i.test(asset.name));
    const pool = universal.length > 0 ? universal : arm64.length > 0 ? arm64 : apks;
    return pool.reduce((best, asset) => (assetSize(asset) > assetSize(best) ? asset : best));
}

/** Turn GitHub's JSON into the small answer the app uses. */
export function parseRelease(payload: unknown): ApkRelease {
    if (!payload || typeof payload !== 'object') throw new ApkError('unknown');
    const release = payload as GithubRelease;
    if (typeof release.tag_name !== 'string' || release.tag_name.length === 0) throw new ApkError('unknown');
    const assets: GithubAsset[] = Array.isArray(release.assets)
        ? release.assets.filter((asset): asset is GithubAsset => Boolean(asset) && typeof asset === 'object')
        : [];
    const asset = pickApk(assets);
    const size = assetSize(asset);
    return {
        version: release.tag_name.replace(/^v/i, ''),
        url: asset.browser_download_url,
        name: asset.name,
        sizeMb: size > 0 ? Math.max(1, Math.round(size / 1_048_576)) : 0,
        notes: typeof release.body === 'string' ? release.body : '',
    };
}

function offline(): boolean {
    return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/**
 * `GET /repos/<owner>/<repo>/releases/latest` (unauthenticated, 60 requests an
 * hour per IP). A 403/429 is the rate limit; a 404 means no stable release yet.
 */
export async function latest(now: number = Date.now()): Promise<ApkRelease> {
    if (memory && now - memory.at < CACHE_MS) return memory.release;
    const cached = readSession();
    if (cached && now - cached.at < CACHE_MS) {
        memory = cached;
        return cached.release;
    }
    if (!GITHUB_REPO) throw new ApkError('no_release');

    let response: Response;
    try {
        response = await swiftFetch(
            `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`,
            { headers: { Accept: 'application/vnd.github+json' } },
            { timeoutMs: 8000 },
        );
    } catch (error) {
        if (offline() || (error instanceof Error && error.message === 'offline')) throw new ApkError('offline');
        throw new ApkError('unknown');
    }

    if (response.status === 403 || response.status === 429) throw new ApkError('rate_limited');
    if (response.status === 404) throw new ApkError('no_release');
    if (!response.ok) throw new ApkError('unknown');

    let payload: unknown;
    try {
        payload = await response.json();
    } catch {
        throw new ApkError('unknown');
    }
    const release = parseRelease(payload);
    memory = { at: now, release };
    writeSession(memory);
    return release;
}

/**
 * Start the download without navigating: a hidden anchor with `download` (27.3).
 * GitHub sends the asset as an attachment, so even a browser that ignores the
 * attribute keeps the page rather than replacing it.
 */
export function triggerDownload(url: string, name: string): boolean {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return false;
    try {
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = name;
        anchor.rel = 'noopener';
        anchor.style.display = 'none';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        return true;
    } catch {
        return false;
    }
}
