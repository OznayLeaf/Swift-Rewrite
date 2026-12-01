import { createMMKV } from 'react-native-mmkv';

import { CACHE_ENTRIES } from '../data/constants';
import { createMemoryKv } from './memoryKv';

import type { KV } from './kv.types';

/**
 * Android storage (architecture.md 9.3): one MMKV instance, id `swift`, values
 * are JSON strings. MMKV writes synchronously and atomically, so `flush()` has
 * nothing to do and `ready` is already resolved.
 *
 * If MMKV cannot be created the adapter falls back to memory for the session:
 * the app keeps running with defaults instead of crashing at import, and
 * `persistent` tells the System screen to be honest about it.
 */

function open(): { store: ReturnType<typeof createMMKV> | null; persistent: boolean } {
    try {
        return { store: createMMKV({ id: 'swift' }), persistent: true };
    } catch (error) {
        if (__DEV__) console.error('[swift] MMKV unavailable, session-only storage', error);
        return { store: null, persistent: false };
    }
}

const opened = open();
const fallback = createMemoryKv();

/**
 * Disk cache entries (architecture.md 10.2, 9.3): the Android catalogue cache.
 * `data/constants`, not `data/tmdb/defaults`, so importing the adapter does not
 * pull the TMDb credentials into the bundle (D52).
 */
export const cacheEntries = CACHE_ENTRIES;

export const persistent = opened.persistent;

export const kv: KV = opened.store
    ? {
          getString: (key) => opened.store?.getString(key),
          set: (key, value) => opened.store?.set(key, value),
          delete: (key) => {
              opened.store?.remove(key);
          },
          keys: (prefix) => {
              const all = opened.store?.getAllKeys() ?? [];
              return prefix ? all.filter((key) => key.startsWith(prefix)) : all;
          },
          flush: async () => undefined,
          ready: Promise.resolve(),
      }
    : fallback;
