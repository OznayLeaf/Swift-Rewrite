import assert from 'node:assert/strict';
import test from 'node:test';

import { signToken, verifyToken } from '../src/tokens.mjs';
import { fakeUpstream, makeConfig, startGateway, upstreamResponse } from './helpers.mjs';

async function withGateway(t, options, run) {
    const gateway = await startGateway(options);
    t.after(() => gateway.close());
    return run(gateway);
}

function tokenFromMediaUrl(mediaUrl) {
    const url = new URL(mediaUrl);
    return url.searchParams.get('t');
}

test('health names the enabled providers and never leaks a secret', async (t) => {
    await withGateway(t, {}, async (gateway) => {
        const { response, body } = await gateway.json('/health');
        assert.equal(response.status, 200);
        assert.equal(body.ok, true);
        assert.deepEqual(body.providers, ['ref-vixsrc', 'ref-onetouchtv', 'ref-vidlink']);
        assert.equal(JSON.stringify(body).includes('test-secret'), false);
    });
});

test('CORS echoes an allowed origin and never uses a wildcard with credentials', async (t) => {
    await withGateway(t, {}, async (gateway) => {
        const preflight = await fetch(`${gateway.origin}/api/proxy`, {
            method: 'OPTIONS',
            headers: { origin: 'https://swift.test', 'access-control-request-method': 'POST' },
        });
        assert.equal(preflight.status, 204);
        assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://swift.test');
        assert.equal(preflight.headers.get('access-control-allow-credentials'), null);
        assert.equal(preflight.headers.get('vary'), 'Origin');

        const disallowed = await fetch(`${gateway.origin}/health`, { headers: { origin: 'https://evil.test' } });
        assert.equal(disallowed.status, 403);
        assert.equal(disallowed.headers.get('access-control-allow-origin'), null);
    });
});

test('discovery proxies an allowlisted host with the provider headers', async (t) => {
    const upstream = fakeUpstream(
        new Map([
            [
                'https://vixsrc.to/api/movie/550',
                () => upstreamResponse(JSON.stringify({ src: '/embed/movie/550' }), { headers: { 'content-type': 'application/json' } }),
            ],
        ]),
    );
    await withGateway(t, { fetchImpl: upstream }, async (gateway) => {
        const { response, body } = await gateway.json('/api/proxy', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
                provider: 'ref-vixsrc',
                url: 'https://vixsrc.to/api/movie/550',
                method: 'GET',
            }),
        });
        assert.equal(response.status, 200);
        assert.deepEqual(body, { src: '/embed/movie/550' });
        assert.equal(response.headers.get('x-swift-status'), '200');
        assert.equal(response.headers.get('x-swift-final-url'), 'https://vixsrc.to/api/movie/550');
        assert.equal(upstream.calls.length, 1);
        assert.equal(upstream.calls[0].init.headers.Referer, 'https://vixsrc.to');
        assert.equal(upstream.calls[0].init.headers['Accept-Encoding'], 'identity');
        assert.equal(upstream.calls[0].init.redirect, 'manual');
    });
});

test('discovery refuses a host outside the provider allowlist', async (t) => {
    await withGateway(t, {}, async (gateway) => {
        const response = await gateway.post('/api/proxy', {
            provider: 'ref-vixsrc',
            url: 'https://evil.example/api/movie/550',
        });
        assert.equal(response.status, 403);
        const body = await response.json();
        assert.match(body.error, /not allowed|not public/i);
    });
});

test('discovery refuses an unknown provider', async (t) => {
    await withGateway(t, {}, async (gateway) => {
        const response = await gateway.post('/api/proxy', { provider: 'ref-nope', url: 'https://vixsrc.to/api' });
        assert.equal(response.status, 403);
    });
});

test('a redirect to a cloud metadata address is refused', async (t) => {
    const upstream = fakeUpstream(
        new Map([
            [
                'https://vixsrc.to/api/movie/550',
                () =>
                    upstreamResponse('', {
                        status: 302,
                        headers: { location: 'https://169.254.169.254/latest/meta-data/' },
                    }),
            ],
        ]),
    );
    await withGateway(t, { fetchImpl: upstream }, async (gateway) => {
        const response = await gateway.post('/api/proxy', {
            provider: 'ref-vixsrc',
            url: 'https://vixsrc.to/api/movie/550',
        });
        assert.equal(response.status, 403);
        assert.equal(upstream.calls.length, 1);
    });
});

test('upstream error statuses are passed through so adapters can classify them', async (t) => {
    const upstream = fakeUpstream(
        new Map([['https://vixsrc.to/api/movie/550', () => upstreamResponse('denied', { status: 403 })]]),
    );
    await withGateway(t, { fetchImpl: upstream }, async (gateway) => {
        const response = await gateway.post('/api/proxy', {
            provider: 'ref-vixsrc',
            url: 'https://vixsrc.to/api/movie/550',
        });
        assert.equal(response.status, 403);
        assert.equal(await response.text(), 'denied');
        assert.equal(response.headers.get('x-swift-status'), '403');
    });
});

