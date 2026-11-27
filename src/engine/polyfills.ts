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

export interface PolyfillReport {
    platform: string;
    installed: string[];
    present: string[];
}

export function installPolyfills(): PolyfillReport {
    const installed: string[] = [];
    const present: string[] = [];

    const note = (name: string, before: unknown) => (before ? present : installed).push(name);

    if (Platform.OS !== 'web') {
        // React Native's own URL is incomplete; the polyfill is the documented one.
        note('URL', undefined);
        host.URL = URLPolyfill;
        host.URLSearchParams = URLSearchParamsPolyfill;
        installed.push('URLSearchParams');
    } else {
        present.push('URL', 'URLSearchParams');
    }

    note('Buffer', host.Buffer);
    if (!host.Buffer) host.Buffer = Buffer;

    note('TextEncoder', host.TextEncoder);
    if (!host.TextEncoder) host.TextEncoder = Utf8TextEncoder;

    note('TextDecoder', host.TextDecoder);
    if (!host.TextDecoder) host.TextDecoder = Utf8TextDecoder;

    note('atob', host.atob);
    if (!host.atob) {
        host.atob = (encoded: string) => Buffer.from(encoded, 'base64').toString('binary');
    }

    note('btoa', host.btoa);
    if (!host.btoa) {
        host.btoa = (binary: string) => Buffer.from(binary, 'binary').toString('base64');
    }

    note('AbortSignal.timeout', (host.AbortSignal as { timeout?: unknown } | undefined)?.timeout);
    const signalCtor = host.AbortSignal as { timeout?: (ms: number) => AbortSignal } | undefined;
    if (signalCtor && typeof signalCtor.timeout !== 'function') {
        signalCtor.timeout = (ms: number) => {
            const controller = new AbortController();
            setTimeout(() => controller.abort(new Error('TimeoutError')), ms);
            return controller.signal;
        };
    }

    return { platform: Platform.OS, installed, present };
}
