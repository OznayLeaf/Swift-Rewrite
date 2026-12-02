import { Platform } from 'react-native';
import { URL as URLPolyfill, URLSearchParams as URLSearchParamsPolyfill } from 'react-native-url-polyfill';
import { Buffer } from 'buffer';

/**
 * Polyfills the portable CinePro core needs on Hermes (architecture.md 16.3).
 * Every step is a no-op when the host already provides the API, so the same
 * module is safe on web.
 */

type Host = Record<string, unknown>;
const host = globalThis as unknown as Host;

class Utf8TextEncoder {
    readonly encoding = 'utf-8';
    encode(input = ''): Uint8Array {
        return new Uint8Array(Buffer.from(input, 'utf8'));
    }
}

class Utf8TextDecoder {
    readonly encoding = 'utf-8';
    decode(input?: ArrayBufferView | ArrayBuffer): string {
        if (!input) return '';
        return Buffer.from(input as Uint8Array).toString('utf8');
    }
}

export function installPolyfills(): void {
    if (Platform.OS !== 'web') {
        host.URL = URLPolyfill;
        host.URLSearchParams = URLSearchParamsPolyfill;
    }

    if (!host.Buffer) host.Buffer = Buffer;
    if (!host.TextEncoder) host.TextEncoder = Utf8TextEncoder;
    if (!host.TextDecoder) host.TextDecoder = Utf8TextDecoder;
    if (!host.atob) {
        host.atob = (encoded: string) => Buffer.from(encoded, 'base64').toString('binary');
    }
    if (!host.btoa) {
        host.btoa = (binary: string) => Buffer.from(binary, 'binary').toString('base64');
    }

    const signalCtor = host.AbortSignal as { timeout?: (ms: number) => AbortSignal } | undefined;
    if (signalCtor && typeof signalCtor.timeout !== 'function') {
        signalCtor.timeout = (ms: number) => {
            const controller = new AbortController();
            setTimeout(() => controller.abort(new Error('TimeoutError')), ms);
            return controller.signal;
        };
    }
}
