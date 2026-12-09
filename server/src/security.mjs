/**
 * SSRF and target validation.
 *
 * Every outbound URL passes here first: an explicit https rule, no embedded
 * credentials, an allowed port, a provider host allowlist, a blocklist for
 * loopback/private/link-local/metadata names, and DNS resolution so a public
 * hostname cannot point at 127.0.0.1. `allowPrivateTargets` exists only so the
 * test suite can use a fake upstream; no environment variable sets it.
 */

import dns from 'node:dns/promises';
import net from 'node:net';

import { errors } from './errors.mjs';

const BLOCKED_NAMES = new Set([
    'localhost',
    'localhost.localdomain',
    'ip6-localhost',
    'ip6-loopback',
    'metadata',
    'metadata.google.internal',
    'instance-data',
    'instance-data.ec2.internal',
    'kubernetes.default',
    'kubernetes.default.svc',
]);

const BLOCKED_SUFFIXES = ['.localhost', '.local', '.internal', '.home.arpa', '.lan', '.intranet', '.corp'];

/** Exact host or a `*.example.com` pattern (one or more subdomain labels). */
export function hostMatches(host, patterns) {
    const name = String(host ?? '')
        .trim()
        .toLowerCase()
        .replace(/\.$/, '');
    if (!name) return false;
    for (const raw of patterns ?? []) {
        const pattern = String(raw).trim().toLowerCase().replace(/\.$/, '');
        if (!pattern) continue;
        if (pattern.startsWith('*.')) {
            const suffix = pattern.slice(1); // ".example.com"
            if (name.endsWith(suffix) && name.length > suffix.length) return true;
        } else if (name === pattern) {
            return true;
        }
    }
    return false;
}

function ipv4Private(address) {
    const parts = address.split('.').map(Number);
    if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
        return true;
    }
    const [a, b, c] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // private
    if (a === 127) return true; // loopback
    if (a === 100 && b >= 64 && b <= 127) return true; // carrier-grade NAT
    if (a === 169 && b === 254) return true; // link-local + cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // private
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF / TEST-NET-1
    if (a === 192 && b === 168) return true; // private
    if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
    if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
    if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
    if (a >= 224) return true; // multicast, reserved, broadcast
    return false;
}

function ipv6Groups(address) {
    let value = address.toLowerCase().split('%')[0];
    if (value.includes('.')) {
        // Embedded IPv4 (including ::ffff:192.168.0.1): validate the tail.
        const match = value.match(/(\d{1,3}(?:\.\d{1,3}){3})$/);
        if (!match) return null;
        if (ipv4Private(match[1])) return { embeddedPrivate: true, groups: null };
        value = value.slice(0, -match[1].length);
        if (value.endsWith(':')) value += '0:0';
    }
    const halves = value.split('::');
    if (halves.length > 2) return null;
    const left = halves[0] ? halves[0].split(':').filter(Boolean) : [];
    const right = halves.length === 2 && halves[1] ? halves[1].split(':').filter(Boolean) : [];
    const missing = 8 - left.length - right.length;
    if (missing < 0) return null;
    const groups = [
        ...left.map((part) => parseInt(part, 16)),
        ...Array.from({ length: missing }, () => 0),
        ...right.map((part) => parseInt(part, 16)),
    ];
    if (groups.length !== 8 || groups.some((group) => !Number.isInteger(group) || group < 0 || group > 0xffff)) {
        return null;
    }
    return { embeddedPrivate: false, groups };
}

export function isPrivateAddress(address) {
    const family = net.isIP(address);
    if (family === 4) return ipv4Private(address);
    if (family !== 6) return true; // not an address: refuse rather than guess
    const parsed = ipv6Groups(address);
    if (!parsed) return true;
    if (parsed.embeddedPrivate) return true;
    const groups = parsed.groups;
    const first = groups[0];
    const allZero = groups.every((group) => group === 0);
    if (allZero) return true; // ::
    if (groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1) return true; // ::1
    if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) return true; // ::ffff:0:0/96
    if ((first & 0xfe00) === 0xfc00) return true; // unique local fc00::/7
    if ((first & 0xffc0) === 0xfe80) return true; // link local fe80::/10
    if ((first & 0xffc0) === 0xfec0) return true; // site local (deprecated)
    if ((first & 0xff00) === 0xff00) return true; // multicast
    if (first === 0x2001 && groups[1] === 0x0db8) return true; // documentation
    if (first === 0x2001 && groups[1] === 0x0000) return true; // Teredo
    if (first === 0x2002) return true; // 6to4
    if (first === 0x0064 && groups[1] === 0xff9b) return true; // NAT64
    return false;
}

const dnsCache = new Map(); // host -> { at, addresses }
const DNS_TTL_MS = 60_000;

async function resolvePublic(hostname, resolver) {
    const cached = dnsCache.get(hostname);
    const now = Date.now();
    if (cached && now - cached.at < DNS_TTL_MS) return cached.addresses;
    let records;
    try {
        records = await (resolver ?? dns.lookup)(hostname, { all: true, verbatim: true });
    } catch {
        throw errors.target('Could not resolve the target host');
    }
    const addresses = Array.isArray(records) ? records : [{ address: records.address, family: records.family }];
    if (addresses.length === 0) throw errors.target('Could not resolve the target host');
    for (const record of addresses) {
        if (isPrivateAddress(record.address)) {
            throw errors.target('Target resolves to a non-public address');
        }
    }
    dnsCache.set(hostname, { at: now, addresses });
    if (dnsCache.size > 512) {
        for (const [key, value] of dnsCache) {
            if (now - value.at >= DNS_TTL_MS) dnsCache.delete(key);
        }
    }
    return addresses;
}

/**
 * Validates a URL and returns its parsed form. `hosts` is the provider's host
 * allowlist; omit it for a scheme/address-only check (`/health` does not use it).
 */
export async function assertTarget(raw, { allowHttp = false, allowPrivateTargets = false, resolver, hosts, label = 'target' } = {}) {
    let url;
    try {
        url = new URL(String(raw));
    } catch {
        throw errors.target(`Invalid ${label}`);
    }
    if (url.username || url.password) throw errors.target(`Credentials are not allowed in ${label}`);
    if (url.protocol !== 'https:' && !(allowHttp && url.protocol === 'http:')) {
        throw errors.target(`${label} must use https`);
    }
    const port = url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80;
    if (!(port === 443 || (allowHttp && port === 80))) {
        throw errors.target(`${label} uses a disallowed port`);
    }
    const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
    if (!hostname) throw errors.target(`Invalid ${label}`);
    if (BLOCKED_NAMES.has(hostname)) throw errors.target(`${label} is not public`);
    if (BLOCKED_SUFFIXES.some((suffix) => hostname.endsWith(suffix))) {
        throw errors.target(`${label} is not public`);
    }
    if (hosts && !hostMatches(hostname, hosts)) {
        throw errors.target(`${label} host is not allowed for this provider`);
    }
    if (net.isIP(hostname)) {
        if (!allowPrivateTargets && isPrivateAddress(hostname)) {
            throw errors.target(`${label} is not public`);
        }
    } else if (!allowPrivateTargets) {
        await resolvePublic(hostname, resolver);
    }
    return url;
}

/** Test hook: forget cached DNS answers after a fake resolver changes. */
export function clearDnsCache() {
    dnsCache.clear();
}
