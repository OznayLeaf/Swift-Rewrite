import { memo, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { APP_VERSION } from '../config';
import { registerCloser, useNav } from '../app/nav';
import { useSettings } from '../storage/settings';
import { CORE_DETAIL, engineValue } from '../engine/status';
import {
    applied,
    pickerHint,
    pickerIndex,
    pickerOptions,
    pickerTitle,
    restoredRecommendation,
    rowValue,
    type PickerKind,
} from '../settings/settingsData';
import { Popover } from '../ui/Popover';
import { PickerMenu } from '../ui/PickerMenu';
import { Sheet } from '../ui/Sheet';
import {
    ActionPill,
    ChoiceRow,
    Footer,
    Group,
    Hint,
    SectionLabel,
    StatusRow,
    ToggleRow,
    type AnchorRect,
} from '../ui/SettingsSections';
import { PageScroll, PageTitle } from '../ui/Page';
import { Reveal } from '../ui/Reveal';
import { useToast } from '../ui/Toast';
import type { PageProps } from './HomePage';

/** 25.3: the settings column is centred and never wider than 720. */
const COLUMN = 720;
/** Seven taps on the version line open the hidden Engine Lab (16.6). */
const LAB_TAPS = 7;
const LAB_TAP_MS = 1500;
const MENU_ROW = 50;
const MENU_HINT = 40;

const MATURE_HINT = "Uses IMDb's Sex & Nudity rating: hides anything rated moderate or higher.";
const PLAYBACK_HINT =
    'The player starts on the best picture this allows and never goes above it. Auto lets it pick for the connection.';
const LANGUAGES_HINT =
    "Streams play in your audio language whenever the source carries that track; the player's Audio menu switches on the fly.";
const RECOMMENDATIONS_HINT =
    'Applies to Discover and the Home suggestions. The defaults are the mix Swift shipped with.';
const PERSISTENCE_NOTE =
    'Your watch progress and preferences are stored on this device only. Clearing site data or browser storage removes them.';

/**
 * Settings (architecture.md 18, 25.3; F50 to F56).
 *
 * Every row answers a tap over its whole 62 px height; the pickers are a spring
 * sheet on touch and an anchored popover under their row on a pointer-fine
 * window at expanded and large. Every change is saved immediately: a switch
 * writes the store, a pick writes the store and closes the menu, and the
 * restore row puts the five recommendation values back.
 *
 * The faded-in page, the centred 720 column and the SYSTEM group are part of
 * the same screen: the version line is the hidden Engine Lab's entry, the
 * status rows report the engine and the app's version, and the web adds the
 * honest persistence note and the diagnostics copy.
 */
export const SettingsPage = memo(function SettingsPage({ layout, isFocused }: PageProps) {
    const settings = useSettings((state) => state.settings);
    const update = useSettings((state) => state.update);
    const updateRecommendation = useSettings((state) => state.updateRecommendation);
    const replace = useSettings((state) => state.replace);
    const toast = useToast((state) => state.show);
    const openLab = useNav((state) => state.openLab);

    const [picker, setPicker] = useState<PickerKind | null>(null);
    const [anchor, setAnchor] = useState<AnchorRect | null>(null);
    const taps = useRef<number[]>([]);

    // A tab switch leaves this page mounted-but-hidden (7.2). An open picker
    // must not survive as an invisible closer that swallows Back on another tab.
    if (picker !== null && !isFocused) setPicker(null);

    const column = Math.min(COLUMN, Math.max(0, layout.contentWidth - 2 * layout.gutter));
    const popover = layout.inputMode === 'mouse' && (layout.bp === 'expanded' || layout.bp === 'large');

    // 7.1: Back closes the open picker before anything else; Esc does the
    // same through `handleBack` (25.5).
    useEffect(() => {
        if (!picker) return;
        return registerCloser(() => setPicker(null));
    }, [picker]);

    const openPicker = (kind: PickerKind) => {
        setPicker(kind);
    };

    const pick = (index: number) => {
        if (!picker) return;
        replace(applied(settings, picker, index));
        setPicker(null);
    };

    const onVersionTap = () => {
        const now = Date.now();
        taps.current = [...taps.current.filter((at) => now - at < LAB_TAP_MS), now];
        if (taps.current.length >= LAB_TAPS) {
            taps.current = [];
            openLab();
        }
    };

    const copyDiagnostics = () => {
        if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !navigator.clipboard) {
            toast('Copy is available in the browser.');
            return;
        }
        const lines = [
            `Swift ${APP_VERSION}`,
            `platform ${Platform.OS}`,
            `engine ${engineValue()} · ${CORE_DETAIL}`,
            `settings ${JSON.stringify(settings)}`,
        ].join('\n');
        void navigator.clipboard.writeText(lines).then(
            () => toast('Diagnostics copied'),
            () => toast('Could not copy the diagnostics.'),
        );
    };

    const pickerBody = (kind: PickerKind, rowsHeight: number) => (
        <PickerMenu
            options={pickerOptions(kind)}
            selected={pickerIndex(settings, kind)}
            hint={pickerHint(kind)}
            onPick={pick}
            maxHeight={rowsHeight}
            testID="picker-list"
        />
    );

    const rows = picker ? pickerOptions(picker).length : 0;
    const sheetMax = Math.min(
        layout.height * 0.72,
        54 + MENU_HINT + rows * MENU_ROW + 16 + 82 + layout.safe.bottom + 8,
    );

    return (
        <>
            <PageScroll layout={layout} testID="page-settings">
                <PageTitle title="Settings" testID="settings-title" />
                <Reveal testID="settings-reveal">
                    <View style={[styles.body, { maxWidth: column }]}>
                        <SectionLabel label="CONTENT" />
                        <Group testID="group-content">
                            <ToggleRow
                                title="Block mature content"
                                subtitle={MATURE_HINT}
                                tall
                                on={settings.blockMature}
                                onToggle={() => update({ blockMature: !settings.blockMature })}
                                testID="setting-mature"
                            />
                            <ToggleRow
                                title="Autoplay next episode"
                                subtitle="Starts the next episode when one ends."
                                on={settings.autoplay}
                                onToggle={() => update({ autoplay: !settings.autoplay })}
                                testID="setting-autoplay"
                            />
                        </Group>

                        <SectionLabel label="PLAYBACK" />
                        <Group testID="group-playback">
                            <ChoiceRow
                                title="Video quality"
                                value={rowValue(settings, 'quality')}
                                onPress={() => openPicker('quality')}
                                onAnchor={setAnchor}
                                testID="setting-quality"
                            />
                        </Group>
                        <Hint>{PLAYBACK_HINT}</Hint>

                        <SectionLabel label="LANGUAGES" />
                        <Group testID="group-languages">
                            <ChoiceRow
                                title="Audio"
                                value={rowValue(settings, 'audio')}
                                onPress={() => openPicker('audio')}
                                onAnchor={setAnchor}
                                testID="setting-audio"
                            />
                            <ChoiceRow
                                title="Captions"
                                value={rowValue(settings, 'captions')}
                                onPress={() => openPicker('captions')}
                                onAnchor={setAnchor}
                                testID="setting-captions"
                            />
                        </Group>
                        <Hint>{LANGUAGES_HINT}</Hint>

                        <SectionLabel label="RECOMMENDATIONS" />
                        <Group testID="group-recommendations">
                            <ChoiceRow
                                title="Minimum rating"
                                value={rowValue(settings, 'rating')}
                                onPress={() => openPicker('rating')}
                                onAnchor={setAnchor}
                                testID="setting-rating"
                            />
                            <ToggleRow
                                title="Include anime"
                                subtitle="Animation from Japan, China and Korea."
                                on={settings.recommendation.includeAnime}
                                onToggle={() =>
                                    updateRecommendation({
                                        includeAnime: !settings.recommendation.includeAnime,
                                    })
                                }
                                testID="setting-anime"
                            />
                            <ChoiceRow
                                title="Markets"
                                value={rowValue(settings, 'market')}
                                onPress={() => openPicker('market')}
                                onAnchor={setAnchor}
                                testID="setting-market"
                            />
                            <ChoiceRow
                                title="Ranking"
                                value={rowValue(settings, 'ranking')}
                                onPress={() => openPicker('ranking')}
                                onAnchor={setAnchor}
                                testID="setting-ranking"
                            />
                            <ChoiceRow
                                title="Genre variety"
                                value={rowValue(settings, 'variety')}
                                onPress={() => openPicker('variety')}
                                onAnchor={setAnchor}
                                testID="setting-variety"
                            />
                        </Group>
                        <Hint>{RECOMMENDATIONS_HINT}</Hint>
                        <ActionPill
                            label="Restore default recommendations"
                            onPress={() => replace(restoredRecommendation(settings))}
                            testID="setting-restore"
                        />

                        <SectionLabel label="APPEARANCE" />
                        <Group testID="group-appearance">
                            <ToggleRow
                                title="Animations"
                                subtitle="Page fades, shelf reveals and the banner crossfade."
                                on={settings.animations}
                                onToggle={() => update({ animations: !settings.animations })}
                                testID="setting-animations"
                            />
                        </Group>

                        <SectionLabel label="SYSTEM" />
                        <Group testID="group-system">
                            <StatusRow
                                title="Streaming sources"
                                detail={CORE_DETAIL}
                                value={engineValue()}
                                testID="setting-engine"
                            />
                            <StatusRow title="App updates" value={`Version ${APP_VERSION}`} testID="setting-updates" />
                        </Group>
                        {Platform.OS === 'web' ? (
                            <>
                                <Hint>{PERSISTENCE_NOTE}</Hint>
                                <ActionPill
                                    label="Copy diagnostics"
                                    onPress={copyDiagnostics}
                                    testID="setting-diagnostics"
                                />
                            </>
                        ) : null}

                        <Pressable
                            onPress={onVersionTap}
                            accessibilityLabel={`Version ${APP_VERSION}`}
                            accessibilityRole="button"
                            testID="settings-version"
                        >
                            <Footer version={APP_VERSION} />
                        </Pressable>
                    </View>
                </Reveal>
            </PageScroll>

            {picker && !popover ? (
                <Sheet
                    open
                    onClose={() => setPicker(null)}
                    title={pickerTitle(picker)}
                    maxHeight={sheetMax}
                    bottomClearance={82 + layout.safe.bottom}
                    panelTestID="settings-sheet-panel"
                    testID="settings-picker"
                >
                    {pickerBody(picker, Math.max(120, sheetMax - 200))}
                </Sheet>
            ) : null}

            {picker && popover && anchor ? (
                <Popover
                    open
                    onClose={() => setPicker(null)}
                    anchor={anchor}
                    width={320}
                    cardTestID="settings-popover-card"
                    testID="settings-popover"
                >
                    <ScrollView style={styles.popover} showsVerticalScrollIndicator={false}>
                        <Text style={styles.popoverTitle}>{pickerTitle(picker)}</Text>
                        {pickerBody(picker, Math.min(layout.height - 220, MENU_HINT + rows * MENU_ROW + 16))}
                    </ScrollView>
                </Popover>
            ) : null}
        </>
    );
});

const styles = StyleSheet.create({
    body: { width: '100%', alignSelf: 'center', gap: 16, paddingTop: 12 },
    popover: { paddingHorizontal: 12, paddingTop: 4, maxHeight: 480 },
    popoverTitle: {
        color: '#FFFFFF',
        fontSize: 15,
        fontWeight: '700',
        fontFamily: 'Inter_700Bold',
        paddingBottom: 8,
    },
});
