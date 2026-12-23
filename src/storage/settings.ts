import { create } from 'zustand';

import { canBlockMature } from '../config';
import type { Market } from '../data/tmdb/requests';
import { useMotionStore } from '../theme/useMotion';
import { Debouncer, runOnBackground } from './envelope';
import { kv } from './kv';
import { bool, int, isRecord, num, text } from '../data/validate';

/**
 * Settings (architecture.md 9.1). Read once into a zustand store, written on
 * every change with a 200 ms debounce, and validated field by field so a
 * hand-edited file cannot put the app in a state the UI cannot show.
 */

const KEY = 'settings';
const VERSION = 2;
const SAVE_DEBOUNCE_MS = 200;

export type MinRating = 6.5 | 7 | 7.5 | 8;
export type Ranking = 'balanced' | 'popular' | 'fresh';
export type Variety = 'balanced' | 'off' | 'strict';

export interface RecommendationSettings {
    minRating: MinRating;
    includeAnime: boolean;
    market: Market;
    ranking: Ranking;
    variety: Variety;
}

export interface Settings {
    version: 2;
    blockMature: boolean;
    /** `''` = Auto (the stream's own default). */
    audioLanguage: string;
    /** `''` = Off. */
    captionLanguage: string;
    autoplay: boolean;
    animations: boolean;
    /** 0 = Auto, otherwise a height. */
    defaultQuality: number;
    recommendation: RecommendationSettings;
}

export const QUALITIES = [0, 2160, 1440, 1080, 720, 480, 360, 240];

export const DEFAULT_SETTINGS: Settings = {
    version: VERSION,
    // The web has no filter (12), so a stored or default `true` never survives
    // the read: no data loader is ever asked to consult IMDb's guide there.
    blockMature: canBlockMature,
    audioLanguage: '',
    captionLanguage: '',
    autoplay: true,
    animations: true,
    // Android defaults to a 1080p cap even though it starts slower (asked
    // 2026-12-23); the web stays Auto. A stored value always wins over this
    // default, so existing installs keep the choice they already made.
    defaultQuality: canBlockMature ? 1080 : 0,
    recommendation: { minRating: 7, includeAnime: false, market: 'us_uk', ranking: 'balanced', variety: 'balanced' },
};

const MIN_RATINGS: MinRating[] = [6.5, 7, 7.5, 8];
const MARKETS: Market[] = ['us_uk', 'us', 'uk', 'uk_us'];
const RANKINGS: Ranking[] = ['balanced', 'popular', 'fresh'];
const VARIETIES: Variety[] = ['balanced', 'off', 'strict'];

function oneOf<T extends string | number>(value: unknown, allowed: readonly T[], fallback: T): T {
    return allowed.includes(value as T) ? (value as T) : fallback;
}

function decodeRecommendation(value: unknown): RecommendationSettings {
    const raw = isRecord(value) ? value : {};
    const fallback = DEFAULT_SETTINGS.recommendation;
    return {
        minRating: oneOf(num(raw.minRating), MIN_RATINGS, fallback.minRating),
        includeAnime: bool(raw.includeAnime) ?? fallback.includeAnime,
        market: oneOf(text(raw.market), MARKETS, fallback.market),
        ranking: oneOf(text(raw.ranking), RANKINGS, fallback.ranking),
        variety: oneOf(text(raw.variety), VARIETIES, fallback.variety),
    };
}

/** Tolerant read: anything missing or wrong falls back to its default. */
export function decodeSettings(raw: string | undefined): Settings {
    if (!raw) return DEFAULT_SETTINGS;
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return DEFAULT_SETTINGS;
    }
    if (!isRecord(parsed)) return DEFAULT_SETTINGS;
    return {
        version: VERSION,
        blockMature: canBlockMature ? (bool(parsed.blockMature) ?? DEFAULT_SETTINGS.blockMature) : false,
        audioLanguage: text(parsed.audioLanguage) ?? DEFAULT_SETTINGS.audioLanguage,
        captionLanguage: text(parsed.captionLanguage) ?? DEFAULT_SETTINGS.captionLanguage,
        autoplay: bool(parsed.autoplay) ?? DEFAULT_SETTINGS.autoplay,
        animations: bool(parsed.animations) ?? DEFAULT_SETTINGS.animations,
        defaultQuality: oneOf(int(parsed.defaultQuality), QUALITIES, DEFAULT_SETTINGS.defaultQuality),
        recommendation: decodeRecommendation(parsed.recommendation),
    };
}

export interface SettingsState {
    settings: Settings;
    update(patch: Partial<Omit<Settings, 'version' | 'recommendation'>>): void;
    updateRecommendation(patch: Partial<RecommendationSettings>): void;
    replace(settings: Settings): void;
}

/**
 * F54: The Animations switch is the one setting every component reads through
 * `useMotion`, so the store writes it there on every change and on hydration.
 * Phase 1 shipped the motion store, defaulting to on; this is the wire.
 */
function syncMotion(settings: Settings): void {
    useMotionStore.getState().setAnimations(settings.animations);
}

/**
 * Writes the current settings when the debounce fires or the app backgrounds.
 * `touched` stops the web hydration from overwriting a change made before
 * IndexedDB finished opening.
 */
let touched = false;

function persist(): void {
    kv.set(KEY, JSON.stringify(useSettings.getState().settings));
}

export const useSettings = create<SettingsState>((set, get) => ({
    settings: decodeSettings(kv.getString(KEY)),

    update: (patch) => {
        touched = true;
        const settings: Settings = { ...get().settings, ...patch, version: VERSION };
        set({ settings });
        syncMotion(settings);
        save.schedule();
    },

    updateRecommendation: (patch) => {
        touched = true;
        const settings = get().settings;
        set({ settings: { ...settings, recommendation: { ...settings.recommendation, ...patch } } });
        save.schedule();
    },

    replace: (settings) => {
        touched = true;
        set({ settings: { ...settings, version: VERSION } });
        syncMotion(settings);
        save.schedule();
    },
}));

const save = new Debouncer(SAVE_DEBOUNCE_MS, persist);
runOnBackground(persist);

void kv.ready.then(() => {
    if (touched) return;
    const settings = decodeSettings(kv.getString(KEY));
    useSettings.setState({ settings });
    syncMotion(settings);
});
