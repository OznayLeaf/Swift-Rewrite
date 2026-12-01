import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/**
 * Whether the app is in the foreground (13.2, 6.6). Home's hero ticker and every
 * other timer pause while this is false: React Native reports a backgrounded app
 * and, on the web, React Native Web maps the same event onto
 * `document.visibilityState`, so a hidden tab stops the carousel too.
 */
export function useAppActive(): boolean {
    const [active, setActive] = useState(() => AppState.currentState !== 'background');

    useEffect(() => {
        const subscription = AppState.addEventListener('change', (state) => {
            setActive(state === 'active');
        });
        return () => subscription.remove();
    }, []);

    return active;
}
