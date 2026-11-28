/**
 * The portability audit rules (architecture.md 16.3).
 *
 * Shared so that `core/build.mjs` (the CinePro bundle) and
 * `scripts/reference-audit.mjs` (the reference resolver adapters) are judged by
 * exactly the same allowlist instead of two copies that can drift.
 */

/** Imports a portable provider may use. Anything else fails the audit. */
export const ALLOWED_BARE = new Set(['@omss/framework', 'crypto', 'crypto-js', 'cheerio/slim']);

/** Node-only or server-only surface that must never reach the bundle. */
export const BANNED = [
    { rule: 'fs', re: /from\s+['"](node:)?fs(\/promises)?['"]/ },
    { rule: 'net/tls/dns', re: /from\s+['"](node:)?(net|tls|dns|http|https|http2)['"]/ },
    { rule: 'child_process', re: /from\s+['"](node:)?child_process['"]|require\(['"]child_process['"]\)/ },
    { rule: 'worker_threads', re: /worker_threads/ },
    { rule: 'zlib/stream/os/path/vm', re: /from\s+['"](node:)?(zlib|stream|os|path|vm|cluster|dgram)['"]/ },
    { rule: 'dotenv', re: /from\s+['"]dotenv['"]/ },
    { rule: 'fastify', re: /from\s+['"]fastify['"]|@fastify\// },
    { rule: 'ioredis', re: /from\s+['"]ioredis['"]/ },
    { rule: 'cheerio (full)', re: /from\s+['"]cheerio['"]/ },
    { rule: 'browser automation', re: /puppeteer|playwright|selenium|jsdom/i },
    { rule: 'native addon', re: /\.node['"]|node-gyp|binding\.gyp/ },
];

/**
 * ES-module audit: bare specifiers must be in ALLOWED_BARE, plus the regex
 * rules above. `label` is only used in the message.
 */
export function auditImports(source, label) {
    const reasons = [];
    const importRe = /(?:from\s+|import\s*\(\s*)['"]([^'"]+)['"]/g;
    for (const match of source.matchAll(importRe)) {
        const specifier = match[1];
        if (specifier.startsWith('.') || specifier.startsWith('/')) continue;
        if (ALLOWED_BARE.has(specifier)) continue;
        reasons.push(`imports '${specifier}' in ${label}`);
    }
    for (const { rule, re } of BANNED) {
        if (re.test(source)) reasons.push(`${rule} in ${label}`);
    }
    return reasons;
}

/**
 * CommonJS audit. The reference resolvers are `.cjs` and use `require(...)`,
 * which the ES-import rule above does not see at all — so the same question is
 * asked again with the same allowlist and the same banned list.
 */
const BANNED_CJS = new Set([
    'fs',
    'node:fs',
    'fs/promises',
    'node:fs/promises',
    'net',
    'node:net',
    'tls',
    'node:tls',
    'dns',
    'node:dns',
    'http',
    'node:http',
    'https',
    'node:https',
    'http2',
    'node:http2',
    'child_process',
    'node:child_process',
    'worker_threads',
    'node:worker_threads',
    'zlib',
    'node:zlib',
    'stream',
    'node:stream',
    'os',
    'node:os',
    'path',
    'node:path',
    'vm',
    'node:vm',
    'cluster',
    'node:cluster',
    'dgram',
    'node:dgram',
    'dotenv',
    'fastify',
    'ioredis',
    'cheerio',
]);

export function auditRequires(source, label) {
    const reasons = [];
    const requireRe = /require\(\s*['"]([^'"]+)['"]\s*\)/g;
    for (const match of source.matchAll(requireRe)) {
        const specifier = match[1];
        if (specifier.startsWith('.') || specifier.startsWith('/')) continue;
        if (BANNED_CJS.has(specifier)) {
            reasons.push(`requires '${specifier}' in ${label}`);
            continue;
        }
        if (ALLOWED_BARE.has(specifier)) continue;
        reasons.push(`requires '${specifier}' in ${label}`);
    }
    for (const { rule, re } of BANNED) {
        if (re.test(source)) reasons.push(`${rule} in ${label}`);
    }
    return reasons;
}
