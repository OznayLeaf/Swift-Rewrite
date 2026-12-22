import type { StyleProp, ViewStyle } from 'react-native';

/**
 * One player interface, two adapters (26.1).
 *
 * The session, the controls and the menus depend only on this file: the web
 * adapter drives an HTML `<video>`, the native one `react-native-video`, and
 * everything above them is identical.
 */

export type ResizeMode = 'fit' | 'crop' | 'stretch';

/** What to play: one URL with its own headers, starting at a position. */
export interface PlaySource {
    uri: string;
    type: string;
    /** The provider's own headers, sent to its own host only (17.4). */
    headers?: Record<string, string>;
    startMs: number;
}

/** One audio or text track in the prepared stream. */
export interface Track {
    /** Stable for the life of this source (an index, or hls.js's id). */
    id: string;
    language: string;
    label: string;
}

export interface PlayerTracks {
    audio: Track[];
    /* In-stream captions. Side-loaded VTT is handled by `webvtt.ts` instead. */
    text: Track[];
    /** Renditions the playing manifest offers by itself, highest first. */
    heights: number[];
}

export interface PlayerStatus {
    positionMs: number;
    durationMs: number;
    paused: boolean;
    buffering: boolean;
}

/** Every event an adapter reports, with its payload. */
export interface AdapterEvents {
    /** Metadata is known: the duration, and the stream's own tracks. */
    ready: PlayerStatus;
    progress: PlayerStatus;
    buffering: boolean;
    /** The first decoded frame is on screen: playback started. */
    firstFrame: void;
    ended: void;
    /** Fatal for this source: the session moves to the next one (17.8). */
    error: string;
    tracks: PlayerTracks;
}

export type AdapterEvent = keyof AdapterEvents;

export interface PlayerAdapter {
    load(source: PlaySource): void;
    play(): void;
    pause(): void;
    seek(ms: number): void;
    setRate(rate: number): void;
    setVolume(volume: number): void;
    setMuted(muted: boolean): void;
    setResize(mode: ResizeMode): void;
    /** `Track.id` from `PlayerTracks.audio`. */
    selectAudio(id: string): void;
    /**
     * The viewer's audio-language preference order (ISO codes). Web uses it
     * to keep only the preferred audio PID of muxed multi-audio TS, which
     * hls.js cannot switch natively (ts-filter.ts); native players select
     * TS tracks themselves and may omit this.
     */
    setAudioLanguagePreference?(languages: readonly string[]): void;
    /** A rendition cap in pixels, or null for Auto (17.11). */
    selectQuality(cap: number | null): void;
    destroy(): void;
    on<K extends AdapterEvent>(event: K, handler: (payload: AdapterEvents[K]) => void): () => void;
}

/** The props both platform surfaces accept. */
export interface PlayerSurfaceProps {
    style?: StyleProp<ViewStyle>;
    /** Called once the surface made its adapter, and with null when it unmounts. */
    onAdapter(adapter: PlayerAdapter | null): void;
}

/**
 * A tiny typed emitter. Adapters push, the session subscribes with `on` and
 * never forgets an unsubscribe: `destroy()` removes every listener.
 */
export class PlayerEmitter {
    private readonly handlers = new Map<AdapterEvent, Set<(payload: never) => void>>();

    on<K extends AdapterEvent>(event: K, handler: (payload: AdapterEvents[K]) => void): () => void {
        const set = this.handlers.get(event) ?? new Set<(payload: never) => void>();
        set.add(handler as (payload: never) => void);
        this.handlers.set(event, set);
        return () => this.off(event, handler);
    }

    off<K extends AdapterEvent>(event: K, handler: (payload: AdapterEvents[K]) => void): void {
        this.handlers.get(event)?.delete(handler as (payload: never) => void);
    }

    emit<K extends AdapterEvent>(event: K, payload: AdapterEvents[K]): void {
        for (const handler of this.handlers.get(event) ?? []) {
            (handler as (value: AdapterEvents[K]) => void)(payload);
        }
    }

    clear(): void {
        this.handlers.clear();
    }
}
