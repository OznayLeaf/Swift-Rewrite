import { AppState } from 'react-native';

import type { KV } from './kv.types';

/**
 * Versioned envelopes (architecture.md 9). The in-memory list is the source of
 * truth; a mutation reports whether it changed anything, a no-op writes
 * nothing, and writes are debounced and flushed when the app goes to the
 * background. A malformed or newer-version file is parsed through `unknown` and
 * whatever still matches the shape is kept.
 */

export interface Envelope<T> {
    version: number;
    items: T[];
}

export const WRITE_DEBOUNCE_MS = 400;

/**
 * Reads a stored envelope. The version is written but not required on read: a
 * file from a newer build keeps every item that still fits the current shape,
 * and garbage yields an empty list rather than an exception.
 */
export function decodeEnvelope<T>(raw: string | undefined, coerce: (value: unknown) => T | null): T[] {
    if (!raw) return [];
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return [];
    }
    if (typeof parsed !== 'object' || parsed === null) return [];
    const items = (parsed as { items?: unknown }).items;
    if (!Array.isArray(items)) return [];
    const out: T[] = [];
    for (const item of items) {
        const value = coerce(item);
        if (value !== null) out.push(value);
    }
    return out;
}

export function encodeEnvelope<T>(version: number, items: readonly T[]): string {
    return JSON.stringify({ version, items: [...items] } satisfies Envelope<T>);
}

export interface EnvelopeStoreOptions<T> {
    kv: KV;
    key: string;
    version: number;
    coerce: (value: unknown) => T | null;
    /** Keep only the first N entries (newest first). */
    cap?: number;
    debounceMs?: number;
}

/** One timer, one job: the debounce every stored value shares. */
export class Debouncer {
    private timer: ReturnType<typeof setTimeout> | null = null;

    constructor(
        private readonly ms: number,
        private readonly run: () => void,
    ) {}

    schedule(): void {
        if (this.timer !== null) return;
        this.timer = setTimeout(() => {
            this.timer = null;
            this.run();
        }, this.ms);
    }

    cancel(): boolean {
        if (this.timer === null) return false;
        clearTimeout(this.timer);
        this.timer = null;
        return true;
    }
}

const flushable = new Set<{ flush(): Promise<void> }>();
const backgroundJobs = new Set<() => void>();
let appStateBound = false;

/**
 * Every store's pending write, in one place: the app only needs one listener.
 * One failing write must not leave the other stores unflushed, and the in-memory
 * copy stays authoritative, so a failed flush is retried on the next event.
 */
export function flushAll(): Promise<void> {
    const jobs = [...flushable].map(async (store) => {
        try {
            await store.flush();
        } catch (error) {
            if (__DEV__) console.error('[swift] could not flush a store', error);
        }
    });
    return Promise.all(jobs).then(() => undefined);
}

/** Anything else with a pending write (settings, the parental cache) joins the same flush. */
export function runOnBackground(job: () => void): void {
    backgroundJobs.add(job);
    bindAppState();
}

function bindAppState(): void {
    if (appStateBound) return;
    appStateBound = true;
    AppState.addEventListener('change', (state) => {
        if (state !== 'background' && state !== 'inactive') return;
        for (const job of backgroundJobs) {
            try {
                job();
            } catch (error) {
                if (__DEV__) console.error('[swift] background write failed', error);
            }
        }
        void flushAll();
    });
}

export class EnvelopeStore<T> {
    private list: T[];
    /** Serialized current state; also the no-op test. */
    private text: string;
    /** What the backing store holds. */
    private saved: string;
    private readonly save: Debouncer;
    private touched = false;
    readonly ready: Promise<void>;

    constructor(private readonly options: EnvelopeStoreOptions<T>) {
        this.list = [];
        this.text = this.serialize(this.list);
        this.saved = this.text;
        this.save = new Debouncer(options.debounceMs ?? WRITE_DEBOUNCE_MS, () => void this.flush());
        this.load();
        this.ready = options.kv.ready.then(() => {
            if (!this.touched) this.load();
        });
        flushable.add(this);
        runOnBackground(() => void this.flush());
    }

    get items(): readonly T[] {
        return this.list;
    }

    /** Replaces the list; returns false (and writes nothing) when it is unchanged. */
    write(next: readonly T[]): boolean {
        const capped = this.options.cap ? next.slice(0, this.options.cap) : [...next];
        const text = this.serialize(capped);
        if (text === this.text) return false;
        this.list = capped;
        this.text = text;
        this.touched = true;
        this.schedule();
        return true;
    }

    /** Re-reads the backing store, e.g. after another tab reported a change. */
    reload(): void {
        if (this.touched) return;
        this.load();
    }

    flush(): Promise<void> {
        this.save.cancel();
        if (this.text === this.saved) return Promise.resolve();
        this.options.kv.set(this.options.key, this.text);
        // Recorded only after the write returned: a throwing `set` (no storage
        // left) then keeps the difference and the next event retries.
        this.saved = this.text;
        return Promise.resolve();
    }

    private load(): void {
        const raw = this.options.kv.getString(this.options.key);
        const items = decodeEnvelope(raw, this.options.coerce);
        this.list = this.options.cap ? items.slice(0, this.options.cap) : items;
        this.text = this.serialize(this.list);
        this.saved = raw ?? this.text;
    }

    private serialize(items: readonly T[]): string {
        return encodeEnvelope(this.options.version, items);
    }

    private schedule(): void {
        this.save.schedule();
    }
}
