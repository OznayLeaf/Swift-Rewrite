import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { Pressable } from './Pressable';

import { palette, radius, size, space, weight } from '../theme/tokens';
import { Icon, type IconName } from './icons';
import { useHover } from './useHover';

export interface PillProps {
    label: string;
    onPress?: () => void;
    /** Primary is white on the canvas; secondary is a surface. */
    variant?: 'primary' | 'secondary';
    icon?: IconName;
    /** The Save pill draws its bookmark filled once the title is saved. */
    iconFilled?: boolean;
    disabled?: boolean;
    iconSize?: number;
    style?: StyleProp<ViewStyle>;
    accessibilityLabel?: string;
    testID?: string;
}

/**
 * Primary pill (6.4): 48 high, fully rounded, white with a black label; the
 * secondary variant is a surface with a white label. Pressed lightens one step;
 * mouse hover lightens the secondary variant the same way (25.5). White is
 * already the lightest surface, so the primary pill only reacts to a press.
 */
export function Pill({
    label,
    onPress,
    variant = 'primary',
    icon,
    iconFilled = true,
    disabled = false,
    iconSize = 17,
    style,
    accessibilityLabel,
    testID,
}: PillProps) {
    const primary = variant === 'primary';
    const hover = useHover();
    const highlighted = hover.hovered && !primary;

    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel ?? label}
            accessibilityState={{ disabled }}
            disabled={disabled || !onPress}
            onPress={onPress}
            onHoverIn={hover.onHoverIn}
            onHoverOut={hover.onHoverOut}
            testID={testID}
            style={({ pressed }) => [
                styles.base,
                {
                    backgroundColor: disabled
                        ? palette.surface
                        : primary
                          ? pressed
                              ? '#D9D9DE'
                              : '#FFFFFF'
                          : pressed || highlighted
                            ? palette.surfaceElevated
                            : palette.surface,
                },
                style,
            ]}
        >
            <View style={styles.row}>
                {icon ? (
                    <Icon
                        glyph={icon}
                        size={iconSize}
                        color={primary ? '#000000' : palette.textPrimary}
                        strokeWidth={1.8}
                        filled={iconFilled}
                    />
                ) : null}
                <Text
                    style={[
                        styles.label,
                        { color: primary ? '#000000' : palette.textPrimary, opacity: disabled ? 0.5 : 1 },
                    ]}
                >
                    {label}
                </Text>
            </View>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    base: {
        height: size.pillHeight,
        borderRadius: radius.pill,
        paddingHorizontal: space[5],
        alignItems: 'center',
        justifyContent: 'center',
    },
    row: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
    label: { fontSize: 15, fontWeight: weight.semibold, fontFamily: 'Inter_600SemiBold' },
});
