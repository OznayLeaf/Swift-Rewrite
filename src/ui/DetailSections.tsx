import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Pressable } from './Pressable';
import { Image } from 'expo-image';

import type { Detail } from '../data/models';
import type { EpisodeRowVM, SeasonChipVM } from '../detail/detailData';
import { detailRating, genresLabel, releasedLabel } from '../detail/detailData';
import { palette, radius, space, weight } from '../theme/tokens';
import { Icon } from './icons';

/**
 * The two Detail tabs (15.2, 25.3). All geometry is the reference's: 26-high
 * About rows with a 110-wide label, an 88-high rating card, 38-high season
 * chips and 78-high episode rows with a 104 x 62 still.
 */

const LABEL_WIDTH = 110;
const ROW_HEIGHT = 78;
const STILL_W = 104;
const STILL_H = 62;

export function AboutContent({ detail, showRating }: { detail: Detail; showRating: boolean }) {
    return (
        <View style={styles.about} testID="detail-about">
            <InfoRow label="Genres" value={genresLabel(detail)} testID="detail-genres" />
            <InfoRow label="Released" value={releasedLabel(detail)} testID="detail-released" />
            {showRating ? <RatingCard rating={detailRating(detail)} /> : null}
        </View>
    );
}

function InfoRow({ label, value, testID }: { label: string; value: string; testID: string }) {
    return (
        <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>{label}</Text>
            <Text style={styles.infoValue} numberOfLines={1} testID={testID}>
                {value}
            </Text>
        </View>
    );
}

/** 88 high, radius 16; the number sits on the star's centre line (15.2). */
export function RatingCard({ rating }: { rating: string }) {
    return (
        <View style={styles.ratingCard} testID="detail-rating">
            <View style={styles.ratingStar}>
                <Icon glyph="star" size={22} color={palette.star} strokeWidth={1.2} filled />
            </View>
            <Text style={styles.ratingValue} numberOfLines={1} testID="detail-rating-value">
                {rating || 'Not rated yet'}
            </Text>
            <Text style={styles.ratingCaption}>TMDb rating</Text>
        </View>
    );
}

export interface EpisodesContentProps {
    chips: readonly SeasonChipVM[];
    season: number | null;
    rows: readonly EpisodeRowVM[];
    /** 2 on an expanded window: the same 78-high rows, two per line (25.3). */
    columns?: 1 | 2;
    onSeason(number: number): void;
    onPlay(index: number): void;
}

export function EpisodesContent({ chips, season, rows, columns = 1, onSeason, onPlay }: EpisodesContentProps) {
    return (
        <View style={styles.episodes} testID="detail-episodes">
            {chips.length > 0 ? (
                <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={styles.chipStrip}
                    contentContainerStyle={styles.chipRow}
                    testID="season-chips"
                >
                    {chips.map((chip) => (
                        <SeasonChip
                            key={chip.number}
                            chip={chip}
                            selected={chip.number === season}
                            onPress={() => onSeason(chip.number)}
                        />
                    ))}
                </ScrollView>
            ) : null}

            <View style={columns === 2 ? styles.rowGrid : styles.rowList} testID="episode-rows">
                {rows.map((row, index) => (
                    <View key={row.number} style={columns === 2 ? styles.gridCell : undefined}>
                        <EpisodeRow row={row} onPress={() => onPlay(index)} />
                    </View>
                ))}
            </View>
        </View>
    );
}

function SeasonChip({ chip, selected, onPress }: { chip: SeasonChipVM; selected: boolean; onPress(): void }) {
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={chip.label}
            accessibilityState={{ selected }}
            aria-selected={selected}
            onPress={onPress}
            testID={`season-chip-${chip.number}`}
            style={({ pressed }) => [
                styles.chip,
                {
                    backgroundColor: selected ? '#FFFFFF' : pressed ? palette.surfaceElevated : '#17171ECC',
                    borderColor: selected ? '#FFFFFF00' : '#FFFFFF1A',
                },
            ]}
        >
            <Text style={[styles.chipLabel, { color: selected ? '#000000' : palette.textPrimary }]} numberOfLines={1}>
                {chip.label}
            </Text>
        </Pressable>
    );
}

