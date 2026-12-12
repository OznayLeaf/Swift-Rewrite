import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { Pressable } from '../../ui/Pressable';

import { useNav, type PlayerTarget } from '../../app/nav';
import { PlayerSurface } from '../../player/adapter';
import type { PlayerAdapter, ResizeMode } from '../../player/adapter.types';
import {
    CONTROLS_HIDE_MS,
    DOUBLE_CLICK_MS,
    FEEDBACK_MS,
    SKIP_MS,
    VOLUME_STEP,
    formatTime,
    rateLabel,
    stepRate,
} from '../../player/playback';
import { qualitySteps } from '../../player/ranking';
import { orientation } from '../../platform/orientation';
import { useInsets } from '../../platform/insets';
import { useLayout } from '../../theme/layout';
import { palette, font, radius, space, weight } from '../../theme/tokens';
import { Icon, type IconName } from '../../ui/icons';
import { Pill } from '../../ui/Pill';
import { Captions } from './Captions';
import { PlayerMenus, type PlayerMenuKind } from './PlayerMenus';
import { SeekBar } from './SeekBar';
import { VolumeControl } from './VolumeControl';
import { usePlayerSession, type PlayerSessionActions, type PlayerView } from './usePlayerSession';

/**
 * The player page (17.11, 26.3-26.5).
 *
 * A full-screen black page with the video surface behind the app's own controls:
 * a top bar (Back and the title), the centred transport, the seek bar and time,
 * and one control row with the menus. A tap on the picture toggles the controls,
 * which hide after 4 s of playing; they never hide while paused, buffering or
 * while a window is open. Captions are drawn by the app, not by the browser.
 *
 * With a mouse a click on the picture is play/pause, a quick second click is
 * fullscreen, moving the mouse brings the controls back and the keyboard drives
 * the player (26.4). Lock (F42) ignores every touch except its own Unlock.
 */

/** A new title (or the next episode) must mount a fresh session. */
const playerKey = (target: PlayerTarget): string =>
    `${target.kind}:${target.id}:${target.season ?? 0}:${target.episode ?? 0}`;

export const PlayerPage = memo(function PlayerPage() {
    const target = useNav((state) => state.player);
    if (!target) return null;
    return <PlayerScreen key={playerKey(target)} target={target} />;
});

/** Everything the web keyboard handler reads, kept fresh outside render. */
interface Latest {
    menu: PlayerMenuKind | null;
    setMenu(value: PlayerMenuKind | null): void;
    view: PlayerView;
    actions: PlayerSessionActions;
    hasNext: boolean;
    hasPrev: boolean;
    flash(message: string): void;
    toggleFullscreen(): void;
    setCaption(url: string | null): void;
    lastCaption: { current: string | null };
    subtitles: readonly { url: string }[];
}

