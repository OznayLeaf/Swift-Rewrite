import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';

import { Pressable } from '../ui/Pressable';

import { useBackdrop } from '../app/backdrop';
import { registerCloser, useNav, type DetailTarget, type PlayerTarget } from '../app/nav';
import { progressFor } from '../storage/progressStore';
import { toggleSaved } from '../storage/savedStore';
import { blurUri, backdropUri, wideBackdropUri } from '../data/tmdb/images';
import { detailMeta, detailPoster, detailRating, playerTargetFor, resumeStart } from '../detail/detailData';
import { useDetail } from '../detail/useDetail';
import { useLayout, type Layout } from '../theme/layout';
import { useMotion } from '../theme/useMotion';
import { NATIVE_DRIVER, palette, space, weight } from '../theme/tokens';
import { DetailHeader, DETAIL_HEADER_H } from '../ui/DetailHeader';
import { AboutContent, EpisodesContent, RatingCard } from '../ui/DetailSections';
import { Pill } from '../ui/Pill';
import { useToast } from '../ui/Toast';

/**
 * Detail (architecture.md 15, 25.3, F30-F37).
 *
 * An opaque page over the tabs. It paints the title and artwork the tapped card
 * already carried on the first frame, then fills in from TMDb; Back closes the
 * page in one frame, with the navigation already in place underneath it.
 *
 * Compact and medium are the reference layout. Expanded and large put the
 * artwork in a 560 header and move the title, overview and tabs into a right
 * column beside a 320 sticky poster column, inside a 1120 max width (25.3).
 */
