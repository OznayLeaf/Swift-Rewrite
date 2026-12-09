import http from 'node:http';

import { createApp } from '../src/app.mjs';
import { loadConfig, loadProviders } from '../src/config.mjs';
import { clearDnsCache } from '../src/security.mjs';

export function makeConfig(overrides = {}) {
    return loadConfig(
        {
            NODE_ENV: 'test',
            GATEWAY_TOKEN_SECRET: 'test-secret-0123456789-0123456789',
            GATEWAY_PUBLIC_ORIGIN: 'https://gateway.test',
            GATEWAY_CLIENT_ORIGINS: 'https://swift.test',
            ...overrides,
        },
        { allowPrivateTargets: false },
    );
}

export const publicResolver = async () => [{ address: '93.184.216.34', family: 4 }];

export const silentLogger = { debug() {}, info() {}, warn() {}, error() {} };

export async function startGateway({ fetchImpl, config = makeConfig(), resolver = publicResolver, providers } = {}) {
    clearDnsCache();
    const app = createApp({
        config,
        providers: providers ?? loadProviders(),
        fetchImpl: fetchImpl ?? (async () => new Response('not found', { status: 404 })),
        resolver,
        logger: silentLogger,
    });
    const server = http.createServer(app.handler);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const origin = `http://127.0.0.1:${address.port}`;
    return {
        app,
        config,
        origin,
        async close() {
            await new Promise((resolve) => server.close(resolve));
        },
        async json(path, init) {
            const response = await fetch(`${origin}${path}`, init);
            const text = await response.text();
            let body;
            try {
                body = JSON.parse(text);
            } catch {
                body = text;
            }
            return { response, body, text };
        },
        post(path, body, headers = {}) {
            return fetch(`${origin}${path}`, {
                method: 'POST',
                headers: { 'content-type': 'application/json', ...headers },
                body: JSON.stringify(body),
            });
        },
    };
}

export function upstreamResponse(body, { status = 200, headers = {} } = {}) {
    return new Response(body, { status, headers });
}

/** A tiny fake upstream: `routes` is a Map<string, fn> matched by prefix. */
export function fakeUpstream(routes) {
    const calls = [];
    const impl = async (url, init = {}) => {
        calls.push({ url: String(url), init });
        for (const [prefix, handler] of routes) {
            if (String(url).startsWith(prefix)) return handler(String(url), init);
        }
        return new Response('missing route', { status: 404 });
    };
    impl.calls = calls;
    return impl;
}
