/**
 * Process entry point: listen on loopback (Caddy terminates TLS), log a
 * redacted configuration summary, and shut down cleanly on SIGTERM/SIGINT.
 */

import http from 'node:http';

import { createApp } from './app.mjs';
import { loadConfig, loadProviders } from './config.mjs';
import { createLogger } from './log.mjs';

const logger = createLogger();

function main() {
    let config;
    let providers;
    try {
        config = loadConfig(process.env);
        providers = loadProviders(config.providersFile);
    } catch (error) {
        logger.error('config_invalid', { message: error instanceof Error ? error.message : 'unknown' });
        process.exitCode = 1;
        return;
    }

    if (config.generatedSecret) {
        logger.warn('dev_token_secret', {
            message: 'GATEWAY_TOKEN_SECRET is unset; using a dev-only secret. Tokens die on restart.',
        });
    }

    const app = createApp({ config, providers, logger });
    const server = http.createServer(app.handler);
    server.keepAliveTimeout = 65_000;
    server.headersTimeout = 70_000;

    server.on('clientError', (error, socket) => {
        if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
        logger.debug('client_error', { message: error.message.slice(0, 120) });
    });

    server.listen(config.port, config.host, () => {
        logger.info('listening', {
            host: config.host,
            port: config.port,
            publicOrigin: config.publicOrigin,
            providers: providers.map((provider) => provider.id),
            relay: providers.filter((provider) => provider.relayMedia).map((provider) => provider.id),
            direct: providers.filter((provider) => provider.directMedia).map((provider) => provider.id),
        });
    });

    let closing = false;
    const shutdown = (signal) => {
        if (closing) return;
        closing = true;
        logger.info('shutdown', { signal });
        server.close(() => {
            logger.info('shutdown_complete', {});
            process.exit(0);
        });
        server.closeIdleConnections?.();
        setTimeout(() => {
            logger.warn('shutdown_forced', {});
            server.closeAllConnections?.();
            process.exit(0);
        }, 10_000).unref();
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('unhandledRejection', (reason) => {
        logger.error('unhandled_rejection', {
            message: reason instanceof Error ? reason.message.slice(0, 160) : 'unknown',
        });
    });
    process.on('uncaughtException', (error) => {
        logger.error('uncaught_exception', { message: error.message.slice(0, 160) });
        shutdown('uncaughtException');
    });
}

main();
