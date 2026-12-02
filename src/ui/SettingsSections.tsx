import { useRef, type ReactNode, type RefObject } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { font, glass, palette, radius, space, weight } from '../theme/tokens';
import { useHover } from './useHover';
import { Icon } from './icons';
import { Switch } from './Switch';

type RowRef = React.ComponentRef<typeof View>;

/**
 * Settings' building blocks (architecture.md 18). The section label, the group
 * panel and the four row kinds are shared so the page keeps one geometry: a
 * group is exactly its rows high, with no dead strip under the last one.
 */

export function SectionLabel({ label }: { label: string }) {
    return (
        <View style={styles.labelRow}>
            <Text style={styles.label}>{label}</Text>
        </View>
    );
}

/** A rounded panel at ~90 % of `surface`, so the backdrop reads faintly through. */
export function Group({ children, testID }: { children: ReactNode; testID?: string }) {
    return (
        <View style={styles.group} testID={testID}>
            {children}
        </View>
    );
}

/** The hint under a group: 12, secondary, 8 above and 16 below. */
export function Hint({ children }: { children: string }) {
    return <Text style={styles.hint}>{children}</Text>;
}

interface RowBase {
    title: string;
    subtitle?: string;
    /** 76 for a sub-line that wraps to two lines (the mature row). */
    tall?: boolean;
}

function Row({
    title,
    subtitle,
    tall,
    right,
    onPress,
    testID,
    accessibilityLabel,
    role,
    rowRef,
}: RowBase & {
    right: ReactNode;
    onPress?: (() => void) | undefined;
    testID?: string | undefined;
    accessibilityLabel?: string | undefined;
    role?: 'button' | 'none' | undefined;
    /** The pressable's ref, so a row can report where the popover hangs. */
    rowRef?: RefObject<RowRef | null> | undefined;
}) {
    const hover = useHover();
    const content = (
        <>
            <View style={styles.rowText}>
                <Text style={styles.rowTitle} numberOfLines={1}>
                    {title}
                </Text>
                {subtitle ? (
                    <Text style={styles.rowSubtitle} numberOfLines={tall ? 2 : 1}>
                        {subtitle}
                    </Text>
                ) : null}
            </View>
            {right}
        </>
    );

    if (!onPress) {
        return (
            <View style={[styles.row, tall && styles.rowTall]} testID={testID}>
                {content}
            </View>
        );
    }

    return (
        <Pressable
            ref={rowRef}
            accessibilityRole={role ?? 'button'}
            accessibilityLabel={accessibilityLabel ?? title}
            onPress={onPress}
            onHoverIn={hover.onHoverIn}
            onHoverOut={hover.onHoverOut}
            testID={testID}
            style={({ pressed }) => [
                styles.row,
                tall && styles.rowTall,
                (pressed || hover.hovered) && { backgroundColor: '#FFFFFF14' },
            ]}
        >
            {content}
        </Pressable>
    );
}

/**
 * A 62 (or 76) row with a switch on the right. Like the reference, the switch
 * is the control: a nested pressable inside a pressable row toggles twice on
 * the web (the click bubbles), so the row itself only lays out.
 */
export function ToggleRow({
    title,
    subtitle,
    tall,
    on,
    onToggle,
    testID,
}: RowBase & { on: boolean; onToggle(): void; testID?: string }) {
    return (
        <Row
            title={title}
            {...(subtitle !== undefined ? { subtitle } : {})}
            {...(tall !== undefined ? { tall } : {})}
            testID={testID}
            right={
                <Switch on={on} onToggle={onToggle} label={title} {...(testID ? { testID: `${testID}-switch` } : {})} />
            }
        />
    );
}

