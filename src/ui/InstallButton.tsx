import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet } from 'react-native';

import { palette, size } from '../theme/tokens';
import { Icon } from '../ui/icons';
import { Pressable } from '../ui/Pressable';
import { useHover } from '../ui/useHover';
import type { InstallApi } from '../install/types';

const CHECK_MS = 1200;

/**
 * The Home header's install control (architecture.md 27.5): the same 46 round
 * shape as Search, immediately to its left. It is icon-only, announces itself as
 * "Install Swift", and never renders on the native app or an installed PWA.
 *
 * `started` and `installed` flash the check for 1.2 s; `resolving` and
 * `downloading` show the browser-independent spinner. A tooltip is added on the
 * web only, where a pointer can hover it.
 */
export function InstallButton({ install }: { install: InstallApi }) {
    const hover = useHover();
    const [check, setCheck] = useState(false);
    const busy = install.state === 'resolving' || install.state === 'downloading';
    const done = install.state === 'started' || install.state === 'installed';

    useEffect(() => {
        if (!done) return;
        // No synchronous setState in the effect body (react-hooks rule): the
        // check turns on on the next task and off after 1.2 s.
        const on = setTimeout(() => setCheck(true), 0);
        const off = setTimeout(() => setCheck(false), CHECK_MS);
        return () => {
            clearTimeout(on);
            clearTimeout(off);
        };
    }, [done]);

    const showCheck = done && check;
    if (install.kind === 'none' || (install.state === 'installed' && !showCheck)) return null;

    // React Native has no `title` prop; react-native-web forwards it to the DOM,
    // where it is the hover tooltip the architecture asks for.
    const tooltip = Platform.OS === 'web' ? { title: 'Install Swift' } : {};

    return (
        <Pressable
            {...tooltip}
            accessibilityRole="button"
            accessibilityLabel="Install Swift"
            onPress={() => {
                void install.start();
            }}
            onHoverIn={hover.onHoverIn}
            onHoverOut={hover.onHoverOut}
            disabled={busy}
            testID="home-install"
            style={({ pressed }) => [
                styles.base,
                {
                    backgroundColor: pressed || hover.hovered ? palette.surfaceElevated : palette.surface,
                },
            ]}
        >
            {busy ? (
                <ActivityIndicator size="small" color={palette.textPrimary} />
            ) : (
                <Icon
                    glyph={showCheck ? 'check' : 'download'}
                    size={20}
                    color={palette.textPrimary}
                    strokeWidth={1.8}
                />
            )}
        </Pressable>
    );
}

const styles = StyleSheet.create({
    base: {
        width: size.control,
        height: size.control,
        borderRadius: size.control / 2,
        alignItems: 'center',
        justifyContent: 'center',
    },
});
