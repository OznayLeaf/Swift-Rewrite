import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useNav } from '../app/nav';
import { font, palette, space, weight } from '../theme/tokens';
import type { Layout } from '../theme/layout';
import { PageScroll, PageTitle } from '../ui/Page';
import { RoundButton } from '../ui/RoundButton';

export interface PageProps {
    layout: Layout;
    /** False while another tab is showing; Phase 3's tickers read this. */
    isFocused: boolean;
}

/**
 * Home (F10): the large "Swift" title and the round search shortcut. The hero,
 * shelves and Continue Watching arrive in Phase 3; the header is the reference
 * app's exact geometry so the phone layout is already final.
 *
 * Memoised: a tab switch re-renders Shell, and a page that is not the one being
 * shown should not re-render with it (measured in NOTES 8.6).
 */
export const HomePage = memo(function HomePage({ layout }: PageProps) {
    const setTab = useNav((state) => state.setTab);

    return (
        <PageScroll layout={layout} testID="page-home">
            <PageTitle
                title="Swift"
                right={
                    <RoundButton
                        glyph="search"
                        accessibilityLabel="Search"
                        testID="home-search"
                        onPress={() => setTab('discover')}
                    />
                }
            />
            <View style={styles.note}>
                <Text style={styles.noteText}>Home · shelves arrive in Phase 3</Text>
            </View>
        </PageScroll>
    );
});

const styles = StyleSheet.create({
    note: { paddingTop: space[6] },
    noteText: { color: palette.textSecondary, fontSize: font.caption, fontWeight: weight.regular },
});
