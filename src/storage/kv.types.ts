/**
 * The storage interface every store talks to (architecture.md 9.3). Synchronous
 * on purpose: the stores are read during render and must not suspend.
 *
 * `ready` resolves once the backing store is usable. On Android that is already
 * true at import time (MMKV is synchronous); on the web it resolves when
 * IndexedDB has been opened and its records copied into the in-memory map.
 */
export interface KV {
    getString(key: string): string | undefined;
    set(key: string, value: string): void;
    delete(key: string): void;
    keys(prefix?: string): string[];
    flush(): Promise<void>;
    ready: Promise<void>;
}
