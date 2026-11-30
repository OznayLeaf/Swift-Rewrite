import { memo, useEffect, useRef, useState, type ComponentRef } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { registerCloser, useNav } from '../app/nav';
import { font, palette, radius, size, space } from '../theme/tokens';
import { PageScroll, PageTitle } from '../ui/Page';
import { Pill } from '../ui/Pill';
import { Popover, type AnchorRect } from '../ui/Popover';
import { RoundButton } from '../ui/RoundButton';
import { Sheet } from '../ui/Sheet';
import type { PageProps } from './HomePage';

/**
 * Discover (F20-F25). Phase 1 ships the reference header — title, filter
 * control and search field — and the container that opens the filters: a spring
 * sheet on touch, an anchored popover on a pointer-fine device at expanded and
 * large widths (25.3). The five filter groups and the grid arrive in Phase 5.
 */
export const DiscoverPage = memo(function DiscoverPage({ layout, isFocused }: PageProps) {
    const query = useNav((state) => state.query);
    const setQuery = useNav((state) => state.setQuery);
    const focusAt = useNav((state) => state.searchFocusAt);

    const [anchor, setAnchor] = useState<AnchorRect | null>(null);
    const filterRef = useRef<ComponentRef<typeof View> | null>(null);
    const searchRef = useRef<ComponentRef<typeof TextInput>>(null);

    const popoverMode = layout.inputMode === 'mouse' && (layout.bp === 'expanded' || layout.bp === 'large');
    /** Which container was open, not whether it is open: see `filtersOpen`. */
    const [overlay, setOverlay] = useState<'sheet' | 'popover' | null>(null);
    const mode = popoverMode ? 'popover' : 'sheet';

    // Open only while the container that opened still matches the window and the
    // tab is the one showing. A resize across a breakpoint, a mouse being
    // plugged in or a tab switch closes it without a second render pass and
    // without leaving a hidden closer behind to swallow Back and Escape (both
    // measured before the fix).
    const filtersOpen = overlay === mode && isFocused;
    if (overlay !== null && (overlay !== mode || !isFocused)) setOverlay(null);

    useEffect(() => {
        if (!filtersOpen) return;
        return registerCloser(() => setOverlay(null));
    }, [filtersOpen]);

    // 25.5: `/` opens Discover and puts the caret in the field.
    useEffect(() => {
        if (focusAt === 0) return;
        searchRef.current?.focus();
    }, [focusAt]);

    const closeFilters = () => setOverlay(null);

    const openFilters = () => {
        if (!popoverMode) {
            setOverlay('sheet');
            return;
        }
        filterRef.current?.measureInWindow((x, y, width, height) => {
            setAnchor({ x, y, width, height });
            setOverlay('popover');
        });
    };

    const filters = (
        <View style={styles.filters}>
            <Text style={styles.note}>Type, genre, year, rating and sort arrive in Phase 5.</Text>
            <Pill label="Close" variant="secondary" onPress={closeFilters} />
        </View>
    );

    return (
        <>
            <PageScroll layout={layout} testID="page-discover">
                <PageTitle title="Discover" />
                <View style={styles.controls}>
                    <View ref={filterRef} collapsable={false}>
                        <RoundButton
                            glyph="filter"
                            accessibilityLabel="Filters"
                            testID="discover-filter"
                            onPress={openFilters}
                        />
                    </View>
                    <View style={[styles.field, !layout.isCompact && styles.fieldWide]}>
                        <TextInput
                            ref={searchRef}
                            testID="discover-search"
                            value={query}
                            onChangeText={setQuery}
                            placeholder="Search"
                            placeholderTextColor={palette.textSecondary}
                            style={styles.input}
                            autoCorrect={false}
                            accessibilityLabel="Search titles"
                            returnKeyType="search"
                        />
                    </View>
                </View>
                <Text style={styles.gridNote}>The grid arrives in Phase 5.</Text>
            </PageScroll>

            {popoverMode ? null : (
                <Sheet open={filtersOpen} onClose={closeFilters} title="Filters" testID="filter-sheet">
                    {filters}
                </Sheet>
            )}

            {popoverMode && anchor ? (
                <Popover open={filtersOpen} onClose={closeFilters} anchor={anchor} width={360} testID="filter-popover">
                    {filters}
                </Popover>
            ) : null}
        </>
    );
});

const styles = StyleSheet.create({
    controls: { flexDirection: 'row', alignItems: 'center', gap: space[2], height: size.control },
    field: {
        flex: 1,
        height: size.control,
        borderRadius: radius.pill,
        backgroundColor: palette.surface,
        justifyContent: 'center',
        paddingHorizontal: space[4],
    },
    // 16 px, not the reference's 15: iOS zooms into a focused field below 16 (25.6).
    // 25.3: on medium and up the field is capped at 640 and sits with the grid.
    fieldWide: { flexGrow: 0, flexBasis: 640, maxWidth: 640 },
    input: { color: palette.textPrimary, fontSize: 16 },
    filters: { paddingHorizontal: space[4], paddingTop: space[2], paddingBottom: space[4], gap: space[4] },
    note: { color: palette.textSecondary, fontSize: font.caption },
    gridNote: { color: palette.textSecondary, fontSize: font.caption, paddingTop: space[6] },
});
