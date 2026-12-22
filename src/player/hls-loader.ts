/**
 * HLS on Android/iOS (Phase 0 hardening, area 1).
 *
 * The native player (react-native-video / Media3) demuxes HLS itself and applies
 * `source.headers` to the manifest, the child playlists and every segment
 * (measured in §4.7, re-measured in §4.9), so there is nothing to load here. This
 * module exists only so `hls-loader.web.ts` has the same surface under Metro's
 * platform resolution, and so the Android bundle can never reach hls.js: the
 * dynamic `import('hls.js')` lives exclusively in the `.web` file.
 */

export type HlsEngineName = 'native' | 'hlsjs' | 'none';

export interface HlsHandlers {
    onReady?: () => void;
    /** Fatal after the loader's own recovery attempts: the player tries the next source. */
    onFatal?: (reason: string) => void;
    /** Web only: preferred audio languages for muxed multi-audio TS (ts-filter). */
    preferredAudioLangs?: readonly string[];
}

export interface HlsSession {
    engine: HlsEngineName;
    destroy(): void;
    /** hls.js only: rendition heights, highest first; native playback is `[]`. */
    levels: number[];
    /** hls.js only: cap the adaptive selector at this height; null is Auto. */
    setLevelCap(cap: number | null): void;
}

/** Android always has native HLS through the platform player. */
export function htmlHlsEngine(): HlsEngineName {
    return 'native';
}

/**
 * No-op: the caller hands the URL to `<Video source={{ uri, headers, type: 'm3u8' }}>`
 * instead. Returning `null` means "the native player owns this".
 */
export async function attachHls(
    _video: unknown,
    _url: string,
    _handlers: HlsHandlers = {},
): Promise<HlsSession | null> {
    return null;
}
