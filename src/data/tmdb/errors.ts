/**
 * Failure kinds and the sentences the UI shows (architecture.md 10.4). The app
 * never echoes TMDb's wording or status codes to a person.
 */

export type FailureKind = 'network' | 'rejected' | 'busy' | 'other';

export const MESSAGES: Record<FailureKind, string> = {
    network: "Can't reach TMDb. Check your connection.",
    rejected: 'TMDb rejected the request.',
    busy: 'TMDb is busy. Try again in a moment.',
    other: 'Something went wrong loading this page.',
};

export class TmdbError extends Error {
    readonly kind: FailureKind;
    readonly status: number | null;

    constructor(kind: FailureKind, status: number | null = null) {
        super(MESSAGES[kind]);
        this.name = 'TmdbError';
        this.kind = kind;
        this.status = status;
    }
}

export function failureForStatus(status: number): FailureKind {
    if (status === 401 || status === 403) return 'rejected';
    if (status === 429) return 'busy';
    return 'other';
}

/** The message for any thrown value, so a page never has to know the kinds. */
export function userMessage(error: unknown): string {
    return error instanceof TmdbError ? error.message : MESSAGES.other;
}
