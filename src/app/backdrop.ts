import { create } from 'zustand';

/**
 * The artwork the window paints behind every page (6.5). Home owns it while it
 * is visible: the visible hero slide's blurred backdrop is published here, and
 * a slide whose artwork has not landed simply publishes nothing, so the previous
 * backdrop stays until the new one is real. Detail takes it over in Phase 4.
 */
interface BackdropState {
    uri: string | null;
    setUri(uri: string | null): void;
}

export const useBackdrop = create<BackdropState>((set) => ({
    uri: null,
    // Same value → same state object, so publishing an unchanged backdrop never
    // re-renders the shell.
    setUri: (uri) => set((state) => (state.uri === uri ? state : { uri })),
}));
