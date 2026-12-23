import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Video, {
    SelectedTrackType,
    SelectedVideoTrackType,
    type OnBufferData,
    type OnLoadData,
    type OnProgressData,
    type OnVideoErrorData,
    type VideoRef,
} from 'react-native-video';

import {
    PlayerEmitter,
    type PlaySource,
    type PlayerAdapter,
    type PlayerSurfaceProps,
    type PlayerTracks,
    type ResizeMode,
    type Track,
} from './adapter.types';

/**
 * The native adapter (17.4): `react-native-video` (Media3 / ExoPlayer) behind
 * the shared `PlayerAdapter`. The library plays one URL at a time and reports
 * state; every control is drawn by the app.
 *
 * `source.headers` carries the headers the provider asked for, and nothing else
 * (16.5). The buffer tuning below is the reference's measured one.
 */

const RESIZE_MODE = { fit: 'contain', crop: 'cover', stretch: 'stretch' } as const;

interface SurfaceSource {
    uri: string;
    headers?: Record<string, string>;
    startPosition: number;
    /** The container, when the URL does not spell it out (F52). */
    type?: string;
}

/**
 * The extension ExoPlayer needs when the URL hides it (F52). VixSrc serves an
 * HLS master at `https://vixsrc.to/playlist/314457?token=…`: with no `.m3u8` in
 * the path the library read it as a progressive file and every extractor
 * failed, so the first-ranked source never played. `http` is left to the
 * library, which infers from the path as before.
 */
const MEDIA_TYPE: Readonly<Record<string, string>> = {
    hls: 'm3u8',
    dash: 'mpd',
    mkv: 'mkv',
    webm: 'webm',
    mp4: 'mp4',
};

interface SurfaceState {
    source: SurfaceSource | null;
    paused: boolean;
    buffering: boolean;
    rate: number;
    volume: number;
    muted: boolean;
    resize: ResizeMode;
    audioIndex: number | null;
    cap: number | null;
}

const INITIAL: SurfaceState = {
    source: null,
    paused: true,
    buffering: false,
    rate: 1,
    volume: 1,
    muted: false,
    resize: 'fit',
    audioIndex: null,
    cap: null,
};

/**
 * The phone waits for a real buffer before it starts (F51): 700 ms played the
 * first few frames, emptied the buffer and stuttered for the rest of the minute.
 * Start threshold stays at 2 s of media (startup latency); the forward buffer
 * is deeper so 1080p stretches survive bitrate dips without rebuffering.
 */
const BUFFER = {
    minBufferMs: 20000,
    maxBufferMs: 90000,
    bufferForPlaybackMs: 2000,
    bufferForPlaybackAfterRebufferMs: 3000,
};

function statusOf(currentTime: number, durationMs: number, paused: boolean, buffering: boolean) {
    return {
        positionMs: Math.round(currentTime * 1000),
        durationMs: Math.round(durationMs),
        paused,
        buffering,
    };
}

