/**
 * WebVTT parsing for the captions the app draws itself (17.7).
 *
 * Providers hand over side-loaded `.vtt` files; the browser never renders a
 * `<track>` element, so the cues are parsed here and drawn by `Captions.tsx`
 * (white 18-20 text with a thin black edge, no plate).
 */

export interface Cue {
    startMs: number;
    endMs: number;
    text: string;
}

const TAG = /<[^>]*>/g;
const TIMESTAMP = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{3})/g;

function toMs(hours: string | undefined, minutes: string, seconds: string, millis: string): number {
    return (
        (hours ? Number(hours) : 0) * 3_600_000 + Number(minutes) * 60_000 + Number(seconds) * 1_000 + Number(millis)
    );
}

/** `0:00:12.500` → 12500; `12:00.500` → 720500. */
function parseTimestamp(value: string): number | null {
    TIMESTAMP.lastIndex = 0;
    const match = TIMESTAMP.exec(value);
    if (!match) return null;
    return toMs(match[1], match[2] ?? '0', match[3] ?? '0', match[4] ?? '0');
}

/**
 * The cues in a `.vtt` file, sorted by start. `WEBVTT`, `NOTE`, `STYLE` and
 * `REGION` blocks and cue settings are ignored; markup inside a cue is stripped,
 * because the app draws plain text with its own edge.
 */
export function parseVtt(text: string): Cue[] {
    const cues: Cue[] = [];
    const blocks = text.replace(/\r\n?/g, '\n').split(/\n{2,}/);
    for (const block of blocks) {
        const lines = block.split('\n').map((line) => line.trimEnd());
        const arrow = lines.findIndex((line) => line.includes('-->'));
        if (arrow < 0) continue;
        const timing = lines[arrow] ?? '';
        const [rawStart, rawEnd] = timing.split('-->');
        const startMs = rawStart ? parseTimestamp(rawStart) : null;
        const endMs = rawEnd ? parseTimestamp(rawEnd) : null;
        if (startMs === null || endMs === null || endMs <= startMs) continue;
        const body = lines
            .slice(arrow + 1)
            .join('\n')
            .replace(TAG, '')
            .trim();
        if (!body) continue;
        cues.push({ startMs, endMs, text: body });
    }
    cues.sort((a, b) => a.startMs - b.startMs);
    return cues;
}

/** The cue covering `positionMs`, else null (binary search over started cues). */
export function cueAt(cues: readonly Cue[], positionMs: number): string | null {
    let low = 0;
    let high = cues.length - 1;
    let found = -1;
    while (low <= high) {
        const middle = (low + high) >> 1;
        const cue = cues[middle];
        if (!cue) break;
        if (cue.startMs <= positionMs) {
            found = middle;
            low = middle + 1;
        } else {
            high = middle - 1;
        }
    }
    const cue = found >= 0 ? cues[found] : undefined;
    if (!cue || positionMs >= cue.endMs) return null;
    return cue.text;
}
