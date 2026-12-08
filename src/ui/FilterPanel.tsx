import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Pressable } from './Pressable';

import { palette, radius, space, weight } from '../theme/tokens';
import { GENRES, KINDS, RATINGS, SORTS, yearLabels, type Filters } from '../discover/filters';
import { Pill } from './Pill';

/**
 * The five filter groups (architecture.md 14.6), shared by the spring sheet on
 * touch and the anchored popover on a pointer-fine desktop window.
 *
 * A group shows six options at rest (two rows) and hides the rest behind
 * "See more.."; `Type` has three, so it never reserves a second row. A pill only
 * edits the draft: nothing reloads until Show results.
 */

const GAP = 8;
const ROW = 36;
const RESTING_OPTIONS = 6;

interface Group {
    key: keyof Filters;
    heading: string;
    options: readonly string[];
}

const GROUPS: readonly Group[] = [
    { key: 'kind', heading: 'TYPE', options: KINDS },
    { key: 'genre', heading: 'GENRE', options: ['Any', ...GENRES.map((genre) => genre.name)] },
    { key: 'year', heading: 'YEAR', options: yearLabels(new Date().getFullYear()) },
    { key: 'rating', heading: 'RATING', options: RATINGS },
    { key: 'sort', heading: 'SORT BY', options: SORTS },
];

export interface FilterPanelProps {
    value: Filters;
    onChange(next: Filters): void;
    onReset(): void;
    onApply(): void;
    /**
     * An upper bound for the scrolling group list. Omit it when the panel is
     * inside a container that already bounds its height (the sheet): the list
     * then shrinks to the room left and the footer keeps its 48 px.
     */
    maxGroupsHeight?: number;
    testID?: string;
}

export function FilterPanel({ value, onChange, onReset, onApply, maxGroupsHeight, testID }: FilterPanelProps) {
    const [expanded, setExpanded] = useState<Record<string, boolean>>({});
    const [width, setWidth] = useState(0);
    const cell = width > 0 ? (width - GAP * 2) / 3 : 0;

    return (
        <View style={styles.panel} testID={testID}>
            {/*
             * The group list is the only flexible part of the panel: it gives way
             * when the expanded groups are taller than the space the sheet has,
             * so the footer below it never moves and never runs under the tab bar
             * (14.6). The list scrolls inside whatever room is left.
             */}
            <ScrollView
                style={[styles.scroll, maxGroupsHeight !== undefined ? { maxHeight: maxGroupsHeight } : null]}
                contentContainerStyle={styles.groups}
                showsVerticalScrollIndicator={false}
            >
                {GROUPS.map((group) => {
                    const open = expanded[group.key] === true;
                    const visible = open ? group.options : group.options.slice(0, RESTING_OPTIONS);
                    const selected = value[group.key];
                    return (
                        <View key={group.key} style={styles.group} testID={`filter-group-${group.key}`}>
                            <Text style={styles.heading}>{group.heading}</Text>
                            <View style={styles.grid} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
                                {cell > 0
                                    ? visible.map((option, index) => {
                                          const active = index === selected;
                                          return (
                                              <Pressable
                                                  key={option}
                                                  accessibilityRole="button"
                                                  accessibilityLabel={`${group.heading}: ${option}`}
                                                  accessibilityState={{ selected: active }}
                                                  aria-selected={active}
                                                  onPress={() => onChange({ ...value, [group.key]: index })}
                                                  testID={`filter-${group.key}-${index}`}
                                                  style={({ pressed }) => [
                                                      styles.option,
                                                      {
                                                          width: cell,
                                                          backgroundColor: active
                                                              ? '#FFFFFF'
                                                              : pressed
                                                                ? palette.surfaceElevated
                                                                : palette.surface,
                                                      },
                                                  ]}
                                              >
                                                  <Text
                                                      style={[
                                                          styles.optionLabel,
                                                          {
                                                              color: active ? '#000000' : palette.textPrimary,
                                                              fontWeight: active ? weight.semibold : weight.regular,
                                                          },
                                                      ]}
                                                      numberOfLines={1}
                                                  >
                                                      {option}
                                                  </Text>
                                              </Pressable>
                                          );
                                      })
                                    : null}
                            </View>
                            {group.options.length > RESTING_OPTIONS ? (
                                <Pressable
                                    accessibilityRole="button"
                                    accessibilityLabel={open ? 'See less' : 'See more'}
                                    onPress={() =>
                                        setExpanded((current) => ({ ...current, [group.key]: !current[group.key] }))
                                    }
                                    testID={`filter-more-${group.key}`}
                                    style={styles.more}
                                >
                                    <Text style={styles.moreLabel}>{open ? 'See less..' : 'See more..'}</Text>
                                </Pressable>
                            ) : null}
                        </View>
                    );
                })}
            </ScrollView>

            <View style={styles.footer}>
                <Pill label="Reset" variant="secondary" onPress={onReset} style={styles.reset} testID="filter-reset" />
                <Pill
                    label="Show results"
                    onPress={onApply}
                    style={styles.apply}
                    accessibilityLabel="Show results"
                    testID="filter-apply"
                />
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    panel: {
        flexShrink: 1,
        paddingHorizontal: space[4],
        paddingTop: space[2],
        paddingBottom: space[4],
    },
    // `minHeight: 0` so a web flex parent lets the list shrink below its content.
    scroll: { flexShrink: 1, minHeight: 0 },
    groups: { gap: space[4] },
    group: { gap: space[2] },
    heading: {
        color: palette.textSecondary,
        fontSize: 11,
        fontWeight: weight.semibold,
        letterSpacing: 1,
        fontFamily: 'Inter_600SemiBold',
    },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
    option: {
        height: ROW,
        borderRadius: radius.pill,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: space[2],
    },
    optionLabel: { fontSize: 13, fontFamily: 'Inter_400Regular' },
    more: { height: 24, justifyContent: 'center', alignSelf: 'flex-start' },
    moreLabel: {
        color: palette.textSecondary,
        fontSize: 13,
        fontWeight: weight.semibold,
        fontFamily: 'Inter_600SemiBold',
    },
    footer: {
        flexShrink: 0,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[3],
        marginTop: space[3],
    },
    reset: { width: 108 },
    apply: { flex: 1 },
});