function EpisodeRow({ row, onPress }: { row: EpisodeRowVM; onPress(): void }) {
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${row.label}, ${row.meta}`}
            onPress={onPress}
            testID={`episode-${row.number}`}
            style={({ pressed }) => [
                styles.row,
                {
                    backgroundColor: pressed ? palette.surfaceElevated : palette.surface,
                    borderColor: pressed ? '#FFFFFF29' : palette.separator,
                },
            ]}
        >
            <View style={styles.still}>
                {row.stillUri ? (
                    <Image
                        source={{ uri: row.stillUri }}
                        style={StyleSheet.absoluteFill}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                        transition={0}
                        accessibilityIgnoresInvertColors
                    />
                ) : null}
                {row.watched ? (
                    <View style={styles.eye} testID={`episode-watched-${row.number}`}>
                        <Icon glyph="eye" size={24} color={palette.star} strokeWidth={1.4} filled />
                    </View>
                ) : null}
            </View>
            <View style={styles.rowText}>
                <Text style={styles.rowTitle} numberOfLines={1}>
                    {row.label}
                </Text>
                <Text style={styles.rowMeta} numberOfLines={1}>
                    {row.meta}
                </Text>
            </View>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    about: { gap: space[3] },
    infoRow: { height: 26, flexDirection: 'row', alignItems: 'center', gap: space[3] },
    infoLabel: {
        width: LABEL_WIDTH,
        color: palette.textSecondary,
        fontSize: 13,
        lineHeight: 18,
        fontFamily: 'Inter_400Regular',
    },
    infoValue: {
        flex: 1,
        color: palette.textPrimary,
        fontSize: 13,
        lineHeight: 18,
        fontFamily: 'Inter_400Regular',
    },
    ratingCard: {
        height: 88,
        borderRadius: radius.card,
        backgroundColor: '#121216B8',
        borderWidth: 1,
        borderColor: '#FFFFFF14',
    },
    ratingStar: { position: 'absolute', left: space[4], top: 33 },
    // Both lines are pinned: the number sits on the star's centre band and the
    // caption directly under it (reference detail.slint).
    ratingValue: {
        position: 'absolute',
        left: space[4] + 22 + space[3],
        right: space[4],
        top: 18,
        height: 34,
        color: palette.textPrimary,
        fontSize: 24,
        lineHeight: 34,
        fontWeight: weight.bold,
        fontFamily: 'Inter_700Bold',
    },
    ratingCaption: {
        position: 'absolute',
        left: space[4] + 22 + space[3],
        right: space[4],
        top: 52,
        height: 16,
        color: palette.textSecondary,
        fontSize: 11,
        lineHeight: 16,
        fontFamily: 'Inter_400Regular',
    },
    episodes: { gap: space[3] },
    rowList: { gap: space[3] },
    rowGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3] },
    gridCell: { flexBasis: '48%', flexGrow: 1 },
    chipStrip: { height: 42, flexGrow: 0 },
    chipRow: { height: 42, alignItems: 'center', gap: space[2], paddingRight: space[2] },
    chip: {
        minWidth: 76,
        height: 38,
        borderRadius: radius.pill,
        borderWidth: 1,
        paddingHorizontal: space[3],
        alignItems: 'center',
        justifyContent: 'center',
    },
    chipLabel: { fontSize: 13, fontWeight: weight.semibold, fontFamily: 'Inter_600SemiBold' },
    row: {
        height: ROW_HEIGHT,
        borderRadius: 14,
        borderWidth: 1,
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: space[2],
        paddingRight: space[3],
        gap: space[3],
    },
    still: {
        width: STILL_W,
        height: STILL_H,
        borderRadius: 8,
        backgroundColor: palette.surfaceElevated,
        overflow: 'hidden',
    },
    eye: { position: 'absolute', top: 6, right: 6 },
    rowText: { flex: 1, gap: 3 },
    rowTitle: {
        color: palette.textPrimary,
        fontSize: 14,
        lineHeight: 18,
        fontWeight: weight.semibold,
        fontFamily: 'Inter_600SemiBold',
    },
    rowMeta: {
        color: palette.textSecondary,
        fontSize: 11,
        lineHeight: 14,
        fontFamily: 'Inter_400Regular',
    },
});
