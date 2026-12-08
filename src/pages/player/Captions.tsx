import { StyleSheet, Text, View } from 'react-native';

import { weight } from '../../theme/tokens';

/**
 * Captions drawn by the app (17.7, F44, D51).
 *
 * White 18 text with a soft black edge and **no plate**. React Native `Text`
 * has no reliable stroke, and the earlier 4-copy offset trick made the bug it
 * was meant to hide: every copy wrapped at a slightly different width, so the
 * black lines below the white one showed up as duplicate text. One `Text` with
 * `textShadow*` cannot drift from itself.
 */

export interface CaptionsProps {
    text: string | null;
    /** Distance from the bottom of the window. */
    bottom: number;
}

export function Captions({ text, bottom }: CaptionsProps) {
    if (!text) return null;

    return (
        <View pointerEvents="none" style={[styles.wrap, { bottom }]} testID="player-captions">
            <Text style={styles.line}>{text}</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: 24 },
    line: {
        maxWidth: 720,
        fontSize: 18,
        lineHeight: 24,
        fontWeight: weight.semibold,
        textAlign: 'center',
        color: '#FFFFFF',
        textShadowColor: 'rgba(0, 0, 0, 0.95)',
        textShadowOffset: { width: 0, height: 1 },
        textShadowRadius: 4,
    },
});
