/**
 * MPEG-TS stream discovery (PAT→PMT) shared by the validator and the web
 * TS audio filter.
 *
 * hscow/castletv files mux several AAC tracks into one TS (measured
 * 2026-12-17: hin/tam/tel/kan/mal/eng descriptors in the PMT). The PMT is
 * the only place those languages are declared truthfully — provider labels
 * for the same file conflict across languages, so runtime dedupe drops
 * them to Unknown. Parsing the PMT here lets the validator stamp the
 * verified language list onto the source instead.
 */

import { normalize } from '../settings/languages';

const PACKET = 188;
/** Stream types treated as audio even without a language descriptor. */
const AUDIO_TYPES = new Set([0x03, 0x04, 0x0f, 0x11, 0x12, 0x81, 0x84, 0x87]);

export interface TsAudioStream {
    pid: number;
    /** ISO 639-1 code via the app's language table, or null when undeclared. */
    lang: string | null;
}

export interface TsStreamEntry extends TsAudioStream {
    type: number;
    /** Raw elementary-stream entry bytes (type+pid+descriptors), for PMT rewrites. */
    raw: Uint8Array;
}

export interface TsStreams {
    pmtPid: number;
    videoPids: number[];
    audio: TsAudioStream[];
    entries: TsStreamEntry[];
    /** PMT section bytes after the length field, up to the first stream entry. */
    sectionPrefix: Uint8Array;
}

interface Packet {
    pid: number;
    pusi: boolean;
    payload: Uint8Array;
}

export function packetsOf(bytes: Uint8Array): Packet[] {
    if (bytes.length < PACKET || bytes[0] !== 0x47) return [];
    const out: Packet[] = [];
    for (let off = 0; off + PACKET <= bytes.length; off += PACKET) {
        if (bytes[off] !== 0x47) continue;
        const pid = ((bytes[off + 1]! & 0x1f) << 8) | bytes[off + 2]!;
        const pusi = (bytes[off + 1]! & 0x40) !== 0;
        const afc = (bytes[off + 3]! >> 4) & 0x3;
        let start = off + 4;
        if (afc === 2 || afc === 3) start += 1 + bytes[off + 4]!;
        if (start >= off + PACKET) continue;
        out.push({ pid, pusi, payload: bytes.subarray(start, off + PACKET) });
    }
    return out;
}

/** Assemble a PSI section (PAT/PMT) for one PID from its packets. */
export function sectionOf(pkts: Packet[], pid: number, tableId: number): Uint8Array | null {
    const parts: Uint8Array[] = [];
    for (const pkt of pkts) {
        if (pkt.pid !== pid) continue;
        let data = pkt.payload;
        if (pkt.pusi) {
            if (data.length === 0) continue;
            const pointer = data[0]!;
            data = data.subarray(1 + pointer);
            if (data[0] !== tableId) continue;
            parts.length = 0;
        }
        if (parts.length > 0 || data[0] === tableId) parts.push(data);
        if (parts.length > 40) break;
    }
    if (parts.length === 0) return null;
    let total = 0;
    for (const part of parts) total += part.length;
    const joined = new Uint8Array(total);
    let at = 0;
    for (const part of parts) {
        joined.set(part, at);
        at += part.length;
    }
    if (joined.length < 3) return null;
    const sectionLength = ((joined[1]! & 0x0f) << 8) | joined[2]!;
    return joined.subarray(0, Math.min(joined.length, 3 + sectionLength));
}

function pmtPidOf(pat: Uint8Array): number | null {
    const end = pat.length - 4;
    for (let i = 8; i + 4 <= end; i += 4) {
        const program = (pat[i]! << 8) | pat[i + 1]!;
        const pid = ((pat[i + 2]! & 0x1f) << 8) | pat[i + 3]!;
        if (program !== 0) return pid;
    }
    return null;
}

/** Parse PAT→PMT and list the elementary streams with their declared languages. */
export function parseTsStreams(bytes: Uint8Array): TsStreams | null {
    const pkts = packetsOf(bytes);
    if (pkts.length === 0) return null;
    const pat = sectionOf(pkts, 0, 0x00);
    if (!pat) return null;
    const pmtPid = pmtPidOf(pat);
    if (pmtPid === null) return null;
    const pmt = sectionOf(pkts, pmtPid, 0x02);
    if (!pmt || pmt.length < 12) return null;
    const sectionLength = ((pmt[1]! & 0x0f) << 8) | pmt[2]!;
    const programInfoLength = ((pmt[10]! & 0x0f) << 8) | pmt[11]!;
    let off = 12 + programInfoLength;
    const end = Math.min(pmt.length, 3 + sectionLength - 4);
    const videoPids: number[] = [];
    const audio: TsAudioStream[] = [];
    const entries: TsStreamEntry[] = [];
    const sectionPrefix = pmt.subarray(3, 12 + programInfoLength);
    while (off + 5 <= end) {
        const type = pmt[off]!;
        const pid = ((pmt[off + 1]! & 0x1f) << 8) | pmt[off + 2]!;
        const esInfoLength = ((pmt[off + 3]! & 0x0f) << 8) | pmt[off + 4]!;
        const descStart = off + 5;
        const descEnd = Math.min(pmt.length, descStart + esInfoLength);
        let lang: string | null = null;
        for (let d = descStart; d + 1 < descEnd;) {
            const tag = pmt[d]!;
            const len = pmt[d + 1]!;
            if (tag === 0x0a && len >= 3) {
                const code = String.fromCharCode(pmt[d + 2]!, pmt[d + 3]!, pmt[d + 4]!);
                lang = normalize(code);
            }
            d += 2 + len;
        }
        entries.push({ pid, type, lang, raw: pmt.subarray(off, descEnd) });
        if (AUDIO_TYPES.has(type) || lang !== null) audio.push({ pid, lang });
        else videoPids.push(pid);
        off = descEnd;
    }
    return { pmtPid, videoPids, audio, entries, sectionPrefix };
}
