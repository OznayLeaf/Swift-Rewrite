/**
 * Muxed multi-audio TS filtering for the web player.
 *
 * Measured 2026-12-17 (Spider-Man: Brand New Day / The Odyssey on
 * castletv+vidrock hscow): the served TS carries video plus up to six AAC
 * tracks in one file (PMT language descriptors hin/tam/tel/kan/mal/eng,
 * English last). Media3 selects among TS audio PIDs natively, which is why
 * Android plays English; hls.js' transmuxer keeps only the first audio PID
 * and cannot switch, so the web build played Hindi.
 *
 * The remedy on web is to drop the unwanted audio packets before hls.js
 * demuxes: parse PAT→PMT from the segment (engine/ts-parse.ts — the same
 * parse the validator uses to stamp verified languages onto the source),
 * pick the audio PID matching the viewer's language preference, and keep
 * only video + that PID (+ system tables). Everything else (fMP4,
 * single-audio TS, unparseable segments) passes through untouched.
 */

import { parseTsStreams, type TsAudioStream, type TsStreams } from '../engine/ts-parse';
import { normalize } from '../settings/languages';

export { parseTsStreams };
export type { TsAudioStream, TsStreams };

const PACKET = 188;

/**
 * The stateful per-load filter: the first segment that carries a PMT
 * decides the keep-set (video + PAT/PMT/system tables + the preferred
 * audio PID); later segments reuse it. With at most one audio PID there is
 * nothing to choose, and the bytes pass through by reference.
 */
interface PmtRewrite {
    pmtPid: number;
    /** Rebuilt PMT section (table id + length + prefix + kept entries + CRC). */
    section: Uint8Array;
}

/** MPEG CRC-32 (poly 0x04C11DB7, init 0xFFFFFFFF, no reflection). */
function crc32Mpeg(bytes: Uint8Array): number {
    let crc = 0xffffffff;
    for (const byte of bytes) {
        crc ^= byte << 24;
        for (let bit = 0; bit < 8; bit += 1) {
            crc = (crc & 0x80000000) !== 0 ? ((crc << 1) ^ 0x04c11db7) >>> 0 : (crc << 1) >>> 0;
        }
    }
    return crc >>> 0;
}

function buildPmtSection(prefix: Uint8Array, keptEntries: Uint8Array[]): Uint8Array {
    const entriesLength = keptEntries.reduce((n, e) => n + e.length, 0);
    const sectionLength = prefix.length + entriesLength + 4;
    const section = new Uint8Array(3 + sectionLength);
    section[0] = 0x02;
    section[1] = 0xb0 | ((sectionLength >> 8) & 0x0f);
    section[2] = sectionLength & 0xff;
    section.set(prefix, 3);
    let at = 3 + prefix.length;
    for (const entry of keptEntries) {
        section.set(entry, at);
        at += entry.length;
    }
    const crc = crc32Mpeg(section.subarray(0, at));
    section[at] = (crc >>> 24) & 0xff;
    section[at + 1] = (crc >>> 16) & 0xff;
    section[at + 2] = (crc >>> 8) & 0xff;
    section[at + 3] = crc & 0xff;
    return section;
}

/**
 * Swap the first PMT packet for the rebuilt one and drop later PMT packets
 * in this segment. Measured necessity (2026-12-19): with the original PMT
 * still declaring dropped audio PIDs, hls.js' transmuxer waits on the first
 * declared audio track (Hindi) that never arrives — decoded audio bytes
 * stay 0 while video plays. Declaring only the kept streams fixes it.
 */
