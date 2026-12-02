import { Platform } from 'react-native';

import allowlist from '../../core/providers.allowlist.json';
import type { StreamSource } from '../data/models';
import { extensionType as normalizeExtensionType } from './normalize';

export type EnginePlatform = 'android' | 'web';

export function enginePlatform(): EnginePlatform {
    return Platform.OS === 'web' ? 'web' : 'android';
}

export function allowedProviderIds(platform: EnginePlatform = enginePlatform()): string[] {
    const measured = allowlist as {
        android: string[];
        web: string[];
        providers: { id: string; android: string; web: string }[];
    };
    const ids = measured.providers
        .filter((provider) => provider[platform] === 'ok' || provider[platform] === 'partial')
        .map((provider) => provider.id);
    // Fall back to the measured allowlist if the providers table is missing.
    if (ids.length === 0 && Array.isArray(measured[platform])) return [...measured[platform]];
    return ids;
}

export function isProviderAllowed(id: string, platform: EnginePlatform = enginePlatform()): boolean {
    return allowedProviderIds(platform).includes(id);
}

export interface BrowserCaps {
    hls: 'native' | 'hlsjs' | 'none';
    mp4: boolean;
    mkv: boolean;
    webm: boolean;
}

const DEFAULT_BROWSER_CAPS: BrowserCaps = { hls: 'hlsjs', mp4: true, mkv: false, webm: true };

export function isSuitable(source: StreamSource, platform: EnginePlatform, caps: BrowserCaps = DEFAULT_BROWSER_CAPS): boolean {
    if (!source.url) return false;
    if (source.streamable === false) return false;
    if (platform === 'web') {
        if (source.type !== 'hls' && source.type !== 'mp4') return false;
        if (!source.webPlayable) return false;
        if (!webPlayableLocal(source, caps)) return false;
    }
    return true;
}

export function computeWebPlayable(source: StreamSource, headers: Record<string, string>): boolean {
    const type = source.type === 'http' ? normalizeExtensionType(source.url) : source.type;
    if (type !== 'hls' && type !== 'mp4') return false;
    if (!/^https:\/\//i.test(source.url)) return false;
    const lowered = Object.keys(headers).map((name) => name.toLowerCase());
    if (lowered.includes('referer') || lowered.includes('origin') || lowered.includes('cookie')) return false;
    return true;
}

function webPlayableLocal(source: StreamSource, caps: BrowserCaps): boolean {
    const type = source.type === 'http' ? normalizeExtensionType(source.url) : source.type;
    if (type === 'hls') return caps.hls !== 'none';
    if (type === 'dash') return false;
    if (type === 'mkv') return caps.mkv;
    if (type === 'webm') return caps.webm;
    return caps.mp4;
}
