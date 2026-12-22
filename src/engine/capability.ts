import { Platform } from 'react-native';

import allowlist from '../../core/providers.allowlist.json';
import type { StreamSource } from '../data/models';
import { isAdapterWebPlayable } from '../player/web-adapters.generated';
import { extensionType as normalizeExtensionType } from './normalize';

export type EnginePlatform = 'android' | 'web';

export function enginePlatform(): EnginePlatform {
    return Platform.OS === 'web' ? 'web' : 'android';
}

/**
 * The providers this platform may run.
 *
 * Web uses the generated gate (`web-adapters.generated.ts`, D24): a browser can
 * only offer an adapter that resolved *and* played a first frame unseeded in a
 * real browser engine. `partial` is deliberately not enough on web — for
 * VixSrc and 4KHDHub it means the discovery request itself is CORS-blocked, so
 * trying them only spends a timeout before the player admits it has nothing.
 *
 * Android also accepts `partial`: sources were returned and verified, and a
 * title or device the measurement did not cover may still play them.
 */
export function allowedProviderIds(platform: EnginePlatform = enginePlatform()): string[] {
    const measured = allowlist as {
        android: string[];
        web: string[];
        providers: { id: string; android: string; web: string }[];
    };
    const ids = measured.providers
        .filter((provider) =>
            platform === 'web'
                ? isAdapterWebPlayable(provider.id)
                : provider.android === 'ok' || provider.android === 'partial',
        )
        .map((provider) => provider.id);
    // Fall back to the measured allowlist if the providers table is missing.
    if (ids.length === 0 && Array.isArray(measured[platform])) return [...measured[platform]];
    return ids;
}

export function isSuitable(source: StreamSource, platform: EnginePlatform): boolean {
    if (!source.url) return false;
    if (source.streamable === false) return false;
    if (platform === 'web') {
        if (source.type !== 'hls' && source.type !== 'mp4') return false;
        if (!source.webPlayable) return false;
    }
    return true;
}

/** Loopback / RFC1918 hostnames: local dev proxies (tablet on the LAN). */
function isLocalOrPrivateHost(url: string): boolean {
    let host: string;
    try {
        host = new URL(url).hostname.toLowerCase();
    } catch {
        return false;
    }
    if (host === 'localhost' || host === '::1' || host.endsWith('.local')) return true;
    const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
    if (!ipv4) return false;
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export function computeWebPlayable(source: StreamSource, headers: Record<string, string>): boolean {
    const type = source.type === 'http' ? normalizeExtensionType(source.url) : source.type;
    if (type !== 'hls' && type !== 'mp4') return false;
    // https everywhere, plus http to loopback/private hosts: a local dev
    // server's own streams are http by necessity locally. A deployed
    // https page still cannot fetch http media (mixed content), so
    // production sources are https regardless.
    if (!/^https:\/\//i.test(source.url) && !isLocalOrPrivateHost(source.url)) return false;
    const lowered = Object.keys(headers).map((name) => name.toLowerCase());
    if (lowered.includes('referer') || lowered.includes('origin') || lowered.includes('cookie')) return false;
    return true;
}
