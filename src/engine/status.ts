
import allowlist from '../../core/providers.allowlist.json';
import manifest from '../../core/out/providers.manifest.json';

import { enginePlatform as capabilityPlatform, allowedProviderIds } from './capability';
import type { EnginePlatform as CapabilityPlatform } from './capability';

export type EnginePlatform = CapabilityPlatform;
export const enginePlatform = capabilityPlatform;

export interface ProviderState {
    id: string;
    name: string;
    status: string;
    validSources: number;
}

const measured = allowlist;

export const CORE_HASH = manifest.cinepro.slice(0, 7);

export function providers(): ProviderState[] {
    const platform = enginePlatform();
    return measured.providers.map((provider) => ({
        id: provider.id,
        name: provider.name,
        status: provider[platform],
        validSources: provider.validSources,
    }));
}

export function allowedProviders(): string[] {
    return allowedProviderIds();
}

export function engineValue(): string {
    const count = allowedProviders().length;
    return 'Ready · ' + count + ' provider' + (count === 1 ? '' : 's');
}

export const CORE_DETAIL = 'core ' + CORE_HASH;

export function labJson(): string {
    const platform = enginePlatform();
    return JSON.stringify(
        {
            platform,
            core: manifest.cinepro,
            measuredAt: measured.generatedAt,
            allowed: allowedProviders(),
            providers: providers(),
        },
        null,
        2,
    );
}
