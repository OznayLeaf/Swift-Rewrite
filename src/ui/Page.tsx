import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { font, palette, space, weight } from '../theme/tokens';
import type { Layout } from '../theme/layout';

const TAB_BAR_ROOM = 112;
const TITLE_ROW = 48;

/**
 * The page frame every tab page shares (25.3): safe-top + 12 above the title,
 * the layout gutter left and right, room for the floating pill on compact, and
 * content centred inside `maxContent` on a wide window.
 */
export function PageScroll({ layout, children, testID }: { layout: Layout; children: ReactNode; testID?: string }) {
    const available = Math.max(0, layout.width - layout.navWidth);
    const contentWidth = layout.maxContent > 0 ? Math.min(available, layout.maxContent) : available;
    const bottom = layout.isCompact ? space[6] + TAB_BAR_ROOM : space[6] + space[5];

    return (
        <ScrollView
            testID={testID}
            style={styles.scroll}
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
        >
            <View
                style={{
                    width: contentWidth,
                    paddingTop: layout.safe.top + space[3],
                    paddingBottom: bottom,
                    paddingLeft: layout.gutter,
                    paddingRight: layout.gutter,
                }}
            >
                {children}
            </View>
        </ScrollView>
    );
}

/** The large title row every page opens with (48 high, 34/700). */
export function PageTitle({ title, right }: { title: string; right?: ReactNode }) {
    return (
        <View style={styles.titleRow}>
            <Text style={styles.title} numberOfLines={1}>
                {title}
            </Text>
            {right ? <View style={styles.actions}>{right}</View> : null}
        </View>
    );
}

const styles = StyleSheet.create({
    scroll: { flex: 1 },
    content: { alignItems: 'center', flexGrow: 1 },
    titleRow: { height: TITLE_ROW, flexDirection: 'row', alignItems: 'center' },
    title: {
        flex: 1,
        color: palette.textPrimary,
        fontSize: font.largeTitle,
        fontWeight: weight.bold,
        fontFamily: 'Inter_700Bold',
    },
    actions: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
});
