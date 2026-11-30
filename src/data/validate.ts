import type { MediaKind } from '../data/models';

/** Small readers that turn `unknown` JSON into typed fields, rejecting the rest. */

export const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

export const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);

export const num = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value) ? value : null;

export const int = (value: unknown): number | null => {
    const value2 = num(value);
    return value2 !== null && Number.isInteger(value2) ? value2 : null;
};

export const bool = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null);

export const mediaKind = (value: unknown): MediaKind | null => (value === 'movie' || value === 'tv' ? value : null);

/** Optional field: `undefined` when absent, `null` only when present and unusable. */
export const optionalText = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

export const optionalInt = (value: unknown): number | undefined => int(value) ?? undefined;
