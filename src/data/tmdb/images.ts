/**
 * Images (architecture.md 10.2, 19). One place owns the sizes, so a card, a
 * poster and an episode still cannot drift apart.
 */
export const IMAGE_BASE = 'https://image.tmdb.org/t/p';
export const POSTER_SIZE = 'w342'; // card artwork
/** The Detail poster is 320 wide on a desktop two-column page (25.4). */
export const DETAIL_POSTER_SIZE = 'w500';
export const BACKDROP_SIZE = 'w780'; // compact and medium Detail header, hero
/** `expanded` and `large` detail headers and the wide hero (25.4). */
export const BACKDROP_WIDE_SIZE = 'w1280';
export const BLUR_SIZE = 'w300'; // tiny backdrop for the page blur
export const STILL_SIZE = 'w300'; // episode stills

export function imageUrl(size: string, path: string | null): string | null {
    if (!path) return null;
    return `${IMAGE_BASE}/${size}${path.startsWith('/') ? path : `/${path}`}`;
}

export const posterUri = (path: string | null): string | null => imageUrl(POSTER_SIZE, path);
export const detailPosterUri = (path: string | null): string | null => imageUrl(DETAIL_POSTER_SIZE, path);
export const backdropUri = (path: string | null): string | null => imageUrl(BACKDROP_SIZE, path);
export const wideBackdropUri = (path: string | null): string | null => imageUrl(BACKDROP_WIDE_SIZE, path);
export const blurUri = (path: string | null): string | null => imageUrl(BLUR_SIZE, path);
export const stillUri = (path: string | null): string | null => imageUrl(STILL_SIZE, path);
