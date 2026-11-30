import { Component, type ErrorInfo, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { font, palette, space, weight } from '../theme/tokens';
import { Pill } from '../ui/Pill';

interface Props {
    children: ReactNode;
    /** Shown in the log line, e.g. "home" or "player". */
    label?: string;
}

interface State {
    error: Error | null;
}

/**
 * Error boundary (7.4). A render error shows a card on the canvas instead of
 * taking the whole app down; the shell around the page keeps working, and the
 * error is logged (never swallowed silently).
 */
export class ErrorBoundary extends Component<Props, State> {
    state: State = { error: null };

    static getDerivedStateFromError(error: Error): State {
        return { error };
    }

    componentDidCatch(error: Error, info: ErrorInfo): void {
        // Release builds stay quiet (21.4): the card already shows the message,
        // and Phase 9 owns a real logger.
        if (__DEV__) console.error(`[swift] ${this.props.label ?? 'page'} render error`, error, info.componentStack);
    }

    private retry = (): void => this.setState({ error: null });

    render(): ReactNode {
        if (!this.state.error) return this.props.children;
        return (
            <View style={styles.root} accessibilityRole="alert">
                <View style={styles.card}>
                    <Text style={styles.title}>Something went wrong</Text>
                    <Text style={styles.detail} numberOfLines={3}>
                        {this.state.error.message}
                    </Text>
                    <Pill label="Try again" variant="secondary" onPress={this.retry} />
                </View>
            </View>
        );
    }
}

const styles = StyleSheet.create({
    root: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[5], backgroundColor: palette.bg },
    card: {
        maxWidth: 420,
        borderRadius: 20,
        // One step above `surface`: the Try again pill is a surface too, and on
        // the same colour the button was invisible (docs/phase1 before the fix).
        backgroundColor: palette.surfaceElevated,
        padding: space[5],
        gap: space[4],
        alignItems: 'center',
    },
    title: { color: palette.textPrimary, fontSize: font.body, fontWeight: weight.semibold },
    detail: { color: palette.textSecondary, fontSize: font.caption, textAlign: 'center' },
});
