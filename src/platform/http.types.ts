export type EnginePlatform = 'android' | 'web';

export interface SwiftFetchContext {
    providerId?: string;
    timeoutMs?: number;
    signal?: AbortSignal;
}

export interface DroppedHeader {
    providerId?: string;
    name: string;
}

/** Shape of a fetch result classification on the web. */
export type FetchFailureKind = 'offline' | 'cors' | 'blocked' | 'network' | 'timeout' | 'http';
