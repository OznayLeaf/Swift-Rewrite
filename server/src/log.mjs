/**
 * One structured JSON line per event. Nothing here may receive a full URL,
 * query string, token, cookie or request body: callers pass hosts, provider
 * ids and token ids only. `redactUrl` exists for the accidental case.
 */

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

export function redactUrl(value) {
    try {
        const url = new URL(String(value));
        return `${url.protocol}//${url.host}${url.pathname}`;
    } catch {
        return '';
    }
}

export function createLogger({ stream = process.stdout, level = process.env.GATEWAY_LOG_LEVEL || 'info' } = {}) {
    const threshold = LEVELS[level] ?? LEVELS.info;
    const write = (entry) => {
        try {
            stream.write(`${JSON.stringify(entry)}\n`);
        } catch {
            // A closed stdout must never take the process down.
        }
    };
    const log = (name, fields = {}) => {
        if ((LEVELS[name] ?? LEVELS.info) < threshold) return;
        write({ ts: new Date().toISOString(), level: name, ...fields });
    };
    return {
        debug: (event, fields) => log('debug', { event, ...fields }),
        info: (event, fields) => log('info', { event, ...fields }),
        warn: (event, fields) => log('warn', { event, ...fields }),
        error: (event, fields) => log('error', { event, ...fields }),
    };
}
