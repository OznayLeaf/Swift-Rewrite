import { memo, useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Animated, Easing, Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { registerCloser, useNav } from '../app/nav';
import { activeFilterCount, DEFAULT_FILTERS, splitQueryYear, type Filters } from '../discover/filters';
import { useDiscover } from '../discover/useDiscover';
import { font, palette, radius, size, space } from '../theme/tokens';
import { useMotion } from '../theme/useMotion';
import { FilterPanel } from '../ui/FilterPanel';
import { GridCard } from '../ui/GridCard';
import { Icon } from '../ui/icons';
import { PageScroll, PageTitle } from '../ui/Page';
import { Popover, type AnchorRect } from '../ui/Popover';
import { RoundButton } from '../ui/RoundButton';
import { Sheet } from '../ui/Sheet';
import type { PageProps } from './HomePage';

/** 14.4: the listener waits for a typing pause this long before searching. */
const DEBOUNCE_MS = 320;
/** 14.2: fetch the next page when the end is closer than this. */
const PREFETCH_DISTANCE = 1200;
/** …and also on a timer, because a page shorter than the screen never scrolls. */
const AUTO_LOAD_INTERVAL_MS = 1000;
/** The keyboard needs the field on screen before Android raises it (14.4). */
const FOCUS_DELAY_MS = 120;

/**
 * Discover (architecture.md 14, 25.3, F20-F25): the filter button and search
 * field, the endless grid, and the filter sheet (touch) or popover (pointer-fine
 * on expanded and large windows).
 *
 * The field owns the 320 ms debounce and Enter; the hook owns the request and
 * its generation; the grid loads its own next page while the page is focused.
 */
export const DiscoverPage = memo(function DiscoverPage({ layout, isFocused }: PageProps) {
    const query = useNav((state) => state.query);
    const setQuery = useNav((state) => state.setQuery);
    const focusAt = useNav((state) => state.searchFocusAt);
    const openDetail = useNav((state) => state.openDetail);

    const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
    const [draft, setDraft] = useState<Filters>(DEFAULT_FILTERS);
    /** What has actually been searched; the field may be a keystroke ahead. */
    const [submitted, setSubmitted] = useState(() => query.trimEnd());
    const [focused, setFocused] = useState(false);

    // The hook gets the raw text: its own split turns a trailing year into a
    // year filter and sends only the rest to TMDb (14.4).
    const data = useDiscover(submitted, filters);

    const [anchor, setAnchor] = useState<AnchorRect | null>(null);
    const filterRef = useRef<ComponentRef<typeof View> | null>(null);
    const searchRef = useRef<ComponentRef<typeof TextInput>>(null);
    const handledFocusAt = useRef(0);

    const popoverMode = layout.inputMode === 'mouse' && (layout.bp === 'expanded' || layout.bp === 'large');
    /** Which container was open, not whether it is open: see `filtersOpen`. */
    const [overlay, setOverlay] = useState<'sheet' | 'popover' | null>(null);
    const mode = popoverMode ? 'popover' : 'sheet';

    // Open only while the container that opened still matches the window and the
    // tab is the one showing. A resize across a breakpoint, a mouse being
    // plugged in or a tab switch closes it without a second render pass and
    // without leaving a hidden closer behind to swallow Back and Escape.
    const filtersOpen = overlay === mode && isFocused;
    if (overlay !== null && (overlay !== mode || !isFocused)) setOverlay(null);

    useEffect(() => {
        if (!filtersOpen) return;
        return registerCloser(() => setOverlay(null));
    }, [filtersOpen]);

    // 14.4: 320 ms after the last keystroke, and only the latest text is sent.
    useEffect(() => {
        const timer = setTimeout(() => setSubmitted(query.trimEnd()), DEBOUNCE_MS);
        return () => clearTimeout(timer);
    }, [query]);

    // 25.5/14.4: `/` and Home's search button focus the field after one beat.
    useEffect(() => {
        if (focusAt === 0 || focusAt === handledFocusAt.current) return;
        handledFocusAt.current = focusAt;
        const timer = setTimeout(() => searchRef.current?.focus(), FOCUS_DELAY_MS);
        return () => clearTimeout(timer);
    }, [focusAt]);

    const submit = () => {
        setSubmitted(query.trimEnd());
        Keyboard.dismiss();
        searchRef.current?.blur();
    };

    const closeFilters = () => setOverlay(null);

    const openFilters = () => {
        setDraft(filters);
        if (!popoverMode) {
            setOverlay('sheet');
            return;
        }
        filterRef.current?.measureInWindow((x, y, width, height) => {
            setAnchor({ x, y, width, height });
            setOverlay('popover');
        });
    };

    const applyFilters = () => {
        setFilters(draft);
        closeFilters();
    };

    // ---- the endless grid (14.2) ----
    const metrics = useRef({ offset: 0, viewport: 0, content: 0 });

    const { loading, error, hasMore, more } = data;
    const maybeMore = useCallback(() => {
        if (!isFocused || loading || error !== null || !hasMore) return;
        const { offset, viewport, content } = metrics.current;
        if (viewport === 0) return;
        if (content - viewport - offset < PREFETCH_DISTANCE) more();
    }, [isFocused, loading, error, hasMore, more]);

    useEffect(() => {
        if (!isFocused || !hasMore || loading || error !== null) return;
        const timer = setInterval(maybeMore, AUTO_LOAD_INTERVAL_MS);
        return () => clearInterval(timer);
    }, [isFocused, hasMore, loading, error, maybeMore]);

    const gap = layout.bp === 'expanded' || layout.bp === 'large' ? space[4] : space[3];
    const inner = layout.contentWidth - layout.gutter * 2;
    const cell = Math.floor((inner - gap * (layout.columns - 1)) / layout.columns);

    const openCard = (index: number) => {
        const title = data.titles[index];
        const item = data.items[index];
        if (!title) return;
        openDetail({
            kind: title.kind,
            id: title.id,
            ...(item
                ? {
                      preview: {
                          title: item.title,
                          meta: item.meta,
                          backdropUri: null,
                          blurUri: null,
                          posterUri: item.posterUri,
                      },
                  }
                : {}),
        });
    };

    const empty = !data.loading && data.items.length === 0 && data.error === null;

    return (
        <>
            <PageScroll
                layout={layout}
                testID="page-discover"
                onScroll={(event) => {
                    metrics.current.offset = event.nativeEvent.contentOffset.y;
                    maybeMore();
                }}
                onContentSizeChange={(_width, height) => {
                    metrics.current.content = height;
                    maybeMore();
                }}
                onLayout={(event) => {
                    metrics.current.viewport = event.nativeEvent.layout.height;
                    maybeMore();
                }}
            >
                <PageTitle title="Discover" />
                <View style={styles.controls}>
                    <View ref={filterRef} collapsable={false}>
                        <RoundButton
                            glyph="filter"
                            accessibilityLabel="Filters"
                            active={activeFilterCount(filters) > 0}
                            dot={activeFilterCount(filters) > 0}
                            testID="discover-filter"
                            onPress={openFilters}
                        />
                    </View>
                    <View
                        style={[styles.field, !layout.isCompact && styles.fieldWide, focused && styles.fieldFocused]}
                        testID="discover-field"
                    >
                        <Icon glyph="search" size={19} color={palette.textSecondary} strokeWidth={1.7} />
                        <TextInput
                            ref={searchRef}
                            testID="discover-search"
                            value={query}
                            onChangeText={setQuery}
                            onFocus={() => setFocused(true)}
                            onBlur={() => setFocused(false)}
                            onSubmitEditing={submit}
                            style={styles.input}
                            autoCorrect={false}
                            autoCapitalize="none"
                            accessibilityLabel="Search titles"
                            returnKeyType="search"
                        />
                        {/* Drawn only while empty and unfocused, so it never
                            flashes over freshly typed text (14.1). */}
                        {query === '' && !focused ? (
                            <Text pointerEvents="none" style={styles.placeholder} numberOfLines={1}>
                                Search movies and shows
                            </Text>
                        ) : null}
                    </View>
                </View>

                <View style={[styles.grid, { width: inner, gap }]} testID="discover-grid">
                    {data.items.map((item, index) => (
                        <GridCard
                            key={item.key}
                            item={item}
                            width={cell}
                            onPress={() => openCard(index)}
                            testID={`grid-card-${item.key.replace(':', '-')}`}
                        />
                    ))}
                </View>

                {data.loading ? <LoadingBar /> : null}

                {data.error !== null ? (
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Retry: ${data.error}`}
                        onPress={data.retry}
                        testID="discover-error"
                        style={({ pressed }) => [styles.error, pressed && { opacity: 0.7 }]}
                    >
                        <Text style={styles.errorText}>{data.error}</Text>
                    </Pressable>
                ) : null}

                {empty ? (
                    <View style={styles.empty} testID="discover-empty">
                        <Text style={styles.emptyText}>
                            {query.trim().length > 0
                                ? `No results for \u201C${splitQueryYear(query).text}\u201D.`
                                : 'Nothing matches these filters.'}
                        </Text>
                    </View>
                ) : null}
            </PageScroll>

            {popoverMode ? null : (
                <Sheet
                    open={filtersOpen}
                    onClose={closeFilters}
                    title="Filters"
                    testID="filter-sheet"
                    maxHeight={layout.height - layout.safe.top - 44}
                >
                    <FilterPanel
                        value={draft}
                        onChange={setDraft}
                        onReset={() => setDraft(DEFAULT_FILTERS)}
                        onApply={applyFilters}
                        // No height cap of its own: the sheet bounds the panel and
                        // the group list shrinks inside it, so expanding every
                        // category can never push Reset and Show results off the
                        // bottom of the window (14.6).
                        testID="filter-panel"
                    />
                </Sheet>
            )}

            {popoverMode && anchor ? (
                <Popover open={filtersOpen} onClose={closeFilters} anchor={anchor} width={360} testID="filter-popover">
                    <FilterPanel
                        value={draft}
                        onChange={setDraft}
                        onReset={() => setDraft(DEFAULT_FILTERS)}
                        onApply={applyFilters}
                        // The popover hangs under the button; this leaves the
                        // footer and a little air inside the window (14.6).
                        maxGroupsHeight={Math.max(240, layout.height - 190)}
                        testID="filter-panel"
                    />
                </Popover>
            ) : null}
        </>
    );
});

/** 14.2's loading state: a 56 high block with a 40 x 4 indeterminate bar. */
function LoadingBar() {
    const motion = useMotion();
    const [value] = useState(() => new Animated.Value(0.25));

    useEffect(() => {
        if (motion.slow === 0) {
            value.setValue(0.4);
            return;
        }
        const loop = Animated.loop(
            Animated.sequence([
                Animated.timing(value, {
                    toValue: 0.55,
                    duration: 700,
                    easing: Easing.inOut(Easing.ease),
                    useNativeDriver: false,
                }),
                Animated.timing(value, {
                    toValue: 0.15,
                    duration: 700,
                    easing: Easing.inOut(Easing.ease),
                    useNativeDriver: false,
                }),
            ]),
        );
        loop.start();
        return () => loop.stop();
    }, [motion.slow, value]);

    return (
        <View style={styles.loading} testID="discover-loading">
            <Animated.View style={[styles.loadingBar, { opacity: value }]} />
        </View>
    );
}

const styles = StyleSheet.create({
    controls: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[2],
        height: size.control,
        marginBottom: space[4],
    },
    field: {
        flex: 1,
        height: size.control,
        // 14.1: a 46 high pill, so the radius is half the height.
        borderRadius: size.control / 2,
        backgroundColor: palette.surface,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: space[4],
        gap: space[2],
        borderWidth: 0,
    },
    fieldFocused: { borderWidth: 1, borderColor: palette.accent },
    // 16 px, not the reference's 15: iOS zooms into a focused field below 16 (25.6).
    // 25.3: on medium and up the field is capped at 640 and sits with the grid.
    fieldWide: { flexGrow: 0, flexBasis: 640, maxWidth: 640 },
    input: {
        flex: 1,
        color: palette.textPrimary,
        fontSize: 16,
        height: '100%',
        paddingVertical: 0,
        fontFamily: 'Inter_400Regular',
    },
    placeholder: {
        position: 'absolute',
        left: space[4] + 19 + space[2],
        right: space[3],
        color: palette.textSecondary,
        fontSize: 15,
        fontFamily: 'Inter_400Regular',
    },
    grid: { flexDirection: 'row', flexWrap: 'wrap' },
    loading: { height: 56, justifyContent: 'flex-start' },
    loadingBar: {
        width: 40,
        height: 4,
        borderRadius: 2,
        backgroundColor: palette.textSecondary,
        marginTop: space[5],
        alignSelf: 'center',
    },
    error: {
        height: 90,
        borderRadius: radius.card,
        backgroundColor: palette.surface,
        justifyContent: 'center',
        paddingHorizontal: space[4],
    },
    errorText: {
        color: palette.textSecondary,
        fontSize: font.caption,
        lineHeight: 18,
        fontFamily: 'Inter_400Regular',
    },
    empty: { height: 160, alignItems: 'center', justifyContent: 'center' },
    emptyText: {
        color: palette.textSecondary,
        fontSize: font.caption,
        textAlign: 'center',
        fontFamily: 'Inter_400Regular',
    },
});
