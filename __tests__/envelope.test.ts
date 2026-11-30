import { AppState } from 'react-native';

import { EnvelopeStore, decodeEnvelope, flushAll } from '../src/storage/envelope';
import { createMemoryKv } from '../src/storage/memoryKv';

const coerceNumber = (value: unknown): number | null => (typeof value === 'number' ? value : null);

function store(kv = createMemoryKv(), key = 'test', cap?: number) {
    return new EnvelopeStore<number>({ kv, key, version: 1, coerce: coerceNumber, cap, debounceMs: 400 });
}

function backgroundHandler(): ((state: string) => void) | undefined {
    const calls = (AppState.addEventListener as unknown as jest.Mock).mock.calls as Array<[string, unknown]>;
    const entry = calls.find(([type]) => type === 'change');
    return entry?.[1] as ((state: string) => void) | undefined;
}

function stored(kv: ReturnType<typeof createMemoryKv>, key = 'test'): number[] {
    const raw = kv.getString(key);
    return raw ? (JSON.parse(raw).items as number[]) : [];
}

describe('decodeEnvelope', () => {
    it('reads an envelope and keeps only the items that match the shape', () => {
        expect(decodeEnvelope('[1,2]', coerceNumber)).toEqual([]);
        expect(decodeEnvelope('{"items": [1, "x", 2]}', coerceNumber)).toEqual([1, 2]);
        expect(decodeEnvelope('{"version": 9, "items": [3]}', coerceNumber)).toEqual([3]);
    });

    it('recovers from corrupt input with an empty list', () => {
        expect(decodeEnvelope('{"items": [1, 2', coerceNumber)).toEqual([]);
        expect(decodeEnvelope('null', coerceNumber)).toEqual([]);
        expect(decodeEnvelope(undefined, coerceNumber)).toEqual([]);
    });
});

describe('EnvelopeStore', () => {
    beforeEach(() => {
        jest.useFakeTimers();
    });

    afterEach(async () => {
        jest.useRealTimers();
        await flushAll();
    });

    it('coalesces a burst of writes into one debounced write', async () => {
        const kv = createMemoryKv();
        const subject = store(kv);
        subject.write([1]);
        subject.write([1, 2]);
        subject.write([1, 2, 3]);
        jest.advanceTimersByTime(399);
        expect(kv.getString('test')).toBeUndefined();
        jest.advanceTimersByTime(1);
        expect(stored(kv)).toEqual([1, 2, 3]);
    });

    it('skips a write that changes nothing', async () => {
        const kv = createMemoryKv();
        const set = jest.spyOn(kv, 'set');
        const subject = store(kv);
        expect(subject.write([1])).toBe(true);
        jest.advanceTimersByTime(400);
        expect(set).toHaveBeenCalledTimes(1);

        expect(subject.write([1])).toBe(false);
        jest.advanceTimersByTime(400);
        expect(set).toHaveBeenCalledTimes(1);

        expect(subject.write([2])).toBe(true);
        jest.advanceTimersByTime(400);
        expect(set).toHaveBeenCalledTimes(2);
    });

    it('flushes immediately when the app goes to the background', () => {
        const kv = createMemoryKv();
        const subject = store(kv);
        subject.write([7]);
        expect(kv.getString('test')).toBeUndefined();

        backgroundHandler()?.('background');
        expect(stored(kv)).toEqual([7]);
    });

    it('keeps the first N entries when a cap is set', () => {
        const kv = createMemoryKv();
        const subject = store(kv, 'capped', 2);
        subject.write([1, 2, 3, 4]);
        expect(subject.items).toEqual([1, 2]);
        jest.advanceTimersByTime(400);
        expect(stored(kv, 'capped')).toEqual([1, 2]);
    });

    it('starts empty from a corrupt file and recovers on the next write', () => {
        const kv = createMemoryKv();
        kv.set('test', '{"items": [1, oops');
        const subject = store(kv);
        expect(subject.items).toEqual([]);
        expect(subject.write([5])).toBe(true);
        jest.advanceTimersByTime(400);
        expect(stored(kv)).toEqual([5]);
    });
});
