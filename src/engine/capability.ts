import { Platform } from 'react-native';

import allowlist from '../../core/providers.allowlist.json';
import type { StreamSource } from '../data/models';
import { extensionType as normalizeExtensionType } from './normalize';
import { gatewayProviderIds } from './gateway';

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
    if (ids.length === 0 && Array.isArray(measured[platform])) ids.push(...measured[platform]);
    // Web only: the gateway widens the measured browser set by one small,
    // explicitly allowlisted service (16.9). With no gateway URL this is empty,
    // so the behaviour stays exactly as measured.
    if (platform === 'web') {
        for (const id of gatewayProviderIds()) {
            if (!ids.includes(id)) ids.push(id);
        }
    }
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

export function computeWebPlayable(source: StreamSource, headers: Record<string, string>): boolean {
    const type = source.type === 'http' ? normalizeExtensionType(source.url) : source.type;
    if (type !== 'hls' && type !== 'mp4') return false;
    if (!/^https:\/\//i.test(source.url)) return false;
    const lowered = Object.keys(headers).map((name) => name.toLowerCase());
    if (lowered.includes('referer') || lowered.includes('origin') || lowered.includes('cookie')) return false;
    return true;
}
