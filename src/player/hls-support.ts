/**
 * Which HLS engine a browser should use (Phase 0 hardening, area 1/7).
 *
 * Kept as a pure decision function so it can be unit-tested without a DOM, and
 * so the surprising part is written down: Chromium answers `maybe` to
 * `canPlayType('application/vnd.apple.mpegurl')` and still cannot play HLS, which
 * is why the probe run in §4.8 had to go through hls.js. Only `probably` counts
 * as native, plus Safari's `maybe` (Safari is the one `maybe` that is true).
 */

export type HlsEngine = 'native' | 'hlsjs' | 'none';

/** Safari (desktop and iOS), but not Chrome/Edge/Chromium disguised as WebKit. */
export function isSafariUserAgent(userAgent: string): boolean {
    if (/Android/i.test(userAgent)) return false;
    if (/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS/i.test(userAgent)) return false;
    return /Safari/i.test(userAgent);
}

/**
 * @param canPlay `video.canPlayType('application/vnd.apple.mpegurl')`
 * @param userAgent `navigator.userAgent`
 * @param mediaSource `typeof MediaSource !== 'undefined'` (what hls.js needs)
 */
export function decideHlsEngine(canPlay: string, userAgent: string, mediaSource: boolean): HlsEngine {
    if (canPlay === 'probably') return 'native';
    if (canPlay === 'maybe' && isSafariUserAgent(userAgent)) return 'native';
    if (mediaSource) return 'hlsjs';
    return 'none';
}
