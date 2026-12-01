import { create } from 'zustand';

/**
 * A revision number per library store, so a page can re-read a store without
 * reloading anything else. The stores themselves are plain classes (9.2) and do
 * not notify; a successful write bumps its counter here and Home re-reads the
 * eye badges and the Your Saved shelf from memory (13.2 item 8) — no artwork
 * request is repeated and no list is refetched.
 */
interface LibraryRevisions {
    watched: number;
    saved: number;
    progress: number;
    bumpWatched(): void;
    bumpSaved(): void;
    bumpProgress(): void;
}

export const useLibraryRevisions = create<LibraryRevisions>((set) => ({
    watched: 0,
    saved: 0,
    progress: 0,
    bumpWatched: () => set((state) => ({ watched: state.watched + 1 })),
    bumpSaved: () => set((state) => ({ saved: state.saved + 1 })),
    bumpProgress: () => set((state) => ({ progress: state.progress + 1 })),
}));

export const bumpWatched = (): void => useLibraryRevisions.getState().bumpWatched();
export const bumpSaved = (): void => useLibraryRevisions.getState().bumpSaved();
export const bumpProgress = (): void => useLibraryRevisions.getState().bumpProgress();