export function DetailPage({ target }: { target: DetailTarget }) {
    const layout = useLayout();
    const motion = useMotion();
    const closeDetail = useNav((state) => state.closeDetail);
    const openPlayer = useNav((state) => state.openPlayer);
    const setBackdropUri = useBackdrop((state) => state.setUri);
    const showToast = useToast((state) => state.show);

    const data = useDetail(target.kind, target.id);
    const isShow = target.kind === 'tv';
    const twoColumn = layout.bp === 'expanded' || layout.bp === 'large';
    const preview = target.preview;

    // A show opens on Episodes and a film on About; `?tab=` in a deep link wins
    // (15.2, 7.6).
    const [tab, setTab] = useState<'about' | 'episodes'>(target.startTab ?? (isShow ? 'episodes' : 'about'));

    const saved = data.saved;

    // F35: one lift-and-fade as the page opens, and the same animation run
    // backwards when it closes. Back, Esc and a tab click all run `close`,
    // which fades the page down before unmounting it (7.1, 25.5): the page
    // used to cut out in one frame, unlike every other motion in the app.
    const [enter] = useState(() => new Animated.Value(0));

    useEffect(() => {
        if (motion.slow === 0) {
            enter.setValue(1);
            return;
        }
        const animation = Animated.timing(enter, {
            toValue: 1,
            duration: motion.slow,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: NATIVE_DRIVER,
        });
        animation.start();
        return () => animation.stop();
    }, [enter, motion.slow]);

    // Closes this page and nothing else (D47): a second press while the fade
    // runs just asks again, and `closeDetail` ignores a page that is already
    // gone.
    const close = useCallback(() => {
        if (motion.slow === 0) {
            closeDetail();
            return;
        }
        Animated.timing(enter, {
            toValue: 0,
            duration: motion.slow,
            easing: Easing.in(Easing.cubic),
            useNativeDriver: NATIVE_DRIVER,
        }).start(() => closeDetail());
    }, [closeDetail, enter, motion.slow]);

    // 7.1/25.5: Back and Esc play the closing fade instead of cutting the
    // page out in one frame.
    useEffect(() => registerCloser(close), [close]);

    const detail = data.detail;
    const backdropBlur = detail ? blurUri(detail.title.backdropPath) : (preview?.blurUri ?? null);

    // 6.5: while Detail is open the window's backdrop is this title's artwork.
    useEffect(() => {
        if (backdropBlur) setBackdropUri(backdropBlur);
    }, [backdropBlur, setBackdropUri]);

    const headerBackdrop =
        (detail
            ? twoColumn
                ? wideBackdropUri(detail.title.backdropPath)
                : backdropUri(detail.title.backdropPath)
            : null) ??
        preview?.backdropUri ??
        null;
    const title = detail?.title.name ?? preview?.title ?? '';
    const meta = detail ? detailMeta(detail) : (preview?.meta ?? '');
    const certification = detail?.certification ?? null;
    const overview = detail?.title.overview ?? '';
    const poster = detailPoster(detail) ?? preview?.posterUri ?? null;

    const playLabel = data.loading ? 'Loading\u2026' : 'Play';
    const playDisabled = detail === null || (isShow && (data.episodesLoading || data.season === null));

    const play = (index?: number) => {
        if (!detail) return;
        if (detail.title.kind === 'movie') {
            const playerTarget: PlayerTarget = {
                kind: 'movie',
                id: detail.title.id,
                title: detail.title.name,
                posterPath: detail.title.posterPath,
            };
            openPlayer(playerTarget, resumeStart(progressFor('movie', detail.title.id)));
            return;
        }

        const season = data.season;
        if (season === null || data.episodes.length === 0) {
            showToast('This season has no episodes yet');
            return;
        }
        const playerTarget = playerTargetFor(detail, season, data.episodes, index ?? 0);
        if (!playerTarget) {
            showToast('This season has no episodes yet');
            return;
        }
        // Resume the episode that was left part-way through, and only when it is
        // this exact one: the progress store keeps one entry per show (17.9).
        const entry = progressFor('tv', detail.title.id);
        const startMs =
            entry && entry.season === season && entry.episode === playerTarget.episode ? resumeStart(entry) : 0;
        openPlayer(playerTarget, startMs);
    };

    const toggleSave = () => {
        if (!detail) return;
        const nowSaved = toggleSaved(detail.title, Date.now());
        showToast(nowSaved ? 'Saved to Watch Later' : 'Removed from Watch Later');
    };

    const playPill = (width: number | null) => (
        <Pill
            label={playLabel}
            icon="play"
            iconSize={13}
            disabled={playDisabled}
            onPress={() => play()}
            testID="detail-play"
            style={width === null ? styles.playFill : { width }}
        />
    );

    const savePill = (width: number | null) => (
        <Pill
            label={saved ? 'Saved' : 'Save'}
            variant="secondary"
            icon="bookmark"
            iconFilled={saved}
            disabled={detail === null}
            onPress={toggleSave}
            testID="detail-save-pill"
            style={width === null ? styles.saveFill : { width }}
        />
    );

    const tabs = (
        <View style={styles.tabRow} testID="detail-tabs">
            <TabButton label="About" active={tab === 'about'} onPress={() => setTab('about')} testID="tab-about" />
            {isShow ? (
                <TabButton
                    label="Episodes"
                    active={tab === 'episodes'}
                    onPress={() => setTab('episodes')}
                    testID="tab-episodes"
                />
            ) : null}
        </View>
    );

    const error = data.error ?? data.episodesError;

    const contents = (
        <>
            {error ? (
                <Text style={styles.error} testID="detail-error">
                    {error}
                </Text>
            ) : null}
            {tab === 'about' ? (
                detail ? (
                    <AboutContent detail={detail} showRating={!twoColumn} />
                ) : null
            ) : (
                <EpisodesContent
                    chips={data.chips}
                    season={data.season}
                    rows={data.rows}
                    columns={twoColumn ? 2 : 1}
                    onSeason={data.selectSeason}
                    onPlay={play}
                />
            )}
        </>
    );

    // Detail is a window-level page (7.2), so it is as wide as the window, not
    // the content area beside the sidebar.
    const bodyWidth = twoColumn ? Math.min(layout.width - layout.gutter * 2, 1600) : layout.width;

    return (
        <Animated.View
            style={[
                styles.page,
                {
                    opacity: enter,
                    transform: [
                        { translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) },
                        { scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.985, 1] }) },
                    ],
                },
            ]}
            testID="page-detail"
        >
            <DetailScroll twoColumn={twoColumn} layout={layout}>
                <View style={{ width: layout.width }} testID="detail-column-header">
                    <DetailHeader
                        layout={layout}
                        backdropUri={headerBackdrop}
                        title={title}
                        meta={meta}
                        certification={certification}
                        showTitleBlock={!twoColumn}
                        saved={saved}
                        onBack={close}
                        onSave={toggleSave}
                    />
                </View>

                <View
                    style={[
                        styles.body,
                        {
                            width: bodyWidth,
                            paddingHorizontal: twoColumn ? 0 : layout.gutter,
                            paddingBottom: space[6] + layout.safe.bottom,
                        },
                    ]}
                    testID="detail-body"
                >
                    {twoColumn ? (
                        <TwoColumns
                            layout={layout}
                            poster={poster}
                            playPill={playPill(320)}
                            savePill={savePill(320)}
                            rating={detail ? detailRating(detail) : ''}
                            title={title}
                            meta={meta}
                            certification={certification}
                            overview={overview}
                            tabs={tabs}
                            contents={contents}
                        />
                    ) : (
                        <View style={styles.stack}>
                            {overview ? (
                                <Text style={styles.overview} numberOfLines={6} testID="detail-overview">
                                    {overview}
                                </Text>
                            ) : null}
                            <View style={styles.pillRow}>
                                {playPill(null)}
                                {savePill(140)}
                            </View>
                            {tabs}
                            <View style={styles.separator} />
                            {contents}
                        </View>
                    )}
                </View>
            </DetailScroll>
        </Animated.View>
    );
}

