/**
 * Platform-neutral data constants that are **not** credentials.
 *
 * `storage/kv.ts` needs the Android cache size, and it used to read it from
 * `data/tmdb/defaults.ts` — which also holds the TMDb token, so importing the
 * number dragged both credentials into the Android bundle (measured: the token
 * and the v3 key were both present in the exported `index.android.bundle`).
 * The number lives here now; the credentials stay in `defaults.ts`, where the
 * TMDb client is the only thing that reads them.
 */

/** Disk cache entries kept by the Android adapter (architecture.md 9.3, 10.4). */
export const CACHE_ENTRIES = 600;
