/**
 * The capability measurements Phase 0 wrote, read by the hidden Engine Lab and
 * the Settings status row. They are generated JSON, so their shape is declared
 * here rather than inferred from a 27-provider object.
 */
declare module '*/providers.allowlist.json' {
    const allowlist: {
        generatedAt: string;
        android: string[];
        web: string[];
        providers: Array<{
            id: string;
            name: string;
            android: string;
            web: string;
            validSources: number;
        }>;
    };
    export default allowlist;
}

declare module '*/providers.manifest.json' {
    const manifest: { cinepro: string };
    export default manifest;
}