test('the request body is bounded', async (t) => {
    await withGateway(t, { config: makeConfig({ GATEWAY_MAX_BODY_BYTES: '1024' }) }, async (gateway) => {
        const response = await gateway.post('/api/proxy', {
            provider: 'ref-vixsrc',
            url: 'https://vixsrc.to/api',
            body: 'x'.repeat(2048),
        });
        assert.equal(response.status, 413);
    });
});

test('signing accepts a relay provider media host and rejects the rest', async (t) => {
    await withGateway(t, {}, async (gateway) => {
        const ok = await gateway.post('/api/media/sign', {
            provider: 'ref-onetouchtv',
            url: 'https://akm-cdn-play.hitv.ltd/x/master.m3u8',
        });
        assert.equal(ok.status, 200);
        const signed = await ok.json();
        assert.match(signed.url, /^https:\/\/gateway\.test\/media\?t=/);
        assert.ok(signed.expiresAt > Date.now());

        const direct = await gateway.post('/api/media/sign', {
            provider: 'ref-vixsrc',
            url: 'https://vixsrc.to/playlist/a',
        });
        assert.equal(direct.status, 403);

        const wrongHost = await gateway.post('/api/media/sign', {
            provider: 'ref-onetouchtv',
            url: 'https://evil.example/x/master.m3u8',
        });
        assert.equal(wrongHost.status, 403);
    });
});

test('the relay rewrites an HLS playlist into fresh signed URLs with the same expiry', async (t) => {
    const playlist = [
        '#EXTM3U',
        '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="English",URI="audio/en.m3u8"',
        '#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=1280x720,AUDIO="a"',
        'v720/index.m3u8',
        '#EXT-X-KEY:METHOD=AES-128,URI="key.bin"',
        '#EXT-X-MAP:URI="init.mp4"',
        '#EXTINF:6.0,',
        'seg-1.m4s',
        '#EXT-X-ENDLIST',
    ].join('\n');
    const upstream = fakeUpstream(
        new Map([
            [
                'https://akm-cdn-play.hitv.ltd/x/master.m3u8',
                () => upstreamResponse(playlist, { headers: { 'content-type': 'application/vnd.apple.mpegurl' } }),
            ],
        ]),
    );
    await withGateway(t, { fetchImpl: upstream }, async (gateway) => {
        const sign = await gateway.post('/api/media/sign', {
            provider: 'ref-onetouchtv',
            url: 'https://akm-cdn-play.hitv.ltd/x/master.m3u8',
        });
        const { url } = await sign.json();
        const path = new URL(url).pathname + new URL(url).search;
        const response = await fetch(`${gateway.origin}${path}`);
        assert.equal(response.status, 200);
        assert.match(response.headers.get('content-type'), /mpegurl/);
        const text = await response.text();
        assert.ok(text.includes('v720/index.m3u8') === false);
        assert.ok(text.includes('seg-1.m4s') === false);
        assert.ok(text.includes(`${gateway.config.publicOrigin}/media?t=`));

        const childToken = /\/media\?t=([A-Za-z0-9_.-]+)/.exec(text)?.[1];
        assert.ok(childToken);
        const child = verifyToken(childToken, gateway.config.tokenSecret);
        assert.equal(child.provider, 'ref-onetouchtv');
        assert.ok(
            child.url === 'https://akm-cdn-play.hitv.ltd/x/v720/index.m3u8' ||
                child.url === 'https://akm-cdn-play.hitv.ltd/x/audio/en.m3u8' ||
                child.url === 'https://akm-cdn-play.hitv.ltd/x/key.bin' ||
                child.url === 'https://akm-cdn-play.hitv.ltd/x/init.mp4' ||
                child.url === 'https://akm-cdn-play.hitv.ltd/x/seg-1.m4s',
            child.url,
        );
        const parent = verifyToken(tokenFromMediaUrl(url), gateway.config.tokenSecret);
        assert.equal(child.expiresAt, parent.expiresAt);
    });
});

test('a playlist that points at an unapproved child host is refused', async (t) => {
    const upstream = fakeUpstream(
        new Map([
            [
                'https://akm-cdn-play.hitv.ltd/x/master.m3u8',
                () =>
                    upstreamResponse('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nhttps://evil.example/x.m3u8', {
                        headers: { 'content-type': 'application/vnd.apple.mpegurl' },
                    }),
            ],
        ]),
    );
    await withGateway(t, { fetchImpl: upstream }, async (gateway) => {
        const sign = await gateway.post('/api/media/sign', {
            provider: 'ref-onetouchtv',
            url: 'https://akm-cdn-play.hitv.ltd/x/master.m3u8',
        });
        const { url } = await sign.json();
        const response = await fetch(`${gateway.origin}${new URL(url).pathname}${new URL(url).search}`);
        assert.ok(response.status >= 400);
    });
});

