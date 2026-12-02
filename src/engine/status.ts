import { Platform } from 'react-native';

import allowlist from '../../core/providers.allowlist.json';
import manifest from '../../core/out/providers.manifest.json';

/**
 * The engine's status line in Settings (architecture.md 16.6, 18), read from
 * the capability measurements Phase 0 took, not from a guess: the allowlist is
 * the list of providers that platform was measured to run, and the manifest
 * carries the portable core's own build hash.
 *
 * The runtime that starts those providers is Phase 7's; until then the engine
 * is honestly `Unavailable`, and Phase 7 flips the row to Starting → Ready with
 * the count below.
 */

export type EnginePlatform = 'android' | 'web';

export interface ProviderState {
    id: string;
    name: string;
    status: string;
    validSources: number;
}

const measured = allowlist;

export const CORE_HASH = manifest.cinepro.slice(0, 7);

export const enginePlatform = (): EnginePlatform => (Platform.OS === 'web' ? 'web' : 'android');

/** Every provider with its measured status on this platform. */
export function providers(): ProviderState[] {
    const platform = enginePlatform();
    return measured.providers.map((provider) => ({
        id: provider.id,
        name: provider.name,
        status: provider[platform],
        validSources: provider.validSources,
    }));
}

/** The providers this platform is allowed to run (ok + partial measured). */
export function allowedProviders(): string[] {
    const platform = enginePlatform();
    const ids = measured.providers
        .filter((provider: { id: string; android: string; web: string }) =>
            provider[platform] === 'ok' || provider[platform] === 'partial',
        )
        .map((provider: { id: string }) => provider.id);
    if (ids.length === 0) return [...measured[platform]];
    return ids;
}

/** `Ready · N providers` once Phase 7 starts them. */
export function engineValue(): string {
    const count = allowedProviders().length;
    return `Ready · ${count} provider${count === 1 ? '' : 's'}`;
}

/** The 18 detail line: the portable core's build hash. */
export const CORE_DETAIL = `core ${CORE_HASH}`;

/** The Lab's copy of the same measurements, as JSON (16.6's Copy JSON). */
export function labJson(): string {
    const platform = enginePlatform();
    return JSON.stringify(
        {
            platform,
            core: manifest.cinepro,
            measuredAt: measured.generatedAt,
            allowed: measured[platform],
            providers: providers(),
        },
        null,
        2,
    );
}
