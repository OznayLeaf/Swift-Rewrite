import type { StreamSource, SubtitleTrack } from '../data/models';
import { codeForName, displayName, normalize, shortName, stripQualifier } from '../settings/languages';
import type { Track } from './adapter.types';

/**
 * What the player picks, in one pure module (17.3, 17.5, 17.7, 17.11).
 *
 * Source ranking, the audio preference order, the audio menu rows, the caption
 * rows and the quality steps are all decisions about plain data: the session
 * calls them, the tests check them, and neither platform appears here.
 */

export interface CodecCaps {
    /** Decoders this device has, e.g. `['avc', 'aac']`; empty means unknown. */
    video: readonly string[];
    audio: readonly string[];
}

/** Unknown device lists change nothing (17.6): the source is not punished. */
export const NO_CODECS: CodecCaps = { video: [], audio: [] };

const HEVC_OR_AV1 = new Set(['hevc', 'av1']);

/**
 * The preference order for audio (17.5, F50, D52): a pick for this title, then
 * an explicit Settings choice, then English, then the title's own language.
 *
 * D48 put the title's own language ahead of English so a Korean film would stop
 * hunting a dub it does not have. The effect was the opposite of what the site
 * is for: a title that *does* carry an English track (CastleTV, VixSrc and the
 * multi-audio mkv files all do) played its Hindi/Turkish track instead. English
 * leads now, but the title's own language is still *in* the list, so the skip
 * walk never abandons a file for lacking a dub that does not exist (see
 * `nextAudioRank` and the session's accepted-fallback list).
 */
export function preferredAudioOrder(
    originalLanguage: string,
    chosenForTitle: string | null,
    setting: string,
): string[] {
    const codes = [chosenForTitle ?? '', setting, 'en', originalLanguage]
        .map((code) => normalize(code))
        .filter((code): code is string => code !== null);
    return [...new Set(codes)];
}

/**
 * Where to jump when the file that loaded has no preferred audio (D43): the
 * next ranked source that advertises it, else the next one that says nothing
 * about its audio, else `-1` (no better candidate, play what we have). A rank
 * is named once, so the walk always ends.
 */
export function nextAudioRank(
    ranked: readonly StreamSource[],
    current: number,
    preferred: readonly string[],
    rejected: ReadonlySet<number>,
): number {
    for (const advertised of [true, false]) {
        for (let index = current + 1; index < ranked.length; index += 1) {
            const source = ranked[index];
            if (!source || rejected.has(index)) continue;
            const matches = advertised ? hasPreferredAudio(source, preferred) : source.audio.length === 0;
            if (matches) return index;
        }
    }
    return -1;
}

/**
 * The height to rank by: a manifest's own variant list when the pre-flight read
 * one, otherwise the label. The label is still used for sources nobody could
 * check, but a checked source never borrows a claim (P4).
 */
export function qualityScore(source: StreamSource): number {
    const tallest = source.heights.reduce((best, height) => Math.max(best, height), 0);
    if (source.qualityVerified === true && tallest > 0) return tallest;
    const claimed = Number(/(\d{3,4})/.exec(source.quality ?? '')?.[1] ?? 0);
    if (claimed > 0) return claimed;
    // An unlabeled HLS master still outranks nothing: 0.5 keeps it just above 0
    // without pretending it declares a height (17.3).
    return tallest > 0 ? tallest : 0.5;
}

function decodable(codec: string, list: readonly string[]): boolean {
    if (list.length === 0) return true;
    const wanted = codec.trim().toLowerCase();
    if (!wanted) return true;
    return list.some((entry) => entry.trim().toLowerCase() === wanted);
}

/** A source whose only audio the device cannot decode would play silently. */
function audioPlayable(source: StreamSource, caps: CodecCaps): boolean {
    if (source.audioCodecs.length === 0) return true;
    return source.audioCodecs.some((codec) => decodable(codec, caps.audio));
}

export function hasPreferredAudio(source: StreamSource, preferred: readonly string[]): boolean {
    if (preferred.length === 0) return false;
    return source.audio.some((code) => {
        const normalized = normalize(code);
        return normalized !== null && preferred.includes(normalized);
    });
}

/**
 * How well a source matches the preference order (D52): the *first* code it
 * advertises, scored higher the earlier it sits in the list, so an English file
 * outranks an equally tall file that only declares the title's language. 0 is
 * no advertised match.
 */
export function audioPreferenceScore(source: StreamSource, preferred: readonly string[]): number {
    const advertised = new Set(
        source.audio.map((code) => normalize(code)).filter((code): code is string => code !== null),
    );
    const index = preferred.findIndex((code) => advertised.has(code));
    return index === -1 ? 0 : preferred.length - index;
}

