import type { ComponentProps, ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { font, palette, space, weight } from '../theme/tokens';
import type { Layout } from '../theme/layout';

/** 62 high bar + 20 offset + 30 breathing room above the pill (6.4). */
const TAB_BAR_ROOM = 112;
const TITLE_ROW = 48;

/**
 * The page frame every tab page shares (25.3): safe-top + 12 above the title,
 * the layout gutter left and right, room for the floating pill on compact, and
 * content centred inside `maxContent` on a wide window. `layout.contentWidth` is
 * the single place that maths lives.
 */
export interface PageScrollProps {
    layout: Layout;
    children: ReactNode;
    testID?: string;
    /** Discover's endless grid reads the scroll position (14.2). */
    onScroll?: ComponentProps<typeof ScrollView>['onScroll'];
    onContentSizeChange?: (width: number, height: number) => void;
    onLayout?: ComponentProps<typeof ScrollView>['onLayout'];
}

export function PageScroll({ layout, children, testID, onScroll, onContentSizeChange, onLayout }: PageScrollProps) {
    const bottom = layout.isCompact ? space[6] + TAB_BAR_ROOM : space[6] + space[5];

    return (
        <ScrollView
            testID={testID}
            style={styles.scroll}
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
            onScroll={onScroll}
            onContentSizeChange={onContentSizeChange}
            onLayout={onLayout}
            scrollEventThrottle={onScroll ? 80 : undefined}
        >
            <View
                style={{
                    width: layout.contentWidth,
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

/**
 * The large title row every page opens with (48 high, 34/700).
 *
 * `center` is the desktop window: the title sits in the middle of the content
 * area and the actions stay pinned to its right edge, so the title stays centred
 * however wide the controls beside it are. Compact keeps the reference's left
 * alignment.
 */
export function PageTitle({
    title,
    right,
    center = false,
    testID,
}: {
    title: string;
    right?: ReactNode;
    center?: boolean;
    testID?: string;
}) {
    if (center) {
        return (
            <View style={styles.titleRowCentered}>
                <Text style={[styles.title, styles.titleCentered]} numberOfLines={1} testID={testID}>
                    {title}
                </Text>
                {right ? <View style={styles.actionsRight}>{right}</View> : null}
            </View>
        );
    }

    return (
        <View style={styles.titleRow}>
            <Text style={styles.title} numberOfLines={1} testID={testID}>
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
    titleRowCentered: {
        height: TITLE_ROW,
        alignItems: 'center',
        justifyContent: 'center',
    },
    // No `flex: 0`: its 0 % flex-basis left a zero-wide text box, so the
    // centred desktop title was drawn at no width at all. The text keeps its
    // own width and centres itself in the row.
    titleCentered: { flexShrink: 1, textAlign: 'center' },
    // Positioned, not a third column: a wide action cluster must not push the
    // centred title off the middle of the window.
    actionsRight: {
        position: 'absolute',
        top: 0,
        right: 0,
        bottom: 0,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[3],
    },
    title: {
        flex: 1,
        color: palette.textPrimary,
        fontSize: font.largeTitle,
        fontWeight: weight.bold,
        fontFamily: 'Inter_700Bold',
    },
    actions: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
});
