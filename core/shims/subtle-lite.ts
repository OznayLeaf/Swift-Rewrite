/**
 * SubtleLite (architecture.md 16.4): the WebCrypto subset the audited providers
 * use, built on @noble/ciphers + @noble/hashes for Hermes, which has no crypto.
 *
 * Surface measured from the vendored providers (2026-11-27):
 *   digest SHA-256 / SHA-512
 *   importKey raw -> AES-CBC, AES-GCM, HMAC, PBKDF2
 *   deriveKey PBKDF2 (SHA-256, SHA-512) -> AES key
 *   exportKey 'raw'
 *   encrypt / decrypt AES-CBC (PKCS#7) and AES-GCM (tag appended)
 *   sign HMAC
 * On the web the browser's real WebCrypto is used and this is a no-op.
 */

import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { hmac } from '@noble/hashes/hmac.js';
import { pbkdf2 } from '@noble/hashes/pbkdf2.js';
import { cbc, gcm } from '@noble/ciphers/aes.js';

type Bytes = Uint8Array;
type HashName = 'SHA-1' | 'SHA-256' | 'SHA-384' | 'SHA-512';

export interface LiteKey {
    type: 'secret';
    extractable: boolean;
    algorithm: { name: string; length?: number; hash?: { name: string } };
    usages: string[];
    raw: Bytes;
}

interface AlgorithmLike {
    name: string;
    iv?: Bytes;
    hash?: string | { name: string };
    salt?: Bytes;
    iterations?: number;
    length?: number;
    tagLength?: number;
}

export interface SubtleLike {
    digest(algorithm: string | { name: string }, data: Bytes): Promise<ArrayBuffer>;
    importKey(
        format: string,
        keyData: Bytes | ArrayBuffer,
        algorithm: AlgorithmLike,
        extractable: boolean,
        usages: string[],
    ): Promise<LiteKey>;
    exportKey(format: string, key: LiteKey): Promise<ArrayBuffer>;
    deriveKey(
        algorithm: AlgorithmLike,
        baseKey: LiteKey,
        derivedKeyType: AlgorithmLike,
        extractable: boolean,
        usages: string[],
    ): Promise<LiteKey>;
    encrypt(algorithm: AlgorithmLike, key: LiteKey, data: Bytes): Promise<ArrayBuffer>;
    decrypt(algorithm: AlgorithmLike, key: LiteKey, data: Bytes): Promise<ArrayBuffer>;
    sign(algorithm: string | { name: string }, key: LiteKey, data: Bytes): Promise<ArrayBuffer>;
}

function toBytes(value: Bytes | ArrayBuffer | ArrayBufferView): Bytes {
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
}

function hashName(hash: string | { name: string } | undefined): HashName {
    const name = typeof hash === 'string' ? hash : (hash?.name ?? 'SHA-256');
    return name.toUpperCase() as HashName;
}

/**
 * @noble/hashes v2 validates the hash with `ahash()`, which requires a hasher
 * object (`create()` / `outputLen` / `blockLen`) as produced by
 * `utils.createHasher` — the exports of `sha2.js` are such hashers. Wrapping one
 * in a plain arrow function (as this did until D17) throws
 * "expected hash wrapped by utils.createHasher" from `pbkdf2` and `hmac`.
 */
type Hasher = typeof sha256;

function hasherOf(name: HashName): Hasher {
    switch (name) {
        case 'SHA-256':
            return sha256 as unknown as Hasher;
        case 'SHA-512':
            return sha512 as unknown as Hasher;
        default:
            throw new Error(`SubtleLite: unsupported hash ${name}`);
    }
}

function copy(buffer: Bytes): ArrayBuffer {
    const out = new ArrayBuffer(buffer.byteLength);
    new Uint8Array(out).set(buffer);
    return out;
}

