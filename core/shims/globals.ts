/**
 * Globals injected into the CinePro bundle by esbuild `inject` (16.3 step 4).
 *
 * Every export prefers the host implementation and only falls back to a small
 * pure-JS one, so the same bundle works in Hermes (no Buffer, maybe no
 * TextEncoder) and in a browser (no Buffer, real TextEncoder).
 */

import { Buffer as BufferPolyfill } from 'buffer';

type Host = Record<string, unknown>;
const host = globalThis as unknown as Host;

class Utf8TextEncoder {
    readonly encoding = 'utf-8';
    encode(input = ''): Uint8Array {
        return new Uint8Array(BufferPolyfill.from(input, 'utf8'));
    }
}

class Utf8TextDecoder {
    readonly encoding: string;
    constructor(label = 'utf-8') {
        this.encoding = label;
    }
    decode(input?: ArrayBufferView | ArrayBuffer): string {
        if (!input) return '';
        return BufferPolyfill.from(input as Uint8Array).toString('utf8');
    }
}

function base64Encode(binary: string): string {
    return BufferPolyfill.from(binary, 'binary').toString('base64');
}

function base64Decode(encoded: string): string {
    return BufferPolyfill.from(encoded, 'base64').toString('binary');
}

export const Buffer = (host.Buffer as typeof BufferPolyfill | undefined) ?? BufferPolyfill;

export const TextEncoder =
    (host.TextEncoder as typeof Utf8TextEncoder | undefined) ?? Utf8TextEncoder;

export const TextDecoder =
    (host.TextDecoder as typeof Utf8TextDecoder | undefined) ?? Utf8TextDecoder;

export const atob = (host.atob as ((encoded: string) => string) | undefined) ?? base64Decode;

export const btoa = (host.btoa as ((binary: string) => string) | undefined) ?? base64Encode;
