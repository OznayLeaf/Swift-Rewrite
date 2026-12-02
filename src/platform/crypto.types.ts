export interface SubtleLike {
    digest(algorithm: string | { name: string }, data: Uint8Array): Promise<ArrayBuffer>;
    importKey(
        format: string,
        keyData: Uint8Array | ArrayBuffer,
        algorithm: { name: string; [k: string]: unknown },
        extractable: boolean,
        usages: string[],
    ): Promise<unknown>;
    exportKey(format: string, key: unknown): Promise<ArrayBuffer>;
    deriveKey(
        algorithm: { name: string; [k: string]: unknown },
        baseKey: unknown,
        derivedKeyType: { name: string; [k: string]: unknown },
        extractable: boolean,
        usages: string[],
    ): Promise<unknown>;
    encrypt(algorithm: { name: string; [k: string]: unknown }, key: unknown, data: Uint8Array): Promise<ArrayBuffer>;
    decrypt(algorithm: { name: string; [k: string]: unknown }, key: unknown, data: Uint8Array): Promise<ArrayBuffer>;
    sign(algorithm: string | { name: string }, key: unknown, data: Uint8Array): Promise<ArrayBuffer>;
}

export interface CryptoAdapter {
    subtle: SubtleLike;
    getRandomValues<T extends Uint8Array>(array: T): T;
    mode: 'native' | 'lite' | 'web';
}
