import { useCallback, useEffect, useState } from 'react';

import type { InstallPrompt } from './install.types';

/** Chromium's event that is not in lib.dom yet. */
interface BeforeInstallPromptEvent extends Event {
    prompt(): Promise<void>;
}

/**
 * The web's install offer (13.1, F10). A browser fires `beforeinstallprompt`
 * once, when the PWA can actually be installed; until then — and after the user
 * has answered the dialog once — there is no button to press. Safari never
 * fires it, so Safari shows Search alone.
 */
export function useInstallPrompt(): InstallPrompt | null {
    const [event, setEvent] = useState<BeforeInstallPromptEvent | null>(null);
    const [spent, setSpent] = useState(false);

    useEffect(() => {
        const onPrompt = (incoming: Event) => {
            // Keep the browser's mini-infobar away; the header button replaces it.
            incoming.preventDefault();
            setEvent(incoming as BeforeInstallPromptEvent);
        };
        window.addEventListener('beforeinstallprompt', onPrompt);
        return () => window.removeEventListener('beforeinstallprompt', onPrompt);
    }, []);

    const prompt = useCallback(() => {
        void event?.prompt();
        setSpent(true);
    }, [event]);

    return event && !spent ? { prompt } : null;
}
