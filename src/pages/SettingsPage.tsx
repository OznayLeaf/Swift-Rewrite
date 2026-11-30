import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { APP_VERSION } from '../config';
import { font, palette, space } from '../theme/tokens';
import { PageScroll, PageTitle } from '../ui/Page';
import type { PageProps } from './HomePage';

/** 25.3: the settings column is centred and never wider than 720. */
const COLUMN = 720;

/**
 * Settings (F50-F55): the reference app's large title with a centred column of
 * groups. Phase 6 adds the rows; the frame and the footer text are final here.
 */
export const SettingsPage = memo(function SettingsPage({ layout }: PageProps) {
    const column = layout.maxContent > 0 ? Math.min(COLUMN, layout.maxContent) : COLUMN;

    return (
        <PageScroll layout={layout} testID="page-settings">
            <PageTitle title="Settings" />
            <View style={[styles.body, { maxWidth: column }]}>
                <Text style={styles.note}>Settings · groups arrive in Phase 6</Text>
                <Text style={styles.footer}>Swift · personal build · v{APP_VERSION}</Text>
            </View>
        </PageScroll>
    );
});

const styles = StyleSheet.create({
    body: { width: '100%', paddingTop: space[6], gap: space[4] },
    note: { color: palette.textSecondary, fontSize: font.caption },
    footer: { color: palette.textSecondary, fontSize: font.micro },
});
