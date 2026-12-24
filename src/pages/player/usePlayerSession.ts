import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import type { PlayerTarget } from '../../app/nav';
import type { ResolvedMedia, StreamSource, SubtitleTrack } from '../../data/models';
import { resolve } from '../../engine/runtime';
import { useSettings } from '../../storage/settings';
import { progressFor, removeProgress, saveProgress } from '../../storage/progressStore';
import { markWatched } from '../../storage/watchedStore';
import type { PlayerAdapter, PlayerStatus, PlayerTracks, ResizeMode } from '../../player/adapter.types';
import { isOffline } from '../../install/offline';
import {
    FIRST_FRAME_MS,
    FIRST_FRAME_RETRY_MS,
    PROGRESS_SAVE_MS,
    REBUFFER_STALL_MS,
    clampPosition,
    clampVolume,
    isWatched,
    startPosition,
    tickIsStale,
} from '../../player/playback';
import {
    NO_CODECS,
    chooseAudio,
    heightQueue,
    muxedAudioRows,
    nextAudioRank,
    preferredAudioOrder,
    rankForPlayer,
    sourceAudioRows,
} from '../../player/ranking';
import { codeForName, normalize } from '../../settings/languages';
import { cueAt, parseVtt, type Cue } from '../../player/webvtt';

/**
 * The player session (17.2, 17.8, 17.9, 17.11).
 *
 * It decides *what* plays: resolve, rank, fall back down the list, pick audio,
 * resume, save progress, mark watched and hand off to the next episode. The
 * adapter only plays one URL and reports state; the page only draws controls.
 *
 * The page is keyed by target (Shell, D33), so one session belongs to one play:
 * nothing here resets on a prop change.
 */

export type PlayerPhase = 'resolving' | 'preparing' | 'playing' | 'paused' | 'ended' | 'error';

export interface PlayerView {
    phase: PlayerPhase;
    /** The failure card's message: `Couldn't start playback` or a reason. */
    error: string | null;
    positionMs: number;
    durationMs: number;
    paused: boolean;
    buffering: boolean;
    sources: StreamSource[];
    /** The ranked source that is playing. */
    rank: number;
    tracks: PlayerTracks;
    subtitles: SubtitleTrack[];
    audioId: string | null;
    /** The selected side-loaded caption track's URL, null is Off. */
    captionId: string | null;
    /** The caption line for this frame, already resolved. */
    cue: string | null;
    /** Playback speed (26.3), 1 by default. */
    rate: number;
    /** 0-1, the web's own volume (26.3); the phone uses system volume. */
    volume: number;
    muted: boolean;
    /** Fit, crop or stretch (F42). */
    resize: ResizeMode;
    /** The Quality menu's current pick: a height, or null for Auto. */
    qualityHeight: number | null;
}

export interface PlayerSessionActions {
    playPause(): void;
    seekTo(ms: number): void;
    skip(deltaMs: number): void;
    setAudio(id: string): void;
    setCaption(url: string | null): void;
    /** Prepare a ranked source (17.8, 17.11). */
    prepare(rank: number): void;
    /**
     * Play at a height (2026-12-24): try every server that offers it, most
     * promising first, then descend. Null is Auto (ranked order, settings cap).
     */
    playAtHeight(height: number | null): void;
    /** Play the next episode now, when the target has one. */
    next(): void;
    /** Play the previous episode now, when the target has one (26.3). */
    prev(): void;
    /** Set the speed; it survives a source switch (26.3). */
    setRate(rate: number): void;
    /** Set the web volume; zero also mutes (26.3). */
    setVolume(volume: number): void;
    toggleMute(): void;
    /** Cycle fit → crop → stretch → fit (F42). */
    cycleResize(): void;
    /** Save the position and close the player. */
    close(): void;
}

export interface PlayerSession {
    view: PlayerView;
    actions: PlayerSessionActions;
    /** True when the target has a next episode (the Next button). */
    hasNext: boolean;
    /** True when an earlier episode exists (26.3). */
    hasPrev: boolean;
}

