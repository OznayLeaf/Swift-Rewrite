import 'fake-indexeddb/auto';

import { createWebKv } from '../src/storage/kv.web';

/**
 * The adapter registers `visibilitychange` and `pagehide` at creation, so the
 * test provides just enough of `document` to observe the contract: a hidden tab
 * flushes without waiting for the debounce.
 */
const visibilityHandlers: Array<() => void> = [];
let visibilityState = 'visible';

(globalThis as unknown as { document: unknown }).document = {
    get visibilityState() {
        return visibilityState;
    },
    addEventListener: (type: string, handler: () => void) => {
        if (type === 'visibilitychange') visibilityHandlers.push(handler);
    },
    removeEventListener: () => undefined,
};

function openRaw(name: string): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(name, 1);
        request.onupgradeneeded = () => {
            request.result.createObjectStore('kv');
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('open failed'));
    });
}

function readRow(name: string, key: string): Promise<{ value: string; at: number } | undefined> {
    return openRaw(name).then(
        (db) =>
            new Promise((resolve) => {
                const request = db.transaction('kv', 'readonly').objectStore('kv').get(key);
                request.onsuccess = () => {
                    resolve(request.result as { value: string; at: number } | undefined);
                    db.close();
                };
                request.onerror = () => {
                    resolve(undefined);
                    db.close();
                };
            }),
    );
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('kv.web', () => {
    it('writes through to memory at once and to IndexedDB after the debounce', async () => {
        const kv = createWebKv('debounce-test');
        await kv.ready;
        kv.set('settings', '{"a":1}');
        expect(kv.getString('settings')).toBe('{"a":1}');
        expect(await readRow('debounce-test', 'settings')).toBeUndefined();

        await wait(400);
        const row = await readRow('debounce-test', 'settings');
        expect(row?.value).toBe('{"a":1}');
        kv.close();
    });

    it('flushes on visibilitychange: hidden, without waiting for the debounce', async () => {
        const kv = createWebKv('hidden-test');
        await kv.ready;
        kv.set('progress', 'p');
        visibilityState = 'hidden';
        visibilityHandlers.forEach((handler) => handler());
        await wait(50);
        expect((await readRow('hidden-test', 'progress'))?.value).toBe('p');

        visibilityState = 'visible';
        kv.close();
    });

    it('hydrates a new instance from IndexedDB', async () => {
        const first = createWebKv('hydrate-test');
        await first.ready;
        first.set('watch_later', 'saved');
        await first.flush();
        first.close();

        const second = createWebKv('hydrate-test');
        await second.ready;
        expect(second.getString('watch_later')).toBe('saved');
        second.close();
    });

    it('deletes through to IndexedDB', async () => {
        const kv = createWebKv('delete-test');
        await kv.ready;
        kv.set('gone', 'x');
        await kv.flush();
        kv.delete('gone');
        await kv.flush();
        expect(kv.getString('gone')).toBeUndefined();
        expect(await readRow('delete-test', 'gone')).toBeUndefined();
        kv.close();
    });

    it('falls back to memory when a write fails instead of crashing', async () => {
        const db = await openRaw('quota-test');
        const store = db.transaction('kv', 'readonly').objectStore('kv');
        const proto = Object.getPrototypeOf(store) as IDBObjectStore;
        const original = proto.put;
        proto.put = () => {
            throw new Error('QuotaExceededError');
        };

        const kv = createWebKv('quota-test');
        await kv.ready;
        kv.set('a', '1');
        await kv.flush();
        expect(kv.persistent).toBe(false);
        expect(kv.getString('a')).toBe('1');

        proto.put = original;
        db.close();
        kv.close();
    });

    it('reloads a key another tab changed', async () => {
        const first = createWebKv('sync-test');
        const second = createWebKv('sync-test');
        await Promise.all([first.ready, second.ready]);

        first.set('watched', 'from tab one');
        await first.flush();

        const deadline = Date.now() + 2000;
        while (second.getString('watched') === undefined && Date.now() < deadline) await wait(20);
        expect(second.getString('watched')).toBe('from tab one');

        first.close();
        second.close();
    });

    it('works session-only when IndexedDB is missing', async () => {
        const original = globalThis.indexedDB;
        // @ts-expect-error - remove the global for the failure path
        delete globalThis.indexedDB;

        const kv = createWebKv('missing-test');
        await kv.ready;
        expect(kv.persistent).toBe(false);
        kv.set('b', '2');
        await kv.flush();
        expect(kv.getString('b')).toBe('2');
        expect(kv.keys()).toEqual(['b']);
        kv.close();

        globalThis.indexedDB = original;
    });
});