export interface RankOptions {
    /**
     * The tallest source the player will order (F50). A phone gets 1080, so a
     * 4K direct file cannot outrank a 1080p one just by being bigger.
     */
    heightCeiling?: number;
    /** Adaptive streams first (F50): they step down before the buffer empties. */
    adaptiveFirst?: boolean;
}

function isAdaptive(source: StreamSource): boolean {
    return source.type === 'hls' || source.type === 'dash';
}

/**
 * The tuple from 17.3 (F50), compared lexicographically, higher is better:
 * streamable, video playable, audio playable, preferred audio, adaptive
 * (when asked for), quality up to the ceiling, not HEVC/AV1, HLS. Drain
 * latency is an Android-only tiebreak and the web skips probing (16.4), so it
 * is not part of this tuple.
 */
function tuple(source: StreamSource, preferred: readonly string[], caps: CodecCaps, options: RankOptions): number[] {
    const raw = qualityScore(source);
    const quality = options.heightCeiling ? Math.min(raw, options.heightCeiling) : raw;
    return [
        source.streamable ? 1 : 0,
        decodable(source.codec, caps.video) ? 1 : 0,
        audioPlayable(source, caps) ? 1 : 0,
        audioPreferenceScore(source, preferred),
        // A checked source beats an unchecked one at any height: a verified
        // 720p is worth more than a 2160p claim nobody could confirm (P6).
        source.qualityVerified ? 1 : 0,
        ...(options.adaptiveFirst ? [isAdaptive(source) ? 1 : 0] : []),
        quality,
        HEVC_OR_AV1.has(source.codec.toLowerCase()) ? 0 : 1,
        source.type === 'hls' ? 1 : 0,
    ];
}

function compareTuples(a: number[], b: number[]): number {
    for (let index = 0; index < a.length; index += 1) {
        const left = a[index] ?? 0;
        const right = b[index] ?? 0;
        if (left !== right) return right - left;
    }
    return 0;
}

/** Best first, stable for equal tuples, never mutating the input. */
export function rankForPlayer(
    sources: readonly StreamSource[],
    preferred: readonly string[],
    caps: CodecCaps = NO_CODECS,
    options: RankOptions = {},
): StreamSource[] {
    return sources
        .map((source, index) => ({ source, index, tuple: tuple(source, preferred, caps, options) }))
        .sort((a, b) => compareTuples(a.tuple, b.tuple) || a.index - b.index)
        .map((entry) => entry.source);
}

/**
 * The first track whose language the ordered preference names (17.5).
 *
 * The label counts too: VixSrc's HLS names its audio groups `Italian` and
 * `English`, and a native player can report those with an empty `language`, so
 * matching only the code left the first group (Italian) playing (D42).
 */
export function chooseAudio(tracks: readonly Track[], preferred: readonly string[]): Track | null {
    for (const code of preferred) {
        const match = tracks.find((track) => normalize(track.language) === code || codeForName(track.label) === code);
        if (match) return match;
    }
    return tracks[0] ?? null;
}

export interface AudioRow {
    id: string;
    label: string;
    language: string;
}

/**
 * Rows for a provider that encodes language in the *source* list rather than
 * in one manifest (CastleTV returns the same master per language track): one
 * row per distinct advertised language, `source:<rank>` ids so picking a row
 * can prepare that ranked source. English leads, matching F50.
 */
export function sourceAudioRows(ranked: readonly StreamSource[]): AudioRow[] {
    const seen = new Set<string>();
    const rows: AudioRow[] = [];
    ranked.forEach((source, index) => {
        const code = source.audio.map((entry) => normalize(entry)).find((entry) => entry !== null);
        if (!code || seen.has(code)) return;
        seen.add(code);
        rows.push({ id: `source:${index}`, label: shortName(code), language: code });
    });
    return rows.sort((a, b) => {
        const ea = a.language === 'en' ? 0 : 1;
        const eb = b.language === 'en' ? 0 : 1;
        return ea - eb;
    });
}

/**
 * Rows for a muxed multi-audio TS source: the file itself carries several
 * audio PIDs (PMT-verified, `audioVerified` with more than one language).
 * Selecting a row cannot switch an adapter track (there is none exposed),
 * so the session reloads the source with that language as the TS filter's
 * preference. `ts:<code>` ids carry the choice.
 */
export function muxedAudioRows(source: StreamSource): AudioRow[] {
    if (!source.audioVerified || source.audio.length <= 1) return [];
    const seen = new Set<string>();
    const rows: AudioRow[] = [];
    for (const entry of source.audio) {
        const code = normalize(entry);
        if (!code || seen.has(code)) continue;
        seen.add(code);
        rows.push({ id: `ts:${code}`, label: shortName(code), language: code });
    }
    return rows;
}

