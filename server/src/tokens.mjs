/**
 * Short-lived signed media tokens.
 *
 * A token is `base64url(json).base64url(hmacSha256(body))`. The payload names
 * one URL, one provider and one expiry; the browser never gets to choose an
 * upstream host, and the server never stores a token. The media headers come
 * from the provider allowlist, not from the token or the client.
 */

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

import { errors } from './errors.mjs';

const MAX_TOKEN_LENGTH = 4096;

function encode(value) {
    return Buffer.from(value, 'utf8').toString('base64url');
}

function safeEqual(left, right) {
    const a = Buffer.from(left);
    const b = Buffer.from(right);
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
}

function mac(body, secret) {
    return createHmac('sha256', secret).update(body).digest('base64url');
}

/**
 * @param {{ url: string, provider: string, expiresAt: number }} input
 * @returns {string}
 */
export function signToken({ url, provider, expiresAt }, secret) {
    if (typeof secret !== 'string' || secret.length < 8) throw new Error('token secret is too short');
    const payload = {
        u: String(url),
        p: String(provider),
        e: Math.floor(Number(expiresAt)),
        j: randomBytes(9).toString('base64url'),
    };
    const body = encode(JSON.stringify(payload));
    return `${body}.${mac(body, secret)}`;
}

/**
 * @param {string} token
 * @returns {{ url: string, provider: string, expiresAt: number, id: string }}
 */
export function verifyToken(token, secret, now = Date.now()) {
    if (typeof token !== 'string' || token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
        throw errors.token();
    }
    const dot = token.indexOf('.');
    if (dot <= 0 || dot === token.length - 1) throw errors.token();
    const body = token.slice(0, dot);
    const signature = token.slice(dot + 1);
    if (!safeEqual(signature, mac(body, secret))) throw errors.token();

    let payload;
    try {
        payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    } catch {
        throw errors.token();
    }
    if (
        !payload ||
        typeof payload.u !== 'string' ||
        typeof payload.p !== 'string' ||
        typeof payload.j !== 'string' ||
        !Number.isFinite(payload.e)
    ) {
        throw errors.token();
    }
    if (payload.e <= now) throw errors.token('Link expired');
    let url;
    try {
        url = new URL(payload.u);
    } catch {
        throw errors.token();
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw errors.token();
    return { url: payload.u, provider: payload.p, expiresAt: payload.e, id: payload.j };
}