function DetailScroll({ twoColumn, layout, children }: { twoColumn: boolean; layout: Layout; children: ReactNode }) {
    const [scrollY] = useState(() => new Animated.Value(0));
    return (
        <Animated.ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            scrollEventThrottle={16}
            onScroll={
                twoColumn
                    ? Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
                          useNativeDriver: NATIVE_DRIVER,
                      })
                    : undefined
            }
            testID="detail-scroll"
        >
            <StickyContext.Provider value={{ scrollY }}>{children}</StickyContext.Provider>
        </Animated.ScrollView>
    );
}

/**
 * The scroll position the sticky left column follows. One listener in the
 * scroll view and an interpolation on the column, so a scroll frame never
 * re-renders the page.
 */
const StickyContext = createContext<{ scrollY: Animated.Value } | null>(null);

function useSticky(): { scrollY: Animated.Value } {
    const context = useContext(StickyContext);
    if (!context) throw new Error('The desktop columns must render inside DetailScroll');
    return context;
}

function TwoColumns({
    layout,
    poster,
    playPill,
    savePill,
    rating,
    title,
    meta,
    certification,
    overview,
    tabs,
    contents,
}: {
    layout: Layout;
    poster: string | null;
    playPill: ReactNode;
    savePill: ReactNode;
    rating: string;
    title: string;
    meta: string;
    certification: string | null;
    overview: string;
    tabs: ReactNode;
    contents: ReactNode;
}) {
    const { scrollY } = useSticky();
    const [leftHeight, setLeftHeight] = useState(0);
    const [rowHeight, setRowHeight] = useState(0);

    const headerHeight = DETAIL_HEADER_H[layout.bp];
    // The row starts `space[4]` below the header, and the column pins at
    // `safe.top + space[4]`; both offsets cancel, so the scroll distance is the
    // header's own height minus the safe top.
    const start = Math.max(1, headerHeight - layout.safe.top);
    const travel = Math.max(0, rowHeight - leftHeight);
    // Sticky: the column holds still at `stickyTop` once the header has scrolled
    // away, and stops at the bottom of its own row.
    const translateY = scrollY.interpolate({
        inputRange: [0, start, start + Math.max(travel, 1)],
        outputRange: [0, 0, travel],
        extrapolate: 'clamp',
    });

    return (
        <View style={styles.columns} onLayout={(event) => setRowHeight(event.nativeEvent.layout.height)}>
            <View style={styles.leftColumn}>
                <Animated.View
                    style={{ gap: space[4], transform: [{ translateY }] }}
                    onLayout={(event) => setLeftHeight(event.nativeEvent.layout.height)}
                >
                    <View style={styles.posterFrame}>
                        {poster ? (
                            <Image
                                source={{ uri: poster }}
                                style={StyleSheet.absoluteFill}
                                contentFit="cover"
                                cachePolicy="memory-disk"
                                transition={0}
                                accessibilityIgnoresInvertColors
                            />
                        ) : null}
                    </View>
                    <View style={styles.leftPills}>
                        {playPill}
                        {savePill}
                    </View>
                    <RatingCard rating={rating} />
                </Animated.View>
            </View>

            <View style={styles.rightColumn}>
                <Text style={styles.wideTitle} numberOfLines={3} testID="detail-title">
                    {title}
                </Text>
                <View style={styles.metaRow}>
                    {meta ? (
                        <Text style={styles.meta} numberOfLines={1} testID="detail-meta">
                            {meta}
                        </Text>
                    ) : null}
                    {certification ? (
                        <View style={styles.chip} testID="detail-certification">
                            <Text style={styles.chipText}>{certification}</Text>
                        </View>
                    ) : null}
                </View>
                {overview ? (
                    <Text style={styles.wideOverview} testID="detail-overview">
                        {overview}
                    </Text>
                ) : null}
                {tabs}
                <View style={styles.separator} />
                {contents}
            </View>
        </View>
    );
}

