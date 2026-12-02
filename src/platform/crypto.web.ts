import type { CryptoAdapter, SubtleLike } from './crypto.types';

export function ensureCrypto(): CryptoAdapter {
    return {
        subtle: (globalThis.crypto?.subtle ?? null) as unknown as SubtleLike,
        getRandomValues: (array) => (globalThis.crypto?.getRandomValues?.(array as Uint8Array<ArrayBuffer>) ?? array) as typeof array,
        mode: 'web',
    };
}

export function getCrypto(): CryptoAdapter {
    return ensureCrypto();
}