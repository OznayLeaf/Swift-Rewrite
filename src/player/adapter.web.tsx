import { useEffect, useRef, type ComponentRef } from 'react';
import { StyleSheet, View } from 'react-native';

import {
    PlayerEmitter,
    type PlaySource,
    type PlayerAdapter,
    type PlayerStatus,
    type PlayerSurfaceProps,
    type PlayerTracks,
    type ResizeMode,
    type Track,
} from './adapter.types';
import { attachHls, type HlsSession } from './hls-loader.web';

/**
 * The web adapter (26.1, 26.2): one HTML `<video>` behind the shared
 * `PlayerAdapter`. The session decides what plays; this element plays one URL
 * and reports state.
 *
 * No `crossorigin` attribute is set: the element fetches media in no-cors mode,
 * so a progressive file from an origin that refuses CORS still plays. HLS goes
 * through native playback where the browser has it and hls.js otherwise, which
 * does need CORS and the loader's own gates.
 */

const OBJECT_FIT: Record<ResizeMode, string> = { fit: 'contain', crop: 'cover', stretch: 'fill' };
/** `timeupdate` is too coarse, so `currentTime` is read every 250 ms (26.2). */
const POLL_MS = 250;

function createVideo(): HTMLVideoElement {
    const video = document.createElement('video');
    video.playsInline = true;
    video.preload = 'auto';
    video.controls = false;
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    video.style.width = '100%';
    video.style.height = '100%';
    video.style.objectFit = 'contain';
    video.style.backgroundColor = '#000000';
    return video;
}

function statusOf(video: HTMLVideoElement, buffering: boolean): PlayerStatus {
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    return {
        positionMs: Math.round((Number.isFinite(video.currentTime) ? video.currentTime : 0) * 1000),
        durationMs: Math.round(duration * 1000),
        paused: video.paused,
        buffering,
    };
}

/**
 * Safari's own HLS exposes its audio tracks through the element (26.2). The
 * DOM typings do not include `HTMLMediaElement.audioTracks`, so it is read
 * through this local shape.
 */
interface AudioTrackLike {
    language?: string;
    label?: string;
    enabled: boolean;
}
interface AudioTrackListLike {
    readonly length: number;
    readonly [index: number]: AudioTrackLike | undefined;
}

function audioTrackList(video: HTMLVideoElement): AudioTrackListLike | undefined {
    return (video as HTMLVideoElement & { audioTracks?: AudioTrackListLike }).audioTracks;
}

function nativeAudioTracks(video: HTMLVideoElement): Track[] {
    const list = audioTrackList(video);
    if (!list) return [];
    const tracks: Track[] = [];
    for (let index = 0; index < list.length; index += 1) {
        const track = list[index];
        if (!track) continue;
        tracks.push({ id: String(index), language: track.language ?? '', label: track.label ?? '' });
    }
    return tracks;
}

