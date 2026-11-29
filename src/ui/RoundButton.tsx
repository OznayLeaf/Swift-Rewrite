import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { palette, size } from '../theme/tokens';
import { Icon, type IconName } from './icons';

export interface RoundButtonProps {
    glyph: IconName;
    onPress?: () => void;
    /** 46 beside a page title; 40 inside the Detail header. */
    diameter?: number;
    iconSize?: number;
    /** The accent dot in the top-right corner (active filters). */
    dot?: boolean;
    /** Reverses the palette when a filter set is active. */
    active?: boolean;
    accessibilityLabel: string;
    style?: StyleProp<ViewStyle>;
    testID?: string;
}

/** Round control (6.4): surface fill, elevation on press, white glyph, optional dot. */
export function RoundButton({
    glyph,
    onPress,
    diameter = size.control,
    iconSize = 20,
    dot = false,
    active = false,
    accessibilityLabel,
    style,
    testID,
}: RoundButtonProps) {
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel}
            onPress={onPress}
            testID={testID}
            style={({ pressed }) => [
                styles.base,
                {
                    width: diameter,
                    height: diameter,
                    borderRadius: diameter / 2,
                    backgroundColor: active ? '#FFFFFF' : pressed ? palette.surfaceElevated : palette.surface,
                },
                style,
            ]}
        >
            <Icon glyph={glyph} size={iconSize} color={active ? '#000000' : palette.textPrimary} strokeWidth={1.8} />
            {dot ? <View style={styles.dot} /> : null}
        </Pressable>
    );
}

const styles = StyleSheet.create({
    base: { alignItems: 'center', justifyContent: 'center' },
    dot: {
        position: 'absolute',
        right: 5,
        top: 6,
        width: 8,
        height: 8,
        borderRadius: 4,
        backgroundColor: palette.accent,
    },
});
