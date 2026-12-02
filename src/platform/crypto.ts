import { installSubtleLite, getSubtle } from '../../core/shims/subtle-lite';

import type { CryptoAdapter, SubtleLike } from './crypto.types';

export function ensureCrypto(): CryptoAdapter {
    const mode = installSubtleLite();
    return {
        subtle: getSubtle() as unknown as SubtleLike,
        getRandomValues: (array) => {
            for (let i = 0; i < array.length; i++) array[i] = Math.floor(Math.random() * 256);
            return array;
        },
        mode,
    };
}

export function getCrypto(): CryptoAdapter {
    return ensureCrypto();
}