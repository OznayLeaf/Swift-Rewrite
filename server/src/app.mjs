/**
 * HTTP surface of the gateway.
 *
 *   POST /api/proxy       provider discovery through the provider allowlist
 *   POST /api/media/sign  exchange a resolved media URL for a signed relay URL
 *   GET  /media?t=...     signed media relay (Range, HEAD, HLS rewriting)
 *   GET  /health          liveness + what is enabled
 *   GET  /metrics         aggregate counters (no URLs, no tokens)
 *
 * The browser never chooses a host freely: discovery hosts come from the
 * provider allowlist, media hosts are validated again on every token, and the
 * token itself is the only thing the client holds.
 */

import { createHash, randomUUID } from 'node:crypto';
import http from 'node:http';
import { Readable } from 'node:stream';

import { GatewayError, errors } from './errors.mjs';
import { looksLikePlaylistBody, looksLikePlaylistContentType, looksLikePlaylistPath, rewritePlaylist } from './hls.mjs';
import { createLogger } from './log.mjs';
import { assertTarget, hostMatches } from './security.mjs';
import { signToken, verifyToken } from './tokens.mjs';
import { fetchWithRedirects, readLimited } from './upstream.mjs';

const EXPOSED_HEADERS =
    'Content-Length, Content-Range, Accept-Ranges, Content-Type, X-Swift-Status, X-Swift-Final-Url';
const FORWARDED_DISCOVERY_HEADERS = [
    'content-type',
    'content-disposition',
    'accept-ranges',
    'etag',
    'last-modified',
];
const FORWARDED_MEDIA_HEADERS = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified'];
const SENSITIVE_HEADERS = new Set(['cookie', 'authorization', 'host', 'connection', 'proxy-authorization']);

function clientKey(req, trustProxy) {
    const forwarded = trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',')[0]?.trim() : '';
    const address = forwarded || req.socket.remoteAddress || 'unknown';
    return createHash('sha256').update(address).digest('hex').slice(0, 16);
}

function createRateLimiter(limit, windowMs = 60_000) {
    const buckets = new Map();
    return {
        take(key, now = Date.now()) {
            let bucket = buckets.get(key);
            if (!bucket || now - bucket.start >= windowMs) {
                bucket = { start: now, count: 0 };
                buckets.set(key, bucket);
            }
            bucket.count += 1;
            if (buckets.size > 10_000) {
                for (const [entryKey, entry] of buckets) {
                    if (now - entry.start >= windowMs) buckets.delete(entryKey);
                }
            }
            return bucket.count <= limit;
        },
    };
}

function createSemaphore(max, maxQueue = 256) {
    let active = 0;
    const queue = [];
    const release = () => {
        active -= 1;
        const next = queue.shift();
        if (next) {
            active += 1;
            next.resolve(release);
        }
    };
    return {
        async acquire(signal) {
            if (signal?.aborted) throw errors.timeout('Request cancelled');
            if (active < max) {
                active += 1;
                return release;
            }
            if (queue.length >= maxQueue) throw new GatewayError('busy', 503, 'Gateway busy');
            return new Promise((resolve, reject) => {
                const entry = { resolve, reject };
                const onAbort = () => {
                    const index = queue.indexOf(entry);
                    if (index >= 0) queue.splice(index, 1);
                    reject(errors.timeout('Request cancelled'));
                };
                if (signal) signal.addEventListener('abort', onAbort, { once: true });
                const wrapped = (value) => {
                    signal?.removeEventListener('abort', onAbort);
                    resolve(value);
                };
                entry.resolve = wrapped;
                queue.push(entry);
            });
        },
        get active() {
            return active;
        },
    };
}

function readRequestBody(req, maxBytes) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let total = 0;
        let done = false;
        const fail = (error) => {
            if (done) return;
            done = true;
            reject(error);
        };
        req.on('data', (chunk) => {
            if (done) return;
            total += chunk.length;
            if (total > maxBytes) {
                fail(errors.tooLarge());
                // Drain the rest instead of resetting the socket: the client
                // must receive the 413, not a connection error.
                req.removeAllListeners('data');
                req.resume();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => {
            if (done) return;
            done = true;
            resolve(Buffer.concat(chunks));
        });
        req.on('error', fail);
        req.on('aborted', () => fail(errors.badRequest('Request aborted')));
    });
}