function createAdapter(video: HTMLVideoElement, emitter: PlayerEmitter): PlayerAdapter {
    const cleanups: (() => void)[] = [];
    let hls: HlsSession | null = null;
    let generation = 0;
    let buffering = false;
    let started = false;
    let cap: number | null = null;
    /** Preferred audio languages for muxed multi-audio TS filtering (ts-filter). */
    let audioPreference: readonly string[] = ['en'];
    /** The previous load's resume seek must not fire on the next source. */
    let startCleanup: (() => void) | null = null;

    const report = () => emitter.emit('progress', statusOf(video, buffering));
    /**
     * Browsers refuse unmuted autoplay until the page has been used (the tap on
     * Watch happened seconds before `load`, once `resolve` returned). A refusal
     * must not be reported as playing: report the paused element so the controls
     * offer the play button.
     */
    const attemptPlay = () => {
        void video.play().catch(report);
    };
    const tracks = (): PlayerTracks => {
        if (hls && hls.engine === 'hlsjs') {
            return {
                audio: hls.audioTracks.map((track) => ({
                    id: track.id,
                    language: track.language,
                    label: track.name,
                })),
                text: [],
                heights: hls.levels,
            };
        }
        return { audio: nativeAudioTracks(video), text: [], heights: [] };
    };
    const reportTracks = () => emitter.emit('tracks', tracks());

    const on = (event: keyof HTMLMediaElementEventMap, handler: () => void) => {
        video.addEventListener(event, handler);
        cleanups.push(() => video.removeEventListener(event, handler));
    };

    video.style.objectFit = 'contain';
    on('loadedmetadata', () => {
        emitter.emit('ready', statusOf(video, buffering));
        reportTracks();
    });
    on('loadeddata', () => {
        if (started) return;
        started = true;
        emitter.emit('firstFrame', undefined);
        // The session marks a first frame as playing; a paused element (refused
        // autoplay) corrects that right away instead of after the next gesture.
        if (video.paused) report();
    });
    on('playing', () => {
        buffering = false;
        emitter.emit('buffering', false);
        report();
    });
    // Pausing outside the adapter (media keys, the browser's own controls) must
    // reach the UI too, now that the poll skips a paused element.
    on('pause', report);
    on('waiting', () => {
        buffering = true;
        emitter.emit('buffering', true);
    });
    on('stalled', () => {
        if (video.paused) return;
        buffering = true;
        emitter.emit('buffering', true);
    });
    on('ended', () => emitter.emit('ended', undefined));
    on('error', () => emitter.emit('error', `video error ${video.error?.code ?? 0}`));

    const poll = setInterval(() => {
        // A paused element reports the same number forever; those four renders a
        // second bought nothing. `pause()` and `seek()` report explicitly.
        if (video.paused && !buffering) return;
        report();
    }, POLL_MS);
    cleanups.push(() => clearInterval(poll));

    const teardownHls = () => {
        if (!hls) return;
        hls.destroy();
        hls = null;
    };
    const clearStart = () => {
        startCleanup?.();
        startCleanup = null;
    };

    return {
        load(source: PlaySource) {
            generation += 1;
            const current = generation;
            clearStart();
            teardownHls();
            started = false;
            buffering = false;
            video.pause();
            video.removeAttribute('src');
            try {
                video.load();
            } catch {
                // Some engines throw when there is no source; nothing to recover.
            }

            if (source.startMs > 0) {
                const applyStart = () => {
                    clearStart();
                    if (current !== generation) return;
                    if (!Number.isFinite(video.duration) || video.duration <= 0) return;
                    video.currentTime = Math.min(source.startMs / 1000, Math.max(0, video.duration - 1.5));
                };
                video.addEventListener('loadedmetadata', applyStart, { once: true });
                startCleanup = () => video.removeEventListener('loadedmetadata', applyStart);
            }

            const isHls = source.type === 'hls' || /\.m3u8(\?|#|$)/i.test(source.uri);
            if (!isHls) {
                video.src = source.uri;
                video.load();
                // Loading a source is also asking it to play (the native adapter
                // arms `paused: false` in `load`). hls.js calls play when its
                // manifest is parsed instead.
                attemptPlay();
                return;
            }

            void attachHls(video, source.uri, {
                preferredAudioLangs: audioPreference,
                onReady: () => {
                    if (current !== generation) return;
                    reportTracks();
                },
                onAudioTracks: () => {
                    if (current !== generation) return;
                    reportTracks();
                },
                onFatal: (reason) => {
                    if (current === generation) emitter.emit('error', reason);
                },
            })
                .then((session) => {
                    if (current !== generation) {
                        session?.destroy();
                        return;
                    }
                    hls = session;
                    if (session) {
                        if (cap !== null) session.setLevelCap(cap);
                        return;
                    }
                    // Native HLS: the element owns the manifest.
                    video.src = source.uri;
                    video.load();
                    attemptPlay();
                })
                .catch(() => {
                    if (current !== generation) return;
                    video.src = source.uri;
                    video.load();
                    attemptPlay();
                });
        },
        play() {
            void video.play().catch(() => {
                // Autoplay may be refused until a tap; the controls show paused.
            });
        },
        pause() {
            video.pause();
            report();
        },
        seek(ms: number) {
            if (!Number.isFinite(video.duration)) return;
            video.currentTime = Math.min(Math.max(0, ms / 1000), video.duration);
        },
        setRate(rate: number) {
            video.playbackRate = rate;
            video.preservesPitch = true;
        },
        setVolume(volume: number) {
            video.volume = Math.min(1, Math.max(0, volume));
        },
        setMuted(muted: boolean) {
            video.muted = muted;
        },
        setResize(mode: ResizeMode) {
            video.style.objectFit = OBJECT_FIT[mode];
        },
        selectAudio(id: string) {
            if (hls && hls.engine === 'hlsjs') {
                hls.selectAudio(id);
                return;
            }
            const list = audioTrackList(video);
            if (!list) return;
            const wanted = Number(id);
            for (let index = 0; index < list.length; index += 1) {
                const track = list[index];
                if (track) track.enabled = index === wanted;
            }
        },
        selectQuality(next: number | null) {
            cap = next;
            if (hls && hls.engine === 'hlsjs') hls.setLevelCap(next);
        },
        setAudioLanguagePreference(languages: readonly string[]) {
            audioPreference = languages.length > 0 ? [...languages] : ['en'];
        },
        destroy() {
            generation += 1;
            clearStart();
            teardownHls();
            video.pause();
            video.removeAttribute('src');
            try {
                video.load();
            } catch {
                // Nothing left to release.
            }
            for (const cleanup of cleanups) cleanup();
            cleanups.length = 0;
            emitter.clear();
        },
        on(event, handler) {
            return emitter.on(event, handler);
        },
    };
}

export function PlayerSurface({ style, onAdapter }: PlayerSurfaceProps) {
    const host = useRef<ComponentRef<typeof View> | null>(null);

    useEffect(() => {
        if (typeof document === 'undefined') return undefined;
        const node = host.current as unknown as HTMLElement | null;
        if (!node) return undefined;
        const video = createVideo();
        node.appendChild(video);
        const adapter = createAdapter(video, new PlayerEmitter());
        onAdapter(adapter);
        return () => {
            onAdapter(null);
            adapter.destroy();
            video.remove();
        };
    }, [onAdapter]);

    return <View ref={host} style={[styles.host, style]} testID="player-surface" />;
}

const styles = StyleSheet.create({
    host: { overflow: 'hidden', backgroundColor: '#000000' },
});
