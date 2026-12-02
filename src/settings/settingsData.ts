import { QUALITIES, type MinRating, type Ranking, type Settings, type Variety } from '../storage/settings';
import type { Market } from '../data/tmdb/requests';
import { LANGUAGES, displayName } from './languages';

/**
 * Everything Settings shows, in one pure module (architecture.md 18): the
 * picker titles, hints, options and selected index, the value each row prints,
 * and the setting a pick writes. No component and no store is touched, so the
 * whole screen is tested without a renderer.
 */

export type PickerKind = 'audio' | 'captions' | 'quality' | 'rating' | 'market' | 'ranking' | 'variety';

export interface Option {
    value: string;
    label: string;
}

export const QUALITY_LABELS = ['Auto', '2160p', '1440p', '1080p', '720p', '480p', '360p', '240p'] as const;

export const RATING_OPTIONS: readonly { value: MinRating; label: string }[] = [
    { value: 6.5, label: '6.5+' },
    { value: 7, label: '7.0+' },
    { value: 7.5, label: '7.5+' },
    { value: 8, label: '8.0+' },
];

export const MARKET_OPTIONS: readonly { value: Market; label: string }[] = [
    { value: 'us_uk', label: 'US, then UK' },
    { value: 'us', label: 'US only' },
    { value: 'uk', label: 'UK only' },
    { value: 'uk_us', label: 'UK, then US' },
];

export const RANKING_OPTIONS: readonly { value: Ranking; label: string }[] = [
    { value: 'balanced', label: 'Balanced' },
    { value: 'popular', label: 'Popular now' },
    { value: 'fresh', label: 'Newest first' },
];

export const VARIETY_OPTIONS: readonly { value: Variety; label: string }[] = [
    { value: 'balanced', label: 'Up to 2 per genre' },
    { value: 'off', label: 'No cap' },
    { value: 'strict', label: '1 per genre' },
];

/** Audio starts on `Auto` (no preference); captions on `Off`. */
export const AUDIO_OPTIONS: readonly Option[] = [
    { value: '', label: 'Auto' },
    ...LANGUAGES.map((language) => ({ value: language.code, label: language.name })),
];

export const CAPTION_OPTIONS: readonly Option[] = [
    { value: '', label: 'Off' },
    ...LANGUAGES.map((language) => ({ value: language.code, label: language.name })),
];

const TITLES: Readonly<Record<PickerKind, string>> = {
    audio: 'Audio language',
    captions: 'Caption language',
    quality: 'Video quality',
    rating: 'Minimum rating',
    market: 'Markets',
    ranking: 'Ranking',
    variety: 'Genre variety',
};

const HINTS: Readonly<Record<PickerKind, string>> = {
    audio: 'The player prefers this audio track whenever the stream carries it.',
    captions: 'Subtitles start in this language; Off leaves them off.',
    quality:
        'The highest picture the player starts with. Auto lets it pick for the connection; a cap keeps mobile data down.',
    rating: 'Titles rated below this are never recommended. 7.0+ is the Swift default.',
    market: 'Which TMDb markets the shelves draw from. The first market wins near-ties.',
    ranking: 'Rating is always half the score. This splits the rest between popularity and how new a title is.',
    variety: 'How many titles of one genre may sit near the top of a page.',
};

export const pickerTitle = (kind: PickerKind): string => TITLES[kind];
export const pickerHint = (kind: PickerKind): string => HINTS[kind];

/** The options a picker lists, in menu order. */
export function pickerOptions(kind: PickerKind): readonly Option[] {
    switch (kind) {
        case 'audio':
            return AUDIO_OPTIONS;
        case 'captions':
            return CAPTION_OPTIONS;
        case 'quality':
            return QUALITIES.map((value, index) => ({ value: String(value), label: QUALITY_LABELS[index] ?? 'Auto' }));
        case 'rating':
            return RATING_OPTIONS.map((option) => ({ value: String(option.value), label: option.label }));
        case 'market':
            return MARKET_OPTIONS.map((option) => ({ value: option.value, label: option.label }));
        case 'ranking':
            return RANKING_OPTIONS.map((option) => ({ value: option.value, label: option.label }));
        case 'variety':
            return VARIETY_OPTIONS.map((option) => ({ value: option.value, label: option.label }));
    }
}

/** The index the picker marks as selected; the first option when the saved value is unknown. */
export function pickerIndex(settings: Settings, kind: PickerKind): number {
    const options = pickerOptions(kind);
    const value =
        kind === 'audio'
            ? settings.audioLanguage
            : kind === 'captions'
              ? settings.captionLanguage
              : kind === 'quality'
                ? String(settings.defaultQuality)
                : kind === 'rating'
                  ? String(settings.recommendation.minRating)
                  : kind === 'market'
                    ? settings.recommendation.market
                    : kind === 'ranking'
                      ? settings.recommendation.ranking
                      : settings.recommendation.variety;
    const found = options.findIndex((option) => option.value === value);
    return found >= 0 ? found : 0;
}

/**
 * The settings after picking option `index` in `kind`. Pure: the page saves the
 * result, so one test covers every row and every value.
 */
export function applied(settings: Settings, kind: PickerKind, index: number): Settings {
    const options = pickerOptions(kind);
    const chosen = options[Math.min(Math.max(0, index), options.length - 1)];
    if (!chosen) return settings;

    switch (kind) {
        case 'audio':
            return { ...settings, audioLanguage: chosen.value };
        case 'captions':
            return { ...settings, captionLanguage: chosen.value };
        case 'quality':
            return { ...settings, defaultQuality: Number(chosen.value) };
        case 'rating':
            return {
                ...settings,
                recommendation: { ...settings.recommendation, minRating: Number(chosen.value) as MinRating },
            };
        case 'market':
            return {
                ...settings,
                recommendation: { ...settings.recommendation, market: chosen.value as Market },
            };
        case 'ranking':
            return {
                ...settings,
                recommendation: { ...settings.recommendation, ranking: chosen.value as Ranking },
            };
        case 'variety':
            return {
                ...settings,
                recommendation: { ...settings.recommendation, variety: chosen.value as Variety },
            };
    }
}

/** What a row prints on its right, e.g. `7.0+` or `US, then UK`. */
export function rowValue(settings: Settings, kind: PickerKind): string {
    switch (kind) {
        case 'audio':
            return settings.audioLanguage ? displayName(settings.audioLanguage) : 'Auto';
        case 'captions':
            return settings.captionLanguage ? displayName(settings.captionLanguage) : 'Off';
        case 'quality':
            return QUALITY_LABELS[QUALITIES.indexOf(settings.defaultQuality)] ?? 'Auto';
        case 'rating':
            return RATING_OPTIONS.find((option) => option.value === settings.recommendation.minRating)?.label ?? '7.0+';
        case 'market':
            return (
                MARKET_OPTIONS.find((option) => option.value === settings.recommendation.market)?.label ?? 'US, then UK'
            );
        case 'ranking':
            return (
                RANKING_OPTIONS.find((option) => option.value === settings.recommendation.ranking)?.label ?? 'Balanced'
            );
        case 'variety':
            return (
                VARIETY_OPTIONS.find((option) => option.value === settings.recommendation.variety)?.label ??
                'Up to 2 per genre'
            );
    }
}

/**
 * The restore row writes the five recommendation values straight back to the
 * defaults Swift shipped with and leaves every other setting alone (18).
 */
export function restoredRecommendation(settings: Settings): Settings {
    return {
        ...settings,
        recommendation: {
            minRating: 7,
            includeAnime: false,
            market: 'us_uk',
            ranking: 'balanced',
            variety: 'balanced',
        },
    };
}