async function readJson(req, maxBytes) {
    const type = String(req.headers['content-type'] ?? '').toLowerCase();
    if (!type.includes('application/json')) throw errors.badRequest('Expected application/json');
    const body = await readRequestBody(req, maxBytes);
    let parsed;
    try {
        parsed = JSON.parse(body.toString('utf8'));
    } catch {
        throw errors.badRequest('Malformed JSON');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw errors.badRequest('Expected a JSON object');
    }
    return parsed;
}

function cleanHeaders(source) {
    const out = {};
    for (const [name, value] of Object.entries(source ?? {})) {
        if (SENSITIVE_HEADERS.has(name.toLowerCase())) continue;
        if (value === undefined || value === null) continue;
        out[name] = String(value);
    }
    return out;
}

function upstreamHeaders(response, allowed) {
    const out = {};
    for (const name of allowed) {
        const value = response.headers.get(name);
        if (value !== null) out[name] = value;
    }
    return out;
}

function pipeBody(res, body, { metrics, idleTimeoutMs, onIdle }) {
    if (!body) {
        res.end();
        return Promise.resolve();
    }
    const reader = Readable.fromWeb(body);
    return new Promise((resolve) => {
        let finished = false;
        let timer = null;
        const finish = () => {
            if (finished) return;
            finished = true;
            if (timer) clearTimeout(timer);
            resolve();
        };
        const arm = () => {
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => {
                reader.destroy(errors.timeout('Media stream stalled'));
                onIdle?.();
                finish();
            }, idleTimeoutMs);
        };
        arm();
        reader.on('data', (chunk) => {
            metrics.bytesOut += chunk.length;
            arm();
        });
        reader.on('end', finish);
        reader.on('error', finish);
        res.on('finish', finish);
        res.on('close', () => {
            if (!res.writableFinished) reader.destroy();
            finish();
        });
        reader.pipe(res);
    });
}

function encodedHeaderUrl(url) {
    // Header values are latin-1; encodeURI keeps it ASCII while the client
    // decodes it back into the exact final URL.
    return encodeURI(url);
}

