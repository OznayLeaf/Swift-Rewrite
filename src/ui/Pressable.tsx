import { Pressable as NativePressable, type PressableProps } from 'react-native';

/**
 * The app's press target (F52): Android plays its system click on every press
 * unless `android_disableSound` is set, so every screen uses this one instead of
 * react-native's own `Pressable`. Haptics and visuals are untouched; only the
 * unbidden sound goes away.
 */

type QuietProps = PressableProps & { android_disableSound?: boolean };

const Native = NativePressable as unknown as React.ComponentType<QuietProps>;

export function Pressable(props: QuietProps) {
    return <Native {...props} android_disableSound />;
}
