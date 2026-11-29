import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { palette, radius, size, space, weight } from '../theme/tokens';
import { Icon, type IconName } from './icons';

export interface PillProps {
    label: string;
    onPress?: () => void;
    /** Primary is white on the canvas; secondary is a surface. */
    variant?: 'primary' | 'secondary';
    icon?: IconName;
    disabled?: boolean;
    /** Extra leading gap tweaks (the Watch Now triangle sits 1px right). */
    iconSize?: number;
    style?: StyleProp<ViewStyle>;
    accessibilityLabel?: string;
    testID?: string;
}

/**
 * Primary pill (6.4): 48 high, fully rounded, white with a black label; the
 * secondary variant is a surface with a white label. Both lighten one step while
 * pressed.
 */
export function Pill({
    label,
    onPress,
    variant = 'primary',
    icon,
    disabled = false,
    iconSize = 17,
    style,
    accessibilityLabel,
    testID,
}: PillProps) {
    const primary = variant === 'primary';
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel ?? label}
            accessibilityState={{ disabled }}
            disabled={disabled || !onPress}
            onPress={onPress}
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
                          : pressed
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
                        filled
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
