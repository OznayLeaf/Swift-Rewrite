/**
 * The player's numbers and the pure rules around them (17.8, 17.9, 17.11, 29.4).
 *
 * Everything here is arithmetic on milliseconds: the time label, the seek and
 * skip clamps, the watched threshold and the seek guard. No component state, no
 * platform API, so each rule has a unit test.
 */

/** One skip press (17.11). */
export const SKIP_MS = 10_000;
/** 90 % counts as finished (17.9). */
export const WATCHED_FRACTION = 0.9;
/** Below this a position is not worth resuming (17.9). */
export const MIN_RESUME_MS = 3_000;
/** At most one progress save per 5 s while playing (17.9). */
export const PROGRESS_SAVE_MS = 5_000;
/** Controls hide after this much playing without a touch (17.11). */
export const CONTROLS_HIDE_MS = 4_000;
/** No first frame within this time fails the source (17.4, 26.2). */
export const FIRST_FRAME_MS = 7_500;
/**
 * First-frame guard while walking a quality pick's server queue
 * (2026-12-24): a dead server must fail over fast so the next promising
 * 1080p server gets its chance inside a ~2 s budget, not after 7.5 s.
 */
export const FIRST_FRAME_RETRY_MS = 4_000;
/** Buffering longer than this fails the source (17.4, 26.2). */
export const REBUFFER_STALL_MS = 15_000;
/** A source resumes this far from its end at the latest (17.2). */
export const END_GUARD_MS = 1_500;
/** Ticks still within this much of the seek target are accepted (17.8). */
export const SEEK_SETTLE_MS = 1_200;
/** The speed steps the menu offers (26.3). */
export const RATE_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
/** One volume key press (26.4). */
export const VOLUME_STEP = 0.05;
/** The `+10 s` / `Volume 60%` pill stays this long (26.4). */
export const FEEDBACK_MS = 1_200;
/** How long a first click waits for a second on the picture (26.4). */
export const DOUBLE_CLICK_MS = 260;

const pad = (value: number): string => String(value).padStart(2, '0');

/**
 * `1:02:15` under an hour (`2:15`), and `1:02:15` once it passes one: the
 * minutes pad only when the hours are there, so the short form stays short.
 */
export function formatTime(ms: number): string {
    const total = Math.max(0, Math.round(ms / 1000));
    const seconds = total % 60;
    const minutes = Math.floor(total / 60) % 60;
    const hours = Math.floor(total / 3600);
    return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

/** Rounds to a whole millisecond inside `[0, durationMs]`; unknown duration is open-ended. */
export function clampPosition(ms: number, durationMs: number): number {
    if (!Number.isFinite(ms) || ms <= 0) return 0;
    const top = durationMs > 0 ? durationMs : Number.MAX_SAFE_INTEGER;
    return Math.min(Math.round(ms), top);
}

/** One skip press: clamped to `[0, duration]` and committed as one seek (17.11). */
export function skipBy(positionMs: number, deltaMs: number, durationMs: number): number {
    return clampPosition(positionMs + deltaMs, durationMs);
}

/** The position a source starts at: the saved one, or zero inside the end guard (17.2). */
export function startPosition(positionMs: number, durationMs: number): number {
    if (durationMs > 0 && positionMs >= durationMs - END_GUARD_MS) return 0;
    return clampPosition(positionMs, durationMs);
}

/** `positionMs / durationMs`, 0 when the duration is unknown. */
export function watchedFraction(positionMs: number, durationMs: number): number {
    if (durationMs <= 0) return 0;
    return Math.min(1, Math.max(0, positionMs / durationMs));
}

/** 90 % of the duration (17.9); an unknown duration never finishes. */
export function isWatched(positionMs: number, durationMs: number): boolean {
    return durationMs > 0 && watchedFraction(positionMs, durationMs) >= WATCHED_FRACTION;
}

/**
 * The seek guard (17.8): after a seek, a tick that still reports the old
 * position is stale. A tick past the target, or within the settle window, means
 * the player has caught up.
 */
export function tickIsStale(targetMs: number | null, tickMs: number): boolean {
    if (targetMs === null) return false;
    return Math.abs(tickMs - targetMs) > SEEK_SETTLE_MS && tickMs < targetMs;
}

/** The next speed step, wrapping back to 1x past the ends (26.3). */
export function stepRate(rate: number, direction: 1 | -1): number {
    const index = RATE_STEPS.indexOf(rate as (typeof RATE_STEPS)[number]);
    if (index < 0) return 1;
    const next = index + direction;
    if (next < 0 || next >= RATE_STEPS.length) return 1;
    return RATE_STEPS[next] ?? 1;
}

/** `1x`, `1.25x`, `0.5x` (26.3). */
export function rateLabel(rate: number): string {
    return `${Number.isInteger(rate) ? rate : String(rate).replace(/0+$/, '')}x`;
}

/** A volume inside `[0, 1]`, rounded to whole percent so the slider cannot drift. */
export function clampVolume(volume: number): number {
    if (!Number.isFinite(volume)) return 0;
    return Math.round(Math.min(1, Math.max(0, volume)) * 100) / 100;
}