export const subtleLite: SubtleLike = {
    async digest(algorithm, data) {
        const name = typeof algorithm === 'string' ? algorithm : algorithm.name;
        return copy(hasherOf(hashName(name))(toBytes(data)));
    },

    async importKey(format, keyData, algorithm, extractable, usages) {
        if (format !== 'raw') throw new Error(`SubtleLite: importKey format ${format} unsupported`);
        const raw = toBytes(keyData);
        const name = algorithm.name.toUpperCase();
        if (!['AES-CBC', 'AES-GCM', 'HMAC', 'PBKDF2'].includes(name)) {
            throw new Error(`SubtleLite: importKey algorithm ${name} unsupported`);
        }
        return {
            type: 'secret',
            extractable,
            algorithm: {
                name,
                length: raw.byteLength * 8,
                ...(algorithm.hash ? { hash: { name: hashName(algorithm.hash) } } : {}),
            },
            usages,
            raw,
        };
    },

    async exportKey(format, key) {
        if (format !== 'raw') throw new Error(`SubtleLite: exportKey format ${format} unsupported`);
        return copy(key.raw);
    },

    async deriveKey(algorithm, baseKey, derivedKeyType, extractable, usages) {
        if (algorithm.name.toUpperCase() !== 'PBKDF2') {
            throw new Error(`SubtleLite: deriveKey ${algorithm.name} unsupported`);
        }
        if (!algorithm.salt) throw new Error('SubtleLite: PBKDF2 needs a salt');
        const bits = derivedKeyType.length ?? 256;
        const derived = pbkdf2(hasherOf(hashName(algorithm.hash)), baseKey.raw, toBytes(algorithm.salt), {
            c: algorithm.iterations ?? 1,
            dkLen: Math.ceil(bits / 8),
        });
        return {
            type: 'secret',
            extractable,
            algorithm: { name: derivedKeyType.name.toUpperCase(), length: bits },
            usages,
            raw: derived,
        };
    },

    async encrypt(algorithm, key, data) {
        const name = algorithm.name.toUpperCase();
        if (!algorithm.iv) throw new Error('SubtleLite: encrypt needs an iv');
        const iv = toBytes(algorithm.iv);
        const input = toBytes(data);
        if (name === 'AES-CBC') return copy(cbc(key.raw, iv).encrypt(input));
        if (name === 'AES-GCM') return copy(gcm(key.raw, iv).encrypt(input));
        throw new Error(`SubtleLite: encrypt ${name} unsupported`);
    },

    async decrypt(algorithm, key, data) {
        const name = algorithm.name.toUpperCase();
        if (!algorithm.iv) throw new Error('SubtleLite: decrypt needs an iv');
        const iv = toBytes(algorithm.iv);
        const input = toBytes(data);
        if (name === 'AES-CBC') return copy(cbc(key.raw, iv).decrypt(input));
        if (name === 'AES-GCM') return copy(gcm(key.raw, iv).decrypt(input));
        throw new Error(`SubtleLite: decrypt ${name} unsupported`);
    },

    async sign(algorithm, key, data) {
        const name = typeof algorithm === 'string' ? algorithm : algorithm.name;
        if (name.toUpperCase() !== 'HMAC') throw new Error(`SubtleLite: sign ${name} unsupported`);
        const algo = key.algorithm.hash ? hashName(key.algorithm.hash) : 'SHA-256';
        return copy(hmac(hasherOf(algo), key.raw, toBytes(data)));
    },
};

/** Spike-only: no entropy source exists in Hermes without a native module. */
function randomValues(array: Uint8Array): Uint8Array {
    for (let i = 0; i < array.length; i++) array[i] = Math.floor(Math.random() * 256);
    return array;
}

type CryptoGlobal = { crypto?: { subtle?: unknown; getRandomValues?: unknown } };

export function hasNativeSubtle(): boolean {
    const host = globalThis as unknown as CryptoGlobal;
    return typeof host.crypto?.subtle === 'object' && host.crypto.subtle !== null;
}

let liteFallback: SubtleLike | null = null;

export function installSubtleLite(): 'native' | 'lite' {
    if (hasNativeSubtle()) return 'native';
    liteFallback = subtleLite;
    const host = globalThis as unknown as { crypto?: Record<string, unknown> };
    const existing = host.crypto ?? {};
    const replacement = {
        ...existing,
        subtle: subtleLite,
        getRandomValues: (array: Uint8Array) => randomValues(array),
    };
    // Insecure origins (http://192.168.x.x from a phone browser) expose
    // `window.crypto` as getter-only: a plain assignment throws in strict
    // mode and used to kill the whole bundle at load (measured 2026-12-17).
    // Try every installation route, never throw, and keep the module-level
    // fallback so getSubtle() still resolves.
    try {
        host.crypto = replacement;
    } catch {
        try {
            Object.defineProperty(globalThis, 'crypto', {
                value: replacement,
                configurable: true,
                writable: true,
            });
        } catch {
            try {
                const current = host.crypto as Record<string, unknown> | undefined;
                if (current) current.subtle = subtleLite;
            } catch {
                // getSubtle() falls back to liteFallback below.
            }
        }
    }
    return 'lite';
}

export function getSubtle(): SubtleLike {
    const host = globalThis as unknown as { crypto?: { subtle?: SubtleLike } };
    const subtle = host.crypto?.subtle ?? liteFallback;
    if (!subtle) throw new Error('SubtleLite: crypto.subtle is not installed');
    return subtle;
}
