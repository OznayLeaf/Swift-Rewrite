import Constants from 'expo-constants';

/**
 * TMDb credentials and constants (architecture.md 10.1, 10.2).
 *
 * The token and the v3 key belong to the same TMDb account; the app sends the
 * bearer token, the embedded engine gets the v3 key. Both may be overridden from
 * `app.config.ts` `extra.tmdbToken` / `extra.tmdbV3Key`. Neither is ever logged.
 */

const TMDB_READ_TOKEN =
    'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiIwZGI2ZmViZjUzN2FkYWMyZDU5MGUwNzU3ZmNkZmI4OSIsIm5iZiI6MTc3MDExOTI1Ny43MTgwMDAyLCJzdWIiOiI2OTgxZTA1OTliODY1MWNmMDhlOTFhN2QiLCJzY29wZXMiOlsiYXBpX3JlYWQiXSwidmVyc2lvbiI6MX0.wM0R2hPneEqdEc8gLkwE2-MqlMVVXwR6-Zpw81Ol65I';

const TMDB_V3_KEY = '0db6febf537adac2d590e0757fcdfb89';

interface Extra {
    tmdbToken?: unknown;
    tmdbV3Key?: unknown;
}

const extra = (Constants.expoConfig?.extra ?? {}) as Extra;

const override = (value: unknown): string | null =>
    typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;

export const tmdbReadToken = override(extra.tmdbToken) ?? TMDB_READ_TOKEN;
export const tmdbV3Key = override(extra.tmdbV3Key) ?? TMDB_V3_KEY;

export const API_BASE = 'https://api.themoviedb.org/3';
export const LANGUAGE = 'en-US';

export const LIST_TTL_MS = 30 * 60_000;
export const DETAIL_TTL_MS = 24 * 3_600_000;
export const EXTERNAL_TTL_MS = 30 * 24 * 3_600_000; // imdb ids

export const MEMORY_BODIES = 96;
export const CACHE_ENTRIES = 600;
export const REQUEST_TIMEOUT_MS = 12_000;
