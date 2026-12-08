import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Pressable } from './Pressable';

import { palette, radius, space, weight } from '../theme/tokens';
import { useHover } from './useHover';
import { Icon } from './icons';
import type { Option } from '../settings/settingsData';

export const PICKER_ROW_HEIGHT = 50;

/** A 50-high option row: label 16, the selected one in accent/600 with a check. */
function PickerRow({
    option,
    selected,
    onPress,
    index,
    testID,
}: {
    option: Option;
    selected: boolean;
    onPress(): void;
    index: number;
    testID?: string;
}) {
    const hover = useHover();
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={option.label}
            accessibilityState={{ selected }}
            aria-selected={selected}
            onPress={onPress}
            onHoverIn={hover.onHoverIn}
            onHoverOut={hover.onHoverOut}
            testID={testID ?? `picker-option-${index}`}
            style={({ pressed }) => [
                styles.row,
                selected && { backgroundColor: palette.surface },
                (pressed || hover.hovered) && !selected && { backgroundColor: '#FFFFFF12' },
            ]}
        >
            <Text style={[styles.rowLabel, selected && styles.rowLabelSelected]} numberOfLines={1}>
                {option.label}
            </Text>
            {selected ? <Icon glyph="check" size={18} color={palette.accent} strokeWidth={2.2} /> : null}
        </Pressable>
    );
}

export interface PickerMenuProps {
    options: readonly Option[];
    selected: number;
    hint: string;
    onPick(index: number): void;
    /** Caps the list so the last rows never run under the bottom edge. */
    maxHeight: number;
    testID?: string;
}

/**
 * The option list a picker window shows (18, F56): the hint, then 50-high rows
 * inside a clipped scrolling frame. The whole menu shares the window's 16 px
 * gutter, so the hint, the rows and the window's title line up on one edge.
 * `maxHeight` is the measured room left under the header.
 */
export function PickerMenu({ options, selected, hint, onPick, maxHeight, testID }: PickerMenuProps) {
    return (
        <View style={styles.root} testID={testID}>
            <Text style={styles.hint}>{hint}</Text>
            <ScrollView
                style={[styles.list, { maxHeight }]}
                contentContainerStyle={styles.listContent}
                showsVerticalScrollIndicator={false}
            >
                {options.map((option, index) => (
                    <PickerRow
                        key={`${option.value}:${index}`}
                        option={option}
                        index={index}
                        selected={index === selected}
                        onPress={() => onPick(index)}
                    />
                ))}
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    // 4 + the row's own 12, so every label sits on the title's 16 px edge
    // while the selected row still reads as an inset pill.
    root: { paddingHorizontal: space[1] },
    hint: {
        color: palette.textSecondary,
        fontSize: 12,
        lineHeight: 16,
        marginBottom: space[2],
        paddingHorizontal: space[3],
    },
    list: { flexGrow: 0 },
    listContent: { paddingBottom: space[4] },
    row: {
        height: PICKER_ROW_HEIGHT,
        borderRadius: radius.card - 4,
        paddingHorizontal: space[3],
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[3],
    },
    rowLabel: { flex: 1, color: palette.textPrimary, fontSize: 16 },
    rowLabelSelected: {
        color: palette.accent,
        fontWeight: weight.semibold,
        fontFamily: 'Inter_600SemiBold',
    },
});
