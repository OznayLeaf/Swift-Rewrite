import type { KV } from './kv.types';

/**
 * Web storage (architecture.md 9.3). IndexedDB is the durable copy, a Map is the
 * copy the app reads synchronously. Writes land in the Map at once, are batched
 * into one transaction after 300 ms, and are flushed when the tab is hidden or
 * unloaded. A BroadcastChannel keeps other tabs in step.
 *
 * Every failure path ends in the same place: the Map keeps working for the
 * session, `persistent` turns false, and nothing throws into a render.
 */

const DB_NAME = 'swift';
const STORE_NAME = 'kv';
const CHANNEL_PREFIX = 'swift-kv';
const WRITE_DEBOUNCE_MS = 300;

interface Row {
    value: string;
    at: number;
}

interface Message {
    tab: string;
    keys: string[];
}

export interface WebKv extends KV {
    /** False when IndexedDB is unavailable or failed and the app is session-only. */
    readonly persistent: boolean;
    close(): void;
}

export function createWebKv(name: string = DB_NAME): WebKv {
    const memory = new Map<string, string>();
    /** `null` marks a delete. */
    const pending = new Map<string, string | null>();
    const tab = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

    let db: IDBDatabase | null = null;
    let durable = typeof indexedDB !== 'undefined';
    let timer: ReturnType<typeof setTimeout> | null = null;
    let askedPersist = false;
    let closed = false;

    const channel = openChannel();

    const ready = openDb()
        .then((handle) => hydrate(handle))
        .catch(() => {
            durable = false;
        });

    function openChannel(): BroadcastChannel | null {
        if (typeof BroadcastChannel === 'undefined') return null;
        try {
            const created = new BroadcastChannel(`${CHANNEL_PREFIX}:${name}`);
            // Node's BroadcastChannel keeps the event loop alive; browsers have no unref.
            (created as unknown as { unref?: () => void }).unref?.();
            created.onmessage = (event: MessageEvent<Message>) => {
                if (!event.data || event.data.tab === tab) return;
                void reload(event.data.keys);
            };
            return created;
        } catch {
            return null;
        }
    }

    function openDb(): Promise<IDBDatabase> {
        return new Promise((resolve, reject) => {
            if (typeof indexedDB === 'undefined') {
                reject(new Error('IndexedDB unavailable'));
                return;
            }
            const request = indexedDB.open(name, 1);
            request.onupgradeneeded = () => {
                const database = request.result;
                if (!database.objectStoreNames.contains(STORE_NAME)) database.createObjectStore(STORE_NAME);
            };
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
            request.onblocked = () => reject(new Error('IndexedDB open blocked'));
        });
    }

    async function hydrate(handle: IDBDatabase): Promise<void> {
        db = handle;
        // Another tab wants to upgrade the database: close this handle and be
        // honest that this tab is session-only until it reloads, rather than
        // leaving `db` pointing at a closed connection.
        handle.onversionchange = () => {
            handle.close();
            fail();
        };
        const rows = await readAll(handle);
        for (const [key, value] of rows) {
            if (!pending.has(key)) memory.set(key, value);
        }
    }

    function readAll(handle: IDBDatabase): Promise<Map<string, string>> {
        return new Promise((resolve) => {
            const rows = new Map<string, string>();
            let transaction: IDBTransaction;
            try {
                transaction = handle.transaction(STORE_NAME, 'readonly');
            } catch {
                resolve(rows);
                return;
            }
            const store = transaction.objectStore(STORE_NAME);
            const keys = store.getAllKeys();
            const values = store.getAll();
            transaction.oncomplete = () => {
                const rowValues = values.result as Row[];
                (keys.result as IDBValidKey[]).forEach((key, index) => {
                    const row = rowValues[index];
                    if (row && typeof row.value === 'string') rows.set(String(key), row.value);
                });
                resolve(rows);
            };
            transaction.onerror = () => resolve(rows);
            transaction.onabort = () => resolve(rows);
        });
    }

    /** Another tab changed these keys: take its values unless we have unsaved ones. */
    async function reload(keys: string[]): Promise<void> {
        if (!db || closed) return;
        const handle = db;
        for (const key of keys) {
            if (pending.has(key)) continue;
            const row = await new Promise<Row | undefined>((resolve) => {
                try {
                    const transaction = handle.transaction(STORE_NAME, 'readonly');
                    const request = transaction.objectStore(STORE_NAME).get(key);
                    request.onsuccess = () => resolve(request.result as Row | undefined);
                    request.onerror = () => resolve(undefined);
                } catch {
                    resolve(undefined);
                }
            });
            // A key another tab deleted must disappear here too; keeping the
            // old value would resurrect a removed setting or shelf entry.
            if (row && typeof row.value === 'string') memory.set(key, row.value);
            else memory.delete(key);
        }
    }

    function fail(): void {
        durable = false;
        db = null;
        pending.clear();
    }

    function broadcast(keys: string[]): void {
        try {
            channel?.postMessage({ tab, keys } satisfies Message);
        } catch {
            /* a closed channel is not an error worth surfacing */
        }
    }

    function schedule(): void {
        if (timer !== null) return;
        timer = setTimeout(() => {
            timer = null;
            void flush();
        }, WRITE_DEBOUNCE_MS);
    }

    function flush(): Promise<void> {
        if (timer !== null) {
            clearTimeout(timer);
            timer = null;
        }
        if (!durable || !db || pending.size === 0) return Promise.resolve();
        const handle = db;
        const batch = new Map(pending);
        pending.clear();
        return new Promise((resolve) => {
            let transaction: IDBTransaction;
            try {
                transaction = handle.transaction(STORE_NAME, 'readwrite');
            } catch {
                fail();
                resolve();
                return;
            }
            const store = transaction.objectStore(STORE_NAME);
            try {
                for (const [key, value] of batch) {
                    if (value === null) store.delete(key);
                    else store.put({ value, at: Date.now() } satisfies Row, key);
                }
            } catch {
                fail();
                resolve();
                return;
            }
            transaction.oncomplete = () => {
                broadcast([...batch.keys()]);
                resolve();
            };
            transaction.onerror = () => {
                fail();
                resolve();
            };
            transaction.onabort = () => {
                fail();
                resolve();
            };
        });
    }

    /** Ask the browser to keep this origin's data; once per session, never awaited. */
    function askPersist(): void {
        if (askedPersist) return;
        askedPersist = true;
        try {
            void navigator.storage?.persist?.().catch(() => undefined);
        } catch {
            /* not every browser has the Storage API */
        }
    }

    function onVisibility(): void {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') void flush();
    }

    function onPageHide(): void {
        void flush();
    }

    const listens = typeof document !== 'undefined' && typeof document.addEventListener === 'function';
    if (listens) document.addEventListener('visibilitychange', onVisibility);
    const unloads = typeof window !== 'undefined' && typeof window.addEventListener === 'function';
    if (unloads) window.addEventListener('pagehide', onPageHide);

    return {
        getString: (key) => memory.get(key),
        set: (key, value) => {
            memory.set(key, value);
            askPersist();
            if (!durable) return;
            pending.set(key, value);
            schedule();
        },
        delete: (key) => {
            memory.delete(key);
            if (!durable) return;
            pending.set(key, null);
            schedule();
        },
        keys: (prefix) => {
            const all = [...memory.keys()];
            return prefix ? all.filter((key) => key.startsWith(prefix)) : all;
        },
        flush: () => {
            if (!durable) return Promise.resolve();
            return flush();
        },
        ready,
        get persistent() {
            return durable;
        },
        close: () => {
            closed = true;
            if (timer !== null) clearTimeout(timer);
            timer = null;
            if (listens) document.removeEventListener('visibilitychange', onVisibility);
            if (unloads) window.removeEventListener('pagehide', onPageHide);
            channel?.close();
            db?.close();
            db = null;
        },
    };
}

/** Disk cache entries (architecture.md 9.3): the web keeps 200, not 600. */
export const cacheEntries = 200;

export const kv: KV = createWebKv();
