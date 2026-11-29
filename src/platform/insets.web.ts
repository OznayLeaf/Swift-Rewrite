import { useEffect, useState } from 'react';

import { ZERO_INSETS, type Insets } from './insets.types';

export type { Insets } from './insets.types';
export { ZERO_INSETS } from './insets.types';

const PROBE_ID = 'swift-safe-probe';

function readInsets(): Insets {
    if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') return ZERO_INSETS;
    let probe = document.getElementById(PROBE_ID);
    if (!probe) {
        probe = document.createElement('div');
        probe.id = PROBE_ID;
        probe.setAttribute('aria-hidden', 'true');
        // A zero-size element whose padding is the environment variables: the
        // computed style is the only way to read env() from JS.
        probe.style.cssText = [
            'position:fixed',
            'top:0',
            'left:0',
            'width:0',
            'height:0',
            'visibility:hidden',
            'pointer-events:none',
            'padding-top:env(safe-area-inset-top)',
            'padding-right:env(safe-area-inset-right)',
            'padding-bottom:env(safe-area-inset-bottom)',
            'padding-left:env(safe-area-inset-left)',
        ].join(';');
        document.body.appendChild(probe);
    }
    const style = getComputedStyle(probe);
    const px = (value: string) => {
        const parsed = Number.parseFloat(value);
        return Number.isFinite(parsed) ? parsed : 0;
    };
    return {
        top: px(style.paddingTop),
        right: px(style.paddingRight),
        bottom: px(style.paddingBottom),
        left: px(style.paddingLeft),
    };
}

/** Web insets: `env(safe-area-inset-*)`, re-read on resize and orientation (25.6). */
export function useInsets(): Insets {
    const [insets, setInsets] = useState<Insets>(readInsets);

    useEffect(() => {
        if (typeof window === 'undefined') return;
        const update = () => setInsets(readInsets());
        update();
        window.addEventListener('resize', update);
        window.addEventListener('orientationchange', update);
        window.visualViewport?.addEventListener('resize', update);
        return () => {
            window.removeEventListener('resize', update);
            window.removeEventListener('orientationchange', update);
            window.visualViewport?.removeEventListener('resize', update);
        };
    }, []);

    return insets;
}

/**
 * Same contract as native (6.2). On the web every inset is a CSS `env()` value
 * that the browser republishes on resize and orientation change, and those are
 * exactly the events `useInsets` listens to, so there is nothing to settle: the
 * stale-first-frames bug the Android path works around cannot happen here.
 */
export const useSettledInsets: () => Insets = useInsets;
