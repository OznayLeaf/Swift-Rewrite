import { memo, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Pressable } from '../ui/Pressable';

import { useBackdrop } from '../app/backdrop';
import { useNav, type PlayerTarget } from '../app/nav';
import { font, palette, radius, space, weight } from '../theme/tokens';
import type { Layout } from '../theme/layout';
import { useHomeData, type HomeShelf } from '../home/useHomeData';
import { HEADING } from '../home/feeds';
import { InstallDialog } from '../install/InstallDialog';
import { useInstall } from '../install/useInstall';
import { useOffline } from '../install/offline';
import { HeroPager } from '../ui/HeroPager';
import { InstallButton } from '../ui/InstallButton';
import { PageScroll, PageTitle } from '../ui/Page';
import { RoundButton } from '../ui/RoundButton';
import { Reveal } from '../ui/Reveal';
import { Shelf } from '../ui/Shelf';

export interface PageProps {
    layout: Layout;
    /** False while another tab is showing; the hero ticker reads this. */
    isFocused: boolean;
}

/**
 * Home (architecture.md 13, 25.3, F10-F16).
 *
 * The header and the page frame are Phase 1's; this adds the hero pager, the
 * four shelves in their fixed order, the inline loading and error states, and
 * the backdrop hand-off. Each shelf draws its own data the moment it lands, so
 * nothing waits for the slowest request, and a card tap is routed by the shelf's
 * heading rather than by its index.
 *
 * Memoised: a tab switch re-renders Shell, and the two pages that are not being
 * shown should not re-render with it.
 */
