/**
 * Build-time replacement for Node's `crypto` module (architecture.md 16.3).
 *
 * Providers import only `createHash`, `createDecipheriv` and `webcrypto`
 * (measured over the vendored tree: 02moviedownloader, streammafia, peachify,
 * vidrock). `webcrypto` is a lazy proxy so `const { subtle } = webcrypto` at
 * module load still reaches the installed implementation at call time.
 */

import { Buffer } from 'buffer';
import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { cbc, gcm } from '@noble/ciphers/aes.js';
import { getSubtle, type SubtleLike } from './subtle-lite.js';

type Bytes = Uint8Array;

function toBytes(value: Bytes | ArrayBuffer | ArrayBufferView): Bytes {
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
}

function hashOf(algorithm: string): (data: Bytes) => Bytes {
    switch (algorithm.toLowerCase().replace('-', '')) {
        case 'sha256':
            return (data) => sha256(data);
        case 'sha512':
            return (data) => sha512(data);
        default:
            throw new Error(`node-crypto shim: createHash('${algorithm}') is not implemented`);
    }
}

export function createHash(algorithm: string) {
    const fn = hashOf(algorithm);
    let chunks: Bytes[] = [];
    return {
        update(data: string | Bytes) {
            chunks.push(typeof data === 'string' ? new Uint8Array(Buffer.from(data, 'utf8')) : toBytes(data));
            return this;
        },
        digest(encoding?: BufferEncoding): Buffer | string {
            const all = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)));
            const digest = Buffer.from(fn(new Uint8Array(all)));
            chunks = [];
            return encoding ? digest.toString(encoding) : digest;
        },
    };
}

/**
 * Buffered decipher: providers call update() once and final() straight after,
 * so decrypting in final() keeps the API while using one-shot AES.
 */
export function createDecipheriv(algorithm: string, key: Bytes, iv: Bytes) {
    const alg = algorithm.toLowerCase();
    let chunks: Bytes[] = [];
    let authTag: Bytes | null = null;
    return {
        setAuthTag(tag: Bytes) {
            authTag = toBytes(tag);
            return this;
        },
        /** node's API; @noble/ciphers always applies PKCS#7 padding. */
        setAutoPadding(_enabled = true): unknown {
            void _enabled;
            return this;
        },
        update(data: Bytes): Buffer {
            chunks.push(toBytes(data));
            return Buffer.alloc(0);
        },
        final(): Buffer {
            const payload = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)));
            if (alg === 'aes-256-cbc' || alg === 'aes-128-cbc') {
                return Buffer.from(cbc(toBytes(key), toBytes(iv)).decrypt(payload));
            }
            if (alg === 'aes-256-gcm' || alg === 'aes-128-gcm') {
                if (!authTag) throw new Error('node-crypto shim: AES-GCM needs an auth tag');
                return Buffer.from(gcm(toBytes(key), toBytes(iv)).decrypt(Buffer.concat([payload, authTag])));
            }
            throw new Error(`node-crypto shim: createDecipheriv('${algorithm}') is not implemented`);
        },
    };
}

const lazySubtle: SubtleLike = {
    digest: (algorithm, data) => getSubtle().digest(algorithm, data),
    importKey: (format, keyData, algorithm, extractable, usages) =>
        getSubtle().importKey(format, keyData, algorithm, extractable, usages),
    exportKey: (format, key) => getSubtle().exportKey(format, key),
    deriveKey: (algorithm, baseKey, derivedKeyType, extractable, usages) =>
        getSubtle().deriveKey(algorithm, baseKey, derivedKeyType, extractable, usages),
    encrypt: (algorithm, key, data) => getSubtle().encrypt(algorithm, key, data),
    decrypt: (algorithm, key, data) => getSubtle().decrypt(algorithm, key, data),
    sign: (algorithm, key, data) => getSubtle().sign(algorithm, key, data),
};

export const webcrypto = {
    subtle: lazySubtle,
    getRandomValues<T extends Uint8Array>(array: T): T {
        const host = globalThis as unknown as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } };
        const fn = host.crypto?.getRandomValues;
        if (!fn) throw new Error('node-crypto shim: crypto.getRandomValues is not available');
        return fn(array) as T;
    },
};