/** Where a row sits, for the popover that hangs under it (25.3). */
export interface AnchorRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** A 62 row whose right side is the current value and a chevron. */
export function ChoiceRow({
    title,
    value,
    onPress,
    onAnchor,
    testID,
}: {
    title: string;
    value: string;
    onPress(): void;
    /** Reports the row's window rect right before opening a popover. */
    onAnchor?(rect: AnchorRect): void;
    testID?: string;
}) {
    const row = useRef<RowRef | null>(null);

    return (
        <Row
            rowRef={row}
            title={title}
            onPress={() => {
                // Open the picker now; the anchor is measured a frame later and the
                // popover draws once it lands. Waiting for the measurement first
                // would leave a click on a pointer-fine window doing nothing.
                onPress();
                row.current?.measureInWindow((x, y, width, height) => {
                    onAnchor?.({ x, y, width, height });
                });
            }}
            testID={testID}
            accessibilityLabel={`${title}, ${value}`}
            right={
                <View style={styles.choiceRight}>
                    <Text style={styles.rowValue} numberOfLines={1}>
                        {value}
                    </Text>
                    <Icon glyph="chevronRight" size={14} color={palette.textSecondary} strokeWidth={2} />
                </View>
            }
        />
    );
}

/** A 62 row that reports a state (engine, updates); no chevron, per 18. */
export function StatusRow({
    title,
    detail,
    value,
    tone = 'secondary',
    onPress,
    testID,
}: {
    title: string;
    detail?: string;
    value: string;
    tone?: 'accent' | 'secondary';
    onPress?: () => void;
    testID?: string;
}) {
    return (
        <Row
            title={title}
            {...(detail !== undefined ? { subtitle: detail } : {})}
            {...(onPress ? { onPress } : {})}
            testID={testID}
            right={
                <Text style={[styles.rowValue, tone === 'accent' && { color: palette.accent }]} numberOfLines={1}>
                    {value}
                </Text>
            }
        />
    );
}

/** A 48-high secondary pill with an accent label (18's restore row). */
export function ActionPill({ label, onPress, testID }: { label: string; onPress(): void; testID?: string }) {
    const hover = useHover();
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={onPress}
            onHoverIn={hover.onHoverIn}
            onHoverOut={hover.onHoverOut}
            testID={testID}
            style={({ pressed }) => [
                styles.action,
                { backgroundColor: pressed || hover.hovered ? palette.surfaceElevated : palette.surface },
            ]}
        >
            <Text style={styles.actionLabel}>{label}</Text>
        </Pressable>
    );
}

/** The centred footer: the build line, then the version. */
export function Footer({ version }: { version: string }) {
    return (
        <View style={styles.footer}>
            <Text style={styles.footerText}>Swift · personal build</Text>
            <Text style={styles.footerVersion}>v{version}</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    labelRow: { height: 18, justifyContent: 'center' },
    label: {
        color: palette.textSecondary,
        fontSize: font.micro,
        fontWeight: weight.semibold,
        fontFamily: 'Inter_600SemiBold',
        letterSpacing: 1.4,
    },
    group: {
        borderRadius: radius.card,
        backgroundColor: '#16161BE6',
        borderWidth: 1,
        borderColor: glass.border,
        overflow: 'hidden',
    },
    row: {
        minHeight: 62,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: space[4],
        gap: space[3],
    },
    rowTall: { minHeight: 76 },
    rowText: { flex: 1, justifyContent: 'center', gap: 2, paddingVertical: space[2] },
    rowTitle: {
        color: palette.textPrimary,
        fontSize: font.body,
        fontWeight: weight.semibold,
        fontFamily: 'Inter_600SemiBold',
    },
    rowSubtitle: { color: palette.textSecondary, fontSize: 12 },
    rowValue: { color: palette.textSecondary, fontSize: font.caption, maxWidth: 160 },
    choiceRight: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
    hint: { color: palette.textSecondary, fontSize: 12, marginTop: space[2], marginBottom: space[4] },
    action: { height: 48, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
    actionLabel: {
        color: palette.accent,
        fontSize: font.body,
        fontWeight: weight.semibold,
        fontFamily: 'Inter_600SemiBold',
    },
    footer: { alignItems: 'center', gap: 2, paddingTop: space[5] },
    footerText: { color: palette.textSecondary, fontSize: 12 },
    footerVersion: { color: palette.textSecondary, fontSize: font.micro, opacity: 0.7 },
});
