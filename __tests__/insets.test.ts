import * as nativeInsets from '../src/platform/insets';
import * as webInsets from '../src/platform/insets.web';
import { SETTLE_MS, ZERO_INSETS } from '../src/platform/insets.types';

/**
 * 3.1: the shared `insets.types.ts` declares the contract, and a test imports
 * both implementations so the two cannot drift apart unnoticed.
 */
describe('insets contract', () => {
    it('exposes the same hooks on native and web', () => {
        expect(typeof nativeInsets.useInsets).toBe('function');
        expect(typeof webInsets.useInsets).toBe('function');
        expect(typeof nativeInsets.useSettledInsets).toBe('function');
        expect(typeof webInsets.useSettledInsets).toBe('function');
    });

    it('keeps the 6.2 settle window', () => {
        expect(SETTLE_MS).toBe(600);
    });

    it('has a zero inset for the browser fallback', () => {
        expect(ZERO_INSETS).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
    });
});
