/**
 * Jest stand-in for the Nitro module: in-memory, synchronous, same surface the
 * Android adapter uses. `createMMKV({ id })` returns one instance per id, so two
 * modules asking for `swift` share the store the way the native side does.
 */

type Value = string | number | boolean | ArrayBufferLike;

const stores = new Map<string, Map<string, Value>>();

function instance(map: Map<string, Value>) {
    return {
        getString: (key: string): string | undefined => {
            const value = map.get(key);
            return typeof value === 'string' ? value : undefined;
        },
        getNumber: (key: string): number | undefined => {
            const value = map.get(key);
            return typeof value === 'number' ? value : undefined;
        },
        getBoolean: (key: string): boolean | undefined => {
            const value = map.get(key);
            return typeof value === 'boolean' ? value : undefined;
        },
        set: (key: string, value: Value): void => {
            map.set(key, value);
        },
        remove: (key: string): boolean => map.delete(key),
        contains: (key: string): boolean => map.has(key),
        getAllKeys: (): string[] => [...map.keys()],
        clearAll: (): void => {
            map.clear();
        },
    };
}

export function createMMKV(configuration?: { id?: string }) {
    const id = configuration?.id ?? 'mmkv.default';
    let map = stores.get(id);
    if (!map) {
        map = new Map<string, Value>();
        stores.set(id, map);
    }
    return instance(map);
}

export const existsMMKV = (id?: string): boolean => stores.has(id ?? 'mmkv.default');

export const deleteMMKV = (id: string): void => {
    stores.delete(id);
};
