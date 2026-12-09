/**
 * Errors that may cross the wire. The public message is deliberately short and
 * generic; the code is what tests and logs use. Anything else becomes a 500.
 */

export class GatewayError extends Error {
    constructor(code, status = 400, message = 'Bad request') {
        super(message);
        this.name = 'GatewayError';
        this.code = code;
        this.status = status;
        this.publicMessage = message;
    }
}

export const errors = {
    badRequest: (message = 'Bad request') => new GatewayError('bad_request', 400, message),
    unauthorized: (message = 'Unauthorized') => new GatewayError('unauthorized', 401, message),
    forbidden: (message = 'Forbidden') => new GatewayError('forbidden', 403, message),
    notFound: (message = 'Not found') => new GatewayError('not_found', 404, message),
    method: (message = 'Method not allowed') => new GatewayError('method_not_allowed', 405, message),
    tooLarge: (message = 'Request too large') => new GatewayError('too_large', 413, message),
    rateLimited: (message = 'Too many requests') => new GatewayError('rate_limited', 429, message),
    timeout: (message = 'Upstream timed out') => new GatewayError('upstream_timeout', 504, message),
    upstream: (message = 'Upstream request failed') => new GatewayError('upstream_failed', 502, message),
    token: (message = 'Invalid or expired token') => new GatewayError('invalid_token', 401, message),
    target: (message = 'Target not allowed') => new GatewayError('target_not_allowed', 403, message),
};