/**
 * The Audio menu (17.5): short language names (`Eng`), `Track N` when the
 * container names no language, and a number when two rows share a language.
 */
export function audioRows(tracks: readonly Track[]): AudioRow[] {
    const seen = new Map<string, number>();
    return tracks.map((track, index) => {
        // hls.js/Safari often leave `language` empty and carry the readable
        // name ("English", "Hindi") in the label: derive the code from it so
        // the menu shows Eng/Hin instead of Track N.
        const fromLabel = codeForName(track.label);
        const base = track.language
            ? shortName(track.language)
            : fromLabel
              ? shortName(fromLabel)
              : track.label && track.label.trim()
                ? stripQualifier(track.label)
                : `Track ${index + 1}`;
        const count = (seen.get(base) ?? 0) + 1;
        seen.set(base, count);
        return {
            id: track.id,
            label: count > 1 ? `${base} ${count}` : base,
            language: track.language || fromLabel || '',
        };
    });
}

export interface CaptionRow {
    /** The side-loaded track's URL; null is `Off`. */
    id: string | null;
    label: string;
}

/**
 * The Subtitles menu (17.7): `Off` plus one row per language, deriving the
 * code from the label when the provider gives none, so English, German and
 * Greek never collapse into one unknown row.
 */
export function captionRows(subtitles: readonly SubtitleTrack[]): CaptionRow[] {
    const rows: CaptionRow[] = [{ id: null, label: 'Off' }];
    const seen = new Set<string>();
    for (const track of subtitles) {
        const code = normalize(track.language) ?? codeForName(track.label);
        const key = code ?? stripQualifier(track.label).toLowerCase();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        rows.push({
            id: track.url,
            label: code ? displayName(code) : stripQualifier(track.label),
        });
    }
    return rows;
}

/**
 * The height a source can actually serve: the verified tallest rendition,
 * else its claim, else 0 (unknown — an unlabeled master may still contain
 * anything; `qualityScore`'s 0.5 placeholder is a ranking device, not a height).
 */
export function sourceHeight(source: StreamSource): number {
    const tallest = source.heights.reduce((best, height) => Math.max(best, height), 0);
    if (source.qualityVerified === true && tallest > 0) return tallest;
    const claimed = Number(/(\d{3,4})/.exec(source.quality ?? '')?.[1] ?? 0);
    return claimed > 0 ? claimed : tallest;
}

export interface QualityOption {
    /** Rendition height, or null for Auto. */
    height: number | null;
    label: string;
}

/**
 * The Quality menu (17.11, revised 2026-12-24): `Auto`, then each distinct
 * height any ranked source can serve, highest first. Servers are an
 * implementation detail — picking a height tries every server that offers
 * it (see `heightQueue`), most promising first.
 */
export function qualityOptions(ranked: readonly StreamSource[]): QualityOption[] {
    const heights = new Set<number>();
    for (const source of ranked) {
        const height = sourceHeight(source);
        if (height > 0) heights.add(height);
        for (const candidate of source.heights) {
            if (candidate > 0) heights.add(candidate);
        }
    }
    return [
        { height: null, label: 'Auto' },
        ...[...heights].sort((a, b) => b - a).map((height) => ({ height, label: `${height}p` })),
    ];
}

/**
 * The try order for a picked height: every source that can serve it, in
 * ranked (most-promising-first) order, then lower heights descending, then
 * the rest. An HLS master whose verified tallest rendition reaches the
 * height serves it via the adapter cap. Auto (null) is the ranked order.
 */
export function heightQueue(ranked: readonly StreamSource[], height: number | null): number[] {
    if (height === null) return ranked.map((_, index) => index);
    const serves = (source: StreamSource, wanted: number): boolean =>
        sourceHeight(source) === wanted || (source.type === 'hls' && (source.heights[0] ?? 0) >= wanted);
    const order: number[] = [];
    const taken = new Set<number>();
    const take = (index: number) => {
        if (taken.has(index)) return;
        taken.add(index);
        order.push(index);
    };
    ranked.forEach((source, index) => {
        if (serves(source, height)) take(index);
    });
    const lower = [...new Set(ranked.map((source) => sourceHeight(source)).filter((h) => h > 0 && h < height))].sort(
        (a, b) => b - a,
    );
    for (const candidate of lower) {
        ranked.forEach((source, index) => {
            if (serves(source, candidate)) take(index);
        });
    }
    ranked.forEach((_, index) => take(index));
    return order;
}