export const HomePage = memo(function HomePage({ layout, isFocused }: PageProps) {
    const data = useHomeData();
    const setTab = useNav((state) => state.setTab);
    const requestSearchFocus = useNav((state) => state.requestSearchFocus);
    const openDetail = useNav((state) => state.openDetail);
    const openPlayer = useNav((state) => state.openPlayer);
    const setBackdropUri = useBackdrop((state) => state.setUri);
    const install = useInstall();
    const offline = useOffline();

    const [heroIndex, setHeroIndex] = useState(0);
    const heroCount = data.hero.length;
    const index = heroCount > 0 ? heroIndex % heroCount : 0;

    // A fresh set of slides starts at the first one, exactly as the reference
    // does when the banner's data changes (13.3).
    useEffect(() => {
        setHeroIndex(0);
    }, [data.hero]);

    // 13.3: the window's backdrop is the visible slide's blurred artwork; if that
    // slide has none yet, publishing nothing keeps the previous one in place.
    // `isFocused` is a dependency so closing Detail hands the backdrop back to
    // the visible slide (6.5); while an overlay covers Home nothing is published.
    useEffect(() => {
        if (!isFocused) return;
        const slide = data.hero[index];
        if (slide?.blurUri) setBackdropUri(slide.blurUri);
    }, [data.hero, index, isFocused, setBackdropUri]);

    const openSlide = (slideIndex: number) => {
        const slide = data.hero[slideIndex];
        if (!slide) return;
        openDetail({
            kind: slide.kind === 0 ? 'movie' : 'tv',
            id: slide.id,
            // 15.3 item 1: the page paints what the card already knows while
            // TMDb's detail request is in flight.
            preview: {
                title: slide.title,
                meta: slide.meta,
                backdropUri: slide.backdropUri,
                blurUri: slide.blurUri,
                posterUri: null,
            },
        });
    };

    // A show has no single file to play: Watch opens its Detail, where the
    // season and episode picker lives (F36). A film goes straight to the player.
    const watchSlide = (slideIndex: number) => {
        const slide = data.hero[slideIndex];
        if (!slide) return;
        if (slide.kind === 0) openPlayer({ kind: 'movie', id: slide.id, title: slide.title });
        else openDetail({ kind: 'tv', id: slide.id });
    };

    const openShelf = (shelf: HomeShelf, cardIndex: number) => {
        if (shelf.heading === HEADING.continue) {
            const entry = data.continueEntries[cardIndex];
            if (!entry) return;
            // 17.1: the player's top bar and the Media Session metadata need
            // the title and artwork the resume row already carries; without them
            // Continue Watching opened a nameless player.
            const target: PlayerTarget = {
                kind: entry.kind,
                id: entry.id,
                title: entry.name,
                posterPath: entry.posterPath,
            };
            if (entry.season !== undefined && entry.episode !== undefined) {
                target.season = entry.season;
                target.episode = entry.episode;
            }
            if (entry.episodeName !== undefined) target.episodeName = entry.episodeName;
            openPlayer(target, entry.positionMs);
            return;
        }
        const title = shelf.titles[cardIndex];
        const item = shelf.items[cardIndex];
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

    const empty = heroCount === 0 && data.shelves.length === 0;

    return (
        <PageScroll layout={layout} testID="page-home">
            <Reveal>
                <View style={styles.stack}>
                    <PageTitle
                        title="Swift"
                        center={!layout.isCompact}
                        right={
                            <View style={styles.cluster}>
                                <InstallButton install={install} />
                                <RoundButton
                                    glyph="search"
                                    accessibilityLabel="Search"
                                    testID="home-search"
                                    onPress={() => {
                                        setTab('discover');
                                        requestSearchFocus();
                                    }}
                                />
                            </View>
                        }
                    />

                    {offline ? (
                        <View style={styles.offline} testID="home-offline">
                            <Text style={styles.offlineText}>{"You're offline"}</Text>
                        </View>
                    ) : null}

                    {heroCount > 0 ? (
                        <HeroPager
                            slides={data.hero}
                            index={index}
                            layout={layout}
                            isFocused={isFocused}
                            onIndexChange={setHeroIndex}
                            onOpen={openSlide}
                            onWatch={watchSlide}
                        />
                    ) : null}

                    {data.shelves.map((shelf) => (
                        <Shelf
                            key={shelf.heading}
                            heading={shelf.heading}
                            items={shelf.items}
                            layout={layout}
                            onOpen={(cardIndex) => openShelf(shelf, cardIndex)}
                            testID={`shelf-${shelf.heading.toLowerCase().replace(/\s+/g, '-')}`}
                        />
                    ))}

                    {data.loading && empty ? (
                        <View style={styles.loading} testID="home-loading">
                            <Text style={styles.loadingText}>Loading your catalogue…</Text>
                        </View>
                    ) : null}

                    {data.error ? (
                        <View style={styles.error} testID="home-error">
                            <Text style={styles.errorText}>{data.error}</Text>
                            <Pressable
                                accessibilityRole="button"
                                accessibilityLabel="Retry loading Home"
                                onPress={data.retry}
                                testID="home-retry"
                                style={({ pressed }) => [styles.retry, pressed && { opacity: 0.7 }]}
                            >
                                <Text style={styles.retryText}>Retry</Text>
                            </Pressable>
                        </View>
                    ) : null}
                </View>
            </Reveal>
            <InstallDialog install={install} />
        </PageScroll>
    );
});

const styles = StyleSheet.create({
    // 24 between blocks (13.1).
    stack: { gap: space[5] },
    // Install and Search, 12 apart (27.5).
    cluster: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    offline: { minHeight: 28, justifyContent: 'center' },
    offlineText: {
        color: palette.textSecondary,
        fontSize: font.caption,
        fontFamily: 'Inter_400Regular',
    },
    loading: { height: 120, alignItems: 'center', justifyContent: 'center' },
    loadingText: {
        color: palette.textSecondary,
        fontSize: font.caption,
        fontWeight: weight.regular,
        fontFamily: 'Inter_400Regular',
    },
    error: {
        minHeight: 76,
        borderRadius: radius.card,
        backgroundColor: palette.surface,
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: space[4],
        paddingRight: space[2],
        gap: space[3],
    },
    errorText: {
        flex: 1,
        color: palette.textSecondary,
        fontSize: font.caption,
        lineHeight: 18,
        fontFamily: 'Inter_400Regular',
    },
    retry: {
        width: 84,
        height: 36,
        borderRadius: radius.pill,
        backgroundColor: palette.surfaceElevated,
        alignItems: 'center',
        justifyContent: 'center',
    },
    retryText: {
        color: palette.textPrimary,
        fontSize: font.caption,
        fontWeight: weight.semibold,
        fontFamily: 'Inter_600SemiBold',
    },
});