export function createApp({ config, providers, fetchImpl = globalThis.fetch, logger = createLogger(), now = Date.now, resolver } = {}) {
    if (!config) throw new Error('createApp requires config');
    if (!Array.isArray(providers) || providers.length === 0) throw new Error('createApp requires providers');
    const byId = new Map(providers.map((provider) => [provider.id, provider]));
    const allowedOrigins = new Set([...config.clientOrigins, ...config.devOrigins]);
    const generalLimiter = createRateLimiter(config.rateLimitPerMinute);
    const mediaLimiter = createRateLimiter(config.rateLimitMediaPerMinute);
    const semaphore = createSemaphore(config.maxConcurrentUpstream);
    const startedAt = Date.now();
    const metrics = {
        requests: 0,
        discovery: 0,
        media: 0,
        playlistsRewritten: 0,
        denied: 0,
        rateLimited: 0,
        upstreamErrors: 0,
        bytesIn: 0,
        bytesOut: 0,
    };

    const validate = (raw, provider, hosts) =>
        assertTarget(raw, {
            allowHttp: config.allowHttp,
            allowPrivateTargets: config.allowPrivateTargets,
            resolver,
            hosts,
            label: provider ? `${provider.name} ${hosts === provider.mediaHosts ? 'media' : 'discovery'} URL` : 'target',
        });

    const buildMediaUrl = (absoluteUrl, provider, expiresAt) => {
        const parsed = new URL(absoluteUrl);
        if (parsed.protocol !== 'https:' && !(config.allowHttp && parsed.protocol === 'http:')) {
            throw errors.target('Playlist child must use https');
        }
        if (!hostMatches(parsed.hostname, provider.mediaHosts)) {
            throw errors.target('Playlist child host is not allowed for this provider');
        }
        const token = signToken({ url: absoluteUrl, provider: provider.id, expiresAt }, config.tokenSecret);
        return `${config.publicOrigin}/media?t=${token}`;
    };

    const setCommon = (req, res, requestId) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Referrer-Policy', 'no-referrer');
        res.setHeader('X-Request-Id', requestId);
        res.setHeader('Cache-Control', 'no-store');
    };

    const applyCors = (req, res) => {
        const origin = String(req.headers.origin ?? '');
        if (!origin) return true;
        if (!allowedOrigins.has(origin)) return false;
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Expose-Headers', EXPOSED_HEADERS);
        return true;
    };

    const sendJson = (res, status, body) => {
        const payload = Buffer.from(JSON.stringify(body));
        res.statusCode = status;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Length', String(payload.length));
        res.end(payload);
    };

    const sendText = (res, status, text, contentType = 'text/plain; charset=utf-8') => {
        const payload = Buffer.from(text);
        res.statusCode = status;
        res.setHeader('Content-Type', contentType);
        res.setHeader('Content-Length', String(payload.length));
        res.end(payload);
    };

    const handleDiscovery = async (req, res) => {
        const body = await readJson(req, config.maxBodyBytes);
        const provider = byId.get(String(body.provider ?? ''));
        if (!provider) throw errors.forbidden('Provider is not enabled for the web gateway');

        const target = String(body.url ?? '');
        if (!target) throw errors.badRequest('Missing url');
        const method = String(body.method ?? 'GET').toUpperCase();
        if (!['GET', 'HEAD', 'POST'].includes(method)) throw errors.method();

        const upstreamBody = body.body === undefined ? undefined : String(body.body);
        if (upstreamBody !== undefined && Buffer.byteLength(upstreamBody) > config.maxBodyBytes) {
            throw errors.tooLarge();
        }
        await validate(target, provider, provider.discoveryHosts);

        const client = new AbortController();
        const onClose = () => {
            if (!res.writableFinished) client.abort();
        };
        res.on('close', onClose);

        const release = await semaphore.acquire(client.signal);
        try {
            const { response, finalUrl } = await fetchWithRedirects(target, {
                method,
                headers: cleanHeaders(provider.requestHeaders),
                body: upstreamBody,
                signal: client.signal,
                fetchImpl,
                maxRedirects: config.maxRedirects,
                timeoutMs: config.discoveryTimeoutMs,
                validate: (url) => validate(url, provider, provider.discoveryHosts),
            });
            const allowed = FORWARDED_DISCOVERY_HEADERS;
            const headers = upstreamHeaders(response, allowed);
            let payload;
            if (method === 'HEAD') {
                payload = Buffer.alloc(0);
            } else {
                payload = Buffer.from(await readLimited(response, config.maxPlaylistBytes));
            }
            metrics.bytesIn += payload.length;
            res.statusCode = response.status >= 200 && response.status <= 599 ? response.status : 502;
            for (const [name, value] of Object.entries(headers)) {
                if (name === 'content-length') continue;
                res.setHeader(name, value);
            }
            res.setHeader('Content-Length', String(payload.length));
            res.setHeader('X-Swift-Status', String(response.status));
            res.setHeader('X-Swift-Final-Url', encodedHeaderUrl(finalUrl));
            metrics.discovery += 1;
            if (method === 'HEAD') res.end();
            else res.end(payload);
        } catch (error) {
            if (error instanceof GatewayError) {
                metrics.upstreamErrors += 1;
            }
            throw error;
        } finally {
            res.removeListener('close', onClose);
            release();
        }
    };

    const handleSign = async (req, res) => {
        const body = await readJson(req, config.maxBodyBytes);
        const provider = byId.get(String(body.provider ?? ''));
        if (!provider) throw errors.forbidden('Provider is not enabled for the web gateway');
        if (!provider.relayMedia) throw errors.forbidden('Provider media is played directly');
        const target = String(body.url ?? '');
        if (!target) throw errors.badRequest('Missing url');
        await validate(target, provider, provider.mediaHosts);
        const expiresAt = now() + config.tokenTtlSeconds * 1000;
        const token = signToken({ url: target, provider: provider.id, expiresAt }, config.tokenSecret);
        sendJson(res, 200, { url: `${config.publicOrigin}/media?t=${token}`, expiresAt });
    };

    const handleMedia = async (req, res, query, requestId) => {
        const token = String(query.searchParams.get('t') ?? '');
        if (!token) throw errors.token();
        const payload = verifyToken(token, config.tokenSecret, now());
        const provider = byId.get(payload.provider);
        if (!provider || !provider.relayMedia) throw errors.token();
        await validate(payload.url, provider, provider.mediaHosts);

        const range = String(req.headers.range ?? '');
        const method = req.method === 'HEAD' ? 'HEAD' : 'GET';
        const client = new AbortController();
        const onClose = () => {
            if (!res.writableFinished) client.abort();
        };
        res.on('close', onClose);

        const release = await semaphore.acquire(client.signal);
        let released = false;
        const done = () => {
            if (released) return;
            released = true;
            release();
            res.removeListener('close', onClose);
        };

        try {
            const headers = cleanHeaders(provider.mediaHeaders);
            if (range) headers.Range = range;
            const ifRange = req.headers['if-range'];
            if (typeof ifRange === 'string') headers['If-Range'] = ifRange;

            const { response, finalUrl } = await fetchWithRedirects(payload.url, {
                method,
                headers,
                signal: client.signal,
                fetchImpl,
                maxRedirects: config.maxRedirects,
                timeoutMs: config.upstreamTimeoutMs,
                validate: (url) => validate(url, provider, provider.mediaHosts),
            });

            const contentType = response.headers.get('content-type') ?? 'application/octet-stream';
            const finalPath = (() => {
                try {
                    return new URL(finalUrl).pathname;
                } catch {
                    return '';
                }
            })();
            const playlistCandidate =
                method === 'GET' &&
                !range &&
                (looksLikePlaylistContentType(contentType) || looksLikePlaylistPath(finalPath));

            if (playlistCandidate) {
                const bytes = await readLimited(response, config.maxPlaylistBytes);
                metrics.bytesIn += bytes.length;
                const text = new TextDecoder('utf-8').decode(bytes);
                if (looksLikePlaylistBody(text)) {
                    let rewritten;
                    try {
                        rewritten = rewritePlaylist(text, finalUrl, (child) =>
                            buildMediaUrl(child, provider, payload.expiresAt),
                        );
                    } catch (error) {
                        if (error instanceof GatewayError) throw error;
                        throw errors.upstream('Playlist could not be rewritten');
                    }
                    const encoded = Buffer.from(rewritten.text, 'utf8');
                    res.statusCode = 200;
                    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
                    res.setHeader('Content-Length', String(encoded.length));
                    res.setHeader('Accept-Ranges', 'bytes');
                    metrics.bytesOut += encoded.length;
                    metrics.media += 1;
                    metrics.playlistsRewritten += 1;
                    logger.info('media_playlist', {
                        requestId,
                        provider: provider.id,
                        tokenId: payload.id,
                        rewritten: rewritten.rewritten,
                        skipped: rewritten.skipped,
                        status: 200,
                    });
                    res.end(encoded);
                    return;
                }
                // Not a playlist after all: serve the buffered body unchanged.
                metrics.bytesIn += 0;
                res.statusCode = response.status;
                for (const [name, value] of Object.entries(upstreamHeaders(response, FORWARDED_MEDIA_HEADERS))) {
                    res.setHeader(name, value);
                }
                res.setHeader('Content-Length', String(bytes.length));
                metrics.bytesOut += bytes.length;
                metrics.media += 1;
                res.end(bytes);
                return;
            }

            res.statusCode = response.status;
            for (const [name, value] of Object.entries(upstreamHeaders(response, FORWARDED_MEDIA_HEADERS))) {
                res.setHeader(name, value);
            }
            metrics.media += 1;
            logger.info('media_stream', {
                requestId,
                provider: provider.id,
                tokenId: payload.id,
                status: response.status,
                range: range ? 'yes' : 'no',
                host: new URL(finalUrl).hostname,
            });
            await pipeBody(res, response.body, {
                metrics,
                idleTimeoutMs: config.mediaIdleTimeoutMs,
                onIdle: () => client.abort(),
            });
        } catch (error) {
            if (!res.headersSent) throw error;
            // Mid-stream failures cannot become a clean error response.
            res.destroy();
        } finally {
            done();
        }
    };

    const handle = async (req, res) => {
        const requestId = randomUUID();
        const started = Date.now();
        setCommon(req, res, requestId);
        const originAllowed = applyCors(req, res);
        const pathname = (() => {
            try {
                return new URL(req.url ?? '/', 'http://gateway.invalid').pathname;
            } catch {
                return '/';
            }
        })();

        if (req.method === 'OPTIONS') {
            if (originAllowed) {
                res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, OPTIONS');
                res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
                res.setHeader('Access-Control-Max-Age', '600');
            }
            res.statusCode = 204;
            res.end();
            return;
        }

        if (!originAllowed) {
            metrics.denied += 1;
            logger.warn('origin_denied', { requestId, host: String(req.headers.host ?? '') });
            sendJson(res, 403, { error: 'Origin not allowed' });
            return;
        }

        metrics.requests += 1;
        const ipKey = clientKey(req, config.trustProxy);
        const isMedia = pathname === '/media';
        const limiter = isMedia ? mediaLimiter : generalLimiter;
        if (!limiter.take(ipKey, now())) {
            metrics.rateLimited += 1;
            sendJson(res, 429, { error: 'Too many requests' });
            return;
        }

        try {
            if (pathname === '/health' && req.method === 'GET') {
                sendJson(res, 200, {
                    ok: true,
                    service: 'swift-gateway',
                    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
                    providers: providers.map((provider) => provider.id),
                });
                return;
            }
            if (pathname === '/metrics' && req.method === 'GET') {
                const lines = [
                    `swift_gateway_requests_total ${metrics.requests}`,
                    `swift_gateway_discovery_total ${metrics.discovery}`,
                    `swift_gateway_media_total ${metrics.media}`,
                    `swift_gateway_playlists_rewritten_total ${metrics.playlistsRewritten}`,
                    `swift_gateway_denied_total ${metrics.denied}`,
                    `swift_gateway_rate_limited_total ${metrics.rateLimited}`,
                    `swift_gateway_upstream_errors_total ${metrics.upstreamErrors}`,
                    `swift_gateway_bytes_in_total ${metrics.bytesIn}`,
                    `swift_gateway_bytes_out_total ${metrics.bytesOut}`,
                    `swift_gateway_active_upstream ${semaphore.active}`,
                ];
                sendText(res, 200, `${lines.join('\n')}\n`);
                return;
            }
            if (pathname === '/api/proxy') {
                if (req.method !== 'POST') throw errors.method();
                await handleDiscovery(req, res);
                return;
            }
            if (pathname === '/api/media/sign') {
                if (req.method !== 'POST') throw errors.method();
                await handleSign(req, res);
                return;
            }
            if (pathname === '/media') {
                if (req.method !== 'GET' && req.method !== 'HEAD') throw errors.method();
                const query = new URL(req.url ?? '/', 'http://gateway.invalid');
                await handleMedia(req, res, query, requestId);
                return;
            }
            throw errors.notFound();
        } catch (error) {
            const known = error instanceof GatewayError;
            const status = known ? error.status : 500;
            if (known) {
                if (status >= 400) metrics.denied += status === 429 ? 0 : 1;
            } else {
                metrics.upstreamErrors += 1;
                logger.error('unhandled', {
                    requestId,
                    message: error instanceof Error ? error.message.slice(0, 160) : 'unknown',
                });
            }
            logger.info('request', {
                requestId,
                method: req.method,
                route: pathname,
                status,
                ms: Date.now() - started,
            });
            if (!res.headersSent) {
                sendJson(res, status, { error: known ? error.publicMessage : 'Gateway error' });
            } else {
                res.destroy();
            }
        }
    };

    return {
        handler: (req, res) => {
            void handle(req, res);
        },
        metrics,
        config,
        providers,
    };
}

/** Convenience for tests and `src/index.mjs`. */
export function createServer(options) {
    const app = createApp(options);
    const server = http.createServer(app.handler);
    return { server, app };
}
