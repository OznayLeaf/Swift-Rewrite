import { Debouncer, runOnBackground, WRITE_DEBOUNCE_MS } from './envelope';
import { kv } from './kv';
import type { KV } from './kv.types';
import { int, isRecord } from '../data/validate';

/**
 * The parental cache (architecture.md 9 and 12): `parental` keeps the IMDb
 * severity per IMDb id and the time an empty answer was given. An empty answer
 * is remembered for three days; a rated title is remembered for good.
 */

const KEY = 'parental';
const VERSION = 1;
export const UNRATED_TTL_S = 3 * 24 * 3600;

interface ParentalFile {
    version: 1;
    items: Record<string, number>;
    unrated: Record<string, number>;
}

const emptyFile = (): ParentalFile => ({ version: VERSION, items: {}, unrated: {} });

/** Only entries that still make sense survive; everything else is dropped quietly. */
function decode(raw: string | undefined): ParentalFile {
    if (!raw) return emptyFile();
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return emptyFile();
    }
    if (!isRecord(parsed)) return emptyFile();
    const file = emptyFile();
    if (isRecord(parsed.items)) {
        for (const [id, value] of Object.entries(parsed.items)) {
            const severity = int(value);
            if (id && severity !== null && severity >= 0 && severity <= 3) file.items[id] = severity;
        }
    }
    if (isRecord(parsed.unrated)) {
        for (const [id, value] of Object.entries(parsed.unrated)) {
            const at = int(value);
            if (id && at !== null && at > 0) file.unrated[id] = at;
        }
    }
    return file;
}

export class ParentalCache {
    private readonly kv: KV;
    private file: ParentalFile;
    private text: string;
    private saved: string;
    private readonly save = new Debouncer(WRITE_DEBOUNCE_MS, () => this.flush());

    constructor(options: { kv: KV } = { kv }) {
        this.kv = options.kv;
        this.file = decode(this.kv.getString(KEY));
        this.text = JSON.stringify(this.file);
        this.saved = this.text;
        runOnBackground(() => this.flush());
        void this.kv.ready.then(() => {
            if (this.text !== this.saved) return;
            this.file = decode(this.kv.getString(KEY));
            this.text = JSON.stringify(this.file);
            this.saved = this.text;
        });
    }

    severity(imdbId: string): number | undefined {
        return this.file.items[imdbId];
    }

    /** Rated, or asked and found unrated within the last three days. */
    known(imdbId: string, nowSeconds: number): boolean {
        if (this.file.items[imdbId] !== undefined) return true;
        const askedAt = this.file.unrated[imdbId];
        return askedAt !== undefined && nowSeconds - askedAt < UNRATED_TTL_S;
    }

    /**
     * Stores one lookup's answers. `null` means "asked, nothing to rate".
     * Returns false when nothing changed, in which case nothing is written.
     */
    record(ratings: Record<string, number | null>, nowSeconds: number): boolean {
        let changed = false;
        for (const [imdbId, severity] of Object.entries(ratings)) {
            if (!imdbId) continue;
            if (severity === null) {
                if (this.file.unrated[imdbId] === undefined) {
                    this.file.unrated[imdbId] = Math.floor(nowSeconds);
                    changed = true;
                }
                continue;
            }
            if (this.file.items[imdbId] !== severity) {
                this.file.items[imdbId] = severity;
                changed = true;
            }
            if (this.file.unrated[imdbId] !== undefined) {
                delete this.file.unrated[imdbId];
                changed = true;
            }
        }
        if (!changed) return false;
        this.text = JSON.stringify(this.file);
        this.save.schedule();
        return true;
    }

    flush(): void {
        this.save.cancel();
        if (this.text === this.saved) return;
        this.saved = this.text;
        this.kv.set(KEY, this.text);
    }

    /** Diagnostics: how many ids are rated and how many are parked unrated. */
    size(): { rated: number; unrated: number } {
        return { rated: Object.keys(this.file.items).length, unrated: Object.keys(this.file.unrated).length };
    }
}

export const parentalCache = new ParentalCache();
