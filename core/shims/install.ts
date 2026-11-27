/**
 * Side-effect module imported first by `core/entry.ts`, so `crypto.subtle`
 * exists before any provider module is evaluated (16.4).
 */
import { installSubtleLite } from './subtle-lite.js';

export const subtleMode = installSubtleLite();
