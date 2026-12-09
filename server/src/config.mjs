/**
 * Configuration for the Swift web gateway.
 *
 * Everything is an environment variable with a safe default, except the token
 * secret: a production process without `GATEWAY_TOKEN_SECRET` refuses to start.
 * The provider allowlist is not configuration, it is the shared measured file
 * (`shared/gateway-providers.json`) so the app and the server cannot drift.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const PROVIDER_FILE = path.join(REPO, 'shared', 'gateway-providers.json');

const DEFAULT_DEV_ORIGINS = [
    'http://localhost:8081',
    'http://127.0.0.1:8081',
    'http://localhost:19006',
    'http://127.0.0.1:19006',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
];

function list(value) {
    return String(value ?? '')
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean);
}

function integer(env, name, fallback, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
    const raw = env[name];
    if (raw === undefined || raw === '') return fallback;
    const value = Number(raw);
    if (!Number.isFinite(value) || !Number.isInteger(value) || value < min || value > max) {
        throw new Error(`${name} must be an integer between ${min} and ${max}`);
    }
    return value;
}

function boolean(env, name, fallback) {
    const raw = env[name];
    if (raw === undefined || raw === '') return fallback;
    if (/^(1|true|yes|on)$/i.test(raw)) return true;
    if (/^(0|false|no|off)$/i.test(raw)) return false;
    throw new Error(`${name} must be a boolean`);
}

function origin(value, name) {
    let parsed;
    try {
        parsed = new URL(value);
    } catch {
        throw new Error(`${name} is not a valid URL: ${value}`);
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new Error(`${name} must be http(s)`);
    }
    if (parsed.pathname !== '/' || parsed.search || parsed.hash) {
        throw new Error(`${name} must be an origin (no path, query or fragment)`);
    }
    return parsed.origin;
}

export function loadProviders(file = PROVIDER_FILE) {
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    if (!raw || !Array.isArray(raw.providers)) {
        throw new Error('gateway-providers.json: missing providers array');
    }
    const providers = raw.providers.map((provider) => {
        const required = ['id', 'name', 'discoveryHosts', 'mediaHosts', 'requestHeaders', 'mediaHeaders'];
        for (const field of required) {
            if (!(field in provider)) {
                throw new Error(`gateway-providers.json: ${provider.id ?? '?'} is missing ${field}`);
            }
        }
        if (!Array.isArray(provider.discoveryHosts) || !Array.isArray(provider.mediaHosts)) {
            throw new Error(`gateway-providers.json: ${provider.id} host lists must be arrays`);
        }
        if (provider.webEnabled !== true) return null;
        return {
            id: String(provider.id),
            name: String(provider.name),
            relayMedia: provider.relayMedia === true,
            directMedia: provider.directMedia === true,
            discoveryHosts: provider.discoveryHosts.map(String),
            mediaHosts: provider.mediaHosts.map(String),
            requestHeaders: { ...provider.requestHeaders },
            mediaHeaders: { ...provider.mediaHeaders },
        };
    });
    const enabled = providers.filter((provider) => provider !== null);
    if (enabled.length === 0) throw new Error('gateway-providers.json: no webEnabled providers');
    const ids = new Set();
    for (const provider of enabled) {
        if (ids.has(provider.id)) throw new Error(`gateway-providers.json: duplicate ${provider.id}`);
        ids.add(provider.id);
    }
    return enabled;
}

export function loadConfig(env = process.env, options = {}) {
    const production = env.NODE_ENV === 'production';
    const port = integer(env, 'PORT', 8787, { min: 1, max: 65535 });
    const host = env.HOST || '127.0.0.1';
    const publicOrigin = origin(env.GATEWAY_PUBLIC_ORIGIN || `http://127.0.0.1:${port}`, 'GATEWAY_PUBLIC_ORIGIN');
    const clientOrigins = list(env.GATEWAY_CLIENT_ORIGINS);
    const devOrigins = list(env.GATEWAY_DEV_ORIGINS);
    const secret = env.GATEWAY_TOKEN_SECRET ?? '';
    if (production && secret.length < 32) {
        throw new Error('GATEWAY_TOKEN_SECRET must be set to at least 32 characters in production');
    }

    return {
        production,
        port,
        host,
        publicOrigin,
        clientOrigins,
        devOrigins: devOrigins.length > 0 ? devOrigins : DEFAULT_DEV_ORIGINS,
        // A generated secret only exists so `npm run server` works on a laptop;
        // it invalidates every token across restarts, which is fine for dev.
        tokenSecret: secret || options.fallbackSecret || 'dev-only-secret-change-me-0123456789',
        generatedSecret: secret.length === 0,
        tokenTtlSeconds: integer(env, 'GATEWAY_MEDIA_TOKEN_TTL_SECONDS', 4 * 60 * 60, {
            min: 60,
            max: 24 * 60 * 60,
        }),
        discoveryTimeoutMs: integer(env, 'GATEWAY_DISCOVERY_TIMEOUT_MS', 12000, { min: 1000, max: 60000 }),
        upstreamTimeoutMs: integer(env, 'GATEWAY_UPSTREAM_TIMEOUT_MS', 15000, { min: 1000, max: 60000 }),
        mediaIdleTimeoutMs: integer(env, 'GATEWAY_MEDIA_IDLE_TIMEOUT_MS', 30000, {
            min: 5000,
            max: 120000,
        }),
        maxBodyBytes: integer(env, 'GATEWAY_MAX_BODY_BYTES', 64 * 1024, { min: 1024, max: 1024 * 1024 }),
        maxPlaylistBytes: integer(env, 'GATEWAY_MAX_PLAYLIST_BYTES', 4 * 1024 * 1024, {
            min: 64 * 1024,
            max: 32 * 1024 * 1024,
        }),
        maxRedirects: integer(env, 'GATEWAY_MAX_REDIRECTS', 5, { min: 0, max: 10 }),
        maxConcurrentUpstream: integer(env, 'GATEWAY_MAX_CONCURRENT_UPSTREAM', 24, { min: 1, max: 200 }),
        rateLimitPerMinute: integer(env, 'GATEWAY_RATE_LIMIT_PER_MINUTE', 180, { min: 1, max: 10000 }),
        rateLimitMediaPerMinute: integer(env, 'GATEWAY_RATE_LIMIT_MEDIA_PER_MINUTE', 1200, {
            min: 1,
            max: 100000,
        }),
        allowHttp: boolean(env, 'GATEWAY_ALLOW_HTTP', false),
        trustProxy: boolean(env, 'GATEWAY_TRUST_PROXY', false),
        // Never set from the environment: a test-only escape hatch that lets the
        // suite point the relay at a local fake upstream without weakening prod.
        allowPrivateTargets: options.allowPrivateTargets === true,
        providersFile: options.providersFile ?? PROVIDER_FILE,
    };
}
