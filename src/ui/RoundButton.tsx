import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { palette, size } from '../theme/tokens';
import { Icon, type IconName } from './icons';
import { useHover } from './useHover';

export interface RoundButtonProps {
    glyph: IconName;
    onPress?: () => void;
    /** 46 beside a page title; 40 inside the Detail header. */
    diameter?: number;
    iconSize?: number;
    /** The accent dot in the top-right corner (active filters). */
    dot?: boolean;
    accessibilityLabel: string;
    style?: StyleProp<ViewStyle>;
    testID?: string;
}

/** Round control (6.4): surface fill, one step lighter on press and on mouse hover, optional dot. */
export function RoundButton({
    glyph,
    onPress,
    diameter = size.control,
    iconSize = 20,
    dot = false,
    accessibilityLabel,
    style,
    testID,
}: RoundButtonProps) {
    const hover = useHover();

    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel}
            onPress={onPress}
            onHoverIn={hover.onHoverIn}
            onHoverOut={hover.onHoverOut}
            testID={testID}
            style={({ pressed }) => [
                styles.base,
                {
                    width: diameter,
                    height: diameter,
                    borderRadius: diameter / 2,
                    backgroundColor: pressed || hover.hovered ? palette.surfaceElevated : palette.surface,
                },
                style,
            ]}
        >
            <Icon glyph={glyph} size={iconSize} color={palette.textPrimary} strokeWidth={1.8} />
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
