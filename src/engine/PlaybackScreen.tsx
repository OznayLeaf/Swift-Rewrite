import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Video, { type OnVideoErrorData } from 'react-native-video';

import {
    buildPlaybackTargets,
    logPlayback,
    logPlaybackJson,
    PLAYBACK_HOLD_MS,
    PLAYBACK_TIMEOUT_MS,
    type PlaybackOutcome,
    type PlaybackTarget,
} from './playback';
import { installPolyfills } from './polyfills';

/**
 * Throwaway Phase 0 playback spike (D17): plays one source per working adapter
 * with its own headers, and reports whether a first frame rendered.
 */

const BG = '#0A0A0C';
const TEXT = '#FFFFFF';
const MUTED = '#9C9CA6';

export default function PlaybackScreen() {
    const insets = useSafeAreaInsets();
    const [targets, setTargets] = useState<PlaybackTarget[]>([]);
    const [index, setIndex] = useState(0);
    const [status, setStatus] = useState('starting');
    const [outcomes, setOutcomes] = useState<PlaybackOutcome[]>([]);
    const startedAt = useRef(0);
    const advanced = useRef(false);
    const rendered = useRef(false);

    const target = targets[index] ?? null;

    useEffect(() => {
        let cancelled = false;
        installPolyfills();
        buildPlaybackTargets(setStatus)
            .then((resolved) => {
                if (cancelled) return;
                // A reload of this module (Fast Refresh) re-runs the effect with a
                // fresh list; restart the sequence instead of indexing past it.
                setIndex(0);
                setOutcomes([]);
                setTargets(resolved);
                logPlayback(`targets ${resolved.map((entry) => `${entry.adapter}:${entry.quality}:${entry.type}`).join(' ')}`);
                if (resolved.length === 0) setStatus('no playable sources');
            })
            .catch((error: unknown) => setStatus(`resolve failed: ${String((error as Error)?.message ?? error)}`));
        return () => {
            cancelled = true;
        };
    }, []);

    const finish = useCallback(
        (outcome: Omit<PlaybackOutcome, 'ms'>) => {
            if (advanced.current) return;
            advanced.current = true;
            const withMs = { ...outcome, ms: Date.now() - startedAt.current };
            logPlayback(
                `done ${withMs.adapter} loaded=${withMs.loaded} firstFrame=${withMs.firstFrame} ${withMs.ms}ms${
                    withMs.error ? ` error=${withMs.error}` : ''
                }`,
            );
            setOutcomes((previous) => {
                const next = [...previous, withMs];
                if (next.length === targets.length) {
                    logPlayback('all adapters attempted');
                    logPlaybackJson(JSON.stringify({ ranAt: new Date().toISOString(), outcomes: next }));
                }
                return next;
            });
            setIndex((previous) => previous + 1);
        },
        [targets.length],
    );

    useEffect(() => {
        if (!target) return;
        advanced.current = false;
        rendered.current = false;
        startedAt.current = Date.now();
        logPlayback(`start ${target.adapter} ${target.quality} ${target.type} ${target.host} headers=${Object.keys(target.headers).join('+') || 'none'}`);
        const timer = setTimeout(() => {
            finish({
                adapter: target.adapter,
                host: target.host,
                quality: target.quality,
                type: target.type,
                headers: Object.keys(target.headers),
                loaded: false,
                firstFrame: false,
                error: `no load within ${PLAYBACK_TIMEOUT_MS} ms`,
                durationMs: null,
            });
        }, PLAYBACK_TIMEOUT_MS);
        return () => clearTimeout(timer);
    }, [target, finish]);

    const current = target ? `playing ${index + 1}/${targets.length} · ${target.adapter} · ${target.quality} ${target.type}` : status;

    return (
        <View style={[styles.root, { paddingTop: insets.top + 16 }]}>
            {target && (
                <Video
                    key={target.adapter}
                    source={{ uri: target.uri, headers: target.headers, type: target.type }}
                    style={styles.video}
                    resizeMode="contain"
                    muted
                    repeat={false}
                    onLoad={(data) => {
                        logPlayback(`onLoad ${target.adapter} duration=${data.duration}`);
                        setTimeout(() => {
                            finish({
                                adapter: target.adapter,
                                host: target.host,
                                quality: target.quality,
                                type: target.type,
                                headers: Object.keys(target.headers),
                                loaded: true,
                                firstFrame: rendered.current,
                                error: rendered.current ? null : 'loaded but no progress event',
                                durationMs: data.duration,
                            });
                        }, PLAYBACK_HOLD_MS);
                    }}
                    onProgress={(data) => {
                        if (rendered.current || data.currentTime <= 0) return;
                        rendered.current = true;
                        logPlayback(`firstFrame ${target.adapter} currentTime=${data.currentTime.toFixed(2)}`);
                    }}
                    onError={(error: OnVideoErrorData) => {
                        const message = `${error.error?.errorString ?? 'error'} ${
                            error.error?.errorException ?? ''
                        }`.trim();
                        logPlayback(`onError ${target.adapter} ${message}`);
                        finish({
                            adapter: target.adapter,
                            host: target.host,
                            quality: target.quality,
                            type: target.type,
                            headers: Object.keys(target.headers),
                            loaded: false,
                            firstFrame: false,
                            error: message.slice(0, 160),
                            durationMs: null,
                        });
                    }}
                />
            )}

            <View style={styles.overlay} pointerEvents="none">
                <Text style={styles.headline}>Swift · playback spike</Text>
                <Text style={styles.line}>{current}</Text>
                {target && <Text style={styles.mono}>{target.host}</Text>}
                {!target && targets.length === 0 && <ActivityIndicator color={MUTED} />}
                {outcomes.map((outcome) => (
                    <Text key={outcome.adapter} style={styles.mono}>
                        {`${outcome.adapter}: loaded=${outcome.loaded ? 'yes' : 'no'} firstFrame=${
                            outcome.firstFrame ? 'yes' : 'no'
                        } ${outcome.ms}ms${outcome.error ? ` · ${outcome.error}` : ''}`}
                    </Text>
                ))}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: BG },
    video: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#000' },
    overlay: { gap: 4 },
    headline: { color: TEXT, fontSize: 18, fontWeight: '700', paddingHorizontal: 16 },
    line: { color: MUTED, fontSize: 13, paddingHorizontal: 16 },
    mono: { color: MUTED, fontSize: 11, fontFamily: 'monospace', paddingHorizontal: 16 },
});
