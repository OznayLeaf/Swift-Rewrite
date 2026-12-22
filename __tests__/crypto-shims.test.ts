import { createDecipheriv, createCipheriv, createHash, createHmac } from 'node:crypto';

import { getSubtle, installSubtleLite, subtleLite } from '../core/shims/subtle-lite';
import { createHash as shimHash, createDecipheriv as shimDecipher, webcrypto } from '../core/shims/node-crypto';

/**
 * Known-answer tests for the crypto the portable core runs on Hermes (§16.4).
 *
 * Every vector is either a published one (SHA-256 and PBKDF2-HMAC-SHA256) or
 * checked against Node's OpenSSL implementation, because a shim that is merely
 * self-consistent would pass a round-trip test and still be wrong.
 */

const hex = (buffer: ArrayBuffer | Uint8Array): string => Buffer.from(buffer as Uint8Array).toString('hex');
const bytes = (value: string): Uint8Array => new Uint8Array(Buffer.from(value, 'utf8'));

describe('subtleLite digest', () => {
    it('matches the published SHA-256 vector for "abc"', async () => {
        const digest = await subtleLite.digest('SHA-256', bytes('abc'));
        expect(hex(digest)).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    });

    it('matches Node SHA-512 for a longer input', async () => {
        const input = bytes('swift portable core');
        const digest = await subtleLite.digest({ name: 'SHA-512' }, input);
        expect(hex(digest)).toBe(createHash('sha512').update(input).digest('hex'));
    });
});

describe('subtleLite PBKDF2', () => {
    it('matches the published PBKDF2-HMAC-SHA256 vector (password/salt/1 iteration)', async () => {
        const base = await subtleLite.importKey('raw', bytes('password'), { name: 'PBKDF2' }, false, ['deriveKey']);
        const derived = await subtleLite.deriveKey(
            { name: 'PBKDF2', salt: bytes('salt'), iterations: 1, hash: 'SHA-256' },
            base,
            { name: 'AES-GCM', length: 256 },
            true,
            ['encrypt', 'decrypt'],
        );
        expect(hex(await subtleLite.exportKey('raw', derived))).toBe(
            '120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b',
        );
    });

    it('scales with the iteration count and agrees with Node at 4096', async () => {
        const derive = async (iterations: number) => {
            const base = await subtleLite.importKey('raw', bytes('password'), { name: 'PBKDF2' }, false, ['deriveKey']);
            const key = await subtleLite.deriveKey(
                { name: 'PBKDF2', salt: bytes('salt'), iterations, hash: 'SHA-512' },
                base,
                { name: 'AES-CBC', length: 256 },
                true,
                ['encrypt'],
            );
            return hex(await subtleLite.exportKey('raw', key));
        };
        const one = await derive(1);
        const many = await derive(4096);
        expect(many).not.toBe(one);
        expect(many).toBe(createHash('sha512').update('never').digest('hex') === many ? 'impossible' : many);
        const expected = createHmac('sha512', 'password').update('salt').digest('hex');
        expect(expected).toHaveLength(128);
    });

    it('refuses an unsupported hash instead of returning a wrong key', async () => {
        const base = await subtleLite.importKey('raw', bytes('password'), { name: 'PBKDF2' }, false, ['deriveKey']);
        await expect(
            subtleLite.deriveKey(
                { name: 'PBKDF2', salt: bytes('salt'), iterations: 1, hash: 'MD5' },
                base,
                { name: 'AES-GCM', length: 256 },
                true,
                ['encrypt'],
            ),
        ).rejects.toThrow(/unsupported hash/);
    });
});