function TabButton({
    label,
    active,
    onPress,
    testID,
}: {
    label: string;
    active: boolean;
    onPress(): void;
    testID: string;
}) {
    return (
        <Pressable
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected: active }}
            aria-selected={active}
            onPress={onPress}
            testID={testID}
            style={styles.tab}
        >
            <Text style={[styles.tabLabel, { color: active ? palette.textPrimary : palette.textSecondary }]}>
                {label}
            </Text>
            <View style={[styles.tabUnderline, { backgroundColor: active ? '#FFFFFF' : 'transparent' }]} />
        </Pressable>
    );
}

const styles = StyleSheet.create({
    page: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 3,
        backgroundColor: palette.bg,
    },
    scroll: { flex: 1 },
    scrollContent: { alignItems: 'center' },
    body: { paddingTop: space[4] },
    stack: { gap: space[4] },
    overview: {
        color: palette.textSecondary,
        fontSize: 14,
        lineHeight: 20,
        fontFamily: 'Inter_400Regular',
    },
    pillRow: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
    playFill: { flex: 1 },
    saveFill: { width: 140 },
    tabRow: { height: 34, flexDirection: 'row', alignItems: 'flex-start', gap: space[5] },
    tab: { height: 34 },
    tabLabel: {
        height: 30,
        lineHeight: 30,
        fontSize: 15,
        fontWeight: weight.semibold,
        fontFamily: 'Inter_600SemiBold',
    },
    tabUnderline: { height: 2, borderRadius: 1 },
    separator: { height: 1, backgroundColor: palette.separator },
    error: {
        color: palette.textSecondary,
        fontSize: 13,
        lineHeight: 18,
        fontFamily: 'Inter_400Regular',
    },
    columns: { flexDirection: 'row', alignItems: 'flex-start', gap: space[6] },
    leftColumn: { width: 320 },
    posterFrame: {
        width: 320,
        height: 480,
        borderRadius: 20,
        backgroundColor: palette.surface,
        overflow: 'hidden',
    },
    leftPills: { gap: space[3] },
    rightColumn: { flex: 1, gap: space[4] },
    wideTitle: {
        color: palette.textPrimary,
        fontSize: 36,
        lineHeight: 42,
        fontWeight: weight.bold,
        fontFamily: 'Inter_700Bold',
    },
    metaRow: { height: 22, flexDirection: 'row', alignItems: 'center', gap: space[2], marginTop: -space[2] },
    meta: {
        color: palette.textSecondary,
        fontSize: 13,
        lineHeight: 18,
        fontFamily: 'Inter_400Regular',
    },
    chip: {
        minWidth: 34,
        height: 20,
        borderRadius: 5,
        backgroundColor: '#2A2A33',
        paddingHorizontal: 6,
        alignItems: 'center',
        justifyContent: 'center',
    },
    chipText: {
        color: palette.textSecondary,
        fontSize: 10,
        fontWeight: weight.semibold,
        fontFamily: 'Inter_600SemiBold',
    },
    // 25.3: the overview stays under about 70 characters a line at 15 px.
    wideOverview: {
        maxWidth: 520,
        color: palette.textSecondary,
        fontSize: 15,
        lineHeight: 22,
        fontFamily: 'Inter_400Regular',
    },
});
