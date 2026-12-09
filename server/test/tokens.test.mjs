import assert from 'node:assert/strict';
import test from 'node:test';

import { errors } from '../src/errors.mjs';
import { signToken, verifyToken } from '../src/tokens.mjs';

const SECRET = 'unit-test-secret-0123456789';

test('tokens round-trip the URL, provider and expiry', () => {
    const expiresAt = Date.now() + 60_000;
    const token = signToken({ url: 'https://cdn.example/a.m3u8?x=1', provider: 'ref-demo', expiresAt }, SECRET);
    const payload = verifyToken(token, SECRET);
    assert.equal(payload.url, 'https://cdn.example/a.m3u8?x=1');
    assert.equal(payload.provider, 'ref-demo');
    assert.equal(payload.expiresAt, Math.floor(expiresAt));
    assert.ok(payload.id.length >= 8);
});

test('a token is bound to the secret that signed it', () => {
    const token = signToken({ url: 'https://cdn.example/a', provider: 'p', expiresAt: Date.now() + 1000 }, SECRET);
    assert.throws(() => verifyToken(token, `${SECRET}-other`), (error) => error.code === 'invalid_token');
});

test('a tampered body is rejected', () => {
    const token = signToken({ url: 'https://cdn.example/a', provider: 'p', expiresAt: Date.now() + 60000 }, SECRET);
    const [body, signature] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ u: 'https://evil.example/a', p: 'p', e: Date.now() + 60000, j: 'x' }))
        .toString('base64url');
    assert.throws(() => verifyToken(`${forged}.${signature}`, SECRET), (error) => error.code === 'invalid_token');
    assert.throws(() => verifyToken(`${body}.${signature}x`, SECRET), (error) => error.code === 'invalid_token');
});

test('an expired token is rejected even when the signature is valid', () => {
    const token = signToken({ url: 'https://cdn.example/a', provider: 'p', expiresAt: Date.now() - 1 }, SECRET);
    assert.throws(() => verifyToken(token, SECRET), (error) => error.code === 'invalid_token');
});

test('malformed tokens fail closed', () => {
    for (const value of ['', 'x', 'a.b', '.abc', 'abc.', 'a'.repeat(5000)]) {
        assert.throws(() => verifyToken(value, SECRET), (error) => error.code === 'invalid_token');
    }
});

test('a token verifies at the injected clock', () => {
    const now = 1_000_000;
    const token = signToken({ url: 'https://cdn.example/a', provider: 'p', expiresAt: now + 10_000 }, SECRET);
    assert.doesNotThrow(() => verifyToken(token, SECRET, now));
    assert.throws(() => verifyToken(token, SECRET, now + 10_001), (error) => error.code === 'invalid_token');
});

test('the error helper carries a status', () => {
    const error = errors.forbidden('nope');
    assert.equal(error.status, 403);
    assert.equal(error.publicMessage, 'nope');
});