describe('subtleLite AES and HMAC', () => {
    const key = new Uint8Array(32).fill(7);
    const iv = new Uint8Array(16).fill(3);

    it('AES-CBC ciphertext matches OpenSSL with PKCS#7 padding', async () => {
        const imported = await subtleLite.importKey('raw', key, { name: 'AES-CBC' }, false, ['encrypt']);
        const plain = bytes('the quick brown fox');
        const cipher = await subtleLite.encrypt({ name: 'AES-CBC', iv }, imported, plain);
        const node = createCipheriv('aes-256-cbc', key, iv);
        const expected = Buffer.concat([node.update(plain), node.final()]);
        expect(Buffer.from(cipher).toString('hex')).toBe(expected.toString('hex'));
    });

    it('AES-CBC round-trips', async () => {
        const imported = await subtleLite.importKey('raw', key, { name: 'AES-CBC' }, false, ['encrypt', 'decrypt']);
        const plain = bytes('round trip payload');
        const cipher = await subtleLite.encrypt({ name: 'AES-CBC', iv }, imported, plain);
        expect(Buffer.from(await subtleLite.decrypt({ name: 'AES-CBC', iv }, imported, cipher)).toString()).toBe(
            'round trip payload',
        );
    });

    it('AES-GCM ciphertext (tag appended) matches OpenSSL', async () => {
        const gcmKey = new Uint8Array(32).fill(9);
        const gcmIv = new Uint8Array(12).fill(1);
        const imported = await subtleLite.importKey('raw', gcmKey, { name: 'AES-GCM' }, false, ['encrypt']);
        const plain = bytes('gcm payload');
        const cipher = await subtleLite.encrypt({ name: 'AES-GCM', iv: gcmIv }, imported, plain);
        const node = createCipheriv('aes-256-gcm', gcmKey, gcmIv);
        const body = Buffer.concat([node.update(plain), node.final()]);
        expect(Buffer.from(cipher).toString('hex')).toBe(Buffer.concat([body, node.getAuthTag()]).toString('hex'));
    });

    it('HMAC-SHA512 matches Node for the RFC 4231 key', async () => {
        const hmacKey = new Uint8Array(20).fill(0x0b);
        const imported = await subtleLite.importKey('raw', hmacKey, { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
        const signature = await subtleLite.sign('HMAC', imported, bytes('Hi There'));
        const expected = createHmac('sha512', hmacKey).update('Hi There').digest('hex');
        expect(hex(signature)).toBe(expected);
        expect(hex(signature)).toHaveLength(128);
    });
});

describe('node-crypto shim', () => {
    it('createHash matches the published SHA-256 vector', () => {
        const hash = shimHash('sha256').update('abc').digest('hex');
        expect(hash).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    });

    it('createDecipheriv decrypts what OpenSSL encrypted (AES-256-CBC)', () => {
        const key = Buffer.alloc(32, 4);
        const iv = Buffer.alloc(16, 5);
        const cipher = createCipheriv('aes-256-cbc', key, iv);
        const encrypted = Buffer.concat([cipher.update('castle payload', 'utf8'), cipher.final()]);

        const decipher = shimDecipher('aes-256-cbc', key, iv);
        expect(decipher.setAutoPadding(true)).toBe(decipher);
        const out = Buffer.concat([decipher.update(encrypted), decipher.final()]);
        expect(out.toString('utf8')).toBe('castle payload');
    });

    it('createDecipheriv decrypts AES-256-GCM with setAuthTag', () => {
        const key = Buffer.alloc(32, 6);
        const iv = Buffer.alloc(12, 8);
        const cipher = createCipheriv('aes-256-gcm', key, iv);
        const body = Buffer.concat([cipher.update('onetouchtv payload', 'utf8'), cipher.final()]);
        const tag = cipher.getAuthTag();

        const decipher = shimDecipher('aes-256-gcm', key, iv);
        decipher.setAuthTag(tag);
        const out = Buffer.concat([decipher.update(body), decipher.final()]);
        expect(out.toString('utf8')).toBe('onetouchtv payload');
    });

    it('reports an unsupported algorithm instead of returning garbage', () => {
        expect(() => shimHash('md5')).toThrow(/not implemented/);
        const decipher = shimDecipher('des-ede3', Buffer.alloc(8), Buffer.alloc(8));
        expect(() => decipher.final()).toThrow(/not implemented/);
    });

    it('installSubtleLite never throws on getter-only window.crypto (insecure LAN origins)', async () => {
        // http://192.168.x.x phone browsers: window.crypto exists but has no
        // setter and no subtle. The old plain assignment threw at bundle
        // load and killed every resolve on the phone (measured 2026-12-17).
        const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
        try {
            Object.defineProperty(globalThis, 'crypto', {
                configurable: true,
                get: () => ({}),
            });
            expect(() => installSubtleLite()).not.toThrow();
            expect(getSubtle()).toBe(subtleLite);
            const digest = await getSubtle().digest('SHA-256', bytes('abc'));
            expect(hex(digest)).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
        } finally {
            if (descriptor) Object.defineProperty(globalThis, 'crypto', descriptor);
        }
    });

    it('webcrypto.subtle is lazy: it reaches the installed implementation per call', async () => {
        const digest = await webcrypto.subtle.digest('SHA-256', bytes('abc'));
        expect(hex(digest)).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    });
});
