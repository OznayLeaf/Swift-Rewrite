import type { KV } from './kv.types';

/**
 * A session-only KV: the same interface, a Map behind it, nothing durable.
 *
 * The Android adapter uses it when MMKV cannot open (the app keeps running with
 * defaults instead of crashing), the web adapter keeps its own write-through map,
 * and tests use it wherever a real store is not the subject.
 */
export function createMemoryKv(): KV {
    const map = new Map<string, string>();
    return {
        getString: (key) => map.get(key),
        set: (key, value) => {
            map.set(key, value);
        },
        delete: (key) => {
            map.delete(key);
        },
        keys: (prefix) => {
            const all = [...map.keys()];
            return prefix ? all.filter((key) => key.startsWith(prefix)) : all;
        },
        flush: async () => undefined,
        ready: Promise.resolve(),
    };
}