function PlayerScreen({ target }: { target: PlayerTarget }) {
    const layout = useLayout();
    const insets = useInsets();
    const close = useNav((state) => state.closePlayer);
    const openPlayer = useNav((state) => state.openPlayer);

    const [adapter, setAdapter] = useState<PlayerAdapter | null>(null);
    // Stable, because the session subscribes to the adapter in an effect that
    // depends on it: an inline arrow here re-subscribed on every controls change
    // and cleared the rebuffer timer while it was running.
    const autoplayNext = useCallback((next: PlayerTarget) => openPlayer(next), [openPlayer]);
    const { view, actions, hasNext, hasPrev } = usePlayerSession({
        target,
        adapter,
        onAutoplayNext: autoplayNext,
        onClose: close,
    });

    const [controls, setControls] = useState(true);
    const [menu, setMenu] = useState<PlayerMenuKind | null>(null);
    const [interaction, setInteraction] = useState(0);
    const [locked, setLocked] = useState(false);
    const [unlockVisible, setUnlockVisible] = useState(false);
    const [fullscreen, setFullscreen] = useState(false);
    const [feedback, setFeedback] = useState<string | null>(null);
    const [feedbackAt, setFeedbackAt] = useState(0);

    const root = useRef<ComponentRef<typeof View> | null>(null);
    const clickTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const lastCaption = useRef<string | null>(null);
    const latest = useRef<Latest | null>(null);

    const mouse = layout.inputMode === 'mouse';

    // Any interaction restarts the 4 s clock (17.11).
    const wake = useCallback(() => {
        setControls(true);
        setInteraction((value) => value + 1);
    }, []);

    const toggle = useCallback(() => {
        setControls((shown) => !shown);
        setInteraction((value) => value + 1);
    }, []);

    const flash = useCallback((message: string) => {
        setFeedback(message);
        setFeedbackAt((value) => value + 1);
    }, []);

    const toggleFullscreen = useCallback(() => {
        if (Platform.OS !== 'web') return;
        if (document.fullscreenElement) {
            void document.exitFullscreen().catch(() => undefined);
            return;
        }
        const element = root.current as unknown as HTMLElement | null;
        if (!element || typeof element.requestFullscreen !== 'function') return;
        void element.requestFullscreen().catch(() => undefined);
    }, []);

    const lock = useCallback(() => {
        setMenu(null);
        setControls(false);
        setUnlockVisible(false);
        setLocked(true);
    }, []);

    const unlock = useCallback(() => {
        setLocked(false);
        setUnlockVisible(false);
        wake();
    }, [wake]);

    const cycleAspect = useCallback(() => {
        actions.cycleResize();
        wake();
    }, [actions, wake]);

    const chooseCaption = useCallback(
        (url: string | null) => {
            if (url) lastCaption.current = url;
            actions.setCaption(url);
        },
        [actions],
    );

    // 26.4: the first click on the picture is play/pause, a second one within
    // 260 ms is fullscreen. Touch keeps the reference behaviour: the tap only
    // shows or hides the controls.
    const onPicturePress = useCallback(() => {
        if (locked) {
            setUnlockVisible(true);
            return;
        }
        if (mouse) {
            if (clickTimer.current !== null) {
                clearTimeout(clickTimer.current);
                clickTimer.current = null;
                toggleFullscreen();
                return;
            }
            clickTimer.current = setTimeout(() => {
                clickTimer.current = null;
                actions.playPause();
                wake();
            }, DOUBLE_CLICK_MS);
            return;
        }
        toggle();
    }, [actions, locked, mouse, toggle, toggleFullscreen, wake]);

    useEffect(() => {
        if (!controls || menu || locked || view.phase !== 'playing' || view.buffering) return undefined;
        const timer = setTimeout(() => setControls(false), CONTROLS_HIDE_MS);
        return () => clearTimeout(timer);
    }, [controls, menu, locked, view.phase, view.buffering, interaction]);

    // The feedback pill (`+10 s`, `Volume 60%`) is brief (26.4).
    useEffect(() => {
        if (!feedback) return undefined;
        const timer = setTimeout(() => setFeedback(null), FEEDBACK_MS);
        return () => clearTimeout(timer);
    }, [feedback, feedbackAt]);

    useEffect(
        () => () => {
            if (clickTimer.current !== null) clearTimeout(clickTimer.current);
        },
        [],
    );

    // The browser owns fullscreen: the button and Esc only ask it, and this
    // reader keeps the button's glyph in step.
    useEffect(() => {
        if (Platform.OS !== 'web') return undefined;
        const onChange = () => setFullscreen(document.fullscreenElement !== null);
        document.addEventListener('fullscreenchange', onChange);
        return () => document.removeEventListener('fullscreenchange', onChange);
    }, []);

    // The phone's player is landscape; leaving it restores portrait (7.3).
    useEffect(() => {
        if (Platform.OS === 'web') return undefined;
        void orientation.lockLandscape();
        return () => {
            void orientation.lockPortrait();
        };
    }, []);

    // Keep what the keyboard handler needs outside render. The ref is written
    // in an effect, never in the render body.
    useEffect(() => {
        latest.current = {
            menu,
            setMenu,
            view,
            actions,
            hasNext,
            hasPrev,
            flash,
            toggleFullscreen,
            setCaption: chooseCaption,
            lastCaption,
            subtitles: view.subtitles,
        };
    }, [actions, chooseCaption, flash, hasNext, hasPrev, menu, toggleFullscreen, view]);

    // 26.4: the keyboard drives the player. A text field or an open window
    // swallows the keys; Esc closes the window, then fullscreen, then the player.
    useEffect(() => {
        if (Platform.OS !== 'web') return undefined;
        const onKeyDown = (event: KeyboardEvent) => {
            const current = latest.current;
            if (!current) return;
            const target = event.target as HTMLElement | null;
            const typing =
                target !== null &&
                (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable === true);
            if (typing) return;

            const key = event.key;
            if (key === 'Escape') {
                if (current.menu) current.setMenu(null);
                else if (document.fullscreenElement) current.toggleFullscreen();
                else current.actions.close();
                event.preventDefault();
                return;
            }
            if (current.menu) return;

            const { view: shown } = current;
            switch (key) {
                case ' ':
                case 'k':
                case 'K':
                    current.actions.playPause();
                    current.flash(shown.paused ? 'Play' : 'Pause');
                    event.preventDefault();
                    return;
                case 'ArrowLeft':
                case 'ArrowRight': {
                    const delta = (key === 'ArrowRight' ? 1 : -1) * (event.shiftKey ? SKIP_MS * 3 : SKIP_MS);
                    current.actions.skip(delta);
                    current.setMenu(null);
                    current.flash(`${delta > 0 ? '+' : '-'}${Math.abs(delta) / 1000} s`);
                    event.preventDefault();
                    return;
                }
                case 'ArrowUp':
                case 'ArrowDown': {
                    const next = shown.volume + (key === 'ArrowUp' ? VOLUME_STEP : -VOLUME_STEP);
                    current.actions.setVolume(next);
                    current.flash(`Volume ${Math.round(Math.min(1, Math.max(0, next)) * 100)}%`);
                    event.preventDefault();
                    return;
                }
                case 'm':
                case 'M':
                    current.actions.toggleMute();
                    current.flash(shown.muted ? 'Sound on' : 'Muted');
                    event.preventDefault();
                    return;
                case 'f':
                case 'F':
                    current.toggleFullscreen();
                    event.preventDefault();
                    return;
                case 'n':
                case 'N':
                    if (!current.hasNext) {
                        current.flash('No next episode');
                        return;
                    }
                    current.actions.next();
                    current.flash('Next episode');
                    return;
                case 'p':
                case 'P':
                    if (!current.hasPrev) {
                        current.flash('No previous episode');
                        return;
                    }
                    current.actions.prev();
                    current.flash('Previous episode');
                    return;
                case '<':
                case ',':
                case '>':
                case '.': {
                    const next = stepRate(shown.rate, key === '<' || key === ',' ? -1 : 1);
                    current.actions.setRate(next);
                    current.flash(rateLabel(next));
                    event.preventDefault();
                    return;
                }
                case 'c':
                case 'C': {
                    if (shown.captionId) {
                        current.lastCaption.current = shown.captionId;
                        current.setCaption(null);
                        current.flash('Subtitles off');
                    } else if (current.lastCaption.current) {
                        current.setCaption(current.lastCaption.current);
                        current.flash('Subtitles on');
                    } else if (current.subtitles[0]) {
                        current.setCaption(current.subtitles[0].url);
                        current.flash('Subtitles on');
                    } else {
                        current.flash('No subtitles');
                    }
                    return;
                }
                default:
                    return;
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, []);

    const steps = useMemo(() => qualitySteps(view.sources), [view.sources]);
    const title = target.episodeName ?? target.title ?? '';
    const failed = view.phase === 'error';
    const loading = view.phase === 'resolving' || view.phase === 'preparing';
    const playing = view.phase === 'playing' || view.phase === 'paused' || view.phase === 'ended';
    // Labels keep the reference row on a wide window; a phone's landscape row
    // would overflow with nine labelled controls, so it gets glyphs instead.
    const tight = layout.width < 720;

    const side = Math.max(insets.left, space[4]);
    const right = Math.max(insets.right, space[4]);
    const top = insets.top + space[2];
    // The centred card may use 80 % of the window; the title and padding take
    // the rest. A phone in landscape is only ~411 dp high, so subtracting 200
    // for the header left a three-row menu — this leaves five or more.
    const listMax = Math.max(200, Math.min(720, layout.height * 0.8) - 72);

    const aspectGlyph: IconName = view.resize === 'fit' ? 'fit' : view.resize === 'crop' ? 'crop' : 'stretch';
    const aspectLabel: Record<ResizeMode, string> = { fit: 'Fit', crop: 'Crop', stretch: 'Stretch' };
    // The pointer disappears with the controls (26.4); RN's type leaves out
    // `none`, although every browser accepts it.
    const cursorStyle = (locked || controls ? { cursor: 'auto' } : { cursor: 'none' }) as ViewStyle;

    return (
        <View
            ref={root}
            style={[styles.root, cursorStyle]}
            testID="page-player"
            onPointerMove={
                mouse && !locked
                    ? () => {
                          if (!controls) wake();
                      }
                    : undefined
            }
        >
            <PlayerSurface style={StyleSheet.absoluteFill} onAdapter={setAdapter} />
            <Pressable
                style={StyleSheet.absoluteFill}
                onPress={onPicturePress}
                accessibilityRole="button"
                accessibilityLabel={locked ? 'Locked' : controls ? 'Hide controls' : 'Show controls'}
                testID={locked ? 'player-locked' : 'player-picture'}
            />

            <Captions text={view.cue} bottom={controls && !locked ? insets.bottom + 132 : insets.bottom + 24} />

            {failed ? (
                <View style={styles.failure} testID="player-failure">
                    <Text style={styles.failureText}>{view.error ?? "Couldn't start playback"}</Text>
                    <Pill label="Back" variant="secondary" onPress={actions.close} testID="player-failure-back" />
                </View>
            ) : null}

            {loading && !failed ? (
                <ActivityIndicator size="large" color={palette.textPrimary} style={styles.spinner} />
            ) : null}

            {locked && unlockVisible && !failed ? (
                <View pointerEvents="box-none" style={styles.centre}>
                    <Pill label="Unlock" icon="unlock" variant="secondary" onPress={unlock} testID="player-unlock" />
                </View>
            ) : null}

            {feedback ? (
                <View pointerEvents="none" style={[styles.feedback, { top: top + 48 }]} testID="player-feedback">
                    <View style={styles.feedbackPill}>
                        <Text style={styles.feedbackText}>{feedback}</Text>
                    </View>
                </View>
            ) : null}

            {(controls || loading) && !failed && !locked ? (
                <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
                    <View style={[styles.topBar, { paddingTop: top, paddingLeft: side, paddingRight: right }]}>
                        <Pressable
                            onPress={actions.close}
                            accessibilityRole="button"
                            accessibilityLabel="Back"
                            hitSlop={7}
                            style={styles.back}
                            testID="player-back"
                        >
                            <Icon glyph="back" size={18} color={palette.textPrimary} strokeWidth={1.9} />
                        </Pressable>
                        <Text style={styles.title} numberOfLines={1} testID="player-title">
                            {title}
                        </Text>
                    </View>

                    {view.buffering ? (
                        <Text style={[styles.buffering, { top: top + 48, paddingHorizontal: side }]}>Buffering</Text>
                    ) : null}

                    {playing ? (
                        <View pointerEvents="box-none" style={styles.centre}>
                            <TransportButton
                                glyph="skipBack"
                                label="Back 10 seconds"
                                testID="player-skip-back"
                                onPress={() => {
                                    actions.skip(-SKIP_MS);
                                    wake();
                                }}
                            />
                            <Pressable
                                onPress={() => {
                                    actions.playPause();
                                    wake();
                                }}
                                accessibilityRole="button"
                                accessibilityLabel={view.paused ? 'Play' : 'Pause'}
                                style={styles.play}
                                testID="player-play"
                            >
                                <Icon
                                    glyph={view.paused ? 'play' : 'pause'}
                                    size={view.paused ? 22 : 20}
                                    color="#000000"
                                    strokeWidth={2.4}
                                />
                            </Pressable>
                            <TransportButton
                                glyph="skipForward"
                                label="Forward 10 seconds"
                                testID="player-skip-forward"
                                onPress={() => {
                                    actions.skip(SKIP_MS);
                                    wake();
                                }}
                            />
                        </View>
                    ) : null}

                    <View
                        style={[
                            styles.bottom,
                            { paddingLeft: side, paddingRight: right, paddingBottom: insets.bottom + space[4] },
                        ]}
                    >
                        <SeekBar
                            positionMs={view.positionMs}
                            durationMs={view.durationMs}
                            enabled={view.durationMs > 0 && playing}
                            onSeek={(ms) => {
                                actions.seekTo(ms);
                                wake();
                            }}
                            testID="player-seek"
                        />
                        <View style={styles.bottomRow}>
                            <Text style={styles.time} testID="player-time">
                                {formatTime(view.positionMs)} / {formatTime(view.durationMs)}
                            </Text>
                            <View style={styles.menus}>
                                {mouse ? (
                                    <VolumeControl
                                        volume={view.volume}
                                        muted={view.muted}
                                        onVolume={(volume) => {
                                            actions.setVolume(volume);
                                            wake();
                                        }}
                                        onToggleMute={() => {
                                            actions.toggleMute();
                                            wake();
                                        }}
                                    />
                                ) : null}
                                {hasPrev ? (
                                    <RoundButton
                                        glyph="previous"
                                        label="Previous episode"
                                        testID="player-previous"
                                        onPress={() => {
                                            actions.prev();
                                            wake();
                                        }}
                                    />
                                ) : null}
                                {hasNext ? (
                                    <RoundButton
                                        glyph="next"
                                        label="Next episode"
                                        testID="player-next"
                                        onPress={() => {
                                            actions.next();
                                            wake();
                                        }}
                                    />
                                ) : null}
                                <MenuButton
                                    label={rateLabel(view.rate)}
                                    testID="player-speed"
                                    onPress={() => {
                                        wake();
                                        setMenu('speed');
                                    }}
                                />
                                <MenuButton
                                    label="Subtitles"
                                    glyph="subtitles"
                                    compact={tight}
                                    onPress={() => {
                                        wake();
                                        setMenu('subtitles');
                                    }}
                                    testID="player-subtitles"
                                />
                                <MenuButton
                                    label="Audio"
                                    glyph="audio"
                                    compact={tight}
                                    onPress={() => {
                                        wake();
                                        setMenu('audio');
                                    }}
                                    testID="player-audio"
                                />
                                <MenuButton
                                    label="Quality"
                                    glyph="quality"
                                    compact={tight}
                                    onPress={() => {
                                        wake();
                                        setMenu('quality');
                                    }}
                                    testID="player-quality"
                                />
                                <RoundButton
                                    glyph={aspectGlyph}
                                    label={`Picture size: ${aspectLabel[view.resize]}`}
                                    testID="player-aspect"
                                    onPress={cycleAspect}
                                />
                                <RoundButton glyph="lock" label="Lock" testID="player-lock" onPress={lock} />
                                {Platform.OS === 'web' ? (
                                    <RoundButton
                                        glyph={fullscreen ? 'fullscreenExit' : 'fullscreen'}
                                        label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                                        testID="player-fullscreen"
                                        onPress={() => {
                                            toggleFullscreen();
                                            wake();
                                        }}
                                    />
                                ) : null}
                            </View>
                        </View>
                    </View>
                </View>
            ) : null}

            <PlayerMenus
                kind={menu}
                onClose={() => setMenu(null)}
                subtitles={view.subtitles}
                tracks={view.tracks}
                steps={steps}
                rank={view.rank}
                rate={view.rate}
                captionId={view.captionId}
                audioId={view.audioId}
                onCaption={chooseCaption}
                onAudio={actions.setAudio}
                onQuality={actions.setQuality}
                onSource={actions.prepare}
                onRate={(rate) => {
                    actions.setRate(rate);
                    wake();
                }}
                listMax={listMax}
            />
        </View>
    );
}

function TransportButton({
    glyph,
    label,
    onPress,
    testID,
}: {
    glyph: IconName;
    label: string;
    onPress(): void;
    testID?: string;
}) {
    return (
        <Pressable
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={label}
            hitSlop={8}
            style={styles.transport}
            testID={testID}
        >
            <Icon glyph={glyph} size={22} color={palette.textPrimary} strokeWidth={1.9} />
        </Pressable>
    );
}

function RoundButton({
    glyph,
    label,
    onPress,
    testID,
}: {
    glyph: IconName;
    label: string;
    onPress(): void;
    testID?: string;
}) {
    return (
        <Pressable
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={label}
            hitSlop={6}
            style={({ pressed }) => [styles.round, pressed && styles.pressed]}
            testID={testID}
        >
            <Icon glyph={glyph} size={16} color={palette.textPrimary} strokeWidth={1.9} />
        </Pressable>
    );
}

function MenuButton({
    label,
    glyph,
    compact = false,
    onPress,
    testID,
}: {
    label: string;
    glyph?: IconName;
    compact?: boolean;
    onPress(): void;
    testID?: string;
}) {
    return (
        <Pressable
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={label}
            style={({ pressed }) => [styles.menuButton, compact && styles.menuButtonCompact, pressed && styles.pressed]}
            testID={testID}
        >
            {glyph ? <Icon glyph={glyph} size={16} color={palette.textPrimary} strokeWidth={1.9} /> : null}
            {compact && glyph ? null : <Text style={styles.menuLabel}>{label}</Text>}
        </Pressable>
    );
}

/** RN 0.88 exposes `StyleSheet.absoluteFill` only, not `absoluteFillObject`. */
const FILL = { position: 'absolute' as const, top: 0, right: 0, bottom: 0, left: 0 };

const CIRCLE: ViewStyle = {
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
};

const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: '#000000' },
    topBar: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[3],
        height: 40 + 32,
    },
    back: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', ...CIRCLE },
    title: {
        flex: 1,
        color: palette.textPrimary,
        fontSize: font.body,
        fontWeight: weight.semibold,
        fontFamily: 'Inter_600SemiBold',
    },
    buffering: {
        position: 'absolute',
        alignSelf: 'center',
        color: palette.textSecondary,
        fontSize: font.caption,
    },
    centre: {
        ...FILL,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: space[5],
    },
    transport: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', ...CIRCLE },
    play: {
        width: 56,
        height: 56,
        borderRadius: 28,
        backgroundColor: palette.textPrimary,
        alignItems: 'center',
        justifyContent: 'center',
    },
    bottom: { marginTop: 'auto' },
    bottomRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: space[3],
        paddingTop: space[2],
    },
    time: {
        color: palette.textPrimary,
        fontSize: font.caption,
        fontWeight: weight.semibold,
        fontVariant: ['tabular-nums'],
    },
    menus: { flexDirection: 'row', alignItems: 'center', gap: space[1], flexShrink: 1 },
    menuButton: {
        height: 40,
        paddingHorizontal: space[3],
        borderRadius: radius.pill,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[1],
        ...CIRCLE,
    },
    menuButtonCompact: { paddingHorizontal: 0, width: 40, justifyContent: 'center' },
    round: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', ...CIRCLE },
    pressed: { backgroundColor: 'rgba(255, 255, 255, 0.16)' },
    menuLabel: { color: palette.textPrimary, fontSize: 13, fontWeight: weight.semibold },
    feedback: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
    feedbackPill: {
        paddingHorizontal: space[4],
        paddingVertical: space[2],
        borderRadius: radius.pill,
        backgroundColor: 'rgba(0, 0, 0, 0.7)',
    },
    feedbackText: { color: palette.textPrimary, fontSize: font.caption, fontWeight: weight.semibold },
    failure: {
        ...FILL,
        alignItems: 'center',
        justifyContent: 'center',
        gap: space[4],
        paddingHorizontal: space[6],
        backgroundColor: palette.bg,
    },
    failureText: {
        color: palette.textPrimary,
        fontSize: font.body,
        fontWeight: weight.semibold,
        textAlign: 'center',
    },
    spinner: { ...FILL, alignItems: 'center', justifyContent: 'center' },
});