export interface PlayerSessionOptions {
    target: PlayerTarget;
    adapter: PlayerAdapter | null;
    onAutoplayNext(next: PlayerTarget): void;
    onClose(): void;
}

const EMPTY_TRACKS: PlayerTracks = { audio: [], text: [], heights: [] };

/** The rendition cap Auto implies: the user's setting, else Android's 1080 ceiling (F51). */
function defaultQualityCap(defaultQuality: number): number | null {
    return defaultQuality > 0 ? defaultQuality : Platform.OS === 'android' ? 1080 : null;
}

/** The saved position for this exact play, or zero (17.2). */
function savedStart(target: PlayerTarget): number {
    const entry = progressFor(target.kind, target.id);
    if (!entry) return 0;
    if (target.kind === 'tv' && (entry.season !== target.season || entry.episode !== target.episode)) return 0;
    return entry.positionMs;
}

export function usePlayerSession({ target, adapter, onAutoplayNext, onClose }: PlayerSessionOptions): PlayerSession {
    const settings = useSettings((state) => state.settings);
    const [view, setView] = useState<PlayerView>(() => ({
        phase: 'resolving',
        error: null,
        positionMs: 0,
        durationMs: 0,
        paused: true,
        buffering: false,
        sources: [],
        rank: -1,
        tracks: EMPTY_TRACKS,
        subtitles: [],
        audioId: null,
        captionId: null,
        cue: null,
        rate: 1,
        volume: 1,
        muted: false,
        resize: 'fit',
        qualityHeight: defaultQualityCap(settings.defaultQuality),
    }));

    const epoch = useRef(0);
    const rankedRef = useRef<StreamSource[]>([]);
    const rankRef = useRef(-1);
    const durationRef = useRef(0);
    const positionRef = useRef(0);
    const preferredRef = useRef<string[]>([]);
    /** The title's own language: accepted audio even when English is absent (D52). */
    const fallbackRef = useRef<string | null>(null);
    const seekTargetRef = useRef<number | null>(null);
    const lastSaveRef = useRef(0);
    const finishedRef = useRef(false);
    const firstFrameTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const stallTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    /** `advance` settles after `start`, which needs it for its first-frame guard. */
    const advanceRef = useRef<(reason: string) => void>(() => {});
    /**
     * Ranks whose stream carried no preferred audio (D43). A provider's label is
     * a claim, not a fact: VixSrc's master advertised `eng` and then served a
     * Tamil-only playlist, so the file is checked once and skipped.
     */
    const audioRejects = useRef(new Set<number>());
    /** Server URLs still to try for the current quality pick, best first (2026-12-24). */
    const qualityQueueRef = useRef<string[]>([]);
    /** Position the current load was asked to start at; corrected after ready. */
    const pendingStartRef = useRef(0);
    /** A manual caption pick (or Off) stops the settings-language auto-apply. */
    const captionChosenRef = useRef(false);

    const [loaded, setLoaded] = useState<{ url: string | null; cues: Cue[] }>({ url: null, cues: [] });

    const patch = useCallback((next: Partial<PlayerView>) => setView((current) => ({ ...current, ...next })), []);

    const clearTimer = (ref: { current: ReturnType<typeof setTimeout> | null }) => {
        if (!ref.current) return;
        clearTimeout(ref.current);
        ref.current = null;
    };

    const persist = useCallback(() => {
        // A finished play must not be written back at 100% after it was removed
        // from Continue Watching; only an explicit replay clears `finishedRef`.
        if (finishedRef.current) return;
        if (positionRef.current <= 0) return;
        const name = target.title ?? target.episodeName ?? '';
        if (!name) return;
        saveProgress(
            {
                id: target.id,
                kind: target.kind,
                name,
                posterPath: target.posterPath ?? null,
                ...(target.season !== undefined ? { season: target.season } : {}),
                ...(target.episode !== undefined ? { episode: target.episode } : {}),
                ...(target.episodeName ? { episodeName: target.episodeName } : {}),
                positionMs: positionRef.current,
                durationMs: durationRef.current,
            },
            Date.now(),
        );
    }, [target]);

    const markFinished = useCallback(() => {
        const name = target.title ?? target.episodeName ?? '';
        if (!name) return;
        markWatched(
            {
                id: target.id,
                kind: target.kind,
                name,
                posterPath: target.posterPath ?? null,
                ...(target.season !== undefined ? { season: target.season } : {}),
                ...(target.episode !== undefined ? { episode: target.episode } : {}),
            },
            Date.now(),
        );
    }, [target]);

    /** Saves the finished play once, then hands off to the next episode (17.8). */
    const finish = useCallback(() => {
        if (finishedRef.current) return;
        finishedRef.current = true;
        markFinished();
        removeProgress(target.kind, target.id);
        positionRef.current = durationRef.current;
        patch({ phase: 'ended', paused: true, positionMs: durationRef.current });
        const nextTarget = target.next?.[0];
        if (nextTarget && useSettings.getState().settings.autoplay) onAutoplayNext(nextTarget);
    }, [markFinished, onAutoplayNext, patch, target]);

    /** Prepares a rank at a position, guarding the first frame (17.8). */
    const start = useCallback(
        (index: number, atMs: number) => {
            const source = rankedRef.current[index];
            if (!source) {
                patch({ phase: 'error', error: "Couldn't start playback. No working source was found." });
                return;
            }
            if (!adapter) {
                patch({ phase: 'preparing' });
                return;
            }
            rankRef.current = index;
            finishedRef.current = false;
            patch({ phase: 'preparing', error: null, rank: index });
            clearTimer(stallTimer);
            clearTimer(firstFrameTimer);
            // Walking a quality pick's server queue fails over fast: a dead
            // server must not spend the full guard before the next is tried.
            const inQueue = qualityQueueRef.current.length > 0 && qualityQueueRef.current.includes(source.url);
            firstFrameTimer.current = setTimeout(
                () => {
                    advanceRef.current('The source did not start in time.');
                },
                inQueue ? FIRST_FRAME_RETRY_MS : FIRST_FRAME_MS,
            );
            // Web filters muxed multi-audio TS to the preferred language's
            // PID (hls.js cannot switch TS tracks); native players ignore it.
            adapter.setAudioLanguagePreference?.(preferredRef.current);
            const startMs = startPosition(atMs, durationRef.current);
            pendingStartRef.current = startMs;
            adapter.load({
                uri: source.url,
                type: source.type,
                ...(Object.keys(source.headers).length > 0 ? { headers: source.headers } : {}),
                startMs,
            });
        },
        [adapter, patch],
    );

    /** The next ranked source at the current position, or the failure card (17.8). */
    const advance = useCallback(
        (reason: string) => {
            clearTimer(firstFrameTimer);
            clearTimer(stallTimer);
            // While a quality pick's queue is active, fall over to its next
            // server (by URL, so the final-batch merge cannot misalign it).
            const queue = qualityQueueRef.current;
            if (queue.length > 0) {
                const currentUrl = rankedRef.current[rankRef.current]?.url;
                const at = currentUrl ? queue.indexOf(currentUrl) : -1;
                for (let index = at + 1; index < queue.length; index += 1) {
                    const candidate = queue[index];
                    const nextIndex = candidate ? rankedRef.current.findIndex((s) => s.url === candidate) : -1;
                    if (nextIndex >= 0) {
                        start(nextIndex, clampPosition(positionRef.current, durationRef.current));
                        return;
                    }
                }
                patch({ phase: 'error', error: `Couldn't start playback. ${reason}`.slice(0, 160) });
                return;
            }
            const next = rankRef.current + 1;
            if (next >= rankedRef.current.length) {
                patch({ phase: 'error', error: `Couldn't start playback. ${reason}`.slice(0, 160) });
                return;
            }
            start(next, clampPosition(positionRef.current, durationRef.current));
        },
        [patch, start],
    );

    useEffect(() => {
        advanceRef.current = advance;
    }, [advance]);

    const handleProgress = useCallback(
        (status: PlayerStatus) => {
            if (status.durationMs > 0) durationRef.current = status.durationMs;
            if (tickIsStale(seekTargetRef.current, status.positionMs)) return;
            seekTargetRef.current = null;
            positionRef.current = status.positionMs;
            // Some sources ignore the load-time start position and begin at
            // zero (quality switches then restarted the title — reported
            // 2026-12-24): once actually playing, seek to the requested
            // start if we are nowhere near it.
            const pendingStart = pendingStartRef.current;
            if (pendingStart > 3000) {
                if (Math.abs(status.positionMs - pendingStart) <= 3000) {
                    pendingStartRef.current = 0;
                } else if (status.durationMs > 0 && !status.buffering && !status.paused) {
                    adapter?.seek(pendingStart);
                    pendingStartRef.current = 0;
                }
            }
            patch({
                positionMs: status.positionMs,
                durationMs: durationRef.current,
                paused: status.paused,
                buffering: status.buffering,
                phase: status.paused ? 'paused' : 'playing',
            });
            const now = Date.now();
            if (now - lastSaveRef.current >= PROGRESS_SAVE_MS) {
                lastSaveRef.current = now;
                persist();
            }
            if (!finishedRef.current && isWatched(status.positionMs, durationRef.current)) finish();
        },
        [adapter, finish, patch, persist],
    );

    // Resolve once for this mounted play (the page is keyed by target, D33).
    useEffect(() => {
        const current = ++epoch.current;
        const controller = new AbortController();
        // Rank a batch and publish it. Before playback starts this replaces the
        // list wholesale (the start effect picks it up); after the start it
        // merges the verified list around the playing source, whose URL is
        // kept addressable so fallbacks continue from the right place.
        const rankAndPatch = (
            sources: StreamSource[],
            subtitles: SubtitleTrack[],
            originalLanguage: string,
            final: boolean,
        ): boolean => {
            // Auto means English here (F50): the app is English and every
            // provider used to lead with its Italian/Hindi track.
            preferredRef.current = preferredAudioOrder(
                originalLanguage || fallbackRef.current || '',
                null,
                settings.audioLanguage,
            );
            if (originalLanguage) fallbackRef.current = normalize(originalLanguage);
            const ranked = rankForPlayer(sources, preferredRef.current, NO_CODECS, {
                // A phone starts on the adaptive 720/1080 stream instead of a
                // 4K direct file it decodes in software (F51).
                adaptiveFirst: true,
                ...(Platform.OS === 'android' ? { heightCeiling: 1080 } : {}),
            });
            if (rankRef.current < 0) {
                if (ranked.length === 0) return false;
                rankedRef.current = ranked;
                audioRejects.current.clear();
                patch({ sources: ranked, subtitles, phase: 'preparing' });
                return true;
            }
            if (final && ranked.length === 0) {
                patch({ subtitles });
                return true;
            }
            const currentSource = rankedRef.current[rankRef.current];
            if (!currentSource) return true;
            const rejectedUrls = new Set(
                [...audioRejects.current].map((index) => rankedRef.current[index]?.url).filter(Boolean),
            );
            const at = ranked.findIndex((source) => source.url === currentSource.url);
            let merged: StreamSource[];
            if (at >= 0) {
                rankRef.current = at;
                merged = ranked;
            } else {
                merged = [
                    ...ranked.slice(0, rankRef.current),
                    currentSource,
                    ...ranked.slice(rankRef.current).filter((source) => source.url !== currentSource.url),
                ];
                rankRef.current = Math.min(rankRef.current, merged.length - 1);
            }
            audioRejects.current = new Set(
                merged.flatMap((source, index) => (rejectedUrls.has(source.url) ? [index] : [])),
            );
            rankedRef.current = merged;
            patch({ sources: merged, subtitles });
            return true;
        };
        const apply = (media: ResolvedMedia) => {
            if (epoch.current !== current) return;
            const started = rankAndPatch(media.sources, media.subtitles, media.originalLanguage, true);
            if (!started && rankRef.current < 0) {
                patch({
                    phase: 'error',
                    error: isOffline()
                        ? "You're offline. Connect to play this title."
                        : 'No sources found for this title.',
                });
            }
        };
        void resolve(
            {
                kind: target.kind,
                id: target.id,
                ...(target.season !== undefined ? { season: target.season } : {}),
                ...(target.episode !== undefined ? { episode: target.episode } : {}),
                ...(target.title !== undefined ? { title: target.title } : {}),
            },
            {
                signal: controller.signal,
                // Early start (16.4): play the first suitable batch instead of
                // waiting for the slowest provider and the verify pass. The
                // final batch arrives through the promise above and merges
                // around the playing source.
                onBatch: (batch) => {
                    if (epoch.current !== current || batch.final) return;
                    rankAndPatch(batch.sources, batch.subtitles, batch.originalLanguage, false);
                },
            },
        )
            .then(apply)
            .catch((error: unknown) => {
                if (controller.signal.aborted || epoch.current !== current) return;
                if ((error as { name?: string } | null)?.name === 'AbortError') return;
                patch({
                    phase: 'error',
                    error: isOffline()
                        ? "You're offline. Connect to play this title."
                        : 'No sources found for this title.',
                });
            });
        return () => {
            controller.abort();
        };
    }, [patch, settings.audioLanguage, target]);

    // Start the best source as soon as the adapter and the ranked list exist;
    // one start per mounted play. The 1080 cap is set before the load so
    // ExoPlayer never re-selects its video track mid-play (F51).
    useEffect(() => {
        if (!adapter) return;
        if (rankRef.current >= 0) return;
        if (rankedRef.current.length === 0) return;
        adapter.selectQuality(defaultQualityCap(settings.defaultQuality));
        start(0, target.startMs ?? savedStart(target));
    }, [adapter, start, target, view.sources.length, settings.defaultQuality]);

    useEffect(() => {
        if (!adapter) return undefined;
        const offs = [
            adapter.on('ready', (status) => {
                durationRef.current = status.durationMs || durationRef.current;
                patch({ durationMs: durationRef.current });
            }),
            adapter.on('tracks', (tracks) => {
                patch({ tracks });
                const preferred = preferredRef.current;
                // The title's own language is an accepted fallback (D52): a
                // Korean file is not skipped for lacking an English dub that
                // does not exist, but an unrelated dub still is.
                const fallback = fallbackRef.current;
                const accepted =
                    fallback === null || preferred.includes(fallback) ? preferred : [...preferred, fallback];
                const named = (track: (typeof tracks.audio)[number]) =>
                    accepted.some((code) => normalize(track.language) === code || codeForName(track.label) === code);
                // A file with no preferred audio is skipped once, in favour of
                // the next ranked source that advertises it, then of one that
                // says nothing about its audio at all: a stream known to be
                // Tamil is worse than one that might not be (D43).
                if (
                    tracks.audio.length > 0 &&
                    !tracks.audio.some(named) &&
                    !audioRejects.current.has(rankRef.current)
                ) {
                    audioRejects.current.add(rankRef.current);
                    const target = nextAudioRank(rankedRef.current, rankRef.current, accepted, audioRejects.current);
                    if (target >= 0) {
                        start(target, clampPosition(positionRef.current, durationRef.current));
                        return;
                    }
                }
                const pick = chooseAudio(tracks.audio, preferred);
                if (!pick) {
                    // Muxed multi-audio TS: no rendition tracks exist, but the
                    // current source's PMT-verified languages do (D60). Adopt
                    // the preferred-language muxed row (the TS filter plays it).
                    const current = rankedRef.current[rankRef.current];
                    const muxed = current ? muxedAudioRows(current) : [];
                    const muxedRow = muxed.find((entry) => preferred.includes(entry.language));
                    if (muxedRow) {
                        patch({ audioId: muxedRow.id });
                        return;
                    }
                    // Single-audio master: the selectable rows come from the
                    // ranked sources (sourceAudioRows), so adopt the first
                    // preferred language's source row as the current audio.
                    const row = sourceAudioRows(rankedRef.current).find((entry) => preferred.includes(entry.language));
                    if (row) patch({ audioId: row.id });
                    return;
                }
                adapter.selectAudio(pick.id);
                patch({ audioId: pick.id });
            }),
            adapter.on('firstFrame', () => {
                clearTimer(firstFrameTimer);
                clearTimer(stallTimer);
                patch({ phase: 'playing', paused: false, buffering: false });
            }),
            adapter.on('progress', handleProgress),
            adapter.on('buffering', (flag) => {
                patch({ buffering: flag });
                clearTimer(stallTimer);
                if (!flag) return;
                // Buffering longer than 15 s fails the source (17.4).
                stallTimer.current = setTimeout(() => advance('The stream stalled.'), REBUFFER_STALL_MS);
            }),
            adapter.on('ended', finish),
            adapter.on('error', advance),
        ];
        return () => {
            for (const off of offs) off();
            clearTimer(firstFrameTimer);
            clearTimer(stallTimer);
        };
    }, [adapter, advance, finish, handleProgress, patch, start]);

    // Close and backgrounding save too (17.9); the cleanup runs on unmount.
    useEffect(() => () => persist(), [persist]);

    useEffect(() => {
        if (Platform.OS === 'web') return undefined;
        const subscription = AppState.addEventListener('change', (state) => {
            if (state === 'active') return;
            adapter?.pause();
            persist();
            patch({ paused: true, phase: 'paused' });
        });
        return () => subscription.remove();
    }, [adapter, patch, persist]);

    // The Settings caption language applies itself once subtitles exist,
    // unless the user has already picked in the menu this session (F52).
    useEffect(() => {
        if (captionChosenRef.current || view.captionId) return;
        const wanted = normalize(settings.captionLanguage);
        if (!wanted) return;
        const track = view.subtitles.find(
            (candidate) => normalize(candidate.language) === wanted || codeForName(candidate.label) === wanted,
        );
        if (track) {
            const url = track.url;
            void Promise.resolve().then(() => patch({ captionId: url }));
        }
    }, [patch, settings.captionLanguage, view.captionId, view.subtitles]);

    // Side-loaded captions: fetch and parse once per chosen track (17.7). A
    // blocked fetch leaves the picture clean instead of failing the player.
    useEffect(() => {
        if (!view.captionId) return undefined;
        const url = view.captionId;
        let cancelled = false;
        void fetch(url)
            .then((response) => (response.ok ? response.text() : Promise.reject(new Error(`HTTP ${response.status}`))))
            .then((text) => {
                if (!cancelled) setLoaded({ url, cues: parseVtt(text) });
            })
            .catch(() => {
                if (!cancelled) setLoaded({ url, cues: [] });
            });
        return () => {
            cancelled = true;
        };
    }, [view.captionId]);

    const seekTo = (ms: number) => {
        if (!adapter) return;
        pendingStartRef.current = 0;
        const targetMs = clampPosition(ms, durationRef.current);
        seekTargetRef.current = targetMs;
        positionRef.current = targetMs;
        finishedRef.current = false;
        adapter.seek(targetMs);
        patch({ positionMs: targetMs });
    };

    const playPause = () => {
        if (!adapter) return;
        if (view.phase === 'ended') {
            finishedRef.current = false;
            seekTo(0);
            adapter.play();
            patch({ phase: 'playing', paused: false });
            return;
        }
        if (view.paused) {
            adapter.play();
            patch({ phase: 'playing', paused: false });
        } else {
            adapter.pause();
            patch({ phase: 'paused', paused: true });
        }
    };

    const actions: PlayerSessionActions = {
        playPause,
        seekTo,
        skip(deltaMs: number) {
            seekTo(positionRef.current + deltaMs);
        },
        setAudio(id: string) {
            // Muxed-TS row (`ts:<code>`): no adapter track exists to select,
            // so promote that language in the preference and reload the
            // current source — the web TS filter then keeps only its PID
            // (native players select the PID themselves and ignore this).
            if (id.startsWith('ts:')) {
                const lang = id.slice('ts:'.length);
                preferredRef.current = [lang, ...preferredRef.current.filter((code) => code !== lang)];
                adapter?.setAudioLanguagePreference?.(preferredRef.current);
                patch({ audioId: id });
                start(rankRef.current, clampPosition(positionRef.current, durationRef.current));
                return;
            }
            // CastleTV-style sources encode language in the source list, not
            // the manifest: a `source:<rank>` row prepares that ranked source
            // (at the current position) instead of selecting a track.
            if (id.startsWith('source:')) {
                const rank = Number(id.slice('source:'.length));
                if (Number.isInteger(rank) && rankedRef.current[rank]) {
                    start(rank, clampPosition(positionRef.current, durationRef.current));
                    patch({ audioId: id });
                    return;
                }
            }
            adapter?.selectAudio(id);
            patch({ audioId: id });
        },
        setCaption(url: string | null) {
            captionChosenRef.current = true;
            patch({ captionId: url });
        },
        prepare(rank: number) {
            qualityQueueRef.current = [];
            start(rank, clampPosition(positionRef.current, durationRef.current));
        },
        playAtHeight(height: number | null) {
            const queue = heightQueue(rankedRef.current, height)
                .map((index) => rankedRef.current[index]?.url)
                .filter((url): url is string => typeof url === 'string');
            qualityQueueRef.current = queue;
            patch({ qualityHeight: height });
            adapter?.selectQuality(height ?? defaultQualityCap(settings.defaultQuality));
            const firstUrl = queue[0];
            const firstIndex = firstUrl ? rankedRef.current.findIndex((s) => s.url === firstUrl) : -1;
            if (firstIndex >= 0) {
                start(firstIndex, clampPosition(positionRef.current, durationRef.current));
            }
        },
        next() {
            const nextTarget = target.next?.[0];
            if (nextTarget) onAutoplayNext(nextTarget);
        },
        prev() {
            const prevTarget = target.prev?.[0];
            if (prevTarget) onAutoplayNext(prevTarget);
        },
        setRate(rate: number) {
            adapter?.setRate(rate);
            patch({ rate });
        },
        setVolume(volume: number) {
            const nextVolume = clampVolume(volume);
            adapter?.setVolume(nextVolume);
            const muted = nextVolume === 0;
            adapter?.setMuted(muted);
            patch({ volume: nextVolume, muted });
        },
        toggleMute() {
            const muted = !view.muted;
            adapter?.setMuted(muted);
            patch({ muted });
        },
        cycleResize() {
            const resize: ResizeMode = view.resize === 'fit' ? 'crop' : view.resize === 'crop' ? 'stretch' : 'fit';
            adapter?.setResize(resize);
            patch({ resize });
        },
        close() {
            persist();
            onClose();
        },
    };

    const cue = view.captionId && loaded.url === view.captionId ? cueAt(loaded.cues, view.positionMs) : null;

    return {
        view: { ...view, cue },
        actions,
        hasNext: (target.next?.length ?? 0) > 0,
        hasPrev: (target.prev?.length ?? 0) > 0,
    };
}
