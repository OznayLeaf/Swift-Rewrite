import { useMemo, useState } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';

import { Pressable } from '../../ui/Pressable';

import { palette } from '../../theme/tokens';
import { Icon } from '../../ui/icons';

/**
 * The desktop volume control (26.3): a mute button and a short slider, shown
 * only with a mouse. The phone has no volume control — it uses the device's own
 * buttons. The slider follows the pointer and sends every change live; a volume
 * change does not seek, so nothing stutters.
 */

export interface VolumeControlProps {
    volume: number;
    muted: boolean;
    onVolume(volume: number): void;
    onToggleMute(): void;
}

const TRACK = 72;

export function VolumeControl({ volume, muted, onVolume, onToggleMute }: VolumeControlProps) {
    const [width, setWidth] = useState(TRACK);
    const [drag, setDrag] = useState<number | null>(null);

    const responder = useMemo(() => {
        const at = (x: number): number => (width <= 0 ? 0 : Math.min(1, Math.max(0, x / width)));
        return PanResponder.create({
            onStartShouldSetPanResponder: () => true,
            onMoveShouldSetPanResponder: () => true,
            onPanResponderGrant: (event) => {
                const next = at(event.nativeEvent.locationX);
                setDrag(next);
                onVolume(next);
            },
            onPanResponderMove: (event) => {
                const next = at(event.nativeEvent.locationX);
                setDrag(next);
                onVolume(next);
            },
            onPanResponderRelease: () => setDrag(null),
            onPanResponderTerminate: () => setDrag(null),
        });
    }, [onVolume, width]);

    const shown = drag ?? volume;
    const fill = (muted ? 0 : shown) * 100;

    return (
        <View style={styles.root}>
            <Pressable
                onPress={onToggleMute}
                accessibilityRole="button"
                accessibilityLabel={muted ? 'Unmute' : 'Mute'}
                hitSlop={8}
                style={({ pressed }) => [styles.button, pressed && styles.pressed]}
                testID="player-mute"
            >
                <Icon glyph={muted || volume === 0 ? 'mute' : 'volume'} size={18} color={palette.textPrimary} />
            </Pressable>
            <View
                style={styles.track}
                onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
                testID="player-volume"
                {...responder.panHandlers}
            >
                <View style={[styles.fill, { width: `${fill}%` }]} />
                <View style={[styles.thumb, { left: Math.max(0, (fill / 100) * width - 5) }]} />
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    root: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    button: {
        width: 40,
        height: 40,
        borderRadius: 20,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(0, 0, 0, 0.55)',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.15)',
    },
    pressed: { backgroundColor: 'rgba(255, 255, 255, 0.16)' },
    track: { width: TRACK, height: 4, borderRadius: 2, backgroundColor: '#FFFFFF33', justifyContent: 'center' },
    fill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 2, backgroundColor: '#FFFFFF' },
    thumb: {
        position: 'absolute',
        top: -3,
        width: 10,
        height: 10,
        borderRadius: 5,
        backgroundColor: '#FFFFFF',
    },
});
