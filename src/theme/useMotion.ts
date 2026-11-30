import { create } from 'zustand';

import { motion, type Motion } from './tokens';

interface MotionState {
    animations: boolean;
    setAnimations(on: boolean): void;
}

/**
 * Settings > Appearance > Animations (F54) drives every duration in the app
 * (6.1). Phase 6 wires the settings store to `setAnimations`; Phase 1 defaults
 * to on, which is the reference app's default too.
 */
export const useMotionStore = create<MotionState>((set) => ({
    animations: true,
    setAnimations: (animations) => set({ animations }),
}));

/** One object per setting, so `motion` keeps its identity across renders. */
const MOTION: Record<'on' | 'off', Motion> = { on: motion(true), off: motion(false) };

export function useMotion(): Motion {
    const on = useMotionStore((state) => state.animations);
    return on ? MOTION.on : MOTION.off;
}