export function PlayerSurface({ style, onAdapter }: PlayerSurfaceProps) {
    const video = useRef<VideoRef | null>(null);
    const durationMs = useRef(0);
    // The cap is chosen before a load, so it outlives the state reset: changing
    // `selectedVideoTrack` while playing made ExoPlayer rebuild its decoder and
    // stutter at the start of every play (F51).
    const capRef = useRef<number | null>(null);
    const [emitter] = useState(() => new PlayerEmitter());
    const [state, setState] = useState<SurfaceState>(INITIAL);

    useEffect(() => {
        const adapter: PlayerAdapter = {
            load(source: PlaySource) {
                durationMs.current = 0;
                // Loading a source is also asking it to play: the session only
                // calls `load`, so a paused initial state left the native player
                // at 0:00 with the duration known and the picture black.
                setState({
                    ...INITIAL,
                    cap: capRef.current,
                    paused: false,
                    source: {
                        uri: source.uri,
                        ...(source.headers ? { headers: source.headers } : {}),
                        ...(MEDIA_TYPE[source.type] ? { type: MEDIA_TYPE[source.type] } : {}),
                        startPosition: source.startMs / 1000,
                    },
                });
            },
            play() {
                setState((current) => ({ ...current, paused: false }));
            },
            pause() {
                setState((current) => ({ ...current, paused: true }));
            },
            seek(ms: number) {
                video.current?.seek(Math.max(0, ms / 1000));
            },
            setRate(rate: number) {
                setState((current) => ({ ...current, rate }));
            },
            setVolume(volume: number) {
                video.current?.setVolume(Math.min(1, Math.max(0, volume)));
                setState((current) => ({ ...current, volume }));
            },
            setMuted(muted: boolean) {
                setState((current) => ({ ...current, muted }));
            },
            setResize(resize: ResizeMode) {
                setState((current) => ({ ...current, resize }));
            },
            selectAudio(id: string) {
                setState((current) => ({ ...current, audioIndex: Number(id) }));
            },
            selectQuality(cap: number | null) {
                capRef.current = cap;
                setState((current) => ({ ...current, cap }));
            },
            destroy() {
                setState(INITIAL);
                emitter.clear();
            },
            on(event, handler) {
                return emitter.on(event, handler);
            },
        };
        onAdapter(adapter);
        return () => {
            onAdapter(null);
            emitter.clear();
        };
    }, [emitter, onAdapter]);

    const onLoad = (event: OnLoadData) => {
        durationMs.current = event.duration * 1000;
        emitter.emit('ready', statusOf(event.currentTime, durationMs.current, state.paused, state.buffering));
        const audio: Track[] = event.audioTracks.map((track) => ({
            id: String(track.index),
            language: track.language ?? '',
            label: track.title ?? '',
        }));
        const text: Track[] = event.textTracks.map((track) => ({
            id: String(track.index),
            language: track.language ?? '',
            label: track.title ?? '',
        }));
        const heights = event.videoTracks
            .map((track) => track.height ?? 0)
            .filter((height) => height > 0)
            .sort((a, b) => b - a);
        const tracks: PlayerTracks = { audio, text, heights };
        emitter.emit('tracks', tracks);
    };

    const onProgress = (event: OnProgressData) => {
        emitter.emit('progress', statusOf(event.currentTime, durationMs.current, state.paused, state.buffering));
    };

    const onBuffer = (event: OnBufferData) => {
        setState((current) => ({ ...current, buffering: event.isBuffering }));
        emitter.emit('buffering', event.isBuffering);
    };

    const onError = (event: OnVideoErrorData) => {
        const reason =
            event.error.errorString ?? event.error.localizedDescription ?? event.error.error ?? 'video error';
        emitter.emit('error', String(reason).slice(0, 160));
    };

    const source = state.source
        ? {
              uri: state.source.uri,
              ...(state.source.headers ? { headers: state.source.headers } : {}),
              ...(state.source.type ? { type: state.source.type } : {}),
              startPosition: state.source.startPosition,
          }
        : null;

    return (
        <View style={[styles.host, style]} testID="player-surface">
            {source ? (
                <Video
                    ref={video}
                    source={source}
                    paused={state.paused}
                    rate={state.rate}
                    volume={state.volume}
                    muted={state.muted}
                    resizeMode={RESIZE_MODE[state.resize]}
                    bufferConfig={BUFFER}
                    // 4 labels per second are enough, and halving the React
                    // re-renders keeps the decoder thread free (F51).
                    progressUpdateInterval={500}
                    playInBackground={false}
                    playWhenInactive={false}
                    onLoad={onLoad}
                    onProgress={onProgress}
                    onBuffer={onBuffer}
                    onReadyForDisplay={() => emitter.emit('firstFrame', undefined)}
                    onEnd={() => emitter.emit('ended', undefined)}
                    onError={onError}
                    {...(state.audioIndex !== null
                        ? { selectedAudioTrack: { type: SelectedTrackType.INDEX, value: state.audioIndex } }
                        : {})}
                    // The app draws the captions itself (F44, D51). A native
                    // render of the same side-loaded track drew a second copy
                    // of every line over the first.
                    selectedTextTrack={{ type: SelectedTrackType.DISABLED }}
                    {...(state.cap !== null
                        ? { selectedVideoTrack: { type: SelectedVideoTrackType.RESOLUTION, value: state.cap } }
                        : { selectedVideoTrack: { type: SelectedVideoTrackType.AUTO } })}
                    style={StyleSheet.absoluteFill}
                    testID="player-video"
                />
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    host: { overflow: 'hidden', backgroundColor: '#000000' },
});
