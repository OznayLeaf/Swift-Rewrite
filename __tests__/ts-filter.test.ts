import { parseTsStreams, TsAudioFilter } from '../src/player/ts-filter';

/**
 * Muxed multi-audio TS filtering (2026-12-17): castletv/vidrock hscow files
 * carry hin/tam/tel/kan/mal/eng AAC tracks in one TS (English last);
 * Media3 selects the PID natively, hls.js cannot — the web loader drops
 * every audio PID but the preferred one before demux.
 */

function packet(pid: number, payload: Uint8Array, pusi = false): Uint8Array {
    const out = new Uint8Array(188).fill(0xff);
    out[0] = 0x47;
    out[1] = (pusi ? 0x40 : 0x00) | ((pid >> 8) & 0x1f);
    out[2] = pid & 0xff;
    out[3] = 0x10;
    out.set(payload.subarray(0, 184), 4);
    return out;
}

function section(tableId: number, body: Uint8Array): Uint8Array {
    // pointer_field 0 + table header + body + 4 CRC bytes (parser ignores CRC)
    const sectionLength = body.length + 4;
    const out = new Uint8Array(1 + 3 + body.length + 4);
    out[0] = 0; // pointer_field
    out[1] = tableId;
    out[2] = 0xb0 | ((sectionLength >> 8) & 0x0f);
    out[3] = sectionLength & 0xff;
    out.set(body, 4);
    return out;
}

function patPacket(pmtPid: number): Uint8Array {
    const body = new Uint8Array([
        0x00,
        0x01,
        0xc1,
        0x00,
        0x00,
        0x00,
        0x01,
        0xe0 | ((pmtPid >> 8) & 0x1f),
        pmtPid & 0xff,
    ]);
    return packet(0, section(0x00, body), true);
}

function streamEntry(type: number, pid: number, lang?: string): Uint8Array {
    const desc = lang ? new Uint8Array([0x0a, 0x03, ...[...lang].map((c) => c.charCodeAt(0))]) : new Uint8Array([]);
    const out = new Uint8Array(5 + desc.length);
    out[0] = type;
    out[1] = 0xe0 | ((pid >> 8) & 0x1f);
    out[2] = pid & 0xff;
    out[3] = 0xf0 | ((desc.length >> 8) & 0x0f);
    out[4] = desc.length & 0xff;
    out.set(desc, 5);
    return out;
}

function pmtPacket(pmtPid: number, streams: Uint8Array[]): Uint8Array {
    const entries = Buffer.concat(streams.map((s) => Buffer.from(s)));
    const body = Buffer.concat([Buffer.from([0x00, 0x01, 0xc1, 0x00, 0x00, 0xe1, 0x00, 0xf0, 0x00]), entries]);
    return packet(pmtPid, section(0x02, new Uint8Array(body)), true);
}

function mediaPacket(pid: number): Uint8Array {
    return packet(pid, new Uint8Array([0x00, 0x00, 0x01]));
}

function concat(parts: Uint8Array[]): Uint8Array {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const part of parts) {
        out.set(part, at);
        at += part.length;
    }
    return out;
}

const PMT_PID = 4096;
const VIDEO_PID = 256;
const HIN_PID = 257;
const ENG_PID = 262;

function multiAudioSegment(): Uint8Array {
    return concat([
        patPacket(PMT_PID),
        pmtPacket(PMT_PID, [
            streamEntry(0x1b, VIDEO_PID),
            streamEntry(0x0f, HIN_PID, 'hin'),
            streamEntry(0x0f, ENG_PID, 'eng'),
        ]),
        mediaPacket(VIDEO_PID),
        mediaPacket(HIN_PID),
        mediaPacket(ENG_PID),
        mediaPacket(HIN_PID),
        mediaPacket(ENG_PID),
    ]);
}

function pidsIn(bytes: Uint8Array): number[] {
    const pids: number[] = [];
    for (let off = 0; off + 188 <= bytes.length; off += 188) {
        pids.push(((bytes[off + 1]! & 0x1f) << 8) | bytes[off + 2]!);
    }
    return pids;
}

describe('parseTsStreams', () => {
    it('reads video and language-tagged audio PIDs, normalizing codes', () => {
        const streams = parseTsStreams(multiAudioSegment());
        expect(streams?.videoPids).toEqual([VIDEO_PID]);
        expect(streams?.audio).toEqual([
            { pid: HIN_PID, lang: 'hi' },
            { pid: ENG_PID, lang: 'en' },
        ]);
        expect(streams?.pmtPid).toBe(PMT_PID);
    });

    it('returns null for non-TS bytes', () => {
        expect(parseTsStreams(new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]))).toBeNull();
    });
});

describe('TsAudioFilter', () => {
    it('keeps video + PAT/PMT + the preferred (English) audio PID only', () => {
        const filtered = new TsAudioFilter(['en']).filter(multiAudioSegment());
        const pids = pidsIn(filtered);
        expect(pids).toContain(ENG_PID);
        expect(pids).not.toContain(HIN_PID);
        expect(pids).toContain(VIDEO_PID);
        expect(pids).toContain(0);
        expect(pids).toContain(PMT_PID);
        expect(filtered.length % 188).toBe(0);
    });

    it('rewrites the PMT to declare only the kept streams (else hls.js waits on the dropped first track)', () => {
        const filtered = new TsAudioFilter(['en']).filter(multiAudioSegment());
        const streams = parseTsStreams(filtered);
        expect(streams?.audio).toEqual([{ pid: ENG_PID, lang: 'en' }]);
        expect(streams?.videoPids).toEqual([VIDEO_PID]);
    });

    it('honours preference order (Hindi first keeps Hindi)', () => {
        const filtered = new TsAudioFilter(['hi', 'en']).filter(multiAudioSegment());
        const pids = pidsIn(filtered);
        expect(pids).toContain(HIN_PID);
        expect(pids).not.toContain(ENG_PID);
    });

    it('falls back to the first declared audio when no preference matches', () => {
        const filtered = new TsAudioFilter(['fr']).filter(multiAudioSegment());
        const pids = pidsIn(filtered);
        expect(pids).toContain(HIN_PID);
        expect(pids).not.toContain(ENG_PID);
    });

    it('passes single-audio TS and fMP4 through by reference', () => {
        const single = concat([
            patPacket(PMT_PID),
            pmtPacket(PMT_PID, [streamEntry(0x1b, VIDEO_PID), streamEntry(0x0f, ENG_PID, 'eng')]),
            mediaPacket(VIDEO_PID),
            mediaPacket(ENG_PID),
        ]);
        expect(new TsAudioFilter(['en']).filter(single)).toBe(single);
        const fmp4 = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
        expect(new TsAudioFilter(['en']).filter(fmp4)).toBe(fmp4);
    });

    it('applies the decided keep-set to later segments without a PMT', () => {
        const filter = new TsAudioFilter(['en']);
        filter.filter(multiAudioSegment());
        const later = concat([mediaPacket(HIN_PID), mediaPacket(ENG_PID), mediaPacket(VIDEO_PID)]);
        const pids = pidsIn(filter.filter(later));
        expect(pids).toEqual([ENG_PID, VIDEO_PID]);
    });
});