function rewritePmtPackets(bytes: Uint8Array, rewrite: PmtRewrite): Uint8Array {
    // One packet holds pointer(1) + section; larger sections pass through.
    if (rewrite.section.length > PACKET - 5) return bytes;
    const replacement = new Uint8Array(PACKET).fill(0xff);
    replacement[0] = 0x47;
    replacement[1] = 0x40 | ((rewrite.pmtPid >> 8) & 0x1f);
    replacement[2] = rewrite.pmtPid & 0xff;
    replacement[3] = 0x10;
    replacement[4] = 0x00; // pointer_field
    replacement.set(rewrite.section, 5);

    const out = new Uint8Array(bytes.length);
    let written = 0;
    let replaced = false;
    for (let off = 0; off + PACKET <= bytes.length; off += PACKET) {
        const pid = ((bytes[off + 1]! & 0x1f) << 8) | bytes[off + 2]!;
        if (pid === rewrite.pmtPid) {
            if (!replaced) {
                out.set(replacement, written);
                written += PACKET;
                replaced = true;
            }
            continue;
        }
        out.set(bytes.subarray(off, off + PACKET), written);
        written += PACKET;
    }
    return replaced ? out.subarray(0, written) : bytes;
}

export class TsAudioFilter {
    private keep: Set<number> | null = null;
    private rewrite: PmtRewrite | null = null;

    constructor(private readonly preferred: readonly string[]) {}

    filter(bytes: Uint8Array): Uint8Array {
        if (bytes.length < PACKET || bytes[0] !== 0x47) return bytes;
        if (this.keep === null) {
            const streams = parseTsStreams(bytes);
            this.debug('filter() len=', bytes.length, 'streams=', streams ? JSON.stringify(streams.audio) : 'null');
            if (!streams) return bytes;
            this.keep = this.chooseKeep(streams);
            if (this.keep === null) return bytes;
        }
        const filtered = filterPackets(bytes, this.keep);
        return this.rewrite ? rewritePmtPackets(filtered, this.rewrite) : filtered;
    }

    private debug(...args: unknown[]): void {
        try {
            if (typeof localStorage !== 'undefined' && localStorage.getItem('swift-ts-debug') === '1') {
                console.log('[ts-filter]', ...args);
            }
        } catch {
            // no storage: stay silent
        }
    }

    private chooseKeep(streams: TsStreams): Set<number> | null {
        if (streams.audio.length <= 1) return null;
        const preferred = this.preferred.map((code) => normalize(code)).filter((c): c is string => c !== null);
        let chosen: TsAudioStream | undefined;
        for (const want of preferred) {
            chosen = streams.audio.find((a) => a.lang === want);
            if (chosen) break;
        }
        chosen ??= streams.audio.find((a) => a.lang !== null) ?? streams.audio[0];
        if (!chosen) return null;
        this.debug(
            'preferred=',
            this.preferred.join(','),
            'audio=',
            streams.audio.map((a) => `${a.lang}@${a.pid}`).join(' '),
            'chosen=',
            chosen.lang,
            chosen.pid,
        );
        const keep = new Set<number>([0x0, 0x11, 0x1fff, streams.pmtPid, chosen.pid, ...streams.videoPids]);
        const keptEntries = streams.entries.filter((e) => keep.has(e.pid)).map((e) => e.raw);
        this.rewrite = {
            pmtPid: streams.pmtPid,
            section: buildPmtSection(streams.sectionPrefix, keptEntries),
        };
        return keep;
    }
}

function filterPackets(bytes: Uint8Array, keep: Set<number>): Uint8Array {
    if (bytes.length < PACKET || bytes[0] !== 0x47) return bytes;
    const out = new Uint8Array(bytes.length);
    let written = 0;
    for (let off = 0; off + PACKET <= bytes.length; off += PACKET) {
        if (bytes[off] !== 0x47) {
            // Not packet-aligned: stop filtering rather than corrupt bytes.
            return bytes;
        }
        const pid = ((bytes[off + 1]! & 0x1f) << 8) | bytes[off + 2]!;
        // System tables (PAT 0, CAT 1, TSDT 2, SDT/BAT 0x11, PMT by discovery)
        // and the chosen elementary streams pass; everything else drops.
        if (keep.has(pid) || pid < 0x20) {
            out.set(bytes.subarray(off, off + PACKET), written);
            written += PACKET;
        }
    }
    if (written === 0 || written === bytes.length) return bytes;
    return out.subarray(0, written);
}