test('range requests and 206 responses pass through unchanged', async (t) => {
    const upstream = fakeUpstream(
        new Map([
            [
                'https://bcdn.hakunaymatata.com/v.mp4',
                () =>
                    upstreamResponse('abcd', {
                        status: 206,
                        headers: {
                            'content-type': 'video/mp4',
                            'content-range': 'bytes 0-3/100',
                            'accept-ranges': 'bytes',
                        },
                    }),
            ],
        ]),
    );
    await withGateway(t, { fetchImpl: upstream }, async (gateway) => {
        const sign = await gateway.post('/api/media/sign', {
            provider: 'ref-vidlink',
            url: 'https://bcdn.hakunaymatata.com/v.mp4',
        });
        const { url } = await sign.json();
        const response = await fetch(`${gateway.origin}${new URL(url).pathname}${new URL(url).search}`, {
            headers: { range: 'bytes=0-3' },
        });
        assert.equal(response.status, 206);
        assert.equal(response.headers.get('content-range'), 'bytes 0-3/100');
        assert.equal(await response.text(), 'abcd');
        assert.equal(upstream.calls[0].init.headers.Range, 'bytes=0-3');
    });
});

test('HEAD relays headers without a body', async (t) => {
    const upstream = fakeUpstream(
        new Map([
            [
                'https://bcdn.hakunaymatata.com/v.mp4',
                () =>
                    upstreamResponse(null, {
                        status: 200,
                        headers: { 'content-type': 'video/mp4', 'content-length': '100' },
                    }),
            ],
        ]),
    );
    await withGateway(t, { fetchImpl: upstream }, async (gateway) => {
        const sign = await gateway.post('/api/media/sign', {
            provider: 'ref-vidlink',
            url: 'https://bcdn.hakunaymatata.com/v.mp4',
        });
        const { url } = await sign.json();
        const response = await fetch(`${gateway.origin}${new URL(url).pathname}${new URL(url).search}`, {
            method: 'HEAD',
        });
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('content-type'), 'video/mp4');
        assert.equal(await response.text(), '');
    });
});

test('an expired, tampered or foreign token is refused', async (t) => {
    await withGateway(t, {}, async (gateway) => {
        const expired = signToken(
            { url: 'https://akm-cdn-play.hitv.ltd/x.m3u8', provider: 'ref-onetouchtv', expiresAt: Date.now() - 1 },
            gateway.config.tokenSecret,
        );
        assert.equal((await fetch(`${gateway.origin}/media?t=${expired}`)).status, 401);

        const token = signToken(
            { url: 'https://akm-cdn-play.hitv.ltd/x.m3u8', provider: 'ref-onetouchtv', expiresAt: Date.now() + 60_000 },
            gateway.config.tokenSecret,
        );
        assert.equal((await fetch(`${gateway.origin}/media?t=${token}x`)).status, 401);

        const foreign = signToken(
            { url: 'https://evil.example/x.m3u8', provider: 'ref-onetouchtv', expiresAt: Date.now() + 60_000 },
            gateway.config.tokenSecret,
        );
        assert.equal((await fetch(`${gateway.origin}/media?t=${foreign}`)).status, 403);
    });
});

test('the media rate limit is separate and enforced', async (t) => {
    const upstream = fakeUpstream(
        new Map([
            [
                'https://akm-cdn-play.hitv.ltd/x/seg.ts',
                () => upstreamResponse('data', { headers: { 'content-type': 'video/mp2t' } }),
            ],
        ]),
    );
    await withGateway(
        t,
        { fetchImpl: upstream, config: makeConfig({ GATEWAY_RATE_LIMIT_MEDIA_PER_MINUTE: '1' }) },
        async (gateway) => {
            const sign = await gateway.post('/api/media/sign', {
                provider: 'ref-onetouchtv',
                url: 'https://akm-cdn-play.hitv.ltd/x/seg.ts',
            });
            const { url } = await sign.json();
            const path = `${new URL(url).pathname}${new URL(url).search}`;
            assert.equal((await fetch(`${gateway.origin}${path}`)).status, 200);
            assert.equal((await fetch(`${gateway.origin}${path}`)).status, 429);
        },
    );
});

test('methods and unknown routes fail with safe errors', async (t) => {
    await withGateway(t, {}, async (gateway) => {
        assert.equal((await fetch(`${gateway.origin}/api/proxy`)).status, 405);
        assert.equal((await fetch(`${gateway.origin}/nope`)).status, 404);
        assert.equal((await fetch(`${gateway.origin}/media`)).status, 401);
        const metrics = await gateway.json('/metrics');
        assert.match(metrics.text, /swift_gateway_requests_total/);
    });
});
